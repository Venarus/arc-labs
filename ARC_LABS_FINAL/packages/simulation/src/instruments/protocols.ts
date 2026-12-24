/**
 * Veri yolu çözücüleri: mantık çözümleyicinin kaydettiği kenarlardan I²C, SPI ve UART iletilerini okur.
 *
 * Yalnızca kenar zamanlarına bakılır; gönderen program ya da parça bilinmez. Gerçek bir mantık
 * çözümleyicisi gibi, yanlış atanmış bir hat ya da yanlış hız bozuk iletiler verir ve bu gösterilir.
 */

/** Çözücünün bir hattan istediği tek şey: başlangıç seviyesi ve değişme anları. */
export interface LineTrace {
  readonly initial: string;
  readonly times: ArrayLike<number>;
  readonly states: readonly string[];
}

export type FrameKind = 'start' | 'repeated-start' | 'address' | 'data' | 'stop' | 'uart' | 'spi' | 'error';

export interface ProtocolFrame {
  readonly kind: FrameKind;
  readonly from: number;
  readonly to: number;
  /** Bayt değeri (SPI'da MOSI). */
  readonly value?: number;
  /** SPI'da MISO baytı. */
  readonly reply?: number;
  /** I²C adresinde yön. */
  readonly read?: boolean;
  /** I²C onayı (ACK). */
  readonly acknowledged?: boolean;
  /** UART: eşlik ya da durma biti yanlış. */
  readonly broken?: boolean;
}

export interface ProtocolTransfer {
  readonly from: number;
  readonly to: number;
  readonly frames: readonly ProtocolFrame[];
}

interface Edge {
  readonly time: number;
  readonly line: number;
  readonly high: boolean;
}

/** Yüksek empedans bir çekme direnciyle yüksektir; bilinmeyen seviye öncekini korur. */
const isHigh = (state: string, before: boolean): boolean => (state === '1' || state === 'H' || state === 'Z' ? true : state === '0' || state === 'L' ? false : before);

/** Hatların kenarları zaman sırasıyla; aynı anda olanlarda sıra hat sırasıdır. */
function edgesOf(lines: readonly LineTrace[]): { initial: boolean[]; edges: Edge[] } {
  const initial = lines.map((line) => isHigh(line.initial, true));
  const edges: Edge[] = [];
  lines.forEach((line, index) => {
    let level = initial[index] as boolean;
    for (let at = 0; at < line.states.length; at++) {
      const next = isHigh(line.states[at] as string, level);
      if (next === level) continue;
      level = next;
      edges.push({ time: line.times[at] as number, line: index, high: next });
    }
  });
  return { initial, edges: edges.sort((a, b) => a.time - b.time || a.line - b.line) };
}

/** I²C: 7 bitlik adres, veri baytları ve onayları; START'tan STOP'a bir ileti. */
export function decodeI2c(sda: LineTrace, scl: LineTrace): ProtocolTransfer[] {
  const { initial, edges } = edgesOf([sda, scl]);
  const transfers: ProtocolTransfer[] = [];
  let [data, clock] = initial as [boolean, boolean];
  let frames: ProtocolFrame[] | null = null;
  let began = 0;
  let bits: boolean[] = [];
  let byteFrom = 0;
  let first = true;
  const close = (time: number): void => {
    if (frames !== null) transfers.push({ from: began, to: time, frames });
    frames = null;
  };
  for (const edge of edges) {
    if (edge.line === 0) {
      data = edge.high;
      if (!clock) continue;
      // Saat yüksekken veri hattının değişmesi: düşerse START, yükselirse STOP.
      if (!edge.high) {
        if (frames === null) {
          frames = [];
          began = edge.time;
          frames.push({ kind: 'start', from: edge.time, to: edge.time });
        } else (frames as ProtocolFrame[]).push({ kind: 'repeated-start', from: edge.time, to: edge.time });
        bits = [];
        first = true;
      } else if (frames !== null) {
        (frames as ProtocolFrame[]).push({ kind: 'stop', from: edge.time, to: edge.time });
        close(edge.time);
      }
      continue;
    }
    clock = edge.high;
    if (!edge.high || frames === null) continue;
    if (bits.length === 0) byteFrom = edge.time;
    bits.push(data);
    if (bits.length < 9) continue;
    const value = bits.slice(0, 8).reduce((sum, bit) => sum * 2 + (bit ? 1 : 0), 0);
    const acknowledged = bits[8] === false;
    frames.push(
      first
        ? { kind: 'address', from: byteFrom, to: edge.time, value: value >> 1, read: (value & 1) === 1, acknowledged }
        : { kind: 'data', from: byteFrom, to: edge.time, value, acknowledged },
    );
    bits = [];
    first = false;
  }
  const last = edges[edges.length - 1];
  if (last !== undefined) close(last.time);
  return transfers;
}

export interface UartOptions {
  readonly baud: number;
  readonly dataBits?: 7 | 8;
  readonly parity?: 'none' | 'even' | 'odd';
}

/** Hat hızının tahmini: en kısa darbe bir bittir. Bilinen hızlardan en yakını verilir. */
const BAUDS = [300, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 31250, 38400, 57600, 74880, 115200, 230400, 250000, 460800, 500000, 921600, 1000000, 2000000];

export function guessBaud(line: LineTrace): number | null {
  let shortest = Number.POSITIVE_INFINITY;
  for (let at = 1; at < line.times.length; at++) {
    const width = (line.times[at] as number) - (line.times[at - 1] as number);
    if (width > 0) shortest = Math.min(shortest, width);
  }
  if (!Number.isFinite(shortest)) return null;
  const rate = 1 / shortest;
  return BAUDS.reduce((best, baud) => (Math.abs(Math.log(baud / rate)) < Math.abs(Math.log(best / rate)) ? baud : best));
}

/** Eşzamansız seri hat: start biti, veri bitleri (küçükten büyüğe), istenirse eşlik, durma biti. */
export function decodeUart(line: LineTrace, options: UartOptions): ProtocolTransfer[] {
  const { baud, dataBits = 8, parity = 'none' } = options;
  if (!(baud > 0)) return [];
  const bit = 1 / baud;
  const { initial, edges } = edgesOf([line]);
  let at = 0;
  let level = initial[0] as boolean;
  const levelAt = (time: number): boolean => {
    while (at < edges.length && (edges[at] as Edge).time <= time) level = (edges[at++] as Edge).high;
    return level;
  };
  const frames: ProtocolFrame[] = [];
  let free = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < edges.length; index++) {
    const edge = edges[index] as Edge;
    if (edge.high || edge.time < free) continue;
    let value = 0;
    let ones = 0;
    for (let position = 0; position < dataBits; position++) {
      if (!levelAt(edge.time + (1.5 + position) * bit)) continue;
      value |= 1 << position;
      ones++;
    }
    let next = 1.5 + dataBits;
    let broken = false;
    if (parity !== 'none') {
      const mark = levelAt(edge.time + next * bit) ? 1 : 0;
      broken = (ones + mark) % 2 !== (parity === 'even' ? 0 : 1);
      next += 1;
    }
    if (!levelAt(edge.time + next * bit)) broken = true;
    const to = edge.time + (next + 0.5) * bit;
    frames.push({ kind: 'uart', from: edge.time, to, value, ...(broken ? { broken } : {}) });
    // Durma bitinin ortasından sonraki düşüş yeni karakterdir.
    free = edge.time + next * bit;
  }
  // Arada iki karakterden uzun boşluk olmayan karakterler bir iletidir.
  const transfers: { from: number; to: number; frames: ProtocolFrame[] }[] = [];
  for (const frame of frames) {
    const last = transfers[transfers.length - 1];
    if (last !== undefined && frame.from - last.to < 20 * bit) {
      last.frames.push(frame);
      last.to = frame.to;
    } else transfers.push({ from: frame.from, to: frame.to, frames: [frame] });
  }
  return transfers;
}

export interface SpiLines {
  readonly sck: LineTrace;
  readonly mosi?: LineTrace | undefined;
  readonly miso?: LineTrace | undefined;
  /** Seçme hattı (alçakta etkin); yoksa uzun boşluk iletiyi böler. */
  readonly cs?: LineTrace | undefined;
}

/** SPI: `mode` 0–3 (CPOL, CPHA), büyük bit önce. */
export function decodeSpi(lines: SpiLines, mode: 0 | 1 | 2 | 3 = 0): ProtocolTransfer[] {
  const idle: LineTrace = { initial: '0', times: [], states: [] };
  const { initial, edges } = edgesOf([lines.mosi ?? idle, lines.miso ?? idle, lines.cs ?? idle, lines.sck]);
  let [mosi, miso, cs] = initial as [boolean, boolean, boolean, boolean];
  if (lines.cs === undefined) cs = false;
  // Örnekleme kenarı: mod 0 ve 3'te yükselen, 1 ve 2'de düşen.
  const sampleHigh = mode === 0 || mode === 3;
  const transfers: { from: number; to: number; frames: ProtocolFrame[] }[] = [];
  let open: { from: number; to: number; frames: ProtocolFrame[] } | null = null;
  let count = 0;
  let out = 0;
  let back = 0;
  let from = 0;
  let previous = Number.NEGATIVE_INFINITY;
  let period = Number.POSITIVE_INFINITY;
  const close = (): void => {
    if (open !== null && open.frames.length > 0) transfers.push(open);
    open = null;
    count = 0;
    out = 0;
    back = 0;
  };
  for (const edge of edges) {
    if (edge.line === 0) mosi = edge.high;
    else if (edge.line === 1) miso = edge.high;
    else if (edge.line === 2) {
      cs = edge.high;
      close();
    } else {
      if (edge.high !== sampleHigh || cs) continue;
      const gap = edge.time - previous;
      if (lines.cs === undefined && gap > 24 * period) close();
      if (gap > 0) period = Math.min(period, gap);
      previous = edge.time;
      open ??= { from: edge.time, to: edge.time, frames: [] };
      if (count === 0) from = edge.time;
      out = out * 2 + (mosi ? 1 : 0);
      back = back * 2 + (miso ? 1 : 0);
      count++;
      if (count < 8) continue;
      open.frames.push({ kind: 'spi', from, to: edge.time, value: out, ...(lines.miso === undefined ? {} : { reply: back }) });
      open.to = edge.time;
      count = 0;
      out = 0;
      back = 0;
    }
  }
  close();
  return transfers;
}
