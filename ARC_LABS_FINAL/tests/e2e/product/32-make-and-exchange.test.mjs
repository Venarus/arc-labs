/**
 * End-to-end: from the screen to real parts, and circuits of other programs.
 *
 *  - the assembly guide leads through a circuit step by step and is saved as a PDF;
 *  - the shopping list counts the parts, keeps the prices the user typed and is saved as a table;
 *  - the enclosure is made for the board and saved as STL; the design goes to KiCad as an archive;
 *  - a SPICE netlist is opened as a circuit on the bench and runs;
 *  - the tolerance test, the battery life and the fault exercise work on the circuit that is open.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, createUserDataDir, launchApp, openSample, removeDir, stubDialogs, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const file = (name) => path.join(userDataDir, name);

const benchReady = async () => {
  await waitForModules(page);
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
};
const tool = async (id, card = true) => {
  await page.click(byId('toolbar-tools'));
  await page.click(byId(`tool-entry-${id}`));
  if (card) await page.waitForSelector(byId(`card-${id}`));
};
const attribute = (id, name) => page.locator(byId(id)).getAttribute(name);
const waitForFile = async (name) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const content = readFileSync(file(name));
      if (content.length > 0) return content;
    } catch {
      // The file is written when the save has finished.
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`${name} was not written`);
};

before(async () => {
  ({ app, page, consoleErrors } = await launchApp({ userDataDir, size: { width: 1440, height: 860 }, view: 'simple' }));
  await openSample(page, 'led-buton');
  await benchReady();
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('The assembly guide goes through every step and is saved as a PDF', { timeout: 120_000 }, async () => {
  await tool('guide');
  const steps = Number(await attribute('guide', 'data-steps'));
  assert.ok(steps >= 6, `${steps} steps`);
  for (let step = 1; step < steps; step += 1) await page.click(byId('guide-next'));
  assert.equal(Number(await attribute('guide', 'data-step')), steps);
  assert.ok(await page.locator(byId('guide-next')).isDisabled());
  await stubDialogs(app, { save: file('kilavuz.pdf') });
  await page.click(byId('guide-pdf'));
  await page.waitForSelector(byId('guide-message'), { timeout: 60_000 });
  const pdf = await waitForFile('kilavuz.pdf');
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  await page.click(byId('card-guide-close'));
});

test('The shopping list adds up the prices of the user and is saved as a table', { timeout: 60_000 }, async () => {
  await tool('shopping');
  assert.equal(await attribute('shopping', 'data-rows'), '5');
  const prices = page.locator(`${byId('shopping')} input`);
  await prices.nth(0).fill('85,50');
  await prices.nth(0).press('Enter');
  await prices.nth(1).fill('2');
  await prices.nth(1).press('Enter');
  await page.waitForFunction((id) => document.querySelector(id)?.getAttribute('data-total') === '87.5', byId('shopping'));
  assert.match(await page.locator(byId('shopping-total')).innerText(), /87,50/);
  await stubDialogs(app, { save: file('liste.csv') });
  await page.click(byId('shopping-csv'));
  const table = (await waitForFile('liste.csv')).toString('utf8');
  assert.match(table, /85,50/);
  assert.equal(table.trim().split('\r\n').length, 7, 'a head, five parts and the total');
  await page.click(byId('card-shopping-close'));
  await tool('shopping');
  assert.equal(await attribute('shopping', 'data-total'), '87.5', 'the prices are kept');
  await page.click(byId('card-shopping-close'));
});

test('The enclosure fits the board and is saved as STL', { timeout: 60_000 }, async () => {
  await tool('enclosure');
  await page.waitForSelector(byId('enclosure-save-base'));
  await stubDialogs(app, { save: file('govde.stl') });
  await page.click(byId('enclosure-save-base'));
  const stl = await waitForFile('govde.stl');
  const triangles = stl.readUInt32LE(80);
  assert.ok(triangles > 100, `${triangles} triangles`);
  assert.equal(stl.length, 84 + triangles * 50, 'a complete binary STL');
  await page.click(byId('card-enclosure-close'));
});

test('The design is exported as a KiCad project', { timeout: 60_000 }, async () => {
  await stubDialogs(app, { save: file('kart.zip') });
  await tool('kicad', false);
  const archive = await waitForFile('kart.zip');
  assert.equal(archive.subarray(0, 2).toString('latin1'), 'PK');
  const names = archive.toString('latin1');
  for (const extension of ['.kicad_pro', '.kicad_sch', '.kicad_pcb', '.kicad_sym']) assert.ok(names.includes(extension), extension);
});

test('Tolerance, battery life and fault finding work on the open circuit', { timeout: 180_000 }, async () => {
  await tool('battery');
  await page.waitForSelector(`${byId('battery-life')}[data-state="ready"]`, { timeout: 60_000 });
  // The button is not pressed: the battery lasts for months or longer.
  assert.equal(await attribute('battery-life', 'data-battery'), 'BT1');
  await page.click(byId('card-battery-close'));
  await tool('faults');
  await page.click(byId('fault-start'));
  await page.waitForSelector(`${byId('fault-game')}[data-active="true"]`, { timeout: 60_000 });
  await page.click(byId('fault-reveal'));
  await page.waitForSelector(byId('fault-over'));
  await page.click(byId('fault-end'));
  await page.click(byId('card-faults-close'));
  await tool('tolerance');
  await page.click(`${byId('tolerance-start')}:enabled`);
  await page.waitForSelector(byId('tolerance-result'), { timeout: 120_000 });
  assert.ok(Number(await attribute('tolerance', 'data-runs')) >= 10);
  await page.click(byId('card-tolerance-close'));
});

test('A SPICE netlist opens as a circuit on the bench and runs', { timeout: 120_000 }, async () => {
  writeFileSync(file('bolucu.cir'), ['Voltage divider', 'V1 in 0 DC 9', 'R1 in out 10k', 'R2 out 0 4.7k', '.end', ''].join('\n'));
  await stubDialogs(app, { open: file('bolucu.cir') });
  await chooseMenu(page, 'file', 'import');
  const discard = page.locator(byId('unsaved-discard'));
  await Promise.race([
    discard.waitFor({ timeout: 10_000 }).then(() => discard.click()),
    page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getState().document?.components.some((part) => part.reference === 'R2'), undefined, { timeout: 10_000 }),
  ]).catch(() => undefined);
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getState().document?.components.some((part) => part.reference === 'R2'));
  const references = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getState().document.components.map((part) => part.reference));
  assert.ok(references.includes('R1') && references.includes('R2'), references.join());
  await page.click(byId('toolbar-sim-start'));
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.stores.simulation.getState().status === 'running', undefined, { timeout: 30_000 });
  assert.deepEqual(consoleErrors, []);
});
