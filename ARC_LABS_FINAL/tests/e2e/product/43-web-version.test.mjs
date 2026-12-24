/**
 * End-to-end: the browser version (`npm run build:web`) on a plain web server, under a path as GitHub Pages has it,
 * in a Chromium window that has nothing of the desktop application. An Arduino circuit runs, a circuit of the library
 * and one from a link open, files are saved, and unsaved work is there again after the page was closed.
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { _electron as electron } from 'playwright-core';
import { appRoot, appVersion, assert, byId, closeApp, createUserDataDir, removeDir, root } from '../harness.mjs';

const site = path.join(appRoot, 'dist-web');
const folder = createUserDataDir();
const downloads = path.join(folder, 'downloads');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const missing = [];
const consoleErrors = [];
let server;
let app;
let page;
let address;

const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
const open = async (hash = '') => {
  app = await electron.launch({ env: { ...environment, NOTREDA_E2E_ADDRESS: address + hash, NOTREDA_E2E_PROFILE: path.join(folder, 'profile'), NOTREDA_E2E_DOWNLOADS: downloads }, args: [path.join(root, 'tests/e2e/fixtures/browser.cjs')], timeout: 60_000 });
  page = await app.firstWindow();
  page.setDefaultTimeout(20_000);
  page.on('console', (message) => message.type() === 'error' && consoleErrors.push(message.text()));
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
};
const discardIfAsked = async (ready) => {
  const discard = page.locator(byId('unsaved-discard'));
  await Promise.race([discard.waitFor().then(() => discard.click()), page.waitForSelector(ready)]).catch(() => undefined);
  await page.waitForSelector(ready);
};
const project = (name) => `${byId('status-project')}:has-text("${name}")`;

before(async () => {
  assert.ok(existsSync(path.join(site, 'index.html')), 'run "npm run build:web" first');
  mkdirSync(downloads);
  server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const file = path.join(site, decodeURIComponent(pathname).replace(/^\/arc-labs\//, '') || 'index.html');
    try {
      if (!pathname.startsWith('/arc-labs/')) throw new Error('outside');
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(await readFile(file));
    } catch {
      missing.push(pathname);
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${server.address().port}/arc-labs/`;
  await open();
});

after(async () => {
  if (app) await closeApp(app);
  server?.closeAllConnections();
  server?.close();
  removeDir(folder);
});

test('an Arduino circuit runs in the browser', async () => {
  await page.waitForSelector(byId('welcome-screen'), { timeout: 60_000 });
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  // What a browser cannot do is not offered.
  assert.equal(await page.locator(byId('welcome-tool-collab')).count(), 0);
  await page.click(byId('welcome-sample-park-sensoru'));
  await page.waitForSelector(`${byId('viewport')}[data-engine="ready"]`, { timeout: 60_000 });
  await page.click(byId('tour-skip'));
  await page.click(byId('view-mode-full'));
  await page.click(byId('toolbar-sim-start'));
  await page.click(byId('tab-simulation'));
  await page.click(byId('sim-tab-serial'));
  await page.waitForFunction(() => /Uzaklik: \d+/.test(document.querySelector('[data-testid="sim-serial-output"]')?.textContent ?? ''), undefined, { timeout: 60_000 });
  await page.click(byId('toolbar-sim-stop'));
});

test('a project is saved as a file, and its link opens it again', async () => {
  // Without the file dialogs of the browser, which a test cannot answer, a file is downloaded.
  await page.evaluate(() => {
    delete window.showSaveFilePicker;
    window.showSaveFilePicker = undefined;
    document.execCommand = (command) => {
      if (command === 'copy') window.copied = document.activeElement.value;
      return command === 'copy';
    };
  });
  await page.keyboard.press('Control+s');
  await page.waitForSelector(`${byId('status-save')}:not(:has-text("Henüz"))`);
  for (let waited = 0; waited < 100 && !readdirSync(downloads).some((name) => name.endsWith('.arclabs')); waited += 1) await page.waitForTimeout(50);
  const name = readdirSync(downloads).find((entry) => entry.endsWith('.arclabs'));
  assert.equal(name, 'Park Sensörü.arclabs');
  assert.equal(JSON.parse(readFileSync(path.join(downloads, name), 'utf8')).appVersion ?? appVersion, appVersion);

  await page.click(byId('toolbar-tools'));
  assert.equal(await page.locator(byId('tool-entry-photo')).count(), 0);
  await page.click(byId('tool-entry-share'));
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="share"]')?.dataset.length) > 100);
  await page.click(byId('share-web'));
  const link = await page.evaluate(() => window.copied);
  assert.match(link, /^https:\/\/venarus\.github\.io\/arc-labs\/#devre=/);
  const hash = link.slice(link.indexOf('#'));

  // A circuit of the library first, then the one of the link in the same page.
  await page.keyboard.press('Control+l');
  await page.click(byId('circuit-akim-bolucu'));
  await page.click(byId('circuit-open'));
  await discardIfAsked(project('Akım Bölücü'));
  await page.evaluate((value) => {
    location.hash = value;
  }, hash);
  await discardIfAsked(project('Park Sensörü'));
  assert.equal(await page.evaluate(() => location.hash), '', 'a reload does not open it again');
});

test('unsaved work is offered again after the page was closed', async () => {
  // What a browser says before it closes a page.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(500);
  await closeApp(app);
  await open();
  await page.click(byId('recovery-recover'), { timeout: 60_000 });
  await page.waitForSelector(project('Park Sensörü'));
  assert.deepEqual(missing, []);
  assert.deepEqual(consoleErrors, []);
});
