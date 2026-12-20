/**
 * Standart mantık tümdevrelerinin aile modelleri (74 serisi ve CD4000 serisi).
 *
 * Her tümdevre mantık girişleriyle sürülür; beklenen değerler veri sayfası işlev tablolarından ve
 * modelden bağımsız hesaplanan sayma / kaydırma / toplama sonuçlarından gelir. Her tabloda eşleşen satır
 * sayısı doğruluk raporuna yazılır.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/index.ts';
import type { LogicSymbol, ParameterMap, ScheduledStateChange } from '../../src/index.ts';
import { levelAt, runDigital } from '../helpers/digital.ts';
import { recordAccuracy } from '../helpers/harness.ts';

const SUITE = 'digital-logic-family';
/** Mikrosaniye → saniye (çekirdeğin ps tabanlı dönüşümüyle bit düzeyinde aynı). */
const us = (value: number): number => Math.round(value * 1e6) / 1e12;

type Step = Record<string, LogicSymbol>;

interface Bench {
  /** Giriş bacağı → başlangıç seviyesi (her biri ayrı bir mantık girişiyle sürülür). */
  inputs: Step;
  /** Okunan çıkış bacakları; beklenen dizgiler bu sırayladır. */
  outputs: string[];
  params?: ParameterMap;
  /** Tümdevrenin kendi çıkışından girişine bağlantılar: [çıkış, giriş]. */
  links?: [string, string][];
  /** Çekme direnci bağlanan çıkışlar (açık akaç). */
  pullUps?: string[];
}

/** Adım dizisi ve her adımdan sonra beklenen çıkışlar. */
class Script {
  readonly steps: Step[] = [];
  readonly checks: { index: number; expected: string; label: string }[] = [];

  /** Girişleri değiştirir (bir adım = 1 µs). */
  do(step: Step): this {
    this.steps.push(step);
    return this;
  }

  /** Bacağa bir darbe uygular: etkin seviyeye gider ve geri döner (iki adım). */
  pulse(pin: string, active: LogicSymbol = 'H'): this {
    this.steps.push({ [pin]: active }, { [pin]: active === 'H' ? 'L' : 'H' });
    return this;
  }

  /** Şu ana kadarki adımlardan sonra çıkışların beklenen seviyeleri. */
  expect(expected: string, label: string): this {
    this.checks.push({ index: this.steps.length, expected, label });
    return this;
  }
}

/** Değeri en düşük anlamlı bit başta olacak biçimde seviye dizgisine çevirir. */
const bits = (value: number, width: number): string => Array.from({ length: width }, (_, bit) => ((value >> bit) & 1 ? 'H' : 'L')).join('');
/** Değeri girişlere dağıtır (ilk bacak en düşük anlamlı bit). */
const assign = (pins: string[], value: number): Step => Object.fromEntries(pins.map((pin, bit) => [pin, (value >> bit) & 1 ? 'H' : 'L'])) as Step;
const range = (count: number, name: (index: number) => string): string[] => Array.from({ length: count }, (_, index) => name(index));

async function play(title: string, modelId: string, bench: Bench, script: Script, source: string): Promise<void> {
  const builder = new ProjectBuilder(modelId).add('U1', modelId, bench.params ?? {});
  const inputs = Object.keys(bench.inputs);
  inputs.forEach((pin, index) => {
    builder.add(`I${index}`, 'logic-input', { level: bench.inputs[pin] as LogicSymbol });
    builder.connect(`i${index}`, [`I${index}.out`, { componentId: 'U1', pinId: pin }]);
  });
  bench.outputs.forEach((pin, index) => {
    builder.connect(`o${index}`, [{ componentId: 'U1', pinId: pin }]);
    for (const [from, to] of bench.links ?? []) if (from === pin) builder.connect(`o${index}`, [{ componentId: 'U1', pinId: to }]);
    if (bench.pullUps?.includes(pin)) builder.add(`P${index}`, 'logic-pull-up').connect(`o${index}`, [`P${index}.a`]);
  });
  const events: ScheduledStateChange[] = [];
  script.steps.forEach((step, k) => {
    for (const [pin, level] of Object.entries(step)) {
      const index = inputs.indexOf(pin);
      if (index < 0) throw new Error(`${title}: "${pin}" girişlerde yok`);
      events.push({ time: us(k + 1), componentId: `I${index}`, state: { level } });
    }
  });
  const result = await runDigital(builder.build(), us(script.steps.length + 1), { events, maxPoints: 200_000 });
  expect(result.status, `${title}: ${result.diagnostics.map((entry) => entry.message).join(' | ')}`).toBe('completed');
  let matching = 0;
  for (const check of script.checks) {
    const measured = bench.outputs.map((_, index) => levelAt(result, `o${index}`, us(check.index + 0.9))).join('');
    if (measured === check.expected) matching++;
    else expect.soft(measured, `${title}: ${check.label} (adım ${check.index})`).toBe(check.expected);
  }
  recordAccuracy(SUITE, `${title}: eşleşen satır`, script.checks.length, matching, { absolute: 0, unit: 'satır', source });
}

/* ------------------------------------------------------------------ */
/* Kapı dizisi                                                          */
/* ------------------------------------------------------------------ */

describe('kapı dizisi (74xx / CD4000 kapıları)', () => {
  const reference: Record<string, (ones: number, count: number) => boolean> = {
    and: (ones, count) => ones === count,
    nand: (ones, count) => ones !== count,
    or: (ones) => ones > 0,
    nor: (ones) => ones === 0,
    xor: (ones) => ones % 2 === 1,
    xnor: (ones) => ones % 2 === 0,
  };
  const popcount = (value: number): number => value.toString(2).replace(/0/g, '').length;

  for (const [kind, inputCount] of [
    ['nand', 2], ['nor', 2], ['and', 2], ['or', 2], ['xor', 2], ['xnor', 2],
    ['nand', 3], ['nor', 3], ['and', 3], ['or', 3], ['nand', 4], ['nor', 4], ['and', 4], ['or', 4], ['nand', 8],
  ] as const) {
    it(`${inputCount} girişli ${kind}: eksiksiz doğruluk tablosu`, async () => {
      const pins = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].slice(0, inputCount).map((letter) => `1${letter}`);
      const script = new Script();
      for (let value = 0; value < 2 ** inputCount; value++) {
        script.do(assign(pins, value)).expect((reference[kind] as (ones: number, count: number) => boolean)(popcount(value), inputCount) ? 'H' : 'L', `giriş ${value.toString(2)}`);
      }
      await play(`Kapı dizisi ${kind} (${inputCount} giriş)`, 'logic-gate-array', { inputs: assign(pins, 0), outputs: ['1Y'], params: { function: kind, gates: 1, inputs: inputCount } }, script, 'Boole işlevi (bağımsız hesap)');
    });
  }

  it('evirici ve tampon; altı bölüm birbirinden bağımsız', async () => {
    const pins = range(6, (k) => `${k + 1}A`);
    for (const kind of ['not', 'buffer'] as const) {
      const script = new Script();
      for (const value of [0, 1, 2, 4, 8, 16, 32, 63, 21, 42]) {
        const expected = kind === 'not' ? 63 - value : value;
        script.do(assign(pins, value)).expect(bits(expected, 6), `giriş ${value.toString(2)}`);
      }
      await play(`Kapı dizisi ${kind} (altılı)`, 'logic-gate-array', { inputs: assign(pins, 0), outputs: range(6, (k) => `${k + 1}Y`), params: { function: kind, gates: 6 } }, script, 'Boole işlevi');
    }
  });

  it('açık akaç çıkış yüksek seviyeyi sürmez; çekme direnciyle yüksek okunur', async () => {
    const script = new Script().expect('ZH', 'A=B=L: çıkış bırakılmış').do({ '1A': 'H', '1B': 'H', '2A': 'H', '2B': 'H' }).expect('LL', 'A=B=H: alçağa çeker');
    await play('Kapı dizisi açık akaç NAND', 'logic-gate-array', {
      inputs: { '1A': 'L', '1B': 'L', '2A': 'L', '2B': 'L' },
      outputs: ['1Y', '2Y'],
      params: { function: 'nand', gates: 2, inputs: 2, openDrain: true },
      pullUps: ['2Y'],
    }, script, '74HC03 işlev tablosu');
  });

  it('TTL ailesinde bağlanmamış giriş yüksek okunur; CMOS ailesinde belirsizdir', async () => {
    const bench = (floating: string): Bench => ({ inputs: { '1A': 'H' }, outputs: ['1Y'], params: { function: 'nand', gates: 1, inputs: 2, floatingInputs: floating } });
    await play('Kapı dizisi açık giriş (TTL)', 'logic-gate-array', bench('high'), new Script().expect('L', '1B açık = H → NAND(H,H) = L'), '74LS: açık giriş yüksek');
    await play('Kapı dizisi açık giriş (CMOS)', 'logic-gate-array', bench('unknown'), new Script().expect('X', '1B açık = X').do({ '1A': 'L' }).expect('H', 'A = L belirsizliği bastırır'), 'CMOS: açık giriş belirsiz');
  });
});

/* ------------------------------------------------------------------ */
/* Flip-floplar ve tutucular                                            */
/* ------------------------------------------------------------------ */

describe('flip-floplar', () => {
  it('CD4013: saatli yükleme ve etkin-yüksek eşzamansız kur/sil', async () => {
    const script = new Script()
      .expect('LH', 'başlangıç')
      .do({ '1D': 'H' }).pulse('1CLK').expect('HL', 'CLK↑ D=H')
      .do({ '1D': 'L' }).expect('HL', 'saat yokken D değişimi etkisiz')
      .pulse('1CLK').expect('LH', 'CLK↑ D=L')
      .do({ '1SET': 'H' }).expect('HL', 'SET')
      .do({ '1RST': 'H' }).expect('HH', 'SET = RESET = H')
      .do({ '1SET': 'L' }).expect('LH', 'yalnız RESET')
      .do({ '1D': 'H' }).pulse('1CLK').expect('LH', 'RESET etkinken saat etkisiz')
      .do({ '1RST': 'L' }).pulse('1CLK').expect('HL', 'RESET bırakıldı, CLK↑ D=H');
    await play('CD4013', 'cd4013', { inputs: { '1D': 'L', '1CLK': 'L', '1SET': 'L', '1RST': 'L' }, outputs: ['1Q', '~1Q'] }, script, 'CD4013B veri sayfası işlev tablosu');
  });

  const jkTable = (clock: string, j: string, k: string, kInverted: boolean): Script => {
    const script = new Script().expect('LH', 'başlangıç');
    const drive = (jLevel: LogicSymbol, kLevel: LogicSymbol): Step => ({ [j]: jLevel, [k]: kInverted ? (kLevel === 'H' ? 'L' : 'H') : kLevel });
    // Tam bir saat darbesi: yükselen kenarlı tür ilk adımda, düşen kenarlı tür ikinci adımda tetiklenir.
    const edge = (): void => {
      script.pulse(clock);
    };
    script.do(drive('H', 'L'));
    edge();
    script.expect('HL', 'J=1 K=0: kur');
    script.do(drive('L', 'L'));
    edge();
    script.expect('HL', 'J=0 K=0: tut');
    script.do(drive('L', 'H'));
    edge();
    script.expect('LH', 'J=0 K=1: sil');
    script.do(drive('H', 'H'));
    edge();
    script.expect('HL', 'J=1 K=1: değiştir');
    edge();
    script.expect('LH', 'J=1 K=1: yine değiştir');
    return script;
  };

  it('74x107 (düşen kenar): JK tablosu ve eşzamansız silme', async () => {
    const script = jkTable('1CLK', '1J', '1K', false);
    script.do({ '1J': 'H', '1K': 'L' }).do({ '1CLK': 'H' }).expect('LH', 'yükselen kenar durumu değiştirmez').do({ '1CLK': 'L' }).expect('HL', 'düşen kenarda kur');
    script.do({ '~1CLR': 'L' }).expect('LH', 'eşzamansız silme').pulse('1CLK').expect('LH', 'silme etkinken saat etkisiz');
    await play('74x107', '74x107', { inputs: { '1J': 'L', '1K': 'L', '1CLK': 'L', '~1CLR': 'H' }, outputs: ['1Q', '~1Q'] }, script, '74HC107 veri sayfası işlev tablosu');
  });

  it('74x109 (yükselen kenar, J-K̄): JK tablosu, kur/sil', async () => {
    const script = jkTable('1CLK', '1J', '~1K', true);
    script.do({ '~1PRE': 'L' }).expect('HL', 'eşzamansız kurma').do({ '~1CLR': 'L' }).expect('HH', 'PRE = CLR = L').do({ '~1PRE': 'H' }).expect('LH', 'yalnız silme');
    await play('74x109', '74x109', { inputs: { '1J': 'L', '~1K': 'H', '1CLK': 'L', '~1PRE': 'H', '~1CLR': 'H' }, outputs: ['1Q', '~1Q'] }, script, '74HC109 veri sayfası işlev tablosu');
  });

  it('74x112 (düşen kenar) ve CD4027 (yükselen kenar): JK tablosu', async () => {
    await play('74x112', '74x112', { inputs: { '2J': 'L', '2K': 'L', '2CLK': 'L', '~2PRE': 'H', '~2CLR': 'H' }, outputs: ['2Q', '~2Q'] }, jkTable('2CLK', '2J', '2K', false), '74HC112 veri sayfası işlev tablosu');
    const script = jkTable('1CLK', '1J', '1K', false);
    script.do({ '1SET': 'H' }).expect('HL', 'SET').do({ '1SET': 'L', '1RST': 'H' }).expect('LH', 'RESET');
    await play('CD4027', 'cd4027', { inputs: { '1J': 'L', '1K': 'L', '1CLK': 'L', '1SET': 'L', '1RST': 'L' }, outputs: ['1Q', '~1Q'] }, script, 'CD4027B veri sayfası işlev tablosu');
  });

  it('74x174 / 74x273: ortak saatle yükleme ve eşzamansız silme', async () => {
    for (const [modelId, width] of [['74x174', 6], ['74x273', 8]] as const) {
      const data = range(width, (k) => `${k + 1}D`);
      const mask = 2 ** width - 1;
      const script = new Script().expect(bits(0, width), 'başlangıç');
      for (const value of [0x2d & mask, 0xd2 & mask, mask]) script.do(assign(data, value)).expect(script.checks.at(-1)?.expected ?? '', 'saat yokken tutma').pulse('CLK').expect(bits(value, width), `yükle ${value}`);
      script.do({ '~CLR': 'L' }).expect(bits(0, width), 'silme');
      await play(modelId, modelId, { inputs: { ...assign(data, 0), CLK: 'L', '~CLR': 'H' }, outputs: range(width, (k) => `${k + 1}Q`) }, script, `${modelId} veri sayfası işlev tablosu`);
    }
  });

  it('74x175: Q ve Q̄ çıkışları', async () => {
    const data = range(4, (k) => `${k + 1}D`);
    const script = new Script().do(assign(data, 0b1010)).pulse('CLK').expect(bits(0b1010, 4) + bits(0b0101, 4), 'yükle 1010').do({ '~CLR': 'L' }).expect(bits(0, 4) + bits(15, 4), 'silme');
    await play('74x175', '74x175', { inputs: { ...assign(data, 0), CLK: 'L', '~CLR': 'H' }, outputs: [...range(4, (k) => `${k + 1}Q`), ...range(4, (k) => `~${k + 1}Q`)] }, script, '74HC175 veri sayfası işlev tablosu');
  });

  it('74x374 (kenar) ve 74x373 (saydam tutucu): üç durumlu çıkışlar', async () => {
    const data = range(8, (k) => `${k + 1}D`);
    const outputs = range(8, (k) => `${k + 1}Q`);
    const flop = new Script()
      .do(assign(data, 0xa5)).expect(bits(0, 8), 'saat yokken içerik değişmez')
      .pulse('CLK').expect(bits(0xa5, 8), 'yükselen kenarda yükle')
      .do({ '~OE': 'H' }).expect('ZZZZZZZZ', 'çıkışlar yüksek empedans')
      .do(assign(data, 0x3c)).pulse('CLK').do({ '~OE': 'L' }).expect(bits(0x3c, 8), 'çıkış kapalıyken de yüklenir');
    await play('74x374', '74x374', { inputs: { ...assign(data, 0), CLK: 'L', '~OE': 'L' }, outputs }, flop, '74HC374 veri sayfası işlev tablosu');
    const latch = new Script()
      .do(assign(data, 0xa5)).expect(bits(0, 8), 'LE alçak: tutma')
      .do({ LE: 'H' }).expect(bits(0xa5, 8), 'LE yüksek: saydam')
      .do(assign(data, 0x5a)).expect(bits(0x5a, 8), 'saydamken veriyi izler')
      .do({ LE: 'L' }).do(assign(data, 0xff)).expect(bits(0x5a, 8), 'LE alçak: son değer tutulur')
      .do({ '~OE': 'H' }).expect('ZZZZZZZZ', 'yüksek empedans');
    await play('74x373', '74x373', { inputs: { ...assign(data, 0), LE: 'L', '~OE': 'L' }, outputs }, latch, '74HC373 veri sayfası işlev tablosu');
  });

  it('74x377: saat etkinleştirme', async () => {
    const data = range(8, (k) => `${k + 1}D`);
    const script = new Script()
      .do(assign(data, 0x81)).pulse('CLK').expect(bits(0x81, 8), '~G alçak: yükle')
      .do({ '~G': 'H' }).do(assign(data, 0x7e)).pulse('CLK').expect(bits(0x81, 8), '~G yüksek: tut');
    await play('74x377', '74x377', { inputs: { ...assign(data, 0), CLK: 'L', '~G': 'L' }, outputs: range(8, (k) => `${k + 1}Q`) }, script, '74HC377 veri sayfası işlev tablosu');
  });
});

describe('tutucular ve yazmaçlar', () => {
  it('74x259: adreslenebilir tutucu, bellek, seçici ve silme kipleri', async () => {
    const address = ['S0', 'S1', 'S2'];
    const script = new Script()
      .do({ ...assign(address, 3), D: 'H' }).expect(bits(0, 8), '~G yüksek: bellek')
      .do({ '~G': 'L' }).expect(bits(1 << 3, 8), 'adres 3 ← 1')
      .do({ '~G': 'H' }).do({ ...assign(address, 6) }).do({ '~G': 'L' }).expect(bits((1 << 3) | (1 << 6), 8), 'adres 6 ← 1, 3 korunur')
      .do({ D: 'L' }).expect(bits(1 << 3, 8), 'adres 6 ← 0')
      .do({ '~G': 'H' }).do({ '~CLR': 'L' }).expect(bits(0, 8), 'silme')
      .do({ D: 'H', '~G': 'L' }).expect(bits(1 << 6, 8), 'seçici kipi: yalnız adreslenen çıkış')
      .do(assign(address, 1)).expect(bits(1 << 1, 8), 'seçici kipi: adres 1');
    await play('74x259', '74x259', { inputs: { ...assign(address, 0), D: 'L', '~G': 'H', '~CLR': 'H' }, outputs: range(8, (k) => `Q${k}`) }, script, '74HC259 veri sayfası işlev tablosu');
  });

  it('CD4043: kur, sil, tut; S = R = 1 iken Q = 1; ENABLE alçakken yüksek empedans', async () => {
    const script = new Script()
      .expect('LL', 'başlangıç')
      .do({ S1: 'H' }).expect('HL', 'S1').do({ S1: 'L' }).expect('HL', 'tut')
      .do({ R1: 'H' }).expect('LL', 'R1').do({ S1: 'H' }).expect('HL', 'S = R = 1: Q = 1')
      .do({ S2: 'H' }).expect('HH', 'ikinci tutucu bağımsız')
      .do({ EN: 'L' }).expect('ZZ', 'ENABLE alçak');
    await play('CD4043', 'cd4043', { inputs: { EN: 'H', S1: 'L', R1: 'L', S2: 'L', R2: 'L' }, outputs: ['Q1', 'Q2'] }, script, 'CD4043B veri sayfası işlev tablosu');
  });

  it('74x173: veri ve çıkış etkinleştirme, eşzamansız silme', async () => {
    const data = range(4, (k) => `${k + 1}D`);
    const script = new Script()
      .do(assign(data, 0b1001)).pulse('CLK').expect(bits(0b1001, 4), 'yükle')
      .do({ '~G1': 'H' }).do(assign(data, 0b0110)).pulse('CLK').expect(bits(0b1001, 4), '~G1 yüksek: tut')
      .do({ '~G1': 'L', '~N': 'H' }).expect('ZZZZ', '~N yüksek: yüksek empedans')
      .pulse('CLK').do({ '~N': 'L' }).expect(bits(0b0110, 4), 'çıkış kapalıyken yüklendi')
      .do({ CLR: 'H' }).expect(bits(0, 4), 'silme');
    await play('74x173', '74x173', { inputs: { ...assign(data, 0), CLK: 'L', '~G1': 'L', '~G2': 'L', '~M': 'L', '~N': 'L', CLR: 'L' }, outputs: range(4, (k) => `${k + 1}Q`) }, script, '74HC173 veri sayfası işlev tablosu');
  });
});

/* ------------------------------------------------------------------ */
/* Sayıcılar                                                            */
/* ------------------------------------------------------------------ */

describe('sayıcılar', () => {
  const Q4 = ['QA', 'QB', 'QC', 'QD'];
  const DATA4 = ['A', 'B', 'C', 'D'];

  for (const [modelId, synchronous] of [['74x161', false], ['74x163', true]] as const) {
    it(`${modelId}: sayma, yükleme, durdurma, RCO ve ${synchronous ? 'eşzamanlı' : 'eşzamansız'} silme`, async () => {
      const script = new Script().expect(bits(0, 4) + 'L', 'başlangıç');
      for (let count = 1; count <= 17; count++) script.pulse('CLK').expect(bits(count % 16, 4) + (count % 16 === 15 ? 'H' : 'L'), `sayı ${count % 16}`);
      script.do({ ...assign(DATA4, 13), '~LOAD': 'L' }).expect(bits(1, 4) + 'L', 'yükleme eşzamanlıdır: saat bekler');
      script.pulse('CLK').expect(bits(13, 4) + 'L', 'yükle 13').do({ '~LOAD': 'H' });
      script.pulse('CLK').pulse('CLK').expect(bits(15, 4) + 'H', '15: RCO yüksek');
      script.do({ ENT: 'L' }).expect(bits(15, 4) + 'L', 'ENT alçak: RCO alçak').pulse('CLK').expect(bits(15, 4) + 'L', 'ENT alçak: sayma durur');
      script.do({ ENT: 'H', ENP: 'L' }).pulse('CLK').expect(bits(15, 4) + 'H', 'ENP alçak: sayma durur, RCO etkilenmez');
      script.do({ ENP: 'H', '~CLR': 'L' });
      if (synchronous) script.expect(bits(15, 4) + 'H', 'eşzamanlı silme saat bekler').pulse('CLK').expect(bits(0, 4) + 'L', 'saatle silindi');
      else script.expect(bits(0, 4) + 'L', 'eşzamansız silme hemen');
      await play(modelId, modelId, { inputs: { '~CLR': 'H', CLK: 'L', ...assign(DATA4, 0), ENP: 'H', ENT: 'H', '~LOAD': 'H' }, outputs: [...Q4, 'RCO'] }, script, `SN${modelId.replace('x', 'HC')} veri sayfası işlev tablosu`);
    });
  }

  it('74x191: yukarı/aşağı sayma, eşzamansız yükleme, MAX/MIN ve ~RCO', async () => {
    const script = new Script().expect(bits(0, 4) + 'LH', 'başlangıç (yukarı, 0)');
    script.pulse('CLK').pulse('CLK').expect(bits(2, 4) + 'LH', 'yukarı: 2');
    script.do({ 'D/~U': 'H' }).pulse('CLK').pulse('CLK').expect(bits(0, 4) + 'HL', 'aşağı: 0 → MAX/MIN yüksek, saat alçak: ~RCO alçak');
    script.do({ CLK: 'H' }).expect(bits(15, 4) + 'LH', 'aşağı: 0 → 15').do({ CLK: 'L' });
    script.do({ ...assign(DATA4, 9), '~LOAD': 'L' }).expect(bits(9, 4) + 'LH', 'eşzamansız yükleme').do({ '~LOAD': 'H' });
    script.do({ '~CTEN': 'H' }).pulse('CLK').expect(bits(9, 4) + 'LH', '~CTEN yüksek: sayma durur');
    script.do({ '~CTEN': 'L', 'D/~U': 'L' });
    for (let count = 10; count <= 15; count++) script.pulse('CLK');
    script.expect(bits(15, 4) + 'HL', 'yukarı: 15 → MAX/MIN yüksek');
    await play('74x191', '74x191', { inputs: { '~CTEN': 'L', 'D/~U': 'L', CLK: 'L', '~LOAD': 'H', ...assign(DATA4, 0) }, outputs: [...Q4, 'MAX/MIN', '~RCO'] }, script, 'SN74HC191 veri sayfası işlev tablosu');
  });

  it('74x193: çift saatli yukarı/aşağı sayma, ~CO ve ~BO', async () => {
    const script = new Script().expect(bits(0, 4) + 'HH', 'başlangıç');
    script.pulse('UP', 'L').pulse('UP', 'L').expect(bits(2, 4) + 'HH', 'UP yükselen kenarı: 2');
    script.pulse('DOWN', 'L').pulse('DOWN', 'L').expect(bits(0, 4) + 'HH', 'DOWN yükselen kenarı: 0');
    script.do({ DOWN: 'L' }).expect(bits(0, 4) + 'HL', '0 ve DOWN alçak: ~BO alçak').do({ DOWN: 'H' }).expect(bits(15, 4) + 'HH', 'aşağı taşma: 15');
    script.do({ UP: 'L' }).expect(bits(15, 4) + 'LH', '15 ve UP alçak: ~CO alçak').do({ UP: 'H' }).expect(bits(0, 4) + 'HH', 'yukarı taşma: 0');
    script.do({ ...assign(DATA4, 6), '~LOAD': 'L' }).expect(bits(6, 4) + 'HH', 'eşzamansız yükleme').do({ '~LOAD': 'H' });
    script.do({ CLR: 'H' }).expect(bits(0, 4) + 'HH', 'silme');
    await play('74x193', '74x193', { inputs: { UP: 'H', DOWN: 'H', '~LOAD': 'H', CLR: 'L', ...assign(DATA4, 0) }, outputs: [...Q4, '~CO', '~BO'] }, script, 'SN74HC193 veri sayfası işlev tablosu');
  });

  it('74x390 ve 74x90: QA → CKB bağlanınca BCD sayar', async () => {
    const bcd = new Script().expect(bits(0, 4), 'başlangıç');
    for (let count = 1; count <= 11; count++) bcd.pulse('1CKA').expect(bits(count % 10, 4), `sayı ${count % 10}`);
    bcd.do({ '1CLR': 'H' }).expect(bits(0, 4), 'silme');
    await play('74x390', '74x390', { inputs: { '1CKA': 'L', '1CLR': 'L' }, outputs: ['1QA', '1QB', '1QC', '1QD'], links: [['1QA', '1CKB']] }, bcd, 'SN74HC390 veri sayfası BCD sayma dizisi');

    const decade = new Script().expect(bits(0, 4), 'başlangıç');
    for (let count = 1; count <= 10; count++) decade.pulse('CKA').expect(bits(count % 10, 4), `sayı ${count % 10}`);
    decade.pulse('CKA').pulse('CKA').do({ 'R9(1)': 'H', 'R9(2)': 'H' }).expect(bits(9, 4), 'R9: 9\'a kur');
    decade.do({ 'R0(1)': 'H', 'R0(2)': 'H' }).expect(bits(9, 4), 'R9, R0\'a baskındır').do({ 'R9(1)': 'L' }).expect(bits(0, 4), 'R0: sıfırla');
    await play('74x90', '74x90', { inputs: { CKA: 'L', 'R0(1)': 'L', 'R0(2)': 'L', 'R9(1)': 'L', 'R9(2)': 'L' }, outputs: Q4, links: [['QA', 'CKB']] }, decade, 'SN74LS90 veri sayfası BCD sayma dizisi');
  });

  it('74x393 ve 74x93: 4 bit ikili sayma (düşen kenar)', async () => {
    const binary = new Script().do({ '2A': 'H' }).expect(bits(0, 4), 'yükselen kenar saymaz').do({ '2A': 'L' }).expect(bits(1, 4), 'düşen kenar sayar');
    for (let count = 2; count <= 17; count++) binary.pulse('2A').expect(bits(count % 16, 4), `sayı ${count % 16}`);
    binary.do({ '2CLR': 'H' }).expect(bits(0, 4), 'silme');
    await play('74x393', '74x393', { inputs: { '2A': 'L', '2CLR': 'L' }, outputs: ['2QA', '2QB', '2QC', '2QD'] }, binary, 'SN74HC393 veri sayfası sayma dizisi');

    const ripple = new Script();
    for (let count = 1; count <= 17; count++) ripple.pulse('CKA').expect(bits(count % 16, 4), `sayı ${count % 16}`);
    ripple.do({ 'R0(1)': 'H' }).expect(bits(1, 4), 'tek R0 girişi etkisiz').do({ 'R0(2)': 'H' }).expect(bits(0, 4), 'R0(1)·R0(2): sıfırla');
    await play('74x93', '74x93', { inputs: { CKA: 'L', 'R0(1)': 'L', 'R0(2)': 'L' }, outputs: Q4, links: [['QA', 'CKB']] }, ripple, 'SN74LS93 veri sayfası sayma dizisi');
  });

  it('CD4022: sekiz çözülmüş çıkış, saat engelleme, elde çıkışı', async () => {
    const outputs = [...range(8, (k) => `Q${k}`), 'CO'];
    const row = (count: number): string => range(8, (k) => (k === count ? 'H' : 'L')).join('') + (count < 4 ? 'H' : 'L');
    const script = new Script().expect(row(0), 'başlangıç');
    for (let count = 1; count <= 9; count++) script.pulse('CLK').expect(row(count % 8), `sayı ${count % 8}`);
    script.do({ INH: 'H' }).pulse('CLK').expect(row(1), 'saat engelleme: saymaz');
    script.do({ CLK: 'H' }).do({ INH: 'L' }).expect(row(2), 'saat yüksekken engellemenin düşen kenarı sayar').do({ CLK: 'L' });
    script.do({ RST: 'H' }).expect(row(0), 'sıfırlama');
    await play('CD4022', 'cd4022', { inputs: { CLK: 'L', INH: 'L', RST: 'L' }, outputs }, script, 'CD4022B veri sayfası zamanlama çizelgesi');
  });

  it('CD4020 / CD4040 / CD4024 / CD4060: kat çıkışları sayının ikili bitleridir', async () => {
    const cases: [string, string, number[], number][] = [
      ['cd4040', 'CLK', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 4200],
      ['cd4020', 'CLK', [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 9000],
      ['cd4024', 'CLK', [1, 2, 3, 4, 5, 6, 7], 150],
      ['cd4060', 'RS', [4, 5, 6, 7, 8, 9, 10, 12, 13, 14], 9000],
    ];
    for (const [modelId, clock, taps, pulses] of cases) {
      const stages = Math.max(...taps);
      const expected = (count: number): string => taps.map((tap) => ((count % 2 ** stages >> (tap - 1)) & 1 ? 'H' : 'L')).join('');
      const script = new Script().expect(expected(0), 'başlangıç').do({ [clock]: 'H' }).expect(expected(0), 'yükselen kenar saymaz').do({ [clock]: 'L' }).expect(expected(1), 'düşen kenar sayar');
      for (let count = 2; count <= pulses; count++) {
        script.pulse(clock);
        if (count < 40 || count % 997 === 0 || count === pulses) script.expect(expected(count), `sayı ${count}`);
      }
      script.do({ RST: 'H' }).expect(expected(0), 'sıfırlama');
      await play(modelId.toUpperCase(), modelId, { inputs: { [clock]: 'L', RST: 'L' }, outputs: taps.map((tap) => `Q${tap}`) }, script, `${modelId.toUpperCase()}B: kat n çıkışı = ⌊sayı / 2ⁿ⁻¹⌋ mod 2`);
    }
  });

  it('CD4060 osilatör bacakları iki eviricidir', async () => {
    const script = new Script().expect('HL', 'RS alçak: RTC yüksek, CTC alçak').do({ RS: 'H' }).expect('LH', 'RS yüksek').do({ RST: 'H' }).expect('HL', 'sıfırlama osilatörü durdurur');
    await play('CD4060 osilatör', 'cd4060', { inputs: { RS: 'L', RST: 'L' }, outputs: ['RTC', 'CTC'] }, script, '74HC4060 mantık şeması');
  });

  const SEGMENT_PINS = ['SEG_A', 'SEG_B', 'SEG_C', 'SEG_D', 'SEG_E', 'SEG_F', 'SEG_G'];
  const pattern = (letters: string): string => [...'abcdefg'].map((letter) => (letters.includes(letter) ? 'H' : 'L')).join('');
  const TAILED = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];

  it('CD4026: yedi parçalı kodlar, elde çıkışı, görüntü etkinleştirme', async () => {
    const script = new Script().expect(pattern(TAILED[0] as string) + 'HH', 'başlangıç: 0');
    for (let count = 1; count <= 10; count++) {
      const digit = count % 10;
      script.pulse('CLK').expect(pattern(TAILED[digit] as string) + (digit < 5 ? 'H' : 'L') + 'H', `rakam ${digit}`);
    }
    script.do({ DEI: 'L' }).expect(pattern('') + 'HL', 'DEI alçak: parçalar söner, DEO alçak');
    script.do({ DEI: 'H', INH: 'H' }).pulse('CLK').expect(pattern(TAILED[0] as string) + 'HH', 'saat engelleme');
    await play('CD4026', 'cd4026', { inputs: { CLK: 'L', INH: 'L', RST: 'L', DEI: 'H' }, outputs: [...SEGMENT_PINS, 'CO', 'DEO'] }, script, 'CD4026B veri sayfası çıkış çizelgesi');
  });

  it('CD4033: sıfır karartma (RBI / RBO) ve lamba sınaması', async () => {
    const script = new Script().expect(pattern('') + 'L', 'RBI alçak ve sayı 0: karartılır, RBO alçak');
    script.do({ RBI: 'H' }).expect(pattern(TAILED[0] as string) + 'H', 'RBI yüksek: 0 gösterilir');
    script.do({ RBI: 'L' }).pulse('CLK').expect(pattern(TAILED[1] as string) + 'H', 'sıfırdan farklı rakam her zaman gösterilir');
    script.do({ LT: 'H' }).expect(pattern('abcdefg') + 'H', 'lamba sınaması');
    await play('CD4033', 'cd4033', { inputs: { CLK: 'L', INH: 'L', RST: 'L', RBI: 'L', LT: 'L' }, outputs: [...SEGMENT_PINS, 'RBO'] }, script, 'CD4033B veri sayfası işlev açıklaması');
  });

  it('CD4029: ikili / onlu, yukarı / aşağı, ön ayar ve elde', async () => {
    const outputs = ['Q1', 'Q2', 'Q3', 'Q4', '~CO'];
    const jam = ['J1', 'J2', 'J3', 'J4'];
    const script = new Script().expect(bits(0, 4) + 'H', 'başlangıç (onlu, yukarı)');
    for (let count = 1; count <= 9; count++) script.pulse('CLK');
    script.expect(bits(9, 4) + 'L', 'onlu yukarı: 9 → elde alçak').pulse('CLK').expect(bits(0, 4) + 'H', '9 → 0');
    script.do({ 'U/D': 'L' }).expect(bits(0, 4) + 'L', 'aşağı ve 0: elde alçak').pulse('CLK').expect(bits(9, 4) + 'H', 'onlu aşağı: 0 → 9');
    script.do({ 'B/D': 'H', 'U/D': 'H', ...assign(jam, 14), PE: 'H' }).expect(bits(14, 4) + 'H', 'eşzamansız ön ayar: 14').do({ PE: 'L' });
    script.pulse('CLK').expect(bits(15, 4) + 'L', 'ikili yukarı: 15 → elde alçak').pulse('CLK').expect(bits(0, 4) + 'H', '15 → 0');
    script.do({ '~CI': 'H' }).pulse('CLK').expect(bits(0, 4) + 'H', 'elde girişi yüksek: sayma durur, elde çıkışı yüksek');
    await play('CD4029', 'cd4029', { inputs: { PE: 'L', ...assign(jam, 0), '~CI': 'L', 'B/D': 'L', 'U/D': 'H', CLK: 'L' }, outputs }, script, 'CD4029B veri sayfası işlev tablosu');
  });

  it('CD4510 (BCD) ve CD4516 (ikili): sıfırlama, ön ayar, yukarı/aşağı', async () => {
    for (const [modelId, modulus] of [['cd4510', 10], ['cd4516', 16]] as const) {
      const preset = ['P1', 'P2', 'P3', 'P4'];
      const script = new Script().expect(bits(0, 4) + 'H', 'başlangıç');
      for (let count = 1; count < modulus; count++) script.pulse('CLK');
      script.expect(bits(modulus - 1, 4) + 'L', 'uç değer: elde alçak').pulse('CLK').expect(bits(0, 4) + 'H', 'taşma');
      script.do({ 'U/D': 'L' }).pulse('CLK').expect(bits(modulus - 1, 4) + 'H', 'aşağı: 0 → uç');
      script.do({ ...assign(preset, 5), PE: 'H' }).expect(bits(5, 4) + 'H', 'ön ayar 5').do({ PE: 'L' }).pulse('CLK').expect(bits(4, 4) + 'H', 'aşağı: 4');
      script.do({ RST: 'H' }).expect(bits(0, 4) + 'L', 'sıfırlama (aşağı yönde 0: elde alçak)');
      await play(modelId.toUpperCase(), modelId, { inputs: { PE: 'L', ...assign(preset, 0), '~CI': 'L', RST: 'L', 'U/D': 'H', CLK: 'L' }, outputs: ['Q1', 'Q2', 'Q3', 'Q4', '~CO'] }, script, `${modelId.toUpperCase()}B veri sayfası işlev tablosu`);
    }
  });

  it('CD4518 (BCD) ve CD4520 (ikili): iki saatleme yolu, bağımsız yarılar', async () => {
    for (const [modelId, modulus] of [['cd4518', 10], ['cd4520', 16]] as const) {
      const script = new Script().expect(bits(0, 4), 'başlangıç');
      for (let count = 1; count <= modulus + 1; count++) script.pulse('CLKB').expect(bits(count % modulus, 4), `sayı ${count % modulus}`);
      script.do({ ENB: 'L' }).expect(bits(2, 4), 'saat alçakken ENABLE düşen kenarı da sayar').pulse('CLKB').expect(bits(2, 4), 'ENABLE alçak: saat saymaz');
      script.do({ RSTB: 'H' }).expect(bits(0, 4), 'sıfırlama');
      await play(modelId.toUpperCase(), modelId, { inputs: { CLKB: 'L', ENB: 'H', RSTB: 'L' }, outputs: ['Q1B', 'Q2B', 'Q3B', 'Q4B'] }, script, `${modelId.toUpperCase()}B veri sayfası işlev tablosu`);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Kaydırmalı kaydediciler                                              */
/* ------------------------------------------------------------------ */

describe('kaydırmalı kaydediciler', () => {
  const Q8 = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'];
  const DATA8 = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  /** Seri veriyi saatler; her bit için veri bacağı ayarlanır ve saat darbesi verilir. */
  const shiftSerial = (script: Script, data: string, clock: string, pattern: number[]): void => {
    for (const bit of pattern) script.do({ [data]: bit ? 'H' : 'L' }).pulse(clock);
  };
  /** n kaydırmadan sonra kaydedici içeriği: en son giren bit ilk katta. */
  const contents = (pattern: number[], width: number): string => Array.from({ length: width }, (_, stage) => (pattern[pattern.length - 1 - stage] ? 'H' : 'L')).join('');

  it('74x164: seri giriş A·B, paralel çıkış, silme', async () => {
    const pattern = [1, 0, 1, 1, 0, 0, 1, 0];
    const script = new Script();
    shiftSerial(script, 'A', 'CLK', pattern);
    script.expect(contents(pattern, 8), 'sekiz bit kaydırıldı');
    script.do({ A: 'H', B: 'L' }).pulse('CLK').expect(contents([...pattern, 0], 8), 'B alçak: seri giriş 0');
    script.do({ '~CLR': 'L' }).expect(bits(0, 8), 'silme');
    await play('74x164', '74x164', { inputs: { A: 'L', B: 'H', CLK: 'L', '~CLR': 'H' }, outputs: Q8 }, script, 'SN74HC164 veri sayfası işlev tablosu');
  });

  it('74x165: eşzamansız paralel yükleme ve seri çıkış (H önce çıkar)', async () => {
    const value = 0b10110010; // A = bit 0 ... H = bit 7
    const script = new Script().do({ ...assign(DATA8, value), 'SH/~LD': 'L' }).expect(value & 0x80 ? 'HL' : 'LH', 'yükleme: QH = H girişi').do({ 'SH/~LD': 'H' });
    for (let shift = 1; shift < 8; shift++) {
      const bit = (value >> (7 - shift)) & 1;
      script.pulse('CLK').expect(bit ? 'HL' : 'LH', `kaydırma ${shift}: QH = ${'ABCDEFGH'[7 - shift]}`);
    }
    script.do({ SER: 'H' }).pulse('CLK').expect('LH', 'ilk seri bit (0) çıkışa ulaştı');
    script.do({ CLK_INH: 'H' }).pulse('CLK').expect('LH', 'saat engelleme: kaydırmaz');
    await play('74x165', '74x165', { inputs: { 'SH/~LD': 'H', CLK: 'L', CLK_INH: 'L', SER: 'L', ...assign(DATA8, 0) }, outputs: ['QH', '~QH'] }, script, 'SN74HC165 veri sayfası işlev tablosu');
  });

  it('74x166: eşzamanlı yükleme, seri kaydırma, silme', async () => {
    const value = 0b01101001;
    const script = new Script().do({ ...assign(DATA8, value), 'SH/~LD': 'L' }).expect('L', 'yükleme eşzamanlıdır: saat bekler').pulse('CLK').expect(value & 0x80 ? 'H' : 'L', 'saatle yüklendi').do({ 'SH/~LD': 'H' });
    for (let shift = 1; shift < 8; shift++) script.pulse('CLK').expect((value >> (7 - shift)) & 1 ? 'H' : 'L', `kaydırma ${shift}`);
    script.do({ '~CLR': 'L' }).expect('L', 'silme');
    await play('74x166', '74x166', { inputs: { SER: 'L', ...assign(DATA8, 0), CLK_INH: 'L', CLK: 'L', '~CLR': 'H', 'SH/~LD': 'H' }, outputs: ['QH'] }, script, 'SN74HC166 veri sayfası işlev tablosu');
  });

  it('74x194: tut, sağa kaydır, sola kaydır, paralel yükle', async () => {
    const Q4 = ['QA', 'QB', 'QC', 'QD'];
    const script = new Script()
      .do({ A: 'H', B: 'L', C: 'L', D: 'H', S0: 'H', S1: 'H' }).pulse('CLK').expect('HLLH', 'paralel yükle')
      .do({ S0: 'L', S1: 'L' }).pulse('CLK').expect('HLLH', 'tut')
      .do({ S0: 'H', SR: 'L' }).pulse('CLK').expect('LHLL', 'sağa kaydır (SR = 0 → QA)')
      .do({ SR: 'H' }).pulse('CLK').expect('HLHL', 'sağa kaydır (SR = 1)')
      .do({ S0: 'L', S1: 'H', SL: 'H' }).pulse('CLK').expect('LHLH', 'sola kaydır (SL = 1 → QD)')
      .do({ '~CLR': 'L' }).expect('LLLL', 'silme');
    await play('74x194', '74x194', { inputs: { '~CLR': 'H', SR: 'L', SL: 'L', A: 'L', B: 'L', C: 'L', D: 'L', S0: 'L', S1: 'L', CLK: 'L' }, outputs: Q4 }, script, 'SN74HC194 veri sayfası işlev tablosu');
  });

  it('74x195: J-K̄ seri girişli kaydırma ve eşzamanlı yükleme', async () => {
    const script = new Script()
      .do({ J: 'H', '~K': 'H' }).pulse('CLK').expect('HLLLH', 'J = K̄ = 1: 1 girer')
      .do({ J: 'L', '~K': 'L' }).pulse('CLK').expect('LHLLH', 'J = K̄ = 0: 0 girer')
      .do({ J: 'H', '~K': 'L' }).pulse('CLK').expect('HLHLH', 'J = 1, K̄ = 0: ilk kat tümlenir')
      .do({ J: 'L', '~K': 'H' }).pulse('CLK').expect('HHLHL', 'J = 0, K̄ = 1: ilk kat korunur')
      .do({ A: 'L', B: 'H', C: 'H', D: 'L', 'SH/~LD': 'L' }).pulse('CLK').expect('LHHLH', 'eşzamanlı yükleme');
    await play('74x195', '74x195', { inputs: { '~CLR': 'H', J: 'L', '~K': 'L', A: 'L', B: 'L', C: 'L', D: 'L', 'SH/~LD': 'H', CLK: 'L' }, outputs: ['QA', 'QB', 'QC', 'QD', '~QD'] }, script, 'SN74HC195 veri sayfası işlev tablosu');
  });

  it('CD4094: kaydır, sakla, üç durum; Q′S düşen kenarda değişir', async () => {
    const outputs = [...range(8, (k) => `QP${k}`), 'QS1', 'QS2'];
    const pattern = [1, 1, 0, 1, 0, 0, 1, 0];
    const script = new Script();
    shiftSerial(script, 'D', 'CP', pattern);
    script.expect(bits(0, 8) + 'HH', 'STROBE alçak: paralel çıkışlar eski içerikte; seri çıkış ilk giren bit (1)');
    script.do({ STR: 'H' }).expect(contents(pattern, 8) + 'HH', 'STROBE yüksek: saklama yazmacı saydam');
    script.do({ STR: 'L', D: 'L' }).do({ CP: 'H' }).expect(contents(pattern, 8) + 'HH', 'yükselen kenar: QS1 = sekizinci kat (1), paralel çıkışlar tutulur');
    script.do({ CP: 'L' }).expect(contents(pattern, 8) + 'HH', 'düşen kenar: Q′S, QS1 değerini alır');
    script.do({ CP: 'H' }).expect(contents(pattern, 8) + 'LH', 'yükselen kenar: QS1 = 0, Q′S henüz eski').do({ CP: 'L' }).expect(contents(pattern, 8) + 'LL', 'düşen kenar: Q′S = 0');
    script.do({ OE: 'L' }).expect('ZZZZZZZZ' + 'LL', 'OE alçak: paralel çıkışlar yüksek empedans');
    await play('CD4094', 'cd4094', { inputs: { STR: 'L', D: 'L', CP: 'L', OE: 'H' }, outputs }, script, 'CD4094B veri sayfası işlev tablosu');
  });

  it('74x594: çıkış yazmacı ayrı saatle güncellenir; iki ayrı silme', async () => {
    const pattern = [1, 0, 0, 1, 1, 1, 0, 1];
    const script = new Script();
    shiftSerial(script, 'SER', 'SRCLK', pattern);
    script.expect(bits(0, 8) + 'H', 'RCLK gelmeden çıkışlar değişmez; QH′ sekizinci kat');
    script.pulse('RCLK').expect(contents(pattern, 8) + 'H', 'RCLK: çıkış yazmacına aktar');
    script.do({ '~SRCLR': 'L' }).expect(contents(pattern, 8) + 'L', 'kaydırma yazmacı silindi, çıkışlar korunur');
    script.do({ '~RCLR': 'L' }).expect(bits(0, 8) + 'L', 'çıkış yazmacı silindi');
    await play('74x594', '74x594', { inputs: { '~SRCLR': 'H', SRCLK: 'L', RCLK: 'L', '~RCLR': 'H', SER: 'L' }, outputs: [...Q8, 'QHs'] }, script, 'SN74HC594 veri sayfası işlev tablosu');
  });

  it('74x597: giriş tutucu → kaydırma yazmacı → seri çıkış', async () => {
    const value = 0b11010010;
    const script = new Script().do(assign(DATA8, value)).pulse('RCLK').expect('L', 'giriş tutucuya alındı; kaydırma yazmacı henüz boş');
    script.pulse('~SRLOAD', 'L').expect(value & 0x80 ? 'H' : 'L', 'kaydırma yazmacına aktarıldı: QH = H girişi');
    for (let shift = 1; shift < 8; shift++) script.pulse('SRCLK').expect((value >> (7 - shift)) & 1 ? 'H' : 'L', `kaydırma ${shift}`);
    script.do({ '~SRCLR': 'L' }).expect('L', 'silme');
    await play('74x597', '74x597', { inputs: { ...assign(DATA8, 0), RCLK: 'L', '~SRLOAD': 'H', SRCLK: 'L', '~SRCLR': 'H', SER: 'L' }, outputs: ['QH'] }, script, 'SN74HC597 veri sayfası işlev tablosu');
  });

  it('CD4015 ve CD4021', async () => {
    const pattern = [1, 0, 1, 1];
    const dual = new Script();
    shiftSerial(dual, 'DB', 'CLKB', pattern);
    dual.expect(contents(pattern, 4), 'dört bit kaydırıldı').do({ RSTB: 'H' }).expect('LLLL', 'sıfırlama');
    await play('CD4015', 'cd4015', { inputs: { CLKB: 'L', DB: 'L', RSTB: 'L' }, outputs: ['Q1B', 'Q2B', 'Q3B', 'Q4B'] }, dual, 'CD4015B veri sayfası işlev tablosu');

    const parallel = range(8, (k) => `P${k + 1}`);
    const value = 0b10100110; // P1 = bit 0 ... P8 = bit 7
    const level = (stage: number, shifts: number): string => ((stage - shifts >= 1 ? (value >> (stage - shifts - 1)) & 1 : 0) ? 'H' : 'L');
    const piso = new Script().do({ ...assign(parallel, value), 'P/~S': 'H' }).expect(level(6, 0) + level(7, 0) + level(8, 0), 'eşzamansız paralel yükleme').do({ 'P/~S': 'L' });
    for (let shifts = 1; shifts <= 4; shifts++) piso.pulse('CLK').expect(level(6, shifts) + level(7, shifts) + level(8, shifts), `kaydırma ${shifts}`);
    await play('CD4021', 'cd4021', { inputs: { ...assign(parallel, 0), 'P/~S': 'L', CLK: 'L', SER: 'L' }, outputs: ['Q6', 'Q7', 'Q8'] }, piso, 'CD4021B veri sayfası işlev tablosu');
  });
});

/* ------------------------------------------------------------------ */
/* Kod çözücüler, çoklayıcılar, kodlayıcılar, aritmetik                 */
/* ------------------------------------------------------------------ */

describe('kod çözücüler', () => {
  const oneLow = (count: number, selected: number): string => range(count, (k) => (k === selected ? 'L' : 'H')).join('');
  const oneHigh = (count: number, selected: number): string => range(count, (k) => (k === selected ? 'H' : 'L')).join('');

  it('74x138: sekiz adres ve üç etkinleştirme girişi', async () => {
    const script = new Script();
    for (let address = 0; address < 8; address++) script.do(assign(['A', 'B', 'C'], address)).expect(oneLow(8, address), `adres ${address}`);
    script.do({ G1: 'L' }).expect(oneLow(8, -1), 'G1 alçak: hiçbiri');
    script.do({ G1: 'H', '~G2A': 'H' }).expect(oneLow(8, -1), '~G2A yüksek: hiçbiri');
    script.do({ '~G2A': 'L', '~G2B': 'H' }).expect(oneLow(8, -1), '~G2B yüksek: hiçbiri');
    await play('74x138', '74x138', { inputs: { A: 'L', B: 'L', C: 'L', '~G2A': 'L', '~G2B': 'L', G1: 'H' }, outputs: range(8, (k) => `~Y${k}`) }, script, 'SN74HC138 veri sayfası doğruluk tablosu');
  });

  it('74x139 ve 74x154', async () => {
    const dual = new Script();
    for (let address = 0; address < 4; address++) dual.do(assign(['2A', '2B'], address)).expect(oneLow(4, address), `adres ${address}`);
    dual.do({ '~2G': 'H' }).expect(oneLow(4, -1), 'etkin değil');
    await play('74x139', '74x139', { inputs: { '~2G': 'L', '2A': 'L', '2B': 'L' }, outputs: range(4, (k) => `~2Y${k}`) }, dual, 'SN74HC139 veri sayfası doğruluk tablosu');

    const wide = new Script();
    for (let address = 0; address < 16; address++) wide.do(assign(['A', 'B', 'C', 'D'], address)).expect(oneLow(16, address), `adres ${address}`);
    wide.do({ '~G2': 'H' }).expect(oneLow(16, -1), 'etkin değil');
    await play('74x154', '74x154', { inputs: { A: 'L', B: 'L', C: 'L', D: 'L', '~G1': 'L', '~G2': 'L' }, outputs: range(16, (k) => `~Y${k}`) }, wide, 'SN74HC154 veri sayfası doğruluk tablosu');
  });

  it('CD4028 ve CD4514', async () => {
    const decimal = new Script();
    for (let value = 0; value < 16; value++) decimal.do(assign(['A', 'B', 'C', 'D'], value)).expect(oneHigh(10, value < 10 ? value : -1), `giriş ${value}`);
    await play('CD4028', 'cd4028', { inputs: { A: 'L', B: 'L', C: 'L', D: 'L' }, outputs: range(10, (k) => `Q${k}`) }, decimal, 'CD4028B veri sayfası doğruluk tablosu');

    const data = ['D1', 'D2', 'D3', 'D4'];
    const latch = new Script();
    for (const value of [0, 5, 10, 15]) latch.do(assign(data, value)).expect(oneHigh(16, value), `STROBE yüksek: ${value}`);
    latch.do({ STROBE: 'L' }).do(assign(data, 3)).expect(oneHigh(16, 15), 'STROBE alçak: adres tutulur');
    latch.do({ INH: 'H' }).expect(oneHigh(16, -1), 'INHIBIT: tümü alçak');
    await play('CD4514', 'cd4514', { inputs: { STROBE: 'H', ...assign(data, 0), INH: 'L' }, outputs: range(16, (k) => `S${k}`) }, latch, 'CD4514B veri sayfası işlev tablosu');
  });

  const SEGMENT_PINS = ['SEG_A', 'SEG_B', 'SEG_C', 'SEG_D', 'SEG_E', 'SEG_F', 'SEG_G'];
  const PLAIN = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'cdefg', 'abc', 'abcdefg', 'abcfg'];
  const lit = (letters: string, on: LogicSymbol, off: LogicSymbol): string => [...'abcdefg'].map((letter) => (letters.includes(letter) ? on : off)).join('');

  it('CD4511: 0–9 kodları, 9\'dan büyükler boş, lamba sınaması, karartma, tutucu', async () => {
    const script = new Script();
    for (let value = 0; value < 16; value++) script.do(assign(['A', 'B', 'C', 'D'], value)).expect(lit(value < 10 ? (PLAIN[value] as string) : '', 'H', 'L'), `giriş ${value}`);
    script.do(assign(['A', 'B', 'C', 'D'], 7)).do({ LE: 'H' }).do(assign(['A', 'B', 'C', 'D'], 2)).expect(lit(PLAIN[7] as string, 'H', 'L'), 'LE yüksek: 7 tutulur');
    script.do({ '~BL': 'L' }).expect(lit('', 'H', 'L'), 'karartma').do({ '~LT': 'L' }).expect(lit('abcdefg', 'H', 'L'), 'lamba sınaması karartmaya baskın');
    await play('CD4511', 'cd4511', { inputs: { A: 'L', B: 'L', C: 'L', D: 'L', '~LT': 'H', '~BL': 'H', LE: 'L' }, outputs: SEGMENT_PINS }, script, 'CD4511B veri sayfası doğruluk tablosu');
  });

  it('74x47: etkin-düşük açık toplayıcı çıkışlar, sıfır karartma', async () => {
    const special = [...PLAIN, 'deg', 'cdg', 'bfg', 'adfg', 'defg', ''];
    const script = new Script();
    for (let value = 0; value < 16; value++) script.do(assign(['A', 'B', 'C', 'D'], value)).expect(lit(special[value] as string, 'L', 'Z'), `giriş ${value}`);
    script.do(assign(['A', 'B', 'C', 'D'], 0)).do({ '~RBI': 'L' }).expect(lit('', 'L', 'Z'), 'sıfır karartma: 0 gösterilmez');
    script.do(assign(['A', 'B', 'C', 'D'], 4)).expect(lit(PLAIN[4] as string, 'L', 'Z'), 'sıfır karartma başka rakamı etkilemez');
    script.do({ '~LT': 'L' }).expect(lit('abcdefg', 'L', 'Z'), 'lamba sınaması').do({ '~BI/RBO': 'L' }).expect(lit('', 'L', 'Z'), 'karartma girişi her şeye baskın');
    await play('74x47', '74x47', { inputs: { A: 'L', B: 'L', C: 'L', D: 'L', '~LT': 'H', '~RBI': 'H', '~BI/RBO': 'H' }, outputs: SEGMENT_PINS.map((name) => `~${name}`) }, script, 'SN74LS47 veri sayfası doğruluk tablosu');
  });
});

describe('veri seçiciler ve kodlayıcılar', () => {
  it('74x151 ve 74x251: sekiz girişten biri', async () => {
    const data = range(8, (k) => `D${k}`);
    for (const [modelId, strobe, off] of [['74x151', '~G', 'LH'], ['74x251', '~OE', 'ZZ']] as const) {
      const script = new Script();
      for (let address = 0; address < 8; address++) {
        script.do({ ...assign(data, 1 << address), ...assign(['A', 'B', 'C'], address) }).expect('HL', `adres ${address}: seçilen giriş 1`);
        script.do(assign(data, 255 - (1 << address))).expect('LH', `adres ${address}: seçilen giriş 0`);
      }
      script.do({ [strobe]: 'H' }).expect(off, 'etkin değil');
      await play(modelId, modelId, { inputs: { ...assign(data, 0), A: 'L', B: 'L', C: 'L', [strobe]: 'L' }, outputs: ['Y', '~W'] }, script, `${modelId} veri sayfası doğruluk tablosu`);
    }
  });

  it('74x153 ve 74x253: ortak seçmeli çift 4 girişli seçici', async () => {
    for (const [modelId, strobe, off] of [['74x153', '~2G', 'L'], ['74x253', '~2OE', 'Z']] as const) {
      const data = range(4, (k) => `2C${k}`);
      const script = new Script();
      for (let address = 0; address < 4; address++) {
        script.do({ ...assign(data, 1 << address), ...assign(['A', 'B'], address) }).expect('H', `adres ${address}: 1`);
        script.do(assign(data, 15 - (1 << address))).expect('L', `adres ${address}: 0`);
      }
      script.do({ [strobe]: 'H' }).expect(off, 'etkin değil');
      await play(modelId, modelId, { inputs: { [strobe]: 'L', A: 'L', B: 'L', ...assign(data, 0) }, outputs: ['2Y'] }, script, `${modelId} veri sayfası doğruluk tablosu`);
    }
  });

  it('74x157, 74x158 ve 74x257: dörtlü 2 girişli seçici', async () => {
    const a = range(4, (k) => `${k + 1}A`);
    const b = range(4, (k) => `${k + 1}B`);
    for (const [modelId, strobe, inverting, off] of [['74x157', '~G', false, 'LLLL'], ['74x158', '~G', true, 'HHHH'], ['74x257', '~OE', false, 'ZZZZ']] as const) {
      const out = (value: number): string => bits(inverting ? 15 - value : value, 4);
      const script = new Script()
        .do({ ...assign(a, 0b0101), ...assign(b, 0b0011) }).expect(out(0b0101), 'S alçak: A')
        .do({ S: 'H' }).expect(out(0b0011), 'S yüksek: B')
        .do({ [strobe]: 'H' }).expect(off, 'etkin değil');
      await play(modelId, modelId, { inputs: { S: 'L', [strobe]: 'L', ...assign(a, 0), ...assign(b, 0) }, outputs: range(4, (k) => (inverting ? `~${k + 1}Y` : `${k + 1}Y`)) }, script, `${modelId} veri sayfası doğruluk tablosu`);
    }
  });

  it('74x147 ve 74x148: öncelikli kodlayıcılar', async () => {
    const nine = range(9, (k) => `~I${k + 1}`);
    const decimal = new Script().expect('HHHH', 'hiçbir giriş etkin değil');
    for (let line = 1; line <= 9; line++) decimal.do({ [`~I${line}`]: 'L' }).expect(bits(15 - line, 4), `giriş ${line} (alt numaralılar da etkin): çıkış ${line}`);
    decimal.do({ '~I9': 'H', '~I8': 'H' }).expect(bits(15 - 7, 4), 'en yüksek etkin giriş 7');
    await play('74x147', '74x147', { inputs: Object.fromEntries(nine.map((pin) => [pin, 'H'])) as Step, outputs: ['~A', '~B', '~C', '~D'] }, decimal, 'SN74HC147 veri sayfası doğruluk tablosu');

    const eight = range(8, (k) => `~I${k}`);
    const octal = new Script().expect('HHH' + 'H' + 'L', 'etkin giriş yok: ~GS yüksek, ~EO alçak');
    for (let line = 0; line < 8; line++) octal.do({ [`~I${line}`]: 'L' }).expect(bits(7 - line, 3) + 'L' + 'H', `giriş ${line}`);
    octal.do({ '~EI': 'H' }).expect('HHH' + 'H' + 'H', '~EI yüksek: tüm çıkışlar yüksek');
    await play('74x148', '74x148', { inputs: { ...(Object.fromEntries(eight.map((pin) => [pin, 'H'])) as Step), '~EI': 'L' }, outputs: ['~A0', '~A1', '~A2', '~GS', '~EO'] }, octal, 'SN74HC148 veri sayfası doğruluk tablosu');
  });
});

describe('aritmetik', () => {
  it('74x283: Σ = A + B + C0, tüm 512 birleşim', async () => {
    const a = range(4, (k) => `A${k + 1}`);
    const b = range(4, (k) => `B${k + 1}`);
    const script = new Script();
    for (let carry = 0; carry < 2; carry++) {
      for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 16; y++) script.do({ ...assign(a, x), ...assign(b, y), C0: carry ? 'H' : 'L' }).expect(bits(x + y + carry, 5), `${x} + ${y} + ${carry}`);
      }
    }
    await play('74x283', '74x283', { inputs: { ...assign(a, 0), ...assign(b, 0), C0: 'L' }, outputs: ['S1', 'S2', 'S3', 'S4', 'C4'] }, script, 'İkili toplama (bağımsız hesap)');
  });

  it('74x85: büyüklük karşılaştırma ve basamaklama girişleri', async () => {
    const a = range(4, (k) => `A${k}`);
    const b = range(4, (k) => `B${k}`);
    const script = new Script();
    for (const [x, y] of [[0, 0], [5, 3], [3, 5], [15, 14], [8, 8], [7, 8], [0, 15]] as const) {
      script.do({ ...assign(a, x), ...assign(b, y) }).expect(x > y ? 'HLL' : x < y ? 'LLH' : 'LHL', `${x} ? ${y} (IA=B yüksek)`);
    }
    script.do({ ...assign(a, 9), ...assign(b, 9), 'IA=B': 'L', 'IA>B': 'H', 'IA<B': 'L' }).expect('HLL', 'eşit, alt basamak büyük');
    script.do({ 'IA>B': 'L', 'IA<B': 'H' }).expect('LLH', 'eşit, alt basamak küçük');
    script.do({ 'IA>B': 'H' }).expect('LLL', 'eşit, IA>B = IA<B = H');
    script.do({ 'IA>B': 'L', 'IA<B': 'L' }).expect('HLH', 'eşit, IA>B = IA<B = L');
    await play('74x85', '74x85', { inputs: { ...assign(a, 0), ...assign(b, 0), 'IA>B': 'L', 'IA=B': 'H', 'IA<B': 'L' }, outputs: ['A>B', 'A=B', 'A<B'] }, script, 'SN74HC85 veri sayfası doğruluk tablosu');
  });

  it('74x688: 8 bit eşitlik', async () => {
    const p = range(8, (k) => `P${k}`);
    const q = range(8, (k) => `Q${k}`);
    const script = new Script().expect('L', '0 = 0');
    for (const [x, y] of [[0xa5, 0xa5], [0xa5, 0xa4], [0xff, 0x7f], [0x3c, 0x3c]] as const) script.do({ ...assign(p, x), ...assign(q, y) }).expect(x === y ? 'L' : 'H', `${x} ? ${y}`);
    script.do({ '~G': 'H' }).expect('H', 'etkin değil');
    await play('74x688', '74x688', { inputs: { '~G': 'L', ...assign(p, 0), ...assign(q, 0) }, outputs: ['~PEQQ'] }, script, 'SN74HC688 veri sayfası doğruluk tablosu');
  });
});

describe('tamponlar ve hat sürücüleri', () => {
  it('74x125 ve 74x126: bölüm başına etkinleştirme', async () => {
    for (const [modelId, enable, active] of [['74x125', '~3OE', 'L'], ['74x126', '3OE', 'H']] as const) {
      const idle = active === 'L' ? 'H' : 'L';
      const script = new Script().expect('L', 'etkin: A = L').do({ '3A': 'H' }).expect('H', 'etkin: A = H').do({ [enable]: idle }).expect('Z', 'etkin değil: yüksek empedans');
      await play(modelId, modelId, { inputs: { '3A': 'L', [enable]: active }, outputs: ['3Y'] }, script, `${modelId} veri sayfası işlev tablosu`);
    }
  });

  it('74x244, 74x240 ve 74x241: iki dörtlü grup', async () => {
    const cases: [string, string, LogicSymbol, boolean][] = [
      ['74x244', '~2OE', 'L', false],
      ['74x240', '~2OE', 'L', true],
      ['74x241', '2OE', 'H', false],
    ];
    for (const [modelId, enable, active, inverting] of cases) {
      const data = range(4, (k) => `2A${k + 1}`);
      const outputs = range(4, (k) => (inverting ? `~2Y${k + 1}` : `2Y${k + 1}`));
      const out = (value: number): string => bits(inverting ? 15 - value : value, 4);
      const script = new Script().do(assign(data, 0b1001)).expect(out(0b1001), 'aktarım').do(assign(data, 0b0110)).expect(out(0b0110), 'aktarım');
      script.do({ [enable]: active === 'L' ? 'H' : 'L' }).expect('ZZZZ', 'yüksek empedans');
      await play(modelId, modelId, { inputs: { ...assign(data, 0), [enable]: active }, outputs }, script, `${modelId} veri sayfası işlev tablosu`);
    }
  });

  it('74x541, 74x540, 74x365 ve 74x367: ortak etkinleştirmeli tamponlar', async () => {
    const octal = range(8, (k) => `A${k + 1}`);
    for (const [modelId, inverting] of [['74x541', false], ['74x540', true]] as const) {
      const out = (value: number): string => bits(inverting ? 255 - value : value, 8);
      const script = new Script().do(assign(octal, 0xc3)).expect(out(0xc3), 'aktarım').do({ '~OE2': 'H' }).expect('ZZZZZZZZ', 'bir etkinleştirme yüksek: yüksek empedans');
      await play(modelId, modelId, { inputs: { ...assign(octal, 0), '~OE1': 'L', '~OE2': 'L' }, outputs: range(8, (k) => (inverting ? `~Y${k + 1}` : `Y${k + 1}`)) }, script, `${modelId} veri sayfası işlev tablosu`);
    }
    const hex = range(6, (k) => `A${k + 1}`);
    const common = new Script().do(assign(hex, 0b101101)).expect(bits(0b101101, 6), 'aktarım').do({ '~OE1': 'H' }).expect('ZZZZZZ', 'yüksek empedans');
    await play('74x365', '74x365', { inputs: { ...assign(hex, 0), '~OE1': 'L', '~OE2': 'L' }, outputs: range(6, (k) => `Y${k + 1}`) }, common, '74HC365 veri sayfası işlev tablosu');
    const split = new Script().do({ '1A1': 'H', '1A4': 'H', '2A2': 'H' }).expect('HLLH' + 'LH', 'aktarım').do({ '~1OE': 'H' }).expect('ZZZZ' + 'LH', 'yalnız 4 bitlik grup bırakıldı');
    await play('74x367', '74x367', { inputs: { '1A1': 'L', '1A2': 'L', '1A3': 'L', '1A4': 'L', '2A1': 'L', '2A2': 'L', '~1OE': 'L', '~2OE': 'L' }, outputs: ['1Y1', '1Y2', '1Y3', '1Y4', '2Y1', '2Y2'] }, split, '74HC367 veri sayfası işlev tablosu');
  });

  it('74x245: yön seçimi ve yüksek empedans', async () => {
    // A tarafı mantık girişleriyle sürülür; B tarafı okunur (DIR yüksek: A → B).
    const a = range(8, (k) => `A${k + 1}`);
    const script = new Script().do(assign(a, 0x96)).expect(bits(0x96, 8), 'DIR yüksek: A → B').do({ '~OE': 'H' }).expect('ZZZZZZZZ', '~OE yüksek: yalıtım');
    script.do({ '~OE': 'L', DIR: 'L' }).expect('ZZZZZZZZ', 'DIR alçak: B tarafı sürülmez');
    await play('74x245', '74x245', { inputs: { DIR: 'H', '~OE': 'L', ...assign(a, 0) }, outputs: range(8, (k) => `B${k + 1}`) }, script, 'SN74HC245 veri sayfası işlev tablosu');
  });

  it('CD4049 (evirici) ve CD4050 (tampon)', async () => {
    const inputs = [...'ABCDEF'];
    for (const [modelId, inverting] of [['cd4049', true], ['cd4050', false]] as const) {
      const script = new Script();
      for (const value of [0, 0b101010, 0b010101, 63]) script.do(assign(inputs, value)).expect(bits(inverting ? 63 - value : value, 6), `giriş ${value.toString(2)}`);
      await play(modelId.toUpperCase(), modelId, { inputs: assign(inputs, 0), outputs: [...'GHIJKL'] }, script, `${modelId.toUpperCase()} veri sayfası işlev tablosu`);
    }
  });
});
