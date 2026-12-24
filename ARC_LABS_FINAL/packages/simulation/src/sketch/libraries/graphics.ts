/**
 * Görüntü kitaplıkları: Adafruit_GFX, SSD1306, SH110X, ST7735/ST7789, ILI9341/ILI9488, PCD8544,
 * XPT2046 dokunmatik, Adafruit_NeoPixel ve FastLED.
 *
 * Çizim işlevleri (çizgi, daire, yazı) JavaScript'te, özgün kitaplıkla aynı pikselleri verecek biçimde
 * yazılmıştır; ekrana giden komut ve veri baytları gerçektir ve ekran denetleyicisinin modeli tarafından
 * yorumlanır. SPI ekranlara veri doğrudan iletilir: süre hesaba katılır, SCK/MOSI dalgası çizilmez.
 */

import { drawPixels } from '../../digital/waveforms.ts';
import { boardOf, OUTPUT } from '../board.ts';
import type { BoardPin, Packet, SketchBoard } from '../board.ts';
import { after, Pending, SketchFault } from '../runtime.ts';
import type { SketchLibrary, Values } from '../runtime.ts';
import type { Machine } from '../vm.ts';
import type { SpiBus, WireBus } from '../wires.ts';

/* ------------------------------------------------------------------ */
/* Yazı tipi                                                            */
/* ------------------------------------------------------------------ */

/** 5×7 harfler, ASCII 32…126: harf başına beş sütun, en düşük bit üst satır. */
const GLYPHS = [
  '0000000000', '00005F0000', '0007000700', '147F147F14', '242A7F2A12', '2313086462', '3649562050', '0008070300',
  '001C224100', '0041221C00', '2A1C7F1C2A', '08083E0808', '0080703000', '0808080808', '0000606000', '2010080402',
  '3E5149453E', '00427F4000', '7249494946', '2141494D33', '1814127F10', '2745454539', '3C4A494931', '4121110907',
  '3649494936', '464949291E', '0000140000', '0040340000', '0008142241', '1414141414', '0041221408', '0201590906',
  '3E415D594E', '7C1211127C', '7F49494936', '3E41414122', '7F4141413E', '7F49494941', '7F09090901', '3E41415173',
  '7F0808087F', '00417F4100', '2040413F01', '7F08142241', '7F40404040', '7F021C027F', '7F0408107F', '3E4141413E',
  '7F09090906', '3E4151215E', '7F09192946', '2649494932', '03017F0103', '3F4040403F', '1F2040201F', '3F4038403F',
  '6314081463', '0304780403', '6159494D43', '007F414141', '0204081020', '004141417F', '0402010204', '4040404040',
  '0003070800', '2054547840', '7F28444438', '3844444428', '384444287F', '3854545418', '00087E0902', '18A4A49C78',
  '7F08040478', '00447D4000', '2040403D00', '7F10284400', '00417F4000', '7C04780478', '7C08040478', '3844444438',
  'FC18242418', '18242418FC', '7C08040408', '4854545424', '04043F4424', '3C4040207C', '1C2040201C', '3C4030403C',
  '4428102844', '4C9090907C', '4464544C44', '0008364100', '0000770000', '0041360800', '0201020402',
].map((text) => [0, 2, 4, 6, 8].map((at) => Number.parseInt(text.slice(at, at + 2), 16)));
const DEGREE = [0x06, 0x09, 0x09, 0x06, 0x00];
/** Yazı tipinde olmayan karakter boş kutu olarak görünür. */
const BOX = [0x7f, 0x41, 0x41, 0x41, 0x7f];
export const glyph = (code: number): readonly number[] =>
  GLYPHS[code - 32] ?? (code === 247 || code === 248 ? DEGREE : code < 32 && code !== 0 ? BOX : code === 0 ? [0, 0, 0, 0, 0] : BOX);

/* ------------------------------------------------------------------ */
/* Çizim yüzeyi                                                         */
/* ------------------------------------------------------------------ */

/** Dikdörtgen ve tek tek renklerden oluşan her şey bu iki işleme iner. */
abstract class Canvas {
  readonly nativeWidth: number;
  readonly nativeHeight: number;
  width: number;
  height: number;
  rotation = 0;
  cursorX = 0;
  cursorY = 0;
  sizeX = 1;
  sizeY = 1;
  color = 0xffff;
  background = 0xffff;
  wrap = true;
  /** Son işlemde yazılan hücre sayısı (işlemci süresi için). */
  work = 0;

  constructor(width: number, height: number) {
    this.nativeWidth = width;
    this.nativeHeight = height;
    this.width = width;
    this.height = height;
  }

  protected abstract paint(x: number, y: number, width: number, height: number, color: number): void;
  protected abstract stamp(x: number, y: number, width: number, height: number, colors: ArrayLike<number>): void;

  turn(rotation: number): void {
    this.rotation = rotation & 3;
    const sideways = (this.rotation & 1) === 1;
    this.width = sideways ? this.nativeHeight : this.nativeWidth;
    this.height = sideways ? this.nativeWidth : this.nativeHeight;
  }

  rect(x: number, y: number, width: number, height: number, color: number): void {
    // Özgün kitaplıkta olduğu gibi eksi genişlik ters yöne uzanır.
    if (width < 0) [x, width] = [x + width + 1, -width];
    if (height < 0) [y, height] = [y + height + 1, -height];
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(this.width, x + width);
    const bottom = Math.min(this.height, y + height);
    if (right <= left || bottom <= top) return;
    this.work += 1 + ((right - left) * (bottom - top)) / 8;
    this.paint(left, top, right - left, bottom - top, color);
  }

  pixel(x: number, y: number, color: number): void {
    this.rect(x, y, 1, 1, color);
  }

  line(x0: number, y0: number, x1: number, y1: number, color: number): void {
    if (x0 === x1) return this.rect(x0, Math.min(y0, y1), 1, Math.abs(y1 - y0) + 1, color);
    if (y0 === y1) return this.rect(Math.min(x0, x1), y0, Math.abs(x1 - x0) + 1, 1, color);
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    if (steep) [x0, y0, x1, y1] = [y0, x0, y1, x1];
    if (x0 > x1) [x0, x1, y0, y1] = [x1, x0, y1, y0];
    const dx = x1 - x0;
    const dy = Math.abs(y1 - y0);
    const step = y0 < y1 ? 1 : -1;
    let error = dx >> 1;
    for (; x0 <= x1; x0++) {
      if (steep) this.pixel(y0, x0, color);
      else this.pixel(x0, y0, color);
      error -= dy;
      if (error < 0) {
        y0 += step;
        error += dx;
      }
    }
  }

  frame(x: number, y: number, width: number, height: number, color: number): void {
    this.rect(x, y, width, 1, color);
    this.rect(x, y + height - 1, width, 1, color);
    this.rect(x, y, 1, height, color);
    this.rect(x + width - 1, y, 1, height, color);
  }

  /** Orta nokta yöntemiyle daire yayları; `corners` hangi çeyreklerin çizileceğidir. */
  arc(x0: number, y0: number, radius: number, corners: number, color: number): void {
    let f = 1 - radius;
    let dx = 1;
    let dy = -2 * radius;
    let x = 0;
    let y = radius;
    while (x < y) {
      if (f >= 0) {
        y--;
        dy += 2;
        f += dy;
      }
      x++;
      dx += 2;
      f += dx;
      if (corners & 4) {
        this.pixel(x0 + x, y0 + y, color);
        this.pixel(x0 + y, y0 + x, color);
      }
      if (corners & 2) {
        this.pixel(x0 + x, y0 - y, color);
        this.pixel(x0 + y, y0 - x, color);
      }
      if (corners & 8) {
        this.pixel(x0 - y, y0 + x, color);
        this.pixel(x0 - x, y0 + y, color);
      }
      if (corners & 1) {
        this.pixel(x0 - y, y0 - x, color);
        this.pixel(x0 - x, y0 - y, color);
      }
    }
  }

  circle(x: number, y: number, radius: number, color: number): void {
    this.pixel(x, y + radius, color);
    this.pixel(x, y - radius, color);
    this.pixel(x + radius, y, color);
    this.pixel(x - radius, y, color);
    this.arc(x, y, radius, 15, color);
  }

  /** Dolu yarım daireler: 1 sağ, 2 sol; `stretch` ortadaki düz kısmın boyudur. */
  bulge(x0: number, y0: number, radius: number, sides: number, stretch: number, color: number): void {
    let f = 1 - radius;
    let dx = 1;
    let dy = -2 * radius;
    let x = 0;
    let y = radius;
    let px = x;
    let py = y;
    const extra = stretch + 1;
    while (x < y) {
      if (f >= 0) {
        y--;
        dy += 2;
        f += dy;
      }
      x++;
      dx += 2;
      f += dx;
      if (x < y + 1) {
        if (sides & 1) this.rect(x0 + x, y0 - y, 1, 2 * y + extra, color);
        if (sides & 2) this.rect(x0 - x, y0 - y, 1, 2 * y + extra, color);
      }
      if (y !== py) {
        if (sides & 1) this.rect(x0 + py, y0 - px, 1, 2 * px + extra, color);
        if (sides & 2) this.rect(x0 - py, y0 - px, 1, 2 * px + extra, color);
        py = y;
      }
      px = x;
    }
  }

  disc(x: number, y: number, radius: number, color: number): void {
    this.rect(x, y - radius, 1, 2 * radius + 1, color);
    this.bulge(x, y, radius, 3, 0, color);
  }

  round(x: number, y: number, width: number, height: number, radius: number, color: number, fill: boolean): void {
    const r = Math.min(radius, Math.floor(Math.min(width, height) / 2));
    if (fill) {
      this.rect(x + r, y, width - 2 * r, height, color);
      this.bulge(x + width - r - 1, y + r, r, 1, height - 2 * r - 1, color);
      this.bulge(x + r, y + r, r, 2, height - 2 * r - 1, color);
      return;
    }
    this.rect(x + r, y, width - 2 * r, 1, color);
    this.rect(x + r, y + height - 1, width - 2 * r, 1, color);
    this.rect(x, y + r, 1, height - 2 * r, color);
    this.rect(x + width - 1, y + r, 1, height - 2 * r, color);
    this.arc(x + r, y + r, r, 1, color);
    this.arc(x + width - r - 1, y + r, r, 2, color);
    this.arc(x + width - r - 1, y + height - r - 1, r, 4, color);
    this.arc(x + r, y + height - r - 1, r, 8, color);
  }

  triangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, color: number, fill: boolean): void {
    if (!fill) {
      this.line(x0, y0, x1, y1, color);
      this.line(x1, y1, x2, y2, color);
      this.line(x2, y2, x0, y0, color);
      return;
    }
    if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    if (y1 > y2) [x1, y1, x2, y2] = [x2, y2, x1, y1];
    if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    if (y0 === y2) {
      const left = Math.min(x0, x1, x2);
      this.rect(left, y0, Math.max(x0, x1, x2) - left + 1, 1, color);
      return;
    }
    const last = y1 === y2 ? y1 : y1 - 1;
    let sa = 0;
    let sb = 0;
    let y = y0;
    for (; y <= last; y++) {
      const a = x0 + Math.trunc(sa / (y1 - y0));
      const b = x0 + Math.trunc(sb / (y2 - y0));
      sa += x1 - x0;
      sb += x2 - x0;
      this.rect(Math.min(a, b), y, Math.abs(b - a) + 1, 1, color);
    }
    sa = (x2 - x1) * (y - y1);
    sb = (x2 - x0) * (y - y0);
    for (; y <= y2; y++) {
      const a = x1 + Math.trunc(sa / (y2 - y1));
      const b = x0 + Math.trunc(sb / (y2 - y0));
      sa += x2 - x1;
      sb += x2 - x0;
      this.rect(Math.min(a, b), y, Math.abs(b - a) + 1, 1, color);
    }
  }

  /** `background` null ise sıfır bitler saydamdır. */
  bitmap(x: number, y: number, width: number, height: number, bits: ArrayLike<number>, color: number, background: number | null, lsbFirst: boolean): void {
    const stride = Math.ceil(width / 8);
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; ) {
        const at = (index: number) => ((bits[row * stride + (index >> 3)] as number) >> (lsbFirst ? index & 7 : 7 - (index & 7))) & 1;
        const level = at(column);
        let end = column + 1;
        while (end < width && at(end) === level) end++;
        if (level === 1) this.rect(x + column, y + row, end - column, 1, color);
        else if (background !== null) this.rect(x + column, y + row, end - column, 1, background);
        column = end;
      }
    }
  }

  picture(x: number, y: number, width: number, height: number, colors: ArrayLike<number>): void {
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(this.width, x + width);
    const bottom = Math.min(this.height, y + height);
    if (right <= left || bottom <= top) return;
    const cut = new Uint16Array((right - left) * (bottom - top));
    for (let row = top; row < bottom; row++) {
      for (let column = left; column < right; column++) cut[(row - top) * (right - left) + column - left] = colors[(row - y) * width + column - x] as number;
    }
    this.work += cut.length;
    this.stamp(left, top, right - left, bottom - top, cut);
  }

  letter(x: number, y: number, code: number, color: number, background: number, sizeX: number, sizeY: number): void {
    if (x >= this.width || y >= this.height || x + 6 * sizeX <= 0 || y + 8 * sizeY <= 0) return;
    const columns = glyph(code);
    for (let column = 0; column < 6; column++) {
      const bits = columns[column] ?? 0;
      for (let row = 0; row < 8; ) {
        const level = (bits >> row) & 1;
        let end = row + 1;
        while (end < 8 && ((bits >> end) & 1) === level) end++;
        if (level === 1) this.rect(x + column * sizeX, y + row * sizeY, sizeX, (end - row) * sizeY, color);
        else if (background !== color) this.rect(x + column * sizeX, y + row * sizeY, sizeX, (end - row) * sizeY, background);
        row = end;
      }
    }
  }

  write(text: string): void {
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index) & 0xff;
      if (code === 13) continue;
      if (code === 10 || (this.wrap && this.cursorX + 6 * this.sizeX > this.width)) {
        this.cursorX = 0;
        this.cursorY += 8 * this.sizeY;
        if (code === 10) continue;
      }
      this.letter(this.cursorX, this.cursorY, code, this.color, this.background, this.sizeX, this.sizeY);
      this.cursorX += 6 * this.sizeX;
    }
  }

  /** Yazının kaplayacağı alan: [x, y, genişlik, yükseklik]. */
  bounds(text: string, x: number, y: number): [number, number, number, number] {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    let [atX, atY] = [x, y];
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      if (code === 13) continue;
      if (code === 10 || (this.wrap && atX + 6 * this.sizeX > this.width)) {
        atX = 0;
        atY += 8 * this.sizeY;
        if (code === 10) continue;
      }
      left = Math.min(left, atX);
      top = Math.min(top, atY);
      right = Math.max(right, atX + 6 * this.sizeX - 1);
      bottom = Math.max(bottom, atY + 8 * this.sizeY - 1);
      atX += 6 * this.sizeX;
    }
    return right < left ? [x, y, 0, 0] : [left, top, right - left + 1, bottom - top + 1];
  }

  /** Kart işlemcisinin bu çizim için harcadığı süre (µs). */
  spent(avr: boolean): number {
    const cells = this.work;
    this.work = 0;
    return cells * (avr ? 2 : 0.05);
  }

  /** Çizim ekrana hemen gidiyorsa gönderimi yapar; tamponlu yüzeylerde bir şey yapmaz. */
  flush(_board: SketchBoard): unknown {
    return 0;
  }
}

/** Belleğe çizilen yüzey: OLED tamponu, GFXcanvas1 ve GFXcanvas16. */
class Raster extends Canvas {
  readonly cells: Uint16Array;
  readonly mono: boolean;

  constructor(width: number, height: number, mono: boolean) {
    super(width, height);
    this.cells = new Uint16Array(width * height);
    this.mono = mono;
  }

  private place(x: number, y: number): number {
    const { nativeWidth: w, nativeHeight: h } = this;
    if (this.rotation === 0) return y * w + x;
    if (this.rotation === 1) return x * w + (w - 1 - y);
    if (this.rotation === 2) return (h - 1 - y) * w + (w - 1 - x);
    return (h - 1 - x) * w + y;
  }

  /** Tek renkli ekranda 0 siler, 1 yakar, 2 tersine çevirir. */
  private put(cell: number, color: number): void {
    if (!this.mono) this.cells[cell] = color;
    else if (color === 2) this.cells[cell] = 1 - (this.cells[cell] as number);
    else this.cells[cell] = color & 1;
  }

  protected paint(x: number, y: number, width: number, height: number, color: number): void {
    for (let row = y; row < y + height; row++) {
      for (let column = x; column < x + width; column++) this.put(this.place(column, row), color);
    }
  }

  protected stamp(x: number, y: number, width: number, height: number, colors: ArrayLike<number>): void {
    for (let index = 0; index < width * height; index++) this.put(this.place(x + (index % width), y + Math.floor(index / width)), colors[index] as number);
  }

  at(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.cells[this.place(x, y)] as number;
  }

  /** Denetleyici belleğinin düzeni: her bayt bir sütunun sekiz satırı, en düşük bit üstte. */
  pages(): Uint8Array {
    const { nativeWidth: w, nativeHeight: h, cells } = this;
    const bytes = new Uint8Array(w * Math.ceil(h / 8));
    for (let index = 0; index < cells.length; index++) {
      if (cells[index] !== 0) bytes[(Math.floor(index / w) >> 3) * w + (index % w)] = (bytes[(Math.floor(index / w) >> 3) * w + (index % w)] as number) | (1 << (Math.floor(index / w) & 7));
    }
    return bytes;
  }
}

/* ------------------------------------------------------------------ */
/* Ekrana giden hat                                                     */
/* ------------------------------------------------------------------ */

const command = (...bytes: number[]): Packet => ({ bytes: Uint8Array.from(bytes), data: false });
const payload = (bytes: Uint8Array): Packet => ({ bytes, data: true });

/** `count` adımı sırayla yapar; bekleyen adım bitince sürer. */
function inOrder(count: number, step: (index: number) => unknown, from = 0): unknown {
  for (let index = from; index < count; index++) {
    const value = step(index);
    if (value instanceof Pending) return after(value, () => inOrder(count, step, index + 1));
  }
  return 0;
}

interface Port {
  send(board: SketchBoard, packets: readonly Packet[]): unknown;
}

/** I²C ekran: her iletide önce denetim baytı (0x00 komut, 0x40 veri), ardından en çok 31 bayt. */
class WirePort implements Port {
  readonly bus: WireBus;
  readonly address: number;

  constructor(bus: WireBus, address: number) {
    this.bus = bus;
    this.address = address;
  }

  send(_board: SketchBoard, packets: readonly Packet[]): unknown {
    const messages: string[] = [];
    for (const { bytes, data } of packets) {
      for (let at = 0; at < bytes.length; at += 31) messages.push(String.fromCharCode(data ? 0x40 : 0x00, ...bytes.subarray(at, at + 31)));
    }
    return inOrder(messages.length, (index) => this.bus.write(this.address, messages[index] as string, true));
  }
}

class SpiPort implements Port {
  private readonly bus: SpiBus | null;
  private readonly wires: { readonly sck: BoardPin; readonly mosi: BoardPin } | null;
  private readonly cs: BoardPin | null;
  private readonly dc: BoardPin | null;
  hz: number;

  constructor(options: { bus: SpiBus | null; wires: { sck: BoardPin; mosi: BoardPin } | null; cs: BoardPin | null; dc: BoardPin | null; hz: number }) {
    this.bus = options.bus;
    this.wires = options.wires;
    this.cs = options.cs;
    this.dc = options.dc;
    this.hz = options.hz;
  }

  send(board: SketchBoard, packets: readonly Packet[]): unknown {
    const { family } = board;
    const wires = this.wires ?? this.bus?.lines() ?? null;
    if (wires === null) throw new SketchFault('Bu kartın öntanımlı SPI bacağı yok; ekranı SCK ve MOSI bacaklarını vererek tanımlayın.');
    // Bacakları tek tek oynatan yazılımsal SPI, donanım birimine göre çok daha yavaştır.
    const bitPs = this.wires === null ? 1e12 / Math.min(this.hz, family.clock / 2) : family.avr ? 1_000_000 : 100_000;
    return after(board.sendPackets(wires.sck, wires.mosi, this.cs, this.dc, packets, bitPs), (delivered) => {
      // Ekran bağlı ya da beslenmiş değilse kart bunu bilmez; yalnızca gönderim süresi geçer.
      if (delivered === false) board.vm.time += packets.reduce((bits, packet) => bits + 8 * packet.bytes.length, 0) * bitPs;
      return 0;
    });
  }
}

/** Renkli ekran: çizilen her dikdörtgen kendi penceresiyle denetleyiciye yazılır. */
interface PanelKind {
  readonly bytesPerPixel: 2 | 3;
  /** Yön başına MADCTL değeri. */
  readonly scan: readonly number[];
  /** Yön başına camın bellek içindeki yeri [sütun, satır]. */
  readonly offsets: readonly (readonly [number, number])[];
}

class Panel extends Canvas {
  readonly port: Port;
  kind: PanelKind;
  private packets: Packet[] = [];

  constructor(width: number, height: number, port: Port, kind: PanelKind) {
    super(width, height);
    this.port = port;
    this.kind = kind;
  }

  private open(x: number, y: number, width: number, height: number): void {
    const [column, row] = this.kind.offsets[this.rotation] as readonly [number, number];
    const range = (from: number, size: number) => payload(Uint8Array.of(from >> 8, from & 0xff, (from + size - 1) >> 8, (from + size - 1) & 0xff));
    this.packets.push(command(0x2a), range(x + column, width), command(0x2b), range(y + row, height), command(0x2c));
  }

  /** RGB565 rengi, ekranın piksel biçiminde yazar. */
  private encode(bytes: Uint8Array, pixel: number, color: number): void {
    if (this.kind.bytesPerPixel === 2) {
      bytes[2 * pixel] = color >> 8;
      bytes[2 * pixel + 1] = color & 0xff;
      return;
    }
    bytes[3 * pixel] = (color >> 8) & 0xf8;
    bytes[3 * pixel + 1] = (color >> 3) & 0xfc;
    bytes[3 * pixel + 2] = (color << 3) & 0xf8;
  }

  protected override paint(x: number, y: number, width: number, height: number, color: number): void {
    this.open(x, y, width, height);
    const bytes = new Uint8Array(width * height * this.kind.bytesPerPixel);
    this.encode(bytes, 0, color);
    // Dolu alan: ilk piksel katlanarak kopyalanır.
    for (let filled = this.kind.bytesPerPixel; filled < bytes.length; filled *= 2) bytes.copyWithin(filled, 0, filled);
    this.packets.push(payload(bytes));
  }

  protected override stamp(x: number, y: number, width: number, height: number, colors: ArrayLike<number>): void {
    this.open(x, y, width, height);
    const bytes = new Uint8Array(width * height * this.kind.bytesPerPixel);
    for (let pixel = 0; pixel < width * height; pixel++) this.encode(bytes, pixel, colors[pixel] as number);
    this.packets.push(payload(bytes));
  }

  override turn(rotation: number): void {
    super.turn(rotation);
    this.packets.push(command(0x36), payload(Uint8Array.of(this.kind.scan[this.rotation] as number)));
  }

  order(...packets: Packet[]): void {
    this.packets.push(...packets);
  }

  override spent(avr: boolean): number {
    // Pikselleri göndermek süreyi belirler; hesap yalnızca pencere kurma payıdır.
    this.work = 0;
    return (this.packets.length / 6) * (avr ? 4 : 0.2);
  }

  override flush(board: SketchBoard): unknown {
    const { packets } = this;
    this.packets = [];
    return packets.length === 0 ? 0 : this.port.send(board, packets);
  }
}

/** Kalıcı çizim işi: varsayıma dayalı okumalar doğrulandıktan sonra yapılır, süresi eklenir, ekrana gider. */
const draw = <T extends Canvas>(vm: Machine, values: Values, work: (canvas: T, values: Values) => unknown): unknown => {
  const board = boardOf(vm);
  const canvas = values[0] as T;
  return board.commit(() => {
    work(canvas, values);
    vm.spend(1 + canvas.spent(board.family.avr));
    return canvas.flush(board);
  });
};

const memoryOf = (vm: Machine, address: number, count: number): ArrayLike<number> => {
  const start = vm.check(address, count);
  return vm.mem.slice(start, start + count);
};

/* ------------------------------------------------------------------ */
/* Adafruit_GFX                                                         */
/* ------------------------------------------------------------------ */

const GFX: SketchLibrary = {
  headers: ['Adafruit_GFX.h', 'Adafruit_GrayOLED.h', 'gfxfont.h'],
  source: `
handle __gfxRaster(int width, int height, bool mono);
void __gfxLine(handle canvas, int x0, int y0, int x1, int y1, int color);
void __gfxRect(handle canvas, int x, int y, int width, int height, int color, bool fill);
void __gfxCircle(handle canvas, int x, int y, int radius, int color, bool fill);
void __gfxRound(handle canvas, int x, int y, int width, int height, int radius, int color, bool fill);
void __gfxTriangle(handle canvas, int x0, int y0, int x1, int y1, int x2, int y2, int color, bool fill);
void __gfxBitmap(handle canvas, int x, int y, const uint8_t* bits, int width, int height, int color, int background, int mode);
void __gfxPicture(handle canvas, int x, int y, const uint16_t* colors, int width, int height);
void __gfxText(handle canvas, const String& text);
void __gfxLetter(handle canvas, int x, int y, int code, int color, int background, int sizeX, int sizeY);
void __gfxSet(handle canvas, int what, int a, int b);
int __gfxGet(handle canvas, int what);
int __gfxBound(handle canvas, const String& text, int x, int y, int what);
int __gfxAt(handle canvas, int x, int y);
void __gfxCopy(handle canvas, uint8_t* bytes, uint16_t* words);

class Adafruit_GFX : public Print {
public:
  handle __canvas;
  size_t write(uint8_t code) {
    String text;
    text += (char)code;
    __gfxText(__canvas, text);
    return 1;
  }
  size_t __put(const String& text) { __gfxText(__canvas, text); return text.length(); }
  void drawPixel(int x, int y, int color) { __gfxRect(__canvas, x, y, 1, 1, color, true); }
  void drawLine(int x0, int y0, int x1, int y1, int color) { __gfxLine(__canvas, x0, y0, x1, y1, color); }
  void drawFastHLine(int x, int y, int width, int color) { __gfxRect(__canvas, x, y, width, 1, color, true); }
  void drawFastVLine(int x, int y, int height, int color) { __gfxRect(__canvas, x, y, 1, height, color, true); }
  void drawRect(int x, int y, int width, int height, int color) { __gfxRect(__canvas, x, y, width, height, color, false); }
  void fillRect(int x, int y, int width, int height, int color) { __gfxRect(__canvas, x, y, width, height, color, true); }
  void fillScreen(int color) { __gfxRect(__canvas, 0, 0, width(), height(), color, true); }
  void drawCircle(int x, int y, int radius, int color) { __gfxCircle(__canvas, x, y, radius, color, false); }
  void fillCircle(int x, int y, int radius, int color) { __gfxCircle(__canvas, x, y, radius, color, true); }
  void drawRoundRect(int x, int y, int width, int height, int radius, int color) { __gfxRound(__canvas, x, y, width, height, radius, color, false); }
  void fillRoundRect(int x, int y, int width, int height, int radius, int color) { __gfxRound(__canvas, x, y, width, height, radius, color, true); }
  void drawTriangle(int x0, int y0, int x1, int y1, int x2, int y2, int color) { __gfxTriangle(__canvas, x0, y0, x1, y1, x2, y2, color, false); }
  void fillTriangle(int x0, int y0, int x1, int y1, int x2, int y2, int color) { __gfxTriangle(__canvas, x0, y0, x1, y1, x2, y2, color, true); }
  void drawBitmap(int x, int y, const uint8_t* bits, int width, int height, int color) { __gfxBitmap(__canvas, x, y, bits, width, height, color, 0, 0); }
  void drawBitmap(int x, int y, const uint8_t* bits, int width, int height, int color, int background) { __gfxBitmap(__canvas, x, y, bits, width, height, color, background, 1); }
  void drawXBitmap(int x, int y, const uint8_t* bits, int width, int height, int color) { __gfxBitmap(__canvas, x, y, bits, width, height, color, 0, 2); }
  void drawRGBBitmap(int x, int y, const uint16_t* colors, int width, int height) { __gfxPicture(__canvas, x, y, colors, width, height); }
  void drawChar(int x, int y, unsigned char code, int color, int background, int size) { __gfxLetter(__canvas, x, y, code, color, background, size, size); }
  void drawChar(int x, int y, unsigned char code, int color, int background, int sizeX, int sizeY) { __gfxLetter(__canvas, x, y, code, color, background, sizeX, sizeY); }
  void setCursor(int x, int y) { __gfxSet(__canvas, 0, x, y); }
  void setTextSize(int size) { __gfxSet(__canvas, 1, size, size); }
  void setTextSize(int sizeX, int sizeY) { __gfxSet(__canvas, 1, sizeX, sizeY); }
  void setTextColor(int color) { __gfxSet(__canvas, 2, color, color); }
  void setTextColor(int color, int background) { __gfxSet(__canvas, 2, color, background); }
  void setTextWrap(bool on) { __gfxSet(__canvas, 3, on, 0); }
  void setRotation(int rotation) { __gfxSet(__canvas, 4, rotation, 0); }
  void cp437(bool on = true) {}
  void setFont() {}
  int width() { return __gfxGet(__canvas, 0); }
  int height() { return __gfxGet(__canvas, 1); }
  int getRotation() { return __gfxGet(__canvas, 2); }
  int getCursorX() { return __gfxGet(__canvas, 3); }
  int getCursorY() { return __gfxGet(__canvas, 4); }
  void getTextBounds(const String& text, int x, int y, int16_t* x1, int16_t* y1, uint16_t* w, uint16_t* h) {
    *x1 = __gfxBound(__canvas, text, x, y, 0);
    *y1 = __gfxBound(__canvas, text, x, y, 1);
    *w = __gfxBound(__canvas, text, x, y, 2);
    *h = __gfxBound(__canvas, text, x, y, 3);
  }
  void getTextBounds(const char* text, int x, int y, int16_t* x1, int16_t* y1, uint16_t* w, uint16_t* h) { getTextBounds(String(text), x, y, x1, y1, w, h); }
  void startWrite() {}
  void endWrite() {}
  void writePixel(int x, int y, int color) { drawPixel(x, y, color); }
  void writeFillRect(int x, int y, int width, int height, int color) { fillRect(x, y, width, height, color); }
  void writeFastHLine(int x, int y, int width, int color) { drawFastHLine(x, y, width, color); }
  void writeFastVLine(int x, int y, int height, int color) { drawFastVLine(x, y, height, color); }
};

class GFXcanvas1 : public Adafruit_GFX {
public:
  uint8_t* __buffer;
  GFXcanvas1(int width, int height) { __canvas = __gfxRaster(width, height, true); __buffer = (uint8_t*)malloc((width + 7) / 8 * height); }
  ~GFXcanvas1() { free(__buffer); }
  bool getPixel(int x, int y) { return __gfxAt(__canvas, x, y) != 0; }
  uint8_t* getBuffer() { __gfxCopy(__canvas, __buffer, NULL); return __buffer; }
};

class GFXcanvas16 : public Adafruit_GFX {
public:
  uint16_t* __buffer;
  GFXcanvas16(int width, int height) { __canvas = __gfxRaster(width, height, false); __buffer = (uint16_t*)malloc(sizeof(uint16_t) * width * height); }
  ~GFXcanvas16() { free(__buffer); }
  uint16_t getPixel(int x, int y) { return __gfxAt(__canvas, x, y); }
  uint16_t* getBuffer() { __gfxCopy(__canvas, NULL, __buffer); return __buffer; }
};
`,
  natives: {
    __gfxRaster: (_vm, [width, height, mono]) => new Raster(width, height, mono !== 0),
    __gfxLine: (vm, values) => draw(vm, values, (canvas, [, x0, y0, x1, y1, color]) => canvas.line(x0, y0, x1, y1, color)),
    __gfxRect: (vm, values) => draw(vm, values, (canvas, [, x, y, width, height, color, fill]) => (fill ? canvas.rect(x, y, width, height, color) : canvas.frame(x, y, width, height, color))),
    __gfxCircle: (vm, values) => draw(vm, values, (canvas, [, x, y, radius, color, fill]) => (fill ? canvas.disc(x, y, radius, color) : canvas.circle(x, y, radius, color))),
    __gfxRound: (vm, values) => draw(vm, values, (canvas, [, x, y, width, height, radius, color, fill]) => canvas.round(x, y, width, height, radius, color, fill !== 0)),
    __gfxTriangle: (vm, values) => draw(vm, values, (canvas, [, x0, y0, x1, y1, x2, y2, color, fill]) => canvas.triangle(x0, y0, x1, y1, x2, y2, color, fill !== 0)),
    __gfxBitmap: (vm, values) => {
      const [, x, y, bits, width, height, color, background, mode] = values;
      const bytes = memoryOf(vm, bits, Math.ceil(width / 8) * height);
      return draw(vm, values, (canvas) => canvas.bitmap(x, y, width, height, bytes, color, mode === 1 ? background : null, mode === 2));
    },
    __gfxPicture: (vm, values) => {
      const [, x, y, colors, width, height] = values;
      const cells = memoryOf(vm, colors, width * height);
      return draw(vm, values, (canvas) => canvas.picture(x, y, width, height, cells));
    },
    __gfxText: (vm, values) => draw(vm, values, (canvas, [, text]) => canvas.write(text)),
    __gfxLetter: (vm, values) => draw(vm, values, (canvas, [, x, y, code, color, background, sizeX, sizeY]) => canvas.letter(x, y, code & 0xff, color, background, sizeX, sizeY)),
    __gfxSet: (vm, values) =>
      draw(vm, values, (canvas, [, what, a, b]) => {
        if (what === 0) [canvas.cursorX, canvas.cursorY] = [a, b];
        else if (what === 1) [canvas.sizeX, canvas.sizeY] = [Math.max(1, a), Math.max(1, b)];
        else if (what === 2) [canvas.color, canvas.background] = [a, b];
        else if (what === 3) canvas.wrap = a !== 0;
        else canvas.turn(a);
      }),
    __gfxGet: (_vm, [canvas, what]) => [canvas.width, canvas.height, canvas.rotation, canvas.cursorX, canvas.cursorY][what],
    __gfxBound: (_vm, [canvas, text, x, y, what]) => (canvas as Canvas).bounds(text, x, y)[what],
    __gfxAt: (_vm, [canvas, x, y]) => (canvas as Raster).at(x, y),
    __gfxCopy: (vm, [canvas, bytes, words]) => {
      const { cells, nativeWidth: width, nativeHeight: height } = canvas as Raster;
      const stride = Math.ceil(width / 8);
      const start = words !== 0 ? vm.check(words, cells.length) : vm.check(bytes, stride * height);
      if (words !== 0) for (let index = 0; index < cells.length; index++) vm.mem[start + index] = cells[index] as number;
      else {
        vm.mem.fill(0, start, start + stride * height);
        for (let index = 0; index < cells.length; index++) {
          const at = start + Math.floor(index / width) * stride + ((index % width) >> 3);
          if (cells[index] !== 0) vm.mem[at] = (vm.mem[at] as number) | (0x80 >> (index % width & 7));
        }
      }
      vm.spend(cells.length * 0.02);
      return 0;
    },
  },
};

/* ------------------------------------------------------------------ */
/* Ekran denetleyicileri                                                */
/* ------------------------------------------------------------------ */

const portOf = (values: Values): Port => values[0] as Port;

/** Bütün ekran kitaplıklarının ortak bağlantı kurucuları. */
const PORTS: SketchLibrary = {
  headers: ['notreda_display_port.h'],
  source: `
#include <Wire.h>
#include <SPI.h>
#include <Adafruit_GFX.h>

/** En çok sekiz baytlık komut dizisi. */
String __bytes(int count, int a, int b = 0, int c = 0, int d = 0, int e = 0, int f = 0, int g = 0, int h = 0) {
  int values[8] = { a, b, c, d, e, f, g, h };
  String text;
  for (int index = 0; index < count; index++) text += (char)values[index];
  return text;
}

handle __portWire(handle bus, int address);
handle __portSpi(handle bus, int sck, int mosi, int cs, int dc, unsigned long hz);
void __portOrder(handle port, const String& commands);
void __portPages(handle port, handle canvas, int kind);
void __portSpeed(handle port, unsigned long hz);

/** Seçme, veri/komut ve sıfırlama bacaklarını çıkış yapar, ekranı sıfırlar. */
void __portPins(int cs, int dc, int rst, int sck, int mosi) {
  // Seçme hattı boşta 1'de bekler: aktarım sırasında ekran doğrudan adreslenir, hattaki öteki yongalar etkilenmez.
  if (cs >= 0) { pinMode(cs, OUTPUT); digitalWrite(cs, HIGH); }
  if (dc >= 0) { pinMode(dc, OUTPUT); digitalWrite(dc, LOW); }
  if (sck >= 0) { pinMode(sck, OUTPUT); digitalWrite(sck, LOW); }
  if (mosi >= 0) { pinMode(mosi, OUTPUT); digitalWrite(mosi, LOW); }
}
void __portReset(int rst) {
  if (rst < 0 || rst == 255) return;
  pinMode(rst, OUTPUT);
  digitalWrite(rst, HIGH);
  delay(1);
  digitalWrite(rst, LOW);
  delay(10);
  digitalWrite(rst, HIGH);
  delay(5);
}
`,
  natives: {
    __portWire: (_vm, [bus, address]) => new WirePort(bus, address),
    __portSpi: (vm, [bus, sck, mosi, cs, dc, hz]) => {
      const board = boardOf(vm);
      const wires = sck >= 0 ? { sck: board.pin(sck), mosi: board.pin(mosi) } : null;
      return new SpiPort({ bus: wires === null ? (bus === 0 ? board.spi : bus) : null, wires, cs: board.optionalPin(cs), dc: board.optionalPin(dc), hz });
    },
    // Metindeki ilk karakter komuttur; 0xFF ile ayrılan bölümler veri olarak gider.
    __portOrder: (vm, values) => {
      const board = boardOf(vm);
      const bytes = Uint8Array.from(values[1] as string, (character) => character.charCodeAt(0));
      return board.commit(() => portOf(values).send(board, [{ bytes, data: false }]));
    },
    __portSpeed: (vm, values) => boardOf(vm).commit(() => {
      const port = portOf(values);
      if (port instanceof SpiPort && values[1] > 0) port.hz = values[1];
      return 0;
    }),
    __portPages: (vm, values) => {
      const board = boardOf(vm);
      return board.commit(() => {
        const raster = values[1] as Raster;
        const bytes = raster.pages();
        const width = raster.nativeWidth;
        const packets: Packet[] = [];
        if (values[2] === 0) packets.push(command(0x22, 0x00, 0xff, 0x21, 0x00, width - 1), payload(bytes));
        else if (values[2] === 1) {
          // SH1106: 132 sütunluk belleğin 2. sütunundan başlayarak sayfa sayfa yazılır.
          for (let page = 0; page * width < bytes.length; page++) packets.push(command(0xb0 + page, 0x02, 0x10), payload(bytes.subarray(page * width, (page + 1) * width)));
        } else packets.push(command(0x20, 0x40, 0x80), payload(bytes));
        return portOf(values).send(board, packets);
      });
    },
  },
};

const SSD1306: SketchLibrary = {
  headers: ['Adafruit_SSD1306.h'],
  source: `
#include <notreda_display_port.h>

#define SSD1306_BLACK 0
#define SSD1306_WHITE 1
#define SSD1306_INVERSE 2
#undef BLACK
#undef WHITE
#undef INVERSE
#define BLACK SSD1306_BLACK
#define WHITE SSD1306_WHITE
#define INVERSE SSD1306_INVERSE
#define SSD1306_EXTERNALVCC 0x01
#define SSD1306_SWITCHCAPVCC 0x02
#define SSD1306_SETCONTRAST 0x81
#define SSD1306_DISPLAYALLON_RESUME 0xA4
#define SSD1306_DISPLAYALLON 0xA5
#define SSD1306_NORMALDISPLAY 0xA6
#define SSD1306_INVERTDISPLAY 0xA7
#define SSD1306_DISPLAYOFF 0xAE
#define SSD1306_DISPLAYON 0xAF

class Adafruit_SSD1306 : public Adafruit_GFX {
public:
  handle __port;
  TwoWire* __wire;
  SPIClass* __spi;
  int __mosi;
  int __sck;
  int __dc;
  int __cs;
  int __rst;
  int __vcc;
  unsigned long __hz;
  unsigned long __after;
  Adafruit_SSD1306(int w, int h, TwoWire* wire = &Wire, int rst = -1, unsigned long during = 400000, unsigned long after = 100000) {
    __setup(w, h, wire, NULL, -1, -1, -1, -1, rst, during, after);
  }
  Adafruit_SSD1306(int w, int h, int mosi, int sck, int dc, int rst, int cs) { __setup(w, h, NULL, NULL, mosi, sck, dc, cs, rst, 0, 0); }
  Adafruit_SSD1306(int w, int h, SPIClass* bus, int dc, int rst, int cs, unsigned long hz = 8000000) { __setup(w, h, NULL, bus, -1, -1, dc, cs, rst, hz, 0); }
  Adafruit_SSD1306(int rst = -1) { __setup(128, 64, &Wire, NULL, -1, -1, -1, -1, rst, 400000, 100000); }
  void __setup(int w, int h, TwoWire* wire, SPIClass* bus, int mosi, int sck, int dc, int cs, int rst, unsigned long hz, unsigned long after) {
    __canvas = __gfxRaster(w, h, true);
    __wire = wire; __spi = bus; __mosi = mosi; __sck = sck; __dc = dc; __cs = cs; __rst = rst; __hz = hz; __after = after; __vcc = 2;
  }
  void __orders(const String& bytes) {
    if (__wire) __wire->setClock(__hz);
    __portOrder(__port, bytes);
    if (__wire) __wire->setClock(__after);
  }
  bool begin(int vcc = SSD1306_SWITCHCAPVCC, int address = 0, bool reset = true, bool start = true) {
    int rows = height();
    int columns = width();
    __vcc = vcc;
    if (__wire) {
      if (start) __wire->begin();
      __port = __portWire(__wire->__bus, address ? address : (rows == 32 ? 0x3C : 0x3D));
    } else {
      if (__spi && start) __spi->begin();
      __portPins(__cs, __dc, __rst, __sck, __mosi);
      if (__spi) __port = __portSpi(__spi->__bus, -1, -1, __cs, __dc, __hz);
      else __port = __portSpi(0, __sck, __mosi, __cs, __dc, 0);
    }
    if (reset) __portReset(__rst);
    bool external = vcc == SSD1306_EXTERNALVCC;
    String orders = __bytes(6, 0xAE, 0xD5, 0x80, 0xA8, rows - 1, 0xD3);
    orders += __bytes(8, 0x00, 0x40, 0x8D, external ? 0x10 : 0x14, 0x20, 0x00, 0xA1, 0xC8);
    orders += __bytes(4, 0xDA, columns == 128 && rows == 64 ? 0x12 : 0x02, 0x81, rows == 64 ? (external ? 0x9F : 0xCF) : 0x8F);
    orders += __bytes(8, 0xD9, external ? 0x22 : 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0x2E, 0xAF);
    __orders(orders);
    return true;
  }
  void display() {
    if (__wire) __wire->setClock(__hz);
    __portPages(__port, __canvas, 0);
    if (__wire) __wire->setClock(__after);
  }
  void clearDisplay() { fillScreen(SSD1306_BLACK); }
  void invertDisplay(bool on) { __orders(__bytes(1, on ? 0xA7 : 0xA6)); }
  void dim(bool on) { __orders(__bytes(2, 0x81, on ? 0 : (__vcc == SSD1306_EXTERNALVCC ? 0x9F : 0xCF))); }
  void ssd1306_command(int value) { __orders(__bytes(1, value)); }
  bool getPixel(int x, int y) { return __gfxAt(__canvas, x, y) != 0; }
};
`,
};

const SH110X: SketchLibrary = {
  headers: ['Adafruit_SH110X.h', 'Adafruit_SH1106.h'],
  source: `
#include <notreda_display_port.h>

#define SH110X_BLACK 0
#define SH110X_WHITE 1
#define SH110X_INVERSE 2
#undef BLACK
#undef WHITE
#undef INVERSE
#define BLACK SH110X_BLACK
#define WHITE SH110X_WHITE
#define INVERSE SH110X_INVERSE
#ifndef SH1106_SWITCHCAPVCC
#define SH1106_SWITCHCAPVCC 0x02
#endif

class Adafruit_SH1106G : public Adafruit_GFX {
public:
  handle __port;
  TwoWire* __wire;
  SPIClass* __spi;
  int __mosi;
  int __sck;
  int __dc;
  int __cs;
  int __rst;
  unsigned long __hz;
  unsigned long __after;
  Adafruit_SH1106G(int w, int h, TwoWire* wire = &Wire, int rst = -1, unsigned long during = 400000, unsigned long after = 100000) {
    __setup(w, h, wire, NULL, -1, -1, -1, -1, rst, during, after);
  }
  Adafruit_SH1106G(int w, int h, int mosi, int sck, int dc, int rst, int cs) { __setup(w, h, NULL, NULL, mosi, sck, dc, cs, rst, 0, 0); }
  Adafruit_SH1106G(int w, int h, SPIClass* bus, int dc, int rst, int cs, unsigned long hz = 8000000) { __setup(w, h, NULL, bus, -1, -1, dc, cs, rst, hz, 0); }
  void __setup(int w, int h, TwoWire* wire, SPIClass* bus, int mosi, int sck, int dc, int cs, int rst, unsigned long hz, unsigned long after) {
    __canvas = __gfxRaster(w, h, true);
    __wire = wire; __spi = bus; __mosi = mosi; __sck = sck; __dc = dc; __cs = cs; __rst = rst; __hz = hz; __after = after;
  }
  void __orders(const String& bytes) {
    if (__wire) __wire->setClock(__hz);
    __portOrder(__port, bytes);
    if (__wire) __wire->setClock(__after);
  }
  bool begin(int address = 0x3C, bool reset = true) {
    if (__wire) {
      __wire->begin();
      __port = __portWire(__wire->__bus, address);
    } else {
      if (__spi) __spi->begin();
      __portPins(__cs, __dc, __rst, __sck, __mosi);
      if (__spi) __port = __portSpi(__spi->__bus, -1, -1, __cs, __dc, __hz);
      else __port = __portSpi(0, __sck, __mosi, __cs, __dc, 0);
    }
    if (reset) __portReset(__rst);
    String orders = __bytes(8, 0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40);
    orders += __bytes(8, 0xAD, 0x8B, 0xA1, 0xC8, 0xDA, 0x12, 0x81, 0xFF);
    orders += __bytes(6, 0xD9, 0x1F, 0xDB, 0x40, 0x33, 0xA6);
    orders += __bytes(2, 0xA4, 0xAF);
    __orders(orders);
    return true;
  }
  void display() {
    if (__wire) __wire->setClock(__hz);
    __portPages(__port, __canvas, 1);
    if (__wire) __wire->setClock(__after);
  }
  void clearDisplay() { fillScreen(SH110X_BLACK); }
  void invertDisplay(bool on) { __orders(__bytes(1, on ? 0xA7 : 0xA6)); }
  void setContrast(int level) { __orders(__bytes(2, 0x81, level)); }
  void oled_command(int value) { __orders(__bytes(1, value)); }
  bool getPixel(int x, int y) { return __gfxAt(__canvas, x, y) != 0; }
};

/** Eski Adafruit_SH1106 kitaplığı: begin(SH1106_SWITCHCAPVCC, adres). */
class Adafruit_SH1106 : public Adafruit_SH1106G {
public:
  Adafruit_SH1106(int rst = -1) : Adafruit_SH1106G(128, 64, &Wire, rst) {}
  Adafruit_SH1106(int mosi, int sck, int dc, int rst, int cs) : Adafruit_SH1106G(128, 64, mosi, sck, dc, rst, cs) {}
  bool begin(int vcc = SH1106_SWITCHCAPVCC, int address = 0x3C, bool reset = true) { return Adafruit_SH1106G::begin(address, reset); }
};
`,
};

const PCD8544: SketchLibrary = {
  headers: ['Adafruit_PCD8544.h'],
  source: `
#include <notreda_display_port.h>

#undef BLACK
#undef WHITE
#define BLACK 1
#define WHITE 0
#define LCDWIDTH 84
#define LCDHEIGHT 48

class Adafruit_PCD8544 : public Adafruit_GFX {
public:
  handle __port;
  int __sck;
  int __din;
  int __dc;
  int __cs;
  int __rst;
  int __contrast;
  int __bias;
  Adafruit_PCD8544(int sck, int din, int dc, int cs, int rst) { __setup(sck, din, dc, cs, rst); }
  Adafruit_PCD8544(int sck, int din, int dc, int rst) { __setup(sck, din, dc, -1, rst); }
  Adafruit_PCD8544(int dc, int cs, int rst) { __setup(-1, -1, dc, cs, rst); }
  void __setup(int sck, int din, int dc, int cs, int rst) {
    __canvas = __gfxRaster(84, 48, true);
    __sck = sck; __din = din; __dc = dc; __cs = cs; __rst = rst; __contrast = 40; __bias = 4;
    setTextColor(BLACK);
  }
  void begin(int contrast = 40, int bias = 4) {
    __contrast = contrast;
    __bias = bias;
    if (__sck < 0) SPI.begin();
    __portPins(__cs, __dc, __rst, __sck, __din);
    __port = __portSpi(0, __sck, __din, __cs, __dc, 4000000);
    __portReset(__rst);
    __portOrder(__port, __bytes(5, 0x21, 0x10 | bias, 0x80 | contrast, 0x20, 0x0C));
  }
  void display() { __portPages(__port, __canvas, 2); }
  void clearDisplay() { fillScreen(WHITE); setCursor(0, 0); }
  void setContrast(int value) {
    __contrast = value > 127 ? 127 : value;
    __portOrder(__port, __bytes(3, 0x21, 0x80 | __contrast, 0x20));
  }
  int getContrast() { return __contrast; }
  void setBias(int value) {
    __bias = value;
    __portOrder(__port, __bytes(3, 0x21, 0x10 | value, 0x20));
  }
  void invertDisplay(bool on) { __portOrder(__port, __bytes(1, on ? 0x0D : 0x0C)); }
  void command(int value) { __portOrder(__port, __bytes(1, value)); }
  bool getPixel(int x, int y) { return __gfxAt(__canvas, x, y) != 0; }
};
`,
};

/* ------------------------------ renkli ekranlar ------------------------------ */

const centred = (columns: readonly [number, number], rows: readonly [number, number] = columns): PanelKind['offsets'] => [columns, rows, columns, rows];
const PORTRAIT_RGB = [0xc0, 0xa0, 0x00, 0x60];
const withBgr = (scan: readonly number[]): number[] => scan.map((value) => value | 0x08);

/** Kitaplıkların `init` seçenekleri: boyut, yön baytları ve camın bellekteki yeri. */
const PANELS: Record<string, { size?: readonly [number, number]; kind: PanelKind; inverted?: boolean }> = {
  black: { size: [128, 160], kind: { bytesPerPixel: 2, scan: PORTRAIT_RGB, offsets: centred([0, 0]) } },
  green: { size: [128, 160], kind: { bytesPerPixel: 2, scan: withBgr(PORTRAIT_RGB), offsets: centred([2, 1], [1, 2]) } },
  red: { size: [128, 160], kind: { bytesPerPixel: 2, scan: withBgr(PORTRAIT_RGB), offsets: centred([0, 0]) } },
  square: { size: [128, 128], kind: { bytesPerPixel: 2, scan: withBgr(PORTRAIT_RGB), offsets: [[2, 3], [3, 2], [2, 1], [1, 2]] } },
  mini: { size: [80, 160], kind: { bytesPerPixel: 2, scan: PORTRAIT_RGB, offsets: centred([24, 0], [0, 24]) } },
  plugin: { size: [80, 160], kind: { bytesPerPixel: 2, scan: withBgr(PORTRAIT_RGB), offsets: centred([26, 1], [1, 26]) }, inverted: true },
  ili9341: { size: [240, 320], kind: { bytesPerPixel: 2, scan: [0x48, 0x28, 0x88, 0xe8], offsets: centred([0, 0]) } },
  ili9488: { size: [320, 480], kind: { bytesPerPixel: 3, scan: [0x48, 0x28, 0x88, 0xe8], offsets: centred([0, 0]) } },
};
const PANEL_NAMES = ['black', 'green', 'red', 'square', 'mini', 'plugin', 'ili9341', 'ili9488'];

/** ST7789: denetleyici belleği 240×320'dir; daha küçük cam kenara ya da ortaya bakar. */
function st7789(width: number, height: number): PanelKind {
  const spare = 320 - height;
  if (width === 240 && height === 240) return { bytesPerPixel: 2, scan: PORTRAIT_RGB, offsets: [[0, 80], [80, 0], [0, 0], [0, 0]] };
  const row = Math.floor((spare + 1) / 2);
  const left = Math.floor((240 - width + 1) / 2);
  const right = Math.floor((240 - width) / 2);
  return { bytesPerPixel: 2, scan: PORTRAIT_RGB, offsets: [[left, row], [row, right], [right, row], [row, left]] };
}

const TFT: SketchLibrary = {
  headers: ['notreda_tft.h'],
  source: `
#include <notreda_display_port.h>

handle __tftPanel(handle port, int kind, int width, int height);
void __tftStart(handle panel);
void __tftOrder(handle panel, int value);

class __ColorDisplay : public Adafruit_GFX {
public:
  handle __port;
  SPIClass* __spi;
  int __cs;
  int __dc;
  int __rst;
  int __mosi;
  int __sck;
  unsigned long __hz;
  void __setup(SPIClass* bus, int cs, int dc, int mosi, int sck, int rst, unsigned long hz) {
    __spi = bus; __cs = cs; __dc = dc; __mosi = mosi; __sck = sck; __rst = rst; __hz = hz;
    __canvas = __gfxRaster(1, 1, false);
  }
  void __start(int kind, int width, int height, unsigned long hz) {
    if (hz > 0) __hz = hz;
    if (__spi) __spi->begin();
    __portPins(__cs, __dc, __rst, __sck, __mosi);
    __port = __portSpi(__spi ? __spi->__bus : 0, __sck, __mosi, __cs, __dc, __hz);
    __portReset(__rst);
    __canvas = __tftPanel(__port, kind, width, height);
    __tftOrder(__canvas, 0x01);
    delay(150);
    __tftOrder(__canvas, 0x11);
    delay(120);
    __tftStart(__canvas);
    delay(10);
  }
  static uint16_t color565(uint8_t r, uint8_t g, uint8_t b) { return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); }
  void invertDisplay(bool on) { __tftOrder(__canvas, on ? 0x21 : 0x20); }
  void enableDisplay(bool on) { __tftOrder(__canvas, on ? 0x29 : 0x28); }
  void enableSleep(bool on) { __tftOrder(__canvas, on ? 0x10 : 0x11); delay(5); }
  void sendCommand(int value) { __tftOrder(__canvas, value); }
  void setSPISpeed(unsigned long hz) { __hz = hz; __portSpeed(__port, hz); }
  /** Modellerde geri okuma hattı yoktur; MISO bağlı olmayan gerçek devredeki gibi 0 döner. */
  uint8_t readcommand8(int reg, int index = 0) { return 0; }
};
`,
  natives: {
    __tftPanel: (_vm, [port, kind, width, height]) => {
      const preset = PANELS[PANEL_NAMES[kind] ?? ''];
      if (preset !== undefined) return new Panel(...(preset.size as [number, number]), port, preset.kind);
      return new Panel(width, height, port, st7789(width, height));
    },
    __tftOrder: (vm, values) => draw<Panel>(vm, values, (panel, [, value]) => panel.order(command(value))),
    __tftStart: (vm, values) =>
      draw<Panel>(vm, values, (panel) => {
        const { kind } = panel;
        const inverted = kind === PANELS.plugin?.kind || !Object.values(PANELS).some((preset) => preset.kind === kind);
        panel.order(command(0x3a), payload(Uint8Array.of(kind.bytesPerPixel === 2 ? 0x55 : 0x66)), command(inverted ? 0x21 : 0x20), command(0x13));
        panel.turn(0);
        panel.order(command(0x29));
      }),
  },
};

const PALETTE = {
  BLACK: 0x0000, WHITE: 0xffff, RED: 0xf800, GREEN: 0x07e0, BLUE: 0x001f, CYAN: 0x07ff, MAGENTA: 0xf81f, YELLOW: 0xffe0, ORANGE: 0xfc00,
};
const WIDE_PALETTE = {
  BLACK: 0x0000, NAVY: 0x000f, DARKGREEN: 0x03e0, DARKCYAN: 0x03ef, MAROON: 0x7800, PURPLE: 0x780f, OLIVE: 0x7be0, LIGHTGREY: 0xc618,
  DARKGREY: 0x7bef, BLUE: 0x001f, GREEN: 0x07e0, CYAN: 0x07ff, RED: 0xf800, MAGENTA: 0xf81f, YELLOW: 0xffe0, WHITE: 0xffff, ORANGE: 0xfd20,
  GREENYELLOW: 0xafe5, PINK: 0xfc18,
};
const paletteOf = (prefix: string, colors: Record<string, number>): string => Object.entries(colors).map(([name, value]) => `#define ${prefix}_${name} 0x${value.toString(16).padStart(4, '0')}`).join('\n');

/** Üç bilinen kurucu: donanım SPI, yazılımsal SPI ve seçilen SPI birimi. */
const tftConstructors = (name: string, hz: number, arduinoOrder: 'cs-dc-mosi' | 'cs-dc-mosi-sck'): string => `
  ${name}(int cs, int dc, int rst = -1) { __setup(&SPI, cs, dc, -1, -1, rst, ${hz}); }
  ${name}(int cs, int dc, int mosi, int sck, int rst${arduinoOrder === 'cs-dc-mosi' ? '' : ' = -1, int miso = -1'}) { __setup(NULL, cs, dc, mosi, sck, rst, ${hz}); }
  ${name}(SPIClass* bus, int cs, int dc, int rst = -1) { __setup(bus, cs, dc, -1, -1, rst, ${hz}); }`;

const ST77XX: SketchLibrary = {
  headers: ['Adafruit_ST7735.h', 'Adafruit_ST7789.h', 'Adafruit_ST77xx.h'],
  source: `
#include <notreda_tft.h>

${paletteOf('ST77XX', PALETTE)}
${paletteOf('ST7735', PALETTE)}
#define ST7735_TFTWIDTH_128 128
#define ST7735_TFTHEIGHT_160 160
#define INITR_GREENTAB 0x00
#define INITR_REDTAB 0x01
#define INITR_BLACKTAB 0x02
#define INITR_144GREENTAB 0x01
#define INITR_18GREENTAB INITR_GREENTAB
#define INITR_18REDTAB INITR_REDTAB
#define INITR_18BLACKTAB INITR_BLACKTAB
#define INITR_MINI160x80 0x04
#define INITR_HALLOWING 0x05
#define INITR_MINI160x80_PLUGIN 0x06

class Adafruit_ST7735 : public __ColorDisplay {
public:
${tftConstructors('Adafruit_ST7735', 16_000_000, 'cs-dc-mosi')}
  void initB() { __start(0, 0, 0, 0); }
  void initR(int tab = INITR_GREENTAB) {
    int kind = tab == INITR_BLACKTAB ? 0 : tab == INITR_144GREENTAB ? 3 : tab == INITR_MINI160x80 ? 4 : tab == INITR_MINI160x80_PLUGIN ? 5 : 1;
    __start(kind, 0, 0, 0);
  }
};

class Adafruit_ST7789 : public __ColorDisplay {
public:
${tftConstructors('Adafruit_ST7789', 32_000_000, 'cs-dc-mosi')}
  void init(int width, int height, int mode = SPI_MODE0) { __start(99, width, height, 0); }
};
`,
};

const ILI9341: SketchLibrary = {
  headers: ['Adafruit_ILI9341.h', 'ILI9488.h'],
  source: `
#include <notreda_tft.h>

${paletteOf('ILI9341', WIDE_PALETTE)}
${paletteOf('ILI9488', WIDE_PALETTE)}
#define ILI9341_TFTWIDTH 240
#define ILI9341_TFTHEIGHT 320
#define ILI9341_RDMODE 0x0A
#define ILI9341_RDMADCTL 0x0B
#define ILI9341_RDPIXFMT 0x0C
#define ILI9341_RDIMGFMT 0x0D
#define ILI9341_RDSELFDIAG 0x0F

class Adafruit_ILI9341 : public __ColorDisplay {
public:
${tftConstructors('Adafruit_ILI9341', 24_000_000, 'cs-dc-mosi-sck')}
  void begin(unsigned long hz = 0) { __start(6, 0, 0, hz); }
};

class ILI9488 : public __ColorDisplay {
public:
${tftConstructors('ILI9488', 24_000_000, 'cs-dc-mosi-sck')}
  void begin(unsigned long hz = 0) { __start(7, 0, 0, hz); }
};
`,
};

const TOUCH: SketchLibrary = {
  headers: ['XPT2046_Touchscreen.h'],
  source: `
#include <SPI.h>

class TS_Point {
public:
  int x;
  int y;
  int z;
  TS_Point() { x = 0; y = 0; z = 0; }
  TS_Point(int px, int py, int pz) { x = px; y = py; z = pz; }
};

class XPT2046_Touchscreen {
public:
  int __cs;
  int __irq;
  int __turn;
  SPIClass* __bus;
  XPT2046_Touchscreen(int cs, int irq = 255) { __cs = cs; __irq = irq; __turn = 1; __bus = &SPI; }
  bool begin() { return begin(SPI); }
  bool begin(SPIClass& bus) {
    __bus = &bus;
    __bus->begin();
    pinMode(__cs, OUTPUT);
    digitalWrite(__cs, HIGH);
    if (__irq != 255) pinMode(__irq, INPUT);
    return true;
  }
  int __read(int order) {
    __bus->transfer(order);
    return __bus->transfer16(0) >> 3;
  }
  TS_Point getPoint() {
    __bus->beginTransaction(SPISettings(2000000, MSBFIRST, SPI_MODE0));
    digitalWrite(__cs, LOW);
    int z1 = __read(0xB1);
    int z2 = __read(0xC1);
    int pressure = z1 + 4095 - z2;
    int px = 0;
    int py = 0;
    if (z1 > 0 && pressure >= 300) {
      __read(0xD1);
      px = __read(0xD1);
      py = __read(0x91);
    } else pressure = 0;
    __read(0xD0);
    digitalWrite(__cs, HIGH);
    __bus->endTransaction();
    if (pressure == 0) return TS_Point(0, 0, 0);
    if (__turn == 0) return TS_Point(4095 - py, px, pressure);
    if (__turn == 1) return TS_Point(px, py, pressure);
    if (__turn == 2) return TS_Point(py, 4095 - px, pressure);
    return TS_Point(4095 - px, 4095 - py, pressure);
  }
  bool tirqTouched() { return __irq == 255 || digitalRead(__irq) == LOW; }
  bool touched() {
    if (__irq != 255 && digitalRead(__irq) == HIGH) return false;
    TS_Point point = getPoint();
    return point.z > 0;
  }
  void readData(uint16_t* px, uint16_t* py, uint8_t* pz) {
    TS_Point point = getPoint();
    *px = point.x;
    *py = point.y;
    *pz = point.z >> 4;
  }
  bool bufferEmpty() { return false; }
  int bufferSize() { return 1; }
  void setRotation(int rotation) { __turn = rotation & 3; }
};
`,
};

/* ------------------------------------------------------------------ */
/* Adreslenebilir LED                                                   */
/* ------------------------------------------------------------------ */

const PIXEL_BIT_PS = 1_250_000;
/** Yeni çerçeveden önce hattın alçakta kalması gereken süre. */
const PIXEL_LATCH_PS = 300_000_000;

/** Baytları WS2812B zamanlamasıyla gönderir; program gönderim boyunca bekler. */
export function sendPixels(vm: Machine, number: number, bytes: Uint8Array): unknown {
  const board = boardOf(vm);
  const pin = board.pin(number);
  const { io } = board;
  let free = board.extras.get('pixels') as Map<number, number> | undefined;
  if (free === undefined) {
    free = new Map();
    board.extras.set('pixels', free);
  }
  const ready = free;
  return board.commit(() => {
    if (pin.mode !== OUTPUT || pin.latch) board.assign(pin, OUTPUT, false);
    const start = Math.ceil(Math.max(vm.time, pin.busyUntil, ready.get(number) ?? 0));
    const end = start + 8 * bytes.length * PIXEL_BIT_PS;
    ready.set(number, end + PIXEL_LATCH_PS);
    vm.time = end;
    if (!pin.connected || bytes.length === 0) return 0;
    pin.busyUntil = end;
    const strips = () => io.buses.pixelsOn(pin.net);
    board.later(start, () => {
      const known = new Set([io.componentId, ...strips().map((endpoint) => endpoint.componentId)]);
      if (io.buses.isObserved(pin.net) || io.buses.hasOtherListener(pin.net, known) || board.budget.take(bytes.length, io.timePs)) {
        drawPixels(board.queue, pin.number, Math.max(start, io.timePs), bytes);
      }
      for (const endpoint of strips()) endpoint.muteUntil(end);
    });
    board.later(end, (at) => {
      for (const endpoint of strips()) endpoint.receive(bytes, at);
    });
    return 0;
  });
}

interface Strip {
  pin: number;
  count: number;
  /** Renklerin bayt sırası: kırmızı, yeşil, mavi ve (varsa) beyazın yeri. */
  order: [number, number, number, number];
  stride: 3 | 4;
  bytes: Uint8Array;
  /** Kitaplıktaki gibi 0 tam parlaklıktır, aksi halde 256'da bir. */
  brightness: number;
}

const gamma8 = (value: number): number => Math.floor(255 * (value / 255) ** 2.6 + 0.5);

/** 16 bit renk tonu, 8 bit doygunluk ve parlaklık → 0xRRGGBB (Adafruit_NeoPixel::ColorHSV). */
function colorHsv(hue: number, saturation: number, value: number): number {
  const position = Math.floor(((hue & 0xffff) * 1530 + 32768) / 65536);
  let r = 0;
  let g = 0;
  let b = 0;
  if (position < 510) {
    if (position < 255) [r, g] = [255, position];
    else [r, g] = [510 - position, 255];
  } else if (position < 1020) {
    if (position < 765) [g, b] = [255, position - 510];
    else [g, b] = [1020 - position, 255];
  } else if (position < 1530) {
    if (position < 1275) [r, b] = [position - 1020, 255];
    else [r, b] = [255, 1530 - position];
  } else r = 255;
  const v1 = 1 + value;
  const s1 = 1 + saturation;
  const s2 = 255 - saturation;
  const channel = (level: number) => ((((level * s1) >> 8) + s2) * v1) >> 8;
  return ((channel(r) & 0xff) << 16) | ((channel(g) & 0xff) << 8) | (channel(b) & 0xff);
}
const gamma32 = (color: number): number =>
  (((gamma8((color >>> 24) & 0xff) << 24) | (gamma8((color >> 16) & 0xff) << 16) | (gamma8((color >> 8) & 0xff) << 8) | gamma8(color & 0xff)) >>> 0);

function setStrip(strip: Strip, index: number, color: number): void {
  if (index < 0 || index >= strip.count) return;
  const scale = (value: number) => (strip.brightness === 0 ? value : (value * strip.brightness) >> 8);
  const at = index * strip.stride;
  const [r, g, b, w] = strip.order;
  strip.bytes[at + r] = scale((color >> 16) & 0xff);
  strip.bytes[at + g] = scale((color >> 8) & 0xff);
  strip.bytes[at + b] = scale(color & 0xff);
  if (strip.stride === 4) strip.bytes[at + w] = scale((color >>> 24) & 0xff);
}

const stripWork = (vm: Machine, values: Values, cost: number, work: (strip: Strip) => void): unknown =>
  boardOf(vm).commit(() => {
    work(values[0] as Strip);
    vm.spend(cost);
    return 0;
  });

/** NEO_GRB gibi sıraların kitaplıktaki sayısal karşılığı: beyaz, kırmızı, yeşil, mavi yerleri ikişer bit. */
const ORDERS = ['RGB', 'RBG', 'GRB', 'GBR', 'BRG', 'BGR'];
const orderCode = (name: string): number => {
  const place = (letter: string) => name.indexOf(letter);
  const white = place('W') >= 0 ? place('W') : place('R');
  return (white << 6) | (place('R') << 4) | (place('G') << 2) | place('B');
};

const NEOPIXEL: SketchLibrary = {
  headers: ['Adafruit_NeoPixel.h'],
  source: `
${[...ORDERS, ...ORDERS.flatMap((order) => [`W${order}`, `${order}W`])].map((order) => `#define NEO_${order} ${orderCode(order)}`).join('\n')}
#define NEO_KHZ800 0x0000
#define NEO_KHZ400 0x0100
typedef uint16_t neoPixelType;

handle __strip(int count, int pin, int kind);
void __stripShow(handle strip);
void __stripSet(handle strip, int index, uint32_t color);
uint32_t __stripGet(handle strip, int index);
void __stripFill(handle strip, uint32_t color, int first, int count);
void __stripClear(handle strip);
void __stripBrightness(handle strip, int value);
void __stripRainbow(handle strip, long hue, int turns, int saturation, int value, bool corrected);
int __stripInfo(handle strip, int what);
void __stripPlan(handle strip, int what, int value);
uint32_t __stripHsv(long hue, int saturation, int value);
uint32_t __stripGamma(uint32_t color);

class Adafruit_NeoPixel {
public:
  handle __leds;
  Adafruit_NeoPixel(int count, int pin, int kind = NEO_GRB + NEO_KHZ800) { __leds = __strip(count, pin, kind); }
  Adafruit_NeoPixel() { __leds = __strip(0, -1, NEO_GRB); }
  void begin() { if (getPin() >= 0) { pinMode(getPin(), OUTPUT); digitalWrite(getPin(), LOW); } }
  void show() { __stripShow(__leds); }
  bool canShow() { return true; }
  void setPin(int pin) { __stripPlan(__leds, 0, pin); }
  void updateLength(int count) { __stripPlan(__leds, 1, count); }
  void updateType(int kind) { __stripPlan(__leds, 2, kind); }
  void setPixelColor(int index, uint32_t color) { __stripSet(__leds, index, color); }
  void setPixelColor(int index, uint8_t r, uint8_t g, uint8_t b) { __stripSet(__leds, index, Color(r, g, b)); }
  void setPixelColor(int index, uint8_t r, uint8_t g, uint8_t b, uint8_t w) { __stripSet(__leds, index, Color(r, g, b, w)); }
  void fill(uint32_t color = 0, int first = 0, int count = 0) { __stripFill(__leds, color, first, count); }
  void clear() { __stripClear(__leds); }
  void setBrightness(int value) { __stripBrightness(__leds, value); }
  int getBrightness() { return (__stripInfo(__leds, 1) + 255) % 256; }
  uint32_t getPixelColor(int index) { return __stripGet(__leds, index); }
  uint16_t numPixels() { return __stripInfo(__leds, 0); }
  int16_t getPin() { return __stripInfo(__leds, 2); }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b) { return ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b, uint8_t w) { return ((uint32_t)w << 24) | ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
  static uint32_t ColorHSV(uint16_t hue, uint8_t saturation = 255, uint8_t value = 255) { return __stripHsv(hue, saturation, value); }
  static uint32_t gamma32(uint32_t color) { return __stripGamma(color); }
  static uint8_t gamma8(uint8_t value) { return __stripGamma(value); }
  static uint8_t sine8(uint8_t angle) { return (uint8_t)(127.5 + 127.5 * sin(angle * TWO_PI / 256.0)); }
  void rainbow(uint16_t hue = 0, int8_t turns = 1, uint8_t saturation = 255, uint8_t value = 255, bool corrected = true) {
    __stripRainbow(__leds, hue, turns, saturation, value, corrected);
  }
};
`,
  natives: {
    __strip: (_vm, [count, pin, kind]): Strip => {
      const order = [(kind >> 4) & 3, (kind >> 2) & 3, kind & 3, (kind >> 6) & 3] as [number, number, number, number];
      const stride = order[3] === order[0] ? 3 : 4;
      return { pin, count, order, stride, bytes: new Uint8Array(count * stride), brightness: 0 };
    },
    __stripShow: (vm, [strip]) => {
      const { pin, bytes } = strip as Strip;
      return pin < 0 ? 0 : sendPixels(vm, pin, bytes.slice());
    },
    __stripSet: (vm, values) => stripWork(vm, values, 1, (strip) => setStrip(strip, values[1], values[2])),
    __stripGet: (_vm, [strip, index]) => {
      const { count, order, stride, bytes, brightness } = strip as Strip;
      if (index < 0 || index >= count) return 0;
      const read = (place: number) => {
        const value = bytes[index * stride + place] as number;
        return brightness === 0 ? value : Math.min(255, Math.floor((value << 8) / brightness));
      };
      return (((stride === 4 ? read(order[3]) << 24 : 0) | (read(order[0]) << 16) | (read(order[1]) << 8) | read(order[2])) >>> 0);
    },
    __stripFill: (vm, values) =>
      stripWork(vm, values, (values[0] as Strip).count, (strip) => {
        const [, color, first, count] = values;
        const end = count === 0 ? strip.count : Math.min(strip.count, first + count);
        for (let index = Math.max(0, first); index < end; index++) setStrip(strip, index, color);
      }),
    __stripClear: (vm, values) => stripWork(vm, values, 5, (strip) => strip.bytes.fill(0)),
    __stripBrightness: (vm, values) =>
      stripWork(vm, values, (values[0] as Strip).count * 2, (strip) => {
        const next = (values[1] + 1) & 0xff;
        if (next === strip.brightness) return;
        // Kitaplık var olan renkleri de yeni parlaklığa ölçekler.
        const old = (strip.brightness - 1) & 0xff;
        const scale = old === 0 ? 0 : values[1] === 255 ? Math.floor(65535 / old) : Math.floor((((next << 8) - 1) & 0xffff) / old);
        for (let index = 0; index < strip.bytes.length; index++) strip.bytes[index] = ((strip.bytes[index] as number) * scale) >> 8;
        strip.brightness = next;
      }),
    __stripRainbow: (vm, values) =>
      stripWork(vm, values, (values[0] as Strip).count * 20, (strip) => {
        const [, hue, turns, saturation, value, corrected] = values;
        for (let index = 0; index < strip.count; index++) {
          const color = colorHsv(hue + Math.trunc((index * turns * 65536) / strip.count), saturation, value);
          setStrip(strip, index, corrected ? gamma32(color) : color);
        }
      }),
    __stripInfo: (_vm, [strip, what]) => [strip.count, strip.brightness, strip.pin][what],
    __stripPlan: (vm, values) =>
      stripWork(vm, values, 5, (strip) => {
        const [, what, value] = values;
        if (what === 0) strip.pin = value;
        else {
          if (what === 1) strip.count = value;
          else {
            strip.order = [(value >> 4) & 3, (value >> 2) & 3, value & 3, (value >> 6) & 3];
            strip.stride = strip.order[3] === strip.order[0] ? 3 : 4;
          }
          strip.bytes = new Uint8Array(strip.count * strip.stride);
        }
      }),
    __stripHsv: (vm, [hue, saturation, value]) => {
      vm.spend(4);
      return colorHsv(hue, saturation, value);
    },
    __stripGamma: (_vm, [color]) => gamma32(color),
  },
};

/* ------------------------------ FastLED ------------------------------ */

const scale8 = (value: number, scale: number): number => (value * (scale + 1)) >> 8;
const scaleVideo = (value: number, scale: number): number => ((value * scale) >> 8) + (value !== 0 && scale !== 0 ? 1 : 0);

/** FastLED'in "gökkuşağı" renk çemberi: sarı, tayftakinden daha geniş yer tutar. */
function rainbowHsv(hue: number, saturation: number, value: number): number {
  const offset = (hue & 0x1f) << 3;
  const third = scale8(offset, 85);
  const twoThirds = scale8(offset, 170);
  const section = (hue >> 5) & 7;
  let [r, g, b] = [
    [255 - third, third, 0],
    [171, 85 + third, 0],
    [171 - twoThirds, 170 + third, 0],
    [0, 255 - third, third],
    [0, 171 - twoThirds, 85 + twoThirds],
    [third, 0, 255 - third],
    [85 + third, 0, 171 - third],
    [170 + third, 0, 85 - third],
  ][section] as [number, number, number];
  if (saturation === 0) [r, g, b] = [255, 255, 255];
  else if (saturation !== 255) {
    const floor = scaleVideo(255 - saturation, 255 - saturation);
    [r, g, b] = [r, g, b].map((level) => (level === 0 ? 0 : scale8(level, 255 - floor)) + floor) as [number, number, number];
  }
  if (value !== 255) {
    const level = scaleVideo(value, value);
    [r, g, b] = level === 0 ? [0, 0, 0] : ([r, g, b].map((channel) => scale8(channel, level)) as [number, number, number]);
  }
  return ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff);
}

/** Hazır renk paletleri, 16'şar renk. */
const PALETTES: Record<string, readonly number[]> = {
  RainbowColors_p: [0xff0000, 0xd52a00, 0xab5500, 0xab7f00, 0xabab00, 0x56d500, 0x00ff00, 0x00d52a, 0x00ab55, 0x0056aa, 0x0000ff, 0x2a00d5, 0x5500ab, 0x7f0081, 0xab0055, 0xd5002b],
  PartyColors_p: [0x5500ab, 0x84007c, 0xb5004b, 0xe5001b, 0xe81700, 0xb84700, 0xab7700, 0xabab00, 0xab5500, 0xdd2200, 0xf2000e, 0xc2003e, 0x8f0071, 0x5f00a1, 0x2f00d0, 0x0007f9],
  HeatColors_p: [0x000000, 0x330000, 0x660000, 0x990000, 0xcc0000, 0xff0000, 0xff3300, 0xff6600, 0xff9900, 0xffcc00, 0xffff00, 0xffff33, 0xffff66, 0xffff99, 0xffffcc, 0xffffff],
  OceanColors_p: [0x191970, 0x00008b, 0x191970, 0x000080, 0x00008b, 0x0000cd, 0x2e8b57, 0x008080, 0x5f9ea0, 0x0000ff, 0x008b8b, 0x6495ed, 0x7fffd4, 0x2e8b57, 0x00ffff, 0x87cefa],
  LavaColors_p: [0x000000, 0x800000, 0x000000, 0x800000, 0x8b0000, 0x800000, 0x8b0000, 0x8b0000, 0x8b0000, 0x8b0000, 0xff0000, 0xffa500, 0xffffff, 0xffa500, 0xff0000, 0x8b0000],
  ForestColors_p: [0x006400, 0x006400, 0x556b2f, 0x006400, 0x008000, 0x228b22, 0x6b8e23, 0x008000, 0x2e8b57, 0x66cdaa, 0x32cd32, 0x9acd32, 0x90ee90, 0x7cfc00, 0x66cdaa, 0x228b22],
  CloudColors_p: [0x0000ff, 0x00008b, 0x00008b, 0x00008b, 0x00008b, 0x00008b, 0x00008b, 0x00008b, 0x0000ff, 0x00008b, 0x87ceeb, 0x87ceeb, 0xadd8e6, 0xffffff, 0xadd8e6, 0x87ceeb],
};
const PALETTE_NAMES = Object.keys(PALETTES);

/** Renk adları (CRGB::Red gibi). */
const NAMED_COLORS: Record<string, number> = {
  AliceBlue: 0xf0f8ff, Amethyst: 0x9966cc, Aqua: 0x00ffff, Aquamarine: 0x7fffd4, Azure: 0xf0ffff, Beige: 0xf5f5dc, Black: 0x000000, Blue: 0x0000ff,
  BlueViolet: 0x8a2be2, Brown: 0xa52a2a, CadetBlue: 0x5f9ea0, Chartreuse: 0x7fff00, Chocolate: 0xd2691e, Coral: 0xff7f50, CornflowerBlue: 0x6495ed,
  Crimson: 0xdc143c, Cyan: 0x00ffff, DarkBlue: 0x00008b, DarkCyan: 0x008b8b, DarkGreen: 0x006400, DarkMagenta: 0x8b008b, DarkOrange: 0xff8c00,
  DarkRed: 0x8b0000, DarkViolet: 0x9400d3, DeepPink: 0xff1493, DeepSkyBlue: 0x00bfff, DodgerBlue: 0x1e90ff, FireBrick: 0xb22222, FloralWhite: 0xfffaf0,
  ForestGreen: 0x228b22, Fuchsia: 0xff00ff, Gold: 0xffd700, Goldenrod: 0xdaa520, Gray: 0x808080, Grey: 0x808080, Green: 0x008000, GreenYellow: 0xadff2f,
  HotPink: 0xff69b4, Indigo: 0x4b0082, Ivory: 0xfffff0, Lavender: 0xe6e6fa, LawnGreen: 0x7cfc00, LightBlue: 0xadd8e6, LightGreen: 0x90ee90, Lime: 0x00ff00,
  LimeGreen: 0x32cd32, Magenta: 0xff00ff, Maroon: 0x800000, MediumPurple: 0x9370db, MidnightBlue: 0x191970, Navy: 0x000080, Olive: 0x808000,
  Orange: 0xffa500, OrangeRed: 0xff4500, Orchid: 0xda70d6, Pink: 0xffc0cb, Plum: 0xdda0dd, Purple: 0x800080, Red: 0xff0000, RoyalBlue: 0x4169e1,
  Salmon: 0xfa8072, SeaGreen: 0x2e8b57, Silver: 0xc0c0c0, SkyBlue: 0x87ceeb, SpringGreen: 0x00ff7f, SteelBlue: 0x4682b4, Teal: 0x008080, Tomato: 0xff6347,
  Turquoise: 0x40e0d0, Violet: 0xee82ee, Wheat: 0xf5deb3, White: 0xffffff, Yellow: 0xffff00, YellowGreen: 0x9acd32, FairyLight: 0xffe42d,
};
const ONE_WIRE_CHIPS = ['NEOPIXEL', 'WS2812', 'WS2812B', 'WS2812SERIAL', 'WS2811', 'WS2813', 'WS2815', 'SK6812', 'SK6805', 'SK6822', 'APA104', 'PL9823', 'TM1809'];
const CLOCKED_CHIPS = ['APA102', 'APA102HD', 'SK9822', 'DOTSTAR', 'WS2801', 'WS2803', 'LPD8806', 'LPD6803', 'SM16716', 'P9813'];

interface FastStrip {
  readonly pin: number;
  readonly order: string;
  readonly address: number;
  readonly count: number;
}

const rgbAt = (vm: Machine, address: number, color: number): void => {
  vm.mem[address] = (color >> 16) & 0xff;
  vm.mem[address + 1] = (color >> 8) & 0xff;
  vm.mem[address + 2] = color & 0xff;
};

const FASTLED: SketchLibrary = {
  headers: ['FastLED.h'],
  source: `
#define FASTLED_VERSION 3007000
enum __ColorOrder { RGB = 0, RBG = 1, GRB = 2, GBR = 3, BRG = 4, BGR = 5 };
enum { ${ONE_WIRE_CHIPS.map((name, index) => `${name} = ${index}`).join(', ')}, ${CLOCKED_CHIPS.map((name, index) => `${name} = ${100 + index}`).join(', ')} };
enum { UncorrectedColor = 0xFFFFFF, TypicalLEDStrip = 0xFFB0F0, TypicalSMD5050 = 0xFFB0F0, Typical8mmPixel = 0xFFE08C, TypicalPixelString = 0xFFE08C };
enum { UncorrectedTemperature = 0xFFFFFF, Candle = 0xFF9329, Tungsten40W = 0xFFC58F, Tungsten100W = 0xFFD6AA, Halogen = 0xFFF1E0, DirectSunlight = 0xFFFFFF, OvercastSky = 0xC9E2FF, ClearBlueSky = 0x409CFF };
enum { DISABLE_DITHER = 0, BINARY_DITHER = 1 };
enum TBlendType { NOBLEND = 0, LINEARBLEND = 1 };
typedef uint8_t fract8;
typedef uint16_t fract16;
typedef uint16_t accum88;
enum { HUE_RED = 0, HUE_ORANGE = 32, HUE_YELLOW = 64, HUE_GREEN = 96, HUE_AQUA = 128, HUE_BLUE = 160, HUE_PURPLE = 192, HUE_PINK = 224 };

uint32_t __fastHsv(int hue, int saturation, int value);
uint32_t __fastPalette(int palette, int index);
void __fastShow(int brightness, unsigned long milliwatts);
bool __every(int key, unsigned long ms);

uint8_t scale8(uint8_t value, fract8 scale) { return ((uint16_t)value * (1 + (uint16_t)scale)) >> 8; }
uint8_t scale8_video(uint8_t value, fract8 scale) { return (((int)value * (int)scale) >> 8) + ((value && scale) ? 1 : 0); }
uint16_t scale16(uint16_t value, uint16_t scale) { return ((uint32_t)value * (1 + (uint32_t)scale)) >> 16; }
uint8_t qadd8(uint8_t a, uint8_t b) { int sum = a + b; return sum > 255 ? 255 : sum; }
uint8_t qsub8(uint8_t a, uint8_t b) { int rest = a - b; return rest < 0 ? 0 : rest; }
uint8_t add8(uint8_t a, uint8_t b) { return a + b; }
uint8_t sub8(uint8_t a, uint8_t b) { return a - b; }
uint8_t avg8(uint8_t a, uint8_t b) { return (a + b) >> 1; }
uint8_t dim8_raw(uint8_t x) { return scale8(x, x); }
uint8_t brighten8_raw(uint8_t x) { uint8_t rest = 255 - x; return 255 - scale8(rest, rest); }
uint8_t sin8(uint8_t angle) { return (uint8_t)(128.0 + 127.0 * sin(angle * TWO_PI / 256.0)); }
uint8_t cos8(uint8_t angle) { return sin8(angle + 64); }
int16_t sin16(uint16_t angle) { return (int16_t)(32767.0 * sin(angle * TWO_PI / 65536.0)); }
int16_t cos16(uint16_t angle) { return sin16(angle + 16384); }
uint8_t triwave8(uint8_t value) { if (value & 0x80) value = 255 - value; return value << 1; }
uint8_t ease8InOutQuad(uint8_t i) { uint8_t j = i; if (j & 0x80) j = 255 - j; uint8_t square = scale8(j, j) << 1; return (i & 0x80) ? 255 - square : square; }
uint8_t quadwave8(uint8_t value) { return ease8InOutQuad(triwave8(value)); }
uint8_t lerp8by8(uint8_t a, uint8_t b, fract8 amount) { return b > a ? a + scale8(b - a, amount) : a - scale8(a - b, amount); }
uint8_t map8(uint8_t value, uint8_t start, uint8_t end) { return start + scale8(value, end - start); }
uint8_t random8() { return random(256); }
uint8_t random8(uint8_t limit) { return limit ? random(limit) : 0; }
uint8_t random8(uint8_t low, uint8_t high) { return random(low, high); }
uint16_t random16() { return random(65536L); }
uint16_t random16(uint16_t limit) { return limit ? random((long)limit) : 0; }
uint16_t random16(uint16_t low, uint16_t high) { return random((long)low, (long)high); }
void random16_set_seed(uint16_t seed) { randomSeed(seed); }
void random16_add_entropy(uint16_t entropy) {}
uint16_t beat16(accum88 bpm, uint32_t base = 0) { return (uint16_t)(((millis() - base) * (uint32_t)(bpm < 256 ? bpm << 8 : bpm) * 280UL) >> 16); }
uint8_t beat8(accum88 bpm, uint32_t base = 0) { return beat16(bpm, base) >> 8; }
uint8_t beatsin8(accum88 bpm, uint8_t low = 0, uint8_t high = 255, uint32_t base = 0, uint8_t phase = 0) { return low + scale8(sin8(beat8(bpm, base) + phase), high - low); }
uint16_t beatsin16(accum88 bpm, uint16_t low = 0, uint16_t high = 65535, uint32_t base = 0, uint16_t phase = 0) { return low + scale16(sin16(beat16(bpm, base) + phase) + 32768, high - low); }

class CHSV {
public:
  uint8_t hue;
  uint8_t sat;
  uint8_t val;
  CHSV() { hue = 0; sat = 0; val = 0; }
  CHSV(uint8_t h, uint8_t s, uint8_t v) { hue = h; sat = s; val = v; }
  CHSV& setHSV(uint8_t h, uint8_t s, uint8_t v) { hue = h; sat = s; val = v; return *this; }
};

class CRGB {
public:
  uint8_t r;
  uint8_t g;
  uint8_t b;
  enum HTMLColorCode { ${Object.entries(NAMED_COLORS).map(([name, value]) => `${name} = ${value}`).join(', ')} };
  CRGB() { r = 0; g = 0; b = 0; }
  CRGB(uint8_t red, uint8_t green, uint8_t blue) { r = red; g = green; b = blue; }
  CRGB(uint32_t code) { r = code >> 16; g = code >> 8; b = code; }
  CRGB(const CHSV& color) { __take(__fastHsv(color.hue, color.sat, color.val)); }
  void __take(uint32_t code) { r = code >> 16; g = code >> 8; b = code; }
  CRGB& setRGB(uint8_t red, uint8_t green, uint8_t blue) { r = red; g = green; b = blue; return *this; }
  CRGB& setHSV(uint8_t h, uint8_t s, uint8_t v) { __take(__fastHsv(h, s, v)); return *this; }
  CRGB& setHue(uint8_t h) { __take(__fastHsv(h, 255, 255)); return *this; }
  CRGB& setColorCode(uint32_t code) { __take(code); return *this; }
  CRGB& operator+=(const CRGB& other) { r = qadd8(r, other.r); g = qadd8(g, other.g); b = qadd8(b, other.b); return *this; }
  CRGB& operator+=(const CHSV& other) { CRGB color = CRGB(other); r = qadd8(r, color.r); g = qadd8(g, color.g); b = qadd8(b, color.b); return *this; }
  CRGB& operator-=(const CRGB& other) { r = qsub8(r, other.r); g = qsub8(g, other.g); b = qsub8(b, other.b); return *this; }
  CRGB& operator|=(const CRGB& other) { if (other.r > r) r = other.r; if (other.g > g) g = other.g; if (other.b > b) b = other.b; return *this; }
  CRGB& operator&=(const CRGB& other) { if (other.r < r) r = other.r; if (other.g < g) g = other.g; if (other.b < b) b = other.b; return *this; }
  CRGB& operator/=(uint8_t d) { r /= d; g /= d; b /= d; return *this; }
  CRGB& operator*=(uint8_t m) { r = min(255, (int)r * m); g = min(255, (int)g * m); b = min(255, (int)b * m); return *this; }
  CRGB& operator%=(uint8_t scale) { return nscale8_video(scale); }
  CRGB& addToRGB(uint8_t d) { r = qadd8(r, d); g = qadd8(g, d); b = qadd8(b, d); return *this; }
  CRGB& nscale8(uint8_t scale) { r = scale8(r, scale); g = scale8(g, scale); b = scale8(b, scale); return *this; }
  CRGB& nscale8_video(uint8_t scale) { r = scale8_video(r, scale); g = scale8_video(g, scale); b = scale8_video(b, scale); return *this; }
  CRGB& fadeLightBy(uint8_t amount) { return nscale8_video(255 - amount); }
  CRGB& fadeToBlackBy(uint8_t amount) { return nscale8(255 - amount); }
  CRGB& maximizeBrightness(uint8_t limit = 255) {
    uint8_t top = r > g ? r : g;
    if (b > top) top = b;
    if (top > 0) { int factor = ((int)limit * 256) / top; r = (r * factor) >> 8; g = (g * factor) >> 8; b = (b * factor) >> 8; }
    return *this;
  }
  uint8_t getLuma() { return scale8(r, 54) + scale8(g, 183) + scale8(b, 18); }
  uint8_t getAverageLight() { return (r + g + b) / 3; }
  operator bool() { return r || g || b; }
};

void __fastRainbow(CRGB* bytes, int count, int hue, int step);
void __fastScale(CRGB* bytes, int count, int scale);
void __fastFill(CRGB* bytes, int count, uint32_t color);
void __fastAdd(int chip, int pin, int order, CRGB* bytes, int count);
bool operator==(const CRGB& a, const CRGB& b) { return a.r == b.r && a.g == b.g && a.b == b.b; }
bool operator!=(const CRGB& a, const CRGB& b) { return !(a.r == b.r && a.g == b.g && a.b == b.b); }
CRGB operator+(const CRGB& a, const CRGB& b) { return CRGB(qadd8(a.r, b.r), qadd8(a.g, b.g), qadd8(a.b, b.b)); }
CRGB operator-(const CRGB& a, const CRGB& b) { return CRGB(qsub8(a.r, b.r), qsub8(a.g, b.g), qsub8(a.b, b.b)); }

void hsv2rgb_rainbow(const CHSV& from, CRGB& to) { to.setHSV(from.hue, from.sat, from.val); }
CRGB blend(const CRGB& a, const CRGB& b, fract8 amount) { return CRGB(lerp8by8(a.r, b.r, amount), lerp8by8(a.g, b.g, amount), lerp8by8(a.b, b.b, amount)); }
void nblend(CRGB& target, const CRGB& overlay, fract8 amount) { target = blend(target, overlay, amount); }

void fill_solid(CRGB* leds, int count, const CRGB& color) { __fastFill(leds, count, ((uint32_t)color.r << 16) | ((uint32_t)color.g << 8) | color.b); }
void fill_rainbow(CRGB* leds, int count, uint8_t hue, uint8_t step = 5) { __fastRainbow(leds, count, hue, step); }
void fill_gradient_RGB(CRGB* leds, uint16_t first, CRGB from, uint16_t last, CRGB to) {
  for (int i = first; i <= last; i++) leds[i] = blend(from, to, last > first ? (uint8_t)((long)(i - first) * 255 / (last - first)) : 0);
}
void fill_gradient_RGB(CRGB* leds, uint16_t count, const CRGB& from, const CRGB& to) { fill_gradient_RGB(leds, 0, from, count - 1, to); }
void fadeToBlackBy(CRGB* leds, int count, uint8_t amount) { __fastScale(leds, count, 255 - amount); }
void fadeLightBy(CRGB* leds, int count, uint8_t amount) { __fastScale(leds, count, 255 - amount); }
void nscale8(CRGB* leds, int count, uint8_t scale) { __fastScale(leds, count, scale); }
void blur1d(CRGB* leds, int count, fract8 amount) {
  uint8_t keep = 255 - amount;
  uint8_t seep = amount >> 1;
  CRGB carry = CRGB(0, 0, 0);
  for (int i = 0; i < count; i++) {
    CRGB now = leds[i];
    CRGB part = now;
    part.nscale8(seep);
    now.nscale8(keep);
    now += carry;
    if (i > 0) leds[i - 1] += part;
    leds[i] = now;
    carry = part;
  }
}
CRGB HeatColor(uint8_t temperature) {
  uint8_t t = scale8_video(temperature, 191);
  uint8_t ramp = (t & 0x3F) << 2;
  if (t & 0x80) return CRGB(255, 255, ramp);
  if (t & 0x40) return CRGB(255, ramp, 0);
  return CRGB(ramp, 0, 0);
}

enum __ReadyPalette { ${PALETTE_NAMES.map((name, index) => `${name} = ${index}`).join(', ')} };
class CRGBPalette16 {
public:
  CRGB entries[16];
  CRGBPalette16() {}
  CRGBPalette16(__ReadyPalette ready) { for (int i = 0; i < 16; i++) entries[i] = CRGB(__fastPalette(ready, i)); }
  CRGBPalette16(const CRGB& a, const CRGB& b) { for (int i = 0; i < 16; i++) entries[i] = blend(a, b, i * 17); }
  CRGBPalette16(const CRGB& a, const CRGB& b, const CRGB& c) { for (int i = 0; i < 8; i++) { entries[i] = blend(a, b, i * 36); entries[i + 8] = blend(b, c, i * 36); } }
  CRGBPalette16(const CRGB& a, const CRGB& b, const CRGB& c, const CRGB& d) {
    for (int i = 0; i < 5; i++) entries[i] = blend(a, b, i * 51);
    for (int i = 0; i < 6; i++) entries[i + 5] = blend(b, c, i * 51);
    for (int i = 0; i < 5; i++) entries[i + 11] = blend(c, d, (i + 1) * 51);
  }
  CRGB& operator[](int index) { return entries[index]; }
};
CRGB ColorFromPalette(const CRGBPalette16& palette, uint8_t index, uint8_t brightness = 255, int kind = LINEARBLEND) {
  int place = index >> 4;
  CRGB color = palette.entries[place];
  if (kind == LINEARBLEND) color = blend(color, palette.entries[(place + 1) & 15], (index & 15) << 4);
  if (brightness != 255) color.nscale8_video(brightness);
  return color;
}
void fill_palette(CRGB* leds, int count, uint8_t start, uint8_t step, const CRGBPalette16& palette, uint8_t brightness, int kind) {
  for (int i = 0; i < count; i++) { leds[i] = ColorFromPalette(palette, start, brightness, kind); start += step; }
}

class CLEDController {
public:
  CLEDController& setCorrection(uint32_t code) { return *this; }
  CLEDController& setTemperature(uint32_t code) { return *this; }
  CLEDController& setDither(uint8_t mode = BINARY_DITHER) { return *this; }
};

class CFastLED {
public:
  CLEDController __controller;
  uint8_t __brightness;
  unsigned long __limit;
  CFastLED() { __brightness = 255; __limit = 0; }
  CLEDController& addLeds(int chip, int pin, CRGB* leds, int count) { __fastAdd(chip, pin, chip == WS2811 ? RGB : GRB, leds, count); return __controller; }
  CLEDController& addLeds(int chip, int pin, int order, CRGB* leds, int count) { __fastAdd(chip, pin, order, leds, count); return __controller; }
  CLEDController& addLeds(int chip, int pin, int order, CRGB* leds, int offset, int count) { __fastAdd(chip, pin, order, leds + offset, count); return __controller; }
  /** Saatli zincirler (APA102, WS2801 …): dördüncü bağımsız değişken renk sırası, üçüncüsü saat bacağıdır. */
  CLEDController& addLeds(int chip, int pin, int clock, int order, CRGB* leds, int count) { __fastAdd(chip, pin, order, leds, count); return __controller; }
  void show() { __fastShow(__brightness, __limit); }
  void show(uint8_t brightness) { __fastShow(brightness, __limit); }
  void setBrightness(uint8_t value) { __brightness = value; }
  uint8_t getBrightness() { return __brightness; }
  void clear(bool write = false) { __fastFill(NULL, 0, 0); if (write) show(); }
  void clearData() { __fastFill(NULL, 0, 0); }
  void showColor(const CRGB& color) { __fastFill(NULL, 1, ((uint32_t)color.r << 16) | ((uint32_t)color.g << 8) | color.b); show(); }
  void delay(unsigned long ms) { show(); ::delay(ms); }
  void setMaxPowerInVoltsAndMilliamps(uint8_t volts, uint32_t milliamps) { __limit = volts * milliamps; }
  void setMaxPowerInMilliWatts(uint32_t milliwatts) { __limit = milliwatts; }
  void setMaxRefreshRate(uint16_t hz, bool constrained = false) {}
  void setDither(uint8_t mode = BINARY_DITHER) {}
  void setCorrection(uint32_t code) {}
  void setTemperature(uint32_t code) {}
  void countFPS(int frames = 25) {}
  uint16_t getFPS() { return 0; }
};
CFastLED FastLED;

#define EVERY_N_MILLISECONDS(N) if (__every(__LINE__, N))
#define EVERY_N_MILLIS(N) if (__every(__LINE__, N))
#define EVERY_N_SECONDS(N) if (__every(__LINE__, (N) * 1000UL))
#define EVERY_N_MINUTES(N) if (__every(__LINE__, (N) * 60000UL))
`,
  natives: {
    __fastHsv: (vm, [hue, saturation, value]) => {
      vm.spend(3);
      return rainbowHsv(hue & 0xff, saturation & 0xff, value & 0xff);
    },
    __fastPalette: (_vm, [palette, index]) => (PALETTES[PALETTE_NAMES[palette] ?? ''] as readonly number[])[index],
    __fastRainbow: (vm, [bytes, count, hue, step]) => {
      const start = vm.check(bytes, 3 * count);
      for (let index = 0; index < count; index++) rgbAt(vm, start + 3 * index, rainbowHsv((hue + index * step) & 0xff, 240, 255));
      vm.spend(3 * count);
      return 0;
    },
    __fastScale: (vm, [bytes, count, scale]) => {
      const start = vm.check(bytes, 3 * count);
      for (let index = 0; index < 3 * count; index++) vm.mem[start + index] = scale8(vm.mem[start + index] as number, scale);
      vm.spend(count);
      return 0;
    },
    // Adres 0 ise kayıtlı bütün şeritler doldurulur.
    __fastFill: (vm, [bytes, count, color]) => {
      const strips = (boardOf(vm).extras.get('fastled') ?? []) as FastStrip[];
      for (const strip of bytes === 0 ? strips : [{ address: bytes, count }]) {
        const start = vm.check(strip.address, 3 * strip.count);
        for (let index = 0; index < strip.count; index++) rgbAt(vm, start + 3 * index, color);
        vm.spend(strip.count);
      }
      return 0;
    },
    __fastAdd: (vm, [chip, pin, order, bytes, count]) => {
      const board = boardOf(vm);
      if (chip >= 100) throw new SketchFault(`FastLED: ${CLOCKED_CHIPS[chip - 100] ?? ''} gibi saat hattı olan şeritler desteklenmiyor; WS2812B türünü kullanın.`);
      return board.commit(() => {
        const strips = (board.extras.get('fastled') ?? []) as FastStrip[];
        board.extras.set('fastled', [...strips, { pin, order: ORDERS[order] ?? 'GRB', address: vm.check(bytes, 3 * count), count }]);
        board.assign(board.pin(pin), OUTPUT, false);
        return 0;
      });
    },
    __fastShow: (vm, [brightness, milliwatts]) => {
      const strips = (boardOf(vm).extras.get('fastled') ?? []) as FastStrip[];
      let level = brightness as number;
      if (milliwatts > 0) {
        // Kitaplığın güç hesabı: 5 V'ta kırmızı 80, yeşil 55, mavi 75 mW; LED başına 5 mW boşta, kart 125 mW.
        let total = 125;
        for (const { address, count } of strips) {
          for (let index = 0; index < count; index++) {
            total += 5 + ((vm.mem[address + 3 * index] as number) * 80 + (vm.mem[address + 3 * index + 1] as number) * 55 + (vm.mem[address + 3 * index + 2] as number) * 75) / 256;
          }
        }
        const wanted = (total * level) / 256;
        if (wanted > milliwatts) level = Math.floor((level * milliwatts) / wanted);
      }
      return inOrder(strips.length, (index) => {
        const { pin, order, address, count } = strips[index] as FastStrip;
        const bytes = new Uint8Array(3 * count);
        for (let at = 0; at < bytes.length; at++) bytes[at] = scale8(vm.mem[address + at - (at % 3) + 'RGB'.indexOf(order[at % 3] as string)] as number, level);
        return sendPixels(vm, pin, bytes);
      });
    },
    __every: (vm, [key, ms]) => {
      const board = boardOf(vm);
      const name = `every:${key}`;
      const last = (board.extras.get(name) as number | undefined) ?? null;
      const now = Math.floor(vm.micros / 1000);
      if (last !== null && now - last < ms) return 0;
      return board.commit(() => {
        board.extras.set(name, now);
        return last === null ? 0 : 1;
      });
    },
  },
};

export const GRAPHICS_LIBRARIES: readonly SketchLibrary[] = [GFX, PORTS, SSD1306, SH110X, PCD8544, TFT, ST77XX, ILI9341, TOUCH, NEOPIXEL, FASTLED];
