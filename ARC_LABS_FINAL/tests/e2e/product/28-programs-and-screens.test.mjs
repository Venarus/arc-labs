/**
 * End-to-end: a program is written, corrected and run in the code panel, and what the parts show is
 * seen where the user looks for it - on the small screens over the bench and in the "Ekranlar" panel.
 *
 * The circuits are the two larger examples. Expected values come from physics and from the sketch of
 * the example: a distance of 20 cm must be shown as 20, an LED that the sketch switches on must carry
 * current. Values are changed the way a user changes them, on the control cards, while the circuit runs.
 */
import { test } from 'node:test';
import { assert, byId, closeApp, commitField, createUserDataDir, launchApp, openSample, removeDir, screenshot, waitForModules } from '../harness.mjs';

async function withExample(id, body) {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1600, height: 950 } });
  try {
    await openSample(page, id);
    await waitForModules(page);
    await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
    await page.click(byId('tab-simulation'));
    await page.waitForSelector(byId('sim-workbench'));
    await body(page);
    const problems = await page.evaluate(() =>
      window.__NOTREDA_TEST_HOOK__.stores.diagnostics
        .getState()
        .entries.filter((entry) => entry.severity === 'error')
        .map((entry) => `${entry.text} ${entry.detail ?? ''}`),
    );
    assert.deepEqual(problems, [], `${id}: no problem is reported`);
    assert.deepEqual(consoleErrors, [], `${id}: no console error`);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
}

/** What the parts of the running circuit report now, by reference. */
const quantities = (page) =>
  page.evaluate(() => {
    const hook = window.__NOTREDA_TEST_HOOK__;
    const references = new Map(hook.session.getDocument().components.map((component) => [component.id, component.reference]));
    const { results } = hook.stores.simulation.getState();
    return Object.fromEntries((results.at(-1)?.componentStates ?? []).map((state) => [references.get(state.componentId), state.quantities]));
  });

/** Polls the running circuit until the check holds; fails with what was reported last. */
async function until(page, what, check) {
  const deadline = Date.now() + 90_000;
  let last = {};
  while (Date.now() < deadline) {
    last = await quantities(page);
    if (check(last)) return last;
    await page.waitForTimeout(100);
  }
  throw new Error(`${what} did not happen: ${JSON.stringify(last).slice(0, 1500)}`);
}

const DIGITS = { abcdef: 0, bc: 1, abdeg: 2, abcdg: 3, bcfg: 4, acdfg: 5, acdefg: 6, abc: 7, abcdefg: 8, abcdfg: 9 };

/** The number on a four-digit display, read from its lit segments; null while a digit is no number. */
function shownNumber(display) {
  const digits = [1, 2, 3, 4].map((digit) => [...'abcdefg'].filter((segment) => (display?.[`segment_${digit}${segment}`] ?? 0) > 0.1).join(''));
  const lit = digits.filter((segments) => segments !== '');
  return lit.length > 0 && lit.every((segments) => segments in DIGITS) ? Number(lit.map((segments) => DIGITS[segments]).join('')) : null;
}

const lit = (states, reference) => (states[reference]?.brightness ?? 0) > 0.3;
const near = (value, wanted, tolerance) => value !== null && Math.abs(value - wanted) <= tolerance;

test('the parking sensor shows the distance that is set while it runs', async () => {
  await withExample('park-sensoru', async (page) => {
    await page.click(byId('sim-tab-mcu'));
    assert.match(await page.inputValue(byId('sim-code-editor')), /^\/\/ Park sensörü/);
    await page.click(byId('sim-run'));

    // Half a metre: yellow. The sound takes 58 µs per centimetre in the sketch, the air of the model 58.3.
    const far = await until(page, 'a reading of 50 cm', (states) => near(shownNumber(states.DS1), 50, 1) && lit(states, 'D2'));
    assert.deepEqual([lit(far, 'D1'), lit(far, 'D2'), lit(far, 'D3')], [false, true, false]);

    await page.click(byId('sim-tab-controls'));
    await commitField(page, 'sim-control-A1-distance-value', '0.2');
    const close = await until(page, 'a reading of 20 cm', (states) => near(shownNumber(states.DS1), 20, 1) && lit(states, 'D3'));
    assert.deepEqual([lit(close, 'D1'), lit(close, 'D2'), lit(close, 'D3')], [false, false, true]);
    await until(page, 'the beep', (states) => states.BZ1?.buzzerActive === true);

    // The display is on the bench, in the dock over it and in the panel.
    assert.equal(await page.locator(byId('screen-dock-DS1')).count(), 1);
    await page.click(byId('sim-tab-screens'));
    await page.waitForSelector(byId('sim-screen-DS1'));
    assert.equal(await page.getAttribute(byId('viewport'), 'data-engine'), 'ready');
    await screenshot(page, 'urun-70-park-sensoru');
    await page.click(byId('sim-stop'));
  });
});

test('a mistake in the program is named with its line; the corrected program runs; a program is written from the wiring', async () => {
  await withExample('park-sensoru', async (page) => {
    await page.click(byId('sim-tab-mcu'));
    await page.fill(byId('sim-code-editor'), 'void setup() {\n  pinMode(4, OUTPUT)\n  digitalWrite(4, HIGH);\n}\n\nvoid loop() {}\n');
    const problems = page.locator(byId('sim-code-problems'));
    await problems.waitFor();
    assert.match(await problems.innerText(), /";" bekleniyordu/);
    assert.match(await problems.innerText(), /[23]/);

    await page.fill(byId('sim-code-editor'), 'void setup() {\n  pinMode(4, OUTPUT);\n  digitalWrite(4, HIGH);\n}\n\nvoid loop() {}\n');
    await problems.waitFor({ state: 'detached' });
    await page.click(byId('sim-code-run'));
    const states = await until(page, 'the green LED', (current) => lit(current, 'D1'));
    assert.deepEqual([lit(states, 'D2'), lit(states, 'D3')], [false, false]);
    await page.click(byId('sim-stop'));

    await page.click(byId('sim-code-examples'));
    await page.click(byId('sim-code-from-circuit'));
    const written = await page.inputValue(byId('sim-code-editor'));
    // Every part on the pins of the board is in it, with the pins it is wired to.
    for (const part of [/A1 \(.*trig → 9, echo → 10/, /D1 \(.*anode → 4/, /BZ1 \(.*→ 8/, /DS1 \(.*clk → 2, dio → 3/]) assert.match(written, part);
    await page.waitForTimeout(800);
    assert.equal(await problems.count(), 0, 'the program written from the wiring compiles');
    await page.click(byId('sim-code-run'));
    await until(page, 'digits on the display', (current) => shownNumber(current.DS1) !== null);
    await page.click(byId('sim-stop'));
  });
});

test('the smart station: display, ring, servo, warning light and buzzer follow the controls', async () => {
  await withExample('akilli-istasyon', async (page) => {
    await page.click(byId('sim-run'));
    await until(page, 'the servo in the middle', (states) => near(states.M1?.positionDeg ?? null, 90, 3));
    // The display and the ring are lit on the bench.
    await page.waitForSelector(`${byId('viewport')} [data-screens="2/2"]`, { timeout: 60_000 });
    const start = await quantities(page);
    assert.equal(lit(start, 'D1'), false, '25 °C is below the limit of the sketch');
    assert.equal(start.BZ1?.buzzerActive, false);

    await page.click(byId('sim-tab-controls'));
    await commitField(page, 'sim-control-U1-temperature-value', '35');
    await commitField(page, 'sim-control-RV1-position-value', '1');
    await until(page, 'the servo at its end', (states) => near(states.M1?.positionDeg ?? null, 180, 3));
    await until(page, 'the warning light above 30 °C', (states) => lit(states, 'D1'));

    await page.click(byId('sim-control-SW1-pressed'));
    const pressed = await until(page, 'the buzzer', (states) => states.BZ1?.buzzerActive === true);
    assert.ok(near(pressed.BZ1.buzzerFrequency, 1000, 20), `the sketch plays 1 kHz (${pressed.BZ1.buzzerFrequency} Hz)`);
    await page.click(byId('sim-control-SW1-pressed'));
    await until(page, 'silence', (states) => states.BZ1?.buzzerActive === false);

    await page.click(byId('sim-tab-screens'));
    for (const reference of ['DS1', 'DS2']) assert.equal(await page.locator(byId(`sim-screen-${reference}`)).count(), 1, reference);
    for (const reference of ['M1', 'BZ1', 'D1']) assert.equal(await page.locator(byId(`sim-activity-${reference}`)).count(), 1, reference);
    await screenshot(page, 'urun-71-akilli-istasyon');
    await page.click(byId('sim-stop'));
  });
});
