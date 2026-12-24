/**
 * End-to-end: MicroPython on a Raspberry Pi Pico. The board is taken from the library and wired to an LED, an
 * example is chosen and changed in the editor, the program runs, the debugger halts it in a line, and a mistake is
 * reported with its line.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createProject, createUserDataDir, drawWire, launchApp, placeFromLibrary, removeDir, settleCamera, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const editor = () => page.locator(`${byId('sim-workbench')} textarea`).first();
const serial = () => page.locator(byId('sim-serial-output')).innerText();

test('the example is Python and runs on the Pico', async () => {
  await createProject(page, 'Pico');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('view-top'));
  await settleCamera(page);
  const bench = await page.locator('.nl-viewport__engine').boundingBox();
  const at = (x, y) => ({ x: bench.x + bench.width * x, y: bench.y + bench.height * y });
  await placeFromLibrary(page, 'board-raspberry-pi-pico', at(0.42, 0.42));
  await placeFromLibrary(page, 'resistor-axial', at(0.45, 0.72));
  await placeFromLibrary(page, 'led-5mm', at(0.62, 0.72));
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  const board = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components[0].reference);
  await drawWire(page, `${board}.gp15`, 'R1.1');
  await drawWire(page, 'R1.2', 'D1.anode');
  await drawWire(page, 'D1.cathode', `${board}.gnd`);

  await page.click(byId('tab-simulation'));
  await page.click(byId('sim-tab-mcu'));
  await page.click(byId('sim-code-example-py-blink'));
  const example = await editor().inputValue();
  assert.match(example, /^# .*LED/);
  assert.match(example, /led = Pin\(\d+, Pin\.OUT\)/);
  await editor().press('Control+a');
  await editor().fill(['from machine import Pin', 'import time', '', 'led = Pin(15, Pin.OUT)', 'sayi = 0', '', 'while True:', '    led.on()', '    sayi += 1', '    print(f"tur {sayi}")', '    time.sleep_ms(100)', ''].join('\n'));
  await page.waitForSelector(`${byId('sim-code-check')}[data-state="ok"]`, { timeout: 30_000 });
  await page.click(byId('toolbar-sim-start'));
  await page.waitForFunction(() => (document.querySelector('[data-testid="sim-serial-output"]')?.textContent ?? '').includes('tur 5'), undefined, { timeout: 60_000 });
  await page.waitForFunction(() => {
    const { session, stores } = window.__NOTREDA_TEST_HOOK__;
    const led = session.getDocument().components.find((part) => part.reference === 'D1');
    return (stores.simulation.getState().results.at(-1)?.componentStates?.find((state) => state.componentId === led.id)?.quantities.brightness ?? 0) > 0.02;
  });
});

test('the debugger halts the Python program and shows its variables', async () => {
  await page.click(byId('sim-code-aside-debug'));
  await page.locator('.nl-code__number[data-line="10"]').click();
  await page.waitForSelector(`${byId('sim-debug')}[data-halted="true"][data-line="10"]`, { timeout: 30_000 });
  const value = Number(/\d+/.exec(await page.locator(byId('debug-value-sayi')).innerText().then((text) => text.replace('sayi', '')))[0]);
  assert.ok(value > 5);
  await page.click(byId('debug-over'));
  await page.waitForSelector(`${byId('sim-debug')}[data-line="11"]`);
  await page.click(byId('debug-clear'));
  await page.click(byId('toolbar-sim-stop'));
});

test('mistakes: one in the text, one while it runs', async () => {
  await editor().press('Control+a');
  await editor().fill('from machine import Pin\nwhile True\n    pass\n');
  await page.waitForSelector(`${byId('sim-code-check')}[data-state="error"]`, { timeout: 30_000 });
  assert.match(await page.locator(byId('sim-code-problems')).innerText(), /Satır\s*2[\s\S]*iki nokta/);
  // Enter behind a colon indents by four blanks, as Python wants it.
  await editor().press('Control+a');
  await editor().pressSequentially('import time\nfor i in range(3):');
  await editor().press('Enter');
  await editor().pressSequentially('print(sicaklik)');
  assert.match(await editor().inputValue(), /range\(3\):\n {4}print/);
  await page.waitForSelector(`${byId('sim-code-check')}[data-state="ok"]`, { timeout: 30_000 });
  await page.click(byId('toolbar-sim-start'));
  await page.click(byId('sim-code-aside-serial'));
  await page.waitForFunction(() => (document.querySelector('[data-testid="sim-serial-output"]')?.textContent ?? '').includes("name 'sicaklik' isn't defined"), undefined, { timeout: 60_000 });
  assert.match(await serial(), /Traceback[\s\S]*line 3, in <module>/);
  assert.match(await page.locator(byId('sim-code-problems')).innerText(), /Satır 3: NameError/);
  await page.click(byId('toolbar-sim-stop'));
  assert.deepEqual(consoleErrors, []);
});
