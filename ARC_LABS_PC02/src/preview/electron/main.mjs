// @ts-check
/**
 * Electron entry point of the standalone engineering preview.
 *
 *   npm run build:preview && npm start        production build, fully offline
 *   npm run dev  (in another terminal)  then  npx electron src/preview/electron/main.mjs --dev
 */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { APP_ORIGIN, createAppWindow, prepareApp, registerAppScheme } from './appShell.mjs';

const DEV_SERVER = 'http://127.0.0.1:5173';
const useDevServer = process.argv.includes('--dev');
const MAX_PROJECT_BYTES = 64 * 1024 * 1024;

registerAppScheme();

/** Only the preview's own page may use the file dialogs. */
function isTrustedSender(event) {
  const url = event.senderFrame?.url ?? '';
  return url.startsWith(`${APP_ORIGIN}/`) || (useDevServer && url.startsWith(`${DEV_SERVER}/`));
}

ipcMain.handle('notreda-preview:save-project', async (event, json, suggestedName) => {
  if (!isTrustedSender(event) || typeof json !== 'string' || json.length > MAX_PROJECT_BYTES) {
    return { saved: false };
  }
  const window = BrowserWindow.fromWebContents(event.sender);
  const options = {
    title: 'Projeyi Kaydet',
    defaultPath: typeof suggestedName === 'string' ? basename(suggestedName) : 'notreda-proje.notreda.json',
    filters: [{ name: 'NOTREDA Labs projesi', extensions: ['json'] }],
  };
  const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) {
    return { saved: false };
  }
  await writeFile(result.filePath, json, 'utf8');
  return { saved: true, name: basename(result.filePath) };
});

ipcMain.handle('notreda-preview:open-project', async (event) => {
  if (!isTrustedSender(event)) {
    return { opened: false };
  }
  const window = BrowserWindow.fromWebContents(event.sender);
  /** @type {import('electron').OpenDialogOptions} */
  const options = {
    title: 'Proje Aç',
    properties: ['openFile'],
    filters: [{ name: 'NOTREDA Labs projesi', extensions: ['json'] }],
  };
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  const filePath = result.filePaths[0];
  if (result.canceled || !filePath) {
    return { opened: false };
  }
  const info = await stat(filePath);
  if (!info.isFile() || info.size > MAX_PROJECT_BYTES) {
    return { opened: false };
  }
  return { opened: true, name: basename(filePath), text: await readFile(filePath, 'utf8') };
});

app.on('window-all-closed', () => app.quit());

prepareApp({ allowDevServer: useDevServer ? DEV_SERVER : null })
  .then(() => {
    createAppWindow(useDevServer ? { url: `${DEV_SERVER}/index.html` } : {});
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createAppWindow(useDevServer ? { url: `${DEV_SERVER}/index.html` } : {});
      }
    });
  })
  .catch((error) => {
    dialog.showErrorBox('NOTREDA Labs', error instanceof Error ? error.message : String(error));
    app.exit(1);
  });
