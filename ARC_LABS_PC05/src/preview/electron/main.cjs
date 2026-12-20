/**
 * Electron shell of the standalone development application.
 *
 *   npm run build:preview && npm run electron
 *   npm run electron -- --dev-url=http://localhost:5173   (with "npm run dev" running)
 *
 * Security defaults: context isolation, sandboxed renderer, no Node.js in the
 * page, no remote content, no navigation, no new windows, no permissions.
 * The only privileged operations are "save file" and "save files into a
 * folder", both behind a native dialog and both with validated file names.
 */
'use strict';

const { app, BrowserWindow, dialog, ipcMain, protocol, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { isSafeFileName, resolveInside } = require('./paths.cjs');
const { APP_URL, handleScheme, registerScheme } = require('./protocol.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const DIST = path.join(ROOT, 'dist-preview');
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_FILES = 64;

function devUrl() {
  const argument = process.argv.find((entry) => entry.startsWith('--dev-url='));
  if (!argument) {
    return null;
  }
  try {
    const url = new URL(argument.slice('--dev-url='.length));
    // Only a local Vite dev server is accepted.
    return ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function toBuffer(request) {
  if (typeof request.text === 'string') {
    return Buffer.from(request.text, 'utf8');
  }
  if (request.bytes instanceof Uint8Array) {
    return Buffer.from(request.bytes);
  }
  return null;
}

registerScheme(protocol);

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#131416',
    title: 'NOTREDA Labs · Şematik ve PCB Modülü',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  const allowed = devUrl();
  const allowedOrigin = allowed ? new URL(allowed).origin : new URL(APP_URL).origin;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    let origin = '';
    try {
      origin = new URL(url).origin;
    } catch {
      origin = '';
    }
    if (origin !== allowedOrigin) {
      event.preventDefault();
    }
  });
  void window.loadURL(allowed ?? APP_URL);
  return window;
}

app.whenReady().then(() => {
  if (!devUrl() && !fs.existsSync(path.join(DIST, 'index.html'))) {
    dialog.showErrorBox('NOTREDA Labs', 'dist-preview bulunamadı. Önce "npm run build:preview" komutunu çalıştırın.');
    app.quit();
    return;
  }
  handleScheme(protocol, DIST);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  ipcMain.handle('notreda:save-file', async (event, request) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || !request || !isSafeFileName(request.name)) {
      return { saved: false, error: 'Geçersiz dosya adı.' };
    }
    const data = toBuffer(request);
    if (!data || data.length > MAX_FILE_BYTES) {
      return { saved: false, error: 'Dosya içeriği geçersiz veya çok büyük.' };
    }
    const choice = await dialog.showSaveDialog(window, { defaultPath: request.name });
    if (choice.canceled || !choice.filePath) {
      return { saved: false };
    }
    await fs.promises.writeFile(choice.filePath, data);
    return { saved: true };
  });

  ipcMain.handle('notreda:save-files', async (event, files) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window || !Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) {
      return { saved: 0, error: 'Geçersiz dosya listesi.' };
    }
    const choice = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
    const directory = choice.canceled ? undefined : choice.filePaths[0];
    if (!directory) {
      return { saved: 0 };
    }
    let saved = 0;
    for (const file of files) {
      const target = file ? resolveInside(directory, file.name) : null;
      const data = file ? toBuffer(file) : null;
      if (!target || !data || data.length > MAX_FILE_BYTES) {
        return { saved, error: `Geçersiz dosya atlandı: ${String(file && file.name)}` };
      }
      await fs.promises.writeFile(target, data);
      saved += 1;
    }
    return { saved };
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
