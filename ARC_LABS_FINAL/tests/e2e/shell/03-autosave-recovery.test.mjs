/**
 * End-to-end: configurable autosave, recovery snapshots and recovery after
 * an unclean exit (the application process is killed on purpose).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { assert, byId, closeApp, commitField, createUserDataDir, hook, launchApp, openSample, removeDir, screenshot, stubDialogs, text } from '../harness.mjs';

const userDataDir = createUserDataDir();
const recoveryDir = path.join(userDataDir, 'recovery');
const projectFile = path.join(userDataDir, 'kurtarilan.arclabs');
// The shortest autosave interval the application accepts; the detailed view, whose project list the test works with.
fs.writeFileSync(
  path.join(userDataDir, 'settings.json'),
  JSON.stringify({ settingsVersion: 1, autosave: { enabled: true, intervalSeconds: 10, saveToProjectFile: false }, ui: { mode: 'full' }, learning: { tourSeen: true } }),
);

let app;
let page;

const recoveryFiles = () => (fs.existsSync(recoveryDir) ? fs.readdirSync(recoveryDir).filter((name) => name.endsWith('.json')) : []);

async function waitFor(condition, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.fail(message);
}

/** Simulates a crash: the whole application process tree is terminated without any chance to clean up. */
async function killProcess() {
  const child = app.process();
  const exited = new Promise((resolve) => child.once('exit', resolve));
  spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  await exited;
  // Give the operating system a moment to release the profile lock of the dead process.
  await new Promise((resolve) => setTimeout(resolve, 1500));
}

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('the autosave timer writes a recovery snapshot of unsaved work', async () => {
  ({ app, page } = await launchApp({ shellOnly: true, userDataDir, size: { width: 1366, height: 768 } }));
  assert.equal((await page.evaluate(() => window.notreda.settings.get())).value.autosave.intervalSeconds, 10);
  await openSample(page, 'led-resistor');
  await page.click(byId('outline-component-R1'));
  await commitField(page, 'prop-param-resistance', '1k');
  assert.deepEqual(recoveryFiles(), [], 'nothing is written before the interval elapses');
  await waitFor(() => recoveryFiles().length === 1, 20_000, 'a recovery snapshot appears within the autosave interval');
  const snapshot = JSON.parse(fs.readFileSync(path.join(recoveryDir, recoveryFiles()[0]), 'utf8'));
  assert.equal(snapshot.kind, 'notreda.recovery');
  assert.equal(snapshot.originalPath, null);
  assert.equal(snapshot.projectName, 'LED ve Akım Sınırlama Direnci');
  assert.equal(snapshot.document.components[1].parameters.resistance, 1000);
  await page.waitForSelector(byId('status-recovery'));
  assert.match(await text(page, 'status-recovery'), /^Kurtarma kopyası \d{2}:\d{2}$/);
  // An unchanged document is not written again.
  const modified = fs.statSync(path.join(recoveryDir, recoveryFiles()[0])).mtimeMs;
  await hook(page, () => window.__NOTREDA_TEST_HOOK__.runAutosave());
  assert.equal(fs.statSync(path.join(recoveryDir, recoveryFiles()[0])).mtimeMs, modified);
});

test('after an unclean exit the snapshot is offered and restores the work', async () => {
  await killProcess();
  ({ app, page } = await launchApp({ shellOnly: true, userDataDir, size: { width: 1366, height: 768 } }));
  await page.waitForSelector(byId('dialog-recovery'));
  const dialog = await page.locator(byId('dialog-recovery')).innerText();
  assert.match(dialog, /Otomatik kurtarma/);
  assert.match(dialog, /LED ve Akım Sınırlama Direnci/);
  assert.match(dialog, /Hiç kaydedilmemiş proje/);
  await screenshot(page, '13-otomatik-kurtarma');
  await page.click(byId('recovery-recover'));
  await page.waitForSelector(byId('workspace'));
  await page.click(byId('outline-component-R1'));
  assert.equal(await page.inputValue(byId('prop-param-resistance')), '1 kΩ');
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'unsaved', 'recovered work is still unsaved');
  assert.equal(recoveryFiles().length, 1, 'the snapshot stays until the work is saved');
});

test('saving removes the snapshot', async () => {
  await stubDialogs(app, { save: projectFile });
  await page.keyboard.press('Control+s');
  await page.waitForSelector(`${byId('status-save')}[data-state="saved"]`);
  assert.equal(JSON.parse(fs.readFileSync(projectFile, 'utf8')).components[1].parameters.resistance, 1000);
  assert.deepEqual(recoveryFiles(), []);
});

test('autosave can keep the saved project file up to date when enabled', async () => {
  const result = await page.evaluate(() => window.notreda.settings.update({ autosave: { saveToProjectFile: true } }));
  assert.equal(result.value.autosave.saveToProjectFile, true);
  await hook(page, () => window.__NOTREDA_TEST_HOOK__.stores.settings.setState({
    settings: { ...window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings, autosave: { enabled: true, intervalSeconds: 10, saveToProjectFile: true } },
  }));
  await commitField(page, 'prop-param-resistance', '2k2');
  assert.equal(await page.getAttribute(byId('status-save'), 'data-state'), 'unsaved');
  await hook(page, () => window.__NOTREDA_TEST_HOOK__.runAutosave());
  await page.waitForSelector(`${byId('status-save')}[data-state="saved"]`);
  assert.equal(JSON.parse(fs.readFileSync(projectFile, 'utf8')).components[1].parameters.resistance, 2200);
  assert.ok(fs.existsSync(`${projectFile}.bak`), 'the previous version is kept as a backup');
  assert.deepEqual(recoveryFiles(), []);
  await page.evaluate(() => window.notreda.settings.update({ autosave: { saveToProjectFile: false } }));
});

test('a discarded snapshot is deleted and not offered again', async () => {
  await hook(page, () => window.__NOTREDA_TEST_HOOK__.stores.settings.setState({
    settings: { ...window.__NOTREDA_TEST_HOOK__.stores.settings.getState().settings, autosave: { enabled: true, intervalSeconds: 10, saveToProjectFile: false } },
  }));
  await commitField(page, 'prop-param-resistance', '10k');
  await hook(page, () => window.__NOTREDA_TEST_HOOK__.runAutosave());
  await waitFor(() => recoveryFiles().length === 1, 5_000, 'snapshot written on demand');
  const snapshot = JSON.parse(fs.readFileSync(path.join(recoveryDir, recoveryFiles()[0]), 'utf8'));
  assert.equal(snapshot.originalPath, projectFile, 'the snapshot remembers which file it belongs to');
  await killProcess();

  ({ app, page } = await launchApp({ shellOnly: true, userDataDir, size: { width: 1366, height: 768 } }));
  await page.waitForSelector(byId('dialog-recovery'));
  assert.ok((await page.locator(byId('dialog-recovery')).innerText()).includes(projectFile));
  await page.click(byId('recovery-discard'));
  await page.waitForSelector(byId('dialog-recovery'), { state: 'detached' });
  assert.deepEqual(recoveryFiles(), []);
  assert.equal(JSON.parse(fs.readFileSync(projectFile, 'utf8')).components[1].parameters.resistance, 2200, 'the saved file was never touched by the snapshot');
  await closeApp(app);

  ({ app, page } = await launchApp({ shellOnly: true, userDataDir, size: { width: 1366, height: 768 } }));
  await page.waitForTimeout(600);
  assert.equal(await page.locator(byId('dialog-recovery')).count(), 0);
});
