/**
 * Analog tümdevre modelleri: işlemsel yükselteçler (genel, LM741, LM358, LM324),
 * karşılaştırıcı (LM393), ses yükselteci (LM386, deneysel) ve NE555 zamanlayıcı.
 *
 * Ön ayar değerleri veri sayfalarındaki TİPİK büyüklüklere dayanan davranışsal
 * yaklaşımlardır; üretici SPICE modeli değildir ve garanti edilen sınır
 * değerlerini temsil etmez.
 */

import { Timer555 } from '../elements/hybrid.ts';
import type { Timer555Parameters } from '../elements/hybrid.ts';
import { OpAmp } from '../elements/opamp.ts';
import type { OpAmpParameters } from '../elements/opamp.ts';
import { Resistor } from '../elements/passive.ts';
import { VoltageSource } from '../elements/sources.ts';
import { GROUND_NODE } from '../../solver/circuit.ts';
import type { AnalogBuildContext, ComponentSimulationModel, ModelPinSpec, ModelRating, ParameterSpec, RatingCheckContext } from '../types.ts';
import { numberParam, pin, validated } from './helpers.ts';

const IC_TESTS = 'tests/models/ics.test.ts';

const OPAMP_PARAMETERS: ParameterSpec[] = [
  numberParam('gain', 'V/V', 'DC açık çevrim kazancı.', { min: 0, exclusiveMin: true, aliases: ['a0', 'openLoopGain'] }),
  numberParam('gbw', 'Hz', 'Kazanç–bant genişliği çarpımı.', { min: 0, exclusiveMin: true }),
  numberParam('slewRate', 'V/s', 'Dönüş hızı (verilmezse ön ayar; genel modelde sınırsız).', { min: 0, exclusiveMin: true }),
  numberParam('outputResistance', 'Ω', 'Açık çevrim çıkış direnci.', { min: 0, exclusiveMin: true }),
  numberParam('outputHighDrop', 'V', 'Çıkışın artı raya en fazla yaklaşabildiği fark.', { min: 0 }),
  numberParam('outputLowDrop', 'V', 'Çıkışın eksi raya en fazla yaklaşabildiği fark.', { min: 0 }),
  numberParam('outputCurrentLimit', 'A', 'Çıkış akım sınırı (kaynak ve yutak).', { min: 0, exclusiveMin: true }),
  numberParam('inputOffsetVoltage', 'V', 'Giriş ofset gerilimi.', { default: 0, aliases: ['vos'] }),
  numberParam('inputResistance', 'Ω', 'Diferansiyel giriş direnci (verilmezse ideal).', { min: 0, exclusiveMin: true }),
  numberParam('inputBiasCurrent', 'A', 'Giriş kutuplama akımı (bacağın içine doğru pozitif).', { default: 0 }),
  numberParam('supplyCurrent', 'A', 'Yükselteç başına durgun besleme akımı.', { min: 0 }),
];

type Preset = Partial<OpAmpParameters>;

function amplifierParameters(ctx: AnalogBuildContext, preset: Preset): Partial<OpAmpParameters> {
  const params = ctx.params;
  const result: Partial<OpAmpParameters> = { ...preset };
  if (params.has('gain')) result.gain = params.num('gain');
  if (params.has('gbw')) result.gbw = params.num('gbw');
  if (params.has('slewRate')) result.slewRate = params.num('slewRate');
  if (params.has('outputResistance')) {
    result.outputResistance = params.num('outputResistance');
    result.saturationResistance = params.num('outputResistance');
  }
  if (params.has('outputHighDrop')) result.dropHigh = params.num('outputHighDrop');
  if (params.has('outputLowDrop')) result.dropLow = params.num('outputLowDrop');
  if (params.has('outputCurrentLimit')) {
    result.sourceLimit = params.num('outputCurrentLimit');
    result.sinkLimit = params.num('outputCurrentLimit');
  }
  if (params.has('inputResistance')) result.inputResistance = params.num('inputResistance');
  if (params.has('supplyCurrent')) result.quiescentCurrent = params.num('supplyCurrent');
  result.inputOffset = params.numOr('inputOffsetVoltage', preset.inputOffset ?? 0);
  result.inputBias = params.numOr('inputBiasCurrent', preset.inputBias ?? 0);
  return result;
}

/** Besleme bacağının düğümü; bağlı değilse devre toprağı (uyarı çağıran tarafından verilir). */
function supplyNodes(ctx: AnalogBuildContext, positivePin: string, negativePin: string): { positive: number; negative: number; connected: boolean } {
  const positiveConnected = ctx.isConnected(positivePin);
  const negativeConnected = ctx.isConnected(negativePin);
  if (!positiveConnected || !negativeConnected) {
    ctx.diagnostics.add('ELEC_SUPPLY_INVALID', {
      params: {
        componentId: ctx.componentId,
        detail: `besleme bacakları (${positivePin}, ${negativePin}) devreye bağlı değil; bileşen çalışmıyor`,
      },
      componentIds: [ctx.componentId],
      dedupeKey: `supply|${ctx.componentId}`,
    });
  }
  return {
    positive: positiveConnected ? ctx.node(positivePin) : GROUND_NODE,
    negative: negativeConnected ? ctx.node(negativePin) : GROUND_NODE,
    connected: positiveConnected && negativeConnected,
  };
}

function addAmplifier(
  ctx: AnalogBuildContext,
  suffix: string | undefined,
  pins: { inp: string; inn: string; out: string; positive: string | null; negative: string | null },
  rails: { positive: number; negative: number },
  parameters: Partial<OpAmpParameters>,
): void {
  const internal = ctx.internalNode(suffix === undefined ? 'int' : `${suffix}.int`);
  ctx.add(
    new OpAmp(
      ctx.elementId(suffix),
      ctx.componentId,
      [ctx.node(pins.inp), ctx.node(pins.inn), ctx.node(pins.out), rails.positive, rails.negative, internal],
      [pins.inp, pins.inn, pins.out, pins.positive, pins.negative],
      parameters,
    ),
  );
}

/** Besleme gerilimi sınır denetimi (yalnızca doğrulanmış / verilmiş sınırlar). */
function supplyCheck(positivePin: string, negativePin: string) {
  return (ctx: RatingCheckContext): void => {
    const supply = (ctx.pinVoltages[positivePin] ?? 0) - (ctx.pinVoltages[negativePin] ?? 0);
    const { maxSupplyVoltage, minSupplyVoltage } = ctx.ratings;
    if (maxSupplyVoltage !== undefined && supply > maxSupplyVoltage * (1 + 1e-9)) {
      ctx.diagnostics.add('ELEC_OVERVOLTAGE', {
        params: { componentId: ctx.componentId, value: `${Number(supply.toPrecision(4))} V (besleme)`, limit: `${maxSupplyVoltage} V` },
        componentIds: [ctx.componentId],
        time: ctx.time,
        dedupeKey: `supply-max|${ctx.componentId}`,
      });
    }
    if (supply < -0.3) {
      ctx.diagnostics.add('ELEC_REVERSE_POLARITY', {
        params: { componentId: ctx.componentId, detail: `besleme gerilimi ${Number(supply.toPrecision(4))} V` },
        componentIds: [ctx.componentId],
        time: ctx.time,
        dedupeKey: `reverse|${ctx.componentId}`,
      });
    } else if (minSupplyVoltage !== undefined && supply < minSupplyVoltage * (1 - 1e-9)) {
      ctx.diagnostics.add('ELEC_SUPPLY_INVALID', {
        params: {
          componentId: ctx.componentId,
          detail: `besleme gerilimi ${Number(supply.toPrecision(4))} V; önerilen en düşük değer ${minSupplyVoltage} V`,
        },
        componentIds: [ctx.componentId],
        time: ctx.time,
        dedupeKey: `supply|${ctx.componentId}`,
      });
    }
  };
}

const OPAMP_LIMITATIONS = [
  'Davranışsal makro model: tek baskın kutup (GBW), dönüş hızı sınırı, raylara yumuşak çıkış kıskacı, çıkış ' +
    'direnci ve akım sınırı. Besleme akımı çıkış akımıyla tutarlıdır (kaynak akımı V+, yutak akımı V− bacağından).',
  'Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, ikinci kutup / faz payı, CMRR/PSRR, gürültü, ' +
    'giriş kapasitesi, sıcaklık kayması. Giriş ofseti ve kutuplama akımı yalnızca parametre verilirse uygulanır.',
  'Tam simetrik iki kararlı devrelerde (ör. ofsetsiz Schmitt tetikleyici) DC çözümü kararsız orta noktayı bulabilir.',
];

function amplifierPins(count: number): ModelPinSpec[] {
  // Çoklu yükselteç kılıfları için bacak adları: out1, in1-, in1+ ...
  const pins: ModelPinSpec[] = [];
  for (let k = 1; k <= count; k++) {
    pins.push(pin(`out${k}`, [`${k}OUT`, `OUT${k}`]), pin(`in${k}-`, [`${k}IN-`, `IN${k}-`]), pin(`in${k}+`, [`${k}IN+`, `IN${k}+`]));
  }
  return pins;
}

function withNumbers(pins: ModelPinSpec[], numbers: Record<string, string>): ModelPinSpec[] {
  return pins.map((spec) => {
    const number = numbers[spec.id];
    return number === undefined ? spec : { ...spec, aliases: [...(spec.aliases ?? []), number] };
  });
}

function multiAmplifierModel(options: {
  modelId: string;
  aliases: string[];
  name: { tr: string; en: string };
  count: number;
  numbers: Record<string, string>;
  preset: Preset;
  ratings: ModelRating;
  note: string;
}): ComponentSimulationModel {
  const pins = withNumbers(
    [...amplifierPins(options.count), pin('v+', ['VCC', 'VCC+', 'V+'], 'power'), pin('v-', ['GND', 'VCC-', 'VEE', 'V-'], 'ground')],
    options.numbers,
  );
  return {
    modelId: options.modelId,
    aliases: options.aliases,
    displayName: options.name,
    category: 'analog-ic',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins,
    parameters: OPAMP_PARAMETERS,
    limitations: [...OPAMP_LIMITATIONS, options.note],
    validation: validated('Kapalı çevrim kazanç, bant genişliği, dönüş hızı ve doyma analitik çözümleri', IC_TESTS),
    ratings: options.ratings,
    buildAnalog(ctx: AnalogBuildContext): void {
      const rails = supplyNodes(ctx, 'v+', 'v-');
      const parameters = amplifierParameters(ctx, options.preset);
      for (let k = 1; k <= options.count; k++) {
        const used = ctx.isConnected(`out${k}`) || ctx.isConnected(`in${k}+`) || ctx.isConnected(`in${k}-`);
        if (!used) continue;
        addAmplifier(ctx, options.count === 1 ? undefined : `a${k}`, { inp: `in${k}+`, inn: `in${k}-`, out: `out${k}`, positive: 'v+', negative: 'v-' }, rails, parameters);
      }
    },
    describeState(ctx) {
      const supply = (ctx.pinVoltages['v+'] ?? 0) - (ctx.pinVoltages['v-'] ?? 0);
      const state: Record<string, string | number | boolean> = {};
      for (let k = 1; k <= options.count; k++) {
        const prefix = options.count === 1 ? '' : `a${k}.`;
        if (ctx.quantities[`${prefix}saturatedHigh`] === undefined) continue;
        const high = ctx.quantities[`${prefix}saturatedHigh`] === 1;
        const low = ctx.quantities[`${prefix}saturatedLow`] === 1;
        state[`${prefix}output`] = high ? 'saturated-high' : low ? 'saturated-low' : 'linear';
      }
      return { quantities: { supplyVoltage: supply }, state };
    },
    checkRatings: supplyCheck('v+', 'v-'),
  };
}

const LM358_PRESET: Preset = {
  gain: 1e5,
  gbw: 1e6,
  slewRate: 0.3e6,
  outputResistance: 100,
  dropHigh: 1.5,
  dropLow: 0.02,
  sourceLimit: 0.04,
  sinkLimit: 0.02,
};

export const lm358Model = multiAmplifierModel({
  modelId: 'lm358',
  aliases: ['lm358n', 'lm358p', 'lm2904'],
  name: { tr: 'LM358 çift işlemsel yükselteç', en: 'LM358 dual operational amplifier' },
  count: 2,
  numbers: { out1: '1', 'in1-': '2', 'in1+': '3', 'v-': '4', 'in2+': '5', 'in2-': '6', out2: '7', 'v+': '8' },
  preset: { ...LM358_PRESET, quiescentCurrent: 0.35e-3 },
  ratings: {
    maxSupplyVoltage: 32,
    minSupplyVoltage: 3,
    source: 'Texas Instruments LM358 veri sayfası (SLOS068): mutlak en yüksek besleme 32 V, önerilen 3–30 V',
  },
  note:
    'LM358 ön ayarı (tipik): A₀ = 100 dB, GBW ≈ 1 MHz, SR ≈ 0,3 V/µs, çıkış V− + 20 mV ile V+ − 1,5 V arasında, ' +
    'kaynak/yutak sınırı 40/20 mA. Tek beslemede çıkışın toprağa kadar inebilmesi modellenir.',
});

export const lm324Model = multiAmplifierModel({
  modelId: 'lm324',
  aliases: ['lm324n', 'lm2902'],
  name: { tr: 'LM324 dörtlü işlemsel yükselteç', en: 'LM324 quad operational amplifier' },
  count: 4,
  numbers: {
    out1: '1',
    'in1-': '2',
    'in1+': '3',
    'v+': '4',
    'in2+': '5',
    'in2-': '6',
    out2: '7',
    out3: '8',
    'in3-': '9',
    'in3+': '10',
    'v-': '11',
    'in4+': '12',
    'in4-': '13',
    out4: '14',
  },
  preset: { ...LM358_PRESET, quiescentCurrent: 0.175e-3 },
  ratings: {
    maxSupplyVoltage: 32,
    minSupplyVoltage: 3,
    source: 'Texas Instruments LM324 veri sayfası (SLOS066): mutlak en yüksek besleme 32 V, önerilen 3–30 V',
  },
  note: 'LM324 ön ayarı LM358 ile aynı yükselteç hücresini kullanır (dört yükselteç, ortak besleme).',
});

export const lm741Model: ComponentSimulationModel = (() => {
  const base = multiAmplifierModel({
    modelId: 'lm741',
    aliases: ['ua741', 'lm741cn', '741'],
    name: { tr: 'LM741 işlemsel yükselteç', en: 'LM741 operational amplifier' },
    count: 1,
    numbers: { 'in1-': '2', 'in1+': '3', 'v-': '4', out1: '6', 'v+': '7' },
    preset: {
      gain: 2e5,
      gbw: 1e6,
      slewRate: 0.5e6,
      outputResistance: 75,
      dropHigh: 1,
      dropLow: 1,
      sourceLimit: 0.025,
      sinkLimit: 0.025,
      quiescentCurrent: 1.7e-3,
    },
    ratings: {
      maxSupplyVoltage: 44,
      minSupplyVoltage: 20,
      source: 'Texas Instruments LM741 veri sayfası (SNOSC25): mutlak en yüksek besleme ±22 V (toplam 44 V), en düşük ±10 V',
    },
    note:
      'LM741 ön ayarı (tipik): A₀ = 200 V/mV, GBW ≈ 1 MHz, SR = 0,5 V/µs, çıkış salınımı her raydan ≈ 1 V içeride, ' +
      'kısa devre akımı ≈ 25 mA. Ofset sıfırlama bacakları (1, 5) modellenmez.',
  });
  return {
    ...base,
    pins: [
      ...base.pins.map((spec) =>
        spec.id === 'out1' ? { ...spec, aliases: [...(spec.aliases ?? []), 'out', 'output'] } : spec.id === 'in1-' ? { ...spec, aliases: [...(spec.aliases ?? []), 'in-', 'inverting'] } : spec.id === 'in1+' ? { ...spec, aliases: [...(spec.aliases ?? []), 'in+', 'non-inverting'] } : spec,
      ),
      { id: 'offset1', aliases: ['1', 'offset-null-1'], role: 'no-connect' },
      { id: 'offset2', aliases: ['5', 'offset-null-2'], role: 'no-connect' },
      { id: 'nc', aliases: ['8'], role: 'no-connect' },
    ],
  };
})();

export const opampModel: ComponentSimulationModel = {
  modelId: 'opamp',
  aliases: ['op-amp', 'opamp-generic', 'operational-amplifier'],
  displayName: { tr: 'İşlemsel yükselteç (genel)', en: 'Operational amplifier (generic)' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    pin('in+', ['inp', 'non-inverting', '+', '3']),
    pin('in-', ['inn', 'inverting', '-', '2']),
    pin('out', ['output', '6']),
    pin('v+', ['vcc', 'vcc+', '7'], 'power'),
    pin('v-', ['vee', 'vcc-', 'gnd', '4'], 'power'),
  ],
  parameters: [
    ...OPAMP_PARAMETERS,
    numberParam('supplyPositive', 'V', 'Besleme bacakları bağlı değilken kullanılan iç artı ray (devre toprağına göre).', { default: 15 }),
    numberParam('supplyNegative', 'V', 'Besleme bacakları bağlı değilken kullanılan iç eksi ray (devre toprağına göre).', { default: -15 }),
  ],
  limitations: [
    ...OPAMP_LIMITATIONS,
    'Genel model varsayılanları: A₀ = 10⁵, GBW = 1 MHz, dönüş hızı sınırsız, çıkış raydan raya. Besleme bacakları ' +
      'bağlanmazsa ideal iç raylar (varsayılan ±15 V) kullanılır; bu durumda besleme akımı devrede görünmez.',
  ],
  validation: validated('Evirmeyen / eviren yükselteç, gerilim izleyici, bütünleyici ve bant genişliği analitik çözümleri', IC_TESTS, 'tests/ac/ac.test.ts'),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    let rails: { positive: number; negative: number };
    let positivePin: string | null = 'v+';
    let negativePin: string | null = 'v-';
    if (ctx.isConnected('v+') && ctx.isConnected('v-')) {
      rails = { positive: ctx.node('v+'), negative: ctx.node('v-') };
    } else {
      const positive = ctx.internalNode('rail+');
      const negative = ctx.internalNode('rail-');
      ctx.add(new VoltageSource(ctx.elementId('rail+'), ctx.componentId, positive, GROUND_NODE, { waveform: { type: 'dc', value: params.num('supplyPositive') } }));
      ctx.add(new VoltageSource(ctx.elementId('rail-'), ctx.componentId, negative, GROUND_NODE, { waveform: { type: 'dc', value: params.num('supplyNegative') } }));
      rails = { positive, negative };
      positivePin = null;
      negativePin = null;
    }
    addAmplifier(ctx, undefined, { inp: 'in+', inn: 'in-', out: 'out', positive: positivePin, negative: negativePin }, rails, amplifierParameters(ctx, {}));
  },
  describeState(ctx) {
    const high = ctx.quantities.saturatedHigh === 1;
    const low = ctx.quantities.saturatedLow === 1;
    return { state: { output: high ? 'saturated-high' : low ? 'saturated-low' : 'linear' } };
  },
};

const COMPARATOR_PRESET: Preset = {
  gain: 2e5,
  gbw: 60e6,
  slewRate: 10e6,
  output: 'open-collector',
  saturationResistance: 60,
  sinkLimit: 0.016,
  compensationCapacitance: 10e-12,
  quiescentCurrent: 0.2e-3,
};

const COMPARATOR_NOTE =
  'LM393 ön ayarı (tipik): açık toplayıcı çıkış (dış çekme direnci GEREKİR), doyma ≈ 250 mV @ 4 mA (60 Ω), ' +
  'yutak sınırı ≈ 16 mA, kazanç 200 V/mV. Yanıt süresi tek kutuplu iç düğümle yaklaşık olarak modellenir.';

/** Açık toplayıcı çıkışlı karşılaştırıcı: tek (LM311 türü), çift (LM393) ya da dörtlü (LM339) kılıf. */
function comparatorModel(options: {
  modelId: string;
  aliases: string[];
  name: { tr: string; en: string };
  count: number;
  numbers: Record<string, string>;
  source: string;
  tests: string[];
}): ComponentSimulationModel {
  const base = multiAmplifierModel({
    modelId: options.modelId,
    aliases: options.aliases,
    name: options.name,
    count: options.count,
    numbers: options.numbers,
    preset: COMPARATOR_PRESET,
    ratings: { maxSupplyVoltage: 36, minSupplyVoltage: 2, source: options.source },
    note: COMPARATOR_NOTE,
  });
  return {
    ...base,
    limitations: [
      'Davranışsal karşılaştırıcı modeli: yüksek kazançlı giriş katı + tek kutuplu iç düğüm + açık toplayıcı çıkış ' +
        'transistörü (V− bacağına). Çıkış yüksek seviyesi yalnızca dış çekme direnciyle oluşur.',
      'Modellenmeyenler: ortak mod giriş aralığı, giriş kutuplama akımı (parametre verilmezse), histerezis (yoktur), ' +
        'çıkış transistörü kırılması.',
      ...base.limitations.slice(-1),
    ],
    validation: validated('Eşik karşılaştırma, açık toplayıcı seviye ve Schmitt tetikleyici eşikleri analitik çözümleri', ...options.tests),
  };
}

export const lm393Model = comparatorModel({
  modelId: 'lm393',
  aliases: ['lm393n', 'lm393p', 'lm2903'],
  name: { tr: 'LM393 çift karşılaştırıcı', en: 'LM393 dual comparator' },
  count: 2,
  numbers: { out1: '1', 'in1-': '2', 'in1+': '3', 'v-': '4', 'in2+': '5', 'in2-': '6', out2: '7', 'v+': '8' },
  source: 'Texas Instruments LM393 veri sayfası: mutlak en yüksek besleme 36 V, önerilen 2–30 V',
  tests: [IC_TESTS],
});

/** Tek karşılaştırıcı; bacak numarası verilmez (kılıflar farklıdır), bacaklar adlarıyla eşlenir. */
export const singleComparatorModel = comparatorModel({
  modelId: 'comparator',
  aliases: ['comparator-open-collector'],
  name: { tr: 'Karşılaştırıcı (tek, açık toplayıcı)', en: 'Comparator (single, open collector)' },
  count: 1,
  numbers: {},
  source: 'Genel karşılaştırıcı: LM393 hücresiyle aynı tipik değerler; sınırlar parçanın veri sayfasından verilmelidir',
  tests: [IC_TESTS, 'tests/models/families.test.ts'],
});

export const lm339Model = comparatorModel({
  modelId: 'lm339',
  aliases: ['lm339n', 'lm2901', 'lm239'],
  name: { tr: 'LM339 dörtlü karşılaştırıcı', en: 'LM339 quad comparator' },
  count: 4,
  numbers: {
    out2: '1',
    out1: '2',
    'v+': '3',
    'in1-': '4',
    'in1+': '5',
    'in2-': '6',
    'in2+': '7',
    'in3-': '8',
    'in3+': '9',
    'in4-': '10',
    'in4+': '11',
    'v-': '12',
    out4: '13',
    out3: '14',
  },
  source: 'Texas Instruments LM339 veri sayfası: mutlak en yüksek besleme 36 V, önerilen 2–30 V',
  tests: [IC_TESTS, 'tests/models/families.test.ts'],
});

export const lm386Model: ComponentSimulationModel = {
  modelId: 'lm386',
  aliases: ['lm386n', 'lm386n-1', 'lm386n-3'],
  displayName: { tr: 'LM386 ses güç yükselteci', en: 'LM386 audio power amplifier' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'experimental',
  fidelity: 'behavioral',
  pins: [
    { id: 'gain1', aliases: ['1', 'GAIN'], role: 'no-connect' },
    pin('in-', ['2', '-IN', 'inn']),
    pin('in+', ['3', '+IN', 'inp']),
    pin('gnd', ['4', 'GND'], 'ground'),
    pin('out', ['5', 'VOUT', 'output']),
    pin('vs', ['6', 'VS', 'vcc', 'v+'], 'power'),
    { id: 'bypass', aliases: ['7'], role: 'no-connect' },
    { id: 'gain8', aliases: ['8'], role: 'no-connect' },
  ],
  parameters: [
    numberParam('gain', 'V/V', 'Gerilim kazancı (20–200). Kazanç bacakları (1, 8) arasındaki dış ağ modellenmez; kazanç bu parametreyle verilir.', {
      default: 20,
      min: 20,
      max: 200,
    }),
    numberParam('bandwidth', 'Hz', 'Kazanç 20 iken −3 dB bant genişliği.', { default: 300e3, min: 0, exclusiveMin: true }),
    numberParam('inputResistance', 'Ω', 'Her girişin toprağa giriş direnci.', { default: 50e3, min: 0, exclusiveMin: true }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci.', { default: 1, min: 0, exclusiveMin: true }),
    numberParam('outputDrop', 'V', 'Çıkışın her raya en fazla yaklaşabildiği fark.', { default: 1, min: 0 }),
  ],
  limitations: [
    'DENEYSEL davranışsal model: V_çıkış = V_s/2 + kazanç·(V₊ − V₋), tek kutup, raylara kıskaç. Veri sayfası ' +
      'eğrileriyle doğrulanmamıştır.',
    'Kazanç (1, 8) ve BYPASS (7) bacakları elektriksel olarak modellenmez; kazanç "gain" parametresiyle verilir.',
    'Bozulma, çıkış gücü sınırı, ısıl koruma ve durgun akım modellenmez.',
  ],
  validation: validated('Yalnızca işlevsel denetim: DC çıkış V_s/2 ve küçük sinyal kazancı (veri sayfası doğrulaması değil)', IC_TESTS),
  ratings: {
    maxSupplyVoltage: 15,
    minSupplyVoltage: 4,
    source: 'Texas Instruments LM386 veri sayfası (SNAS545): LM386N-1/-3 mutlak en yüksek besleme 15 V, çalışma 4–12 V',
  },
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const rails = supplyNodes(ctx, 'vs', 'gnd');
    const gain = params.num('gain');
    const inputResistance = params.num('inputResistance');
    for (const input of ['in+', 'in-']) {
      if (!ctx.isConnected(input)) continue;
      ctx.add(new Resistor(ctx.elementId(`r${input}`), ctx.componentId, ctx.node(input), rails.negative, inputResistance, [input, 'gnd']));
    }
    addAmplifier(
      ctx,
      undefined,
      { inp: 'in+', inn: 'in-', out: 'out', positive: 'vs', negative: 'gnd' },
      rails,
      {
        gain,
        // Kazanç–bant genişliği sabit: kazanç 20'de `bandwidth`.
        gbw: 20 * params.num('bandwidth'),
        outputResistance: params.num('outputResistance'),
        dropHigh: params.num('outputDrop'),
        dropLow: params.num('outputDrop'),
      },
    );
  },
  checkRatings: supplyCheck('vs', 'gnd'),
};

/* ------------------------------------------------------------------ */
/* NE555                                                                 */
/* ------------------------------------------------------------------ */

const TIMER_KEYS: (keyof Timer555Parameters)[] = [
  'dividerResistance',
  'outputResistance',
  'outputHighDrop',
  'outputLowVoltage',
  'dischargeResistance',
  'transitionTime',
  'resetThreshold',
  'quiescentCurrent',
];

export const ne555Model: ComponentSimulationModel = {
  modelId: 'ne555',
  aliases: ['555', 'lm555', 'ne555p', 'ne555n', 'timer-555'],
  displayName: { tr: 'NE555 zamanlayıcı', en: 'NE555 timer' },
  category: 'analog-ic',
  domain: 'mixed',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    pin('gnd', ['1', 'GND'], 'ground'),
    pin('trig', ['2', 'TRIG', 'trigger']),
    pin('out', ['3', 'OUT', 'output']),
    pin('reset', ['4', 'RESET', 'rst']),
    pin('ctrl', ['5', 'CONT', 'CTRL', 'cv', 'control']),
    pin('thr', ['6', 'THRES', 'THR', 'threshold']),
    pin('dis', ['7', 'DISCH', 'DIS', 'discharge']),
    pin('vcc', ['8', 'VCC', 'v+'], 'power'),
  ],
  parameters: [
    numberParam('dividerResistance', 'Ω', 'İç bölücü dirençlerinin her biri.', { default: 5000, min: 0, exclusiveMin: true }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci.', { default: 10, min: 0, exclusiveMin: true }),
    numberParam('outputHighDrop', 'V', 'Yüksek çıkışta VCC\'ye göre düşüm (çift kutuplu çıkış katı).', { default: 1.4, min: 0 }),
    numberParam('outputLowVoltage', 'V', 'Alçak çıkış gerilimi (yüksüz).', { default: 0.1, min: 0 }),
    numberParam('dischargeResistance', 'Ω', 'Boşaltma transistörü iletim direnci.', { default: 10, min: 0, exclusiveMin: true }),
    numberParam('transitionTime', 's', 'Çıkış ve boşaltma geçiş süresi.', { default: 100e-9, min: 0 }),
    numberParam('resetThreshold', 'V', 'RESET eşik gerilimi.', { default: 0.7, min: 0 }),
    numberParam('quiescentCurrent', 'A', 'Bölücü dışındaki durgun besleme akımı.', { default: 0, min: 0 }),
  ],
  limitations: [
    'Davranışsal model: ideal (gecikmesiz, ofsetsiz) eşik (2/3·VCC) ve tetik (1/3·VCC) karşılaştırıcıları, SR tutucu ' +
      '(tetik baskın), RESET, 5 kΩ–5 kΩ–5 kΩ bölücü (CTRL bacağı dışarıdan sürülebilir), doğrusal çıkış katı ve ' +
      'dirençli boşaltma transistörü. Eşik geçiş anları zaman adımı içinde konumlanır.',
    'Modellenmeyenler: karşılaştırıcı giriş akımları ve yayılma gecikmesi, çıkış katının akıma bağlı düşümü, ' +
      'besleme geçiş akımı darbeleri, sıcaklık kayması. Varsayılanlar çift kutuplu NE555 için tipik büyüklüklerdir.',
    'Kararsız (astable) bağlantıda kararlı DC çalışma noktası yoktur; bu durum uyarı olarak bildirilir.',
  ],
  validation: validated('Kararsız (f = 1,44/((RA + 2·RB)·C)) ve tek atımlı (t = 1,1·R·C) analitik çözümleri', IC_TESTS),
  ratings: {
    maxSupplyVoltage: 16,
    minSupplyVoltage: 4.5,
    source: 'Texas Instruments NE555 veri sayfası: önerilen çalışma beslemesi 4,5–16 V',
  },
  buildAnalog(ctx: AnalogBuildContext): void {
    const rails = supplyNodes(ctx, 'vcc', 'gnd');
    const parameters: Partial<Timer555Parameters> = {};
    for (const key of TIMER_KEYS) parameters[key] = ctx.params.num(key);
    ctx.add(
      new Timer555(
        ctx.elementId(),
        ctx.componentId,
        [rails.negative, ctx.node('trig'), ctx.node('out'), ctx.node('reset'), ctx.node('ctrl'), ctx.node('thr'), ctx.node('dis'), rails.positive],
        ['gnd', 'trig', 'out', 'reset', 'ctrl', 'thr', 'dis', 'vcc'],
        parameters,
        ctx.isConnected('reset'),
      ),
    );
  },
  describeState(ctx) {
    const timer = ctx.elements.find((element): element is Timer555 => element instanceof Timer555);
    const high = timer?.latch === true;
    return {
      state: { output: high ? 'high' : 'low', discharge: high ? 'off' : 'on' },
      visual: { digitalLevels: { out: high ? 'H' : 'L' } },
    };
  },
  checkRatings: supplyCheck('vcc', 'gnd'),
};

/** İki bağımsız 555 hücresi, ortak besleme (NE556 / LM556). Bacak adları: trig1, out1 ... trig2, out2 ... */
export const ne556Model: ComponentSimulationModel = (() => {
  const SECTION_PINS = ['trig', 'out', 'reset', 'ctrl', 'thr', 'dis'] as const;
  const ALIASES: Record<(typeof SECTION_PINS)[number], string[]> = {
    trig: ['TRIG'],
    out: ['OUT'],
    reset: ['RESET', '~RESET', 'rst'],
    ctrl: ['CONT', 'CTRL', 'cv'],
    thr: ['THRES', 'THR'],
    dis: ['DISCH', 'DIS'],
  };
  const NUMBERS: Record<string, string> = {
    dis1: '1', thr1: '2', ctrl1: '3', reset1: '4', out1: '5', trig1: '6', gnd: '7',
    trig2: '8', out2: '9', reset2: '10', ctrl2: '11', thr2: '12', dis2: '13', vcc: '14',
  };
  const pins: ModelPinSpec[] = [];
  for (const section of [1, 2]) {
    for (const name of SECTION_PINS) {
      const id = `${name}${section}`;
      pins.push(pin(id, [...ALIASES[name].map((alias) => `${alias}${section}`), NUMBERS[id] as string]));
    }
  }
  pins.push(pin('gnd', ['GND', NUMBERS.gnd as string], 'ground'), pin('vcc', ['VCC', 'v+', NUMBERS.vcc as string], 'power'));
  return {
    modelId: 'ne556',
    aliases: ['556', 'lm556', 'ne556n', 'timer-556'],
    displayName: { tr: 'NE556 çift zamanlayıcı', en: 'NE556 dual timer' },
    category: 'analog-ic',
    domain: 'mixed',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins,
    parameters: ne555Model.parameters,
    limitations: [...ne555Model.limitations, 'İki bağımsız 555 hücresi ortak beslemeyi paylaşır; hücreler arası etkileşim yoktur.'],
    validation: validated('İki hücrenin bağımsız kararsız çalışması: f = 1,44/((RA + 2·RB)·C) her hücre için ayrı ayrı', IC_TESTS, 'tests/models/families.test.ts'),
    ratings: ne555Model.ratings,
    buildAnalog(ctx: AnalogBuildContext): void {
      const rails = supplyNodes(ctx, 'vcc', 'gnd');
      const parameters: Partial<Timer555Parameters> = {};
      for (const key of TIMER_KEYS) parameters[key] = ctx.params.num(key);
      for (const section of [1, 2]) {
        const name = (base: string): string => `${base}${section}`;
        const used = SECTION_PINS.some((base) => ctx.isConnected(name(base)));
        if (!used) continue;
        ctx.add(
          new Timer555(
            ctx.elementId(`t${section}`),
            ctx.componentId,
            [rails.negative, ctx.node(name('trig')), ctx.node(name('out')), ctx.node(name('reset')), ctx.node(name('ctrl')), ctx.node(name('thr')), ctx.node(name('dis')), rails.positive],
            ['gnd', name('trig'), name('out'), name('reset'), name('ctrl'), name('thr'), name('dis'), 'vcc'],
            parameters,
            ctx.isConnected(name('reset')),
          ),
        );
      }
    },
    describeState(ctx) {
      const timers = ctx.elements.filter((element): element is Timer555 => element instanceof Timer555);
      const state: Record<string, string> = {};
      const digitalLevels: Record<string, 'H' | 'L'> = {};
      for (const timer of timers) {
        const section = timer.id.endsWith('t2') ? 2 : 1;
        state[`output${section}`] = timer.latch ? 'high' : 'low';
        digitalLevels[`out${section}`] = timer.latch ? 'H' : 'L';
      }
      return { state, visual: { digitalLevels } };
    },
    checkRatings: supplyCheck('vcc', 'gnd'),
  };
})();

/**
 * Enstrümantasyon yükselteci: üç işlemsel yükselteçli klasik yapı. Giriş tamponlarının geri besleme
 * dirençleri RG bacaklarına çıkar; kazanç dışarıdan bağlanan RG direnciyle ayarlanır:
 * G = G_fark · (1 + 2·R_f / R_G). RG bağlanmazsa G = G_fark.
 */
export const instrumentationAmplifierModel: ComponentSimulationModel = {
  modelId: 'instrumentation-amplifier',
  aliases: ['ina', 'in-amp', 'ad620', 'ina128'],
  displayName: { tr: 'Enstrümantasyon yükselteci (üç yükselteçli)', en: 'Instrumentation amplifier (three op-amp)' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    pin('in+', ['inp', '+in']),
    pin('in-', ['inn', '-in']),
    pin('rg1', ['rg-']),
    pin('rg2', ['rg+']),
    pin('ref', ['reference']),
    pin('out', ['output', 'vout']),
    pin('v+', ['vcc', '+vs'], 'power'),
    pin('v-', ['vee', '-vs'], 'power'),
  ],
  parameters: [
    numberParam('feedbackResistance', 'Ω', 'Her giriş tamponunun geri besleme direnci R_f (kazanç = G_fark·(1 + 2·R_f/R_G)).', { default: 24.7e3, min: 0, exclusiveMin: true }),
    numberParam('differenceGain', 'V/V', 'Fark katının kazancı G_fark.', { default: 1, min: 0, exclusiveMin: true }),
    ...OPAMP_PARAMETERS,
  ],
  limitations: [
    ...OPAMP_LIMITATIONS,
    'Üç özdeş işlemsel yükselteç ve ideal (tam eşlenmiş) dirençler: ortak kip bastırma oranı sonsuzdur. Giriş ortak kip ' +
      'aralığı, kazanca bağlı bant genişliği ve RG bacaklarındaki koruma devreleri üreticinin verdiği gibi modellenmez.',
    'REF bacağı çıkışın başvuru düzeyidir ve bağlanmalıdır; bağlanmazsa çıkış tanımsızdır.',
  ],
  validation: validated('Kazanç bağıntısı G = G_fark·(1 + 2·R_f/R_G), ortak kip bastırma ve REF kaydırması analitik çözümleri', 'tests/models/families.test.ts'),
  buildAnalog(ctx: AnalogBuildContext): void {
    const rails = supplyNodes(ctx, 'v+', 'v-');
    const parameters = amplifierParameters(ctx, { gain: 1e6, gbw: 1e6 });
    const feedback = ctx.params.num('feedbackResistance');
    const ratio = ctx.params.num('differenceGain');
    const base = 10e3;
    const low = ctx.internalNode('o1');
    const high = ctx.internalNode('o2');
    const minus = ctx.internalNode('n-');
    const plus = ctx.internalNode('n+');
    const amplifier = (suffix: string, inp: number, inn: number, out: number, pins: (string | null)[]): void => {
      const internal = ctx.internalNode(`${suffix}.int`);
      ctx.add(new OpAmp(ctx.elementId(suffix), ctx.componentId, [inp, inn, out, rails.positive, rails.negative, internal], pins, parameters));
    };
    const supplyPins = rails.connected ? (['v+', 'v-'] as const) : ([null, null] as const);
    // Giriş tamponları: evirmeyen girişler sinyal bacakları, eviren girişler RG bacakları.
    amplifier('a1', ctx.node('in-'), ctx.node('rg1'), low, ['in-', 'rg1', null, supplyPins[0], supplyPins[1]]);
    amplifier('a2', ctx.node('in+'), ctx.node('rg2'), high, ['in+', 'rg2', null, supplyPins[0], supplyPins[1]]);
    ctx.add(new Resistor(ctx.elementId('rf1'), ctx.componentId, low, ctx.node('rg1'), feedback, [null, 'rg1']));
    ctx.add(new Resistor(ctx.elementId('rf2'), ctx.componentId, high, ctx.node('rg2'), feedback, [null, 'rg2']));
    // Fark katı: V_çıkış = V_ref + G_fark·(V_o2 − V_o1).
    ctx.add(new Resistor(ctx.elementId('r1'), ctx.componentId, low, minus, base, [null, null]));
    ctx.add(new Resistor(ctx.elementId('r2'), ctx.componentId, minus, ctx.node('out'), base * ratio, [null, 'out']));
    ctx.add(new Resistor(ctx.elementId('r3'), ctx.componentId, high, plus, base, [null, null]));
    ctx.add(new Resistor(ctx.elementId('r4'), ctx.componentId, plus, ctx.node('ref'), base * ratio, [null, 'ref']));
    amplifier('a3', plus, minus, ctx.node('out'), [null, null, 'out', supplyPins[0], supplyPins[1]]);
  },
  checkRatings: supplyCheck('v+', 'v-'),
};

export const ANALOG_IC_MODELS: ComponentSimulationModel[] = [
  opampModel,
  lm741Model,
  lm358Model,
  lm324Model,
  lm393Model,
  singleComparatorModel,
  lm339Model,
  lm386Model,
  ne555Model,
  ne556Model,
  instrumentationAmplifierModel,
];
