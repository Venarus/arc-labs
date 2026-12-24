/**
 * End-to-end: the simple view, which a new user sees first.
 *
 *  - an empty bench offers three ways to begin, the most used parts are pictures, and one line
 *    names the next step until the circuit ran;
 *  - a battery, a resistor and an LED are placed, wired and run with nothing but the controls of
 *    this view, and the LED lights with the computed current;
 *  - there is one button that starts the circuit, no tab lies outside the strip, and the values of
 *    a part stand in a card that goes with the selection;
 *  - the detailed view is one click away, shows everything, and the choice is remembered;
 *  - nothing overlaps or is cut off on small windows and in English.
 */
import { after, before, test } from 'node:test';
import {
  assert,
  byId,
  closeApp,
  componentOf,
  createProject,
  createUserDataDir,
  drawWire,
  launchApp,
  middle,
  openSample,
  pinPage,
  removeDir,
  screenshot,
  settleCamera,
  setWindowSize,
  waitForModules,
} from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const SIZE = { width: 1440, height: 860 };

const start = async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: SIZE, view: 'simple' }));
};
const benchReady = async () => {
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
};

before(start);

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const count = (id) => page.locator(byId(id)).count();
const step = async () => ((await count('next-step')) === 0 ? null : page.locator(byId('next-step')).getAttribute('data-step'));
const waitForStep = (name) => page.waitForSelector(`${byId('next-step')}[data-step="${name}"]`);

/** Places a part of the quick list with the mouse: click its picture, click the bench. */
async function placeQuick(definitionId, point) {
  const before = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length);
  await page.click(byId(`library-quick-${definitionId}`));
  await page.waitForFunction((id) => window.__NOTREDA_ENGINE_PROBE__.state().placing === id, definitionId);
  await page.mouse.move(point.x + 30, point.y + 20, { steps: 4 });
  await page.mouse.move(point.x + 1, point.y, { steps: 6 });
  await page.waitForTimeout(250);
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction((known) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === known + 1, before);
}

/** Controls that are cut off by the window, and pairs of floating panels of the bench that cover each other. */
const layoutProblems = () =>
  page.evaluate(() => {
    const visible = (element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    };
    const problems = [];
    for (const element of document.querySelectorAll('.nl-toolbar button, .nl-statusbar button, .nl-viewport button, .nl-inspector button, .nl-sim-sidebar button, .nl-sim-tabs button')) {
      if (!visible(element)) continue;
      const box = element.getBoundingClientRect();
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5 || box.top < -0.5 || box.bottom > window.innerHeight + 0.5) problems.push(`outside the window: ${element.dataset.testid ?? element.textContent}`);
    }
    const floating = ['.nl-viewport__tools', '.nl-viewport__camera', '.nl-startcard', '.nl-nextstep', '.nl-inspector', '.nl-screendock__cards']
      .map((selector) => ({ selector, element: document.querySelector(selector) }))
      .filter(({ element }) => element && visible(element));
    for (const [index, a] of floating.entries()) {
      for (const b of floating.slice(index + 1)) {
        const first = a.element.getBoundingClientRect();
        const second = b.element.getBoundingClientRect();
        if (Math.min(first.right, second.right) - Math.max(first.left, second.left) > 1 && Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 1) problems.push(`${a.selector} covers ${b.selector}`);
      }
    }
    const toolbar = document.querySelector('.nl-toolbar');
    if (toolbar.scrollWidth > toolbar.clientWidth + 1) problems.push('the toolbar is wider than the window');
    const status = document.querySelector('.nl-statusbar');
    if (status.scrollWidth > status.clientWidth + 1) problems.push('the status bar is wider than the window');
    return problems;
  });

test('a new user meets the simple view: three ways to begin, pictures of the usual parts, one run button', async () => {
  await createProject(page, 'İlk Devrem');
  await benchReady();
  await page.waitForSelector(byId('bench-empty-hint'));
  for (const id of ['start-breadboard', 'start-arduino', 'start-example']) assert.equal(await page.locator(byId(id)).isEnabled(), true, id);
  assert.equal(await page.locator('[data-testid^="library-quick-"]').count(), 12);
  const missing = await page.locator('.nl-quickpart__picture > img').evaluateAll((pictures) => pictures.filter((picture) => !picture.complete || picture.naturalWidth === 0).length);
  assert.equal(missing, 0, 'every part of the quick list shows its picture');
  assert.equal(await page.locator('.nl-quickpart__picture > img').count(), 12);

  const cut = await page.locator('.nl-quickpart__name').evaluateAll((names) => names.filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent));
  assert.deepEqual(cut, [], 'no name of the quick list is cut off');

  // One button starts the circuit; the expert controls are folded away, not gone.
  assert.equal(await count('toolbar-sim-start'), 1);
  for (const id of ['toolbar-sim-pause', 'toolbar-sim-stop', 'right-panel', 'right-rail', 'bottom-panel', 'library-filter-all', 'tool-pan', 'view-grid', 'status-modules', 'status-fps']) assert.equal(await count(id), 0, id);
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().settings.simulation.analysis), 'interactive', 'a new circuit runs live');
  assert.deepEqual(await layoutProblems(), []);
  await screenshot(page, 'urun-80-sade-bos-tezgah');
});

test('a circuit is built and run with the controls of the simple view alone; one line names the next step', async () => {
  await page.click(byId('start-breadboard'));
  await waitForStep('parts');
  assert.equal(await count('bench-empty-hint'), 0);
  await page.click(byId('view-top'));
  await settleCamera(page);
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);

  await placeQuick('resistor-axial', middle(await pinPage(page, 'BB1.e4'), await pinPage(page, 'BB1.e8')));
  await waitForStep('wire');
  await placeQuick('led-5mm', middle(await pinPage(page, 'BB1.c8'), await pinPage(page, 'BB1.c9')));
  const corner = await pinPage(page, 'BB1.a1');
  await placeQuick('battery-9v', { x: corner.x - 150, y: corner.y + 60 });
  assert.equal(await step(), 'wire', 'leads in the holes are not wires the user drew');

  // The hint takes up the tool itself.
  await page.click(byId('next-step-wire'));
  assert.equal(await page.locator(byId('tool-wire')).getAttribute('aria-pressed'), 'true');
  await drawWire(page, 'BT1.pos', 'BB1.a4');
  await waitForStep('run');
  assert.equal(await count('right-panel'), 1, 'the wire tool was put down: the card of the new wire is shown');
  assert.equal(await count('prop-wire-kind'), 0);
  await drawWire(page, 'BT1.neg', 'BB1.a9');
  await page.keyboard.press('Escape');
  await page.click(byId('view-isometric'));
  await settleCamera(page);
  assert.equal(await page.locator(byId('toolbar-sim-start')).evaluate((button) => button.classList.contains('is-next')), true, 'the run button draws the eye');
  await screenshot(page, 'urun-81-sade-siradaki-adim');

  await page.click(byId('toolbar-sim-start'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().results.length > 0, undefined, { timeout: 30_000 });
  await page.waitForSelector(byId('next-step'), { state: 'detached' });
  const led = await componentOf(page, 'D1');
  await page.waitForFunction(
    (id) => {
      const results = window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().results;
      const state = results[results.length - 1]?.componentStates?.find((entry) => entry.componentId === id);
      return (state?.quantities?.brightness ?? 0) > 0.1;
    },
    led.id,
    { timeout: 15_000 },
  );
  // While it runs there is one button to pause and one to stop, and none to start.
  assert.deepEqual([await count('toolbar-sim-start'), await count('toolbar-sim-pause'), await count('toolbar-sim-stop')], [0, 1, 1]);
  await page.click(byId('toolbar-sim-stop'));
  await page.waitForSelector(byId('toolbar-sim-start'));
  assert.equal(await page.locator(byId('status-problems')).getAttribute('data-level'), 'none');
});

test('the values of a part stand in a card over the bench that comes and goes with the selection', async () => {
  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-R1'));
  await page.waitForSelector(byId('right-panel'));
  assert.match(await page.locator('.nl-inspector__title').innerText(), /Direnç/);
  assert.equal(await page.locator(byId('properties-heading')).innerText(), 'R1');
  assert.equal(await count('prop-reference'), 0, 'technical details are folded');
  await page.click(byId('prop-details'));
  await page.waitForSelector(byId('prop-pins'));
  await page.click(byId('prop-details'));

  const turned = (await componentOf(page, 'R1')).transform.rotation.y;
  await page.click(byId('outline-component-BT1'));
  const before = (await componentOf(page, 'BT1')).transform.rotation.y;
  await page.click(byId('prop-rotate'));
  await page.waitForFunction((angle) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.rotation.y !== angle, before);
  assert.equal((await componentOf(page, 'R1')).transform.rotation.y, turned, 'only the selected part turns');
  await page.click(byId('toolbar-undo'));

  await page.click(byId('outline-component-D1'));
  assert.deepEqual(await layoutProblems(), []);
  await screenshot(page, 'urun-82-sade-ozellik-karti');
  await page.click(byId('right-collapse'));
  assert.equal(await count('right-panel'), 0);
  assert.equal(await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().selection), null);
  await page.click(byId('left-tab-library'));
});

test('the simulation workspace has five tabs at most and one menu for the instruments', async () => {
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-workbench'));
  const tabs = () => page.locator('.nl-sim-tabs [role="tab"]').evaluateAll((items) => items.map((item) => item.dataset.testid));
  // No board on the bench: no code.
  assert.deepEqual(await tabs(), ['sim-tab-controls', 'sim-tab-screens', 'sim-tab-results', 'sim-tab-plot', 'sim-tab-instruments']);
  assert.equal(await count('sim-tabs-next'), 0, 'every tab is in view');
  assert.equal(await count('sim-run'), 0, 'the toolbar has the one run button');

  await page.click(byId('sim-tab-instruments'));
  await page.click('[role="menu"] >> text=Osiloskop');
  await page.waitForSelector(`${byId('sim-workbench')}[data-tab="oscilloscope"]`);
  assert.match(await page.locator(byId('sim-tab-instruments')).innerText(), /Osiloskop/);

  // How the circuit is computed is there on request.
  assert.equal(await count('sim-analysis-type'), 0);
  await page.click(byId('sim-analysis-toggle'));
  await page.waitForSelector(byId('sim-analysis-type'));
  await page.click(byId('sim-analysis-toggle'));
  assert.deepEqual(await layoutProblems(), []);
});

test('the messages open from the status bar', async () => {
  await page.click(byId('status-problems'));
  await page.waitForSelector(`${byId('bottom-panel')}[data-open="true"]`);
  await page.click(byId('status-problems'));
  assert.equal(await count('bottom-panel'), 0);
});

test('the detailed view is one click away, keeps the project as it is, and is remembered', async () => {
  const document_ = () => page.evaluate(() => JSON.stringify(window.__NOTREDA_TEST_HOOK__.session.getDocument()));
  const before = await document_();
  await page.click(byId('view-mode-full'));
  for (const id of ['toolbar-sim-pause', 'right-panel', 'bottom-panel', 'sim-run', 'sim-tab-oscilloscope', 'sim-tab-serial', 'tool-pan', 'view-grid', 'status-modules', 'library-filter-all']) await page.waitForSelector(byId(id));
  assert.equal(await document_(), before, 'the view changes nothing in the project');
  assert.equal(await count('library-quick'), 0);

  await page.waitForFunction(() => window.notreda.settings.get().then((result) => result.ok && result.value.ui.mode === 'full'));
  await closeApp(app);
  await start();
  await openSample(page, 'park-sensoru');
  await benchReady();
  assert.equal(await count('status-modules'), 1, 'the choice is remembered');
  await page.click(byId('menu-view'));
  await page.click(byId('menuitem-view-simple'));
  await page.waitForSelector(byId('status-problems'));
  assert.equal(await count('status-modules'), 0);
});

test('a circuit with a board shows its code; nothing overlaps on small windows and in English', async () => {
  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-D1'));
  await page.click(byId('left-tab-library'));
  await page.click(byId('toolbar-sim-start'));
  await page.waitForSelector('.nl-screendock__card');
  assert.deepEqual(await layoutProblems(), [], 'the card of the part and the screens stand side by side');
  await page.click(byId('tab-simulation'));
  await page.waitForSelector(byId('sim-tab-mcu'));
  await page.waitForSelector(byId('sim-code-live'));
  assert.equal(await count('sim-code-stop'), 0, 'the toolbar stops the circuit');
  assert.equal(await count('sim-code-run'), 0);
  await page.click(byId('right-collapse'));
  await screenshot(page, 'urun-83-sade-simulasyon');

  // A program that was changed while the board runs is loaded from the editor; stopped, the one run button does it.
  const editor = page.locator(`${byId('sim-workbench')} textarea`).first();
  await editor.press('Control+End');
  await editor.pressSequentially('\n// deneme');
  await page.waitForSelector(byId('sim-code-run'));
  await page.click(byId('toolbar-sim-stop'));
  await page.waitForSelector(byId('toolbar-sim-start'));
  await page.waitForSelector(byId('sim-code-run'), { state: 'detached' });
  await page.click(byId('toolbar-sim-start'));
  await page.waitForSelector(byId('sim-code-live'));
  const sketches = await page.evaluate(() => JSON.stringify(window.__NOTREDA_TEST_HOOK__.session.getDocument().extensions));
  assert.ok(sketches.includes('// deneme'), 'the edited program is what was started');
  await page.click(byId('toolbar-sim-stop'));

  for (const language of ['tr', 'en']) {
    await page.evaluate((value) => window.notreda.settings.update({ language: value }), language);
    await page.click(byId('menu-file'));
    await page.click(byId('menuitem-settings'));
    await page.selectOption(byId('settings-language'), language);
    await page.keyboard.press('Escape');
    for (const [width, height] of [[1040, 680], [1180, 720], [1366, 768]]) {
      await setWindowSize(app, page, width, height);
      for (const workspace of ['design3d', 'simulation']) {
        await page.click(byId(`tab-${workspace}`));
        await page.waitForTimeout(200);
        assert.deepEqual(await layoutProblems(), [], `${language} ${width}x${height} ${workspace}`);
        if (workspace === 'simulation') assert.equal(await count('sim-tabs-next'), 0, `every tab is in view: ${language} ${width}x${height}`);
      }
    }
  }
  assert.deepEqual(consoleErrors, []);
});

test('the hints can be switched off for good', async () => {
  await setWindowSize(app, page, SIZE.width, SIZE.height);
  await page.click(byId('tab-design3d'));
  await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.setState({ results: [] }));
  await waitForStep('run');
  await page.click(byId('next-step-dismiss'));
  await page.waitForSelector(byId('next-step'), { state: 'detached' });
  await page.waitForFunction(() => window.notreda.settings.get().then((result) => result.ok && result.value.ui.hints === false));
});
