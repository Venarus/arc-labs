/**
 * Yarı iletken bileşen modelleri: diyotlar, LED'ler, BJT ve MOSFET.
 *
 * ÖNEMLİ: Buradaki ön ayar (preset) parametreleri üretici SPICE modelleri
 * DEĞİLDİR. Veri sayfalarındaki tipik çalışma noktalarına uydurulmuş, eğitim
 * amaçlı yaklaşık değerlerdir ve belirli bir üreticinin parçasını temsil
 * ettiği iddia edilmez. Kesinlik gerektiğinde parametreler bileşen
 * kütüphanesinden veya kullanıcıdan verilmelidir.
 */

import { NOMINAL_TEMPERATURE_C, thermalVoltage } from '../../shared/constants.ts';
import { Bjt } from '../elements/bjt.ts';
import type { BjtParameters } from '../elements/bjt.ts';
import { Diode } from '../elements/diode.ts';
import type { DiodeParameters } from '../elements/diode.ts';
import { Mosfet } from '../elements/mosfet.ts';
import { Capacitor, Resistor } from '../elements/passive.ts';
import type {
  AnalogBuildContext,
  ComponentSimulationModel,
  ComponentStateContext,
  ParamReader,
  ParameterSpec,
} from '../types.ts';
import { ParameterError } from '../types.ts';
import { RATING_PARAMETERS, booleanParam, clamp, numberParam, pin, validated } from './helpers.ts';

const NONLINEAR_TESTS = 'tests/dc/nonlinear.test.ts';
const NGSPICE_TESTS = 'tests/spice/ngspice-reference.test.ts';
const TRANSIENT_TESTS = 'tests/transient/transient.test.ts';
const SEMICONDUCTOR_TESTS = 'tests/dc/nonlinear.test.ts';

const PRESET_NOTE =
  'Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; ' +
  'üretici doğrulamalı model değildir.';

/* ------------------------------------------------------------------ */
/* Diyotlar                                                             */
/* ------------------------------------------------------------------ */

interface DiodePreset extends Partial<DiodeParameters> {
  rs?: number;
}

/** Diyot ön ayarları (tipik değer uydurmaları, üretici modeli değildir). */
export const DIODE_PRESETS: Record<string, DiodePreset> = {
  generic: { is: 1e-14, n: 1 },
  '1n4148': { is: 3.5e-9, n: 1.85, rs: 0.6, cjo: 4e-12, vj: 0.6, m: 0.33, tt: 6e-9, bv: 100, ibv: 1e-4 },
  '1n914': { is: 3.5e-9, n: 1.85, rs: 0.6, cjo: 4e-12, vj: 0.6, m: 0.33, tt: 6e-9, bv: 100, ibv: 1e-4 },
  '1n4001': { is: 3.05e-8, n: 1.9, rs: 0.085, cjo: 2.8e-11, vj: 0.7, m: 0.33, tt: 3e-6, bv: 50, ibv: 5e-6 },
  '1n4004': { is: 3.05e-8, n: 1.9, rs: 0.085, cjo: 2.8e-11, vj: 0.7, m: 0.33, tt: 3e-6, bv: 400, ibv: 5e-6 },
  '1n4007': { is: 3.05e-8, n: 1.9, rs: 0.085, cjo: 2.8e-11, vj: 0.7, m: 0.33, tt: 3e-6, bv: 1000, ibv: 5e-6 },
  '1n5817': { is: 3.2e-6, n: 1.05, rs: 0.06, cjo: 2.5e-10, vj: 0.4, m: 0.45, tt: 1e-11, bv: 20, ibv: 1e-3 },
  '1n5819': { is: 1.48e-6, n: 1.05, rs: 0.09, cjo: 2.5e-10, vj: 0.4, m: 0.45, tt: 1e-11, bv: 40, ibv: 1e-3 },
};

const DIODE_PARAMETERS: ParameterSpec[] = [
  { name: 'preset', type: 'string', description: `Ön ayar adı (${Object.keys(DIODE_PRESETS).join(', ')}).` },
  numberParam('is', 'A', 'Doyma akımı.', { min: 0, exclusiveMin: true }),
  numberParam('n', '', 'Emisyon katsayısı.', { min: 0, exclusiveMin: true }),
  numberParam('rs', 'Ω', 'Seri direnç.', { min: 0 }),
  numberParam('cjo', 'F', 'Sıfır kutuplama eklem kapasitesi.', { min: 0 }),
  numberParam('vj', 'V', 'Eklem potansiyeli.', { min: 0, exclusiveMin: true }),
  numberParam('m', '', 'Derecelendirme katsayısı.', { min: 0, max: 0.95 }),
  numberParam('fc', '', 'İleri kutuplama kapasite katsayısı.', { min: 0, max: 0.95 }),
  numberParam('tt', 's', 'Geçiş süresi.', { min: 0 }),
  numberParam('bv', 'V', 'Ters kırılma gerilimi (verilmezse kırılma modellenmez).', { min: 0, exclusiveMin: true }),
  numberParam('ibv', 'A', 'Kırılma gerilimindeki akım.', { min: 0, exclusiveMin: true }),
  numberParam('nbv', '', 'Kırılma emisyon katsayısı.', { min: 0, exclusiveMin: true }),
  numberParam('eg', 'eV', 'Bant aralığı enerjisi.', { min: 0, exclusiveMin: true }),
  numberParam('xti', '', 'Doyma akımı sıcaklık üssü.'),
  numberParam('tnom', '°C', 'Parametrelerin tanımlandığı sıcaklık.', { default: NOMINAL_TEMPERATURE_C }),
  numberParam('maxReverseVoltage', 'V', 'Modellenen en büyük ters gerilim sınırı (verilmezse denetlenmez).', {
    min: 0,
    exclusiveMin: true,
  }),
  ...RATING_PARAMETERS,
];

const DIODE_KEYS = ['is', 'n', 'cjo', 'vj', 'm', 'fc', 'tt', 'bv', 'ibv', 'nbv', 'eg', 'xti'] as const;

function findPreset<T>(table: Record<string, T>, params: ParamReader, definitionId: string, fallback: string): T {
  if (params.has('preset')) {
    const name = params.str('preset').toLowerCase();
    const preset = table[name];
    if (preset === undefined) {
      throw new ParameterError('preset', name, `Bilinmeyen ön ayar "${name}". Geçerli: ${Object.keys(table).join(', ')}.`);
    }
    return preset;
  }
  return table[definitionId.toLowerCase()] ?? (table[fallback] as T);
}

/** Diyot parametrelerini çözümler: açık parametre > ön ayar > varsayılan. */
function resolveDiodeParameters(
  params: ParamReader,
  preset: DiodePreset,
): { parameters: Partial<DiodeParameters>; rs: number } {
  const parameters: Partial<DiodeParameters> = { tnomC: params.numOr('tnom', NOMINAL_TEMPERATURE_C) };
  for (const key of DIODE_KEYS) {
    if (params.has(key)) parameters[key] = params.num(key);
    else if (preset[key] !== undefined) parameters[key] = preset[key] as number;
  }
  if (parameters.nbv === undefined && parameters.n !== undefined) parameters.nbv = parameters.n;
  return { parameters, rs: params.has('rs') ? params.num('rs') : (preset.rs ?? 0) };
}

/** Diyot (isteğe bağlı seri dirençle) kurar. */
export function buildDiode(
  ctx: AnalogBuildContext,
  suffix: string | undefined,
  anodeNode: number,
  cathodeNode: number,
  parameters: Partial<DiodeParameters>,
  rs: number,
  pins: [string | null, string | null],
): void {
  const id = ctx.elementId(suffix);
  if (rs > 0) {
    const internal = ctx.internalNode(suffix === undefined ? 'rs' : `${suffix}.rs`);
    ctx.add(
      new Resistor(ctx.elementId(suffix === undefined ? 'rs' : `${suffix}.rs`), ctx.componentId, anodeNode, internal, rs, [
        pins[0],
        null,
      ]),
    );
    ctx.add(new Diode(id, ctx.componentId, internal, cathodeNode, parameters, [null, pins[1]]));
  } else {
    ctx.add(new Diode(id, ctx.componentId, anodeNode, cathodeNode, parameters, pins));
  }
}

function diodeRatingCheck(ctx: Parameters<NonNullable<ComponentSimulationModel['checkRatings']>>[0]): void {
  if (!ctx.params.has('maxReverseVoltage')) return;
  const reverse = (ctx.pinVoltages.cathode ?? 0) - (ctx.pinVoltages.anode ?? 0);
  const limit = ctx.params.num('maxReverseVoltage');
  if (reverse > limit) {
    ctx.diagnostics.add('ELEC_REVERSE_POLARITY', {
      componentIds: [ctx.componentId],
      params: {
        componentId: ctx.componentId,
        detail: `ters gerilim ${reverse.toFixed(3)} V, modellenen sınır ${limit} V`,
      },
      time: ctx.time,
    });
  }
}

function diodeState(ctx: ComponentStateContext) {
  const voltage = (ctx.pinVoltages.anode ?? 0) - (ctx.pinVoltages.cathode ?? 0);
  const current = ctx.pinCurrents.anode ?? 0;
  return {
    quantities: { forwardVoltage: voltage, forwardCurrent: current },
    state: { conducting: current > 1e-6, reverseBiased: voltage < 0 },
  };
}

function diodeModel(
  modelId: string,
  aliases: string[],
  name: { tr: string; en: string },
  defaultPreset: string,
  extraLimitations: string[] = [],
): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: name,
    category: 'semiconductor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'physically-parameterized',
    pins: [pin('anode', ['a', '1', '+']), pin('cathode', ['k', 'c', '2', '-'])],
    parameters: DIODE_PARAMETERS,
    limitations: [
      'Shockley denklemi + seri direnç + eklem/difüzyon yükü + üstel ters kırılma. Yüksek enjeksiyon, tünelleme ' +
        've yeniden birleşme akımları modellenmez.',
      'Sıcaklık yalnızca ısıl gerilim ve doyma akımı ölçeklemesiyle hesaba katılır; kendi kendine ısınma yoktur.',
      PRESET_NOTE,
      ...extraLimitations,
    ],
    validation: validated(
      'Shockley denkleminin kapalı biçimli (Lambert W) çözümü ve ngspice 45.2 karşılaştırması',
      NONLINEAR_TESTS,
      NGSPICE_TESTS,
      TRANSIENT_TESTS,
    ),
    buildAnalog(ctx: AnalogBuildContext): void {
      const preset = findPreset(DIODE_PRESETS, ctx.params, ctx.definitionId, defaultPreset);
      const { parameters, rs } = resolveDiodeParameters(ctx.params, preset);
      buildDiode(ctx, undefined, ctx.node('anode'), ctx.node('cathode'), parameters, rs, ['anode', 'cathode']);
    },
    describeState: diodeState,
    ratingsActive: (params) => params.has('maxReverseVoltage'),
  checkRatings: diodeRatingCheck,
  };
}

export const diodeModel_ = diodeModel('diode', ['diode-generic'], { tr: 'Diyot', en: 'Diode' }, 'generic');

export const rectifierDiodeModel = diodeModel(
  'diode-rectifier',
  ['1n4001', '1n4004', '1n4007', 'rectifier-diode'],
  { tr: 'Doğrultucu diyot', en: 'Rectifier diode' },
  '1n4007',
);

export const smallSignalDiodeModel = diodeModel(
  'diode-small-signal',
  ['1n4148', '1n914', 'signal-diode'],
  { tr: 'Küçük sinyal diyodu', en: 'Small-signal diode' },
  '1n4148',
);

export const schottkyDiodeModel = diodeModel(
  'diode-schottky',
  ['1n5817', '1n5819', 'schottky-diode', 'schottky'],
  { tr: 'Schottky diyot', en: 'Schottky diode' },
  '1n5819',
  ['Schottky ters sızıntı akımının gerilime ve sıcaklığa güçlü bağımlılığı modellenmez.'],
);

export const zenerDiodeModel: ComponentSimulationModel = {
  modelId: 'diode-zener',
  aliases: ['zener', 'zener-diode', 'bzx55', '1n4733', '1n4733a'],
  displayName: { tr: 'Zener diyot', en: 'Zener diode' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'physically-parameterized',
  pins: [pin('anode', ['a', '1', '+']), pin('cathode', ['k', 'c', '2', '-'])],
  parameters: [
    numberParam('zenerVoltage', 'V', 'Anma zener gerilimi (test akımında).', {
      default: 5.1,
      min: 0,
      exclusiveMin: true,
      aliases: ['vz', 'bv'],
    }),
    numberParam('testCurrent', 'A', 'Zener geriliminin tanımlandığı test akımı.', {
      default: 5e-3,
      min: 0,
      exclusiveMin: true,
      aliases: ['izt', 'ibv'],
    }),
    numberParam('dynamicImpedance', 'Ω', 'Test akımındaki dinamik empedans (verilmezse ideal üstel diz).', {
      min: 0,
      exclusiveMin: true,
      aliases: ['zzt'],
    }),
    numberParam('is', 'A', 'İleri yön doyma akımı.', { default: 1e-14, min: 0, exclusiveMin: true }),
    numberParam('n', '', 'İleri yön emisyon katsayısı.', { default: 1, min: 0, exclusiveMin: true }),
    numberParam('rs', 'Ω', 'Seri direnç.', { default: 0, min: 0 }),
    numberParam('cjo', 'F', 'Eklem kapasitesi.', { default: 0, min: 0 }),
    numberParam('tnom', '°C', 'Parametrelerin tanımlandığı sıcaklık.', { default: NOMINAL_TEMPERATURE_C }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Kırılma bölgesi tek üstel terimle modellenir: I = −Izt·exp(−(V + Vz)/(Nbv·Vt)). Dinamik empedans verilirse ' +
      'Nbv = Zzt·Izt/Vt alınır; yalnızca test akımı çevresinde geçerlidir.',
    'Zener geriliminin sıcaklık katsayısı ve gürültüsü modellenmez.',
    PRESET_NOTE,
  ],
  validation: validated(
    'Test akımında V = −Vz koşulu, dinamik empedans eğimi ve ngspice karşılaştırması',
    NONLINEAR_TESTS,
    NGSPICE_TESTS,
  ),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const tnom = params.numOr('tnom', NOMINAL_TEMPERATURE_C);
    const vt = thermalVoltage(tnom);
    const izt = params.num('testCurrent');
    const nbv = params.has('dynamicImpedance') ? (params.num('dynamicImpedance') * izt) / vt : 1;
    const parameters: Partial<DiodeParameters> = {
      is: params.num('is'),
      n: params.num('n'),
      cjo: params.numOr('cjo', 0),
      bv: params.num('zenerVoltage'),
      ibv: izt,
      nbv,
      tnomC: tnom,
    };
    buildDiode(ctx, undefined, ctx.node('anode'), ctx.node('cathode'), parameters, params.numOr('rs', 0), [
      'anode',
      'cathode',
    ]);
  },
  describeState(ctx) {
    const base = diodeState(ctx);
    const reverse = -((ctx.pinVoltages.anode ?? 0) - (ctx.pinVoltages.cathode ?? 0));
    return {
      quantities: { ...base.quantities, reverseVoltage: reverse },
      state: { ...base.state, regulating: reverse > 0.9 * ctx.params.num('zenerVoltage') },
    };
  },
};

/* ------------------------------------------------------------------ */
/* LED                                                                   */
/* ------------------------------------------------------------------ */

interface LedColor {
  forwardVoltage: number;
  n: number;
  rs: number;
}

/** Renk başına tipik 20 mA çalışma noktası (eğitim amaçlı nominal değerler). */
export const LED_COLORS: Record<string, LedColor> = {
  red: { forwardVoltage: 2.0, n: 2.0, rs: 8 },
  orange: { forwardVoltage: 2.05, n: 2.0, rs: 8 },
  yellow: { forwardVoltage: 2.1, n: 2.0, rs: 8 },
  green: { forwardVoltage: 2.2, n: 2.0, rs: 10 },
  blue: { forwardVoltage: 3.2, n: 2.5, rs: 12 },
  white: { forwardVoltage: 3.2, n: 2.5, rs: 12 },
  infrared: { forwardVoltage: 1.25, n: 1.8, rs: 2 },
  uv: { forwardVoltage: 3.4, n: 2.5, rs: 15 },
};

const LED_PARAMETERS: ParameterSpec[] = [
  {
    name: 'color',
    type: 'enum',
    values: Object.keys(LED_COLORS),
    description: 'LED rengi (tipik ileri gerilimi belirler). Verilmezse tanım kimliğinden (ör. led-green) çıkarılır, o da yoksa kırmızı.',
  },
  numberParam('forwardVoltage', 'V', 'Anma akımındaki ileri gerilim (verilmezse renge göre tipik değer).', {
    min: 0,
    exclusiveMin: true,
    aliases: ['vf'],
  }),
  numberParam('forwardCurrent', 'A', 'Anma (test) akımı; normalize parlaklığın referansıdır.', {
    default: 0.02,
    min: 0,
    exclusiveMin: true,
    aliases: ['if', 'nominalCurrent'],
  }),
  numberParam('n', '', 'Emisyon katsayısı (verilmezse renge göre).', { min: 0, exclusiveMin: true }),
  numberParam('rs', 'Ω', 'Seri direnç (verilmezse renge göre).', { min: 0 }),
  numberParam('maxReverseVoltage', 'V', 'Modellenen en büyük ters gerilim sınırı (verilmezse denetlenmez).', {
    min: 0,
    exclusiveMin: true,
  }),
  ...RATING_PARAMETERS,
];

/** LED eklem parametreleri: anma noktasından (Vf, If) doyma akımı türetilir. */
export function ledJunction(
  forwardVoltage: number,
  forwardCurrent: number,
  n: number,
  rs: number,
): { parameters: Partial<DiodeParameters>; rs: number } {
  const vt = thermalVoltage(NOMINAL_TEMPERATURE_C);
  const junctionVoltage = forwardVoltage - forwardCurrent * rs;
  if (!(junctionVoltage > 0)) {
    throw new ParameterError('rs', rs, 'Seri direnç üzerindeki düşüm ileri gerilimi aşıyor; rs veya Vf değerini düzeltin.');
  }
  const is = forwardCurrent / Math.expm1(junctionVoltage / (n * vt));
  if (!(is > 0) || !Number.isFinite(is)) {
    throw new ParameterError('forwardVoltage', forwardVoltage, 'Bu Vf/If/n birleşimi için doyma akımı hesaplanamıyor.');
  }
  return { parameters: { is, n, tnomC: NOMINAL_TEMPERATURE_C }, rs };
}

/** LED rengi: açık parametre > tanım kimliği soneki (led-green) > kırmızı. */
export function ledColorOf(params: ParamReader, definitionId: string): string {
  if (params.has('color')) return params.str('color');
  const suffix = definitionId.toLowerCase().replace(/^led-/, '');
  return LED_COLORS[suffix] !== undefined ? suffix : 'red';
}

function ledParametersFrom(params: ParamReader, color: string): { parameters: Partial<DiodeParameters>; rs: number } {
  const base = LED_COLORS[color] ?? (LED_COLORS.red as LedColor);
  return ledJunction(
    params.has('forwardVoltage') ? params.num('forwardVoltage') : base.forwardVoltage,
    params.numOr('forwardCurrent', 0.02),
    params.has('n') ? params.num('n') : base.n,
    params.has('rs') ? params.num('rs') : base.rs,
  );
}

/**
 * Normalize parlaklık türetimi: parlaklık = clamp(I_F / I_anma, 0, 1).
 * Varsayım: ışık akısı ileri akımla doğrusal değişir (verim düşüşü ve
 * sıcaklık etkisi yok). Fiziksel doğruluk iddiası taşımaz.
 */
export function ledIntensity(current: number, nominalCurrent: number): number {
  return clamp(current / nominalCurrent, 0, 1);
}

const LED_LIMITATIONS = [
  'LED, anma noktasından (Vf, If) türetilen doyma akımlı Shockley diyodu + seri dirençle modellenir.',
  'Normalize parlaklık = clamp(I_F / I_anma, 0, 1): ışık akısının akımla doğrusal değiştiği varsayılır; ' +
    'renk kayması, verim düşüşü ve ısıl etkiler modellenmez.',
  'Renk tablosundaki ileri gerilimler tipik nominal değerlerdir; belirli bir parçayı temsil etmez.',
  'Ters kırılma modellenmez; ters gerilim sınırı yalnızca "maxReverseVoltage" verilirse denetlenir.',
];

export const ledModel: ComponentSimulationModel = {
  modelId: 'led',
  aliases: ['led-5mm', 'led-3mm', 'led-red', 'led-green', 'led-blue', 'led-yellow', 'led-white'],
  displayName: { tr: 'LED', en: 'LED' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('anode', ['a', '1', '+']), pin('cathode', ['k', 'c', '2', '-'])],
  parameters: LED_PARAMETERS,
  limitations: LED_LIMITATIONS,
  validation: validated(
    'Anma noktasında V = Vf koşulu ve seri dirençli devrenin Lambert W analitik çözümü',
    NONLINEAR_TESTS,
    SEMICONDUCTOR_TESTS,
  ),
  buildAnalog(ctx: AnalogBuildContext): void {
    const { parameters, rs } = ledParametersFrom(ctx.params, ledColorOf(ctx.params, ctx.definitionId));
    buildDiode(ctx, undefined, ctx.node('anode'), ctx.node('cathode'), parameters, rs, ['anode', 'cathode']);
  },
  describeState(ctx) {
    const current = ctx.pinCurrents.anode ?? 0;
    const voltage = (ctx.pinVoltages.anode ?? 0) - (ctx.pinVoltages.cathode ?? 0);
    const intensity = ledIntensity(current, ctx.params.numOr('forwardCurrent', 0.02));
    return {
      quantities: { forwardVoltage: voltage, forwardCurrent: current },
      state: { lit: intensity > 0.005, color: ledColorOf(ctx.params, ctx.definitionId) },
      visual: { ledIntensity: intensity },
    };
  },
  ratingsActive: (params) => params.has('maxReverseVoltage'),
  checkRatings: diodeRatingCheck,
};

export const rgbLedModel: ComponentSimulationModel = {
  modelId: 'rgb-led',
  aliases: ['led-rgb', 'rgb-led-common-cathode', 'rgb-led-common-anode'],
  displayName: { tr: 'RGB LED', en: 'RGB LED' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('red', ['r', '1']), pin('common', ['com', '2', 'c']), pin('green', ['g', '3']), pin('blue', ['b', '4'])],
  // Akım sınırı kanal başınadır; ortak uç üç kanalın toplamını taşır.
  currentRatingPins: ['red', 'green', 'blue'],
  parameters: [
    {
      name: 'commonType',
      type: 'enum',
      values: ['cathode', 'anode'],
      description: 'Ortak uç türü. Verilmezse tanım kimliğinden çıkarılır (…common-anode), o da yoksa ortak katot.',
    },
    numberParam('forwardCurrent', 'A', 'Kanal başına anma akımı; normalize parlaklığın referansıdır.', {
      default: 0.02,
      min: 0,
      exclusiveMin: true,
    }),
    numberParam('redForwardVoltage', 'V', 'Kırmızı kanal ileri gerilimi.', { default: 2.0, min: 0, exclusiveMin: true }),
    numberParam('greenForwardVoltage', 'V', 'Yeşil kanal ileri gerilimi (InGaN).', {
      default: 3.1,
      min: 0,
      exclusiveMin: true,
    }),
    numberParam('blueForwardVoltage', 'V', 'Mavi kanal ileri gerilimi.', { default: 3.2, min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    ...LED_LIMITATIONS,
    'Renk çıktısı kanal başına normalize akımdır (r, g, b); insan gözü duyarlılığı ve renk karışımı fiziği modellenmez.',
  ],
  validation: validated('Kanal başına anma noktası ve ortak anot/katot bağlantı testleri', SEMICONDUCTOR_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const commonAnode = params.has('commonType')
      ? params.str('commonType') === 'anode'
      : ctx.definitionId.toLowerCase().includes('common-anode');
    const nominal = params.numOr('forwardCurrent', 0.02);
    const channels: [string, number, number, number][] = [
      ['red', params.num('redForwardVoltage'), 2.0, 8],
      ['green', params.num('greenForwardVoltage'), 2.5, 12],
      ['blue', params.num('blueForwardVoltage'), 2.5, 12],
    ];
    const common = ctx.node('common');
    for (const [channel, vf, n, rs] of channels) {
      const { parameters } = ledJunction(vf, nominal, n, rs);
      const channelNode = ctx.node(channel);
      if (commonAnode) buildDiode(ctx, channel, common, channelNode, parameters, rs, ['common', channel]);
      else buildDiode(ctx, channel, channelNode, common, parameters, rs, [channel, 'common']);
    }
  },
  describeState(ctx) {
    const nominal = ctx.params.numOr('forwardCurrent', 0.02);
    // Kanal akımının büyüklüğü: ortak katotta bacağa giren, ortak anotta bacaktan çıkan akım.
    const level = (channel: string): number => ledIntensity(Math.abs(ctx.pinCurrents[channel] ?? 0), nominal);
    const r = level('red');
    const g = level('green');
    const b = level('blue');
    return {
      quantities: {
        redCurrent: Math.abs(ctx.pinCurrents.red ?? 0),
        greenCurrent: Math.abs(ctx.pinCurrents.green ?? 0),
        blueCurrent: Math.abs(ctx.pinCurrents.blue ?? 0),
      },
      state: { lit: r + g + b > 0.015 },
      visual: { rgb: { r, g, b }, ledIntensity: Math.max(r, g, b) },
    };
  },
};

/* ------------------------------------------------------------------ */
/* BJT                                                                   */
/* ------------------------------------------------------------------ */

interface BjtPreset extends Partial<BjtParameters> {
  rb?: number;
  rc?: number;
  re?: number;
}

/** BJT ön ayarları (tipik değer uydurmaları, üretici modeli değildir). */
export const NPN_PRESETS: Record<string, BjtPreset> = {
  generic: { is: 1e-14, bf: 100, br: 1 },
  '2n2222': { is: 1e-14, bf: 200, br: 4, vaf: 80, ikf: 0.3, rc: 1, cje: 2.5e-11, cjc: 8e-12, tf: 5.3e-10, tr: 5e-8 },
  '2n3904': { is: 7e-15, bf: 250, br: 3, vaf: 100, ikf: 0.07, rc: 1, cje: 4.5e-12, cjc: 3.5e-12, tf: 5e-10, tr: 5e-8 },
  bc547: { is: 1.4e-14, bf: 290, br: 5, vaf: 60, ikf: 0.1, rc: 1, cje: 1.1e-11, cjc: 6e-12, tf: 5e-10, tr: 5e-8 },
  bc337: { is: 4e-14, bf: 250, br: 5, vaf: 80, ikf: 0.5, rc: 0.5, cje: 4e-11, cjc: 1.2e-11, tf: 8e-10, tr: 8e-8 },
  bd139: { is: 1e-13, bf: 120, br: 5, vaf: 100, ikf: 1.5, rc: 0.3, cje: 1e-10, cjc: 5e-11, tf: 1e-9, tr: 1e-7 },
};

export const PNP_PRESETS: Record<string, BjtPreset> = {
  generic: { is: 1e-14, bf: 100, br: 1 },
  '2n3906': { is: 1.4e-14, bf: 200, br: 4, vaf: 60, ikf: 0.08, rc: 1, cje: 8e-12, cjc: 5e-12, tf: 6e-10, tr: 5e-8 },
  '2n2907': { is: 1.2e-14, bf: 200, br: 4, vaf: 80, ikf: 0.3, rc: 1, cje: 2.5e-11, cjc: 1e-11, tf: 6e-10, tr: 5e-8 },
  bc557: { is: 2e-14, bf: 290, br: 5, vaf: 50, ikf: 0.1, rc: 1, cje: 1.2e-11, cjc: 8e-12, tf: 6e-10, tr: 5e-8 },
  bc327: { is: 5e-14, bf: 250, br: 5, vaf: 60, ikf: 0.5, rc: 0.5, cje: 4.5e-11, cjc: 1.5e-11, tf: 9e-10, tr: 8e-8 },
};

const BJT_KEYS = [
  'is',
  'bf',
  'br',
  'nf',
  'nr',
  'vaf',
  'var',
  'ikf',
  'ikr',
  'ise',
  'ne',
  'isc',
  'nc',
  'cje',
  'vje',
  'mje',
  'cjc',
  'vjc',
  'mjc',
  'fc',
  'tf',
  'tr',
  'eg',
  'xti',
] as const;

const BJT_PARAMETERS: ParameterSpec[] = [
  { name: 'preset', type: 'string', description: 'Ön ayar adı.' },
  numberParam('is', 'A', 'Taşıma doyma akımı.', { min: 0, exclusiveMin: true }),
  numberParam('bf', '', 'İleri akım kazancı (β).', { min: 0, exclusiveMin: true, aliases: ['beta', 'hfe'] }),
  numberParam('br', '', 'Ters akım kazancı.', { min: 0, exclusiveMin: true }),
  numberParam('nf', '', 'İleri emisyon katsayısı.', { min: 0, exclusiveMin: true }),
  numberParam('nr', '', 'Ters emisyon katsayısı.', { min: 0, exclusiveMin: true }),
  numberParam('vaf', 'V', 'İleri Early gerilimi.', { min: 0, exclusiveMin: true, aliases: ['va'] }),
  numberParam('var', 'V', 'Ters Early gerilimi.', { min: 0, exclusiveMin: true }),
  numberParam('ikf', 'A', 'İleri yüksek enjeksiyon diz akımı.', { min: 0, exclusiveMin: true }),
  numberParam('ikr', 'A', 'Ters yüksek enjeksiyon diz akımı.', { min: 0, exclusiveMin: true }),
  numberParam('ise', 'A', 'B–E sızıntı doyma akımı.', { min: 0 }),
  numberParam('ne', '', 'B–E sızıntı emisyon katsayısı.', { min: 0, exclusiveMin: true }),
  numberParam('isc', 'A', 'B–C sızıntı doyma akımı.', { min: 0 }),
  numberParam('nc', '', 'B–C sızıntı emisyon katsayısı.', { min: 0, exclusiveMin: true }),
  numberParam('rb', 'Ω', 'Taban direnci.', { min: 0 }),
  numberParam('rc', 'Ω', 'Toplayıcı direnci.', { min: 0 }),
  numberParam('re', 'Ω', 'Yayıcı direnci.', { min: 0 }),
  numberParam('cje', 'F', 'B–E eklem kapasitesi.', { min: 0 }),
  numberParam('vje', 'V', 'B–E eklem potansiyeli.', { min: 0, exclusiveMin: true }),
  numberParam('mje', '', 'B–E derecelendirme katsayısı.', { min: 0, max: 0.95 }),
  numberParam('cjc', 'F', 'B–C eklem kapasitesi.', { min: 0 }),
  numberParam('vjc', 'V', 'B–C eklem potansiyeli.', { min: 0, exclusiveMin: true }),
  numberParam('mjc', '', 'B–C derecelendirme katsayısı.', { min: 0, max: 0.95 }),
  numberParam('fc', '', 'İleri kutuplama kapasite katsayısı.', { min: 0, max: 0.95 }),
  numberParam('tf', 's', 'İleri geçiş süresi.', { min: 0 }),
  numberParam('tr', 's', 'Ters geçiş süresi.', { min: 0 }),
  numberParam('eg', 'eV', 'Bant aralığı enerjisi.', { min: 0, exclusiveMin: true }),
  numberParam('xti', '', 'Doyma akımı sıcaklık üssü.'),
  numberParam('tnom', '°C', 'Parametrelerin tanımlandığı sıcaklık.', { default: NOMINAL_TEMPERATURE_C }),
  ...RATING_PARAMETERS,
];

function bjtModel(
  modelId: string,
  aliases: string[],
  name: { tr: string; en: string },
  polarity: 1 | -1,
  presets: Record<string, BjtPreset>,
): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: name,
    category: 'semiconductor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'physically-parameterized',
    pins: [pin('collector', ['c', '1']), pin('base', ['b', '2']), pin('emitter', ['e', '3'])],
    parameters: BJT_PARAMETERS,
    limitations: [
      'Gummel–Poon taşıma modeli alt kümesi: Early etkisi, yüksek enjeksiyon, sızıntı akımları, eklem ve difüzyon ' +
        'yükleri. Yarı-doyma, fazlalık faz, altlık eklemi, kırılma (BVceo) ve kendi kendine ısınma modellenmez.',
      'Bacak sırası (C, B, E) modelin kendi adlandırmasıdır; fiziksel kılıf bacak sırası bileşen tanımından gelir.',
      PRESET_NOTE,
    ],
    validation: validated(
      'Ebers–Moll analitik çözümleri (aktif bölge, doyma) ve ngspice 45.2 karşılaştırması',
      NONLINEAR_TESTS,
      NGSPICE_TESTS,
      SEMICONDUCTOR_TESTS,
    ),
    buildAnalog(ctx: AnalogBuildContext): void {
      const preset = findPreset(presets, ctx.params, ctx.definitionId, 'generic');
      const params = ctx.params;
      const parameters: Partial<BjtParameters> = { tnomC: params.numOr('tnom', NOMINAL_TEMPERATURE_C) };
      for (const key of BJT_KEYS) {
        if (params.has(key)) parameters[key] = params.num(key);
        else if (preset[key] !== undefined) parameters[key] = preset[key] as number;
      }
      const rb = params.has('rb') ? params.num('rb') : (preset.rb ?? 0);
      const rc = params.has('rc') ? params.num('rc') : (preset.rc ?? 0);
      const re = params.has('re') ? params.num('re') : (preset.re ?? 0);
      let collector = ctx.node('collector');
      let base = ctx.node('base');
      let emitter = ctx.node('emitter');
      const pins: (string | null)[] = ['collector', 'base', 'emitter'];
      if (rc > 0) {
        const internal = ctx.internalNode('c');
        ctx.add(new Resistor(ctx.elementId('rc'), ctx.componentId, collector, internal, rc, ['collector', null]));
        collector = internal;
        pins[0] = null;
      }
      if (rb > 0) {
        const internal = ctx.internalNode('b');
        ctx.add(new Resistor(ctx.elementId('rb'), ctx.componentId, base, internal, rb, ['base', null]));
        base = internal;
        pins[1] = null;
      }
      if (re > 0) {
        const internal = ctx.internalNode('e');
        ctx.add(new Resistor(ctx.elementId('re'), ctx.componentId, emitter, internal, re, ['emitter', null]));
        emitter = internal;
        pins[2] = null;
      }
      ctx.add(new Bjt(ctx.elementId(), ctx.componentId, collector, base, emitter, polarity, parameters, pins));
    },
    describeState(ctx) {
      const vbe = polarity * ((ctx.pinVoltages.base ?? 0) - (ctx.pinVoltages.emitter ?? 0));
      const vbc = polarity * ((ctx.pinVoltages.base ?? 0) - (ctx.pinVoltages.collector ?? 0));
      const ic = polarity * (ctx.pinCurrents.collector ?? 0);
      const ib = polarity * (ctx.pinCurrents.base ?? 0);
      // Bölge sınıflandırması: eklem ileri kutuplama eşiği olarak 0.5 V (silisyum için tipik) kullanılır.
      const forwardBe = vbe > 0.5;
      const forwardBc = vbc > 0.4;
      let region = 'cutoff';
      if (forwardBe && forwardBc) region = 'saturation';
      else if (forwardBe) region = 'active';
      else if (forwardBc) region = 'reverse-active';
      return {
        quantities: {
          vbe: (ctx.pinVoltages.base ?? 0) - (ctx.pinVoltages.emitter ?? 0),
          vce: (ctx.pinVoltages.collector ?? 0) - (ctx.pinVoltages.emitter ?? 0),
          ic: ctx.pinCurrents.collector ?? 0,
          ib: ctx.pinCurrents.base ?? 0,
          ie: ctx.pinCurrents.emitter ?? 0,
          beta: Math.abs(ib) > 1e-15 ? ic / ib : 0,
        },
        state: { region, conducting: ic > 1e-6 },
      };
    },
  };
}

export const npnModel = bjtModel(
  'bjt-npn',
  ['npn', 'transistor-npn', '2n2222', '2n3904', 'bc547', 'bc337', 'bd139'],
  { tr: 'NPN transistör', en: 'NPN transistor' },
  1,
  NPN_PRESETS,
);

export const pnpModel = bjtModel(
  'bjt-pnp',
  ['pnp', 'transistor-pnp', '2n3906', '2n2907', 'bc557', 'bc327'],
  { tr: 'PNP transistör', en: 'PNP transistor' },
  -1,
  PNP_PRESETS,
);

/* ------------------------------------------------------------------ */
/* MOSFET                                                                */
/* ------------------------------------------------------------------ */

interface MosfetPreset {
  vto: number;
  kp: number;
  lambda?: number;
  rd?: number;
  rs?: number;
  cgs?: number;
  cgd?: number;
  cds?: number;
  bodyIs?: number;
  bodyN?: number;
}

/** MOSFET ön ayarları (Level 1 uydurmaları; üretici modeli değildir). `vto` büyüklük olarak pozitiftir. */
export const NMOS_PRESETS: Record<string, MosfetPreset> = {
  generic: { vto: 2, kp: 0.1, lambda: 0.01 },
  '2n7000': { vto: 2.1, kp: 0.12, lambda: 0.01, rd: 0.2, cgs: 1.6e-11, cgd: 4e-12, cds: 7e-12, bodyIs: 1e-13 },
  bs170: { vto: 2.1, kp: 0.12, lambda: 0.01, rd: 0.2, cgs: 2e-11, cgd: 4e-12, cds: 1.3e-11, bodyIs: 1e-13 },
  irlz44n: { vto: 1.6, kp: 60, lambda: 0.003, rd: 0.015, rs: 0.003, cgs: 1.55e-9, cgd: 1.5e-10, cds: 2.5e-10, bodyIs: 1e-11, bodyN: 1.1 },
  irf540n: { vto: 3, kp: 20, lambda: 0.003, rd: 0.035, rs: 0.002, cgs: 1.9e-9, cgd: 4e-11, cds: 2.1e-10, bodyIs: 1e-11, bodyN: 1.1 },
  irfz44n: { vto: 3, kp: 40, lambda: 0.003, rd: 0.0135, rs: 0.002, cgs: 1.4e-9, cgd: 8.8e-11, cds: 2.7e-10, bodyIs: 1e-11, bodyN: 1.1 },
};

export const PMOS_PRESETS: Record<string, MosfetPreset> = {
  generic: { vto: 2, kp: 0.05, lambda: 0.01 },
  bs250: { vto: 2.1, kp: 0.014, lambda: 0.01, rd: 1, cgs: 4.5e-11, cgd: 8e-12, cds: 1.7e-11, bodyIs: 1e-13 },
  irf9540n: { vto: 3, kp: 10, lambda: 0.003, rd: 0.09, rs: 0.003, cgs: 1.2e-9, cgd: 1.1e-10, cds: 3e-10, bodyIs: 1e-11, bodyN: 1.1 },
};

const MOSFET_PARAMETERS: ParameterSpec[] = [
  { name: 'preset', type: 'string', description: 'Ön ayar adı.' },
  numberParam('vto', 'V', 'Eşik gerilimi büyüklüğü (P kanalda da pozitif verilir).', { aliases: ['vth', 'threshold'] }),
  numberParam('kp', 'A/V²', 'İletkenlik parametresi (β = KP·W/L).', { min: 0, exclusiveMin: true, aliases: ['beta'] }),
  numberParam('wOverL', '', 'Kanal genişlik/uzunluk oranı.', { default: 1, min: 0, exclusiveMin: true }),
  numberParam('lambda', '1/V', 'Kanal boyu modülasyonu.', { min: 0 }),
  numberParam('rd', 'Ω', 'Savak seri direnci.', { min: 0 }),
  numberParam('rs', 'Ω', 'Kaynak seri direnci.', { min: 0 }),
  numberParam('cgs', 'F', 'Kapı–kaynak kapasitesi (sabit).', { min: 0 }),
  numberParam('cgd', 'F', 'Kapı–savak kapasitesi (sabit).', { min: 0 }),
  numberParam('cds', 'F', 'Savak–kaynak kapasitesi (sabit).', { min: 0 }),
  booleanParam('bodyDiode', 'Gövde diyodu modellensin mi.', true),
  numberParam('bodyIs', 'A', 'Gövde diyodu doyma akımı.', { min: 0, exclusiveMin: true }),
  numberParam('bodyN', '', 'Gövde diyodu emisyon katsayısı.', { min: 0, exclusiveMin: true }),
  ...RATING_PARAMETERS,
];

function mosfetModel(
  modelId: string,
  aliases: string[],
  name: { tr: string; en: string },
  polarity: 1 | -1,
  presets: Record<string, MosfetPreset>,
): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: name,
    category: 'semiconductor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'physically-parameterized',
    pins: [pin('drain', ['d', '2']), pin('gate', ['g', '1']), pin('source', ['s', '3'])],
    parameters: MOSFET_PARAMETERS,
    limitations: [
      'Shichman–Hodges (SPICE Level 1) modeli, gövde kaynağa bağlı. Eşik altı iletim, gövde etkisi, hareketlilik ' +
        'azalması, hız doyması ve sıcaklık bağımlılığı modellenmez.',
      'Kapı kapasiteleri sabit değerlidir (gerilime bağlı Miller kapasitesi yok); anahtarlama süreleri yaklaşık olur.',
      'Güç MOSFET ön ayarlarında RDS(on) büyük ölçüde sabit seri dirençle temsil edilir.',
      PRESET_NOTE,
    ],
    validation: validated(
      'Kesim/doğrusal/doyma bölgesi analitik çözümleri ve ngspice 45.2 (LEVEL=1) karşılaştırması',
      NONLINEAR_TESTS,
      NGSPICE_TESTS,
      SEMICONDUCTOR_TESTS,
    ),
    buildAnalog(ctx: AnalogBuildContext): void {
      const preset = findPreset(presets, ctx.params, ctx.definitionId, 'generic');
      const params = ctx.params;
      const pick = (key: keyof MosfetPreset, fallback: number): number =>
        params.has(key) ? params.num(key) : (preset[key] ?? fallback);
      const vto = pick('vto', 2);
      const kp = pick('kp', 0.1);
      const lambda = pick('lambda', 0);
      const rd = pick('rd', 0);
      const rs = pick('rs', 0);
      const externalDrain = ctx.node('drain');
      const gate = ctx.node('gate');
      const externalSource = ctx.node('source');
      let drain = externalDrain;
      let source = externalSource;
      const pins: (string | null)[] = ['drain', 'gate', 'source'];
      if (rd > 0) {
        drain = ctx.internalNode('d');
        ctx.add(new Resistor(ctx.elementId('rd'), ctx.componentId, externalDrain, drain, rd, ['drain', null]));
        pins[0] = null;
      }
      if (rs > 0) {
        source = ctx.internalNode('s');
        ctx.add(new Resistor(ctx.elementId('rs'), ctx.componentId, externalSource, source, rs, ['source', null]));
        pins[2] = null;
      }
      ctx.add(
        new Mosfet(
          ctx.elementId(),
          ctx.componentId,
          drain,
          gate,
          source,
          polarity,
          { vto, kp, wOverL: params.numOr('wOverL', 1), lambda },
          pins,
        ),
      );
      if (params.bool('bodyDiode')) {
        const body = { is: pick('bodyIs', 1e-14), n: pick('bodyN', 1) };
        // N kanal: anot = kaynak, katot = savak. P kanal: tersi.
        if (polarity === 1) {
          ctx.add(new Diode(ctx.elementId('body'), ctx.componentId, source, drain, body, [pins[2] ?? null, pins[0] ?? null]));
        } else {
          ctx.add(new Diode(ctx.elementId('body'), ctx.componentId, drain, source, body, [pins[0] ?? null, pins[2] ?? null]));
        }
      }
      const cgs = pick('cgs', 0);
      const cgd = pick('cgd', 0);
      const cds = pick('cds', 0);
      if (cgs > 0) {
        ctx.add(new Capacitor(ctx.elementId('cgs'), ctx.componentId, gate, source, cgs, null, ['gate', pins[2] ?? null]));
      }
      if (cgd > 0) {
        ctx.add(new Capacitor(ctx.elementId('cgd'), ctx.componentId, gate, drain, cgd, null, ['gate', pins[0] ?? null]));
      }
      if (cds > 0) {
        ctx.add(
          new Capacitor(ctx.elementId('cds'), ctx.componentId, drain, source, cds, null, [pins[0] ?? null, pins[2] ?? null]),
        );
      }
    },
    describeState(ctx) {
      const preset = (() => {
        try {
          return findPreset(presets, ctx.params, ctx.definitionId, 'generic');
        } catch {
          return presets.generic as MosfetPreset;
        }
      })();
      const vto = ctx.params.has('vto') ? ctx.params.num('vto') : preset.vto;
      const vgs = polarity * ((ctx.pinVoltages.gate ?? 0) - (ctx.pinVoltages.source ?? 0));
      const vds = polarity * ((ctx.pinVoltages.drain ?? 0) - (ctx.pinVoltages.source ?? 0));
      const overdrive = vgs - vto;
      let region = 'cutoff';
      if (overdrive > 0) region = Math.abs(vds) < overdrive ? 'linear' : 'saturation';
      const id = ctx.pinCurrents.drain ?? 0;
      return {
        quantities: {
          vgs: (ctx.pinVoltages.gate ?? 0) - (ctx.pinVoltages.source ?? 0),
          vds: (ctx.pinVoltages.drain ?? 0) - (ctx.pinVoltages.source ?? 0),
          id,
        },
        state: { region, conducting: Math.abs(id) > 1e-6 },
      };
    },
  };
}

export const nmosModel = mosfetModel(
  'mosfet-n',
  ['nmos', 'mosfet-n-channel', '2n7000', 'bs170', 'irlz44n', 'irf540n', 'irfz44n'],
  { tr: 'N kanal MOSFET', en: 'N-channel MOSFET' },
  1,
  NMOS_PRESETS,
);

export const pmosModel = mosfetModel(
  'mosfet-p',
  ['pmos', 'mosfet-p-channel', 'bs250', 'irf9540n'],
  { tr: 'P kanal MOSFET', en: 'P-channel MOSFET' },
  -1,
  PMOS_PRESETS,
);

export const SEMICONDUCTOR_MODELS: ComponentSimulationModel[] = [
  diodeModel_,
  rectifierDiodeModel,
  smallSignalDiodeModel,
  schottkyDiodeModel,
  zenerDiodeModel,
  ledModel,
  rgbLedModel,
  npnModel,
  pnpModel,
  nmosModel,
  pmosModel,
];
