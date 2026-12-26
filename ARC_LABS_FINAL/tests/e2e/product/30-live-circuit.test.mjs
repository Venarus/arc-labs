/**
 * End-to-end: the circuit that lives - on the sheet, on the bench and on the board.
 *
 *  - the simple schematic works the way Proteus does: "P" picks parts into a list, they are placed and
 *    wired, the circuit runs on the sheet and shows levels, currents and probes;
 *  - the simple board editor leads through four steps, and the 3D board comes apart in layers;
 *  - the bench shows currents and heat; an overloaded LED burns, says why and is replaced;
 *  - "What is wrong with my circuit?" finds a short circuit, shows it and takes the wire out.
 */
import { after, before, test } from 'node:test';
import { assert, byId, closeApp, createProject, createUserDataDir, editorPointToClient, launchApp, openSample, removeDir, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();

const benchReady = async () => {
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
};
const project = (read, argument) => page.evaluate(([source, value]) => new Function('project', 'value', `return (${source})(project, value)`)(window.__NOTREDA_TEST_HOOK__.session.getDocument(), value), [read.toString(), argument]);
const setParameter = (reference, parameterId, value) =>
  page.evaluate(
    ([name, parameter, next]) => {
      const { session } = window.__NOTREDA_TEST_HOOK__;
      const component = session.getDocument().components.find((entry) => entry.reference === name);
      session.dispatch({ type: 'component/set-parameter', componentId: component.id, parameterId: parameter, value: next });
    },
    [reference, parameterId, value],
  );
const simulationStatus = (status) => page.waitForFunction((wanted) => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === wanted, status, { timeout: 30_000 });

const start = async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 860 }, view: 'simple' }));
};

before(start);

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('The simple sheet: parts are picked with P, placed and wired', { timeout: 120_000 }, async () => {
  await createProject(page, 'Canlı şema');
  await benchReady();
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('schematic-workspace')}[data-layout="simple"]`);
  const pick = async (search, definitionId) => {
    await page.click(byId('parts-pick'));
    await page.fill(byId('picker-search'), search);
    await page.click(byId(`picker-item-${definitionId}`));
    await page.click(byId('picker-take'));
    await page.waitForSelector(byId('part-picker'), { state: 'detached' });
  };
  await pick('9V', 'battery-9v');
  const first = await editorPointToClient(page, 'schematic', { x: 100, y: 90 });
  await page.mouse.move(first.x, first.y, { steps: 4 });
  await page.mouse.click(first.x, first.y);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === 1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(`${byId('parts-list')} li`).count() > 0, true, 'the parts list holds what was picked');
  assert.equal(await project((document) => document.components[0].definitionId), 'battery-9v');
  // The overview is drawn with the first part, after the list.
  await page.waitForSelector(byId('sheet-overview'));
});

test('The circuit runs on the sheet: levels, probe and paper', { timeout: 120_000 }, async () => {
  assert.deepEqual(consoleErrors, []);
  await closeApp(app);
  await start();
  await openSample(page, 'led-buton');
  await benchReady();
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('schematic-workspace')}[data-layout="simple"]`);
  assert.equal(await page.locator(byId('schematic-transport')).getAttribute('data-status'), 'ready');
  await page.click(byId('schematic-run'));
  await simulationStatus('running');
  await setParameter('SW1', 'pressed', true);
  await page.waitForFunction(() => {
    const { results } = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState();
    return Math.max(0, ...(results.at(-1)?.pinCurrents ?? []).map((entry) => Math.abs(entry.values.at(-1)))) > 0.003;
  });
  const before = await page.locator(byId('live-voltageColors')).getAttribute('aria-pressed');
  await page.click(byId('live-voltageColors'));
  assert.notEqual(await page.locator(byId('live-voltageColors')).getAttribute('aria-pressed'), before);
  await page.click(byId('schematic-stop'));
  await simulationStatus('stopped');
  await page.click(byId('paper-switch'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.ui.schematicPaper === 'dark');
  await page.click(byId('paper-switch'));
});

test('The simple board editor: placing, tracks, check, 3D board in layers', { timeout: 120_000 }, async () => {
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(byId('pcb-workspace'));
  for (const step of ['autoplace-start', 'autoroute-start', 'drc-run', 'show-3d']) assert.equal(await page.locator(byId(step)).count(), 1, step);
  await page.click(byId('autoplace-start'));
  await page.waitForSelector(`${byId('show-3d')}:not([disabled])`);
  await page.click(byId('show-3d'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().workspace === 'pcb3d');
  const slider = page.locator(byId('view-explode'));
  await slider.waitFor();
  await slider.fill('0.6');
  assert.equal(await slider.inputValue(), '0.6');
  await page.waitForTimeout(700);
  await page.screenshot({ path: '.tmp/ux/patlatma.png' });
});

test('Currents and heat on the bench; an overloaded LED burns and is replaced', { timeout: 120_000 }, async () => {
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'interactive' } }));
  await setParameter('SW1', 'pressed', true);
  await page.click(byId('toolbar-sim-start'));
  await simulationStatus('running');
  await page.waitForSelector(byId('live-layers'));
  assert.equal(await page.locator(byId('layer-currents')).getAttribute('aria-pressed'), 'true');
  await page.click(byId('layer-heat'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.ui.showHeat === true);
  assert.equal(await page.locator(byId('burnt-notice')).count(), 0, 'nothing burns at the right resistor');
  await setParameter('R1', 'resistance', 10);
  await page.waitForSelector(byId('burnt-notice'), { timeout: 30_000 });
  assert.match(await page.locator(byId('burnt-notice')).textContent(), /Ω/, 'the notice names the resistor that helps');
  await setParameter('R1', 'resistance', 390);
  await page.click(byId('burnt-repair'));
  await page.waitForSelector(byId('burnt-notice'), { state: 'detached' });
  await page.waitForTimeout(1200);
  assert.equal(await page.locator(byId('burnt-notice')).count(), 0, 'the new LED lives with the right resistor');
  await page.click(byId('toolbar-sim-stop'));
});

test('"What is wrong with my circuit?" finds a short circuit and takes the wire out', { timeout: 60_000 }, async () => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId('tool-entry-advisor'));
  await page.waitForSelector(byId('advisor-clear'));
  const wires = await page.evaluate(() => {
    const { session } = window.__NOTREDA_TEST_HOOK__;
    const battery = session.getDocument().components.find((entry) => /battery/.test(entry.definitionId));
    const nets = session.getDocument().nets.filter((net) => net.pins.some((pin) => pin.componentId === battery.id));
    const [plus, minus] = nets.map((net) => net.pins.find((pin) => pin.componentId === battery.id));
    const known = session.getDocument().wires.length;
    session.dispatch({ type: 'connectivity/connect', from: plus, to: minus });
    return known;
  });
  await page.waitForSelector(`${byId('advisor-finding')}[data-code="short-circuit"]`);
  await page.click(`${byId('advisor-finding')}[data-code="short-circuit"] ${byId('advisor-show')}`);
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection?.kind), 'component');
  await page.click(`${byId('advisor-finding')}[data-code="short-circuit"] ${byId('advisor-fix')}`);
  await page.waitForSelector(byId('advisor-clear'));
  assert.equal(await project((document) => document.wires.length), wires);
  await page.click(byId('card-advisor-close'));
  assert.equal(await page.locator(byId('card-advisor')).count(), 0);
  assert.deepEqual(consoleErrors, []);
});
