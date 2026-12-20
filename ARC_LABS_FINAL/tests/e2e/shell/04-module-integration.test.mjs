/**
 * End-to-end: module registration at runtime, capability detection, lifecycle
 * and error isolation.
 *
 * The application is started without the adapters of the four real modules
 * (shell-only start of the test build). The objects registered here are TEST
 * DOUBLES that live only in this file; they are injected through the test hook
 * to prove that the host reacts correctly when a module becomes available
 * later, fails or is withdrawn. Values they report (for example "FPS 60") are
 * test data, not measurements of the product. The real modules are covered by
 * the tests in ../product.
 */
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { assert, byId, chooseMenu, closeApp, createUserDataDir, hook, launchApp, openSample, removeDir, root, screenshot, text } from '../harness.mjs';

let app;
let page;
let consoleErrors;
let core;
const userDataDir = createUserDataDir();

before(async () => {
  core = await import(pathToFileURL(path.join(root, 'packages/core/dist/lib/notreda-core.js')).href);
  ({ app, page, consoleErrors } = await launchApp({ shellOnly: true, userDataDir, size: { width: 1440, height: 900 } }));
  await openSample(page, 'led-resistor');
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

const record = (moduleId) => hook(page, (id) => window.__NOTREDA_TEST_HOOK__.registry.getRecord(id), moduleId);

test('a simulation module registered later enables the simulation controls', async () => {
  assert.equal(await text(page, 'status-modules'), 'Modüller 0/4');
  assert.equal(await page.getAttribute(byId('toolbar-sim-start'), 'aria-disabled'), 'true');

  const registration = await hook(page, async () => {
    const { registry, contractVersion } = window.__NOTREDA_TEST_HOOK__;
    const state = (window.__simulationDouble = { requests: [], finish: null, sendInvalid: null });
    return registry.registerAndActivate({
      manifest: { id: '@notreda/simulation', version: '0.0.1-test', contractVersion, capabilities: ['simulation.run'] },
      activate: () => ({
        getSupportedAnalyses: () => ['dc-operating-point'],
        start(request, observer) {
          state.requests.push(JSON.parse(JSON.stringify(request)));
          let current = 'running';
          const set = (next) => {
            current = next;
            observer.onStateChange?.(next);
          };
          state.finish = () => {
            const now = new Date().toISOString();
            observer.onResult({
              schemaVersion: '1.0.0',
              requestId: request.id,
              status: 'completed',
              analysisType: request.analysis.type,
              startedAt: now,
              finishedAt: now,
              netVoltages: request.circuit.nets.map((net, index) => ({ netId: net.id, values: [index * 1.5] })),
              pinCurrents: [],
              diagnostics: [],
            });
            set('completed');
          };
          state.sendInvalid = () => observer.onResult({ status: 'completed', netVoltages: 'not an array' });
          return { pause: () => set('paused'), resume: () => set('running'), stop: () => set('stopped'), getState: () => current };
        },
      }),
    });
  });
  assert.deepEqual(registration, { ok: true, moduleId: '@notreda/simulation' });
  assert.equal(await text(page, 'status-modules'), 'Modüller 1/4');
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Hazır');
  assert.equal(await page.getAttribute(byId('toolbar-sim-start'), 'aria-disabled'), 'false');
  assert.equal(await page.getAttribute(byId('toolbar-sim-pause'), 'aria-disabled'), 'true');
  assert.equal(await page.getAttribute(byId('toolbar-sim-stop'), 'aria-disabled'), 'true');
  assert.equal(await page.getAttribute(byId('tab-simulation'), 'data-available'), 'true');
});

test('the host hands a contract-conformant request to the module and shows only what it reports', async () => {
  await page.click(byId('toolbar-sim-start'));
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Çalışıyor');
  const request = await hook(page, () => window.__simulationDouble.requests[0]);
  const verdict = core.validateAgainstSchema(core.schemaFor('SimulationRequest'), request);
  assert.deepEqual(verdict.issues, []);
  assert.equal(request.circuit.components.length, 3);
  assert.equal(request.circuit.nets.length, 3);
  assert.equal(request.circuit.definitions.length, 3);
  assert.equal(request.groundNetId, 'net_gnd');
  assert.ok(!JSON.stringify(request.circuit.nets).includes('position'), 'connectivity is expressed by pin references, not coordinates');

  await page.click(byId('toolbar-sim-pause'));
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Duraklatıldı');
  assert.equal(await text(page, 'toolbar-sim-start'), 'Sürdür');
  await page.click(byId('toolbar-sim-start'));
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Çalışıyor');

  // A result that violates the contract is rejected and counted as a module fault.
  await hook(page, () => window.__simulationDouble.sendInvalid());
  assert.equal((await record('@notreda/simulation')).faultCount, 1);
  assert.equal(await hook(page, () => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().results.length), 0);

  await hook(page, () => window.__simulationDouble.finish());
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Tamamlandı');
  await page.click(byId('bottom-tab-simulation'));
  const results = await text(page, 'simulation-results');
  assert.match(results, /DC çalışma noktası/);
  assert.match(results, /Tamamlandı/);
  assert.match(results, /VCC\s+0 V/);
  assert.match(results, /NET1\s+1,5 V/);
  assert.match(results, /GND\s+3 V/);
  await page.click(byId('bottom-tab-errors'));
  assert.match(await page.locator(byId('bottom-body')).innerText(), /Modül hatası \(Simülasyon Motoru, onResult\)/);
  await page.click(byId('bottom-toggle'));

  await page.click(byId('toolbar-sim-start'));
  await page.click(byId('toolbar-sim-stop'));
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Durduruldu');
});

test('a component library is validated against the contract before it reaches the interface', async () => {
  await hook(page, async () => {
    const { registry, contractVersion } = window.__NOTREDA_TEST_HOOK__;
    const pin = (id, x) => ({ id, name: id, electricalType: 'passive', position: { x, y: 0, z: 0 } });
    const base = {
      schemaVersion: '1.0.0',
      version: '1.0.0',
      referencePrefix: 'R',
      category: 'resistors',
      pins: [pin('p1', -5), pin('p2', 5)],
      parameters: [{ id: 'resistance', name: { tr: 'Direnç' }, kind: 'number', unit: 'Ω', default: 1000, min: 1, max: 1e7 }],
      dimensions: { width: 10, height: 2, depth: 2 },
      assets: {},
    };
    await registry.registerAndActivate({
      manifest: { id: '@notreda/components', version: '0.0.1-test', contractVersion, capabilities: ['components.library'] },
      activate: () => ({
        listDefinitions: () => [
          { ...base, id: 'double.resistor', name: { tr: 'Test Direnci', en: 'Test Resistor' }, description: { tr: 'Test ikizi tanımı' } },
          { ...base, id: 'double.broken', name: { tr: 'Pinsiz' }, pins: 'none' },
          { ...base, id: 'double.traversal', name: { tr: 'Kaçak yol' }, assets: { model: '../../secret.glb' } },
          { ...base, id: 'double.led', name: { tr: 'Test LED' }, category: 'diodes', referencePrefix: 'D' },
        ],
      }),
    });
  });
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.library.getState().available);
  const library = await hook(page, () => {
    const state = window.__NOTREDA_TEST_HOOK__.stores.library.getState();
    return { ids: state.definitions.map((definition) => definition.id), rejected: state.rejected };
  });
  assert.deepEqual(library, { ids: ['double.resistor', 'double.led'], rejected: 2 });
  assert.equal(await text(page, 'status-modules'), 'Modüller 2/4');

  await page.click(byId('left-tab-library'));
  assert.equal(await page.locator(byId('library-unavailable')).count(), 0);
  assert.match(await page.locator(byId('category-resistors')).innerText(), /Dirençler\s*1/);
  await page.click(byId('category-resistors'));
  assert.match(await text(page, 'library-item-double.resistor'), /Test Direnci/);

  await page.fill(byId('library-search'), 'led');
  assert.equal(await text(page, 'library-result-count'), '1 bileşen');
  assert.equal(await page.locator('.nl-libitem').count(), 1);
  await page.fill(byId('library-search'), 'yok böyle bir şey');
  assert.equal(await text(page, 'library-result-count'), 'Aramayla eşleşen bileşen yok');
  await page.fill(byId('library-search'), '');

  // Favorites persist in the application settings.
  await page.hover(byId('library-item-double.resistor'));
  await page.click(`${byId('library-item-double.resistor')} .nl-libitem__favorite`);
  await page.waitForFunction(async () => (await window.notreda.settings.get()).value.favorites.includes('double.resistor'));
  await page.click(byId('library-favorites'));
  assert.equal(await page.locator('.nl-libitem').count(), 1);
  await page.click(byId('library-favorites'));

  // Adding a component goes through an undoable command and embeds the definition in the project.
  await page.click(byId('library-add-double.resistor'));
  const added = await hook(page, () => {
    const document = window.__NOTREDA_TEST_HOOK__.session.getDocument();
    return { count: document.components.length, last: document.components.at(-1), definitions: document.definitions.map((definition) => definition.id) };
  });
  assert.equal(added.count, 4);
  assert.equal(added.last.reference, 'R2');
  assert.deepEqual(added.last.parameters, { resistance: 1000 });
  assert.ok(added.definitions.includes('double.resistor'));
  assert.equal(await text(page, 'properties-heading'), 'Bileşen · R2');
  await page.keyboard.press('Control+z');
  assert.equal(await hook(page, () => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length), 3);
  await page.click(byId('left-tab-project'));
});

test('a 3D engine takes over the viewport and receives the host controls', async () => {
  assert.equal(await page.getAttribute(byId('viewport'), 'data-engine'), 'unavailable');
  await hook(page, async () => {
    const { registry, contractVersion } = window.__NOTREDA_TEST_HOOK__;
    const state = (window.__engineDouble = { calls: [], created: 0, disposed: 0, options: null });
    await registry.registerAndActivate({
      manifest: { id: '@notreda/engine3d', version: '0.0.1-test', contractVersion, capabilities: ['engine3d.viewport', 'engine3d.placement'] },
      activate: (context) => ({
        createViewport(container, options) {
          state.created += 1;
          state.options = options;
          const marker = document.createElement('div');
          marker.dataset.testid = 'engine-double-view';
          marker.textContent = `test ikizi: ${context.project.getDocument()?.components.length ?? 0} bileşen`;
          container.appendChild(marker);
          const log = (name) => (...args) => state.calls.push([name, ...args]);
          return {
            setView: log('setView'),
            zoom: log('zoom'),
            zoomToFit: log('zoomToFit'),
            setTool: log('setTool'),
            setGridVisible: log('setGridVisible'),
            beginPlacement: log('beginPlacement'),
            getStats: () => ({ fps: 60 }),
            dispose: () => {
              state.disposed += 1;
            },
          };
        },
      }),
    });
  });
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  assert.equal(await text(page, 'engine-double-view'), 'test ikizi: 3 bileşen');
  assert.equal(await page.locator(byId('reference-grid')).count(), 0, 'the fallback grid is removed');
  assert.equal(await page.locator(byId('engine-notice')).count(), 0);
  const options = await hook(page, () => window.__engineDouble.options);
  // `quality` is the graphics quality of the settings (Düşük / Orta / Yüksek), added by the integration.
  assert.deepEqual(options, { gridVisible: true, gridSize: 2.54, tool: 'select', orientation: 'isometric', powerPreference: 'default', maxPixelRatio: 2, quality: 'medium' });

  assert.equal(await page.getAttribute(byId('tool-wire'), 'aria-disabled'), 'false');
  await page.click(byId('tool-wire'));
  await page.click(byId('view-top'));
  await page.click(byId('view-zoom-in'));
  await page.click(byId('view-zoom-fit'));
  await page.click(byId('view-grid'));
  await page.click(byId('view-grid'));
  const calls = await hook(page, () => window.__engineDouble.calls.map((call) => call.join(':')));
  for (const expected of ['setTool:wire', 'setView:top', 'zoom:in', 'zoomToFit', 'setGridVisible:false', 'setGridVisible:true']) {
    assert.ok(calls.includes(expected), `engine received ${expected}`);
  }
  // Interactive placement is delegated to the engine when it offers that capability.
  await page.click(byId('left-tab-library'));
  await page.click(byId('library-add-double.resistor'));
  assert.ok((await hook(page, () => window.__engineDouble.calls.map((call) => call.join(':')))).includes('beginPlacement:double.resistor'));
  assert.equal(await hook(page, () => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.length), 3);
  await page.click(byId('left-tab-project'));
  // The value below is reported by the test double; without an engine the status bar shows no FPS at all.
  await page.waitForSelector(byId('status-fps'));
  assert.equal(await text(page, 'status-fps'), 'FPS 60');

  // Leaving the workspace disposes the view; returning creates a fresh one.
  await page.click(byId('tab-schematic'));
  await page.waitForFunction(() => window.__engineDouble.disposed === window.__engineDouble.created);
  assert.equal(await page.locator(byId('status-fps')).count(), 0);
  await page.click(byId('tab-design3d'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  assert.equal(await hook(page, () => window.__engineDouble.created - window.__engineDouble.disposed), 1);
});

test('schematic and PCB workspaces follow the declared capabilities', async () => {
  await hook(page, async () => {
    const { registry, contractVersion } = window.__NOTREDA_TEST_HOOK__;
    await registry.registerAndActivate({
      manifest: { id: '@notreda/pcb-schematic', version: '0.0.1-test', contractVersion, capabilities: ['schematic.editor'] },
      activate: () => ({
        createSchematicEditor(container) {
          container.innerHTML = '<div data-testid="schematic-double-view">şematik test ikizi</div>';
          return { dispose() {} };
        },
      }),
    });
  });
  assert.equal(await text(page, 'status-modules'), 'Modüller 4/4');
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('surface-schematic')}[data-status="ready"]`);
  assert.equal(await text(page, 'schematic-double-view'), 'şematik test ikizi');
  await page.click(byId('tab-pcb'));
  const pcb = await text(page, 'surface-pcb');
  assert.match(pcb, /modülü etkin, ancak bu çalışma alanı için gereken yeteneği \(pcb\.editor\) sağlamıyor/);

  await chooseMenu(page, 'tools', 'modules');
  await page.waitForSelector(byId('dialog-modules'));
  assert.deepEqual(await page.locator(`${byId('dialog-modules')} ${byId('module-status')}`).allInnerTexts(), ['Etkin', 'Etkin', 'Etkin', 'Etkin']);
  await screenshot(page, '14-test-ikizleri-kayitli-modul-yoneticisi');
  await page.keyboard.press('Escape');
  await page.click(byId('tab-design3d'));
  await screenshot(page, '15-test-ikizi-motor-baglandi');
});

test('a failing or incompatible module is isolated and reported', async () => {
  await hook(page, async () => {
    const { registry, contractVersion } = window.__NOTREDA_TEST_HOOK__;
    await registry.unregister('@notreda/engine3d');
    await registry.registerAndActivate({
      manifest: { id: '@notreda/engine3d', version: '0.0.2-test', contractVersion, capabilities: ['engine3d.viewport'] },
      activate: () => ({
        createViewport() {
          throw new Error('WebGL context could not be created');
        },
      }),
    });
  });
  await page.waitForSelector(`${byId('viewport')}[data-engine="failed"]`);
  assert.match(await text(page, 'viewport'), /3D görünümü başlatılamadı[\s\S]*WebGL context could not be created/);
  // The rest of the application keeps working.
  await page.click(byId('outline-component-D1'));
  assert.equal(await text(page, 'properties-heading'), 'Bileşen · D1');
  const failing = await record('@notreda/engine3d');
  assert.equal(failing.status, 'active');
  assert.ok(failing.faultCount >= 1);
  assert.equal(failing.errorCode, 'RUNTIME_FAULT');

  const outcome = await hook(page, async () => {
    const { registry } = window.__NOTREDA_TEST_HOOK__;
    await registry.unregister('@notreda/engine3d');
    const incompatible = registry.register({
      manifest: { id: '@notreda/engine3d', version: '9.0.0', contractVersion: '2.0.0', capabilities: ['engine3d.viewport'] },
      activate: () => ({ createViewport() {} }),
    });
    const foreign = registry.register({ manifest: { id: '@evil/keylogger', version: '1.0.0', contractVersion: '1.0.0', capabilities: [] }, activate: () => ({}) });
    return { incompatible, foreign };
  });
  assert.equal(outcome.incompatible.code, 'CONTRACT_INCOMPATIBLE');
  assert.equal(outcome.foreign.code, 'UNKNOWN_MODULE');
  assert.equal((await record('@notreda/engine3d')).status, 'incompatible');
  await page.waitForSelector(`${byId('viewport')}[data-engine="unavailable"]`);
  assert.equal(await page.locator(byId('reference-grid')).count(), 1, 'the reference grid returns when the engine is gone');
  await chooseMenu(page, 'tools', 'modules');
  const engineRow = await text(page, 'module-@notreda/engine3d');
  assert.match(engineRow, /Uyumsuz/);
  assert.match(engineRow, /CONTRACT_INCOMPATIBLE/);
  await page.keyboard.press('Escape');
});

test('deactivating a module withdraws its functions again', async () => {
  await hook(page, () => window.__NOTREDA_TEST_HOOK__.registry.deactivate('@notreda/simulation'));
  assert.equal(await text(page, 'status-simulation'), 'Simülasyon: Kullanılamıyor');
  assert.equal(await page.getAttribute(byId('toolbar-sim-start'), 'aria-disabled'), 'true');
  await hook(page, () => window.__NOTREDA_TEST_HOOK__.registry.deactivate('@notreda/components'));
  await page.waitForFunction(() => !window.__NOTREDA_TEST_HOOK__.stores.library.getState().available);
  await page.click(byId('left-tab-library'));
  assert.equal(await page.locator(byId('library-unavailable')).count(), 1);
  assert.equal(await text(page, 'status-modules'), 'Modüller 1/4');
});

test('finishes without unexpected console errors', () => {
  assert.deepEqual(consoleErrors, []);
});
