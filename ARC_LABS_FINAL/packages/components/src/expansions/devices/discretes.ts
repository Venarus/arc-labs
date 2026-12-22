/** Discrete semiconductors, optocouplers, displays, relays, steppers and controls. */
import type { DeviceRow } from './types.js';

/**
 * Channel of a power MOSFET from its on-resistance: the package gives neither threshold nor gate
 * drive, so a typical logic-level threshold and the 10 V drive of the data sheets are assumed.
 */
const channelOf = (value: (id: string) => number | undefined): { vto: number; kp: number } => {
  const onResistance = value('rds_on') ?? 0.05;
  const threshold = 1.8;
  return { vto: threshold, kp: Number((1 / (onResistance * (10 - threshold))).toPrecision(6)) };
};

const FET_RATINGS = { maxCurrent: ['id_max'], maxVoltage: ['vds'] } as const;
const FET_DETAIL = 'Kanal, paketin verdiği R_DS(on) değerinden türetilir (V_GS = 10 V); eşik gerilimi tipik 1,8 V alınır. Aynı işlevli bacaklar kılıf içinde birbirine bağlıdır.';
const DUAL_FET_DETAIL = `İki MOSFET tek kılıfta. ${FET_DETAIL}`;

const singleFet = (match: RegExp, channel: 'n' | 'p'): DeviceRow => ({
  match,
  family: 'mosfet',
  model: `mosfet-${channel}`,
  values: (value) => ({ ...channelOf(value), wOverL: 1, lambda: 0, bodyDiode: true }),
  ratings: FET_RATINGS,
  detail: FET_DETAIL,
});

const dualFet = (match: RegExp, channel1: 'n' | 'p', channel2: 'n' | 'p', second?: number): DeviceRow => ({
  match,
  family: 'mosfet',
  model: 'mosfet-dual',
  fixed: { channel1, channel2 },
  values: (value) => ({ onResistance1: value('rds_on') ?? 0.05, onResistance2: second ?? value('rds_on') ?? 0.05 }),
  detail: DUAL_FET_DETAIL,
});

const dualBjt = (match: RegExp, polarity1: 'npn' | 'pnp', polarity2: 'npn' | 'pnp', gain: number): DeviceRow => ({
  match,
  family: 'bjt',
  model: 'bjt-dual',
  fixed: { polarity1, polarity2, bf: gain },
  detail: `İki transistör tek kılıfta; kazanç tipik h_FE = ${gain} alınır.`,
});

export const DISCRETE_DEVICES: readonly DeviceRow[] = [
  /* ---- transistors */
  singleFet(/^(ao4407a|ao4435|fds4435bz|irf7416)$/, 'p'),
  singleFet(/^(irf7413|irf7832)$/, 'n'),
  dualFet(/^(irf7103|irf7313|irf7341)$/, 'n', 'n'),
  dualFet(/^(ao4803a|irf7314)$/, 'p', 'p'),
  dualFet(/^ao4606$/, 'n', 'p', 0.042),
  dualFet(/^irf7319$/, 'n', 'p', 0.058),
  dualFet(/^irf7343$/, 'n', 'p', 0.105),
  {
    match: /^fs8205a$/,
    family: 'mosfet',
    model: 'mosfet-dual',
    pins: { d12: ['d1', 'd2'] },
    fixed: { channel1: 'n', channel2: 'n', thresholdVoltage: 0.9 },
    values: (value) => ({ onResistance1: value('rds_on') ?? 0.025, onResistance2: value('rds_on') ?? 0.025 }),
    detail: 'İki N kanal MOSFET, savağları ortak (pil koruma devresi); eşik gerilimi tipik 0,9 V alınır.',
  },
  dualBjt(/^bc847bs$/, 'npn', 'npn', 290),
  dualBjt(/^mmdt3904$/, 'npn', 'npn', 180),
  dualBjt(/^bc857bs$/, 'pnp', 'pnp', 290),
  dualBjt(/^bc847bpn$/, 'npn', 'pnp', 290),
  dualBjt(/^mmdt3946$/, 'npn', 'pnp', 180),
  { match: /^db3$/, family: 'diac', model: 'trigger-diac', map: { v_breakdown: 'breakoverVoltage' } },
  { match: /^srv05-4$/, family: 'tvs-diode', model: 'esd-array', detail: 'Her hat, ESD diyotlarıyla iki raya ve 6 V kenetleme diyotuna bağlıdır.' },
  { match: /^usblc6-2$/, family: 'tvs-diode', model: 'esd-array', detail: 'İki USB veri hattı; aynı hattın iki bacağı kılıf içinde birbirine bağlıdır.' },

  /* ---- optocouplers */
  { match: /^6n136$/, family: 'optocoupler', model: 'optocoupler-base', fixed: { ctr: 25, responseTime: 0.3e-6 }, detail: 'Foto diyot + transistör çıkışlı hızlı optokuplör; akım aktarım oranı tipik %25.' },
  { match: /^6n138$/, family: 'optocoupler', model: 'optocoupler-base', fixed: { ctr: 1300, responseTime: 5e-6 }, detail: 'Darlington çıkışlı optokuplör; akım aktarım oranı tipik %1300.' },
  { match: /^h11aa1$/, family: 'optocoupler', model: 'optocoupler-ac', fixed: { ctr: 50 }, ratings: { maxVoltage: ['vceo'] }, detail: 'Ters paralel iki LED: alternatif akım girişi; akım aktarım oranı tipik %50.' },
  { match: /^hcpl-2531$/, family: 'optocoupler', model: 'optocoupler-base-dual', fixed: { ctr: 25, responseTime: 0.3e-6 } },
  { match: /^(pc847|tlp521-2)$/, family: 'optocoupler', model: 'optocoupler-multi', map: { ctr_min: 'ctr' }, ratings: { maxVoltage: ['vceo'] }, detail: 'Akım aktarım oranı paketin verdiği en küçük değerdir.' },
  { match: /^6n137$/, family: 'optocoupler', model: 'opto-gate', detail: 'Açık kollektörlü mantık çıkışı: LED yanınca çıkış alçağa çekilir.' },
  { match: /^hcpl-2630$/, family: 'optocoupler', model: 'opto-gate-dual' },
  { match: /^h11l1$/, family: 'optocoupler', model: 'opto-gate', fixed: { thresholdCurrent: 1e-3, releaseRatio: 0.75, onResistance: 12, minSupply: 3, propagationDelay: 1e-6 }, detail: 'Schmitt tetikleyicili açık kollektör çıkış.' },
  { match: /^hcpl-3120$/, family: 'optocoupler', model: 'gate-driver-opto', fixed: { undervoltageOn: 12.3, undervoltageOff: 10.7, peakCurrent: 2.5 } },
  { match: /^tlp250$/, family: 'optocoupler', model: 'gate-driver-opto', fixed: { undervoltageOn: 0, undervoltageOff: 0, peakCurrent: 1.5 }, detail: 'TLP250\'de düşük gerilim kilidi yoktur.' },
  { match: /^moc302x$/, family: 'optocoupler', model: 'opto-triac', map: { igt: 'triggerCurrent' }, detail: 'Rastgele fazda tetiklenen triyak çıkışı.' },
  { match: /^moc30[46]x$/, family: 'optocoupler', model: 'opto-triac', map: { igt: 'triggerCurrent' }, fixed: { inhibitVoltage: 20 }, detail: 'Sıfır geçiş devreli: çıkış gerilimi 20 V\'un üstündeyken tetiklenmez.' },

  /* ---- light */
  { match: /^led-5050-rgb$/, family: 'rgb-led', model: 'rgb-led-discrete', light: true, ratings: { maxCurrent: ['if_max'] } },
  { match: /^led-5mm-bicolor$/, family: 'led', model: 'led-bicolor', light: true, fixed: { commonType: 'cathode' }, ratings: { maxCurrent: ['if_max'] } },
  { match: /^pt334-6c$/, family: 'phototransistor', model: 'phototransistor', inputs: { illuminance: 100 }, ratings: { maxVoltage: ['vceo'] } },
  { match: /^sfh203$/, family: 'photodiode', model: 'photodiode', inputs: { illuminance: 100 }, ratings: { maxReverseVoltage: ['vr'] } },
  { match: /^tsal6200$/, family: 'led', model: 'led', map: { vf: 'forwardVoltage' }, ratings: { maxCurrent: ['if_max'] }, detail: 'Kızılötesi LED: ışığı görünmez.' },

  /* ---- passives */
  { match: /^l-cmc-uu10_5$/, family: 'common-mode-choke', model: 'common-mode-choke', map: { inductance: 'inductance' }, fixed: { coupling: 0.99, resistance: 0.15 }, ratings: { maxCurrent: ['i_rated'] } },
  {
    match: /^ldr-gl125$/,
    family: 'photoresistor',
    model: 'photoresistor',
    pins: { 1: 'a', 2: 'b' },
    inputs: { illuminance: 100 },
    detail: 'Işığa duyarlı direnç: 10 lx\'te 10–20 kΩ sınıfı.',
  },

  /* ---- displays built of LEDs */
  { match: /^dc-10ewa$/, family: 'led-bar', model: 'led-bar-10', map: { vf: 'forwardVoltage' }, light: true },
  { match: /^1588bs$/, family: 'led-matrix', model: 'led-matrix-8x8', map: { vf: 'forwardVoltage' }, fixed: { rowType: 'anode' }, light: true },
  { match: /^[35]461as$/, family: 'seven-segment', model: 'seven-segment-4', fixed: { commonType: 'cathode' }, light: true, detail: 'Ortak katotlu; basamaklar sırayla sürülür (çoklama), parlaklık gözün algıladığı ortalamadır.' },
  { match: /^[35]461bs$/, family: 'seven-segment', model: 'seven-segment-4', fixed: { commonType: 'anode' }, light: true, detail: 'Ortak anotlu; basamaklar sırayla sürülür (çoklama), parlaklık gözün algıladığı ortalamadır.' },
  { match: /^lcd2004$/, family: 'character-lcd', model: 'lcd-1602', map: { columns: 'columns', rows: 'rows' } },

  /* ---- controls */
  { match: /^keypad-4x3$/, family: 'keypad', model: 'keypad-matrix', inputs: { key: 'none' }, detail: 'Tuşların sırası: 1 2 3 / 4 5 6 / 7 8 9 / * 0 #.' },
  { match: /^keypad-4x4$/, family: 'keypad', model: 'keypad-matrix', inputs: { key: 'none' }, detail: 'Tuşların sırası: 1 2 3 A / 4 5 6 B / 7 8 9 C / * 0 # D.' },
  { match: /^ky-023$/, family: 'joystick', model: 'joystick', inputs: { x: 0, y: 0, pressed: false } },
  { match: /^ky-040$/, family: 'rotary-encoder', model: 'encoder-module', pins: { p: 'vcc' }, map: { ppr: 'pulsesPerRevolution' }, inputs: { angle: 0, pressed: false } },
  { match: /^ttp223-touch-module$/, family: 'touch-switch', model: 'touch-switch', inputs: { touched: false } },

  /* ---- relays, motors, transducers */
  { match: /^relay-module-[248]-channel$/, family: 'relay-module', model: 'relay-module', detail: 'Alçak düzeyle tetiklenir; JD-VCC, köprüyle VCC\'ye bağlıdır.' },
  { match: /^ssr-25da$/, family: 'solid-state-relay', model: 'solid-state-relay', pins: { p: 'inp', n: 'inn' }, ratings: { maxCurrent: ['i_rated'] } },
  {
    match: /^(17hs19-2004s1|17hs4401|23hs22-2804s)$/,
    family: 'stepper-motor',
    model: 'stepper-bipolar',
    map: { r_coil: 'coilResistance', i_phase: 'ratedCurrent', step_angle: 'stepAngle' },
  },
  { match: /^cma-4544pf-w$/, family: 'microphone', model: 'microphone', inputs: { soundLevel: 60, soundFrequency: 1000 } },
  {
    match: /^tct40-16[rt]$/,
    family: 'ultrasonic-transducer',
    model: 'crystal',
    pins: { 1: 'a', 2: 'b' },
    map: { frequency: 'frequency' },
    fixed: { motionalCapacitance: 0.25e-9, seriesResistance: 400, shuntCapacitance: 2e-9 },
    detail: 'Piezo dönüştürücü, 40 kHz rezonans eşdeğer devresiyle (Butterworth–Van Dyke) modellenir; hava yolu modellenmez.',
  },
];
