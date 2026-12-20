/**
 * Temel bileşen modelleri: bağlantı elemanları, pasifler, kaynaklar, anahtarlar.
 */

import type { ParameterMap } from '../../shared/types.ts';
import { Capacitor, IdealShort, Inductor, Resistor, StateResistor } from '../elements/passive.ts';
import { Cccs, Ccvs, CurrentSource, Vccs, Vcvs, VoltageSource } from '../elements/sources.ts';
import { squareWave } from '../elements/waveform.ts';
import type { WaveformSpec } from '../elements/waveform.ts';
import type { AnalogBuildContext, ComponentSimulationModel, ParamReader, ParameterSpec } from '../types.ts';
import { ParameterError } from '../types.ts';
import {
  RATING_PARAMETERS,
  booleanParam,
  clamp,
  enumParam,
  numberParam,
  optionalPin,
  pin,
  stateBoolean,
  stateNumber,
  stateString,
  validated,
} from './helpers.ts';

const CONNECTIVITY_TESTS = 'tests/connectivity/connectivity.test.ts';
const DC_LINEAR_TESTS = 'tests/dc/linear.test.ts';
const TRANSIENT_TESTS = 'tests/transient/transient.test.ts';
const AC_TESTS = 'tests/ac/ac.test.ts';

/* ------------------------------------------------------------------ */
/* Bağlantı elemanları                                                  */
/* ------------------------------------------------------------------ */

export const groundModel: ComponentSimulationModel = {
  modelId: 'ground',
  aliases: ['gnd', 'toprak'],
  displayName: { tr: 'Toprak', en: 'Ground' },
  category: 'connectivity',
  domain: 'connectivity',
  capability: 'validated-full',
  fidelity: 'connectivity-only',
  pins: [pin('gnd', ['1', '0', 'ground'], 'ground')],
  parameters: [],
  limitations: [],
  isGround: true,
  validation: validated('Bağlantı analizi birim testleri', CONNECTIVITY_TESTS),
};

export const junctionModel: ComponentSimulationModel = {
  modelId: 'junction',
  aliases: ['node', 'dugum'],
  displayName: { tr: 'Bağlantı düğümü', en: 'Junction' },
  category: 'connectivity',
  domain: 'connectivity',
  capability: 'validated-full',
  fidelity: 'connectivity-only',
  pins: [pin('j', ['1'])],
  parameters: [],
  limitations: ['Yalnızca açıkça bağlanan kablolar birleşir; görsel kesişim bağlantı oluşturmaz.'],
  validation: validated('Bağlantı analizi birim testleri', CONNECTIVITY_TESTS),
};

export const jumperWireModel: ComponentSimulationModel = {
  modelId: 'jumper-wire',
  aliases: ['jumper', 'wire-jumper', 'atlama-teli'],
  displayName: { tr: 'Atlama teli', en: 'Jumper wire' },
  category: 'connectivity',
  domain: 'connectivity',
  capability: 'validated-full',
  fidelity: 'connectivity-only',
  pins: [pin('a', ['1']), pin('b', ['2'])],
  parameters: [],
  limitations: ['İdeal iletken: tel direnci, endüktansı ve akım taşıma sınırı modellenmez.'],
  internalConnections: () => [['a', 'b']],
  validation: validated('Bağlantı analizi birim testleri', CONNECTIVITY_TESTS),
};

interface BreadboardLayout {
  rows: number;
  railHoles: number;
  rails: boolean;
}

const BREADBOARD_COLUMNS_LEFT = ['a', 'b', 'c', 'd', 'e'];
const BREADBOARD_COLUMNS_RIGHT = ['f', 'g', 'h', 'i', 'j'];
const BREADBOARD_RAILS = ['tp', 'tn', 'bp', 'bn'];

function breadboardPins(layout: BreadboardLayout): string[] {
  const pins: string[] = [];
  for (let row = 1; row <= layout.rows; row++) {
    for (const column of [...BREADBOARD_COLUMNS_LEFT, ...BREADBOARD_COLUMNS_RIGHT]) pins.push(`${column}${row}`);
  }
  if (layout.rails) {
    for (const rail of BREADBOARD_RAILS) {
      for (let hole = 1; hole <= layout.railHoles; hole++) pins.push(`${rail}${hole}`);
    }
  }
  return pins;
}

function breadboardGroups(layout: BreadboardLayout, splitRails: boolean): string[][] {
  const groups: string[][] = [];
  for (let row = 1; row <= layout.rows; row++) {
    groups.push(BREADBOARD_COLUMNS_LEFT.map((column) => `${column}${row}`));
    groups.push(BREADBOARD_COLUMNS_RIGHT.map((column) => `${column}${row}`));
  }
  if (layout.rails) {
    const half = Math.floor(layout.railHoles / 2);
    for (const rail of BREADBOARD_RAILS) {
      if (splitRails) {
        const first: string[] = [];
        const second: string[] = [];
        for (let hole = 1; hole <= layout.railHoles; hole++) (hole <= half ? first : second).push(`${rail}${hole}`);
        groups.push(first, second);
      } else {
        const group: string[] = [];
        for (let hole = 1; hole <= layout.railHoles; hole++) group.push(`${rail}${hole}`);
        groups.push(group);
      }
    }
  }
  return groups;
}

function breadboardModel(modelId: string, aliases: string[], name: string, layout: BreadboardLayout): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: { tr: name, en: name },
    category: 'connectivity',
    domain: 'connectivity',
    capability: 'validated-full',
    fidelity: 'connectivity-only',
    pins: breadboardPins(layout).map((id) => pin(id)),
    parameters: [
      booleanParam('splitPowerRails', 'Güç rayları ortadan ikiye bölünmüş mü (bazı kartlarda bölünmüştür).', false),
    ],
    limitations: [
      'Bağlantı yalnızca bildirilen iç bağlantı gruplarından türetilir; komşu delikler otomatik bağlı sayılmaz.',
      'Temas direnci ve şeritler arası parazit kapasite modellenmez.',
      'Bacak adlandırması (a1..j63, tp/tn/bp/bn ray delikleri) yerel varsayımdır; bileşen kütüphanesi tanımındaki ' +
        'internalConnections alanı verilirse o esas alınır.',
    ],
    internalConnections: (params: ParamReader) => breadboardGroups(layout, params.bool('splitPowerRails')),
    validation: validated('Breadboard şerit/ray bağlantı testleri', CONNECTIVITY_TESTS),
  };
}

export const breadboardModels: ComponentSimulationModel[] = [
  breadboardModel('breadboard-830', ['breadboard', 'breadboard-full'], 'Breadboard (830 delik)', {
    rows: 63,
    railHoles: 50,
    rails: true,
  }),
  breadboardModel('breadboard-400', ['breadboard-half'], 'Breadboard (400 delik)', {
    rows: 30,
    railHoles: 25,
    rails: true,
  }),
  breadboardModel('breadboard-170', ['breadboard-mini'], 'Breadboard (170 delik)', {
    rows: 17,
    railHoles: 0,
    rails: false,
  }),
];

/* ------------------------------------------------------------------ */
/* Pasif elemanlar                                                      */
/* ------------------------------------------------------------------ */

export const resistorModel: ComponentSimulationModel = {
  modelId: 'resistor',
  aliases: ['res', 'direnc'],
  displayName: { tr: 'Direnç', en: 'Resistor' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
  parameters: [
    numberParam('resistance', 'Ω', 'Direnç değeri. 0 Ω ideal kısa devre olarak modellenir.', {
      default: 1000,
      min: 0,
      aliases: ['r', 'value'],
    }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'İdeal doğrusal direnç: tolerans, sıcaklık katsayısı, parazit endüktans/kapasite ve gürültü modellenmez.',
  ],
  validation: validated('Ohm yasası ve Kirchhoff yasalarıyla analitik çözümler', DC_LINEAR_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const resistance = ctx.params.num('resistance');
    const a = ctx.node('a');
    const b = ctx.node('b');
    if (resistance === 0) ctx.add(new IdealShort(ctx.elementId(), ctx.componentId, a, b, ['a', 'b']));
    else ctx.add(new Resistor(ctx.elementId(), ctx.componentId, a, b, resistance, ['a', 'b']));
  },
};

export const capacitorModel: ComponentSimulationModel = {
  modelId: 'capacitor',
  aliases: ['cap', 'kondansator', 'capacitor-ceramic', 'capacitor-electrolytic'],
  displayName: { tr: 'Kondansatör', en: 'Capacitor' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('pos', ['a', '1', '+', 'p']), pin('neg', ['b', '2', '-', 'n'])],
  parameters: [
    numberParam('capacitance', 'F', 'Kapasite.', { default: 1e-6, min: 0, exclusiveMin: true, aliases: ['c', 'value'] }),
    numberParam('initialVoltage', 'V', 'Başlangıç gerilimi (verilirse geçici durum başlangıç koşullarından başlar).', {
      aliases: ['ic'],
    }),
    numberParam('esr', 'Ω', 'Eşdeğer seri direnç.', { default: 0, min: 0 }),
    booleanParam('polarized', 'Kutuplu (elektrolitik) kondansatör: ters gerilimde uyarı üretilir.', false),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'İdeal kapasite (+ isteğe bağlı ESR): sızıntı akımı, dielektrik soğurma, gerilime bağlı kapasite modellenmez.',
    'Ters kutuplanan elektrolitik kondansatörün fiziksel hasarı modellenmez; yalnızca uyarı verilir.',
  ],
  validation: validated('RC yüklenme/boşalma analitik çözümleri ve AC empedansı', TRANSIENT_TESTS, AC_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const capacitance = ctx.params.num('capacitance');
    const initial = ctx.params.has('initialVoltage') ? ctx.params.num('initialVoltage') : null;
    const esr = ctx.params.numOr('esr', 0);
    const positive = ctx.node('pos');
    const negative = ctx.node('neg');
    if (esr > 0) {
      const middle = ctx.internalNode('esr');
      ctx.add(new Resistor(ctx.elementId('esr'), ctx.componentId, positive, middle, esr, ['pos', null]));
      ctx.add(new Capacitor(ctx.elementId(), ctx.componentId, middle, negative, capacitance, initial, [null, 'neg']));
    } else {
      ctx.add(
        new Capacitor(ctx.elementId(), ctx.componentId, positive, negative, capacitance, initial, ['pos', 'neg']),
      );
    }
  },
  ratingsActive: (params) => params.bool('polarized'),
  checkRatings(ctx): void {
    if (!ctx.params.bool('polarized')) return;
    const voltage = (ctx.pinVoltages.pos ?? 0) - (ctx.pinVoltages.neg ?? 0);
    if (voltage < -0.5) {
      ctx.diagnostics.add('ELEC_REVERSE_POLARITY', {
        componentIds: [ctx.componentId],
        params: { componentId: ctx.componentId, detail: `kutuplu kondansatörde ters gerilim ${voltage.toFixed(3)} V` },
      });
    }
  },
};

export const inductorModel: ComponentSimulationModel = {
  modelId: 'inductor',
  aliases: ['ind', 'bobin'],
  displayName: { tr: 'Bobin', en: 'Inductor' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
  parameters: [
    numberParam('inductance', 'H', 'Endüktans.', { default: 1e-3, min: 0, exclusiveMin: true, aliases: ['l', 'value'] }),
    numberParam('seriesResistance', 'Ω', 'Sargı (DC) direnci.', { default: 0, min: 0, aliases: ['dcr', 'rs'] }),
    numberParam('initialCurrent', 'A', 'Başlangıç akımı (verilirse geçici durum başlangıç koşullarından başlar).', {
      aliases: ['ic'],
    }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Doğrusal endüktans (+ isteğe bağlı sargı direnci): çekirdek doyması, histerezis, sargılar arası kapasite ve ' +
      'karşılıklı endüktans (transformatör) modellenmez.',
  ],
  validation: validated('RL basamak yanıtı, RLC rezonansı analitik çözümleri', TRANSIENT_TESTS, AC_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    ctx.add(
      new Inductor(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('a'),
        ctx.node('b'),
        ctx.params.num('inductance'),
        ctx.params.numOr('seriesResistance', 0),
        ctx.params.has('initialCurrent') ? ctx.params.num('initialCurrent') : null,
        ['a', 'b'],
      ),
    );
  },
};

export const potentiometerModel: ComponentSimulationModel = {
  modelId: 'potentiometer',
  aliases: ['pot', 'trimpot', 'potansiyometre'],
  displayName: { tr: 'Potansiyometre', en: 'Potentiometer' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'ideal',
  // Reosta bağlantısında uçlardan biri boş kalır.
  pins: [optionalPin('a', ['1', 'ccw']), pin('wiper', ['2', 'w']), optionalPin('b', ['3', 'cw'])],
  parameters: [
    numberParam('resistance', 'Ω', 'Uçtan uca toplam direnç.', { default: 10_000, min: 0, exclusiveMin: true }),
    numberParam('position', '', 'Kol konumu: 0 = a ucunda, 1 = b ucunda.', { default: 0.5, min: 0, max: 1 }),
    numberParam('minimumResistance', 'Ω', 'Uç konumlarda kalan en küçük kol direnci.', {
      default: 1e-3,
      min: 0,
      exclusiveMin: true,
    }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Yalnızca doğrusal (B) eğri desteklenir; logaritmik eğri, kol temas direnci ve mekanik oynaklık modellenmez.',
  ],
  validation: validated('Gerilim bölücü analitik çözümü (konum taraması)', DC_LINEAR_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const total = ctx.params.num('resistance');
    const minimum = ctx.params.numOr('minimumResistance', 1e-3);
    const params = ctx.params;
    const upper = (state: ParameterMap): number =>
      Math.max(minimum, total * clamp(stateNumber(state, params, 'position', 0.5), 0, 1));
    const lower = (state: ParameterMap): number =>
      Math.max(minimum, total * (1 - clamp(stateNumber(state, params, 'position', 0.5), 0, 1)));
    ctx.add(
      new StateResistor(ctx.elementId('aw'), ctx.componentId, ctx.node('a'), ctx.node('wiper'), ctx.state, upper, [
        'a',
        'wiper',
      ]),
    );
    ctx.add(
      new StateResistor(ctx.elementId('wb'), ctx.componentId, ctx.node('wiper'), ctx.node('b'), ctx.state, lower, [
        'wiper',
        'b',
      ]),
    );
  },
  describeState(ctx) {
    return { state: { position: clamp(stateNumber(ctx.state, ctx.params, 'position', 0.5), 0, 1) } };
  },
};

/* ------------------------------------------------------------------ */
/* Kaynaklar                                                            */
/* ------------------------------------------------------------------ */

const WAVEFORM_PARAMETERS: ParameterSpec[] = [
  enumParam('waveform', ['dc', 'sine', 'square', 'triangle', 'pulse', 'pwl'], 'dc', 'Dalga biçimi.'),
  numberParam('amplitude', '', 'Tepe genlik (sinüs/kare/üçgen).', { default: 1 }),
  numberParam('offset', '', 'DC ofset.', { default: 0 }),
  numberParam('frequency', 'Hz', 'Frekans.', { default: 1000, min: 0, exclusiveMin: true }),
  numberParam('phase', '°', 'Faz açısı.', { default: 0 }),
  numberParam('dutyCycle', '', 'Görev oranı (0..1), kare dalga için.', { default: 0.5, min: 0, max: 1 }),
  numberParam('symmetry', '', 'Üçgen dalga simetrisi (0..1).', { default: 0.5, min: 0, max: 1 }),
  numberParam('delay', 's', 'Başlangıç gecikmesi.', { default: 0, min: 0 }),
  numberParam('riseTime', 's', 'Yükselme süresi (kare/darbe). Verilmezse periyodun binde biri.', { min: 0 }),
  numberParam('fallTime', 's', 'Düşme süresi (kare/darbe). Verilmezse periyodun binde biri.', { min: 0 }),
  numberParam('low', '', 'Darbe alçak seviyesi.', { default: 0 }),
  numberParam('high', '', 'Darbe yüksek seviyesi.', { default: 1 }),
  numberParam('width', 's', 'Darbe genişliği (yüksek seviyede kalma süresi).', { min: 0 }),
  numberParam('period', 's', 'Darbe periyodu.', { min: 0, exclusiveMin: true }),
  numberParam('damping', '1/s', 'Sinüs üstel sönüm katsayısı.', { default: 0, min: 0 }),
  { name: 'points', type: 'json', description: 'PWL noktaları: [[zaman, değer], ...].' },
  booleanParam('repeat', 'PWL dalga biçimi yinelensin mi.', false),
  numberParam('acMagnitude', '', 'AC analizi küçük sinyal genliği.', { default: 0, min: 0 }),
  numberParam('acPhase', '°', 'AC analizi fazı.', { default: 0 }),
];

/** Parametrelerden dalga biçimi tanımı kurar. `dcName`: DC değeri taşıyan parametre adı. */
export function waveformFromParams(params: ParamReader, dcName: string): WaveformSpec {
  const kind = params.strOr('waveform', 'dc');
  switch (kind) {
    case 'dc':
      return { type: 'dc', value: params.num(dcName) };
    case 'sine':
      return {
        type: 'sine',
        offset: params.numOr('offset', 0),
        amplitude: params.numOr('amplitude', 1),
        frequency: params.numOr('frequency', 1000),
        phaseDeg: params.numOr('phase', 0),
        delay: params.numOr('delay', 0),
        damping: params.numOr('damping', 0),
      };
    case 'square': {
      const options: { delay?: number; riseTime?: number; fallTime?: number } = { delay: params.numOr('delay', 0) };
      if (params.has('riseTime')) options.riseTime = params.num('riseTime');
      if (params.has('fallTime')) options.fallTime = params.num('fallTime');
      const duty = params.numOr('dutyCycle', 0.5);
      if (!(duty > 0 && duty < 1)) {
        throw new ParameterError('dutyCycle', duty, 'Görev oranı 0 ile 1 arasında (hariç) olmalı.');
      }
      return squareWave(params.numOr('offset', 0), params.numOr('amplitude', 1), params.numOr('frequency', 1000), duty, options);
    }
    case 'triangle':
      return {
        type: 'triangle',
        offset: params.numOr('offset', 0),
        amplitude: params.numOr('amplitude', 1),
        frequency: params.numOr('frequency', 1000),
        phaseDeg: params.numOr('phase', 0),
        symmetry: clamp(params.numOr('symmetry', 0.5), 1e-6, 1 - 1e-6),
        delay: params.numOr('delay', 0),
      };
    case 'pulse': {
      const period = params.has('period') ? params.num('period') : 1 / params.numOr('frequency', 1000);
      const rise = params.numOr('riseTime', period * 1e-3);
      const fall = params.numOr('fallTime', period * 1e-3);
      const width = params.has('width')
        ? params.num('width')
        : Math.max(0, params.numOr('dutyCycle', 0.5) * period - (rise + fall) / 2);
      return {
        type: 'pulse',
        low: params.numOr('low', 0),
        high: params.numOr('high', 1),
        delay: params.numOr('delay', 0),
        rise,
        fall,
        width,
        period,
      };
    }
    case 'pwl': {
      const points = params.raw('points');
      if (!Array.isArray(points)) throw new ParameterError('points', points, 'PWL için "points" dizisi gerekli.');
      const parsed: [number, number][] = [];
      for (const point of points) {
        if (!Array.isArray(point) || point.length !== 2 || typeof point[0] !== 'number' || typeof point[1] !== 'number') {
          throw new ParameterError('points', point, 'PWL noktası [zaman, değer] sayı çifti olmalı.');
        }
        parsed.push([point[0], point[1]]);
      }
      return { type: 'pwl', points: parsed, repeat: params.bool('repeat') };
    }
    default:
      throw new ParameterError('waveform', kind, `Bilinmeyen dalga biçimi: ${kind}`);
  }
}

function voltageSourceModel(
  modelId: string,
  aliases: string[],
  name: { tr: string; en: string },
  defaults: { waveform: string; voltage: number; internalResistance: number },
  extraLimitations: string[] = [],
): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: name,
    category: 'source',
    domain: 'analog',
    capability: 'validated-full',
    fidelity: 'ideal',
    pins: [pin('pos', ['+', '1', 'p', 'positive']), pin('neg', ['-', '2', 'n', 'negative'])],
    parameters: [
      numberParam('voltage', 'V', 'DC gerilim.', { default: defaults.voltage, aliases: ['v', 'dc', 'value'] }),
      numberParam('internalResistance', 'Ω', 'Seri iç direnç.', {
        default: defaults.internalResistance,
        min: 0,
        aliases: ['rs', 'esr'],
      }),
      ...WAVEFORM_PARAMETERS.map((spec) => (spec.name === 'waveform' ? { ...spec, default: defaults.waveform } : spec)),
      booleanParam('enabled', 'Çıkış etkin.', true),
      ...RATING_PARAMETERS,
    ],
    limitations: [
      'İdeal gerilim kaynağı (+ isteğe bağlı sabit iç direnç): akım sınırı, yük regülasyonu ve gürültü modellenmez.',
      ...extraLimitations,
    ],
    sourceTerminals: ['pos', 'neg'],
    validation: validated('DC, AC ve geçici durum analitik çözümleri', DC_LINEAR_TESTS, AC_TESTS, TRANSIENT_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const source = new VoltageSource(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('pos'),
        ctx.node('neg'),
        {
          waveform: waveformFromParams(ctx.params, 'voltage'),
          acMagnitude: ctx.params.numOr('acMagnitude', 0),
          acPhaseDeg: ctx.params.numOr('acPhase', 0),
          seriesResistance: ctx.params.numOr('internalResistance', 0),
        },
        ['pos', 'neg'],
      );
      source.enabled = stateBoolean(ctx.state, ctx.params, 'enabled');
      ctx.add(source);
    },
  };
}

export const batteryModel = voltageSourceModel(
  'battery',
  ['battery-9v', 'battery-aa', 'battery-aaa', 'battery-coin', 'pil'],
  { tr: 'Pil', en: 'Battery' },
  { waveform: 'dc', voltage: 9, internalResistance: 0 },
  [
    'Pil kimyası modellenmez: deşarj eğrisi, kapasite (mAh), sıcaklık ve yaşlanma etkileri yoktur. İç direnç ' +
      'kullanıcı tarafından verilmezse 0 Ω (ideal) alınır.',
  ],
);

export const dcVoltageSourceModel = voltageSourceModel(
  'dc-voltage-source',
  ['vdc', 'dc-source', 'dc-supply'],
  { tr: 'DC gerilim kaynağı', en: 'DC voltage source' },
  { waveform: 'dc', voltage: 5, internalResistance: 0 },
);

export const voltageSourceGenericModel = voltageSourceModel(
  'voltage-source',
  ['vsource', 'signal-source'],
  { tr: 'Gerilim kaynağı (dalga biçimli)', en: 'Voltage source (waveform)' },
  { waveform: 'dc', voltage: 0, internalResistance: 0 },
);

export const acVoltageSourceModel = voltageSourceModel(
  'ac-voltage-source',
  ['vac', 'ac-source'],
  { tr: 'AC gerilim kaynağı', en: 'AC voltage source' },
  { waveform: 'sine', voltage: 0, internalResistance: 0 },
);

export const functionGeneratorModel = voltageSourceModel(
  'function-generator',
  ['signal-generator', 'fonksiyon-ureteci'],
  { tr: 'Fonksiyon üreteci', en: 'Function generator' },
  { waveform: 'sine', voltage: 0, internalResistance: 50 },
  [
    'Çıkış empedansı sabit bir seri dirençtir (varsayılan 50 Ω); genlik, yüksüz (açık devre) tepe değeridir. ' +
      'Frekans kararlılığı, bozulma ve bant genişliği sınırı modellenmez.',
  ],
);

function currentSourceModel(
  modelId: string,
  aliases: string[],
  name: { tr: string; en: string },
  defaultWaveform: string,
): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: name,
    category: 'source',
    domain: 'analog',
    capability: 'validated-full',
    fidelity: 'ideal',
    pins: [pin('pos', ['+', '1', 'p', 'out']), pin('neg', ['-', '2', 'n', 'in'])],
    parameters: [
      numberParam('current', 'A', 'DC akım. Pozitif akım "pos" ucundan dış devreye çıkar.', {
        default: 1e-3,
        aliases: ['i', 'dc', 'value'],
      }),
      ...WAVEFORM_PARAMETERS.map((spec) => (spec.name === 'waveform' ? { ...spec, default: defaultWaveform } : spec)),
      booleanParam('enabled', 'Çıkış etkin.', true),
    ],
    limitations: ['İdeal akım kaynağı: uyum gerilimi (compliance) sınırı ve çıkış empedansı modellenmez.'],
    sourceTerminals: ['pos', 'neg'],
    validation: validated('Akım kaynağı içeren devrelerin analitik çözümleri', DC_LINEAR_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const source = new CurrentSource(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('pos'),
        ctx.node('neg'),
        {
          waveform: waveformFromParams(ctx.params, 'current'),
          acMagnitude: ctx.params.numOr('acMagnitude', 0),
          acPhaseDeg: ctx.params.numOr('acPhase', 0),
        },
        ['pos', 'neg'],
      );
      source.enabled = stateBoolean(ctx.state, ctx.params, 'enabled');
      ctx.add(source);
    },
  };
}

export const dcCurrentSourceModel = currentSourceModel(
  'dc-current-source',
  ['idc', 'current-source-dc'],
  { tr: 'DC akım kaynağı', en: 'DC current source' },
  'dc',
);

export const currentSourceGenericModel = currentSourceModel(
  'current-source',
  ['isource'],
  { tr: 'Akım kaynağı (dalga biçimli)', en: 'Current source (waveform)' },
  'dc',
);

/* ------------------------------------------------------------------ */
/* Bağımlı kaynaklar                                                    */
/* ------------------------------------------------------------------ */

const CONTROLLED_LIMITATIONS = ['İdeal doğrusal bağımlı kaynak: bant genişliği ve çıkış sınırı yoktur.'];
const CONTROLLED_VALIDATION = validated('Bağımlı kaynaklı devrelerin analitik çözümleri', DC_LINEAR_TESTS);

export const vcvsModel: ComponentSimulationModel = {
  modelId: 'vcvs',
  displayName: { tr: 'Gerilim kontrollü gerilim kaynağı', en: 'Voltage-controlled voltage source' },
  category: 'source',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('pos', ['+', '1']), pin('neg', ['-', '2']), pin('cpos', ['c+', '3']), pin('cneg', ['c-', '4'])],
  parameters: [numberParam('gain', 'V/V', 'Gerilim kazancı.', { default: 1 })],
  limitations: CONTROLLED_LIMITATIONS,
  validation: CONTROLLED_VALIDATION,
  buildAnalog(ctx: AnalogBuildContext): void {
    ctx.add(
      new Vcvs(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('pos'),
        ctx.node('neg'),
        ctx.node('cpos'),
        ctx.node('cneg'),
        ctx.params.num('gain'),
        ['pos', 'neg', 'cpos', 'cneg'],
      ),
    );
  },
};

export const vccsModel: ComponentSimulationModel = {
  modelId: 'vccs',
  displayName: { tr: 'Gerilim kontrollü akım kaynağı', en: 'Voltage-controlled current source' },
  category: 'source',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('pos', ['+', '1']), pin('neg', ['-', '2']), pin('cpos', ['c+', '3']), pin('cneg', ['c-', '4'])],
  parameters: [
    numberParam('transconductance', 'S', 'Geçiş iletkenliği. Akım "pos" ucundan kaynağın içinden "neg" ucuna akar.', {
      default: 1e-3,
      aliases: ['gm', 'gain'],
    }),
  ],
  limitations: CONTROLLED_LIMITATIONS,
  validation: CONTROLLED_VALIDATION,
  buildAnalog(ctx: AnalogBuildContext): void {
    ctx.add(
      new Vccs(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('pos'),
        ctx.node('neg'),
        ctx.node('cpos'),
        ctx.node('cneg'),
        ctx.params.num('transconductance'),
        ['pos', 'neg', 'cpos', 'cneg'],
      ),
    );
  },
};

export const cccsModel: ComponentSimulationModel = {
  modelId: 'cccs',
  displayName: { tr: 'Akım kontrollü akım kaynağı', en: 'Current-controlled current source' },
  category: 'source',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('pos', ['+', '1']), pin('neg', ['-', '2'])],
  parameters: [
    numberParam('gain', 'A/A', 'Akım kazancı.', { default: 1 }),
    {
      name: 'controlSource',
      type: 'string',
      required: true,
      description: 'Kontrol akımını taşıyan gerilim kaynağı bileşeninin kimliği.',
    },
  ],
  limitations: CONTROLLED_LIMITATIONS,
  validation: CONTROLLED_VALIDATION,
  buildAnalog(ctx: AnalogBuildContext): void {
    ctx.add(
      new Cccs(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('pos'),
        ctx.node('neg'),
        ctx.params.str('controlSource'),
        ctx.params.num('gain'),
        ['pos', 'neg'],
      ),
    );
  },
};

export const ccvsModel: ComponentSimulationModel = {
  modelId: 'ccvs',
  displayName: { tr: 'Akım kontrollü gerilim kaynağı', en: 'Current-controlled voltage source' },
  category: 'source',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('pos', ['+', '1']), pin('neg', ['-', '2'])],
  parameters: [
    numberParam('transresistance', 'Ω', 'Geçiş direnci.', { default: 1, aliases: ['r', 'gain'] }),
    {
      name: 'controlSource',
      type: 'string',
      required: true,
      description: 'Kontrol akımını taşıyan gerilim kaynağı bileşeninin kimliği.',
    },
  ],
  limitations: CONTROLLED_LIMITATIONS,
  validation: CONTROLLED_VALIDATION,
  buildAnalog(ctx: AnalogBuildContext): void {
    ctx.add(
      new Ccvs(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('pos'),
        ctx.node('neg'),
        ctx.params.str('controlSource'),
        ctx.params.num('transresistance'),
        ['pos', 'neg'],
      ),
    );
  },
};

/* ------------------------------------------------------------------ */
/* Anahtarlar                                                           */
/* ------------------------------------------------------------------ */

const SWITCH_PARAMETERS: ParameterSpec[] = [
  numberParam('onResistance', 'Ω', 'Kapalı kontak direnci.', { default: 0.01, min: 0, exclusiveMin: true, aliases: ['ron'] }),
  numberParam('offResistance', 'Ω', 'Açık kontak direnci.', { default: 1e9, min: 0, exclusiveMin: true, aliases: ['roff'] }),
  ...RATING_PARAMETERS,
];

const SWITCH_LIMITATIONS = [
  'Kontak, iki durumlu sabit dirençle modellenir (varsayılan 10 mΩ kapalı, 1 GΩ açık; yapılandırılabilir).',
  'Kontak sıçraması (bounce), ark ve mekanik gecikme modellenmez.',
];

const SWITCH_VALIDATION = validated(
  'Anahtarlı devrelerin DC ve geçici durum analitik çözümleri',
  DC_LINEAR_TESTS,
  TRANSIENT_TESTS,
);

export const switchSpstModel: ComponentSimulationModel = {
  modelId: 'switch-spst',
  aliases: ['switch', 'slide-switch-spst', 'toggle-switch', 'anahtar'],
  displayName: { tr: 'Anahtar (SPST)', en: 'Switch (SPST)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a', ['1']), pin('b', ['2'])],
  parameters: [booleanParam('closed', 'Anahtar kapalı mı (iletimde).', false), ...SWITCH_PARAMETERS],
  limitations: SWITCH_LIMITATIONS,
  validation: SWITCH_VALIDATION,
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    ctx.add(
      new StateResistor(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('a'),
        ctx.node('b'),
        ctx.state,
        (state) => (stateBoolean(state, params, 'closed') ? on : off),
        ['a', 'b'],
      ),
    );
  },
  describeState(ctx) {
    const closed = stateBoolean(ctx.state, ctx.params, 'closed');
    return { state: { closed }, visual: { switchClosed: closed } };
  },
};

export const pushButtonModel: ComponentSimulationModel = {
  modelId: 'push-button',
  aliases: ['button', 'tactile-button-2pin', 'buton'],
  displayName: { tr: 'Buton (anlık)', en: 'Push button (momentary)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a', ['1']), pin('b', ['2'])],
  parameters: [
    booleanParam('pressed', 'Butona basılı mı.', false),
    booleanParam('normallyClosed', 'Normalde kapalı (NC) kontak.', false),
    ...SWITCH_PARAMETERS,
  ],
  limitations: SWITCH_LIMITATIONS,
  validation: SWITCH_VALIDATION,
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    const normallyClosed = params.bool('normallyClosed');
    ctx.add(
      new StateResistor(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('a'),
        ctx.node('b'),
        ctx.state,
        (state) => (stateBoolean(state, params, 'pressed') !== normallyClosed ? on : off),
        ['a', 'b'],
      ),
    );
  },
  describeState(ctx) {
    const pressed = stateBoolean(ctx.state, ctx.params, 'pressed');
    const closed = pressed !== ctx.params.bool('normallyClosed');
    return { state: { pressed, closed }, visual: { switchClosed: closed } };
  },
};

export const pushButton4PinModel: ComponentSimulationModel = {
  modelId: 'push-button-4pin',
  aliases: ['tactile-button', 'tact-switch', 'tactile-switch-6mm'],
  displayName: { tr: 'Dokunmatik buton (4 bacaklı)', en: 'Tactile push button (4-pin)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a1', ['1']), pin('a2', ['2']), pin('b1', ['3']), pin('b2', ['4'])],
  parameters: [booleanParam('pressed', 'Butona basılı mı.', false), ...SWITCH_PARAMETERS],
  limitations: [...SWITCH_LIMITATIONS, 'a1–a2 ve b1–b2 bacak çiftleri bileşen içinde kalıcı olarak bağlıdır.'],
  validation: SWITCH_VALIDATION,
  internalConnections: () => [
    ['a1', 'a2'],
    ['b1', 'b2'],
  ],
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    ctx.add(
      new StateResistor(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('a1'),
        ctx.node('b1'),
        ctx.state,
        (state) => (stateBoolean(state, params, 'pressed') ? on : off),
        ['a1', 'b1'],
      ),
    );
  },
  describeState(ctx) {
    const pressed = stateBoolean(ctx.state, ctx.params, 'pressed');
    return { state: { pressed, closed: pressed }, visual: { switchClosed: pressed } };
  },
};

export const switchSpdtModel: ComponentSimulationModel = {
  modelId: 'switch-spdt',
  aliases: ['slide-switch', 'slide-switch-spdt', 'toggle-switch-spdt'],
  displayName: { tr: 'Anahtar (SPDT)', en: 'Switch (SPDT)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  // Aç-kapa anahtarı olarak kullanıldığında kontaklardan biri boş kalır.
  pins: [pin('common', ['2', 'c', 'com']), optionalPin('a', ['1', 'nc']), optionalPin('b', ['3', 'no'])],
  parameters: [enumParam('position', ['a', 'b'], 'a', 'Ortak ucun bağlı olduğu konum.'), ...SWITCH_PARAMETERS],
  limitations: SWITCH_LIMITATIONS,
  validation: SWITCH_VALIDATION,
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    ctx.add(
      new StateResistor(
        ctx.elementId('a'),
        ctx.componentId,
        ctx.node('common'),
        ctx.node('a'),
        ctx.state,
        (state) => (stateString(state, params, 'position', 'a') === 'a' ? on : off),
        ['common', 'a'],
      ),
    );
    ctx.add(
      new StateResistor(
        ctx.elementId('b'),
        ctx.componentId,
        ctx.node('common'),
        ctx.node('b'),
        ctx.state,
        (state) => (stateString(state, params, 'position', 'a') === 'b' ? on : off),
        ['common', 'b'],
      ),
    );
  },
  describeState(ctx) {
    const position = stateString(ctx.state, ctx.params, 'position', 'a');
    return { state: { position }, visual: { switchClosed: position === 'b' } };
  },
};

export const BASIC_MODELS: ComponentSimulationModel[] = [
  groundModel,
  junctionModel,
  jumperWireModel,
  ...breadboardModels,
  resistorModel,
  capacitorModel,
  inductorModel,
  potentiometerModel,
  batteryModel,
  dcVoltageSourceModel,
  voltageSourceGenericModel,
  acVoltageSourceModel,
  functionGeneratorModel,
  dcCurrentSourceModel,
  currentSourceGenericModel,
  vcvsModel,
  vccsModel,
  cccsModel,
  ccvsModel,
  switchSpstModel,
  pushButtonModel,
  pushButton4PinModel,
  switchSpdtModel,
];
