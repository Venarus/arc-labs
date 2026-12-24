/**
 * Writes a compiled program (Intel HEX) into an Arduino Uno or Nano over its boot loader: the STK500 v1 protocol
 * that optiboot speaks. No other program is needed for this - a file that is already compiled goes straight to the
 * board. Every page is read back and compared.
 */
import { Reader, LineError, pause, type Line } from './link';

const OK = 0x10;
const IN_SYNC = 0x14;
const END = 0x20;
const PAGE = 128;
/** The boot loader itself sits above. */
export const FLASH_LIMIT = 32_256;

export interface Progress {
  step: 'reset' | 'write' | 'verify' | 'done';
  /** 0 … 1 */
  part: number;
}

/** Boards of the two boot loaders: the present one, and the older one of many Nano copies. */
export const BOOT_RATES = { current: 115_200, old: 57_600 } as const;

async function command(line: Line, reader: Reader, bytes: readonly number[], answer: number, ms = 1000): Promise<number[]> {
  await line.write(Uint8Array.from([...bytes, END]));
  const said = await reader.take(answer + 2, ms);
  if (said[0] !== IN_SYNC || said[said.length - 1] !== OK) throw new LineError('refused');
  return said.slice(1, -1);
}

async function enter(line: Line, reader: Reader): Promise<void> {
  // The falling edge of DTR pulls the reset pin through a capacitor; the boot loader then listens for a moment.
  await line.signals({ dtr: false, rts: false });
  await pause(60);
  await line.signals({ dtr: true, rts: true });
  await pause(120);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    reader.clear();
    await line.write(Uint8Array.from([0x30, END]));
    try {
      const said = await reader.take(2, 250);
      if (said[0] === IN_SYNC && said[1] === OK) {
        await pause(30);
        reader.clear();
        return;
      }
    } catch (error) {
      if (!(error instanceof LineError) || error.code !== 'silent') throw error;
    }
  }
  throw new LineError('silent');
}

/** Pages of a program; bytes nobody wrote are 0xFF, as in erased memory. */
export function pagesOf(image: ReadonlyMap<number, number> | Uint8Array): { address: number; bytes: number[] }[] {
  const entries = image instanceof Uint8Array ? [...image].map((byte, at) => [at, byte] as const) : [...image];
  const pages = new Map<number, number[]>();
  for (const [address, byte] of entries) {
    const at = Math.floor(address / PAGE);
    let page = pages.get(at);
    if (!page) {
      page = new Array<number>(PAGE).fill(0xff);
      pages.set(at, page);
    }
    page[address % PAGE] = byte;
  }
  return [...pages].sort(([a], [b]) => a - b).map(([at, bytes]) => ({ address: at * PAGE, bytes }));
}

export async function uploadFlash(line: Line, image: ReadonlyMap<number, number> | Uint8Array, report: (progress: Progress) => void = () => undefined): Promise<void> {
  const pages = pagesOf(image);
  const last = pages[pages.length - 1];
  if (!last || last.address + PAGE > FLASH_LIMIT) throw new LineError('too-large');
  const reader = new Reader(line);
  try {
    report({ step: 'reset', part: 0 });
    await enter(line, reader);
    await command(line, reader, [0x50], 0);
    const load = (address: number): Promise<number[]> => command(line, reader, [0x55, (address >> 1) & 0xff, (address >> 9) & 0xff], 0);
    for (const [index, page] of pages.entries()) {
      await load(page.address);
      await command(line, reader, [0x64, PAGE >> 8, PAGE & 0xff, 0x46, ...page.bytes], 0, 2000);
      report({ step: 'write', part: (index + 1) / pages.length });
    }
    for (const [index, page] of pages.entries()) {
      await load(page.address);
      const read = await command(line, reader, [0x74, PAGE >> 8, PAGE & 0xff, 0x46], PAGE, 2000);
      if (read.some((byte, at) => byte !== page.bytes[at])) throw new LineError('verify', `0x${page.address.toString(16)}`);
      report({ step: 'verify', part: (index + 1) / pages.length });
    }
    // The boot loader leaves and the program begins.
    await command(line, reader, [0x51], 0).catch(() => undefined);
    report({ step: 'done', part: 1 });
  } finally {
    reader.close();
  }
}
