/**
 * Reference circuits of the analog integrated circuits and the electromechanical parts of the
 * expansion packages: operational amplifiers, comparators, 555 timers, instrumentation amplifiers,
 * linear regulators, Darlington arrays, analog switches and multiplexers, motors, oscillators,
 * switches and the seven-segment display.
 *
 * Every expectation is a closed formula in the values of the binding of the part under test.
 */
import { expect } from 'vitest';
import { Bench, risingCrossings, type FamilyPart, type FamilyRecorder } from '../families';
import type { LabRun } from '../lab';
import type { FamilyRecipe } from './passive';

const parallel = (...resistances: number[]): number => 1 / resistances.reduce((sum, resistance) => sum + 1 / resistance, 0);

/* ------------------------------------------------------------------ amplifiers and comparators */

/** Pins of amplifier section k of a model: single parts name them without a number. */
function sectionPins(part: FamilyPart, section: number): { plus: string; minus: string; out: string } {
  if (part.has('in+')) return { plus: 'in+', minus: 'in-', out: 'out' };
  return { plus: `in${section}+`, minus: `in${section}-`, out: `out${section}` };
}

function amplifier(sections: number): FamilyRecipe {
  return {
    circuit: `İşlemsel yükselteç (${sections === 1 ? 'tek' : sections === 2 ? 'çift' : 'dörtlü'}): tek beslemede evirmeyen yükselteç`,
    async run(part, recorder) {
      const bench = await Bench.create(part, { supply: 12 });
      bench.wire(bench.pin('v+'), bench.high);
      bench.wire(bench.pin('v-'), bench.low);
      // 1.5 V on every non-inverting input.
      const [input] = bench.chain(bench.high, bench.low, [10.5e3, 1.5e3]) as [string];
      const gains: number[] = [];
      for (let section = 1; section <= sections; section += 1) {
        const pins = sectionPins(part, section);
        bench.wire(bench.pin(pins.plus), input);
        // Section k has the gain k + 1: 10 kΩ to ground and k·10 kΩ of feedback (3 V to 7.5 V at the outputs).
        bench.resistor(bench.pin(pins.out), bench.pin(pins.minus), section * 10e3);
        bench.resistor(bench.pin(pins.minus), bench.low, 10e3);
        gains.push(section + 1);
      }
      const run = await bench.dc();
      const source = run.voltageBetween(input, bench.low);
      expect(source, `${part.id}: input voltage`).toBeCloseTo(1.5, 3);
      for (const [index, gain] of gains.entries()) {
        const pins = sectionPins(part, index + 1);
        recorder.check({ circuit: this.circuit, quantity: `Çıkış gerilimi (kazanç ${gain})`, unit: 'V', reference: 'V_giriş·(1 + R_f/R_g)', part: part.id, expected: source * gain, actual: run.voltageBetween(bench.pin(pins.out), bench.low), tolerance: 5e-4 });
      }
    },
  };
}

function comparator(sections: number): FamilyRecipe {
  return {
    circuit: `Karşılaştırıcı (${sections === 1 ? 'tek' : sections === 2 ? 'çift' : 'dörtlü'}): açık toplayıcı çıkış, 10 kΩ çekme direnci`,
    async run(part, recorder) {
      const pull = 10e3;
      // Both assignments of the two reference voltages: every section is tested high and low.
      for (const swapped of [false, true]) {
        const bench = await Bench.create(part, { supply: 5 });
        bench.wire(bench.pin('v+'), bench.high);
        bench.wire(bench.pin('v-'), bench.low);
        // 3.33 V and 1.67 V from a chain of three equal resistors.
        const [high, low] = bench.chain(bench.high, bench.low, [10e3, 10e3, 10e3]) as [string, string];
        const expectHigh: boolean[] = [];
        for (let section = 1; section <= sections; section += 1) {
          const pins = sectionPins(part, section);
          const plusAbove = (section % 2 === 1) !== swapped;
          bench.wire(bench.pin(pins.plus), plusAbove ? high : low);
          bench.wire(bench.pin(pins.minus), plusAbove ? low : high);
          bench.resistor(bench.high, bench.pin(pins.out), pull);
          expectHigh.push(plusAbove);
        }
        const run = await bench.dc();
        const supply = run.voltageBetween(bench.high, bench.low);
        for (const [index, isHigh] of expectHigh.entries()) {
          const pins = sectionPins(part, index + 1);
          const output = run.voltageBetween(bench.pin(pins.out), bench.low);
          if (isHigh) {
            recorder.check({ circuit: this.circuit, quantity: 'Çıkış yüksek (transistör kesimde)', unit: 'V', reference: 'V+ (çekme direncinden akım akmaz)', part: part.id, expected: supply, actual: output, tolerance: 1e-4 });
          } else {
            // The output transistor saturates into 33 Ω (130 mV at 4 mA, data sheet of the LM393): V = V+·R_sat/(R_çekme + R_sat).
            recorder.check({ circuit: this.circuit, quantity: 'Çıkış alçak (transistör doymada)', unit: 'V', reference: 'V+·R_doyma/(R_çekme + R_doyma), R_doyma = 33 Ω', part: part.id, expected: (supply * 33) / (pull + 33), actual: output, tolerance: 2e-2 });
          }
        }
      }
    },
  };
}

/* ------------------------------------------------------------------ timers */

/** Mean period and high time of a rectangular signal, from its crossings of the half level. */
function rectangle(run: LabRun, pin: string, reference: string, supply: number): { period: number; high: number } {
  const times = run.result.sweep?.values ?? [];
  const values = run.series(pin).map((value, index) => value - (run.series(reference)[index] as number));
  const rising = risingCrossings(times, values, supply / 2);
  const falling = risingCrossings(times, values.map((value) => -value), -supply / 2);
  if (rising.length < 4) throw new Error(`The output on ${pin} has only ${rising.length} rising edges`);
  // The first cycle starts from an empty capacitor: it is left out.
  const first = rising[1] as number;
  const last = rising[rising.length - 1] as number;
  const period = (last - first) / (rising.length - 2);
  const firstFall = falling.find((moment) => moment > first) as number;
  return { period, high: firstFall - first };
}

function timer(sections: number): FamilyRecipe {
  return {
    circuit: sections === 1 ? '555 zamanlayıcı: kararsız (astable) çalışma' : '556 çift zamanlayıcı: iki kararsız devre',
    async run(part, recorder) {
      const supply = 5;
      const charge = 1e3;
      const discharge = 10e3;
      const bench = await Bench.create(part, { supply });
      bench.wire(bench.pin('vcc'), bench.high);
      bench.wire(bench.pin('gnd'), bench.low);
      const capacitances = sections === 1 ? [10e-9] : [10e-9, 22e-9];
      const name = (base: string, section: number): string => (sections === 1 ? base : `${base}${section}`);
      for (const [index, capacitance] of capacitances.entries()) {
        const section = index + 1;
        bench.resistor(bench.high, bench.pin(name('dis', section)), charge);
        bench.resistor(bench.pin(name('dis', section)), bench.pin(name('thr', section)), discharge);
        bench.wire(bench.pin(name('thr', section)), bench.pin(name('trig', section)));
        bench.capacitor(bench.pin(name('thr', section)), bench.low, capacitance);
        bench.wire(bench.pin(name('reset', section)), bench.high);
        bench.resistor(bench.pin(name('out', section)), bench.low, 100e3);
      }
      const longest = Math.LN2 * (charge + 2 * discharge) * (capacitances[capacitances.length - 1] as number);
      const run = await bench.transient(12 * longest, longest / 300, true);

      // While the capacitor discharges, the discharge transistor (R_d) also carries the current of R_A:
      // the capacitor falls towards V·R_d/(R_A + R_d) through R_B + R_A‖R_d.
      const transistor = bench.number('dischargeResistance');
      const floor = (supply * transistor) / (charge + transistor);
      for (const [index, capacitance] of capacitances.entries()) {
        const section = index + 1;
        const high = Math.LN2 * (charge + discharge) * capacitance;
        const low = (discharge + parallel(charge, transistor)) * capacitance * Math.log(((2 * supply) / 3 - floor) / (supply / 3 - floor));
        const measured = rectangle(run, bench.pin(name('out', section)), bench.low, supply - bench.number('outputHighDrop'));
        const label = sections === 1 ? '' : ` (zamanlayıcı ${section})`;
        recorder.check({ circuit: this.circuit, quantity: `Periyot${label}`, unit: 's', reference: 'ln2·(R_A + R_B)·C + (R_B + R_A‖R_d)·C·ln((2V/3 − V_d)/(V/3 − V_d))', part: part.id, expected: high + low, actual: measured.period, tolerance: 1e-2 });
        recorder.check({ circuit: this.circuit, quantity: `Yüksek süre${label}`, unit: 's', reference: 'ln2·(R_A + R_B)·C', part: part.id, expected: high, actual: measured.high, tolerance: 2e-2 });
      }
    },
  };
}

/* ------------------------------------------------------------------ instrumentation amplifier */

const instrumentation: FamilyRecipe = {
  circuit: 'Enstrümantasyon yükselteci: 0,3 V fark gerilimi, kazanç R_G ile yaklaşık 10',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: 12 });
    bench.wire(bench.pin('v+'), bench.high);
    bench.wire(bench.pin('v-'), bench.low);
    bench.wire(bench.pin('ref'), bench.low);
    // 6.3 V and 6.0 V from one divider chain: 0.3 V of difference on 6.15 V of common mode.
    const [upper, lower] = bench.chain(bench.high, bench.low, [5.7e3, 300, 6e3]) as [string, string];
    bench.wire(bench.pin('in+'), upper);
    bench.wire(bench.pin('in-'), lower);
    bench.resistor(bench.pin('out'), bench.low, 100e3);
    const feedback = bench.number('feedbackResistance');
    const difference = bench.number('differenceGain');
    // Gain of the input stage for a total of about 10; a part whose difference stage already has it needs no R_G.
    const inputGain = 10 / difference;
    let gain = difference;
    if (inputGain > 1.05) {
      const gainResistor = (2 * feedback) / (inputGain - 1);
      bench.resistor(bench.pin('rg1'), bench.pin('rg2'), gainResistor);
      gain = difference * (1 + (2 * feedback) / gainResistor);
    }
    const run = await bench.dc();
    const input = run.voltageBetween(bench.pin('in+'), bench.pin('in-'));
    expect(input, `${part.id}: differential input`).toBeGreaterThan(0.25);
    recorder.check({ circuit: this.circuit, quantity: 'Çıkış gerilimi', unit: 'V', reference: 'V_ref + G_fark·(1 + 2·R_f/R_G)·(V+ − V−)', part: part.id, expected: gain * input, actual: run.voltageBetween(bench.pin('out'), bench.low), tolerance: 1e-3 });
  },
};

/* ------------------------------------------------------------------ regulators */

const linearRegulator: FamilyRecipe = {
  circuit: 'Doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük',
  async run(part, recorder) {
    const load = 1e3;
    const probe = await Bench.create(part, { supply: 5 });
    const output = probe.number('outputVoltage');
    const dropout = probe.number('dropoutVoltage');
    const resistance = probe.number('outputResistance');
    const cases = [
      { label: 'Çıkış gerilimi (düzenleme)', input: Math.min(30, output + dropout + 3), level: (input: number): number => Math.min(output, input - dropout) },
      // Too little headroom: the output follows the input at the dropout voltage.
      { label: 'Çıkış gerilimi (düşüm bölgesi)', input: output + dropout / 2, level: (input: number): number => input - dropout },
    ];
    for (const entry of cases) {
      const bench = await Bench.create(part, { supply: entry.input });
      bench.wire(bench.pin('in'), bench.high);
      bench.wire(bench.pin('gnd'), bench.low);
      bench.resistor(bench.pin('out'), bench.low, load);
      const run = await bench.dc();
      const input = run.voltageBetween(bench.pin('in'), bench.pin('gnd'));
      recorder.check({ circuit: this.circuit, quantity: entry.label, unit: 'V', reference: 'min(V_ayar, V_giriş − V_düşüm)·R_yük/(R_yük + R_çıkış)', part: part.id, expected: (entry.level(input) * load) / (load + resistance), actual: run.voltageBetween(bench.pin('out'), bench.pin('gnd')), tolerance: 1e-4 });
    }
  },
};

const adjustableRegulator: FamilyRecipe = {
  circuit: 'Ayarlı düzenleyici: 240 Ω / 720 Ω bölücü',
  async run(part, recorder) {
    const upper = 240;
    const lower = 720;
    const bench = await Bench.create(part, { supply: 12 });
    bench.wire(bench.pin('in'), bench.high);
    bench.resistor(bench.pin('out'), bench.pin('adj'), upper);
    bench.resistor(bench.pin('adj'), bench.low, lower);
    const run = await bench.dc();
    // The reference appears across the upper resistor (less the drop in the output resistance); the
    // adjust-pin current flows through the lower one as well.
    const reference = (bench.number('referenceVoltage') * upper) / (upper + bench.number('outputResistance'));
    const expected = reference * (1 + lower / upper) + bench.number('adjustCurrent') * lower;
    expect(run.voltageBetween(bench.high, bench.low) - expected, `${part.id}: headroom`).toBeGreaterThan(bench.number('dropoutVoltage'));
    recorder.check({ circuit: this.circuit, quantity: 'Çıkış gerilimi', unit: 'V', reference: 'V_ref·(1 + R2/R1) + I_ayar·R2', part: part.id, expected, actual: run.voltageBetween(bench.pin('out'), bench.low), tolerance: 1e-4 });
  },
};

/* ------------------------------------------------------------------ negative regulators */

/**
 * The bench supply is positive only: the regulator's ground goes to its positive terminal and its
 * input to the negative one, so that the input is negative with respect to the regulator's ground.
 */
const negativeRegulator: FamilyRecipe = {
  circuit: 'Negatif doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük (GND kaynağın + ucunda)',
  async run(part, recorder) {
    const load = 1e3;
    const probe = await Bench.create(part, { supply: 5 });
    const output = Math.abs(probe.number('outputVoltage'));
    const dropout = probe.number('dropoutVoltage');
    const resistance = probe.number('outputResistance');
    const cases = [
      { label: 'Çıkış gerilimi (düzenleme)', input: Math.min(30, output + dropout + 3), level: (input: number): number => Math.min(output, input - dropout) },
      { label: 'Çıkış gerilimi (düşüm bölgesi)', input: output + dropout / 2, level: (input: number): number => input - dropout },
    ];
    for (const entry of cases) {
      const bench = await Bench.create(part, { supply: entry.input });
      bench.wire(bench.pin('gnd'), bench.high);
      bench.wire(bench.pin('in'), bench.low);
      bench.resistor(bench.pin('out'), bench.pin('gnd'), load);
      const run = await bench.dc();
      const input = run.voltageBetween(bench.pin('gnd'), bench.pin('in'));
      recorder.check({ circuit: this.circuit, quantity: entry.label, unit: 'V', reference: '−min(|V_ayar|, |V_giriş| − V_düşüm)·R_yük/(R_yük + R_çıkış)', part: part.id, expected: (-entry.level(input) * load) / (load + resistance), actual: run.voltageBetween(bench.pin('out'), bench.pin('gnd')), tolerance: 1e-4 });
    }
  },
};

const negativeAdjustableRegulator: FamilyRecipe = {
  circuit: 'Negatif ayarlı düzenleyici: 120 Ω / 360 Ω bölücü (toprak kaynağın + ucunda)',
  async run(part, recorder) {
    const upper = 120;
    const lower = 360;
    const bench = await Bench.create(part, { supply: 12 });
    bench.wire(bench.pin('in'), bench.low);
    bench.resistor(bench.pin('out'), bench.pin('adj'), upper);
    bench.resistor(bench.pin('adj'), bench.high, lower);
    const run = await bench.dc();
    const reference = (bench.number('referenceVoltage') * upper) / (upper + bench.number('outputResistance'));
    const expected = -(reference * (1 + lower / upper) + bench.number('adjustCurrent') * lower);
    expect(12 + expected, `${part.id}: headroom`).toBeGreaterThan(bench.number('dropoutVoltage'));
    recorder.check({ circuit: this.circuit, quantity: 'Çıkış gerilimi', unit: 'V', reference: '−V_ref·(1 + R2/R1) − I_ayar·R2', part: part.id, expected, actual: run.voltageBetween(bench.pin('out'), bench.high), tolerance: 1e-4 });
  },
};

/* ------------------------------------------------------------------ motor drivers */

/**
 * Half-bridge driver ICs: every channel is driven high into a 10 Ω load to ground and low into a
 * 10 Ω load to the supply, then the other way round; with the enables low every output is off.
 * One 5 V bench supply feeds the logic and the output stage (both datasheets allow it).
 * The expectations use the output-stage law of the model with the values of the binding:
 * source V_OUT = (V_S − V0_H)·R/(R + R_H), sink V_OUT = V_S − (V_S − V0_L)·R/(R + R_L).
 */
function motorDriver(options: {
  title: string;
  logic: string;
  supply: string;
  grounds: readonly string[];
  senses?: readonly string[];
  enables: readonly string[];
  channels: readonly { input: string; output: string }[];
  stage(bench: Bench): { sourceDrop: number; sourceResistance: number; sinkDrop: number; sinkResistance: number };
}): FamilyRecipe {
  return {
    circuit: options.title,
    async run(part, recorder) {
      const load = 10;
      for (const [phase, enabled] of [[0, true], [1, true], [0, false]] as const) {
        const bench = await Bench.create(part, { supply: 5 });
        bench.wire(bench.pin(options.logic), bench.high);
        bench.wire(bench.pin(options.supply), bench.high);
        // One ground pin is enough where the package joins them; every sense pin returns to ground.
        bench.wire(bench.pin(options.grounds[0] as string), bench.low);
        for (const sense of options.senses ?? []) bench.wire(bench.pin(sense), bench.low);
        for (const enable of options.enables) bench.wire(bench.pin(enable), enabled ? bench.high : bench.low);
        const highs: boolean[] = [];
        options.channels.forEach((channel, index) => {
          const high = (index + phase) % 2 === 0;
          bench.wire(bench.pin(channel.input), high ? bench.high : bench.low);
          bench.resistor(bench.pin(channel.output), high ? bench.low : bench.high, load);
          highs.push(high);
        });
        const run = await bench.dc();
        const stage = options.stage(bench);
        const supply = run.voltageBetween(bench.high, bench.low);
        options.channels.forEach((channel, index) => {
          const high = highs[index] as boolean;
          const actual = run.voltageBetween(bench.pin(channel.output), bench.low);
          if (!enabled) {
            // Off: no current in the load, the output sits at the far end of its resistor.
            recorder.check({ circuit: this.circuit, quantity: `${channel.output} kapalı (EN = L)`, unit: 'V', reference: 'Yük akımı yok: çıkış yükün öbür ucunda', part: part.id, expected: high ? 0 : supply, actual, tolerance: 1e-4, absolute: true });
            return;
          }
          const expected = high
            ? ((supply - stage.sourceDrop) * load) / (load + stage.sourceResistance)
            : supply - ((supply - stage.sinkDrop) * load) / (load + stage.sinkResistance);
          recorder.check({ circuit: this.circuit, quantity: `${channel.output} ${high ? 'yüksek (kaynak)' : 'alçak (batan)'}`, unit: 'V', reference: high ? '(V_S − V0_H)·R/(R + R_H)' : 'V_S − (V_S − V0_L)·R/(R + R_L)', part: part.id, expected, actual, tolerance: 1e-3 });
        });
      }
    },
  };
}

const l293d = motorDriver({
  title: 'L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2)',
  logic: 'vcc1',
  supply: 'vcc2',
  grounds: ['gnd1', 'gnd2', 'gnd3', 'gnd4'],
  enables: ['en12', 'en34'],
  channels: [
    { input: 'in1', output: 'out1' },
    { input: 'in2', output: 'out2' },
    { input: 'in3', output: 'out3' },
    { input: 'in4', output: 'out4' },
  ],
  stage(bench) {
    const resistance = bench.number('outputResistance');
    const test = bench.number('saturationTestCurrent');
    return { sourceDrop: bench.number('sourceSaturationVoltage') - resistance * test, sourceResistance: resistance, sinkDrop: bench.number('sinkSaturationVoltage') - resistance * test, sinkResistance: resistance };
  },
});

const l298 = motorDriver({
  title: 'L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta',
  logic: 'vss',
  supply: 'vs',
  grounds: ['gnd'],
  senses: ['sensea', 'senseb'],
  enables: ['ena', 'enb'],
  channels: [
    { input: 'in1', output: 'out1' },
    { input: 'in2', output: 'out2' },
    { input: 'in3', output: 'out3' },
    { input: 'in4', output: 'out4' },
  ],
  stage(bench) {
    const source = bench.number('sourceSaturationVoltage2A') - bench.number('sourceSaturationVoltage1A');
    const sink = bench.number('sinkSaturationVoltage2A') - bench.number('sinkSaturationVoltage1A');
    return { sourceDrop: bench.number('sourceSaturationVoltage1A') - source, sourceResistance: source, sinkDrop: bench.number('sinkSaturationVoltage1A') - sink, sinkResistance: sink };
  },
});

/* ------------------------------------------------------------------ Darlington arrays */

function darlingtonArray(channels: number): FamilyRecipe {
  return {
    circuit: `Darlington dizisi (${channels} kanal): 5 V lojik girişle 1 kΩ yük`,
    async run(part, recorder) {
      const load = 1e3;
      // A board around the chip brings out some of its channels: those are driven, and the binding must
      // name every pin of the chip the board leaves open. The chip itself has all of them.
      const wired: number[] = [];
      for (let channel = 1; channel <= channels; channel += 1) {
        if (part.has(`in${channel}`) && part.has(`out${channel}`)) wired.push(channel);
        else expect(part.binding.unconnectedModelPins, `${part.id}: channel ${channel}`).toEqual(expect.arrayContaining([`in${channel}`, `out${channel}`]));
      }
      expect(wired, part.id).toHaveLength(/-board$/.test(part.id) ? 4 : channels);
      for (const oddOn of [true, false]) {
        const bench = await Bench.create(part, { supply: 5 });
        bench.wire(bench.pin('gnd'), bench.low);
        bench.wire(bench.pin('com'), bench.high);
        const on = new Map<number, boolean>();
        for (const channel of wired) {
          const driven = (channel % 2 === 1) === oddOn;
          bench.wire(bench.pin(`in${channel}`), driven ? bench.high : bench.low);
          bench.resistor(bench.high, bench.pin(`out${channel}`), load);
          on.set(channel, driven);
        }
        const run = await bench.dc();
        const supply = run.voltageBetween(bench.high, bench.low);
        for (const [channel, driven] of on) {
          const output = run.voltageBetween(bench.pin(`out${channel}`), bench.low);
          if (driven) {
            // A saturated Darlington: one junction drop plus the saturation of the first transistor.
            expect(output, `${part.id}: channel ${channel} on`).toBeGreaterThan(0.5);
            expect(output, `${part.id}: channel ${channel} on`).toBeLessThan(1.2);
          } else {
            recorder.check({ circuit: this.circuit, quantity: 'Kesimdeki kanalın çıkışı', unit: 'V', reference: 'yük direncinden akım akmaz: V+', part: part.id, expected: supply, actual: output, tolerance: 1e-5 });
          }
        }
      }
    },
  };
}

/* ------------------------------------------------------------------ analog switches */

const analogSwitch: FamilyRecipe = {
  circuit: 'Analog anahtar (dörtlü): 10 kΩ yük, anahtarlar sırayla açık/kapalı',
  async run(part, recorder) {
    const load = 10e3;
    for (const oddOn of [true, false]) {
      const bench = await Bench.create(part, { supply: 5 });
      bench.wire(bench.pin('VCC'), bench.high);
      bench.wire(bench.pin('GND'), bench.low);
      for (let index = 1; index <= 4; index += 1) {
        bench.wire(bench.pin(`${index}A`), bench.high);
        bench.resistor(bench.pin(`${index}B`), bench.low, load);
        bench.wire(bench.pin(`${index}C`), (index % 2 === 1) === oddOn ? bench.high : bench.low);
      }
      const run = await bench.dc();
      const supply = run.voltageBetween(bench.high, bench.low);
      for (let index = 1; index <= 4; index += 1) {
        const closed = (index % 2 === 1) === oddOn;
        const path = closed ? bench.number('onResistance') : bench.number('offResistance');
        recorder.check({
          circuit: this.circuit,
          quantity: closed ? 'Yük gerilimi (anahtar kapalı)' : 'Yük gerilimi (anahtar açık)',
          unit: 'V',
          reference: 'V·R_yük/(R_yük + R_anahtar)',
          part: part.id,
          expected: (supply * load) / (load + path),
          actual: run.voltageBetween(bench.pin(`${index}B`), bench.low),
          tolerance: closed ? 1e-4 : 1e-5,
          absolute: !closed,
        });
      }
    }
  },
};

/** A multiplexer: sections of `channels` inputs to one common pin, addressed by the select lines. */
interface MuxShape {
  title: string;
  /** Common pin and inputs of every section. */
  sections: { common: string; inputs: string[] }[];
  /** Select lines, least significant first; `perSection` gives each section its own line. */
  selects: string[];
  perSection: boolean;
}

function multiplexer(shape: MuxShape): FamilyRecipe {
  return {
    circuit: `${shape.title}: seçilen kanal 10 kΩ yüke bağlanır`,
    async run(part, recorder) {
      const load = 10e3;
      const channels = (shape.sections[0] as { inputs: string[] }).inputs.length;
      // Two addresses that are bit-wise complements: every select line is tested in both states.
      const ones = (1 << shape.selects.length) - 1;
      const first = shape.perSection ? 0b101 & ones : Math.min(channels - 1, 0b101) & ones;
      for (const address of [first, ~first & ones]) {
        for (const inhibited of [false, true]) {
          // The inhibit input is tested for the first address only.
          if (inhibited && address !== first) continue;
          const bench = await Bench.create(part, { supply: 5 });
          bench.wire(bench.pin('VCC'), bench.high);
          bench.wire(bench.pin('GND'), bench.low);
          bench.wire(bench.pin('VEE'), bench.low);
          bench.wire(bench.pin('~E'), inhibited ? bench.high : bench.low);
          shape.selects.forEach((select, bit) => bench.wire(bench.pin(select), (address >> bit) & 1 ? bench.high : bench.low));
          const selected: number[] = [];
          shape.sections.forEach((section, index) => {
            const channel = shape.perSection ? (address >> index) & 1 : address;
            selected.push(channel);
            section.inputs.forEach((input, position) => bench.wire(bench.pin(input), position === channel ? bench.high : bench.low));
            bench.resistor(bench.pin(section.common), bench.low, load);
          });
          const run = await bench.dc();
          const supply = run.voltageBetween(bench.high, bench.low);
          const on = bench.number('onResistance');
          const off = bench.number('offResistance');
          // The open channels lead to ground and lie in parallel with the load.
          const lower = parallel(load, off / (channels - 1));
          for (const section of shape.sections) {
            recorder.check({
              circuit: this.circuit,
              quantity: inhibited ? 'Ortak uç gerilimi (engelleme girişi etkin)' : 'Ortak uç gerilimi (seçili kanal)',
              unit: 'V',
              reference: inhibited ? 'bütün kanallar açık: V·R_alt/(R_açık + R_alt)' : 'V·R_alt/(R_kapalı + R_alt)',
              part: part.id,
              expected: (supply * lower) / ((inhibited ? off : on) + lower),
              actual: run.voltageBetween(bench.pin(section.common), bench.low),
              tolerance: inhibited ? 1e-5 : 1e-4,
              absolute: inhibited,
            });
          }
          expect(selected.length).toBe(shape.sections.length);
        }
      }
    },
  };
}

/* ------------------------------------------------------------------ motors and oscillators */

const dcMotor: FamilyRecipe = {
  circuit: 'DC motor / fan: 6 V, 1 Ω seri dirençle kararlı durum',
  async run(part, recorder) {
    const series = 1;
    const bench = await Bench.create(part, { supply: 6 });
    const sense = bench.resistor(bench.high, bench.pin('pos'), series);
    bench.wire(bench.pin('neg'), bench.low);
    const run = await bench.dc();
    const supply = run.voltageBetween(bench.high, bench.low);
    const torque = bench.number('torqueConstant');
    const emf = (bench.value('backEmfConstant') as number | undefined) ?? torque;
    const friction = bench.number('viscousFriction');
    const held = bench.number('frictionTorque');
    // At constant speed the torque of the current carries the friction: k_t·I = B·ω + T_s, V = R·I + k_e·ω.
    const resistance = series + bench.number('resistance');
    const speed = ((torque * supply) / resistance - held) / ((torque * emf) / resistance + friction);
    const current = (supply - emf * speed) / resistance;
    recorder.check({ circuit: this.circuit, quantity: 'Akım', unit: 'A', reference: '(V − k_e·ω)/(R_seri + R)', part: part.id, expected: current, actual: run.voltageBetween(`${sense}.1`, `${sense}.2`) / series, tolerance: 1e-6 });
    recorder.check({ circuit: this.circuit, quantity: 'Açısal hız', unit: 'rad/s', reference: '(k_t·V/R − T_s)/(k_t·k_e/R + B)', part: part.id, expected: speed, actual: Number(run.quantities('DUT').motorSpeed), tolerance: 1e-6 });
  },
};

const servo: FamilyRecipe = {
  circuit: 'Servo motor: 400 Hz kare dalga (1,25 ms darbe)',
  async run(part, recorder) {
    const bench = await Bench.create(part, { supply: 5 });
    bench.wire(bench.pin('vcc'), bench.high);
    bench.wire(bench.pin('gnd'), bench.low);
    bench.clock([bench.pin('signal')], 4, '100');
    const run = await bench.transient(0.2, 2e-5);
    const pulse = 0.5 / 400;
    const [low, high] = [bench.number('pulseMin'), bench.number('pulseMax')];
    const expected = bench.number('angleMin') + ((pulse - low) / (high - low)) * (bench.number('angleMax') - bench.number('angleMin'));
    recorder.check({ circuit: this.circuit, quantity: 'Kol açısı', unit: '°', reference: 'açı_min + (t_darbe − t_min)/(t_max − t_min)·(açı_max − açı_min)', part: part.id, expected, actual: Number(run.quantities('DUT').angleDeg), tolerance: 0.5, absolute: true });
  },
};

const oscillator: FamilyRecipe = {
  circuit: 'Osilatör modülü: 5 V beslemede çıkış frekansı',
  async run(part, recorder) {
    const frequencies: (number | null)[] = [null];
    if (part.parameterFor('frequency') !== undefined) frequencies.push(50e3);
    for (const chosen of frequencies) {
      const bench = await Bench.create(part, { supply: 5, ...(chosen === null ? {} : { set: { frequency: chosen } }) });
      bench.wire(bench.pin('vcc'), bench.high);
      bench.wire(bench.pin('gnd'), bench.low);
      bench.resistor(bench.pin('out'), bench.low, 100e3);
      const period = 1 / bench.number('frequency');
      const run = await bench.transient(20 * period, period / 50);
      const times = run.result.sweep?.values ?? [];
      const output = run.series(bench.pin('out')).map((value, index) => value - (run.series(bench.low)[index] as number));
      const rising = risingCrossings(times, output, 2.5);
      expect(rising.length, `${part.id}: rising edges in 20 periods`).toBeGreaterThanOrEqual(18);
      const measured = ((rising[rising.length - 1] as number) - (rising[0] as number)) / (rising.length - 1);
      recorder.check({ circuit: this.circuit, quantity: chosen === null ? 'Periyot (varsayılan frekans)' : 'Periyot (50 kHz seçildi)', unit: 's', reference: '1/f', part: part.id, expected: period, actual: measured, tolerance: 2e-3 });
      expect(Math.max(...output), `${part.id}: high level`).toBeGreaterThan(4.5);
      expect(Math.min(...output), `${part.id}: low level`).toBeLessThan(0.5);
    }
  },
};

/* ------------------------------------------------------------------ switches */

const pushButton: FamilyRecipe = {
  circuit: 'Buton (4 bacaklı): 1 kΩ seri dirençle, bırakılmış ve basılı',
  async run(part, recorder) {
    const series = 1e3;
    for (const pressed of [false, true]) {
      const bench = await Bench.create(part, { supply: 5, set: { pressed } });
      bench.resistor(bench.high, bench.pin('a1'), series);
      bench.wire(bench.pin('b1'), bench.low);
      const run = await bench.dc();
      const supply = run.voltageBetween(bench.high, bench.low);
      const contact = pressed ? bench.number('onResistance') : bench.number('offResistance');
      // Measured on the second pair of legs: each is joined to its neighbour inside the body.
      recorder.check({ circuit: this.circuit, quantity: pressed ? 'Kontak gerilimi (basılı)' : 'Kontak gerilimi (bırakılmış)', unit: 'V', reference: 'V·R_kontak/(R_kontak + 1 kΩ), ikinci bacak çiftinden', part: part.id, expected: (supply * contact) / (contact + series), actual: run.voltageBetween(bench.pin('a2'), bench.pin('b2')), tolerance: 1e-6 });
    }
  },
};

/** Throw switches: every pole has a common pin and the throws "a" (1 kΩ to ground) and "b" (3.3 kΩ). */
function throwSwitch(poles: readonly { common: string; a: string; b: string }[]): FamilyRecipe {
  return {
    circuit: `Anahtar (${poles.length === 1 ? 'SPDT' : 'DPDT'}): iki konumda farklı yük`,
    async run(part, recorder) {
      const series = 1e3;
      const loads = { a: 1e3, b: 3.3e3 };
      for (const position of ['a', 'b'] as const) {
        const bench = await Bench.create(part, { supply: 5, set: { position } });
        for (const pole of poles) {
          bench.resistor(bench.high, bench.pin(pole.common), series);
          bench.resistor(bench.pin(pole.a), bench.low, loads.a);
          bench.resistor(bench.pin(pole.b), bench.low, loads.b);
        }
        const run = await bench.dc();
        const supply = run.voltageBetween(bench.high, bench.low);
        const [on, off] = [bench.number('onResistance'), bench.number('offResistance')];
        const lower = parallel((position === 'a' ? on : off) + loads.a, (position === 'b' ? on : off) + loads.b);
        for (const pole of poles) {
          recorder.check({ circuit: this.circuit, quantity: `Ortak uç gerilimi (konum ${position})`, unit: 'V', reference: 'V·R_alt/(1 kΩ + R_alt); R_alt: kapalı kontağın yükü ‖ açık kontak', part: part.id, expected: (supply * lower) / (series + lower), actual: run.voltageBetween(bench.pin(pole.common), bench.low), tolerance: 1e-6 });
        }
      }
    },
  };
}

const doublePoleSwitch: FamilyRecipe = {
  circuit: 'Anahtar (DPST): iki kutup birlikte açılır ve kapanır',
  async run(part, recorder) {
    const series = 1e3;
    for (const closed of [false, true]) {
      const bench = await Bench.create(part, { supply: 5, set: { closed } });
      for (const pole of [1, 2]) {
        bench.resistor(bench.high, bench.pin(`${pole}a`), series);
        bench.wire(bench.pin(`${pole}b`), bench.low);
      }
      const run = await bench.dc();
      const supply = run.voltageBetween(bench.high, bench.low);
      const contact = closed ? bench.number('onResistance') : bench.number('offResistance');
      for (const pole of [1, 2]) {
        recorder.check({ circuit: this.circuit, quantity: closed ? 'Kontak gerilimi (kapalı)' : 'Kontak gerilimi (açık)', unit: 'V', reference: 'V·R_kontak/(R_kontak + 1 kΩ)', part: part.id, expected: (supply * contact) / (contact + series), actual: run.voltageBetween(bench.pin(`${pole}a`), bench.pin(`${pole}b`)), tolerance: 1e-6 });
      }
    }
  },
};

const dipSwitch: FamilyRecipe = {
  circuit: 'DIP anahtar: her anahtar ikili ağırlıklı bir direnci kısa devre eder',
  async run(part, recorder) {
    const series = 1e3;
    const probe = await Bench.create(part, { supply: 5 });
    const positions = probe.number('positions');
    const weight = (index: number): number => 100 * 2 ** (index - 1);
    // Odd switches closed, then the even ones: every switch is tested open and closed.
    for (const oddClosed of [true, false]) {
      const set: Record<string, boolean> = {};
      for (let index = 1; index <= positions; index += 1) set[`switch${index}`] = (index % 2 === 1) === oddClosed;
      const bench = await Bench.create(part, { supply: 5, set });
      bench.resistor(bench.high, bench.pin('a1'), series);
      for (let index = 1; index <= positions; index += 1) {
        bench.resistor(bench.pin(`a${index}`), bench.pin(`b${index}`), weight(index));
        if (index < positions) bench.wire(bench.pin(`b${index}`), bench.pin(`a${index + 1}`));
      }
      bench.wire(bench.pin(`b${positions}`), bench.low);
      const run = await bench.dc();
      const supply = run.voltageBetween(bench.high, bench.low);
      let chain = 0;
      for (let index = 1; index <= positions; index += 1) chain += parallel(weight(index), set[`switch${index}`] ? bench.number('onResistance') : bench.number('offResistance'));
      recorder.check({ circuit: this.circuit, quantity: oddClosed ? 'Zincir gerilimi (tek numaralı anahtarlar kapalı)' : 'Zincir gerilimi (çift numaralı anahtarlar kapalı)', unit: 'V', reference: 'V·ΣR/(ΣR + 1 kΩ); kapalı anahtar direncini kısa devre eder', part: part.id, expected: (supply * chain) / (chain + series), actual: run.voltageBetween(bench.pin('a1'), bench.pin(`b${positions}`)), tolerance: 1e-6 });
    }
  },
};

/* ------------------------------------------------------------------ seven-segment display */

const sevenSegment: FamilyRecipe = {
  circuit: 'Yedi parçalı gösterge: her parça anma akımı için hesaplanan dirençle',
  async run(part, recorder) {
    const supply = 5;
    const bench = await Bench.create(part, { supply });
    const commonAnode = bench.value('commonType') !== 'cathode';
    const forwardVoltage = bench.number('forwardVoltage');
    const forwardCurrent = bench.number('forwardCurrent');
    // The second common pin is joined to the first inside the body: only one of them is wired.
    bench.wire(bench.pin('com'), commonAnode ? bench.high : bench.low);
    const segments = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].filter((segment) => part.has(segment));
    for (const segment of segments) bench.resistor(bench.pin(segment), commonAnode ? bench.low : bench.high, (supply - forwardVoltage) / forwardCurrent);
    const run = await bench.dc();
    for (const segment of segments) {
      const [anode, cathode] = commonAnode ? [part.has('com2') ? 'com2' : 'com', segment] : [segment, part.has('com2') ? 'com2' : 'com'];
      recorder.check({ circuit: this.circuit, quantity: 'Parça ileri gerilimi', unit: 'V', reference: 'anma noktası: I_F akımında V_F (ikinci ortak uçtan ölçülür)', part: part.id, expected: forwardVoltage, actual: run.voltageBetween(bench.pin(anode), bench.pin(cathode)), tolerance: 1e-3 });
    }
  },
};

export const ANALOG_RECIPES: Readonly<Record<string, FamilyRecipe>> = {
  opamp: amplifier(1),
  lm358: amplifier(2),
  lm324: amplifier(4),
  comparator: comparator(1),
  lm393: comparator(2),
  lm339: comparator(4),
  ne555: timer(1),
  ne556: timer(2),
  'instrumentation-amplifier': instrumentation,
  'linear-regulator': linearRegulator,
  'adjustable-regulator': adjustableRegulator,
  'negative-linear-regulator': negativeRegulator,
  'negative-adjustable-regulator': negativeAdjustableRegulator,
  l293d,
  l298,
  uln2003a: darlingtonArray(7),
  uln2803a: darlingtonArray(8),
  'analog-switch-quad': analogSwitch,
  'analog-mux-8': multiplexer({ title: 'Analog çoklayıcı (8 kanal)', sections: [{ common: 'Z', inputs: ['Y0', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'Y7'] }], selects: ['S0', 'S1', 'S2'], perSection: false }),
  'analog-mux-dual-4': multiplexer({
    title: 'Analog çoklayıcı (çift 4 kanal)',
    sections: [
      { common: '1Z', inputs: ['1Y0', '1Y1', '1Y2', '1Y3'] },
      { common: '2Z', inputs: ['2Y0', '2Y1', '2Y2', '2Y3'] },
    ],
    selects: ['S0', 'S1'],
    perSection: false,
  }),
  'analog-mux-triple-2': multiplexer({
    title: 'Analog çoklayıcı (üçlü 2 kanal)',
    sections: [
      { common: '1Z', inputs: ['1Y0', '1Y1'] },
      { common: '2Z', inputs: ['2Y0', '2Y1'] },
      { common: '3Z', inputs: ['3Y0', '3Y1'] },
    ],
    selects: ['S1', 'S2', 'S3'],
    perSection: true,
  }),
  'dc-motor': dcMotor,
  'servo-motor': servo,
  'clock-source': oscillator,
  'push-button-4pin': pushButton,
  'switch-spdt': throwSwitch([{ common: 'common', a: 'a', b: 'b' }]),
  'switch-dpdt': throwSwitch([
    { common: '1com', a: '1a', b: '1b' },
    { common: '2com', a: '2a', b: '2b' },
  ]),
  'switch-dpst': doublePoleSwitch,
  'dip-switch-12': dipSwitch,
  'seven-segment': sevenSegment,
};

export type { FamilyRecorder };
