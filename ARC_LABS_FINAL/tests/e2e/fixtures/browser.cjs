/** A plain browser window for the tests of the browser version: Chromium without anything of the application in it. */
const { app, BrowserWindow, session } = require('electron');

// Not on the command line: Electron refuses arguments behind an address.
const { NOTREDA_E2E_ADDRESS: address, NOTREDA_E2E_PROFILE: profile, NOTREDA_E2E_DOWNLOADS: downloads } = process.env;
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.whenReady().then(() => {
  session.defaultSession.on('will-download', (_event, item) => item.setSavePath(`${downloads}/${item.getFilename()}`));
  const window = new BrowserWindow({ x: -4000, y: 0, width: 1400, height: 900, useContentSize: true, show: false, frame: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  // Links of the application open a window of their own; here nothing leaves the test.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.showInactive();
  void window.loadURL(address);
});
app.on('window-all-closed', () => app.quit());
