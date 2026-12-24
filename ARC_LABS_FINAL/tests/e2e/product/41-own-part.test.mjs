/**
 * End-to-end: a part of one's own. A sensor is described in the form, put on the bench, wired to an Arduino that
 * reads it, and followed into the schematic and the PCB; it stays in the library and in the project that uses it.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createProject, createUserDataDir, drawWire, launchApp, placeFromLibrary, removeDir, settleCamera, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const size = { width: 1440, height: 900 };

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size, view: 'simple' }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const text = (id) => page.locator(byId(id)).innerText();
const project = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
const errors = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.diagnostics.getState().entries.filter((entry) => entry.severity !== 'info').map((entry) => entry.text));
let definitionId;

test('the form says what is missing and saves the part', async () => {
  await createProject(page, 'Kendi parçam');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('library-own-part'));
  await page.click(byId('own-template-empty'));
  await page.fill(byId('own-name'), 'Nem ölçer');
  assert.match(await text('own-problems'), /En az bir davranış/);
  await page.click(byId('own-add-pin'));
  await page.fill(byId('own-pin-2'), 'SIG');
  await page.selectOption(byId('own-role-2'), 'output');
  await page.selectOption(byId('own-add-rule'), 'analog');
  assert.match(await text('own-problems'), /önce yukarıdan bir değer/);
  await page.click(byId('own-add-setting'));
  await page.fill(byId('own-setting-name-0'), 'Nem');
  await page.fill(byId('own-setting-max-0'), '200');
  await page.fill(byId('own-setting-value-0'), '50');
  await page.waitForSelector(`${byId('own-form')}[data-problems="0"]`);
  assert.equal(await page.locator(byId('own-problems')).count(), 0);
  // The mistake of a formula is found while it is typed.
  await page.selectOption(byId('own-add-rule'), 'logic');
  await page.fill(byId('own-rule-1-formula'), 'SIG VE');
  assert.match(await text('own-problems'), /formülü anlaşılmadı/);
  await page.click(byId('own-rule-remove-1'));
  await page.click(byId('view-top'));
  await page.click(byId('own-save-add'));
  await page.waitForFunction(() => /^own\./.test(window.__NOTREDA_ENGINE_PROBE__.state().placing ?? ''));
  await settleCamera(page);
  const bench = await page.locator('.nl-viewport__engine').boundingBox();
  const spot = { x: bench.x + bench.width * 0.6, y: bench.y + bench.height * 0.6 };
  await page.mouse.move(spot.x + 30, spot.y + 20, { steps: 4 });
  await page.mouse.move(spot.x, spot.y, { steps: 6 });
  await page.waitForTimeout(250);
  await page.mouse.click(spot.x, spot.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === 1, undefined, { timeout: 15_000 });
  const [component] = (await project()).components;
  definitionId = component.definitionId;
  assert.match(definitionId, /^own\.[a-z0-9]+\.r1$/);
  assert.equal(component.parameters.s1, 50);
  assert.equal(await page.locator(byId(`library-quick-${definitionId}`)).count(), 1);
});

test('it works in a circuit: an Arduino reads its voltage, also when the value changes', async () => {
  const bench = await page.locator('.nl-viewport__engine').boundingBox();
  const at = (x, y) => ({ x: bench.x + bench.width * x, y: bench.y + bench.height * y });
  await placeFromLibrary(page, 'board-arduino-uno-r3', at(0.25, 0.3));
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  const parts = (await project()).components;
  const [sensor, board] = [parts.find((part) => part.definitionId === definitionId).reference, parts.find((part) => part.definitionId === 'board-arduino-uno-r3').reference];
  await drawWire(page, `${board}.5v`, `${sensor}.p1`);
  await drawWire(page, `${board}.gnd`, `${sensor}.p2`);
  await drawWire(page, `${board}.a0`, `${sensor}.p3`);
  await page.evaluate((reference) => {
    const { session } = window.__NOTREDA_TEST_HOOK__;
    const id = session.getDocument().components.find((part) => part.reference === reference).id;
    session.dispatch({ type: 'extensions/set', key: '@notreda/simulation', value: { sketches: { [id]: { name: 'oku.ino', source: 'void setup() { Serial.begin(9600); }\nvoid loop() { Serial.println(analogRead(A0)); delay(50); }\n' } } } });
    session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'interactive' } });
  }, board);
  await page.click(byId('toolbar-sim-start'));
  const reads = (low, high) =>
    page.waitForFunction(
      ([from, to]) => {
        const states = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().results.at(-1)?.componentStates ?? [];
        const output = states.map((state) => state.quantities.serialOutput).find((value) => typeof value === 'string');
        const last = Number(output?.trim().split(/\s+/).at(-2));
        return last >= from && last <= to;
      },
      [low, high],
      { timeout: 60_000 },
    );
  // 50 of 0 … 200 between 0 V and 5 V: a quarter of the range of the converter.
  await reads(250, 262);
  await page.evaluate((id) => {
    const { session } = window.__NOTREDA_TEST_HOOK__;
    session.dispatch({ type: 'component/set-parameter', componentId: session.getDocument().components.find((part) => part.definitionId === id).id, parameterId: 's1', value: 150 });
  }, definitionId);
  await reads(760, 775);
  await page.click(byId('toolbar-sim-stop'));
});

test('it has a symbol and holes on the PCB, and is still there after a restart', async () => {
  await page.click(byId('tab-schematic'));
  await page.waitForFunction(() => /Nem ölçer/.test(document.querySelector('[data-testid="eda-schematic"]')?.shadowRoot?.textContent ?? ''));
  await page.click(byId('tab-pcb'));
  await page.getByRole('button', { name: 'Karta Aktar' }).click();
  await page.waitForFunction((id) => JSON.stringify(window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb ?? {}).includes(id.replace('own.', 'own.fp.')), definitionId, { timeout: 20_000 });
  await page.click(byId('tab-pcb3d'));
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="eda-pcb3d"]')?.shadowRoot?.querySelector('[data-testid="viewer3d-host"]')?.getAttribute('data-models-loaded') ?? 0) >= 1, undefined, { timeout: 30_000 });
  assert.deepEqual(await errors(), []);
  assert.deepEqual(consoleErrors, []);

  await closeApp(app);
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size, view: 'simple' }));
  // The first project was never saved: when it was already copied aside, the application offers to bring it back.
  const later = page.locator(byId('recovery-later'));
  await later.waitFor({ timeout: 4_000 }).then(() => later.click(), () => undefined);
  await createProject(page, 'İkinci');
  await waitForModules(page);
  await page.waitForSelector(byId(`library-quick-${definitionId}`));
  await page.click(byId('library-own-part'));
  await page.locator('.nl-ownstart li').first().getByRole('button', { name: 'Düzenle' }).click();
  assert.equal(await page.inputValue(byId('own-name')), 'Nem ölçer');
  await page.fill(byId('own-name'), 'Nem ölçer 2');
  await page.click(byId('own-save'));
  await page.waitForSelector(byId(`library-quick-${definitionId.replace('.r1', '.r2')}`));
});
