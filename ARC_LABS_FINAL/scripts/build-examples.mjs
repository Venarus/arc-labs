#!/usr/bin/env node
/**
 * Builds the example projects of `examples/` with the application itself.
 *
 * Every example is made the way a user makes it: the application is started (test build,
 * off-screen), the components are taken from the library panel and put down with the mouse,
 * wires are drawn with the wire tool, values are typed into the properties panel, and the
 * project is saved through the save dialog. Nothing is written into the files by hand, so an
 * example cannot contain anything the application would not produce itself.
 *
 *   node scripts/build-examples.mjs            all examples
 *   node scripts/build-examples.mjs led-buton  one example
 *
 * The examples are copied to the samples of the application by `npm run assets:sync`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  byId,
  closeApp,
  commitField,
  createProject,
  createUserDataDir,
  drawWire,
  launchApp,
  middle,
  pinPage,
  placeFromLibrary,
  removeDir,
  settleCamera,
  stubDialogs,
  waitForModules,
} from '../tests/e2e/harness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const examplesDir = path.join(root, 'examples');
const selected = process.argv.slice(2);

/** Selects a component in the project outline and types a parameter value. */
async function setParameter(page, reference, parameterId, value) {
  await page.click(byId('left-tab-project'));
  await page.click(byId(`outline-component-${reference}`));
  await commitField(page, `prop-param-${parameterId}`, value);
  await page.click(byId('left-tab-library'));
}

/** A new project with a half-size breadboard in the middle of the bench, seen from above. */
async function bench(page, name, description, { zoomOut = 2 } = {}) {
  await createProject(page, name);
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`);
  await page.evaluate((text) => window.__NOTREDA_TEST_HOOK__.session.dispatch({ type: 'project/set-description', description: text }), description);
  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);
  for (let step = 0; step < zoomOut; step += 1) await page.click(byId('view-zoom-out'));
  await settleCamera(page);
}

/** A point beside the breadboard, given in millimetres relative to hole a1 (x to the right, y towards the user). */
async function beside(page, dx, dy) {
  const origin = await pinPage(page, 'BB1.a1');
  const next = await pinPage(page, 'BB1.a2');
  const millimetre = (next.x - origin.x) / 2.54;
  return { x: origin.x + dx * millimetre, y: origin.y + dy * millimetre };
}

const between = async (page, first, second) => middle(await pinPage(page, `BB1.${first}`), await pinPage(page, `BB1.${second}`));

const EXAMPLES = [
  {
    id: 'led-buton',
    name: { tr: 'Buton ile LED', en: 'LED with Push Button' },
    description: {
      tr: '9 V pil, buton, 330 Ω direnç ve kırmızı LED breadboard üzerinde. Şematiği ve yönlendirilmiş PCB’si hazırdır.',
      en: '9 V battery, push button, 330 Ω resistor and red LED on a breadboard. Comes with its schematic and a routed PCB.',
    },
    async build(page) {
      await bench(page, 'Buton ile LED', '9 V pil, buton, 330 Ω direnç ve kırmızı LED. Simülasyonda butona basın: LED yaklaşık 21 mA ile yanar.');
      // The placement tool turns the button by a quarter turn itself, so that it straddles the centre channel.
      await placeFromLibrary(page, 'button-tactile-6mm', await between(page, 'e2', 'f4'));
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'led-5mm', await between(page, 'b8', 'b9'));
      await placeFromLibrary(page, 'battery-9v', await beside(page, -35, -10));
      await drawWire(page, 'BT1.pos', 'BB1.a2');
      await drawWire(page, 'BT1.neg', 'BB1.e9');
      await setParameter(page, 'R1', 'resistance', '330');

      // The board, with the steps the PCB workspace offers one after the other: the recommended
      // footprint for the battery (it is wired to the board through a screw terminal), transfer,
      // automatic placement, automatic routing. Nothing is dragged.
      const eda = byId('eda-pcb');
      await page.click(byId('tab-pcb'));
      await page.waitForSelector(`${eda} .nl-workspace`, { timeout: 30_000 });
      await page.click(`${eda} ${byId('eda-transfer-decisions')} ${byId('eda-decisions-apply')}`);
      await page.waitForFunction(
        () => window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1').extensions?.['@notreda/pcb-schematic']?.footprintId === 'screw_terminal_1x02_p5.08',
      );
      await page.click(`${eda} ${byId('eda-transfer')} ${byId('eda-transfer-apply')}`);
      await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.footprints.length === 4);
      await page.click(`${eda} ${byId('eda-place')} ${byId('eda-place-apply')}`);
      await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__.offBoard().length === 0, undefined, { timeout: 15_000 });
      await page.click(`${eda} ${byId('autoroute-start')}`);
      await page.waitForFunction(() => new Set(window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.traces.map((trace) => trace.netId)).size === 4, undefined, { timeout: 60_000 });
      await page.waitForFunction(() => /Bağlantısız Hatlar: 0/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="unrouted-count"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
      await page.click(byId('tab-design3d'));
    },
  },
  {
    id: 'gerilim-bolucu',
    name: { tr: 'Gerilim Bölücü', en: 'Voltage Divider' },
    description: {
      tr: '9 V pil ve iki direnç (10 kΩ, 4,7 kΩ): orta uçta yaklaşık 2,88 V. Multimetre ile ölçmek için uygundur.',
      en: '9 V battery and two resistors (10 kΩ, 4.7 kΩ): about 2.88 V at the tap. Suited for the multimeter.',
    },
    async build(page) {
      await bench(page, 'Gerilim Bölücü', '9 V pil, 10 kΩ ve 4,7 kΩ. R2 üzerindeki gerilim 9 V · 4,7 / (10 + 4,7) ≈ 2,88 V olmalıdır.');
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'b8', 'b12'));
      await placeFromLibrary(page, 'battery-9v', await beside(page, -35, -10));
      await drawWire(page, 'BT1.pos', 'BB1.a4');
      await drawWire(page, 'BT1.neg', 'BB1.e12');
      await setParameter(page, 'R1', 'resistance', '10k');
      await setParameter(page, 'R2', 'resistance', '4.7k');
    },
  },
  {
    id: 'rc-sarj',
    name: { tr: 'RC Şarj Devresi', en: 'RC Charging Circuit' },
    description: {
      tr: '10 kΩ direnç üzerinden dolan 100 µF kondansatör (τ = 1 s). Geçici durum analizi ve osiloskop için hazırlanmıştır.',
      en: 'A 100 µF capacitor charged through 10 kΩ (τ = 1 s). Prepared for the transient analysis and the oscilloscope.',
    },
    async build(page) {
      await bench(page, 'RC Şarj Devresi', '10 kΩ ve 100 µF: zaman sabiti 1 s. Geçici durum analizi boş kondansatörle başlar; C1 üzerindeki gerilim 9 V · (1 − e^(−t/τ)) eğrisini izler.');
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'capacitor-electrolytic-radial', await between(page, 'b8', 'b9'));
      await placeFromLibrary(page, 'battery-9v', await beside(page, -35, -10));
      await drawWire(page, 'BT1.pos', 'BB1.a4');
      await drawWire(page, 'BT1.neg', 'BB1.e9');
      await setParameter(page, 'R1', 'resistance', '10k');
      // Five time constants from the discharged state, the capacitor on channel 1 of the oscilloscope.
      await page.click(byId('tab-simulation'));
      await page.waitForSelector(byId('sim-workbench'));
      await page.selectOption(byId('sim-analysis-type'), 'transient');
      await commitField(page, 'sim-transient-stop', '5');
      await commitField(page, 'sim-transient-step', '0.01');
      await page.selectOption(byId('sim-transient-start'), 'zero-state');
      await page.click(byId('sim-tab-oscilloscope'));
      const enabled = page.locator(byId('sim-scope-ch1-enabled'));
      if ((await enabled.getAttribute('aria-checked')) !== 'true') await enabled.click();
      await page.selectOption(byId('sim-scope-ch1-component'), { label: 'C1' });
      await page.selectOption(byId('sim-scope-ch1-pin'), 'pos');
      await page.click(byId('tab-design3d'));
    },
  },
  {
    id: 'arduino-blink',
    name: { tr: 'Arduino ile Yanıp Sönen LED', en: 'Blinking LED with Arduino' },
    description: {
      tr: 'Arduino Uno R3, D13 pininde 220 Ω direnç ve LED. Kart, saniyede bir yanıp sönen örnek programı çalıştırır.',
      en: 'Arduino Uno R3 with a 220 Ω resistor and an LED on pin D13. The board runs the example program that blinks once per second.',
    },
    async build(page) {
      await bench(page, 'Arduino ile Yanıp Sönen LED', 'Arduino Uno R3 (ATmega328P, 16 MHz) D13 pinini yarım saniyede bir tersler. Etkileşimli simülasyonu başlatın: LED saniyede bir yanıp söner.', { zoomOut: 3 });
      await placeFromLibrary(page, 'resistor-axial', await between(page, 'd4', 'd8'));
      await placeFromLibrary(page, 'led-5mm', await between(page, 'b8', 'b9'));
      await placeFromLibrary(page, 'board-arduino-uno-r3', await beside(page, -60, -10));
      await page.click(byId('view-zoom-fit'));
      await settleCamera(page);
      await drawWire(page, 'A1.d13', 'BB1.a4');
      await drawWire(page, 'A1.gnd', 'BB1.e9');
      await setParameter(page, 'R1', 'resistance', '220');
      await page.click(byId('tab-simulation'));
      await page.waitForSelector(byId('sim-workbench'));
      await page.click(byId('sim-tab-mcu'));
      await page.selectOption(byId('sim-mcu-example-A1'), 'blink-1hz');
      await page.waitForFunction(() => document.querySelector('[data-testid="sim-mcu"] [data-board="A1"]')?.getAttribute('data-firmware') === 'blink-1hz.hex');
      await page.selectOption(byId('sim-analysis-type'), 'interactive');
      await page.click(byId('tab-design3d'));
    },
  },
];

const chosen = EXAMPLES.filter((example) => selected.length === 0 || selected.includes(example.id));
if (chosen.length === 0) {
  console.error(`No example matches ${JSON.stringify(selected)}. Known: ${EXAMPLES.map((example) => example.id).join(', ')}`);
  process.exit(1);
}
fs.mkdirSync(examplesDir, { recursive: true });

const built = [];
for (const example of chosen) {
  const userDataDir = createUserDataDir();
  const { app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } });
  try {
    await example.build(page);
    await page.click(byId('view-isometric'));
    await settleCamera(page);
    await page.click(byId('view-zoom-fit'));
    await settleCamera(page);
    const file = path.join(examplesDir, `${example.id}.arclabs`);
    await stubDialogs(app, { save: file });
    await page.keyboard.press('Control+Shift+s');
    await page.waitForFunction(() => document.querySelector('[data-testid="status-save"]')?.getAttribute('data-state') === 'saved', undefined, { timeout: 30_000 });
    // Saving over the example of an earlier build leaves the application's backup copy behind; the folder holds examples only.
    fs.rmSync(`${file}.bak`, { force: true });
    await page.screenshot({ path: path.join(root, 'docs', 'screenshots', `ornek-${example.id}.png`) });
    const errors = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.stores.diagnostics.getState().entries.filter((entry) => entry.severity === 'error').map((entry) => entry.text));
    if (errors.length > 0 || consoleErrors.length > 0) throw new Error(`${example.id}: ${[...errors, ...consoleErrors].join(' | ')}`);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    built.push({ id: example.id, file: `${example.id}.arclabs`, name: example.name, description: example.description, componentCount: saved.components.length });
    console.log(`built ${example.id}: ${saved.components.length} components, ${saved.wires.length} connections, ${saved.nets.length} nets`);
  } finally {
    await closeApp(app);
    removeDir(userDataDir);
  }
}

// The index lists every example that exists, in the order of this file.
const indexFile = path.join(examplesDir, 'index.json');
const previous = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')).samples : [];
const entries = EXAMPLES.map((example) => built.find((entry) => entry.id === example.id) ?? previous.find((entry) => entry.id === example.id)).filter(Boolean);
fs.writeFileSync(indexFile, `${JSON.stringify({ version: 1, samples: entries }, null, 2)}\n`, 'utf8');
console.log(`examples/index.json: ${entries.length} example(s)`);
