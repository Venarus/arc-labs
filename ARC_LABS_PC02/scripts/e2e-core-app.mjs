// @ts-check
/**
 * IN-APPLICATION TRIAL - the 3D engine inside the real NOTREDA Labs application of PC 1.
 *
 *   node scripts/e2e-core-app.mjs --core <folder of the core>        (npm run test:e2e:core-app -- --core <folder>)
 *   node scripts/e2e-core-app.mjs --core <folder> --only=kablo
 *
 * What runs here is the application of @notreda/core itself: its Electron main process, its
 * React shell, its module registry and its project session, started by the core's own
 * end-to-end harness (tests/e2e/harness.mjs: an off-screen window that never takes the focus,
 * with a temporary user-data folder). The engine comes from the package installed in the core
 * (node_modules/@notreda/engine3d) through the adapter file of the integration kit.
 *
 * The script changes nothing in the core folder. It expects that folder to be prepared:
 *
 *   npm ci
 *   node <this package>/scripts/install-into-core.mjs --apply --test-library --core <folder>
 *   npm install <this package or its tarball>
 *   node scripts/build.mjs --e2e        (the build with the core's test hook)
 *   node scripts/build.mjs --lib        (the core's validators, used to check the result)
 *
 * To aim the pointer the script has to ask the engine where a pin is on the screen. The
 * adapter file stays as shipped; the script reaches the engine by wrapping `createViewport`
 * of the registered module API through the core's test hook (`window.__NOTREDA_TEST_HOOK__`,
 * present in `dist-e2e` builds only).
 *
 * Results: tests/e2e/core-app-results.json and core-app-results.md, screenshots in
 * docs/screenshots/cekirdek-uygulama-*.png.
 */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const option = (/** @type {string} */ name) => {
  const inline = args.find((entry) => entry.startsWith(`--${name}=`));
  if (inline) {
    return inline.slice(name.length + 3);
  }
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

const coreRoot = resolve(option('core') ?? join(packageRoot, '..', 'NOTREDA_LABS_PC01'));
const only = option('only')?.toLocaleLowerCase('tr');
const RESULTS_DIR = join(packageRoot, 'tests', 'e2e');
const SCREENSHOT_DIR = join(packageRoot, 'docs', 'screenshots');
const WINDOW = { width: 1440, height: 900 };

const DEF = {
  breadboard: 'notreda.test.breadboard-830',
  arduino: 'notreda.test.arduino-compatible-uno',
  resistor: 'notreda.test.resistor-axial',
  led: 'notreda.test.led-5mm-red',
};

// ---------------------------------------------------------------------------------------------
// Preconditions
// ---------------------------------------------------------------------------------------------

const packageJson = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
const required = [
  ['tests/e2e/harness.mjs', 'this is not the folder of @notreda/core'],
  ['node_modules/playwright-core/package.json', 'run "npm ci" in the core folder'],
  ['src/integration/adapters/engine3d.adapter.ts', 'install the adapter: node scripts/install-into-core.mjs --apply --test-library --core <folder>'],
  ['src/integration/adapters/components.adapter.ts', 'the trial needs the temporary test library: install with --test-library'],
  ['module-assets/test/manifest.json', 'the trial needs the temporary test assets: install with --test-library'],
  ['node_modules/@notreda/engine3d/package.json', 'install this package in the core: npm install <package folder or tarball>'],
  ['dist-e2e/main/main.cjs', 'build the core with its test hook: node scripts/build.mjs --e2e'],
  ['dist/lib/notreda-core.js', 'build the library of the core: node scripts/build.mjs --lib'],
];
const missing = required.filter(([file]) => !existsSync(join(coreRoot, file)));
if (missing.length > 0) {
  console.error(`The core folder is not prepared for the trial: ${coreRoot}`);
  for (const [file, hint] of missing) {
    console.error(`  missing ${file}  ->  ${hint}`);
  }
  process.exit(2);
}
const installedPackage = JSON.parse(await readFile(join(coreRoot, 'node_modules', '@notreda', 'engine3d', 'package.json'), 'utf8'));
const corePackage = JSON.parse(await readFile(join(coreRoot, 'package.json'), 'utf8'));
const buildTime = statSync(join(coreRoot, 'dist-e2e', 'renderer', 'index.html')).mtime;
const adapterTime = statSync(join(coreRoot, 'src', 'integration', 'adapters', 'engine3d.adapter.ts')).mtime;
const installTime = statSync(join(coreRoot, 'node_modules', '@notreda', 'engine3d', 'package.json')).mtime;
if (buildTime < adapterTime) {
  console.error('The dist-e2e build of the core is older than the adapter file. Run "node scripts/build.mjs --e2e" in the core folder.');
  process.exit(2);
}

const harness = await import(pathToFileURL(join(coreRoot, 'tests', 'e2e', 'harness.mjs')).href);
const coreLibrary = await import(pathToFileURL(join(coreRoot, 'dist', 'lib', 'notreda-core.js')).href);
const { byId, chooseMenu, closeApp, createUserDataDir, launchApp, removeDir, stubDialogs, text } = harness;

// ---------------------------------------------------------------------------------------------
// Probe installed in the page. It reads; the only thing it changes is the wrapper around
// createViewport that remembers the viewport the core was given.
// ---------------------------------------------------------------------------------------------

function installProbe() {
  const hook = /** @type {any} */ (window).__NOTREDA_TEST_HOOK__;
  const api = hook.registry.getApi('@notreda/engine3d');
  if (!api) {
    throw new Error('The 3D engine module is not active');
  }
  /** @type {any} */
  const trial = { viewport: null, created: 0, disposed: 0, options: null, messages: [] };
  const createViewport = api.createViewport.bind(api);
  api.createViewport = (/** @type {HTMLElement} */ container, /** @type {unknown} */ options) => {
    const viewport = createViewport(container, options);
    trial.viewport = viewport;
    trial.created += 1;
    trial.options = options;
    viewport.engine.on('message', (/** @type {any} */ message) => {
      trial.messages.push({ level: message.level, code: message.code, text: message.text });
    });
    const dispose = viewport.dispose.bind(viewport);
    viewport.dispose = () => {
      trial.disposed += 1;
      dispose();
    };
    return viewport;
  };

  const engine = () => {
    if (!trial.viewport || trial.created === trial.disposed) {
      throw new Error('No 3D viewport is mounted');
    }
    return trial.viewport.engine;
  };
  const hostRect = () => {
    const element = document.querySelector('[data-notreda-engine3d="viewport"]');
    if (!element) {
      throw new Error('The viewport element of the engine is not in the page');
    }
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  };
  const toPage = (/** @type {{ x: number, y: number, z: number }} */ world) => {
    const rect = hostRect();
    const screen = engine().worldToViewport(world);
    const x = rect.left + screen.x;
    const y = rect.top + screen.y;
    const target = document.elementFromPoint(x, y);
    return {
      x,
      y,
      visible: Boolean(screen.visible),
      // What a click at this point would hit: the engine, or a control of the host above it.
      onEngine: Boolean(target && target.closest('[data-notreda-engine3d="viewport"]')),
      covering: target ? target.getAttribute('data-testid') || target.className || target.tagName : null,
    };
  };
  const coreDocument = () => hook.session.getDocument();
  const component = (/** @type {string} */ reference) => {
    const found = coreDocument()?.components.find((/** @type {any} */ entry) => entry.reference === reference);
    if (!found) {
      throw new Error(`No component ${reference} in the project of the core`);
    }
    return found;
  };
  const describePin = (/** @type {any} */ doc, /** @type {any} */ pin) =>
    `${doc.components.find((/** @type {any} */ entry) => entry.id === pin.componentId)?.reference ?? pin.componentId}.${pin.pinId}`;

  trial.pinPage = (/** @type {string} */ reference, /** @type {string} */ pinId) => {
    const position = engine().getPinWorldPosition({ componentId: component(reference).id, pinId });
    return position ? toPage(position) : null;
  };
  trial.componentPage = (/** @type {string} */ reference, lift = 0) => {
    const position = component(reference).transform.position;
    return toPage({ x: position.x, y: position.y + lift, z: position.z });
  };
  trial.worldPage = toPage;
  trial.hostRect = hostRect;
  /** Models load when they are first used; a part is a placeholder box until then. */
  trial.whenAssetsReady = async () => {
    const current = engine();
    const ids = Array.from(new Set(current.getProject().components.map((/** @type {any} */ entry) => entry.definitionId)));
    const loaded = await current.preloadAssets(ids);
    return loaded.map((/** @type {any} */ entry) => ({ definitionId: entry.definitionId, ok: entry.ok, error: entry.error?.message ?? null }));
  };
  trial.focus = () => {
    engine().focus();
    return document.activeElement?.getAttribute('data-notreda-engine3d') ?? null;
  };
  /** The engine: what it shows. */
  trial.engineState = () => {
    const current = engine();
    const stats = current.getStats();
    const project = current.getProject();
    return {
      projectId: project.id,
      components: project.components.map((/** @type {any} */ entry) => entry.name),
      wires: project.wires.map((/** @type {any} */ wire) => wire.id),
      nets: project.nets.length,
      tool: current.getTool(),
      selection: current.getSelection(),
      placing: current.interaction.getPlacementDefinitionId(),
      operation: current.interaction.getOperationKind(),
      camera: current.getCameraState(),
      cameraAnimating: current.camera.isAnimating,
      gridVisible: current.isGridVisible(),
      locale: current.i18n.locale,
      render: stats.render,
      scene: stats.scene,
    };
  };
  /** The core: what the project is. */
  trial.coreState = () => {
    const doc = coreDocument();
    if (!doc) {
      return null;
    }
    return {
      id: doc.id,
      name: doc.name,
      components: doc.components.map((/** @type {any} */ entry) => entry.reference),
      componentIds: Object.fromEntries(doc.components.map((/** @type {any} */ entry) => [entry.reference, entry.id])),
      jumpers: doc.wires.filter((/** @type {any} */ wire) => wire.kind === 'jumper').map((/** @type {any} */ wire) => wire.id),
      seats: doc.wires
        .filter((/** @type {any} */ wire) => wire.kind === 'contact' && wire.from.componentId !== wire.to.componentId)
        .map((/** @type {any} */ wire) => `${describePin(doc, wire.from)}>${describePin(doc, wire.to)}`)
        .sort(),
      bridges: doc.wires.filter((/** @type {any} */ wire) => wire.kind === 'contact' && wire.from.componentId === wire.to.componentId).length,
      wires: doc.wires.length,
      nets: doc.nets.map((/** @type {any} */ net) => net.pins.map((/** @type {any} */ pin) => describePin(doc, pin)).sort()),
      embeddedDefinitions: (doc.definitions ?? []).map((/** @type {any} */ definition) => definition.id).sort(),
      history: hook.session.getHistoryDepth(),
      undoLabel: hook.session.getState().undoLabel,
      selection: hook.stores.ui.getState().selection,
    };
  };
  trial.document = () => JSON.parse(JSON.stringify(coreDocument()));
  trial.records = () =>
    ['@notreda/components', '@notreda/engine3d', '@notreda/simulation', '@notreda/pcb-schematic'].map((id) => ({ ...hook.registry.getRecord(id) }));
  trial.library = () => {
    const state = hook.stores.library.getState();
    return { available: state.available, rejected: state.rejected, definitions: state.definitions.map((/** @type {any} */ entry) => entry.id) };
  };
  trial.libraryDefinitions = () => JSON.parse(JSON.stringify(hook.stores.library.getState().definitions));
  trial.diagnostics = () =>
    hook.stores.diagnostics.getState().entries.map((/** @type {any} */ entry) => ({ severity: entry.severity, source: entry.source, text: entry.text }));
  trial.dom = () => {
    const canvases = Array.from(document.querySelectorAll('canvas'));
    const first = canvases[0];
    const context = first ? first.getContext('webgl2') : null;
    return {
      canvases: canvases.length,
      width: first?.width ?? 0,
      height: first?.height ?? 0,
      webgl: context ? String(context.getParameter(context.VERSION)) : null,
      contextLost: context ? context.isContextLost() : null,
      referenceGrids: document.querySelectorAll('[data-testid="reference-grid"]').length,
      engineElements: document.querySelectorAll('[data-notreda-engine3d="viewport"]').length,
      inlineStyleElements: document.querySelectorAll('style').length,
    };
  };
  /** @type {any} */ (window).__TRIAL__ = trial;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------------------------

/** @type {Array<{ name: string, run: () => Promise<unknown> }>} */
const tests = [];
const test = (/** @type {string} */ name, /** @type {() => Promise<unknown>} */ run) => tests.push({ name, run });
const sleep = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));

/** @type {any} */ let app;
/** @type {any} */ let page;
/** @type {string[]} */ let consoleErrors = [];
/** @type {string[]} */ const screenshots = [];
const userDataDir = createUserDataDir();
const workDir = await mkdtemp(join(os.tmpdir(), 'notreda-engine3d-trial-'));

const probe = (/** @type {string} */ expression) => page.evaluate(`window.__TRIAL__.${expression}`);
const engineState = () => probe('engineState()');
const coreState = () => probe('coreState()');
const frames = (count = 3) =>
  page.evaluate(
    (/** @type {number} */ wanted) =>
      new Promise((done) => {
        let seen = 0;
        const step = () => {
          seen += 1;
          if (seen >= wanted) {
            done(true);
          } else {
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(step);
      }),
    count,
  );

/** @param {() => Promise<boolean>} condition @param {string} what @param {number} [timeoutMs] */
async function waitFor(condition, what, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await condition()) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(60);
  }
}

async function cameraAtRest() {
  let previous = '';
  for (let attempt = 0; attempt < 150; attempt += 1) {
    await frames(2);
    const state = await engineState();
    const current = JSON.stringify(state.camera);
    if (!state.cameraAnimating && current === previous) {
      return state.camera;
    }
    previous = current;
  }
  throw new Error('the camera did not come to rest');
}

/** A point of the 3D scene that a click can reach: on screen and not under a control of the host. */
async function aim(/** @type {string} */ expression, /** @type {string} */ what) {
  const point = await probe(expression);
  assert.ok(point, `${what}: the engine has no position for it`);
  assert.ok(point.visible, `${what}: outside the picture`);
  assert.ok(point.onEngine, `${what}: covered by "${point.covering}" of the host`);
  return { x: point.x, y: point.y };
}

/** @param {{ x: number, y: number }} point */
async function clickAt(point, options = {}) {
  await page.mouse.move(point.x + 24, point.y + 18);
  await page.mouse.move(point.x, point.y, { steps: 4 });
  await frames(2);
  await page.mouse.click(point.x, point.y, options);
  await frames(3);
}

async function dragBetween(/** @type {{ x: number, y: number }} */ from, /** @type {{ x: number, y: number }} */ to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await frames(2);
  await page.mouse.up();
  await frames(3);
}

const viewportReady = () => page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 15000 });

/** Waits until the models of the scene are loaded and returns what could not be loaded. */
async function waitForAssets() {
  const loaded = await probe('whenAssetsReady()');
  await frames(4);
  return loaded.filter((/** @type {any} */ entry) => !entry.ok);
}

/** Chooses a component in the library panel of the core, the way a user does. */
async function chooseInLibrary(/** @type {string} */ definitionId, /** @type {string} */ searchText) {
  await page.click(byId('left-tab-library'));
  await page.fill(byId('library-search'), searchText);
  await page.click(byId(`library-add-${definitionId}`));
  await frames(2);
}

async function placeFromLibrary(/** @type {string} */ definitionId, /** @type {string} */ searchText, /** @type {{ x: number, y: number }} */ point) {
  const before = await coreState();
  await chooseInLibrary(definitionId, searchText);
  assert.equal((await engineState()).placing, definitionId, 'the core delegated the placement to the engine');
  assert.equal((await coreState()).components.length, before.components.length, 'nothing is added before the click in 3D');
  await clickAt(point);
  assert.equal((await engineState()).placing, null, 'placement finished');
  assert.equal((await coreState()).components.length, before.components.length + 1, 'one component was added to the project of the core');
}

/** @param {string} name */
async function screenshot(name) {
  await frames(6);
  await sleep(400);
  const file = join(SCREENSHOT_DIR, name);
  await page.screenshot({ path: file });
  screenshots.push(`docs/screenshots/${name}`);
}

const middle = (/** @type {{ x: number, y: number }} */ a, /** @type {{ x: number, y: number }} */ b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const netOf = (/** @type {any} */ state, /** @type {string} */ pin) => state.nets.find((/** @type {string[]} */ net) => net.includes(pin)) ?? null;

function validate(/** @type {any} */ document, /** @type {any[]} */ libraryDefinitions) {
  const byDefinitionId = new Map(libraryDefinitions.map((definition) => [definition.id, definition]));
  const report = coreLibrary.validateProjectDocument(document, (/** @type {string} */ id) => byDefinitionId.get(id));
  return {
    loadable: report.loadable,
    schemaIssues: report.schemaIssues.length,
    integrityIssues: report.integrityIssues.length,
    errorCount: report.errorCount,
    warningCount: report.warningCount,
    first: [...report.schemaIssues, ...report.integrityIssues].slice(0, 3),
  };
}

// ---------------------------------------------------------------------------------------------
// Tests. They build on each other, like a session of a user.
// ---------------------------------------------------------------------------------------------

test('01 Modüller: uygulama açılışında 3D motoru ve geçici test kütüphanesi etkinleşir', async () => {
  await page.waitForFunction(
    () => /** @type {any} */ (window).__NOTREDA_TEST_HOOK__.registry.getRecord('@notreda/engine3d').status === 'active',
    null,
    { timeout: 20000 },
  );
  await page.waitForFunction(() => /** @type {any} */ (window).__NOTREDA_TEST_HOOK__.stores.library.getState().available, null, { timeout: 20000 });
  assert.equal(await page.evaluate(installProbe), true);
  const records = await probe('records()');
  const engine = records.find((/** @type {any} */ record) => record.id === '@notreda/engine3d');
  const library = records.find((/** @type {any} */ record) => record.id === '@notreda/components');
  assert.equal(engine.status, 'active');
  assert.equal(engine.version, installedPackage.version);
  assert.equal(engine.contractVersion, '1.0.0');
  assert.deepEqual(engine.capabilities, ['engine3d.viewport', 'engine3d.placement', 'engine3d.wiring', 'engine3d.breadboard']);
  assert.equal(engine.faultCount, 0);
  assert.equal(library.status, 'active');
  const offered = await probe('library()');
  assert.equal(offered.rejected, 0, 'the core accepted every definition of the test library');
  assert.equal(offered.definitions.length, 9);
  return { engine: `${engine.version}, etkinleştirme ${engine.activationMs} ms`, library: `${offered.definitions.length} tanım, ${offered.rejected} reddedilen` };
});

test('02 Yeni proje: 3D çalışma alanı motorla açılır (WebGL 2), yedek ızgara kalkar, durum çubuğu "Modüller 2/4"', async () => {
  await page.click(byId('welcome-new'));
  await page.fill(byId('dialog-project-name'), 'Motor denemesi');
  await page.click(byId('dialog-submit'));
  await page.waitForSelector(byId('workspace'));
  await viewportReady();
  await frames(4);
  const dom = await probe('dom()');
  assert.equal(dom.canvases, 1);
  assert.match(String(dom.webgl), /WebGL 2/);
  assert.equal(dom.contextLost, false);
  assert.equal(dom.referenceGrids, 0, 'the fallback grid of the core is gone');
  assert.equal(dom.engineElements, 1);
  assert.equal(await text(page, 'status-modules'), 'Modüller 2/4');
  assert.deepEqual(await probe('options'), { gridVisible: true, gridSize: 2.54, tool: 'select', orientation: 'isometric', powerPreference: 'default', maxPixelRatio: 2 });
  const state = await engineState();
  assert.equal(state.projectId, (await coreState()).id, 'the engine shows the project of the core');
  assert.equal(state.locale, 'tr');
  assert.equal(state.tool, 'select');
  const rect = await probe('hostRect()');
  assert.ok(rect.width > 600 && rect.height > 500, `viewport ${rect.width} x ${rect.height}`);
  return { canvas: `${dom.width} x ${dom.height}`, webgl: dom.webgl };
});

test('03 Modül Yöneticisi: çekirdeğin penceresi motoru "Etkin" ve sürümüyle listeler', async () => {
  await chooseMenu(page, 'tools', 'modules');
  await page.waitForSelector(byId('dialog-modules'));
  const row = await text(page, 'module-@notreda/engine3d');
  assert.match(row, /Etkin/);
  assert.ok(row.includes(installedPackage.version), `module row: ${row}`);
  const statuses = await page.locator(`${byId('dialog-modules')} ${byId('module-status')}`).allInnerTexts();
  assert.equal(statuses.filter((/** @type {string} */ status) => status === 'Etkin').length, 2);
  await screenshot('cekirdek-uygulama-01-modul-yoneticisi.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector(byId('dialog-modules'), { state: 'detached' });
  return { statuses };
});

test('04 Kütüphaneden yerleştirme: çekirdeğin kütüphane paneli yerleştirmeyi motora devreder; breadboard tezgâha konur', async () => {
  const before = await coreState();
  await placeFromLibrary(DEF.breadboard, 'Breadboard 830', await aim('worldPage({ x: 0, y: 0, z: 0 })', 'middle of the mat'));
  const state = await coreState();
  assert.deepEqual(state.components, ['BB1']);
  assert.equal(state.bridges, 4, 'the four closed rail bridges are contact wires inside the board');
  assert.equal(state.history.undo, before.history.undo + 1, 'one undo step');
  assert.deepEqual(state.embeddedDefinitions, [DEF.breadboard], 'the definition is embedded in the project');
  assert.deepEqual(state.selection, { kind: 'component', id: state.componentIds.BB1 }, 'the new part is the shared selection');
  assert.equal(await text(page, 'properties-heading'), 'Bileşen · BB1');
  assert.deepEqual((await engineState()).components, ['BB1']);
  assert.deepEqual(await waitForAssets(), [], 'the model of the breadboard was loaded from module-assets of the core');
});

test('05 Kart, direnç ve LED: deliklere oturan bacaklar çekirdekte temas bağlantısı ve ağ olur', async () => {
  await placeFromLibrary(DEF.arduino, 'Arduino', await aim('worldPage({ x: 0, y: 0, z: -78.74 })', 'bench behind the breadboard'));
  await placeFromLibrary(DEF.resistor, 'Direnç', await aim(`pinPage('BB1', 'A12')`, 'hole A12'));
  await placeFromLibrary(DEF.led, 'Kırmızı', middle(await aim(`pinPage('BB1', 'D10')`, 'hole D10'), await aim(`pinPage('BB1', 'D11')`, 'hole D11')));
  const state = await coreState();
  assert.deepEqual(state.components, ['BB1', 'U1', 'R1', 'D1']);
  assert.deepEqual(state.seats, ['D1.A>BB1.D10', 'D1.K>BB1.D11', 'R1.1>BB1.A10', 'R1.2>BB1.A14']);
  assert.deepEqual(netOf(state, 'R1.1'), ['BB1.A10', 'BB1.D10', 'D1.A', 'R1.1'], 'resistor and LED anode share a strip');
  assert.equal(state.jumpers.length, 0);
  assert.deepEqual(await waitForAssets(), [], 'all models were loaded');
  return { seats: state.seats };
});

test('06 Kablo aracı: çekirdeğin araç düğmesiyle iki bağlantı noktası arasına jumper çekilir', async () => {
  await page.click(byId('tool-wire'));
  await frames(2);
  assert.equal((await engineState()).tool, 'wire');
  await clickAt(await aim(`pinPage('U1', 'D13')`, 'pin D13'));
  assert.equal((await engineState()).operation, 'wire-draft', 'a wire is under construction');
  await clickAt(await aim(`pinPage('BB1', 'C14')`, 'hole C14'));
  let state = await coreState();
  assert.equal(state.jumpers.length, 1);
  assert.deepEqual(netOf(state, 'U1.D13'), ['BB1.A14', 'BB1.C14', 'R1.2', 'U1.D13']);

  await clickAt(await aim(`pinPage('BB1', 'C11')`, 'hole C11'));
  await clickAt(await aim(`pinPage('U1', 'GND1')`, 'pin GND1'));
  state = await coreState();
  assert.equal(state.jumpers.length, 2);
  assert.deepEqual(netOf(state, 'D1.K'), ['BB1.C11', 'BB1.D11', 'D1.K', 'U1.GND1']);
  assert.deepEqual((await engineState()).wires.slice().sort(), state.jumpers.slice().sort(), 'the engine draws exactly the jumpers of the core');

  await page.keyboard.press('Escape');
  await page.click(byId('tool-select'));
  await frames(2);
  assert.equal((await engineState()).tool, 'select');
  await screenshot('cekirdek-uygulama-02-devre.png');
});

test('07 Seçim: 3D\'de tıklanan parça çekirdeğin özellik panelinde; proje ağacında seçilen parça 3D\'de seçilir', async () => {
  await clickAt(await aim(`componentPage('U1')`, 'the controller board'));
  let state = await coreState();
  assert.deepEqual(state.selection, { kind: 'component', id: state.componentIds.U1 });
  assert.equal(await text(page, 'properties-heading'), 'Bileşen · U1');

  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-D1'));
  await frames(3);
  state = await coreState();
  assert.deepEqual((await engineState()).selection, { components: [state.componentIds.D1], wires: [] });
  assert.equal(await text(page, 'properties-heading'), 'Bileşen · D1');
  await page.click(byId('left-tab-library'));
});

test('08 Geri al / yinele: 3D görünümde Ctrl+Z tam bir adım geri alır; çekirdeğin düğmeleri aynı geçmişi kullanır', async () => {
  const before = await coreState();
  assert.equal(await probe('focus()'), 'viewport', 'the 3D view has the keyboard focus');
  await page.keyboard.press('Control+z');
  await frames(3);
  let state = await coreState();
  assert.equal(state.history.undo, before.history.undo - 1, 'exactly one step was undone');
  assert.equal(state.jumpers.length, 1);
  assert.equal((await engineState()).wires.length, 1);

  await page.click(byId('toolbar-redo'));
  await frames(3);
  state = await coreState();
  assert.equal(state.history.undo, before.history.undo);
  assert.equal(state.jumpers.length, 2);
  assert.equal((await engineState()).wires.length, 2);

  await page.click(byId('toolbar-undo'));
  await frames(3);
  assert.equal((await coreState()).jumpers.length, 1);
  assert.equal(await probe('focus()'), 'viewport');
  await page.keyboard.press('Control+y');
  await frames(3);
  state = await coreState();
  assert.equal(state.jumpers.length, 2);
  assert.equal(state.history.undo, before.history.undo);
});

test('09 Sil: 3D görünümde Delete seçili parçayı tek adımda siler; çekirdeğin genel kısayolu ikinci kez çalışmaz', async () => {
  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-D1'));
  await page.click(byId('left-tab-library'));
  await frames(2);
  const before = await coreState();
  assert.equal(await probe('focus()'), 'viewport');
  await page.keyboard.press('Delete');
  await frames(3);
  let state = await coreState();
  assert.deepEqual(state.components, ['BB1', 'U1', 'R1']);
  assert.equal(state.history.undo, before.history.undo + 1, 'one undo step, not two');
  assert.deepEqual(state.seats, ['R1.1>BB1.A10', 'R1.2>BB1.A14']);
  assert.equal(state.selection, null);
  assert.deepEqual((await engineState()).components, ['BB1', 'U1', 'R1']);

  await page.keyboard.press('Control+z');
  await frames(3);
  state = await coreState();
  assert.deepEqual(state.components, ['BB1', 'U1', 'R1', 'D1']);
  assert.deepEqual(state.seats, ['D1.A>BB1.D10', 'D1.K>BB1.D11', 'R1.1>BB1.A10', 'R1.2>BB1.A14']);
  assert.equal(state.history.undo, before.history.undo);
});

test('10 Görünüm, yakınlaştırma ve ızgara: çekirdeğin düğmeleri motorun kamerasını ve ızgarasını yönetir', async () => {
  const isometric = await cameraAtRest();
  await page.click(byId('view-top'));
  const top = await cameraAtRest();
  assert.ok(top.polar < 1, `top view polar ${top.polar}`);
  await page.click(byId('view-front'));
  const front = await cameraAtRest();
  assert.ok(Math.abs(front.polar - 90) < 1 && Math.abs(front.azimuth) < 1, `front view ${JSON.stringify(front)}`);
  await page.click(byId('view-right'));
  const right = await cameraAtRest();
  assert.ok(Math.abs(right.polar - 90) < 1 && Math.abs(Math.abs(right.azimuth) - 90) < 1, `right view ${JSON.stringify(right)}`);
  await page.click(byId('view-isometric'));
  const back = await cameraAtRest();
  assert.ok(Math.abs(back.polar - isometric.polar) < 1 && Math.abs(back.azimuth - isometric.azimuth) < 1, 'isometric view again');

  await page.click(byId('view-zoom-in'));
  const near = await cameraAtRest();
  assert.ok(near.distance < back.distance, 'zoom in');
  await page.click(byId('view-zoom-out'));
  await page.click(byId('view-zoom-out'));
  const far = await cameraAtRest();
  assert.ok(far.distance > near.distance, 'zoom out');
  await page.click(byId('view-zoom-fit'));
  const fitted = await cameraAtRest();
  assert.notEqual(fitted.distance, far.distance, 'fit changes the distance');

  await page.click(byId('view-grid'));
  await frames(2);
  assert.equal((await engineState()).gridVisible, false);
  await page.click(byId('view-grid'));
  await frames(2);
  assert.equal((await engineState()).gridVisible, true);
  const after = await coreState();
  assert.deepEqual(after.components, ['BB1', 'U1', 'R1', 'D1'], 'moving the camera does not touch the project');
});

test('11 Durum çubuğu: kare hızı yalnızca motor çizerken görünür, dururken sayı uydurulmaz', async () => {
  await cameraAtRest();
  // The core reads the statistics once per second.
  await sleep(2300);
  const atRest = await page.locator(byId('status-fps')).count();
  assert.equal(atRest, 0, 'no frame rate while the picture stands still');

  await page.click(byId('tool-orbit'));
  const start = await aim('worldPage({ x: 120, y: 0, z: 90 })', 'empty part of the mat');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  let shown = null;
  for (let step = 0; step < 160 && shown === null; step += 1) {
    await page.mouse.move(start.x + Math.sin(step / 6) * 60, start.y + Math.cos(step / 6) * 14);
    await sleep(25);
    if (step > 50 && (await page.locator(byId('status-fps')).count()) > 0) {
      shown = await text(page, 'status-fps');
    }
  }
  await page.mouse.up();
  await page.click(byId('tool-select'));
  assert.ok(shown !== null, 'the status bar showed a frame rate while the camera was moving');
  assert.match(String(shown), /^FPS \d+/);
  return { whileOrbiting: shown, atRest: 'gösterilmiyor' };
});

test('12 Çalışma alanı değişimi: Şematik sekmesinde görünüm bırakılır; dönünce sahne ve kamera geri gelir', async () => {
  await page.click(byId('view-isometric'));
  await page.click(byId('view-zoom-fit'));
  const camera = await cameraAtRest();
  const scene = await engineState();
  const created = await probe('created');
  await page.click(byId('tab-schematic'));
  await waitFor(async () => (await probe('disposed')) === created, 'the viewport to be disposed');
  const dom = await probe('dom()');
  assert.equal(dom.canvases, 0, 'no canvas is left behind');
  assert.equal(dom.engineElements, 0);

  await page.click(byId('tab-design3d'));
  await viewportReady();
  await waitFor(async () => (await probe('created')) === created + 1, 'a new viewport');
  await waitForAssets();
  await waitFor(async () => JSON.stringify((await engineState()).camera) === JSON.stringify(camera), 'the remembered camera');
  const again = await engineState();
  assert.deepEqual(again.components, scene.components);
  assert.deepEqual(again.wires, scene.wires);
  assert.equal(again.nets, scene.nets);
});

test('13 Kaydet, kapat, yeniden aç: çekirdeğin dosyasından aynı sahne; çekirdeğin doğrulayıcısı hata bulmaz', async () => {
  const file = join(workDir, 'motor-denemesi.notreda');
  const before = await coreState();
  const sceneBefore = await engineState();
  await stubDialogs(app, { save: file });
  await chooseMenu(page, 'file', 'save-as');
  await page.waitForSelector(`${byId('status-save')}[data-state="saved"]`);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  const report = validate(saved, await probe('libraryDefinitions()'));
  assert.deepEqual({ ...report, first: undefined }, { loadable: true, schemaIssues: 0, integrityIssues: 0, errorCount: 0, warningCount: 0, first: undefined }, JSON.stringify(report.first));

  await chooseMenu(page, 'file', 'close');
  await page.waitForSelector(byId('welcome-screen'));
  await stubDialogs(app, { open: file });
  await page.click(byId('welcome-open'));
  await page.waitForSelector(byId('workspace'));
  await viewportReady();
  await waitForAssets();
  const after = await coreState();
  assert.deepEqual(after.components, before.components);
  assert.deepEqual(after.seats, before.seats);
  assert.equal(after.jumpers.length, before.jumpers.length);
  assert.deepEqual(after.nets, before.nets);
  const scene = await engineState();
  assert.deepEqual(scene.components, sceneBefore.components);
  assert.deepEqual(scene.wires.slice().sort(), sceneBefore.wires.slice().sort());
  await screenshot('cekirdek-uygulama-03-yeniden-acilan-proje.png');
  return { bytes: statSync(file).size, components: after.components.length, wires: after.wires, nets: after.nets.length };
});

test('14 Çekirdeğin örnek projesi (motor uzantısı ve modeli olmayan tanımlar): parçalar kutu olarak çizilir, hata olmaz', async () => {
  await chooseMenu(page, 'file', 'close');
  await page.waitForSelector(byId('welcome-screen'));
  await page.click(byId('welcome-sample-led-resistor'));
  await page.waitForSelector(byId('workspace'));
  await viewportReady();
  await waitForAssets();
  const core = await coreState();
  const scene = await engineState();
  assert.equal(core.components.length, 3);
  assert.deepEqual(scene.components, core.components);
  assert.equal(scene.nets, core.nets.length, 'the nets of the core are shown as they are');
  assert.ok(scene.render.triangles > 0, 'something is drawn');
  const errors = (await probe('messages')).filter((/** @type {any} */ message) => message.level === 'error');
  assert.deepEqual(errors, []);
  await page.click(byId('view-zoom-fit'));
  await cameraAtRest();
  await screenshot('cekirdek-uygulama-04-ornek-proje.png');
  return { components: core.components, wiresOfTheCore: core.wires, drawnWires: scene.wires.length, triangles: scene.render.triangles };
});

test('15 Sayfa temiz: konsol hatası yok, modül hatası (fault) yok, hata tanılaması yok', async () => {
  const records = await probe('records()');
  for (const record of records.filter((/** @type {any} */ entry) => entry.status === 'active')) {
    assert.equal(record.faultCount, 0, `${record.id}: ${record.error ?? ''}`);
  }
  const diagnostics = await probe('diagnostics()');
  assert.deepEqual(diagnostics.filter((/** @type {any} */ entry) => entry.severity === 'error'), []);
  assert.deepEqual(consoleErrors, []);
  return {
    warnings: diagnostics.filter((/** @type {any} */ entry) => entry.severity === 'warning').map((/** @type {any} */ entry) => entry.text),
    engineMessages: (await probe('messages')).length,
  };
});

// ---------------------------------------------------------------------------------------------

const startedAt = Date.now();
/** @type {Array<{ name: string, status: 'passed' | 'failed', durationMs: number, detail?: unknown, error?: string }>} */
const results = [];
/** @type {Record<string, unknown>} */
let environment = {};
await mkdir(SCREENSHOT_DIR, { recursive: true });

try {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: WINDOW }));
  environment = await app.evaluate((/** @type {any} */ electron) => ({
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
    packaged: electron.app.isPackaged,
  }));
  environment.os = `${os.type()} ${os.release()} ${os.arch()}`;
  environment.cpu = os.cpus()[0]?.model ?? 'unknown';
  environment.window = WINDOW;
  environment.contentSecurityPolicy = await page.evaluate(async () => (await fetch(document.baseURI, { method: 'HEAD' })).headers.get('content-security-policy'));

  for (const entry of tests) {
    if (only && !entry.name.toLocaleLowerCase('tr').includes(only)) {
      continue;
    }
    const began = Date.now();
    try {
      const detail = await entry.run();
      results.push({ name: entry.name, status: 'passed', durationMs: Date.now() - began, ...(detail === undefined ? {} : { detail }) });
      console.log(`ok    ${entry.name}`);
    } catch (error) {
      const message = error instanceof Error ? `${error.message}` : String(error);
      results.push({ name: entry.name, status: 'failed', durationMs: Date.now() - began, error: message.slice(0, 1500) });
      console.log(`FAIL  ${entry.name}\n      ${message.split('\n').slice(0, 6).join('\n      ')}`);
      const number = entry.name.slice(0, 2);
      await page.screenshot({ path: join(RESULTS_DIR, `core-app-failure-${number}.png`) }).catch(() => undefined);
      if (!only) {
        // The tests build on each other: after a failure the rest would only repeat it.
        break;
      }
    }
  }
} finally {
  if (app) {
    await closeApp(app);
  }
  removeDir(userDataDir);
  await rm(workDir, { recursive: true, force: true });
}

const passed = results.filter((entry) => entry.status === 'passed').length;
const failed = results.filter((entry) => entry.status === 'failed').length;
const notRun = (only ? 0 : tests.length) - (only ? 0 : results.length);
const summary = {
  generator: 'scripts/e2e-core-app.mjs',
  finishedAt: new Date().toISOString(),
  durationMs: Date.now() - startedAt,
  total: only ? results.length : tests.length,
  passed,
  failed,
  notRun,
  filter: only ?? null,
  core: { name: corePackage.name, version: corePackage.version, build: 'dist-e2e (the build with the test hook of the core)', builtAt: buildTime.toISOString() },
  engine: {
    name: installedPackage.name,
    installedVersion: installedPackage.version,
    packageVersion: packageJson.version,
    installedAs: corePackage.dependencies?.['@notreda/engine3d'] ?? null,
    installedAt: installTime.toISOString(),
  },
  environment,
  screenshots,
  consoleErrors,
  tests: results,
};
if (!only) {
  await writeFile(join(RESULTS_DIR, 'core-app-results.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  const lines = [
    '# In-application trial: @notreda/engine3d inside the application of @notreda/core',
    '',
    `Generated by \`scripts/e2e-core-app.mjs\` on ${summary.finishedAt}. ${passed} of ${summary.total} passed, ${failed} failed, ${notRun} not run, ${(summary.durationMs / 1000).toFixed(1)} s.`,
    '',
    `Core ${corePackage.version} (its own Electron shell and interface, build with the test hook), engine ${installedPackage.version} installed as \`${summary.engine.installedAs}\`.`,
    '',
    '| Test | Result | Time (ms) |',
    '|---|---|---:|',
    ...results.map((entry) => `| ${entry.name} | ${entry.status === 'passed' ? 'passed' : `**FAILED**: ${String(entry.error).split('\n')[0]}`} | ${entry.durationMs} |`),
    '',
  ];
  await writeFile(join(RESULTS_DIR, 'core-app-results.md'), lines.join('\n'), 'utf8');
}
console.log(`\n${passed} passed, ${failed} failed${notRun > 0 ? `, ${notRun} not run` : ''} (${((Date.now() - startedAt) / 1000).toFixed(1)} s)`);
process.exit(failed === 0 && notRun === 0 ? 0 : 1);
