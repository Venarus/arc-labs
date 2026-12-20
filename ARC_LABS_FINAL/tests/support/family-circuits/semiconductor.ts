/**
 * Reference circuits of the semiconductor families of the expansion packages: diodes, zener and
 * TVS diodes, LEDs, dual diodes, bridge rectifiers, bidirectional clamps, bipolar and Darlington
 * transistors, MOSFETs, JFETs, IGBTs, thyristors and optocouplers.
 *
 * The expected values are computed here from the device law the family model states (Shockley,
 * Gummel-Poon, Shichman-Hodges) with the values of the binding of the part under test - by a
 * closed formula or by bisection of the loop equation, never by the engine.
 */
import { expect } from 'vitest';
import { bisect, thermalVoltage } from '../analytic';
import { Bench, type FamilyPart, type FamilyRecorder } from '../families';
import type { FamilyRecipe } from './passive';

const VT = thermalVoltage(25);

/** A Shockley junction with series resistance: I = Is·(e^(Vj/(n·Vt)) − 1), V = Vj + I·rs. */
interface Junction {
  is: number;
  n: number;
  rs: number;
}

/** Junction that passes through a rated point (forward voltage at a forward current). */
function junctionThrough(forwardVoltage: number, forwardCurrent: number, n: number, rs: number): Junction {
  return { is: forwardCurrent / Math.expm1((forwardVoltage - forwardCurrent * rs) / (n * VT)), n, rs };
}

const junctionVoltage = (current: number, junction: Junction): number => junction.n * VT * Math.log1p(current / junction.is) + current * junction.rs;

/** Current of a source with a series resistance through junctions in series. */
function loopCurrent(source: number, resistance: number, junctions: readonly Junction[]): number {
  return bisect((current) => current * resistance + junctions.reduce((sum, junction) => sum + junctionVoltage(current, junction), 0) - source, 0, source / resistance);
}

/**
 * What the diode families use when the package gives no junction values: the typical parts the
 * engine names as the defaults of its diode models (1N4007, 1N4148, 1N5819).
 */
const FAMILY_JUNCTION: Readonly<Record<string, Junction>> = {
  'diode-rectifier': { is: 3.05e-8, n: 1.9, rs: 0.085 },
  'diode-small-signal': { is: 3.5e-9, n: 1.85, rs: 0.6 },
  'diode-schottky': { is: 1.48e-6, n: 1.05, rs: 0.09 },
};

function diodeJunction(bench: Bench): Junction {
  const family = FAMILY_JUNCTION[bench.part.modelId] as Junction;
  const value = (name: keyof Junction): number => (typeof bench.value(name) === 'number' ? (bench.value(name) as number) : family[name]);
  return { is: value('is'), n: value('n'), rs: value('rs') };
}

const diode: FamilyRecipe = {
  circuit: 'Diyot: 5 V ve 1 kΩ ile ileri ve ters kutuplama',
  async run(part, recorder) {
    const series = 1000;
    const forward = await Bench.create(part, { supply: 5 });
    const junction = diodeJunction(forward);
    forward.resistor(forward.high, forward.pin('anode'), series);
    forward.wire(forward.pin('cathode'), forward.low);
    const conducting = await forward.dc();
    const source = conducting.voltageBetween(forward.high, forward.low);
    recorder.check({
      circuit: this.circuit,
      quantity: 'İleri gerilim',
      unit: 'V',
      reference: 'Shockley denkleminin ikiye bölmeyle çözümü: V = I·(R + rs) + n·Vt·ln(I/Is + 1)',
      part: part.id,
      expected: junctionVoltage(loopCurrent(source, series, [junction]), junction),
      actual: conducting.voltageBetween(forward.pin('anode'), forward.pin('cathode')),
      tolerance: 1e-3,
    });

    // Reversed: only the saturation current flows.
    const reverse = await Bench.create(part, { supply: 5 });
    const shunt = reverse.resistor(reverse.high, reverse.pin('cathode'), series);
    reverse.wire(reverse.pin('anode'), reverse.low);
    const blocking = await reverse.dc();
    recorder.check({
      circuit: this.circuit,
      quantity: 'Ters akım',
      unit: 'A',
      reference: 'doyma akımı Is',
      part: part.id,
      expected: junction.is,
      actual: blocking.voltageBetween(`${shunt}.1`, `${shunt}.2`) / series,
      tolerance: 1e-2,
    });
  },
};

const zener: FamilyRecipe = {
  circuit: 'Zener / TVS diyot: test akımında ters kırılma, ileri yönde diyot',
  async run(part, recorder) {
    // At the default voltage and, where the part stands for a series, at a second one.
    const voltages: (number | null)[] = [null];
    if (part.parameterFor('zenerVoltage') !== undefined) voltages.push(9.1);
    for (const chosen of voltages) {
      const probe = await Bench.create(part, { supply: 5, ...(chosen === null ? {} : { set: { zenerVoltage: chosen } }) });
      const breakdown = probe.number('zenerVoltage');
      const testCurrent = probe.number('testCurrent');
      const supply = Math.min(30, breakdown + 5);
      expect(supply - breakdown, `${part.id}: a breakdown voltage of ${breakdown} V cannot be reached with the 30 V supply`).toBeGreaterThan(1);
      const bench = await Bench.create(part, { supply, ...(chosen === null ? {} : { set: { zenerVoltage: chosen } }) });
      // The resistor that lets exactly the test current flow when the diode holds its voltage.
      bench.resistor(bench.high, bench.pin('cathode'), (supply - breakdown) / testCurrent);
      bench.wire(bench.pin('anode'), bench.low);
      const run = await bench.dc();
      recorder.check({
        circuit: this.circuit,
        quantity: chosen === null ? 'Kırılma gerilimi (varsayılan değer)' : 'Kırılma gerilimi (9,1 V seçildi)',
        unit: 'V',
        reference: 'test akımında V = Vz; R = (V − Vz)/Izt',
        part: part.id,
        expected: breakdown,
        actual: run.voltageBetween(bench.pin('cathode'), bench.pin('anode')),
        tolerance: 1e-3,
      });
    }

    const forward = await Bench.create(part, { supply: 5 });
    const series = 1000;
    forward.resistor(forward.high, forward.pin('anode'), series);
    forward.wire(forward.pin('cathode'), forward.low);
    const conducting = await forward.dc();
    const junction: Junction = { is: forward.number('is'), n: forward.number('n'), rs: forward.number('rs') };
    const source = conducting.voltageBetween(forward.high, forward.low);
    recorder.check({
      circuit: this.circuit,
      quantity: 'İleri gerilim',
      unit: 'V',
      reference: 'Shockley denkleminin ikiye bölmeyle çözümü',
      part: part.id,
      expected: junctionVoltage(loopCurrent(source, series, [junction]), junction),
      actual: conducting.voltageBetween(forward.pin('anode'), forward.pin('cathode')),
      tolerance: 1e-3,
    });
  },
};

const led: FamilyRecipe = {
  circuit: 'LED: anma akımı için hesaplanan seri dirençle',
  async run(part, recorder) {
    const supply = 5;
    const bench = await Bench.create(part, { supply });
    const forwardVoltage = bench.number('forwardVoltage');
    const forwardCurrent = bench.number('forwardCurrent');
    bench.resistor(bench.high, bench.pin('anode'), (supply - forwardVoltage) / forwardCurrent);
    bench.wire(bench.pin('cathode'), bench.low);
    const run = await bench.dc();
    recorder.check({
      circuit: this.circuit,
      quantity: 'İleri gerilim',
      unit: 'V',
      reference: 'anma noktası: I_F akımında V_F; R = (V − V_F)/I_F',
      part: part.id,
      expected: forwardVoltage,
      actual: run.voltageBetween(bench.pin('anode'), bench.pin('cathode')),
      tolerance: 1e-3,
    });

    const reverse = await Bench.create(part, { supply });
    const shunt = reverse.resistor(reverse.high, reverse.pin('cathode'), 1000);
    reverse.wire(reverse.pin('anode'), reverse.low);
    const blocking = await reverse.dc();
    recorder.check({
      circuit: this.circuit,
      quantity: 'Ters akım',
      unit: 'A',
      reference: 'ters kutuplamada akım yok',
      part: part.id,
      expected: 0,
      actual: blocking.voltageBetween(`${shunt}.1`, `${shunt}.2`) / 1000,
      tolerance: 1e-7,
      absolute: true,
    });
  },
};

const rgbLed: FamilyRecipe = {
  circuit: 'RGB LED: her renk kendi seri direnciyle',
  async run(part, recorder) {
    const supply = 5;
    const bench = await Bench.create(part, { supply });
    const commonAnode = bench.value('commonType') !== 'cathode';
    const current = bench.number('forwardCurrent');
    const channels = [
      ['red', 'redForwardVoltage', 'kırmızı'],
      ['green', 'greenForwardVoltage', 'yeşil'],
      ['blue', 'blueForwardVoltage', 'mavi'],
    ] as const;
    bench.wire(bench.pin('common'), commonAnode ? bench.high : bench.low);
    for (const [pin, parameter] of channels) bench.resistor(bench.pin(pin), commonAnode ? bench.low : bench.high, (supply - bench.number(parameter)) / current);
    const run = await bench.dc();
    for (const [pin, parameter, label] of channels) {
      const voltage = commonAnode ? run.voltageBetween(bench.pin('common'), bench.pin(pin)) : run.voltageBetween(bench.pin(pin), bench.pin('common'));
      recorder.check({ circuit: this.circuit, quantity: `İleri gerilim (${label})`, unit: 'V', reference: 'anma noktası: I_F akımında V_F', part: part.id, expected: bench.number(parameter), actual: voltage, tolerance: 1e-3 });
    }
  },
};

const dualDiode: FamilyRecipe = {
  circuit: 'Çift diyot: her diyot ayrı ayrı anma akımında',
  async run(part, recorder) {
    const supply = 5;
    for (const index of [1, 2]) {
      const bench = await Bench.create(part, { supply });
      const forwardVoltage = bench.number('forwardVoltage');
      bench.resistor(bench.high, bench.pin(`a${index}`), (supply - forwardVoltage) / bench.number('forwardCurrent'));
      bench.wire(bench.pin(`k${index}`), bench.low);
      const run = await bench.dc();
      recorder.check({
        circuit: this.circuit,
        quantity: 'İleri gerilim',
        unit: 'V',
        reference: 'anma noktası: I_F akımında V_F; diğer diyot akımsız',
        part: part.id,
        expected: forwardVoltage,
        actual: run.voltageBetween(bench.pin(`a${index}`), bench.pin(`k${index}`)),
        tolerance: 1e-3,
      });
    }
  },
};

const bridge: FamilyRecipe = {
  circuit: 'Köprü doğrultucu: 12 V girişin iki yönünde 1 kΩ yük',
  async run(part, recorder) {
    const load = 1000;
    for (const [positive, negative] of [['ac1', 'ac2'], ['ac2', 'ac1']] as const) {
      const bench = await Bench.create(part, { supply: 12 });
      bench.wire(bench.high, bench.pin(positive));
      bench.wire(bench.low, bench.pin(negative));
      bench.resistor(bench.pin('pos'), bench.pin('neg'), load);
      const run = await bench.dc();
      const junction = junctionThrough(bench.number('forwardVoltage'), bench.number('forwardCurrent'), bench.number('n'), bench.number('rs'));
      const source = run.voltageBetween(bench.high, bench.low);
      recorder.check({
        circuit: this.circuit,
        quantity: 'Çıkış gerilimi',
        unit: 'V',
        reference: 'iki diyot düşümü: V = I·R + 2·(n·Vt·ln(I/Is + 1) + I·rs), ikiye bölmeyle',
        part: part.id,
        expected: loopCurrent(source, load, [junction, junction]) * load,
        actual: run.voltageBetween(bench.pin('pos'), bench.pin('neg')),
        tolerance: 1e-3,
      });
    }
  },
};

const clamp: FamilyRecipe = {
  circuit: 'Çift yönlü kırpıcı (TVS / varistör): iki yönde test akımında',
  async run(part, recorder) {
    const first = await Bench.create(part, { supply: 5 });
    const settable = part.parameterFor('clampVoltage') !== undefined;
    // A mains varistor does not conduct at the 30 V of the supply: its leakage is checked, then a low value is chosen.
    if (first.number('clampVoltage') > 24) {
      const blocking = await Bench.create(part, { supply: 25 });
      const shunt = blocking.resistor(blocking.high, blocking.pin('a'), 1000);
      blocking.wire(blocking.pin('b'), blocking.low);
      const run = await blocking.dc();
      recorder.check({ circuit: this.circuit, quantity: 'Kırılmanın altında akım (25 V)', unit: 'A', reference: 'kırılma geriliminin altında akım yok', part: part.id, expected: 0, actual: run.voltageBetween(`${shunt}.1`, `${shunt}.2`) / 1000, tolerance: 1e-7, absolute: true });
      expect(settable, `${part.id}: a clamp above 24 V must be adjustable to be tested in conduction`).toBe(true);
    }
    const chosen = first.number('clampVoltage') > 24 ? { clampVoltage: 18 } : undefined;
    for (const [positive, negative] of [['a', 'b'], ['b', 'a']] as const) {
      const probe = await Bench.create(part, { supply: 5, ...(chosen ? { set: chosen } : {}) });
      const testCurrent = probe.number('testCurrent');
      // One junction in breakdown, the other forward (Is = 10 fA, n = 1), and the series resistance.
      const expected = probe.number('clampVoltage') + VT * Math.log1p(testCurrent / 1e-14) + testCurrent * probe.number('seriesResistance');
      const supply = expected + 5;
      const bench = await Bench.create(part, { supply, ...(chosen ? { set: chosen } : {}) });
      bench.resistor(bench.high, bench.pin(positive), (supply - expected) / testCurrent);
      bench.wire(bench.pin(negative), bench.low);
      const run = await bench.dc();
      recorder.check({
        circuit: this.circuit,
        quantity: 'Kırpma gerilimi (test akımında)',
        unit: 'V',
        reference: 'V_kırılma + Vt·ln(I/Is + 1) + I·R_seri',
        part: part.id,
        expected,
        actual: run.voltageBetween(bench.pin(positive), bench.pin(negative)),
        tolerance: 1e-3,
      });
    }
  },
};

/* ------------------------------------------------------------------ transistors */

/** Supply rail a pin of a transistor of the given polarity goes to: N-type parts sink to the low rail. */
const rails = (bench: Bench, pnp: boolean): { collectorRail: string; emitterRail: string } => (pnp ? { collectorRail: bench.low, emitterRail: bench.high } : { collectorRail: bench.high, emitterRail: bench.low });

function bjt(pnp: boolean): FamilyRecipe {
  return {
    circuit: `${pnp ? 'PNP' : 'NPN'} transistör: ortak emetör, taban direnciyle`,
    async run(part, recorder) {
      const bench = await Bench.create(part, { supply: 5 });
      const { collectorRail, emitterRail } = rails(bench, pnp);
      const base = bench.resistor(collectorRail, bench.pin('base'), 430e3);
      const collector = bench.resistor(collectorRail, bench.pin('collector'), 100);
      bench.wire(bench.pin('emitter'), emitterRail);
      const run = await bench.dc();
      const baseCurrent = Math.abs(run.voltageBetween(`${base}.1`, `${base}.2`)) / 430e3;
      const collectorCurrent = Math.abs(run.voltageBetween(`${collector}.1`, `${collector}.2`)) / 100;
      expect(baseCurrent, `${part.id}: base current`).toBeGreaterThan(5e-6);
      recorder.check({ circuit: this.circuit, quantity: 'Akım kazancı I_C/I_B', unit: '', reference: 'etkin bölgede I_C = β·I_B (β: paketin verdiği hFE)', part: part.id, expected: bench.number('bf'), actual: collectorCurrent / baseCurrent, tolerance: 1e-3 });

      // Base tied to the emitter: cut off.
      const off = await Bench.create(part, { supply: 5 });
      const sides = rails(off, pnp);
      off.resistor(off.pin('base'), sides.emitterRail, 10e3);
      const load = off.resistor(sides.collectorRail, off.pin('collector'), 100);
      off.wire(off.pin('emitter'), sides.emitterRail);
      const cut = await off.dc();
      recorder.check({ circuit: this.circuit, quantity: 'Kesimde toplayıcı akımı', unit: 'A', reference: 'V_BE = 0 iken akım yok', part: part.id, expected: 0, actual: Math.abs(cut.voltageBetween(`${load}.1`, `${load}.2`)) / 100, tolerance: 1e-7, absolute: true });
    },
  };
}

/** Early voltage the Darlington family model gives its two transistors. */
const DARLINGTON_EARLY_VOLTAGE = 100;

function darlington(pnp: boolean): FamilyRecipe {
  return {
    circuit: `Darlington transistör (${pnp ? 'PNP' : 'NPN'}): ortak emetör, taban direnciyle`,
    async run(part, recorder) {
      const bench = await Bench.create(part, { supply: 5 });
      const { collectorRail, emitterRail } = rails(bench, pnp);
      const base = bench.resistor(collectorRail, bench.pin('base'), 3.9e6);
      const collector = bench.resistor(collectorRail, bench.pin('collector'), 47);
      bench.wire(bench.pin('emitter'), emitterRail);
      const run = await bench.dc();
      const sign = pnp ? -1 : 1;
      const baseCurrent = Math.abs(run.voltageBetween(`${base}.1`, `${base}.2`)) / 3.9e6;
      const collectorCurrent = Math.abs(run.voltageBetween(`${collector}.1`, `${collector}.2`)) / 47;
      const vbe = sign * run.voltageBetween(bench.pin('base'), bench.pin('emitter'));
      const vce = sign * run.voltageBetween(bench.pin('collector'), bench.pin('emitter'));

      // Two identical transistors with β₁·β₂ + β₁ + β₂ = hFE, each with the Early factor of its own V_CB.
      const beta = Math.sqrt(bench.number('gain') + 1) - 1;
      const first = beta * baseCurrent * (1 + (vce - vbe) / DARLINGTON_EARLY_VOLTAGE);
      const drive = baseCurrent + first;
      const second = beta * drive * (1 + (vce - VT * Math.log1p((beta * drive) / bench.number('is'))) / DARLINGTON_EARLY_VOLTAGE);
      recorder.check({
        circuit: this.circuit,
        quantity: 'Toplayıcı akımı',
        unit: 'A',
        reference: 'I_C = β·I_B·(1 + V_CB1/V_A) + β·(I_B + I_C1)·(1 + V_CB2/V_A), β = √(hFE + 1) − 1',
        part: part.id,
        expected: first + second,
        actual: collectorCurrent,
        tolerance: 2e-3,
      });
      // Two junction drops between base and emitter.
      expect(vbe, `${part.id}: base-emitter voltage of a Darlington`).toBeGreaterThan(0.9);
      expect(vbe, `${part.id}: base-emitter voltage of a Darlington`).toBeLessThan(1.7);
    },
  };
}

function mosfet(pChannel: boolean): FamilyRecipe {
  return {
    circuit: `MOSFET (${pChannel ? 'P' : 'N'} kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim`,
    async run(part, recorder) {
      const supply = 10;
      const load = 1000;
      const bench = await Bench.create(part, { supply });
      // N channel: source on the low rail, gate on the high rail. P channel: mirrored.
      const sourceRail = pChannel ? bench.high : bench.low;
      const drainRail = pChannel ? bench.low : bench.high;
      const drain = bench.resistor(drainRail, bench.pin('drain'), load);
      bench.wire(bench.pin('source'), sourceRail);
      bench.wire(bench.pin('gate'), drainRail);
      const run = await bench.dc();
      const source = run.voltageBetween(bench.high, bench.low);
      const beta = bench.number('kp') * bench.number('wOverL');
      const overdrive = source - bench.number('vto');
      expect(overdrive, `${part.id}: the gate drive of ${supply} V must exceed the threshold`).toBeGreaterThan(0.5);
      // Triode region: I = β·(V_ov·V_DS − V_DS²/2) in series with the load, solved for V_DS.
      const a = beta * load;
      const triode = (2 * source) / (a * overdrive + 1 + Math.sqrt((a * overdrive + 1) ** 2 - 2 * a * source));
      const saturated = !(triode < overdrive);
      const expectedCurrent = saturated ? 0.5 * beta * overdrive ** 2 : (source - triode) / load;
      const current = Math.abs(run.voltageBetween(`${drain}.1`, `${drain}.2`)) / load;
      recorder.check({ circuit: this.circuit, quantity: 'Savak akımı (iletimde)', unit: 'A', reference: 'Shichman–Hodges: I = β·(V_ov·V_DS − V_DS²/2), yük doğrusuyla kapalı çözüm', part: part.id, expected: expectedCurrent, actual: current, tolerance: 1e-4 });
      if (!saturated) {
        const vds = Math.abs(run.voltageBetween(bench.pin('drain'), bench.pin('source')));
        recorder.check({ circuit: this.circuit, quantity: 'İletim direnci V_DS/I_D', unit: 'Ω', reference: '1/(β·(V_ov − V_DS/2))', part: part.id, expected: 1 / (beta * (overdrive - triode / 2)), actual: vds / current, tolerance: 2e-3 });
      }

      const off = await Bench.create(part, { supply });
      const offSource = pChannel ? off.high : off.low;
      const offDrain = pChannel ? off.low : off.high;
      const blocked = off.resistor(offDrain, off.pin('drain'), load);
      off.wire(off.pin('source'), offSource);
      off.wire(off.pin('gate'), offSource);
      const cut = await off.dc();
      recorder.check({ circuit: this.circuit, quantity: 'Kesimde savak akımı', unit: 'A', reference: 'V_GS = 0 iken akım yok', part: part.id, expected: 0, actual: Math.abs(cut.voltageBetween(`${blocked}.1`, `${blocked}.2`)) / load, tolerance: 1e-7, absolute: true });
    },
  };
}

const jfet: FamilyRecipe = {
  circuit: 'JFET (N kanal): V_GS = 0 iken doyma akımı',
  async run(part, recorder) {
    const supply = 20;
    const load = 100;
    const bench = await Bench.create(part, { supply });
    const drain = bench.resistor(bench.high, bench.pin('d'), load);
    bench.wire(bench.pin('s'), bench.low);
    bench.wire(bench.pin('g'), bench.low);
    const run = await bench.dc();
    const source = run.voltageBetween(bench.high, bench.low);
    const idss = bench.number('idss');
    const lambda = bench.number('lambda');
    const expected = (idss * (1 + lambda * source)) / (1 + idss * lambda * load);
    expect(source - expected * load, `${part.id}: the drain must stay above the pinch-off voltage`).toBeGreaterThan(Math.abs(bench.number('pinchOffVoltage')));
    recorder.check({ circuit: this.circuit, quantity: 'Savak akımı', unit: 'A', reference: 'I_D = I_DSS·(1 + λ·V_DS), yük doğrusuyla kapalı çözüm', part: part.id, expected, actual: run.voltageBetween(`${drain}.1`, `${drain}.2`) / load, tolerance: 1e-4 });
  },
};

const igbt: FamilyRecipe = {
  circuit: 'IGBT: anma kapı geriliminde iletim, V_GE = 0 iken kesim',
  async run(part, recorder) {
    const load = 15;
    const probe = await Bench.create(part, { supply: 5 });
    const drive = probe.number('gateDrive');
    const bench = await Bench.create(part, { supply: drive });
    const collector = bench.resistor(bench.high, bench.pin('collector'), load);
    bench.wire(bench.pin('gate'), bench.high);
    bench.wire(bench.pin('emitter'), bench.low);
    const run = await bench.dc();
    const source = run.voltageBetween(bench.high, bench.low);

    // The family model: a junction (at most 0.7 V at the rated current, n = 1.5) in series with a
    // channel whose triode law passes through the rest of the saturation voltage at the rated point.
    const rated = bench.number('ratedCurrent');
    const saturation = bench.number('saturationVoltage');
    const overdrive = drive - bench.number('thresholdVoltage');
    const junctionDrop = Math.min(0.7, saturation / 2);
    const junction = junctionThrough(junctionDrop, rated, 1.5, 0);
    const ratedChannel = Math.min(saturation - junctionDrop, overdrive * 0.9);
    const beta = rated / (overdrive * ratedChannel - ratedChannel ** 2 / 2);
    const channelDrop = (current: number): number => overdrive - Math.sqrt(overdrive ** 2 - (2 * current) / beta);
    const expected = bisect((current) => current * load + junctionVoltage(current, junction) + channelDrop(current) - source, 0, Math.min(source / load, 0.49 * beta * overdrive ** 2));
    recorder.check({ circuit: this.circuit, quantity: 'Toplayıcı akımı (iletimde)', unit: 'A', reference: 'V = I·R + V_eklem(I) + V_kanal(I), ikiye bölmeyle', part: part.id, expected, actual: run.voltageBetween(`${collector}.1`, `${collector}.2`) / load, tolerance: 1e-3 });

    const off = await Bench.create(part, { supply: drive });
    const blocked = off.resistor(off.high, off.pin('collector'), load);
    off.wire(off.pin('gate'), off.low);
    off.wire(off.pin('emitter'), off.low);
    const cut = await off.dc();
    recorder.check({ circuit: this.circuit, quantity: 'Kesimde toplayıcı akımı', unit: 'A', reference: 'V_GE = 0 iken akım yok', part: part.id, expected: 0, actual: cut.voltageBetween(`${blocked}.1`, `${blocked}.2`) / load, tolerance: 1e-7, absolute: true });
  },
};

/** Thyristors: [main terminal, return terminal] of the model. */
function thyristor(main: string, reference: string, bidirectional: boolean): FamilyRecipe {
  return {
    circuit: bidirectional ? 'Triyak: kapı akımıyla iki yönde iletim, kapısız kesim' : 'Tristör (SCR): kapı akımıyla iletim, kapısız kesim',
    async run(part, recorder) {
      const supply = 12;
      const load = 100;
      const directions: boolean[] = bidirectional ? [true, false] : [true];
      for (const forward of directions) {
        const bench = await Bench.create(part, { supply });
        // Forward: main terminal positive. Reverse (triac only): everything mirrored.
        const positive = forward ? bench.high : bench.low;
        const negative = forward ? bench.low : bench.high;
        const shunt = bench.resistor(positive, bench.pin(main), load);
        bench.wire(bench.pin(reference), negative);
        // Three times the trigger current through the gate resistance and the gate junction (about 0.7 V).
        const gateCurrent = 3 * bench.number('gateTriggerCurrent');
        bench.resistor(positive, bench.pin('gate'), Math.max(1, (supply - 0.7) / gateCurrent - bench.number('gateResistance')));
        const run = await bench.dc();
        const current = Math.abs(run.voltageBetween(`${shunt}.1`, `${shunt}.2`)) / load;
        expect(current, `${part.id}: the load current must exceed the holding current`).toBeGreaterThan(bench.number('holdingCurrent'));
        recorder.check({
          circuit: this.circuit,
          quantity: forward ? 'İletim gerilimi' : 'İletim gerilimi (ters yön)',
          unit: 'V',
          reference: 'V_T0 + I·r_T',
          part: part.id,
          expected: bench.number('onVoltage') + current * bench.number('onResistance'),
          actual: Math.abs(run.voltageBetween(bench.pin(main), bench.pin(reference))),
          tolerance: 1e-3,
        });
      }

      const off = await Bench.create(part, { supply });
      const blocked = off.resistor(off.high, off.pin(main), load);
      off.wire(off.pin(reference), off.low);
      off.resistor(off.pin('gate'), off.low, 1000);
      const cut = await off.dc();
      const source = cut.voltageBetween(off.high, off.low);
      recorder.check({ circuit: this.circuit, quantity: 'Kesimde akım', unit: 'A', reference: 'V/(R + R_kesim)', part: part.id, expected: source / (load + off.number('offResistance')), actual: cut.voltageBetween(`${blocked}.1`, `${blocked}.2`) / load, tolerance: 1e-7, absolute: true });
    },
  };
}

const optocoupler: FamilyRecipe = {
  circuit: 'Optokuplör: LED akımından toplayıcı akımına',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: 5 });
    const input = bench.resistor(bench.high, bench.pin('anode'), 760);
    bench.wire(bench.pin('cathode'), bench.low);
    const output = bench.resistor(bench.high, bench.pin('collector'), 100);
    bench.wire(bench.pin('emitter'), bench.low);
    const run = await bench.dc();
    const ledCurrent = run.voltageBetween(`${input}.1`, `${input}.2`) / 760;
    expect(ledCurrent, `${part.id}: LED current`).toBeGreaterThan(3e-3);
    recorder.check({ circuit: this.circuit, quantity: 'Toplayıcı akımı', unit: 'A', reference: 'doğrusal bölgede I_C = CTR·I_F', part: part.id, expected: (bench.number('ctr') / 100) * ledCurrent, actual: run.voltageBetween(`${output}.1`, `${output}.2`) / 100, tolerance: 5e-3 });
    // The input LED passes through its rated point (n = 2, 2 Ω in series).
    const junction = junctionThrough(bench.number('forwardVoltage'), bench.number('forwardCurrent'), 2, 2);
    recorder.check({ circuit: this.circuit, quantity: 'Giriş LED gerilimi', unit: 'V', reference: 'n·Vt·ln(I/Is + 1) + I·rs', part: part.id, expected: junctionVoltage(ledCurrent, junction), actual: run.voltageBetween(bench.pin('anode'), bench.pin('cathode')), tolerance: 1e-3 });
  },
};

export const SEMICONDUCTOR_RECIPES: Readonly<Record<string, FamilyRecipe>> = {
  'diode-rectifier': diode,
  'diode-small-signal': diode,
  'diode-schottky': diode,
  'diode-zener': zener,
  led,
  'rgb-led': rgbLed,
  'diode-dual': dualDiode,
  'bridge-rectifier': bridge,
  'clamp-bidirectional': clamp,
  'bjt-npn': bjt(false),
  'bjt-pnp': bjt(true),
  'darlington-npn': darlington(false),
  'darlington-pnp': darlington(true),
  'mosfet-n': mosfet(false),
  'mosfet-p': mosfet(true),
  'jfet-n': jfet,
  igbt,
  scr: thyristor('anode', 'cathode', false),
  triac: thyristor('mt2', 'mt1', true),
  optocoupler,
};

/** For the suites: the part type is only needed for its ID in messages. */
export type { FamilyPart, FamilyRecorder };
