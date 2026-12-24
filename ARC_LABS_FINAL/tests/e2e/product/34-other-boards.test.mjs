/**
 * End-to-end: boards other than the Uno, from the library to the running program.
 *
 * Each board is taken from the library and wired to an LED with the mouse, its program is typed into the
 * editor and started: the serial monitor shows what the program of this board prints - with functions only
 * this board has - and the LED on the bench lights.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createProject, createUserDataDir, drawWire, launchApp, placeFromLibrary, removeDir, settleCamera, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1600, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const BOARDS = [
  {
    id: 'board-esp32-devkitc',
    name: 'ESP32',
    pin: 'gpio23',
    ground: 'gnd',
    source: [
      'void setup() {',
      '  Serial.begin(115200);',
      '  ledcAttach(23, 5000, 8);',
      '  ledcWrite(23, 200);',
      '  Serial.println("ESP32 hazir");',
      '}',
      'void loop() {',
      '  Serial.println(ledcRead(23));',
      '  delay(200);',
      '}',
    ],
    prints: ['ESP32 hazir', '200'],
  },
  {
    id: 'board-raspberry-pi-pico',
    name: 'Pico',
    pin: 'gp15',
    ground: 'gnd',
    source: [
      'void setup() {',
      '  Serial.begin(115200);',
      '  analogReadResolution(12);',
      '  pinMode(15, OUTPUT);',
      '  digitalWrite(15, HIGH);',
      '  Serial.println("Pico hazir");',
      '}',
      'void loop() {',
      '  Serial.println(rp2040.f_cpu() / 1000000);',
      '  delay(200);',
      '}',
    ],
    prints: ['Pico hazir', '125'],
  },
  {
    id: 'board-arduino-mega-2560',
    name: 'Mega',
    pin: 'd44',
    ground: 'gnd',
    source: [
      'void setup() {',
      '  Serial.begin(9600);',
      '  pinMode(44, OUTPUT);',
      '  analogWrite(44, 220);',
      '  Serial.println("Mega hazir");',
      '}',
      'void loop() {',
      '  Serial.println(A15);',
      '  delay(200);',
      '}',
    ],
    prints: ['Mega hazir', '69'],
  },
];

for (const board of BOARDS) {
  test(`${board.name}: placed, wired, programmed and running`, { timeout: 240_000 }, async () => {
    if (await page.locator(byId('welcome-screen')).count()) await createProject(page, board.name);
    else {
      await page.keyboard.press('Control+n');
      const discard = page.locator(byId('unsaved-discard'));
      await Promise.race([discard.waitFor().then(() => discard.click()), page.waitForSelector(byId('dialog-project-name'))]).catch(() => undefined);
      await page.fill(byId('dialog-project-name'), board.name);
      await page.click(byId('dialog-submit'));
    }
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    await page.click(byId('tab-design3d'));
    await page.click(byId('view-top'));
    await settleCamera(page);
    const bench = await page.locator('.nl-viewport__engine').boundingBox();
    const at = (x, y) => ({ x: bench.x + bench.width * x, y: bench.y + bench.height * y });
    await placeFromLibrary(page, board.id, at(0.42, 0.42));
    await placeFromLibrary(page, 'resistor-axial', at(0.45, 0.72));
    await placeFromLibrary(page, 'led-5mm', at(0.62, 0.72));
    await page.click(byId('view-zoom-fit'));
    await settleCamera(page);
    const references = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.map((part) => part.reference));
    const boardName = references[0];
    // 330 Ω, so that the LED lights also from 3.3 V.
    await page.evaluate(() => {
      const { session } = window.__NOTREDA_TEST_HOOK__;
      const resistor = session.getDocument().components.find((part) => part.reference === 'R1');
      session.dispatch({ type: 'component/set-parameter', componentId: resistor.id, parameterId: 'resistance', value: 330 });
    });
    const boardPin = await page.evaluate(([reference, wanted]) => {
      const { session, stores } = window.__NOTREDA_TEST_HOOK__;
      const part = session.getDocument().components.find((entry) => entry.reference === reference);
      const pins = stores.library.getState().byId.get(part.definitionId).pins.map((pin) => pin.id);
      return Object.fromEntries(wanted.map((name) => [name, pins.find((id) => id.toLowerCase() === name) ?? pins.find((id) => id.toLowerCase().startsWith(name)) ?? null]));
    }, [boardName, [board.pin, board.ground]]);
    assert.ok(boardPin[board.pin] && boardPin[board.ground], JSON.stringify(boardPin));
    await drawWire(page, `${boardName}.${boardPin[board.pin]}`, 'R1.1');
    await drawWire(page, 'R1.2', 'D1.anode');
    await drawWire(page, 'D1.cathode', `${boardName}.${boardPin[board.ground]}`);

    await page.click(byId('tab-simulation'));
    await page.click(byId('sim-tab-mcu'));
    const start = page.locator(byId('sim-code-empty'));
    await start.waitFor({ timeout: 30_000 });
    await start.click();
    const editor = page.locator(`${byId('sim-workbench')} textarea`).first();
    await editor.press('Control+a');
    await editor.fill(board.source.join('\n'));
    await page.waitForSelector(`${byId('sim-code-check')}[data-state="ok"]`, { timeout: 30_000 });
    await page.click(byId('toolbar-sim-start'));
    await page.click(byId('sim-tab-serial'));
    for (const text of board.prints) {
      await page.waitForFunction((expected) => (document.querySelector('[data-testid="sim-serial-output"]')?.textContent ?? '').includes(expected), text, { timeout: 90_000 });
    }
    // The LED of the circuit lights: its current is that of 330 Ω, not a leak.
    await page.waitForFunction(
      () => {
        const hook = window.__NOTREDA_TEST_HOOK__;
        const led = hook.session.getDocument().components.find((part) => part.reference === 'D1');
        return (hook.stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === led.id)?.quantities.brightness ?? 0) > 0.05;
      },
      undefined,
      { timeout: 60_000 },
    );
    await page.click(byId('toolbar-sim-stop'));
    assert.deepEqual(consoleErrors, []);
  });
}
