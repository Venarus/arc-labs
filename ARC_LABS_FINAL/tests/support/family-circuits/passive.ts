/**
 * Reference circuits of the passive families of the expansion packages: resistors, capacitors,
 * inductors, potentiometers, thermistors, fuses, resistor networks, crystals, batteries, speakers
 * and piezo elements. Every circuit has a closed-form solution; the values come from the binding of
 * the part under test (tests/support/families.ts), never from the engine.
 */
import type { SimulationAnalysis } from '@notreda/shared';
import { expect } from 'vitest';
import { Bench, FamilyPart, sampleAt, type FamilyRecorder } from '../families';
import { Lab, simulate } from '../lab';

export interface FamilyRecipe {
  /** Name of the reference circuit in the accuracy report. */
  circuit: string;
  run(part: FamilyPart, recorder: FamilyRecorder): Promise<void>;
}

const SUPPLY = 5;
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

const resistor: FamilyRecipe = {
  circuit: 'Direnç: 1 kΩ ile gerilim bölücü',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: SUPPLY });
    const resistance = bench.number('resistance');
    const series = 1000;
    bench.resistor(bench.high, bench.pin('a'), series);
    bench.wire(bench.pin('b'), bench.low);
    const run = await bench.dc();
    const source = run.voltageBetween(bench.high, bench.low);
    // A zero-ohm link is a milliohm: its microvolts are compared in volts, everything else relatively.
    const small = resistance < 1;
    recorder.check({
      circuit: this.circuit,
      quantity: small ? 'Köprü üzerindeki gerilim' : 'Direnç üzerindeki gerilim',
      unit: 'V',
      reference: 'V·R/(R + 1 kΩ)',
      part: part.id,
      expected: (source * resistance) / (resistance + series),
      actual: run.voltageBetween(bench.pin('a'), bench.pin('b')),
      tolerance: small ? 1e-9 : 1e-6,
      absolute: small,
    });
  },
};

const capacitor: FamilyRecipe = {
  circuit: 'Kondansatör: seri dirençle şarj (boş başlangıç)',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: SUPPLY });
    const capacitance = bench.number('capacitance');
    const esr = bench.number('esr');
    const series = clamp(1e-3 / capacitance, 100, 1e6);
    bench.resistor(bench.high, bench.pin('pos'), series);
    bench.wire(bench.pin('neg'), bench.low);
    const tau = (series + esr) * capacitance;
    const run = await bench.transient(2.05 * tau, tau / 100, true);
    const times = run.result.sweep?.values ?? [];
    for (const multiple of [1, 2]) {
      const index = sampleAt(run, multiple * tau);
      const time = times[index] as number;
      const source = run.voltageBetween(bench.high, bench.low, index);
      // Across the terminals: the capacitor voltage plus the drop across its series resistance.
      recorder.check({
        circuit: this.circuit,
        quantity: `Uç gerilimi, t = ${multiple}·τ`,
        unit: 'V',
        reference: 'V·(1 − R/(R+ESR)·e^(−t/τ)), τ = (R+ESR)·C',
        part: part.id,
        expected: source * (1 - (series / (series + esr)) * Math.exp(-time / tau)),
        actual: run.voltageBetween(bench.pin('pos'), bench.pin('neg'), index),
        tolerance: 2e-3,
      });
    }
  },
};

const inductor: FamilyRecipe = {
  circuit: 'Bobin: seri dirençle akımın yükselişi (akımsız başlangıç)',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: SUPPLY });
    const inductance = bench.number('inductance');
    const winding = bench.number('seriesResistance');
    const series = 100;
    const shunt = bench.resistor(bench.high, bench.pin('a'), series);
    bench.wire(bench.pin('b'), bench.low);
    const tau = inductance / (series + winding);
    const run = await bench.transient(2.05 * tau, tau / 100, true);
    const times = run.result.sweep?.values ?? [];
    for (const multiple of [1, 2]) {
      const index = sampleAt(run, multiple * tau);
      const time = times[index] as number;
      const source = run.voltageBetween(bench.high, bench.low, index);
      recorder.check({
        circuit: this.circuit,
        quantity: `Akım, t = ${multiple}·τ`,
        unit: 'A',
        reference: 'V/(R+R_sargı)·(1 − e^(−t/τ)), τ = L/(R+R_sargı)',
        part: part.id,
        expected: (source / (series + winding)) * (1 - Math.exp(-time / tau)),
        actual: run.voltageBetween(`${shunt}.1`, `${shunt}.2`, index) / series,
        tolerance: 2e-3,
      });
    }
  },
};

const potentiometer: FamilyRecipe = {
  circuit: 'Potansiyometre: 100 kΩ yüklü bölücü',
  async run(part, recorder) {
    const load = 100e3;
    for (const position of [0.25, 0.75]) {
      const bench = await Bench.create(part, { supply: SUPPLY, set: { position } });
      const total = bench.number('resistance');
      const minimum = bench.number('minimumResistance');
      bench.wire(bench.high, bench.pin('a'));
      bench.wire(bench.pin('b'), bench.low);
      bench.resistor(bench.pin('wiper'), bench.low, load);
      const run = await bench.dc();
      const source = run.voltageBetween(bench.high, bench.low);
      // Position 0 puts the wiper on end "a": the track between "a" and the wiper grows with the position.
      const upper = Math.max(minimum, total * position);
      const lower = Math.max(minimum, total * (1 - position));
      const loaded = (lower * load) / (lower + load);
      recorder.check({
        circuit: this.circuit,
        quantity: `Orta uç gerilimi, konum ${position}`,
        unit: 'V',
        reference: 'V·(R_alt‖R_yük)/(R_üst + R_alt‖R_yük)',
        part: part.id,
        expected: (source * loaded) / (upper + loaded),
        actual: run.voltageBetween(bench.pin('wiper'), bench.low),
        tolerance: 1e-6,
      });
    }
  },
};

const thermistor: FamilyRecipe = {
  circuit: 'NTC termistör: 1 kΩ ile bölücü, 25 °C ve 60 °C',
  async run(part, recorder) {
    const input = Object.entries(part.binding.environment ?? {}).find(([, name]) => name === 'temperatureC')?.[0];
    expect(input, `${part.id}: the temperature of the thermistor must be adjustable`).toBeDefined();
    for (const celsius of [25, 60]) {
      const bench = await Bench.create(part, { supply: SUPPLY });
      bench.lab.setParameter('DUT', input as string, celsius);
      const series = 1000;
      bench.resistor(bench.high, bench.pin('a'), series);
      bench.wire(bench.pin('b'), bench.low);
      const run = await bench.dc();
      const source = run.voltageBetween(bench.high, bench.low);
      const reference = bench.number('referenceTemperature') + 273.15;
      const resistance = bench.number('resistance25') * Math.exp(bench.number('beta') * (1 / (celsius + 273.15) - 1 / reference));
      recorder.check({
        circuit: this.circuit,
        quantity: `Termistör gerilimi, ${celsius} °C`,
        unit: 'V',
        reference: 'R = R₂₅·e^(β·(1/T − 1/T₀)); V·R/(R + 1 kΩ)',
        part: part.id,
        expected: (source * resistance) / (resistance + series),
        actual: run.voltageBetween(bench.pin('a'), bench.pin('b')),
        tolerance: 1e-6,
      });
    }
  },
};

/** A fuse below its rated current (a small resistance) and in continuous overload (open). */
const fuse: FamilyRecipe = {
  circuit: 'Sigorta: anma akımının yarısında iletim, sürekli aşırı akımda açma',
  async run(part, recorder) {
    // Below the rated current: half of it, at most 2 A.
    const intact = await Bench.create(part, { supply: SUPPLY });
    const rated = intact.number('ratedCurrent');
    const cold = (intact.value('coldResistance') as number | undefined) ?? 0.1 / rated;
    const series = clamp(SUPPLY / Math.min(0.5 * rated, 2), 2.5, 10e6);
    intact.resistor(intact.high, intact.pin('a'), series);
    intact.wire(intact.pin('b'), intact.low);
    const carrying = await intact.dc();
    const source = carrying.voltageBetween(intact.high, intact.low);
    recorder.check({
      circuit: this.circuit,
      quantity: 'Sağlam sigortanın gerilim düşümü',
      unit: 'V',
      reference: 'V·R_soğuk/(R + R_soğuk), R_soğuk = 0,1 V / I_anma',
      part: part.id,
      expected: (source * cold) / (series + cold),
      actual: carrying.voltageBetween(intact.pin('a'), intact.pin('b')),
      tolerance: 1e-6,
    });

    // Continuous overload: 1.5 times the current that opens the fuse. The supply delivers 5 A at
    // most, so a larger fuse is tested with its rated current set to 0.5 A (the parameter is editable).
    const adjustable = part.parameterFor('ratedCurrent') !== undefined;
    const reduce = rated * intact.number('blowFactor') * 1.5 > 4.5;
    if (reduce && !adjustable) return;
    const blown = await Bench.create(part, { supply: SUPPLY, ...(reduce ? { set: { ratedCurrent: 0.5 } } : {}) });
    const overload = blown.number('ratedCurrent') * blown.number('blowFactor') * 1.5;
    const limiter = SUPPLY / overload;
    blown.resistor(blown.high, blown.pin('a'), limiter);
    blown.wire(blown.pin('b'), blown.low);
    const opened = await blown.dc();
    const open = blown.number('openResistance');
    const supply = opened.voltageBetween(blown.high, blown.low);
    recorder.check({
      circuit: this.circuit,
      quantity: 'Açmış sigortanın üzerindeki gerilim',
      unit: 'V',
      reference: 'V·R_açık/(R + R_açık)',
      part: part.id,
      expected: (supply * open) / (limiter + open),
      actual: opened.voltageBetween(blown.pin('a'), blown.pin('b')),
      tolerance: 1e-6,
    });
  },
};

const bussedNetwork: FamilyRecipe = {
  circuit: 'Ortak uçlu direnç ağı: bütün dirençler paralel, 1 kΩ ile bölücü',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: SUPPLY });
    const elements = Object.keys(part.binding.pinMap).filter((pin) => /^r\d+$/.test(pin));
    expect(elements.length, part.id).toBeGreaterThanOrEqual(2);
    const resistance = bench.number('resistance');
    const series = 1000;
    bench.wire(bench.high, bench.pin('com'));
    const [first, ...others] = elements.map((pin) => bench.pin(pin)) as [string, ...string[]];
    bench.tie(others, first);
    bench.resistor(first, bench.low, series);
    const run = await bench.dc();
    const source = run.voltageBetween(bench.high, bench.low);
    const parallel = resistance / elements.length;
    recorder.check({
      circuit: this.circuit,
      quantity: 'Ağın üzerindeki gerilim',
      unit: 'V',
      reference: 'V·(R/n)/(R/n + 1 kΩ)',
      part: part.id,
      expected: (source * parallel) / (parallel + series),
      actual: run.voltageBetween(bench.pin('com'), first),
      tolerance: 1e-6,
    });
  },
};

const isolatedNetwork: FamilyRecipe = {
  circuit: 'Ayrık dirençli ağ: bütün dirençler seri, 1 kΩ ile bölücü',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: SUPPLY });
    const count = Object.keys(part.binding.pinMap).filter((pin) => /^r\d+a$/.test(pin)).length;
    expect(count, part.id).toBeGreaterThanOrEqual(2);
    const resistance = bench.number('resistance');
    const series = 1000;
    bench.wire(bench.high, bench.pin('r1a'));
    for (let element = 1; element < count; element += 1) bench.wire(bench.pin(`r${element}b`), bench.pin(`r${element + 1}a`));
    bench.resistor(bench.pin(`r${count}b`), bench.low, series);
    const run = await bench.dc();
    const source = run.voltageBetween(bench.high, bench.low);
    const total = count * resistance + series;
    for (let element = 1; element <= count; element += 1) {
      recorder.check({
        circuit: this.circuit,
        quantity: 'Her direncin üzerindeki gerilim',
        unit: 'V',
        reference: 'V·R/(n·R + 1 kΩ)',
        part: part.id,
        expected: (source * resistance) / total,
        actual: run.voltageBetween(bench.pin(`r${element}a`), bench.pin(`r${element}b`)),
        tolerance: 1e-6,
      });
    }
  },
};

/** Magnitude of the impedance of the crystal's equivalent circuit at a frequency, as real and imaginary part. */
function crystalImpedance(frequency: number, values: { series: number; motional: number; shunt: number; resonance: number }): { re: number; im: number } {
  const omega = 2 * Math.PI * frequency;
  const inductance = 1 / ((2 * Math.PI * values.resonance) ** 2 * values.motional);
  // Motional arm R1 + j(ωL1 − 1/(ωC1)) in parallel with the shunt capacitance C0.
  const arm = { re: values.series, im: omega * inductance - 1 / (omega * values.motional) };
  const shunt = { re: 0, im: -1 / (omega * values.shunt) };
  const numerator = { re: arm.re * shunt.re - arm.im * shunt.im, im: arm.re * shunt.im + arm.im * shunt.re };
  const denominator = { re: arm.re + shunt.re, im: arm.im + shunt.im };
  const scale = denominator.re ** 2 + denominator.im ** 2;
  return { re: (numerator.re * denominator.re + numerator.im * denominator.im) / scale, im: (numerator.im * denominator.re - numerator.re * denominator.im) / scale };
}

const crystal: FamilyRecipe = {
  circuit: 'Kristal / rezonatör: 1 kΩ arkasında AC taraması',
  async run(part, recorder) {
    const lab = await Lab.create(part.id, { expansions: true });
    lab.add('battery-9v', { reference: 'BT1' });
    lab.add('resistor-axial', { reference: 'R1', parameters: { resistance: 1000 } });
    lab.add(part.id, { reference: 'DUT' });
    lab.wire('BT1.pos', 'R1.1');
    lab.wire('R1.2', part.pin('a'));
    lab.wire(part.pin('b'), 'BT1.neg');
    const number = (name: string): number => part.value(name) as number;
    const values = { series: number('seriesResistance'), motional: number('motionalCapacitance'), shunt: number('shuntCapacitance'), resonance: number('frequency') };
    const source = 1000 + (new FamilyPart(lab.library.get('battery-9v')).value('internalResistance') as number);
    // One point per decade from a hundredth of the series resonance up to the resonance itself.
    const analysis: SimulationAnalysis = { type: 'ac-sweep', startFrequency: values.resonance / 100, stopFrequency: values.resonance, pointsPerDecade: 1 };
    const output = lab.netOf(part.pin('a'));
    const run = await simulate(lab, analysis, { acInputComponentId: lab.component('BT1').id, ...(output ? { acOutputNetId: output.id } : {}) });
    expect(run.result.status, part.id).toBe('completed');
    expect(run.result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error').map((diagnostic) => diagnostic.code), part.id).toEqual([]);
    const frequencies = run.result.sweep?.values ?? [];
    expect(frequencies.length, part.id).toBeGreaterThanOrEqual(3);
    const amplitude = run.series(part.pin('a'));
    for (const [label, index] of [['rezonansın yüzde biri', 0], ['seri rezonans', frequencies.length - 1]] as const) {
      const z = crystalImpedance(frequencies[index] as number, values);
      // |Z/(R + Z)| for an input of amplitude 1.
      const expected = Math.hypot(z.re, z.im) / Math.hypot(source + z.re, z.im);
      recorder.check({
        circuit: this.circuit,
        quantity: `Kristal üzerindeki genlik (${label})`,
        unit: 'V/V',
        reference: '|Z/(R + Z)|; Z = (R₁ + jωL₁ + 1/(jωC₁)) ‖ 1/(jωC₀)',
        part: part.id,
        expected,
        actual: amplitude[index] as number,
        tolerance: 1e-3,
      });
    }
  },
};

const battery: FamilyRecipe = {
  circuit: 'Pil: 1 kΩ yük',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: null });
    const load = 1000;
    bench.resistor(bench.pin('pos'), bench.pin('neg'), load);
    const run = await bench.dc();
    const internal = bench.number('internalResistance');
    recorder.check({
      circuit: this.circuit,
      quantity: 'Uç gerilimi',
      unit: 'V',
      reference: 'E·R/(R + R_iç)',
      part: part.id,
      expected: (bench.number('voltage') * load) / (load + internal),
      actual: run.voltageBetween(bench.pin('pos'), bench.pin('neg')),
      tolerance: 1e-6,
    });
  },
};

const speaker: FamilyRecipe = {
  circuit: 'Hoparlör: 100 Ω ile bölücü (ses bobininin DC direnci)',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: SUPPLY });
    const series = 100;
    bench.resistor(bench.high, bench.pin('pos'), series);
    bench.wire(bench.pin('neg'), bench.low);
    const run = await bench.dc();
    const source = run.voltageBetween(bench.high, bench.low);
    const coil = bench.number('impedance');
    recorder.check({
      circuit: this.circuit,
      quantity: 'Hoparlör gerilimi',
      unit: 'V',
      reference: 'V·R_bobin/(R_bobin + 100 Ω)',
      part: part.id,
      expected: (source * coil) / (coil + series),
      actual: run.voltageBetween(bench.pin('pos'), bench.pin('neg')),
      tolerance: 1e-6,
    });
  },
};

const piezo: FamilyRecipe = {
  circuit: 'Piezo eleman: 1 MΩ arkasında DC (yalnızca kaçak direnç iletir)',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: SUPPLY });
    const series = 1e6;
    bench.resistor(bench.high, bench.pin('pos'), series);
    bench.wire(bench.pin('neg'), bench.low);
    const run = await bench.dc();
    const source = run.voltageBetween(bench.high, bench.low);
    const leakage = bench.number('leakageResistance');
    recorder.check({
      circuit: this.circuit,
      quantity: 'Eleman gerilimi',
      unit: 'V',
      reference: 'V·R_kaçak/(R_kaçak + 1 MΩ)',
      part: part.id,
      expected: (source * leakage) / (leakage + series),
      actual: run.voltageBetween(bench.pin('pos'), bench.pin('neg')),
      tolerance: 1e-6,
    });
  },
};

/** Model of the engine -> reference circuit of its family. */
export const PASSIVE_RECIPES: Readonly<Record<string, FamilyRecipe>> = {
  resistor,
  capacitor,
  inductor,
  potentiometer,
  thermistor,
  fuse,
  'fuse-resettable': fuse,
  'resistor-network-sip': bussedNetwork,
  'resistor-network-isolated': isolatedNetwork,
  crystal,
  battery,
  speaker,
  'buzzer-passive': piezo,
};
