// @ts-check
/**
 * End-to-end integration trial: the 3D engine inside a page that runs the REAL core of
 * NOTREDA Labs (PC 1).
 *
 *   npm run build:corehost && npm run test:e2e:core
 *   npm run test:e2e:core -- --only=kablo
 *
 * Requires the folder `NOTREDA_LABS_PC01` next to this package (the page is built from its
 * source files, see integration-kit/core-host/main.ts and vite.corehost.config.ts). Nothing in
 * that folder is modified: it is only read.
 *
 * What runs: Electron, Chromium and WebGL 2 on the local GPU; the core's project session,
 * command reducer, connectivity model, validators and module registry; this package's module
 * object, engine and bridge. Pointer input is injected with `webContents.sendInputEvent` and
 * travels through the same DOM events as a user's input. The page is served with the
 * production Content-Security-Policy of the core.
 *
 * What does not run: the user interface and the Electron shell of the core. The page stands
 * in for them and calls the viewport the way the core's toolbar code does.
 *
 * Results: tests/e2e/core-results.json and tests/e2e/core-results.md (both generated).
 * Screenshots: docs/screenshots/cekirdek-*.png.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { app } from 'electron';
import { createAppWindow, evaluate, prepareApp, PROJECT_ROOT, registerAppScheme } from '../src/preview/electron/appShell.mjs';

const HOST = 'window.__CORE_HOST__';
const DIST = join(PROJECT_ROOT, 'dist-corehost');
const RESULTS_DIR = join(PROJECT_ROOT, 'tests', 'e2e');
const SCREENSHOT_DIR = join(PROJECT_ROOT, 'docs', 'screenshots');
const ENGINE_ELEMENT = '[data-notreda-engine3d="viewport"]';

const DEF = {
  breadboard: 'notreda.test.breadboard-830',
  arduino: 'notreda.test.arduino-compatible-uno',
  resistor: 'notreda.test.resistor-axial',
  led: 'notreda.test.led-5mm-red',
  capacitor: 'notreda.test.capacitor-electrolytic',
};

/** @param {string} name */
function argument(name) {
  const prefix = `--${name}=`;
  const entry = process.argv.find((value) => value.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : null;
}

const ONLY = argument('only');

registerAppScheme();
app.on('window-all-closed', () => {});

/** @type {import('electron').BrowserWindow} */
let win;
/** @type {Array<{ level: string, message: string }>} */
const consoleProblems = [];
/** @type {Array<{ name: string, status: 'passed' | 'failed', durationMs: number, detail?: unknown, error?: string }>} */
const results = [];
/** @type {string[]} */
const screenshots = [];

// ---------------------------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------------------------

/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** @param {string} expression */
const run = (expression) => evaluate(win, expression);
/** @param {string} call */
const host = (call) => run(`${HOST}.${call}`);
/** @param {unknown} value */
const literal = (value) => JSON.stringify(value);

/** @param {unknown} condition @param {string} message */
function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

/** @param {unknown} actual @param {unknown} expected @param {string} message */
function equal(actual, expected, message) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

/** @param {number} actual @param {number} expected @param {number} tolerance @param {string} message */
function near(actual, expected, tolerance, message) {
  if (!(Math.abs(actual - expected) <= tolerance)) {
    throw new Error(`${message}: expected ${expected} ± ${tolerance}, got ${actual}`);
  }
}

async function frames(count = 2) {
  await run(
    `new Promise((resolve) => { let left = ${count}; const step = () => { left -= 1; if (left <= 0) { resolve(true); } else { requestAnimationFrame(step); } }; requestAnimationFrame(step); })`,
  );
}

const HELD = { left: 'leftButtonDown', right: 'rightButtonDown', middle: 'middleButtonDown' };

/**
 * @param {'mouseMove' | 'mouseDown' | 'mouseUp'} type
 * @param {{ x: number, y: number }} point
 * @param {'left' | 'right' | 'middle'} [button]
 * @param {string[]} [modifiers]
 */
function mouse(type, point, button = 'left', modifiers = []) {
  win.webContents.sendInputEvent({
    type,
    x: Math.round(point.x),
    y: Math.round(point.y),
    button,
    clickCount: type === 'mouseMove' ? 0 : 1,
    // @ts-ignore modifier names are validated by Electron
    modifiers,
  });
}

/** @param {{ x: number, y: number }} point */
async function move(point) {
  mouse('mouseMove', point);
  await frames(2);
}

/** @param {{ x: number, y: number }} point @param {{ modifiers?: string[] }} [options] */
async function click(point, options = {}) {
  const modifiers = options.modifiers ?? [];
  mouse('mouseMove', point, 'left', modifiers);
  await frames(2);
  mouse('mouseDown', point, 'left', [...modifiers, HELD.left]);
  mouse('mouseUp', point, 'left', modifiers);
  await frames(3);
}

/**
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }} to
 * @param {{ button?: 'left' | 'right' | 'middle', steps?: number }} [options]
 */
async function drag(from, to, options = {}) {
  const button = options.button ?? 'left';
  const steps = options.steps ?? 10;
  mouse('mouseMove', from, button);
  await frames(2);
  mouse('mouseDown', from, button, [HELD[button]]);
  await frames(1);
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    mouse('mouseMove', { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, button, [HELD[button]]);
    await frames(1);
  }
  mouse('mouseUp', to, button);
  await frames(3);
}

/**
 * Delivers a key to the 3D view as a DOM event. Independent of which window of the desktop
 * has the keyboard focus, so a run is not disturbed by someone using the machine.
 * @param {string} key @param {{ ctrlKey?: boolean, shiftKey?: boolean }} [modifiers]
 */
async function key(key, modifiers = {}) {
  await host('focusViewport()');
  const init = { key, ctrlKey: modifiers.ctrlKey === true, shiftKey: modifiers.shiftKey === true, altKey: false, bubbles: true, cancelable: true };
  await run(`(document.querySelector(${literal(ENGINE_ELEMENT)}).dispatchEvent(new KeyboardEvent('keydown', ${literal(init)})), true)`);
  await frames(3);
}

/**
 * Waits until the camera has stopped moving. View changes are animated, and the camera state
 * the engine reports during an animation is the state it is heading for.
 */
async function cameraAtRest() {
  let previous = '';
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await frames(2);
    const engine = await host('engine()');
    const current = JSON.stringify(engine.camera);
    if (!engine.cameraAnimating && current === previous) {
      return engine.camera;
    }
    previous = current;
  }
  throw new Error('the camera did not come to rest');
}

/** @param {() => Promise<boolean>} condition @param {string} what @param {number} [timeoutMs] */
async function waitFor(condition, what, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await condition()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(50);
  }
}

/** @param {string} reference @param {string} pinId */
async function pinPoint(reference, pinId) {
  const point = await host(`pinPage(${literal(reference)}, ${literal(pinId)})`);
  assert(point && point.visible, `pin ${reference}.${pinId} is not on screen`);
  return point;
}

/** @param {{ x: number, y: number }} a @param {{ x: number, y: number }} b */
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The "add to project" action of the core's library panel, followed by a click in the 3D view. */
async function placeFromLibrary(/** @type {string} */ definitionId, /** @type {{ x: number, y: number }} */ point) {
  const refused = await host(`beginPlacement(${literal(definitionId)})`);
  equal(refused, null, `beginPlacement(${definitionId})`);
  equal((await host('engine()')).placing, definitionId, 'definition being placed');
  await move({ x: point.x + 40, y: point.y + 30 });
  await move(point);
  await click(point);
  equal((await host('engine()')).placing, null, 'placement finished');
}

/** @param {string} name */
async function screenshot(name) {
  await frames(6);
  await sleep(350);
  const image = await win.webContents.capturePage();
  const file = join(SCREENSHOT_DIR, name);
  await writeFile(file, image.toPNG());
  screenshots.push(`docs/screenshots/${name}`);
}

// ---------------------------------------------------------------------------------------------
// Tests. They build on each other: one circuit is built and then edited.
// ---------------------------------------------------------------------------------------------

/** @type {Array<{ name: string, body: () => Promise<unknown> }>} */
const tests = [];
/** @param {string} name @param {() => Promise<unknown>} body */
function test(name, body) {
  tests.push({ name, body });
}

test('01 Kayıt: çekirdeğin modül kayıt defteri 3D motorunu kabul eder ve etkinleştirir', async () => {
  const modules = await host('modules()');
  const engine = modules.find((/** @type {any} */ record) => record.id === '@notreda/engine3d');
  equal(
    [engine.status, engine.contractVersion, engine.errorCode, engine.faultCount],
    ['active', '1.0.0', null, 0],
    'engine module record',
  );
  equal(engine.capabilities, ['engine3d.viewport', 'engine3d.placement', 'engine3d.wiring', 'engine3d.breadboard'], 'capabilities');
  const library = modules.find((/** @type {any} */ record) => record.id === '@notreda/components');
  equal([library.status, library.capabilities], ['active', ['components.library', 'components.models']], 'temporary test library');
  equal(
    modules.filter((/** @type {any} */ record) => record.status === 'not-registered').map((/** @type {any} */ record) => record.id),
    ['@notreda/simulation', '@notreda/pcb-schematic'],
    'modules that are not part of this trial',
  );
  const definitions = await host('library()');
  equal([definitions.available, definitions.count, definitions.rejected], [true, 9, 0], 'definitions accepted by the schema validation of the core');
  const events = (await host('moduleEvents()')).map((/** @type {any} */ event) => `${event.type}:${event.moduleId}`);
  equal(
    events,
    ['registered:@notreda/components', 'activated:@notreda/components', 'registered:@notreda/engine3d', 'activated:@notreda/engine3d'],
    'registry events',
  );
  return { engineVersion: engine.version, activationMs: engine.activationMs };
});

test('02 Görünüm: createViewport çekirdeğin kabında WebGL 2 ile çalışır, satır içi stil yok', async () => {
  const dom = await host('dom()');
  equal([dom.canvases, dom.contextLost, dom.moduleHosts, dom.inlineStyleElements], [1, false, 1, 0], 'canvas, context, host element, <style> elements');
  assert(String(dom.webgl).startsWith('WebGL 2.0'), `WebGL 2 expected, got ${dom.webgl}`);
  assert(dom.width > 800 && dom.height > 400, `canvas size ${dom.width} x ${dom.height}`);
  const engine = await host('engine()');
  equal([engine.tool, engine.gridVisible, engine.suspended, engine.locale], ['select', true, false, 'tr'], 'initial state from the host options');
  equal(engine.project.components, [], 'empty project');
  // The host's default view is the isometric one.
  equal(engine.camera.projection, 'orthographic', 'projection of the isometric view');
  near(engine.camera.polar, 54.7356, 0.01, 'polar angle of the isometric view');
  equal(engine.settings.toolShortcuts, false, 'tool shortcuts are off: the host owns the tool state');
  equal(await host('cspViolations()'), [], 'Content-Security-Policy violations');
  return { canvas: `${dom.width} x ${dom.height}`, webgl: dom.webgl };
});

test('03 Kütüphaneden yerleştirme: breadboard tezgâha konur, ray köprüleri bağlantı olarak yazılır', async () => {
  await placeFromLibrary(DEF.breadboard, await host('worldPage({ x: 0, y: 0, z: 0 })'));
  const summary = await host('summary()');
  equal(summary.components, ['BB1'], 'components of the core document');
  equal(summary.definitions, [DEF.breadboard], 'definition snapshot embedded by the core');
  equal(summary.contacts, ['BB1.TP1>BB1.TP26', 'BB1.TN1>BB1.TN26', 'BB1.BP1>BB1.BP26', 'BB1.BN1>BB1.BN26'], 'rail bridges as contact wires');
  const board = await host(`component('BB1')`);
  equal([board.definitionVersion, board.transform.rotation], ['1.0.0', { x: 0, y: 0, z: 0 }], 'instance');
  equal(await host('selection()'), { kind: 'component', id: board.id }, 'shared selection of the core');
  const history = await host('history()');
  equal([history.undo, history.undoLabel, history.dirty], [1, 'Bileşen ekle', true], 'undo history of the core');
  equal((await host('engine()')).project.components, ['BB1'], 'engine shows the document');
  return { position: board.transform.position };
});

test('04 Yerleştirme: kart tezgâha, direnç ve LED breadboard deliklerine oturur', async () => {
  equal(await host(`setView('top')`), null, 'setView(top)');
  equal(await host('zoomToFit()'), null, 'zoomToFit');
  // Room around the board for the microcontroller board next to it.
  equal(await host(`zoom('out')`), null, 'zoom(out)');
  equal(await host(`zoom('out')`), null, 'zoom(out)');
  equal(await host(`zoom('out')`), null, 'zoom(out)');
  await cameraAtRest();
  const rect = await host('viewportRect()');
  const bench = await host('worldPage({ x: 0, y: 0, z: -78.74 })');
  assert(
    bench.y > rect.top + 60 && bench.y < rect.top + rect.height - 60 && bench.x > rect.left + 60 && bench.x < rect.left + rect.width - 60,
    `the spot for the board is not in the picture: ${JSON.stringify(bench)} in ${JSON.stringify(rect)}`,
  );
  await placeFromLibrary(DEF.arduino, bench);
  await placeFromLibrary(DEF.resistor, await pinPoint('BB1', 'A12'));
  await placeFromLibrary(DEF.led, middle(await pinPoint('BB1', 'D10'), await pinPoint('BB1', 'D11')));
  const summary = await host('summary()');
  equal(summary.components, ['BB1', 'U1', 'R1', 'D1'], 'components');
  equal(summary.contacts.slice(4), ['R1.1>BB1.A10', 'R1.2>BB1.A14', 'D1.A>BB1.D10', 'D1.K>BB1.D11'], 'seats as contact wires');
  equal(
    summary.nets.map((/** @type {any} */ net) => net.pins).filter((/** @type {string[]} */ pins) => pins.some((pin) => !pin.startsWith('BB1.'))),
    [
      ['BB1.A10', 'BB1.D10', 'D1.A', 'R1.1'],
      ['BB1.A14', 'R1.2'],
      ['BB1.D11', 'D1.K'],
    ],
    'nets computed by the core',
  );
  const assets = await host('whenAssetsReady()');
  assert(assets.every((/** @type {any} */ entry) => entry.ok), `models failed to load: ${JSON.stringify(assets)}`);
  const engine = await host('engine()');
  equal([engine.scene.instances, engine.scene.instancesWithAsset, engine.assets.assets], [4, 4, 4], 'instances drawn with their models');
  equal((await host('history()')).undo, 4, 'one undo step per placed component');
});

test('05 Kablo aracı: iki bağlantı noktasına tıklayınca çekirdekte jumper bağlantısı oluşur', async () => {
  equal(await host(`setTool('wire')`), null, 'setTool(wire)');
  equal((await host('engine()')).tool, 'wire', 'engine tool');
  await click(await pinPoint('U1', 'D13'));
  equal((await host('engine()')).operation, 'wire-draft', 'wire under construction');
  await click(await pinPoint('BB1', 'C14'));
  await click(await pinPoint('BB1', 'C11'));
  await click(await pinPoint('U1', 'GND1'));
  equal(await host(`setTool('select')`), null, 'setTool(select)');
  const summary = await host('summary()');
  equal(
    summary.jumpers.map((/** @type {any} */ wire) => [wire.from, wire.to, wire.color]),
    [
      ['U1.D13', 'BB1.C14', '#2b6fd6'],
      ['BB1.C11', 'U1.GND1', '#2b6fd6'],
    ],
    'jumper wires of the core document',
  );
  const nets = summary.nets.map((/** @type {any} */ net) => net.pins);
  assert(nets.some((/** @type {string[]} */ pins) => JSON.stringify(pins) === JSON.stringify(['BB1.A14', 'BB1.C14', 'R1.2', 'U1.D13'])), `signal net missing: ${JSON.stringify(nets)}`);
  assert(nets.some((/** @type {string[]} */ pins) => JSON.stringify(pins) === JSON.stringify(['BB1.C11', 'BB1.D11', 'D1.K', 'U1.GND1'])), `ground net missing: ${JSON.stringify(nets)}`);
  const history = await host('history()');
  equal([history.undo, history.undoLabel], [6, 'Kablo bağla'], 'history');
  equal((await host('engine()')).project.wires.length, 2, 'wires drawn by the engine');
  equal((await host('validate()')).errorCount, 0, 'validation errors of the core');

  equal(await host(`setView('isometric')`), null, 'setView(isometric)');
  equal(await host('zoomToFit()'), null, 'zoomToFit');
  await cameraAtRest();
  await host('select(null)');
  await screenshot('cekirdek-01-devre-izometrik.png');
});

test('06 Taşıma: sürüklenen direnç yeni deliklere oturur, bağlantıları çekirdekte güncellenir', async () => {
  await host(`setView('top')`);
  await cameraAtRest();
  await drag(await pinPoint('BB1', 'A12'), await pinPoint('BB1', 'A22'));
  const summary = await host('summary()');
  assert(summary.contacts.includes('R1.1>BB1.A20') && summary.contacts.includes('R1.2>BB1.A24'), `seats after the move: ${JSON.stringify(summary.contacts)}`);
  assert(!summary.contacts.includes('R1.1>BB1.A10'), 'the old seat must be gone');
  const history = await host('history()');
  equal([history.undo, history.undoLabel], [7, 'Bileşenleri taşı'], 'one undo step for the move');
  const resistorNet = summary.nets.find((/** @type {any} */ net) => net.pins.includes('R1.2'));
  equal(resistorNet.pins, ['BB1.A24', 'R1.2'], 'the resistor left the signal strip');
  equal((await host('validate()')).errorCount, 0, 'validation errors of the core');
});

test('07 Geri al / yinele: çekirdeğin geçmişi, araç çubuğundan ve 3D görünümde Ctrl+Z ile', async () => {
  assert(await host('undo()'), 'undo through the core');
  let contacts = (await host('summary()')).contacts;
  assert(contacts.includes('R1.1>BB1.A10') && contacts.includes('R1.2>BB1.A14'), `seats after undo: ${JSON.stringify(contacts)}`);
  equal((await host('engine()')).project.components, ['BB1', 'U1', 'R1', 'D1'], 'engine follows the undo');
  assert(await host('redo()'), 'redo through the core');
  contacts = (await host('summary()')).contacts;
  assert(contacts.includes('R1.1>BB1.A20'), 'seats after redo');

  // Ctrl+Z pressed inside the 3D view goes to the same history.
  await key('z', { ctrlKey: true });
  const history = await host('history()');
  equal([history.undo, history.redo, history.redoLabel], [6, 1, 'Bileşenleri taşı'], 'history after Ctrl+Z in the viewport');
  contacts = (await host('summary()')).contacts;
  assert(contacts.includes('R1.1>BB1.A10'), 'seats after Ctrl+Z');
});

test('08 Gezinme araçları: Yörünge ve Kaydır sol tuşla kamerayı oynatır, projeye dokunmaz', async () => {
  const rect = await host('viewportRect()');
  const from = { x: rect.left + rect.width * 0.86, y: rect.top + rect.height * 0.82 };
  const revision = (await host('history()')).revision;
  await host(`setView('isometric')`);
  const before = await cameraAtRest();

  equal(await host(`setTool('orbit')`), null, 'setTool(orbit)');
  await drag(from, { x: from.x - 140, y: from.y - 60 });
  const orbited = await cameraAtRest();
  assert(Math.abs(orbited.azimuth - before.azimuth) > 5, `azimuth did not change: ${before.azimuth} -> ${orbited.azimuth}`);
  equal(orbited.target, before.target, 'orbiting keeps the target');

  equal(await host(`setTool('pan')`), null, 'setTool(pan)');
  await drag(from, { x: from.x - 120, y: from.y - 40 });
  const panned = await cameraAtRest();
  assert(Math.hypot(panned.target.x - orbited.target.x, panned.target.z - orbited.target.z) > 5, 'target did not move');
  near(panned.azimuth, orbited.azimuth, 1e-6, 'panning keeps the direction');

  // A click on a component with a navigation tool selects nothing.
  await host('select(null)');
  await click(await host(`componentPage('U1')`));
  equal(await host('selection()'), null, 'selection with a navigation tool');
  equal((await host('history()')).revision, revision, 'the project did not change');
  equal(await host(`setTool('select')`), null, 'setTool(select)');
});

test('09 Görünümler: çekirdeğin yön düğmeleri; alttan görünüm isteği Türkçe açıklanır', async () => {
  /** @type {Record<string, { azimuth: number, polar: number }>} */
  const expected = {
    top: { azimuth: 0, polar: 0 },
    front: { azimuth: 0, polar: 90 },
    right: { azimuth: 90, polar: 90 },
    back: { azimuth: 180, polar: 90 },
    left: { azimuth: -90, polar: 90 },
    isometric: { azimuth: 45, polar: 54.7356 },
  };
  for (const [orientation, angles] of Object.entries(expected)) {
    equal(await host(`setView(${literal(orientation)})`), null, `setView(${orientation})`);
    const camera = await cameraAtRest();
    near(camera.polar, angles.polar, 0.01, `${orientation}: polar`);
    if (orientation !== 'top') {
      const difference = ((((camera.azimuth - angles.azimuth) % 360) + 540) % 360) - 180;
      near(difference, 0, 0.01, `${orientation}: azimuth`);
    }
  }
  const before = await cameraAtRest();
  equal(await host(`setView('bottom')`), null, 'setView(bottom) must not throw');
  equal(await cameraAtRest(), before, 'camera after the request for a view from below');
  const dom = await host('dom()');
  equal([dom.toastVisible, dom.toast], [true, 'Alttan görünüm yok: kamera çalışma yüzeyinin altına inmez.'], 'message in the viewport');
});

test('10 Yakınlaştırma ve sığdırma', async () => {
  await host(`setView('isometric')`);
  await host('zoomToFit()');
  const fitted = await cameraAtRest();
  equal(await host(`zoom('in')`), null, 'zoom(in)');
  const closer = await cameraAtRest();
  near(closer.distance / fitted.distance, 0.8, 1e-6, 'zoom in factor');
  equal(await host(`zoom('out')`), null, 'zoom(out)');
  equal(await host(`zoom('out')`), null, 'zoom(out)');
  const further = await cameraAtRest();
  near(further.distance / fitted.distance, 1.25, 1e-6, 'zoom out factor');
  equal(await host('zoomToFit()'), null, 'zoomToFit');
  const again = await cameraAtRest();
  near(again.distance, fitted.distance, 1e-3, 'fit distance');
  const rect = await host('viewportRect()');
  for (const reference of ['BB1', 'U1', 'R1', 'D1']) {
    const point = await host(`componentPage(${literal(reference)})`);
    assert(
      point.x > rect.left && point.x < rect.left + rect.width && point.y > rect.top && point.y < rect.top + rect.height,
      `${reference} is outside the picture after zoomToFit: ${JSON.stringify(point)}`,
    );
  }
});

test('11 Izgara: çekirdeğin ızgara düğmesi çizgileri gizler ve geri getirir', async () => {
  const visible = await host('capture()');
  equal(await host('setGridVisible(false)'), null, 'setGridVisible(false)');
  equal((await host('engine()')).gridVisible, false, 'engine state');
  const hidden = await host('capture()');
  assert(hidden !== visible, 'the picture did not change when the grid was hidden');
  equal(await host('setGridVisible(true)'), null, 'setGridVisible(true)');
  const restored = await host('capture()');
  assert(restored === visible, 'the picture with the grid shown again differs from the first one');
  equal((await host('engine()')).settings.gridSnap, true, 'snapping is a separate setting');
});

test('12 Seçim: 3D görünüm ile çekirdeğin ortak seçimi iki yönde eşlenir', async () => {
  await host(`setView('top')`);
  await cameraAtRest();
  const resistor = await host(`component('R1')`);
  const board = await host(`component('BB1')`);
  // The resistor lies over hole A12.
  await click(await pinPoint('BB1', 'A12'));
  equal(await host('selection()'), { kind: 'component', id: resistor.id }, 'core selection after a click in 3D');
  equal((await host('engine()')).selection, { components: [resistor.id], wires: [] }, 'engine selection');

  const wires = (await host('summary()')).jumpers;
  await host(`select(${literal({ kind: 'wire', id: wires[0].id })})`);
  await frames(2);
  equal((await host('engine()')).selection, { components: [], wires: [wires[0].id] }, 'engine selection after the core selected a wire');

  await host(`select(${literal({ kind: 'net', id: wires[0].netId })})`);
  await frames(2);
  let engine = await host('engine()');
  equal(engine.selection, { components: [], wires: [] }, 'engine selection while a net is selected');
  assert(engine.markers >= 4, `net pins must be marked, markers: ${engine.markers}`);
  equal(await host('selection()'), { kind: 'net', id: wires[0].netId }, 'the net stays selected in the core');

  await host('select(null)');
  await frames(2);
  equal((await host('engine()')).markers, 0, 'markers after the selection was cleared');

  // Two components selected in 3D: the shared selection has room for one object only.
  await click(await pinPoint('BB1', 'A12'));
  await click(await host(`componentPage('U1')`), { modifiers: ['shift'] });
  engine = await host('engine()');
  equal(engine.selection.components.length, 2, 'two components selected in the engine');
  equal(await host('selection()'), null, 'core selection for a multi-selection');
  await host('select(null)');
  await click(await host(`componentPage('BB1')`));
  // "select(null)" is the same as the current core selection, so the engine keeps its own
  // until the user clicks: the click on the board replaces it.
  equal(await host('selection()'), { kind: 'component', id: board.id }, 'core selection after clicking the board');
});

test('13 Silme: 3D görünümde Delete tek geri alma adımıdır; çekirdek bağlantıları kaldırır', async () => {
  await click(await pinPoint('BB1', 'A12'));
  const resistor = await host(`component('R1')`);
  equal(await host('selection()'), { kind: 'component', id: resistor.id }, 'resistor selected');
  const before = await host('history()');
  await key('Delete');
  const summary = await host('summary()');
  equal(summary.components, ['BB1', 'U1', 'D1'], 'components after Delete');
  assert(!summary.contacts.some((/** @type {string} */ entry) => entry.startsWith('R1.')), 'seats of the deleted resistor');
  const after = await host('history()');
  equal([after.undo, after.undoLabel], [before.undo + 1, 'Seçimi sil'], 'history');
  equal(await host('selection()'), null, 'selection after the delete');
  assert(await host('undo()'), 'undo the delete');
  equal((await host('summary()')).components, ['BB1', 'U1', 'R1', 'D1'], 'components after undo');
  equal((await host('engine()')).scene.instances, 4, 'instances drawn after undo');
});

test('14 Kablo düzenleme: renk, gevşeklik ve ucun başka bir bağlantı noktasına taşınması', async () => {
  const wires = (await host('summary()')).jumpers;
  const signal = wires.find((/** @type {any} */ wire) => wire.from === 'U1.D13');
  await host(`select(${literal({ kind: 'wire', id: signal.id })})`);
  await frames(3);
  // Drag the Arduino end from D13 to D12 by its handle.
  await drag(await host(`wireEndPage(${literal(signal.id)}, 'start')`), await pinPoint('U1', 'D12'), { steps: 14 });
  const summary = await host('summary()');
  const moved = summary.jumpers.find((/** @type {any} */ wire) => wire.id === signal.id);
  assert(moved, 'the wire kept its ID');
  equal([moved.from, moved.to, moved.netId], ['U1.D12', 'BB1.C14', signal.netId], 'wire after its end was moved');
  equal((await host('history()')).undoLabel, 'Kablo ucunu yeniden bağla', 'history label');
  const document = await host('document()');
  equal(document.wires.filter((/** @type {any} */ wire) => wire.kind === 'logical').length, 0, 'no helper connection is left behind');
  equal((await host('engine()')).selection.wires, [signal.id], 'the wire is still selected');
  equal((await host('validate()')).errorCount, 0, 'validation errors of the core');
  assert(await host('undo()'), 'undo the move');
});

test('15 İstatistikler: çizim çağrıları ve üçgenler ölçülür; kare hızı yalnızca çizerken bildirilir', async () => {
  await host(`setView('isometric')`);
  await cameraAtRest();
  await sleep(1300);
  const idle = await host('getStats()');
  assert(idle && idle.drawCalls > 0 && idle.triangles > 0, `statistics at rest: ${JSON.stringify(idle)}`);
  assert(!('fps' in idle) && !('frameTimeMs' in idle), `a frame rate was reported for a picture at rest: ${JSON.stringify(idle)}`);
  const rect = await host('viewportRect()');
  const from = { x: rect.left + rect.width * 0.86, y: rect.top + rect.height * 0.82 };
  mouse('mouseMove', from, 'right');
  mouse('mouseDown', from, 'right', [HELD.right]);
  for (let step = 1; step <= 45; step += 1) {
    mouse('mouseMove', { x: from.x - step * 3, y: from.y - step }, 'right', [HELD.right]);
    await frames(1);
  }
  const moving = await host('getStats()');
  mouse('mouseUp', { x: from.x - 135, y: from.y - 45 }, 'right');
  await frames(2);
  assert(typeof moving.fps === 'number' && moving.fps >= 10, `frame rate while orbiting: ${JSON.stringify(moving)}`);
  near(moving.fps * moving.frameTimeMs, 1000, 15, 'frame rate and frame time describe the same frames');
  return { atRest: idle, whileOrbiting: moving };
});

test('16 Simülasyon sonucu: motor verileni gösterir, başarısız sonucu göstermez', async () => {
  const led = await host(`component('D1')`);
  await host(`setView('isometric')`);
  await host('zoomToFit()');
  await cameraAtRest();
  const before = await host('capture()');
  const result = {
    schemaVersion: '1.0.0',
    requestId: 'sim_e2e',
    status: 'completed',
    analysisType: 'dc-operating-point',
    startedAt: '2026-12-02T09:00:00.000Z',
    finishedAt: '2026-12-02T09:00:00.100Z',
    netVoltages: [],
    pinCurrents: [],
    componentStates: [{ componentId: led.id, quantities: { brightness: 1 } }],
    diagnostics: [{ severity: 'warning', code: 'TEST', message: 'Test verisi: simülasyon modülü bağlı değil', componentId: led.id }],
  };
  equal(await host(`applySimulationResult(${literal(result)})`), true, 'a completed result is shown');
  await frames(4);
  const status = (await host('engine()')).simulation;
  equal([status.available, status.source, status.componentCount, status.warningCount], [true, '@notreda/simulation', 1, 1], 'simulation status of the engine');
  const lit = await host('capture()');
  assert(lit !== before, 'the picture did not change when the LED state was applied');
  const label = await run(`Array.from(document.querySelectorAll('[data-notreda-engine3d="overlay"] div')).map((entry) => entry.textContent)`);
  assert(label.includes('Test verisi: simülasyon modülü bağlı değil'), `warning label missing: ${JSON.stringify(label)}`);
  await screenshot('cekirdek-02-simulasyon-verisi-gosterimi.png');

  equal(await host(`applySimulationResult(${literal({ ...result, status: 'failed' })})`), false, 'a failed result is not shown');
  await frames(4);
  equal((await host('engine()')).simulation.available, false, 'neutral look after a failed result');
  const neutral = await host('capture()');
  assert(neutral === before, 'the neutral picture differs from the one before the simulation data');
  equal(await host('applySimulationResult(null)'), false, 'clearing');
});

test('17 Gizle / göster: setActive(false) çizimi durdurur, proje izlenmeye devam eder', async () => {
  equal(await host('setActive(false)'), null, 'setActive(false)');
  equal((await host('engine()')).suspended, true, 'suspended');
  const framesBefore = (await host('engine()')).render.frameCount;
  const led = await host(`component('D1')`);
  equal(await host(`dispatch(${literal({ type: 'component/update', componentId: led.id, patch: { reference: 'D9' } })})`), null, 'rename by the core');
  await sleep(300);
  const hidden = await host('engine()');
  equal(hidden.render.frameCount, framesBefore, 'no frame is drawn while hidden');
  assert(hidden.project.components.includes('D9'), 'the engine followed the change while hidden');
  equal(await host('setActive(true)'), null, 'setActive(true)');
  await frames(4);
  const shown = await host('engine()');
  equal(shown.suspended, false, 'resumed');
  assert(shown.render.frameCount > framesBefore, 'a frame is drawn when the view is shown again');
  assert(await host('undo()'), 'undo the rename');
});

test('18 Kaydet ve yeniden aç: çekirdeğin dosya biçiminden aynı sahne', async () => {
  const wires = (await host('summary()')).jumpers;
  await host(`select(${literal({ kind: 'wire', id: wires[1].id })})`);
  await frames(2);
  // A loose end lives in the engine's extension of the project. The end is dropped on the
  // empty bench in the lower right corner of the picture.
  const rect = await host('viewportRect()');
  const emptyBench = { x: rect.left + rect.width * 0.86, y: rect.top + rect.height * 0.82 };
  await drag(await host(`wireEndPage(${literal(wires[1].id)}, 'end')`), emptyBench, { steps: 12 });
  equal((await host('history()')).undoLabel, 'Kablo ucunu ayır', 'history label');
  const before = await host('summary()');
  equal(before.jumpers.length, 1, 'the wire with the free end is no longer a connection of the core');
  equal(before.extensions['@notreda/engine3d'].looseWires.map((/** @type {any} */ wire) => wire.id), [wires[1].id], 'loose wire in the engine extension');
  const sceneBefore = (await host('engine()')).project;
  equal(sceneBefore.wires.length, 2, 'the engine still draws both wires');

  const saved = await host('saveAndReopen()');
  equal([saved.errors, saved.warnings], [0, 0], 'report of the core for the reopened file');
  await frames(4);
  const after = await host('summary()');
  equal(
    [after.components, after.jumpers, after.contacts, after.nets.map((/** @type {any} */ net) => net.pins), after.extensions],
    [before.components, before.jumpers, before.contacts, before.nets.map((/** @type {any} */ net) => net.pins), before.extensions],
    'document after save and reopen',
  );
  equal((await host('engine()')).project, sceneBefore, 'scene after save and reopen');
  return { bytes: saved.bytes };
});

test('19 Çalışma alanı değişimi: dispose her şeyi bırakır, yeni görünüm sahneyi ve kamerayı geri getirir', async () => {
  await host(`setView('front')`);
  await cameraAtRest();
  await host(`zoom('in')`);
  const camera = await cameraAtRest();
  const scene = (await host('engine()')).project;
  await host('unmountViewport()');
  const gone = await host('dom()');
  equal([gone.canvases, gone.moduleHosts, gone.engineElements], [0, 0, 0], 'DOM after dispose');
  equal(await host('hasViewport()'), false, 'viewport released');

  // The project changes while the 3D workspace is closed.
  const led = await host(`component('D1')`);
  equal(await host(`dispatch(${literal({ type: 'component/update', componentId: led.id, patch: { reference: 'D5' } })})`), null, 'rename while closed');

  equal(await host('mountViewport()'), null, 'second createViewport');
  await host('whenAssetsReady()');
  await waitFor(async () => JSON.stringify((await host('engine()')).camera) === JSON.stringify(camera), 'the remembered camera');
  const engine = await host('engine()');
  equal(engine.project.components, scene.components.map((/** @type {string} */ name) => (name === 'D1' ? 'D5' : name)), 'scene of the new viewport');
  equal(engine.project.wires, scene.wires, 'wires of the new viewport');
  const dom = await host('dom()');
  equal([dom.canvases, dom.contextLost, dom.moduleHosts], [1, false, 1], 'DOM of the new viewport');
  assert(await host('undo()'), 'undo the rename');
});

test('20 Dil: motor çekirdeğin arayüz dilini izler', async () => {
  await host(`setLanguage('en')`);
  equal((await host('engine()')).locale, 'en', 'engine language');
  await host(`setView('bottom')`);
  await frames(2);
  equal((await host('dom()')).toast, 'There is no view from below: the camera never goes under the work surface.', 'English message');
  await host(`setLanguage('tr')`);
  await host(`setView('bottom')`);
  await frames(2);
  equal((await host('dom()')).toast, 'Alttan görünüm yok: kamera çalışma yüzeyinin altına inmez.', 'Turkish message');
  equal((await host('engine()')).locale, 'tr', 'engine language');
});

test('21 Doğrulama: çekirdeğin doğrulayıcısı düzenlenen projeyi hatasız ve uyarısız bulur', async () => {
  const report = await host('validate()');
  equal(
    [report.schemaValid, report.loadable, report.errorCount, report.warningCount, report.schemaIssues, report.integrityIssues],
    [true, true, 0, 0, [], []],
    'validation report of the core',
  );
  const summary = await host('summary()');
  await host(`setView('isometric')`);
  await host('zoomToFit()');
  await cameraAtRest();
  await host('select(null)');
  await screenshot('cekirdek-03-duzenlenmis-devre.png');
  return { components: summary.components.length, wiresOfTheCore: summary.jumpers.length + summary.contacts.length, nets: summary.nets.length };
});

test('22 Proje değişimi ve kapatma: yeni proje boş sahne; proje yokken yerleştirme reddedilir', async () => {
  const first = (await host('summary()')).id;
  const second = await host(`newProject('İkinci proje')`);
  assert(second && second !== first, 'a new project ID');
  await frames(4);
  let engine = await host('engine()');
  equal([engine.project.id, engine.project.components, engine.scene.instances], [second, [], 0], 'scene of the new project');
  // The view the host shows as active (isometric) is applied to a project opened for the first time.
  equal(engine.camera.projection, 'orthographic', 'projection for the new project');

  await host('closeProject()');
  await frames(4);
  engine = await host('engine()');
  equal([engine.project.components, engine.scene.instances, engine.scene.wires], [[], 0, 0], 'scene without a project');
  const refused = await host(`beginPlacement(${literal(DEF.resistor)})`);
  equal(refused, 'Açık bir proje yok.', 'beginPlacement without a project');
  equal(engine.operation, null, 'no operation was started');
  // The refusal is reported to the host as a fault of the call, which is how the host learns
  // that it has to handle the request itself.
  const faults = (await host('moduleEvents()')).filter((/** @type {any} */ event) => event.type === 'fault');
  equal(faults.map((/** @type {any} */ event) => [event.moduleId, event.operation]), [['@notreda/engine3d', 'beginPlacement']], 'faults recorded by the registry');
});

// ---------------------------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------------------------

function toMarkdown(/** @type {any} */ summary) {
  const lines = [];
  lines.push('# Integration trial with the core: end-to-end results (generated file)');
  lines.push('');
  lines.push(`Run on ${summary.finishedAt} by \`npm run test:e2e:core\`. Do not edit: the runner overwrites this file.`);
  lines.push('');
  lines.push(
    `The page under test runs the source code of ${summary.core.name} ${summary.core.version} (folder \`${summary.core.folder}\`, read-only) together with ${summary.engine.name} ${summary.engine.version}. ` +
      'The user interface and the Electron shell of the core are not part of this trial.',
  );
  lines.push('');
  lines.push(`- Result: **${summary.passed} passed, ${summary.failed} failed** of ${summary.total}`);
  lines.push(`- Duration: ${(summary.durationMs / 1000).toFixed(1)} s`);
  lines.push(`- Electron ${summary.environment.electron}, Chromium ${summary.environment.chromium}, ${summary.environment.os}`);
  lines.push(`- WebGL: ${summary.environment.webgl ?? 'unknown'}`);
  lines.push(`- Content-Security-Policy of the core, sent as a response header: \`${summary.contentSecurityPolicy}\``);
  lines.push(`- Console errors and warnings of the page during the run: ${summary.consoleProblems.length}`);
  lines.push(`- Screenshots: ${summary.screenshots.map((/** @type {string} */ file) => `\`${file}\``).join(', ') || 'none'}`);
  lines.push('');
  lines.push('| # | Test | Result | Time (ms) |');
  lines.push('|---:|---|---|---:|');
  summary.tests.forEach((/** @type {any} */ entry, /** @type {number} */ index) => {
    lines.push(`| ${index + 1} | ${entry.name.replace(/^\d+\s+/, '')} | ${entry.status === 'passed' ? 'passed' : '**FAILED**'} | ${entry.durationMs} |`);
  });
  const failures = summary.tests.filter((/** @type {any} */ entry) => entry.status === 'failed');
  if (failures.length > 0) {
    lines.push('');
    lines.push('## Failures');
    for (const failure of failures) {
      lines.push('');
      lines.push(`### ${failure.name}`);
      lines.push('');
      lines.push('```');
      lines.push(String(failure.error));
      lines.push('```');
    }
  }
  if (summary.consoleProblems.length > 0) {
    lines.push('');
    lines.push('## Console output of the page');
    lines.push('');
    for (const problem of summary.consoleProblems) {
      lines.push(`- ${problem.level}: ${problem.message}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

async function main() {
  if (!existsSync(join(DIST, 'index.html'))) {
    throw new Error(`Integration trial build not found in ${DIST}. Run "npm run build:corehost" first (needs NOTREDA_LABS_PC01 next to this package).`);
  }
  const contentSecurityPolicy = (await readFile(join(DIST, 'core-csp.txt'), 'utf8')).trim();
  const info = JSON.parse(await readFile(join(DIST, 'core-info.json'), 'utf8'));
  await prepareApp({
    rootDir: DIST,
    headers: { 'content-security-policy': contentSecurityPolicy },
    buildHint: 'npm run build:corehost',
  });
  await mkdir(RESULTS_DIR, { recursive: true });
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  const startedAt = Date.now();

  win = createAppWindow({
    width: 1600,
    height: 940,
    preload: null,
    ignoreRealMouse: true,
    title: 'NOTREDA Labs - çekirdek + 3D motoru entegrasyon denemesi',
  });
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error' || event.level === 'warning') {
      consoleProblems.push({ level: event.level, message: String(event.message).slice(0, 400) });
    }
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    consoleProblems.push({ level: 'error', message: `render process gone: ${details.reason}` });
  });
  await waitFor(
    async () => {
      const state = await win.webContents
        .executeJavaScript(`(() => ({ ready: Boolean(${HOST} && ${HOST}.ready), error: ${HOST} ? ${HOST}.error : null }))()`)
        .catch(() => ({ ready: false, error: null }));
      if (state.error) {
        throw new Error(`The page failed to start: ${state.error}`);
      }
      return state.ready;
    },
    'the integration trial page',
    60000,
  );
  win.show();
  await frames(10);
  const webgl = (await host('dom()')).webgl;

  const selected = ONLY ? tests.filter((entry) => entry.name.toLowerCase().includes(ONLY.toLowerCase())) : tests;
  let index = 0;
  for (const entry of selected) {
    index += 1;
    const testStartedAt = Date.now();
    try {
      const detail = await entry.body();
      results.push({ name: entry.name, status: 'passed', durationMs: Date.now() - testStartedAt, ...(detail === undefined ? {} : { detail }) });
      console.log(`ok    ${entry.name} (${Date.now() - testStartedAt} ms)`);
    } catch (error) {
      const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
      results.push({ name: entry.name, status: 'failed', durationMs: Date.now() - testStartedAt, error: text });
      console.log(`FAIL  ${entry.name}\n      ${error instanceof Error ? error.message : String(error)}`);
      try {
        const image = await win.webContents.capturePage();
        await writeFile(join(RESULTS_DIR, `core-failure-${String(index).padStart(2, '0')}.png`), image.toPNG());
      } catch {
        // The page may be gone; the failure itself is recorded.
      }
    }
  }

  // The page must be clean at the end: no errors, no warnings, no policy violations.
  const cleanStartedAt = Date.now();
  const name = `${String(tests.length + 1).padStart(2, '0')} Sayfa temiz: konsol hatası, CSP ihlali, yakalanmamış hata veya hata tanılaması yok`;
  const pageState = await run(
    `({ csp: ${HOST}.cspViolations(), errors: ${HOST}.pageErrors(), diagnostics: ${HOST}.diagnostics().filter((entry) => entry.severity === 'error' || entry.severity === 'log-error') })`,
  ).catch((/** @type {unknown} */ error) => ({ csp: [], errors: [`page not reachable: ${String(error)}`], diagnostics: [] }));
  const problems = [
    ...consoleProblems.map((problem) => `console ${problem.level}: ${problem.message}`),
    ...pageState.csp.map((/** @type {string} */ entry) => `CSP: ${entry}`),
    ...pageState.errors.map((/** @type {string} */ entry) => `page error: ${entry}`),
    ...pageState.diagnostics.map((/** @type {any} */ entry) => `diagnostic: ${entry.message}`),
  ];
  if (problems.length === 0) {
    results.push({ name, status: 'passed', durationMs: Date.now() - cleanStartedAt });
    console.log(`ok    ${name}`);
  } else {
    results.push({ name, status: 'failed', durationMs: Date.now() - cleanStartedAt, error: problems.join('\n') });
    console.log(`FAIL  ${name}\n      ${problems.join('\n      ')}`);
  }

  const failed = results.filter((entry) => entry.status === 'failed').length;
  const summary = {
    generator: 'scripts/e2e-core-main.mjs',
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    total: results.length,
    passed: results.length - failed,
    failed,
    filter: ONLY,
    core: info.core,
    engine: info.engine,
    pageBuiltAt: info.builtAt,
    contentSecurityPolicy,
    environment: {
      electron: process.versions.electron,
      chromium: process.versions.chrome,
      node: process.versions.node,
      os: `${os.type()} ${os.release()} ${os.arch()}`,
      cpu: os.cpus()[0]?.model.trim() ?? 'unknown',
      webgl,
      window: { width: 1600, height: 940 },
    },
    screenshots,
    consoleProblems,
    tests: results,
  };
  await writeFile(join(RESULTS_DIR, 'core-results.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  await writeFile(join(RESULTS_DIR, 'core-results.md'), toMarkdown(summary), 'utf8');
  console.log(`\n${summary.passed} passed, ${summary.failed} failed (${(summary.durationMs / 1000).toFixed(1)} s)`);
  console.log(`results written to ${join(RESULTS_DIR, 'core-results.json')}`);
  app.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  app.exit(2);
});
