/**
 * End-to-end: Electron security configuration, offline guarantee, IPC
 * validation, the product build without test hook, and responsive layout.
 */
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { appRoot, assert, byId, closeApp, createProject, createUserDataDir, launchApp, openSample, removeDir, screenshot, setWindowSize, text, waitForModules } from '../harness.mjs';

let app;
let page;
const userDataDir = createUserDataDir();

// The standard per-user profile folder of the installed product. Tests use their own data
// folder and must not create it. It may legitimately exist when the product is installed, so
// the state from before the test run is compared (recorded by scripts/run-e2e.mjs).
const productName = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')).productName;
const standardProfileDir = process.env.APPDATA ? path.join(process.env.APPDATA, productName) : null;
const standardProfileExisted =
  process.env.NOTREDA_E2E_STANDARD_PROFILE_EXISTED !== undefined
    ? process.env.NOTREDA_E2E_STANDARD_PROFILE_EXISTED === '1'
    : standardProfileDir !== null && fs.existsSync(standardProfileDir);

before(async () => {
  ({ app, page } = await launchApp({ userDataDir, size: { width: 1366, height: 768 } }));
});

after(async () => {
  if (app) await closeApp(app);
  removeDir(userDataDir);
});

test('the renderer is sandboxed, isolated and has no Node.js access', async () => {
  const preferences = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
  assert.equal(preferences.contextIsolation, true);
  assert.equal(preferences.nodeIntegration, false);
  assert.equal(preferences.sandbox, true);
  assert.equal(preferences.webSecurity, true);
  assert.equal(preferences.webviewTag, false);
  assert.equal(preferences.allowRunningInsecureContent, false);
  const globals = await page.evaluate(() => ({
    require: typeof window.require,
    process: typeof window.process,
    module: typeof window.module,
    buffer: typeof window.Buffer,
    ipcRenderer: typeof window.ipcRenderer,
    bridge: Object.keys(window.notreda).sort(),
    origin: location.origin,
    protocol: location.protocol,
  }));
  assert.deepEqual(globals, {
    require: 'undefined',
    process: 'undefined',
    module: 'undefined',
    buffer: 'undefined',
    ipcRenderer: 'undefined',
    // "circuits" is the read-only circuit library: an index and "open by identifier" (the identifier is validated in the main process).
    // "drawing" prints the vector pages of a drawing to a PDF: the pages are checked in the main process and the file is
    // chosen in the native save dialog. "history" keeps the summaries of the simulation runs of a project in the profile,
    // by project identifier. Neither takes a path from the page (see the payload test below).
    bridge: ['app', 'assistant', 'board', 'circuits', 'collab', 'drawing', 'gallery', 'history', 'licenses', 'log', 'project', 'recent', 'recovery', 'samples', 'settings', 'window'],
    origin: 'notreda://app',
    protocol: 'notreda:',
  });
  // The bridge cannot be replaced or extended from page scripts.
  const tampered = await page.evaluate(() => {
    try {
      window.notreda.project.save = () => 'hijacked';
    } catch {
      /* frozen */
    }
    return String(window.notreda.project.save).includes('hijacked');
  });
  assert.equal(tampered, false);
  assert.equal(await app.evaluate(({ Menu }) => Menu.getApplicationMenu()), null);
});

test('a strict Content Security Policy is delivered and enforced', async () => {
  const policy = await page.evaluate(async () => (await fetch(location.href)).headers.get('content-security-policy'));
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'self' 'wasm-unsafe-eval'(;|$)/);
  assert.match(policy, /style-src 'self'(;|$)/);
  assert.match(policy, /object-src 'none'/);
  assert.ok(!policy.includes('unsafe-inline') && !policy.includes("'unsafe-eval'"));
  const violations = await page.evaluate(async () => {
    const blocked = [];
    document.addEventListener('securitypolicyviolation', (event) => blocked.push(event.violatedDirective));
    const script = document.createElement('script');
    script.textContent = 'window.__inlineScriptRan = true;';
    document.head.appendChild(script);
    // Code evaluated through the debugging protocol may use eval by design, so the
    // attempt is made from a timer callback, i.e. from ordinary page code.
    const evalWorked = await new Promise((resolve) => {
      setTimeout(() => {
        try {
          resolve(new Function('return true')());
        } catch {
          resolve(false);
        }
      }, 0);
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { blocked, inlineRan: window.__inlineScriptRan === true, evalWorked };
  });
  assert.equal(violations.inlineRan, false);
  assert.equal(violations.evalWorked, false);
  assert.ok(violations.blocked.some((directive) => directive.startsWith('script-src')));
});

test('no request can leave the computer and no window can be opened', async () => {
  const network = await page.evaluate(async () => {
    const attempt = async (url) => {
      try {
        await fetch(url, { mode: 'no-cors' });
        return 'allowed';
      } catch {
        return 'blocked';
      }
    };
    const image = await new Promise((resolve) => {
      const element = new Image();
      element.onload = () => resolve('allowed');
      element.onerror = () => resolve('blocked');
      element.src = 'https://example.com/pixel.png';
    });
    let socket = 'blocked';
    try {
      await new Promise((resolve, reject) => {
        const ws = new WebSocket('wss://example.com/socket');
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error('blocked'));
      });
      socket = 'allowed';
    } catch {
      /* blocked */
    }
    return { https: await attempt('https://example.com/'), http: await attempt('http://example.com/'), file: await attempt('file:///C:/Windows/win.ini'), image, socket };
  });
  assert.deepEqual(network, { https: 'blocked', http: 'blocked', file: 'blocked', image: 'blocked', socket: 'blocked' });

  // Second line of defence: even a request that originates in the main process is cancelled by the offline guard.
  const mainProcess = await app.evaluate(async ({ net }) => {
    try {
      await net.fetch('https://example.com/');
      return 'allowed';
    } catch (error) {
      return String(error.message ?? error);
    }
  });
  assert.match(mainProcess, /ERR_BLOCKED_BY_CLIENT/);

  const opened = await page.evaluate(() => window.open('https://example.com/') === null);
  assert.equal(opened, true, 'window.open is denied');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  const permissions = await page.evaluate(async () => {
    const results = {};
    for (const name of ['geolocation', 'notifications', 'camera', 'microphone']) results[name] = (await navigator.permissions.query({ name })).state;
    return results;
  });
  for (const [name, state] of Object.entries(permissions)) assert.notEqual(state, 'granted', `${name} permission is not granted`);
});

test('the application protocol serves only files of the application', async () => {
  const statuses = await page.evaluate(async () => {
    const status = async (url) => {
      try {
        return (await fetch(url)).status;
      } catch {
        return 'error';
      }
    };
    return {
      index: await status('notreda://app/index.html'),
      traversal: await status('notreda://app/../../package.json'),
      encoded: await status('notreda://app/%2e%2e/%2e%2e/package.json'),
      backslash: await status('notreda://app/..%5c..%5cpackage.json'),
      doubleEncoded: await status('notreda://app/assets/%252e%252e/%252e%252e/package.json'),
      moduleAssets: await status('notreda://app/module-assets/..%2f..%2fpackage.json'),
      source: await status('notreda://app/main/main.cjs'),
      missing: await status('notreda://app/assets/missing.js'),
      otherHost: await status('notreda://other/index.html'),
      post: await fetch('notreda://app/index.html', { method: 'POST', body: 'x' }).then((response) => response.status, () => 'error'),
    };
  });
  assert.equal(statuses.index, 200);
  for (const [name, status] of Object.entries(statuses)) {
    if (name !== 'index') assert.ok(status === 404 || status === 405 || status === 'error', `${name} is not served (${status})`);
  }
});

test('IPC payloads are validated and paths never come from the renderer', async () => {
  const results = await page.evaluate(async () => {
    const code = async (promise) => {
      const result = await promise;
      return result.ok ? 'ok' : result.error.code;
    };
    const document = { schemaVersion: '1.0.0' };
    return {
      pathAsHandle: await code(window.notreda.project.save({ handle: 'C:\\Windows\\win.ini', document, saveAs: false })),
      unknownHandle: await code(window.notreda.project.save({ handle: 'a'.repeat(32), document, saveAs: false })),
      silentWithoutFile: await code(window.notreda.project.save({ handle: null, document, saveAs: false, silent: true })),
      missingDocument: await code(window.notreda.project.save({ handle: null, saveAs: false })),
      recentTraversal: await code(window.notreda.project.openRecent('..\\..\\secrets.arclabs')),
      recentUnknown: await code(window.notreda.project.openRecent('0'.repeat(20))),
      pendingToken: await code(window.notreda.project.openPending('not-a-token')),
      recoveryTraversal: await code(window.notreda.recovery.read('../../settings')),
      recoveryInvalid: await code(window.notreda.recovery.write({ handle: null, document: { nonsense: true } })),
      sampleTraversal: await code(window.notreda.samples.open('../../package')),
      // A circuit of the library is asked for by its identifier, never by a path.
      circuitTraversal: await code(window.notreda.circuits.open('../projects/ohm-kanunu')),
      circuitPath: await code(window.notreda.circuits.open('projects/ohm-kanunu.json')),
      circuitNotText: await code(window.notreda.circuits.open({ id: 'ohm-kanunu' })),
      circuitTooLong: await code(window.notreda.circuits.open('a'.repeat(81))),
      circuitUnknown: await code(window.notreda.circuits.open('boyle-bir-devre-yok')),
      importExtensions: await code(window.notreda.project.importFile(['exe; rm -rf'])),
      exportExtension: await code(window.notreda.project.exportFile({ suggestedName: 'x', extension: '../bat', formatLabel: 'x', content: 'x' })),
      fullScreenType: await code(window.notreda.window.setFullScreen('yes')),
      // A drawing is refused before any dialog opens when it is not a plain vector drawing.
      drawingNoPages: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', title: 'x', pages: [] })),
      drawingNoTitle: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', pages: [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', width: 210, height: 297 }] })),
      drawingScript: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', title: 'x', pages: [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("https://example.com")</script></svg>', width: 210, height: 297 }] })),
      drawingRemoteImage: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', title: 'x', pages: [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/x.png"/></svg>', width: 210, height: 297 }] })),
      drawingLocalFile: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', title: 'x', pages: [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(file:///C:/Windows/win.ini)"/></svg>', width: 210, height: 297 }] })),
      drawingHandler: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', title: 'x', pages: [{ svg: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>', width: 210, height: 297 }] })),
      drawingNotSvg: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', title: 'x', pages: [{ svg: '<html><body>x</body></html>', width: 210, height: 297 }] })),
      drawingPaper: await code(window.notreda.drawing.exportPdf({ suggestedName: 'x', title: 'x', pages: [{ svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', width: 1e9, height: 297 }] })),
      // The history of a project is asked for by the identifier of the project, never by a path.
      historyTraversal: await code(window.notreda.history.list('..\\..\\settings')),
      historyPath: await code(window.notreda.history.list('C:\\Windows\\win.ini')),
      historyNotText: await code(window.notreda.history.list({ projectId: 'prj_x' })),
      historyClearTraversal: await code(window.notreda.history.clear('../../settings')),
      historyAppendTraversal: await code(window.notreda.history.append('../../settings', { id: 'run' })),
      historyAppendNotARun: await code(window.notreda.history.append('prj_0123456789abcdef', { id: 'run', nonsense: true })),
      settings: (await window.notreda.settings.update({ language: 'xx', autosave: { intervalSeconds: -5 }, __proto__: { polluted: true }, unknownKey: 1 })).value,
    };
  });
  assert.equal(results.pathAsHandle, 'INVALID_ARGUMENT');
  assert.equal(results.unknownHandle, 'PROJECT_HANDLE_UNKNOWN');
  assert.equal(results.silentWithoutFile, 'PROJECT_HANDLE_UNKNOWN');
  assert.equal(results.missingDocument, 'INVALID_ARGUMENT');
  assert.equal(results.recentTraversal, 'INVALID_ARGUMENT');
  assert.equal(results.recentUnknown, 'RECENT_NOT_FOUND');
  assert.equal(results.pendingToken, 'INVALID_ARGUMENT');
  assert.equal(results.recoveryTraversal, 'INVALID_ARGUMENT');
  assert.equal(results.recoveryInvalid, 'PROJECT_VERSION_MISSING');
  assert.equal(results.sampleTraversal, 'INVALID_ARGUMENT');
  assert.equal(results.circuitTraversal, 'INVALID_ARGUMENT');
  assert.equal(results.circuitPath, 'INVALID_ARGUMENT');
  assert.equal(results.circuitNotText, 'INVALID_ARGUMENT');
  assert.equal(results.circuitTooLong, 'INVALID_ARGUMENT');
  assert.equal(results.circuitUnknown, 'CIRCUIT_NOT_FOUND');
  assert.equal(results.importExtensions, 'INVALID_ARGUMENT');
  assert.equal(results.exportExtension, 'INVALID_ARGUMENT');
  assert.equal(results.fullScreenType, 'INVALID_ARGUMENT');
  for (const name of ['drawingNoPages', 'drawingNoTitle', 'drawingScript', 'drawingRemoteImage', 'drawingLocalFile', 'drawingHandler', 'drawingNotSvg', 'drawingPaper']) {
    assert.equal(results[name], 'INVALID_ARGUMENT', name);
  }
  for (const name of ['historyTraversal', 'historyPath', 'historyNotText', 'historyClearTraversal', 'historyAppendTraversal', 'historyAppendNotARun']) {
    assert.equal(results[name], 'INVALID_ARGUMENT', name);
  }
  assert.equal(results.settings.language, 'tr');
  assert.equal(results.settings.autosave.intervalSeconds, 10);
  assert.equal(results.settings.unknownKey, undefined);
  assert.equal(await app.evaluate(() => ({}).polluted), undefined);
});

test('blocked attempts are written to the local log; user data stays in the chosen folder', async () => {
  await page.evaluate(() => window.notreda.log.write({ level: 'info', scope: 'e2e', message: 'log bridge works' }));
  const logFile = path.join(userDataDir, 'logs', 'notreda.log');
  await page.waitForTimeout(300);
  const log = fs.readFileSync(logFile, 'utf8');
  assert.match(log, /\[security\] Blocked request: https:\/\/example\.com\//);
  assert.match(log, /\[security\] Blocked window: https:\/\/example\.com\//);
  assert.match(log, /\[renderer:e2e\] log bridge works/);
  assert.match(log, /\[startup\] Window ready after \d+ ms/);
  const info = (await page.evaluate(() => window.notreda.app.getInfo())).value;
  assert.equal(info.userDataPath, userDataDir);
  assert.equal(info.isPackaged, false);
  assert.equal(info.contractVersion, '1.0.0');
  assert.ok(fs.existsSync(path.join(userDataDir, 'settings.json')));
  if (standardProfileDir !== null) {
    assert.equal(fs.existsSync(standardProfileDir), standardProfileExisted, `${standardProfileDir} must not be created by a run that uses its own data folder`);
  }
});

test('the layout adapts to common desktop sizes and keeps the workspace dominant', async () => {
  await openSample(page, 'led-buton');
  const sizes = [
    ['minimum', 0, '16-yerlesim-en-kucuk-pencere'],
    [1366, 768, '17-yerlesim-1366x768'],
    [1600, 900, '18-yerlesim-1600x900'],
    [1920, 1040, '19-yerlesim-1920x1040'],
  ];
  for (const [requestedWidth, requestedHeight, name] of sizes) {
    if (requestedWidth === 'minimum') {
      // Shrink the window as far as the application allows (minimum window size 1024 x 640).
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1024, 640));
      await page.waitForFunction(() => window.innerWidth < 1100);
    } else {
      try {
        await setWindowSize(app, page, requestedWidth, requestedHeight);
      } catch {
        // The display of this computer cannot host a window of that size.
        continue;
      }
    }
    const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
    if (requestedWidth === 'minimum') assert.ok(width >= 1024 && width <= 1040 && height >= 640 && height <= 648, `minimum window is ${width}x${height}`);
    await page.waitForTimeout(150);
    const layout = await page.evaluate(() => {
      const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
      const tabs = [...document.querySelectorAll('.nl-tabs__tab')].map((tab) => tab.getBoundingClientRect());
      const groups = [...document.querySelectorAll('.nl-toolbar__group')].map((group) => group.getBoundingClientRect());
      return {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        center: rect('[data-testid="workspace-center"]'),
        rightPanel: rect('[data-testid="right-panel"]'),
        leftPanel: rect('[data-testid="left-panel"]'),
        statusbar: rect('[data-testid="statusbar"]'),
        tabsLeft: Math.min(...tabs.map((tab) => tab.left)),
        tabsRight: Math.max(...tabs.map((tab) => tab.right)),
        leftGroupRight: groups[0].right,
        rightGroupLeft: groups[1].left,
        saveLabelVisible: getComputedStyle(document.querySelector('[data-testid="toolbar-save"] .nl-button__label')).display !== 'none',
      };
    });
    assert.equal(layout.scrollWidth, width, `${name}: no horizontal overflow`);
    assert.equal(layout.scrollHeight, height, `${name}: no vertical overflow`);
    assert.ok(layout.tabsLeft >= layout.leftGroupRight && layout.tabsRight <= layout.rightGroupLeft, `${name}: workspace tabs do not collide with the toolbar groups`);
    assert.ok(Math.round(layout.statusbar.bottom) === height, `${name}: status bar sits at the bottom edge`);
    const share = layout.center.width / width;
    assert.ok(share >= 0.55, `${name}: the workspace takes ${Math.round(share * 100)}% of the width`);
    if (width < 1180) {
      assert.equal(layout.rightPanel, null, `${name}: the properties panel yields on narrow windows`);
      assert.equal(layout.saveLabelVisible, false, `${name}: toolbar labels collapse to icons`);
    } else {
      assert.ok(layout.rightPanel !== null, `${name}: the properties panel is shown`);
    }
    await screenshot(page, name);
  }
  // The window cannot be made smaller than the supported minimum.
  const minimum = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getMinimumSize());
  assert.deepEqual(minimum, [1024, 640]);
});

test('the product build starts without the test hook and behaves the same', async () => {
  const productData = createUserDataDir();
  const product = await launchApp({ userDataDir: productData, build: 'dist', size: { width: 1366, height: 768 } });
  try {
    assert.equal(await product.page.evaluate(() => typeof window.__NOTREDA_TEST_HOOK__), 'undefined');
    assert.equal((await product.page.evaluate(() => window.notreda.app.getInfo())).value.e2e, false);
    const assetsDir = path.join(appRoot, 'dist', 'renderer', 'assets');
    // Nothing of the test build reaches the product: no hook, no probe into the 3D view, no shell-only switch.
    for (const file of fs.readdirSync(assetsDir).filter((name) => name.endsWith('.js'))) {
      const code = fs.readFileSync(path.join(assetsDir, file), 'utf8');
      for (const marker of ['__NOTREDA_TEST_HOOK__', '__NOTREDA_ENGINE_PROBE__', '__NOTREDA_EDA_PROBE__', 'shell-only']) {
        assert.ok(!code.includes(marker), `${file} does not contain "${marker}"`);
      }
    }
    assert.ok(!fs.readFileSync(path.join(appRoot, 'dist', 'main', 'main.cjs'), 'utf8').includes('NOTREDA_E2E_SHELL_ONLY'), 'the main process of the product has no shell-only switch');
    await createProject(product.page, 'Ürün Derlemesi');
    // The four modules of the product become active without any help from a test.
    await product.page.waitForFunction(() => document.querySelector('[data-testid="status-modules"]')?.textContent?.trim() === 'Modüller 4/4', undefined, { timeout: 60_000 });
    await product.page.waitForFunction(() => document.querySelector('[data-testid="toolbar-sim-start"]')?.getAttribute('aria-disabled') === 'false', undefined, { timeout: 30_000 });
    assert.equal(await product.page.getAttribute(byId('viewport'), 'data-engine'), 'ready');
    assert.deepEqual(product.consoleErrors, []);
    await screenshot(product.page, '20-urun-derlemesi');
  } finally {
    await closeApp(product.app);
    removeDir(productData);
  }
});

test('navigation away from the application is blocked', async () => {
  // Runs in its own instance: the blocked navigation would leave the test driver waiting for a page load.
  const data = createUserDataDir();
  const instance = await launchApp({ userDataDir: data });
  try {
    await instance.page.evaluate(() => {
      const link = document.createElement('a');
      link.href = 'https://example.com/phishing';
      link.target = '_blank';
      document.body.appendChild(link);
      link.click();
      location.href = 'https://example.com/';
    });
    await instance.page.waitForTimeout(500);
    assert.equal(instance.page.url(), 'notreda://app/index.html');
    assert.equal(await instance.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
    assert.equal(await instance.page.evaluate(() => document.querySelector('[data-testid="welcome-screen"]') !== null), true, 'the application is still displayed');
    const log = fs.readFileSync(path.join(data, 'logs', 'notreda.log'), 'utf8');
    assert.match(log, /\[security\] Blocked navigation: https:\/\/example\.com\//);
    assert.match(log, /\[security\] Blocked window: https:\/\/example\.com\/phishing/);
  } finally {
    await closeApp(instance.app);
    removeDir(data);
  }
});
