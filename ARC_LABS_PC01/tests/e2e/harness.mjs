/**
 * Shared helpers for the end-to-end tests. They drive the real Electron
 * application through playwright-core. Test windows are created off-screen
 * and never take focus, so a test run does not disturb the developer.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const screenshotDir = path.join(root, 'docs', 'screenshots');
mkdirSync(screenshotDir, { recursive: true });

export function createUserDataDir() {
  return mkdtempSync(path.join(os.tmpdir(), 'notreda-e2e-'));
}

export function removeDir(directory) {
  try {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* Temporary folders are cleaned up by the operating system eventually. */
  }
}

/**
 * Launches the application.
 * @param {{ userDataDir: string, build?: 'dist' | 'dist-e2e', size?: { width: number, height: number }, env?: Record<string, string>, args?: string[], screen?: 'welcome' | 'workspace' }} options
 */
export async function launchApp({ userDataDir, build = 'dist-e2e', size, env = {}, args = [], screen = 'welcome' }) {
  const environment = { ...process.env, NOTREDA_USER_DATA_DIR: userDataDir, NOTREDA_E2E_OFFSCREEN: '1', ...env };
  delete environment.ELECTRON_RUN_AS_NODE;
  delete environment.NOTREDA_DEV_SERVER_URL;
  const app = await electron.launch({
    args: [path.join(root, build, 'main', 'main.cjs'), ...args],
    cwd: root,
    env: environment,
    timeout: 60_000,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10_000);
    const consoleErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
    await page.waitForSelector(`[data-testid="${screen === 'welcome' ? 'welcome-screen' : 'workspace'}"]`, { timeout: 30_000 });
    if (size) await setWindowSize(app, page, size.width, size.height);
    return { app, page, consoleErrors };
  } catch (error) {
    // Never leave an application process behind when the launch itself fails.
    await closeApp(app);
    throw error;
  }
}

/**
 * Resizes the window until the page (viewport) has exactly the requested size.
 * The outer window size is adjusted iteratively because the relation between
 * window bounds and content size depends on the title bar style.
 */
export async function setWindowSize(app, page, width, height) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const inner = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
    if (inner[0] === width && inner[1] === height) return;
    await app.evaluate(({ BrowserWindow }, delta) => {
      const target = BrowserWindow.getAllWindows()[0];
      const [currentWidth, currentHeight] = target.getSize();
      target.setSize(currentWidth + delta.width, currentHeight + delta.height);
    }, { width: width - inner[0], height: height - inner[1] });
    await page
      .waitForFunction(([previousWidth, previousHeight]) => window.innerWidth !== previousWidth || window.innerHeight !== previousHeight, inner, { timeout: 2000 })
      .catch(() => undefined);
  }
  const final = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
  if (final[0] !== width || final[1] !== height) throw new Error(`The window cannot be resized to ${width}x${height} on this display (reached ${final.join('x')})`);
}

export async function screenshot(page, name) {
  const file = path.join(screenshotDir, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

/** Replaces the native open/save dialogs of the main process with fixed answers. */
export async function stubDialogs(app, { open, save } = {}) {
  await app.evaluate(({ dialog }, answers) => {
    if (answers.open !== undefined) {
      dialog.showOpenDialog = async () => (answers.open === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [answers.open] });
    }
    if (answers.save !== undefined) {
      dialog.showSaveDialog = async () => (answers.save === null ? { canceled: true, filePath: undefined } : { canceled: false, filePath: answers.save });
    }
  }, { open, save });
}

/**
 * Starts a second copy of the application the way the operating system does when a
 * project file is double-clicked while the application is already running.
 * Resolves with the exit code of that second process.
 */
export function startSecondInstance({ userDataDir, build = 'dist-e2e', args = [] }) {
  const require = createRequire(import.meta.url);
  const environment = { ...process.env, NOTREDA_USER_DATA_DIR: userDataDir, NOTREDA_E2E_OFFSCREEN: '1' };
  delete environment.ELECTRON_RUN_AS_NODE;
  delete environment.NOTREDA_DEV_SERVER_URL;
  return new Promise((resolve, reject) => {
    const child = spawn(require('electron'), [path.join(root, build, 'main', 'main.cjs'), ...args], { cwd: root, env: environment, stdio: 'ignore' });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
}

export const byId = (id) => `[data-testid="${id}"]`;

export async function text(page, id) {
  return (await page.locator(byId(id)).first().innerText()).trim();
}

/** Ends the application immediately (unsaved-changes prompts are irrelevant when a test is over). */
export async function closeApp(app) {
  await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
  await app.close().catch(() => undefined);
}

/** Opens a menu of the application menu bar and activates one entry. */
export async function chooseMenu(page, menuId, itemId) {
  await page.click(byId(`menu-${menuId}`));
  await page.click(byId(`menuitem-${itemId}`));
}

export async function createProject(page, name) {
  await page.click(byId('welcome-new'));
  await page.fill(byId('dialog-project-name'), name);
  await page.click(byId('dialog-submit'));
  await page.waitForSelector(byId('workspace'));
}

export async function openSample(page, sampleId = 'led-resistor') {
  await page.click(byId(`welcome-sample-${sampleId}`));
  await page.waitForSelector(byId('workspace'));
}

/** Edits a commit-on-enter field the way a user does: click, select all, type, Enter. */
export async function commitField(page, testId, value) {
  await page.click(byId(testId));
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
}

/** Reads a value from the renderer through the test hook (dist-e2e builds only). */
export function hook(page, callback, argument) {
  return page.evaluate(callback, argument);
}

export { assert };
