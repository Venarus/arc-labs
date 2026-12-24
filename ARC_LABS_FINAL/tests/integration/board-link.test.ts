/**
 * Real boards, without one on the desk: the program for the digital twin was compiled with the Arduino tools and runs
 * on the emulated ATmega328P; the boot loader and the MicroPython prompt are acted byte by byte.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ATMEGA328P_FLASH_BYTES, checkBoardSketch, createSimulationEngine, parseIntelHex, sketchBoardInfo } from '@notreda/simulation';
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import type { Project } from '@notreda/shared';
import { LineError, type Line } from '../../apps/desktop/src/integration/board/link';
import { uploadPython } from '../../apps/desktop/src/integration/board/repl';
import { FLASH_LIMIT, pagesOf, uploadFlash, type Progress } from '../../apps/desktop/src/integration/board/stk500';
import { mirrorSketch, orderOf, rateOf, TwinReader, twinSketch, type PinReport, type TwinPin } from '../../apps/desktop/src/integration/board/twin';
import { inputsAt, supplyOf, twinPins, type TwinPart, type TwinWire } from '../../apps/desktop/src/integration/board/twinCircuit';
import { assembleCircuit, type CircuitPlan } from '../../apps/desktop/src/integration/build/assemble';
import { liveInput, planRun } from '../../apps/desktop/src/integration/simulation/runPlan';
import { readSimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { loadFullLibrary, workspaceRoot, type TestLibrary } from '../support/library';

const FIXTURE = path.join(workspaceRoot, 'tests/fixtures/twin');
const SOURCE = readFileSync(path.join(FIXTURE, 'program.ino'), 'utf8');
const HEX = readFileSync(path.join(FIXTURE, 'twin.hex'), 'utf8');
const UNO = sketchBoardInfo('arduino-uno')!;

const pin = (code: string, extra: Partial<TwinPin> = {}): TwinPin => ({ code, number: code.startsWith('A') ? 14 + Number(code.slice(1)) : Number(code), analog: false, servo: false, drives: false, ...extra });
const PINS: readonly TwinPin[] = [pin('2'), pin('6', { servo: true, drives: true }), pin('9', { drives: true }), pin('13', { drives: true }), pin('A0', { analog: true })];

const PLAN: CircuitPlan = {
  name: 'İkiz',
  parts: [
    { reference: 'A1', definitionId: 'board-arduino-uno-r3' },
    { reference: 'R1', definitionId: 'resistor-axial', parameters: { resistance: 220 } },
    { reference: 'D1', definitionId: 'led-5mm' },
    { reference: 'RV1', definitionId: 'potentiometer-rotary-9mm', parameters: { position: 0.25 } },
    { reference: 'S1', definitionId: 'button-tactile-6mm' },
    { reference: 'M1', definitionId: 'motor-servo-sg90' },
  ],
  nets: { '5V': ['A1.5v', 'RV1.p3', 'M1.vcc'], GND: ['A1.gnd', 'D1.cathode', 'RV1.p1', 'S1.p3', 'M1.gnd'], LED: ['A1.d9', 'R1.1'], LED2: ['R1.2', 'D1.anode'], POT: ['A1.a0', 'RV1.p2'], KEY: ['A1.d2', 'S1.p1'], ARM: ['A1.d6', 'M1.signal'] },
  rails: { plus: '5V', minus: 'GND' },
  analysis: 'interactive',
};

let library: TestLibrary;
let project: Project;
beforeAll(async () => {
  library = await loadFullLibrary();
  ({ project } = assembleCircuit(PLAN, { appVersion: '0.0.0', resolve: (id) => library.resolver(id) }));
});
const idOf = (reference: string): string => project.components.find((component) => component.reference === reference)?.id ?? '';

/** Runs the circuit live with a program in the board, and does something at every report. */
async function live(program: { hex?: string; sketch?: string }, seconds: number, each: (components: any, time: number, set: (reference: string, state: Record<string, any>) => void) => boolean | void): Promise<void> {
  const { request } = buildSimulationRequest(project, (id) => library.resolver(id));
  const board = idOf('A1');
  const settings = {
    ...readSimulationSettings(project),
    firmware: program.hex ? { [board]: { name: 'twin.hex', hex: program.hex } } : {},
    sketches: program.sketch ? { [board]: { name: 'mirror.ino', source: program.sketch } } : {},
  };
  const plan = planRun(request, settings, 'interactive');
  const engine = createSimulationEngine({ locale: 'tr' }) as any;
  expect((await engine.loadProject(plan.circuit.project)).ok).toBe(true);
  await new Promise<void>((finish, fail) => {
    const handle = engine.start({ ...plan.circuit.request, progressIntervalMs: 30 });
    const set = (reference: string, state: Record<string, any>): void => {
      handle.setComponentState(idOf(reference), 'serialInput' in state ? state : liveInput(plan.circuit, idOf(reference), state));
    };
    handle.onProgress((progress: any) => {
      // It ends when enough was seen, or after so many seconds.
      if (each(progress.components, progress.simulationTime, set) === true || progress.simulationTime >= seconds) handle.cancel();
    });
    handle.result.then((result: any) => (result.status === 'cancelled' || result.status === 'completed' ? finish() : fail(new Error(JSON.stringify(result.diagnostics)))), fail);
  });
}

describe('the program of the digital twin', () => {
  it('is what the fixture was compiled from', () => {
    const twin = twinSketch(SOURCE, PINS);
    expect(twin.headers['arc_twin.h']).toBe(readFileSync(path.join(FIXTURE, 'arc_twin.h'), 'utf8'));
    expect(twin.main).toBe(readFileSync(path.join(FIXTURE, 'twin.ino'), 'utf8'));
    expect(twin.rate).toBe(9600);
  });

  it('tells pins and leaves what the program prints as it was', async () => {
    const reader = new TwinReader();
    const last = new Map<number, PinReport>();
    let printed = '';
    let sent = 0;
    let turned = false;
    await live({ hex: HEX }, 1.6, (components, time, set) => {
      const text: string = components[idOf('A1')]?.state?.serialOutput ?? '';
      const { reports, text: rest } = reader.read(text.slice(sent));
      sent = text.length;
      printed += rest;
      for (const { pin: number, report } of reports) last.set(number, report);
      if (time > 0.7 && !turned) {
        turned = true;
        expect(last.get(14)?.kind).toBe('analog');
        expect(last.get(14)?.value).toBeGreaterThan(245);
        expect(last.get(14)?.value).toBeLessThan(268);
        expect(last.get(9)?.kind).toBe('pwm');
        expect(last.get(2)).toEqual({ kind: 'input', value: 1 });
        expect(last.get(13)).toEqual({ kind: 'level', value: 0 });
        set('RV1', { position: 0.8 });
        set('S1', { pressed: true });
      }
    });
    expect(last.get(14)?.value).toBeGreaterThan(800);
    expect(last.get(9)?.value).toBeGreaterThan(195);
    expect(last.get(6)?.kind).toBe('servo');
    expect(last.get(6)?.value).toBeGreaterThan(138);
    expect(last.get(2)).toEqual({ kind: 'input', value: 0 });
    expect(last.get(13)).toEqual({ kind: 'level', value: 1 });
    expect(printed).toMatch(/^(?:\d+\r\n)+\d*\r?\n?$/);
  });

  it('finds the rate of the serial line and opens one when the program does not', () => {
    expect(rateOf('const long HIZ = 57600;\nvoid setup() { Serial.begin(HIZ); }')).toBe(57600);
    expect(rateOf('// Serial.begin(9600)\nvoid setup() {}')).toBeNull();
    const silent = twinSketch('void setup() {}\nvoid loop() {}', PINS);
    expect(silent.main).toContain('Serial.begin(115200);');
    expect(silent.rate).toBe(115200);
  });

  it('passes bytes on that only look like a report', () => {
    const reader = new TwinReader();
    expect(reader.read('a\u0002D13=1;A14=5')).toEqual({ reports: [], text: 'a' });
    expect(reader.read('12;X=1\u0003b')).toEqual({ reports: [{ pin: 13, report: { kind: 'level', value: 1 } }, { pin: 14, report: { kind: 'analog', value: 512 } }], text: 'b' });
  });
});

describe('the simulated board', () => {
  it('does what the real one tells', async () => {
    const sketch = mirrorSketch(PINS.filter((entry) => !entry.analog));
    expect(checkBoardSketch('arduino-uno', sketch)).toEqual([]);
    const seen: Record<string, number> = {};
    let step = 0;
    let since = 0;
    await live({ sketch }, 6, (components, time, set) => {
      const light: number = components[idOf('D1')]?.visual?.ledIntensity ?? 0;
      if (step === 0 && time > 0.1) {
        seen.dark = light;
        set('A1', { serialInput: orderOf(9, { kind: 'pwm', value: 200 }) + orderOf(6, { kind: 'servo', value: 150 }) + orderOf(2, { kind: 'input', value: 1 }) });
        step = 1;
      } else if (step === 1) {
        // PWM: the light of a moment is on or off, so the brightest one counts.
        seen.bright = Math.max(seen.bright ?? 0, light);
        seen.angle = components[idOf('M1')]?.state?.positionDeg ?? -1;
        if (seen.bright > 0.2 && seen.angle > 140) {
          set('A1', { serialInput: orderOf(9, { kind: 'level', value: 0 }) });
          step = 2;
          since = time;
        }
      } else if (step === 2 && time > since + 0.4) {
        seen.off = Math.max(seen.off ?? 0, light);
        if (time > since + 0.6) step = 3;
      }
      return step === 3;
    });
    expect(seen.dark).toBeLessThan(0.01);
    expect(seen.bright).toBeGreaterThan(0.2);
    expect(seen.angle).toBeGreaterThan(140);
    expect(seen.off).toBeLessThan(0.05);
  });

  const part = (modelId: string, modelPin: string, rails: TwinPart['rails'], parameters: TwinPart['parameters']): TwinPart => ({ componentId: modelId, reference: 'X1', name: '', modelId, modelPin, rails, parameters });
  it('sets its sensors to what the voltages say', () => {
    const analog = (value: number): PinReport => ({ kind: 'analog', value });
    const pot = part('potentiometer', 'wiper', { a: 'ground', b: 'supply' }, { position: 0.5 });
    expect(inputsAt([pot], analog(256), 0.25, 5)).toEqual([{ componentId: 'potentiometer', parameters: { position: 0.25 } }]);
    expect(inputsAt([{ ...pot, rails: { a: 'supply', b: 'ground' } }], analog(256), 0.25, 5)[0]?.parameters.position).toBe(0.75);
    const ldr = part('photoresistor', 'a', { b: 'supply' }, { illuminance: 100, resistanceAt10Lux: 15_000, gamma: 0.7 });
    const fixed = part('resistor', 'a', { b: 'ground' }, { resistance: 10_000 });
    // 15 kΩ above 10 kΩ gives 0.4 of the supply: that is 10 lx.
    expect(inputsAt([ldr, fixed], analog(409), 0.4, 5)[0]?.parameters.illuminance).toBeCloseTo(10, 6);
    expect(inputsAt([ldr], analog(409), 0.4, 5)).toEqual([]);
    const ntc = part('thermistor', 'a', { b: 'ground' }, { temperature: 20, resistanceAt25C: 10_000, beta: 3977 });
    expect(inputsAt([ntc, part('resistor', 'b', { a: 'supply' }, { resistance: 10_000 })], analog(512), 0.5, 5)[0]?.parameters.temperature).toBeCloseTo(25, 6);
    expect(inputsAt([part('lm35', 'out', {}, { temperature: 0 })], analog(61), 0.06, 5)[0]?.parameters.temperature).toBeCloseTo(30, 6);
    const button = part('push-button-4pin', 'a1', { b1: 'ground', b2: 'ground' }, { pressed: false });
    expect(inputsAt([button], { kind: 'input', value: 0 }, 0, 5)[0]?.parameters.pressed).toBe(true);
    expect(inputsAt([button], { kind: 'level', value: 0 }, 0, 5)).toEqual([]);
  });

  it('chooses the pins that are wired, and tells which are read as a voltage', () => {
    const board = (code: string) => UNO.pins.find((entry) => entry.code === code)!;
    const led = part('led', 'anode', { cathode: 'ground' }, {});
    const wires: TwinWire[] = [
      { pin: board('1'), parts: [led] },
      { pin: board('9'), parts: [led] },
      { pin: board('A0'), parts: [part('potentiometer', 'wiper', {}, {})] },
      { pin: board('A1'), parts: [part('push-button-4pin', 'a1', {}, {})] },
      { pin: board('6'), parts: [part('servo-motor', 'signal', {}, {})] },
      { pin: board('7'), parts: [] },
      { pin: board('8'), parts: [part('ultrasonic-hc-sr04', 'echo', {}, {})] },
    ];
    const pins = twinPins(wires, UNO, 'const int POT = A0;\nvoid loop() { analogRead(POT); digitalRead(A1); }');
    expect(pins.map((entry) => `${entry.code}${entry.analog ? ' analog' : ''}${entry.servo ? ' servo' : ''}`)).toEqual(expect.arrayContaining(['9', 'A0 analog', 'A1', '6 servo']));
    expect(pins).toHaveLength(4);
    expect(supplyOf(UNO)).toBe(5);
    expect(supplyOf(sketchBoardInfo('esp32')!)).toBe(3.3);
  });
});

/* ------------------------------------------------------------------ */
/* Acted boards                                                        */
/* ------------------------------------------------------------------ */

abstract class ActedBoard implements Line {
  private readonly listeners = new Set<(bytes: Uint8Array) => void>();
  resets = 0;
  private dtr = true;
  protected say(bytes: readonly number[]): void {
    const copy = Uint8Array.from(bytes);
    // As a real line does it: later, and in pieces.
    setTimeout(() => {
      const half = Math.ceil(copy.length / 2);
      for (const listener of [...this.listeners]) listener(copy.subarray(0, half));
      for (const listener of [...this.listeners]) listener(copy.subarray(half));
    }, 1);
  }
  listen(listener: (bytes: Uint8Array) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  async signals({ dtr }: { dtr: boolean }): Promise<void> {
    if (dtr && !this.dtr) this.reset();
    this.dtr = dtr;
  }
  protected reset(): void {
    this.resets += 1;
  }
  abstract write(bytes: Uint8Array): Promise<void>;
}

class Optiboot extends ActedBoard {
  readonly flash = new Uint8Array(32_768).fill(0xff);
  listening = false;
  broken = false;
  left = false;
  private address = 0;
  private buffer: number[] = [];
  protected override reset(): void {
    super.reset();
    this.listening = true;
  }
  async write(bytes: Uint8Array): Promise<void> {
    if (!this.listening) return;
    this.buffer.push(...bytes);
    for (;;) {
      const [command, a = 0, b = 0] = this.buffer;
      if (command === undefined) return;
      const length = command === 0x64 ? 5 + ((a << 8) | b) : command === 0x74 ? 5 : command === 0x55 ? 4 : 2;
      if (this.buffer.length < length) return;
      const message = this.buffer.splice(0, length);
      expect(message[length - 1], 'every command ends with 0x20').toBe(0x20);
      let answer: number[] = [];
      if (command === 0x55) this.address = ((b << 8) | a) * 2;
      if (command === 0x64) this.flash.set(message.slice(4, -1), this.address);
      if (command === 0x74) answer = [...this.flash.subarray(this.address, this.address + ((a << 8) | b))];
      if (command === 0x74 && this.broken) answer[3] = (answer[3] ?? 0) ^ 1;
      if (command === 0x51) this.left = true;
      this.say([0x14, ...answer, 0x10]);
    }
  }
}

describe('uploading a compiled program', () => {
  const image = parseIntelHex(HEX, { flashBytes: ATMEGA328P_FLASH_BYTES });
  const program = image.bytes.subarray(0, image.size);

  it('writes every page, reads it back and lets the program begin', async () => {
    const board = new Optiboot();
    const steps: Progress[] = [];
    await uploadFlash(board, program, (progress) => steps.push(progress));
    expect(board.resets).toBe(1);
    expect(board.left).toBe(true);
    expect([...board.flash.subarray(0, image.size)]).toEqual([...program]);
    expect(steps.at(-1)).toEqual({ step: 'done', part: 1 });
    expect(steps.filter((entry) => entry.step === 'verify')).toHaveLength(pagesOf(program).length);
  });

  it('says when nobody answers, when a page is wrong and when it does not fit', async () => {
    const codeOf = (work: Promise<void>): Promise<string> => work.then(() => 'done', (error: unknown) => (error as LineError).code);
    const broken = new Optiboot();
    broken.broken = true;
    expect(await codeOf(uploadFlash(broken, program))).toBe('verify');
    const silent = new Optiboot();
    silent.write = async () => undefined;
    expect(await codeOf(uploadFlash(silent, program))).toBe('silent');
    expect(await codeOf(uploadFlash(new Optiboot(), new Uint8Array(FLASH_LIMIT + 1)))).toBe('too-large');
  }, 20_000);
});

/** The prompt of MicroPython: the friendly one and the raw one, with a file system of one file. */
class PythonBoard extends ActedBoard {
  files: Record<string, number[]> = {};
  restarted = 0;
  private raw = false;
  private text = '';
  private open: string | null = null;
  async write(bytes: Uint8Array): Promise<void> {
    for (const byte of bytes) {
      if (byte === 1) {
        this.raw = true;
        this.text = '';
        this.tell('raw REPL; CTRL-B to exit\r\n>');
      } else if (byte === 2) {
        this.raw = false;
        this.tell('\r\nMicroPython v1.26\r\n>>> ');
      } else if (byte === 3) {
        this.text = '';
        this.tell('\r\n>>> ');
      } else if (byte === 4) {
        if (this.raw) this.run();
        else this.restarted += 1;
      } else this.text += String.fromCharCode(byte);
    }
  }
  private tell(text: string): void {
    this.say([...text].map((letter) => letter.charCodeAt(0)));
  }
  private run(): void {
    const code = this.text;
    this.text = '';
    let output = '';
    let problem = '';
    const opened = /^f = open\('([\w.]+)', 'wb'\)$/.exec(code);
    const written = /^f\.write\(b"(.*)"\)$/s.exec(code);
    if (opened) {
      this.open = opened[1] as string;
      this.files[this.open] = [];
    } else if (written && this.open) {
      const bytes = (written[1] as string).replace(/\\x([0-9a-f]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
      this.files[this.open]?.push(...[...bytes].map((letter) => letter.charCodeAt(0)));
      output = `${bytes.length}\r\n`;
    } else if (code === 'f.close()') this.open = null;
    else if (code.startsWith('import os')) output = `${this.files['main.py']?.length ?? -1}\r\n`;
    else problem = 'Traceback (most recent call last):\r\nSyntaxError: invalid syntax\r\n';
    this.tell(`OK${output}\u0004${problem}\u0004>`);
  }
}

describe('uploading MicroPython', () => {
  it('writes main.py byte for byte and restarts the board', async () => {
    const board = new PythonBoard();
    const source = 'from machine import Pin\n# ışık "yanar" \\ söner\nled = Pin(15, Pin.OUT)\nled.on()\n'.repeat(12);
    await uploadPython(board, source);
    expect(Buffer.from(board.files['main.py'] ?? []).toString('utf8')).toBe(source);
    expect(board.restarted).toBe(1);
  });

  it('says when the board does not run MicroPython', async () => {
    const board = new PythonBoard();
    board.write = async () => undefined;
    await expect(uploadPython(board, 'x = 1')).rejects.toMatchObject({ code: 'not-python' });
  }, 20_000);
});
