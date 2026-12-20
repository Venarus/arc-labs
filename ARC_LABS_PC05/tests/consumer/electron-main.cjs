/**
 * Runs the built consumer application (dist-consumer) in Electron and prints
 * the result object of tests/consumer/main.tsx as one JSON line.
 * Started by scripts/consumer-smoke.mjs.
 */
'use strict';

const { app, BrowserWindow, protocol } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { APP_URL, handleScheme, registerScheme } = require('../../src/preview/electron/protocol.cjs');

const DIST = path.resolve(__dirname, '..', '..', 'dist-consumer');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'notreda-consumer-')));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
registerScheme(protocol);

app.whenReady().then(async () => {
  // Same privileged scheme and Content-Security-Policy as the preview shell.
  // Every served file is recorded in order, to see WHEN a chunk is fetched.
  const requests = [];
  handleScheme(protocol, DIST, (file) => requests.push(path.basename(file)));
  const window = new BrowserWindow({
    width: 1280,
    height: 900,
    x: -4000,
    y: -4000,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.showInactive();
  const consoleErrors = [];
  window.webContents.on('console-message', (event) => {
    if (event.level === 'error') {
      consoleErrors.push(event.message);
    }
  });
  let outcome;
  try {
    await window.loadURL(APP_URL);
    const result = await Promise.race([
      window.webContents.executeJavaScript('window.__CONSUMER_RESULT__'),
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error('timed out after 60 s')), 60000)),
    ]);
    outcome = { ok: true, result, consoleErrors, requests };
  } catch (error) {
    outcome = { ok: false, error: String(error && error.message ? error.message : error), consoleErrors, requests };
  }
  process.stdout.write(`CONSUMER_RESULT ${JSON.stringify(outcome)}\n`);
  app.exit(outcome.ok ? 0 : 1);
});
