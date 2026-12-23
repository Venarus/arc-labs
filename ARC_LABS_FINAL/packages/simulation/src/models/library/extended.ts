/**
 * Genişletilmiş bileşen modelleri (Arc Labs 0.11): köprü doğrultucu, direnç ağı, DIP anahtar,
 * döner kodlayıcı, pasif buzzer, PTC termistör, fotodiyot, optokuplör, JFET, tristör, triyak,
 * servo, tek kutuplu adım motoru, HD44780 karakter LCD, ultrasonik mesafe sensörü, Hall
 * sensörü, PIR ve kızılötesi alıcı modülleri, toprak nemi sensörü ile tezgâha konan multimetre
 * ve osiloskop.
 *
 * Hepsi basitleştirilmiş eğitim modelleridir: parçanın temel davranışını ve uçlarındaki
 * elektriksel yükü verir, veri sayfasındaki bütün etkileri içermez. Varsayılan parametreler
 * yaygın parçaların veri sayfalarındaki tipik değerlerin mertebesindedir; üretici doğrulamalı
 * model değildir. Sınırlamalar her modelin `limitations` alanında yazılıdır.
 */

import type { DigitalBuildContext } from '../../digital/buildContext.ts';
import { Hd44780 } from '../../digital/hd44780.ts';
import type { ParameterMap } from '../../shared/types.ts';
import type { ElementProbe, LoadContext } from '../../solver/circuit.ts';
import { SensorOutput, ServoMotor, StepperRotor, Thyristor, UltrasonicRanger, VoltageObserver } from '../elements/behavioral.ts';
import type { SensorDrive } from '../elements/behavioral.ts';
import { Bjt } from '../elements/bjt.ts';
import { Diode } from '../elements/diode.ts';
import { METER_MODES, Multimeter, Oscilloscope, isMeterMode, scopeSettingsFrom } from '../elements/meters.ts';
import { Mosfet } from '../elements/mosfet.ts';
import { Capacitor, Inductor, Resistor, StateResistor } from '../elements/passive.ts';
import { Cccs, VoltageSource } from '../elements/sources.ts';
import { squareWave } from '../elements/waveform.ts';
import type { WaveformSpec } from '../elements/waveform.ts';
import type { AnalogBuildContext, ComponentSimulationModel, LogicFamily, ParamReader } from '../types.ts';
import { ParameterError } from '../types.ts';
import { RATING_PARAMETERS, booleanParam, clamp, enumParam, numberParam, optionalPin, pin, stateBoolean, stateNumber, stateString, validated } from './helpers.ts';
import { buildDiode, ledIntensity, ledJunction } from './semiconductors.ts';

const EXTENDED_TESTS = 'tests/models/extended.test.ts';
const INSTRUMENT_TESTS = 'tests/models/bench-instruments.test.ts';

const SWITCH_ON = numberParam('onResistance', 'Ω', 'Kapalı kontak direnci.', { default: 0.05, min: 0, exclusiveMin: true });
const SWITCH_OFF = numberParam('offResistance', 'Ω', 'Açık kontak direnci.', { default: 1e9, min: 0, exclusiveMin: true });

/** Durum alanı ya da çevresel giriş olarak verilen sayısal değer. */
function stateOrEnvironment(state: ParameterMap, name: string, environment: number | undefined, fallback: number): number {
  const value = state[name];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return typeof environment === 'number' && Number.isFinite(environment) ? environment : fallback;
}

/* ------------------------------------------------------------------ */
/* Köprü doğrultucu                                                     */
/* ------------------------------------------------------------------ */

export const bridgeRectifierModel: ComponentSimulationModel = {
  modelId: 'bridge-rectifier',
  aliases: ['db107', 'diode-bridge', 'rectifier-bridge'],
  displayName: { tr: 'Köprü doğrultucu', en: 'Bridge rectifier' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('ac1', ['~1', 'ac']), pin('ac2', ['~2']), pin('pos', ['+']), pin('neg', ['-'])],
  parameters: [
    numberParam('forwardVoltage', 'V', 'Bir diyotun anma akımındaki ileri gerilimi.', { default: 1.0, min: 0, exclusiveMin: true }),
    numberParam('forwardCurrent', 'A', 'İleri gerilimin verildiği akım.', { default: 1.0, min: 0, exclusiveMin: true }),
    numberParam('n', '', 'Emisyon katsayısı.', { default: 1.9, min: 0, exclusiveMin: true }),
    numberParam('rs', 'Ω', 'Diyot başına seri direnç.', { default: 0.04, min: 0 }),
    numberParam('junctionCapacitance', 'F', 'Diyot başına sıfır kutuplama eklem kapasitesi.', { default: 25e-12, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Dört özdeş Shockley diyotu (seri dirençli, sabit değerli eklem kapasiteli). Ters kırılma ve ters toparlanma modellenmez.',
    'Diyot parametreleri (Vf, If) noktasından türetilir; belirli bir üreticinin eğrisi değildir. Eklem kapasitesi 1 A’lik ' +
      'köprüler için tipik bir büyüklüktür (25 pF): süzgeç kondansatörlü devrede dört diyot birden tıkadığında alternatif ' +
      'akım tarafının gerilimini bu kapasiteler belirler.',
  ],
  validation: validated('İki diyot düşümlü DC çıkış geriliminin diyot denkleminin sayısal çözümüyle karşılaştırması; tam dalga doğrultma', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const junction = ledJunction(p.num('forwardVoltage'), p.num('forwardCurrent'), p.num('n'), p.num('rs'));
    const rs = junction.rs;
    // Eklem kapasitesi olmadan, süzgeç kondansatörü dolduktan sonra dört diyot birden tıkar ve köprünün
    // alternatif akım tarafı (yüzen bir kaynakta) yalnızca gmin ile tanımlı kalır: geçici durum yakınsamaz.
    const capacitance = p.num('junctionCapacitance');
    const parameters = capacitance > 0 ? { ...junction.parameters, cjo: capacitance } : junction.parameters;
    const [ac1, ac2, pos, neg] = [ctx.node('ac1'), ctx.node('ac2'), ctx.node('pos'), ctx.node('neg')];
    buildDiode(ctx, 'd1', ac1, pos, parameters, rs, ['ac1', 'pos']);
    buildDiode(ctx, 'd2', ac2, pos, parameters, rs, ['ac2', 'pos']);
    buildDiode(ctx, 'd3', neg, ac1, parameters, rs, ['neg', 'ac1']);
    buildDiode(ctx, 'd4', neg, ac2, parameters, rs, ['neg', 'ac2']);
  },
  describeState(ctx) {
    return { quantities: { outputVoltage: (ctx.pinVoltages.pos ?? 0) - (ctx.pinVoltages.neg ?? 0), outputCurrent: -(ctx.pinCurrents.pos ?? 0) } };
  },
};

/* ------------------------------------------------------------------ */
/* Direnç ağı                                                            */
/* ------------------------------------------------------------------ */

const NETWORK_ELEMENTS = 8;

export const resistorNetworkModel: ComponentSimulationModel = {
  modelId: 'resistor-network-bussed',
  aliases: ['resistor-network', 'sip9-bussed', 'resistor-array-bussed'],
  displayName: { tr: 'Direnç ağı (ortak uçlu, 8 dirençli)', en: 'Resistor network (bussed, 8 resistors)' },
  category: 'passive',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('com', ['1', 'common']), ...Array.from({ length: NETWORK_ELEMENTS }, (_, index) => pin(`r${index + 1}`, [String(index + 2)]))],
  parameters: [numberParam('resistance', 'Ω', 'Her direncin değeri.', { default: 10e3, min: 0, exclusiveMin: true }), ...RATING_PARAMETERS],
  limitations: ['Sekiz özdeş ideal direnç; tolerans, sıcaklık katsayısı ve dirençler arası eşleşme modellenmez.'],
  validation: validated('Ortak uçlu gerilim bölücü ve paralel eşdeğer direncin analitik çözümü', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const resistance = ctx.params.num('resistance');
    const common = ctx.node('com');
    for (let index = 1; index <= NETWORK_ELEMENTS; index++) {
      const name = `r${index}`;
      if (!ctx.isConnected(name)) continue;
      ctx.add(new Resistor(ctx.elementId(name), ctx.componentId, common, ctx.node(name), resistance, ['com', name]));
    }
  },
};

/* ------------------------------------------------------------------ */
/* DIP anahtar ve döner kodlayıcı                                       */
/* ------------------------------------------------------------------ */

const DIP_POSITIONS = 4;

export const dipSwitchModel: ComponentSimulationModel = {
  modelId: 'dip-switch-4',
  aliases: ['dip-switch', 'switch-dip-4'],
  displayName: { tr: 'DIP anahtar (4\'lü)', en: 'DIP switch (4 positions)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: Array.from({ length: DIP_POSITIONS }, (_, index) => [pin(`a${index + 1}`), pin(`b${index + 1}`)]).flat(),
  parameters: [
    ...Array.from({ length: DIP_POSITIONS }, (_, index) => booleanParam(`switch${index + 1}`, `${index + 1}. anahtar kapalı mı (ON).`, false)),
    SWITCH_ON,
    SWITCH_OFF,
    ...RATING_PARAMETERS,
  ],
  limitations: ['Dört bağımsız SPST kontak: iki durumlu sabit direnç. Kontak sıçraması modellenmez.'],
  validation: validated('Her kontağın açık/kapalı durumunda bölücü geriliminin analitik çözümü', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    for (let index = 1; index <= DIP_POSITIONS; index++) {
      const key = `switch${index}`;
      ctx.add(
        new StateResistor(ctx.elementId(key), ctx.componentId, ctx.node(`a${index}`), ctx.node(`b${index}`), ctx.state, (state) => (stateBoolean(state, params, key) ? on : off), [`a${index}`, `b${index}`]),
      );
    }
  },
  describeState(ctx) {
    const state: Record<string, boolean | number> = {};
    let pattern = 0;
    for (let index = 1; index <= DIP_POSITIONS; index++) {
      const closed = stateBoolean(ctx.state, ctx.params, `switch${index}`);
      state[`switch${index}`] = closed;
      if (closed) pattern |= 1 << (index - 1);
    }
    state.value = pattern;
    return { state };
  },
};

/** Kodlayıcının A ve B kontaklarının verilen açıdaki durumu (kapalı = ortak uca bağlı). */
export function encoderContacts(angleDeg: number, pulsesPerRevolution: number): { a: boolean; b: boolean } {
  const cycle = 360 / pulsesPerRevolution;
  const phase = (((angleDeg / cycle) % 1) + 1) % 1;
  // Dinlenme konumunda (faz 0) iki kontak da açıktır; saat yönünde A önce kapanır.
  return { a: phase >= 0.125 && phase < 0.625, b: phase >= 0.375 && phase < 0.875 };
}

export const rotaryEncoderModel: ComponentSimulationModel = {
  modelId: 'rotary-encoder',
  aliases: ['encoder', 'ec11', 'ky-040'],
  displayName: { tr: 'Döner kodlayıcı (artımlı, butonlu)', en: 'Rotary encoder (incremental, with switch)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a'), pin('b'), pin('c', ['common', 'com']), pin('s1', ['sw1']), pin('s2', ['sw2'])],
  parameters: [
    numberParam('angle', '°', 'Milin açısı (etkileşimli).', { default: 0 }),
    booleanParam('pressed', 'Mile basılı mı (buton).', false),
    numberParam('pulsesPerRevolution', '', 'Tur başına darbe (kare dalga çevrimi) sayısı.', { default: 24, min: 1 }),
    SWITCH_ON,
    SWITCH_OFF,
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'A ve B kontakları mil açısına göre çeyrek çevrim kaymış iki ideal anahtardır (karesel kodlama); dinlenme ' +
      'konumlarında iki kontak da açıktır. Kontak sıçraması ve mekanik tork modellenmez.',
    'Açı, bileşenin etkileşimli durumudur: mil 3D görünümde ya da parametre panelinden çevrilir.',
  ],
  validation: validated('Bir çevrim boyunca A/B kontak dizisinin (karesel Gray kodu) ve buton kontağının doğrulanması', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    const pulses = params.num('pulsesPerRevolution');
    const contacts = (state: ParameterMap) => encoderContacts(stateNumber(state, params, 'angle', 0), pulses);
    const common = ctx.node('c');
    ctx.add(new StateResistor(ctx.elementId('a'), ctx.componentId, ctx.node('a'), common, ctx.state, (state) => (contacts(state).a ? on : off), ['a', 'c']));
    ctx.add(new StateResistor(ctx.elementId('b'), ctx.componentId, ctx.node('b'), common, ctx.state, (state) => (contacts(state).b ? on : off), ['b', 'c']));
    ctx.add(new StateResistor(ctx.elementId('sw'), ctx.componentId, ctx.node('s1'), ctx.node('s2'), ctx.state, (state) => (stateBoolean(state, params, 'pressed') ? on : off), ['s1', 's2']));
  },
  describeState(ctx) {
    const angle = stateNumber(ctx.state, ctx.params, 'angle', 0);
    const contacts = encoderContacts(angle, ctx.params.num('pulsesPerRevolution'));
    const pressed = stateBoolean(ctx.state, ctx.params, 'pressed');
    return { state: { angleDeg: angle, contactA: contacts.a, contactB: contacts.b, pressed }, visual: { switchClosed: pressed } };
  },
};

/* ------------------------------------------------------------------ */
/* Pasif buzzer                                                          */
/* ------------------------------------------------------------------ */

export const passiveBuzzerModel: ComponentSimulationModel = {
  modelId: 'buzzer-passive',
  aliases: ['passive-buzzer', 'piezo', 'piezo-buzzer'],
  displayName: { tr: 'Buzzer (pasif, piezo)', en: 'Buzzer (passive, piezo)' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('pos', ['+', '1', 'a']), pin('neg', ['-', '2', 'b'])],
  parameters: [
    numberParam('capacitance', 'F', 'Piezo elemanın kapasitesi.', { default: 5.5e-9, min: 0, exclusiveMin: true }),
    numberParam('seriesResistance', 'Ω', 'Eşdeğer seri direnç.', { default: 300, min: 0, exclusiveMin: true }),
    numberParam('leakageResistance', 'Ω', 'Paralel kaçak direnci.', { default: 10e6, min: 0, exclusiveMin: true }),
    numberParam('minimumVoltage', 'V', 'Duyulur ses için en küçük tepe-tepe sürme gerilimi.', { default: 1.5, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Elektriksel eşdeğer: seri direnç + kapasite (paralel kaçak dirençli). Mekanik rezonans dalı (RLC) ve ses basıncı ' +
      'modellenmez; DC gerilimle ses çıkmaz.',
    'Ses frekansı, uçlardaki gerilimin yükselen geçişlerinden ölçülür (son 50 ms\'lik pencere); 20 Hz – 20 kHz dışındaki ' +
      'ya da en küçük tepe-tepe gerilimin altındaki işaret "ses yok" sayılır.',
  ],
  validation: validated('Kare dalga sürüşünde ölçülen frekans ve kapasitif yük akımının analitik karşılaştırması', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const [pos, neg] = [ctx.node('pos'), ctx.node('neg')];
    const mid = ctx.internalNode('piezo');
    ctx.add(new Resistor(ctx.elementId('rs'), ctx.componentId, pos, mid, p.num('seriesResistance'), ['pos', null]));
    ctx.add(new Capacitor(ctx.elementId('c'), ctx.componentId, mid, neg, p.num('capacitance'), null, [null, 'neg']));
    ctx.add(new Resistor(ctx.elementId('leak'), ctx.componentId, pos, neg, p.num('leakageResistance'), ['pos', 'neg']));
    ctx.add(new VoltageObserver(ctx.elementId('tone'), ctx.componentId, pos, neg, 0.05));
  },
  describeState(ctx) {
    const observer = ctx.elements.find((element): element is VoltageObserver => element instanceof VoltageObserver);
    const statistics = observer?.window.statistics();
    const swing = statistics ? statistics.max - statistics.min : 0;
    const frequency = statistics?.frequency ?? 0;
    const sounding = swing >= ctx.params.num('minimumVoltage') && frequency >= 20 && frequency <= 20e3;
    return {
      quantities: { toneFrequency: sounding ? frequency : 0, driveVoltage: swing },
      state: { sounding },
      visual: sounding ? { buzzerActive: true, buzzerFrequency: frequency } : { buzzerActive: false },
    };
  },
};

/* ------------------------------------------------------------------ */
/* PTC termistör ve fotodiyot                                           */
/* ------------------------------------------------------------------ */

/** Anahtarlamalı PTC: geçiş sıcaklığının altında R₂₅, üstünde üstel artış (üst sınırlı). */
export function ptcResistance(temperatureC: number, params: ParamReader): number {
  const base = params.num('resistance25');
  const excess = temperatureC - params.num('switchingTemperature');
  if (!(excess > 0)) return base;
  return Math.min(base * params.num('maxResistanceRatio'), base * Math.exp((params.num('slope') / 100) * excess));
}

export const ptcThermistorModel: ComponentSimulationModel = {
  modelId: 'thermistor-ptc',
  aliases: ['ptc', 'posistor'],
  displayName: { tr: 'PTC termistör', en: 'PTC thermistor' },
  category: 'sensor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
  parameters: [
    numberParam('resistance25', 'Ω', '25 °C\'deki direnç.', { default: 100, min: 0, exclusiveMin: true, aliases: ['r25'] }),
    numberParam('switchingTemperature', '°C', 'Direncin hızla artmaya başladığı geçiş sıcaklığı.', { default: 80 }),
    numberParam('slope', '%/K', 'Geçiş sıcaklığının üzerindeki artış hızı.', { default: 16, min: 0, exclusiveMin: true }),
    numberParam('maxResistanceRatio', '', 'En büyük direnç / R₂₅ oranı.', { default: 1e4, min: 1 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'İki bölgeli model: geçiş sıcaklığının altında sabit R₂₅ (gerçek seramik PTC\'de hafif negatif eğim vardır), ' +
      'üzerinde %/K eğimli üstel artış. Kendi kendine ısınma ve ısıl zaman sabiti modellenmez: sıcaklık çevresel giriştir.',
  ],
  validation: validated('Geçiş sıcaklığının altında ve üstünde direnç değerinin kapalı biçimli ifadeyle karşılaştırması', EXTENDED_TESTS),
  environmentInputs: ['temperatureC'],
  buildAnalog(ctx: AnalogBuildContext): void {
    const environment = ctx.environment.temperatureC;
    const resistanceOf = (state: ParameterMap): number => ptcResistance(stateOrEnvironment(state, 'temperatureC', environment, 25), ctx.params);
    ctx.add(new StateResistor(ctx.elementId(), ctx.componentId, ctx.node('a'), ctx.node('b'), ctx.state, resistanceOf, ['a', 'b']));
  },
  describeState(ctx) {
    const voltage = (ctx.pinVoltages.a ?? 0) - (ctx.pinVoltages.b ?? 0);
    const current = ctx.pinCurrents.a ?? 0;
    return { quantities: { resistance: Math.abs(current) > 1e-18 ? voltage / current : Number.NaN } };
  },
};

export const photodiodeModel: ComponentSimulationModel = {
  modelId: 'photodiode',
  aliases: ['bpw34', 'pin-photodiode'],
  displayName: { tr: 'Fotodiyot', en: 'Photodiode' },
  category: 'sensor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('anode', ['a', '1']), pin('cathode', ['k', 'c', '2'])],
  parameters: [
    numberParam('sensitivity', 'A/lx', 'Işık akımı duyarlılığı (lüks başına amper).', { default: 70e-9, min: 0 }),
    numberParam('is', 'A', 'Eklem doyma akımı (karanlık akımını belirler).', { default: 1e-10, min: 0, exclusiveMin: true }),
    numberParam('n', '', 'Emisyon katsayısı.', { default: 1.1, min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Işık akımı aydınlıkla doğrusaldır (I = duyarlılık · E) ve eklem diyotuna paralel bir akım kaynağıdır. Spektral ' +
      'duyarlılık, eklem kapasitesi ve tepki süresi modellenmez.',
    'Aydınlık şiddeti (lüks) çevresel giriş olarak verilmelidir.',
  ],
  validation: validated('Ters kutuplamada ışık akımı ve açık devre geriliminin (n·V_T·ln(I_ph/I_s + 1)) analitik karşılaştırması', EXTENDED_TESTS),
  environmentInputs: ['illuminanceLux'],
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const [anode, cathode] = [ctx.node('anode'), ctx.node('cathode')];
    ctx.add(new Diode(ctx.elementId(), ctx.componentId, anode, cathode, { is: p.num('is'), n: p.num('n') }, ['anode', 'cathode']));
    const environment = ctx.environment.illuminanceLux;
    const sensitivity = p.num('sensitivity');
    const photocurrent = (state: ParameterMap): number => Math.max(0, stateOrEnvironment(state, 'illuminanceLux', environment, 0)) * sensitivity;
    ctx.add(new PhotoCurrent(ctx.elementId('iph'), ctx.componentId, cathode, anode, ['cathode', 'anode'], ctx.state, photocurrent));
  },
  describeState(ctx) {
    return { quantities: { photocurrent: ctx.quantities['iph.current'] ?? 0 } };
  },
};

/**
 * Duruma bağlı akım kaynağı (ışık akımı): akım birinci uçtan elemanın içine girer, ikinci
 * uçtan çıkar. Uçlar arasındaki 1 TΩ, kaynağa tanımlı bir DC yol verir (sayısal olarak
 * etkisizdir). `StateResistor` ile aynı yoldan canlı güncellenir.
 */
class PhotoCurrent extends Resistor {
  override readonly kind: string = 'photo-current';
  private current: number;
  private readonly currentOf: (state: ParameterMap) => number;

  constructor(id: string, componentId: string, nodeFrom: number, nodeTo: number, pins: (string | null)[], state: ParameterMap, currentOf: (state: ParameterMap) => number) {
    super(id, componentId, nodeFrom, nodeTo, 1e12, pins);
    this.currentOf = currentOf;
    this.current = currentOf(state);
  }

  override load(ctx: LoadContext): void {
    super.load(ctx);
    const value = this.current * ctx.sourceScale;
    ctx.b[this.ia] = (ctx.b[this.ia] as number) - value;
    ctx.b[this.ib] = (ctx.b[this.ib] as number) + value;
  }

  setComponentState(state: ParameterMap): boolean {
    const next = this.currentOf(state);
    if (!Number.isFinite(next) || next === this.current) return false;
    this.current = next;
    return true;
  }

  override probe(x: Float64Array): ElementProbe {
    const base = super.probe(x);
    const first = (base.currents[0] ?? 0) + this.current;
    const voltage = (x[this.ia] as number) - (x[this.ib] as number);
    return { currents: [first, -first], power: voltage * first, quantities: { current: this.current } };
  }
}

/* ------------------------------------------------------------------ */
/* Optokuplör                                                            */
/* ------------------------------------------------------------------ */

export const optocouplerModel: ComponentSimulationModel = {
  modelId: 'optocoupler',
  aliases: ['pc817', '4n35', 'opto-isolator'],
  displayName: { tr: 'Optokuplör (fototransistör çıkışlı)', en: 'Optocoupler (phototransistor output)' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('anode', ['a', '1']), pin('cathode', ['k', '2']), pin('emitter', ['e', '3']), pin('collector', ['c', '4'])],
  parameters: [
    numberParam('ctr', '%', 'Akım aktarım oranı I_C / I_F.', { default: 100, min: 0, exclusiveMin: true }),
    numberParam('forwardVoltage', 'V', 'Giriş LED\'inin anma akımındaki ileri gerilimi.', { default: 1.2, min: 0, exclusiveMin: true }),
    numberParam('forwardCurrent', 'A', 'İleri gerilimin verildiği akım.', { default: 0.02, min: 0, exclusiveMin: true }),
    numberParam('bf', '', 'Çıkış transistörünün akım kazancı (doyma davranışını belirler).', { default: 200, min: 1 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Giriş: seri dirençli LED eklemi. Çıkış: tabanı LED akımıyla orantılı (CTR / β) bir akımla sürülen NPN transistör; ' +
      'doğrusal bölgede I_C = CTR·I_F, yük sınırladığında transistör doyar.',
    'CTR\'nin LED akımına ve sıcaklığa bağlılığı, anahtarlama süreleri ve giriş–çıkış kapasitesi modellenmez. Giriş ile ' +
      'çıkış arasında elektriksel yol yoktur (yalıtım).',
  ],
  validation: validated('Doğrusal bölgede I_C = CTR·I_F ve doymada V_CE(sat) davranışının analitik karşılaştırması', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const bf = p.num('bf');
    const sense = ctx.internalNode('sense');
    const base = ctx.internalNode('base');
    const [anode, cathode, collector, emitter] = [ctx.node('anode'), ctx.node('cathode'), ctx.node('collector'), ctx.node('emitter')];
    // LED akımı 0 V'luk bir kaynağın dalından okunur (bileşenin ilk dal elemanı).
    ctx.add(new VoltageSource(ctx.elementId('sense'), ctx.componentId, anode, sense, { waveform: { type: 'dc', value: 0 } }, ['anode', null]));
    const led = ledJunction(p.num('forwardVoltage'), p.num('forwardCurrent'), 2, 2);
    buildDiode(ctx, 'led', sense, cathode, led.parameters, led.rs, [null, 'cathode']);
    ctx.add(new Cccs(ctx.elementId('photo'), ctx.componentId, emitter, base, ctx.componentId, p.num('ctr') / 100 / bf, [null, null]));
    ctx.add(new Resistor(ctx.elementId('rbe'), ctx.componentId, base, emitter, 100e6, [null, null]));
    ctx.add(new Bjt(ctx.elementId('q'), ctx.componentId, collector, base, emitter, 1, { bf, is: 1e-14 }, ['collector', null, 'emitter']));
  },
  describeState(ctx) {
    const ledCurrent = ctx.pinCurrents.anode ?? 0;
    return { quantities: { ledCurrent, collectorCurrent: ctx.pinCurrents.collector ?? 0 }, state: { conducting: (ctx.pinCurrents.collector ?? 0) > 1e-6 } };
  },
};

/* ------------------------------------------------------------------ */
/* JFET                                                                  */
/* ------------------------------------------------------------------ */

function jfetModel(modelId: string, aliases: string[], name: { tr: string; en: string }, polarity: 1 | -1): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: name,
    category: 'semiconductor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'simplified-educational',
    pins: [pin('d', ['drain', '1']), pin('g', ['gate', '3']), pin('s', ['source', '2'])],
    parameters: [
      numberParam('idss', 'A', 'V_GS = 0 doyma akımı I_DSS.', { default: 3e-3, min: 0, exclusiveMin: true }),
      numberParam('pinchOffVoltage', 'V', 'Kısılma gerilimi V_P (N kanalda negatif).', { default: polarity === 1 ? -2 : 2, aliases: ['vp', 'vgsoff'] }),
      numberParam('lambda', '1/V', 'Kanal boyu modülasyonu.', { default: 0.01, min: 0 }),
      ...RATING_PARAMETERS,
    ],
    limitations: [
      'Shichman–Hodges karesel modeli: I_D = I_DSS·(1 − V_GS/V_P)²·(1 + λ·V_DS); kapı eklemleri ideal diyottur. ' +
        'Eklem kapasiteleri, sıcaklık bağımlılığı ve kırılma modellenmez.',
    ],
    validation: validated('Doyma bölgesinde karesel yasa ve kendinden kutuplamalı çalışma noktasının analitik çözümü', EXTENDED_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const p = ctx.params;
      const pinchOff = p.num('pinchOffVoltage');
      if (pinchOff === 0 || Math.sign(pinchOff) === polarity) {
        throw new ParameterError('pinchOffVoltage', pinchOff, polarity === 1 ? 'N kanal JFET için kısılma gerilimi negatif olmalı.' : 'P kanal JFET için kısılma gerilimi pozitif olmalı.');
      }
      const [d, g, s] = [ctx.node('d'), ctx.node('g'), ctx.node('s')];
      // Kanal: eşik gerilimi V_P olan tükenim kipli karesel aygıt; (KP/2)·V_P² = I_DSS.
      // Eleman eşik büyüklüğünü kutup işaretiyle çarpar: tükenim kipi için işaretli değer −|V_P| verilir.
      ctx.add(new Mosfet(ctx.elementId(), ctx.componentId, d, g, s, polarity, { vto: -Math.abs(pinchOff), kp: (2 * p.num('idss')) / (pinchOff * pinchOff), wOverL: 1, lambda: p.num('lambda') }, ['d', 'g', 's']));
      const junction = { is: 1e-14, n: 1 };
      if (polarity === 1) {
        ctx.add(new Diode(ctx.elementId('gs'), ctx.componentId, g, s, junction, ['g', 's']));
        ctx.add(new Diode(ctx.elementId('gd'), ctx.componentId, g, d, junction, ['g', 'd']));
      } else {
        ctx.add(new Diode(ctx.elementId('gs'), ctx.componentId, s, g, junction, ['s', 'g']));
        ctx.add(new Diode(ctx.elementId('gd'), ctx.componentId, d, g, junction, ['d', 'g']));
      }
    },
    describeState(ctx) {
      return { quantities: { vgs: (ctx.pinVoltages.g ?? 0) - (ctx.pinVoltages.s ?? 0), vds: (ctx.pinVoltages.d ?? 0) - (ctx.pinVoltages.s ?? 0), drainCurrent: ctx.pinCurrents.d ?? 0 } };
    },
  };
}

export const jfetNModel = jfetModel('jfet-n', ['2n5457', 'njf', 'jfet'], { tr: 'JFET (N kanal)', en: 'JFET (N-channel)' }, 1);
export const jfetPModel = jfetModel('jfet-p', ['2n5460', 'pjf'], { tr: 'JFET (P kanal)', en: 'JFET (P-channel)' }, -1);

/* ------------------------------------------------------------------ */
/* Tristör ve triyak                                                    */
/* ------------------------------------------------------------------ */

const THYRISTOR_PARAMETERS = [
  numberParam('gateTriggerCurrent', 'A', 'Kapı tetikleme akımı I_GT.', { default: 2e-3, min: 0, exclusiveMin: true, aliases: ['igt'] }),
  numberParam('holdingCurrent', 'A', 'Tutma akımı I_H.', { default: 7e-3, min: 0, exclusiveMin: true, aliases: ['ih'] }),
  numberParam('onVoltage', 'V', 'İletim eşik gerilimi V_T0.', { default: 1.0, min: 0 }),
  numberParam('onResistance', 'Ω', 'İletim eğim direnci.', { default: 0.03, min: 0, exclusiveMin: true }),
  numberParam('offResistance', 'Ω', 'Kesim direnci.', { default: 1e8, min: 0, exclusiveMin: true }),
  numberParam('gateResistance', 'Ω', 'Kapı seri direnci.', { default: 30, min: 0, exclusiveMin: true }),
  ...RATING_PARAMETERS,
];

function thyristorModel(options: {
  modelId: string;
  aliases: string[];
  name: { tr: string; en: string };
  bidirectional: boolean;
  /** [ana uç (anot / MT2), dönüş ucu (katot / MT1), kapı]. */
  terminals: [string, string, string];
  aliasesOfTerminals: [string[], string[], string[]];
}): ComponentSimulationModel {
  const [main, reference, gate] = options.terminals;
  return {
    modelId: options.modelId,
    aliases: options.aliases,
    displayName: options.name,
    category: 'semiconductor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'simplified-educational',
    pins: [pin(main, options.aliasesOfTerminals[0]), pin(reference, options.aliasesOfTerminals[1]), pin(gate, options.aliasesOfTerminals[2])],
    parameters: THYRISTOR_PARAMETERS,
    limitations: [
      'Parçalı doğrusal kilitlenen anahtar: kapı akımı I_GT\'yi aştığında ve ana uçlar ileri kutupluyken iletime geçer ' +
        '(V_T0 eşiği + eğim direnci), ana akım tutma akımının altına inince söner. Kapı–' +
        (options.bidirectional ? 'MT1' : 'katot') +
        ' yolu seri dirençli diyot eklemidir.',
      'dv/dt ile kendiliğinden tetikleme, kırılma gerilimi (V_DRM), açılma/kapanma süreleri ve ' +
        (options.bidirectional ? 'tetikleme çeyreklerine göre duyarlılık farkı' : 'ters toparlanma') +
        ' modellenmez.',
    ],
    validation: validated('Tetikleme, kilitlenme, tutma akımının altında sönme ve AC yük faz denetimi durum testleri', EXTENDED_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const p = ctx.params;
      if (p.num('offResistance') <= p.num('onResistance')) throw new ParameterError('offResistance', p.num('offResistance'), 'Kesim direnci iletim direncinden büyük olmalı.');
      const [nodeMain, nodeReference, nodeGate] = [ctx.node(main), ctx.node(reference), ctx.node(gate)];
      const inner = ctx.internalNode('gate');
      const gateResistance = p.num('gateResistance');
      ctx.add(new Resistor(ctx.elementId('rg'), ctx.componentId, nodeGate, inner, gateResistance, [gate, null]));
      const junction = { is: 1e-12, n: 1 };
      ctx.add(new Diode(ctx.elementId('gk'), ctx.componentId, inner, nodeReference, junction, [null, reference]));
      if (options.bidirectional) ctx.add(new Diode(ctx.elementId('kg'), ctx.componentId, nodeReference, inner, junction, [reference, null]));
      ctx.add(
        new Thyristor(ctx.elementId(), ctx.componentId, [nodeMain, nodeReference, nodeGate, inner], [main, reference, null, null], {
          bidirectional: options.bidirectional,
          gateTriggerCurrent: p.num('gateTriggerCurrent'),
          holdingCurrent: p.num('holdingCurrent'),
          onVoltage: p.num('onVoltage'),
          onResistance: p.num('onResistance'),
          offResistance: p.num('offResistance'),
          gateSenseResistance: gateResistance,
        }),
      );
    },
    describeState(ctx) {
      const thyristor = ctx.elements.find((element): element is Thyristor => element instanceof Thyristor);
      const conducting = thyristor?.conducting === true;
      return { quantities: { mainCurrent: ctx.pinCurrents[main] ?? 0 }, state: { conducting }, visual: { switchClosed: conducting } };
    },
  };
}

export const scrModel = thyristorModel({
  modelId: 'scr',
  aliases: ['thyristor', 'bt151'],
  name: { tr: 'Tristör (SCR)', en: 'SCR (thyristor)' },
  bidirectional: false,
  terminals: ['anode', 'cathode', 'gate'],
  aliasesOfTerminals: [['a', '2'], ['k', '1'], ['g', '3']],
});

export const triacModel = thyristorModel({
  modelId: 'triac',
  aliases: ['bt136'],
  name: { tr: 'Triyak', en: 'TRIAC' },
  bidirectional: true,
  terminals: ['mt2', 'mt1', 'gate'],
  aliasesOfTerminals: [['t2', '2'], ['t1', '1'], ['g', '3']],
});

/* ------------------------------------------------------------------ */
/* Servo ve adım motoru                                                 */
/* ------------------------------------------------------------------ */

export const servoMotorModel: ComponentSimulationModel = {
  modelId: 'servo-motor',
  aliases: ['servo', 'sg90', 'micro-servo'],
  displayName: { tr: 'Servo motor (konum denetimli)', en: 'Servo motor (positional)' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('vcc', ['v+', '+', '2'], 'power'), pin('gnd', ['-', '1'], 'ground'), pin('signal', ['pwm', 'sig', '3'])],
  parameters: [
    numberParam('angle', '°', 'Başlangıçtaki kol açısı.', { default: 0 }),
    numberParam('pulseMin', 's', 'En küçük açıya karşılık gelen darbe genişliği.', { default: 0.5e-3, min: 0, exclusiveMin: true }),
    numberParam('pulseMax', 's', 'En büyük açıya karşılık gelen darbe genişliği.', { default: 2.4e-3, min: 0, exclusiveMin: true }),
    numberParam('angleMin', '°', 'En küçük açı.', { default: -90 }),
    numberParam('angleMax', '°', 'En büyük açı.', { default: 90 }),
    numberParam('slewRate', '°/s', 'Anma geriliminde dönüş hızı.', { default: 600, min: 0, exclusiveMin: true }),
    numberParam('ratedVoltage', 'V', 'Anma besleme gerilimi.', { default: 4.8, min: 0, exclusiveMin: true }),
    numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: 3.0, min: 0 }),
    numberParam('idleCurrent', 'A', 'Boştaki besleme akımı.', { default: 6e-3, min: 0 }),
    numberParam('movingCurrent', 'A', 'Hareket halindeki ek besleme akımı.', { default: 0.2, min: 0 }),
    numberParam('inputResistance', 'Ω', 'İşaret girişi direnci.', { default: 50e3, min: 0, exclusiveMin: true }),
    numberParam('threshold', 'V', 'İşaret girişinin lojik eşiği.', { default: 1.5, min: 0, exclusiveMin: true }),
    numberParam('signalTimeout', 's', 'Darbe gelmezse konum denetiminin bırakıldığı süre.', { default: 0.1, min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Davranış modeli: işaret darbesinin genişliği ölçülür, [pulseMin, pulseMax] aralığı [angleMin, angleMax] açısına ' +
      'doğrusal eşlenir ve kol, besleme gerilimiyle orantılı sabit hızla hedefe döner. Yük torku, dişli boşluğu, ' +
      'aşma (overshoot) ve denetim döngüsü dinamiği modellenmez.',
    'Besleme akımı iki düzeylidir (boşta / hareket halinde, gerilimle orantılı iletkenlik); zorlanma (stall) akımı yoktur.',
    'Açı yalnızca geçici durum (zaman) ve canlı simülasyonda değişir; DC çalışma noktasında başlangıç açısı gösterilir.',
  ],
  validation: validated('Darbe genişliği → açı eşlemesi, dönüş hızı ve besleme akımının analitik karşılaştırması', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    ctx.add(
      new ServoMotor(ctx.elementId(), ctx.componentId, [ctx.node('vcc'), ctx.node('gnd'), ctx.node('signal')], ['vcc', 'gnd', 'signal'], {
        pulseMin: p.num('pulseMin'),
        pulseMax: p.num('pulseMax'),
        angleMin: p.num('angleMin'),
        angleMax: p.num('angleMax'),
        slewRate: p.num('slewRate'),
        ratedVoltage: p.num('ratedVoltage'),
        minSupply: p.num('minSupply'),
        idleCurrent: p.num('idleCurrent'),
        movingCurrent: p.num('movingCurrent'),
        inputResistance: p.num('inputResistance'),
        threshold: p.num('threshold'),
        signalTimeout: p.num('signalTimeout'),
        initialAngle: stateNumber(ctx.state, p, 'angle', 0),
      }),
    );
  },
};

const STEPPER_PHASES = ['a', 'b', 'c', 'd'] as const;

export const stepperMotorModel: ComponentSimulationModel = {
  modelId: 'stepper-motor',
  aliases: ['stepper-unipolar', '28byj-48', 'stepper'],
  displayName: { tr: 'Adım motoru (tek kutuplu, 4 fazlı)', en: 'Stepper motor (unipolar, 4-phase)' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('common', ['com', 'red', '5'], 'power'), pin('a', ['1', 'blue']), pin('b', ['2', 'pink']), pin('c', ['3', 'yellow']), pin('d', ['4', 'orange'])],
  parameters: [
    numberParam('angle', '°', 'Başlangıçtaki mil açısı.', { default: 0 }),
    numberParam('coilResistance', 'Ω', 'Faz bobini direnci.', { default: 50, min: 0, exclusiveMin: true }),
    numberParam('coilInductance', 'H', 'Faz bobini endüktansı.', { default: 0.03, min: 0, exclusiveMin: true }),
    numberParam('halfStepsPerRevolution', '', 'Çıkış mili devri başına yarım adım sayısı (dişli dahil).', { default: 4096, min: 8 }),
    numberParam('holdingCurrent', 'A', 'Rotorun alana kilitlenmesi için en küçük faz akımı.', { default: 0.03, min: 0, exclusiveMin: true }),
    numberParam('maxStepRate', '1/s', 'Rotorun izleyebildiği en yüksek hız (yarım adım/s).', { default: 1200, min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Dört faz bobini ortak uca bağlı seri R–L\'dir; fazlar arası karşılıklı endüktans ve zıt EMK modellenmez.',
    'Rotor, faz akımlarının vektör toplamının elektriksel açısına en kısa yoldan döner (hız sınırlı). Yük torku, ' +
      'rezonans ve mikro adım doğruluğu modellenmez; alan 180° elektriksel açıdan fazla sıçrarsa adım kaçar.',
    'Fazlar elektriksel sırayla a, b, c, d\'dir (28BYJ-48: mavi, pembe, sarı, turuncu). Açı yalnızca geçici durum ve ' +
      'canlı simülasyonda değişir.',
  ],
  validation: validated('Tam ve yarım adım dizilerinde mil açısının adım sayısıyla, bobin akımının V/R ile karşılaştırması', EXTENDED_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const common = ctx.node('common');
    const coilIds = STEPPER_PHASES.map((phase) => ctx.elementId(`coil-${phase}`)) as [string, string, string, string];
    STEPPER_PHASES.forEach((phase, index) => {
      ctx.add(new Inductor(coilIds[index] as string, ctx.componentId, common, ctx.node(phase), p.num('coilInductance'), p.num('coilResistance'), null, ['common', phase]));
    });
    ctx.add(
      new StepperRotor(ctx.elementId('rotor'), ctx.componentId, {
        coilElementIds: coilIds,
        halfStepsPerRevolution: p.num('halfStepsPerRevolution'),
        minimumCurrent: p.num('holdingCurrent'),
        maxHalfStepRate: p.num('maxStepRate'),
        initialAngle: stateNumber(ctx.state, p, 'angle', 0),
      }),
    );
  },
};

/* ------------------------------------------------------------------ */
/* Karakter LCD (HD44780)                                               */
/* ------------------------------------------------------------------ */

const LCD_DATA_PINS = ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'] as const;

function lcdFamily(params: ParamReader): LogicFamily {
  return {
    name: 'HD44780',
    vilRatio: params.num('vilRatio'),
    vihRatio: params.num('vihRatio'),
    outputResistanceHigh: 1e3,
    outputResistanceLow: 1e3,
    transitionTime: 20e-9,
    minSupply: params.num('minSupply'),
  };
}

export const characterLcdModel: ComponentSimulationModel = {
  modelId: 'lcd-1602',
  aliases: ['lcd-16x2', 'hd44780', 'character-lcd'],
  displayName: { tr: 'Karakter LCD 16×2 (HD44780)', en: 'Character LCD 16×2 (HD44780)' },
  category: 'display',
  domain: 'mixed',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    pin('vss', ['gnd', '1'], 'ground'),
    pin('vdd', ['vcc', '2'], 'power'),
    pin('v0', ['vo', 'contrast', '3']),
    { id: 'rs', aliases: ['4'], digital: { direction: 'input' } },
    { id: 'rw', aliases: ['r/w', '5'], digital: { direction: 'input' } },
    { id: 'e', aliases: ['en', '6'], digital: { direction: 'input' } },
    ...LCD_DATA_PINS.map((name, index) => ({ id: name, aliases: [`db${index}`, String(7 + index)], digital: { direction: 'input' as const } })),
    pin('a', ['led+', '15']),
    pin('k', ['led-', '16']),
  ],
  parameters: [
    numberParam('columns', '', 'Sütun sayısı.', { default: 16, min: 1, max: 40 }),
    numberParam('rows', '', 'Satır sayısı (20×4 ve 16×4 modüllerde 4).', { default: 2, min: 1, max: 4 }),
    numberParam('supplyCurrent', 'A', 'Lojik besleme akımı.', { default: 1.5e-3, min: 0 }),
    numberParam('nominalSupply', 'V', 'Anma besleme gerilimi.', { default: 5, min: 0, exclusiveMin: true }),
    numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: 2.7, min: 0 }),
    numberParam('vilRatio', '', 'Giriş alçak eşiği / besleme gerilimi.', { default: 0.12, min: 0, max: 1 }),
    numberParam('vihRatio', '', 'Giriş yüksek eşiği / besleme gerilimi.', { default: 0.44, min: 0, max: 1 }),
    numberParam('biasResistance', 'Ω', 'VDD ile V0 arasındaki kutuplama merdiveni direnci.', { default: 11e3, min: 0, exclusiveMin: true }),
    numberParam('contrastThreshold', 'V', 'Karakterlerin görünmeye başladığı VDD − V0 gerilimi.', { default: 3.3, min: 0 }),
    numberParam('contrastFull', 'V', 'Tam kontrast için VDD − V0 gerilimi.', { default: 4.3, min: 0 }),
    numberParam('backlightVoltage', 'V', 'Arka ışık LED\'inin anma akımındaki ileri gerilimi.', { default: 3.1, min: 0, exclusiveMin: true }),
    numberParam('backlightCurrent', 'A', 'Arka ışık anma akımı.', { default: 0.02, min: 0, exclusiveMin: true }),
    numberParam('backlightResistance', 'Ω', 'Modül üzerindeki arka ışık seri direnci.', { default: 100, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    'HD44780 denetleyicisi davranışsal olarak modellenir: 8 ve 4 bit yazma arayüzü, komut kümesi, DDRAM/CGRAM, ekran ' +
      'kaydırma ve komut yürütme süreleri (meşgulken gelen yazma yok sayılır). Okuma işlemleri (meşgul bayrağı) yoktur: ' +
      'R/W ucu toprağa bağlı olmalıdır; bağlı değilse iç çekme nedeniyle yüksek okunur ve yazmalar kabul edilmez.',
    'Kontrast, VDD − V0 geriliminin eşiklerle doğrusal karşılaştırmasıdır; V0 bağlı değilse karakterler görünmez. ' +
      'Arka ışık seri dirençli tek LED\'dir. LCD sıvı kristalinin tepki süresi ve görüş açısı modellenmez.',
    'Karakter ROM\'unun yalnızca ASCII bölümü (0x20–0x7D) okunur metne çevrilir; diğer kodlar ve özel karakterler ' +
      'durum alanında kod olarak verilir.',
  ],
  validation: validated('4 bit ve 8 bit başlatma dizileri, DDRAM adresleme, ekran kaydırma, özel karakter ve meşgul süresi işlev testleri', EXTENDED_TESTS),
  digitalInterface: { supplyPin: 'vdd', groundPin: 'vss', family: lcdFamily },
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const [vdd, vss] = [ctx.node('vdd'), ctx.node('vss')];
    const supplyCurrent = p.num('supplyCurrent');
    if (supplyCurrent > 0) ctx.add(new Resistor(ctx.elementId('supply'), ctx.componentId, vdd, vss, p.num('nominalSupply') / supplyCurrent, ['vdd', 'vss']));
    ctx.add(new Resistor(ctx.elementId('bias'), ctx.componentId, vdd, ctx.node('v0'), p.num('biasResistance'), ['vdd', 'v0']));
    if (ctx.isConnected('a') && ctx.isConnected('k')) {
      const inner = ctx.internalNode('backlight');
      ctx.add(new Resistor(ctx.elementId('rled'), ctx.componentId, ctx.node('a'), inner, p.num('backlightResistance'), ['a', null]));
      const led = ledJunction(p.num('backlightVoltage'), p.num('backlightCurrent'), 3, 2);
      buildDiode(ctx, 'led', inner, ctx.node('k'), led.parameters, led.rs, [null, 'k']);
    }
    if (ctx.mixed === null) {
      ctx.diagnostics.add('MODEL_ANALYSIS_UNSUPPORTED', {
        params: { componentId: ctx.componentId, modelId: 'lcd-1602', analysis: 'karma sinyal katmanı olmadan' },
        componentIds: [ctx.componentId],
      });
      return;
    }
    ctx.mixed.buildDigitalComponent({
      componentId: ctx.componentId,
      definitionId: ctx.definitionId,
      model: characterLcdModel,
      params: p,
      state: ctx.state,
      node: (name) => ctx.node(name),
      isConnected: (name) => ctx.isConnected(name),
      definitionPin: (name) => ctx.definitionPin(name),
      elementId: (suffix) => ctx.elementId(suffix),
      add: (element) => ctx.add(element),
      diagnostics: ctx.diagnostics,
    });
  },
  buildDigital(ctx: DigitalBuildContext): void {
    const signal = (name: string): number => (ctx.isConnected(name) ? ctx.input(name) : -1);
    if (!ctx.isConnected('e') || !ctx.isConnected('rs')) return;
    ctx.add(
      new Hd44780(
        ctx.elementId(),
        ctx.componentId,
        { rs: signal('rs'), rw: signal('rw'), enable: signal('e'), data: LCD_DATA_PINS.map((name) => signal(name)) },
        { columns: Math.round(ctx.params.num('columns')), rows: Math.round(ctx.params.num('rows')) },
      ),
    );
  },
  describeState(ctx) {
    const p = ctx.params;
    const bias = (ctx.pinVoltages.vdd ?? 0) - (ctx.pinVoltages.v0 ?? 0);
    const span = p.num('contrastFull') - p.num('contrastThreshold');
    const contrast = span > 0 ? clamp((bias - p.num('contrastThreshold')) / span, 0, 1) : bias >= p.num('contrastThreshold') ? 1 : 0;
    const backlight = ledIntensity(Math.max(0, ctx.pinCurrents.a ?? 0), p.num('backlightCurrent'));
    return { quantities: { contrast, backlight }, state: { contrast, backlight } };
  },
};

/* ------------------------------------------------------------------ */
/* Sensör modülleri                                                      */
/* ------------------------------------------------------------------ */

export const ultrasonicSensorModel: ComponentSimulationModel = {
  modelId: 'ultrasonic-hc-sr04',
  aliases: ['hc-sr04', 'ultrasonic-sensor'],
  displayName: { tr: 'Ultrasonik mesafe sensörü (tetik/yankı)', en: 'Ultrasonic distance sensor (trigger/echo)' },
  category: 'sensor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('vcc', ['1'], 'power'), pin('trig', ['2']), pin('echo', ['3']), pin('gnd', ['4'], 'ground')],
  parameters: [
    numberParam('triggerPulse', 's', 'En kısa tetik darbesi.', { default: 10e-6, min: 0, exclusiveMin: true }),
    numberParam('burstDelay', 's', 'Tetikten yankı darbesinin başına kadar geçen süre.', { default: 450e-6, min: 0 }),
    numberParam('timeout', 's', 'Yankı alınamadığında darbe süresi.', { default: 38e-3, min: 0, exclusiveMin: true }),
    numberParam('soundSpeed', 'm/s', 'Ses hızı.', { default: 343, min: 0, exclusiveMin: true }),
    numberParam('minDistance', 'm', 'Ölçülebilen en kısa mesafe.', { default: 0.02, min: 0 }),
    numberParam('maxDistance', 'm', 'Ölçülebilen en uzun mesafe.', { default: 4, min: 0, exclusiveMin: true }),
    numberParam('supplyCurrent', 'A', 'Besleme akımı.', { default: 15e-3, min: 0 }),
    numberParam('ratedVoltage', 'V', 'Anma besleme gerilimi.', { default: 5, min: 0, exclusiveMin: true }),
    numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: 4.5, min: 0 }),
    numberParam('inputResistance', 'Ω', 'Tetik girişi direnci.', { default: 10e3, min: 0, exclusiveMin: true }),
    numberParam('outputResistance', 'Ω', 'Yankı çıkışı direnci.', { default: 100, min: 0, exclusiveMin: true }),
    numberParam('thresholdRatio', '', 'Lojik eşik / besleme gerilimi.', { default: 0.4, min: 0, max: 1 }),
  ],
  limitations: [
    'Davranış modeli: geçerli bir tetik darbesinden sonra yankı ucu 2·d/c süresince yükselir. Ses dalgasının yayılımı, ' +
      'hedefin açısı ve yüzeyi, sıcaklığın ses hızına etkisi ve ölçüm gürültüsü modellenmez.',
    'Mesafe çevresel giriştir (metre); ölçüm aralığının dışındaki mesafede yankı ucu zaman aşımı süresince yüksek kalır.',
  ],
  validation: validated('Yankı darbesi genişliğinin 2·d/c ile, zaman aşımının parametreyle karşılaştırması', EXTENDED_TESTS),
  environmentInputs: ['distanceM'],
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const distance = stateOrEnvironment(ctx.state, 'distanceM', ctx.environment.distanceM, 0.5);
    ctx.add(
      new UltrasonicRanger(
        ctx.elementId(),
        ctx.componentId,
        [ctx.node('vcc'), ctx.node('gnd'), ctx.node('trig'), ctx.node('echo')],
        ['vcc', 'gnd', 'trig', 'echo'],
        {
          triggerPulse: p.num('triggerPulse'),
          burstDelay: p.num('burstDelay'),
          timeout: p.num('timeout'),
          soundSpeed: p.num('soundSpeed'),
          minDistance: p.num('minDistance'),
          maxDistance: p.num('maxDistance'),
          supplyCurrent: p.num('supplyCurrent'),
          ratedVoltage: p.num('ratedVoltage'),
          minSupply: p.num('minSupply'),
          inputResistance: p.num('inputResistance'),
          outputResistance: p.num('outputResistance'),
          thresholdRatio: p.num('thresholdRatio'),
        },
        distance,
      ),
    );
  },
};

interface SensorModuleOptions {
  modelId: string;
  aliases: string[];
  name: { tr: string; en: string };
  /** Model bacak kimlikleri: [besleme, toprak, çıkış]. */
  pins: [string, string, string];
  pinAliases: [string[], string[], string[]];
  parameters: ComponentSimulationModel['parameters'];
  limitations: string[];
  validation: string;
  environmentInputs?: ComponentSimulationModel['environmentInputs'];
  pullUp?: (params: ParamReader) => number;
  /** Kurulumda bir kez çağrılır; dönen işlev her durum değişikliğinde çıkışı söyler. */
  drive(params: ParamReader, environment: AnalogBuildContext['environment']): (state: ParameterMap, supply: number) => SensorDrive;
}

const MODULE_SUPPLY_PARAMETERS = (current: number, rated: number, minimum: number) => [
  numberParam('supplyCurrent', 'A', 'Besleme akımı.', { default: current, min: 0 }),
  numberParam('ratedVoltage', 'V', 'Anma besleme gerilimi.', { default: rated, min: 0, exclusiveMin: true }),
  numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: minimum, min: 0 }),
];

function sensorModule(options: SensorModuleOptions): ComponentSimulationModel {
  const [supply, ground, output] = options.pins;
  const model: ComponentSimulationModel = {
    modelId: options.modelId,
    aliases: options.aliases,
    displayName: options.name,
    category: 'sensor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins: [pin(supply, options.pinAliases[0], 'power'), pin(ground, options.pinAliases[1], 'ground'), pin(output, options.pinAliases[2])],
    parameters: options.parameters,
    limitations: options.limitations,
    validation: validated(options.validation, EXTENDED_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const p = ctx.params;
      ctx.add(
        new SensorOutput(
          ctx.elementId(),
          ctx.componentId,
          [ctx.node(supply), ctx.node(ground), ctx.node(output)],
          [supply, ground, output],
          {
            supplyCurrent: p.num('supplyCurrent'),
            ratedVoltage: p.num('ratedVoltage'),
            minSupply: p.num('minSupply'),
            pullUpResistance: options.pullUp ? options.pullUp(p) : 0,
          },
          ctx.state,
          options.drive(p, ctx.environment),
        ),
      );
    },
  };
  if (options.environmentInputs) model.environmentInputs = options.environmentInputs;
  return model;
}

export const hallSensorModel = sensorModule({
  modelId: 'hall-sensor',
  aliases: ['a3144', 'hall-switch'],
  name: { tr: 'Hall etkili anahtar (açık kollektör)', en: 'Hall-effect switch (open collector)' },
  pins: ['vcc', 'gnd', 'out'],
  pinAliases: [['1', 'vs'], ['2'], ['3', 'output']],
  parameters: [
    numberParam('operatePoint', 'T', 'Çıkışın iletime geçtiği manyetik akı yoğunluğu B_OP.', { default: 0.012, min: 0, exclusiveMin: true }),
    numberParam('releasePoint', 'T', 'Çıkışın bıraktığı manyetik akı yoğunluğu B_RP.', { default: 0.008, min: 0 }),
    numberParam('onResistance', 'Ω', 'İletimdeki çıkış transistörünün direnci.', { default: 10, min: 0, exclusiveMin: true }),
    ...MODULE_SUPPLY_PARAMETERS(4.5e-3, 5, 4.5),
  ],
  limitations: [
    'Tek kutuplu Hall anahtarı: alan B_OP\'yi aşınca açık kollektör çıkış toprağa çeker, B_RP\'nin altına inince bırakır ' +
      '(histerezis). Çıkış için dışarıdan çekme direnci gerekir. Tepki süresi ve sıcaklık kayması modellenmez.',
    'Manyetik akı yoğunluğu (tesla) çevresel giriştir.',
  ],
  validation: 'Çalışma/bırakma noktaları arasındaki histerezis ve çekme dirençli çıkış geriliminin analitik karşılaştırması',
  environmentInputs: ['magneticFieldT'],
  drive(params, environment) {
    let active = false;
    const on = params.num('onResistance');
    return (state) => {
      const field = stateOrEnvironment(state, 'magneticFieldT', environment.magneticFieldT, 0);
      if (field >= params.num('operatePoint')) active = true;
      else if (field <= params.num('releasePoint')) active = false;
      return active ? { kind: 'sink', resistance: on } : { kind: 'open' };
    };
  },
});

export const pirSensorModel = sensorModule({
  modelId: 'pir-sensor',
  aliases: ['hc-sr501', 'pir'],
  name: { tr: 'PIR hareket sensörü modülü', en: 'PIR motion sensor module' },
  pins: ['vcc', 'gnd', 'out'],
  pinAliases: [['1'], ['3'], ['2', 'output']],
  parameters: [
    booleanParam('motionDetected', 'Hareket algılanıyor mu (etkileşimli).', false),
    numberParam('outputHighVoltage', 'V', 'Hareket algılandığında çıkış gerilimi.', { default: 3.3, min: 0, exclusiveMin: true }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci.', { default: 1e3, min: 0, exclusiveMin: true }),
    ...MODULE_SUPPLY_PARAMETERS(65e-6, 5, 4.5),
  ],
  limitations: [
    'Davranış modeli: "hareket algılandı" durumu çıkışı 3,3 V\'a, aksi durum 0 V\'a sürer. Piroelektrik algılayıcı, ' +
      'Fresnel merceği, tutma süresi ve yeniden tetikleme ayarı modellenmez; hareket, bileşenin etkileşimli durumudur.',
  ],
  validation: 'Hareket durumuna göre çıkış seviyesinin ve yük altındaki gerilimin analitik karşılaştırması',
  drive(params) {
    const resistance = params.num('outputResistance');
    const high = params.num('outputHighVoltage');
    return (state) => ({ kind: 'level', voltage: stateBoolean(state, params, 'motionDetected') ? high : 0, resistance });
  },
});

export const irReceiverModel = sensorModule({
  modelId: 'ir-receiver',
  aliases: ['tsop38238', 'vs1838b', 'ir-demodulator'],
  name: { tr: 'Kızılötesi alıcı (kip çözücülü)', en: 'Infrared receiver (demodulating)' },
  pins: ['vs', 'gnd', 'out'],
  pinAliases: [['vcc', '3'], ['2'], ['1', 'output']],
  parameters: [
    booleanParam('irSignalPresent', 'Taşıyıcı frekansında kızılötesi işaret alınıyor mu (etkileşimli).', false),
    numberParam('pullUpResistance', 'Ω', 'Çıkıştaki iç çekme direnci.', { default: 30e3, min: 0, exclusiveMin: true }),
    numberParam('onResistance', 'Ω', 'Etkin (alçak) durumdaki çıkış direnci.', { default: 60, min: 0, exclusiveMin: true }),
    ...MODULE_SUPPLY_PARAMETERS(0.35e-3, 5, 2.5),
  ],
  limitations: [
    'Davranış modeli: taşıyıcı alınırken çıkış alçağa çekilir (etkin alçak), aksi halde iç çekme direnciyle beslemede ' +
      'kalır. Taşıyıcı frekansı süzgeci, otomatik kazanç denetimi ve kod çözme zamanlaması modellenmez; "işaret var" ' +
      'bilgisi bileşenin etkileşimli durumudur.',
  ],
  validation: 'Boşta ve etkin durumda çıkış geriliminin (iç çekme / çıkış direnci bölücüsü) analitik karşılaştırması',
  pullUp: (params) => params.num('pullUpResistance'),
  drive(params) {
    const on = params.num('onResistance');
    return (state) => (stateBoolean(state, params, 'irSignalPresent') ? { kind: 'sink', resistance: on } : { kind: 'open' });
  },
});

export const soilMoistureModel = sensorModule({
  modelId: 'soil-moisture-sensor',
  aliases: ['soil-moisture', 'capacitive-soil-sensor'],
  name: { tr: 'Toprak nemi sensörü (analog çıkışlı)', en: 'Soil moisture sensor (analog output)' },
  pins: ['vcc', 'gnd', 'aout'],
  pinAliases: [['2'], ['1'], ['3', 'out', 'a0']],
  parameters: [
    numberParam('soilMoisture', '%', 'Toprak nemi (etkileşimli).', { default: 30, min: 0, max: 100 }),
    numberParam('outputVoltageDry', 'V', 'Kuru topraktaki (0 %) çıkış gerilimi.', { default: 2.8 }),
    numberParam('outputVoltageWet', 'V', 'Islak topraktaki (100 %) çıkış gerilimi.', { default: 1.2 }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci.', { default: 1e3, min: 0, exclusiveMin: true }),
    ...MODULE_SUPPLY_PARAMETERS(5e-3, 5, 3.0),
  ],
  limitations: [
    'Çıkış gerilimi nemle doğrusal değişir (kuru ve ıslak uç değerleri arasında). Gerçek kapasitif sensörün doğrusal ' +
      'olmayan eğrisi, toprak türü ve sıcaklık etkisi modellenmez; nem, bileşenin etkileşimli durumudur.',
  ],
  validation: 'Nem değerine göre çıkış geriliminin doğrusal ara değerle karşılaştırması',
  drive(params) {
    const resistance = params.num('outputResistance');
    return (state) => {
      const moisture = clamp(stateNumber(state, params, 'soilMoisture', 30), 0, 100) / 100;
      const dry = params.num('outputVoltageDry');
      return { kind: 'level', voltage: dry + (params.num('outputVoltageWet') - dry) * moisture, resistance };
    };
  },
});

/* ------------------------------------------------------------------ */
/* Tezgâh ölçü aletleri                                                 */
/* ------------------------------------------------------------------ */

export const benchMultimeterModel: ComponentSimulationModel = {
  modelId: 'multimeter',
  aliases: ['dmm', 'digital-multimeter', 'bench-multimeter'],
  displayName: { tr: 'Dijital multimetre', en: 'Digital multimeter' },
  category: 'instrument',
  domain: 'instrument',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  // Kırmızı prob iki girişten birine takılır; öteki boş kalır.
  pins: [optionalPin('v', ['vohm', 'vΩ', 'vΩma', '2']), pin('com', ['common', '3']), optionalPin('a', ['amp', '10a', '1'])],
  parameters: [
    enumParam('mode', [...METER_MODES], 'dc-voltage', 'Ölçüm kipi (seçici düğme).'),
    numberParam('inputResistance', 'Ω', 'Gerilim kiplerinde giriş direnci.', { default: 10e6, min: 0, exclusiveMin: true }),
    numberParam('shuntResistance', 'Ω', 'Akım girişi şönt direnci.', { default: 0.1, min: 0, exclusiveMin: true }),
    numberParam('ohmsVoltage', 'V', 'Direnç ölçümünde açık devre sınama gerilimi.', { default: 0.5, min: 0, exclusiveMin: true }),
    numberParam('ohmsResistance', 'Ω', 'Direnç ölçümü sınama kaynağının iç direnci.', { default: 1e3, min: 0, exclusiveMin: true }),
    numberParam('diodeVoltage', 'V', 'Diyot sınamasında açık devre gerilimi.', { default: 2.8, min: 0, exclusiveMin: true }),
    numberParam('diodeResistance', 'Ω', 'Diyot sınaması kaynağının iç direnci.', { default: 2.2e3, min: 0, exclusiveMin: true }),
    numberParam('continuityThreshold', 'Ω', 'Süreklilik sesi eşiği.', { default: 50, min: 0, exclusiveMin: true }),
    numberParam('maxResistance', 'Ω', 'Gösterilen en büyük direnç.', { default: 40e6, min: 0, exclusiveMin: true }),
    numberParam('maxCurrent', 'A', 'Akım girişinin sigorta değeri.', { default: 10, min: 0, exclusiveMin: true }),
    numberParam('window', 's', 'Ölçüm penceresi (ortalama, etkin değer ve frekans için).', { default: 0.2, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    'Alet devrenin bir parçasıdır: gerilim kiplerinde VΩ–COM arasında 10 MΩ, A–COM arasında her kipte 0,1 Ω şönt vardır; ' +
      'direnç, süreklilik ve diyot kiplerinde VΩ–COM arasına sınama kaynağı bağlanır (0,5 V / 1 kΩ ve 2,8 V / 2,2 kΩ).',
    'Ortalama, gerçek etkin değer ve frekans, geçici durum analizinde bir ölçüm penceresi (varsayılan 0,2 s) üzerinden ' +
      'hesaplanır; pencere dolana kadar o ana kadarki değer gösterilir. DC çalışma noktasında AC ve frekans okuması 0\'dır.',
    'Otomatik kademe varsayılır (kademe hatası, sayım çözünürlüğü, doğruluk sınıfı yoktur). Sigorta atması modellenmez: ' +
      'aşırı akım yalnızca uyarı olarak bildirilir. Kapasite, sıcaklık ve transistör sınama kipleri yoktur.',
  ],
  validation: validated('Pil gerilimi, seri akım, direnç, diyot ileri gerilimi, etkin değer ve frekans okumalarının analitik karşılaştırması', INSTRUMENT_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    addMultimeter(ctx, { pin: 'a', shuntResistance: p.num('shuntResistance'), maxCurrent: p.num('maxCurrent') });
  },
};

/** Multimetreyi, akımı ölçen yuvasıyla birlikte devreye ekler. */
export function addMultimeter(ctx: AnalogBuildContext, currentJack: { pin: string; shuntResistance: number; maxCurrent: number }): void {
  const p = ctx.params;
  const mode = stateString(ctx.state, p, 'mode', 'dc-voltage');
  if (!isMeterMode(mode)) throw new ParameterError('mode', mode, `Bilinmeyen ölçüm kipi. Geçerli: ${METER_MODES.join(', ')}.`);
  ctx.add(
    new Multimeter(
      ctx.elementId(),
      ctx.componentId,
      [ctx.node('v'), ctx.node('com'), ctx.node(currentJack.pin)],
      ['v', 'com', currentJack.pin],
      {
        inputResistance: p.num('inputResistance'),
        shuntResistance: currentJack.shuntResistance,
        ohmsVoltage: p.num('ohmsVoltage'),
        ohmsResistance: p.num('ohmsResistance'),
        diodeVoltage: p.num('diodeVoltage'),
        diodeResistance: p.num('diodeResistance'),
        continuityThreshold: p.num('continuityThreshold'),
        maxResistance: p.num('maxResistance'),
        maxCurrent: currentJack.maxCurrent,
        window: p.num('window'),
        voltageJackConnected: ctx.isConnected('v'),
        currentJackConnected: ctx.isConnected(currentJack.pin),
        commonConnected: ctx.isConnected('com'),
      },
      mode,
    ),
  );
}

export const benchOscilloscopeModel: ComponentSimulationModel = {
  modelId: 'oscilloscope',
  aliases: ['scope', 'bench-oscilloscope', 'dso'],
  displayName: { tr: 'Osiloskop (2 kanal)', en: 'Oscilloscope (2 channels)' },
  category: 'instrument',
  domain: 'instrument',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  // Tek kanalla ölçüm olağandır: kullanılmayan kanal boş kalır.
  pins: [optionalPin('ch1', ['1', 'a']), optionalPin('ch2', ['2', 'b']), pin('gnd', ['3', 'ground'], 'ground')],
  parameters: [
    numberParam('timeDiv', 's', 'Zaman tabanı (saniye/bölme).', { default: 1e-3, min: 0, exclusiveMin: true }),
    numberParam('voltsDiv1', 'V', 'Kanal 1 düşey ölçeği (volt/bölme).', { default: 1, min: 0, exclusiveMin: true }),
    numberParam('voltsDiv2', 'V', 'Kanal 2 düşey ölçeği (volt/bölme).', { default: 1, min: 0, exclusiveMin: true }),
    numberParam('triggerLevel', 'V', 'Tetik seviyesi.', { default: 0 }),
    numberParam('triggerSource', '', 'Tetik kaynağı kanalı (1 ya da 2).', { default: 1, min: 1, max: 2 }),
    booleanParam('running', 'Yakalama sürüyor mu (çalıştır/durdur).', true),
    numberParam('inputResistance', 'Ω', 'Kanal giriş direnci.', { default: 1e6, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    'Her kanal toprağa göre 1 MΩ giriş direncidir (giriş kapasitesi ve prob zayıflatması modellenmez); iki kanalın ' +
      'toprağı ortaktır.',
    'Yakalama: yükselen kenar tetiği, süpürme başına 120 nokta (10 bölme), kabul edilen zaman adımları arasında doğrusal ' +
      'ara değerleme. Tetik gelmezse serbest süpürme yapılır. Ön tetik belleği, tek atış kipi ve bant genişliği sınırı yoktur.',
    'İz yalnızca geçici durum ve canlı simülasyonda oluşur; DC çalışma noktasında kanalın seviyesinde düz çizgi gösterilir.',
  ],
  validation: validated('Sinüs ve kare dalgada tepe-tepe, etkin değer, frekans ölçümleri ve ekran izinin analitik karşılaştırması', INSTRUMENT_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const base = {
      timeDiv: p.num('timeDiv'),
      voltsDiv1: p.num('voltsDiv1'),
      voltsDiv2: p.num('voltsDiv2'),
      triggerLevel: p.num('triggerLevel'),
      triggerSource: p.num('triggerSource') >= 1.5 ? 2 : 1,
      running: p.bool('running'),
    };
    ctx.add(
      new Oscilloscope(
        ctx.elementId(),
        ctx.componentId,
        [ctx.node('ch1'), ctx.node('ch2'), ctx.node('gnd')],
        ['ch1', 'ch2', 'gnd'],
        { inputResistance: p.num('inputResistance'), channel1Connected: ctx.isConnected('ch1'), channel2Connected: ctx.isConnected('ch2') },
        scopeSettingsFrom(ctx.state, base),
      ),
    );
  },
};

export const GENERATOR_WAVEFORMS = ['sine', 'square', 'triangle'] as const;

/** Tezgâh üretecinin dalga biçimi. */
export function generatorWaveform(kind: string, options: { offset: number; amplitude: number; frequency: number; dutyCycle: number }): WaveformSpec {
  const { offset, amplitude, frequency, dutyCycle } = options;
  if (kind === 'square') {
    if (!(dutyCycle > 0 && dutyCycle < 1)) throw new ParameterError('dutyCycle', dutyCycle, 'Görev oranı 0 ile 1 arasında (hariç) olmalı.');
    return squareWave(offset, amplitude, frequency, dutyCycle, {});
  }
  if (kind === 'triangle') return { type: 'triangle', offset, amplitude, frequency, symmetry: 0.5 };
  if (kind === 'sine') return { type: 'sine', offset, amplitude, frequency };
  throw new ParameterError('waveform', kind, `Bilinmeyen dalga biçimi. Geçerli: ${GENERATOR_WAVEFORMS.join(', ')}.`);
}

/** Tezgâh fonksiyon üretecinin frekansı: kadran × kademe. */
export function benchGeneratorFrequency(params: ParamReader): number {
  return params.num('dial') * params.num('range');
}

export const benchFunctionGeneratorModel: ComponentSimulationModel = {
  modelId: 'bench-function-generator',
  aliases: ['function-generator-bench', 'fg-bench'],
  displayName: { tr: 'Fonksiyon üreteci (tezgâh tipi)', en: 'Function generator (bench)' },
  category: 'instrument',
  domain: 'instrument',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('out', ['output', '+', '1']), pin('gnd', ['ground', '-', '2'], 'ground')],
  parameters: [
    enumParam('waveform', [...GENERATOR_WAVEFORMS], 'sine', 'Dalga biçimi.'),
    numberParam('dial', '', 'Frekans kadranı (1 – 10).', { default: 1, min: 0, exclusiveMin: true }),
    numberParam('range', 'Hz', 'Frekans kademesi (çarpan).', { default: 1000, min: 0, exclusiveMin: true }),
    numberParam('amplitude', 'V', 'Tepe genlik (yüksüz).', { default: 1, min: 0 }),
    numberParam('offset', 'V', 'DC ofset.', { default: 0 }),
    numberParam('dutyCycle', '', 'Kare dalga görev oranı (0..1).', { default: 0.5, min: 0, max: 1 }),
    booleanParam('outputEnabled', 'Çıkış açık mı.', true),
    numberParam('outputResistance', 'Ω', 'Çıkış empedansı.', { default: 50, min: 0, exclusiveMin: true }),
    numberParam('offResistance', 'Ω', 'Çıkış kapalıyken uçlar arasındaki direnç.', { default: 1e9, min: 0, exclusiveMin: true }),
    numberParam('acMagnitude', '', 'AC analizi küçük sinyal genliği (frekans taramasının giriş kaynağı olduğunda 1).', { default: 0, min: 0 }),
  ],
  limitations: [
    'İdeal dalga biçimi kaynağı + sabit çıkış direnci (50 Ω): genlik yüksüz tepe değeridir, yük altında bölünür. ' +
      'Bozulma, frekans kararlılığı, bant genişliği ve çıkış akımı sınırı modellenmez.',
    'AC (frekans) taramasında giriş kaynağı olarak seçilebilir: tarama, dalga biçimi ve genlik ayarından bağımsız ' +
      'olarak birim genlikli küçük sinyalle yapılır; çıkış direnci (50 Ω) hesaba katılır.',
    'Frekans = kadran × kademe. Çıkış kapalıyken uçlar yüksek dirençle ayrılır. Dalga biçimi, frekans, genlik ya da ' +
      'ofset çalışırken değiştirilirse canlı simülasyon yeni değerlerle yeniden başlatılır.',
  ],
  validation: validated('Sinüs, kare ve üçgen dalganın tepe, etkin değer ve frekansının; 50 Ω yük bölücüsünün analitik karşılaştırması', INSTRUMENT_TESTS),
  sourceTerminals: ['out', 'gnd'],
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const [out, gnd] = [ctx.node('out'), ctx.node('gnd')];
    if (!p.bool('outputEnabled')) {
      ctx.add(new Resistor(ctx.elementId(), ctx.componentId, out, gnd, p.num('offResistance'), ['out', 'gnd']));
      return;
    }
    const frequency = benchGeneratorFrequency(p);
    const [amplitude, offset] = [p.num('amplitude'), p.num('offset')];
    const waveform = generatorWaveform(p.str('waveform'), { offset, amplitude, frequency, dutyCycle: p.num('dutyCycle') });
    ctx.add(
      new VoltageSource(ctx.elementId(), ctx.componentId, out, gnd, { waveform, seriesResistance: p.num('outputResistance'), acMagnitude: p.numOr('acMagnitude', 0) }, ['out', 'gnd']),
    );
  },
  describeState(ctx) {
    const enabled = ctx.params.bool('outputEnabled');
    return {
      quantities: { frequency: benchGeneratorFrequency(ctx.params), outputVoltage: (ctx.pinVoltages.out ?? 0) - (ctx.pinVoltages.gnd ?? 0) },
      state: { outputEnabled: enabled, waveform: ctx.params.str('waveform') },
    };
  },
};

export const EXTENDED_MODELS: ComponentSimulationModel[] = [
  bridgeRectifierModel,
  resistorNetworkModel,
  dipSwitchModel,
  rotaryEncoderModel,
  passiveBuzzerModel,
  ptcThermistorModel,
  photodiodeModel,
  optocouplerModel,
  jfetNModel,
  jfetPModel,
  scrModel,
  triacModel,
  servoMotorModel,
  stepperMotorModel,
  characterLcdModel,
  ultrasonicSensorModel,
  hallSensorModel,
  pirSensorModel,
  irReceiverModel,
  soilMoistureModel,
  benchMultimeterModel,
  benchOscilloscopeModel,
  benchFunctionGeneratorModel,
];
