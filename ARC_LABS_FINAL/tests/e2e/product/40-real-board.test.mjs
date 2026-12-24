/**
 * End-to-end: a real board at the USB port, as far as that goes without one. The serial port is acted in the page
 * (a boot loader, a MicroPython prompt, a board that tells its pins) and the tools of Arduino by a script; everything
 * between them - building, uploading, the serial monitor and the digital twin - is the application itself.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createUserDataDir, launchApp, removeDir, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const tools = path.join(import.meta.dirname, '../fixtures/arduino-cli.mjs');

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 }, view: 'simple', env: { NOTREDA_E2E_ARDUINO_CLI: tools } }));
  await page.evaluate(() => {
    const board = { mode: 'talk', rate: 0, opened: 0, files: {}, flash: new Uint8Array(32768).fill(255), heard: '', say: () => undefined };
    window.__board = board;
    const makePort = () => {
      let controller;
      let buffer = [];
      let address = 0;
      let raw = false;
      let typed = '';
      let name = null;
      const say = (bytes) => controller?.enqueue(Uint8Array.from(typeof bytes === 'string' ? [...bytes].map((letter) => letter.charCodeAt(0)) : bytes));
      board.say = say;
      const boot = (bytes) => {
        buffer.push(...bytes);
        for (;;) {
          const [command, a = 0, b = 0] = buffer;
          if (command === undefined) return;
          const length = command === 0x64 ? 5 + ((a << 8) | b) : command === 0x74 ? 5 : command === 0x55 ? 4 : 2;
          if (buffer.length < length) return;
          const message = buffer.splice(0, length);
          let answer = [];
          if (command === 0x55) address = ((b << 8) | a) * 2;
          if (command === 0x64) board.flash.set(message.slice(4, -1), address);
          if (command === 0x74) answer = [...board.flash.subarray(address, address + ((a << 8) | b))];
          say([0x14, ...answer, 0x10]);
        }
      };
      const prompt = (bytes) => {
        for (const byte of bytes) {
          if (byte === 1) {
            raw = true;
            typed = '';
            say('raw REPL; CTRL-B to exit\r\n>');
          } else if (byte === 2) raw = false;
          else if (byte === 3) typed = '';
          else if (byte === 4) {
            if (!raw) {
              board.mode = 'talk';
              continue;
            }
            const code = typed;
            typed = '';
            let output = '';
            const opened = /^f = open\('([\w.]+)'/.exec(code);
            const written = /^f\.write\(b"(.*)"\)$/s.exec(code);
            if (opened) board.files[(name = opened[1])] = [];
            else if (written) board.files[name].push(...[...written[1].replace(/\\x([0-9a-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))].map((letter) => letter.charCodeAt(0)));
            else if (code.startsWith('import os')) output = `${board.files['main.py'].length}\r\n`;
            say(`OK${output}\u0004\u0004>`);
          } else typed += String.fromCharCode(byte);
        }
      };
      return {
        readable: null,
        writable: null,
        async open({ baudRate }) {
          if (this.readable) throw new DOMException('The port is already open.', 'InvalidStateError');
          board.rate = baudRate;
          board.opened += 1;
          this.readable = new ReadableStream({ start: (given) => void (controller = given), cancel: () => void (controller = null) });
          this.writable = new WritableStream({
            write(bytes) {
              if (board.mode === 'boot') boot(bytes);
              else if (board.mode === 'python') prompt(bytes);
              else board.heard += String.fromCharCode(...bytes);
            },
          });
        },
        async close() {
          this.readable = null;
          this.writable = null;
        },
        setSignals: async () => undefined,
        getInfo: () => ({ usbVendorId: 0x2341, usbProductId: 0x0043 }),
        addEventListener: () => undefined,
      };
    };
    Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: async () => makePort() } });
  });
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const text = (id) => page.locator(byId(id)).innerText();
const openTool = async (id) => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId(`tool-entry-${id}`));
  await page.waitForSelector(byId(`card-${id}`));
};
/** Puts a program or a compiled file onto the board of the open circuit. */
const give = (kind, name, content) =>
  page.evaluate(
    ([field, file, value]) => {
      const { session } = window.__NOTREDA_TEST_HOOK__;
      const project = session.getDocument();
      const board = project.components.find((part) => /^board-/.test(part.definitionId));
      const old = project.extensions?.['@notreda/simulation'] ?? {};
      const entry = field === 'firmware' ? { name: file, hex: value } : { name: file, source: value };
      session.dispatch({ type: 'extensions/set', key: '@notreda/simulation', value: { ...old, firmware: {}, [field]: { [board.id]: entry } } });
    },
    [kind, name, content],
  );
const asked = () => JSON.parse(readFileSync(path.join(userDataDir, 'asked.json'), 'utf8'));
const uploaded = () => page.waitForFunction(() => document.querySelector('[data-testid="upload"]')?.dataset.done === 'upload' && document.querySelector('[data-testid="upload"]')?.dataset.busy === '', undefined, { timeout: 60_000 });

test('an Arduino program is compiled by the tools of Arduino and uploaded', async () => {
  await waitForModules(page);
  await page.fill(byId('welcome-wish'), 'potansiyometre ile led parlaklığını ayarla');
  await page.click(byId('welcome-wish-build'));
  await page.waitForSelector(`${byId('proposal')}[data-built="true"]`, { timeout: 30_000 });
  await openTool('upload');
  assert.equal(await page.isDisabled(byId('upload-start')), true);
  await page.click(byId('board-choose'));
  assert.match(await text('board-port'), /Arduino Uno/);
  // The port of this test has no name of its own; the tools want one like COM3.
  await page.click(byId('upload-check'));
  await page.waitForSelector(byId('upload-size'));
  assert.match(await text('upload-size'), /4564 bayt.*%14/);
  assert.deepEqual(asked().at(-1).slice(0, 4), ['compile', '--no-color', '--fqbn', 'arduino:avr:uno']);
});

test('a mistake is shown with its line, a missing library is fetched when the user wants it', async () => {
  await give('sketches', 'hata.ino', 'void setup() {\n  pinMode(13, OUTPUT);\n}\nvoid loop() {\n  digitalWrit(13, HIGH);\n}\n');
  await page.click(byId('upload-check'));
  await page.waitForSelector(`${byId('board-problem')}[data-problem="compile"]`);
  assert.match(await text('board-problem'), /Satır 5.*digitalWrit/);

  await give('sketches', 'servo.ino', '#include <Servo.h>\nServo kol;\nvoid setup() { kol.attach(6); }\nvoid loop() {}\n');
  await page.click(byId('upload-check'));
  await page.waitForSelector(`${byId('board-problem')}[data-problem="header"]`);
  assert.equal(asked().some((entry) => entry[0] === 'lib'), false);
  await page.click(byId('board-install'));
  // It is fetched, and what was tried before is tried again.
  await page.waitForSelector(byId('upload-size'));
  assert.deepEqual(asked().find((entry) => entry[0] === 'lib'), ['lib', 'install', 'Servo']);
});

test('a compiled file goes to the Uno without any tools, page by page', async () => {
  const hex = readFileSync(path.join(import.meta.dirname, '../../fixtures/twin/twin.hex'), 'utf8');
  await give('firmware', 'ikiz.hex', hex);
  await page.waitForSelector(`${byId('upload-program')}[data-kind="hex"]`);
  await page.evaluate(() => (window.__board.mode = 'boot'));
  await page.click(byId('upload-start'));
  await uploaded();
  const flash = await page.evaluate(() => [...window.__board.flash.slice(0, 8)]);
  // The first record of the file begins at address 0.
  const first = /^:10000000([0-9A-F]{32})/m.exec(hex)[1];
  assert.deepEqual(flash, first.match(/../g).slice(0, 8).map((byte) => parseInt(byte, 16)));
});

test('the serial monitor shows what the real board writes and answers it', async () => {
  await page.waitForSelector(byId('board-serial'));
  await page.evaluate(() => {
    window.__board.mode = 'talk';
    window.__board.say('merhaba dunya\r\n');
  });
  await page.waitForFunction(() => /merhaba dunya/.test(document.querySelector('[data-testid="board-serial"]')?.textContent ?? ''));
  await page.fill(byId('board-message'), 'isik ac');
  await page.click(byId('board-send'));
  await page.waitForFunction(() => window.__board.heard === 'isik ac\n');
});

test('a MicroPython program is written into main.py', async () => {
  const source = 'from machine import Pin\nled = Pin(15, Pin.OUT)\nled.on()  # ışık\n';
  await give('sketches', 'main.py', source);
  await page.waitForSelector(`${byId('upload-program')}[data-kind="python"]`);
  await page.evaluate(() => (window.__board.mode = 'python'));
  await page.click(byId('upload-start'));
  await uploaded();
  const written = await page.evaluate(() => new TextDecoder().decode(Uint8Array.from(window.__board.files['main.py'])));
  assert.equal(written, source);
});

test('the model on the bench follows the real board', async () => {
  await give('sketches', 'isik.ino', 'const int POT = A0;\nconst int LED = 9;\nvoid setup() {\n  pinMode(LED, OUTPUT);\n  Serial.begin(57600);\n}\nvoid loop() {\n  analogWrite(LED, analogRead(POT) / 4);\n  delay(20);\n}\n');
  await openTool('twin');
  const pins = await page.locator(`${byId('twin-pins')} tbody tr`).count();
  assert.ok(pins >= 2, `${pins} pins`);
  await page.evaluate(() => (window.__board.mode = 'talk'));
  await page.click(byId('twin-connect'));
  await page.waitForSelector(`${byId('twin')}[data-live="true"]`);
  assert.equal(await page.evaluate(() => window.__board.rate), 57600);
  const led = await page.evaluate(() => {
    const { session } = window.__NOTREDA_TEST_HOOK__;
    return session.getDocument().components.find((part) => part.definitionId === 'led-5mm').id;
  });
  const pin = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="twin-pin-"]')].map((row) => row.dataset.testid.replace('twin-pin-', '')).find((code) => /^\d+$/.test(code)));
  const brightness = () => page.evaluate((id) => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === id)?.quantities.brightness ?? 0, led);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'running', undefined, { timeout: 30_000 });
  await page.waitForTimeout(700);
  assert.ok((await brightness()) < 0.02, 'dark before the board tells anything');
  await page.evaluate((code) => window.__board.say(`\u0002D${code}=1;A14=900\u0003ham metin\r\n`), pin);
  await page.waitForFunction(
    (id) => (window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === id)?.quantities.brightness ?? 0) > 0.05,
    led,
    { timeout: 30_000 },
  );
  assert.match(await text(`twin-pin-${pin}`), /açık/);
  assert.match(await text('twin-pin-A0'), /900/);
  await page.evaluate((code) => window.__board.say(`\u0002D${code}=0\u0003`), pin);
  await page.waitForFunction(
    (id) => (window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === id)?.quantities.brightness ?? 1) < 0.02,
    led,
    { timeout: 30_000 },
  );
  // The project keeps its own program; only the run was led by the board.
  const kept = await page.evaluate(() => Object.values(window.__NOTREDA_TEST_HOOK__.session.getDocument().extensions['@notreda/simulation'].sketches)[0].source);
  assert.match(kept, /analogRead\(POT\)/);
  await page.click(byId('twin-stop'));
  await page.waitForSelector(`${byId('twin')}[data-live="false"]`);
  assert.deepEqual(consoleErrors, []);
});
