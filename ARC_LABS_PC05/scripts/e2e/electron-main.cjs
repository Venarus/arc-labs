/**
 * End-to-end driver of the preview application (runs inside Electron's main
 * process; started by scripts/run-e2e.mjs).
 *
 * It loads the BUILT preview application in a hidden window and operates it
 * through real input events (mouse, keyboard) and DOM clicks, then checks the
 * project state through the test hook `window.__NOTREDA_PREVIEW__`.
 *
 *   --mode=e2e           functional scenarios (default)
 *   --mode=screenshots   capture PNG files of every workspace
 *   --mode=bench         rendering benchmark with the designs of `npm run bench`
 *   --out=<file.json>    result file
 */
'use strict';

const { app, BrowserWindow, protocol } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { APP_URL, handleScheme, registerScheme } = require('../../src/preview/electron/protocol.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist-preview');
const argument = (name, fallback) => {
  const found = process.argv.find((entry) => entry.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};
const MODE = argument('mode', 'e2e');
const OUT = path.resolve(ROOT, argument('out', `tests/e2e/${MODE}-results.json`));
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const WIDTH = 1440;
const HEIGHT = 900;

// A private profile keeps the run independent of earlier sessions (autosave, caches).
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-e2e-')));
// The window is shown outside the visible desktop so that it does not disturb the user.
// Chromium would treat such a window as occluded and throttle requestAnimationFrame to
// one frame per second, which would falsify screenshots and frame-time measurements.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
registerScheme(protocol);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Page {
  constructor(window) {
    this.window = window;
    this.contents = window.webContents;
  }

  evaluate(expression) {
    return this.contents.executeJavaScript(`(async () => { ${expression} })()`, true);
  }

  async waitFor(expression, timeoutMs = 15000, label = expression) {
    const started = Date.now();
    for (;;) {
      // Coerced to a boolean: DOM nodes cannot be transferred out of the page.
      const value = await this.evaluate(`return Boolean(${expression});`).catch(() => false);
      if (value) {
        return value;
      }
      if (Date.now() - started > timeoutMs) {
        throw new Error(`Timed out waiting for: ${label}`);
      }
      await sleep(60);
    }
  }

  /**
   * Loads the preview application in a new document. A URL that differs from the
   * current one only in its fragment would be a same-document navigation (no
   * reload), so in that case the fragment is set first and the page is reloaded.
   */
  async load(hash) {
    const target = `${APP_URL}#${hash}`;
    if (this.contents.getURL().split('#')[0] === APP_URL) {
      await this.contents.executeJavaScript(`window.location.replace(${JSON.stringify(target)}); true;`);
      const finished = new Promise((resolve) => this.contents.once('did-finish-load', resolve));
      this.contents.reloadIgnoringCache();
      await finished;
    } else {
      await this.contents.loadURL(target);
    }
    await this.waitFor('Boolean(window.__NOTREDA_PREVIEW__)', 20000, 'preview hook');
    await sleep(250);
  }

  /** Clicks a DOM element by data-testid (through the element's own click handler). */
  async click(testId) {
    const ok = await this.evaluate(`const element = document.querySelector('[data-testid="${testId}"]'); if (!element) return false; element.click(); return true;`);
    if (!ok) {
      throw new Error(`Element not found: ${testId}`);
    }
    await sleep(80);
  }

  async text(testId) {
    return this.evaluate(`const element = document.querySelector('[data-testid="${testId}"]'); return element ? element.textContent : null;`);
  }

  async exists(testId) {
    return this.evaluate(`return Boolean(document.querySelector('[data-testid="${testId}"]'));`);
  }

  async mouseClick(x, y, options = {}) {
    const point = { x: Math.round(x), y: Math.round(y) };
    this.contents.sendInputEvent({ type: 'mouseMove', ...point });
    await sleep(25);
    this.contents.sendInputEvent({ type: 'mouseDown', ...point, button: options.button ?? 'left', clickCount: 1, modifiers: options.modifiers ?? [] });
    await sleep(25);
    this.contents.sendInputEvent({ type: 'mouseUp', ...point, button: options.button ?? 'left', clickCount: 1, modifiers: options.modifiers ?? [] });
    await sleep(70);
  }

  async mouseDrag(from, to, steps = 8, button = 'left') {
    this.contents.sendInputEvent({ type: 'mouseMove', x: Math.round(from.x), y: Math.round(from.y) });
    await sleep(20);
    this.contents.sendInputEvent({ type: 'mouseDown', x: Math.round(from.x), y: Math.round(from.y), button, clickCount: 1 });
    for (let step = 1; step <= steps; step += 1) {
      const x = from.x + ((to.x - from.x) * step) / steps;
      const y = from.y + ((to.y - from.y) * step) / steps;
      this.contents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button, modifiers: [button === 'left' ? 'leftButtonDown' : 'rightButtonDown'] });
      await sleep(16);
    }
    this.contents.sendInputEvent({ type: 'mouseUp', x: Math.round(to.x), y: Math.round(to.y), button, clickCount: 1 });
    await sleep(70);
  }

  async key(keyCode, modifiers = []) {
    this.contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1) {
      this.contents.sendInputEvent({ type: 'char', keyCode, modifiers });
    }
    this.contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(70);
  }

  /** Client position of a document point in the visible editor. */
  async toClient(point) {
    const client = await this.evaluate(`return window.__NOTREDA_PREVIEW__.toClient(${JSON.stringify(point)});`);
    if (!client) {
      throw new Error('No editor stage is visible');
    }
    return client;
  }

  project(expression) {
    return this.evaluate(`const project = window.__NOTREDA_PREVIEW__.module.getProject(); return (${expression});`);
  }

  async workspace(id) {
    await this.click(`tab-${id}`);
    await sleep(350);
  }

  async screenshot(name) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const image = await this.contents.capturePage();
    const size = image.getSize();
    const bitmap = image.toBitmap();
    const colours = new Set();
    for (let offset = 0; offset < bitmap.length; offset += 4 * 97) {
      colours.add((bitmap[offset] << 16) | (bitmap[offset + 1] << 8) | bitmap[offset + 2]);
    }
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), image.toPNG());
    return { file: `docs/screenshots/${name}.png`, width: size.width, height: size.height, sampledColours: colours.size };
  }
}

// ---------------------------------------------------------------------------
// Functional scenarios
// ---------------------------------------------------------------------------
async function runScenarios(page) {
  const results = [];
  const step = async (name, action) => {
    const started = Date.now();
    try {
      const detail = await action();
      results.push({ name, ok: true, ms: Date.now() - started, detail: detail ?? null });
      console.log(`ok    ${name}`);
    } catch (error) {
      results.push({ name, ok: false, ms: Date.now() - started, error: String(error && error.message ? error.message : error) });
      console.log(`FAIL  ${name}: ${String(error && error.message ? error.message : error)}`);
    }
  };
  const expect = (condition, message) => {
    if (!condition) {
      throw new Error(message);
    }
  };

  await page.load('fresh=1');

  await step('interface is Turkish by default', async () => {
    const tabs = await page.evaluate(`return [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim());`);
    expect(JSON.stringify(tabs) === JSON.stringify(['Şematik Tasarım', 'PCB Tasarımı', '3D PCB Görünümü', 'Tasarım Kontrolü', 'Üretim Dosyaları']), `tabs: ${tabs.join(' | ')}`);
    const language = await page.evaluate(`return document.querySelector('.nlp-app').getAttribute('lang');`);
    expect(language === 'tr', `lang=${language}`);
    return tabs;
  });

  await step('engines run in a Web Worker', async () => {
    const capabilities = await page.evaluate(`return window.__NOTREDA_PREVIEW__.module.getCapabilities();`);
    expect(capabilities.workers === true, 'workers are not active');
    return { workers: capabilities.workers, schemaVersion: capabilities.schemaVersion };
  });

  await step('schematic: place two components with the mouse', async () => {
    await page.click('symbol-resistor');
    let at = await page.toClient({ x: 80, y: 60 });
    await page.mouseClick(at.x, at.y);
    await page.click('symbol-led');
    at = await page.toClient({ x: 115, y: 60 });
    await page.mouseClick(at.x, at.y);
    await page.key('Escape');
    const references = await page.project(`project.components.map((component) => component.reference)`);
    expect(references.length === 2 && references.includes('R1') && references.includes('D1'), `components: ${references.join(',')}`);
    return references;
  });

  await step('schematic: draw a wire between two pins', async () => {
    await page.click('tool-wire');
    const from = await page.evaluate(`return window.__NOTREDA_PREVIEW__.pinPosition('R1', '2');`);
    const to = await page.evaluate(`return window.__NOTREDA_PREVIEW__.pinPosition('D1', 'A');`);
    let at = await page.toClient(from);
    await page.mouseClick(at.x, at.y);
    at = await page.toClient(to);
    await page.mouseClick(at.x, at.y);
    await page.key('Escape');
    await page.key('Escape');
    const nets = await page.project(`project.nets.map((net) => net.pins.length)`);
    expect(nets.length === 1 && nets[0] === 2, `nets: ${JSON.stringify(nets)}`);
    const wires = await page.project(`project.schematic.sheets[0].wires.map((wire) => wire.start.kind + '-' + wire.end.kind)`);
    expect(wires.length === 1 && wires[0] === 'pin-pin', `wire ends: ${wires.join(',')}`);
    return { nets, wires };
  });

  await step('schematic: undo and redo', async () => {
    await page.click('action-undo');
    const afterUndo = await page.project(`project.nets.length`);
    await page.click('action-redo');
    const afterRedo = await page.project(`project.nets.length`);
    expect(afterUndo === 0 && afterRedo === 1, `nets after undo ${afterUndo}, after redo ${afterRedo}`);
    return { afterUndo, afterRedo };
  });

  await step('schematic: live ERC reports the open pins in Turkish', async () => {
    await page.waitFor(`document.querySelector('[data-testid="erc-list"]')`, 5000, 'ERC list');
    const first = await page.evaluate(`return document.querySelector('[data-testid="erc-list"] .nl-list__primary').textContent;`);
    expect(/Bağlantısız pin bulundu/.test(first), `first ERC message: ${first}`);
    return first;
  });

  await step('schematic: rotate a selected symbol, connectivity is kept', async () => {
    const symbol = await page.project(`(() => { const component = project.components.find((entry) => entry.reference === 'R1'); const symbol = project.schematic.sheets[0].symbols.find((entry) => entry.componentId === component.id); return { x: symbol.x, y: symbol.y }; })()`);
    const at = await page.toClient(symbol);
    await page.mouseClick(at.x, at.y);
    await page.key('r');
    const rotation = await page.project(`project.schematic.sheets[0].symbols[0].rotation`);
    const nets = await page.project(`project.nets.map((net) => net.pins.length)`);
    expect(rotation === 90, `rotation ${rotation}`);
    expect(nets.length === 1 && nets[0] === 2, `nets after rotation: ${JSON.stringify(nets)}`);
    return { rotation, nets };
  });

  await step('schematic: delete the selected component', async () => {
    await page.key('Delete');
    const state = await page.project(`({ components: project.components.length, netPins: project.nets.map((net) => net.pins.length), wireEnds: project.schematic.sheets[0].wires.map((wire) => wire.start.kind + '-' + wire.end.kind) })`);
    // The wire stays where it was drawn, now with a free end; no pin of the deleted part is left in a net.
    expect(state.components === 1, JSON.stringify(state));
    expect(state.netPins.every((count) => count === 1), JSON.stringify(state));
    expect(state.wireEnds.length === 1 && state.wireEnds[0].includes('free'), JSON.stringify(state));
    return state;
  });

  await step('example project loads (NE555 oscillator)', async () => {
    const loaded = await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('ne555-oscillator');`);
    expect(loaded === true, 'example did not load');
    const state = await page.project(`({ name: project.name, components: project.components.length, nets: project.nets.length })`);
    expect(state.components === 8 && state.nets === 7, JSON.stringify(state));
    return state;
  });

  await step('netlist panel shows the generated netlist', async () => {
    await page.click('netlist-open');
    await page.waitFor(`document.querySelector('[data-testid="netlist-text"]')`, 5000, 'netlist text');
    const summary = await page.text('netlist-summary');
    expect(/8 bileşen/.test(summary) && /7 ağ/.test(summary), `summary: ${summary}`);
    return summary;
  });

  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('led-resistor');`);
  await page.workspace('pcb');

  await step('PCB: routed example shows no unrouted connections', async () => {
    const text = await page.text('unrouted-count');
    expect(/Bağlantısız Hatlar: 0/.test(text), `status: ${text}`);
    return text;
  });

  await step('PCB: deleting the tracks brings the ratsnest back', async () => {
    await page.evaluate(`
      const hook = window.__NOTREDA_PREVIEW__;
      const project = hook.module.getProject();
      hook.module.dispatch({ type: 'batch', label: 'Yolları sil', commands: [...project.pcb.tracks.map((track) => ({ type: 'pcb.item.remove', kind: 'track', id: track.id })), ...project.pcb.vias.map((via) => ({ type: 'pcb.item.remove', kind: 'via', id: via.id }))] });
    `);
    await sleep(200);
    const text = await page.text('unrouted-count');
    expect(/Bağlantısız Hatlar: 3/.test(text), `status: ${text}`);
    return text;
  });

  await step('PCB: manual routing between two pads with the mouse', async () => {
    await page.click('pcb-tool-route');
    const from = await page.evaluate(`return window.__NOTREDA_PREVIEW__.padPosition('R1', '2');`);
    const to = await page.evaluate(`return window.__NOTREDA_PREVIEW__.padPosition('D1', 'A');`);
    let at = await page.toClient(from);
    await page.mouseClick(at.x, at.y);
    at = await page.toClient(to);
    await page.mouseClick(at.x, at.y);
    await page.key('Escape');
    await page.key('Escape');
    await sleep(150);
    const tracks = await page.project(`project.pcb.tracks.length`);
    const text = await page.text('unrouted-count');
    expect(tracks >= 1, `tracks: ${tracks}`);
    expect(/Bağlantısız Hatlar: 2/.test(text), `status: ${text}`);
    return { tracks, text };
  });

  await step('PCB: a route that would touch another net is refused', async () => {
    await page.click('pcb-tool-route');
    const from = await page.evaluate(`return window.__NOTREDA_PREVIEW__.padPosition('J1', '1');`);
    const blocked = await page.evaluate(`return window.__NOTREDA_PREVIEW__.padPosition('J1', '2');`);
    const before = await page.project(`project.pcb.tracks.length`);
    let at = await page.toClient(from);
    await page.mouseClick(at.x, at.y);
    at = await page.toClient(blocked);
    await page.mouseClick(at.x, at.y);
    await page.key('Escape');
    await page.key('Escape');
    const after = await page.project(`project.pcb.tracks.length`);
    expect(after === before, `a track onto a foreign pad was accepted (${before} -> ${after})`);
    return { before, after };
  });

  await step('PCB: via tool adds a via on a pad', async () => {
    await page.click('pcb-tool-via');
    const pad = await page.evaluate(`return window.__NOTREDA_PREVIEW__.padPosition('R1', '1');`);
    const at = await page.toClient(pad);
    await page.mouseClick(at.x, at.y);
    await page.key('Escape');
    const vias = await page.project(`project.pcb.vias.length`);
    expect(vias === 1, `vias: ${vias}`);
    await page.click('pcb-undo');
    const afterUndo = await page.project(`project.pcb.vias.length`);
    expect(afterUndo === 0, `vias after undo: ${afterUndo}`);
    return { vias, afterUndo };
  });

  await step('PCB: automatic routing completes the board', async () => {
    await page.click('autoroute-start');
    await page.waitFor(`/Bağlantısız Hatlar: 0/.test(document.querySelector('[data-testid="unrouted-count"]').textContent)`, 30000, 'autoroute result');
    const status = await page.text('pcb-status');
    return status;
  });

  await step('PCB: design rule check runs in the worker and is clean', async () => {
    await page.click('drc-run');
    await page.waitFor(`document.querySelector('[data-testid="pcb-drc-panel"]')`, 30000, 'DRC panel');
    const panel = await page.text('pcb-drc-panel');
    expect(/0 hata/.test(panel), `DRC panel: ${panel}`);
    return panel.slice(0, 120);
  });

  await step('PCB: layer visibility and active layer', async () => {
    await page.click('layer-eye-top_silk');
    const hidden = await page.evaluate(`return document.querySelector('[data-testid="layer-eye-top_silk"]').getAttribute('aria-pressed');`);
    await page.click('layer-eye-top_silk');
    await page.click('layer-activate-bottom_copper');
    const status = await page.text('pcb-status');
    expect(hidden === 'false', `aria-pressed after hiding: ${hidden}`);
    expect(/Etkin katman: Alt Bakır/.test(status), `status: ${status}`);
    await page.click('layer-activate-top_copper');
    return { hidden, status };
  });

  await step('PCB: board outline is edited through the properties panel', async () => {
    await page.key('Escape');
    await page.evaluate(`
      const input = document.querySelector('[data-testid="board-width"]');
      input.focus();
      input.select();
    `);
    await page.contents.insertText('40');
    await page.key('Enter');
    await sleep(150);
    const width = await page.project(`Math.max(...project.pcb.board.outline.map((point) => point.x)) - Math.min(...project.pcb.board.outline.map((point) => point.x))`);
    expect(width === 40, `board width: ${width}`);
    return { width };
  });

  await step('PCB: schematic change is offered as a reviewed update', async () => {
    await page.evaluate(`
      const hook = window.__NOTREDA_PREVIEW__;
      const project = hook.module.getProject();
      const led = project.components.find((component) => component.reference === 'D1');
      hook.module.dispatch({ type: 'batch', label: 'Ayak izi değiştir', commands: [{ type: 'component.update', componentId: led.id, changes: { footprintId: 'led_3mm' } }] });
    `);
    await sleep(250);
    const exists = await page.exists('sync-accept-replace_footprint');
    expect(exists, 'the destructive footprint replacement is not listed for review');
    const before = await page.project(`project.pcb.footprints.find((footprint) => footprint.footprintId === 'led_3mm') ? 1 : 0`);
    expect(before === 0, 'the footprint was replaced without review');
    await page.click('sync-accept-replace_footprint');
    await page.click('sync-apply');
    await sleep(250);
    const after = await page.project(`project.pcb.footprints.find((footprint) => footprint.footprintId === 'led_3mm') ? 1 : 0`);
    expect(after === 1, 'the accepted replacement was not applied');
    return { listedForReview: exists, appliedAfterAccept: after === 1 };
  });

  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('two-layer-regulator');`);

  await step('PCB: panning a heavy board moves a cached frame that equals a fresh redraw', async () => {
    await sleep(300);
    // Make the board expensive to draw: many silkscreen texts (stroke font), added as ONE undoable command.
    const load = await page.evaluate(`
      const hook = window.__NOTREDA_PREVIEW__;
      const stage = document.querySelector('.nl-stage__overlay').notredaStage;
      const commands = [];
      for (let index = 0; index < 1500; index += 1) {
        commands.push({
          type: 'pcb.item.add',
          kind: 'pcbText',
          item: { id: 'e2e_load_' + index, layer: 'top_silk', text: 'NOTREDA LABS ' + index, x: 2 + (index % 30) * 1.6, y: 2 + Math.floor(index / 30) * 0.5, size: 0.4, rotation: 0 },
        });
      }
      hook.module.dispatch({ type: 'batch', label: 'E2E yük', commands });
      await new Promise((resolve) => setTimeout(resolve, 400));
      return { directMs: stage.lastDocumentRenderMs(), texts: hook.module.getProject().pcb.texts.length };
    `);
    expect(load.directMs >= 4, `the test board redraws in ${load.directMs.toFixed(1)} ms, too fast to need the pan cache`);
    // Pixels are read from a CPU-backed copy, so the visible canvas keeps its normal (accelerated) backing.
    const grab = `
      const overlay = document.querySelector('.nl-stage__overlay');
      const canvas = document.querySelector('.nl-stage__canvas');
      const readPixels = () => {
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const copyContext = copy.getContext('2d', { willReadFrequently: true });
        copyContext.drawImage(canvas, 0, 0);
        return copyContext.getImageData(0, 0, copy.width, copy.height).data;
      };
      const pixels = readPixels();
      window.__e2eFrames = window.__e2eFrames || {};
    `;
    await page.evaluate(`${grab} window.__e2eFrames.before = pixels; window.__e2eStats = overlay.notredaStage.renderStats(); return true;`);
    const centre = await page.evaluate(`const rect = document.querySelector('.nl-stage__overlay').getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };`);
    await page.mouseDrag({ x: centre.x - 60, y: centre.y - 30 }, { x: centre.x + 60, y: centre.y + 40 }, 24, 'right');
    await sleep(200);
    const result = await page.evaluate(`
      ${grab}
      const stage = overlay.notredaStage;
      const before = window.__e2eFrames.before;
      const statsBefore = window.__e2eStats;
      const stats = stage.renderStats();
      const rect = overlay.getBoundingClientRect();
      const context = canvas.getContext('2d');
      // Fresh redraw of the same view straight into the visible canvas.
      stage.controller.renderDocument(context, Math.floor(rect.width), Math.floor(rect.height), window.devicePixelRatio || 1);
      const fresh = readPixels();
      const differing = (a, b) => {
        let count = 0;
        for (let offset = 0; offset < a.length; offset += 4) {
          if (Math.abs(a[offset] - b[offset]) > 24 || Math.abs(a[offset + 1] - b[offset + 1]) > 24 || Math.abs(a[offset + 2] - b[offset + 2]) > 24) count += 1;
        }
        return count / (a.length / 4);
      };
      delete window.__e2eFrames;
      return {
        cachedVersusFresh: differing(pixels, fresh),
        movedVersusBefore: differing(pixels, before),
        directRenders: stats.directRenders - statsBefore.directRenders,
        cacheBuilds: stats.cacheBuilds - statsBefore.cacheBuilds,
        cacheBlits: stats.cacheBlits - statsBefore.cacheBlits,
        devicePixelRatio: window.devicePixelRatio,
      };
    `);
    expect(result.cacheBuilds >= 1 && result.cacheBlits >= 10, `the pan cache was not used: ${JSON.stringify(result)}`);
    expect(result.directRenders === 0, `the document was redrawn ${result.directRenders} times during the pan`);
    expect(result.movedVersusBefore > 0.02, `the picture did not move: ${JSON.stringify(result)}`);
    expect(result.cachedVersusFresh < 0.002, `the cached frame differs from a fresh redraw: ${JSON.stringify(result)}`);
    // Remove the load again so that the following scenarios see the original example.
    const undone = await page.evaluate(`const hook = window.__NOTREDA_PREVIEW__; hook.module.undo(); return hook.module.getProject().pcb.texts.length;`);
    expect(undone === load.texts - 1500, `undo left ${undone} texts`);
    return {
      directRedrawMs: Number(load.directMs.toFixed(1)),
      cacheBuilds: result.cacheBuilds,
      cacheBlits: result.cacheBlits,
      differingPixelsCachedVersusFresh: Number(result.cachedVersusFresh.toFixed(5)),
      differingPixelsAfterVersusBeforePan: Number(result.movedVersusBefore.toFixed(4)),
    };
  });

  await page.workspace('viewer');

  await step('3D viewer: WebGL scene of the PCB document', async () => {
    await page.waitFor(`document.querySelector('[data-testid="viewer3d-host"] canvas') || document.querySelector('[data-testid="webgl-unavailable"]')`, 30000, '3D viewer');
    const unavailable = await page.exists('webgl-unavailable');
    expect(!unavailable, 'WebGL is not available in this environment');
    await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.sceneBuilds) >= 1`, 20000, 'scene build');
    await sleep(600);
    const stats = await page.evaluate(`const host = document.querySelector('[data-testid="viewer3d-host"]'); return { builds: Number(host.dataset.sceneBuilds), triangles: Number(host.dataset.triangles), buildMs: Number(host.dataset.buildMs) };`);
    expect(stats.triangles > 500, `triangles: ${stats.triangles}`);
    // Read the rendered frame back from WebGL: it must contain the board, not only the background.
    const frame = await page.evaluate(`
      const view = document.querySelector('[data-testid="viewer3d-host"]').notredaView;
      view.renderNow();
      const gl = view.renderer.getContext();
      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let lit = 0;
      let samples = 0;
      const colours = new Set();
      for (let offset = 0; offset < pixels.length; offset += 4 * 53) {
        samples += 1;
        colours.add((pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2]);
        if (pixels[offset] > 40 || pixels[offset + 1] > 40 || pixels[offset + 2] > 40) lit += 1;
      }
      return { litFraction: lit / samples, colours: colours.size, drawCalls: view.info().calls, renderedTriangles: view.info().triangles, frameMs: view.lastFrameMs };
    `);
    expect(frame.litFraction > 0.03 && frame.colours > 50, `rendered frame looks empty: ${JSON.stringify(frame)}`);
    return { ...stats, ...frame };
  });

  await step('3D viewer: follows a change of the PCB document', async () => {
    const before = await page.evaluate(`return Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.sceneBuilds);`);
    await page.evaluate(`
      const hook = window.__NOTREDA_PREVIEW__;
      const project = hook.module.getProject();
      hook.module.dispatch({ type: 'batch', label: 'Kalınlık', commands: [{ type: 'pcb.board.set', board: { ...project.pcb.board, thickness: 1.0 } }] });
    `);
    await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.sceneBuilds) > ${before}`, 10000, 'scene rebuild');
    return { buildsBefore: before };
  });

  await step('3D viewer: view presets and projection switch', async () => {
    await page.click('view-top');
    await page.click('view-bottom');
    await page.click('view-iso');
    await page.click('view-projection');
    const label = await page.text('view-projection');
    await page.click('view-projection');
    expect(/Ortografik/.test(label), `projection label: ${label}`);
    return label;
  });

  await step('3D viewer: a quality change recreates the view and rebuilds the scene', async () => {
    const read = `const host = document.querySelector('[data-testid="viewer3d-host"]'); return { builds: Number(host.dataset.sceneBuilds), triangles: Number(host.dataset.triangles), canvases: host.querySelectorAll('canvas').length, quality: document.querySelector('[data-testid="viewer-quality"]').value };`;
    const before = await page.evaluate(read);
    expect(before.quality === 'medium', `initial quality: ${before.quality}`);
    // Real keyboard input on the focused select: Arrow Down selects the next option ("Yüksek").
    await page.evaluate(`document.querySelector('[data-testid="viewer-quality"]').focus();`);
    await page.key('Down');
    await page.waitFor(`document.querySelector('[data-testid="viewer-quality"]').value === 'high'`, 5000, 'quality select');
    await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.sceneBuilds) > ${before.builds}`, 15000, 'scene rebuild after the quality change');
    const high = await page.evaluate(read);
    expect(high.canvases === 1, `canvases after the change: ${high.canvases}`);
    expect(high.triangles > before.triangles, `triangles ${before.triangles} -> ${high.triangles}`);
    await page.key('Up');
    await page.waitFor(`document.querySelector('[data-testid="viewer-quality"]').value === 'medium'`, 5000, 'quality select back');
    await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.sceneBuilds) > ${high.builds}`, 15000, 'scene rebuild after switching back');
    const medium = await page.evaluate(read);
    expect(medium.canvases === 1 && medium.triangles === before.triangles, `after switching back: ${JSON.stringify(medium)}`);
    await page.evaluate(`document.activeElement && document.activeElement.blur();`);
    return { trianglesMedium: before.triangles, trianglesHigh: high.triangles };
  });

  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('ne555-oscillator');`);

  await step('3D viewer: GLB test asset is loaded, scaled to millimetres and aligned with its footprint', async () => {
    await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.modelsLoaded) >= 1`, 20000, 'GLB model');
    const result = await page.evaluate(`
      const hook = window.__NOTREDA_PREVIEW__;
      const host = document.querySelector('[data-testid="viewer3d-host"]');
      const view = host.notredaView;
      const project = hook.module.getProject();
      const timer = project.components.find((component) => component.definitionId === 'ne555');
      const instance = project.pcb.footprints.find((footprint) => footprint.componentId === timer.id);
      let body = null;
      let marker = null;
      view.scene.updateMatrixWorld(true);
      view.scene.traverse((object) => {
        if (object.name === 'NOTREDA_TEST_ASSET_dip8_body') body = object;
        if (object.name === 'NOTREDA_TEST_ASSET_dip8_pin1_marker') marker = object;
      });
      if (!body || !marker) {
        return { found: false };
      }
      const worldBox = (object) => {
        object.geometry.computeBoundingBox();
        const box = object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
        return { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
      };
      return {
        found: true,
        models: Number(host.dataset.modelsLoaded),
        body: worldBox(body),
        marker: worldBox(marker),
        footprint: { id: instance.footprintId, x: instance.x, y: instance.y, rotation: instance.rotation, side: instance.side },
        definitionBody: hook.module.footprints.get(instance.footprintId).body,
        thickness: project.pcb.board.thickness,
        pad1: hook.padPosition(timer.reference, 'GND'),
      };
    `);
    expect(result.found, 'the nodes of the test asset are not in the scene');
    const { body, marker, footprint, definitionBody, thickness, pad1 } = result;
    const extent = [body.max[0] - body.min[0], body.max[2] - body.min[2]].sort((a, b) => a - b);
    const wanted = [definitionBody.width, definitionBody.length].sort((a, b) => a - b);
    expect(Math.abs(extent[0] - wanted[0]) < 0.01 && Math.abs(extent[1] - wanted[1]) < 0.01, `model is ${extent.join(' x ')} mm instead of ${wanted.join(' x ')} mm`);
    expect(Math.abs(body.min[1] - (thickness + (definitionBody.standoff || 0))) < 0.01, `model sits at y = ${body.min[1]}`);
    expect(Math.abs(body.max[1] - (thickness + definitionBody.height)) < 0.01, `model top is at y = ${body.max[1]}`);
    const centre = { x: (body.min[0] + body.max[0]) / 2, y: (body.min[2] + body.max[2]) / 2 };
    const offset = Math.hypot(centre.x - footprint.x, centre.y - footprint.y);
    expect(offset < 0.01, `model centre is ${offset.toFixed(3)} mm away from the footprint origin`);
    const markerCentre = { x: (marker.min[0] + marker.max[0]) / 2, y: (marker.min[2] + marker.max[2]) / 2 };
    const toPad1 = Math.hypot(markerCentre.x - pad1.x, markerCentre.y - pad1.y);
    expect(toPad1 < 2, `pin-1 marker is ${toPad1.toFixed(2)} mm away from pad 1`);
    return {
      modelsLoaded: result.models,
      footprint: footprint.id,
      rotation: footprint.rotation,
      modelSizeMm: extent.map((value) => Number(value.toFixed(3))),
      centreOffsetMm: Number(offset.toFixed(4)),
      markerToPad1Mm: Number(toPad1.toFixed(3)),
    };
  });

  await page.workspace('check');

  await step('design check: ERC and DRC results with navigation', async () => {
    await page.waitFor(`document.querySelector('[data-testid="check-drc-summary"]')`, 30000, 'DRC summary');
    const summary = await page.text('check-drc-summary');
    const erc = await page.text('check-erc');
    expect(/bağlantısız hatlar: 0/.test(summary), `summary: ${summary}`);
    expect(/0 hata/.test(erc), `ERC: ${erc.slice(0, 80)}`);
    return { summary, erc: erc.slice(0, 60) };
  });

  await page.workspace('manufacturing');

  await step('manufacturing: export produces the file package', async () => {
    await page.click('export-run');
    await page.waitFor(`document.querySelector('[data-testid="export-files"]')`, 30000, 'export files');
    const files = await page.evaluate(`return [...document.querySelectorAll('[data-testid="export-files"] .nl-list__primary')].map((entry) => entry.textContent);`);
    const unrouted = await page.text('export-unrouted');
    expect(files.some((name) => /\.GTL$/.test(name)) && files.some((name) => /\.DRL$/.test(name)) && files.some((name) => /BOM\.csv$/.test(name)), `files: ${files.join(', ')}`);
    expect(unrouted === '0', `unrouted in report: ${unrouted}`);
    const blockers = await page.text('export-blockers');
    return { files, blockers };
  });

  await step('language can be switched to English and back', async () => {
    await page.click('language-toggle');
    const english = await page.evaluate(`return document.querySelector('[data-testid="tab-schematic"]').textContent.trim();`);
    await page.click('language-toggle');
    const turkish = await page.evaluate(`return document.querySelector('[data-testid="tab-schematic"]').textContent.trim();`);
    expect(english === 'Schematic Design' && turkish === 'Şematik Tasarım', `${english} / ${turkish}`);
    return { english, turkish };
  });

  await step('project is autosaved and restored after a reload', async () => {
    const before = await page.evaluate(`
      window.__e2eReloadMarker = 'set before the reload';
      const hook = window.__NOTREDA_PREVIEW__;
      hook.module.dispatch({ type: 'batch', label: 'Ad', commands: [{ type: 'project.rename', name: 'E2E Kayıt Testi' }] });
      const project = hook.module.getProject();
      return { components: project.components.length, tracks: project.pcb.tracks.length, nets: project.nets.length };
    `);
    await sleep(1300);
    await page.load('');
    const after = await page.evaluate(`
      const project = window.__NOTREDA_PREVIEW__.module.getProject();
      return {
        marker: window.__e2eReloadMarker === undefined ? null : window.__e2eReloadMarker,
        name: project.name,
        components: project.components.length,
        tracks: project.pcb.tracks.length,
        nets: project.nets.length,
      };
    `);
    expect(after.marker === null, 'the page was not reloaded, so the test would prove nothing');
    expect(after.name === 'E2E Kayıt Testi', `restored name: ${after.name}`);
    expect(after.components === before.components && after.tracks === before.tracks && after.nets === before.nets, `restored content differs: ${JSON.stringify({ before, after })}`);
    return { reloaded: true, name: after.name, components: after.components, tracks: after.tracks };
  });

  await step('an invalid project document is rejected', async () => {
    const result = await page.evaluate(`
      const hook = window.__NOTREDA_PREVIEW__;
      const before = hook.module.getProject();
      const outcome = hook.module.loadProject({ schemaVersion: '1.0.0', id: 'x', name: 'bozuk', components: 'not-an-array' });
      return { ok: outcome.ok, issues: outcome.issues.length, unchanged: hook.module.getProject() === before };
    `);
    expect(result.ok === false && result.issues > 0 && result.unchanged, JSON.stringify(result));
    return result;
  });

  return results;
}

// ---------------------------------------------------------------------------
// Screenshots
// ---------------------------------------------------------------------------
async function runScreenshots(page) {
  const shots = [];
  const capture = async (name, note) => {
    await sleep(500);
    const shot = await page.screenshot(name);
    shots.push({ ...shot, note });
    console.log(`shot  ${shot.file} (${shot.width}x${shot.height}, ${shot.sampledColours} sampled colours)`);
  };
  await page.load('fresh=1&example=ne555-oscillator');
  await capture('01-schematic-ne555', 'Schematic workspace with the NE555 oscillator example');
  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('digital-logic-latch');`);
  await sleep(300);
  await page.evaluate(`document.querySelector('[data-testid="action-fit"]').click();`);
  await capture('02-schematic-logic-latch', 'Schematic workspace with the multi-unit 74HC00 latch example');
  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('ne555-oscillator');`);
  await page.workspace('pcb');
  await capture('03-pcb-ne555', 'PCB workspace: routed NE555 board');
  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('two-layer-regulator');`);
  await sleep(400);
  await page.evaluate(`document.querySelector('[data-testid="pcb-fit"]').click();`);
  await capture('04-pcb-two-layer-regulator', 'PCB workspace: two-layer regulator with a bottom ground plane');
  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('arduino-nano-board');`);
  await sleep(400);
  await page.evaluate(`document.querySelector('[data-testid="pcb-fit"]').click();`);
  await capture('05-pcb-arduino-nano-board', 'PCB workspace: Arduino Nano connection board');
  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('two-layer-regulator');`);
  await page.workspace('viewer');
  await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]')?.dataset.sceneBuilds ?? 0) >= 1`, 30000, 'scene build');
  await sleep(900);
  await capture('06-viewer3d-regulator', '3D PCB viewer: two-layer regulator (procedural placeholder bodies)');
  await page.click('view-top');
  await capture('07-viewer3d-top', '3D PCB viewer: top view');
  await page.click('view-bottom');
  await capture('08-viewer3d-bottom', '3D PCB viewer: bottom view with the ground plane');
  await page.evaluate(`return window.__NOTREDA_PREVIEW__.loadExample('ne555-oscillator');`);
  await sleep(600);
  await page.click('view-iso');
  await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.modelsLoaded) >= 1`, 15000, 'GLB test model').catch(() => undefined);
  await capture('09-viewer3d-ne555-test-glb', '3D PCB viewer: NE555 board; the DIP-8 body is the procedural GLB test asset');
  await page.workspace('check');
  await page.waitFor(`document.querySelector('[data-testid="check-drc-summary"]')`, 30000, 'DRC summary');
  await capture('10-design-check', 'Design check workspace');
  await page.workspace('manufacturing');
  await page.click('export-run');
  await page.waitFor(`document.querySelector('[data-testid="export-files"]')`, 30000, 'export files');
  await capture('11-manufacturing-export', 'Manufacturing export workspace with the export report');
  return shots;
}

// ---------------------------------------------------------------------------
// Rendering benchmark
// ---------------------------------------------------------------------------
async function runBench(page) {
  const rows = [];
  const cache = path.join(ROOT, 'benchmarks', '.cache');
  const sizes = [25, 100, 250, 500].filter((size) => fs.existsSync(path.join(cache, `bench-${size}.json`)));
  if (sizes.length === 0) {
    throw new Error('No benchmark designs found. Run "npm run bench" first.');
  }
  const frameProbe = `
    window.__frames = [];
    let last = performance.now();
    const tick = (now) => { window.__frames.push(now - last); last = now; if (window.__frames.length < 600 && !window.__stopFrames) requestAnimationFrame(tick); };
    window.__stopFrames = false;
    requestAnimationFrame(tick);
  `;
  const frameStats = `
    window.__stopFrames = true;
    const frames = window.__frames.slice(2).sort((a, b) => a - b);
    const pick = (q) => frames.length ? frames[Math.min(frames.length - 1, Math.floor(frames.length * q))] : null;
    return { samples: frames.length, medianMs: pick(0.5), p95Ms: pick(0.95), maxMs: frames.length ? frames[frames.length - 1] : null };
  `;
  const redraw = `
    const overlay = document.querySelector('.nl-stage__overlay');
    const canvas = document.querySelector('.nl-stage__canvas');
    const controller = overlay.notredaStage.controller;
    const context = canvas.getContext('2d');
    const rect = overlay.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const samples = [];
    for (let run = 0; run < 15; run += 1) {
      const started = performance.now();
      controller.renderDocument(context, rect.width, rect.height, ratio);
      samples.push(performance.now() - started);
    }
    samples.sort((a, b) => a - b);
    // The visible canvas is GPU accelerated: the loop above measures the main-thread cost of issuing the
    // drawing commands. To include rasterisation, the same redraw is repeated on a CPU-backed canvas of
    // the same size and one pixel is read back, which forces the software rasteriser to finish.
    const probe = document.createElement('canvas');
    probe.width = canvas.width;
    probe.height = canvas.height;
    const probeContext = probe.getContext('2d', { willReadFrequently: true });
    const raster = [];
    for (let run = 0; run < 9; run += 1) {
      const started = performance.now();
      controller.renderDocument(probeContext, rect.width, rect.height, ratio);
      probeContext.getImageData(0, 0, 1, 1);
      raster.push(performance.now() - started);
    }
    raster.sort((a, b) => a - b);
    return {
      medianMs: samples[7],
      minMs: samples[0],
      maxMs: samples[14],
      softwareRasterMedianMs: raster[4],
      softwareRasterMaxMs: raster[8],
      canvasPixels: Math.round(rect.width * ratio) + 'x' + Math.round(rect.height * ratio),
    };
  `;
  for (const size of sizes) {
    const json = fs.readFileSync(path.join(cache, `bench-${size}.json`), 'utf8');
    await page.load('fresh=1');
    const loadMs = await page.evaluate(`const started = performance.now(); const outcome = window.__NOTREDA_PREVIEW__.module.loadProject(${json}); if (!outcome.ok) throw new Error('load failed'); return performance.now() - started;`);
    await sleep(600);
    const row = { components: size, loadProjectMs: loadMs };

    // Schematic: whole sheet visible (worst case), then zoomed in (culling).
    await page.evaluate(`document.querySelector('[data-testid="action-fit"]').click();`);
    await sleep(300);
    row.schematicFullRedraw = await page.evaluate(redraw);
    const centre = await page.evaluate(`const rect = document.querySelector('.nl-stage__overlay').getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };`);
    await page.evaluate(frameProbe);
    for (let index = 0; index < 60; index += 1) {
      page.contents.sendInputEvent({ type: 'mouseWheel', x: Math.round(centre.x), y: Math.round(centre.y), deltaX: 0, deltaY: index < 30 ? 40 : -40, canScroll: true });
      await sleep(16);
    }
    row.schematicZoomInteraction = await page.evaluate(frameStats);
    await page.evaluate(frameProbe);
    await page.mouseDrag({ x: centre.x - 150, y: centre.y - 80 }, { x: centre.x + 150, y: centre.y + 80 }, 60, 'right');
    row.schematicPanInteraction = await page.evaluate(frameStats);

    // PCB
    await page.workspace('pcb');
    await sleep(500);
    row.pcbFullRedraw = await page.evaluate(redraw);
    const pcbCentre = await page.evaluate(`const rect = document.querySelector('.nl-stage__overlay').getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };`);
    await page.evaluate(frameProbe);
    await page.mouseDrag({ x: pcbCentre.x - 150, y: pcbCentre.y - 80 }, { x: pcbCentre.x + 150, y: pcbCentre.y + 80 }, 60, 'right');
    row.pcbPanInteraction = await page.evaluate(frameStats);

    // Worker: DRC off the UI thread, frame times of the UI thread meanwhile.
    await page.evaluate(frameProbe);
    const drcStarted = Date.now();
    await page.click('drc-run');
    await page.waitFor(`document.querySelector('[data-testid="pcb-drc-panel"]')`, 120000, 'DRC panel');
    row.drcInWorkerMs = Date.now() - drcStarted;
    row.uiFramesDuringWorkerDrc = await page.evaluate(frameStats);

    // 3D viewer
    await page.workspace('viewer');
    const available = await page.waitFor(`document.querySelector('[data-testid="viewer3d-host"] canvas') || document.querySelector('[data-testid="webgl-unavailable"]')`, 30000, '3D viewer').then(() => page.exists('webgl-unavailable')).then((missing) => !missing);
    if (available) {
      await page.waitFor(`Number(document.querySelector('[data-testid="viewer3d-host"]').dataset.sceneBuilds) >= 1`, 120000, 'scene build');
      await sleep(800);
      row.viewer3d = await page.evaluate(`const host = document.querySelector('[data-testid="viewer3d-host"]'); return { sceneBuildMs: Number(host.dataset.buildMs), triangles: Number(host.dataset.triangles) };`);
      const viewCentre = await page.evaluate(`const rect = document.querySelector('[data-testid="viewer3d-host"]').getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };`);
      await page.evaluate(frameProbe);
      await page.mouseDrag({ x: viewCentre.x - 200, y: viewCentre.y - 60 }, { x: viewCentre.x + 200, y: viewCentre.y + 60 }, 120, 'left');
      row.viewer3dOrbitInteraction = await page.evaluate(frameStats);
    } else {
      row.viewer3d = { unavailable: true };
    }
    row.jsHeapMb = await page.evaluate(`return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;`);
    row.processMemoryMb = app.getAppMetrics().map((metric) => ({ type: metric.type, workingSetMb: Math.round(metric.memory.workingSetSize / 1024) }));
    rows.push(row);
    console.log(`bench ${size}: schematic redraw ${row.schematicFullRedraw.medianMs.toFixed(1)} ms, pcb redraw ${row.pcbFullRedraw.medianMs.toFixed(1)} ms, 3D frame ${row.viewer3dOrbitInteraction ? row.viewer3dOrbitInteraction.medianMs.toFixed(1) : 'n/a'} ms`);
  }

  // Canvas versus SVG for the largest schematic: same primitive counts, same pan gesture.
  const largest = sizes[sizes.length - 1];
  await page.load('fresh=1');
  await page.evaluate(`window.__NOTREDA_PREVIEW__.module.loadProject(${fs.readFileSync(path.join(cache, `bench-${largest}.json`), 'utf8')}); return true;`);
  await sleep(500);
  await page.evaluate(`document.querySelector('[data-testid="action-fit"]').click();`);
  await sleep(300);
  const comparison = { components: largest };
  const stageCentre = await page.evaluate(`const rect = document.querySelector('.nl-stage__overlay').getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };`);
  await page.evaluate(frameProbe);
  await page.mouseDrag({ x: stageCentre.x - 150, y: stageCentre.y - 80 }, { x: stageCentre.x + 150, y: stageCentre.y + 80 }, 90, 'right');
  comparison.canvasPan = await page.evaluate(frameStats);
  comparison.svg = await page.evaluate(`
    const project = window.__NOTREDA_PREVIEW__.module.getProject();
    const library = window.__NOTREDA_PREVIEW__.module.symbols;
    const sheet = project.schematic.sheets[0];
    const ns = 'http://www.w3.org/2000/svg';
    const started = performance.now();
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + sheet.width + ' ' + sheet.height);
    svg.style.cssText = 'position:fixed;left:0;top:40px;width:100vw;height:calc(100vh - 40px);background:#131416;z-index:9999';
    const root = document.createElementNS(ns, 'g');
    svg.appendChild(root);
    let elements = 0;
    const add = (parent, name, attributes) => { const node = document.createElementNS(ns, name); for (const key in attributes) node.setAttribute(key, attributes[key]); parent.appendChild(node); elements += 1; return node; };
    for (const symbol of sheet.symbols) {
      const definition = library.getSymbol(symbol.symbolId);
      const unit = definition.units[symbol.unit];
      const group = add(root, 'g', { transform: 'translate(' + symbol.x + ' ' + symbol.y + ') rotate(' + -symbol.rotation + ')' });
      for (const graphic of unit.graphics) {
        if (graphic.type === 'line') add(group, 'line', { x1: graphic.x1, y1: graphic.y1, x2: graphic.x2, y2: graphic.y2, stroke: '#d5d8de', 'stroke-width': 0.2 });
        else if (graphic.type === 'rect') add(group, 'rect', { x: graphic.x, y: graphic.y, width: graphic.width, height: graphic.height, stroke: '#d5d8de', fill: '#202227', 'stroke-width': 0.2 });
        else if (graphic.type === 'circle') add(group, 'circle', { cx: graphic.cx, cy: graphic.cy, r: graphic.r, stroke: '#d5d8de', fill: 'none', 'stroke-width': 0.2 });
        else if (graphic.type === 'polyline') add(group, 'polyline', { points: graphic.points.join(' '), stroke: '#d5d8de', fill: 'none', 'stroke-width': 0.2 });
        else add(group, 'path', { d: 'M0 0', stroke: '#d5d8de' });
      }
      for (const pin of unit.pins) {
        add(group, 'line', { x1: pin.x, y1: pin.y, x2: pin.x * 0.6, y2: pin.y * 0.6, stroke: '#aeb2bb', 'stroke-width': 0.2 });
        const label = add(group, 'text', { x: pin.x, y: pin.y, 'font-size': 1.4, fill: '#9a9ea8' });
        label.textContent = pin.number;
      }
      const reference = add(group, 'text', { x: 0, y: -6, 'font-size': 2, fill: '#eceef2' });
      reference.textContent = 'R';
      const value = add(group, 'text', { x: 0, y: 8, 'font-size': 2, fill: '#9fb7d1' });
      value.textContent = '10k';
    }
    for (const wire of sheet.wires) {
      add(root, 'polyline', { points: wire.points.map((point) => point.x + ',' + point.y).join(' ') || '0,0', stroke: '#58b89a', fill: 'none', 'stroke-width': 0.25 });
    }
    for (const port of sheet.powerPorts) {
      add(root, 'path', { d: 'M' + port.x + ' ' + port.y + ' l0 3 m-2 0 l4 0', stroke: '#d98a6a', fill: 'none', 'stroke-width': 0.25 });
    }
    document.body.appendChild(svg);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const buildAndFirstPaintMs = performance.now() - started;
    const frames = [];
    let last = performance.now();
    for (let index = 0; index < 90; index += 1) {
      root.setAttribute('transform', 'translate(' + index * 0.6 + ' ' + index * 0.3 + ')');
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const now = performance.now();
      frames.push(now - last);
      last = now;
    }
    svg.remove();
    frames.splice(0, 2);
    frames.sort((a, b) => a - b);
    return { elements, buildAndFirstPaintMs, panMedianMs: frames[Math.floor(frames.length / 2)], panP95Ms: frames[Math.floor(frames.length * 0.95)] };
  `);
  return { rows, canvasVersusSvg: comparison };
}

app.whenReady().then(async () => {
  let exitCode = 0;
  try {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) {
      throw new Error('dist-preview is missing. Run "npm run build:preview" first.');
    }
    handleScheme(protocol, DIST);
    const window = new BrowserWindow({
      show: false,
      x: -4000,
      y: -4000,
      width: WIDTH,
      height: HEIGHT,
      useContentSize: true,
      skipTaskbar: true,
      backgroundColor: '#131416',
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    window.showInactive();
    const page = new Page(window);
    const consoleErrors = [];
    window.webContents.on('console-message', (event) => {
      const level = event.level ?? '';
      const message = event.message ?? '';
      if (level === 'error' || level === 3) {
        consoleErrors.push(String(message).slice(0, 300));
      }
    });
    const environment = {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      os: `${os.platform()} ${os.release()} ${os.arch()}`,
      cpu: os.cpus()[0] ? os.cpus()[0].model.trim() : 'unknown',
      logicalCores: os.cpus().length,
      totalMemoryGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      window: `${WIDTH}x${HEIGHT} content area, shown outside the visible desktop, occlusion throttling disabled`,
    };
    let payload;
    if (MODE === 'screenshots') {
      payload = { screenshots: await runScreenshots(page) };
    } else if (MODE === 'bench') {
      payload = await runBench(page);
    } else {
      const results = await runScenarios(page);
      payload = { passed: results.filter((entry) => entry.ok).length, failed: results.filter((entry) => !entry.ok).length, results };
      if (payload.failed > 0) {
        exitCode = 1;
      }
    }
    // Graphics are described at the END of the run, when the GPU process is certainly up:
    // which adapter is active, and what WebGL and the 2D canvas of this very page ran on.
    const gpu = await app.getGPUInfo('complete').catch(() => null);
    const gpuFeatures = app.getGPUFeatureStatus();
    environment.gpu =
      gpu && gpu.gpuDevice
        ? gpu.gpuDevice.map((device) => ({ name: device.deviceString ?? null, vendorId: device.vendorId, deviceId: device.deviceId, active: device.active }))
        : null;
    environment.gpuFeatures = { canvas2d: gpuFeatures['2d_canvas'], compositing: gpuFeatures.gpu_compositing, rasterization: gpuFeatures.rasterization, webgl: gpuFeatures.webgl };
    environment.webglRenderer = await page
      .evaluate(`
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return null;
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        return renderer;
      `)
      .catch(() => null);
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, `${JSON.stringify({ mode: MODE, measuredAt: new Date().toISOString(), environment, consoleErrors, ...payload }, null, 2)}\n`, 'utf8');
    console.log(`written: ${path.relative(ROOT, OUT)}`);
    if (consoleErrors.length > 0) {
      console.log(`console errors: ${consoleErrors.length}`);
      for (const message of consoleErrors.slice(0, 5)) {
        console.log(`  ${message}`);
      }
    }
  } catch (error) {
    console.error(error);
    exitCode = 1;
  }
  app.exit(exitCode);
});
