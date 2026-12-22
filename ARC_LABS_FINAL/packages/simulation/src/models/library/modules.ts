/**
 * Hazır sensör kartları ve basit algılayıcılar: karşılaştırıcılı (LM393) modüller, bölücü kartlar, Hall
 * algılayıcıları, uzaklık, kuvvet, ivme ve sıcaklık algılayıcıları. Ölçülen büyüklük her birinde çalışırken
 * değiştirilebilen bir giriştir.
 */

import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { Toggle, toggling } from '../elements/functional.ts';
import { booleanParam, clamp, live, numberParam } from './helpers.ts';
import { chip, part, type PartBuilder } from './part.ts';
import { probe } from './converters.ts';

const TESTS = ['tests/models/modules.test.ts'];
type EnvironmentInputs = NonNullable<ComponentSimulationModel['environmentInputs']>;

/* ------------------------------------------------------------------ */
/* Ortak eğriler                                                         */
/* ------------------------------------------------------------------ */

/** LDR: 10 lx'teki dirençten üs yasasıyla. */
const lightResistance = (lux: number, at10: number, gamma: number): number => clamp(at10 * (10 / Math.max(lux, 0.01)) ** gamma, 50, 5e6);
/** NTC: B denklemi. */
const thermistorResistance = (celsius: number, at25: number, beta: number): number =>
  at25 * Math.exp(beta * (1 / (celsius + 273.15) - 1 / 298.15));

const LDR_PARAMS = [
  numberParam('resistanceAt10Lux', 'Ω', 'LDR\'nin 10 lx\'teki direnci.', { default: 15e3, min: 0, exclusiveMin: true }),
  numberParam('gamma', '', 'LDR eğim katsayısı.', { default: 0.7, min: 0.1, max: 2 }),
];
const NTC_PARAMS = [
  numberParam('resistance25', 'Ω', 'Termistörün 25 °C\'deki direnci.', { default: 10e3, min: 0, exclusiveMin: true }),
  numberParam('beta', 'K', 'Termistörün B katsayısı.', { default: 3950, min: 500, max: 8000 }),
];
const SERIES = numberParam('seriesResistance', 'Ω', 'Kart üzerindeki bölücü direnci.', { default: 10e3, min: 0, exclusiveMin: true });

/* ------------------------------------------------------------------ */
/* Karşılaştırıcılı modüller                                             */
/* ------------------------------------------------------------------ */

interface ComparatorModule {
  id: string;
  aliases?: string[];
  tr: string;
  en: string;
  pins: string;
  /** 5 V'ta çekilen akım (A). */
  amps: number;
  params: ParameterSpec[];
  environment?: EnvironmentInputs;
  /** AO ucunun iç direnci. */
  ohms?(p: PartBuilder): number;
  /** AO geriliminin beslemeye oranı (yüksüz). */
  ratio(p: PartBuilder, time: number, settled: boolean): number;
  maxTimeStep?(p: PartBuilder): number;
  /** Algılama: AO eşiğin altına mı iner (true), üstüne mi çıkar (false). */
  below: boolean;
  /** Algılandığında DO alçak mı. */
  activeLow: boolean;
  threshold: number;
  limits: string[];
  check: string;
}

const COMPARATOR_LIMIT =
  'DO, LM393\'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.';

function comparatorModule(options: ComparatorModule): ComponentSimulationModel {
  return part({
    id: options.id,
    aliases: options.aliases ?? [],
    tr: options.tr,
    en: options.en,
    category: 'sensor',
    pins: options.pins,
    ...(options.environment ? { environment: options.environment } : {}),
    params: [
      ...options.params,
      live(numberParam('threshold', '%', 'Eşik potansiyometresinin konumu (beslemenin yüzdesi).', { default: options.threshold, min: 0, max: 100 })),
      numberParam('supplyCurrent', 'A', 'Kartın çektiği akım (güç LED\'i dahil).', { default: options.amps, min: 0 }),
    ],
    limits: [COMPARATOR_LIMIT, ...options.limits],
    check: options.check,
    tests: TESTS,
    build(p) {
      const ohms = options.ohms?.(p) ?? 1e3;
      p.f('board', 'sensor-board', ['vcc', 'gnd', 'ao', 'do'], (...pins) => {
        const [vcc, gnd, analog, digital] = pins as [number, number, number, number];
        // Algılama payı: pozitif değer "algılandı" yönündedir.
        const excess = (volts: Float64Array): number => {
          const supply = (volts[vcc] as number) - (volts[gnd] as number);
          const level = (volts[analog] as number) - (volts[gnd] as number);
          if (supply < 1.5) return -1;
          const difference = level - (p.num('threshold') / 100) * supply;
          return options.below ? -difference : difference;
        };
        const detected = new Toggle({ rise: (v) => excess(v) - 5e-3, fall: (v) => -excess(v) - 5e-3, seconds: 1e-6 });
        return {
          ...toggling([detected]),
          currents(f) {
            const supply = Math.max(f.v(vcc, gnd), 0);
            const on = f.level(detected.ramp);
            f.load(vcc, gnd, p.num('supplyCurrent'));
            f.source(analog, gnd, supply * clamp(options.ratio(p, f.time, f.settled), 0, 1), ohms);
            f.resistor(vcc, digital, 10e3);
            f.switch(digital, gnd, options.activeLow ? on : 1 - on, 60);
          },
          ...(options.maxTimeStep ? { maxTimeStep: () => options.maxTimeStep!(p) } : {}),
          state: (volts) => ({ detected: detected.on, analogVoltage: (volts[analog] as number) - (volts[gnd] as number) }),
          visual: () => ({ ledIntensity: detected.on ? 1 : 0 }),
        };
      });
    },
  });
}

const BOARD_PINS = 'vcc=p:p gnd=g:g do:a? ao:a?';
/** KY serisi kartlarda ölçülen değer büyüdükçe AO gerilimi düşer, DO eşik aşılınca yükselir. */
const KY_LIMIT = 'KY kartlarında işaret terstir: ölçülen değer büyüdükçe AO gerilimi düşer; eşik aşılınca DO yükselir.';
const soundPressure = (level: number): number => (level > 0 ? 20e-6 * 10 ** (level / 20) * Math.SQRT2 : 0);

const comparatorModules = [
  comparatorModule({
    id: 'light-comparator-module',
    aliases: ['ldr-module'],
    tr: 'Işık sensörü modülü (LDR + LM393)',
    en: 'Light sensor module (LDR + LM393)',
    pins: BOARD_PINS,
    amps: 4e-3,
    environment: ['illuminanceLux'],
    params: [...LDR_PARAMS, SERIES],
    ohms: (p) => {
      const ldr = lightResistance(100, p.num('resistanceAt10Lux'), p.num('gamma'));
      return (ldr * p.num('seriesResistance')) / (ldr + p.num('seriesResistance'));
    },
    ratio(p) {
      const ldr = lightResistance(p.num('illuminanceLux'), p.num('resistanceAt10Lux'), p.num('gamma'));
      return ldr / (ldr + p.num('seriesResistance'));
    },
    below: true,
    activeLow: true,
    threshold: 50,
    limits: ['Aydınlıkta AO düşer; ışık eşiği aşınca DO alçalır. AO\'nun iç direnci 100 lx\'teki değerinde sabit alınır.'],
    check: 'Bölücü gerilimi ve eşikte DO',
  }),
  comparatorModule({
    id: 'line-sensor-module',
    aliases: ['tcrt5000-module'],
    tr: 'Çizgi izleme modülü (TCRT5000 + LM393)',
    en: 'Line-tracking module (TCRT5000 + LM393)',
    pins: BOARD_PINS,
    amps: 25e-3,
    params: [live(numberParam('reflectance', '%', 'Yüzeyin yansıttığı kızılötesi ışık (siyah ≈ 5, beyaz ≈ 90).', { default: 90, min: 0, max: 100 }))],
    ohms: () => 5e3,
    ratio: (p) => 1 - 0.0095 * p.num('reflectance'),
    below: true,
    activeLow: true,
    threshold: 50,
    limits: ['Yansıtan yüzeyde AO düşer ve DO alçalır; siyah çizgide ikisi de yükselir. Uzaklığın etkisi yansıtma yüzdesinin içindedir.'],
    check: 'Beyaz ve siyah yüzeyde AO ile DO',
  }),
  comparatorModule({
    id: 'gas-sensor-module',
    aliases: ['mq-module'],
    tr: 'Gaz sensörü modülü (MQ serisi + LM393)',
    en: 'Gas sensor module (MQ series + LM393)',
    pins: BOARD_PINS,
    amps: 155e-3,
    params: [
      live(numberParam('gasConcentration', 'ppm', 'Sensörün asıl gazının derişimi (etkileşimli).', { default: 0, min: 0, max: 100e3 })),
      numberParam('curveScale', 'ppm', 'Rs/R0 = 1 noktasındaki derişim (a).', { default: 574.25, min: 0, exclusiveMin: true }),
      numberParam('curveExponent', '', 'ppm = a·(Rs/R0)^b bağıntısının üssü (b).', { default: -2.222, min: -10, max: -0.1 }),
      numberParam('cleanAirRatio', '', 'Temiz havadaki Rs/R0 oranı.', { default: 9.83, min: 1, max: 200 }),
      numberParam('sensorResistance', 'Ω', 'R0: sensörün başvuru direnci (örnekten örneğe değişir).', { default: 5e3, min: 0, exclusiveMin: true }),
      numberParam('loadResistance', 'Ω', 'RL: karttaki yük direnci.', { default: 1e3, min: 0, exclusiveMin: true }),
    ],
    ohms: (p) => p.num('loadResistance'),
    ratio(p) {
      const gas = p.num('gasConcentration');
      const relative = gas > 0 ? (gas / p.num('curveScale')) ** (1 / p.num('curveExponent')) : p.num('cleanAirRatio');
      const resistance = p.num('sensorResistance') * Math.min(relative, p.num('cleanAirRatio'));
      return p.num('loadResistance') / (p.num('loadResistance') + resistance);
    },
    below: false,
    activeLow: true,
    threshold: 20,
    limits: [
      'Derişim arttıkça sensör direnci düşer, AO yükselir; eşik aşılınca DO alçalır. Eğri: ppm = a·(Rs/R0)^b (veri sayfası eğrisinin üs yasası uyarlaması).',
      'Isınma süresi, nem ve sıcaklık etkisi ile öteki gazlara duyarlılık modellenmez. R0 kalibre edilmemiş tipik bir değerdir.',
    ],
    check: 'Veri sayfası eğrisinden hesaplanan bölücü gerilimi',
  }),
  comparatorModule({
    id: 'flame-sensor-module',
    aliases: ['ky-026'],
    tr: 'Alev sensörü modülü (IR alıcı + LM393)',
    en: 'Flame sensor module (IR receiver + LM393)',
    pins: BOARD_PINS,
    amps: 4e-3,
    params: [live(numberParam('flameLevel', '%', 'Alıcıya gelen alev ışığı (0 = alev yok, 100 = alıcı doymuş).', { default: 0, min: 0, max: 100 }))],
    ohms: () => 5e3,
    ratio: (p) => 0.96 - 0.0092 * p.num('flameLevel'),
    below: true,
    activeLow: false,
    threshold: 60,
    limits: [KY_LIMIT, 'Alevin uzaklığı ve açısı ayrıca hesaplanmaz; etki yüzde olarak verilir.'],
    check: 'Alev yokken ve varken AO ile DO',
  }),
  comparatorModule({
    id: 'thermistor-module',
    aliases: ['ky-028'],
    tr: 'Sıcaklık modülü (NTC + LM393)',
    en: 'Temperature module (NTC + LM393)',
    pins: BOARD_PINS,
    amps: 4e-3,
    environment: ['temperatureC'],
    params: [...NTC_PARAMS, SERIES],
    ohms: (p) => p.num('seriesResistance') / 2,
    ratio(p) {
      const ntc = thermistorResistance(p.num('temperatureC'), p.num('resistance25'), p.num('beta'));
      return ntc / (ntc + p.num('seriesResistance'));
    },
    below: true,
    activeLow: false,
    threshold: 40,
    limits: [KY_LIMIT, 'AO\'nun iç direnci 25 °C\'deki değerinde sabit alınır; termistörün kendi ısınması yoktur.'],
    check: 'B denklemiyle hesaplanan bölücü gerilimi',
  }),
  comparatorModule({
    id: 'touch-module',
    aliases: ['ky-036'],
    tr: 'Metal dokunma modülü (KY-036)',
    en: 'Metal touch module (KY-036)',
    pins: BOARD_PINS,
    amps: 4e-3,
    params: [live(booleanParam('touched', 'Uca dokunuluyor mu (etkileşimli).', false))],
    ohms: () => 10e3,
    ratio: (p) => (p.flag('touched') ? 0.12 : 0.95),
    below: true,
    activeLow: false,
    threshold: 50,
    limits: [KY_LIMIT, 'Gerçek kartta dokunma şebeke uğultusunu büyütür ve AO titreşir; model sabit bir seviye verir.'],
    check: 'Dokunulmazken ve dokunulurken AO ile DO',
  }),
  comparatorModule({
    id: 'hall-comparator-module',
    aliases: ['ky-024'],
    tr: 'Doğrusal Hall modülü (49E + LM393)',
    en: 'Linear Hall module (49E + LM393)',
    pins: BOARD_PINS,
    amps: 8e-3,
    environment: ['magneticFieldT'],
    params: [numberParam('sensitivity', 'V/T', '5 V beslemede duyarlılık.', { default: 14, min: 0 })],
    ohms: () => 1e3,
    ratio: (p) => clamp(0.5 - (p.num('sensitivity') * p.num('magneticFieldT')) / 5, 0.16, 0.84),
    below: true,
    activeLow: false,
    threshold: 40,
    limits: [KY_LIMIT, 'Çıkış, artı kutupta (pozitif alan) düşer; ±%34 beslemede doyar.'],
    check: 'Alan sıfırken ve eşik aşılırken AO ile DO',
  }),
  comparatorModule({
    id: 'sound-module',
    aliases: ['ky-037', 'ky-038'],
    tr: 'Ses sensörü modülü (mikrofon + LM393)',
    en: 'Sound sensor module (microphone + LM393)',
    pins: BOARD_PINS,
    amps: 4e-3,
    params: [
      live(numberParam('soundLevel', 'dB SPL', 'Ses basıncı düzeyi (etkileşimli); 0 = sessizlik.', { default: 50, min: 0, max: 130 })),
      live(numberParam('frequency', 'Hz', 'Sesin frekansı (saf ton).', { default: 1000, min: 20, max: 20e3 })),
      numberParam('sensitivity', 'V/Pa', 'AO\'daki duyarlılık.', { default: 0.1, min: 0 }),
      numberParam('bias', '%', 'Sessizlikte AO (beslemenin yüzdesi).', { default: 50, min: 5, max: 95 }),
    ],
    ohms: () => 10e3,
    ratio(p, time, settled) {
      const swing = settled ? 0 : (p.num('sensitivity') * soundPressure(p.num('soundLevel')) * Math.sin(2 * Math.PI * p.num('frequency') * time)) / 5;
      return p.num('bias') / 100 - swing;
    },
    maxTimeStep: (p) => (p.num('soundLevel') > 40 ? 1 / (16 * p.num('frequency')) : Number.POSITIVE_INFINITY),
    below: true,
    activeLow: false,
    threshold: 48,
    limits: [KY_LIMIT, 'Ses saf bir tondur; frekans tepkisi ve gürültü modellenmez. DO, sesin eşiği geçen her yarım dalgasında yükselir.'],
    check: 'Eşiğin altında ve üstünde ses düzeyi',
  }),
];

/* ------------------------------------------------------------------ */
/* Toprak nemi kartı (YL-38 + YL-69 çatalı)                              */
/* ------------------------------------------------------------------ */

const soilComparator = part({
  id: 'soil-comparator-module',
  aliases: ['yl-38', 'fc-28'],
  tr: 'Toprak nemi modülü (çatal prob + LM393)',
  en: 'Soil moisture module (fork probe + LM393)',
  category: 'sensor',
  pins: 'vcc:p gnd:g do:a? ao:a? pp=p:a? pn=n:a?',
  params: [
    live(numberParam('soilMoisture', '%', 'Toprak nemi (etkileşimli); çatal uçlarına parça bağlanırsa kullanılmaz.', { default: 30, min: 0, max: 100 })),
    live(numberParam('threshold', '%', 'Eşik potansiyometresinin konumu (beslemenin yüzdesi).', { default: 50, min: 0, max: 100 })),
    numberParam('dryResistance', 'Ω', 'Kuru toprakta (0 %) çatal direnci.', { default: 500e3, min: 0, exclusiveMin: true }),
    numberParam('wetResistance', 'Ω', 'Suda (100 %) çatal direnci.', { default: 2e3, min: 0, exclusiveMin: true }),
  ],
  limits: [
    COMPARATOR_LIMIT,
    'Çatal, 10 kΩ ile beslemeye çekilen bir dirençtir: ıslandıkça AO düşer, eşiğin altında DO alçalır. Direnç nemle üstel değişir; elektroliz ve toprak türü modellenmez.',
  ],
  check: 'Kuru ve ıslak toprakta AO ile DO',
  tests: TESTS,
  build(p) {
    const external = p.connected('pp') || p.connected('pn');
    const probeOhms = (): number => p.num('dryResistance') * (p.num('wetResistance') / p.num('dryResistance')) ** (p.num('soilMoisture') / 100);
    p.r('pull', 'vcc', 'ao', 10e3);
    p.r('lead', 'ao', 'pp', 1);
    p.r('return', 'pn', 'gnd', 1);
    if (external) p.r('open', 'pp', 'pn', 1e9);
    else p.variable('fork', 'pp', 'pn', probeOhms);
    p.f('lm393', 'sensor-board', ['vcc', 'gnd', 'ao', 'do'], (...pins) => {
      const [vcc, gnd, analog, digital] = pins as [number, number, number, number];
      const excess = (volts: Float64Array): number => {
        const supply = (volts[vcc] as number) - (volts[gnd] as number);
        return supply < 1.5 ? -1 : (p.num('threshold') / 100) * supply - ((volts[analog] as number) - (volts[gnd] as number));
      };
      const wet = new Toggle({ rise: (v) => excess(v) - 5e-3, fall: (v) => -excess(v) - 5e-3, seconds: 1e-6 });
      return {
        ...toggling([wet]),
        currents(f) {
          f.load(vcc, gnd, 4e-3);
          f.resistor(analog, gnd, 1e8);
          f.resistor(vcc, digital, 10e3);
          f.switch(digital, gnd, f.level(wet.ramp), 60);
        },
        state: (volts) => ({ detected: wet.on, analogVoltage: (volts[analog] as number) - (volts[gnd] as number) }),
        visual: () => ({ ledIntensity: wet.on ? 1 : 0 }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Bölücü kartlar ve tek çıkışlı algılayıcılar                           */
/* ------------------------------------------------------------------ */

const THREE_PINS = 'gnd=n|g:g vcc=p|vs|vdd|v:p out=s|sig|vo|vout:a';

const lightDivider = part({
  id: 'light-divider',
  aliases: ['ky-018'],
  tr: 'Işık sensörü kartı (LDR bölücü)',
  en: 'Light sensor board (LDR divider)',
  category: 'sensor',
  pins: THREE_PINS,
  environment: ['illuminanceLux'],
  params: [...LDR_PARAMS, SERIES],
  limits: ['LDR çıkış ile toprak arasındadır: aydınlıkta çıkış düşer. LDR\'nin yavaş tepkisi modellenmez.'],
  check: 'Bölücü geriliminin LDR eğrisiyle karşılaştırması',
  tests: TESTS,
  build(p) {
    p.r('top', 'vcc', 'out', p.num('seriesResistance'));
    p.variable('ldr', 'out', 'gnd', () => lightResistance(p.num('illuminanceLux'), p.num('resistanceAt10Lux'), p.num('gamma')));
  },
});

const thermistorDivider = part({
  id: 'thermistor-divider',
  aliases: ['ky-013'],
  tr: 'Sıcaklık kartı (NTC bölücü)',
  en: 'Temperature board (NTC divider)',
  category: 'sensor',
  pins: THREE_PINS,
  environment: ['temperatureC'],
  params: [...NTC_PARAMS, SERIES],
  limits: ['NTC çıkış ile toprak arasındadır: ısındıkça çıkış düşer. Bazı kopyalarda + ve − yazıları terstir. Kendi ısınması modellenmez.'],
  check: 'Bölücü geriliminin B denklemiyle karşılaştırması',
  tests: TESTS,
  build(p) {
    p.r('top', 'vcc', 'out', p.num('seriesResistance'));
    p.variable('ntc', 'out', 'gnd', () => thermistorResistance(p.num('temperatureC'), p.num('resistance25'), p.num('beta')));
  },
});

/** Gerilim çıkışlı algılayıcı: çıkış, beslemenin ve ölçülen büyüklüğün işlevidir. */
function voltageSensor(options: {
  id: string;
  aliases: string[];
  tr: string;
  en: string;
  pins?: string;
  params: ParameterSpec[];
  environment?: EnvironmentInputs;
  amps: number;
  minSupply: number;
  ohms: number;
  volts(p: PartBuilder, supply: number): number;
  limits: string[];
  check: string;
}): ComponentSimulationModel {
  return part({
    id: options.id,
    aliases: options.aliases,
    tr: options.tr,
    en: options.en,
    category: 'sensor',
    pins: options.pins ?? THREE_PINS,
    ...(options.environment ? { environment: options.environment } : {}),
    params: [
      ...options.params,
      numberParam('supplyCurrent', 'A', 'Çekilen akım.', { default: options.amps, min: 0 }),
      numberParam('minSupply', 'V', 'Çalıştığı en düşük besleme.', { default: options.minSupply, min: 0 }),
      numberParam('outputResistance', 'Ω', 'Çıkış direnci.', { default: options.ohms, min: 0, exclusiveMin: true }),
    ],
    limits: options.limits,
    check: options.check,
    tests: TESTS,
    build(p) {
      p.f('sensor', 'voltage-sensor', ['vcc', 'gnd', 'out'], (...pins) => {
        const [vcc, gnd, out] = pins as [number, number, number];
        return {
          currents(f) {
            const supply = Math.max(f.v(vcc, gnd), 0);
            const alive = clamp((supply - p.num('minSupply') + 0.3) / 0.3, 0, 1);
            f.load(vcc, gnd, p.num('supplyCurrent'));
            f.source(out, gnd, alive * options.volts(p, supply), p.num('outputResistance'));
          },
          state: (volts) => ({ outputVoltage: (volts[out] as number) - (volts[gnd] as number) }),
        };
      });
    },
  });
}

const linearHall = voltageSensor({
  id: 'linear-hall-sensor',
  aliases: ['a1302', 'ss49e', 'ss495a'],
  tr: 'Doğrusal Hall algılayıcısı',
  en: 'Linear Hall-effect sensor',
  environment: ['magneticFieldT'],
  params: [
    numberParam('sensitivity', 'V/T', '5 V beslemede duyarlılık.', { default: 14, min: 0 }),
    numberParam('saturation', 'V', 'Çıkışın raylara yaklaşabildiği en küçük aralık.', { default: 0.2, min: 0 }),
  ],
  amps: 6e-3,
  minSupply: 2.7,
  ohms: 50,
  volts: (p, supply) =>
    clamp(supply / 2 + p.num('sensitivity') * (supply / 5) * p.num('magneticFieldT'), p.num('saturation'), Math.max(supply - p.num('saturation'), 0)),
  limits: ['Çıkış beslemeyle orantılıdır: alan sıfırken V_CC/2, artı kutupta yükselir. Sıcaklık kayması ve gürültü modellenmez.'],
  check: 'V = V_CC/2 + S·B',
});

const waterLevel = voltageSensor({
  id: 'water-level-sensor',
  aliases: [],
  tr: 'Su seviyesi sensörü',
  en: 'Water level sensor',
  params: [
    live(numberParam('waterLevel', '%', 'Şeritlerin suya giren bölümü (etkileşimli).', { default: 0, min: 0, max: 100 })),
    numberParam('fullRatio', '', 'Tamamı sudayken çıkışın beslemeye oranı.', { default: 0.42, min: 0.05, max: 1 }),
  ],
  amps: 20e-3,
  minSupply: 2.5,
  ohms: 100,
  volts: (p, supply) => supply * p.num('fullRatio') * (p.num('waterLevel') / 100) ** 0.45,
  limits: ['Eğri tipiktir ve başta diktir (ilk milimetreler çıkışın çoğunu oluşturur). Suyun iletkenliği gerçek değeri belirler; kartınızda ölçerek kalibre edin.'],
  check: 'Kuru ve dolu durumda çıkış gerilimi',
});

const infraredDistance = voltageSensor({
  id: 'ir-distance-sensor',
  aliases: ['gp2y0a21yk0f', 'gp2y0a21'],
  tr: 'Kızılötesi uzaklık sensörü (10–80 cm)',
  en: 'Infrared distance sensor (10–80 cm)',
  environment: ['distanceM'],
  params: [],
  amps: 30e-3,
  minSupply: 4,
  ohms: 200,
  volts(p) {
    const centimetres = p.num('distanceM') * 100;
    if (centimetres < 7) return (27.728 / 7) ** (1 / 1.2045) * Math.sqrt(Math.max(centimetres, 0) / 7);
    return centimetres > 150 ? 0.25 : Math.max((27.728 / centimetres) ** (1 / 1.2045), 0.25);
  },
  limits: [
    'Çıkış veri sayfasındaki 10–80 cm eğrisinin üs yasası uyarlamasıdır: d[cm] = 27,728·V^−1,2045. 7 cm\'den yakında çıkış gerçekte olduğu gibi yeniden düşer (yaklaşık).',
    '38 ms\'lik ölçüm aralığı ve yüzeyin yansıtması modellenmez.',
  ],
  check: 'Veri sayfası eğrisinde 10, 20 ve 80 cm',
});

const obstacle = part({
  id: 'obstacle-sensor-module',
  aliases: ['fc-51'],
  tr: 'Engel algılama modülü (kızılötesi)',
  en: 'Obstacle sensor module (infrared)',
  category: 'sensor',
  pins: THREE_PINS,
  environment: ['distanceM'],
  params: [
    live(numberParam('detectionRange', 'm', 'Potansiyometreyle ayarlanan algılama uzaklığı.', { default: 0.1, min: 0.02, max: 0.3 })),
    numberParam('supplyCurrent', 'A', 'Çekilen akım (kızılötesi LED dahil).', { default: 25e-3, min: 0 }),
  ],
  limits: ['Engel ayarlanan uzaklıktan yakındaysa çıkış alçalır. Yüzeyin rengi ve ortam ışığı modellenmez.'],
  check: 'Engel yakındayken ve uzaktayken çıkış',
  tests: TESTS,
  build(p) {
    p.f('board', 'sensor-board', ['vcc', 'gnd', 'out'], (...pins) => {
      const [vcc, gnd, out] = pins as [number, number, number];
      const powered = (volts: Float64Array): boolean => (volts[vcc] as number) - (volts[gnd] as number) > 2.5;
      const near = new Toggle({
        rise: (volts) => (powered(volts) ? p.num('detectionRange') - p.num('distanceM') : -1),
        fall: (volts) => (powered(volts) ? p.num('distanceM') - 1.05 * p.num('detectionRange') : 1),
        seconds: 1e-6,
      });
      return {
        ...toggling([near]),
        currents(f) {
          f.load(vcc, gnd, p.num('supplyCurrent'));
          f.resistor(vcc, out, 10e3);
          f.switch(out, gnd, f.level(near.ramp), 60);
        },
        state: () => ({ detected: near.on }),
        visual: () => ({ ledIntensity: near.on ? 1 : 0 }),
      };
    });
  },
});

/** Açık kollektör çıkışlı Hall algılayıcısı; `latch` ise ters alanla bırakır. */
function hallOutput(options: { id: string; aliases: string[]; tr: string; en: string; operate: number; release: number; led: boolean; minSupply: number }) {
  return part({
    id: options.id,
    aliases: options.aliases,
    tr: options.tr,
    en: options.en,
    category: 'sensor',
    pins: THREE_PINS,
    environment: ['magneticFieldT'],
    params: [
      numberParam('operatePoint', 'T', 'Çıkışın iletime geçtiği akı yoğunluğu B_OP.', { default: options.operate, min: -0.2, max: 0.2 }),
      numberParam('releasePoint', 'T', 'Çıkışın bıraktığı akı yoğunluğu B_RP.', { default: options.release, min: -0.2, max: 0.2 }),
      numberParam('supplyCurrent', 'A', 'Çekilen akım.', { default: 4.5e-3, min: 0 }),
      numberParam('minSupply', 'V', 'Çalıştığı en düşük besleme.', { default: options.minSupply, min: 0 }),
    ],
    limits: [
      options.led
        ? 'Karttaki LED ve 680 Ω direnç çıkışı beslemeye çeker: algılama yokken çıkış, LED gerilimi kadar beslemenin altındadır.'
        : 'Kilitli anahtar: artı alan (güney kutbu) iletime geçirir, eksi alan bırakır; aradaki alanda durumunu korur. Çıkış için çekme direnci gerekir.',
      'Akı yoğunluğu (tesla) çevresel giriştir; sıcaklık kayması modellenmez.',
    ],
    check: 'Çalışma ve bırakma noktalarında çıkış',
    tests: TESTS,
    build(p) {
      if (options.led) {
        p.node('#led');
        p.led('led', 'vcc', '#led', 1.8, 3e-3);
        p.r('limit', '#led', 'out', 680);
      }
      p.f('hall', 'hall-switch', ['vcc', 'gnd', 'out'], (...pins) => {
        const [vcc, gnd, out] = pins as [number, number, number];
        const powered = (volts: Float64Array): boolean => (volts[vcc] as number) - (volts[gnd] as number) > p.num('minSupply') - 0.3;
        const active = new Toggle({
          rise: (volts) => (powered(volts) ? p.num('magneticFieldT') - p.num('operatePoint') : -1),
          fall: (volts) => (powered(volts) ? p.num('releasePoint') - p.num('magneticFieldT') : 1),
          seconds: 1e-6,
        });
        return {
          ...toggling([active]),
          currents(f) {
            f.load(vcc, gnd, p.num('supplyCurrent'));
            f.switch(out, gnd, f.level(active.ramp), 15, 100e6);
          },
          state: () => ({ detected: active.on }),
          visual: () => ({ ledIntensity: options.led && active.on ? 1 : 0 }),
        };
      });
    },
  });
}

/* ------------------------------------------------------------------ */
/* İvmeölçer, kuvvet, sıcaklık                                           */
/* ------------------------------------------------------------------ */

export const ACCELERATION_PARAMS = [
  live(numberParam('accelerationX', 'g', 'X eksenindeki ivme (yerçekimi dahil).', { default: 0, min: -16, max: 16 })),
  live(numberParam('accelerationY', 'g', 'Y eksenindeki ivme (yerçekimi dahil).', { default: 0, min: -16, max: 16 })),
  live(numberParam('accelerationZ', 'g', 'Z eksenindeki ivme; düz duran algılayıcıda 1 g.', { default: 1, min: -16, max: 16 })),
];

const accelerometer = part({
  id: 'analog-accelerometer',
  aliases: ['adxl335', 'gy-61'],
  tr: 'Üç eksenli analog ivmeölçer (ADXL335)',
  en: 'Three-axis analog accelerometer (ADXL335)',
  category: 'sensor',
  pins: 'vcc=vs:p x_out=x|xout:a? y_out=y|yout:a? z_out=z|zout:a? gnd:g',
  params: [
    ...ACCELERATION_PARAMS,
    numberParam('sensitivity', 'V/g', 'Duyarlılık (3 V\'ta).', { default: 0.3, min: 0 }),
    numberParam('range', 'g', 'Ölçüm sınırı.', { default: 3.6, min: 0, exclusiveMin: true }),
  ],
  limits: ['Karttaki 3,3 V regülatör nedeniyle çıkışlar 1,65 V çevresindedir: V = 1,65 + S·a. Bant genişliği kondansatörleri ve gürültü modellenmez.'],
  check: 'V = 1,65 V + 0,3 V/g · a',
  tests: TESTS,
  build(p) {
    p.f('sensor', 'accelerometer', ['vcc', 'gnd', 'x_out', 'y_out', 'z_out'], (...pins) => {
      const [vcc, gnd, x, y, z] = pins as [number, number, number, number, number];
      const axis = (name: string): number => clamp(p.num(name), -p.num('range'), p.num('range'));
      return {
        currents(f) {
          const rail = clamp(f.v(vcc, gnd) - 0.1, 0, 3.3);
          const scale = (p.num('sensitivity') * rail) / 3;
          f.load(vcc, gnd, 0.35e-3);
          f.source(x, gnd, rail / 2 + scale * axis('accelerationX'), 32e3);
          f.source(y, gnd, rail / 2 + scale * axis('accelerationY'), 32e3);
          f.source(z, gnd, rail / 2 + scale * axis('accelerationZ'), 32e3);
        },
      };
    });
  },
});

const forceResistor = part({
  id: 'force-resistor',
  aliases: ['fsr402', 'fsr'],
  tr: 'Kuvvete duyarlı direnç (FSR)',
  en: 'Force-sensing resistor (FSR)',
  category: 'sensor',
  pins: 'a=1:a b=2:a',
  params: [live(numberParam('force', 'N', 'Uygulanan kuvvet (etkileşimli).', { default: 0, min: 0, max: 100 }))],
  limits: [
    'İletkenlik kuvvetle doğrusaldır: 12,5 N\'a kadar 80 µS/N, üstünde 30 µS/N; 0,2 N\'un altında açık devre (10 MΩ). Örnekler arası fark (±%25) ve histerezis modellenmez.',
  ],
  check: 'Bilinen kuvvette direnç',
  tests: TESTS,
  build(p) {
    p.variable('fsr', 'a', 'b', () => {
      const force = p.num('force');
      if (force < 0.2) return 10e6;
      return 1e6 / (force <= 12.5 ? 80 * force : 1000 + 30 * (force - 12.5));
    });
  },
});

const loadCell = part({
  id: 'load-cell',
  aliases: ['yzc-131'],
  tr: 'Yük hücresi (tam köprü)',
  en: 'Load cell (full bridge)',
  category: 'sensor',
  pins: 'ep=excp:a en=excn:a an=sn:a ap=sp:a',
  params: [
    live(numberParam('load', 'kg', 'Hücreye konan yük (etkileşimli).', { default: 0, min: -500, max: 500 })),
    numberParam('capacity', 'kg', 'Anma yükü.', { default: 5, min: 0, exclusiveMin: true }),
    numberParam('sensitivity', 'mV/V', 'Anma yükünde çıkışın uyarma gerilimine oranı.', { default: 1, min: 0 }),
    numberParam('resistance', 'Ω', 'Köprü direnci.', { default: 1000, min: 0, exclusiveMin: true }),
  ],
  limits: ['Köprü tam dengelidir (sıfır kayması yok), doğrusaldır ve anma yükünün %150\'sinde sınırlanır. Sünme ve sıcaklık kayması modellenmez.'],
  check: 'V_çıkış = V_uyarma · S · yük/anma yükü',
  tests: TESTS,
  build(p) {
    const strain = (): number => (clamp(p.num('load') / p.num('capacity'), -1.5, 1.5) * p.num('sensitivity')) / 1000;
    const ohms = p.num('resistance');
    p.variable('r1', 'ep', 'ap', () => ohms * (1 - strain()));
    p.variable('r2', 'ap', 'en', () => ohms * (1 + strain()));
    p.variable('r3', 'ep', 'an', () => ohms * (1 + strain()));
    p.variable('r4', 'an', 'en', () => ohms * (1 - strain()));
  },
});

const zenerThermometer = part({
  id: 'zener-thermometer',
  aliases: ['lm335', 'lm235', 'lm135'],
  tr: 'Zener türü sıcaklık algılayıcısı (LM335)',
  en: 'Zener-type temperature sensor (LM335)',
  category: 'sensor',
  pins: 'adj:n? p=vp|k|cathode:a n=vn|a|anode:a',
  environment: ['temperatureC'],
  params: [
    numberParam('sensitivity', 'V/K', 'Sıcaklık katsayısı.', { default: 0.01, min: 0, exclusiveMin: true }),
    numberParam('dynamicResistance', 'Ω', 'Dinamik direnç.', { default: 0.6, min: 0, exclusiveMin: true }),
  ],
  limits: ['Uç gerilimi 10 mV/K · T(K) değerindedir; kutuplama akımı (0,4–5 mA) dışarıdan bir dirençle verilmelidir. ADJ ile ayar modellenmez.'],
  check: 'V = 10 mV/K · T(K)',
  tests: TESTS,
  build(p) {
    p.f('zener', 'zener-thermometer', ['p', 'n'], (...pins) => {
      const [plus, minus] = pins as [number, number];
      return {
        currents(f) {
          f.diode(plus, minus, p.num('sensitivity') * (p.num('temperatureC') + 273.15), p.num('dynamicResistance'), 2e-3);
          f.diode(minus, plus, 0.6, 1);
        },
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Mikrodalga hareket algılayıcısı (RCWL-0516)                           */
/* ------------------------------------------------------------------ */

const microwaveMotion = chip({
  id: 'microwave-motion-sensor',
  aliases: ['rcwl-0516'],
  tr: 'Mikrodalga hareket algılayıcısı (RCWL-0516)',
  en: 'Microwave motion sensor (RCWL-0516)',
  category: 'sensor',
  pins: '3v3=v3:a? gnd:g out:a? vin=vcc:p cds:a?',
  supply: [4, 5, 2.8e-3],
  params: [
    live(booleanParam('motionDetected', 'Hareket var mı (etkileşimli).', false)),
    numberParam('holdTime', 's', 'Hareket bittikten sonra çıkışın yüksek kaldığı süre.', { default: 2, min: 0 }),
  ],
  limits: ['Hareket, kullanıcının verdiği açık/kapalı bir giriştir. CDS ucu 0,7 V\'un altına çekilirse algılama durur.', '3V3 ucu 100 mA\'e kadar kullanılabilen regülatör çıkışıdır; akım sınırı modellenmez.'],
  check: 'Hareketle yükselen 3,3 V çıkış ve tutma süresi',
  tests: TESTS,
  program(io) {
    const rail = io.source('3v3', { resistance: 1 });
    const output = io.source('out', { resistance: 1e3 });
    const dark = probe(io, 'cds');
    const hold = io.timer();
    let active = false;
    return {
      reset() {
        active = false;
      },
      step() {
        rail.set(3.3);
        const enabled = !io.connected('cds') || dark() > 0.7;
        if (io.flag('motionDetected') && enabled) {
          active = true;
          hold.start(io.number('holdTime'));
        } else if (hold.due()) active = false;
        output.set(active ? 3.3 : 0);
      },
      describe: () => ({ detected: active }),
      visual: () => ({ switchClosed: active }),
    };
  },
});

export const MODULE_MODELS: ComponentSimulationModel[] = [
  ...comparatorModules,
  soilComparator,
  lightDivider,
  thermistorDivider,
  linearHall,
  waterLevel,
  infraredDistance,
  obstacle,
  hallOutput({
    id: 'hall-switch-module',
    aliases: ['ky-003'],
    tr: 'Hall anahtarı kartı (KY-003)',
    en: 'Hall switch board (KY-003)',
    operate: 0.012,
    release: 0.008,
    led: true,
    minSupply: 4.5,
  }),
  hallOutput({
    id: 'hall-latch',
    aliases: ['us1881'],
    tr: 'Kilitli Hall algılayıcısı (US1881)',
    en: 'Hall-effect latch (US1881)',
    operate: 5e-3,
    release: -5e-3,
    led: false,
    minSupply: 3.5,
  }),
  accelerometer,
  forceResistor,
  loadCell,
  zenerThermometer,
  microwaveMotion,
];
