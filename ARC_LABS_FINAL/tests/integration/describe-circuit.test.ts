/** Sentences become circuits that do what they say: parts, wiring and program are simulated together. */
import { beforeAll, describe, expect, it } from 'vitest';
import { checkBoardSketch, createSimulationEngine } from '@notreda/simulation';
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import type { ParameterValue, Project } from '@notreda/shared';
import { describeCircuit, EXAMPLES, understand } from '../../apps/desktop/src/integration/assistant/describe';
import { assembleCircuit } from '../../apps/desktop/src/integration/build/assemble';
import { liveInput, planRun } from '../../apps/desktop/src/integration/simulation/runPlan';
import { readSimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { loadFullLibrary, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});
const resolve = (id: string) => library.resolver(id);

function build(sentence: string, language: 'tr' | 'en' = 'tr'): Project {
  const proposal = describeCircuit(sentence, language);
  if (!proposal) throw new Error(`Not understood: ${sentence}`);
  expect(checkBoardSketch('arduino-uno', proposal.plan.sketches?.A1 ?? ''), proposal.plan.sketches?.A1).toEqual([]);
  const { project, dropped } = assembleCircuit(proposal.plan, { appVersion: '0.0.0', resolve });
  expect(dropped, sentence).toEqual([]);
  return project;
}

type Snapshot = Record<string, { state?: Record<string, any>; visual?: Record<string, any> }>;
/** Runs a project live; at the given times parts are changed, and what the parts do is noted. */
async function watch(project: Project, steps: readonly { at: number; set?: Record<string, Record<string, ParameterValue>>; see?: string }[], seconds: number): Promise<Record<string, (reference: string) => { state: Record<string, any>; visual: Record<string, any> }>> {
  const { request } = buildSimulationRequest(project, resolve);
  const plan = planRun(request, readSimulationSettings(project), 'interactive');
  const engine = createSimulationEngine({ locale: 'tr' }) as any;
  expect((await engine.loadProject(plan.circuit.project)).ok).toBe(true);
  const idOf = (reference: string): string => project.components.find((component) => component.reference === reference)?.id ?? '';
  const seen: Record<string, Snapshot> = {};
  const left = [...steps];
  await new Promise<void>((finish, fail) => {
    const handle = engine.start({ ...plan.circuit.request, progressIntervalMs: 30 });
    handle.onProgress((progress: any) => {
      while (left[0] && progress.simulationTime >= left[0].at) {
        const step = left.shift() as (typeof steps)[number];
        for (const [reference, parameters] of Object.entries(step.set ?? {})) handle.setComponentState(idOf(reference), liveInput(plan.circuit, idOf(reference), parameters));
        if (step.see) seen[step.see] = structuredClone(progress.components);
      }
      if (progress.simulationTime >= seconds || (left.length === 0 && steps.some((step) => step.see))) handle.cancel();
    });
    handle.result.then((result: any) => (result.status === 'cancelled' || result.status === 'completed' ? finish() : fail(new Error(JSON.stringify(result.diagnostics)))), fail);
  });
  return Object.fromEntries(Object.entries(seen).map(([name, components]) => [name, (reference: string) => ({ state: components[idOf(reference)]?.state ?? {}, visual: components[idOf(reference)]?.visual ?? {} })]));
}

describe('what a sentence says', () => {
  const read = (sentence: string) => {
    const wanted = understand(sentence);
    return wanted && `${wanted.inputs.map(({ kind, sense, limit, given }) => `${kind}${sense === 'on' ? '' : sense === 'above' ? '>' : '<'}${given ? limit : ''}`).join(wanted.any ? '|' : '&')} → ${wanted.outputs.join('+')}${wanted.follows ? ' ~' : ''}${wanted.toggles ? ' toggle' : ''}${wanted.hold === null ? '' : ` ${wanted.hold}s`}`;
  };
  it('in Turkish', () => {
    const table: Record<string, string> = {
      'karanlıkta yanan lamba yap': 'light< → led',
      'KARANLIKTA YANAN LAMBA': 'light< → led',
      'Hava kararınca LED yansın': 'light< → led',
      'Butona basınca LED yansın': 'button → led',
      'Butona her basışta lamba yansın sönsün': 'button → led toggle',
      '20 cm’den yakına gelince öten park sensörü': 'distance<20 → buzzer',
      'mesafe 1,5 cm altına düşünce alarm çalsın': 'distance<1.5 → buzzer',
      'Sıcaklık 30 dereceyi geçince fan çalışsın': 'temperature>30 → motor',
      'soğukta kırmızı led yansın': 'temperature< → led',
      'Sıcaklığı ekranda göster': 'temperature> → oled',
      'sıcaklık ve nemi LCD ekranda göster': 'temperature>&humidity> → lcd',
      'Potansiyometreyle servo kontrolü': 'knob> → servo ~',
      'potansiyometre ile led parlaklığını ayarla': 'knob> → led ~',
      'Hareket olunca lamba 10 saniye açık kalsın': 'motion → led 10s',
      'hareket veya ses olunca alarm': 'motion|sound → buzzer',
      'Toprak kuruyunca pompa çalışsın': 'soil< → motor',
      'gaz kaçağında siren çalsın': 'gas> → buzzer',
      'yangın alarmı': 'flame → buzzer',
      'yağmur yağınca kapıyı kapat': 'water> → servo',
      'trafik lambası yap': ' → traffic',
      'renkli led şerit yansın': ' → strip',
      '2 saniyede bir yanıp sönen mavi led': ' → led',
      'alkışlayınca röle çeksin': 'sound → relay',
    };
    expect(Object.fromEntries(Object.keys(table).map((sentence) => [sentence, read(sentence)]))).toEqual(table);
    expect(read('merhaba nasılsın')).toBeNull();
    expect(read('')).toBeNull();
  });
  it('in English', () => {
    const table: Record<string, string> = {
      'A night light that comes on in the dark': 'light< → led',
      'Beep when something is closer than 20 cm': 'distance<20 → buzzer',
      'Run a fan when the temperature is above 30 degrees': 'temperature>30 → motor',
      'Control a servo with a potentiometer': 'knob> → servo ~',
      'Turn on the light for 5 seconds when someone moves near': 'distance<&motion → led 5s',
      'Show the temperature on an OLED': 'temperature> → oled',
      'Toggle a lamp with a button': 'button → led toggle',
    };
    expect(Object.fromEntries(Object.keys(table).map((sentence) => [sentence, read(sentence)]))).toEqual(table);
  });
});

describe('the circuits of the sentences', () => {
  it('all example sentences become circuits whose programs are correct, in both languages', () => {
    for (const language of ['tr', 'en'] as const) {
      for (const sentence of [...EXAMPLES[language], ...(language === 'tr' ? ['trafik lambası', 'gaz veya yangın olunca siren çalsın ve kırmızı led yansın', 'renkli led ile sıcaklığa göre renk', 'alkışlayınca röle çeksin', 'sıcaklık ve nemi LCD ekranda göster', 'su seviyesi yükselince servo kapağı aç', 'led', 'butona her basışta fan çalışsın'] : ['traffic light', 'show the distance on the lcd', 'smoke alarm with a red lamp'])]) build(sentence, language);
    }
  }, 60_000);

  it('the lamp comes on in the dark', async () => {
    const seen = await watch(build('Karanlıkta yanan lamba yap'), [{ at: 0.3, see: 'day' }, { at: 0.35, set: { S1: { illuminance: 1 } } }, { at: 0.8, see: 'night' }], 5);
    expect(seen.day?.('D1').visual.ledIntensity).toBeLessThan(0.01);
    expect(seen.night?.('D1').visual.ledIntensity).toBeGreaterThan(0.3);
  }, 60_000);

  it('the park sensor beeps below its distance', async () => {
    const seen = await watch(build('20 cm’den yakına gelince öten park sensörü'), [{ at: 0.4, see: 'far' }, { at: 0.45, set: { S1: { distance: 0.12 } } }, { at: 1, see: 'near' }], 5);
    expect(seen.far?.('BZ1').visual.buzzerActive).toBeFalsy();
    expect(seen.near?.('BZ1').visual.buzzerActive).toBe(true);
  }, 60_000);

  it('the fan runs above 30 °C', async () => {
    const seen = await watch(build('Sıcaklık 30 dereceyi geçince fan çalışsın'), [{ at: 1, see: 'cool' }, { at: 1.1, set: { S1: { temperature: 34 } } }, { at: 6.5, see: 'hot' }], 12);
    expect(Math.abs(seen.cool?.('M1').visual.motorSpeed ?? 0)).toBeLessThan(5);
    expect(Math.abs(seen.hot?.('M1').visual.motorSpeed ?? 0)).toBeGreaterThan(100);
  }, 120_000);

  it('the servo follows the potentiometer, a button switches over, the light stays on for a while', async () => {
    const servo = await watch(build('Potansiyometreyle servo kontrolü'), [{ at: 0.1, set: { RV1: { position: 0 } } }, { at: 1, see: 'low' }, { at: 1.05, set: { RV1: { position: 100 } } }, { at: 2.5, see: 'high' }], 5);
    expect(servo.high?.('M1').state.angleDeg - servo.low?.('M1').state.angleDeg).toBeGreaterThan(120);
    const toggled = await watch(build('Butona her basışta lamba yansın sönsün'), [{ at: 0.2, set: { SW1: { pressed: true } } }, { at: 0.4, set: { SW1: { pressed: false } } }, { at: 0.7, see: 'once' }, { at: 0.75, set: { SW1: { pressed: true } } }, { at: 0.95, set: { SW1: { pressed: false } } }, { at: 1.2, see: 'twice' }], 5);
    expect(toggled.once?.('D1').visual.ledIntensity).toBeGreaterThan(0.3);
    expect(toggled.twice?.('D1').visual.ledIntensity).toBeLessThan(0.01);
    const held = await watch(build('Butona basınca led 1 saniye yansın'), [{ at: 0.2, set: { SW1: { pressed: true } } }, { at: 0.35, set: { SW1: { pressed: false } } }, { at: 0.9, see: 'still' }, { at: 1.9, see: 'after' }], 5);
    expect(held.still?.('D1').visual.ledIntensity).toBeGreaterThan(0.3);
    expect(held.after?.('D1').visual.ledIntensity).toBeLessThan(0.01);
  }, 120_000);

  it('the displays show the value', async () => {
    const lcd = await watch(build('sıcaklığı LCD ekranda göster'), [{ at: 4.5, see: 'shown' }], 8);
    expect(String(lcd.shown?.('U2').state.displayText)).toMatch(/Sicaklik: 25\.0 C/);
    const oled = await watch(build('mesafeyi ekranda göster'), [{ at: 1, see: 'shown' }], 5);
    expect(oled.shown?.('U1').visual.screen?.data).toMatch(/[^A]{8}/);
  }, 120_000);
});
