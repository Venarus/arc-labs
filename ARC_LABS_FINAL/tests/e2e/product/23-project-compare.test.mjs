/**
 * End-to-end: comparing versions of a project from the File menu.
 *
 * The example "led-buton" (330 Ω resistor) is opened and the resistor is changed to 1 kΩ in the
 * properties panel. "Compare with saved version" lists that change and says the circuit is a
 * different one; the report is saved through the save dialog. The project is saved under a new
 * name, the resistor changed again, and "Compare with project file" reads the saved file without
 * opening it: the open project stays as it is.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { assert, byId, chooseMenu, closeApp, commitField, createUserDataDir, launchApp, openSample, removeDir, screenshot, stubDialogs, waitForModules } from '../harness.mjs';

let app;
let page;
let consoleErrors;
const userDataDir = createUserDataDir();
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-compare-'));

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

const setResistor = async (value) => {
  await page.click(byId('left-tab-project'));
  await page.click(byId('outline-component-R1'));
  await commitField(page, 'prop-param-resistance', value);
};

const dialogLines = () =>
  page.locator(`${byId('dialog-compare')} li`).evaluateAll((items) =>
    items.map((item) => [item.closest('section')?.dataset.section, item.dataset.tone, item.textContent?.replace(/^[+−~]/, '').trim()]),
  );

test('the open project is compared with its saved version', async () => {
  await setResistor('1k');
  await chooseMenu(page, 'file', 'compare-saved');
  await page.waitForSelector(byId('dialog-compare'));
  const verdict = page.locator(byId('compare-verdict'));
  assert.equal(await verdict.getAttribute('data-identical'), 'false');
  assert.equal(await verdict.getAttribute('data-same-circuit'), 'false');
  assert.equal(await verdict.innerText(), 'Elektriksel devre farklı.');
  assert.equal(await page.locator(byId('compare-versions')).innerText(), 'Kaydedilen sürüm → Açık proje');
  const lines = await dialogLines();
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.equal(lines[0][0], 'components');
  assert.equal(lines[0][1], 'changed');
  assert.match(lines[0][2], /^R1: .+: 470 Ω → 1 kΩ$/);
  await screenshot(page, 'urun-31-proje-karsilastirma');

  const reportFile = path.join(workDir, 'rapor.txt');
  await stubDialogs(app, { save: reportFile });
  await page.click(byId('compare-save'));
  await page.waitForSelector(byId('compare-message'));
  const report = fs.readFileSync(reportFile, 'utf8');
  assert.match(report, /^Proje Karşılaştırması\nKaydedilen sürüm → Açık proje\n\nElektriksel devre farklı\.\n\nBileşenler\n {2}~ R1: .+: 470 Ω → 1 kΩ\n$/);
  await page.click(byId('compare-close'));
  await page.waitForSelector(byId('dialog-compare'), { state: 'detached' });
});

test('the open project is compared with a project file, which is read and not opened', async () => {
  const projectFile = path.join(workDir, 'led-buton-1k.arclabs');
  await stubDialogs(app, { save: projectFile });
  await chooseMenu(page, 'file', 'save-as');
  await page.waitForFunction(() => window.__NOTREDA_TEST_HOOK__.session.getState().dirty === false);
  assert.ok(fs.existsSync(projectFile));

  // After saving, the saved version is the open project.
  await chooseMenu(page, 'file', 'compare-saved');
  await page.waitForSelector(byId('dialog-compare'));
  assert.equal(await page.locator(byId('compare-verdict')).getAttribute('data-identical'), 'true');
  await page.click(byId('compare-close'));

  await setResistor('2.2k');
  const before = await page.evaluate(() => window.__NOTREDA_TEST_HOOK__.session.getDocument());
  await stubDialogs(app, { open: projectFile });
  await chooseMenu(page, 'file', 'compare-file');
  await page.waitForSelector(byId('dialog-compare'));
  assert.equal(await page.locator(byId('compare-versions')).innerText(), 'led-buton-1k.arclabs → Açık proje');
  const lines = await dialogLines();
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.match(lines[0][2], /^R1: .+: 1 kΩ → 2,2 kΩ$/);
  await page.click(byId('compare-close'));
  // Nothing was opened: the same document, still with its unsaved change.
  const afterwards = await page.evaluate(() => ({ document: window.__NOTREDA_TEST_HOOK__.session.getDocument(), dirty: window.__NOTREDA_TEST_HOOK__.session.getState().dirty }));
  assert.deepEqual(afterwards.document, before);
  assert.equal(afterwards.dirty, true);
  assert.deepEqual(consoleErrors, []);
});
