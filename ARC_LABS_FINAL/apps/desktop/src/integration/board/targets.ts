/** What the boards of the library are called by the Arduino tools, and which USB chips give a board away. */
export interface BoardTarget {
  /** Name of the board for arduino-cli. */
  fqbn: string;
  /** The package to install in the boards manager, when it is not there. */
  core: string;
  coreName: string;
  /** Another boot loader that copies of the board have. */
  other?: { fqbn: string; name: readonly [string, string] };
}

const AVR = { core: 'arduino:avr', coreName: 'Arduino AVR Boards' };
const ESP32 = { core: 'esp32:esp32', coreName: 'esp32 (Espressif Systems)' };
const RP2040 = { core: 'rp2040:rp2040', coreName: 'Raspberry Pi Pico/RP2040 (Earle F. Philhower, III)' };

/** By the simulation model of a board. */
export const TARGETS: Readonly<Record<string, BoardTarget>> = {
  'arduino-uno': { fqbn: 'arduino:avr:uno', ...AVR },
  'arduino-nano': { fqbn: 'arduino:avr:nano:cpu=atmega328', ...AVR, other: { fqbn: 'arduino:avr:nano:cpu=atmega328old', name: ['Eski önyükleyici (birçok uyumlu Nano)', 'Old boot loader (many Nano copies)'] } },
  'arduino-pro-mini': { fqbn: 'arduino:avr:pro:cpu=16MHzatmega328', ...AVR, other: { fqbn: 'arduino:avr:pro:cpu=8MHzatmega328', name: ['3,3 V / 8 MHz modeli', '3.3 V / 8 MHz model'] } },
  'arduino-mega-2560': { fqbn: 'arduino:avr:mega:cpu=atmega2560', ...AVR },
  'arduino-leonardo': { fqbn: 'arduino:avr:leonardo', ...AVR },
  'arduino-micro': { fqbn: 'arduino:avr:micro', ...AVR },
  'pro-micro': { fqbn: 'arduino:avr:micro', ...AVR },
  'arduino-nano-every': { fqbn: 'arduino:megaavr:nona4809', core: 'arduino:megaavr', coreName: 'Arduino megaAVR Boards' },
  'arduino-due': { fqbn: 'arduino:sam:arduino_due_x_dbg', core: 'arduino:sam', coreName: 'Arduino SAM Boards' },
  'xiao-samd21': { fqbn: 'Seeeduino:samd:seeed_XIAO_m0', core: 'Seeeduino:samd', coreName: 'Seeed SAMD Boards' },
  'xiao-rp2040': { fqbn: 'rp2040:rp2040:seeed_xiao_rp2040', ...RP2040 },
  'xiao-esp32c3': { fqbn: 'esp32:esp32:XIAO_ESP32C3', ...ESP32 },
  esp32: { fqbn: 'esp32:esp32:esp32', ...ESP32 },
  esp8266: { fqbn: 'esp8266:esp8266:nodemcuv2', core: 'esp8266:esp8266', coreName: 'esp8266 (ESP8266 Community)' },
  'raspberry-pi-pico': { fqbn: 'rp2040:rp2040:rpipico', ...RP2040 },
  'raspberry-pi-pico-w': { fqbn: 'rp2040:rp2040:rpipicow', ...RP2040 },
};

/** Parts that share a simulation model with others but are another board to the tools. */
const BY_PART: Readonly<Record<string, BoardTarget>> = {
  'ntc.mcu.arduino-nano-33-iot': { fqbn: 'arduino:samd:nano_33_iot', core: 'arduino:samd', coreName: 'Arduino SAMD Boards' },
  'ntc.mcu.arduino-nano-33-ble': { fqbn: 'arduino:mbed_nano:nano33ble', core: 'arduino:mbed_nano', coreName: 'Arduino Mbed OS Nano Boards' },
  'ntc.mcu.arduino-nano-rp2040-connect': { fqbn: 'arduino:mbed_nano:nanorp2040connect', core: 'arduino:mbed_nano', coreName: 'Arduino Mbed OS Nano Boards' },
  'ntc.mcu.raspberry-pi-pico-2': { fqbn: 'rp2040:rp2040:rpipico2', ...RP2040 },
  'ntc.mcu.d1-mini': { fqbn: 'esp8266:esp8266:d1_mini', core: 'esp8266:esp8266', coreName: 'esp8266 (ESP8266 Community)' },
};

/** The Nano shares the pins of the Uno in the simulation but not its boot loader. */
export const targetOf = (definitionId: string, modelId: string): BoardTarget | null => BY_PART[definitionId] ?? TARGETS[modelId] ?? null;

/** Every name the main process builds for: nothing else reaches the command line. */
export const KNOWN_FQBNS: ReadonlySet<string> = new Set([...Object.values(TARGETS), ...Object.values(BY_PART)].flatMap((target) => [target.fqbn, ...(target.other ? [target.other.fqbn] : [])]));

/** Board packages, with the address of those that do not come from Arduino itself. */
export const KNOWN_CORES: ReadonlyMap<string, string | null> = new Map([
  ['arduino:avr', null],
  ['arduino:megaavr', null],
  ['arduino:sam', null],
  ['arduino:samd', null],
  ['arduino:mbed_nano', null],
  ['esp32:esp32', null],
  ['esp8266:esp8266', 'https://arduino.esp8266.com/stable/package_esp8266com_index.json'],
  ['rp2040:rp2040', 'https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json'],
  ['Seeeduino:samd', 'https://files.seeedstudio.com/arduino/package_seeeduino_boards_index.json'],
]);

/** `vendor:product` in hexadecimal → what it is. */
const USB_NAMES: readonly (readonly [RegExp, string])[] = [
  [/^2341:(0043|0001|0243)$|^2a03:0043$/, 'Arduino Uno'],
  [/^2341:(0042|0010|0242)$|^2a03:0042$/, 'Arduino Mega 2560'],
  [/^2341:(8036|0036)$/, 'Arduino Leonardo'],
  [/^2341:(8037|0037)$/, 'Arduino Micro'],
  [/^2341:0058$/, 'Arduino Nano Every'],
  [/^(2341|2a03):/, 'Arduino'],
  [/^1a86:(7523|5523|55d4)$/, 'CH340 (Uno/Nano/ESP)'],
  [/^10c4:ea60$/, 'CP210x (ESP32/ESP8266)'],
  [/^0403:/, 'FTDI (Nano/Pro Mini)'],
  [/^2e8a:0005$/, 'Raspberry Pi Pico (MicroPython)'],
  [/^2e8a:/, 'Raspberry Pi Pico'],
  [/^303a:/, 'ESP32'],
];

export const usbName = (vendor: string | undefined, product: string | undefined): string | null => {
  if (!vendor || !product) return null;
  const id = `${vendor.toLowerCase().padStart(4, '0')}:${product.toLowerCase().padStart(4, '0')}`;
  return USB_NAMES.find(([form]) => form.test(id))?.[1] ?? null;
};
