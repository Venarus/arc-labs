/**
 * End-to-end: a circuit that is no example goes from an empty bench to production files.
 *
 * A student builds a transistor switch from nothing - 9 V battery, push button, 10 kΩ base
 * resistor, 2N3904, 330 Ω and a red LED on a half-size breadboard - by dragging parts out of the
 * library and drawing jumper wires. The circuit is then taken to a board with the automatic steps
 * the PCB workspace offers, one click each:
 *
 *   recommended footprint for the battery (it is wired to the board through a screw terminal)
 *   -> transfer -> automatic placement -> automatic routing -> design rule check -> export.
 *
 * Nothing is dragged on the board and no example project is involved. The result must be a board
 * without a single finding, production files that are not blocked, and a project file that
 * brings all of it back after the application was closed.
 */
import { existsSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  assert,
  byId,
  chooseMenu,
  closeApp,
  commitField,
  createProject,
  createUserDataDir,
  drawWire,
  launchApp,
  middle,
  partNetsOf,
  pinPage,
  placeFromLibrary,
  removeDir,
  screenshot,
  settleCamera,
  stubDialogs,
  waitForModules,
} from '../harness.mjs';

const eda = byId('eda-pcb');
let userDataDir;
let app;
let page;
let consoleErrors;
let projectFile;

const core = () => page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
const footprintCount = (count) => page.waitForFunction((expected) => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.footprints.length === expected, count, { timeout: 15_000 });
const notice = (id) => page.locator(`${eda} ${byId(id)}`);

async function setValue(reference, parameter, value) {
  await page.click(byId('left-tab-project'));
  await page.click(byId(`outline-component-${reference}`));
  await commitField(page, `prop-param-${parameter}`, value);
  await page.click(byId('left-tab-library'));
}

before(async () => {
  userDataDir = createUserDataDir();
  projectFile = path.join(userDataDir, 'transistor-anahtar.arclabs');
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 } }));
});

after(async () => {
  await closeApp(app);
  removeDir(userDataDir);
});

test('a transistor switch is built on an empty bench from library parts and jumper wires', async () => {
  await createProject(page, 'Transistörlü LED Anahtarı');
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('view-top'));
  await settleCamera(page);
  const viewport = await page.locator(byId('viewport')).boundingBox();
  await placeFromLibrary(page, 'breadboard-half-400', { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 });
  await page.click(byId('view-zoom-fit'));
  await settleCamera(page);

  await placeFromLibrary(page, 'button-tactile-6mm', middle(await pinPage(page, 'BB1.e19'), await pinPage(page, 'BB1.f21')));
  await placeFromLibrary(page, 'resistor-axial', middle(await pinPage(page, 'BB1.d4'), await pinPage(page, 'BB1.d8')));
  await placeFromLibrary(page, 'led-5mm', middle(await pinPage(page, 'BB1.b8'), await pinPage(page, 'BB1.b9')));
  await placeFromLibrary(page, 'transistor-npn-2n3904', await pinPage(page, 'BB1.e13'));
  await placeFromLibrary(page, 'resistor-axial', middle(await pinPage(page, 'BB1.c13'), await pinPage(page, 'BB1.c17')));
  const corner = await pinPage(page, 'BB1.a1');
  await placeFromLibrary(page, 'battery-9v', { x: corner.x - 150, y: corner.y - 20 });
  await setValue('R1', 'resistance', '330');
  await setValue('R2', 'resistance', '10k');

  for (const [from, to] of [
    ['BT1.pos', 'BB1.bp1'],
    ['BT1.neg', 'BB1.bn1'],
    ['BB1.bp3', 'BB1.a4'],
    ['BB1.bn9', 'BB1.a12'],
    ['BB1.e9', 'BB1.a14'],
    ['BB1.a17', 'BB1.a19'],
    ['BB1.bp16', 'BB1.a21'],
  ]) {
    await drawWire(page, from, to);
  }
  // Battery + -> button and 330 Ω -> LED -> collector; button -> 10 kΩ -> base; emitter -> battery -.
  assert.deepEqual(await partNetsOf(page), [
    ['BT1.neg', 'Q1.e'],
    ['BT1.pos', 'R1.1', 'SW1.p3', 'SW1.p4'],
    ['D1.anode', 'R1.2'],
    ['D1.cathode', 'Q1.c'],
    ['Q1.b', 'R2.1'],
    ['R2.2', 'SW1.p1', 'SW1.p2'],
  ]);
});

test('the schematic of the circuit is drawn on its own: six symbols, every net wired', async () => {
  await page.click(byId('tab-schematic'));
  await page.waitForSelector(`${byId('eda-schematic')} .nl-workspace`, { timeout: 30_000 });
  await page.waitForFunction(() => (window.__NOTREDA_EDA_PROBE__.project()?.schematic.sheets[0]?.symbols.length ?? 0) === 6, undefined, { timeout: 15_000 });
  const sheet = await page.evaluate(() => {
    const drawn = window.__NOTREDA_EDA_PROBE__.project().schematic.sheets[0];
    return { symbols: drawn.symbols.length, wires: drawn.wires.length, junctions: drawn.junctions.length };
  });
  assert.equal(sheet.symbols, 6, 'battery, button, two resistors, LED and transistor; the breadboard is no symbol');
  assert.ok(sheet.wires >= 6, `the six nets are drawn as wires (${sheet.wires})`);
  assert.deepEqual(await page.evaluate(() => window.__NOTREDA_EDA_PROBE__.notes().map((note) => note.code)), [], 'no pin is left out of the drawing');
  await screenshot(page, 'urun-37-sifirdan-sematik');
});

test('one click each: recommended footprint, transfer, automatic placement', async () => {
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(`${eda} .nl-workspace`, { timeout: 30_000 });
  assert.equal((await core()).pcb.footprints.length, 0, 'nothing is put on the board on its own');
  assert.match(await notice('eda-transfer').innerText(), /Devredeki 5 bileşen karta aktarılmayı bekliyor: SW1, R1, D1, Q1, R2/);

  // A battery is not soldered to a board. The application proposes what its wires end in.
  const decision = notice('eda-transfer-decisions');
  assert.match(await decision.innerText(), /BT1 → Klemens 2'li \(5,08 mm\)/);
  await decision.locator(byId('eda-decisions-apply')).click();
  await page.waitForFunction(() => {
    const battery = window.__NOTREDA_TEST_HOOK__.session.getDocument().components.find((component) => component.reference === 'BT1');
    return battery.extensions?.['@notreda/pcb-schematic']?.footprintId === 'screw_terminal_1x02_p5.08';
  });
  assert.equal(await decision.count(), 0, 'no decision is left');
  assert.match(await notice('eda-transfer').innerText(), /Devredeki 6 bileşen/);

  await notice('eda-transfer').locator(byId('eda-transfer-apply')).click();
  await footprintCount(6);
  // The footprints wait below the outline, and the application says so.
  assert.equal((await page.evaluate(() => window.__NOTREDA_EDA_PROBE__.offBoard())).length, 6);
  assert.match(await notice('eda-place').innerText(), /6 ayak izi kartın dışında bekliyor/);

  await notice('eda-place').locator(byId('eda-place-apply')).click();
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__.offBoard().length === 0, undefined, { timeout: 15_000 });
  assert.equal(await notice('eda-place').count(), 0, 'nothing waits next to the board any more');
  const document = await core();
  const xs = document.pcb.board.outline.map((point) => point.x);
  const ys = document.pcb.board.outline.map((point) => point.y);
  for (const footprint of document.pcb.footprints) {
    assert.ok(footprint.position.x > Math.min(...xs) && footprint.position.x < Math.max(...xs), `x of ${footprint.id}`);
    assert.ok(footprint.position.y > Math.min(...ys) && footprint.position.y < Math.max(...ys), `y of ${footprint.id}`);
  }
  // Six small parts fit on the 50 × 40 mm board a new project starts with: it keeps its size.
  assert.deepEqual([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)], [50, 40]);
  await page.click(`${eda} ${byId('pcb-fit')}`);
  await screenshot(page, 'urun-38-otomatik-yerlesim');

  // The placement is one step of the history: undone, the footprints wait below the board again.
  await page.click(`${eda} ${byId('pcb-undo')}`);
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__.offBoard().length === 6);
  assert.equal(await notice('eda-fit').count(), 0, 'no board size is offered while footprints wait');
  await page.click(`${eda} ${byId('pcb-redo')}`);
  await page.waitForFunction(() => window.__NOTREDA_EDA_PROBE__.offBoard().length === 0);
});

test('the board is set to the size its parts need: offered after the placement, one click, one undo step', async () => {
  // Six small parts do not need 50 x 40 mm. The application works out what they need and offers it.
  const offer = notice('eda-fit');
  const said = /Kart 50 × 40 mm; üzerindeki parçalar için (\d+) × (\d+) mm yeterli/.exec(await offer.innerText());
  assert.ok(said, 'the offer names the present and the fitted size');
  const [fitWidth, fitHeight] = [Number(said[1]), Number(said[2])];
  assert.ok(fitWidth * fitHeight < 0.8 * 50 * 40, `${fitWidth} × ${fitHeight} mm is a good deal smaller`);
  const sizeOf = (document) => {
    const xs = document.pcb.board.outline.map((point) => point.x);
    const ys = document.pcb.board.outline.map((point) => point.y);
    return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  };
  const before = await core();

  await offer.locator(byId('eda-fit-apply')).click();
  await page.waitForFunction(() => {
    const outline = window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.board.outline;
    return Math.max(...outline.map((point) => point.x)) - Math.min(...outline.map((point) => point.x)) < 50;
  });
  const fitted = await core();
  assert.deepEqual(sizeOf(fitted), [fitWidth, fitHeight], 'the board has the size that was offered');
  assert.equal(await notice('eda-fit').count(), 0, 'the offer is gone');
  assert.match(await notice('eda-place-note').innerText(), new RegExp(`Kart ${fitWidth} × ${fitHeight} mm olarak ayarlandı`));
  // Nothing was moved, and every part is still on the board.
  assert.deepEqual(
    fitted.pcb.footprints.map((footprint) => [footprint.id, footprint.position.x, footprint.position.y, footprint.rotation]),
    before.pcb.footprints.map((footprint) => [footprint.id, footprint.position.x, footprint.position.y, footprint.rotation]),
  );
  assert.equal((await page.evaluate(() => window.__NOTREDA_EDA_PROBE__.offBoard())).length, 0);
  // The size is the one the properties panel shows, where it can also be typed.
  assert.equal(Number(await page.locator(`${eda} ${byId('board-width')}`).inputValue()), fitWidth);
  assert.equal(Number(await page.locator(`${eda} ${byId('board-height')}`).inputValue()), fitHeight);
  await page.click(`${eda} ${byId('pcb-fit')}`);
  await screenshot(page, 'urun-53-kart-sigdir');

  // One step back gives the 50 x 40 mm board again; the toolbar button does the same fit.
  await page.click(`${eda} ${byId('pcb-undo')}`);
  await page.waitForFunction(() => Math.max(...window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.board.outline.map((point) => point.x)) === 50);
  await page.click(`${eda} ${byId('board-fit')}`);
  await page.waitForFunction((width) => Math.max(...window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.board.outline.map((point) => point.x)) - Math.min(...window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.board.outline.map((point) => point.x)) === width, fitWidth);
  assert.match(await page.locator(`${eda} ${byId('pcb-status')}`).innerText(), new RegExp(`Kart ${fitWidth} × ${fitHeight} mm olarak ayarlandı \\(önce 50 × 40 mm\\)`));
});

test('the board routes completely, passes the design rule check and its production files are not blocked', async () => {
  await page.click(`${eda} ${byId('autoroute-start')}`);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getDocument().pcb.traces.length > 0, undefined, { timeout: 60_000 });
  await page.waitForFunction(() => /Bağlantısız Hatlar: 0/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="unrouted-count"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  const routed = await core();
  assert.equal(new Set(routed.pcb.traces.map((trace) => trace.netId)).size, 6, 'all six nets have copper');

  await page.click(`${eda} ${byId('drc-run')}`);
  await page.waitForFunction(() => /0 hata · 0 uyarı/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="pcb-drc-panel"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  await screenshot(page, 'urun-39-sifirdan-kart');

  await page.click(`${eda} ${byId('eda-tab-manufacturing')}`);
  await page.click(`${eda} ${byId('export-run')}`);
  const report = page.locator(`${eda} ${byId('export-report')}`);
  await report.waitFor({ timeout: 60_000 });
  const text = await report.innerText();
  // Every footprint of this board is a verified land pattern: nothing blocks the files.
  assert.ok(!/Engellendi/.test(text), text.slice(0, 200));
  assert.match(text, /İncelenmedi/);
  assert.match(text, /6 yerleştirilmiş/);
  assert.match(text, /Bağlantısız Hatlar\s+0/);
  const zipFile = path.join(userDataDir, 'transistor-uretim.zip');
  await stubDialogs(app, { save: zipFile });
  await page.click(`${eda} ${byId('export-zip')}`);
  for (let attempt = 0; attempt < 100 && !existsSync(zipFile); attempt += 1) await page.waitForTimeout(100);
  assert.ok(existsSync(zipFile) && statSync(zipFile).size > 4000, 'the production package was written');
  rmSync(zipFile, { force: true });
  await page.click(`${eda} ${byId('eda-tab-editor')}`);
});

test('the project file brings the circuit and its board back after the application was closed', async () => {
  await stubDialogs(app, { save: projectFile });
  await chooseMenu(page, 'file', 'save-as');
  await page.waitForFunction(() => document.querySelector('[data-testid="status-save"]')?.getAttribute('data-state') === 'saved', undefined, { timeout: 30_000 });
  const saved = await core();
  assert.deepEqual(consoleErrors, []);
  await closeApp(app);

  // The application is started with the project file: it goes to the workspace, and the welcome
  // screen is on show only for as long as the file takes to load - too short to wait for.
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 900 }, args: [projectFile], screen: 'workspace' }));
  await page.waitForSelector(byId('workspace'), { timeout: 60_000 });
  await waitForModules(page);
  const reopened = await core();
  assert.equal(reopened.name, 'Transistörlü LED Anahtarı');
  assert.deepEqual(await partNetsOf(page), [
    ['BT1.neg', 'Q1.e'],
    ['BT1.pos', 'R1.1', 'SW1.p3', 'SW1.p4'],
    ['D1.anode', 'R1.2'],
    ['D1.cathode', 'Q1.c'],
    ['Q1.b', 'R2.1'],
    ['R2.2', 'SW1.p1', 'SW1.p2'],
  ]);
  assert.deepEqual(reopened.pcb.footprints, saved.pcb.footprints);
  assert.deepEqual(reopened.pcb.traces, saved.pcb.traces);
  assert.deepEqual(reopened.pcb.board, saved.pcb.board);

  // The board that comes back is the finished one: nothing to transfer, nothing waiting, nothing unrouted.
  await page.click(byId('tab-pcb'));
  await page.waitForSelector(`${eda} .nl-workspace`, { timeout: 30_000 });
  await page.waitForFunction(() => /Bağlantısız Hatlar: 0/.test(document.querySelector('[data-testid="eda-pcb"]').shadowRoot.querySelector('[data-testid="unrouted-count"]')?.textContent ?? ''), undefined, { timeout: 30_000 });
  assert.equal(await notice('eda-transfer').count(), 0);
  assert.equal(await notice('eda-place').count(), 0);
  assert.equal(await notice('eda-transfer-decisions').count(), 0);
  assert.deepEqual(consoleErrors, []);
});
