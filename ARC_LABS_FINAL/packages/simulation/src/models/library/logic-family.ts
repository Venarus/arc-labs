/**
 * Standart mantık tümdevrelerinin aile modelleri: 74 serisi (HC, HCT, LS ...) ve CD4000 serisi.
 *
 * Her model bir İŞLEVİ anlatır (ör. "161: eşzamanlı 4 bit sayıcı"); elektriksel aile (eşikler, gecikme,
 * çıkış direnci, en düşük besleme) parametredir ve parçayı modele bağlayan katman tarafından verilir.
 * Bacak kimlikleri veri sayfalarındaki adlardır (etkin-düşük bacaklar "~" ile başlar); kılıftaki bacak
 * numarası modele değil parçaya aittir.
 *
 * İşlev tabloları üreticilerin (Texas Instruments, Nexperia) yayımlanmış veri sayfalarındaki tablolardır;
 * modeller davranışsaldır: tek yayılma gecikmesi, ideal eşikler. Belirli bir üreticinin zamanlama
 * değerlerini temsil ettikleri iddia edilmez.
 */

import { BehavioralDevice } from '../../digital/behavioral.ts';
import type { LogicBehavior, LogicIo } from '../../digital/behavioral.ts';
import type { DigitalBuildContext } from '../../digital/buildContext.ts';
import { evaluateGate } from '../../digital/devices.ts';
import type { GateFunction } from '../../digital/devices.ts';
import { secondsToPs } from '../../digital/kernel.ts';
import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../../shared/constants.ts';
import type { LogicValue } from '../../shared/constants.ts';
import type { ComponentSimulationModel, ModelPinSpec, ParamReader, ParameterSpec } from '../types.ts';
import { CD4000_DEFAULTS, DIGITAL_LIMITATIONS, FAMILY_PARAMETERS, HC_DEFAULTS, INITIAL_STATE_PARAMETER, familyOf } from './digital.ts';
import type { FamilyDefaults } from './digital.ts';
import { booleanParam, enumParam, numberParam, validated } from './helpers.ts';

const LOGIC_TESTS = 'tests/digital/logic-family.test.ts';

const L = LOGIC_LOW;
const H = LOGIC_HIGH;
const X = LOGIC_UNKNOWN;
const Z = LOGIC_HIGH_Z;

/** Bir bit: 0, 1 ya da bilinmiyor (-1). */
type Bit = number;
const bitOf = (level: LogicValue): Bit => (level === H ? 1 : level === L ? 0 : -1);
const levelOf = (bit: Bit): LogicValue => (bit === 1 ? H : bit === 0 ? L : X);
const invertBit = (bit: Bit): Bit => (bit === 1 ? 0 : bit === 0 ? 1 : -1);
const range = (count: number, name: (index: number) => string): string[] => Array.from({ length: count }, (_, index) => name(index));
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

/* ------------------------------------------------------------------ */
/* Tümdevre tanımı → model                                              */
/* ------------------------------------------------------------------ */

interface SectionSpec {
  /** Bölüm adı (aygıt kimliği soneki); tek bölümlü tümdevrede boş. */
  key: string;
  inputs: readonly string[];
  outputs?: readonly string[];
  tristate?: readonly string[];
  openDrain?: readonly string[];
  /** Çift yönlü bacaklar: hem okunur hem üç durumlu sürülür. */
  bidirectional?: readonly string[];
  behavior(params: ParamReader): LogicBehavior<unknown>;
}

interface ChipSpec {
  modelId: string;
  aliases?: string[];
  title: { tr: string; en: string };
  defaults?: FamilyDefaults;
  /** Bacak kimliği → aynı bacağın diğer üreticilerdeki / ailelerdeki adları. */
  pinAliases?: Readonly<Record<string, readonly string[]>>;
  sections: readonly SectionSpec[];
  sequential?: boolean;
  parameters?: ParameterSpec[];
  limitations?: readonly string[];
  /** Doğrulamanın dayandığı işlev tablosu. */
  reference: string;
}

const FLOATING_PARAMETER = enumParam(
  'floatingInputs',
  ['unknown', 'high'],
  'unknown',
  'Bağlanmamış girişin okunuşu: CMOS ailelerinde belirsiz (X), TTL ailelerinde yüksek (H).',
);

const SEQUENTIAL_LIMITATION =
  'Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. ' +
  'Kurulum/tutma süreleri ve yarı kararlılık modellenmez.';

function behave<S>(behavior: LogicBehavior<S>): LogicBehavior<unknown> {
  return behavior as unknown as LogicBehavior<unknown>;
}

/** Güç verildiğindeki yazmaç içeriği: `initialState` parametresine göre 0, tüm bitler 1 ya da bilinmiyor. */
function initialValue(params: ParamReader, bits: number): number {
  const mode = params.strOr('initialState', 'low');
  return mode === 'high' ? 2 ** bits - 1 : mode === 'unknown' ? -1 : 0;
}

function initialBits(params: ParamReader, bits: number): Bit[] {
  const mode = params.strOr('initialState', 'low');
  return new Array<Bit>(bits).fill(mode === 'high' ? 1 : mode === 'unknown' ? -1 : 0);
}

function chip(spec: ChipSpec): ComponentSimulationModel {
  const defaults = spec.defaults ?? HC_DEFAULTS;
  const pins: ModelPinSpec[] = [];
  const seen = new Set<string>();
  const declare = (id: string, digital: NonNullable<ModelPinSpec['digital']>): void => {
    const key = id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const aliases = spec.pinAliases?.[id];
    pins.push(aliases && aliases.length > 0 ? { id, aliases: [...aliases], digital } : { id, digital });
  };
  for (const section of spec.sections) {
    for (const id of section.bidirectional ?? []) declare(id, { direction: 'bidirectional', drive: 'tri-state' });
    for (const id of section.inputs) declare(id, { direction: 'input' });
    for (const id of section.outputs ?? []) declare(id, { direction: 'output', drive: 'push-pull' });
    for (const id of section.tristate ?? []) declare(id, { direction: 'output', drive: 'tri-state' });
    for (const id of section.openDrain ?? []) declare(id, { direction: 'output', drive: 'open-drain' });
  }
  pins.push({ id: 'VCC', aliases: ['VDD', 'V+'], role: 'power' }, { id: 'GND', aliases: ['VSS'], role: 'ground' });

  const parameters: ParameterSpec[] = [...FAMILY_PARAMETERS, FLOATING_PARAMETER];
  if (spec.sequential) parameters.push(INITIAL_STATE_PARAMETER);
  parameters.push(...(spec.parameters ?? []));

  return {
    modelId: spec.modelId,
    ...(spec.aliases ? { aliases: spec.aliases } : {}),
    displayName: spec.title,
    category: 'logic-ic',
    domain: 'digital',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins,
    parameters,
    limitations: [...DIGITAL_LIMITATIONS, ...(spec.sequential ? [SEQUENTIAL_LIMITATION] : []), ...(spec.limitations ?? [])],
    validation: validated(spec.reference, LOGIC_TESTS),
    digitalInterface: { supplyPin: 'VCC', groundPin: 'GND', family: familyOf(defaults) },
    buildDigital(ctx: DigitalBuildContext): void {
      const floatHigh = ctx.params.strOr('floatingInputs', 'unknown') === 'high';
      const delay = secondsToPs(ctx.params.numOr('propagationDelay', defaults.propagationDelay));
      const sources = new Map<string, { signal: number } | { constant: LogicValue }>();
      const source = (name: string): { signal: number } | { constant: LogicValue } => {
        let found = sources.get(name);
        if (found === undefined) {
          // TTL: açık giriş yüksek okunur. CMOS: giriş sinyali kurulur (bağlı değilse X okunur ve uyarı üretilir).
          found = floatHigh && !ctx.isConnected(name) ? { constant: H } : { signal: ctx.input(name) };
          sources.set(name, found);
        }
        return found;
      };
      for (const section of spec.sections) {
        const own = [...section.inputs, ...(section.outputs ?? []), ...(section.tristate ?? []), ...(section.openDrain ?? []), ...(section.bidirectional ?? [])];
        // Kullanılmayan bölüm (ör. çift flip-flobun ikinci yarısı) kurulmaz.
        if (spec.sections.length > 1 && !own.some((name) => ctx.isConnected(name))) continue;
        const inputs = new Map<string, { signal: number } | { constant: LogicValue }>();
        const outputs = new Map<string, { driver: number; openDrain: boolean }>();
        for (const name of section.bidirectional ?? []) {
          const { signal, driver } = ctx.bidirectional(name);
          inputs.set(name, { signal });
          outputs.set(name, { driver, openDrain: false });
        }
        for (const name of section.inputs) inputs.set(name, source(name));
        for (const name of section.outputs ?? []) outputs.set(name, { driver: ctx.output(name), openDrain: false });
        for (const name of section.tristate ?? []) outputs.set(name, { driver: ctx.output(name, { drive: 'tri-state' }), openDrain: false });
        for (const name of section.openDrain ?? []) outputs.set(name, { driver: ctx.output(name, { drive: 'open-drain' }), openDrain: true });
        ctx.add(new BehavioralDevice(ctx.elementId(section.key === '' ? undefined : section.key), ctx.componentId, { inputs, outputs }, section.behavior(ctx.params), delay));
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Kapı dizisi                                                          */
/* ------------------------------------------------------------------ */

const GATE_FUNCTIONS: GateFunction[] = ['nand', 'nor', 'and', 'or', 'xor', 'xnor', 'not', 'buffer'];
const MAX_GATES = 6;

/**
 * Bir kılıftaki özdeş kapılar: 1–6 kapı, kapı başına 1–8 giriş. Kapı g'nin girişleri gA, gB ... çıkışı gY.
 * Dörtlü iki girişli, üçlü üç girişli, çift dört girişli, tek sekiz girişli kapılar ve altılı evirici /
 * tamponlar (açık akaç ve Schmitt tetikleyicili türler dahil) bu modelle kurulur.
 */
export const gateArrayModel: ComponentSimulationModel = (() => {
  const pins: ModelPinSpec[] = [];
  for (let gate = 1; gate <= MAX_GATES; gate++) {
    for (const letter of LETTERS) pins.push({ id: `${gate}${letter}`, digital: { direction: 'input' } });
    pins.push({ id: `${gate}Y`, digital: { direction: 'output', drive: 'push-pull' } });
  }
  pins.push({ id: 'VCC', aliases: ['VDD', 'V+'], role: 'power' }, { id: 'GND', aliases: ['VSS'], role: 'ground' });
  return {
    modelId: 'logic-gate-array',
    aliases: ['gate-array'],
    displayName: { tr: 'Kapı dizisi tümdevresi (74xx / CD4000 kapıları)', en: 'Gate array IC (74xx / CD4000 gates)' },
    category: 'logic-ic',
    domain: 'digital',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins,
    parameters: [
      ...FAMILY_PARAMETERS,
      FLOATING_PARAMETER,
      enumParam('function', GATE_FUNCTIONS, 'nand', 'Kapı işlevi.'),
      numberParam('gates', '', 'Kılıftaki kapı sayısı (1–6).', { default: 4, min: 1, max: MAX_GATES }),
      numberParam('inputs', '', 'Kapı başına giriş sayısı (1–8); evirici ve tamponda 1.', { default: 2, min: 1, max: LETTERS.length }),
      booleanParam('openDrain', 'Çıkışlar açık akaç / açık toplayıcı (yalnızca alçağa çeker).', false),
    ],
    limitations: [
      ...DIGITAL_LIMITATIONS,
      'Schmitt tetikleyicili türlerde histerezis giriş eşikleriyle (vilRatio = V_T−/VCC, vihRatio = V_T+/VCC) verilir; eşikler ' +
        'arasında giriş son kesin seviyesini korur. Açık akaç çıkış yüksek seviyeyi sürmez: dışarıdan çekme direnci gerekir.',
    ],
    validation: validated('Sekiz kapı işlevinin eksiksiz doğruluk tabloları (2, 3, 4 ve 8 girişli), açık akaç çıkış ve bölüm bağımsızlığı', LOGIC_TESTS),
    digitalInterface: { supplyPin: 'VCC', groundPin: 'GND', family: familyOf(HC_DEFAULTS) },
    buildDigital(ctx: DigitalBuildContext): void {
      const kind = ctx.params.strOr('function', 'nand') as GateFunction;
      const single = kind === 'not' || kind === 'buffer';
      const gates = Math.round(ctx.params.numOr('gates', 4));
      const inputCount = single ? 1 : Math.round(ctx.params.numOr('inputs', 2));
      const openDrain = ctx.params.bool('openDrain');
      const floatHigh = ctx.params.strOr('floatingInputs', 'unknown') === 'high';
      const delay = secondsToPs(ctx.params.numOr('propagationDelay', HC_DEFAULTS.propagationDelay));
      for (let gate = 1; gate <= gates; gate++) {
        const names = LETTERS.slice(0, inputCount).map((letter) => `${gate}${letter}`);
        const output = `${gate}Y`;
        if (![...names, output].some((name) => ctx.isConnected(name))) continue;
        const inputs = new Map<string, { signal: number } | { constant: LogicValue }>();
        for (const name of names) inputs.set(name, floatHigh && !ctx.isConnected(name) ? { constant: H } : { signal: ctx.input(name) });
        const outputs = new Map([[output, { driver: ctx.output(output, { drive: openDrain ? 'open-drain' : 'push-pull' }), openDrain }]]);
        const scratch: LogicValue[] = new Array<LogicValue>(names.length).fill(X);
        const behavior: LogicBehavior<null> = {
          init: () => null,
          step(io: LogicIo): void {
            for (let k = 0; k < names.length; k++) scratch[k] = io.get(names[k] as string);
            io.set(output, evaluateGate(kind, scratch));
          },
        };
        ctx.add(new BehavioralDevice(ctx.elementId(`g${gate}`), ctx.componentId, { inputs, outputs }, behavior, delay));
      }
    },
  };
})();

/* ------------------------------------------------------------------ */
/* Flip-floplar, tutucular, yazmaçlar                                   */
/* ------------------------------------------------------------------ */

interface AsyncPins {
  /** Kurma (preset / set) bacağı ve etkin seviyesi. */
  set?: { pin: string; active: LogicValue };
  /** Silme (clear / reset) bacağı ve etkin seviyesi. */
  reset?: { pin: string; active: LogicValue };
}

/**
 * Eşzamansız kur/sil girişlerini uygular. Dönüş: 'forced' (ikisi de etkin: Q = Q̄ = H), 'done' (biri etkin
 * ya da belirsiz: durum ayarlandı), 'idle' (ikisi de pasif).
 */
function applyAsync(io: LogicIo, pins: AsyncPins, state: { q: Bit }): 'forced' | 'done' | 'idle' {
  const set = pins.set ? io.get(pins.set.pin) : null;
  const reset = pins.reset ? io.get(pins.reset.pin) : null;
  const setActive = pins.set !== undefined && set === pins.set.active;
  const resetActive = pins.reset !== undefined && reset === pins.reset.active;
  if (setActive && resetActive) {
    state.q = -1;
    return 'forced';
  }
  if (setActive || resetActive) {
    state.q = setActive ? 1 : 0;
    return 'done';
  }
  if (set === X || reset === X) {
    state.q = -1;
    return 'done';
  }
  return 'idle';
}

/** Tek D flip-flop bölümü (yükselen kenar), isteğe bağlı eşzamansız kur/sil. */
function dFlipFlopSection(key: string, pins: { d: string; clock: string; q: string; qBar: string } & AsyncPins): SectionSpec {
  const inputs = [pins.d, pins.clock];
  if (pins.set) inputs.push(pins.set.pin);
  if (pins.reset) inputs.push(pins.reset.pin);
  return {
    key,
    inputs,
    outputs: [pins.q, pins.qBar],
    behavior: (params) =>
      behave<{ q: Bit }>({
        init: () => ({ q: initialValue(params, 1) }),
        step(io, state) {
          const result = applyAsync(io, pins, state);
          if (result === 'forced') {
            io.set(pins.q, H);
            io.set(pins.qBar, H);
            return;
          }
          if (result === 'idle' && io.rose(pins.clock)) state.q = bitOf(io.get(pins.d));
          io.set(pins.q, levelOf(state.q));
          io.set(pins.qBar, levelOf(invertBit(state.q)));
        },
        describe: (state) => ({ [`q${key}`]: state.q }),
      }),
  };
}

/** Tek JK flip-flop bölümü. `kInverted`: K girişi etkin-düşük (74x109). */
function jkFlipFlopSection(
  key: string,
  pins: { j: string; k: string; clock: string; q: string; qBar: string } & AsyncPins,
  options: { edge: 'rising' | 'falling'; kInverted?: boolean },
): SectionSpec {
  const inputs = [pins.j, pins.k, pins.clock];
  if (pins.set) inputs.push(pins.set.pin);
  if (pins.reset) inputs.push(pins.reset.pin);
  return {
    key,
    inputs,
    outputs: [pins.q, pins.qBar],
    behavior: (params) =>
      behave<{ q: Bit }>({
        init: () => ({ q: initialValue(params, 1) }),
        step(io, state) {
          const result = applyAsync(io, pins, state);
          if (result === 'forced') {
            io.set(pins.q, H);
            io.set(pins.qBar, H);
            return;
          }
          const edge = options.edge === 'rising' ? io.rose(pins.clock) : io.fell(pins.clock);
          if (result === 'idle' && edge) {
            const j = bitOf(io.get(pins.j));
            const kPin = bitOf(io.get(pins.k));
            const k = options.kInverted ? invertBit(kPin) : kPin;
            if (j < 0 || k < 0) state.q = -1;
            else if (j === 1 && k === 1) state.q = invertBit(state.q);
            else if (j === 1) state.q = 1;
            else if (k === 1) state.q = 0;
          }
          io.set(pins.q, levelOf(state.q));
          io.set(pins.qBar, levelOf(invertBit(state.q)));
        },
        describe: (state) => ({ [`q${key}`]: state.q }),
      }),
  };
}

interface RegisterOptions {
  /** Veri girişi ve çıkış adları (bit sırasıyla). */
  d: readonly string[];
  q: readonly string[];
  /** Tümleyen çıkışlar (74x175). */
  qBar?: readonly string[];
  /** Saat (kenar tetiklemeli) ya da tutucu etkinleştirme (seviye duyarlı) girişi. */
  clock: string;
  transparent?: boolean;
  /** Etkin-düşük eşzamansız silme. */
  clear?: string;
  /** Etkin-düşük saat etkinleştirme (74x377). */
  clockEnable?: string;
  /** Etkin-düşük çıkış etkinleştirme: çıkışlar üç durumludur. */
  outputEnable?: string;
}

/** Ortak saatli D yazmacı / saydam tutucu (174, 175, 273, 373, 374, 377, 573, 574). */
function registerSection(options: RegisterOptions): SectionSpec {
  const inputs = [...options.d, options.clock];
  if (options.clear) inputs.push(options.clear);
  if (options.clockEnable) inputs.push(options.clockEnable);
  if (options.outputEnable) inputs.push(options.outputEnable);
  const width = options.d.length;
  const outputs = [...options.q, ...(options.qBar ?? [])];
  return {
    key: '',
    inputs,
    ...(options.outputEnable ? { tristate: outputs } : { outputs }),
    behavior: (params) =>
      behave<{ q: Bit[] }>({
        init: () => ({ q: initialBits(params, width) }),
        step(io, state) {
          const clear = options.clear ? io.get(options.clear) : H;
          if (clear === L) state.q.fill(0);
          else if (clear !== H) state.q.fill(-1);
          else if (options.transparent) {
            const enable = io.get(options.clock);
            if (enable === H) for (let k = 0; k < width; k++) state.q[k] = bitOf(io.get(options.d[k] as string));
            else if (enable !== L) state.q.fill(-1);
          } else if (io.rose(options.clock)) {
            const enable = options.clockEnable ? io.get(options.clockEnable) : L;
            if (enable === L) for (let k = 0; k < width; k++) state.q[k] = bitOf(io.get(options.d[k] as string));
            else if (enable !== H) state.q.fill(-1);
          }
          const drive = options.outputEnable ? io.get(options.outputEnable) : L;
          for (let k = 0; k < width; k++) {
            const bit = state.q[k] as Bit;
            io.set(options.q[k] as string, drive === L ? levelOf(bit) : drive === H ? Z : X);
            if (options.qBar) io.set(options.qBar[k] as string, drive === L ? levelOf(invertBit(bit)) : drive === H ? Z : X);
          }
        },
        describe: (state) => ({ value: state.q.includes(-1) ? -1 : state.q.reduce((sum, bit, k) => sum + bit * 2 ** k, 0) }),
      }),
  };
}

const units = (count: number): string[] => range(count, (index) => String(index + 1));

const FLIP_FLOP_MODELS: ComponentSimulationModel[] = [
  chip({
    modelId: 'cd4013',
    aliases: ['4013', 'cd4013b', 'hef4013'],
    title: { tr: 'CD4013 çift D flip-flop (etkin-yüksek kur/sil)', en: 'CD4013 dual D flip-flop (active-high set/reset)' },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    sections: units(2).map((u) =>
      dFlipFlopSection(u, { d: `${u}D`, clock: `${u}CLK`, q: `${u}Q`, qBar: `~${u}Q`, set: { pin: `${u}SET`, active: H }, reset: { pin: `${u}RST`, active: H } }),
    ),
    limitations: ['SET ve RESET birlikte etkinken Q ve Q̄ ikisi de yüksektir; birlikte bırakıldıklarında durum belirsizdir (X).'],
    reference: 'CD4013B işlev tablosu: saatli yükleme, eşzamansız kur/sil, SET = RESET = H durumu',
  }),
  chip({
    modelId: '74x107',
    aliases: ['74107', '74hc107', '74ls107'],
    title: { tr: '74x107 çift JK flip-flop (düşen kenar, silmeli)', en: '74x107 dual JK flip-flop (negative edge, clear)' },
    sequential: true,
    sections: units(2).map((u) =>
      jkFlipFlopSection(u, { j: `${u}J`, k: `${u}K`, clock: `${u}CLK`, q: `${u}Q`, qBar: `~${u}Q`, reset: { pin: `~${u}CLR`, active: L } }, { edge: 'falling' }),
    ),
    reference: '74HC107 işlev tablosu: tut, kur, sil, değiştir (düşen kenar) ve eşzamansız silme',
  }),
  chip({
    modelId: '74x109',
    aliases: ['74109', '74hc109', '74ls109'],
    title: { tr: '74x109 çift J-K̄ flip-flop (yükselen kenar, kur/sil)', en: '74x109 dual J-K̄ flip-flop (positive edge, preset/clear)' },
    sequential: true,
    sections: units(2).map((u) =>
      jkFlipFlopSection(
        u,
        { j: `${u}J`, k: `~${u}K`, clock: `${u}CLK`, q: `${u}Q`, qBar: `~${u}Q`, set: { pin: `~${u}PRE`, active: L }, reset: { pin: `~${u}CLR`, active: L } },
        { edge: 'rising', kInverted: true },
      ),
    ),
    reference: '74HC109 işlev tablosu: J = K̄ bağlanınca D flip-flop; tut, kur, sil, değiştir',
  }),
  chip({
    modelId: '74x112',
    aliases: ['74112', '74hc112', '74ls112'],
    title: { tr: '74x112 çift JK flip-flop (düşen kenar, kur/sil)', en: '74x112 dual JK flip-flop (negative edge, preset/clear)' },
    sequential: true,
    sections: units(2).map((u) =>
      jkFlipFlopSection(
        u,
        { j: `${u}J`, k: `${u}K`, clock: `${u}CLK`, q: `${u}Q`, qBar: `~${u}Q`, set: { pin: `~${u}PRE`, active: L }, reset: { pin: `~${u}CLR`, active: L } },
        { edge: 'falling' },
      ),
    ),
    reference: '74HC112 işlev tablosu (düşen kenar tetikleme, eşzamansız kur/sil)',
  }),
  chip({
    modelId: 'cd4027',
    aliases: ['4027', 'cd4027b', 'hef4027'],
    title: { tr: 'CD4027 çift JK flip-flop (etkin-yüksek kur/sil)', en: 'CD4027 dual JK flip-flop (active-high set/reset)' },
    // TI SCHS032: saat → çıkış, 5 V'ta tipik 150 ns.
    defaults: { ...CD4000_DEFAULTS, propagationDelay: 150e-9 },
    sequential: true,
    sections: units(2).map((u) =>
      jkFlipFlopSection(
        u,
        { j: `${u}J`, k: `${u}K`, clock: `${u}CLK`, q: `${u}Q`, qBar: `~${u}Q`, set: { pin: `${u}SET`, active: H }, reset: { pin: `${u}RST`, active: H } },
        { edge: 'rising' },
      ),
    ),
    reference: 'CD4027B işlev tablosu (yükselen kenar, etkin-yüksek kur/sil)',
  }),
  chip({
    modelId: '74x174',
    aliases: ['74174', '74hc174', '74ls174'],
    title: { tr: '74x174 altılı D flip-flop (ortak saat ve silme)', en: '74x174 hex D flip-flop (common clock and clear)' },
    sequential: true,
    sections: [registerSection({ d: units(6).map((u) => `${u}D`), q: units(6).map((u) => `${u}Q`), clock: 'CLK', clear: '~CLR' })],
    reference: '74HC174 işlev tablosu: yükselen kenarda yükleme, eşzamansız silme',
  }),
  chip({
    modelId: '74x175',
    aliases: ['74175', '74hc175', '74ls175'],
    title: { tr: '74x175 dörtlü D flip-flop (tümleyen çıkışlı)', en: '74x175 quad D flip-flop (complementary outputs)' },
    sequential: true,
    sections: [
      registerSection({ d: units(4).map((u) => `${u}D`), q: units(4).map((u) => `${u}Q`), qBar: units(4).map((u) => `~${u}Q`), clock: 'CLK', clear: '~CLR' }),
    ],
    reference: '74HC175 işlev tablosu: yükselen kenarda yükleme, eşzamansız silme, Q ve Q̄',
  }),
  chip({
    modelId: '74x273',
    aliases: ['74273', '74hc273', '74hct273', '74ls273'],
    title: { tr: '74x273 sekizli D flip-flop (silmeli)', en: '74x273 octal D flip-flop (clear)' },
    sequential: true,
    sections: [registerSection({ d: units(8).map((u) => `${u}D`), q: units(8).map((u) => `${u}Q`), clock: 'CLK', clear: '~CLR' })],
    reference: '74HC273 işlev tablosu: yükselen kenarda yükleme, eşzamansız silme',
  }),
  chip({
    modelId: '74x374',
    aliases: ['74374', '74hc374', '74hct374', '74ls374', '74x574', '74hc574', '74hct574'],
    title: { tr: '74x374 / 74x574 sekizli D flip-flop (üç durumlu)', en: '74x374 / 74x574 octal D flip-flop (3-state)' },
    sequential: true,
    sections: [registerSection({ d: units(8).map((u) => `${u}D`), q: units(8).map((u) => `${u}Q`), clock: 'CLK', outputEnable: '~OE' })],
    reference: '74HC374 işlev tablosu: yükselen kenarda yükleme, ~OE yüksekken yüksek empedans (içerik korunur)',
  }),
  chip({
    modelId: '74x377',
    aliases: ['74377', '74hc377'],
    title: { tr: '74x377 sekizli D flip-flop (saat etkinleştirmeli)', en: '74x377 octal D flip-flop (clock enable)' },
    sequential: true,
    sections: [registerSection({ d: units(8).map((u) => `${u}D`), q: units(8).map((u) => `${u}Q`), clock: 'CLK', clockEnable: '~G' })],
    reference: '74HC377 işlev tablosu: ~G alçakken yükselen kenarda yükleme, yüksekken tutma',
  }),
  chip({
    modelId: '74x373',
    aliases: ['74373', '74hc373', '74hct373', '74ls373', '74x573', '74hc573', '74hct573'],
    title: { tr: '74x373 / 74x573 sekizli saydam tutucu (üç durumlu)', en: '74x373 / 74x573 octal transparent latch (3-state)' },
    sequential: true,
    sections: [registerSection({ d: units(8).map((u) => `${u}D`), q: units(8).map((u) => `${u}Q`), clock: 'LE', transparent: true, outputEnable: '~OE' })],
    reference: '74HC373 işlev tablosu: LE yüksekken saydam, alçakken tutma; ~OE yüksekken yüksek empedans',
  }),
];

const LATCH_MODELS: ComponentSimulationModel[] = [
  chip({
    modelId: '74x259',
    aliases: ['74259', '74hc259'],
    title: { tr: '74x259 adreslenebilir 8 bit tutucu', en: '74x259 8-bit addressable latch' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['S0', 'S1', 'S2', 'D', '~G', '~CLR'],
        outputs: range(8, (k) => `Q${k}`),
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 8) }),
            step(io, state) {
              const address = io.num(['S0', 'S1', 'S2']);
              const gate = io.get('~G');
              const clear = io.get('~CLR');
              const data = bitOf(io.get('D'));
              if (clear === X || gate === X) state.q.fill(-1);
              else if (clear === L) {
                // ~G alçak: 8 hatlı seçici (adreslenen çıkış D'yi izler, diğerleri 0); ~G yüksek: tümü silinir.
                state.q.fill(0);
                if (gate === L) {
                  if (address < 0) state.q.fill(-1);
                  else state.q[address] = data;
                }
              } else if (gate === L) {
                // Adreslenebilir tutucu: yalnızca seçilen hücre D'yi izler.
                if (address < 0) state.q.fill(-1);
                else state.q[address] = data;
              }
              for (let k = 0; k < 8; k++) io.set(`Q${k}`, levelOf(state.q[k] as Bit));
            },
          }),
      },
    ],
    reference: '74HC259 işlev tablosu: adreslenebilir tutucu, bellek, 8 hatlı seçici ve silme kipleri',
  }),
  chip({
    modelId: 'cd4043',
    aliases: ['4043', 'cd4043b'],
    title: { tr: 'CD4043 dörtlü R/S tutucu (üç durumlu)', en: 'CD4043 quad R/S latch (3-state)' },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['EN', ...units(4).flatMap((u) => [`S${u}`, `R${u}`])],
        tristate: units(4).map((u) => `Q${u}`),
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 4) }),
            step(io, state) {
              const enable = io.get('EN');
              for (let k = 0; k < 4; k++) {
                const set = io.get(`S${k + 1}`);
                const reset = io.get(`R${k + 1}`);
                // Veri sayfası: S = R = 1 iken çıkışı S belirler (Q = 1).
                if (set === H) state.q[k] = 1;
                else if (set === X || reset === X) state.q[k] = -1;
                else if (reset === H) state.q[k] = 0;
                io.set(`Q${k + 1}`, enable === H ? levelOf(state.q[k] as Bit) : enable === L ? Z : X);
              }
            },
          }),
      },
    ],
    reference: 'CD4043B işlev tablosu: kur, sil, tut; S = R = 1 iken Q = 1; ENABLE alçakken yüksek empedans',
  }),
  chip({
    modelId: '74x173',
    aliases: ['74173', '74hc173'],
    title: { tr: '74x173 4 bit D yazmacı (üç durumlu)', en: '74x173 4-bit D register (3-state)' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['~M', '~N', 'CLK', '~G1', '~G2', '1D', '2D', '3D', '4D', 'CLR'],
        tristate: ['1Q', '2Q', '3Q', '4Q'],
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 4) }),
            step(io, state) {
              const clear = io.get('CLR');
              if (clear === H) state.q.fill(0);
              else if (clear !== L) state.q.fill(-1);
              else if (io.rose('CLK')) {
                const g1 = io.get('~G1');
                const g2 = io.get('~G2');
                if (g1 === L && g2 === L) for (let k = 0; k < 4; k++) state.q[k] = bitOf(io.get(`${k + 1}D`));
                else if (g1 !== H && g2 !== H) state.q.fill(-1);
              }
              const m = io.get('~M');
              const n = io.get('~N');
              const drive = m === L && n === L ? L : m === H || n === H ? H : X;
              for (let k = 0; k < 4; k++) io.set(`${k + 1}Q`, drive === L ? levelOf(state.q[k] as Bit) : drive === H ? Z : X);
            },
          }),
      },
    ],
    reference: '74HC173 işlev tablosu: veri etkinleştirme (~G1, ~G2), çıkış etkinleştirme (~M, ~N), eşzamansız silme',
  }),
];

/* ------------------------------------------------------------------ */
/* Sayıcılar                                                            */
/* ------------------------------------------------------------------ */

const Q4 = ['QA', 'QB', 'QC', 'QD'];
const DATA4 = ['A', 'B', 'C', 'D'];

/** 74x161 (eşzamansız silme) / 74x163 (eşzamanlı silme): yüklenebilir 4 bit eşzamanlı ikili sayıcı. */
function synchronousCounter(modelId: string, aliases: string[], synchronousClear: boolean): ComponentSimulationModel {
  return chip({
    modelId,
    aliases,
    title: {
      tr: `${modelId} 4 bit eşzamanlı ikili sayıcı (${synchronousClear ? 'eşzamanlı' : 'eşzamansız'} silme)`,
      en: `${modelId} 4-bit synchronous binary counter (${synchronousClear ? 'synchronous' : 'asynchronous'} clear)`,
    },
    // TI SCLS297: saat → Q, 4,5 V'ta tipik 25 ns.
    defaults: { ...HC_DEFAULTS, propagationDelay: 25e-9 },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['~CLR', 'CLK', ...DATA4, 'ENP', 'ENT', '~LOAD'],
        outputs: [...Q4, 'RCO'],
        behavior: (params) =>
          behave<{ q: number }>({
            init: () => ({ q: initialValue(params, 4) }),
            step(io, state) {
              const clear = io.get('~CLR');
              const edge = io.rose('CLK');
              if (!synchronousClear && clear !== H) state.q = clear === L ? 0 : -1;
              else if (edge) {
                const load = io.get('~LOAD');
                if (synchronousClear && clear !== H) state.q = clear === L ? 0 : -1;
                else if (load === L) state.q = io.num(DATA4);
                else if (load !== H) state.q = -1;
                else {
                  const enp = io.get('ENP');
                  const ent = io.get('ENT');
                  if (enp === H && ent === H) state.q = state.q < 0 ? -1 : (state.q + 1) % 16;
                  else if (enp !== L && ent !== L) state.q = -1;
                }
              }
              io.setNum(Q4, state.q);
              const ent = io.get('ENT');
              io.set('RCO', state.q < 0 ? X : state.q !== 15 || ent === L ? L : ent === H ? H : X);
            },
            describe: (state) => ({ count: state.q }),
          }),
      },
    ],
    reference: `${modelId} işlev tablosu: sayma, eşzamanlı yükleme, ${synchronousClear ? 'eşzamanlı' : 'eşzamansız'} silme, ENP/ENT ile durdurma ve RCO = ENT·QA·QB·QC·QD`,
  });
}

/** Düşen kenarla ilerleyen dalgalı ikili sayıcı (CD4020, CD4040, CD4024, CD4060). */
function rippleCounter(spec: {
  modelId: string;
  aliases: string[];
  title: { tr: string; en: string };
  stages: number;
  /** Bacağa çıkan katlar (1 tabanlı). */
  taps: readonly number[];
  oscillator?: boolean;
}): ComponentSimulationModel {
  const outputs = spec.taps.map((tap) => `Q${tap}`);
  const clock = spec.oscillator ? 'RS' : 'CLK';
  return chip({
    modelId: spec.modelId,
    aliases: spec.aliases,
    title: spec.title,
    defaults: CD4000_DEFAULTS,
    sequential: true,
    pinAliases: spec.oscillator
      ? { RS: ['PHI_I', 'CLK'], RTC: ['~PHI_O'], CTC: ['PHI_O'], RST: ['CLR', 'MR'] }
      : { RST: ['CLR', 'MR'], CLK: ['CP'] },
    sections: [
      {
        key: '',
        inputs: [clock, 'RST'],
        outputs: spec.oscillator ? [...outputs, 'RTC', 'CTC'] : outputs,
        behavior: (params) =>
          behave<{ q: number }>({
            init: () => ({ q: initialValue(params, spec.stages) }),
            step(io, state) {
              const reset = io.get('RST');
              if (reset === H) state.q = 0;
              else if (reset !== L) state.q = -1;
              else if (io.fell(clock) && state.q >= 0) state.q = (state.q + 1) % 2 ** spec.stages;
              for (const tap of spec.taps) io.set(`Q${tap}`, state.q < 0 ? X : Math.floor(state.q / 2 ** (tap - 1)) % 2 === 1);
              if (spec.oscillator) {
                // Osilatör katı: iki evirici. Sıfırlama etkinken osilatör durur (RTC yüksek, CTC alçak).
                const input = io.get(clock);
                const first: LogicValue = reset === H ? H : input === H ? L : input === L ? H : X;
                io.set('RTC', first);
                io.set('CTC', first === H ? L : first === L ? H : X);
              }
            },
            describe: (state) => ({ count: state.q }),
          }),
      },
    ],
    limitations: spec.oscillator
      ? ['Osilatör bacakları iki evirici olarak modellenir (RTC = RS̄, CTC = RS); dış R–C ile salınım karma sinyal analizinde bu eviricilerin eşikleriyle oluşur.']
      : [],
    reference: `${spec.modelId.toUpperCase()} işlev tablosu: düşen kenarda sayma, eşzamansız sıfırlama, kat çıkışlarının bölme oranları (2ⁿ)`,
  });
}

/** Çözülmüş çıkışlı Johnson sayıcı (CD4022: 8 çıkış). CD4017 için var olan model kullanılır. */
function johnsonCounter(modelId: string, aliases: string[], states: number): ComponentSimulationModel {
  const outputs = range(states, (k) => `Q${k}`);
  return chip({
    modelId,
    aliases,
    title: { tr: `${modelId.toUpperCase()} ${states} çıkışlı sayıcı / bölücü`, en: `${modelId.toUpperCase()} counter / divider with ${states} decoded outputs` },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    pinAliases: { INH: ['CLK_INH', '~CLKEN', 'CKEN'], RST: ['CLR', 'MR', 'RESET'], CLK: ['CP'], CO: ['COUT'] },
    sections: [
      {
        key: '',
        inputs: ['CLK', 'INH', 'RST'],
        outputs: [...outputs, 'CO'],
        behavior: (params) =>
          behave<{ q: number }>({
            init: () => ({ q: params.strOr('initialState', 'low') === 'unknown' ? -1 : 0 }),
            step(io, state) {
              const reset = io.get('RST');
              if (reset === H) state.q = 0;
              else if (reset !== L) state.q = -1;
              else if ((io.rose('CLK') && io.low('INH')) || (io.fell('INH') && io.high('CLK'))) {
                if (state.q >= 0) state.q = (state.q + 1) % states;
              }
              for (let k = 0; k < states; k++) io.set(`Q${k}`, state.q < 0 ? X : state.q === k);
              io.set('CO', state.q < 0 ? X : state.q < states / 2);
            },
            describe: (state) => ({ count: state.q }),
          }),
      },
    ],
    reference: `${modelId.toUpperCase()} işlev tablosu: sayma dizisi, saat engelleme, sıfırlama, elde çıkışı (ilk yarıda yüksek)`,
  });
}

/**
 * Yedi parçalı kod: bit 0 = a ... bit 6 = g. Parça çıkışlarının kimliği SEG_A ... SEG_G'dir: bacak adları
 * büyük/küçük harfe duyarsız eşlendiği için veri sayfasındaki "a" adı, BCD girişi "A" ile çakışırdı.
 */
const SEGMENTS = ['SEG_A', 'SEG_B', 'SEG_C', 'SEG_D', 'SEG_E', 'SEG_F', 'SEG_G'];
const seg = (letters: string): number => [...letters].reduce((mask, letter) => mask | (1 << (letter.charCodeAt(0) - 97)), 0);
/** 0–9: 6 ve 9 kuyruklu (a ve d parçaları yanar). */
const DIGITS_TAILED = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'].map(seg);
/** 0–9: 6 ve 9 kuyruksuz (CD4511 ve 7447 yazı biçimi). */
const DIGITS_PLAIN = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'cdefg', 'abc', 'abcdefg', 'abcfg'].map(seg);

/** Yedi parçalı çıkışlı onlu sayıcı (CD4026, CD4033). */
function displayCounter(modelId: string, aliases: string[], rippleBlanking: boolean): ComponentSimulationModel {
  const inputs = rippleBlanking ? ['CLK', 'INH', 'RST', 'RBI', 'LT'] : ['CLK', 'INH', 'RST', 'DEI'];
  const extra = rippleBlanking ? ['CO', 'RBO'] : ['CO', 'DEO', 'UCS'];
  return chip({
    modelId,
    aliases,
    title: {
      tr: `${modelId.toUpperCase()} yedi parçalı çıkışlı onlu sayıcı${rippleBlanking ? ' (sıfır karartmalı)' : ''}`,
      en: `${modelId.toUpperCase()} decade counter with 7-segment outputs${rippleBlanking ? ' (ripple blanking)' : ''}`,
    },
    // TI SCHS031: saat → parça çıkışları, 5 V'ta tipik 350 ns.
    defaults: { ...CD4000_DEFAULTS, propagationDelay: 350e-9 },
    sequential: true,
    pinAliases: { INH: ['CLK_INH'], RST: ['CLR', 'MR', 'RESET'] },
    sections: [
      {
        key: '',
        inputs,
        outputs: [...SEGMENTS, ...extra],
        behavior: (params) =>
          behave<{ q: number }>({
            init: () => ({ q: params.strOr('initialState', 'low') === 'unknown' ? -1 : 0 }),
            step(io, state) {
              const reset = io.get('RST');
              if (reset === H) state.q = 0;
              else if (reset !== L) state.q = -1;
              else if ((io.rose('CLK') && io.low('INH')) || (io.fell('INH') && io.high('CLK'))) {
                if (state.q >= 0) state.q = (state.q + 1) % 10;
              }
              const pattern = state.q < 0 ? -1 : (DIGITS_TAILED[state.q] as number);
              let enable: LogicValue = H;
              if (rippleBlanking) {
                // Sıfır, yalnızca RBI yüksekken gösterilir; karartılan basamak RBO'yu alçak yapar. LT tüm parçaları yakar.
                const rbi = io.get('RBI');
                const blanked: LogicValue = state.q < 0 ? X : state.q !== 0 ? L : rbi === L ? H : rbi === H ? L : X;
                io.set('RBO', blanked === H ? L : blanked === L ? H : X);
                const lamp = io.get('LT');
                enable = lamp === H ? H : blanked === H ? L : blanked === L && lamp === L ? H : X;
                for (let k = 0; k < 7; k++) {
                  const lit = lamp === H ? H : pattern < 0 ? X : ((pattern >> k) & 1) === 1 ? enable : L;
                  io.set(SEGMENTS[k] as string, lit);
                }
              } else {
                enable = io.get('DEI');
                io.set('DEO', enable);
                for (let k = 0; k < 7; k++) {
                  const on = pattern < 0 ? X : ((pattern >> k) & 1) === 1 ? H : L;
                  io.set(SEGMENTS[k] as string, on === L || enable === L ? L : on === H && enable === H ? H : X);
                }
                // Kapılanmamış c parçası: 2 dışındaki tüm rakamlarda yüksek.
                io.set('UCS', pattern < 0 ? X : ((pattern >> 2) & 1) === 1);
              }
              io.set('CO', state.q < 0 ? X : state.q < 5);
            },
            describe: (state) => ({ count: state.q }),
          }),
      },
    ],
    limitations: ['Rakam biçimi: 6 ve 9 kuyrukludur (a ve d parçaları yanar).'],
    reference: `${modelId.toUpperCase()} işlev tablosu: 0–9 sayma, yedi parçalı kodlar, elde çıkışı (0–4 yüksek), görüntü etkinleştirme / sıfır karartma`,
  });
}

/** Önceden ayarlanabilir yukarı/aşağı sayıcı (CD4029, CD4510, CD4516). */
function presettableCounter(spec: {
  modelId: string;
  aliases: string[];
  title: { tr: string; en: string };
  /** Taban: 10, 16 ya da 'select' (B/D bacağıyla seçilir). */
  modulus: 10 | 16 | 'select';
  /** Veri girişlerinin adı (J ya da P) ve sıfırlama bacağı var mı. */
  data: 'J' | 'P';
  reset: boolean;
}): ComponentSimulationModel {
  const data = units(4).map((u) => `${spec.data}${u}`);
  const outputs = units(4).map((u) => `Q${u}`);
  const inputs = ['PE', ...data, '~CI', 'U/D', 'CLK'];
  if (spec.modulus === 'select') inputs.push('B/D');
  if (spec.reset) inputs.push('RST');
  return chip({
    modelId: spec.modelId,
    aliases: spec.aliases,
    title: spec.title,
    defaults: CD4000_DEFAULTS,
    sequential: true,
    sections: [
      {
        key: '',
        inputs,
        outputs: [...outputs, '~CO'],
        behavior: (params) =>
          behave<{ q: number }>({
            init: () => ({ q: initialValue(params, 4) === 15 && spec.modulus === 10 ? 9 : initialValue(params, 4) }),
            step(io, state) {
              const reset = spec.reset ? io.get('RST') : L;
              const preset = io.get('PE');
              const up = io.get('U/D');
              const binary = spec.modulus === 'select' ? io.get('B/D') : spec.modulus === 16 ? H : L;
              const modulus = binary === H ? 16 : binary === L ? 10 : -1;
              const carryIn = io.get('~CI');
              if (reset === H) state.q = 0;
              else if (reset !== L) state.q = -1;
              else if (preset === H) state.q = io.num(data);
              else if (preset !== L) state.q = -1;
              else if (io.rose('CLK')) {
                if (carryIn === L) {
                  if (state.q < 0 || modulus < 0 || up === X) state.q = -1;
                  else if (up === H) state.q = state.q >= modulus - 1 && state.q < modulus ? 0 : (state.q + 1) % 16;
                  else state.q = state.q === 0 ? modulus - 1 : state.q - 1;
                } else if (carryIn !== H) state.q = -1;
              }
              io.setNum(outputs, state.q);
              // Elde çıkışı etkin-düşük: elde girişi alçakken ve sayı uç değerdeyken alçak.
              const terminal = state.q < 0 || modulus < 0 || up === X ? X : (up === H ? state.q === modulus - 1 : state.q === 0) ? H : L;
              io.set('~CO', terminal === L || carryIn === H ? H : terminal === H && carryIn === L ? L : X);
            },
            describe: (state) => ({ count: state.q }),
          }),
      },
    ],
    limitations: ['Onlu kipte geçersiz BCD durumlarından (10–15) çıkış dizisi gerçek tümdevredekiyle aynı olmayabilir.'],
    reference: `${spec.modelId.toUpperCase()} işlev tablosu: yukarı/aşağı sayma, eşzamansız ön ayar${spec.reset ? ' ve sıfırlama' : ''}, elde girişi ve elde çıkışı`,
  });
}

/** Çift 4 bit yukarı sayıcı (CD4518 onlu, CD4520 ikili): CLK yükselen kenarı (EN yüksek) ya da EN düşen kenarı (CLK alçak). */
function dualUpCounter(modelId: string, aliases: string[], modulus: 10 | 16): ComponentSimulationModel {
  return chip({
    modelId,
    aliases,
    title: {
      tr: `${modelId.toUpperCase()} çift ${modulus === 10 ? 'onlu (BCD)' : 'ikili'} yukarı sayıcı`,
      en: `${modelId.toUpperCase()} dual ${modulus === 10 ? 'BCD' : 'binary'} up counter`,
    },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    sections: ['A', 'B'].map((u) => {
      const outputs = units(4).map((k) => `Q${k}${u}`);
      return {
        key: u,
        inputs: [`CLK${u}`, `EN${u}`, `RST${u}`],
        outputs,
        behavior: (params: ParamReader) =>
          behave<{ q: number }>({
            init: () => ({ q: params.strOr('initialState', 'low') === 'unknown' ? -1 : 0 }),
            step(io, state) {
              const reset = io.get(`RST${u}`);
              if (reset === H) state.q = 0;
              else if (reset !== L) state.q = -1;
              else if ((io.rose(`CLK${u}`) && io.high(`EN${u}`)) || (io.fell(`EN${u}`) && io.low(`CLK${u}`))) {
                if (state.q >= 0) state.q = (state.q + 1) % modulus;
              }
              io.setNum(outputs, state.q);
            },
            describe: (state) => ({ [`count${u}`]: state.q }),
          }),
      };
    }),
    reference: `${modelId.toUpperCase()} işlev tablosu: CLOCK yükselen kenarı (ENABLE yüksek) ya da ENABLE düşen kenarı (CLOCK alçak) ile sayma, eşzamansız sıfırlama`,
  });
}

/** 74x90 (÷2 ve ÷5) / 74x93 (÷2 ve ÷8) dalgalı sayıcı; düşen kenar. */
function biQuinaryCounter(modelId: string, aliases: string[], decade: boolean): ComponentSimulationModel {
  const inputs = ['CKA', 'CKB', 'R0(1)', 'R0(2)'];
  if (decade) inputs.push('R9(1)', 'R9(2)');
  const and = (io: LogicIo, a: string, b: string): LogicValue => (io.low(a) || io.low(b) ? L : io.high(a) && io.high(b) ? H : X);
  return chip({
    modelId,
    aliases,
    title: {
      tr: decade ? '74x90 onlu sayıcı (2\'ye ve 5\'e bölücü)' : '74x93 4 bit ikili sayıcı (2\'ye ve 8\'e bölücü)',
      en: decade ? '74x90 decade counter (divide by 2 and by 5)' : '74x93 4-bit binary counter (divide by 2 and by 8)',
    },
    sequential: true,
    sections: [
      {
        key: '',
        inputs,
        outputs: Q4,
        behavior: (params) =>
          behave<{ a: Bit; b: number }>({
            init: () => (params.strOr('initialState', 'low') === 'unknown' ? { a: -1, b: -1 } : { a: 0, b: 0 }),
            step(io, state) {
              const reset = and(io, 'R0(1)', 'R0(2)');
              const nine = decade ? and(io, 'R9(1)', 'R9(2)') : L;
              if (nine === H) {
                state.a = 1;
                state.b = 4;
              } else if (nine === X) {
                state.a = -1;
                state.b = -1;
              } else if (reset === H) {
                state.a = 0;
                state.b = 0;
              } else if (reset === X) {
                state.a = -1;
                state.b = -1;
              } else {
                if (io.fell('CKA')) state.a = invertBit(state.a);
                if (io.fell('CKB') && state.b >= 0) state.b = (state.b + 1) % (decade ? 5 : 8);
              }
              io.set('QA', levelOf(state.a));
              io.setNum(['QB', 'QC', 'QD'], state.b);
            },
          }),
      },
    ],
    limitations: ['İki bölüm bağımsızdır: tam sayıcı için QA çıkışı dışarıdan CKB girişine bağlanır.'],
    reference: decade
      ? '74LS90 işlev tablosu: ÷2 ve ÷5 bölümleri, BCD sayma (QA → CKB), R0 ile sıfırlama, R9 ile 9\'a kurma'
      : '74LS93 işlev tablosu: ÷2 ve ÷8 bölümleri, 4 bit sayma (QA → CKB), R0 ile sıfırlama',
  });
}

const COUNTER_MODELS: ComponentSimulationModel[] = [
  synchronousCounter('74x161', ['74161', '74hc161', '74ls161'], false),
  synchronousCounter('74x163', ['74163', '74hc163', '74ls163'], true),
  chip({
    modelId: '74x191',
    aliases: ['74191', '74hc191', '74ls191'],
    title: { tr: '74x191 4 bit yukarı/aşağı ikili sayıcı', en: '74x191 4-bit up/down binary counter' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['~CTEN', 'D/~U', 'CLK', '~LOAD', ...DATA4],
        outputs: [...Q4, 'MAX/MIN', '~RCO'],
        behavior: (params) =>
          behave<{ q: number }>({
            init: () => ({ q: initialValue(params, 4) }),
            step(io, state) {
              const load = io.get('~LOAD');
              const enable = io.get('~CTEN');
              const down = io.get('D/~U');
              if (load === L) state.q = io.num(DATA4);
              else if (load !== H) state.q = -1;
              else if (io.rose('CLK')) {
                if (enable === L) state.q = state.q < 0 || down === X ? -1 : (state.q + (down === H ? 15 : 1)) % 16;
                else if (enable !== H) state.q = -1;
              }
              io.setNum(Q4, state.q);
              const terminal: LogicValue = state.q < 0 || down === X ? X : (down === H ? state.q === 0 : state.q === 15) ? H : L;
              io.set('MAX/MIN', terminal);
              // ~RCO: uç değerde, sayma etkinken ve saat alçakken alçak.
              const clock = io.get('CLK');
              io.set('~RCO', terminal === L || enable === H || clock === H ? H : terminal === H && enable === L && clock === L ? L : X);
            },
            describe: (state) => ({ count: state.q }),
          }),
      },
    ],
    reference: '74HC191 işlev tablosu: yukarı/aşağı sayma, eşzamansız yükleme, MAX/MIN ve ~RCO',
  }),
  chip({
    modelId: '74x193',
    aliases: ['74193', '74hc193', '74ls193'],
    title: { tr: '74x193 4 bit yukarı/aşağı sayıcı (çift saatli)', en: '74x193 4-bit up/down counter (dual clock)' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['UP', 'DOWN', '~LOAD', 'CLR', ...DATA4],
        outputs: [...Q4, '~CO', '~BO'],
        behavior: (params) =>
          behave<{ q: number }>({
            init: () => ({ q: initialValue(params, 4) }),
            step(io, state) {
              const clear = io.get('CLR');
              const load = io.get('~LOAD');
              if (clear === H) state.q = 0;
              else if (clear !== L) state.q = -1;
              else if (load === L) state.q = io.num(DATA4);
              else if (load !== H) state.q = -1;
              else if (state.q >= 0) {
                if (io.rose('UP') && io.high('DOWN')) state.q = (state.q + 1) % 16;
                else if (io.rose('DOWN') && io.high('UP')) state.q = (state.q + 15) % 16;
              }
              io.setNum(Q4, state.q);
              const up = io.get('UP');
              const down = io.get('DOWN');
              io.set('~CO', state.q < 0 ? X : state.q !== 15 || up === H ? H : up === L ? L : X);
              io.set('~BO', state.q < 0 ? X : state.q !== 0 || down === H ? H : down === L ? L : X);
            },
            describe: (state) => ({ count: state.q }),
          }),
      },
    ],
    reference: '74HC193 işlev tablosu: UP / DOWN saatleriyle sayma, eşzamansız yükleme ve silme, ~CO ve ~BO',
  }),
  chip({
    modelId: '74x390',
    aliases: ['74390', '74hc390', '74ls390'],
    title: { tr: '74x390 çift onlu dalgalı sayıcı', en: '74x390 dual decade ripple counter' },
    sequential: true,
    sections: units(2).map((u) => ({
      key: u,
      inputs: [`${u}CKA`, `${u}CKB`, `${u}CLR`],
      outputs: Q4.map((name) => `${u}${name}`),
      behavior: (params: ParamReader) =>
        behave<{ a: Bit; b: number }>({
          init: () => (params.strOr('initialState', 'low') === 'unknown' ? { a: -1, b: -1 } : { a: 0, b: 0 }),
          step(io, state) {
            const clear = io.get(`${u}CLR`);
            if (clear === H) {
              state.a = 0;
              state.b = 0;
            } else if (clear !== L) {
              state.a = -1;
              state.b = -1;
            } else {
              if (io.fell(`${u}CKA`)) state.a = invertBit(state.a);
              if (io.fell(`${u}CKB`) && state.b >= 0) state.b = (state.b + 1) % 5;
            }
            io.set(`${u}QA`, levelOf(state.a));
            io.setNum([`${u}QB`, `${u}QC`, `${u}QD`], state.b);
          },
        }),
    })),
    limitations: ['Her yarıda ÷2 ve ÷5 bölümleri bağımsızdır: BCD sayma için QA çıkışı CKB girişine bağlanır.'],
    reference: '74HC390 işlev tablosu: ÷2 ve ÷5 bölümleri, eşzamansız silme, BCD sayma',
  }),
  chip({
    modelId: '74x393',
    aliases: ['74393', '74hc393', '74ls393'],
    title: { tr: '74x393 çift 4 bit ikili dalgalı sayıcı', en: '74x393 dual 4-bit binary ripple counter' },
    sequential: true,
    sections: units(2).map((u) => ({
      key: u,
      inputs: [`${u}A`, `${u}CLR`],
      outputs: Q4.map((name) => `${u}${name}`),
      behavior: (params: ParamReader) =>
        behave<{ q: number }>({
          init: () => ({ q: initialValue(params, 4) }),
          step(io, state) {
            const clear = io.get(`${u}CLR`);
            if (clear === H) state.q = 0;
            else if (clear !== L) state.q = -1;
            else if (io.fell(`${u}A`) && state.q >= 0) state.q = (state.q + 1) % 16;
            io.setNum(Q4.map((name) => `${u}${name}`), state.q);
          },
          describe: (state) => ({ [`count${u}`]: state.q }),
        }),
    })),
    reference: '74HC393 işlev tablosu: düşen kenarda 4 bit sayma, eşzamansız silme',
  }),
  biQuinaryCounter('74x90', ['7490', '74ls90'], true),
  biQuinaryCounter('74x93', ['7493', '74ls93'], false),
  johnsonCounter('cd4022', ['4022', 'cd4022b'], 8),
  rippleCounter({
    modelId: 'cd4020',
    aliases: ['4020', 'cd4020b', '74hc4020'],
    title: { tr: 'CD4020 14 katlı ikili dalgalı sayıcı', en: 'CD4020 14-stage binary ripple counter' },
    stages: 14,
    taps: [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
  }),
  rippleCounter({
    modelId: 'cd4040',
    aliases: ['4040', 'cd4040b', '74hc4040'],
    title: { tr: 'CD4040 12 katlı ikili dalgalı sayıcı', en: 'CD4040 12-stage binary ripple counter' },
    stages: 12,
    taps: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  }),
  rippleCounter({
    modelId: 'cd4024',
    aliases: ['4024', 'cd4024b'],
    title: { tr: 'CD4024 7 katlı ikili dalgalı sayıcı', en: 'CD4024 7-stage binary ripple counter' },
    stages: 7,
    taps: [1, 2, 3, 4, 5, 6, 7],
  }),
  rippleCounter({
    modelId: 'cd4060',
    aliases: ['4060', 'cd4060b', '74hc4060'],
    title: { tr: 'CD4060 14 katlı ikili sayıcı ve osilatör', en: 'CD4060 14-stage binary counter and oscillator' },
    stages: 14,
    taps: [4, 5, 6, 7, 8, 9, 10, 12, 13, 14],
    oscillator: true,
  }),
  displayCounter('cd4026', ['4026', 'cd4026b'], false),
  displayCounter('cd4033', ['4033', 'cd4033b'], true),
  presettableCounter({
    modelId: 'cd4029',
    aliases: ['4029', 'cd4029b'],
    title: { tr: 'CD4029 ön ayarlı yukarı/aşağı sayıcı (ikili ya da onlu)', en: 'CD4029 presettable up/down counter (binary or decade)' },
    modulus: 'select',
    data: 'J',
    reset: false,
  }),
  presettableCounter({
    modelId: 'cd4510',
    aliases: ['4510', 'cd4510b'],
    title: { tr: 'CD4510 ön ayarlı BCD yukarı/aşağı sayıcı', en: 'CD4510 presettable BCD up/down counter' },
    modulus: 10,
    data: 'P',
    reset: true,
  }),
  presettableCounter({
    modelId: 'cd4516',
    aliases: ['4516', 'cd4516b'],
    title: { tr: 'CD4516 ön ayarlı ikili yukarı/aşağı sayıcı', en: 'CD4516 presettable binary up/down counter' },
    modulus: 16,
    data: 'P',
    reset: true,
  }),
  dualUpCounter('cd4518', ['4518', 'cd4518b'], 10),
  dualUpCounter('cd4520', ['4520', 'cd4520b'], 16),
];

/* ------------------------------------------------------------------ */
/* Kaydırmalı kaydediciler                                              */
/* ------------------------------------------------------------------ */

const Q8 = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'];
const DATA8 = [...LETTERS];

/** Diziyi bir kat kaydırır: yeni bit başa girer, son bit düşer. */
function shiftIn(bits: Bit[], incoming: Bit): void {
  for (let k = bits.length - 1; k > 0; k--) bits[k] = bits[k - 1] as Bit;
  bits[0] = incoming;
}

function driveBits(io: LogicIo, names: readonly string[], bits: readonly Bit[]): void {
  for (let k = 0; k < names.length; k++) io.set(names[k] as string, levelOf(bits[k] as Bit));
}

const SHIFT_MODELS: ComponentSimulationModel[] = [
  chip({
    modelId: '74x164',
    aliases: ['74164', '74hc164', '74ls164'],
    title: { tr: '74x164 8 bit seri giriş / paralel çıkış kaydırmalı kaydedici', en: '74x164 8-bit serial-in parallel-out shift register' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['A', 'B', 'CLK', '~CLR'],
        outputs: Q8,
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 8) }),
            step(io, state) {
              const clear = io.get('~CLR');
              if (clear === L) state.q.fill(0);
              else if (clear !== H) state.q.fill(-1);
              else if (io.rose('CLK')) shiftIn(state.q, io.low('A') || io.low('B') ? 0 : io.high('A') && io.high('B') ? 1 : -1);
              driveBits(io, Q8, state.q);
            },
          }),
      },
    ],
    reference: '74HC164 işlev tablosu: seri giriş A·B, yükselen kenarda kaydırma, eşzamansız silme',
  }),
  chip({
    modelId: '74x165',
    aliases: ['74165', '74hc165', '74ls165'],
    title: { tr: '74x165 8 bit paralel giriş / seri çıkış kaydırmalı kaydedici', en: '74x165 8-bit parallel-in serial-out shift register' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['SH/~LD', 'CLK', 'CLK_INH', 'SER', ...DATA8],
        outputs: ['QH', '~QH'],
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 8) }),
            step(io, state) {
              const load = io.get('SH/~LD');
              if (load === L) for (let k = 0; k < 8; k++) state.q[k] = bitOf(io.get(DATA8[k] as string));
              else if (load !== H) state.q.fill(-1);
              // Saat = CLK VEYA CLK_INH: biri alçakken diğerinin yükselen kenarı kaydırır.
              else if ((io.rose('CLK') && io.low('CLK_INH')) || (io.rose('CLK_INH') && io.low('CLK'))) shiftIn(state.q, bitOf(io.get('SER')));
              io.set('QH', levelOf(state.q[7] as Bit));
              io.set('~QH', levelOf(invertBit(state.q[7] as Bit)));
            },
          }),
      },
    ],
    reference: '74HC165 işlev tablosu: eşzamansız paralel yükleme, saat engelleme, seri kaydırma (A → H → QH)',
  }),
  chip({
    modelId: '74x166',
    aliases: ['74166', '74hc166'],
    title: { tr: '74x166 8 bit paralel yüklemeli kaydırmalı kaydedici', en: '74x166 8-bit parallel-load shift register' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['SER', ...DATA8, 'CLK_INH', 'CLK', '~CLR', 'SH/~LD'],
        outputs: ['QH'],
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 8) }),
            step(io, state) {
              const clear = io.get('~CLR');
              if (clear === L) state.q.fill(0);
              else if (clear !== H) state.q.fill(-1);
              else if ((io.rose('CLK') && io.low('CLK_INH')) || (io.rose('CLK_INH') && io.low('CLK'))) {
                const mode = io.get('SH/~LD');
                if (mode === L) for (let k = 0; k < 8; k++) state.q[k] = bitOf(io.get(DATA8[k] as string));
                else if (mode === H) shiftIn(state.q, bitOf(io.get('SER')));
                else state.q.fill(-1);
              }
              io.set('QH', levelOf(state.q[7] as Bit));
            },
          }),
      },
    ],
    reference: '74HC166 işlev tablosu: eşzamanlı paralel yükleme, seri kaydırma, saat engelleme, eşzamansız silme',
  }),
  chip({
    modelId: '74x194',
    aliases: ['74194', '74hc194', '74ls194'],
    title: { tr: '74x194 4 bit çift yönlü evrensel kaydırmalı kaydedici', en: '74x194 4-bit bidirectional universal shift register' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['~CLR', 'SR', 'SL', ...DATA4, 'S0', 'S1', 'CLK'],
        outputs: Q4,
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 4) }),
            step(io, state) {
              const clear = io.get('~CLR');
              if (clear === L) state.q.fill(0);
              else if (clear !== H) state.q.fill(-1);
              else if (io.rose('CLK')) {
                const mode = io.num(['S0', 'S1']);
                if (mode < 0) state.q.fill(-1);
                else if (mode === 1) shiftIn(state.q, bitOf(io.get('SR')));
                else if (mode === 2) {
                  // Sola kaydırma: QD ← SL, QC ← QD ...
                  for (let k = 0; k < 3; k++) state.q[k] = state.q[k + 1] as Bit;
                  state.q[3] = bitOf(io.get('SL'));
                } else if (mode === 3) for (let k = 0; k < 4; k++) state.q[k] = bitOf(io.get(DATA4[k] as string));
              }
              driveBits(io, Q4, state.q);
            },
          }),
      },
    ],
    reference: '74HC194 işlev tablosu: tut, sağa kaydır, sola kaydır, paralel yükle; eşzamansız silme',
  }),
  chip({
    modelId: '74x195',
    aliases: ['74195', '74hc195'],
    title: { tr: '74x195 4 bit paralel erişimli kaydırmalı kaydedici', en: '74x195 4-bit parallel-access shift register' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['~CLR', 'J', '~K', ...DATA4, 'SH/~LD', 'CLK'],
        outputs: [...Q4, '~QD'],
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 4) }),
            step(io, state) {
              const clear = io.get('~CLR');
              if (clear === L) state.q.fill(0);
              else if (clear !== H) state.q.fill(-1);
              else if (io.rose('CLK')) {
                const mode = io.get('SH/~LD');
                if (mode === L) for (let k = 0; k < 4; k++) state.q[k] = bitOf(io.get(DATA4[k] as string));
                else if (mode === H) {
                  // İlk kat J-K̄ flip-flop: J = K̄ = 1 kur, J = K̄ = 0 sil, J = 1 K̄ = 0 değiştir, J = 0 K̄ = 1 tut.
                  const j = bitOf(io.get('J'));
                  const kBar = bitOf(io.get('~K'));
                  const first = state.q[0] as Bit;
                  const next = j < 0 || kBar < 0 ? -1 : j === 1 && kBar === 1 ? 1 : j === 0 && kBar === 0 ? 0 : j === 1 ? invertBit(first) : first;
                  shiftIn(state.q, next);
                } else state.q.fill(-1);
              }
              driveBits(io, Q4, state.q);
              io.set('~QD', levelOf(invertBit(state.q[3] as Bit)));
            },
          }),
      },
    ],
    reference: '74HC195 işlev tablosu: eşzamanlı yükleme, J-K̄ seri girişli kaydırma, eşzamansız silme',
  }),
  chip({
    modelId: 'cd4094',
    aliases: ['4094', 'cd4094b', '74hc4094'],
    title: { tr: 'CD4094 8 katlı kaydır-ve-sakla yazmacı (üç durumlu)', en: 'CD4094 8-stage shift-and-store register (3-state)' },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    pinAliases: {
      STR: ['STROBE'],
      D: ['DATA'],
      CP: ['CLK'],
      QS1: ['QS'],
      QS2: ["Q'S"],
      ...Object.fromEntries(range(8, (k) => `QP${k}`).map((name, k) => [name, [`Q${k + 1}`]])),
    },
    sections: [
      {
        key: '',
        inputs: ['STR', 'D', 'CP', 'OE'],
        tristate: range(8, (k) => `QP${k}`),
        outputs: ['QS1', 'QS2'],
        behavior: (params) =>
          behave<{ shift: Bit[]; latch: Bit[]; late: Bit }>({
            init: () => ({ shift: initialBits(params, 8), latch: initialBits(params, 8), late: initialValue(params, 1) }),
            step(io, state) {
              if (io.rose('CP')) shiftIn(state.shift, bitOf(io.get('D')));
              if (io.fell('CP')) state.late = state.shift[7] as Bit;
              const strobe = io.get('STR');
              if (strobe === H) for (let k = 0; k < 8; k++) state.latch[k] = state.shift[k] as Bit;
              else if (strobe !== L) state.latch.fill(-1);
              const enable = io.get('OE');
              for (let k = 0; k < 8; k++) io.set(`QP${k}`, enable === H ? levelOf(state.latch[k] as Bit) : enable === L ? Z : X);
              io.set('QS1', levelOf(state.shift[7] as Bit));
              io.set('QS2', levelOf(state.late));
            },
          }),
      },
    ],
    reference: 'CD4094B işlev tablosu: yükselen kenarda kaydırma, STROBE yüksekken saklama, OE ile üç durum, QS ve düşen kenarda Q′S',
  }),
  chip({
    modelId: '74x594',
    aliases: ['74594', '74hc594'],
    title: { tr: '74x594 8 bit kaydırmalı kaydedici (çıkış yazmaçlı)', en: '74x594 8-bit shift register with output register' },
    sequential: true,
    pinAliases: { QHs: ["QH'"] },
    sections: [
      {
        key: '',
        inputs: ['~SRCLR', 'SRCLK', 'RCLK', '~RCLR', 'SER'],
        outputs: [...Q8, 'QHs'],
        behavior: (params) =>
          behave<{ shift: Bit[]; latch: Bit[] }>({
            init: () => ({ shift: initialBits(params, 8), latch: initialBits(params, 8) }),
            step(io, state) {
              // Çıkış yazmacı, kaydırmadan ÖNCEKİ içeriği alır (iki saat birlikte yükselirse bir saat geriden gelir).
              const storageClear = io.get('~RCLR');
              if (storageClear === L) state.latch.fill(0);
              else if (storageClear !== H) state.latch.fill(-1);
              else if (io.rose('RCLK')) for (let k = 0; k < 8; k++) state.latch[k] = state.shift[k] as Bit;
              const shiftClear = io.get('~SRCLR');
              if (shiftClear === L) state.shift.fill(0);
              else if (shiftClear !== H) state.shift.fill(-1);
              else if (io.rose('SRCLK')) shiftIn(state.shift, bitOf(io.get('SER')));
              driveBits(io, Q8, state.latch);
              io.set('QHs', levelOf(state.shift[7] as Bit));
            },
          }),
      },
    ],
    reference: '74HC594 işlev tablosu: seri kaydırma, çıkış yazmacına aktarma, iki ayrı eşzamansız silme',
  }),
  chip({
    modelId: '74x597',
    aliases: ['74597', '74hc597'],
    title: { tr: '74x597 8 bit kaydırmalı kaydedici (giriş tutuculu)', en: '74x597 8-bit shift register with input latches' },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: [...DATA8, 'RCLK', '~SRLOAD', 'SRCLK', '~SRCLR', 'SER'],
        outputs: ['QH'],
        behavior: (params) =>
          behave<{ store: Bit[]; shift: Bit[] }>({
            init: () => ({ store: initialBits(params, 8), shift: initialBits(params, 8) }),
            step(io, state) {
              if (io.rose('RCLK')) for (let k = 0; k < 8; k++) state.store[k] = bitOf(io.get(DATA8[k] as string));
              const clear = io.get('~SRCLR');
              const load = io.get('~SRLOAD');
              if (clear === X || load === X || (clear === L && load === L)) state.shift.fill(-1);
              else if (clear === L) state.shift.fill(0);
              else if (load === L) for (let k = 0; k < 8; k++) state.shift[k] = state.store[k] as Bit;
              else if (io.rose('SRCLK')) shiftIn(state.shift, bitOf(io.get('SER')));
              io.set('QH', levelOf(state.shift[7] as Bit));
            },
          }),
      },
    ],
    limitations: ['~SRCLR ve ~SRLOAD birlikte alçakken kaydırma yazmacının içeriği belirsiz (X) sayılır.'],
    reference: '74HC597 işlev tablosu: RCLK ile giriş tutucuya alma, ~SRLOAD ile kaydırma yazmacına aktarma, seri kaydırma, silme',
  }),
  chip({
    modelId: 'cd4015',
    aliases: ['4015', 'cd4015b'],
    title: { tr: 'CD4015 çift 4 katlı kaydırmalı kaydedici', en: 'CD4015 dual 4-stage shift register' },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    sections: ['A', 'B'].map((u) => {
      const outputs = units(4).map((k) => `Q${k}${u}`);
      return {
        key: u,
        inputs: [`CLK${u}`, `D${u}`, `RST${u}`],
        outputs,
        behavior: (params: ParamReader) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 4) }),
            step(io, state) {
              const reset = io.get(`RST${u}`);
              if (reset === H) state.q.fill(0);
              else if (reset !== L) state.q.fill(-1);
              else if (io.rose(`CLK${u}`)) shiftIn(state.q, bitOf(io.get(`D${u}`)));
              driveBits(io, outputs, state.q);
            },
          }),
      };
    }),
    reference: 'CD4015B işlev tablosu: yükselen kenarda kaydırma, eşzamansız sıfırlama, iki bağımsız yarı',
  }),
  chip({
    modelId: 'cd4021',
    aliases: ['4021', 'cd4021b'],
    title: { tr: 'CD4021 8 katlı paralel giriş / seri çıkış kaydırmalı kaydedici', en: 'CD4021 8-stage parallel-in serial-out shift register' },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    sections: [
      {
        key: '',
        inputs: [...units(8).map((k) => `P${k}`), 'P/~S', 'CLK', 'SER'],
        outputs: ['Q6', 'Q7', 'Q8'],
        behavior: (params) =>
          behave<{ q: Bit[] }>({
            init: () => ({ q: initialBits(params, 8) }),
            step(io, state) {
              const parallel = io.get('P/~S');
              if (parallel === H) for (let k = 0; k < 8; k++) state.q[k] = bitOf(io.get(`P${k + 1}`));
              else if (parallel !== L) state.q.fill(-1);
              else if (io.rose('CLK')) shiftIn(state.q, bitOf(io.get('SER')));
              for (const stage of [6, 7, 8]) io.set(`Q${stage}`, levelOf(state.q[stage - 1] as Bit));
            },
          }),
      },
    ],
    reference: 'CD4021B işlev tablosu: eşzamansız paralel yükleme (P/S̄ yüksek), yükselen kenarda seri kaydırma, Q6–Q8',
  }),
];

/* ------------------------------------------------------------------ */
/* Kod çözücüler, çoklayıcılar, kodlayıcılar, aritmetik                 */
/* ------------------------------------------------------------------ */

/** Bir seçilen çıkışı etkin yapar. `enable`: H etkin, L pasif, X belirsiz. */
function decode(io: LogicIo, outputs: readonly string[], address: number, enable: LogicValue, activeLow: boolean): void {
  const active = activeLow ? L : H;
  const idle = activeLow ? H : L;
  for (let k = 0; k < outputs.length; k++) {
    const level = enable === L ? idle : enable === X || address < 0 ? X : k === address ? active : idle;
    io.set(outputs[k] as string, level);
  }
}

/** Etkinleştirme terimlerinin VE'si: her terim [bacak, etkin seviye]. */
function allActive(io: LogicIo, terms: readonly (readonly [string, LogicValue])[]): LogicValue {
  let unknown = false;
  for (const [pin, active] of terms) {
    const level = io.get(pin);
    if (level === X) unknown = true;
    else if (level !== active) return L;
  }
  return unknown ? X : H;
}

/** Yedi parçalı çıkışları sürer: `pattern` < 0 ise X. */
function driveSegments(io: LogicIo, names: readonly string[], pattern: number, activeLow: boolean): void {
  for (let k = 0; k < 7; k++) {
    const on = pattern < 0 ? X : ((pattern >> k) & 1) === 1 ? H : L;
    io.set(names[k] as string, on === X ? X : (on === H) !== activeLow ? H : L);
  }
}

/** 7447: 10–14 özel işaretler, 15 boş. */
const DIGITS_7447 = [...DIGITS_PLAIN, seg('deg'), seg('cdg'), seg('bfg'), seg('adfg'), seg('defg'), 0];
const SEGMENTS_LOW = SEGMENTS.map((name) => `~${name}`);

const DECODER_MODELS: ComponentSimulationModel[] = [
  chip({
    modelId: '74x138',
    aliases: ['74138', '74hc138', '74hct138', '74ls138'],
    title: { tr: '74x138 3\'ten 8\'e kod çözücü / seçici', en: '74x138 3-to-8 line decoder / demultiplexer' },
    // TI SCLS107: adres → çıkış, 4,5 V'ta tipik 18 ns.
    defaults: { ...HC_DEFAULTS, propagationDelay: 18e-9 },
    sections: [
      {
        key: '',
        inputs: ['A', 'B', 'C', '~G2A', '~G2B', 'G1'],
        outputs: range(8, (k) => `~Y${k}`),
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const enable = allActive(io, [['G1', H], ['~G2A', L], ['~G2B', L]]);
              decode(io, range(8, (k) => `~Y${k}`), io.num(['A', 'B', 'C']), enable, true);
            },
          }),
      },
    ],
    reference: '74HC138 doğruluk tablosu: sekiz adres ve üç etkinleştirme girişinin tüm birleşimleri',
  }),
  chip({
    modelId: '74x139',
    aliases: ['74139', '74hc139', '74hct139', '74ls139'],
    title: { tr: '74x139 çift 2\'den 4\'e kod çözücü', en: '74x139 dual 2-to-4 line decoder' },
    sections: units(2).map((u) => ({
      key: u,
      inputs: [`~${u}G`, `${u}A`, `${u}B`],
      outputs: range(4, (k) => `~${u}Y${k}`),
      behavior: () =>
        behave<null>({
          init: () => null,
          step(io) {
            decode(io, range(4, (k) => `~${u}Y${k}`), io.num([`${u}A`, `${u}B`]), allActive(io, [[`~${u}G`, L]]), true);
          },
        }),
    })),
    reference: '74HC139 doğruluk tablosu (iki bağımsız yarı)',
  }),
  chip({
    modelId: '74x154',
    aliases: ['74154', '74hc154'],
    title: { tr: '74x154 4\'ten 16\'ya kod çözücü / seçici', en: '74x154 4-to-16 line decoder / demultiplexer' },
    sections: [
      {
        key: '',
        inputs: ['A', 'B', 'C', 'D', '~G1', '~G2'],
        outputs: range(16, (k) => `~Y${k}`),
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              decode(io, range(16, (k) => `~Y${k}`), io.num(['A', 'B', 'C', 'D']), allActive(io, [['~G1', L], ['~G2', L]]), true);
            },
          }),
      },
    ],
    reference: '74HC154 doğruluk tablosu: on altı adres, iki etkinleştirme girişi',
  }),
  chip({
    modelId: 'cd4028',
    aliases: ['4028', 'cd4028b'],
    title: { tr: 'CD4028 BCD\'den onluya kod çözücü', en: 'CD4028 BCD-to-decimal decoder' },
    defaults: CD4000_DEFAULTS,
    sections: [
      {
        key: '',
        inputs: ['A', 'B', 'C', 'D'],
        outputs: range(10, (k) => `Q${k}`),
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              // 10–15 girişlerinde tüm çıkışlar alçaktır.
              decode(io, range(10, (k) => `Q${k}`), io.num(['A', 'B', 'C', 'D']), H, false);
            },
          }),
      },
    ],
    reference: 'CD4028B doğruluk tablosu: 0–9 seçimi, 10–15 için tüm çıkışlar alçak',
  }),
  chip({
    modelId: 'cd4514',
    aliases: ['4514', 'cd4514b'],
    title: { tr: 'CD4514 4 bit tutuculu 4\'ten 16\'ya kod çözücü (etkin-yüksek)', en: 'CD4514 4-bit latch / 4-to-16 line decoder (active-high)' },
    defaults: CD4000_DEFAULTS,
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['STROBE', 'D1', 'D2', 'D3', 'D4', 'INH'],
        outputs: range(16, (k) => `S${k}`),
        behavior: (params) =>
          behave<{ address: number }>({
            init: () => ({ address: initialValue(params, 4) }),
            step(io, state) {
              const strobe = io.get('STROBE');
              if (strobe === H) state.address = io.num(['D1', 'D2', 'D3', 'D4']);
              else if (strobe !== L) state.address = -1;
              const inhibit = io.get('INH');
              decode(io, range(16, (k) => `S${k}`), state.address, inhibit === L ? H : inhibit === H ? L : X, false);
            },
          }),
      },
    ],
    reference: 'CD4514B işlev tablosu: STROBE yüksekken saydam tutucu, INHIBIT yüksekken tüm çıkışlar alçak',
  }),
  chip({
    modelId: 'cd4511',
    aliases: ['4511', 'cd4511b', '74hc4511'],
    title: { tr: 'CD4511 BCD\'den yedi parçalıya tutucu / kod çözücü / sürücü', en: 'CD4511 BCD to 7-segment latch / decoder / driver' },
    // TI SCHS072: veri → çıkış 5 V'ta tipik 660 ns; yüksek seviyeyi emetör izleyici sürer (V_OH tipik: boşta 4,55 V, 10 mA'de 4,10 V, 25 mA'de 3,55 V).
    defaults: { ...CD4000_DEFAULTS, propagationDelay: 660e-9, outputResistanceHigh: 40, outputDropHigh: 0.45 },
    sequential: true,
    sections: [
      {
        key: '',
        inputs: ['A', 'B', 'C', 'D', '~LT', '~BL', 'LE'],
        outputs: SEGMENTS,
        behavior: (params) =>
          behave<{ value: number }>({
            init: () => ({ value: initialValue(params, 4) === 15 ? 8 : initialValue(params, 4) }),
            step(io, state) {
              const latch = io.get('LE');
              if (latch === L) state.value = io.num(['A', 'B', 'C', 'D']);
              else if (latch !== H) state.value = -1;
              const lamp = io.get('~LT');
              const blank = io.get('~BL');
              // Öncelik: lamba sınaması (tümü yanar), sonra karartma, sonra kod çözme; 9'dan büyük kodlar boştur.
              let pattern: number;
              if (lamp === L) pattern = 0x7f;
              else if (lamp !== H) pattern = -1;
              else if (blank === L) pattern = 0;
              else if (blank !== H || state.value < 0) pattern = -1;
              else pattern = state.value > 9 ? 0 : (DIGITS_PLAIN[state.value] as number);
              driveSegments(io, SEGMENTS, pattern, false);
            },
            describe: (state) => ({ value: state.value }),
          }),
      },
    ],
    limitations: ['Çıkışlar ortak katotlu gösterge için etkin-yüksektir; çıkış akım sınırı modellenmez (seri direnç gerekir).'],
    reference: 'CD4511B doğruluk tablosu: 0–9 kodları (6 ve 9 kuyruksuz), 10–15 boş, lamba sınaması, karartma, tutucu',
  }),
  chip({
    modelId: '74x47',
    aliases: ['7447', '74ls47', '74ls247'],
    title: { tr: '74x47 BCD\'den yedi parçalıya kod çözücü / sürücü (açık toplayıcı)', en: '74x47 BCD to 7-segment decoder / driver (open collector)' },
    sections: [
      {
        key: '',
        inputs: ['A', 'B', 'C', 'D', '~LT', '~RBI', '~BI/RBO'],
        openDrain: SEGMENTS_LOW,
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const value = io.num(['A', 'B', 'C', 'D']);
              const blank = io.get('~BI/RBO');
              const lamp = io.get('~LT');
              const ripple = io.get('~RBI');
              let pattern: number;
              if (blank === L) pattern = 0;
              else if (blank !== H || lamp === X) pattern = -1;
              else if (lamp === L) pattern = 0x7f;
              else if (value < 0) pattern = -1;
              else if (value === 0 && ripple !== H) pattern = ripple === L ? 0 : -1;
              else pattern = DIGITS_7447[value] as number;
              driveSegments(io, SEGMENTS_LOW, pattern, true);
            },
          }),
      },
    ],
    limitations: [
      'Çıkışlar etkin-düşük açık toplayıcıdır (ortak anotlu gösterge için). ~BI/RBO bacağı yalnızca karartma GİRİŞİ olarak ' +
        'modellenir; sıfır karartma zincirinin çıkışı (RBO) üretilmez.',
    ],
    reference: '74LS47 doğruluk tablosu: 0–15 kodları, lamba sınaması, karartma girişi, sıfır karartma (~RBI)',
  }),
];

/** Veri seçici: n girişten biri. `strobe`: etkin-düşük etkinleştirme; üç durumlu türde çıkış bırakılır. */
function selector(spec: { modelId: string; aliases: string[]; title: { tr: string; en: string }; tristate: boolean }): ComponentSimulationModel {
  const strobe = spec.tristate ? '~OE' : '~G';
  const data = range(8, (k) => `D${k}`);
  return chip({
    modelId: spec.modelId,
    aliases: spec.aliases,
    title: spec.title,
    sections: [
      {
        key: '',
        inputs: [...data, 'A', 'B', 'C', strobe],
        ...(spec.tristate ? { tristate: ['Y', '~W'] } : { outputs: ['Y', '~W'] }),
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const enable = io.get(strobe);
              const address = io.num(['A', 'B', 'C']);
              const selected: LogicValue = address < 0 ? X : io.get(data[address] as string);
              if (enable === H) {
                io.set('Y', spec.tristate ? Z : L);
                io.set('~W', spec.tristate ? Z : H);
              } else {
                const value = enable === L ? selected : X;
                io.set('Y', value);
                io.set('~W', value === H ? L : value === L ? H : X);
              }
            },
          }),
      },
    ],
    reference: `${spec.modelId} doğruluk tablosu: sekiz veri girişinin seçimi, tümleyen çıkış, etkinleştirme`,
  });
}

function dualSelector(spec: { modelId: string; aliases: string[]; title: { tr: string; en: string }; tristate: boolean }): ComponentSimulationModel {
  return chip({
    modelId: spec.modelId,
    aliases: spec.aliases,
    title: spec.title,
    sections: units(2).map((u) => {
      const strobe = spec.tristate ? `~${u}OE` : `~${u}G`;
      const data = range(4, (k) => `${u}C${k}`);
      const output = `${u}Y`;
      return {
        key: u,
        inputs: [strobe, 'A', 'B', ...data],
        ...(spec.tristate ? { tristate: [output] } : { outputs: [output] }),
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const enable = io.get(strobe);
              const address = io.num(['A', 'B']);
              const selected: LogicValue = address < 0 ? X : io.get(data[address] as string);
              io.set(output, enable === H ? (spec.tristate ? Z : L) : enable === L ? selected : X);
            },
          }),
      };
    }),
    reference: `${spec.modelId} doğruluk tablosu: ortak seçme girişli iki 4 girişli seçici`,
  });
}

function quadSelector(spec: { modelId: string; aliases: string[]; title: { tr: string; en: string }; tristate: boolean; inverting: boolean }): ComponentSimulationModel {
  const strobe = spec.tristate ? '~OE' : '~G';
  const outputs = units(4).map((u) => (spec.inverting ? `~${u}Y` : `${u}Y`));
  return chip({
    modelId: spec.modelId,
    aliases: spec.aliases,
    title: spec.title,
    sections: [
      {
        key: '',
        inputs: ['S', strobe, ...units(4).flatMap((u) => [`${u}A`, `${u}B`])],
        ...(spec.tristate ? { tristate: outputs } : { outputs }),
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const enable = io.get(strobe);
              const select = io.get('S');
              for (let k = 0; k < 4; k++) {
                const selected: LogicValue = select === L ? io.get(`${k + 1}A`) : select === H ? io.get(`${k + 1}B`) : X;
                // Etkin değilken: üç durumlu türde yüksek empedans, diğerinde seçilen veri alçak sayılır.
                const value: LogicValue = enable === H ? L : enable === L ? selected : X;
                const level: LogicValue = spec.inverting ? (value === H ? L : value === L ? H : X) : value;
                io.set(outputs[k] as string, enable === H && spec.tristate ? Z : level);
              }
            },
          }),
      },
    ],
    reference: `${spec.modelId} doğruluk tablosu: S ile A/B seçimi, etkinleştirme${spec.inverting ? ', tümleyen çıkış' : ''}`,
  });
}

const SELECTOR_MODELS: ComponentSimulationModel[] = [
  selector({ modelId: '74x151', aliases: ['74151', '74hc151', '74ls151'], title: { tr: '74x151 8 girişli veri seçici / çoklayıcı', en: '74x151 8-input data selector / multiplexer' }, tristate: false }),
  selector({ modelId: '74x251', aliases: ['74251', '74hc251'], title: { tr: '74x251 8 girişli çoklayıcı (üç durumlu)', en: '74x251 8-input multiplexer (3-state)' }, tristate: true }),
  dualSelector({ modelId: '74x153', aliases: ['74153', '74hc153', '74ls153'], title: { tr: '74x153 çift 4 girişli veri seçici / çoklayıcı', en: '74x153 dual 4-input data selector / multiplexer' }, tristate: false }),
  dualSelector({ modelId: '74x253', aliases: ['74253', '74hc253'], title: { tr: '74x253 çift 4 girişli çoklayıcı (üç durumlu)', en: '74x253 dual 4-input multiplexer (3-state)' }, tristate: true }),
  quadSelector({ modelId: '74x157', aliases: ['74157', '74hc157', '74ls157'], title: { tr: '74x157 dörtlü 2 girişli veri seçici', en: '74x157 quad 2-input data selector' }, tristate: false, inverting: false }),
  quadSelector({ modelId: '74x158', aliases: ['74158', '74hc158'], title: { tr: '74x158 dörtlü 2 girişli veri seçici (tümleyen çıkışlı)', en: '74x158 quad 2-input data selector (inverting)' }, tristate: false, inverting: true }),
  quadSelector({ modelId: '74x257', aliases: ['74257', '74hc257'], title: { tr: '74x257 dörtlü 2 girişli çoklayıcı (üç durumlu)', en: '74x257 quad 2-input multiplexer (3-state)' }, tristate: true, inverting: false }),
];

/** Öncelik taraması: en yüksek numaralı etkin (alçak) giriş. -1: hiçbiri, -2: belirsiz. */
function highestActive(io: LogicIo, inputs: readonly string[]): number {
  for (let k = inputs.length - 1; k >= 0; k--) {
    const level = io.get(inputs[k] as string);
    if (level === L) return k;
    if (level !== H) return -2;
  }
  return -1;
}

const ENCODER_MODELS: ComponentSimulationModel[] = [
  chip({
    modelId: '74x147',
    aliases: ['74147', '74hc147'],
    title: { tr: '74x147 10\'dan 4\'e öncelikli kodlayıcı', en: '74x147 10-to-4 line priority encoder' },
    sections: [
      {
        key: '',
        inputs: range(9, (k) => `~I${k + 1}`),
        outputs: ['~A', '~B', '~C', '~D'],
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const found = highestActive(io, range(9, (k) => `~I${k + 1}`));
              // Çıkış etkin-düşük BCD: hiçbir giriş etkin değilken 0 (tüm çıkışlar yüksek).
              io.setNum(['~A', '~B', '~C', '~D'], found === -2 ? -1 : 15 - (found + 1));
            },
          }),
      },
    ],
    reference: '74HC147 doğruluk tablosu: dokuz girişin önceliği, etkin-düşük BCD çıkış',
  }),
  chip({
    modelId: '74x148',
    aliases: ['74148', '74hc148'],
    title: { tr: '74x148 8\'den 3\'e öncelikli kodlayıcı', en: '74x148 8-to-3 line priority encoder' },
    sections: [
      {
        key: '',
        inputs: [...range(8, (k) => `~I${k}`), '~EI'],
        outputs: ['~A0', '~A1', '~A2', '~GS', '~EO'],
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const enable = io.get('~EI');
              const found = highestActive(io, range(8, (k) => `~I${k}`));
              if (enable === H) {
                io.setNum(['~A0', '~A1', '~A2'], 7);
                io.set('~GS', H);
                io.set('~EO', H);
              } else if (enable !== L || found === -2) {
                io.setNum(['~A0', '~A1', '~A2'], -1);
                io.set('~GS', X);
                io.set('~EO', X);
              } else {
                io.setNum(['~A0', '~A1', '~A2'], found < 0 ? 7 : 7 - found);
                io.set('~GS', found < 0);
                io.set('~EO', found >= 0);
              }
            },
          }),
      },
    ],
    reference: '74HC148 doğruluk tablosu: sekiz girişin önceliği, ~GS ve ~EO basamaklama çıkışları',
  }),
];

const ARITHMETIC_MODELS: ComponentSimulationModel[] = [
  chip({
    modelId: '74x283',
    aliases: ['74283', '74hc283', '74ls283'],
    title: { tr: '74x283 4 bit ikili tam toplayıcı', en: '74x283 4-bit binary full adder' },
    sections: [
      {
        key: '',
        inputs: [...units(4).flatMap((u) => [`A${u}`, `B${u}`]), 'C0'],
        outputs: ['S1', 'S2', 'S3', 'S4', 'C4'],
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const a = io.num(units(4).map((u) => `A${u}`));
              const b = io.num(units(4).map((u) => `B${u}`));
              const carry = io.num(['C0']);
              io.setNum(['S1', 'S2', 'S3', 'S4', 'C4'], a < 0 || b < 0 || carry < 0 ? -1 : a + b + carry);
            },
          }),
      },
    ],
    reference: '74HC283: Σ = A + B + C0 (tüm 512 giriş birleşimi)',
  }),
  chip({
    modelId: '74x85',
    aliases: ['7485', '74hc85', '74ls85'],
    title: { tr: '74x85 4 bit büyüklük karşılaştırıcı', en: '74x85 4-bit magnitude comparator' },
    pinAliases: { 'IA>B': ['AGTB_IN'], 'IA=B': ['AEQB_IN'], 'IA<B': ['ALTB_IN'], 'A>B': ['AGTB'], 'A=B': ['AEQB'], 'A<B': ['ALTB'] },
    sections: [
      {
        key: '',
        inputs: [...range(4, (k) => `A${k}`), ...range(4, (k) => `B${k}`), 'IA>B', 'IA=B', 'IA<B'],
        outputs: ['A>B', 'A=B', 'A<B'],
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const a = io.num(range(4, (k) => `A${k}`));
              const b = io.num(range(4, (k) => `B${k}`));
              let greater: LogicValue = X;
              let equal: LogicValue = X;
              let less: LogicValue = X;
              if (a >= 0 && b >= 0) {
                if (a !== b) {
                  greater = a > b ? H : L;
                  equal = L;
                  less = a < b ? H : L;
                } else {
                  // Eşitlikte basamaklama girişleri belirler (veri sayfası tablosu).
                  const g = io.get('IA>B');
                  const e = io.get('IA=B');
                  const l = io.get('IA<B');
                  if (e === H) {
                    greater = L;
                    equal = H;
                    less = L;
                  } else if (e === L && g !== X && l !== X) {
                    equal = L;
                    greater = l === L ? H : L;
                    less = g === L ? H : L;
                  }
                }
              }
              io.set('A>B', greater);
              io.set('A=B', equal);
              io.set('A<B', less);
            },
          }),
      },
    ],
    reference: '74HC85 doğruluk tablosu: büyüklük karşılaştırma ve eşitlikte basamaklama girişleri',
  }),
  chip({
    modelId: '74x688',
    aliases: ['74688', '74hc688'],
    title: { tr: '74x688 8 bit eşitlik karşılaştırıcı', en: '74x688 8-bit identity comparator' },
    sections: [
      {
        key: '',
        inputs: ['~G', ...range(8, (k) => `P${k}`), ...range(8, (k) => `Q${k}`)],
        outputs: ['~PEQQ'],
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const enable = io.get('~G');
              const p = io.num(range(8, (k) => `P${k}`));
              const q = io.num(range(8, (k) => `Q${k}`));
              io.set('~PEQQ', enable === H ? H : enable !== L || p < 0 || q < 0 ? X : p === q ? L : H);
            },
          }),
      },
    ],
    reference: '74HC688 doğruluk tablosu: P = Q ve ~G alçakken çıkış alçak',
  }),
];

/* ------------------------------------------------------------------ */
/* Tamponlar ve hat sürücüleri                                          */
/* ------------------------------------------------------------------ */

interface BufferBank {
  key: string;
  /** Etkinleştirme terimleri: hepsi etkinken çıkışlar sürülür. */
  enables: readonly (readonly [string, LogicValue])[];
  pairs: readonly (readonly [string, string])[];
  inverting?: boolean;
}

function bufferSection(bank: BufferBank): SectionSpec {
  return {
    key: bank.key,
    inputs: [...bank.enables.map(([pin]) => pin), ...bank.pairs.map(([input]) => input)],
    tristate: bank.pairs.map(([, output]) => output),
    behavior: () =>
      behave<null>({
        init: () => null,
        step(io) {
          const enable = allActive(io, bank.enables);
          for (const [input, output] of bank.pairs) {
            const level = io.get(input);
            const value: LogicValue = bank.inverting ? (level === H ? L : level === L ? H : X) : level;
            io.set(output, enable === H ? value : enable === L ? Z : X);
          }
        },
      }),
  };
}

function bufferChip(modelId: string, aliases: string[], title: { tr: string; en: string }, banks: BufferBank[]): ComponentSimulationModel {
  return chip({
    modelId,
    aliases,
    title,
    sections: banks.map(bufferSection),
    reference: `${modelId} doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans`,
  });
}

const BUFFER_MODELS: ComponentSimulationModel[] = [
  bufferChip('74x125', ['74125', '74hc125', '74hct125', '74ls125'], { tr: '74x125 dörtlü üç durumlu tampon (etkin-düşük)', en: '74x125 quad 3-state buffer (active-low enable)' },
    units(4).map((u) => ({ key: u, enables: [[`~${u}OE`, L]], pairs: [[`${u}A`, `${u}Y`]] }))),
  bufferChip('74x126', ['74126', '74hc126', '74ls126'], { tr: '74x126 dörtlü üç durumlu tampon (etkin-yüksek)', en: '74x126 quad 3-state buffer (active-high enable)' },
    units(4).map((u) => ({ key: u, enables: [[`${u}OE`, H]], pairs: [[`${u}A`, `${u}Y`]] }))),
  bufferChip('74x240', ['74240', '74hc240', '74ls240'], { tr: '74x240 sekizli evirici tampon / hat sürücü', en: '74x240 octal inverting buffer / line driver' },
    units(2).map((u) => ({ key: u, enables: [[`~${u}OE`, L]], pairs: units(4).map((k) => [`${u}A${k}`, `~${u}Y${k}`] as const), inverting: true }))),
  bufferChip('74x241', ['74241', '74hc241'], { tr: '74x241 sekizli tampon (tümleyen etkinleştirmeli)', en: '74x241 octal buffer (complementary enables)' }, [
    { key: '1', enables: [['~1OE', L]], pairs: units(4).map((k) => [`1A${k}`, `1Y${k}`] as const) },
    { key: '2', enables: [['2OE', H]], pairs: units(4).map((k) => [`2A${k}`, `2Y${k}`] as const) },
  ]),
  bufferChip('74x244', ['74244', '74hc244', '74hct244', '74ls244'], { tr: '74x244 sekizli tampon / hat sürücü', en: '74x244 octal buffer / line driver' },
    units(2).map((u) => ({ key: u, enables: [[`~${u}OE`, L]], pairs: units(4).map((k) => [`${u}A${k}`, `${u}Y${k}`] as const) }))),
  bufferChip('74x365', ['74365', '74hc365'], { tr: '74x365 altılı tampon (ortak etkinleştirme)', en: '74x365 hex buffer (common enables)' }, [
    { key: '', enables: [['~OE1', L], ['~OE2', L]], pairs: units(6).map((k) => [`A${k}`, `Y${k}`] as const) },
  ]),
  bufferChip('74x367', ['74367', '74hc367'], { tr: '74x367 altılı tampon (4 + 2 bit etkinleştirme)', en: '74x367 hex buffer (4-bit and 2-bit enables)' }, [
    { key: '1', enables: [['~1OE', L]], pairs: units(4).map((k) => [`1A${k}`, `1Y${k}`] as const) },
    { key: '2', enables: [['~2OE', L]], pairs: units(2).map((k) => [`2A${k}`, `2Y${k}`] as const) },
  ]),
  bufferChip('74x540', ['74540', '74hc540'], { tr: '74x540 sekizli evirici tampon (düz geçişli)', en: '74x540 octal inverting buffer (flow-through)' }, [
    { key: '', enables: [['~OE1', L], ['~OE2', L]], pairs: units(8).map((k) => [`A${k}`, `~Y${k}`] as const), inverting: true },
  ]),
  bufferChip('74x541', ['74541', '74hc541', '74hct541'], { tr: '74x541 sekizli tampon (düz geçişli)', en: '74x541 octal buffer (flow-through)' }, [
    { key: '', enables: [['~OE1', L], ['~OE2', L]], pairs: units(8).map((k) => [`A${k}`, `Y${k}`] as const) },
  ]),
  chip({
    modelId: '74x245',
    aliases: ['74245', '74hc245', '74hct245', '74ls245'],
    title: { tr: '74x245 sekizli çift yönlü veri yolu alıcı-vericisi', en: '74x245 octal bus transceiver' },
    sections: [
      {
        key: '',
        inputs: ['DIR', '~OE'],
        bidirectional: [...units(8).map((k) => `A${k}`), ...units(8).map((k) => `B${k}`)],
        behavior: () =>
          behave<null>({
            init: () => null,
            step(io) {
              const enable = io.get('~OE');
              const direction = io.get('DIR');
              for (let k = 1; k <= 8; k++) {
                // DIR yüksek: A → B; alçak: B → A. Sürülmeyen taraf bırakılır.
                const forward = enable === L && direction === H;
                const backward = enable === L && direction === L;
                const unknown = enable === X || (enable === L && direction === X);
                io.set(`B${k}`, forward ? io.get(`A${k}`) : unknown ? X : Z);
                io.set(`A${k}`, backward ? io.get(`B${k}`) : unknown ? X : Z);
              }
            },
          }),
      },
    ],
    reference: '74HC245 işlev tablosu: DIR ile yön seçimi, ~OE yüksekken iki taraf da yüksek empedans',
  }),
  ...(['cd4049', 'cd4050'] as const).map((modelId) =>
    chip({
      modelId,
      aliases: modelId === 'cd4049' ? ['4049', 'cd4049ub'] : ['4050', 'cd4050b'],
      title:
        modelId === 'cd4049'
          ? { tr: 'CD4049 altılı evirici tampon / seviye dönüştürücü', en: 'CD4049 hex inverting buffer / converter' }
          : { tr: 'CD4050 altılı tampon / seviye dönüştürücü', en: 'CD4050 hex non-inverting buffer / converter' },
      defaults: CD4000_DEFAULTS,
      sections: Array.from({ length: 6 }, (_, k) => {
        const input = 'ABCDEF'[k] as string;
        const output = 'GHIJKL'[k] as string;
        return {
          key: input,
          inputs: [input],
          outputs: [output],
          behavior: () =>
            behave<null>({
              init: () => null,
              step(io) {
                const level = io.get(input);
                io.set(output, modelId === 'cd4050' ? level : level === H ? L : level === L ? H : X);
              },
            }),
        };
      }),
      limitations: ['Girişlerin besleme geriliminin üstüne çıkabilmesi (seviye düşürme) modellenmez: eşikler besleme gerilimine göredir.'],
      reference: `${modelId.toUpperCase()} doğruluk tablosu: altı bağımsız ${modelId === 'cd4049' ? 'evirici' : 'tampon'} (A → G ... F → L)`,
    }),
  ),
];

export const LOGIC_FAMILY_MODELS: ComponentSimulationModel[] = [
  gateArrayModel,
  ...FLIP_FLOP_MODELS,
  ...LATCH_MODELS,
  ...COUNTER_MODELS,
  ...SHIFT_MODELS,
  ...DECODER_MODELS,
  ...SELECTOR_MODELS,
  ...ENCODER_MODELS,
  ...ARITHMETIC_MODELS,
  ...BUFFER_MODELS,
];
