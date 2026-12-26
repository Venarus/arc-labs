/**
 * End-to-end: the command palette (Ctrl+K), the context menus of the project explorer and the
 * workspace layouts.
 *
 * The example "led-buton" is opened. The palette lists the commands that can run now and finds
 * them by name, keyword or category, also without Turkish letters; the keyboard moves through
 * the list, Enter runs, Escape closes. Its commands are the actions of the menus: a part found by
 * its reference is selected, a deletion is one project command that the palette undoes, the
 * analysis type changes through the session and Ctrl+Z takes it back. Commands follow the state:
 * nothing for a selection without one, only the file commands without a project. Recently used
 * commands are listed first and, like a saved layout, are there again after a restart.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, componentOf, createUserDataDir, launchApp, openSample, removeDir, screenshot, stubDialogs, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-palette-'));
const projectFile = path.join(workDir, 'led-buton-palet.arclabs');
const layoutName = 'Ölçüm masası';

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  await openSample(page, 'led-buton');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
  removeDir(workDir);
});

const list = byId('command-palette-list');
const input = byId('command-palette-input');

/** Opens the palette with Ctrl+K and types a query, as a user does. */
async function openPalette(query = '') {
  await page.keyboard.press('Control+k');
  await page.waitForSelector(byId('command-palette'));
  if (query) await page.keyboard.type(query);
}

/** Waits until the first command listed is the one expected (an id, or an id prefix ending in ":"). */
async function firstCommandIs(expected) {
  await page.waitForFunction(
    ({ selector, id }) => {
      const first = document.querySelector(`${selector} [role="option"]`)?.dataset.command;
      return first !== undefined && (id.endsWith(':') ? first.startsWith(id) : first === id);
    },
    { selector: list, id: expected },
  );
}

/** Waits until a file exists (written by the main process). */
async function waitForFile(file) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (fs.existsSync(file)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${file} was never written`);
}

/** Waits until the settings file of the profile satisfies the check (it is written by the main process). */
async function storedSettings(check) {
  const file = path.join(userDataDir, 'settings.json');
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (fs.existsSync(file)) {
      const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (check(stored)) return stored;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`settings.json never satisfied ${check}`);
}

/** The commands listed now: id, title and whether the row is the active one. */
function listed() {
  return page.locator(`${list} [role="option"]`).evaluateAll((items) =>
    items.map((item) => ({ id: item.dataset.command, title: item.querySelector('.nl-palette__title')?.textContent ?? '', active: item.getAttribute('aria-selected') === 'true' })),
  );
}

async function closePalette() {
  await page.keyboard.press('Escape');
  await page.waitForSelector(byId('command-palette'), { state: 'detached' });
}

const ui = () =>
  page.evaluate(() => {
    const state = window.__NOTREDA_TEST_HOOK__.stores.ui.getState();
    return { workspace: state.workspace, selection: state.selection, bottomPanelOpen: state.bottomPanelOpen };
  });
const documentState = () => page.evaluate(() => ({ document: window.__NOTREDA_TEST_HOOK__.session.getDocument(), dirty: window.__NOTREDA_TEST_HOOK__.session.getState().dirty }));
const analysis = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().settings.simulation.analysis);

test('Ctrl+K lists the commands that can run now; the keyboard moves through them and Escape closes', async () => {
  await openPalette();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), 'command-palette-input');
  const all = await listed();
  assert.ok(all.length >= 30, `${all.length} commands`);
  assert.equal(Number(await page.locator(list).getAttribute('data-count')), all.length);
  assert.ok(all.some((entry) => entry.id === 'simulation.run'));
  assert.ok(all.some((entry) => entry.id === 'file.save'));
  // Nothing is selected: no command for a selection; parts are offered only for a search.
  for (const id of ['edit.delete', 'edit.duplicate', 'edit.rotate-cw', 'component.properties']) assert.ok(!all.some((entry) => entry.id === id), id);
  assert.ok(!all.some((entry) => entry.id.startsWith('component.find:') || entry.id.startsWith('component.place:')));
  // The current analysis is not offered as a change.
  assert.ok(!all.some((entry) => entry.id === 'simulation.analysis:dc-operating-point'));

  await page.keyboard.type('kaydet');
  await firstCommandIs('file.save');
  let found = await listed();
  assert.deepEqual(found.slice(0, 2).map((entry) => entry.id), ['file.save', 'file.save-as']);
  assert.equal(found[0].title, 'Kaydet');
  // Found by its keyword, not by its title.
  assert.ok(found.some((entry) => entry.id === 'layout.save'));
  assert.equal(found[0].active, true);

  await page.keyboard.press('ArrowDown');
  found = await listed();
  assert.equal(found.findIndex((entry) => entry.active), 1);
  const activeId = await page.locator(`${list} [data-index="1"]`).getAttribute('id');
  assert.equal(await page.locator(input).getAttribute('aria-activedescendant'), activeId);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  found = await listed();
  assert.equal(found.findIndex((entry) => entry.active), found.length - 1, 'ArrowUp on the first row goes to the last');

  // Case and Turkish letters do not matter: "SEMATIK" finds "Şematik".
  await page.fill(input, 'SEMATIK');
  await page.waitForFunction((selector) => [...document.querySelectorAll(`${selector} [role="option"]`)].some((item) => item.dataset.command === 'workspace.schematic'), list);
  await page.fill(input, 'xqzv');
  await page.waitForFunction((selector) => document.querySelector(selector)?.dataset.count === '0', list);

  await closePalette();
  assert.equal((await documentState()).dirty, false, 'looking for commands changes nothing');
});

test('a part is found by its reference and selected; the palette then offers the commands for it', async () => {
  const resistor = await componentOf(page, 'R1');
  await openPalette('R1');
  await firstCommandIs('component.find:');
  const [first] = await listed();
  assert.equal(first.id, `component.find:${resistor.id}`);
  assert.match(first.title, /^R1 — /);
  await page.keyboard.press('Enter');
  await page.waitForSelector(byId('command-palette'), { state: 'detached' });
  assert.deepEqual((await ui()).selection, { kind: 'component', id: resistor.id });
  await page.waitForSelector(byId('right-panel'));

  await openPalette('sil');
  await page.waitForFunction((selector) => [...document.querySelectorAll(`${selector} [role="option"]`)].some((item) => item.dataset.command === 'edit.delete'), list);
  const offered = (await listed()).map((entry) => entry.id);
  assert.ok(offered.includes('edit.delete'), offered.join(', '));
  await closePalette();
});

test('a deletion from the palette is one project command, and the palette undoes it', async () => {
  const resistor = await componentOf(page, 'R1');
  await openPalette('seçimi sil');
  await firstCommandIs('edit.delete');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'R1'));
  assert.equal((await ui()).selection, null);

  // Nothing is selected any more: deleting is not offered, undoing is.
  await openPalette('seçimi sil');
  await page.waitForFunction((selector) => document.querySelector(selector) !== null, list);
  assert.ok(!(await listed()).some((entry) => entry.id === 'edit.delete'));
  await page.fill(input, 'geri al');
  await firstCommandIs('edit.undo');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.some((component) => component.reference === 'R1'));
  assert.deepEqual(await componentOf(page, 'R1'), resistor);
});

test('the analysis type is changed from the palette and Ctrl+Z takes the change back', async () => {
  assert.equal(await analysis(), 'dc-operating-point');
  await openPalette('analiz türü');
  await page.waitForFunction((selector) => document.querySelectorAll(`${selector} [role="option"]`).length >= 4, list);
  const offered = (await listed()).map((entry) => entry.id).filter((id) => id.startsWith('simulation.analysis:'));
  assert.deepEqual(offered.sort(), ['simulation.analysis:ac-sweep', 'simulation.analysis:dc-sweep', 'simulation.analysis:interactive', 'simulation.analysis:transient']);
  await page.fill(input, 'gecici durum');
  await firstCommandIs('simulation.analysis:transient');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().settings.simulation.analysis === 'transient');
  assert.equal((await documentState()).dirty, true);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().settings.simulation.analysis === 'dc-operating-point');
});

test('layouts: a preset arranges the workspace, a layout is saved under a name and applied again', async () => {
  await openPalette('yerleşim simülasyon');
  await firstCommandIs('layout.preset:simulation');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().workspace === 'simulation');
  await page.waitForSelector(`${byId('bottom-panel')}[data-open="true"]`);
  await page.waitForSelector(byId('left-panel'), { state: 'detached' });
  await page.waitForSelector(byId('right-panel'));

  await chooseMenu(page, 'view', 'save-layout');
  await page.waitForSelector(byId('dialog-save-layout'));
  await page.fill(byId('dialog-layout-name'), layoutName);
  await page.click(byId('dialog-submit'));
  await page.waitForFunction((name) => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.layouts.some((layout) => layout.name === name), layoutName);
  const [saved] = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings.layouts);
  assert.equal(saved.workspace, 'simulation');
  assert.equal(saved.leftPanelOpen, false);
  assert.equal(saved.rightPanelOpen, true);
  assert.equal(saved.bottomPanelOpen, true);

  // The design preset from the View menu: 3D bench, library and properties.
  await chooseMenu(page, 'view', 'layout-design');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().workspace === 'design3d');
  await page.waitForSelector(byId('left-panel'));
  await page.waitForSelector(`${byId('bottom-panel')}[data-open="false"]`);

  // The saved layout, found by its name.
  await openPalette('ölçüm');
  await firstCommandIs('layout.saved:0');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.ui.getState().workspace === 'simulation');
  await page.waitForSelector(byId('left-panel'), { state: 'detached' });
  await page.waitForSelector(`${byId('bottom-panel')}[data-open="true"]`);

  // Without a query the recently used commands come first, most recent first.
  await openPalette();
  const recent = (await listed()).slice(0, 3).map((entry) => entry.id);
  assert.deepEqual(recent, ['layout.saved:0', 'layout.preset:simulation', 'simulation.analysis:transient']);
  assert.equal(await page.locator(`${list} .nl-palette__group`).first().textContent(), 'Son kullanılan');
  await screenshot(page, 'urun-54-komut-paleti');
  await closePalette();
});

test('the context menu of a part in the project explorer runs the commands of the palette', async () => {
  await chooseMenu(page, 'view', 'layout-design');
  await page.waitForSelector(byId('left-panel'));
  await page.click(byId('left-tab-project'));
  const before = (await componentOf(page, 'BT1')).transform.rotation.y;

  await page.click(byId('outline-component-BT1'), { button: 'right' });
  await page.waitForSelector(byId('context-menu'));
  const entries = await page.locator(`${byId('context-menu')} [role="menuitem"]`).evaluateAll((items) => items.map((item) => item.dataset.testid));
  assert.deepEqual(entries, [
    'context-menu-select',
    'context-menu-component.properties',
    'context-menu-edit.rotate-cw',
    'context-menu-edit.rotate-ccw',
    'context-menu-edit.duplicate',
    'context-menu-edit.delete',
  ]);
  await screenshot(page, 'urun-55-baglam-menusu');
  await page.click(byId('context-menu-edit.rotate-cw'));
  await page.waitForSelector(byId('context-menu'), { state: 'detached' });
  await page.waitForFunction((angle) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.rotation.y !== angle, before);
  const turned = (await componentOf(page, 'BT1')).transform.rotation.y;
  assert.equal((((before - turned) % 360) + 360) % 360, 90, `${before}° -> ${turned}°`);
  const battery = await componentOf(page, 'BT1');
  assert.deepEqual((await ui()).selection, { kind: 'component', id: battery.id });

  // From the keyboard: Shift+F10 on the row, the arrow keys, Enter.
  await page.focus(byId('outline-component-BT1'));
  await page.keyboard.press('Shift+F10');
  await page.waitForSelector(byId('context-menu'));
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'context-menu');
  for (let step = 0; step < 3; step += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction((angle) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').transform.rotation.y !== angle, turned);
  assert.equal(((((await componentOf(page, 'BT1')).transform.rotation.y - before) % 360) + 360) % 360, 0);

  // Escape closes the menu and gives the focus back to the row; the selection stays.
  await page.focus(byId('outline-component-BT1'));
  await page.keyboard.press('Shift+F10');
  await page.waitForFunction(() => document.activeElement?.dataset.testid === 'context-menu');
  await page.keyboard.press('Escape');
  await page.waitForSelector(byId('context-menu'), { state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.testid), 'outline-component-BT1');
  assert.deepEqual((await ui()).selection, { kind: 'component', id: battery.id });
});

test('recent commands and saved layouts are kept across a restart; without a project only file commands are offered', async () => {
  await stubDialogs(app, { save: projectFile });
  await openPalette('kaydet');
  await firstCommandIs('file.save');
  await page.keyboard.press('Enter');
  await waitForFile(projectFile);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getState().dirty === false);
  const stored = await storedSettings((settings) => settings.recentCommands[0] === 'file.save');
  assert.deepEqual(stored.layouts.map((layout) => layout.name), [layoutName]);
  assert.deepEqual(consoleErrors, []);

  await closeApp(app);
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
  await waitForModules(page);

  // The welcome screen: no project, so nothing that needs one. Circuits of others can be opened from here.
  await openPalette();
  const welcome = (await listed()).map((entry) => entry.id);
  assert.ok(welcome.includes('file.open') && welcome.includes('file.new') && welcome.includes('help.about'), welcome.join(', '));
  for (const id of welcome) assert.match(id, /^(file\.(new|open|circuits)|app\.(settings|exit)|help\.[a-z]+|tools\.(share|gallery|collab))$/, id);
  await page.fill(input, 'R1');
  await page.waitForFunction((selector) => document.querySelector(selector)?.dataset.count === '0', list);
  await closePalette();

  await stubDialogs(app, { open: projectFile });
  await openPalette('proje aç');
  await firstCommandIs('file.open');
  await page.keyboard.press('Enter');
  await page.waitForSelector(byId('workspace'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.components.length === 5);

  await openPalette();
  const recent = (await listed()).slice(0, 4).map((entry) => entry.id);
  assert.deepEqual(recent, ['file.open', 'file.save', 'layout.saved:0', 'layout.preset:simulation']);
  await closePalette();
  await page.click(byId('menu-view'));
  assert.match(await page.locator(byId('menuitem-layout-saved-0')).innerText(), new RegExp(layoutName));
  await page.keyboard.press('Escape');
  assert.deepEqual(consoleErrors, []);
});
