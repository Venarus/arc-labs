/**
 * The most used parts against the documents of their manufacturers. Each part of the library is put into the test
 * circuit of its data sheet and measured there, like on a real bench; what comes out has to lie between the limits
 * of the document, and near its typical value where it names one. docs/PARCA_DOGRULAMA.md is the table of all this;
 * `UPDATE_DATASHEET_TABLE=1 npx vitest run --config tests/vitest.config.ts datasheet` writes it anew.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Lab, simulate, type LabRun } from '../support/lab';
import { workspaceRoot } from '../support/library';

interface Row {
  part: string;
  quantity: string;
  condition: string;
  unit: string;
  min?: number;
  typ?: number;
  max?: number;
  /** How far the measured value may be from the typical one; 0.2 without a word. */
  near?: number;
  source: string;
  measure(): Promise<number>;
}

let base: Lab;
beforeAll(async () => {
  base = await Lab.create('Veri sayfası', { expansions: true });
});

const bench = (): Lab => {
  const lab = base.fresh();
  lab.session.dispatch({ type: 'project/update-settings', simulation: { temperature: 298.15 } });
  return lab;
};
/** A laboratory supply: holds the voltage, or the current when that is reached first. */
const supply = (lab: Lab, voltage: number, limit = 5): string => lab.add('power-supply-lab', { parameters: { voltage, currentLimit: limit, outputEnabled: true } }).reference;
const resistor = (lab: Lab, resistance: number): string => lab.add('resistor-axial', { parameters: { resistance } }).reference;
const join = (lab: Lab, ...pins: string[]): void => pins.slice(1).forEach((pin) => lab.wire(pins[0] as string, pin));

/** Voltage of a two-terminal part that carries this current. */
async function voltageAt(definitionId: string, plus: string, minus: string, current: number, parameters = {}): Promise<number> {
  const lab = bench();
  const part = lab.add(definitionId, { parameters }).reference;
  const source = supply(lab, 20, current);
  join(lab, `${source}.pos`, `${part}.${plus}`);
  join(lab, `${source}.neg`, `${part}.${minus}`);
  const run = await simulate(lab);
  return run.voltageBetween(`${part}.${plus}`, `${part}.${minus}`);
}

/** Finds the resistance that brings a measured value to the wanted one (the value falls with the resistance). */
async function tuned(wanted: number, low: number, high: number, trial: (resistance: number) => Promise<number>): Promise<void> {
  for (let step = 0; step < 24; step += 1) {
    const middle = Math.sqrt(low * high);
    const value = Math.abs(await trial(middle));
    if (Math.abs(value / wanted - 1) < 1e-3) return;
    if (value > wanted) low = middle;
    else high = middle;
  }
}

/** Current gain at 1 V between collector and emitter. */
async function gainAt(definitionId: string, collector: number, pnp = false): Promise<number> {
  let gain = Number.NaN;
  await tuned(collector, 10, 1e7, async (resistance) => {
    const lab = bench();
    const q = lab.add(definitionId).reference;
    const [vc, vb, r] = [supply(lab, 1), supply(lab, 5), resistor(lab, resistance)];
    const [plus, minus] = pnp ? ['neg', 'pos'] : ['pos', 'neg'];
    join(lab, `${q}.c`, `${vc}.${plus}`);
    join(lab, `${q}.e`, `${vc}.${minus}`, `${vb}.${minus}`);
    join(lab, `${vb}.${plus}`, `${r}.1`);
    join(lab, `${r}.2`, `${q}.b`);
    const run = await simulate(lab);
    gain = run.current(`${q}.c`) / run.current(`${q}.b`);
    return run.current(`${q}.c`);
  });
  return gain;
}

/** A transistor driven with fixed currents at collector and base. */
async function saturated(definitionId: string, collector: number, basis: number, read: 'c' | 'b', pnp = false): Promise<number> {
  const lab = bench();
  const q = lab.add(definitionId).reference;
  const [vc, vb] = [supply(lab, 10, collector), supply(lab, 10, basis)];
  const [plus, minus] = pnp ? ['neg', 'pos'] : ['pos', 'neg'];
  join(lab, `${q}.c`, `${vc}.${plus}`);
  join(lab, `${q}.b`, `${vb}.${plus}`);
  join(lab, `${q}.e`, `${vc}.${minus}`, `${vb}.${minus}`);
  const run = await simulate(lab);
  return Math.abs(run.voltageBetween(`${q}.${read}`, `${q}.e`));
}

/** Resistance of the open channel. */
async function channel(definitionId: string, gate: number, drain: number, p = false): Promise<number> {
  const lab = bench();
  const m = lab.add(definitionId).reference;
  const [vd, vg] = [supply(lab, 10, drain), supply(lab, gate)];
  const [plus, minus] = p ? ['neg', 'pos'] : ['pos', 'neg'];
  join(lab, `${m}.d`, `${vd}.${plus}`);
  join(lab, `${m}.g`, `${vg}.${plus}`);
  join(lab, `${m}.s`, `${vd}.${minus}`, `${vg}.${minus}`);
  const run = await simulate(lab);
  return Math.abs(run.voltageBetween(`${m}.d`, `${m}.s`) / run.current(`${m}.d`));
}

/** Gate and drain joined, a quarter of a milliampere through the channel. */
async function threshold(definitionId: string, p = false): Promise<number> {
  const lab = bench();
  const m = lab.add(definitionId).reference;
  const [source, r] = [supply(lab, 27), resistor(lab, 100_000)];
  const [plus, minus] = p ? ['neg', 'pos'] : ['pos', 'neg'];
  join(lab, `${source}.${plus}`, `${r}.1`);
  join(lab, `${r}.2`, `${m}.d`, `${m}.g`);
  join(lab, `${source}.${minus}`, `${m}.s`);
  const run = await simulate(lab);
  return Math.abs(run.voltageBetween(`${m}.g`, `${m}.s`));
}

/** An output of a chip that carries a current: into it (positive) or out of it. */
async function outputAt(wire: (lab: Lab) => { output: string; ground: string }, current: number): Promise<number> {
  const lab = bench();
  const { output, ground } = wire(lab);
  if (current !== 0) {
    const load = supply(lab, 30, Math.abs(current));
    join(lab, `${load}.${current > 0 ? 'pos' : 'neg'}`, output);
    join(lab, `${load}.${current > 0 ? 'neg' : 'pos'}`, current > 0 ? ground : lowRail(lab));
  }
  const run = await simulate(lab);
  return run.voltageBetween(output, ground);
}
/** Current drawn out of an output flows through a supply whose plus lies far below ground. */
const lowRail = (lab: Lab): string => {
  const rail = supply(lab, 30);
  join(lab, `${rail}.pos`, 'PS1.neg');
  return `${rail}.neg`;
};

const lm358 = (high: boolean) => (lab: Lab) => {
  const [vcc, vin] = [supply(lab, 5), supply(lab, 1)];
  const u = lab.add('ic-lm358-dip8').reference;
  join(lab, `${vcc}.pos`, `${u}.p8`);
  join(lab, `${vcc}.neg`, `${u}.p4`, `${vin}.neg`, `${u}.${high ? 'p2' : 'p3'}`);
  join(lab, `${vin}.pos`, `${u}.${high ? 'p3' : 'p2'}`);
  const r = resistor(lab, 10_000);
  join(lab, `${u}.p1`, `${r}.1`);
  join(lab, `${vcc}.neg`, `${r}.2`);
  return { output: `${u}.p1`, ground: `${vcc}.neg` };
};
const lm393 = (lab: Lab) => {
  const [vcc, vin] = [supply(lab, 5), supply(lab, 1)];
  const u = lab.add('ic-lm393-dip8').reference;
  join(lab, `${vcc}.pos`, `${u}.p8`);
  join(lab, `${vcc}.neg`, `${u}.p4`, `${vin}.neg`, `${u}.p3`);
  join(lab, `${vin}.pos`, `${u}.p2`);
  return { output: `${u}.p1`, ground: `${vcc}.neg` };
};
/** A 555 whose trigger and threshold are held so that the output is high or low. */
const ne555 = (voltage: number, high: boolean) => (lab: Lab) => {
  const vcc = supply(lab, voltage);
  const u = lab.add('ic-ne555-dip8').reference;
  join(lab, `${vcc}.pos`, `${u}.p8`, `${u}.p4`);
  join(lab, `${vcc}.neg`, `${u}.p1`);
  join(lab, high ? `${vcc}.neg` : `${vcc}.pos`, `${u}.p2`, `${u}.p6`);
  return { output: `${u}.p3`, ground: `${vcc}.neg` };
};
/** Seven segments with the digit 8: every output is high. */
const cd4511 = (lab: Lab) => {
  const vcc = supply(lab, 5);
  const u = lab.add('ntc.dig.cd4511b.dip-16').reference;
  join(lab, `${vcc}.pos`, `${u}.p16`, `${u}.p3`, `${u}.p4`, `${u}.p6`);
  join(lab, `${vcc}.neg`, `${u}.p8`, `${u}.p5`, `${u}.p7`, `${u}.p1`, `${u}.p2`);
  const r = resistor(lab, 1e6);
  join(lab, `${u}.p13`, `${r}.1`);
  join(lab, `${vcc}.neg`, `${r}.2`);
  return { output: `${u}.p13`, ground: `${vcc}.neg` };
};
const uln2003 = (lab: Lab) => {
  const vin = supply(lab, 5);
  const u = lab.add('ic-uln2003a-dip16').reference;
  join(lab, `${vin}.pos`, `${u}.p1`);
  join(lab, `${vin}.neg`, `${u}.p8`);
  return { output: `${u}.p16`, ground: `${vin}.neg` };
};
const quiet = async (wire: (lab: Lab) => { output: string }): Promise<number> => {
  const lab = bench();
  wire(lab);
  const run = await simulate(lab);
  return Math.abs(run.current('PS1.pos'));
};
const single = async (wire: (lab: Lab) => void, read: (run: LabRun) => number): Promise<number> => {
  const lab = bench();
  wire(lab);
  return read(await simulate(lab));
};

const ONSEMI = (number: string): string => `onsemi ${number}`;
const TI = (number: string): string => `Texas Instruments ${number}`;

const ROWS: Row[] = [
  { part: '1N4148', quantity: 'iletim gerilimi', condition: 'I_F = 10 mA', unit: 'V', max: 1, source: 'Vishay 81857', measure: () => voltageAt('diode-signal-1n4148', 'anode', 'cathode', 0.01) },
  { part: '1N4007', quantity: 'iletim gerilimi', condition: 'I_F = 1 A', unit: 'V', max: 1.1, source: 'Vishay 88503', measure: () => voltageAt('diode-rectifier-1n4007', 'anode', 'cathode', 1) },
  { part: '1N5819', quantity: 'iletim gerilimi', condition: 'I_F = 0,1 A', unit: 'V', max: 0.34, source: ONSEMI('1N5817/D'), measure: () => voltageAt('diode-schottky-1n5819', 'anode', 'cathode', 0.1) },
  { part: '1N5819', quantity: 'iletim gerilimi', condition: 'I_F = 1 A', unit: 'V', max: 0.6, source: ONSEMI('1N5817/D'), measure: () => voltageAt('diode-schottky-1n5819', 'anode', 'cathode', 1) },
  { part: '1N5819', quantity: 'iletim gerilimi', condition: 'I_F = 3 A', unit: 'V', max: 0.9, source: ONSEMI('1N5817/D'), measure: () => voltageAt('diode-schottky-1n5819', 'anode', 'cathode', 3) },
  { part: '1N5822', quantity: 'iletim gerilimi', condition: 'I_F = 3 A', unit: 'V', max: 0.525, source: ONSEMI('1N5820/D'), measure: () => voltageAt('ntc.dsc.1n582x.do-201ad', 'p2', 'p1', 3) },
  { part: '1N4733A', quantity: 'Zener gerilimi', condition: 'I_Z = 49 mA', unit: 'V', min: 4.845, typ: 5.1, max: 5.355, source: 'Vishay 85816', measure: () => voltageAt('diode-zener-1n4733a', 'cathode', 'anode', 0.049) },
  { part: 'DB107', quantity: 'bir diyodun gerilimi', condition: 'I_F = 1 A', unit: 'V', max: 1.1, source: 'Diodes Inc. DS21211', measure: async () => (await single((lab) => {
    const [d, source, r] = [lab.add('bridge-rectifier-db107').reference, supply(lab, 20, 1), resistor(lab, 1)];
    join(lab, `${source}.pos`, `${d}.ac1`);
    join(lab, `${source}.neg`, `${d}.ac2`);
    join(lab, `${d}.pos`, `${r}.1`);
    join(lab, `${d}.neg`, `${r}.2`);
  }, (run) => run.voltageBetween('PS1.pos', 'PS1.neg') - run.voltageBetween('R1.1', 'R1.2'))) / 2 },
  { part: 'LED 5 mm, kırmızı', quantity: 'iletim gerilimi', condition: 'I_F = 10 mA', unit: 'V', typ: 1.9, max: 2.3, source: 'Kingbright WP7113ID', measure: () => voltageAt('led-5mm', 'anode', 'cathode', 0.01) },
  { part: 'RGB LED 5 mm, kırmızı', quantity: 'iletim gerilimi', condition: 'I_F = 20 mA', unit: 'V', typ: 1.9, max: 2.5, source: 'Kingbright WP154A4SUREQBFZGC', measure: () => voltageAt('led-rgb-5mm', 'red', 'common', 0.02) },
  { part: 'RGB LED 5 mm, mavi', quantity: 'iletim gerilimi', condition: 'I_F = 20 mA', unit: 'V', typ: 3.3, max: 4, source: 'Kingbright WP154A4SUREQBFZGC', measure: () => voltageAt('led-rgb-5mm', 'blue', 'common', 0.02) },
  { part: 'Yedi parçalı gösterge', quantity: 'bir parçanın gerilimi', condition: 'I_F = 10 mA', unit: 'V', typ: 1.9, max: 2.3, source: 'Kingbright SC56-11EWA', measure: () => voltageAt('display-7segment-056', 'p7', 'p3', 0.01) },
  ...([[0.0001, 40, undefined], [0.001, 70, undefined], [0.01, 100, 300], [0.05, 60, undefined], [0.1, 30, undefined]] as const).map(([current, min, max]): Row => ({ part: '2N3904', quantity: 'akım kazancı h_FE', condition: `I_C = ${format(current * 1000)} mA, V_CE = 1 V`, unit: '', min, ...(max ? { max } : {}), source: ONSEMI('2N3904/D'), measure: () => gainAt('transistor-npn-2n3904', current) })),
  { part: '2N3904', quantity: 'V_CE(sat)', condition: 'I_C = 10 mA, I_B = 1 mA', unit: 'V', max: 0.2, source: ONSEMI('2N3904/D'), measure: () => saturated('transistor-npn-2n3904', 0.01, 0.001, 'c') },
  { part: '2N3904', quantity: 'V_BE(sat)', condition: 'I_C = 10 mA, I_B = 1 mA', unit: 'V', min: 0.65, max: 0.85, source: ONSEMI('2N3904/D'), measure: () => saturated('transistor-npn-2n3904', 0.01, 0.001, 'b') },
  ...([[0.001, 80, undefined], [0.01, 100, 300], [0.05, 60, undefined], [0.1, 30, undefined]] as const).map(([current, min, max]): Row => ({ part: '2N3906', quantity: 'akım kazancı h_FE', condition: `I_C = ${format(current * 1000)} mA, V_CE = 1 V`, unit: '', min, ...(max ? { max } : {}), source: ONSEMI('2N3906/D'), measure: () => gainAt('transistor-pnp-2n3906', current, true) })),
  { part: '2N3906', quantity: 'V_CE(sat)', condition: 'I_C = 10 mA, I_B = 1 mA', unit: 'V', max: 0.25, source: ONSEMI('2N3906/D'), measure: () => saturated('transistor-pnp-2n3906', 0.01, 0.001, 'c', true) },
  { part: '2N5457', quantity: 'I_DSS', condition: 'V_DS = 15 V, V_GS = 0', unit: 'mA', min: 1, typ: 3, max: 5, source: ONSEMI('2N5457/D'), measure: () => single((lab) => {
    const [j, source] = [lab.add('jfet-n-2n5457').reference, supply(lab, 15)];
    join(lab, `${source}.pos`, `${j}.d`);
    join(lab, `${source}.neg`, `${j}.s`, `${j}.g`);
  }, (run) => Math.abs(run.current('PS1.pos')) * 1000) },
  { part: 'IRLZ44N', quantity: 'eşik gerilimi V_GS(th)', condition: 'V_DS = V_GS, I_D ≈ 250 µA', unit: 'V', min: 1, max: 2, source: 'Infineon PD-91328', measure: () => threshold('mosfet-n-irlz44n') },
  ...([[10, 22], [5, 25], [4, 35]] as const).map(([gate, max]): Row => ({ part: 'IRLZ44N', quantity: 'kanal direnci R_DS(on)', condition: `V_GS = ${gate} V, I_D = 5 A`, unit: 'mΩ', max, source: 'Infineon PD-91328', measure: async () => (await channel('mosfet-n-irlz44n', gate, 5)) * 1000 })),
  { part: 'IRF9540N', quantity: 'eşik gerilimi V_GS(th), büyüklüğü', condition: 'V_DS = V_GS, I_D ≈ 250 µA', unit: 'V', min: 2, max: 4, source: 'International Rectifier PD-91437B', measure: () => threshold('mosfet-p-irf9540n', true) },
  { part: 'IRF9540N', quantity: 'kanal direnci R_DS(on)', condition: 'V_GS = −10 V, I_D = −5 A', unit: 'mΩ', max: 117, source: 'International Rectifier PD-91437B', measure: async () => (await channel('mosfet-p-irf9540n', 10, 5, true)) * 1000 },
  { part: 'LM358', quantity: 'en yüksek çıkış: beslemeden fark', condition: 'V_S = 5 V, R_L = 10 kΩ', unit: 'V', typ: 1.5, source: TI('SLOS068AB'), measure: async () => 5 - (await outputAt(lm358(true), 0)) },
  { part: 'LM358', quantity: 'en düşük çıkış', condition: 'V_S = 5 V, R_L = 10 kΩ', unit: 'mV', max: 20.5, source: TI('SLOS068AB'), measure: async () => (await outputAt(lm358(false), 0)) * 1000 },
  { part: 'LM393', quantity: 'alçak çıkış gerilimi', condition: 'I_OL = 4 mA', unit: 'mV', typ: 130, max: 400, near: 0.6, source: TI('SLCS005AH'), measure: async () => (await outputAt(lm393, 0.004)) * 1000 },
  { part: 'NE555', quantity: 'boştaki akım', condition: 'V_CC = 5 V, çıkış alçak', unit: 'mA', typ: 3, max: 6, near: 0.35, source: TI('SLFS022K'), measure: async () => (await quiet(ne555(5, false))) * 1000 },
  { part: 'NE555', quantity: 'yüksek çıkış gerilimi', condition: 'V_CC = 15 V, 100 mA verirken', unit: 'V', min: 12.75, typ: 13.3, source: TI('SLFS022K'), measure: () => outputAt(ne555(15, true), -0.1) },
  { part: 'NE555', quantity: 'yüksek çıkış gerilimi', condition: 'V_CC = 5 V, 100 mA verirken', unit: 'V', min: 2.75, typ: 3.3, source: TI('SLFS022K'), measure: () => outputAt(ne555(5, true), -0.1) },
  { part: 'NE555', quantity: 'alçak çıkış gerilimi', condition: 'V_CC = 15 V, 10 mA çekerken', unit: 'V', typ: 0.1, max: 0.25, near: 1, source: TI('SLFS022K'), measure: () => outputAt(ne555(15, false), 0.01) },
  ...([[0.1, 0.9, 1.1], [0.2, 1, 1.3], [0.35, 1.2, 1.6]] as const).map(([current, typ, max]): Row => ({ part: 'ULN2003A', quantity: 'V_CE(sat)', condition: `I_C = ${current * 1000} mA, V_I = 5 V`, unit: 'V', typ, max, source: TI('SLRS027T'), measure: () => outputAt(uln2003, current) })),
  ...([[0, 4.55], [0.01, 4.1], [0.025, 3.55]] as const).map(([current, typ]): Row => ({ part: 'CD4511B', quantity: 'yüksek çıkış gerilimi', condition: `V_DD = 5 V, ${current === 0 ? 'boşta' : `${current * 1000} mA verirken`}`, unit: 'V', typ, near: 0.03, source: TI('SCHS072B'), measure: () => outputAt(cd4511, -current) })),
  { part: 'PC817', quantity: 'LED gerilimi', condition: 'I_F = 20 mA', unit: 'V', typ: 1.2, max: 1.4, source: 'Sharp PC817XxNSZ1B', measure: () => voltageAt('optocoupler-pc817', 'p1', 'p2', 0.02) },
  { part: 'PC817', quantity: 'akım aktarma oranı', condition: 'I_F = 5 mA, V_CE = 5 V', unit: '%', min: 50, max: 600, source: 'Sharp PC817XxNSZ1B', measure: () => single((lab) => {
    const [vce, led] = [supply(lab, 5), supply(lab, 10, 0.005)];
    const u = lab.add('optocoupler-pc817').reference;
    join(lab, `${led}.pos`, `${u}.p1`);
    join(lab, `${led}.neg`, `${u}.p2`, `${vce}.neg`, `${u}.p3`);
    join(lab, `${vce}.pos`, `${u}.p4`);
  }, (run) => (Math.abs(run.current('PS1.pos')) / 0.005) * 100) },
  { part: 'BPW34', quantity: 'ışık akımı', condition: 'E_A = 1000 lx, V_R = 5 V', unit: 'µA', typ: 75, source: 'Vishay 81521', measure: () => single((lab) => {
    const [d, source] = [lab.add('photodiode-bpw34', { parameters: { illuminance: 1000 } }).reference, supply(lab, 5)];
    join(lab, `${source}.pos`, `${d}.cathode`);
    join(lab, `${source}.neg`, `${d}.anode`);
  }, (run) => Math.abs(run.current('PS1.pos')) * 1e6) },
  { part: 'GL5528', quantity: 'direnç', condition: '10 lx', unit: 'kΩ', min: 8, max: 20, source: 'GL5528 (SparkFun SEN-09088)', measure: async () => (await voltageAt('photoresistor-gl5528', '1', '2', 0.001, { illuminance: 10 })) },
  { part: 'NTC 10 kΩ (B = 3977)', quantity: 'direnç', condition: '25 °C', unit: 'kΩ', typ: 10, near: 0.02, source: 'Vishay 29049 (NTCLE100E3103)', measure: async () => (await voltageAt('thermistor-ntc-10k', '1', '2', 0.001, { temperature: 25 })) },
  { part: 'Röle SRD-05VDC-SL-C', quantity: 'bobin akımı', condition: '5 V', unit: 'mA', min: 64.9, typ: 71.4, max: 79.4, source: 'Songle SRD', measure: () => single((lab) => {
    const [k, source] = [lab.add('relay-spdt-5v').reference, supply(lab, 5)];
    join(lab, `${source}.pos`, `${k}.coil1`);
    join(lab, `${source}.neg`, `${k}.coil2`);
  }, (run) => Math.abs(run.current('PS1.pos')) * 1000) },
  { part: '28BYJ-48', quantity: 'bir sargının akımı', condition: '5 V, dururken', unit: 'mA', min: 93.4, typ: 100, max: 107.6, source: 'Kiatronics 28BYJ-48', measure: () => single((lab) => {
    const [m, source] = [lab.add('motor-stepper-28byj48').reference, supply(lab, 5)];
    join(lab, `${source}.pos`, `${m}.red`);
    join(lab, `${source}.neg`, `${m}.blue`);
  }, (run) => Math.abs(run.current('PS1.pos')) * 1000) },
  { part: 'L7805', quantity: 'çıkış gerilimi', condition: 'V_I = 10 V, I_O = 500 mA', unit: 'V', min: 4.8, typ: 5, max: 5.2, source: 'STMicroelectronics L78', measure: () => single((lab) => {
    const [source, u, r] = [supply(lab, 10), lab.add('ntc.pwr.l78xx.to-220').reference, resistor(lab, 10)];
    join(lab, `${source}.pos`, `${u}.p1`);
    join(lab, `${source}.neg`, `${u}.p2`, `${r}.2`);
    join(lab, `${u}.p3`, `${r}.1`);
  }, (run) => run.voltageBetween('R1.1', 'R1.2')) },
  { part: 'LM317', quantity: 'dayanak gerilimi', condition: 'V_I − V_O ≈ 5 V, 10 mA', unit: 'V', min: 1.2, typ: 1.25, max: 1.3, source: TI('SLVS044'), measure: () => single((lab) => {
    const [source, u, r] = [supply(lab, 6.25), lab.add('ntc.pwr.lm317.to-220').reference, resistor(lab, 120)];
    join(lab, `${source}.pos`, `${u}.p3`);
    join(lab, `${source}.neg`, `${u}.p1`, `${r}.2`);
    join(lab, `${u}.p2`, `${r}.1`);
  }, (run) => run.voltageBetween('R1.1', 'R1.2')) },
  ...([[25, 250], [100, 1000]] as const).map(([temperature, typ]): Row => ({ part: 'LM35', quantity: 'çıkış', condition: `${temperature} °C, V_S = 5 V`, unit: 'mV', typ, near: 0.02, source: TI('SNIS159'), measure: () => thermometer('sensor-lm35', temperature) })),
  { part: 'TMP36', quantity: 'çıkış', condition: '25 °C, V_S = 3 V', unit: 'mV', typ: 750, near: 0.02, source: 'Analog Devices TMP35/36/37', measure: () => thermometer('sensor-tmp36', 25, 3) },
];

async function thermometer(definitionId: string, temperature: number, voltage = 5): Promise<number> {
  const lab = bench();
  const source = supply(lab, voltage);
  const u = lab.add(definitionId, { parameters: { temperature } }).reference;
  const r = resistor(lab, 1e6);
  join(lab, `${source}.pos`, `${u}.vs`);
  join(lab, `${source}.neg`, `${u}.gnd`, `${r}.2`);
  join(lab, `${u}.vout`, `${r}.1`);
  return (await simulate(lab)).voltageBetween(`${u}.vout`, `${u}.gnd`) * 1000;
}

function format(value: number | undefined): string {
  if (value === undefined) return '—';
  return Number(value.toPrecision(3)).toString().replace('.', ',');
}

const lines: string[] = [];

describe('parts of the library in the test circuits of their data sheets', () => {
  for (const row of ROWS) {
    it(`${row.part}: ${row.quantity}, ${row.condition}`, async () => {
      const value = await row.measure();
      lines.push(`| ${row.part} | ${row.quantity} | ${row.condition} | ${format(row.min)} | ${format(row.typ)} | ${format(row.max)} | **${format(value)}** ${row.unit} | ${row.source} |`);
      if (row.min !== undefined) expect(value).toBeGreaterThanOrEqual(row.min);
      if (row.max !== undefined) expect(value).toBeLessThanOrEqual(row.max);
      if (row.typ !== undefined) expect(Math.abs(value / row.typ - 1), `${value} ≈ ${row.typ}`).toBeLessThanOrEqual(row.near ?? 0.2);
    });
  }
});

const TABLE = path.join(workspaceRoot, 'docs', 'PARCA_DOGRULAMA.md');
const [BEGIN, END] = ['<!-- ölçümler: tests/accuracy/datasheet.test.ts -->', '<!-- ölçümlerin sonu -->'];
const written = (): string => [BEGIN, '| Parça | Büyüklük | Koşul | En az | Tipik | En çok | Arc Labs | Belge |', '| --- | --- | --- | --- | --- | --- | --- | --- |', ...lines, END].join('\n');

afterAll(() => {
  if (process.env.UPDATE_DATASHEET_TABLE !== '1' || lines.length !== ROWS.length) return;
  const document = readFileSync(TABLE, 'utf8');
  writeFileSync(TABLE, `${document.slice(0, document.indexOf(BEGIN))}${written()}${document.slice(document.indexOf(END) + END.length)}`, 'utf8');
});

it.skipIf(process.env.UPDATE_DATASHEET_TABLE === '1')('the table of the documentation shows what was measured', () => {
  if (lines.length === ROWS.length) expect(readFileSync(TABLE, 'utf8').replace(/\r\n/g, '\n')).toContain(written());
});
