/**
 * Microcontroller boards and bare microcontrollers.
 *
 * All of them run Arduino sketches (packages/simulation/src/microcontrollers/profiles.ts has one
 * profile per board). Pins carry several names ("GPIO21/SDA", "PB5(SCK)"): `tokens` tries each of
 * them, so that a row only names the profile. Pins no sketch reaches (debug, antenna, crystal,
 * flash) have no counterpart in the model: `loose` leaves them out.
 */
import type { DeviceRow } from './types.js';

const SKETCH = 'Arduino taslağı (C++ kodu) çalıştırır: çizimdeki kod satır satır yorumlanır, derlenmiş makine kodu (HEX/UF2/BIN) çalıştırılmaz.';
const BARE = `${SKETCH} Bacak numaraları yaygın Arduino çekirdeğindeki adlardır.`;
const DRIVEN = 'Kendi komut kümesi benzetilmez: yongayı Arduino diliyle yazılmış bir taslak sürer; bacakların elektriksel davranışı, zamanlayıcı ve seri kanallar gerçek devreye bağlıdır.';

const board = (match: RegExp, model: string, extra: Partial<DeviceRow> = {}): DeviceRow => ({ match, family: 'microcontroller-board', model, tokens: true, loose: true, detail: SKETCH, ...extra });
const chip = (match: RegExp, model: string, extra: Partial<DeviceRow> = {}): DeviceRow => ({ match, family: 'microcontroller', model, tokens: true, loose: true, detail: BARE, ...extra });
const driven = (match: RegExp, model: string, extra: Partial<DeviceRow> = {}): DeviceRow => ({ match, family: 'microcontroller', model, tokens: true, loose: true, detail: DRIVEN, ...extra });

export const BOARD_DEVICES: readonly DeviceRow[] = [
  /* ---- boards */
  board(/^arduino-due$/, 'arduino-due'),
  board(/^arduino-nano-(33-ble|33-iot|rp2040-connect)$/, 'arduino-nano-33'),
  board(/^arduino-nano-every$/, 'arduino-nano-every'),
  board(/^arduino-pro-mini-328$/, 'arduino-pro-mini'),
  board(/^pro-micro$/, 'pro-micro'),
  board(/^(d1-mini|nodemcu-v3)$/, 'esp8266'),
  board(/^esp-12f$/, 'esp-12f'),
  board(/^(esp32-devkit-v1|esp32-wroom-32e)$/, 'esp32'),
  board(/^raspberry-pi-pico-2$/, 'raspberry-pi-pico'),
  board(/^raspberry-pi-(3|4|zero)/, 'raspberry-pi', { detail: 'Linux çalıştırılmaz: GPIO bacaklarını BCM numaralarıyla Arduino diliyle yazılmış bir taslak sürer.' }),
  board(/^stm32-black-pill$/, 'stm32-black-pill'),
  board(/^xiao-esp32c3$/, 'xiao-esp32c3'),
  board(/^xiao-rp2040$/, 'xiao-rp2040'),
  board(/^xiao-samd21$/, 'xiao-samd21'),

  /* ---- AVR */
  chip(/^atmega(1284p|644pa)$/, 'mcu-atmega1284'),
  chip(/^atmega(16a|32a)$/, 'mcu-atmega32'),
  chip(/^atmega(48pa|88pa|168pa|328p)$/, 'mcu-atmega328'),
  chip(/^atmega8a$/, 'mcu-atmega8'),
  chip(/^atmega32u4$/, 'mcu-atmega32u4'),
  chip(/^attiny13a$/, 'mcu-attiny13'),
  chip(/^attiny(25|45|85)$/, 'mcu-attiny85'),
  chip(/^attiny2313a$/, 'mcu-attiny2313'),
  chip(/^attiny(24a|44a|84a)$/, 'mcu-attiny84'),

  /* ---- Arm, RP2040, MSP430 */
  chip(/^rp2040$/, 'mcu-rp2040'),
  chip(/^stm32f030f4p6$/, 'mcu-stm32f030'),
  chip(/^stm32f103c8t6$/, 'stm32-blue-pill'),
  chip(/^stm32f4(01|11)c/, 'mcu-stm32f4'),
  chip(/^msp430g2(452|553)$/, 'mcu-msp430g2'),

  /* ---- chips without an Arduino core: driven by a sketch all the same */
  driven(/^at89c2051$/, 'mcu-at89c2051'),
  driven(/^at89(c51|s51|s52)$/, 'mcu-8051'),
  driven(/^pic12f(629|675|683)$/, 'mcu-pic12'),
  driven(/^pic16f(628a|84a)$/, 'mcu-pic16f628'),
  driven(/^pic16f690$/, 'mcu-pic16f690'),
  driven(/^pic(16f876a|16f886|18f2550)$/, 'mcu-pic-28'),
  driven(/^pic(16f877a|16f887|18f4550|18f452|18f4520)$/, 'mcu-pic-40'),
  driven(/^8085$/, 'mcu-8085'),
  driven(/^z80$/, 'mcu-z80'),
  driven(/^w65c02s$/, 'mcu-65c02'),
];
