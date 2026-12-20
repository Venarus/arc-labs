/**
 * Reference circuits of the logic families of the expansion packages (74 series and CD4000 series).
 *
 * Every part is powered from 5 V; its inputs are tied to the supply rails (or driven by the clock
 * of the function generator), every output under test carries a divider of two 100 kΩ resistors
 * to both rails. An output that drives reads the rail, an output that is switched off - a
 * disabled three-state output, a released open-drain output - reads half the supply, and so does
 * an output the model leaves undefined: nothing passes by accident.
 *
 * The expected levels are the rows of the function tables of the data sheets, written here by the
 * pin names of the data sheets; the binding of the part leads from those names to its package pins,
 * and that is what the test checks.
 */
import { Bench, type FamilyPart, type FamilyRecorder } from '../families';
import type { FamilyRecipe } from './passive';

type Level = 0 | 1;
/** 'z': the output does not drive (three-state disabled, open drain released). */
type Expected = Level | 'z';

interface LogicVector {
  /** What the row shows. */
  label: string;
  /** Inputs tied to a supply rail. */
  in: Record<string, Level>;
  /** Inputs driven by the 1 kHz clock, and for how many periods. */
  clock?: { pins: string[]; periods: number };
  /** Outputs and their expected levels after the inputs have settled (or after the last clock period). */
  out: Record<string, Expected>;
  /** Outputs that are not read in this row. */
  open?: string[];
}

const SUPPLY = 5;
const CLOCK_PERIOD = 1e-3;
const BIAS = 100e3;

/* ------------------------------------------------------------------ writing rows compactly */

const names = (list: string): string[] => list.split(' ').filter((name) => name.length > 0);
/** The pins set to one level. */
const all = (list: string, level: Level): Record<string, Level> => Object.fromEntries(names(list).map((name) => [name, level]));
const lo = (list: string): Record<string, Level> => all(list, 0);
const hi = (list: string): Record<string, Level> => all(list, 1);
/** A number on a list of pins, least significant bit first. */
const word = (list: string, value: number): Record<string, Level> => Object.fromEntries(names(list).map((name, bit) => [name, ((value >> bit) & 1) as Level]));
/** One level per pin, in the order of the list ("1 0 1 z"). */
const each = <T extends Expected>(list: string, levels: string): Record<string, T> => {
  const pins = names(list);
  const values = names(levels);
  if (pins.length !== values.length) throw new Error(`"${list}" and "${levels}" differ in length`);
  return Object.fromEntries(pins.map((name, index) => [name, (values[index] === 'z' ? 'z' : Number(values[index])) as T]));
};
/** All pins of a list off-state ('z'). */
const off = (list: string): Record<string, Expected> => Object.fromEntries(names(list).map((name) => [name, 'z' as const]));
/** One of a list of outputs active, the others at the opposite level. */
const oneOf = (list: string, active: number, level: Level): Record<string, Expected> => Object.fromEntries(names(list).map((name, index) => [name, index === active ? level : ((1 - level) as Level)]));
const sequence = (prefix: string, count: number, start = 0, suffix = ''): string => Array.from({ length: count }, (_, index) => `${prefix}${index + start}${suffix}`).join(' ');

/* ------------------------------------------------------------------ running a row */

function supplyPins(part: FamilyPart): { positive: string; negative: string } {
  const positive = ['VCC', 'VDD'].find((name) => part.has(name));
  const negative = ['GND', 'VSS'].find((name) => part.has(name));
  if (!positive || !negative) throw new Error(`${part.id}: the binding names no supply pins`);
  return { positive, negative };
}

/** Runs one row and returns the outputs that do not read as expected. */
async function runVector(part: FamilyPart, vector: LogicVector): Promise<{ outputs: number; wrong: string[] }> {
  const bench = await Bench.create(part, { supply: SUPPLY });
  const supply = supplyPins(part);
  bench.wire(bench.pin(supply.positive), bench.high);
  bench.wire(bench.pin(supply.negative), bench.low);

  // Every pin of the part has a role in the row: nothing is left floating by oversight.
  const used = new Set([supply.positive, supply.negative, ...Object.keys(vector.in), ...(vector.clock?.pins ?? []), ...Object.keys(vector.out), ...(vector.open ?? [])]);
  const forgotten = Object.keys(part.binding.pinMap).filter((pin) => !used.has(pin));
  if (forgotten.length > 0) throw new Error(`${part.id}: the row "${vector.label}" says nothing about ${forgotten.join(', ')}`);

  for (const [pin, level] of Object.entries(vector.in)) bench.wire(bench.pin(pin), level === 1 ? bench.high : bench.low);
  if (vector.clock) bench.clock(vector.clock.pins.map((pin) => bench.pin(pin)));
  for (const pin of Object.keys(vector.out)) {
    bench.resistor(bench.high, bench.pin(pin), BIAS);
    bench.resistor(bench.pin(pin), bench.low, BIAS);
  }
  // The generator starts every period with its rising edge: n − ¼ periods hold n rising and n falling edges.
  const run = vector.clock ? await bench.transient((vector.clock.periods - 0.25) * CLOCK_PERIOD, CLOCK_PERIOD / 100) : await bench.dc();

  const wrong: string[] = [];
  for (const [pin, expected] of Object.entries(vector.out)) {
    const voltage = run.voltageBetween(bench.pin(pin), bench.low);
    const read: Expected | '?' = voltage > 0.9 * SUPPLY ? 1 : voltage < 0.1 * SUPPLY ? 0 : voltage > 0.4 * SUPPLY && voltage < 0.6 * SUPPLY ? 'z' : '?';
    if (read !== expected) wrong.push(`${pin}: expected ${expected}, read ${voltage.toFixed(3)} V`);
  }
  return { outputs: Object.keys(vector.out).length, wrong };
}

function tableRecipe(circuit: string, vectors: readonly LogicVector[]): FamilyRecipe {
  return {
    circuit,
    async run(part, recorder) {
      let outputs = 0;
      const wrong: string[] = [];
      for (const vector of vectors) {
        const outcome = await runVector(part, vector);
        outputs += outcome.outputs;
        wrong.push(...outcome.wrong.map((entry) => `[${vector.label}] ${entry}`));
      }
      record(recorder, circuit, part, outputs, wrong);
    },
  };
}

function record(recorder: FamilyRecorder, circuit: string, part: FamilyPart, outputs: number, wrong: readonly string[]): void {
  if (wrong.length > 0) throw new Error(`${part.id}: ${wrong.slice(0, 6).join('; ')}${wrong.length > 6 ? ` … (${wrong.length} outputs)` : ''}`);
  recorder.check({ circuit, quantity: 'İşlev tablosuyla eşleşen çıkış', unit: 'çıkış', reference: 'veri sayfası işlev tablosu (bacak adlarıyla)', part: part.id, expected: outputs, actual: outputs - wrong.length, tolerance: 0, absolute: true });
}

/* ------------------------------------------------------------------ gates */

const GATE_FUNCTIONS: Readonly<Record<string, (ones: number, count: number) => boolean>> = {
  and: (ones, count) => ones === count,
  nand: (ones, count) => ones !== count,
  or: (ones) => ones > 0,
  nor: (ones) => ones === 0,
  xor: (ones) => ones % 2 === 1,
  xnor: (ones) => ones % 2 === 0,
  not: (ones) => ones === 0,
  buffer: (ones) => ones === 1,
};
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const popcount = (value: number): number => value.toString(2).replace(/0/g, '').length;

const gateArray: FamilyRecipe = {
  circuit: 'Kapı tümdevresi: her kapı doğruluk tablosunun bütün satırlarıyla',
  async run(part, recorder) {
    const kind = part.value('function') as string;
    const gates = part.value('gates') as number;
    const inputs = part.value('inputs') as number;
    const openDrain = part.value('openDrain') === true;
    const table = GATE_FUNCTIONS[kind];
    if (!table) throw new Error(`${part.id}: unknown gate function "${kind}"`);
    // All rows up to four inputs; for eight inputs all-low, all-high and every single input alone low or high.
    const full = (1 << inputs) - 1;
    const rows = inputs <= 4 ? Array.from({ length: 1 << inputs }, (_, value) => value) : [0, full, ...LETTERS.slice(0, inputs).flatMap((_, bit) => [1 << bit, full & ~(1 << bit)])];
    let outputs = 0;
    const wrong: string[] = [];
    // The rows rotate over the gates: after as many runs as there are rows every gate has seen every row.
    for (let turn = 0; turn < rows.length; turn += 1) {
      const vector: LogicVector = { label: `tur ${turn + 1}`, in: {}, out: {} };
      for (let gate = 1; gate <= gates; gate += 1) {
        const value = rows[(turn + gate - 1) % rows.length] as number;
        LETTERS.slice(0, inputs).forEach((letter, bit) => {
          vector.in[`${gate}${letter}`] = ((value >> bit) & 1) as Level;
        });
        const high = table(popcount(value), inputs);
        // An open-drain output only pulls low: its high level is the released state.
        vector.out[`${gate}Y`] = high ? (openDrain ? 'z' : 1) : 0;
      }
      const outcome = await runVector(part, vector);
      outputs += outcome.outputs;
      wrong.push(...outcome.wrong.map((entry) => `[${vector.label}] ${entry}`));
    }
    record(recorder, this.circuit, part, outputs, wrong);
  },
};

/* ------------------------------------------------------------------ function tables */

const SEGMENTS = 'SEG_A SEG_B SEG_C SEG_D SEG_E SEG_F SEG_G';
/** Lit segments (a to g) of the decimal digits, as a string of levels. */
const DIGIT: readonly string[] = ['1 1 1 1 1 1 0', '0 1 1 0 0 0 0', '1 1 0 1 1 0 1', '1 1 1 1 0 0 1', '0 1 1 0 0 1 1', '1 0 1 1 0 1 1', '1 0 1 1 1 1 1', '1 1 1 0 0 0 0', '1 1 1 1 1 1 1', '1 1 1 1 0 1 1'];

const D8 = sequence('', 8, 1, 'D');
const Q8 = sequence('', 8, 1, 'Q');
const PATTERN8 = '1 0 1 1 0 0 1 0';

const TABLES: Readonly<Record<string, { title: string; vectors: LogicVector[] }>> = {
  /* ---- flip-flops and latches ---- */
  '74hc74': {
    title: 'Çift D flip-flop (74x74)',
    vectors: [
      { label: 'asenkron silme ve kurma', in: { ...lo('1CLR 1CLK 2PRE 2CLK 2D'), ...hi('1PRE 1D 2CLR') }, out: each('1Q 1Qn 2Q 2Qn', '0 1 1 0') },
      { label: 'saat kenarında D', in: { ...hi('1CLR 1PRE 1D 2CLR 2PRE'), ...lo('2D') }, clock: { pins: ['1CLK', '2CLK'], periods: 1 }, out: each('1Q 1Qn 2Q 2Qn', '1 0 0 1') },
    ],
  },
  '74x107': {
    title: 'Çift JK flip-flop (74x107)',
    vectors: [{ label: 'J=1,K=0 kurar; silme tutar', in: { ...hi('1J ~1CLR 2J'), ...lo('1K 2K ~2CLR') }, clock: { pins: ['1CLK', '2CLK'], periods: 1 }, out: each('1Q ~1Q 2Q ~2Q', '1 0 0 1') }],
  },
  '74x109': {
    title: 'Çift J-K̅ flip-flop (74x109)',
    vectors: [
      { label: 'asenkron kurma ve silme', in: { ...lo('~1PRE 1J 1CLK ~2CLR 2J 2CLK'), ...hi('~1CLR ~1K ~2PRE ~2K') }, out: each('1Q ~1Q 2Q ~2Q', '1 0 0 1') },
      { label: 'J=1,K̅=1 kurar; J=0,K̅=1 tutar', in: { ...hi('~1PRE ~1CLR 1J ~1K ~2PRE ~2CLR ~2K'), ...lo('2J') }, clock: { pins: ['1CLK', '2CLK'], periods: 1 }, out: each('1Q ~1Q 2Q ~2Q', '1 0 0 1') },
    ],
  },
  '74x112': {
    title: 'Çift JK flip-flop (74x112)',
    vectors: [
      { label: 'asenkron kurma ve silme', in: { ...lo('~1PRE 1J 1K 1CLK ~2CLR 2J 2K 2CLK'), ...hi('~1CLR ~2PRE') }, out: each('1Q ~1Q 2Q ~2Q', '1 0 0 1') },
      { label: 'J=1,K=0 kurar; J=K=1 çevirir', in: { ...hi('~1PRE ~1CLR 1J ~2PRE ~2CLR 2J 2K'), ...lo('1K') }, clock: { pins: ['1CLK', '2CLK'], periods: 1 }, out: each('1Q ~1Q 2Q ~2Q', '1 0 1 0') },
    ],
  },
  cd4013: {
    title: 'Çift D flip-flop (CD4013)',
    vectors: [
      { label: 'asenkron kurma ve silme', in: { ...hi('1SET 2RST'), ...lo('1RST 1D 1CLK 2SET 2D 2CLK') }, out: each('1Q ~1Q 2Q ~2Q', '1 0 0 1') },
      { label: 'saat kenarında D', in: { ...lo('1SET 1RST 2SET 2RST 2D'), ...hi('1D') }, clock: { pins: ['1CLK', '2CLK'], periods: 1 }, out: each('1Q ~1Q 2Q ~2Q', '1 0 0 1') },
    ],
  },
  cd4027: {
    title: 'Çift JK flip-flop (CD4027)',
    vectors: [
      { label: 'asenkron kurma ve silme', in: { ...hi('1SET 2RST'), ...lo('1RST 1J 1K 1CLK 2SET 2J 2K 2CLK') }, out: each('1Q ~1Q 2Q ~2Q', '1 0 0 1') },
      { label: 'J=1,K=0 kurar; J=K=1 çevirir', in: { ...lo('1SET 1RST 2SET 2RST 1K'), ...hi('1J 2J 2K') }, clock: { pins: ['1CLK', '2CLK'], periods: 1 }, out: each('1Q ~1Q 2Q ~2Q', '1 0 1 0') },
    ],
  },
  '74x174': {
    title: 'Altılı D flip-flop (74x174)',
    vectors: [
      { label: 'saat kenarında D', in: { ...hi('~CLR'), ...each<Level>(sequence('', 6, 1, 'D'), '1 0 1 1 0 0') }, clock: { pins: ['CLK'], periods: 1 }, out: each(sequence('', 6, 1, 'Q'), '1 0 1 1 0 0') },
      { label: 'silme', in: { ...lo('~CLR'), ...hi(sequence('', 6, 1, 'D')) }, clock: { pins: ['CLK'], periods: 1 }, out: lo(sequence('', 6, 1, 'Q')) },
    ],
  },
  '74x175': {
    title: 'Dörtlü D flip-flop (74x175)',
    vectors: [{ label: 'saat kenarında D', in: { ...hi('~CLR'), ...each<Level>('1D 2D 3D 4D', '1 0 1 0') }, clock: { pins: ['CLK'], periods: 1 }, out: { ...each('1Q 2Q 3Q 4Q', '1 0 1 0'), ...each('~1Q ~2Q ~3Q ~4Q', '0 1 0 1') } }],
  },
  '74x273': {
    title: 'Sekizli D flip-flop (74x273)',
    vectors: [{ label: 'saat kenarında D', in: { ...hi('~CLR'), ...each<Level>(D8, PATTERN8) }, clock: { pins: ['CLK'], periods: 1 }, out: each(Q8, PATTERN8) }],
  },
  '74x374': {
    title: 'Sekizli D flip-flop, üç durumlu (74x374)',
    vectors: [
      { label: 'saat kenarında D', in: { ...lo('~OE'), ...each<Level>(D8, PATTERN8) }, clock: { pins: ['CLK'], periods: 1 }, out: each(Q8, PATTERN8) },
      { label: 'çıkışlar kapalı', in: { ...hi('~OE'), ...each<Level>(D8, PATTERN8) }, clock: { pins: ['CLK'], periods: 1 }, out: off(Q8) },
    ],
  },
  '74x377': {
    title: 'Sekizli D flip-flop, izinli (74x377)',
    vectors: [
      { label: 'izin varken D', in: { ...lo('~G'), ...each<Level>(D8, PATTERN8) }, clock: { pins: ['CLK'], periods: 1 }, out: each(Q8, PATTERN8) },
      { label: 'izin yokken tutar', in: { ...hi('~G'), ...hi(D8) }, clock: { pins: ['CLK'], periods: 1 }, out: lo(Q8) },
    ],
  },
  '74x373': {
    title: 'Sekizli saydam tutucu (74x373)',
    vectors: [
      { label: 'LE yüksek: saydam', in: { ...hi('LE'), ...lo('~OE'), ...each<Level>(D8, PATTERN8) }, out: each(Q8, PATTERN8) },
      { label: 'çıkışlar kapalı', in: { ...hi('LE ~OE'), ...each<Level>(D8, PATTERN8) }, out: off(Q8) },
    ],
  },
  '74x259': {
    title: 'Adreslenebilir tutucu (74x259)',
    vectors: [
      { label: 'adres 5 tutucusu D alır', in: { ...hi('~CLR D'), ...lo('~G'), ...word('S0 S1 S2', 5) }, out: oneOf(sequence('Q', 8), 5, 1) },
      { label: 'çoğullayıcı kipi, adres 2', in: { ...hi('D'), ...lo('~CLR ~G'), ...word('S0 S1 S2', 2) }, out: oneOf(sequence('Q', 8), 2, 1) },
    ],
  },
  cd4043: {
    title: 'Dörtlü R/S tutucu (CD4043)',
    vectors: [
      { label: 'kurma ve silme', in: { ...hi('EN S1 R2 S3 R4'), ...lo('R1 S2 R3 S4') }, out: each('Q1 Q2 Q3 Q4', '1 0 1 0') },
      { label: 'çıkışlar kapalı', in: { ...lo('EN R1 S2 R3 S4'), ...hi('S1 R2 S3 R4') }, out: off('Q1 Q2 Q3 Q4') },
    ],
  },
  '74x173': {
    title: 'Dörtlü D yazmaç, üç durumlu (74x173)',
    vectors: [
      { label: 'saat kenarında D', in: { ...lo('~M ~N ~G1 ~G2 CLR'), ...each<Level>('1D 2D 3D 4D', '1 0 1 1') }, clock: { pins: ['CLK'], periods: 1 }, out: each('1Q 2Q 3Q 4Q', '1 0 1 1') },
      { label: 'çıkışlar kapalı', in: { ...lo('~N ~G1 ~G2 CLR'), ...hi('~M'), ...each<Level>('1D 2D 3D 4D', '1 0 1 1') }, clock: { pins: ['CLK'], periods: 1 }, out: off('1Q 2Q 3Q 4Q') },
    ],
  },

  /* ---- counters ---- */
  '74x161': {
    title: '4 bit ikili sayıcı, asenkron silmeli (74x161)',
    vectors: [
      { label: 'paralel yükleme 5', in: { ...hi('~CLR ENP ENT'), ...lo('~LOAD'), ...word('A B C D', 5) }, clock: { pins: ['CLK'], periods: 1 }, out: { ...word('QA QB QC QD', 5), RCO: 0 } },
      { label: 'üç saat: 3', in: { ...hi('~CLR ENP ENT ~LOAD'), ...lo('A B C D') }, clock: { pins: ['CLK'], periods: 3 }, out: { ...word('QA QB QC QD', 3), RCO: 0 } },
    ],
  },
  '74x163': {
    title: '4 bit ikili sayıcı, senkron silmeli (74x163)',
    vectors: [
      { label: 'paralel yükleme 5', in: { ...hi('~CLR ENP ENT'), ...lo('~LOAD'), ...word('A B C D', 5) }, clock: { pins: ['CLK'], periods: 1 }, out: { ...word('QA QB QC QD', 5), RCO: 0 } },
      { label: 'üç saat: 3', in: { ...hi('~CLR ENP ENT ~LOAD'), ...lo('A B C D') }, clock: { pins: ['CLK'], periods: 3 }, out: { ...word('QA QB QC QD', 3), RCO: 0 } },
    ],
  },
  '74x191': {
    title: '4 bit yukarı/aşağı sayıcı (74x191)',
    vectors: [
      { label: 'asenkron yükleme 6', in: { ...lo('~LOAD D/~U CLK'), ...hi('~CTEN'), ...word('A B C D', 6) }, out: { ...word('QA QB QC QD', 6), 'MAX/MIN': 0, '~RCO': 1 } },
      { label: 'üç saat yukarı: 3', in: { ...hi('~LOAD'), ...lo('~CTEN D/~U A B C D') }, clock: { pins: ['CLK'], periods: 3 }, out: word('QA QB QC QD', 3), open: ['MAX/MIN', '~RCO'] },
    ],
  },
  '74x193': {
    title: '4 bit yukarı/aşağı sayıcı, çift saatli (74x193)',
    vectors: [
      { label: 'asenkron yükleme 9', in: { ...lo('~LOAD CLR'), ...hi('UP DOWN'), ...word('A B C D', 9) }, out: { ...word('QA QB QC QD', 9), '~CO': 1, '~BO': 1 } },
      { label: 'üç saat yukarı: 3', in: { ...hi('~LOAD DOWN'), ...lo('CLR A B C D') }, clock: { pins: ['UP'], periods: 3 }, out: word('QA QB QC QD', 3), open: ['~CO', '~BO'] },
    ],
  },
  '74x390': {
    title: 'Çift onluk sayıcı (74x390)',
    vectors: [
      { label: 'bölüm 1 silinir, bölüm 2 ÷2', in: { ...hi('1CLR'), ...lo('1CKB 2CLR 2CKB') }, clock: { pins: ['1CKA', '2CKA'], periods: 1 }, out: { ...lo('1QA 1QB 1QC 1QD 2QB 2QC 2QD'), ...hi('2QA') } },
      { label: 'bölüm 2 ÷5: üç saat', in: lo('1CLR 1CKA 1CKB 2CLR 2CKA'), clock: { pins: ['2CKB'], periods: 3 }, out: { ...lo('2QA'), ...word('2QB 2QC 2QD', 3) }, open: names('1QA 1QB 1QC 1QD') },
    ],
  },
  '74x393': {
    title: 'Çift 4 bit ikili sayıcı (74x393)',
    vectors: [{ label: 'bölüm 1 silinir, bölüm 2 üç sayar', in: { ...hi('1CLR'), ...lo('2CLR') }, clock: { pins: ['1A', '2A'], periods: 3 }, out: { ...lo('1QA 1QB 1QC 1QD'), ...word('2QA 2QB 2QC 2QD', 3) } }],
  },
  '74x90': {
    title: 'Onluk sayıcı (74x90)',
    vectors: [
      { label: '9’a kurma', in: { ...hi('R9(1) R9(2)'), ...lo('R0(1) R0(2) CKA CKB') }, out: word('QA QB QC QD', 9) },
      { label: 'sıfırlama', in: { ...hi('R0(1) R0(2)'), ...lo('R9(1) R9(2) CKA CKB') }, out: word('QA QB QC QD', 0) },
      { label: '÷2 bölümü bir sayar', in: lo('R0(1) R0(2) R9(1) R9(2) CKB'), clock: { pins: ['CKA'], periods: 1 }, out: word('QA QB QC QD', 1) },
    ],
  },
  '74x93': {
    title: '4 bit ikili sayıcı (74x93)',
    vectors: [
      { label: '÷2 bölümü bir sayar', in: { ...hi('R0(1)'), ...lo('R0(2) CKB') }, clock: { pins: ['CKA'], periods: 1 }, out: word('QA QB QC QD', 1) },
      { label: '÷8 bölümü üç sayar', in: lo('R0(1) R0(2) CKA'), clock: { pins: ['CKB'], periods: 3 }, out: { QA: 0, ...word('QB QC QD', 3) } },
    ],
  },
  cd4022: {
    title: 'Sekizli Johnson sayıcı (CD4022)',
    vectors: [
      { label: 'sıfırlama', in: { ...hi('RST'), ...lo('INH CLK') }, out: { ...oneOf(sequence('Q', 8), 0, 1), CO: 1 } },
      { label: 'üç saat: Q3', in: lo('RST INH'), clock: { pins: ['CLK'], periods: 3 }, out: { ...oneOf(sequence('Q', 8), 3, 1), CO: 1 } },
    ],
  },
  cd4017: {
    title: 'Onluk Johnson sayıcı (CD4017)',
    vectors: [
      { label: 'sıfırlama', in: { ...hi('RST'), ...lo('INH CLK') }, out: { ...oneOf(sequence('Q', 10), 0, 1), CO: 1 } },
      { label: 'üç saat: Q3', in: lo('RST INH'), clock: { pins: ['CLK'], periods: 3 }, out: { ...oneOf(sequence('Q', 10), 3, 1), CO: 1 } },
    ],
  },
  cd4020: {
    title: '14 katlı ikili sayıcı (CD4020)',
    vectors: [
      { label: 'bir saat: Q1', in: lo('RST'), clock: { pins: ['CLK'], periods: 1 }, out: { Q1: 1, ...lo(sequence('Q', 11, 4)) } },
      { label: 'sekiz saat: Q4', in: lo('RST'), clock: { pins: ['CLK'], periods: 8 }, out: { Q1: 0, Q4: 1, ...lo(sequence('Q', 10, 5)) } },
    ],
  },
  cd4040: {
    title: '12 katlı ikili sayıcı (CD4040)',
    vectors: [{ label: 'beş saat: 5', in: lo('RST'), clock: { pins: ['CLK'], periods: 5 }, out: word(sequence('Q', 12, 1), 5) }],
  },
  cd4024: {
    title: '7 katlı ikili sayıcı (CD4024)',
    vectors: [{ label: 'beş saat: 5', in: lo('RST'), clock: { pins: ['CLK'], periods: 5 }, out: word(sequence('Q', 7, 1), 5) }],
  },
  cd4060: {
    title: '14 katlı sayıcı ve osilatör (CD4060)',
    vectors: [
      { label: 'sekiz saat: Q4', in: lo('RST'), clock: { pins: ['RS'], periods: 8 }, out: { Q4: 1, ...lo('Q5 Q6 Q7 Q8 Q9 Q10 Q12 Q13 Q14') }, open: ['RTC', 'CTC'] },
      { label: 'sıfırlama', in: hi('RST'), clock: { pins: ['RS'], periods: 8 }, out: lo('Q4 Q5 Q6 Q7 Q8 Q9 Q10 Q12 Q13 Q14'), open: ['RTC', 'CTC'] },
    ],
  },
  cd4026: {
    title: 'Onluk sayıcı, yedi parça çıkışlı (CD4026)',
    vectors: [
      { label: 'bir saat: "1"', in: { ...lo('RST INH'), ...hi('DEI') }, clock: { pins: ['CLK'], periods: 1 }, out: { ...each(SEGMENTS, DIGIT[1] as string), CO: 1, DEO: 1, UCS: 1 } },
      { label: 'iki saat: "2"', in: { ...lo('RST INH'), ...hi('DEI') }, clock: { pins: ['CLK'], periods: 2 }, out: { ...each(SEGMENTS, DIGIT[2] as string), CO: 1, DEO: 1, UCS: 0 } },
      { label: 'gösterge kapalı', in: lo('RST INH DEI'), clock: { pins: ['CLK'], periods: 1 }, out: { ...lo(SEGMENTS), DEO: 0 }, open: ['CO', 'UCS'] },
    ],
  },
  cd4033: {
    title: 'Onluk sayıcı, yedi parça çıkışlı (CD4033)',
    vectors: [
      { label: 'iki saat: "2"', in: lo('RST INH RBI LT'), clock: { pins: ['CLK'], periods: 2 }, out: { ...each(SEGMENTS, DIGIT[2] as string), CO: 1 }, open: ['RBO'] },
      { label: 'lamba testi', in: { ...lo('RST INH RBI'), ...hi('LT') }, clock: { pins: ['CLK'], periods: 1 }, out: hi(SEGMENTS), open: ['CO', 'RBO'] },
    ],
  },
  cd4029: {
    title: 'Ön ayarlı yukarı/aşağı sayıcı (CD4029)',
    vectors: [
      { label: 'asenkron ön ayar 11', in: { ...hi('PE B/D U/D'), ...lo('~CI CLK'), ...word('J1 J2 J3 J4', 11) }, out: { ...word('Q1 Q2 Q3 Q4', 11), '~CO': 1 } },
      { label: 'üç saat yukarı: 3', in: { ...hi('B/D U/D'), ...lo('PE ~CI J1 J2 J3 J4') }, clock: { pins: ['CLK'], periods: 3 }, out: word('Q1 Q2 Q3 Q4', 3), open: ['~CO'] },
    ],
  },
  cd4510: {
    title: 'BCD yukarı/aşağı sayıcı (CD4510)',
    vectors: [
      { label: 'asenkron ön ayar 5', in: { ...hi('PE U/D'), ...lo('RST ~CI CLK'), ...word('P1 P2 P3 P4', 5) }, out: { ...word('Q1 Q2 Q3 Q4', 5), '~CO': 1 } },
      { label: 'üç saat yukarı: 3', in: { ...hi('U/D'), ...lo('PE RST ~CI P1 P2 P3 P4') }, clock: { pins: ['CLK'], periods: 3 }, out: word('Q1 Q2 Q3 Q4', 3), open: ['~CO'] },
    ],
  },
  cd4516: {
    title: 'İkili yukarı/aşağı sayıcı (CD4516)',
    vectors: [
      { label: 'asenkron ön ayar 5', in: { ...hi('PE U/D'), ...lo('RST ~CI CLK'), ...word('P1 P2 P3 P4', 5) }, out: { ...word('Q1 Q2 Q3 Q4', 5), '~CO': 1 } },
      { label: 'üç saat yukarı: 3', in: { ...hi('U/D'), ...lo('PE RST ~CI P1 P2 P3 P4') }, clock: { pins: ['CLK'], periods: 3 }, out: word('Q1 Q2 Q3 Q4', 3), open: ['~CO'] },
    ],
  },
  cd4518: {
    title: 'Çift BCD sayıcı (CD4518)',
    vectors: [
      { label: 'A üç sayar, B sıfırlanır', in: { ...hi('ENA ENB RSTB'), ...lo('RSTA') }, clock: { pins: ['CLKA', 'CLKB'], periods: 3 }, out: { ...word('Q1A Q2A Q3A Q4A', 3), ...lo('Q1B Q2B Q3B Q4B') } },
      { label: 'B, EN’in düşen kenarında sayar', in: lo('RSTA RSTB CLKA ENA CLKB'), clock: { pins: ['ENB'], periods: 3 }, out: { ...lo('Q1A Q2A Q3A Q4A'), ...word('Q1B Q2B Q3B Q4B', 3) } },
    ],
  },
  cd4520: {
    title: 'Çift ikili sayıcı (CD4520)',
    vectors: [
      { label: 'A üç sayar, B sıfırlanır', in: { ...hi('ENA ENB RSTB'), ...lo('RSTA') }, clock: { pins: ['CLKA', 'CLKB'], periods: 3 }, out: { ...word('Q1A Q2A Q3A Q4A', 3), ...lo('Q1B Q2B Q3B Q4B') } },
      { label: 'B, EN’in düşen kenarında sayar', in: lo('RSTA RSTB CLKA ENA CLKB'), clock: { pins: ['ENB'], periods: 3 }, out: { ...lo('Q1A Q2A Q3A Q4A'), ...word('Q1B Q2B Q3B Q4B', 3) } },
    ],
  },

  /* ---- shift registers ---- */
  '74x164': {
    title: '8 bit kaydırmalı yazmaç, paralel çıkışlı (74x164)',
    vectors: [{ label: 'üç saat: üç bir kayar', in: hi('A B ~CLR'), clock: { pins: ['CLK'], periods: 3 }, out: each('QA QB QC QD QE QF QG QH', '1 1 1 0 0 0 0 0') }],
  },
  '74x165': {
    title: '8 bit kaydırmalı yazmaç, paralel girişli (74x165)',
    vectors: [
      { label: 'asenkron yükleme', in: { ...lo('SH/~LD CLK CLK_INH SER A B C D E F G'), ...hi('H') }, out: each('QH ~QH', '1 0') },
      { label: 'sekiz saat: seri giriş çıkışta', in: { ...hi('SH/~LD SER'), ...lo('CLK_INH A B C D E F G H') }, clock: { pins: ['CLK'], periods: 8 }, out: each('QH ~QH', '1 0') },
    ],
  },
  '74x166': {
    title: '8 bit kaydırmalı yazmaç, senkron yüklemeli (74x166)',
    vectors: [
      { label: 'saat kenarında yükleme', in: { ...lo('SH/~LD CLK_INH SER A B C D E F G'), ...hi('~CLR H') }, clock: { pins: ['CLK'], periods: 1 }, out: { QH: 1 } },
      { label: 'sekiz saat: seri giriş çıkışta', in: { ...hi('SH/~LD ~CLR SER'), ...lo('CLK_INH A B C D E F G H') }, clock: { pins: ['CLK'], periods: 8 }, out: { QH: 1 } },
    ],
  },
  '74x194': {
    title: '4 bit çift yönlü kaydırmalı yazmaç (74x194)',
    vectors: [
      { label: 'paralel yükleme', in: { ...hi('~CLR S0 S1'), ...lo('SR SL'), ...each<Level>('A B C D', '1 0 1 1') }, clock: { pins: ['CLK'], periods: 1 }, out: each('QA QB QC QD', '1 0 1 1') },
      { label: 'sağa kaydırma: iki saat', in: { ...hi('~CLR S0 SR'), ...lo('S1 SL A B C D') }, clock: { pins: ['CLK'], periods: 2 }, out: each('QA QB QC QD', '1 1 0 0') },
      { label: 'sola kaydırma: iki saat', in: { ...hi('~CLR S1 SL'), ...lo('S0 SR A B C D') }, clock: { pins: ['CLK'], periods: 2 }, out: each('QA QB QC QD', '0 0 1 1') },
    ],
  },
  '74x195': {
    title: '4 bit kaydırmalı yazmaç (74x195)',
    vectors: [
      { label: 'paralel yükleme', in: { ...hi('~CLR'), ...lo('SH/~LD J ~K'), ...each<Level>('A B C D', '1 1 0 1') }, clock: { pins: ['CLK'], periods: 1 }, out: each('QA QB QC QD ~QD', '1 1 0 1 0') },
      { label: 'kaydırma: iki saat', in: { ...hi('~CLR SH/~LD J ~K'), ...lo('A B C D') }, clock: { pins: ['CLK'], periods: 2 }, out: each('QA QB QC QD ~QD', '1 1 0 0 1') },
    ],
  },
  cd4094: {
    title: '8 bit kaydırmalı yazmaç ve tutucu (CD4094)',
    vectors: [
      { label: 'iki saat: iki bir', in: hi('STR OE D'), clock: { pins: ['CP'], periods: 2 }, out: { ...each(sequence('QP', 8), '1 1 0 0 0 0 0 0'), QS1: 0, QS2: 0 } },
      { label: 'çıkışlar kapalı', in: { ...hi('STR D'), ...lo('OE') }, clock: { pins: ['CP'], periods: 2 }, out: off(sequence('QP', 8)), open: ['QS1', 'QS2'] },
    ],
  },
  '74x594': {
    title: '8 bit kaydırmalı yazmaç ve çıkış yazmacı (74x594)',
    vectors: [{ label: 'üç saat: çıkış yazmacı bir saat geriden gelir', in: hi('~SRCLR ~RCLR SER'), clock: { pins: ['SRCLK', 'RCLK'], periods: 3 }, out: { ...each('QA QB QC QD QE QF QG QH', '1 1 0 0 0 0 0 0'), QHs: 0 } }],
  },
  '74hc595': {
    title: '8 bit kaydırmalı yazmaç ve çıkış yazmacı (74x595)',
    vectors: [
      { label: 'üç saat: çıkış yazmacı bir saat geriden gelir', in: { ...hi('SRCLR SER'), ...lo('OE') }, clock: { pins: ['SRCLK', 'RCLK'], periods: 3 }, out: { ...each('QA QB QC QD QE QF QG QH', '1 1 0 0 0 0 0 0'), QHs: 0 } },
      { label: 'çıkışlar kapalı', in: hi('SRCLR SER OE'), clock: { pins: ['SRCLK', 'RCLK'], periods: 3 }, out: off('QA QB QC QD QE QF QG QH'), open: ['QHs'] },
    ],
  },
  '74x597': {
    title: '8 bit giriş yazmaçlı kaydırmalı yazmaç (74x597)',
    vectors: [{ label: 'giriş yazmacından yükleme', in: { ...hi('~SRCLR H'), ...lo('~SRLOAD SRCLK SER A B C D E F G') }, clock: { pins: ['RCLK'], periods: 2 }, out: { QH: 1 } }],
  },
  cd4015: {
    title: 'Çift 4 bit kaydırmalı yazmaç (CD4015)',
    vectors: [{ label: 'A iki bir alır, B sıfırlanır', in: { ...hi('DA DB RSTB'), ...lo('RSTA') }, clock: { pins: ['CLKA', 'CLKB'], periods: 2 }, out: { ...each('Q1A Q2A Q3A Q4A', '1 1 0 0'), ...lo('Q1B Q2B Q3B Q4B') } }],
  },
  cd4021: {
    title: '8 bit kaydırmalı yazmaç, paralel girişli (CD4021)',
    vectors: [
      { label: 'asenkron yükleme', in: { ...hi('P/~S P6 P8'), ...lo('CLK SER P1 P2 P3 P4 P5 P7') }, out: each('Q6 Q7 Q8', '1 0 1') },
      { label: 'sekiz saat: seri giriş bütün katlarda', in: { ...hi('SER'), ...lo('P/~S P1 P2 P3 P4 P5 P6 P7 P8') }, clock: { pins: ['CLK'], periods: 8 }, out: each('Q6 Q7 Q8', '1 1 1') },
    ],
  },

  /* ---- decoders, multiplexers, encoders ---- */
  '74x138': {
    title: '3→8 kod çözücü (74x138)',
    vectors: [
      { label: 'adres 5', in: { ...word('A B C', 5), ...hi('G1'), ...lo('~G2A ~G2B') }, out: oneOf(sequence('~Y', 8), 5, 0) },
      { label: 'izin yok', in: { ...word('A B C', 5), ...lo('G1 ~G2A ~G2B') }, out: hi(sequence('~Y', 8)) },
    ],
  },
  '74x139': {
    title: 'Çift 2→4 kod çözücü (74x139)',
    vectors: [
      { label: 'adres 1 ve 2', in: { ...lo('~1G ~2G'), ...word('1A 1B', 1), ...word('2A 2B', 2) }, out: { ...oneOf(sequence('~1Y', 4), 1, 0), ...oneOf(sequence('~2Y', 4), 2, 0) } },
      { label: 'bölüm 1 izinsiz, bölüm 2 adres 3', in: { ...hi('~1G'), ...lo('~2G'), ...word('1A 1B', 1), ...word('2A 2B', 3) }, out: { ...hi(sequence('~1Y', 4)), ...oneOf(sequence('~2Y', 4), 3, 0) } },
    ],
  },
  '74x154': {
    title: '4→16 kod çözücü (74x154)',
    vectors: [
      { label: 'adres 10', in: { ...word('A B C D', 10), ...lo('~G1 ~G2') }, out: oneOf(sequence('~Y', 16), 10, 0) },
      { label: 'adres 5', in: { ...word('A B C D', 5), ...lo('~G1 ~G2') }, out: oneOf(sequence('~Y', 16), 5, 0) },
    ],
  },
  cd4028: {
    title: 'BCD→onluk kod çözücü (CD4028)',
    vectors: [
      { label: 'giriş 3', in: word('A B C D', 3), out: oneOf(sequence('Q', 10), 3, 1) },
      { label: 'giriş 8', in: word('A B C D', 8), out: oneOf(sequence('Q', 10), 8, 1) },
    ],
  },
  cd4514: {
    title: '4→16 tutuculu kod çözücü (CD4514)',
    vectors: [
      { label: 'adres 13', in: { ...hi('STROBE'), ...lo('INH'), ...word('D1 D2 D3 D4', 13) }, out: oneOf(sequence('S', 16), 13, 1) },
      { label: 'engelleme', in: { ...hi('STROBE INH'), ...word('D1 D2 D3 D4', 13) }, out: lo(sequence('S', 16)) },
    ],
  },
  cd4511: {
    title: 'BCD→yedi parça tutucu/sürücü (CD4511)',
    vectors: [
      { label: 'rakam 2', in: { ...hi('~LT ~BL'), ...lo('LE'), ...word('A B C D', 2) }, out: each(SEGMENTS, DIGIT[2] as string) },
      { label: 'rakam 7', in: { ...hi('~LT ~BL'), ...lo('LE'), ...word('A B C D', 7) }, out: each(SEGMENTS, DIGIT[7] as string) },
      { label: 'lamba testi', in: { ...hi('~BL'), ...lo('~LT LE'), ...word('A B C D', 2) }, out: hi(SEGMENTS) },
      { label: 'karartma', in: { ...hi('~LT'), ...lo('~BL LE'), ...word('A B C D', 2) }, out: lo(SEGMENTS) },
    ],
  },
  '74x47': {
    title: 'BCD→yedi parça sürücü, açık toplayıcı (74x47)',
    vectors: [
      // Active-low open-collector outputs: a lit segment pulls low, a dark one is released.
      { label: 'rakam 2', in: { ...hi('~LT ~RBI ~BI/RBO'), ...word('A B C D', 2) }, out: each('~SEG_A ~SEG_B ~SEG_C ~SEG_D ~SEG_E ~SEG_F ~SEG_G', '0 0 z 0 0 z 0') },
      { label: 'rakam 7', in: { ...hi('~LT ~RBI ~BI/RBO'), ...word('A B C D', 7) }, out: each('~SEG_A ~SEG_B ~SEG_C ~SEG_D ~SEG_E ~SEG_F ~SEG_G', '0 0 0 z z z z') },
    ],
  },
  '74x151': {
    title: '8→1 çoklayıcı (74x151)',
    vectors: [
      { label: 'kanal 6 yüksek', in: { ...oneOf(sequence('D', 8), 6, 1) as Record<string, Level>, ...word('A B C', 6), ...lo('~G') }, out: each('Y ~W', '1 0') },
      { label: 'kanal 1 alçak', in: { ...oneOf(sequence('D', 8), 1, 0) as Record<string, Level>, ...word('A B C', 1), ...lo('~G') }, out: each('Y ~W', '0 1') },
    ],
  },
  '74x251': {
    title: '8→1 çoklayıcı, üç durumlu (74x251)',
    vectors: [
      { label: 'kanal 6 yüksek', in: { ...oneOf(sequence('D', 8), 6, 1) as Record<string, Level>, ...word('A B C', 6), ...lo('~OE') }, out: each('Y ~W', '1 0') },
      { label: 'çıkışlar kapalı', in: { ...oneOf(sequence('D', 8), 6, 1) as Record<string, Level>, ...word('A B C', 6), ...hi('~OE') }, out: off('Y ~W') },
    ],
  },
  '74x153': {
    title: 'Çift 4→1 çoklayıcı (74x153)',
    vectors: [
      { label: 'kanal 2', in: { ...lo('~1G ~2G'), ...word('A B', 2), ...oneOf(sequence('1C', 4), 2, 1) as Record<string, Level>, ...oneOf(sequence('2C', 4), 2, 0) as Record<string, Level> }, out: each('1Y 2Y', '1 0') },
      { label: 'kanal 3; bölüm 2 izinsiz', in: { ...lo('~1G'), ...hi('~2G'), ...word('A B', 3), ...oneOf(sequence('1C', 4), 3, 0) as Record<string, Level>, ...hi(sequence('2C', 4)) }, out: each('1Y 2Y', '0 0') },
    ],
  },
  '74x253': {
    title: 'Çift 4→1 çoklayıcı, üç durumlu (74x253)',
    vectors: [
      { label: 'kanal 2', in: { ...lo('~1OE ~2OE'), ...word('A B', 2), ...oneOf(sequence('1C', 4), 2, 1) as Record<string, Level>, ...oneOf(sequence('2C', 4), 2, 0) as Record<string, Level> }, out: each('1Y 2Y', '1 0') },
      { label: 'bölüm 2 kapalı', in: { ...lo('~1OE'), ...hi('~2OE'), ...word('A B', 3), ...oneOf(sequence('1C', 4), 3, 0) as Record<string, Level>, ...hi(sequence('2C', 4)) }, out: each('1Y 2Y', '0 z') },
    ],
  },
  '74x157': {
    title: 'Dörtlü 2→1 çoklayıcı (74x157)',
    vectors: [
      { label: 'B girişleri', in: { ...hi('S'), ...lo('~G'), ...each<Level>('1A 1B 2A 2B 3A 3B 4A 4B', '0 1 1 0 0 1 1 0') }, out: each('1Y 2Y 3Y 4Y', '1 0 1 0') },
      { label: 'A girişleri', in: { ...lo('S ~G'), ...each<Level>('1A 1B 2A 2B 3A 3B 4A 4B', '0 1 1 0 0 1 1 0') }, out: each('1Y 2Y 3Y 4Y', '0 1 0 1') },
    ],
  },
  '74x158': {
    title: 'Dörtlü 2→1 çoklayıcı, evirici (74x158)',
    vectors: [
      { label: 'B girişleri', in: { ...hi('S'), ...lo('~G'), ...each<Level>('1A 1B 2A 2B 3A 3B 4A 4B', '0 1 1 0 0 1 1 0') }, out: each('~1Y ~2Y ~3Y ~4Y', '0 1 0 1') },
      { label: 'A girişleri', in: { ...lo('S ~G'), ...each<Level>('1A 1B 2A 2B 3A 3B 4A 4B', '0 1 1 0 0 1 1 0') }, out: each('~1Y ~2Y ~3Y ~4Y', '1 0 1 0') },
    ],
  },
  '74x257': {
    title: 'Dörtlü 2→1 çoklayıcı, üç durumlu (74x257)',
    vectors: [
      { label: 'B girişleri', in: { ...hi('S'), ...lo('~OE'), ...each<Level>('1A 1B 2A 2B 3A 3B 4A 4B', '0 1 1 0 0 1 1 0') }, out: each('1Y 2Y 3Y 4Y', '1 0 1 0') },
      { label: 'çıkışlar kapalı', in: { ...hi('S ~OE'), ...each<Level>('1A 1B 2A 2B 3A 3B 4A 4B', '0 1 1 0 0 1 1 0') }, out: off('1Y 2Y 3Y 4Y') },
    ],
  },
  '74x147': {
    title: '10→4 öncelikli kodlayıcı (74x147)',
    vectors: [
      // Active-low BCD of the highest active input.
      { label: 'en yüksek etkin giriş 6', in: { ...hi('~I1 ~I2 ~I4 ~I5 ~I7 ~I8 ~I9'), ...lo('~I3 ~I6') }, out: each('~A ~B ~C ~D', '1 0 0 1') },
      { label: 'giriş 9', in: { ...hi(sequence('~I', 8, 1)), ...lo('~I9') }, out: each('~A ~B ~C ~D', '0 1 1 0') },
      { label: 'etkin giriş yok', in: hi(sequence('~I', 9, 1)), out: each('~A ~B ~C ~D', '1 1 1 1') },
    ],
  },
  '74x148': {
    title: '8→3 öncelikli kodlayıcı (74x148)',
    vectors: [
      { label: 'en yüksek etkin giriş 5', in: { ...lo('~EI ~I2 ~I5'), ...hi('~I0 ~I1 ~I3 ~I4 ~I6 ~I7') }, out: each('~A0 ~A1 ~A2 ~GS ~EO', '0 1 0 0 1') },
      { label: 'etkin giriş yok', in: { ...lo('~EI'), ...hi(sequence('~I', 8)) }, out: each('~A0 ~A1 ~A2 ~GS ~EO', '1 1 1 1 0') },
      { label: 'izin yok', in: { ...hi('~EI'), ...lo(sequence('~I', 8)) }, out: each('~A0 ~A1 ~A2 ~GS ~EO', '1 1 1 1 1') },
    ],
  },
  '74x283': {
    title: '4 bit tam toplayıcı (74x283)',
    vectors: [
      { label: '9 + 8 + 1 = 18', in: { ...word('A1 A2 A3 A4', 9), ...word('B1 B2 B3 B4', 8), C0: 1 }, out: word('S1 S2 S3 S4 C4', 18) },
      { label: '5 + 2 = 7', in: { ...word('A1 A2 A3 A4', 5), ...word('B1 B2 B3 B4', 2), C0: 0 }, out: word('S1 S2 S3 S4 C4', 7) },
    ],
  },
  '74x85': {
    title: '4 bit büyüklük karşılaştırıcı (74x85)',
    vectors: [
      { label: '5 > 3', in: { ...word('A0 A1 A2 A3', 5), ...word('B0 B1 B2 B3', 3), ...hi('IA=B'), ...lo('IA>B IA<B') }, out: each('A>B A=B A<B', '1 0 0') },
      { label: 'eşit, basamak girişi küçük', in: { ...word('A0 A1 A2 A3', 10), ...word('B0 B1 B2 B3', 10), ...hi('IA<B'), ...lo('IA>B IA=B') }, out: each('A>B A=B A<B', '0 0 1') },
      { label: '2 < 12', in: { ...word('A0 A1 A2 A3', 2), ...word('B0 B1 B2 B3', 12), ...hi('IA=B'), ...lo('IA>B IA<B') }, out: each('A>B A=B A<B', '0 0 1') },
    ],
  },
  '74x688': {
    title: '8 bit eşitlik karşılaştırıcı (74x688)',
    vectors: [
      { label: 'eşit', in: { ...lo('~G'), ...word(sequence('P', 8), 0xa5), ...word(sequence('Q', 8), 0xa5) }, out: { '~PEQQ': 0 } },
      { label: 'bir bit farklı', in: { ...lo('~G'), ...word(sequence('P', 8), 0xa5), ...word(sequence('Q', 8), 0xa4) }, out: { '~PEQQ': 1 } },
      { label: 'izin yok', in: { ...hi('~G'), ...word(sequence('P', 8), 0xa5), ...word(sequence('Q', 8), 0xa5) }, out: { '~PEQQ': 1 } },
    ],
  },

  /* ---- buffers and transceivers ---- */
  '74x125': {
    title: 'Dörtlü üç durumlu tampon, alçak izinli (74x125)',
    vectors: [{ label: 'üçüncü tampon kapalı', in: { ...lo('~1OE ~2OE ~4OE 2A'), ...hi('~3OE 1A 3A 4A') }, out: each('1Y 2Y 3Y 4Y', '1 0 z 1') }],
  },
  '74x126': {
    title: 'Dörtlü üç durumlu tampon, yüksek izinli (74x126)',
    vectors: [{ label: 'üçüncü tampon kapalı', in: { ...hi('1OE 2OE 4OE 1A 3A 4A'), ...lo('3OE 2A') }, out: each('1Y 2Y 3Y 4Y', '1 0 z 1') }],
  },
  '74x240': {
    title: 'Sekizli evirici tampon (74x240)',
    vectors: [
      { label: 'grup 1 açık, grup 2 kapalı', in: { ...lo('~1OE'), ...hi('~2OE'), ...each<Level>('1A1 1A2 1A3 1A4', '1 0 1 0'), ...lo('2A1 2A2 2A3 2A4') }, out: { ...each('~1Y1 ~1Y2 ~1Y3 ~1Y4', '0 1 0 1'), ...off('~2Y1 ~2Y2 ~2Y3 ~2Y4') } },
      { label: 'grup 2 açık, grup 1 kapalı', in: { ...hi('~1OE'), ...lo('~2OE'), ...lo('1A1 1A2 1A3 1A4'), ...each<Level>('2A1 2A2 2A3 2A4', '0 1 1 0') }, out: { ...off('~1Y1 ~1Y2 ~1Y3 ~1Y4'), ...each('~2Y1 ~2Y2 ~2Y3 ~2Y4', '1 0 0 1') } },
    ],
  },
  '74x241': {
    title: 'Sekizli tampon, karşıt izinli (74x241)',
    vectors: [
      { label: 'iki grup açık', in: { ...lo('~1OE'), ...hi('2OE'), ...each<Level>('1A1 1A2 1A3 1A4', '1 0 1 0'), ...each<Level>('2A1 2A2 2A3 2A4', '0 1 1 0') }, out: { ...each('1Y1 1Y2 1Y3 1Y4', '1 0 1 0'), ...each('2Y1 2Y2 2Y3 2Y4', '0 1 1 0') } },
      { label: 'iki grup kapalı', in: { ...hi('~1OE'), ...lo('2OE'), ...hi('1A1 1A2 1A3 1A4 2A1 2A2 2A3 2A4') }, out: off('1Y1 1Y2 1Y3 1Y4 2Y1 2Y2 2Y3 2Y4') },
    ],
  },
  '74x244': {
    title: 'Sekizli tampon (74x244)',
    vectors: [
      { label: 'grup 1 açık, grup 2 kapalı', in: { ...lo('~1OE'), ...hi('~2OE'), ...each<Level>('1A1 1A2 1A3 1A4', '1 0 1 0'), ...hi('2A1 2A2 2A3 2A4') }, out: { ...each('1Y1 1Y2 1Y3 1Y4', '1 0 1 0'), ...off('2Y1 2Y2 2Y3 2Y4') } },
      { label: 'grup 2 açık, grup 1 kapalı', in: { ...hi('~1OE'), ...lo('~2OE'), ...hi('1A1 1A2 1A3 1A4'), ...each<Level>('2A1 2A2 2A3 2A4', '0 1 1 0') }, out: { ...off('1Y1 1Y2 1Y3 1Y4'), ...each('2Y1 2Y2 2Y3 2Y4', '0 1 1 0') } },
    ],
  },
  '74x365': {
    title: 'Altılı tampon (74x365)',
    vectors: [
      { label: 'açık', in: { ...lo('~OE1 ~OE2'), ...each<Level>(sequence('A', 6, 1), '1 0 1 0 1 0') }, out: each(sequence('Y', 6, 1), '1 0 1 0 1 0') },
      { label: 'kapalı', in: { ...lo('~OE1'), ...hi('~OE2'), ...hi(sequence('A', 6, 1)) }, out: off(sequence('Y', 6, 1)) },
    ],
  },
  '74x367': {
    title: 'Altılı tampon, 4 + 2 (74x367)',
    vectors: [
      { label: 'grup 1 açık, grup 2 kapalı', in: { ...lo('~1OE'), ...hi('~2OE'), ...each<Level>('1A1 1A2 1A3 1A4', '1 0 1 0'), ...hi('2A1 2A2') }, out: { ...each('1Y1 1Y2 1Y3 1Y4', '1 0 1 0'), ...off('2Y1 2Y2') } },
      { label: 'grup 2 açık, grup 1 kapalı', in: { ...hi('~1OE'), ...lo('~2OE'), ...hi('1A1 1A2 1A3 1A4'), ...each<Level>('2A1 2A2', '1 0') }, out: { ...off('1Y1 1Y2 1Y3 1Y4'), ...each('2Y1 2Y2', '1 0') } },
    ],
  },
  '74x540': {
    title: 'Sekizli evirici tampon (74x540)',
    vectors: [
      { label: 'açık', in: { ...lo('~OE1 ~OE2'), ...each<Level>(sequence('A', 8, 1), PATTERN8) }, out: each(sequence('~Y', 8, 1), '0 1 0 0 1 1 0 1') },
      { label: 'kapalı', in: { ...hi('~OE1'), ...lo('~OE2'), ...lo(sequence('A', 8, 1)) }, out: off(sequence('~Y', 8, 1)) },
    ],
  },
  '74x541': {
    title: 'Sekizli tampon (74x541)',
    vectors: [
      { label: 'açık', in: { ...lo('~OE1 ~OE2'), ...each<Level>(sequence('A', 8, 1), PATTERN8) }, out: each(sequence('Y', 8, 1), PATTERN8) },
      { label: 'kapalı', in: { ...hi('~OE1'), ...lo('~OE2'), ...hi(sequence('A', 8, 1)) }, out: off(sequence('Y', 8, 1)) },
    ],
  },
  '74x245': {
    title: 'Sekizli çift yönlü alıcı-verici (74x245)',
    vectors: [
      { label: 'A → B', in: { ...hi('DIR'), ...lo('~OE'), ...each<Level>(sequence('A', 8, 1), PATTERN8) }, out: each(sequence('B', 8, 1), PATTERN8) },
      { label: 'B → A', in: { ...lo('DIR ~OE'), ...each<Level>(sequence('B', 8, 1), '0 1 1 0 1 0 0 1') }, out: each(sequence('A', 8, 1), '0 1 1 0 1 0 0 1') },
      { label: 'kapalı', in: { ...hi('DIR ~OE'), ...hi(sequence('A', 8, 1)) }, out: off(sequence('B', 8, 1)) },
    ],
  },
  cd4049: {
    title: 'Altılı evirici tampon (CD4049)',
    vectors: [
      { label: 'evirir', in: each<Level>('A B C D E F', '1 0 1 0 1 0'), out: each('G H I J K L', '0 1 0 1 0 1') },
      { label: 'evirir (tümleyen)', in: each<Level>('A B C D E F', '0 1 0 1 0 1'), out: each('G H I J K L', '1 0 1 0 1 0') },
    ],
  },
  cd4050: {
    title: 'Altılı tampon (CD4050)',
    vectors: [
      { label: 'izler', in: each<Level>('A B C D E F', '1 0 1 0 1 0'), out: each('G H I J K L', '1 0 1 0 1 0') },
      { label: 'izler (tümleyen)', in: each<Level>('A B C D E F', '0 1 0 1 0 1'), out: each('G H I J K L', '0 1 0 1 0 1') },
    ],
  },
};

export const LOGIC_RECIPES: Readonly<Record<string, FamilyRecipe>> = {
  'logic-gate-array': gateArray,
  ...Object.fromEntries(Object.entries(TABLES).map(([modelId, table]) => [modelId, tableRecipe(table.title, table.vectors)])),
};
