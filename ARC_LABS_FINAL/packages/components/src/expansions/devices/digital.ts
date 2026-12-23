import type { DeviceRow } from './types.js';

/** Bellekler: parça adı → model. Paketleri ve bacak adları modelle aynıdır. */
const MEMORIES: readonly (readonly [RegExp, string])[] = [
  [/^at24c02c?$/, 'eeprom-24c02'],
  [/^at24c32$/, 'eeprom-24c32'],
  [/^24lc256$/, 'eeprom-24lc256'],
  [/^25lc256$/, 'eeprom-25lc256'],
  [/^23lc1024$/, 'sram-23lc1024'],
  [/^w25q16jv$/, 'flash-w25q16'],
  [/^w25q64jv$/, 'flash-w25q64'],
  [/^93lc46b$/, 'eeprom-93lc46b'],
  [/^6116$/, 'sram-6116'],
  [/^6264$/, 'sram-6264'],
  [/^62256$/, 'sram-62256'],
  [/^(at)?28c64b?$/, 'eeprom-28c64'],
  [/^(at)?28c256$/, 'eeprom-28c256'],
  [/^27c64$/, 'eprom-27c64'],
  [/^27c256$/, 'eprom-27c256'],
  [/^27c512$/, 'eprom-27c512'],
];

/** I²C/SPI ile bacak çoğaltan entegreler. */
const PORT_EXPANDERS = [
  'pcf8574',
  'pcf8574a',
  'pcf8575',
  'mcp23008',
  'mcp23017',
  'mcp23s17',
] as const;

const CLOCKS = ['ds1302', 'ds1307', 'ds3231', 'pcf8563'] as const;

/** Hat sürücüler ve USB köprüleri: kapalı çevrim seviyeleri ve gerçek veri çerçeveleri modelden gelir. */
const LINKS: readonly (readonly [family: string, models: readonly string[]])[] = [
  ['rs232-transceiver', ['max232', 'max3232']],
  ['rs485-transceiver', ['max485', 'max3485', 'sn75176b', 'sp3485']],
  ['can-transceiver', ['mcp2551', 'tja1050', 'sn65hvd230']],
  ['can-controller', ['mcp2515']],
  ['usb-serial', ['ch340c', 'ch340g', 'ft232rl']],
];

/** Zamanlayıcılar, faz kilitli çevrim ve seviye çeviriciler: bacak adları modelle aynıdır. */
const TIMERS: readonly (readonly [family: string, models: readonly string[]])[] = [
  ['monostable', ['74hc123', '74ls123', 'cd14538b']],
  ['multivibrator', ['cd4047b']],
  ['phase-locked-loop', ['cd4046b']],
  ['programmable-timer', ['cd4541b']],
  ['level-shifter', ['txb0104']],
];

/** Uzaktan kumanda kodlayıcı/çözücüleri, tuş tonu çözücü ve veri yolu çevre birimleri. */
const REMOTE_AND_BUS: readonly (readonly [family: string, models: readonly string[]])[] = [
  ['remote-encoder', ['ht12e', 'pt2262']],
  ['remote-decoder', ['ht12d', 'pt2272-m4']],
  ['tone-decoder', ['mt8870']],
  ['bus-peripheral', ['82c54', '82c55a']],
];

/** Sayısal entegreler: bellekler, port genişleticiler, saatler, PWM üreteçleri, hat sürücüler. */
export const DIGITAL_DEVICES: readonly DeviceRow[] = [
  ...MEMORIES.map(([match, model]): DeviceRow => ({ match, family: 'memory', model })),
  ...PORT_EXPANDERS.map((model): DeviceRow => ({ match: new RegExp(`^${model}$`), family: 'port-expander', model })),
  ...CLOCKS.map((model): DeviceRow => ({ match: new RegExp(`^${model}$`), family: 'real-time-clock', model, inputs: { clockSet: false } })),
  { match: /^pca9685$/, family: 'pwm-driver', model: 'pca9685' },
  { match: /^pca9685-servo-driver-board$/, family: 'pwm-driver', model: 'pca9685-module' },
  ...[...LINKS, ...TIMERS, ...REMOTE_AND_BUS].flatMap(([family, models]) =>
    models.map((model): DeviceRow => ({ match: new RegExp(`^${model}$`), family, model })),
  ),
  { match: /^mcp41010$/, family: 'digital-potentiometer', model: 'mcp41010', map: { resistance: 'totalResistance' } },
  { match: /^x9c103$/, family: 'digital-potentiometer', model: 'x9c103', map: { resistance: 'totalResistance' }, inputs: { wiperStart: 50 } },
];
