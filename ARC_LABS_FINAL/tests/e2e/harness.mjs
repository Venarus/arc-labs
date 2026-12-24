/**
 * Shared helpers of the end-to-end tests. They drive the real Electron application through
 * playwright-core. Test windows are created off-screen and never take focus, so a test run
 * does not disturb other work on the computer.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

/** Root of the workspace (ARC_LABS_FINAL). */
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** The desktop application package. */
export const appRoot = path.join(root, 'apps', 'desktop');
export const screenshotDir = path.join(root, 'docs', 'screenshots');
mkdirSync(screenshotDir, { recursive: true });
/** Version of the application under test (apps/desktop/package.json). */
export const appVersion = JSON.parse(readFileSync(path.join(appRoot, 'package.json'), 'utf8')).version;

/**
 * Windows scales application windows by the display setting (125 %, 150 %...). The tests ask
 * for exact window sizes and compare screenshots, so every test window runs at scale 1.
 */
const DEVICE_SCALE_ARGUMENT = '--force-device-scale-factor=1';

/**
 * Environment of a shell-only start (test build): no adapters of the modules, and the sample
 * projects of the stand-alone shell instead of the examples of the product.
 */
const SHELL_ONLY_ENVIRONMENT = {
  NOTREDA_E2E_SHELL_ONLY: '1',
  NOTREDA_E2E_SAMPLES_DIR: path.join(root, 'tests', 'e2e', 'fixtures', 'samples'),
};

export function createUserDataDir() {
  return mkdtempSync(path.join(os.tmpdir(), 'notreda-e2e-'));
}

export function removeDir(directory) {
  try {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* Temporary folders are cleaned up by the operating system eventually. */
  }
}

/**
 * Launches the application.
 * @param {{ userDataDir: string, build?: 'dist' | 'dist-e2e', size?: { width: number, height: number }, env?: Record<string, string>, args?: string[], screen?: 'welcome' | 'workspace', shellOnly?: boolean, view?: 'full' | 'simple' }} options
 *
 * A new user sees the simple view. The tests check every control, so a new data folder starts in the
 * detailed view unless `view: 'simple'` is asked for (29-simple-view covers that one).
 *
 * `shellOnly` starts the application without the adapters of the four modules (test builds
 * only). The tests of the shell and of the module contract use it: they check what the
 * application does while a module is missing, and they register test doubles themselves.
 */
export async function launchApp({ userDataDir, build = 'dist-e2e', size, env = {}, args = [], screen = 'welcome', shellOnly = false, view = 'full', tour = false }) {
  const settingsFile = path.join(userDataDir, 'settings.json');
  // The tour of the first start would lie over what the tests click on.
  if (!existsSync(settingsFile)) writeFileSync(settingsFile, JSON.stringify({ settingsVersion: 1, ...(view === 'full' ? { ui: { mode: 'full' } } : {}), learning: { tourSeen: !tour } }));
  const environment = { ...process.env, NOTREDA_USER_DATA_DIR: userDataDir, NOTREDA_E2E_OFFSCREEN: '1', ...(shellOnly ? SHELL_ONLY_ENVIRONMENT : {}), ...env };
  if (!shellOnly) for (const name of Object.keys(SHELL_ONLY_ENVIRONMENT)) delete environment[name];
  delete environment.ELECTRON_RUN_AS_NODE;
  delete environment.NOTREDA_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [DEVICE_SCALE_ARGUMENT, path.join(appRoot, build, 'main', 'main.cjs'), ...args],
    cwd: appRoot,
    env: environment,
    timeout: 120_000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15_000);
    const consoleErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
    const ready = `[data-testid="${screen === 'welcome' ? 'welcome-screen' : 'workspace'}"]`;
    await page.waitForSelector(ready, { timeout: 60_000 });
    if (shellOnly) {
      if (build !== 'dist-e2e') throw new Error('The shell-only start exists in the test build only');
      const registered = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.registry.list().filter((record) => record.status !== 'not-registered').length);
      if (registered !== 0) throw new Error(`The shell-only start still has ${registered} module(s)`);
    }
    if (size) await setWindowSize(app, page, size.width, size.height);
    return { app, page, consoleErrors };
  } catch (error) {
    // Never leave an application process behind when the launch itself fails.
    await closeApp(app);
    throw error;
  }
}

/**
 * Resizes the window until the page (viewport) has exactly the requested size.
 * The outer window size is adjusted iteratively because the relation between
 * window bounds and content size depends on the title bar style.
 */
export async function setWindowSize(app, page, width, height) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const inner = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
    if (inner[0] === width && inner[1] === height) return;
    await app.evaluate(({ BrowserWindow }, delta) => {
      const target = BrowserWindow.getAllWindows()[0];
      const [currentWidth, currentHeight] = target.getSize();
      target.setSize(currentWidth + delta.width, currentHeight + delta.height);
    }, { width: width - inner[0], height: height - inner[1] });
    await page
      .waitForFunction(([previousWidth, previousHeight]) => window.innerWidth !== previousWidth || window.innerHeight !== previousHeight, inner, { timeout: 2000 })
      .catch(() => undefined);
  }
  const final = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
  if (final[0] !== width || final[1] !== height) throw new Error(`The window cannot be resized to ${width}x${height} on this display (reached ${final.join('x')})`);
}

/**
 * Saves what the window shows. Pictures of the product ("urun-…", "ornek-…") are stored in
 * docs/screenshots; the numbered pictures of the shell and layout tests, which also show the
 * shell without its modules, go to docs/screenshots/kabuk so that the two are not mixed up.
 */
export async function screenshot(page, name) {
  const directory = /^\d\d-/.test(name) ? path.join(screenshotDir, 'kabuk') : screenshotDir;
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

/** Replaces the native open/save dialogs of the main process with fixed answers. */
export async function stubDialogs(app, { open, save } = {}) {
  await app.evaluate(({ dialog }, answers) => {
    if (answers.open !== undefined) {
      dialog.showOpenDialog = async () => (answers.open === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [answers.open] });
    }
    if (answers.save !== undefined) {
      dialog.showSaveDialog = async () => (answers.save === null ? { canceled: true, filePath: undefined } : { canceled: false, filePath: answers.save });
    }
  }, { open, save });
}

/**
 * Starts a second copy of the application the way the operating system does when a
 * project file is double-clicked while the application is already running.
 * Resolves with the exit code of that second process.
 */
export function startSecondInstance({ userDataDir, build = 'dist-e2e', args = [], shellOnly = false }) {
  const require = createRequire(import.meta.url);
  const environment = { ...process.env, NOTREDA_USER_DATA_DIR: userDataDir, NOTREDA_E2E_OFFSCREEN: '1', ...(shellOnly ? SHELL_ONLY_ENVIRONMENT : {}) };
  delete environment.ELECTRON_RUN_AS_NODE;
  delete environment.NOTREDA_DEV_SERVER_URL;
  return new Promise((resolve, reject) => {
    const child = spawn(require('electron'), [DEVICE_SCALE_ARGUMENT, path.join(appRoot, build, 'main', 'main.cjs'), ...args], { cwd: appRoot, env: environment, stdio: 'ignore' });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
}

export const byId = (id) => `[data-testid="${id}"]`;

export async function text(page, id) {
  return (await page.locator(byId(id)).first().innerText()).trim();
}

/**
 * Ends the application immediately (unsaved-changes prompts are irrelevant when a test is over)
 * and waits until its process is gone: a test that starts the application again with the same
 * data folder must not meet the single-instance lock of the instance that is still closing.
 */
export async function closeApp(app) {
  let child;
  try {
    child = app.process();
  } catch {
    // The application was closed before (a test that restarts it failed in between): nothing to end.
    return;
  }
  const exited = child.exitCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve));
  await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
  await app.close().catch(() => undefined);
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
  // The helper processes of Chromium release the profile folder a moment after the main process.
  await new Promise((resolve) => setTimeout(resolve, 300));
}

/** Opens a menu of the application menu bar and activates one entry. */
export async function chooseMenu(page, menuId, itemId) {
  await page.click(byId(`menu-${menuId}`));
  await page.click(byId(`menuitem-${itemId}`));
}

export async function createProject(page, name) {
  await page.click(byId('welcome-new'));
  await page.fill(byId('dialog-project-name'), name);
  await page.click(byId('dialog-submit'));
  await page.waitForSelector(byId('workspace'));
}

export async function openSample(page, sampleId = 'led-resistor') {
  await page.click(byId(`welcome-sample-${sampleId}`));
  await page.waitForSelector(byId('workspace'));
}

/** Edits a commit-on-enter field the way a user does: click, select all, type, Enter. */
export async function commitField(page, testId, value) {
  await page.click(byId(testId));
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
}

/** Reads a value from the renderer through the test hook (dist-e2e builds only). */
export function hook(page, callback, argument) {
  return page.evaluate(callback, argument);
}

/**
 * Waits until the four modules are active and the component library is loaded completely: the
 * core library and, read in the background after it, the expansion packages. A test that starts
 * earlier would see the list grow while it works with it.
 */
export async function waitForModules(page, timeout = 60_000) {
  await page.waitForFunction(
    () => {
      const test = window.__NOTREDA_TEST_HOOK__;
      if (!test) return false;
      const records = test.registry.list();
      if (records.length !== 4 || !records.every((record) => record.status === 'active')) return false;
      const library = test.stores.library.getState();
      if (!library.available) return false;
      const catalog = test.stores.libraryCatalog.getState().current;
      if (!catalog || catalog.expansions === 'loading') return false;
      const expected = catalog.catalog.componentCount + catalog.packages.reduce((sum, entry) => sum + entry.components, 0);
      return library.definitions.length + library.rejected >= expected;
    },
    undefined,
    { timeout },
  );
}

/* ------------------------------------------------------------------ */
/* Helpers of the product tests: the real mouse in the 3D view and in the editors */
/* ------------------------------------------------------------------ */

/** Waits until the camera of the 3D view has stopped moving (a view change is animated). */
export async function settleCamera(page) {
  await page.waitForFunction(() => window.__NOTREDA_ENGINE_PROBE__ !== undefined && !window.__NOTREDA_ENGINE_PROBE__.state().cameraAnimating, undefined, { timeout: 20_000 });
  await page.waitForTimeout(250);
}

/** Component of the open project by its reference designator ("R1"). */
export function componentOf(page, reference) {
  return page.evaluate((name) => window.__NOTREDA_TEST_HOOK__.session.getDocument()?.components.find((component) => component.reference === name) ?? null, reference);
}

/** Page position of a pin written as "R1.2", from the projection of the 3D engine. */
export async function pinPage(page, pin) {
  const [reference, pinId] = pin.split('.');
  const component = await componentOf(page, reference);
  assert.ok(component, `component ${reference} exists`);
  const point = await page.evaluate(([componentId, id]) => window.__NOTREDA_ENGINE_PROBE__.pinPage(componentId, id), [component.id, pinId]);
  assert.ok(point && point.visible, `pin ${pin} is on screen`);
  return point;
}

export const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Takes a component from the library panel and puts it down with the mouse: search, "Projeye
 * ekle", move the ghost to the point, optionally turn it with R, click.
 */
export async function placeFromLibrary(page, definitionId, point, { rotate = 0 } = {}) {
  const before = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length);
  await page.fill(byId('library-search'), definitionId);
  await page.click(byId(`library-add-${definitionId}`));
  await page.waitForFunction((id) => window.__NOTREDA_ENGINE_PROBE__.state().placing === id, definitionId);
  await page.mouse.move(point.x + 30, point.y + 20, { steps: 4 });
  await page.mouse.move(point.x, point.y, { steps: 6 });
  for (let turn = 0; turn < rotate; turn += 1) {
    await page.keyboard.press('r');
    await page.waitForTimeout(120);
  }
  // A last small move lets the ghost snap with its final rotation.
  await page.mouse.move(point.x + 1, point.y, { steps: 2 });
  await page.waitForTimeout(250);
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction((count) => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length === count + 1, before);
  await page.fill(byId('library-search'), '');
}

/** Draws a jumper wire with the wire tool: click the first pin, click the second pin. */
export async function drawWire(page, from, to) {
  const before = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.length);
  await page.click(byId('tool-wire'));
  const start = await pinPage(page, from);
  const end = await pinPage(page, to);
  await page.mouse.move(start.x, start.y, { steps: 5 });
  await page.waitForTimeout(150);
  await page.mouse.click(start.x, start.y);
  await page.waitForFunction(() => window.__NOTREDA_ENGINE_PROBE__.state().operation === 'wire-draft');
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.waitForTimeout(200);
  await page.mouse.click(end.x, end.y);
  await page.waitForFunction((count) => window.__NOTREDA_TEST_HOOK__.session.getDocument().wires.length === count + 1, before);
  await page.click(byId('tool-select'));
}

/** Connections of the project in readable form: "jumper:BT1.pos->BB1.a2". */
export function wiresOf(page) {
  return page.evaluate(() => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    const reference = new Map(document.components.map((component) => [component.id, component.reference]));
    return document.wires.map((wire) => `${wire.kind}:${reference.get(wire.from.componentId)}.${wire.from.pinId}->${reference.get(wire.to.componentId)}.${wire.to.pinId}`);
  });
}

/** Nets of the project as sorted lists of "R1.2" pins (only pins of real parts, not breadboard holes). */
export function partNetsOf(page) {
  return page.evaluate(() => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    const reference = new Map(document.components.map((component) => [component.id, component.reference]));
    return document.nets
      .map((net) => net.pins.map((pin) => `${reference.get(pin.componentId)}.${pin.pinId}`).filter((pin) => !pin.startsWith('BB')).sort())
      .filter((pins) => pins.length > 0)
      .sort((a, b) => a.join().localeCompare(b.join()));
  });
}

/** Client position of a point of a 2D editor (schematic sheet or board, millimetres). */
export function editorPointToClient(page, kind, point) {
  return page.evaluate(
    ([surface, target]) => {
      const overlay = document.querySelector(`[data-testid="eda-${surface}"]`).shadowRoot.querySelector('.nl-stage__overlay');
      const view = overlay.notredaStage.controller.view;
      const rect = overlay.getBoundingClientRect();
      return { x: rect.left + target.x * view.scale + view.offsetX, y: rect.top + target.y * view.scale + view.offsetY };
    },
    [kind, point],
  );
}

/** Drags with the mouse inside a 2D editor from one document position to another. */
export async function dragInEditor(page, kind, from, to) {
  const start = await editorPointToClient(page, kind, from);
  const end = await editorPointToClient(page, kind, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) await page.mouse.move(start.x + ((end.x - start.x) * step) / 8, start.y + ((end.y - start.y) * step) / 8);
  await page.mouse.up();
  await page.waitForTimeout(150);
}

/* Independent reference calculation for the LED circuit (the same as tests/support/analytic.ts). */
const K_OVER_Q = 8.617333262e-5;

/**
 * Current of a source `voltage` with series resistance `resistance` through a diode that passes
 * the rated point (forwardVoltage at forwardCurrent) with emission coefficient n and series
 * resistance rs: solves V = I·(R + rs) + n·Vt·ln(I/Is + 1) by bisection.
 */
export function diodeLoopCurrent(voltage, resistance, point, celsius = 25) {
  const vt = K_OVER_Q * (celsius + 273.15);
  const is = point.forwardCurrent / Math.expm1((point.forwardVoltage - point.forwardCurrent * point.rs) / (point.n * vt));
  const equation = (current) => current * (resistance + point.rs) + point.n * vt * Math.log1p(current / is) - voltage;
  let low = 0;
  let high = voltage / (resistance + point.rs);
  for (let step = 0; step < 200; step += 1) {
    const mid = 0.5 * (low + high);
    if (equation(mid) < 0) low = mid;
    else high = mid;
  }
  return 0.5 * (low + high);
}

export { assert };
