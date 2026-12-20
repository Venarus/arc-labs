/**
 * The simulation service of the application under the conditions that used to make it fail
 * now and then: runs started and stopped again and again, edits that arrive while the engine is
 * still loading the previous circuit, and an engine that stops answering.
 *
 * The service is the one the application runs (apps/desktop/src/integration/simulation/service).
 * The only substitution is the transport: the worker host of @notreda/simulation runs in this
 * process behind the same message protocol, with a delivery delay that stands in for the worker
 * thread. Circuits are built with the real library and the core's project session.
 */
import type { SimulationAnalysis, SimulationResult } from '@notreda/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { SimulationService } from '../../apps/desktop/src/integration/simulation/service';
import { diodeLoopCurrent, relativeError } from '../support/analytic';
import { buildReferenceCircuit } from '../support/circuits';
import type { Lab } from '../support/lab';
import { contextFor, loopbackTransport, start, type Transport } from '../support/serviceHarness';

const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };
/** Battery (1.7 Ω) + closed button (0.1 Ω) + 330 Ω. */
const LED_CURRENT = diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED);

const LIVE: SimulationAnalysis = { type: 'interactive', timeStep: 1e-4 };
const DC: SimulationAnalysis = { type: 'dc-operating-point' };

function ledCurrent(lab: Lab, result: SimulationResult): number {
  const pin = lab.pin('D1.anode');
  const entry = result.pinCurrents.find((candidate) => candidate.pin.componentId === pin.componentId && candidate.pin.pinId === pin.pinId);
  return entry?.values.at(-1) ?? Number.NaN;
}
const lit = (lab: Lab) => (result: SimulationResult): boolean => result.status === 'completed' && relativeError(ledCurrent(lab, result), LED_CURRENT) < 2e-3;
const dark = (lab: Lab) => (result: SimulationResult): boolean => result.status === 'completed' && Math.abs(ledCurrent(lab, result)) < 1e-6;

describe('simulation service: repeated and overlapping runs', () => {
  const services: SimulationService[] = [];
  const serviceFor = (lab: Lab, transport: Transport, options?: ConstructorParameters<typeof SimulationService>[2]): SimulationService => {
    const service = new SimulationService(contextFor(lab), transport.workers, options);
    services.push(service);
    return service;
  };
  afterEach(() => {
    for (const service of services.splice(0)) service.dispose();
  });

  it('runs the same circuit fifty times in a row with the same result', async () => {
    const lab = await buildReferenceCircuit('Tekrarlı çalıştırma');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(1);
    const service = serviceFor(lab, transport);
    const currents: number[] = [];
    for (let index = 0; index < 50; index++) {
      const run = start(service, lab, DC);
      await run.waitForState('completed');
      expect(run.errors).toEqual([]);
      const result = run.results.at(-1) as SimulationResult;
      expect(result.status).toBe('completed');
      currents.push(ledCurrent(lab, result));
    }
    expect(new Set(currents).size).toBe(1);
    expect(relativeError(currents[0] as number, LED_CURRENT)).toBeLessThan(1e-3);
    // One engine served every run: no worker had to be replaced.
    expect(transport.created()).toBe(1);
  }, 60_000);

  it('starts and stops a live simulation thirty times without restarting the engine', async () => {
    const lab = await buildReferenceCircuit('Canlı başlat / durdur');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(2);
    const service = serviceFor(lab, transport);
    for (let index = 0; index < 30; index++) {
      const run = start(service, lab, LIVE);
      await run.waitForResult(lit(lab));
      expect(run.session.getState()).toBe('running');
      run.session.stop();
      await run.waitForState('stopped');
      expect(run.errors, `cycle ${index + 1}`).toEqual([]);
      expect(run.results.at(-1)?.status, `cycle ${index + 1}`).toBe('cancelled');
      expect(service.store.getState().status).toBe('stopped');
    }
    expect(transport.created()).toBe(1);
  }, 120_000);

  it('a new run replaces a run that is still starting, and only the new one reports', async () => {
    const lab = await buildReferenceCircuit('Üst üste başlatma');
    lab.setParameter('SW1', 'pressed', true);
    const service = serviceFor(lab, loopbackTransport(10));
    const first = start(service, lab, LIVE);
    const second = start(service, lab, LIVE);
    await second.waitForResult(lit(lab));
    expect(first.results).toEqual([]);
    expect(first.errors).toEqual([]);
    second.session.stop();
    await second.waitForState('stopped');
  }, 30_000);

  it('takes over an edit that arrives while the engine is still loading the circuit', async () => {
    const lab = await buildReferenceCircuit('Yükleme sırasında düzenleme');
    const service = serviceFor(lab, loopbackTransport(25));
    const run = start(service, lab, LIVE);
    // The run is "starting": the engine has not answered yet. The button is pressed now.
    expect(service.store.getState().status).toBe('starting');
    lab.setParameter('SW1', 'pressed', true);
    const state = await run.waitForResult(lit(lab));
    expect(state.componentStates?.find((entry) => entry.componentId === lab.component('SW1').id)?.quantities.closed).toBe(true);
    run.session.stop();
    await run.waitForState('stopped');
    expect(run.errors).toEqual([]);
  }, 30_000);

  it('ends with the circuit of the last edit when edits follow each other faster than the engine restarts', async () => {
    const lab = await buildReferenceCircuit('Art arda düzenleme');
    lab.setParameter('SW1', 'pressed', true);
    const service = serviceFor(lab, loopbackTransport(15));
    const run = start(service, lab, LIVE);
    await run.waitForResult(lit(lab));

    // A part is pulled out of the board and seated again: two changes of the netlist in a row,
    // the second while the engine is restarting for the first.
    const contact = lab.project.wires.find((wire) => wire.kind === 'contact' && wire.from.componentId === lab.component('R1').id && wire.from.pinId === '2');
    expect(contact).toBeDefined();
    lab.session.dispatch({ type: 'connectivity/remove-wire', wireId: (contact as { id: string }).id });
    lab.plug('R1.2', 'BB1.d12');
    await run.waitForResult(lit(lab));

    // Removed and left out: the LED must go dark, not keep the current of the previous circuit.
    const again = lab.project.wires.find((wire) => wire.kind === 'contact' && wire.from.componentId === lab.component('R1').id && wire.from.pinId === '2');
    lab.session.dispatch({ type: 'connectivity/remove-wire', wireId: (again as { id: string }).id });
    lab.setParameter('SW1', 'pressed', false);
    lab.setParameter('SW1', 'pressed', true);
    await run.waitForResult(dark(lab));
    expect(service.store.getState().outdated).toBe(false);
    run.session.stop();
    await run.waitForState('stopped');
    expect(run.errors).toEqual([]);
  }, 40_000);

  it('follows forty random edits of a running circuit and shows the state of the last one', async () => {
    const lab = await buildReferenceCircuit('Rastgele düzenleme');
    const service = serviceFor(lab, loopbackTransport(6));
    const run = start(service, lab, LIVE);
    await run.waitForResult(dark(lab));
    // A fixed sequence (linear congruential generator): the test is the same on every run.
    let seed = 20261210;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let pressed = false;
    let seated = true;
    for (let index = 0; index < 40; index++) {
      if (random() < 0.6) {
        pressed = !pressed;
        lab.setParameter('SW1', 'pressed', pressed);
      } else if (seated) {
        const contact = lab.project.wires.find((wire) => wire.kind === 'contact' && wire.from.componentId === lab.component('D1').id && wire.from.pinId === 'cathode');
        lab.session.dispatch({ type: 'connectivity/remove-wire', wireId: (contact as { id: string }).id });
        seated = false;
      } else {
        lab.plug('D1.cathode', 'BB1.e20');
        seated = true;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.floor(random() * 12)));
    }
    await run.waitForResult(pressed && seated ? lit(lab) : dark(lab));
    expect(run.errors).toEqual([]);
    expect(run.states).not.toContain('failed');
    run.session.stop();
    await run.waitForState('stopped');
  }, 60_000);

  it('replaces an engine that does not answer a stop request and runs again afterwards', async () => {
    const lab = await buildReferenceCircuit('Yanıt vermeyen motor');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(2);
    const service = serviceFor(lab, transport, { stopTimeoutMs: 250 });
    const run = start(service, lab, LIVE);
    await run.waitForResult(lit(lab));
    transport.deafen(true);
    run.session.stop();
    await run.waitForState('stopped');
    const final = run.results.at(-1) as SimulationResult;
    expect(final.status).toBe('cancelled');
    expect(final.diagnostics.map((entry) => entry.code)).toContain('SIMULATION_STOP_TIMEOUT');
    expect(final.diagnostics[0]?.message).toMatch(/durdurma isteğine yanıt vermedi/);

    transport.deafen(false);
    const next = start(service, lab, DC);
    await next.waitForState('completed');
    expect(relativeError(ledCurrent(lab, next.results.at(-1) as SimulationResult), LED_CURRENT)).toBeLessThan(1e-3);
    expect(transport.created()).toBe(2);
  }, 30_000);

  it('reports an engine that never accepts the circuit, in Turkish, and recovers', async () => {
    const lab = await buildReferenceCircuit('Yüklenmeyen devre');
    lab.setParameter('SW1', 'pressed', true);
    const transport = loopbackTransport(2);
    const service = serviceFor(lab, transport, { loadTimeoutMs: 300 });
    transport.deafen(true);
    const run = start(service, lab, DC);
    await run.waitForState('failed');
    expect(run.errors).toHaveLength(1);
    expect(run.errors[0]?.code).toBe('SIMULATION_TIMEOUT');
    expect(run.errors[0]?.message).toMatch(/Simülasyon motoru .* yanıt vermedi/);
    expect(service.store.getState().status).toBe('failed');

    transport.deafen(false);
    const next = start(service, lab, DC);
    await next.waitForState('completed');
    expect(next.errors).toEqual([]);
    expect(relativeError(ledCurrent(lab, next.results.at(-1) as SimulationResult), LED_CURRENT)).toBeLessThan(1e-3);
  }, 30_000);
});
