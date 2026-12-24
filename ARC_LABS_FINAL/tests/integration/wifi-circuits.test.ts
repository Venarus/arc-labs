/** The ready circuits of the virtual network: program, page requests, cloud and MQTT in one loop. */
import { beforeAll, describe, expect, it } from 'vitest';
import { checkBoardSketch, createSimulationEngine, type NetworkReport } from '@notreda/simulation';
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import { assembleCircuit } from '../../apps/desktop/src/integration/build/assemble';
import { airwavesOf, fieldCourses } from '../../apps/desktop/src/integration/network/network';
import { WIFI_CIRCUITS, wifiPlan, type WifiCircuit } from '../../apps/desktop/src/integration/network/wifiCircuits';
import { planRun } from '../../apps/desktop/src/integration/simulation/runPlan';
import { readSimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { loadFullLibrary, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});

/** Runs a circuit live for some seconds; `at` is called with every state of the board. */
async function live(circuit: WifiCircuit, seconds: number, at: (network: NetworkReport | null, time: number, send: (state: Record<string, string>) => void) => void) {
  const { project, dropped } = assembleCircuit(wifiPlan(circuit, 'tr'), { appVersion: '0.0.0', resolve: (id) => library.resolver(id) });
  expect(dropped).toEqual([]);
  const idOf = (reference: string): string => project.components.find((component) => component.reference === reference)?.id ?? '';
  const { request } = buildSimulationRequest(project, (id) => library.resolver(id));
  const plan = planRun(request, readSimulationSettings(project), 'interactive');
  const engine = createSimulationEngine({ locale: 'tr' }) as any;
  expect((await engine.loadProject(plan.circuit.project)).ok).toBe(true);
  let network: NetworkReport | null = null;
  let light = 0;
  const started = performance.now();
  await new Promise<void>((finish, fail) => {
    const handle = engine.start({ ...plan.circuit.request, progressIntervalMs: 40 });
    handle.onProgress((progress: any) => {
      const text = progress.components?.[idOf('A1')]?.state?.network;
      if (typeof text === 'string') network = JSON.parse(text) as NetworkReport;
      light = progress.components?.[idOf('D1')]?.visual?.ledIntensity ?? 0;
      at(network, progress.simulationTime, (state) => handle.setComponentState(idOf('A1'), state));
      if (progress.simulationTime >= seconds) handle.cancel();
    });
    handle.result.then((result: any) => (result.status === 'cancelled' || result.status === 'completed' ? finish() : fail(new Error(JSON.stringify(result.diagnostics)))), fail);
  });
  return { network: network as NetworkReport | null, light, wall: (performance.now() - started) / 1000 };
}

/** Calls each step once, as soon as the run is that far. */
const script = (steps: readonly [number, (send: (state: Record<string, string>) => void) => void][]) => {
  const left = [...steps];
  return (_network: NetworkReport | null, time: number, send: (state: Record<string, string>) => void): void => {
    while (left[0] && time >= left[0][0]) (left.shift() as (typeof left)[number])[1](send);
  };
};
const request = (id: number, path: string) => (send: (state: Record<string, string>) => void) => send({ webRequest: `${JSON.stringify({ id, method: 'GET', path })}\n` });

describe('circuits of the virtual network', () => {
  it('their programs are correct in both languages', () => {
    for (const circuit of WIFI_CIRCUITS) {
      for (const language of ['tr', 'en'] as const) expect(checkBoardSketch('esp32', wifiPlan(circuit, language).sketches?.A1 ?? '')).toEqual([]);
    }
  });

  it('the lamp is switched from the web page of the board, in real time', async () => {
    const run = await live('web', 3.2, script([[1.6, request(1, '/')], [2.0, request(2, '/led?on=1')], [2.6, request(3, '/state')]]));
    expect(run.network?.replies.map((reply) => [reply.id, reply.status, reply.type])).toEqual([[1, 200, 'text/html'], [2, 200, 'application/json'], [3, 200, 'application/json']]);
    expect(run.network?.replies[0]?.body).toContain("fetch(address)");
    expect(JSON.parse(run.network?.replies[2]?.body ?? '{}')).toMatchObject({ on: 1 });
    expect(run.light).toBeGreaterThan(0.1);
    expect(run.wall).toBeLessThan(8);
  }, 60_000);

  it('the station sends what the DHT22 measures', async () => {
    const run = await live('cloud', 8, () => undefined);
    const courses = fieldCourses(run.network?.points ?? []);
    expect(courses.map((course) => course.field)).toEqual(['field1', 'field2']);
    expect(courses[0]?.y).toHaveLength(2);
    expect(courses[0]?.y[0]).toBeCloseTo(25, 0);
  }, 60_000);

  it('a message on the topic switches the lamp, the board answers', async () => {
    const publish = (text: string) => (send: (state: Record<string, string>) => void) => send({ airwaves: airwavesOf({ online: true, answers: [] }, { topic: 'ev/salon/lamba', text }) });
    const run = await live('mqtt', 3, script([[2.0, publish('1')]]));
    expect(run.network?.mqtt.topics).toEqual(['ev/salon/lamba']);
    expect(run.network?.log.filter((line) => ['publish', 'message'].includes(line.event)).map((line) => line.text)).toEqual(['ev/salon/lamba: 1', 'ev/salon/durum: yaniyor']);
    expect(run.light).toBeGreaterThan(0.1);
  }, 60_000);
});
