/**
 * Puts a MicroPython program onto a board that runs MicroPython: its prompt has a raw mode for programs, with which
 * the text is written into `main.py`, the file the board begins with. No other program is needed for this.
 */
import { Reader, LineError, pause, type Line } from './link';
import type { Progress } from './stk500';

export const REPL_RATE = 115_200;

const encoder = new TextEncoder();
const send = (line: Line, text: string): Promise<void> => line.write(encoder.encode(text));
/** Bytes of the program that travel in one piece; written as text, so nothing of it is mistaken for a command. */
const PIECE = 192;

async function raw(line: Line, reader: Reader): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    // Ctrl+C twice stops a program that runs, Ctrl+A asks for the raw prompt.
    await send(line, '\r\x03\x03');
    await pause(150);
    reader.clear();
    await send(line, '\r\x01');
    try {
      await reader.upTo('raw REPL; CTRL-B to exit\r\n>', 1200);
      return;
    } catch (error) {
      if (!(error instanceof LineError) || error.code !== 'silent') throw error;
    }
  }
  throw new LineError('not-python');
}

/** Runs a few lines at the raw prompt and returns what they print. */
async function execute(line: Line, reader: Reader, code: string, ms = 4000): Promise<string> {
  await send(line, code);
  await send(line, '\x04');
  const accepted = await reader.take(2, ms);
  if (String.fromCharCode(...accepted) !== 'OK') throw new LineError('refused');
  const output = (await reader.upTo('\x04', ms)).slice(0, -1);
  const problem = (await reader.upTo('\x04', ms)).slice(0, -1);
  await reader.upTo('>', ms);
  if (problem.trim() !== '') throw new LineError('refused', problem.trim().split('\n').at(-1) ?? '');
  return output;
}

const literal = (bytes: Uint8Array): string => `b"${[...bytes].map((byte) => (byte >= 32 && byte < 127 && byte !== 34 && byte !== 92 ? String.fromCharCode(byte) : `\\x${byte.toString(16).padStart(2, '0')}`)).join('')}"`;

export async function uploadPython(line: Line, source: string, report: (progress: Progress) => void = () => undefined): Promise<void> {
  const bytes = encoder.encode(source);
  const reader = new Reader(line);
  try {
    report({ step: 'reset', part: 0 });
    // Without DTR many boards with USB of their own do not send.
    await line.signals({ dtr: true, rts: true });
    await raw(line, reader);
    await execute(line, reader, "f = open('main.py', 'wb')");
    for (let at = 0; at < bytes.length; at += PIECE) {
      await execute(line, reader, `f.write(${literal(bytes.subarray(at, at + PIECE))})`);
      report({ step: 'write', part: Math.min(1, (at + PIECE) / bytes.length) });
    }
    await execute(line, reader, 'f.close()');
    const size = Number(await execute(line, reader, "import os\nprint(os.stat('main.py')[6])"));
    if (size !== bytes.length) throw new LineError('verify');
    report({ step: 'verify', part: 1 });
    // Back to the friendly prompt and a soft restart, which runs main.py.
    await send(line, '\x02');
    await pause(50);
    await send(line, '\x04');
    report({ step: 'done', part: 1 });
  } finally {
    reader.close();
  }
}
