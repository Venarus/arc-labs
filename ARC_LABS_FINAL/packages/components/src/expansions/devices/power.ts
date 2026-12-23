/** Converters, chargers, gate drivers, motor drivers and the modules built around them. */
import type { DeviceRow } from './types.js';

type Values = NonNullable<DeviceRow['values']>;

const AVERAGED =
  'Başlangıçta anahtarlama dönemi ortalaması alınarak benzetilir (hızlı ve kararlı); "Dönüştürücü benzetimi" anahtarlamalı seçilirse bobin dalgalanması da görülür.';
const MODULE = 'Trimpotla ayarlanan çıkış gerilimi "Çıkış gerilimi" ile verilir; modülün içindeki bobin ve sığalar ayrı ayrı gösterilmez.';
const NO_COMPENSATION = 'VC bacağı (iç besleme süzgeci) modele bağlanmaz.';

/** The input voltage a converter needs and the frequency it switches at, as the package gives them. */
const converter = (fixed: Record<string, number | boolean>): Values => (value) => ({
  ...(value('vin_min') !== undefined ? { minimumInput: value('vin_min') as number } : {}),
  switchingFrequency: value('fsw') ?? value('fmax') ?? 150_000,
  ...fixed,
});

const simpleSwitcher = (part: string, fixed: Record<string, number | boolean>, pins: DeviceRow['pins'] = {}): DeviceRow => ({
  match: new RegExp(`^${part}$`),
  family: 'switching-regulator',
  model: 'buck-regulator',
  pins: { output: 'sw', feedback: 'fb', non_off: 'en', ...pins },
  values: converter({ feedbackVoltage: 1.23, minimumInput: 4, enableActiveLow: true, enableFloatsOn: true, enableThreshold: 1.3, ...fixed }),
  inputs: { conversion: 'averaged' },
  ratings: { maxVoltage: ['vin_max'] },
  detail: AVERAGED,
});

const buck = (part: string, fixed: Record<string, number | boolean>, pins: DeviceRow['pins'] = {}, extra: Partial<DeviceRow> = {}): DeviceRow => ({
  match: new RegExp(`^${part}$`),
  family: 'switching-regulator',
  model: 'buck-regulator',
  pins,
  values: converter(fixed),
  inputs: { conversion: 'averaged' },
  ratings: { maxVoltage: ['vin_max'] },
  detail: AVERAGED,
  ...extra,
});

const boost = (part: string, fixed: Record<string, number | boolean>, pins: DeviceRow['pins'] = {}): DeviceRow => ({
  match: new RegExp(`^${part}$`),
  family: 'switching-regulator',
  model: 'boost-regulator',
  pins,
  values: converter(fixed),
  detail: 'Anahtarlama dönemi dönemine benzetilir; DC çözümü anahtarın durduğu hâli (giriş eksi diyot gerilimi) gösterir. Çıkış gerilimi geçici (transient) çözümde kurulur.',
});

/** Ready-made converter modules: four terminals and a trimmer. */
const converterModule = (part: string, topology: 'buck' | 'boost', start: number, dropout: number): DeviceRow => ({
  match: new RegExp(`^${part}-module$`),
  family: 'dc-dc-module',
  model: 'dc-dc-module',
  values: (value) => ({
    topology,
    minimumInput: value('vin_min') ?? 4,
    minimumOutput: value('vout_min') ?? 0.8,
    maximumOutput: value('vout_max') ?? 37,
    currentLimit: value('iout_max') ?? 2,
    dropout,
  }),
  inputs: { outputVoltage: start },
  ratings: { maxVoltage: [topology === 'buck' ? 'vin_max' : 'vout_max'] },
  detail: MODULE,
});

const gateDriver = (part: string): DeviceRow => ({ match: new RegExp(`^${part}$`), family: 'gate-driver', model: part });

export const POWER_DEVICES: readonly DeviceRow[] = [
  /* ---- converters */
  simpleSwitcher('lm2575', { peakCurrent: 2.2, switchDrop: 0.7, switchResistance: 0.2 }),
  simpleSwitcher('lm2576', { peakCurrent: 5.8, switchDrop: 0.9, switchResistance: 0.17 }),
  simpleSwitcher('lm2596', { peakCurrent: 4.5, switchDrop: 0.8, switchResistance: 0.12 }),
  buck('xl4015', { feedbackVoltage: 1.25, peakCurrent: 7, switchResistance: 0.1 }, {}, { skip: ['vc'], detail: `${AVERAGED} ${NO_COMPENSATION}` }),
  buck('xl4016', { feedbackVoltage: 1.25, peakCurrent: 11, switchResistance: 0.08 }, {}, { skip: ['vc'], detail: `${AVERAGED} ${NO_COMPENSATION}` }),
  buck('mp1584en', { feedbackVoltage: 0.8, peakCurrent: 4.7, switchResistance: 0.15, enableThreshold: 1.5, enableFloatsOn: true }, { bst: 'boot' }),
  buck('mp2307dn', { feedbackVoltage: 0.925, peakCurrent: 5, switchResistance: 0.1, enableThreshold: 1.5, enableFloatsOn: false, synchronous: true }, { bs: 'boot', in: 'vin' }),
  buck('tps5430', { feedbackVoltage: 1.221, peakCurrent: 5, switchResistance: 0.11, enableThreshold: 1.3, enableFloatsOn: true }, { vsense: 'fb', ena: 'en', ph: 'sw' }),
  buck('tps54331', { feedbackVoltage: 0.8, peakCurrent: 5.8, switchResistance: 0.08, enableThreshold: 1.25, enableFloatsOn: true }, { vsense: 'fb', ph: 'sw' }),
  boost('mt3608', { feedbackVoltage: 0.6, peakCurrent: 4, switchResistance: 0.08, enableThreshold: 1.5, enableFloatsOn: false }, { in: 'vin' }),
  boost('xl6009', { feedbackVoltage: 1.25, peakCurrent: 4, switchResistance: 0.11, enableThreshold: 1.4, enableFloatsOn: true }),
  boost('lm2577', { feedbackVoltage: 1.23, peakCurrent: 4.3, switchResistance: 0.25, enableFloatsOn: true }, { feedback: 'fb', switch: 'sw' }),
  converterModule('lm2596', 'buck', 5, 1.3),
  converterModule('mini-360', 'buck', 3.3, 0.6),
  converterModule('mp1584en', 'buck', 5, 0.7),
  converterModule('xl4015', 'buck', 5, 0.8),
  converterModule('mt3608', 'boost', 12, 0.3),
  converterModule('xl6009', 'boost', 12, 0.4),
  { match: /^mc34063a$/, family: 'switching-regulator', model: 'mc34063a', ratings: { maxVoltage: ['vin_max'] } },
  { match: /^icl7660$/, family: 'charge-pump', model: 'icl7660' },
  {
    match: /^hlk-pm01$/,
    family: 'ac-dc-module',
    model: 'hlk-pm01',
    pins: { ac: ['ac1', 'ac2'] },
    map: { vout: 'outputVoltage', iout_max: 'ratedCurrent', vac_min: 'minimumInput' },
    detail: 'Yalıtımlı: çıkışın eksi ucunu devrenin toprağına bağlayın.',
  },
  {
    match: /^l78lxx$/,
    family: 'linear-regulator',
    model: 'linear-regulator',
    pins: { output: 'out', input: 'in' },
    map: { vout: 'outputVoltage' },
    fixed: { dropoutVoltage: 1.7, outputResistance: 0.2, quiescentCurrent: 0.0055 },
    ratings: { maxCurrent: ['iout_max'], maxVoltage: ['vin_max'] },
  },

  /* ---- controllers */
  { match: /^tl494$/, family: 'pwm-controller', model: 'tl494', ratings: { maxVoltage: ['vcc_max'] } },
  { match: /^sg3525a$/, family: 'pwm-controller', model: 'sg3525a', ratings: { maxVoltage: ['vcc_max'] } },
  { match: /^uc384x$/, family: 'pwm-controller', model: 'uc3842', ratings: { maxVoltage: ['vcc_max'] }, detail: 'UC3842: çalışma eşiği 16 V, durma eşiği 10 V.' },
  { match: /^viper22a$/, family: 'off-line-switcher', model: 'viper22a', ratings: { maxVoltage: ['vds'] } },

  /* ---- gate drivers */
  ...['ir2101', 'ir2104', 'ir2110', 'ir2153', 'ir2184'].map(gateDriver),
  { ...gateDriver('tc4420'), ratings: { maxVoltage: ['vcc_max'] } },
  { ...gateDriver('tc4427'), ratings: { maxVoltage: ['vcc_max'] } },

  /* ---- battery chargers and protection */
  { match: /^ltc4054$/, family: 'battery-charger', model: 'ltc4054' },
  { match: /^mcp73831$/, family: 'battery-charger', model: 'mcp73831' },
  { match: /^tp4056$/, family: 'battery-charger', model: 'tp4056' },
  { match: /^tp4056-charger-module$/, family: 'battery-charger', model: 'tp4056-module', inputs: { chargeCurrent: 1 } },
  { match: /^dw01a$/, family: 'battery-protection', model: 'dw01a', map: { vout: 'overcharge', vin_min: 'overdischarge' } },

  /* ---- motor drivers */
  { match: /^drv8833$/, family: 'motor-driver', model: 'drv8833', ratings: { maxVoltage: ['vin_max'] } },
  { match: /^l9110s$/, family: 'motor-driver', model: 'l9110s', ratings: { maxVoltage: ['vin_max'] } },
  {
    match: /^sn754410$/,
    family: 'motor-driver',
    model: 'l293d',
    pins: { '1_2en': 'en12', '1a': 'in1', '1y': 'out1', '2y': 'out2', '2a': 'in2', vcc2: 'vcc2', '3_4en': 'en34', '3a': 'in3', '3y': 'out3', '4y': 'out4', '4a': 'in4', vcc1: 'vcc1' },
    ratings: { maxVoltage: ['vin_max'] },
    detail: 'L293D modeliyle benzetilir: bacak dizilişi ve işlevi aynıdır, doyma gerilimleri L293D verisidir.',
  },
  { match: /^tb6612fng-module$/, family: 'motor-driver', model: 'tb6612fng' },
  { match: /^l9110s-module$/, family: 'motor-driver', model: 'l9110s-module' },
  { match: /^l298n-module$/, family: 'motor-driver', model: 'l298n-module' },
  { match: /^irf520-mosfet-module$/, family: 'mosfet-module', model: 'irf520-module' },
  { match: /^a4988-module$/, family: 'stepper-driver', model: 'a4988', inputs: { currentLimit: 1 } },
  { match: /^drv8825-module$/, family: 'stepper-driver', model: 'drv8825', inputs: { currentLimit: 1.5 } },
  {
    match: /^uln2003-stepper-driver-board$/,
    family: 'stepper-driver',
    model: 'uln2003a',
    pins: { in1: 'in1', in2: 'in2', in3: 'in3', in4: 'in4', n: 'gnd', p: 'com', a: 'out1', b: 'out2', c: 'out3', d: 'out4', com: 'com' },
    detail: 'Karttaki dört gösterge LED’i ayrıca gösterilmez.',
  },
];
