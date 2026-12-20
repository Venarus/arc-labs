// @ts-check
/**
 * End-to-end tests of @notreda/engine3d in the standalone preview.
 *
 *   npm run build:preview && npm run test:e2e
 *   npm run test:e2e -- --only=kablo        run the tests whose name contains "kablo"
 *
 * The tests run the real application: Electron, Chromium, WebGL 2 on the local GPU. Pointer
 * and wheel input is injected with `webContents.sendInputEvent`, so it travels through the
 * same DOM events, input manager, picking, snapping and command pipeline as a user's input.
 * The window ignores the physical mouse while the tests run. Results are checked against the
 * authoritative project of the reference host (identifiers, contacts, wires, nets) and
 * against what the page shows.
 *
 * Keyboard input is injected the same way when the window has the operating system focus.
 * When it does not (another window was activated during the run), the key is delivered as a
 * DOM `keydown` event on the viewport instead; the result file records how many keys took
 * which path.
 *
 * Results: tests/e2e/results.json and tests/e2e/results.md (both generated).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { app } from 'electron';
import {
  createAppWindow,
  evaluate,
  prepareApp,
  PROJECT_ROOT,
  registerAppScheme,
  waitForAutomation,
} from '../src/preview/electron/appShell.mjs';

const API = 'window.__NOTREDA_AUTOMATION__';
const RESULTS_DIR = join(PROJECT_ROOT, 'tests', 'e2e');
const VIEWPORT = '[data-notreda-viewport]';
const EDIT_BUTTON = '.notreda-toolbar--edit button';
const NAV_BUTTON = '.notreda-toolbar--navigation button';
const PITCH = 2.54;
const BOARD_Z = 20.32;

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
const keyStatistics = { native: 0, synthetic: 0 };
/** @type {'native' | 'synthetic'} */
let keyboardMode = 'native';
/** @type {Array<{ name: string, status: 'passed' | 'failed', durationMs: number, detail?: unknown, error?: string }>} */
const results = [];

// ---------------------------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------------------------

/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** @param {string} expression */
const run = (expression) => evaluate(win, expression);
/** @param {string} call */
const api = (call) => run(`${API}.${call}`);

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

/** Signed difference of two angles in degrees, in (-180, 180]. @param {number} a @param {number} b */
function angleDifference(a, b) {
  return ((((a - b) % 360) + 540) % 360) - 180;
}

async function frames(count = 2) {
  await run(
    `new Promise((resolve) => { let left = ${count}; const step = () => { left -= 1; if (left <= 0) { resolve(true); } else { requestAnimationFrame(step); } }; requestAnimationFrame(step); })`,
  );
}

/** Local X of terminal column `number` of the 830-point test breadboard. @param {number} number */
const column = (number) => (number - 32) * PITCH;

/** Local Z of terminal row `letter` (A..J). @param {string} letter */
function row(letter) {
  const index = 'ABCDEFGHIJ'.indexOf(letter);
  return index < 5 ? 3.81 + (4 - index) * PITCH : -(3.81 + (index - 5) * PITCH);
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

const HELD = { left: 'leftButtonDown', right: 'rightButtonDown', middle: 'middleButtonDown' };

/**
 * @param {'mouseMove' | 'mouseDown' | 'mouseUp'} type
 * @param {{ x: number, y: number }} point
 * @param {'left' | 'right' | 'middle'} [button]
 * @param {string[]} [modifiers]
 * @param {number} [clickCount]
 */
function mouse(type, point, button = 'left', modifiers = [], clickCount = 1) {
  win.webContents.sendInputEvent({
    type,
    x: Math.round(point.x),
    y: Math.round(point.y),
    button,
    clickCount: type === 'mouseMove' ? 0 : clickCount,
    // @ts-ignore modifier names are validated by Electron
    modifiers,
  });
}

/** @param {{ x: number, y: number }} point @param {string[]} [modifiers] */
async function move(point, modifiers = []) {
  mouse('mouseMove', point, 'left', modifiers);
  await frames(2);
}

/** @param {{ x: number, y: number }} point @param {{ button?: 'left' | 'right' | 'middle', modifiers?: string[] }} [options] */
async function click(point, options = {}) {
  const button = options.button ?? 'left';
  const modifiers = options.modifiers ?? [];
  mouse('mouseMove', point, button, modifiers);
  await frames(2);
  mouse('mouseDown', point, button, [...modifiers, HELD[button]]);
  mouse('mouseUp', point, button, modifiers);
  await frames(3);
}

/** @param {{ x: number, y: number }} point */
async function doubleClick(point) {
  mouse('mouseMove', point);
  await frames(2);
  mouse('mouseDown', point, 'left', [HELD.left], 1);
  mouse('mouseUp', point, 'left', [], 1);
  mouse('mouseDown', point, 'left', [HELD.left], 2);
  mouse('mouseUp', point, 'left', [], 2);
  await frames(3);
}

/**
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }} to
 * @param {{ button?: 'left' | 'right' | 'middle', modifiers?: string[], steps?: number }} [options]
 */
async function drag(from, to, options = {}) {
  const button = options.button ?? 'left';
  const modifiers = options.modifiers ?? [];
  const steps = options.steps ?? 10;
  const held = [...modifiers, HELD[button]];
  mouse('mouseMove', from, button, modifiers);
  await frames(2);
  mouse('mouseDown', from, button, held);
  await frames(1);
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    mouse('mouseMove', { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, button, held);
    await frames(1);
  }
  mouse('mouseUp', to, button, modifiers);
  await frames(3);
}

/** @param {{ x: number, y: number }} point @param {number} deltaY */
async function wheel(point, deltaY) {
  win.webContents.sendInputEvent({
    type: 'mouseWheel',
    x: Math.round(point.x),
    y: Math.round(point.y),
    deltaX: 0,
    deltaY,
    canScroll: true,
  });
  await frames(3);
}

const DOM_KEYS = { Delete: 'Delete', Escape: 'Escape', Backspace: 'Backspace' };

async function focusViewport() {
  await run(`(document.querySelector(${JSON.stringify(VIEWPORT)}).focus({ preventScroll: true }), true)`);
}

/** @param {string} keyCode Electron key code, e.g. "R", "Delete", "7". @param {string[]} [modifiers] */
async function key(keyCode, modifiers = []) {
  await focusViewport();
  const focused = win.isFocused() && win.webContents.isFocused();
  if (keyboardMode === 'native' && focused) {
    // @ts-ignore modifier names are validated by Electron
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    // @ts-ignore
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    keyStatistics.native += 1;
  } else {
    const domKey = DOM_KEYS[/** @type {keyof typeof DOM_KEYS} */ (keyCode)] ?? (keyCode.length === 1 ? keyCode.toLowerCase() : keyCode);
    const init = {
      key: domKey,
      ctrlKey: modifiers.includes('control'),
      shiftKey: modifiers.includes('shift'),
      altKey: modifiers.includes('alt'),
      bubbles: true,
      cancelable: true,
    };
    await run(
      `(document.querySelector(${JSON.stringify(VIEWPORT)}).dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify(init)})), true)`,
    );
    keyStatistics.synthetic += 1;
  }
  await frames(3);
}

// ---------------------------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------------------------

/**
 * @param {string} selector
 * @param {string | null} [label] visible text, aria-label or the beginning of the text
 * @returns {Promise<{ x: number, y: number, disabled: boolean, pressed: string | null, text: string } | null>}
 */
function element(selector, label = null) {
  return run(`(() => {
    const wanted = ${JSON.stringify(label)};
    const candidates = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
    const textOf = (entry) => (entry.textContent ?? '').trim();
    const match = wanted === null
      ? candidates[0]
      : candidates.find((entry) => textOf(entry) === wanted || entry.getAttribute('aria-label') === wanted)
        ?? candidates.find((entry) => textOf(entry).startsWith(wanted));
    if (!match) {
      return null;
    }
    const rect = match.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      disabled: match.disabled === true,
      pressed: match.getAttribute('aria-pressed'),
      text: textOf(match),
    };
  })()`);
}

/** Clicks a user interface element with the (injected) mouse. @param {string} selector @param {string | null} [label] */
async function clickUi(selector, label = null) {
  const target = await element(selector, label);
  assert(target, `UI element not found: ${selector} "${label ?? ''}"`);
  assert(!target.disabled, `UI element is disabled: ${selector} "${label ?? ''}"`);
  await click(target);
  return target;
}

/** @param {string} selector @param {string} value */
function setSelect(selector, value) {
  return run(`(() => {
    const select = document.querySelector(${JSON.stringify(selector)});
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return select.value;
  })()`);
}

/** Sets a text or range input the way typing / dragging does (React listens to "input"). @param {string} selector @param {string | number} value @param {number} [index] */
function setInput(selector, value, index = 0) {
  return run(`(() => {
    const input = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
    if (!input) {
      return null;
    }
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(String(value))});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input.value;
  })()`);
}

const describe = () => api('describe()');
/** @returns {Promise<any>} */
const snapshot = () => api('projectSnapshot()');
/** @param {{ x: number, y: number, z: number }} position @returns {Promise<{ x: number, y: number, visible: boolean }>} */
const client = (position) => api(`worldToClient(${JSON.stringify(position)})`);
/** @param {string} componentId @param {string} pinId @returns {Promise<{ x: number, y: number, visible: boolean }>} */
const pinClient = (componentId, pinId) => api(`pinToClient(${JSON.stringify(componentId)}, ${JSON.stringify(pinId)})`);

/** @returns {Promise<{ left: number, top: number, width: number, height: number }>} */
function viewportRect() {
  return run(`(() => {
    const rect = document.querySelector(${JSON.stringify(VIEWPORT)}).getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  })()`);
}

async function viewportCenter() {
  const rect = await viewportRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

async function camera() {
  return (await describe()).camera;
}

/** Waits until a camera animation has finished and returns the camera state. */
async function settleCamera() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const state = await describe();
    if (!state.cameraAnimating) {
      await frames(2);
      return state.camera;
    }
    await sleep(40);
  }
  throw new Error('The camera did not come to rest');
}

/** @param {{ x: number, y: number, z: number }} a @param {{ x: number, y: number, z: number }} b */
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * Distance in millimetres between the mating point of a component pin and the mating point of
 * the socket it is seated in (world space, independent of the camera).
 * @param {string} partId @param {string} pinId @param {string} hostId @param {string} socketId
 */
async function seatGap(partId, pinId, hostId, socketId) {
  const pin = await api(`pinWorld(${JSON.stringify(partId)}, ${JSON.stringify(pinId)})`);
  const socket = await api(`pinWorld(${JSON.stringify(hostId)}, ${JSON.stringify(socketId)})`);
  assert(pin && socket, `pin ${pinId} or socket ${socketId} cannot be resolved`);
  return distance(pin.seat, socket.seat);
}

/**
 * Distance in millimetres between where a wire end is drawn and the wire anchor of a pin.
 * @param {string} wireId @param {'start' | 'end'} end @param {string} componentId @param {string} pinId
 */
async function wireEndGap(wireId, end, componentId, pinId) {
  const ends = await api(`wireEnds(${JSON.stringify(wireId)})`);
  const pin = await api(`pinWorld(${JSON.stringify(componentId)}, ${JSON.stringify(pinId)})`);
  assert(ends && pin, `wire ${wireId} or pin ${pinId} cannot be resolved`);
  return distance(ends[end], pin.anchor);
}

/** @param {any} project @param {string} name */
function byName(project, name) {
  const component = project.components.find((/** @type {any} */ entry) => entry.name === name);
  assert(component, `Component ${name} not found`);
  return component;
}

/** @param {any} component @param {string} pinId */
const pinOf = (component, pinId) => ({ componentId: component.id, pinId });

/** @param {any} project @param {{ componentId: string, pinId: string }} pin */
function netOf(project, pin) {
  return (
    project.nets.find((/** @type {any} */ net) =>
      net.pins.some((/** @type {any} */ member) => member.componentId === pin.componentId && member.pinId === pin.pinId),
    ) ?? null
  );
}

/** True when two pins belong to the same net of the project. @param {any} project @param {{ componentId: string, pinId: string }} a @param {{ componentId: string, pinId: string }} b */
function connected(project, a, b) {
  const net = netOf(project, a);
  return Boolean(net && net.pins.some((/** @type {any} */ member) => member.componentId === b.componentId && member.pinId === b.pinId));
}

/** Canonical text of the electrical connectivity (independent of net IDs and order). @param {any} project */
function netSignature(project) {
  return project.nets
    .map((/** @type {any} */ net) => net.pins.map((/** @type {any} */ pin) => `${pin.componentId}.${pin.pinId}`).sort().join(','))
    .sort()
    .join(' | ');
}

/** @param {any} project */
function netIdentities(project) {
  return project.nets.map((/** @type {any} */ net) => `${net.id}:${net.name}`).sort();
}

/**
 * Finds a point of a component that the pointer can actually grab: moves the pointer over
 * candidate points and asks the engine what it reports under the pointer.
 * @param {any} component
 * @param {Array<[number, number, number]>} offsets offsets from the component origin in millimetres
 */
async function findGrabPoint(component, offsets) {
  const origin = component.transform.position;
  for (const [dx, dy, dz] of offsets) {
    const point = await client({ x: origin.x + dx, y: origin.y + dy, z: origin.z + dz });
    if (!point.visible) {
      continue;
    }
    await move(point);
    const hover = (await describe()).hover;
    if (hover && hover.kind === 'component' && hover.componentId === component.id) {
      return point;
    }
  }
  throw new Error(`No point of ${component.name} can be picked in the current view`);
}

const GRAB = {
  resistor: /** @type {Array<[number, number, number]>} */ ([[0, 2.4, 0], [1.6, 2.4, 0], [-1.6, 2.4, 0]]),
  led: /** @type {Array<[number, number, number]>} */ ([[0, 8, 0], [0.8, 6, 0.8]]),
  arduino: /** @type {Array<[number, number, number]>} */ ([[10, 3.4, -8], [14, 3.4, -4], [-14, 3.4, 4], [0, 3.4, -14]]),
  breadboard830: /** @type {Array<[number, number, number]>} */ ([[66.04, 8.5, 0], [-76.2, 8.5, 0], [55.88, 8.5, 0]]),
  breadboard170: /** @type {Array<[number, number, number]>} */ ([[0, 8.5, 0], [10, 8.5, 0], [-10, 8.5, 0]]),
};

/** @param {string} label beginning of the palette entry name */
async function clickPalette(label) {
  return clickUi('.preview-palette__item', label);
}

async function selectTool() {
  const button = await element(EDIT_BUTTON, 'Seç');
  assert(button, 'Seç button not found');
  if (button.pressed !== 'true') {
    await click(button);
  }
}

async function topView() {
  await clickUi(NAV_BUTTON, 'Üst');
  await clickUi(NAV_BUTTON, 'Ortografik');
  return settleCamera();
}

let demoJson = '';

/** Restores the demo circuit, the demo camera and the select tool. */
async function reset() {
  await api(`openProjectJson(${JSON.stringify(demoJson)})`);
  await frames(3);
  if ((await describe()).operation) {
    await key('Escape');
  }
  await selectTool();
  await move(await viewportCenter().then((center) => ({ x: center.x + 330, y: center.y + 330 })));
}

/** @param {number} from @returns {Promise<Array<{ level: string, code: string | null, text: string }>>} */
const messagesSince = (from) => api(`messages(${from})`);

/** Mean colour of a small square of the window around a point. @param {{ x: number, y: number }} point @param {number} [half] */
async function colorAt(point, half = 3) {
  await frames(4);
  const image = await win.webContents.capturePage({
    x: Math.round(point.x) - half,
    y: Math.round(point.y) - half,
    width: half * 2,
    height: half * 2,
  });
  const bitmap = image.toBitmap();
  let red = 0;
  let green = 0;
  let blue = 0;
  const pixels = bitmap.length / 4;
  for (let offset = 0; offset < bitmap.length; offset += 4) {
    blue += bitmap[offset];
    green += bitmap[offset + 1];
    red += bitmap[offset + 2];
  }
  return { red: red / pixels, green: green / pixels, blue: blue / pixels };
}

// ---------------------------------------------------------------------------------------------
// Test registry
// ---------------------------------------------------------------------------------------------

/** @type {Array<{ name: string, body: () => Promise<unknown>, freshWindow: boolean }>} */
const tests = [];
/**
 * @param {string} name
 * @param {() => Promise<unknown>} body
 * @param {{ freshWindow?: boolean }} [options] `freshWindow` starts the test in a new window with a new engine.
 */
function test(name, body, options = {}) {
  tests.push({ name, body, freshWindow: options.freshWindow === true });
}

// --- Start-up ---------------------------------------------------------------------------------

test('01 Açılış: motor başlatma, WebGL 2 ve Türkçe arayüz', async () => {
  const state = await describe();
  equal(state.project, { name: 'Örnek Devre - LED', components: 7, wires: 8, nets: 5 }, 'demo project');
  equal([state.locale, state.quality, state.tool, state.simulationAvailable], ['tr', 'medium', 'select', false], 'initial state');
  const webgl = await api('webglInfo()');
  assert(webgl && String(webgl.version).startsWith('WebGL 2.0'), `WebGL 2 context expected, got ${JSON.stringify(webgl)}`);
  const ui = await run(`(() => {
    const labels = (selector) => Array.from(document.querySelectorAll(selector)).flatMap((entry) => [
      (entry.textContent ?? '').trim(),
      entry.getAttribute('aria-label') ?? '',
      entry.getAttribute('title') ?? '',
    ]).filter((text) => text.length > 0);
    return {
      lang: document.documentElement.lang,
      edit: labels('${EDIT_BUTTON}'),
      navigation: labels('${NAV_BUTTON}'),
      palette: document.querySelector('.preview-palette .preview-panel__title')?.textContent ?? '',
      badges: Array.from(document.querySelectorAll('.preview-badge')).map((entry) => (entry.textContent ?? '').trim()),
      quality: Array.from(document.querySelectorAll('.preview-topbar select')[0].options).map((option) => option.textContent),
      qualityLabel: document.querySelector('.preview-topbar .preview-field span')?.textContent ?? '',
    };
  })()`);
  equal(ui.lang, 'tr', 'document language');
  for (const label of ['Seç', 'Taşı', 'Döndür', 'Kablo Bağla', 'Sil', 'Sola Döndür', 'Sağa Döndür', 'Çoğalt', 'Geri Al', 'Yinele']) {
    assert(ui.edit.includes(label), `edit toolbar lacks "${label}"`);
  }
  for (const label of ['Perspektif', 'Ortografik', 'Üst', 'Ön', 'Yan', 'İzo', 'Üst Görünüm', 'Ön Görünüm', 'Yan Görünüm', 'İzometrik', 'Seçilene Odaklan', 'Tümünü Sığdır', 'Kamerayı Sıfırla', 'Hareket Hassasiyeti']) {
    assert(ui.navigation.includes(label), `navigation toolbar lacks "${label}"`);
  }
  assert(ui.navigation.some((/** @type {string} */ text) => text.startsWith('Üst Görünüm: ')), 'Turkish tooltip of the top view button');
  equal(ui.palette, 'Bileşen Ekle', 'palette title');
  equal(ui.quality, ['Düşük', 'Orta', 'Yüksek'], 'quality options');
  equal(ui.qualityLabel, 'Grafik Kalitesi', 'quality label');
  assert(ui.badges.includes('Simülasyon: bağlı değil'), 'the status bar must state that no simulation is connected');
  assert(ui.badges.includes('Geçici test varlıkları'), 'the temporary test assets must be labelled');
  return { webgl };
});

test('02 Varlık yükleme ve ilk görüntü', async () => {
  const loaded = await api('assetLoadTimes()');
  equal(loaded.length, 9, 'number of test assets');
  assert(loaded.every((/** @type {any} */ entry) => entry.ok), `assets failed to load: ${JSON.stringify(loaded)}`);
  const state = await describe();
  equal(state.stats.assets.assets, 9, 'cached assets');
  equal(state.stats.scene.instancesWithAsset, 7, 'instances drawn with their asset');
  const info = await api('rendererInfo()');
  equal([info.canvases, info.contextLost], [1, false], 'canvas and context');
  assert(info.geometries > 0 && info.programs > 0, 'GPU resources must exist after the first frame');
  const pixels = await api('pixelStatistics(32, 18)');
  assert(pixels.distinctColors >= 30, `the viewport looks blank: ${JSON.stringify(pixels)}`);
  assert(pixels.maxLuma - pixels.minLuma >= 60, `the viewport has no contrast: ${JSON.stringify(pixels)}`);
  assert(pixels.meanLuma < 110, `the lab environment must be dark, mean luma ${pixels.meanLuma}`);
  return { pixels, gpu: info };
});

// --- Camera -----------------------------------------------------------------------------------

test('03 Kamera: sağ tuşla döndürme ve açı sınırları', async () => {
  await reset();
  const rect = await viewportRect();
  const center = await viewportCenter();
  const before = await camera();
  await drag(center, { x: center.x + 160, y: center.y }, { button: 'right' });
  const orbited = await camera();
  const expected = (160 * (Math.PI * 1.2)) / rect.height * (180 / Math.PI);
  near(Math.abs(angleDifference(orbited.azimuth, before.azimuth)), expected, 2.5, 'azimuth change of a 160 px drag');
  near(orbited.polar, before.polar, 0.05, 'polar angle after a horizontal drag');
  near(orbited.distance, before.distance, 1e-6, 'distance after orbiting');
  equal(orbited.target, before.target, 'orbit target after orbiting');

  // Dragging far up and far down must stop at the limits instead of flipping the view.
  await drag({ x: center.x, y: rect.top + 520 }, { x: center.x, y: rect.top + 120 }, { button: 'right' });
  const low = await camera();
  near(low.polar, 90, 0.01, 'polar angle is clamped at the horizon');
  await drag({ x: center.x, y: rect.top + 130 }, { x: center.x, y: rect.top + 640 }, { button: 'right' });
  const high = await camera();
  assert(high.polar >= 0 && high.polar <= 1, `polar angle is clamped at the zenith, got ${high.polar}`);
  for (const value of [high.azimuth, high.polar, high.distance, high.target.x, high.target.y, high.target.z]) {
    assert(Number.isFinite(value), 'camera state must stay finite');
  }
  return { azimuthChange: angleDifference(orbited.azimuth, before.azimuth) };
});

test('04 Kamera: orta tuş ve Shift + sağ tuşla kaydırma', async () => {
  await reset();
  const center = await viewportCenter();
  const before = await camera();
  const anchorBefore = await client(before.target);
  await drag(center, { x: center.x + 120, y: center.y + 60 }, { button: 'middle' });
  const panned = await camera();
  const anchorAfter = await client(before.target);
  near(anchorAfter.x - anchorBefore.x, 120, 15, 'the scene follows the pointer horizontally');
  near(anchorAfter.y - anchorBefore.y, 60, 15, 'the scene follows the pointer vertically');
  equal([panned.azimuth, panned.polar, panned.distance], [before.azimuth, before.polar, before.distance], 'panning keeps angles and distance');
  near(panned.target.y, before.target.y, 1e-6, 'panning keeps the target height');

  await drag(center, { x: center.x - 90, y: center.y }, { button: 'right', modifiers: ['shift'] });
  const shifted = await camera();
  const anchorShifted = await client(before.target);
  near(anchorShifted.x - anchorAfter.x, -90, 15, 'Shift + right drag pans');
  equal([shifted.azimuth, shifted.polar], [before.azimuth, before.polar], 'Shift + right drag does not orbit');
});

test('05 Kamera: tekerlekle yakınlaştırma ve mesafe sınırları', async () => {
  await reset();
  const center = await viewportCenter();
  const before = await camera();
  await wheel(center, 120);
  const first = await camera();
  await wheel(center, -120);
  const second = await camera();
  assert(Math.abs(first.distance - before.distance) > 1, 'an injected wheel event changes the distance');
  near(second.distance, before.distance, before.distance * 0.01, 'the opposite wheel step restores the distance');

  // Direction as defined by the DOM: a negative deltaY (wheel pushed forward) zooms in.
  const dispatchWheel = (/** @type {number} */ deltaY, /** @type {number} */ count) =>
    run(`(() => {
      const viewport = document.querySelector(${JSON.stringify(VIEWPORT)});
      for (let index = 0; index < ${count}; index += 1) {
        viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: ${deltaY}, clientX: ${center.x}, clientY: ${center.y}, bubbles: true, cancelable: true }));
      }
      return true;
    })()`);
  await dispatchWheel(-100, 1);
  await frames(2);
  const zoomedIn = await camera();
  assert(zoomedIn.distance < second.distance, 'wheel forward zooms in');
  await dispatchWheel(-400, 120);
  await frames(2);
  const closest = await camera();
  near(closest.distance, 12, 0.01, 'zooming in stops at the minimum distance');
  await dispatchWheel(400, 200);
  await frames(2);
  const farthest = await camera();
  near(farthest.distance, 6000, 0.01, 'zooming out stops at the maximum distance');
  assert(Number.isFinite(farthest.target.x) && Number.isFinite(farthest.target.z), 'target stays finite');
  return { injectedWheelPositiveDeltaZoomsIn: first.distance < before.distance };
});

test('06 Kamera: görünüm düğmeleri, izdüşüm, sıfırlama, sığdırma ve klavye kısayolları', async () => {
  await reset();
  await clickUi(NAV_BUTTON, 'Üst');
  let state = await settleCamera();
  near(state.polar, 0, 0.5, 'top view polar');
  near(angleDifference(state.azimuth, 0), 0, 0.5, 'top view azimuth');
  await clickUi(NAV_BUTTON, 'Ön');
  state = await settleCamera();
  near(state.polar, 90, 0.5, 'front view polar');
  near(angleDifference(state.azimuth, 0), 0, 0.5, 'front view azimuth');
  await clickUi(NAV_BUTTON, 'Yan');
  state = await settleCamera();
  near(state.polar, 90, 0.5, 'side view polar');
  near(angleDifference(state.azimuth, 90), 0, 0.5, 'side view azimuth');
  await clickUi(NAV_BUTTON, 'İzo');
  state = await settleCamera();
  equal(state.projection, 'orthographic', 'isometric view is orthographic');
  near(state.polar, 54.7356, 0.5, 'isometric polar');
  near(angleDifference(state.azimuth, 45), 0, 0.5, 'isometric azimuth');
  await clickUi(NAV_BUTTON, 'Perspektif');
  equal((await settleCamera()).projection, 'perspective', 'Perspektif button');
  await clickUi(NAV_BUTTON, 'Ortografik');
  equal((await settleCamera()).projection, 'orthographic', 'Ortografik button');
  equal((await element(NAV_BUTTON, 'Ortografik'))?.pressed, 'true', 'Ortografik button is shown as active');

  await clickUi(NAV_BUTTON, 'Kamerayı Sıfırla');
  state = await settleCamera();
  equal(state.projection, 'perspective', 'reset projection');
  near(state.distance, 430, 0.5, 'reset distance');
  near(state.azimuth, 28, 0.2, 'reset azimuth');
  near(state.polar, 54, 0.2, 'reset polar');
  near(Math.hypot(state.target.x, state.target.y - 8, state.target.z), 0, 0.05, 'reset target');

  // Zoom far in, then "Tümünü Sığdır" must bring every component back into the viewport.
  await key('=');
  await key('=');
  await key('=');
  await clickUi(NAV_BUTTON, 'Tümünü Sığdır');
  await settleCamera();
  const rect = await viewportRect();
  const project = await snapshot();
  for (const component of project.components) {
    const point = await api(`componentToClient(${JSON.stringify(component.id)})`);
    assert(
      point.visible && point.x > rect.left && point.x < rect.left + rect.width && point.y > rect.top && point.y < rect.top + rect.height,
      `${component.name} is outside the viewport after "Tümünü Sığdır"`,
    );
  }

  const shortcuts = /** @type {Array<[string, (state: any) => boolean, string]>} */ ([
    ['7', (value) => value.polar < 0.5, 'key 7: top view'],
    ['1', (value) => Math.abs(value.polar - 90) < 0.5 && Math.abs(angleDifference(value.azimuth, 0)) < 0.5, 'key 1: front view'],
    ['3', (value) => Math.abs(value.polar - 90) < 0.5 && Math.abs(angleDifference(value.azimuth, 90)) < 0.5, 'key 3: side view'],
    ['9', (value) => value.projection === 'orthographic' && Math.abs(value.polar - 54.7356) < 0.5, 'key 9: isometric view'],
    ['5', (value) => value.projection === 'perspective', 'key 5: toggle projection'],
    ['0', (value) => Math.abs(value.distance - 430) < 0.5 && Math.abs(value.azimuth - 28) < 0.2, 'key 0: reset camera'],
  ]);
  for (const [code, check, message] of shortcuts) {
    await key(code);
    assert(check(await settleCamera()), message);
  }
});

test('07 Kamera: hareket hassasiyeti ayarı', async () => {
  await reset();
  const center = await viewportCenter();
  const measure = async () => {
    const start = await camera();
    await drag(center, { x: center.x + 100, y: center.y }, { button: 'right' });
    return Math.abs(angleDifference((await camera()).azimuth, start.azimuth));
  };
  const normal = await measure();
  await clickUi(NAV_BUTTON, 'Hareket Hassasiyeti');
  assert(await element('#notreda-camera-sensitivity'), 'the sensitivity slider is shown');
  equal(await setInput('#notreda-camera-sensitivity', 2), '2', 'slider value');
  await frames(2);
  const label = await run(`document.querySelector('.notreda-popover label').textContent`);
  assert(String(label).includes('Hareket Hassasiyeti') && String(label).includes('2.0'), `sensitivity label: ${label}`);
  const fast = await measure();
  near(fast / normal, 2, 0.1, 'double sensitivity doubles the orbit speed');
  await setInput('#notreda-camera-sensitivity', 1);
  await clickUi(NAV_BUTTON, 'Hareket Hassasiyeti');
  near(await measure(), normal, 0.5, 'sensitivity restored');
  return { degreesPer100px: normal };
});

// --- Selection --------------------------------------------------------------------------------

test('08 Seçim: tıklama, Ctrl ile çoklu seçim, alan seçimi, Esc ve Seçilene Odaklan', async () => {
  await reset();
  await topView();
  const project = await snapshot();
  const r1 = byName(project, 'R1');
  const r2 = byName(project, 'R2');
  const u1 = byName(project, 'U1');

  await click(await findGrabPoint(r1, GRAB.resistor));
  equal((await describe()).selection, { components: [r1.id], wires: [] }, 'click selects R1');
  const shown = await run(`document.querySelector('.preview-inspector .preview-keyvalue span')?.textContent ?? ''`);
  equal(shown, 'R1', 'the inspector shows the selected component');

  await click(await findGrabPoint(r2, GRAB.resistor), { modifiers: ['control'] });
  equal((await describe()).selection.components, [r1.id, r2.id], 'Ctrl + click adds R2');
  await click(await client({ ...r1.transform.position, y: r1.transform.position.y + 2.4 }), { modifiers: ['control'] });
  equal((await describe()).selection.components, [r2.id], 'Ctrl + click removes R1');

  await click(await client({ x: 120, y: 0, z: 80 }));
  equal((await describe()).selection, { components: [], wires: [] }, 'a click on the empty bench clears the selection');

  await drag(await client({ x: -50, y: 0, z: -100 }), await client({ x: 50, y: 0, z: -25 }));
  const marquee = (await describe()).selection;
  const selectedNames = marquee.components.map((/** @type {string} */ id) => project.components.find((/** @type {any} */ entry) => entry.id === id)?.name);
  equal(selectedNames, ['U1'], 'the rectangle selects exactly the Arduino-compatible board');
  assert(marquee.wires.length >= 2, `the rectangle selects the wires that start in it, got ${marquee.wires.length}`);

  await key('Escape');
  equal((await describe()).selection, { components: [], wires: [] }, 'Escape clears the selection');

  await click(await findGrabPoint(r1, GRAB.resistor));
  const before = await camera();
  await clickUi(NAV_BUTTON, 'Seçilene Odaklan');
  const focused = await settleCamera();
  assert(focused.distance < before.distance * 0.5, 'focusing a small part moves the camera closer');
  near(Math.hypot(focused.target.x - r1.transform.position.x, focused.target.z - r1.transform.position.z), 0, 6, 'the camera targets the selected part');
});

// --- Placement --------------------------------------------------------------------------------

test('09 Yerleştirme: paletten seçip breadboard deliklerine oturtma (perspektif görünüm)', async () => {
  await reset();
  const before = await snapshot();
  const board = byName(before, 'BB1');
  await clickPalette('Direnç');
  let state = await describe();
  equal(state.operation, 'placement', 'placement starts');
  assert(await element(EDIT_BUTTON, 'İptal'), 'the toolbar offers to cancel the placement');
  const target = await pinClient(board.id, 'C52');
  await move(target);
  equal((await snapshot()).components.length, 7, 'moving the preview does not change the project');
  await click(target);
  const after = await snapshot();
  equal(after.components.length, 8, 'one component was added');
  const resistor = byName(after, 'R3');
  equal(
    resistor.contacts,
    [
      { pinId: '1', target: { componentId: board.id, pinId: 'C50' } },
      { pinId: '2', target: { componentId: board.id, pinId: 'C54' } },
    ],
    'the resistor is seated in the holes under the pointer',
  );
  near(resistor.transform.position.y, 8.5, 1e-6, 'seat height');
  near(resistor.transform.position.x, column(52), 1e-6, 'seat X');
  near(resistor.transform.position.z, BOARD_Z + row('C'), 1e-6, 'seat Z');
  assert(connected(after, pinOf(resistor, '1'), pinOf(board, 'C50')), 'pin 1 shares a net with its hole');
  assert(!connected(after, pinOf(resistor, '1'), pinOf(resistor, '2')), 'a resistor does not short its own pins');
  state = await describe();
  equal([state.operation, state.tool, state.selection.components], [null, 'select', [resistor.id]], 'state after placing');
  equal(state.history.canUndo, true, 'placement can be undone');
  // The seated pins are drawn exactly in their holes.
  near(await seatGap(resistor.id, '1', board.id, 'C50'), 0, 1e-3, 'pin 1 sits in C50 (mm)');
  near(await seatGap(resistor.id, '2', board.id, 'C54'), 0, 1e-3, 'pin 2 sits in C54 (mm)');
});

test('10 Yerleştirme: çakışma reddedilir, Türkçe uyarı gösterilir', async () => {
  await reset();
  const before = await snapshot();
  const board = byName(before, 'BB1');
  const messagesBefore = (await describe()).messageCount;
  await clickPalette('Arduino');
  const target = await client({ x: board.transform.position.x + 40, y: 8.5, z: board.transform.position.z });
  await click(target);
  const after = await snapshot();
  equal(after.components.length, 7, 'a colliding placement adds nothing');
  const messages = await messagesSince(messagesBefore);
  const warning = messages.find((entry) => entry.code === 'PLACEMENT_COLLISION');
  assert(warning, `expected a collision warning, got ${JSON.stringify(messages)}`);
  assert(warning.text.includes('çakışıyor') && warning.text.includes('BB1'), `Turkish collision message: ${warning.text}`);
  const status = await run(`document.querySelector('.preview-status')?.textContent ?? ''`);
  equal(status, warning.text, 'the status bar shows the warning');
  equal((await describe()).operation, 'placement', 'the placement stays active after a rejected click');
  await key('Escape');
  equal((await describe()).operation, null, 'Escape ends the placement');
  return { message: warning.text };
});

test('11 Yerleştirme: İptal düğmesi, Esc ve sağ tık ile vazgeçme', async () => {
  await reset();
  await clickPalette('Buton');
  equal((await describe()).operation, 'placement', 'placement starts');
  await clickUi(EDIT_BUTTON, 'İptal');
  equal((await describe()).operation, null, 'İptal button');
  await clickPalette('Buton');
  await move(await viewportCenter());
  await key('Escape');
  equal((await describe()).operation, null, 'Escape (focus is on the viewport after the palette click)');
  await clickPalette('Buton');
  const center = await viewportCenter();
  await move(center);
  await click(center, { button: 'right' });
  equal((await describe()).operation, null, 'secondary click');
  await clickPalette('Buton');
  await clickPalette('Buton');
  equal((await describe()).operation, null, 'clicking the active palette entry again');
  equal((await snapshot()).components.length, 7, 'nothing was placed');
});

test('12 Yerleştirme: paletten sürükle-bırak (DOM sürükleme olayları)', async () => {
  await reset();
  const before = await snapshot();
  const board = byName(before, 'BB1');
  const anode = await pinClient(board.id, 'D40');
  const cathode = await pinClient(board.id, 'D41');
  const drop = { x: (anode.x + cathode.x) / 2, y: (anode.y + cathode.y) / 2 };
  // The operating system drag loop cannot be driven by injected input, so the HTML drag
  // events are dispatched in the page. Everything after the events is the normal code path.
  const outcome = await run(`(() => {
    const item = Array.from(document.querySelectorAll('.preview-palette__item')).find((entry) => (entry.textContent ?? '').includes('Yeşil'));
    const viewport = document.querySelector(${JSON.stringify(VIEWPORT)});
    const dataTransfer = new DataTransfer();
    const at = { clientX: ${drop.x}, clientY: ${drop.y}, bubbles: true, cancelable: true, dataTransfer };
    item.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
    const during = ${API}.describe().operation;
    viewport.dispatchEvent(new DragEvent('dragenter', at));
    const accepted = !viewport.dispatchEvent(new DragEvent('dragover', at));
    viewport.dispatchEvent(new DragEvent('drop', at));
    item.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
    return { during, accepted };
  })()`);
  equal(outcome, { during: 'placement', accepted: true }, 'drag feedback');
  await frames(3);
  const after = await snapshot();
  const led = byName(after, 'D2');
  equal(led.definitionId, 'notreda.test.led-5mm-green', 'dropped definition');
  equal(
    led.contacts,
    [
      { pinId: 'A', target: { componentId: board.id, pinId: 'D40' } },
      { pinId: 'K', target: { componentId: board.id, pinId: 'D41' } },
    ],
    'the LED is seated where it was dropped',
  );
  equal((await describe()).operation, null, 'the drag has ended');
});

// --- Moving, rotating, duplicating, deleting ----------------------------------------------------

test('13 Taşıma: oturtulmuş direnç başka deliklere, kablolu kart tezgâh üzerinde', async () => {
  await reset();
  await topView();
  const before = await snapshot();
  const board = byName(before, 'BB1');
  const r2 = byName(before, 'R2');
  const u1 = byName(before, 'U1');
  assert(connected(before, pinOf(u1, 'D2'), pinOf(r2, '1')), 'precondition: D2 reaches R2');

  const grab = await findGrabPoint(r2, GRAB.resistor);
  const target = await client({ x: column(44), y: 8.5 + 2.4, z: BOARD_Z + row('C') });
  await drag(grab, { x: target.x + (grab.x - (await client({ ...r2.transform.position, y: 8.5 + 2.4 })).x), y: target.y }, { steps: 14 });
  let after = await snapshot();
  equal(
    byName(after, 'R2').contacts,
    [
      { pinId: '1', target: { componentId: board.id, pinId: 'C42' } },
      { pinId: '2', target: { componentId: board.id, pinId: 'C46' } },
    ],
    'R2 is seated in its new holes',
  );
  assert(!connected(after, pinOf(u1, 'D2'), pinOf(r2, '1')), 'moving the resistor away opens the connection');
  assert(connected(after, pinOf(r2, '1'), pinOf(board, 'C42')), 'the new seat is an electrical contact');
  equal(byName(after, 'R2').id, r2.id, 'the component keeps its identifier');

  await key('Z', ['control']);
  after = await snapshot();
  equal(byName(after, 'R2').contacts, r2.contacts, 'undo restores the seat');
  equal(netSignature(after), netSignature(before), 'undo restores the nets');

  // A board with four wires attached is dragged across the bench.
  const signalWire = before.wires.find((/** @type {any} */ wire) => wire.start.pin?.componentId === u1.id && wire.start.pin.pinId === 'D13');
  assert(signalWire, 'the D13 wire exists');
  const grabBoard = await findGrabPoint(u1, GRAB.arduino);
  const pinBefore = await pinClient(u1.id, 'D13');
  await drag(grabBoard, { x: grabBoard.x + 70, y: grabBoard.y - 40 }, { steps: 12 });
  after = await snapshot();
  const moved = byName(after, 'U1');
  assert(moved.transform.position.x - u1.transform.position.x > 12, 'the board moved right');
  assert(moved.transform.position.z - u1.transform.position.z < -6, 'the board moved away');
  near(moved.transform.position.y, 0, 1e-6, 'the board stays on the bench');
  near(moved.transform.position.x / PITCH, Math.round(moved.transform.position.x / PITCH), 1e-6, 'grid snapping (X)');
  equal(netSignature(after), netSignature(before), 'moving a wired board keeps every net');
  equal(netIdentities(after), netIdentities(before), 'net identifiers and names are stable');
  equal(after.wires.map((/** @type {any} */ wire) => [wire.id, wire.start.pin, wire.end.pin]), before.wires.map((/** @type {any} */ wire) => [wire.id, wire.start.pin, wire.end.pin]), 'wire ends are unchanged');
  const pinAfter = await pinClient(u1.id, 'D13');
  near(pinAfter.x - pinBefore.x, 70, 6, 'the pin moved with the board');
  near(await wireEndGap(signalWire.id, 'start', u1.id, 'D13'), 0, 1e-3, 'the wire end is drawn at its pin (mm)');
  const wireStart = await api(`wireToClient(${JSON.stringify(signalWire.id)}, 0)`);
  near(Math.hypot(wireStart.x - pinAfter.x, wireStart.y - pinAfter.y), 0, 3, 'seen from above the wire leaves straight above its pin');
  for (const wire of after.wires) {
    near(await wireEndGap(wire.id, 'start', wire.start.pin.componentId, wire.start.pin.pinId), 0, 1e-3, `start of ${wire.id}`);
    near(await wireEndGap(wire.id, 'end', wire.end.pin.componentId, wire.end.pin.pinId), 0, 1e-3, `end of ${wire.id}`);
  }
});

test('14 Döndürme: R tuşu, kablolar ve oturtulmuş parçalar birlikte döner', async () => {
  await reset();
  await topView();
  const before = await snapshot();
  const u1 = byName(before, 'U1');
  const board = byName(before, 'BB1');
  const r1 = byName(before, 'R1');

  await click(await findGrabPoint(u1, GRAB.arduino));
  await key('R');
  let after = await snapshot();
  // R is "Sağa Döndür": clockwise seen from above, so the heading about +Y decreases.
  near(angleDifference(byName(after, 'U1').transform.rotation.y, u1.transform.rotation.y), -90, 1e-6, 'R rotates a quarter turn clockwise');
  equal(byName(after, 'U1').transform.position, u1.transform.position, 'the board turns about its own origin');
  equal(netSignature(after), netSignature(before), 'rotating a wired board keeps every net');
  const signalWire = before.wires.find((/** @type {any} */ wire) => wire.start.pin?.componentId === u1.id && wire.start.pin.pinId === 'D13');
  const anchorBefore = { x: u1.transform.position.x - 5.334, y: 11.9, z: u1.transform.position.z - 24.13 };
  const anchorAfter = (await api(`pinWorld(${JSON.stringify(u1.id)}, 'D13')`)).anchor;
  near(distance(anchorBefore, anchorAfter), Math.hypot(5.334, 24.13) * Math.SQRT2, 1e-3, 'pin D13 swung a quarter turn about the board origin');
  near(await wireEndGap(signalWire.id, 'start', u1.id, 'D13'), 0, 1e-3, 'the wire end followed the rotated pin (mm)');
  await key('R', ['shift']);
  after = await snapshot();
  near(angleDifference(byName(after, 'U1').transform.rotation.y, u1.transform.rotation.y), 0, 1e-6, 'Shift + R rotates back');
  // The toolbar buttons do what their labels say.
  await clickUi(EDIT_BUTTON, 'Sola Döndür');
  near(angleDifference(byName(await snapshot(), 'U1').transform.rotation.y, u1.transform.rotation.y), 90, 1e-6, '"Sola Döndür" turns counter-clockwise');
  await clickUi(EDIT_BUTTON, 'Sağa Döndür');
  near(angleDifference(byName(await snapshot(), 'U1').transform.rotation.y, u1.transform.rotation.y), 0, 1e-6, '"Sağa Döndür" turns clockwise');

  // Make room, then rotate the populated breadboard.
  equal(await setInput('.preview-number input', '-150', 2), '-150', 'Z field of the inspector');
  await clickUi('.preview-inspector .preview-button', 'Uygula');
  near(byName(await snapshot(), 'U1').transform.position.z, -150, 1e-6, 'numeric positioning');

  const reference = await snapshot();
  await click(await findGrabPoint(board, GRAB.breadboard830));
  equal((await describe()).selection.components, [board.id], 'the breadboard is selected');
  await key('R');
  after = await snapshot();
  near(Math.abs(angleDifference(byName(after, 'BB1').transform.rotation.y, 0)), 90, 1e-6, 'the breadboard turned by a quarter turn');
  for (const name of ['R1', 'R2', 'D1', 'SW1', 'C1']) {
    equal(byName(after, name).contacts, byName(reference, name).contacts, `${name} stays in its holes`);
    assert(
      Math.abs(angleDifference(byName(after, name).transform.rotation.y, byName(reference, name).transform.rotation.y)) > 89,
      `${name} turned with the breadboard`,
    );
  }
  equal(netSignature(after), netSignature(reference), 'rotating the breadboard keeps every net');
  equal(netIdentities(after), netIdentities(reference), 'net identifiers and names are stable');
  for (const [pinId, holeId] of [['1', 'H12'], ['2', 'H16']]) {
    near(await seatGap(r1.id, pinId, board.id, holeId), 0, 1e-3, `R1 pin ${pinId} is still in ${holeId} (mm)`);
  }
  for (const wire of after.wires) {
    near(await wireEndGap(wire.id, 'start', wire.start.pin.componentId, wire.start.pin.pinId), 0, 1e-3, `start of ${wire.id}`);
    near(await wireEndGap(wire.id, 'end', wire.end.pin.componentId, wire.end.pin.pinId), 0, 1e-3, `end of ${wire.id}`);
  }
});

test('15 Çoğaltma, silme, geri alma ve yineleme', async () => {
  await reset();
  await topView();
  const before = await snapshot();
  const r2 = byName(before, 'R2');
  const u1 = byName(before, 'U1');
  await click(await findGrabPoint(r2, GRAB.resistor));
  await key('D', ['control']);
  let project = await snapshot();
  equal(project.components.length, 8, 'Ctrl + D adds a copy');
  const copy = byName(project, 'R3');
  assert(copy.id !== r2.id && copy.definitionId === r2.definitionId, 'the copy has its own identifier');
  equal(copy.contacts ?? [], [], 'the copy is not plugged in anywhere');
  equal((await describe()).selection.components, [copy.id], 'the copy is selected');
  equal(netSignature(project), netSignature(before), 'a copy does not change connectivity');

  await key('Delete');
  equal((await snapshot()).components.length, 7, 'Delete removes the selected copy');
  await key('Z', ['control']);
  equal((await snapshot()).components.length, 8, 'Ctrl + Z restores it');
  await key('Z', ['control']);
  equal((await snapshot()).components.length, 7, 'Ctrl + Z undoes the duplication');
  await key('Y', ['control']);
  equal((await snapshot()).components.length, 8, 'Ctrl + Y redoes it');
  await clickUi(EDIT_BUTTON, 'Geri Al');
  equal((await snapshot()).components.length, 7, 'the Geri Al button undoes');
  equal((await element(EDIT_BUTTON, 'Yinele'))?.disabled, false, 'Yinele is available');
  await clickUi(EDIT_BUTTON, 'Yinele');
  equal((await snapshot()).components.length, 8, 'the Yinele button redoes');
  await clickUi(EDIT_BUTTON, 'Geri Al');

  // Deleting a board removes the wires attached to it and updates the nets.
  await click(await findGrabPoint(u1, GRAB.arduino));
  await clickUi(EDIT_BUTTON, 'Sil');
  project = await snapshot();
  equal([project.components.length, project.wires.length], [6, 4], 'the board and its four wires are gone');
  assert(project.nets.every((/** @type {any} */ net) => net.pins.every((/** @type {any} */ pin) => pin.componentId !== u1.id)), 'no net references the removed board');
  assert(project.wires.every((/** @type {any} */ wire) => wire.start.pin?.componentId !== u1.id && wire.end.pin?.componentId !== u1.id), 'no wire references the removed board');
  await key('Z', ['control']);
  project = await snapshot();
  equal([project.components.length, project.wires.length], [7, 8], 'undo restores board and wires');
  equal(netSignature(project), netSignature(before), 'undo restores the nets');
  equal(netIdentities(project), netIdentities(before), 'undo restores net identifiers');
});

// --- Wires ------------------------------------------------------------------------------------

test('16 Kablo: bağlama, yönlendirme noktası, iptal yolları ve geçersiz bağlantı', async () => {
  await reset();
  const before = await snapshot();
  const board = byName(before, 'BB1');
  await clickUi(EDIT_BUTTON, 'Kablo Bağla');
  equal((await describe()).tool, 'wire', 'wire tool');

  const start = await pinClient(board.id, 'A20');
  await move(start);
  equal((await describe()).hoverLabel, 'BB1 · A20', 'the connection point under the pointer is named');
  equal((await describe()).hover, { kind: 'pin', pin: pinOf(board, 'A20'), compatible: true, reason: null }, 'hover feedback');
  await click(start);
  let state = await describe();
  equal(state.operation, 'wire-draft', 'a wire is under construction');
  equal(state.wireDraft?.start, pinOf(board, 'A20'), 'draft start');
  assert(await element(EDIT_BUTTON, 'Bağlantıyı İptal Et'), 'the toolbar offers "Bağlantıyı İptal Et"');
  equal((await snapshot()).wires.length, 8, 'an unfinished wire is not part of the project');

  await click(await client({ x: -20, y: 18, z: 66 }));
  equal((await describe()).wireDraft?.routePointCount, 1, 'a click on free space adds a routing point');
  const end = await pinClient(board.id, 'A45');
  await move(end);
  equal((await describe()).hoverLabel, 'BB1 · A45', 'target connection point');
  await click(end);
  let project = await snapshot();
  equal(project.wires.length, 9, 'the wire was created');
  const wire = project.wires[project.wires.length - 1];
  equal([wire.start.pin, wire.end.pin], [pinOf(board, 'A20'), pinOf(board, 'A45')], 'wire ends reference component and pin IDs');
  equal(wire.route.points.length, 1, 'routing point is stored');
  near(wire.route.points[0].y, 18, 1e-6, 'routing height');
  assert(wire.netId !== null && connected(project, pinOf(board, 'A20'), pinOf(board, 'A45')), 'the wire joins both strips in one net');
  equal(netOf(project, pinOf(board, 'A20')).id, wire.netId, 'wire.netId names that net');
  state = await describe();
  equal([state.operation, state.tool, state.selection.wires], [null, 'wire', [wire.id]], 'state after connecting');

  // Three ways to abandon an unfinished wire; none of them may touch the project.
  const other = await pinClient(board.id, 'A10');
  await click(other);
  equal((await describe()).operation, 'wire-draft', 'second draft');
  await clickUi(EDIT_BUTTON, 'Bağlantıyı İptal Et');
  equal((await describe()).operation, null, '"Bağlantıyı İptal Et" cancels');
  await click(other);
  await key('Escape');
  equal((await describe()).operation, null, 'Escape cancels');
  await click(other);
  await click(await client({ x: -70, y: 18, z: 70 }), { button: 'right' });
  equal((await describe()).operation, null, 'secondary click cancels');
  equal((await snapshot()).wires.length, 9, 'cancelled drafts leave no wire behind');

  // Invalid connections are refused with a readable message.
  const messagesBefore = (await describe()).messageCount;
  await click(other);
  await click(other);
  let messages = await messagesSince(messagesBefore);
  assert(messages.some((entry) => entry.code === 'CONNECTION_SAME_PIN'), `same pin must be refused: ${JSON.stringify(messages)}`);
  equal((await describe()).operation, 'wire-draft', 'the draft survives a refused click');
  await move(await pinClient(board.id, 'A12'));
  equal((await describe()).hoverLabel, 'BB1 · A12', 'a free, compatible target shows only its name');
  equal((await describe()).hover?.compatible, true, 'compatible target');
  // A20 already holds the end of the first wire: a breadboard hole takes one lead.
  await move(start);
  let hover = (await describe()).hover;
  equal([hover?.compatible, hover?.reason], [false, 'CONNECTION_OCCUPIED'], 'an occupied hole is marked as incompatible');
  assert(String((await describe()).hoverLabel).startsWith('BB1 · A20 - Bu bağlantı noktası dolu'), 'the tooltip explains why');
  await click(start);
  equal((await describe()).operation, 'wire-draft', 'the draft survives a click on an occupied point');
  await key('Escape');

  await move(start);
  await click(start);
  messages = await messagesSince(messagesBefore);
  const occupied = messages.filter((entry) => entry.code === 'CONNECTION_OCCUPIED');
  assert(occupied.length >= 2, `occupied points must be refused: ${JSON.stringify(messages)}`);
  equal(occupied[0].text, 'Bu bağlantı noktası dolu: BB1 · A20.', 'Turkish message');
  equal((await describe()).operation, null, 'no wire starts on an occupied point');
  hover = (await describe()).hover;
  equal(hover?.compatible, false, 'feedback without a draft');
  equal((await snapshot()).wires.length, 9, 'refused connections add nothing');

  // Wires that cross in space stay electrically separate.
  for (const [from, to] of [['B8', 'D24'], ['D10', 'B22']]) {
    await click(await pinClient(board.id, from));
    await click(await pinClient(board.id, to));
  }
  project = await snapshot();
  equal(project.wires.length, 11, 'two crossing wires were created');
  assert(connected(project, pinOf(board, 'B8'), pinOf(board, 'D24')), 'first wire connects its ends');
  assert(connected(project, pinOf(board, 'D10'), pinOf(board, 'B22')), 'second wire connects its ends');
  assert(!connected(project, pinOf(board, 'B8'), pinOf(board, 'D10')), 'crossing wires are not joined');
  return { wireId: wire.id };
});

test('17 Kablo düzenleme: renk, eğrilik, yönlendirme noktaları, uç ayırma, yeniden bağlama, silme', async () => {
  await reset();
  const board = byName(await snapshot(), 'BB1');
  await clickUi(EDIT_BUTTON, 'Kablo Bağla');
  await click(await pinClient(board.id, 'A20'));
  await click(await client({ x: -20, y: 18, z: 66 }));
  await click(await pinClient(board.id, 'A45'));
  await selectTool();
  let project = await snapshot();
  const wireId = project.wires[project.wires.length - 1].id;
  const current = async () => (await snapshot()).wires.find((/** @type {any} */ entry) => entry.id === wireId);
  equal((await describe()).selection.wires, [wireId], 'the new wire is selected');
  const title = await run(`document.querySelector('.preview-inspector .preview-section h3')?.textContent ?? ''`);
  equal(title, 'Kablo', 'the inspector shows the wire');

  // Colour ("Kablo Rengi").
  const colourBefore = (await current()).color;
  await clickUi('.preview-swatch', 'Turuncu');
  const colourAfter = (await current()).color;
  assert(colourAfter !== colourBefore && /^#[0-9a-f]{6}$/.test(colourAfter), `colour changed to ${colourAfter}`);
  equal((await element('.preview-swatch', 'Turuncu'))?.pressed, 'true', 'the swatch is shown as active');

  // Curvature ("Kablo Eğriliği").
  equal(await setInput('.preview-inspector input[type="range"]', 0.8), '0.8', 'curvature slider');
  await frames(2);
  near((await current()).route.curvature, 0.8, 1e-9, 'curvature is stored');

  // Dragging a routing point.
  let handles = await api(`wireHandles(${JSON.stringify(wireId)})`);
  const pointBefore = (await current()).route.points[0];
  await drag(handles.routePoints[0], { x: handles.routePoints[0].x + 60, y: handles.routePoints[0].y - 10 }, { steps: 8 });
  const pointAfter = (await current()).route.points[0];
  assert(Math.hypot(pointAfter.x - pointBefore.x, pointAfter.z - pointBefore.z) > 8, 'the routing point moved');
  near(pointAfter.y, pointBefore.y, 1e-6, 'a plain drag keeps the height of the routing point');
  equal((await describe()).activeRoutePoint, 0, 'the dragged point is the active point');

  // Double click inserts a routing point; the inspector removes one.
  const onWire = await api(`wireToClient(${JSON.stringify(wireId)}, 0.2)`);
  await doubleClick(onWire);
  equal((await current()).route.points.length, 2, 'double click inserts a routing point');
  await clickUi('.preview-inspector .preview-list .preview-button', '×');
  equal((await current()).route.points.length, 1, 'the inspector removes a routing point');

  // Dragging the small handle in the middle of a span inserts a point as well.
  handles = await api(`wireHandles(${JSON.stringify(wireId)})`);
  const insert = handles.spanMidpoints[0];
  await drag(insert, { x: insert.x - 25, y: insert.y - 25 }, { steps: 6 });
  equal((await current()).route.points.length, 2, 'dragging a span handle inserts a routing point');
  // The inserted point is the active one: Delete removes it and keeps the wire.
  equal((await describe()).activeRoutePoint, 0, 'the inserted point is active');
  await key('Delete');
  equal([(await snapshot()).wires.length, (await current()).route.points.length], [9, 1], 'Delete removes the active routing point only');
  equal((await describe()).activeRoutePoint, null, 'no routing point is active afterwards');

  // Disconnecting an end keeps the wire but removes the electrical connection.
  await clickUi('.preview-inspector .preview-button', 'Bitiş Ucunu Ayır');
  let wire = await current();
  equal([wire.end.pin, wire.netId], [null, null], 'the end is loose and the wire has no net');
  assert(wire.end.position && Number.isFinite(wire.end.position.x), 'a loose end has a position');
  project = await snapshot();
  assert(!connected(project, pinOf(board, 'A20'), pinOf(board, 'A45')), 'the strips are separate again');
  equal((await element('.preview-inspector .preview-button', 'Bitiş Ucunu Ayır'))?.disabled, true, 'the button is disabled for a loose end');

  // Dragging the loose end onto another connection point reconnects it.
  handles = await api(`wireHandles(${JSON.stringify(wireId)})`);
  await drag(handles.end, await pinClient(board.id, 'A50'), { steps: 10 });
  wire = await current();
  equal(wire.end.pin, pinOf(board, 'A50'), 'the end is connected to the new point');
  project = await snapshot();
  assert(connected(project, pinOf(board, 'A20'), pinOf(board, 'A50')), 'the new connection is electrical');
  assert(wire.netId === netOf(project, pinOf(board, 'A20')).id, 'wire.netId follows');

  // Undo / redo across wire edits.
  await key('Z', ['control']);
  equal((await current()).end.pin, null, 'undo detaches the end again');
  await key('Y', ['control']);
  equal((await current()).end.pin, pinOf(board, 'A50'), 'redo reattaches it');

  // Delete.
  await key('Delete');
  project = await snapshot();
  equal(project.wires.length, 8, 'Delete removes the selected wire');
  assert(!netOf(project, pinOf(board, 'A20')), 'no net is left behind');
});

// --- Breadboards ------------------------------------------------------------------------------

test('18 Breadboard: bölünebilir güç hattı köprüsü ağları değiştirir', async () => {
  await reset();
  await topView();
  const before = await snapshot();
  const board = byName(before, 'BB1');
  const u1 = byName(before, 'U1');
  const r2 = byName(before, 'R2');
  const d1 = byName(before, 'D1');
  assert(connected(before, pinOf(u1, 'GND2'), pinOf(r2, '2')), 'precondition: ground reaches R2 through the bridged rail');
  await click(await findGrabPoint(board, GRAB.breadboard830));
  const bridge = '.preview-inspector .preview-list li';
  const toggle = async () => {
    const target = await run(`(() => {
      const item = Array.from(document.querySelectorAll(${JSON.stringify(bridge)})).find((entry) => (entry.firstElementChild?.textContent ?? '').trim() === '- TN');
      const button = item?.querySelector('button');
      if (!button) {
        return null;
      }
      const rect = button.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, text: button.textContent.trim() };
    })()`);
    assert(target, 'the rail bridge "- TN" is listed in the inspector');
    await click(target);
    return target.text;
  };
  equal(await toggle(), 'Bağlı', 'the bridge is closed by default');
  let project = await snapshot();
  equal(byName(project, 'BB1').links, { 'bridge-TN': false }, 'the link state is stored on the instance');
  assert(!connected(project, pinOf(u1, 'GND2'), pinOf(r2, '2')), 'opening the bridge splits the ground rail');
  assert(connected(project, pinOf(u1, 'GND2'), pinOf(d1, 'K')), 'the left half of the rail still reaches the LED');
  equal(project.nets.length, before.nets.length + 1, 'one net became two');
  equal(await toggle(), 'Ayrık', 'the button shows the open state');
  project = await snapshot();
  assert(connected(project, pinOf(u1, 'GND2'), pinOf(r2, '2')), 'closing the bridge joins the rail again');
  equal(netSignature(project), netSignature(before), 'connectivity is back to the start');
});

test('19 Birden çok breadboard: yerleştirme, kartlar arası kablo, taşıma ve döndürmede tutarlılık', async () => {
  await reset();
  await topView();
  const start = await snapshot();
  const board = byName(start, 'BB1');
  await clickPalette('Mini breadboard');
  await click(await client({ x: 115, y: 0, z: -60 }));
  let project = await snapshot();
  const second = byName(project, 'BB2');
  equal(second.definitionId, 'notreda.test.breadboard-170', 'second breadboard definition');
  near(second.transform.position.y, 0, 1e-6, 'it rests on the bench');

  await clickPalette('Direnç');
  await click(await pinClient(second.id, 'C8'));
  project = await snapshot();
  const resistor = byName(project, 'R3');
  equal(
    resistor.contacts,
    [
      { pinId: '1', target: { componentId: second.id, pinId: 'C6' } },
      { pinId: '2', target: { componentId: second.id, pinId: 'C10' } },
    ],
    'the resistor is seated in the second breadboard',
  );

  await clickUi(EDIT_BUTTON, 'Kablo Bağla');
  await click(await pinClient(board.id, 'E60'));
  await click(await pinClient(second.id, 'A6'));
  await selectTool();
  project = await snapshot();
  equal(project.wires.length, 9, 'a wire between the breadboards');
  assert(connected(project, pinOf(board, 'E60'), pinOf(resistor, '1')), 'board 1 reaches the resistor on board 2 through the strip');
  assert(!connected(project, pinOf(board, 'E60'), pinOf(resistor, '2')), 'the other resistor pin is on a different strip');
  // Holes with the same name on different boards are different connection points.
  assert(!connected(project, pinOf(board, 'A6'), pinOf(second, 'A6')), 'same hole name, different board: not connected');
  const reference = project;

  const check = async (/** @type {string} */ step) => {
    const now = await snapshot();
    equal(byName(now, 'R3').contacts, resistor.contacts, `${step}: the resistor stays in its holes`);
    equal(netSignature(now), netSignature(reference), `${step}: nets are unchanged`);
    equal(netIdentities(now), netIdentities(reference), `${step}: net identifiers are unchanged`);
    for (const [pinId, holeId] of [['1', 'C6'], ['2', 'C10']]) {
      near(await seatGap(resistor.id, pinId, second.id, holeId), 0, 1e-3, `${step}: pin ${pinId} sits in ${holeId} (mm)`);
    }
    const wire = now.wires[now.wires.length - 1];
    near(await wireEndGap(wire.id, 'start', board.id, 'E60'), 0, 1e-3, `${step}: the wire starts at E60 of board 1 (mm)`);
    near(await wireEndGap(wire.id, 'end', second.id, 'A6'), 0, 1e-3, `${step}: the wire ends at A6 of board 2 (mm)`);
    return now;
  };
  await check('after wiring');

  const grab = await findGrabPoint(second, GRAB.breadboard170);
  await drag(grab, { x: grab.x - 45, y: grab.y + 30 }, { steps: 10 });
  let moved = await check('after moving the board');
  assert(byName(moved, 'BB2').transform.position.x < second.transform.position.x - 8, 'the second breadboard moved');
  near(
    byName(moved, 'R3').transform.position.x - byName(moved, 'BB2').transform.position.x,
    resistor.transform.position.x - second.transform.position.x,
    1e-6,
    'the resistor moved with its board',
  );

  await click(await findGrabPoint(byName(moved, 'BB2'), GRAB.breadboard170));
  await key('R');
  moved = await check('after rotating the board');
  near(Math.abs(angleDifference(byName(moved, 'BB2').transform.rotation.y, 0)), 90, 1e-6, 'the second breadboard was rotated');
});

// --- Persistence ------------------------------------------------------------------------------

test('20 Kaydetme ve geri yükleme: proje dosyası birebir geri gelir, geçersiz dosya reddedilir', async () => {
  await reset();
  const board = byName(await snapshot(), 'BB1');
  await clickPalette('Elektrolitik');
  await click(await pinClient(board.id, 'B58'));
  await clickUi(EDIT_BUTTON, 'Kablo Bağla');
  await click(await pinClient(board.id, 'A5'));
  await click(await client({ x: -60, y: 18, z: 70 }));
  await click(await pinClient(board.id, 'A15'));
  await selectTool();
  await clickUi(NAV_BUTTON, 'İzo');
  await settleCamera();
  await key('Escape');
  const parked = await client({ x: 150, y: 0, z: 110 });
  await move(parked);
  await frames(3);

  const saved = await api('projectJson()');
  const document = JSON.parse(saved);
  equal(document.schemaVersion, '1.0.0', 'schema version');
  for (const field of ['id', 'name', 'components', 'nets', 'wires', 'schematic', 'pcb', 'settings']) {
    assert(field in document, `the project file contains "${field}"`);
  }
  equal([document.components.length, document.wires.length], [8, 9], 'saved content');
  // A steady frame (the frame right after a change also renders the shadow map).
  await api('pixelStatistics(2, 2)');
  const statsBefore = (await describe()).stats;
  const cameraBefore = await camera();

  await api('newProject()');
  await frames(3);
  equal((await describe()).project.components, 0, 'the workspace is empty after "Yeni"');
  const restored = await api(`openProjectJson(${JSON.stringify(saved)})`);
  equal(restored, { components: 8, wires: 9, nets: document.nets.length }, 'restored counts');
  await frames(3);
  const again = await api('projectJson()');
  equal(JSON.parse(again), document, 'saving again gives an identical document');
  equal(await camera(), cameraBefore, 'the 3D view is restored');
  await move(parked);
  await frames(3);
  await api('pixelStatistics(2, 2)');
  const statsAfter = (await describe()).stats;
  equal(
    [statsAfter.scene.instances, statsAfter.scene.wires, statsAfter.render.triangles, statsAfter.render.drawCalls],
    [statsBefore.scene.instances, statsBefore.scene.wires, statsBefore.render.triangles, statsBefore.render.drawCalls],
    'the restored scene is drawn exactly like the saved one',
  );

  // Invalid input must be refused without touching the open project.
  for (const [name, text] of /** @type {Array<[string, string]>} */ ([
    ['not JSON', '{ this is not json'],
    ['wrong schema version', JSON.stringify({ ...document, schemaVersion: '9.0.0' })],
    ['dangling pin reference', JSON.stringify({ ...document, wires: [{ ...document.wires[0], start: { pin: { componentId: 'cmp_missing', pinId: 'X' } } }] })],
  ])) {
    let refused = false;
    try {
      await api(`openProjectJson(${JSON.stringify(text)})`);
    } catch {
      refused = true;
    }
    assert(refused, `${name} must be refused`);
    equal((await describe()).project.components, 8, `${name}: the open project is untouched`);
  }
});

// --- Quality, language, simulation ------------------------------------------------------------

test('21 Grafik kalitesi: Düşük / Orta / Yüksek, proje ve yakalama davranışı değişmez', async () => {
  await reset();
  const board = byName(await snapshot(), 'BB1');
  const reference = JSON.stringify(await snapshot());
  await clickUi(EDIT_BUTTON, 'Kablo Bağla');
  /** @type {Record<string, unknown>} */
  const observed = {};
  for (const level of ['low', 'high', 'medium']) {
    equal(await setSelect('.preview-topbar select', level), level, 'quality selector');
    await frames(6);
    const state = await describe();
    equal(state.quality, level, 'engine quality');
    equal(state.stats.render.quality, level, 'renderer quality');
    const info = await api('rendererInfo()');
    equal([info.canvases, info.contextLost], [1, false], `${level}: one live canvas`);
    const pixels = await api('pixelStatistics(32, 18)');
    assert(pixels.distinctColors >= 30, `${level}: the scene is drawn (${JSON.stringify(pixels)})`);
    equal(JSON.stringify(await snapshot()), reference, `${level}: the project is untouched`);
    const hole = await pinClient(board.id, 'A20');
    await move({ x: hole.x + 1, y: hole.y + 1 });
    await move(hole);
    equal((await describe()).hoverLabel, 'BB1 · A20', `${level}: picking a connection point works the same`);
    observed[level] = {
      canvas: `${state.stats.render.width} x ${state.stats.render.height}`,
      pixelRatio: state.stats.render.pixelRatio,
      triangles: state.stats.render.triangles,
      drawCalls: state.stats.render.drawCalls,
    };
  }
  await selectTool();
  return observed;
});

test('22 Dil: İngilizceye geçiş ve Türkçeye dönüş', async () => {
  await reset();
  equal(await setSelect('.preview-topbar label:last-of-type select', 'en'), 'en', 'language selector');
  await frames(3);
  let labels = await run(`Array.from(document.querySelectorAll('${EDIT_BUTTON}')).map((entry) => (entry.textContent ?? '').trim()).filter((text) => text.length > 0)`);
  equal(labels.slice(0, 4), ['Select', 'Move', 'Rotate', 'Connect Wire'], 'English tool labels');
  equal(await run('document.documentElement.lang'), 'en', 'document language');
  await setSelect('.preview-topbar label:last-of-type select', 'tr');
  await frames(3);
  labels = await run(`Array.from(document.querySelectorAll('${EDIT_BUTTON}')).map((entry) => (entry.textContent ?? '').trim()).filter((text) => text.length > 0)`);
  equal(labels.slice(0, 4), ['Seç', 'Taşı', 'Döndür', 'Kablo Bağla'], 'Turkish tool labels');
  equal(await run('document.documentElement.lang'), 'tr', 'document language');
});

test('23 Simülasyon: modül yokken "bağlı değil"; dış durum uygulanınca LED görseli değişir', async () => {
  await reset();
  await topView();
  const project = await snapshot();
  const led = byName(project, 'D1');
  const badge = () => run(`Array.from(document.querySelectorAll('.preview-statusbar .preview-badge')).map((entry) => (entry.textContent ?? '').trim()).join('|')`);
  equal(await badge(), 'Simülasyon: bağlı değil', 'status without a simulation module');
  equal((await describe()).simulationAvailable, false, 'engine status');

  const lens = await findGrabPoint(led, GRAB.led);
  await click(lens);
  await move(await client({ x: 120, y: 0, z: 80 }));
  const dark = await colorAt(lens);
  assert(await element('.preview-visual-test summary'), 'the manual visual test is offered for the LED');
  await clickUi('.preview-visual-test summary');
  const note = await run(`document.querySelector('.preview-visual-test .preview-panel__hint')?.textContent ?? ''`);
  assert(String(note).includes('elektriksel sonuç üretmez'), 'the test is labelled as not being a simulation');
  equal(await setInput('.preview-visual-test input[type="range"]', 1), '1', 'brightness slider');
  await frames(4);
  const state = await describe();
  equal(state.simulationAvailable, true, 'an external state is being displayed');
  equal(await badge(), 'Elle görsel test etkin (simülasyon değil)', 'the status bar names the source honestly');
  const lit = await colorAt(lens);
  assert(lit.red > dark.red + 25, `the LED lens must become brighter: ${JSON.stringify({ dark, lit })}`);
  equal(JSON.stringify(await snapshot()), JSON.stringify(project), 'displaying a state never changes the project');

  await clickUi('.preview-visual-test .preview-button', 'Görsel durumu temizle');
  await frames(4);
  equal((await describe()).simulationAvailable, false, 'cleared');
  equal(await badge(), 'Simülasyon: bağlı değil', 'status after clearing');
  const cleared = await colorAt(lens);
  near(cleared.red, dark.red, 12, 'the LED is dark again');
  return { dark, lit };
});

// --- GPU resources ----------------------------------------------------------------------------

test('24 GPU kaynakları: sahne değişimlerinde sızıntı yok, kapatınca her şey serbest', async () => {
  await reset();
  /** @type {Array<{ loaded: any, empty: any }>} */
  const cycles = [];
  for (let cycle = 0; cycle < 3; cycle += 1) {
    await api('loadBenchmarkScene(100)');
    await frames(3);
    const loaded = await api('rendererInfo()');
    await api('newProject()');
    await frames(3);
    const empty = await api('rendererInfo()');
    cycles.push({ loaded, empty });
  }
  const [first, second, third] = cycles;
  assert(first.loaded.geometries > first.empty.geometries + 100, 'loading a scene creates GPU geometry, clearing releases it');
  equal([second.loaded.geometries, third.loaded.geometries], [first.loaded.geometries, first.loaded.geometries], 'geometry count per loaded scene is constant');
  equal([second.empty.geometries, third.empty.geometries], [first.empty.geometries, first.empty.geometries], 'geometry count of the empty scene is constant');
  equal([second.loaded.textures, third.loaded.textures, third.empty.textures], [first.loaded.textures, first.loaded.textures, first.empty.textures], 'texture count is constant');
  equal(third.loaded.programs, first.loaded.programs, 'shader program count is constant');

  // The way a React host ends a session: the viewport component disappears, then dispose().
  const report = await api(`disposeAndReport('unmount-first')`);
  equal(report.afterUnmount, { mounted: false, canvases: 0, contextLost: true }, 'unmounting removes the canvas and releases the WebGL context');
  equal(
    report.afterDispose,
    { disposed: true, mounted: false, canvases: 0, contextLost: true, geometries: 0, textures: 0, cachedAssets: 0, registeredDefinitions: 0 },
    'disposing releases every geometry, texture, cached asset and definition',
  );
  return { cycles, report };
});

// --- WebGL context loss -------------------------------------------------------------------------

/** Whole window as raw pixels. */
async function captureBitmap() {
  await frames(4);
  const image = await win.webContents.capturePage();
  return { size: image.getSize(), data: image.toBitmap() };
}

/**
 * Number of pixels inside a rectangle whose colour differs by more than `tolerance` (0 .. 255)
 * in any channel between two captures of the same size.
 * @param {{ size: { width: number, height: number }, data: Buffer }} a
 * @param {{ size: { width: number, height: number }, data: Buffer }} b
 * @param {{ left: number, top: number, width: number, height: number }} rect
 * @param {number} tolerance
 */
function differingPixels(a, b, rect, tolerance) {
  const left = Math.max(0, Math.ceil(rect.left));
  const top = Math.max(0, Math.ceil(rect.top));
  const right = Math.min(a.size.width, Math.floor(rect.left + rect.width));
  const bottom = Math.min(a.size.height, Math.floor(rect.top + rect.height));
  let differing = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const offset = (y * a.size.width + x) * 4;
      if (
        Math.abs(a.data[offset] - b.data[offset]) > tolerance ||
        Math.abs(a.data[offset + 1] - b.data[offset + 1]) > tolerance ||
        Math.abs(a.data[offset + 2] - b.data[offset + 2]) > tolerance
      ) {
        differing += 1;
      }
    }
  }
  return { differing, total: Math.max(0, right - left) * Math.max(0, bottom - top) };
}

test('25 WebGL bağlamı kaybolup geri gelince sahne aynı şekilde çizilir', async () => {
  await reset();
  const board = byName(await snapshot(), 'BB1');
  await move(await client({ x: 150, y: 0, z: 110 }));
  const before = await captureBitmap();
  const messagesBefore = (await describe()).messageCount;
  const consoleBefore = consoleProblems.length;

  const lost = await run(`(() => {
    const gl = document.querySelector('${VIEWPORT} canvas').getContext('webgl2');
    window.__notredaLoseContext = gl.getExtension('WEBGL_lose_context');
    window.__notredaLoseContext.loseContext();
    return gl.isContextLost();
  })()`);
  equal(lost, true, 'the context is lost');
  await sleep(250);
  equal((await api('rendererInfo()')).contextLost, true, 'the engine sees the lost context');
  // Losing the context must not break editing: the project is not on the GPU.
  await clickUi(EDIT_BUTTON, 'Kablo Bağla');
  await click(await pinClient(board.id, 'A20'));
  await click(await pinClient(board.id, 'A30'));
  await selectTool();
  equal((await snapshot()).wires.length, 9, 'a wire can be connected while nothing can be drawn');

  await run(`(window.__notredaLoseContext.restoreContext(), true)`);
  await sleep(400);
  equal((await api('rendererInfo()')).contextLost, false, 'the context is back');
  const messages = await messagesSince(messagesBefore);
  assert(messages.some((entry) => entry.text === 'Grafik bağlamı kaybedildi. Görüntü geri gelene kadar bekleyin.'), 'the loss is reported in Turkish');
  assert(messages.some((entry) => entry.text === 'Grafik bağlamı geri yüklendi.'), 'the recovery is reported in Turkish');

  // Remove the wire again and compare the picture with the one before the loss.
  await key('Z', ['control']);
  equal((await snapshot()).wires.length, 8, 'undo after the recovery');
  await key('Escape');
  await move(await client({ x: 150, y: 0, z: 110 }));
  const after = await captureBitmap();
  equal(after.size, before.size, 'capture size');
  // Compare the 3D view below the toolbars pixel by pixel: geometry, materials, lighting
  // environment and shadows must all be back.
  const rect = await viewportRect();
  const comparison = differingPixels(before, after, { left: rect.left, top: rect.top + 64, width: rect.width, height: rect.height - 64 }, 10);
  assert(comparison.total > 500000, `the compared area is too small: ${comparison.total} pixels`);
  assert(
    comparison.differing <= comparison.total * 0.0002,
    `the scene must look the same after the recovery: ${comparison.differing} of ${comparison.total} pixels differ`,
  );
  const info = await api('rendererInfo()');
  assert(info.geometries > 0 && info.programs > 0 && info.textures >= 2, `GPU resources were created again: ${JSON.stringify(info)}`);

  // The browser logs the simulated loss, and three.js may still delete objects of the lost
  // context when resources from before the loss are released. Both are expected in this test
  // only; they are counted and left out of the console check.
  let ignoredBrowserWarnings = 0;
  for (let index = consoleProblems.length - 1; index >= consoleBefore; index -= 1) {
    if (/context\s*lost|CONTEXT_LOST|context\s*restored|does not belong to this context/i.test(consoleProblems[index].message)) {
      consoleProblems.splice(index, 1);
      ignoredBrowserWarnings += 1;
    }
  }
  return { comparedPixels: comparison.total, differingPixels: comparison.differing, ignoredBrowserWarnings, gpu: info };
}, { freshWindow: true });

test('26 Motor, görünüm takılıyken doğrudan kapatılır (dispose)', async () => {
  await api('loadBenchmarkScene(100)');
  await frames(3);
  const report = await api(`disposeAndReport('dispose-first')`);
  assert(report.before.geometries > 100 && report.before.textures >= 2, `resources exist before: ${JSON.stringify(report.before)}`);
  equal(report.afterUnmount, null, 'the viewport was still mounted when dispose() was called');
  equal(
    report.afterDispose,
    { disposed: true, mounted: false, canvases: 0, contextLost: true, geometries: 0, textures: 0, cachedAssets: 0, registeredDefinitions: 0 },
    'dispose() on a mounted engine releases everything and removes the canvas',
  );
  await frames(3);
  equal(await run(`document.querySelector('.preview-app') === null`), true, 'the interface is gone and the page is still alive');
  return { report };
}, { freshWindow: true });

// --- Status bar ---------------------------------------------------------------------------------

/** Text of the renderer statistics in the status bar. @returns {Promise<string>} */
const statsText = () => run(`(document.querySelector('.preview-statusbar__stats')?.textContent ?? '').trim()`);
const IDLE_STATUS = /^Boşta: istek üzerine çizim · (\d+) çizim · ([\d.]+) üçgen$/;
const ACTIVE_STATUS = /^(\d+) FPS · (\d+,\d) ms · (\d+) çizim · ([\d.]+) üçgen$/;

/** Waits until the status bar (refreshed twice a second) shows what `pattern` describes. @param {RegExp} pattern @param {number} timeoutMs */
async function waitForStatsText(pattern, timeoutMs) {
  const startedAt = Date.now();
  let text = await statsText();
  while (!pattern.test(text) && Date.now() - startedAt < timeoutMs) {
    await sleep(100);
    text = await statsText();
  }
  return { text, waitedMs: Date.now() - startedAt };
}

test('27 Durum çubuğu: çizim sürerken kare hızı, görüntü değişmeyince "Boşta"', async () => {
  // A new window: the demo circuit was drawn and nothing moves any more.
  await sleep(1300);
  const idleBefore = await waitForStatsText(IDLE_STATUS, 1500);
  assert(IDLE_STATUS.test(idleBefore.text), `status of a workspace at rest: "${idleBefore.text}"`);
  const restingStats = (await describe()).stats.render;
  equal(restingStats.fps, 0, 'frames drawn during the last second while nothing changes');
  equal([restingStats.frameTimeMs, restingStats.cpuTimeMs], [0, 0], 'no frame time is stated for frames that were not drawn');
  const tooltip = await run(`document.querySelector('.preview-statusbar__stats').getAttribute('title')`);
  assert(typeof tooltip === 'string' && tooltip.includes('istek üzerine çizim'), `Turkish explanation of the numbers: ${JSON.stringify(tooltip)}`);

  // Orbit to and fro for about 1.5 s: every pointer movement makes the viewport draw.
  const center = await viewportCenter();
  const from = { x: center.x + 40, y: center.y + 150 };
  mouse('mouseMove', from, 'right');
  await frames(2);
  mouse('mouseDown', from, 'right', [HELD.right]);
  const dragStartedAt = Date.now();
  let steps = 0;
  let pointer = from;
  while (Date.now() - dragStartedAt < 1500) {
    steps += 1;
    pointer = { x: from.x + Math.sin(steps / 10) * 90, y: from.y };
    mouse('mouseMove', pointer, 'right', [HELD.right]);
    await frames(1);
  }
  const drawing = (await describe()).stats.render;
  const activeText = await statsText();
  mouse('mouseUp', pointer, 'right');
  const releasedAt = Date.now();
  await frames(2);

  assert(drawing.fps >= 10, `frames drawn during the last second of orbiting: ${drawing.fps}`);
  assert(drawing.frameTimeMs > 0 && drawing.frameTimeMs < 250, `mean time between those frames: ${drawing.frameTimeMs} ms`);
  const active = ACTIVE_STATUS.exec(activeText);
  assert(active, `status while the viewport draws: "${activeText}"`);
  const shownRate = Number(active[1]);
  const shownInterval = Number(active[2].replace(',', '.'));
  // The two numbers describe the same frames: rate = 1000 ms / mean time between frames.
  const lowest = Math.floor(1000 / (shownInterval + 0.05)) - 1;
  const highest = Math.ceil(1000 / (shownInterval - 0.05)) + 1;
  assert(shownRate >= lowest && shownRate <= highest, `"${activeText}": ${shownRate} FPS does not match ${shownInterval} ms`);
  assert(shownRate >= 10, `frame rate while orbiting: ${shownRate}`);
  equal(Number(active[3]), drawing.drawCalls, 'draw calls shown');

  // At rest again: within a second (plus one refresh of the status bar) the rate disappears.
  const idleAfter = await waitForStatsText(IDLE_STATUS, 2600);
  assert(IDLE_STATUS.test(idleAfter.text), `status ${Date.now() - releasedAt} ms after the last movement: "${idleAfter.text}"`);
  const first = (await describe()).stats.render;
  await sleep(400);
  const second = (await describe()).stats.render;
  equal(second.frameCount, first.frameCount, 'no frame is drawn while the picture does not change');
  equal([second.fps, second.frameTimeMs], [0, 0], 'statistics of a workspace at rest');
  return {
    atRest: idleBefore.text,
    whileOrbiting: activeText,
    framesInLastSecondWhileOrbiting: drawing.fps,
    pointerMovements: steps,
    idleAgainAfterMs: Date.now() - releasedAt - 400,
    atRestAgain: idleAfter.text,
  };
}, { freshWindow: true });

// ---------------------------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------------------------

/** @param {number} index */
async function saveFailureScreenshot(index) {
  try {
    const image = await win.webContents.capturePage();
    await writeFile(join(RESULTS_DIR, `failure-${String(index).padStart(2, '0')}.png`), image.toPNG());
  } catch {
    // The page may be gone; the failure itself is already recorded.
  }
}

async function probeKeyboard() {
  win.show();
  win.focus();
  await sleep(300);
  await focusViewport();
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'K' });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'K' });
  await frames(3);
  const tool = (await describe()).tool;
  if (tool === 'wire') {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'S' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'S' });
    await frames(3);
    return 'native';
  }
  return 'synthetic';
}

function toMarkdown(/** @type {any} */ summary) {
  const lines = [];
  lines.push('# End-to-end test results (generated file)');
  lines.push('');
  lines.push(`Run on ${summary.finishedAt} by \`npm run test:e2e\`. Do not edit: the runner overwrites this file.`);
  lines.push('');
  lines.push(`- Result: **${summary.passed} passed, ${summary.failed} failed** of ${summary.total}`);
  lines.push(`- Duration: ${(summary.durationMs / 1000).toFixed(1)} s`);
  lines.push(`- Electron ${summary.environment.electron}, Chromium ${summary.environment.chromium}, ${summary.environment.os}`);
  lines.push(`- WebGL: ${summary.environment.webgl?.version ?? 'unknown'} - ${summary.environment.webgl?.renderer ?? 'unknown'}`);
  lines.push(`- Keyboard input: ${summary.keyboard.native} keys injected natively, ${summary.keyboard.synthetic} delivered as DOM events (mode: ${summary.keyboard.mode})`);
  lines.push(`- Console errors and warnings of the page during the run: ${summary.consoleProblems.length}`);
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

/** Opens a preview window with the demo circuit and makes it the window under test. */
async function openWindow() {
  if (win && !win.isDestroyed()) {
    const closed = new Promise((done) => win.once('closed', () => done(true)));
    win.destroy();
    await closed;
  }
  win = createAppWindow({ width: 1600, height: 940, query: 'automation=1', preload: null, ignoreRealMouse: true });
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error' || event.level === 'warning') {
      consoleProblems.push({ level: event.level, message: String(event.message).slice(0, 400) });
    }
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    consoleProblems.push({ level: 'error', message: `render process gone: ${details.reason}` });
  });
  await waitForAutomation(win);
  win.show();
  win.focus();
  await frames(10);
  demoJson = await api('projectJson()');
}

async function main() {
  await prepareApp();
  await mkdir(RESULTS_DIR, { recursive: true });
  const startedAt = Date.now();
  await openWindow();
  keyboardMode = await probeKeyboard();
  const webgl = await api('webglInfo()');
  const versions = await api('versions()');
  console.log(`keyboard input: ${keyboardMode}`);

  const selected = ONLY ? tests.filter((entry) => entry.name.toLowerCase().includes(ONLY.toLowerCase())) : tests;
  let index = 0;
  for (const entry of selected) {
    index += 1;
    const testStartedAt = Date.now();
    try {
      if (entry.freshWindow) {
        await openWindow();
      }
      const detail = await entry.body();
      results.push({ name: entry.name, status: 'passed', durationMs: Date.now() - testStartedAt, ...(detail === undefined ? {} : { detail }) });
      console.log(`ok    ${entry.name} (${Date.now() - testStartedAt} ms)`);
    } catch (error) {
      const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
      results.push({ name: entry.name, status: 'failed', durationMs: Date.now() - testStartedAt, error: text });
      console.log(`FAIL  ${entry.name}\n      ${error instanceof Error ? error.message : String(error)}`);
      await saveFailureScreenshot(index);
    }
  }

  // The page must not have logged errors (uncaught exceptions, CSP violations, WebGL errors).
  const consoleStartedAt = Date.now();
  if (consoleProblems.length === 0) {
    results.push({ name: '28 Sayfa konsolu: hata, uyarı veya CSP ihlali yok', status: 'passed', durationMs: Date.now() - consoleStartedAt });
    console.log('ok    28 Sayfa konsolu: hata, uyarı veya CSP ihlali yok');
  } else {
    results.push({
      name: '28 Sayfa konsolu: hata, uyarı veya CSP ihlali yok',
      status: 'failed',
      durationMs: Date.now() - consoleStartedAt,
      error: consoleProblems.map((problem) => `${problem.level}: ${problem.message}`).join('\n'),
    });
    console.log(`FAIL  28 Sayfa konsolu: ${consoleProblems.length} message(s)`);
  }

  const failed = results.filter((entry) => entry.status === 'failed').length;
  const summary = {
    generator: 'scripts/e2e-main.mjs',
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    total: results.length,
    passed: results.length - failed,
    failed,
    filter: ONLY,
    environment: {
      electron: process.versions.electron,
      chromium: process.versions.chrome,
      node: process.versions.node,
      os: `${os.type()} ${os.release()} ${os.arch()}`,
      cpu: os.cpus()[0]?.model.trim() ?? 'unknown',
      three: versions.three,
      webgl,
      window: { width: 1600, height: 940 },
    },
    keyboard: { mode: keyboardMode, ...keyStatistics },
    consoleProblems,
    tests: results,
  };
  await writeFile(join(RESULTS_DIR, 'results.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  await writeFile(join(RESULTS_DIR, 'results.md'), toMarkdown(summary), 'utf8');
  console.log(`\n${summary.passed} passed, ${summary.failed} failed (${(summary.durationMs / 1000).toFixed(1)} s)`);
  console.log(`results written to ${join(RESULTS_DIR, 'results.json')}`);
  app.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  app.exit(2);
});
