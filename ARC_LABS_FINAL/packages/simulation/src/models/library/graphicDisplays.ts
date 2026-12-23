/**
 * Grafik ekran modülleri ve karakter LCD sırt kartı.
 *
 *   SSD1306, SH1106              Tek renkli OLED: görüntü belleği, adresleme kipleri, doldurma pompası, cam yerleşimi
 *   ST7735, ST7789, ILI9341/9488 Renkli TFT: ortak komut kümesi, yön, renk sırası, kaydırma, arka aydınlatma
 *   PCD8544                      Nokia 5110 LCD'si
 *   XPT2046                      TFT modüllerindeki dirençli dokunmatik yüzey
 *   PCF8574 sırt kartı           Karakter LCD'nin bacaklarını I²C hattından sürer
 *
 * Görüntü, denetleyicinin belleğinden okunur; tarama (satır çoklama) modellenmez.
 */

import type { ComponentVisualState } from '../../shared/types.ts';
import { Ramp, smoothStep } from '../elements/functional.ts';
import type { I2cTarget, SpiTarget } from '../../digital/buses.ts';
import type { ChipBehavior, ChipIo } from '../../digital/chipDevice.ts';
import { serveI2c } from '../../digital/protocols/i2c.ts';
import { bytewise, serveSpi } from '../../digital/protocols/spi.ts';
import type { ComponentSimulationModel } from '../types.ts';
import { BUS_PULL, busPulls } from './busSensors.ts';
import { variableLoad } from './displayDrivers.ts';
import type { Drawn } from './displayDrivers.ts';
import { booleanParam, clamp, enumParam, live, numberParam } from './helpers.ts';
import { chip } from './part.ts';
import type { PartBuilder } from './part.ts';
import { Screen } from './screens.ts';
import { MODULE_3V3_LOGIC } from './serialModules.ts';

const TESTS = ['tests/models/graphic-displays.test.ts'];

/** Besleme akımının görüntüye göre yenilenme aralığı (s). */
const FRAME = 10e-3;

/* ------------------------------------------------------------------ */
/* Tek renkli OLED denetleyicileri                                       */
/* ------------------------------------------------------------------ */

interface OledPanel {
  controller: 'ssd1306' | 'sh1106';
  height: 32 | 64;
  /** Bütün pikseller tam parlaklıkta yanarken çekilen akım (A). */
  fullCurrent: number;
}

const WIDTH = 128;
const RAM_ROWS = 64;

/** Komut baytını izleyen değer sayısı. */
const COMMON_ARGUMENTS: Readonly<Record<number, number>> = { 0x81: 1, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1 };
const SSD1306_ARGUMENTS: Readonly<Record<number, number>> = {
  ...COMMON_ARGUMENTS, 0x20: 1, 0x21: 2, 0x22: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5, 0x8d: 1, 0xa3: 2,
};
const SH1106_ARGUMENTS: Readonly<Record<number, number>> = { ...COMMON_ARGUMENTS, 0xad: 1 };

class OledController {
  private readonly panel: OledPanel;
  private readonly columns: number;
  /** Camın ilk sütununa karşılık gelen bellek sütunu. */
  private readonly first: number;
  private readonly ram: Uint8Array;
  private readonly bitmap: Uint8Array;
  private drawnRevision = -1;
  private command = 0;
  private values: number[] = [];
  private waiting = 0;
  private mode = 2;
  private column = 0;
  private page = 0;
  private columnRange: [number, number] = [0, 127];
  private pageRange: [number, number] = [0, 7];
  private startLine = 0;
  private offset = 0;
  private lines = 63;
  private remapped = false;
  private reversed = false;
  private alternate = true;
  private allOn = false;
  private pump = false;
  on = false;
  inverted = false;
  contrast = 0x7f;
  lit = 0;
  revision = 0;

  constructor(panel: OledPanel) {
    this.panel = panel;
    this.columns = panel.controller === 'sh1106' ? 132 : WIDTH;
    this.first = (this.columns - WIDTH) / 2;
    this.ram = new Uint8Array((this.columns * RAM_ROWS) / 8);
    this.bitmap = new Uint8Array((WIDTH * panel.height) / 8);
    this.reset();
  }

  /** Yazmaçlar başlangıç değerine döner; görüntü belleği korunur. */
  reset(): void {
    const sh1106 = this.panel.controller === 'sh1106';
    this.waiting = 0;
    this.values = [];
    this.mode = 2;
    this.column = 0;
    this.page = 0;
    this.columnRange = [0, 127];
    this.pageRange = [0, 7];
    this.startLine = 0;
    this.offset = 0;
    this.lines = 63;
    this.remapped = false;
    this.reversed = false;
    this.alternate = true;
    this.allOn = false;
    this.pump = sh1106;
    this.on = false;
    this.inverted = false;
    this.contrast = sh1106 ? 0x80 : 0x7f;
    this.revision++;
  }

  get shining(): boolean {
    return this.on && this.pump;
  }

  send(byte: number, isData: boolean): void {
    if (isData) this.store(byte);
    else this.instruct(byte);
    this.revision++;
  }

  private store(byte: number): void {
    this.ram[this.page * this.columns + this.column] = byte;
    if (this.mode === 2) {
      this.column = (this.column + 1) % this.columns;
      return;
    }
    const [firstColumn, lastColumn] = this.columnRange;
    const [firstPage, lastPage] = this.pageRange;
    if (this.mode === 1) {
      if (this.page !== lastPage) {
        this.page = (this.page + 1) & 7;
        return;
      }
      this.page = firstPage;
      this.column = this.column === lastColumn ? firstColumn : (this.column + 1) % this.columns;
      return;
    }
    if (this.column !== lastColumn) {
      this.column = (this.column + 1) % this.columns;
      return;
    }
    this.column = firstColumn;
    this.page = this.page === lastPage ? firstPage : (this.page + 1) & 7;
  }

  private instruct(byte: number): void {
    if (this.waiting > 0) {
      this.values.push(byte);
      if (--this.waiting === 0) this.apply(this.command, this.values);
      return;
    }
    const table = this.panel.controller === 'sh1106' ? SH1106_ARGUMENTS : SSD1306_ARGUMENTS;
    this.waiting = table[byte] ?? 0;
    this.command = byte;
    this.values = [];
    if (this.waiting === 0) this.apply(byte, []);
  }

  private apply(command: number, values: readonly number[]): void {
    const [first = 0, second = 0] = values;
    if (command < 0x10) this.column = ((this.column & 0xf0) | command) % this.columns;
    else if (command < 0x20) this.column = (((command & 0x0f) << 4) | (this.column & 0x0f)) % this.columns;
    else if (command >= 0x40 && command < 0x80) this.startLine = command & 0x3f;
    else if (command >= 0xb0 && command < 0xb8) this.page = command & 7;
    else if (command === 0x20) this.mode = Math.min(2, first & 3);
    else if (command === 0x21) {
      this.columnRange = [first & 0x7f, second & 0x7f];
      this.column = first & 0x7f;
    } else if (command === 0x22) {
      this.pageRange = [first & 7, second & 7];
      this.page = first & 7;
    } else if (command === 0x81) this.contrast = first;
    else if (command === 0x8d) this.pump = (first & 4) !== 0;
    else if (command === 0xad) this.pump = (first & 1) !== 0;
    else if (command === 0xa0 || command === 0xa1) this.remapped = command === 0xa1;
    else if (command === 0xa4 || command === 0xa5) this.allOn = command === 0xa5;
    else if (command === 0xa6 || command === 0xa7) this.inverted = command === 0xa7;
    else if (command === 0xa8) this.lines = first & 0x3f;
    else if (command === 0xae || command === 0xaf) this.on = command === 0xaf;
    else if (command >= 0xc0 && command < 0xd0) this.reversed = (command & 8) !== 0;
    else if (command === 0xd3) this.offset = first & 0x3f;
    else if (command === 0xda) this.alternate = (first & 0x10) !== 0;
  }

  /** Camın görüntüsü: satır satır, bayt başına sekiz piksel. */
  picture(): Uint8Array {
    if (this.drawnRevision === this.revision) return this.bitmap;
    this.drawnRevision = this.revision;
    this.bitmap.fill(0);
    this.lit = 0;
    if (!this.shining) return this.bitmap;
    const { height } = this.panel;
    for (let y = 0; y < height; y++) {
      // 64 satırlık camda tek ve çift satırlar COM uçlarının iki yarısına dağıtılmıştır.
      const common = height === 64 ? (y >> 1) + (y & 1) * 32 : y;
      const line = this.alternate ? (common & 31) * 2 + (common >> 5) : common;
      if (line > this.lines) continue;
      const row = ((this.reversed ? line : this.lines - line) + this.startLine + this.offset) & 63;
      const page = (row >> 3) * this.columns;
      const mask = 1 << (row & 7);
      for (let x = 0; x < WIDTH; x++) {
        const segment = this.first + x;
        const stored = ((this.ram[page + (this.remapped ? segment : this.columns - 1 - segment)] as number) & mask) !== 0;
        if ((this.allOn || stored) === this.inverted) continue;
        const cell = (y * WIDTH + x) >> 3;
        this.bitmap[cell] = (this.bitmap[cell] as number) | (0x80 >> (x & 7));
        this.lit++;
      }
    }
    return this.bitmap;
  }

  /** Işıma şiddeti, 0..1. */
  get brightness(): number {
    return (this.contrast + 1) / 256;
  }

  /** Besleme akımının görüntüye bağlı bölümü (A). */
  get amps(): number {
    this.picture();
    return this.panel.fullCurrent * (this.lit / (WIDTH * this.panel.height)) * (0.15 + 0.85 * this.brightness);
  }
}

/** Denetim baytı: Co (0x80) sonraki tek bayt için, D/C (0x40) veri mi komut mu olduğunu söyler. */
function oledOverI2c(controller: OledController, address: () => number): I2cTarget {
  let control = true;
  let data = false;
  let single = false;
  return {
    matches: (value) => value === address(),
    start: () => {
      control = true;
    },
    write(byte) {
      if (control) {
        data = (byte & 0x40) !== 0;
        single = (byte & 0x80) !== 0;
        control = false;
      } else {
        controller.send(byte, data);
        control = single;
      }
      return true;
    },
    read: () => (controller.on ? 0x03 : 0x43),
  };
}

function oledBehavior(io: ChipIo, controller: OledController, drawn: Drawn, height: number, held: () => boolean): ChipBehavior {
  const screen = new Screen(WIDTH, height, 'mono');
  const frame = io.timer();
  let seen = -1;
  let shown = -1;
  return {
    reset() {
      controller.reset();
      frame.start(FRAME);
    },
    step() {
      if (held()) controller.reset();
      if (frame.due()) drawn.amps = controller.amps;
      if (seen === controller.revision) return;
      seen = controller.revision;
      if (!frame.active) frame.start(FRAME);
    },
    visual() {
      const changed = shown !== controller.revision;
      shown = controller.revision;
      return { screen: screen.image(changed, () => controller.picture(), { color: '#e6f3ff', brightness: controller.shining ? 0.35 + 0.65 * controller.brightness : 0 }) };
    },
    describe() {
      controller.picture();
      return { displayOn: controller.shining, inverted: controller.inverted, contrast: controller.contrast, litPixels: controller.lit };
    },
  };
}

const OLED_LIMITS = [
  'Donanımsal kaydırma komutları kabul edilir ama görüntü kaydırılmaz.',
  'Enerji verildiğinde belleğin rastgele içeriği yerine boş görüntü varsayılır.',
];

function oledI2c(id: string, aliases: string[], tr: string, en: string, panel: OledPanel): ComponentSimulationModel {
  return chip<Drawn>({
    id,
    aliases,
    tr,
    en,
    category: 'display',
    pins: 'gnd:g vcc:p scl:i sda:c',
    supply: [2.8, 3.3, 1.2e-3],
    logic: { ...MODULE_3V3_LOGIC, dropHigh: 0 },
    params: [enumParam('i2cAddress', ['0x3C', '0x3D'], '0x3C', 'Karttaki lehim köprüsünün seçtiği 7 bit adres.'), { ...BUS_PULL, default: 4700 }],
    limits: OLED_LIMITS,
    check: 'Adresleme kipleri, yön ve ters görüntü komutları, doldurma pompası, COM yerleşimi ve besleme akımı denendi.',
    tests: TESTS,
    build(p) {
      busPulls(p, 'vcc');
      return variableLoad(p, 'vcc', 'gnd');
    },
    program(io, drawn) {
      const controller = new OledController(panel);
      serveI2c(io, oledOverI2c(controller, () => Number(io.text('i2cAddress'))));
      return oledBehavior(io, controller, drawn, panel.height, () => false);
    },
  });
}

const oledSpi = chip<Drawn>({
  id: 'oled-ssd1306-spi',
  aliases: ['oled-spi'],
  tr: 'OLED ekran modülü 128×64 (SSD1306, SPI)',
  en: 'OLED display module 128×64 (SSD1306, SPI)',
  category: 'display',
  pins: 'gnd:g vcc:p sck=d0_sck|d0:i mosi=d1_mosi|d1:i res:i+ dc:i cs:i',
  supply: [2.8, 3.3, 1.2e-3],
  logic: MODULE_3V3_LOGIC,
  limits: OLED_LIMITS,
  check: 'SPI ile komut ve veri, sıfırlama ucu ve görüntü denendi.',
  tests: TESTS,
  build: (p) => variableLoad(p, 'vcc', 'gnd'),
  program(io, drawn) {
    const controller = new OledController({ controller: 'ssd1306', height: 64, fullCurrent: 25e-3 });
    const held = (): boolean => io.low('res');
    const accept = (byte: number, isData: boolean): void => {
      if (!held()) controller.send(byte, isData);
    };
    serveSpi(io, { sck: 'sck', mosi: 'mosi', cs: 'cs', csOptional: true }, bytewise({ receive: (byte) => accept(byte, io.high('dc')) }), {
      dc: 'dc',
      send: (bytes, dc) => bytes.forEach((byte) => accept(byte, dc)),
    });
    return oledBehavior(io, controller, drawn, 64, held);
  },
});

/* ------------------------------------------------------------------ */
/* Renkli TFT denetleyicileri                                            */
/* ------------------------------------------------------------------ */

const MY = 0x80;
const MX = 0x40;
const MV = 0x20;
const BGR = 0x08;

interface TftPanel {
  width: number;
  height: number;
  /** Görüntü belleğinin boyutu. */
  columns: number;
  rows: number;
  /** Camın sol üst köşesinin bellekteki yeri. */
  left: number;
  top: number;
  /** Görüntünün dik durduğu MADCTL yön bitleri. */
  upright: number;
  /** Renklerin doğru göründüğü MADCTL renk sırası biti. */
  bgr: boolean;
  /** IPS paneller doğru renk için INVON komutu ister. */
  ips: boolean;
  /** Seri hattan 16 bit renk kabul eder (ILI9488 etmez). */
  shortPixels: boolean;
}

const swapRedBlue = (color: number): number => ((color & 0x1f) << 11) | (color & 0x7e0) | (color >> 11);
const pack = (red: number, green: number, blue: number): number => ((red & 0xf8) << 8) | ((green & 0xfc) << 3) | (blue >> 3);

class TftController {
  private readonly panel: TftPanel;
  private readonly frame: Uint16Array;
  private command = 0;
  private values: number[] = [];
  private window = { left: 0, right: 0, top: 0, bottom: 0 };
  private x = 0;
  private y = 0;
  private partial = 0;
  private received = 0;
  private bits = 18;
  private scroll = { top: 0, lines: 0, start: 0 };
  private awake = false;
  private enabled = false;
  orientation = 0;
  inverted = false;
  revision = 0;

  constructor(panel: TftPanel) {
    this.panel = panel;
    this.frame = new Uint16Array(panel.columns * panel.rows);
    this.reset();
  }

  reset(): void {
    this.command = 0;
    this.values = [];
    this.window = { left: 0, right: this.panel.columns - 1, top: 0, bottom: this.panel.rows - 1 };
    this.received = 0;
    this.partial = 0;
    this.bits = 18;
    this.scroll = { top: 0, lines: this.panel.rows, start: 0 };
    this.awake = false;
    this.enabled = false;
    this.orientation = 0;
    this.inverted = false;
    this.revision++;
  }

  get showing(): boolean {
    return this.awake && this.enabled;
  }

  get pixelBits(): number {
    return this.bits;
  }

  send(byte: number, isData: boolean): void {
    if (!isData) this.start(byte);
    else if (this.command === 0x2c || this.command === 0x3c) this.stream(byte);
    else {
      this.values.push(byte);
      this.adjust(this.command, this.values);
    }
  }

  private start(command: number): void {
    this.command = command;
    this.values = [];
    this.received = 0;
    this.partial = 0;
    if (command === 0x01) this.reset();
    else if (command === 0x10 || command === 0x11) this.awake = command === 0x11;
    else if (command === 0x20 || command === 0x21) this.inverted = command === 0x21;
    else if (command === 0x28 || command === 0x29) this.enabled = command === 0x29;
    else if (command === 0x2c) {
      this.x = this.window.left;
      this.y = this.window.top;
    }
    this.revision++;
  }

  private adjust(command: number, values: readonly number[]): void {
    const pair = (index: number): number => ((values[index] as number) << 8) | (values[index + 1] as number);
    if (command === 0x2a && values.length === 4) Object.assign(this.window, { left: pair(0), right: pair(2) });
    else if (command === 0x2b && values.length === 4) Object.assign(this.window, { top: pair(0), bottom: pair(2) });
    else if (command === 0x36 && values.length === 1) this.orientation = values[0] as number;
    else if (command === 0x3a && values.length === 1) this.bits = this.widthOf((values[0] as number) & 7);
    else if (command === 0x33 && values.length === 6) this.scroll = { top: pair(0), lines: pair(2), start: pair(0) };
    else if (command === 0x37 && values.length === 2) this.scroll.start = pair(0);
    else return;
    this.revision++;
  }

  private widthOf(code: number): number {
    if (!this.panel.shortPixels) return code === 1 ? 3 : 18;
    return code === 3 ? 12 : code === 5 ? 16 : 18;
  }

  private stream(byte: number): void {
    this.partial = (this.partial << 8) | byte;
    this.received++;
    const { partial, received } = this;
    if (this.bits === 16) {
      if (received < 2) return;
      this.pixel(partial);
    } else if (this.bits === 18) {
      if (received < 3) return;
      this.pixel(pack((partial >> 16) & 0xff, (partial >> 8) & 0xff, partial & 0xff));
    } else if (this.bits === 12) {
      if (received < 3) return;
      for (const nibbles of [partial >> 12, partial & 0xfff]) {
        this.pixel(pack(((nibbles >> 8) & 15) * 17, ((nibbles >> 4) & 15) * 17, (nibbles & 15) * 17));
      }
    } else {
      for (const code of [partial >> 3, partial]) this.pixel(pack(code & 4 ? 255 : 0, code & 2 ? 255 : 0, code & 1 ? 255 : 0));
    }
    this.received = 0;
    this.partial = 0;
  }

  private pixel(color: number): void {
    const { columns, rows } = this.panel;
    const exchanged = (this.orientation & MV) !== 0;
    let column = exchanged ? this.y : this.x;
    let row = exchanged ? this.x : this.y;
    if ((this.orientation & MX) !== 0) column = columns - 1 - column;
    if ((this.orientation & MY) !== 0) row = rows - 1 - row;
    if (column >= 0 && column < columns && row >= 0 && row < rows) this.frame[row * columns + column] = color;
    this.revision++;
    if (this.x !== this.window.right) {
      this.x++;
      return;
    }
    this.x = this.window.left;
    this.y = this.y === this.window.bottom ? this.window.top : this.y + 1;
  }

  /** Camda görünen satırın bellekteki satırı (dikey kaydırma). */
  private source(row: number): number {
    const { top, lines, start } = this.scroll;
    if (lines <= 0 || row < top || row >= top + lines) return row;
    return top + ((row - top + start - top + lines) % lines);
  }

  /** Ardışık [tekrar − 1, RGB565] üçlüleri. */
  picture(): Uint8Array {
    const { panel, frame } = this;
    if (!this.showing) return blank(panel.width * panel.height);
    const bytes: number[] = [];
    const exchange = ((this.orientation & BGR) !== 0) !== panel.bgr;
    const flip = this.inverted === panel.ips ? 0 : 0xffff;
    let last = -1;
    let run = 0;
    for (let y = 0; y < panel.height; y++) {
      const row = this.source(panel.top + ((panel.upright & MY) !== 0 ? panel.height - 1 - y : y));
      for (let x = 0; x < panel.width; x++) {
        const column = panel.left + ((panel.upright & MX) !== 0 ? panel.width - 1 - x : x);
        const color = frame[row * panel.columns + column] as number;
        if (color === last && run < 256) {
          run++;
          continue;
        }
        if (run > 0) emit(bytes, run, last, exchange, flip);
        last = color;
        run = 1;
      }
    }
    emit(bytes, run, last, exchange, flip);
    return Uint8Array.from(bytes);
  }
}

function emit(bytes: number[], run: number, stored: number, exchange: boolean, flip: number): void {
  const color = (exchange ? swapRedBlue(stored) : stored) ^ flip;
  bytes.push(run - 1, color >> 8, color & 0xff);
}

function blank(pixels: number): Uint8Array {
  const bytes: number[] = [];
  for (let left = pixels; left > 0; left -= 256) bytes.push(Math.min(256, left) - 1, 0, 0);
  return Uint8Array.from(bytes);
}

/* ---- arka aydınlatma */

interface Light {
  /** Ortalama ışık, 0..1. */
  level: number;
}

type LightWiring =
  /** Kart üzerinde yükseğe çekili denetim ucu; boşta bırakılırsa ışık yanar. */
  | { kind: 'pulled'; pin: string; amps: number }
  /** Doğrudan LED'lerin anoduna giden uç. */
  | { kind: 'anode'; pin: string; amps: number; drop: number; ohms: number }
  /** Transistörü açan denetim ucu; LED akımı kart beslemesinden gelir. */
  | { kind: 'switched'; pin: string; amps: number };

/** Darbeli sürülen ışığın gözün gördüğü ortalaması (s). */
const PERSISTENCE = 10e-3;

function backlight(p: PartBuilder, wiring: LightWiring): Light {
  const light: Light = { level: 0 };
  const wired = p.connected(wiring.pin);
  if (!p.connected('vcc') || !p.connected('gnd')) return light;
  if (!wired) {
    if (wiring.kind !== 'pulled') return light;
    light.level = 1;
    p.r('backlight', 'vcc', 'gnd', 3.3 / wiring.amps);
    return light;
  }
  p.f('backlight', 'display-backlight', ['vcc', 'gnd', wiring.pin], (vcc, gnd, pin) => {
    const open = (volts: Float64Array): number =>
      wiring.kind === 'anode'
        ? clamp(((volts[pin] as number) - (volts[gnd] as number) - wiring.drop) / wiring.ohms / wiring.amps, 0, 1)
        : smoothStep((volts[pin] as number) - (volts[gnd] as number) - 1.4, 0.1);
    return {
      currents(f) {
        if (wiring.kind === 'anode') {
          f.diode(pin, gnd, wiring.drop, wiring.ohms);
          f.resistor(pin, gnd, 1e6);
          f.resistor(vcc, gnd, 1e6);
          return;
        }
        f.resistor(vcc, gnd, 1e6);
        if (wiring.kind === 'pulled') f.resistor(vcc, pin, 10e3);
        else f.resistor(pin, gnd, 10e3);
        f.load(vcc, gnd, wiring.amps * open(f.volts), 1);
      },
      update(volts, _time, immediate) {
        if (immediate) light.level = open(volts);
        return false;
      },
      accept(volts, _time, dt) {
        light.level += (open(volts) - light.level) * (1 - Math.exp(-dt / PERSISTENCE));
      },
    };
  });
  return light;
}

/* ---- dokunmatik yüzey */

const TOUCH_PARAMS = [
  live(booleanParam('touched', 'Ekrana dokunuluyor.', false)),
  live(numberParam('touchX', '%', 'Dokunulan yerin soldan uzaklığı.', { default: 50, min: 0, max: 100 })),
  live(numberParam('touchY', '%', 'Dokunulan yerin yukarıdan uzaklığı.', { default: 50, min: 0, max: 100 })),
];

const rawPosition = (percent: number): number => Math.round(200 + 36 * clamp(percent, 0, 100));

/** Denetim baytını (başlangıç biti 1) bir boş saat ve 12 bit sonuç izler; sonraki istek sonuçla çakışabilir. */
function touchTarget(io: ChipIo): SpiTarget {
  let control = 0;
  let count = 0;
  let result = 0;
  let remaining = 0;
  const measure = (channel: number): number => {
    const touched = io.flag('touched');
    if (channel === 5) return touched ? rawPosition(io.number('touchX')) : 0;
    if (channel === 1) return touched ? rawPosition(io.number('touchY')) : 4095;
    if (channel === 3) return touched ? 900 : 0;
    if (channel === 4) return touched ? 2200 : 4095;
    return 0;
  };
  return {
    select() {
      count = 0;
      remaining = 0;
    },
    clock(mosi) {
      if (remaining > 0) remaining--;
      if (count === 0) {
        control = mosi;
        count = mosi;
        return;
      }
      control = (control << 1) | mosi;
      if (++count < 8) return;
      count = 0;
      result = measure((control >> 4) & 7);
      remaining = 13;
    },
    miso: () => (remaining === 0 || remaining === 13 ? 0 : (((result >> (remaining - 1)) & 1) as 0 | 1)),
  };
}

/* ---- modüller */

interface TftModule {
  id: string;
  aliases: string[];
  tr: string;
  en: string;
  pins: string;
  panel: TftPanel;
  light: LightWiring;
  cs: boolean;
  touch?: boolean;
  limits: string[];
}

interface TftShared {
  light: Light;
}

const tft = (module: TftModule): ComponentSimulationModel =>
  chip<TftShared>({
    id: module.id,
    aliases: module.aliases,
    tr: module.tr,
    en: module.en,
    category: 'display',
    pins: module.pins,
    supply: [2.8, 3.3, 8e-3],
    logic: MODULE_3V3_LOGIC,
    ...(module.touch === true ? { params: TOUCH_PARAMS } : {}),
    limits: [
      ...module.limits,
      'Görüntü belleğinin geri okunması (RAMRD) ve gama ayarları modellenmez.',
      'Girişler 3,3 V içindir: 5 V çıkışlı kartla sürerken gerçek devrede seviye çevirici gerekir, model bunu denetlemez.',
    ],
    check: 'Pencere, yön, renk sırası, renk derinliği, ters renk, kaydırma, sıfırlama ve arka aydınlatma denendi.',
    tests: TESTS,
    build: (p) => ({ light: backlight(p, module.light) }),
    program(io, { light }) {
      const { panel } = module;
      const controller = new TftController(panel);
      const screen = new Screen(panel.width, panel.height, 'rle');
      const held = (): boolean => io.low('res');
      const accept = (byte: number, isData: boolean): void => {
        if (!held()) controller.send(byte, isData);
      };
      let shown = -1;
      serveSpi(io, { sck: 'sck', mosi: 'mosi', ...(module.cs ? { cs: 'cs', csOptional: true } : {}) }, bytewise({ receive: (byte) => accept(byte, io.high('dc')) }), {
        dc: 'dc',
        send: (bytes, dc) => bytes.forEach((byte) => accept(byte, dc)),
      });
      if (module.touch === true) serveSpi(io, { sck: 't_clk', mosi: 't_din', miso: 't_do', cs: 't_cs' }, touchTarget(io));
      return {
        reset: () => controller.reset(),
        step() {
          if (held()) controller.reset();
          if (module.touch === true) io.set('t_irq', !io.flag('touched'));
        },
        visual() {
          const changed = shown !== controller.revision;
          shown = controller.revision;
          return { screen: screen.image(changed, () => controller.picture(), { brightness: light.level }) };
        },
        describe: () => ({ displayOn: controller.showing, backlight: Math.round(light.level * 100), pixelBits: controller.pixelBits, orientation: controller.orientation }),
      };
    },
  });

const ILI_PINS = 'vcc:p gnd:g cs:i res=reset:i+ dc:i mosi=sdi_mosi|sdi:i sck:i led:a miso=sdo_miso|sdo:z t_clk:i- t_cs:i+ t_din:i- t_do:z t_irq:d+';
const TOUCH_LIMIT = 'Dokunmatik ham değerleri 200…3800 aralığındadır (soldan sağa, yukarıdan aşağı); gerçek modüller tek tek ayarlanmalıdır.';

const TFT_MODELS: ComponentSimulationModel[] = [
  tft({
    id: 'tft-st7735-80x160',
    aliases: ['tft-0_96-st7735'],
    tr: 'Renkli TFT modülü 80×160 (ST7735, SPI)',
    en: 'Colour TFT module 80×160 (ST7735, SPI)',
    pins: 'gnd:g vcc:p sck=scl:i mosi=sda:i res=reset:i+ dc=a0:i cs:i blk:a',
    panel: { width: 80, height: 160, columns: 132, rows: 162, left: 26, top: 1, upright: MX | MY, bgr: true, ips: true, shortPixels: true },
    light: { kind: 'pulled', pin: 'blk', amps: 20e-3 },
    cs: true,
    limits: ['Cam, belleğin 26. sütunundan ve 1. satırından başlar (Adafruit INITR_MINI160x80_PLUGIN yerleşimi).'],
  }),
  tft({
    id: 'tft-st7735-128x160',
    aliases: ['tft-1_8-st7735'],
    tr: 'Renkli TFT modülü 128×160 (ST7735, SPI)',
    en: 'Colour TFT module 128×160 (ST7735, SPI)',
    pins: 'led:a sck:i mosi=sda:i dc=a0:i res=reset:i+ cs:i gnd:g vcc:p',
    panel: { width: 128, height: 160, columns: 128, rows: 160, left: 0, top: 0, upright: MX | MY, bgr: false, ips: false, shortPixels: true },
    light: { kind: 'anode', pin: 'led', amps: 40e-3, drop: 2.9, ohms: 10 },
    cs: true,
    limits: ['Yerleşim ve renk sırası siyah etiketli panelinkidir (Adafruit INITR_BLACKTAB); yeşil etiketliler 2 sütun, 1 satır kayıktır.'],
  }),
  tft({
    id: 'tft-st7789-240x240',
    aliases: ['tft-1_3-st7789'],
    tr: 'Renkli TFT modülü 240×240 (ST7789, SPI)',
    en: 'Colour TFT module 240×240 (ST7789, SPI)',
    pins: 'gnd:g vcc:p sck=scl:i mosi=sda:i res=reset:i+ dc=a0:i blk:a',
    panel: { width: 240, height: 240, columns: 240, rows: 320, left: 0, top: 0, upright: MX | MY, bgr: false, ips: true, shortPixels: true },
    light: { kind: 'pulled', pin: 'blk', amps: 30e-3 },
    cs: false,
    limits: ['Seçim ucu olmayan gerçek modüller SPI kip 2 ya da 3 ister; model kip 0 ile de çalışır.'],
  }),
  tft({
    id: 'tft-ili9341',
    aliases: ['tft-2_4-ili9341', 'tft-2_8-ili9341'],
    tr: 'Dokunmatik TFT modülü 240×320 (ILI9341, SPI)',
    en: 'Touch TFT module 240×320 (ILI9341, SPI)',
    pins: ILI_PINS,
    panel: { width: 240, height: 320, columns: 240, rows: 320, left: 0, top: 0, upright: MX, bgr: true, ips: false, shortPixels: true },
    light: { kind: 'switched', pin: 'led', amps: 70e-3 },
    cs: true,
    touch: true,
    limits: [TOUCH_LIMIT],
  }),
  tft({
    id: 'tft-ili9488',
    aliases: ['tft-3_5-ili9488'],
    tr: 'Dokunmatik TFT modülü 320×480 (ILI9488, SPI)',
    en: 'Touch TFT module 320×480 (ILI9488, SPI)',
    pins: ILI_PINS,
    panel: { width: 320, height: 480, columns: 320, rows: 480, left: 0, top: 0, upright: MX, bgr: true, ips: false, shortPixels: false },
    light: { kind: 'switched', pin: 'led', amps: 110e-3 },
    cs: true,
    touch: true,
    limits: [TOUCH_LIMIT, 'Seri hattan 18 bit (piksel başına 3 bayt) ya da 3 bit renk kabul eder; 16 bit renk gerçek entegrede de çalışmaz.'],
  }),
];

/* ------------------------------------------------------------------ */
/* PCD8544 (Nokia 5110)                                                  */
/* ------------------------------------------------------------------ */

const LCD_WIDTH = 84;
const LCD_BANKS = 6;

class Pcd8544 {
  private readonly ram = new Uint8Array(LCD_WIDTH * LCD_BANKS);
  private readonly gray = new Uint8Array(LCD_WIDTH * LCD_BANKS * 8);
  private x = 0;
  private bank = 0;
  private vertical = false;
  private extended = false;
  private mode = 0;
  down = true;
  contrast = 0;
  revision = 0;

  reset(): void {
    this.x = 0;
    this.bank = 0;
    this.vertical = false;
    this.extended = false;
    this.mode = 0;
    this.down = true;
    this.contrast = 0;
    this.revision++;
  }

  send(byte: number, isData: boolean): void {
    this.revision++;
    if (isData) {
      this.ram[this.bank * LCD_WIDTH + this.x] = byte;
      if (this.vertical) {
        this.bank = (this.bank + 1) % LCD_BANKS;
        if (this.bank === 0) this.x = (this.x + 1) % LCD_WIDTH;
      } else {
        this.x = (this.x + 1) % LCD_WIDTH;
        if (this.x === 0) this.bank = (this.bank + 1) % LCD_BANKS;
      }
      return;
    }
    if ((byte & 0xf8) === 0x20) {
      this.down = (byte & 4) !== 0;
      this.vertical = (byte & 2) !== 0;
      this.extended = (byte & 1) !== 0;
    } else if (this.extended) {
      if ((byte & 0x80) !== 0) this.contrast = byte & 0x7f;
    } else if ((byte & 0x80) !== 0) this.x = (byte & 0x7f) % LCD_WIDTH;
    else if ((byte & 0xf8) === 0x40) this.bank = (byte & 7) % LCD_BANKS;
    else if ((byte & 0xf8) === 0x08) this.mode = byte & 5;
  }

  /** Sıvı kristalin sürüldüğü gerilim (V). */
  get volts(): number {
    return this.down || this.contrast === 0 ? 0 : 3.06 + 0.06 * this.contrast;
  }

  /** Piksel başına koyuluk: düşük gerilimde görüntü silik kalır, yükseğinde boş pikseller de kararır. */
  picture(): Uint8Array {
    const dark = Math.round(255 * smoothStep(this.volts - 5.6, 0.15));
    const light = Math.round(255 * smoothStep(this.volts - 9, 0.25));
    const { mode } = this;
    for (let row = 0; row < LCD_BANKS * 8; row++) {
      for (let x = 0; x < LCD_WIDTH; x++) {
        const stored = (((this.ram[(row >> 3) * LCD_WIDTH + x] as number) >> (row & 7)) & 1) === 1;
        const on = mode === 1 || (mode === 4 && stored) || (mode === 5 && !stored);
        this.gray[row * LCD_WIDTH + x] = on ? dark : light;
      }
    }
    return this.gray;
  }
}

const nokia5110 = chip<Light>({
  id: 'lcd-pcd8544',
  aliases: ['nokia-5110-lcd', 'pcd8544'],
  tr: 'Nokia 5110 grafik LCD modülü 84×48 (PCD8544)',
  en: 'Nokia 5110 graphic LCD module 84×48 (PCD8544)',
  category: 'display',
  pins: 'res=rst:i+ cs=ce:i dc:i mosi=din:i sck=clk:i vcc:p bl:a gnd:g',
  supply: [2.7, 3.3, 0.25e-3],
  limits: [
    'Karşıtlık, V_LCD = 3,06 V + 0,06 V · V_OP bağıntısıyla hesaplanır; sıcaklık katsayısı ve eğim oranı (bias) etkisizdir.',
    'Arka ışık ucu LED anodu sayılır (3,3 V verilince yanar); bazı kartlarda uç ters çalışır.',
  ],
  check: 'Yatay ve dikey adresleme, karşıtlık, ters görüntü ve kapalı kip denendi.',
  tests: TESTS,
  build: (p) => backlight(p, { kind: 'anode', pin: 'bl', amps: 20e-3, drop: 2.7, ohms: 27 }),
  program(io, light) {
    const controller = new Pcd8544();
    const screen = new Screen(LCD_WIDTH, LCD_BANKS * 8, 'gray');
    const held = (): boolean => io.low('res');
    const accept = (byte: number, isData: boolean): void => {
      if (!held()) controller.send(byte, isData);
    };
    let shown = -1;
    serveSpi(io, { sck: 'sck', mosi: 'mosi', cs: 'cs' }, bytewise({ receive: (byte) => accept(byte, io.high('dc')) }), {
      dc: 'dc',
      send: (bytes, dc) => bytes.forEach((byte) => accept(byte, dc)),
    });
    return {
      reset: () => controller.reset(),
      step() {
        if (held()) controller.reset();
      },
      visual(): ComponentVisualState {
        const changed = shown !== controller.revision;
        shown = controller.revision;
        const look = { color: '#1d2b1f', background: '#a9c29c', brightness: 0.55 + 0.45 * light.level };
        return { screen: screen.image(changed, () => controller.picture(), look) };
      },
      describe: () => ({ displayOn: !controller.down, contrast: controller.contrast, backlight: Math.round(light.level * 100) }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Karakter LCD sırt kartı                                               */
/* ------------------------------------------------------------------ */

const BACKPACK_ADDRESSES = [0x20, 0x38].flatMap((base) => Array.from({ length: 8 }, (_, index) => `0x${(base + index).toString(16).toUpperCase()}`));
/** Genişletici bacağı → LCD bacağı; arka ışık transistörü P3'tedir. */
const BACKPACK_PINS = ['rs', 'rw', 'e', 'lit', 'd4', 'd5', 'd6', 'd7'];

interface Backpack {
  lit: boolean;
}

const lcdBackpack = chip<Backpack>({
  id: 'lcd-i2c-backpack',
  aliases: ['pcf8574-lcd-backpack'],
  tr: 'I²C karakter LCD sırt kartı (PCF8574)',
  en: 'I²C character LCD backpack (PCF8574)',
  category: 'digital-ic',
  pins: 'gnd:g vcc:p sda:c scl:i vss:a vdd:a v0:a rs:c+ rw:c+ e:c+ d0:a d1:a d2:a d3:a d4:c+ d5:c+ d6:c+ d7:c+ a:a k:a',
  supply: [2.5, 5, 2e-3],
  logic: { ohms: 40, pull: 50e3 },
  params: [
    enumParam('i2cAddress', BACKPACK_ADDRESSES, '0x27', 'Karttaki köprülerin seçtiği 7 bit adres (PCF8574T 0x20…0x27, PCF8574AT 0x38…0x3F).'),
    live(numberParam('contrast', '%', 'Karşıtlık trimpotunun konumu (LCD V0 ucu = konum · besleme).', { default: 12, min: 0, max: 100 })),
    { ...BUS_PULL, default: 4700 },
  ],
  limits: ['Yarı çift yönlü çıkışların yükselen kenardaki kısa süreli güçlü çekmesi modellenmez.', 'D0–D3 kartta bağlı değildir; LCD 4 bit kipinde sürülür.'],
  check: 'LCD2004 ile metin yazma, meşgul bayrağı okuma, arka ışık ve karşıtlık denendi.',
  tests: TESTS,
  build(p) {
    const shared: Backpack = { lit: false };
    busPulls(p, 'vcc');
    if (p.connected('vss')) p.r('vss_link', 'vss', 'gnd', 0.01);
    if (p.connected('vdd')) p.r('vdd_link', 'vdd', 'vcc', 0.01);
    if (p.connected('a')) p.r('anode_link', 'a', 'vcc', 0.01);
    if (p.connected('v0')) {
      const position = (): number => clamp(p.num('contrast') / 100, 0.001, 0.999);
      p.variable('trimmer_top', 'vcc', 'v0', () => 10e3 * (1 - position()));
      p.variable('trimmer_bottom', 'v0', 'gnd', () => 10e3 * position());
    }
    if (p.connected('k')) {
      p.f('backlight', 'low-side-switch', ['k', 'gnd'], (cathode, gnd) => {
        const ramp = new Ramp(2e-6);
        return {
          currents: (f) => f.switch(cathode, gnd, f.level(ramp), 4, 1e7),
          update: (_volts, time, immediate) => ramp.go(shared.lit ? 1 : 0, time, immediate),
          ramps: [ramp],
        };
      });
    }
    return shared;
  },
  program(io, shared) {
    let outputs = 0xff;
    const apply = (byte: number): void => {
      outputs = byte;
      BACKPACK_PINS.forEach((pin, bit) => {
        if (pin !== 'lit') io.set(pin, ((byte >> bit) & 1) === 1);
      });
      const lit = (byte & 8) !== 0;
      if (lit === shared.lit) return;
      shared.lit = lit;
      io.wakeAt(io.timePs + 1000);
    };
    serveI2c(io, {
      matches: (address) => address === Number(io.text('i2cAddress')),
      write(byte) {
        apply(byte);
      },
      read: () => BACKPACK_PINS.reduce((value, pin, bit) => ((pin === 'lit' ? shared.lit : !io.low(pin)) ? value | (1 << bit) : value), 0),
    });
    return { reset: () => apply(0xff), describe: () => ({ outputs, backlightOn: shared.lit }) };
  },
});

export const GRAPHIC_DISPLAY_MODELS: ComponentSimulationModel[] = [
  oledI2c('oled-ssd1306', ['oled', 'oled-128x64'], 'OLED ekran modülü 128×64 (SSD1306, I²C)', 'OLED display module 128×64 (SSD1306, I²C)', {
    controller: 'ssd1306', height: 64, fullCurrent: 25e-3,
  }),
  oledI2c('oled-ssd1306-128x32', ['oled-128x32', 'oled-0_91-i2c'], 'OLED ekran modülü 128×32 (SSD1306, I²C)', 'OLED display module 128×32 (SSD1306, I²C)', {
    controller: 'ssd1306', height: 32, fullCurrent: 15e-3,
  }),
  oledI2c('oled-sh1106', ['oled-1_3-i2c'], 'OLED ekran modülü 128×64 (SH1106, I²C)', 'OLED display module 128×64 (SH1106, I²C)', {
    controller: 'sh1106', height: 64, fullCurrent: 40e-3,
  }),
  oledSpi,
  ...TFT_MODELS,
  nokia5110,
  lcdBackpack,
];
