/**
 * Sensör ve çıkış bileşeni modelleri: fotodirenç, NTC termistör, LM35 / TMP36
 * sıcaklık sensörleri, DC motor, aktif buzzer, röle, yedi parçalı gösterge,
 * ULN2003A Darlington dizisi ve CV/CC laboratuvar güç kaynağı.
 *
 * Sensör modelleri çevresel girişi (sıcaklık, aydınlık) AÇIKÇA ister; giriş
 * verilmezse okuma uydurulmaz, hata bildirilir. Varsayılan parametreler genel
 * (belirli bir parçayı temsil etmeyen) tipik büyüklüklerdir.
 */

import type { ParameterMap } from '../../shared/types.ts';
import { Bjt } from '../elements/bjt.ts';
import { Diode } from '../elements/diode.ts';
import { DcMotor, MOTOR_TORQUE_SPEED_SCALE, RailLimitedSource, RegulatedSupply } from '../elements/electromech.ts';
import { Relay } from '../elements/hybrid.ts';
import { Resistor, StateResistor } from '../elements/passive.ts';
import type { AnalogBuildContext, ComponentSimulationModel, ParamReader } from '../types.ts';
import { ParameterError } from '../types.ts';
import { RATING_PARAMETERS, booleanParam, clamp, numberParam, pin, stateBoolean, stateNumber, validated } from './helpers.ts';
import { buildDiode, ledIntensity, ledJunction } from './semiconductors.ts';

const SENSOR_TESTS = 'tests/models/sensors.test.ts';
const OUTPUT_TESTS = 'tests/models/outputs.test.ts';

/* ------------------------------------------------------------------ */
/* Fotodirenç ve termistör                                               */
/* ------------------------------------------------------------------ */

/** Fotodirenç: R(E) = R₁₀·(10 lx / E)^γ, [R_en az, R_karanlık] aralığına sınırlanır. */
export function photoresistorResistance(lux: number, params: ParamReader): number {
  const dark = params.num('darkResistance');
  if (!(lux > 0)) return dark;
  const value = params.num('resistanceAt10Lux') * Math.pow(10 / lux, params.num('gamma'));
  return clamp(value, params.num('minResistance'), dark);
}

export const photoresistorModel: ComponentSimulationModel = {
  modelId: 'photoresistor',
  aliases: ['ldr', 'photocell', 'gl5528', 'light-dependent-resistor'],
  displayName: { tr: 'Fotodirenç (LDR)', en: 'Photoresistor (LDR)' },
  category: 'sensor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
  parameters: [
    numberParam('resistanceAt10Lux', 'Ω', '10 lüks aydınlıktaki direnç.', { default: 10e3, min: 0, exclusiveMin: true }),
    numberParam('gamma', '', 'Duyarlılık üssü γ (log R – log E eğimi).', { default: 0.7, min: 0, exclusiveMin: true }),
    numberParam('darkResistance', 'Ω', 'Karanlık direnci (üst sınır).', { default: 1e6, min: 0, exclusiveMin: true }),
    numberParam('minResistance', 'Ω', 'En küçük direnç (alt sınır).', { default: 100, min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Statik güç yasası modeli R = R₁₀·(10/E)^γ. Tepki süresi (ışık geçmişi), spektral duyarlılık ve sıcaklık ' +
      'bağımlılığı modellenmez.',
    'Aydınlık şiddeti (lüks) çevresel giriş olarak verilmelidir; verilmezse simülasyon hata döndürür.',
  ],
  validation: validated('Güç yasası direnç değeri ve gerilim bölücü çıkışının analitik karşılaştırması', SENSOR_TESTS),
  environmentInputs: ['illuminanceLux'],
  buildAnalog(ctx: AnalogBuildContext): void {
    const environment = ctx.environment.illuminanceLux;
    const resistanceOf = (state: ParameterMap): number => {
      const lux = typeof state.illuminanceLux === 'number' ? state.illuminanceLux : (environment ?? Number.NaN);
      // Geçersiz giriş NaN döndürür: kurulumda parametre hatası, çalışma sırasında değişiklik yok sayılır.
      return Number.isFinite(lux) && lux >= 0 ? photoresistorResistance(lux, ctx.params) : Number.NaN;
    };
    ctx.add(new StateResistor(ctx.elementId(), ctx.componentId, ctx.node('a'), ctx.node('b'), ctx.state, resistanceOf, ['a', 'b']));
  },
  describeState(ctx) {
    const voltage = (ctx.pinVoltages.a ?? 0) - (ctx.pinVoltages.b ?? 0);
    const current = ctx.pinCurrents.a ?? 0;
    return { quantities: { resistance: Math.abs(current) > 1e-18 ? voltage / current : Number.NaN } };
  },
};

/** NTC termistör (β modeli): R(T) = R₀·exp(β·(1/T − 1/T₀)), T kelvin. */
export function thermistorResistance(temperatureC: number, params: ParamReader): number {
  const reference = params.num('referenceTemperature') + 273.15;
  const kelvin = temperatureC + 273.15;
  if (!(kelvin > 0)) throw new ParameterError('temperatureC', temperatureC, 'Sıcaklık mutlak sıfırın üzerinde olmalı.');
  return params.num('resistance25') * Math.exp(params.num('beta') * (1 / kelvin - 1 / reference));
}

export const thermistorModel: ComponentSimulationModel = {
  modelId: 'thermistor',
  aliases: ['ntc', 'thermistor-ntc', 'ntc-10k'],
  displayName: { tr: 'NTC termistör', en: 'NTC thermistor' },
  category: 'sensor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
  parameters: [
    numberParam('resistance25', 'Ω', 'Referans sıcaklıktaki direnç R₀.', { default: 10e3, min: 0, exclusiveMin: true, aliases: ['r25', 'r0'] }),
    numberParam('beta', 'K', 'β sabiti.', { default: 3950, min: 0, exclusiveMin: true }),
    numberParam('referenceTemperature', '°C', 'Referans sıcaklık T₀.', { default: 25 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'β modeli (tek parametreli): geniş sıcaklık aralığında Steinhart–Hart modeline göre hata artar.',
    'Kendi kendine ısınma ve ısıl zaman sabiti modellenmez: bileşen sıcaklığı çevresel giriştir ' +
      '(bileşene özel "temperatureC", yoksa ortam sıcaklığı).',
  ],
  validation: validated('β denklemi direnç değerleri ve gerilim bölücü çıkışının analitik karşılaştırması', SENSOR_TESTS),
  environmentInputs: ['temperatureC'],
  buildAnalog(ctx: AnalogBuildContext): void {
    const environment = ctx.environment.temperatureC;
    const resistanceOf = (state: ParameterMap): number =>
      thermistorResistance(typeof state.temperatureC === 'number' ? state.temperatureC : environment, ctx.params);
    ctx.add(new StateResistor(ctx.elementId(), ctx.componentId, ctx.node('a'), ctx.node('b'), ctx.state, resistanceOf, ['a', 'b']));
  },
  describeState(ctx) {
    const voltage = (ctx.pinVoltages.a ?? 0) - (ctx.pinVoltages.b ?? 0);
    const current = ctx.pinCurrents.a ?? 0;
    return { quantities: { resistance: Math.abs(current) > 1e-18 ? voltage / current : Number.NaN } };
  },
};

/* ------------------------------------------------------------------ */
/* Sıcaklık sensörleri                                                   */
/* ------------------------------------------------------------------ */

function temperatureSensorModel(options: {
  modelId: string;
  aliases: string[];
  name: { tr: string; en: string };
  offset: number;
  minSupply: number;
  quiescent: number;
  note: string;
}): ComponentSimulationModel {
  const transfer = (temperatureC: number, params: ParamReader): number => params.num('offset') + params.num('scale') * temperatureC;
  return {
    modelId: options.modelId,
    aliases: options.aliases,
    displayName: options.name,
    category: 'sensor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins: [pin('vs', ['1', '+vs', 'vcc', 'v+'], 'power'), pin('out', ['2', 'vout', 'output']), pin('gnd', ['3', 'GND'], 'ground')],
    parameters: [
      numberParam('scale', 'V/°C', 'Ölçek katsayısı.', { default: 0.01 }),
      numberParam('offset', 'V', '0 °C çıkış gerilimi.', { default: options.offset }),
      numberParam('outputResistance', 'Ω', 'Çıkış direnci.', { default: 1, min: 0, exclusiveMin: true }),
      numberParam('headroom', 'V', 'Çıkışın besleme gerilimine en fazla yaklaşabildiği fark.', { default: 1, min: 0 }),
      numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: options.minSupply, min: 0 }),
      numberParam('quiescentCurrent', 'A', 'Durgun besleme akımı.', { default: options.quiescent, min: 0 }),
    ],
    limitations: [
      'İdeal doğrusal aktarım işlevi V = ofset + ölçek·T; doğruluk hatası, doğrusal olmama, kendi kendine ısınma ve ' +
        'ısıl zaman sabiti modellenmez.',
      'Çıkış 0 V ile (besleme − boşluk) arasına sınırlanır; negatif sıcaklık için gereken negatif çıkış üretilemez. ' +
        'Çıkışın akım yutma kapasitesi sınırı modellenmez.',
      options.note,
    ],
    validation: validated('Aktarım işlevi, besleme sınırı ve yük altında çıkış gerilimi analitik karşılaştırması', SENSOR_TESTS),
    environmentInputs: ['temperatureC'],
    buildAnalog(ctx: AnalogBuildContext): void {
      const params = ctx.params;
      const environment = ctx.environment.temperatureC;
      const targetOf = (state: ParameterMap): number =>
        transfer(typeof state.temperatureC === 'number' ? state.temperatureC : environment, params);
      ctx.add(
        new RailLimitedSource(
          ctx.elementId(),
          ctx.componentId,
          [ctx.node('out'), ctx.node('vs'), ctx.node('gnd')],
          ['out', 'vs', 'gnd'],
          {
            target: targetOf(ctx.state),
            outputResistance: params.num('outputResistance'),
            headroom: params.num('headroom'),
            quiescentCurrent: params.num('quiescentCurrent'),
            minSupply: params.num('minSupply'),
          },
          targetOf,
        ),
      );
    },
    describeState(ctx) {
      const output = (ctx.pinVoltages.out ?? 0) - (ctx.pinVoltages.gnd ?? 0);
      const scale = ctx.params.num('scale');
      return {
        quantities: { outputVoltage: output, indicatedTemperatureC: scale !== 0 ? (output - ctx.params.num('offset')) / scale : Number.NaN },
        state: { powered: ctx.quantities.powered === 1, limited: ctx.quantities.limited === 1 },
      };
    },
  };
}

export const lm35Model = temperatureSensorModel({
  modelId: 'lm35',
  aliases: ['lm35dz', 'lm35-temperature-sensor'],
  name: { tr: 'LM35 sıcaklık sensörü', en: 'LM35 temperature sensor' },
  offset: 0,
  minSupply: 4,
  quiescent: 60e-6,
  note: 'LM35: 10 mV/°C, 0 °C\'de 0 V; besleme 4 V ve üzeri (veri sayfası tipik değerleri).',
});

export const tmp36Model = temperatureSensorModel({
  modelId: 'tmp36',
  aliases: ['tmp36gz', 'tmp36-temperature-sensor'],
  name: { tr: 'TMP36 sıcaklık sensörü', en: 'TMP36 temperature sensor' },
  offset: 0.5,
  minSupply: 2.7,
  quiescent: 50e-6,
  note: 'TMP36: 10 mV/°C, 0 °C\'de 500 mV (25 °C\'de 750 mV); besleme 2,7 V ve üzeri (veri sayfası tipik değerleri).',
});

/* ------------------------------------------------------------------ */
/* DC motor, buzzer, röle                                                */
/* ------------------------------------------------------------------ */

/** Sabit torklu motorda milin dönmediği kabul edilen hız sınırı (rad/s): tanh yumuşatma bölgesi. */
const STALL_SPEED = 3 * MOTOR_TORQUE_SPEED_SCALE;

export const dcMotorModel: ComponentSimulationModel = {
  modelId: 'dc-motor',
  aliases: ['motor-dc', 'motor', 'hobby-motor'],
  displayName: { tr: 'DC motor (fırçalı)', en: 'DC motor (brushed)' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'physically-parameterized',
  pins: [pin('pos', ['a', '+', '1', 'm+']), pin('neg', ['b', '-', '2', 'm-'])],
  parameters: [
    numberParam('resistance', 'Ω', 'Armatür direnci.', { default: 5, min: 0, exclusiveMin: true }),
    numberParam('inductance', 'H', 'Armatür endüktansı.', { default: 2e-3, min: 0 }),
    numberParam('torqueConstant', 'N·m/A', 'Tork sabiti k_t.', { default: 5.5e-3, min: 0, exclusiveMin: true, aliases: ['kt'] }),
    numberParam('backEmfConstant', 'V·s/rad', 'Zıt EMK sabiti k_e (verilmezse k_t).', { min: 0, exclusiveMin: true, aliases: ['ke'] }),
    numberParam('inertia', 'kg·m²', 'Rotor eylemsizlik momenti.', { default: 2e-6, min: 0 }),
    numberParam('viscousFriction', 'N·m·s/rad', 'Viskoz sürtünme katsayısı.', { default: 5e-7, min: 0 }),
    numberParam('loadTorque', 'N·m', 'Mile uygulanan, harekete karşı koyan sabit yük torku.', { default: 0, min: 0 }),
    numberParam('frictionTorque', 'N·m', 'Motorun kendi sabit (Coulomb) sürtünme torku: boşta akımı I₀ = T_s / k_t belirler.', { default: 0, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Doğrusal armatür modeli (R, L, zıt EMK) + tek eylemsizlikli mekanik denklem. Fırça gerilim düşümü, komütasyon ' +
      'dalgalanması, manyetik doyma ve sıcaklık etkileri modellenmez.',
    'Sabit yük ve sürtünme torku (T_yük + T_s)·tanh(ω / 1 rad/s) biçiminde yumuşatılmıştır: kilitli (yükü torkundan büyük) ' +
      'motor tam durmaz, birkaç rad/s\'nin altında kalır; bu bölge "kilitli rotor" olarak bildirilir ve hız 0 gösterilir. ' +
      'Durma sürtünmesi ayrıca modellenmez.',
    'Varsayılan parametreler küçük bir hobi motoru mertebesindedir; belirli bir motoru temsil etmez.',
  ],
  validation: validated('Kararlı durum hızı/akımı, sabit yük torku ve kilitli rotor, ikinci derece basamak yanıtının kapalı biçimli çözümü', OUTPUT_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const torqueConstant = params.num('torqueConstant');
    ctx.add(
      new DcMotor(
        ctx.elementId(),
        ctx.componentId,
        ctx.node('pos'),
        ctx.node('neg'),
        {
          resistance: params.num('resistance'),
          inductance: params.num('inductance'),
          torqueConstant,
          backEmfConstant: params.numOr('backEmfConstant', torqueConstant),
          inertia: params.num('inertia'),
          viscousFriction: params.num('viscousFriction'),
          loadTorque: params.num('loadTorque'),
          frictionTorque: params.num('frictionTorque'),
        },
        ['pos', 'neg'],
      ),
    );
  },
  describeState(ctx) {
    const speed = ctx.quantities.speed ?? 0;
    // Sabit tork (yük + sürtünme) tanh ile yumuşatıldığından, torku yenemeyen motor tam durmak yerine
    // yumuşatma bölgesinde (|ω| < 3 rad/s) kalır: bu bölge "mil dönmüyor" sayılır.
    const resisting = ctx.params.num('loadTorque') + ctx.params.num('frictionTorque');
    const held = resisting > 0 && Math.abs(speed) < STALL_SPEED;
    const shown = held ? 0 : speed;
    const direction: -1 | 0 | 1 = Math.abs(shown) < 1e-3 ? 0 : shown > 0 ? 1 : -1;
    const stalled = held && Math.abs(ctx.pinCurrents.pos ?? 0) > 1e-3;
    return { state: { running: direction !== 0, stalled }, visual: { motorSpeed: shown, motorDirection: direction } };
  },
};

export const buzzerModel: ComponentSimulationModel = {
  modelId: 'buzzer',
  aliases: ['buzzer-active', 'active-buzzer'],
  displayName: { tr: 'Buzzer (aktif)', en: 'Buzzer (active)' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('pos', ['+', '1', 'a']), pin('neg', ['-', '2', 'b'])],
  parameters: [
    numberParam('ratedVoltage', 'V', 'Anma gerilimi.', { default: 5, min: 0, exclusiveMin: true }),
    numberParam('ratedCurrent', 'A', 'Anma gerilimindeki akım.', { default: 0.03, min: 0, exclusiveMin: true }),
    numberParam('minimumVoltage', 'V', 'Ses üretimi için en düşük gerilim.', { default: 3, min: 0 }),
    numberParam('frequency', 'Hz', 'Ses frekansı (iç osilatör).', { default: 2300, min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Elektriksel olarak sabit direnç (R = V_anma / I_anma); iç osilatör akım dalgalanması ve piezo kapasitesi modellenmez.',
    'Ses durumu yalnızca bir eşik karşılaştırmasıdır (artı uç gerilimi ≥ en düşük gerilim); ses düzeyi hesaplanmaz.',
    'Pasif (dış işaretle sürülen) buzzer bu modelin kapsamında değildir.',
  ],
  validation: validated('Anma akımı ve ses eşiği durum testleri', OUTPUT_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    ctx.add(
      new Resistor(ctx.elementId(), ctx.componentId, ctx.node('pos'), ctx.node('neg'), ctx.params.num('ratedVoltage') / ctx.params.num('ratedCurrent'), ['pos', 'neg']),
    );
  },
  describeState(ctx) {
    const voltage = (ctx.pinVoltages.pos ?? 0) - (ctx.pinVoltages.neg ?? 0);
    const active = voltage >= ctx.params.num('minimumVoltage');
    return {
      state: { sounding: active },
      visual: active ? { buzzerActive: true, buzzerFrequency: ctx.params.num('frequency') } : { buzzerActive: false },
    };
  },
};

export const relayModel: ComponentSimulationModel = {
  modelId: 'relay',
  aliases: ['relay-spdt', 'relay-5v', 'srd-05vdc'],
  displayName: { tr: 'Röle (SPDT)', en: 'Relay (SPDT)' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('coil1', ['a1', 'coil+', '1']), pin('coil2', ['a2', 'coil-', '2']), pin('com', ['c', 'common', '3']), pin('no', ['4', 'normally-open']), pin('nc', ['5', 'normally-closed'])],
  parameters: [
    numberParam('coilResistance', 'Ω', 'Bobin direnci.', { default: 70, min: 0, exclusiveMin: true }),
    numberParam('coilInductance', 'H', 'Bobin endüktansı.', { default: 0.05, min: 0 }),
    numberParam('pickupVoltage', 'V', 'Çekme gerilimi (kontak bu bobin geriliminde konum değiştirir).', { default: 3.75, min: 0, exclusiveMin: true }),
    numberParam('dropoutVoltage', 'V', 'Bırakma gerilimi.', { default: 0.5, min: 0 }),
    numberParam('operateTime', 's', 'Çekme gecikmesi.', { default: 0, min: 0 }),
    numberParam('releaseTime', 's', 'Bırakma gecikmesi.', { default: 0, min: 0 }),
    numberParam('contactResistance', 'Ω', 'Kapalı kontak direnci.', { default: 0.05, min: 0, exclusiveMin: true }),
    numberParam('openResistance', 'Ω', 'Açık kontak direnci.', { default: 1e9, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    'Bobin seri R–L; kontak, bobin akımı eşiklerine (çekme/bırakma gerilimi ÷ bobin direnci) göre histerezisli ' +
      'ideal anahtardır. Kontak sıçraması, ark ve mekanik dinamik modellenmez.',
    'Varsayılanlar 5 V bobinli genel bir röle mertebesindedir (bobin endüktansı tipik olarak veri sayfalarında verilmez; ' +
      'varsayılan değer örnek amaçlıdır).',
  ],
  validation: validated('Çekme/bırakma eşikleri, kontak konumları ve bobin akımı zaman sabiti (L/R) analitik çözümleri', OUTPUT_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const coilResistance = params.num('coilResistance');
    if (params.num('dropoutVoltage') > params.num('pickupVoltage')) {
      throw new ParameterError('dropoutVoltage', params.num('dropoutVoltage'), 'Bırakma gerilimi çekme geriliminden büyük olamaz.');
    }
    ctx.add(
      new Relay(
        ctx.elementId(),
        ctx.componentId,
        [ctx.node('coil1'), ctx.node('coil2'), ctx.node('com'), ctx.node('no'), ctx.node('nc')],
        ['coil1', 'coil2', 'com', 'no', 'nc'],
        {
          coilResistance,
          coilInductance: params.num('coilInductance'),
          pickupCurrent: params.num('pickupVoltage') / coilResistance,
          dropoutCurrent: params.num('dropoutVoltage') / coilResistance,
          operateTime: params.num('operateTime'),
          releaseTime: params.num('releaseTime'),
          contactResistance: params.num('contactResistance'),
          openResistance: params.num('openResistance'),
        },
      ),
    );
  },
  describeState(ctx) {
    const relay = ctx.elements.find((element): element is Relay => element instanceof Relay);
    const energized = relay?.energized === true;
    return { state: { energized, contact: energized ? 'no' : 'nc' }, visual: { relayEnergized: energized, switchClosed: energized } };
  },
};

/* ------------------------------------------------------------------ */
/* Yedi parçalı gösterge                                                 */
/* ------------------------------------------------------------------ */

const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;

/** Parça deseni (a..g) → karakter. */
export const SEGMENT_PATTERNS: Record<string, string> = {
  abcdef: '0',
  bc: '1',
  abdeg: '2',
  abcdg: '3',
  bcfg: '4',
  acdfg: '5',
  acdefg: '6',
  abc: '7',
  abcdefg: '8',
  abcdfg: '9',
  abcefg: 'A',
  cdefg: 'b',
  adef: 'C',
  bcdeg: 'd',
  adefg: 'E',
  aefg: 'F',
  acdef: 'G',
  bcefg: 'H',
  bcde: 'J',
  def: 'L',
  ceg: 'n',
  cdeg: 'o',
  abefg: 'P',
  eg: 'r',
  defg: 't',
  bcdef: 'U',
  cde: 'u',
  bcdfg: 'y',
  cefg: 'h',
  deg: 'c',
  g: '-',
  d: '_',
  a: '¯',
  abfg: '°',
  '': ' ',
};

export const sevenSegmentModel: ComponentSimulationModel = {
  modelId: 'seven-segment',
  aliases: ['7-segment', 'seven-segment-display', 'seven-segment-common-cathode', 'seven-segment-common-anode'],
  displayName: { tr: 'Yedi parçalı gösterge', en: 'Seven-segment display' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [
    pin('a', ['7']),
    pin('b', ['6']),
    pin('c', ['4']),
    pin('d', ['2']),
    pin('e', ['1']),
    pin('f', ['9']),
    pin('g', ['10']),
    pin('dp', ['5', 'dot']),
    pin('com', ['com1', '3', 'common']),
    pin('com2', ['8']),
  ],
  // Akım sınırı parça başınadır; ortak uçlar yanan bütün parçaların toplamını taşır.
  currentRatingPins: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'],
  parameters: [
    {
      name: 'commonType',
      type: 'enum',
      values: ['cathode', 'anode'],
      description: 'Ortak uç türü. Verilmezse tanım kimliğinden çıkarılır (…common-anode), o da yoksa ortak katot.',
    },
    numberParam('forwardVoltage', 'V', 'Parça ileri gerilimi (anma akımında).', { default: 2.0, min: 0, exclusiveMin: true }),
    numberParam('forwardCurrent', 'A', 'Parça anma akımı; normalize parlaklığın referansıdır.', { default: 0.02, min: 0, exclusiveMin: true }),
    numberParam('n', '', 'Emisyon katsayısı.', { default: 2, min: 0, exclusiveMin: true }),
    numberParam('rs', 'Ω', 'Parça seri direnci.', { default: 8, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Her parça bağımsız bir LED\'dir (LED modeliyle aynı varsayımlar: parlaklık = clamp(I / I_anma, 0, 1)).',
    'Gösterilen karakter, parlaklığı %10\'un üzerindeki parçaların deseninden çözülür; yalnızca 0–9, A–F ve "-" tanınır.',
    'Bacak numaraları yaygın 10 bacaklı tek haneli kılıf dizilimine göredir; farklı kılıflar için bileşen tanımının ' +
      'bacak eşlemesi kullanılmalıdır.',
  ],
  validation: validated('Parça akımları (Lambert W analitik çözümü), ortak anot/katot ve karakter çözme testleri', OUTPUT_TESTS),
  internalConnections: () => [['com', 'com2']],
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const commonAnode = params.has('commonType') ? params.str('commonType') === 'anode' : ctx.definitionId.toLowerCase().includes('anode');
    const { parameters, rs } = ledJunction(params.num('forwardVoltage'), params.num('forwardCurrent'), params.num('n'), params.num('rs'));
    const common = ctx.node('com');
    for (const segment of SEGMENTS) {
      if (!ctx.isConnected(segment)) continue;
      const node = ctx.node(segment);
      if (commonAnode) buildDiode(ctx, segment, common, node, parameters, rs, ['com', segment]);
      else buildDiode(ctx, segment, node, common, parameters, rs, [segment, 'com']);
    }
  },
  describeState(ctx) {
    const nominal = ctx.params.num('forwardCurrent');
    const segments: Record<string, number> = {};
    let pattern = '';
    for (const segment of SEGMENTS) {
      const intensity = ledIntensity(Math.abs(ctx.pinCurrents[segment] ?? 0), nominal);
      segments[segment] = intensity;
      if (segment !== 'dp' && intensity > 0.1) pattern += segment;
    }
    return {
      state: { character: SEGMENT_PATTERNS[pattern] ?? '?', decimalPoint: (segments.dp ?? 0) > 0.1 },
      visual: { segments },
    };
  },
};

/* ------------------------------------------------------------------ */
/* ULN2003A                                                              */
/* ------------------------------------------------------------------ */

/** ULN2003A (7 kanal) ve ULN2803A (8 kanal): aynı kanal yapısı, farklı kanal sayısı ve bacak dizilimi. */
function darlingtonArrayModel(options: { modelId: string; aliases: string[]; name: { tr: string; en: string }; channels: number; source: string }): ComponentSimulationModel {
  const CHANNELS = options.channels;
  const PINS = CHANNELS * 2 + 2;
  return {
  modelId: options.modelId,
  aliases: options.aliases,
  displayName: options.name,
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'physically-parameterized',
  pins: [
    ...Array.from({ length: CHANNELS }, (_, k) => pin(`in${k + 1}`, [`${k + 1}B`, `${k + 1}`])),
    pin('gnd', ['E', `${CHANNELS + 1}`, 'GND'], 'ground'),
    pin('com', [`${CHANNELS + 2}`, 'COM']),
    ...Array.from({ length: CHANNELS }, (_, k) => pin(`out${k + 1}`, [`${k + 1}C`, `${PINS - k}`])),
  ],
  parameters: [
    numberParam('bf', '', 'Her transistörün ileri akım kazancı.', { default: 100, min: 0, exclusiveMin: true }),
    numberParam('is', 'A', 'Transistör doyma akımı.', { default: 1e-14, min: 0, exclusiveMin: true }),
    numberParam('inputResistance', 'Ω', 'Giriş seri taban direnci.', { default: 2700, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    'Her kanal veri sayfası eşdeğer şemasındaki yapıyla kurulur: 2,7 kΩ giriş direnci, 7,2 kΩ ve 3 kΩ taban–yayıcı ' +
      'dirençleri, iki NPN transistör (Darlington) ve çıkıştan COM bacağına serbest geçiş diyodu.',
    'Transistörler genel Gummel–Poon parametreleriyle modellenir (üretici modeli değildir): doyma gerilimi ve akım ' +
      'kazancı yaklaşık değerlerdir; anahtarlama süreleri, kanal arası etkileşim ve ısıl sınırlar modellenmez.',
    'Yalnızca bağlı kanallar kurulur.',
  ],
  validation: validated('Giriş akımı, Darlington doyma gerilimi aralığı ve endüktif yükte serbest geçiş diyodu testleri', OUTPUT_TESTS),
  ratings: {
    maxVoltage: 50,
    source: 'Texas Instruments ULN2003A veri sayfası: en yüksek toplayıcı–yayıcı gerilimi 50 V, kanal başına en yüksek toplayıcı akımı 500 mA',
  },
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const ground = ctx.node('gnd');
    const comConnected = ctx.isConnected('com');
    // Eklem kapasiteleri ve geçiş süreleri tipik küçük sinyal mertebesindedir: anahtarlama geçişini
    // (cebirsel sıçrama yerine) sonlu süreli yapar.
    const transistor = { is: params.num('is'), bf: params.num('bf'), br: 1, vaf: 100, cje: 2e-11, cjc: 1e-11, tf: 1e-9, tr: 1e-7 };
    for (let k = 1; k <= CHANNELS; k++) {
      const input = `in${k}`;
      const output = `out${k}`;
      if (!ctx.isConnected(input) && !ctx.isConnected(output)) continue;
      const base1 = ctx.internalNode(`ch${k}.b1`);
      const base2 = ctx.internalNode(`ch${k}.b2`);
      const out = ctx.node(output);
      ctx.add(new Resistor(ctx.elementId(`ch${k}.rin`), ctx.componentId, ctx.node(input), base1, params.num('inputResistance'), [input, null]));
      ctx.add(new Resistor(ctx.elementId(`ch${k}.r1`), ctx.componentId, base1, base2, 7200, [null, null]));
      ctx.add(new Resistor(ctx.elementId(`ch${k}.r2`), ctx.componentId, base2, ground, 3000, [null, 'gnd']));
      ctx.add(new Bjt(ctx.elementId(`ch${k}.q1`), ctx.componentId, out, base1, base2, 1, transistor, [output, null, null]));
      // Çıkış transistörünün yayıcı direnci: V_CE(sat) akımla veri sayfasındaki kadar artar (TI SLRS027: 100 mA'de 0,9 V, 350 mA'de 1,2 V).
      const inner = ctx.internalNode(`ch${k}.e2`);
      ctx.add(new Resistor(ctx.elementId(`ch${k}.re`), ctx.componentId, inner, ground, 1, [null, 'gnd']));
      ctx.add(new Bjt(ctx.elementId(`ch${k}.q2`), ctx.componentId, out, base2, inner, 1, transistor, [output, null, null]));
      if (comConnected) {
        ctx.add(new Diode(ctx.elementId(`ch${k}.d`), ctx.componentId, out, ctx.node('com'), { is: 1e-12, n: 1.5 }, [output, 'com']));
      }
    }
  },
  describeState(ctx) {
    const state: Record<string, string | number | boolean> = {};
    for (let k = 1; k <= CHANNELS; k++) {
      const current = ctx.pinCurrents[`out${k}`];
      if (current !== undefined && (ctx.pinVoltages[`out${k}`] !== undefined)) state[`ch${k}.on`] = current > 1e-4;
    }
    return { state };
  },
  checkRatings(ctx) {
    // Kanal başına toplayıcı akımı sınırı (toprak bacağı tüm kanalların toplamını taşır; ayrıca denetlenmez).
    for (let k = 1; k <= CHANNELS; k++) {
      const current = ctx.pinCurrents[`out${k}`] ?? 0;
      if (current > 0.5 * (1 + 1e-9)) {
        ctx.diagnostics.add('ELEC_OVERCURRENT', {
          params: { componentId: ctx.componentId, value: `${Number(current.toPrecision(3))} A (kanal ${k})`, limit: '500 mA' },
          componentIds: [ctx.componentId],
          time: ctx.time,
          dedupeKey: `uln|${ctx.componentId}|${k}`,
        });
      }
    }
  },
};
}

export const uln2003Model = darlingtonArrayModel({
  modelId: 'uln2003a',
  aliases: ['uln2003', 'uln2003an', 'uln2003apg'],
  name: { tr: 'ULN2003A Darlington dizisi', en: 'ULN2003A Darlington array' },
  channels: 7,
  source: 'Texas Instruments ULN2003A veri sayfası: en yüksek toplayıcı–yayıcı gerilimi 50 V, kanal başına en yüksek toplayıcı akımı 500 mA',
});

export const uln2803Model = darlingtonArrayModel({
  modelId: 'uln2803a',
  aliases: ['uln2803', 'uln2803an', 'uln2803apg'],
  name: { tr: 'ULN2803A Darlington dizisi (8 kanal)', en: 'ULN2803A Darlington array (8 channels)' },
  channels: 8,
  source: 'Texas Instruments ULN2803A veri sayfası: en yüksek toplayıcı–yayıcı gerilimi 50 V, kanal başına en yüksek toplayıcı akımı 500 mA',
});

/* ------------------------------------------------------------------ */
/* Laboratuvar güç kaynağı                                               */
/* ------------------------------------------------------------------ */

export const labPowerSupplyModel: ComponentSimulationModel = {
  modelId: 'lab-power-supply',
  aliases: ['power-supply', 'bench-power-supply', 'dc-power-supply'],
  displayName: { tr: 'Laboratuvar güç kaynağı (CV/CC)', en: 'Laboratory power supply (CV/CC)' },
  category: 'instrument',
  domain: 'instrument',
  capability: 'validated-simplified',
  fidelity: 'ideal',
  pins: [pin('pos', ['+', '1', 'out+']), pin('neg', ['-', '2', 'out-'])],
  parameters: [
    numberParam('voltage', 'V', 'Gerilim ayarı.', { default: 5, min: 0, aliases: ['v'] }),
    numberParam('currentLimit', 'A', 'Akım sınırı.', { default: 1, min: 0, exclusiveMin: true, aliases: ['ilimit'] }),
    booleanParam('enabled', 'Çıkış etkin.', true),
  ],
  limitations: [
    'İdeal sabit gerilim / sabit akım karakteristiği (tamamlayıcılık koşulu). Çıkış kapasitesi, geçiş yanıtı, ' +
      'regülasyon hatası ve dalgalanma modellenmez.',
    'Sabit gerilim kipinde kaynak akım da yutabilir (ideal kaynak); gerçek tek çeyrekli kaynaklar akım yutmaz.',
  ],
  validation: validated('CV ve CC bölgeleri, geçiş noktası ve çıkış kapalı durumunun analitik çözümleri', 'tests/instruments/instruments.test.ts'),
  sourceTerminals: ['pos', 'neg'],
  buildAnalog(ctx: AnalogBuildContext): void {
    const read = (state: ParameterMap) => ({
      voltage: stateNumber(state, ctx.params, 'voltage', 5),
      currentLimit: stateNumber(state, ctx.params, 'currentLimit', 1),
      enabled: stateBoolean(state, ctx.params, 'enabled'),
    });
    ctx.add(new RegulatedSupply(ctx.elementId(), ctx.componentId, ctx.node('pos'), ctx.node('neg'), read(ctx.state), ['pos', 'neg'], read));
  },
  describeState(ctx) {
    const supply = ctx.elements.find((element): element is RegulatedSupply => element instanceof RegulatedSupply);
    const constantCurrent = ctx.quantities.constantCurrent === 1;
    return {
      quantities: { setVoltage: supply?.voltage ?? 0, currentLimit: supply?.currentLimit ?? 0 },
      state: { mode: supply?.enabled === false ? 'OFF' : constantCurrent ? 'CC' : 'CV', enabled: supply?.enabled !== false },
    };
  },
};

export const DEVICE_MODELS: ComponentSimulationModel[] = [
  photoresistorModel,
  thermistorModel,
  lm35Model,
  tmp36Model,
  dcMotorModel,
  buzzerModel,
  relayModel,
  sevenSegmentModel,
  uln2003Model,
  uln2803Model,
  labPowerSupplyModel,
];
