/** The tools of Arduino: where they are looked for, what is handed to them and what is read from their answer. */
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HEADER_LIBRARIES } from '../../src/integration/board/libraries';
import { KNOWN_CORES, KNOWN_FQBNS, targetOf, TARGETS, usbName } from '../../src/integration/board/targets';
import { ArduinoTools, placesOf, readOutput } from '../../src/main/services/arduinoTools';

let folder: string;
let calls: { program: string; args: string[] }[];
let answer: (args: string[]) => { code: number; text: string };
const start = ((program: string, args: string[]) => {
  calls.push({ program, args });
  const child = new EventEmitter() as any;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => child.emit('close', null);
  setTimeout(() => {
    const { code, text } = answer(args);
    child.stdout.emit('data', Buffer.from(text));
    child.emit('close', code);
  }, 1);
  return child;
}) as any;
const tools = (): ArduinoTools => new ArduinoTools(folder, () => 'arduino-cli', start);
const request = { board: 'arduino:avr:uno', source: 'void setup() {}\nvoid loop() {}\n', headers: {}, offset: 0, port: 'COM3' };

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'arc-board-'));
  calls = [];
  answer = () => ({ code: 0, text: 'Sketch uses 4564 bytes (14%) of program storage space. Maximum is 32256 bytes.\n' });
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('building for a real board', () => {
  it('hands over the program, the board and the port, each as one argument', async () => {
    const result = await tools().build({ ...request, headers: { 'arc_twin.h': '#pragma once\n' } });
    expect(result).toMatchObject({ ok: true, bytes: 4564, share: 0.14, errors: [] });
    const sketch = path.join(folder, 'ArcLabs');
    expect(calls[0]?.args).toEqual(['compile', '--no-color', '--fqbn', 'arduino:avr:uno', '--build-path', path.join(folder, 'build-arduino_avr_uno'), '--upload', '--port', 'COM3', sketch]);
    expect(readFileSync(path.join(sketch, 'ArcLabs.ino'), 'utf8')).toBe(request.source);
    expect(existsSync(path.join(sketch, 'arc_twin.h'))).toBe(true);
    await tools().build({ ...request, port: null });
    expect(calls[1]?.args).not.toContain('--upload');
    expect(existsSync(path.join(sketch, 'arc_twin.h'))).toBe(false);
  });

  it('refuses what it does not know, before anything is started', async () => {
    await expect(tools().build({ ...request, board: 'evil:core:board' })).rejects.toThrow(/board/);
    for (const port of ['COM3 & calc', '/etc/passwd', '--config-file', '']) await expect(tools().build({ ...request, port }), port).rejects.toThrow(/port/);
    await expect(tools().build({ ...request, headers: { '../x.h': '' } })).rejects.toThrow(/header/);
    await expect(tools().install('library', 'Something else')).rejects.toThrow(/package/);
    await expect(tools().install('core', 'x:y')).rejects.toThrow(/package/);
    expect(calls).toEqual([]);
  });

  it('knows which packages are there', async () => {
    answer = (args) => ({ code: 0, text: args[0] === 'version' ? '{"VersionString":"1.5.1"}' : '{"platforms":[{"id":"arduino:avr"},{"id":"esp32:esp32"}]}' });
    expect(await tools().state()).toEqual({ found: true, version: '1.5.1', cores: ['arduino:avr', 'esp32:esp32'] });
    expect(await new ArduinoTools(folder, () => null, start).state()).toEqual({ found: false, version: '', cores: [] });
  });
});

describe('what the tools say', () => {
  it('counts lines from the first one of the user', () => {
    const output = `C:\\x\\ArcLabs\\ArcLabs.ino: In function 'void loop()':\nC:\\x\\ArcLabs\\ArcLabs.ino:9:3: error: 'digitalWrit' was not declared in this scope\n   digitalWrit(13, HIGH);\n/x/ArcLabs/ArcLabs.ino:12:5: error: expected ';' before '}' token\n`;
    expect(readOutput(output, 1).errors).toEqual([
      { line: 8, message: "'digitalWrit' was not declared in this scope" },
      { line: 11, message: "expected ';' before '}' token" },
    ]);
  });
  it('sees missing libraries and packages, a taken port and a silent board', () => {
    expect(readOutput('ArcLabs.ino:1:10: fatal error: Servo.h: No such file or directory', 0).missingHeader).toBe('Servo.h');
    expect(readOutput("Error during build: Platform 'esp8266:esp8266' not found: platform not installed", 0).missingCore).toBe('esp8266:esp8266');
    expect(readOutput('avrdude: ser_open(): can\'t open device "\\\\.\\COM3": Access is denied.', 0).trouble).toBe('port');
    expect(readOutput('avrdude: stk500_getsync() attempt 10 of 10: not in sync: resp=0x00', 0).trouble).toBe('silent');
  });
});

describe('boards', () => {
  it('are found by part, then by model', () => {
    expect(targetOf('board-arduino-nano', 'arduino-nano')?.other?.fqbn).toBe('arduino:avr:nano:cpu=atmega328old');
    expect(targetOf('ntc.mcu.raspberry-pi-pico-2', 'raspberry-pi-pico')?.fqbn).toBe('rp2040:rp2040:rpipico2');
    expect(targetOf('x', 'mcu-z80')).toBeNull();
    for (const target of Object.values(TARGETS)) {
      expect(KNOWN_FQBNS.has(target.fqbn)).toBe(true);
      expect(KNOWN_CORES.has(target.core), target.core).toBe(true);
      expect(target.fqbn.startsWith(`${target.core}:`)).toBe(true);
    }
  });
  it('are named by their USB chip', () => {
    expect(usbName('2341', '0043')).toBe('Arduino Uno');
    expect(usbName('1A86', '7523')).toMatch(/CH340/);
    expect(usbName('2e8a', '5')).toMatch(/Pico/);
    expect(usbName('ffff', '0001')).toBeNull();
    expect(usbName(undefined, undefined)).toBeNull();
  });
  it('find the Arduino IDE where it installs itself', () => {
    const places = placesOf('win32', { LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local', ProgramFiles: 'C:\\Program Files', PATH: '' });
    expect(places.some((place) => /Programs.Arduino IDE.*arduino-cli\.exe$/.test(place))).toBe(true);
    expect(Object.keys(HEADER_LIBRARIES).length).toBeGreaterThan(50);
  });
});
