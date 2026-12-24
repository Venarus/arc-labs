import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy, isAllowedAppUrl, isRequestAllowed, parseDevServerUrl } from '../../src/main/security';
import { IPC_CHANNELS, IPC_EVENTS } from '@notreda/core/src/shared/ipc';
import { DEFAULT_SETTINGS, mergeSettings, sanitizeSettings, SETTINGS_LIMITS } from '@notreda/core/src/shared/settings';
import { projectRoot } from './helpers';

const source = (relativePath: string): string => readFileSync(path.join(projectRoot, relativePath), 'utf8');

describe('content security policy', () => {
  it('is strict in production', () => {
    const policy = buildContentSecurityPolicy();
    const directives = Object.fromEntries(policy.split('; ').map((entry) => [entry.split(' ')[0], entry.split(' ').slice(1)]));
    expect(directives['default-src']).toEqual(["'none'"]);
    expect(directives['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(directives['style-src']).toEqual(["'self'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['base-uri']).toEqual(["'none'"]);
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['connect-src']).toEqual(["'self'", 'blob:', 'data:']);
    // The page of a simulated board; it is answered inside of the application.
    expect(directives['frame-src']).toEqual(['arcweb:']);
    expect(policy).not.toContain("'unsafe-inline'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toMatch(/https?:|\*/);
  });

  it('relaxes only what the development server needs', () => {
    const policy = buildContentSecurityPolicy('http://127.0.0.1:5317');
    expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'");
    expect(policy).toContain('ws://127.0.0.1:5317');
    expect(policy).not.toContain("'unsafe-eval'");
  });
});

describe('navigation and network guards', () => {
  it('accepts only the application origin (and the dev server in development)', () => {
    expect(isAllowedAppUrl('notreda://app/index.html')).toBe(true);
    expect(isAllowedAppUrl('notreda://evil/index.html')).toBe(false);
    expect(isAllowedAppUrl('file:///C:/Windows/win.ini')).toBe(false);
    expect(isAllowedAppUrl('https://example.com')).toBe(false);
    expect(isAllowedAppUrl('http://127.0.0.1:5317/')).toBe(false);
    expect(isAllowedAppUrl('http://127.0.0.1:5317/', 'http://127.0.0.1:5317')).toBe(true);
    expect(isAllowedAppUrl('http://127.0.0.1:9999/', 'http://127.0.0.1:5317')).toBe(false);
    expect(isAllowedAppUrl('not a url')).toBe(false);
    // The page of a board is a frame, never the application itself.
    expect(isAllowedAppUrl('arcweb://board/')).toBe(false);
  });

  it('blocks every request that would leave the computer', () => {
    for (const url of ['https://example.com/a.js', 'http://192.168.1.1/', 'wss://telemetry.example/', 'ftp://x/y', 'file:///C:/secret.txt', 'notreda://other/x', 'arcweb://elsewhere/']) {
      expect(isRequestAllowed(url), url).toBe(false);
    }
    for (const url of ['notreda://app/assets/index.js', 'data:image/png;base64,AAAA', 'blob:notreda://app/123', 'devtools://devtools/bundled/x.js', 'arcweb://board/led?on=1']) {
      expect(isRequestAllowed(url), url).toBe(true);
    }
    expect(isRequestAllowed('http://127.0.0.1:5317/src/main.tsx', 'http://127.0.0.1:5317')).toBe(true);
    expect(isRequestAllowed('ws://127.0.0.1:5317/', 'http://127.0.0.1:5317')).toBe(true);
    expect(isRequestAllowed('http://127.0.0.1:8080/', 'http://127.0.0.1:5317')).toBe(false);
  });

  it('accepts only loopback http URLs as development server', () => {
    expect(parseDevServerUrl('http://127.0.0.1:5317/')?.origin).toBe('http://127.0.0.1:5317');
    expect(parseDevServerUrl('http://localhost:5317/')?.hostname).toBe('localhost');
    for (const value of [undefined, '', 'https://127.0.0.1:5317', 'http://evil.example:5317', 'file:///x', 'nonsense']) {
      expect(parseDevServerUrl(value), String(value)).toBeNull();
    }
  });
});

describe('Electron security configuration (source audit)', () => {
  it('creates the window with an isolated, sandboxed renderer', () => {
    const window = source('src/main/window.ts');
    for (const expected of ['contextIsolation: true', 'nodeIntegration: false', 'sandbox: true', 'webSecurity: true', 'webviewTag: false', 'allowRunningInsecureContent: false']) {
      expect(window, expected).toContain(expected);
    }
    const main = source('src/main/main.ts');
    expect(main).toContain('app.enableSandbox()');
    expect(main).toContain('Menu.setApplicationMenu(null)');
    expect(main).not.toMatch(/autoUpdater|crashReporter|shell\.openExternal/);
  });

  it('exposes a narrow bridge and never leaks ipcRenderer', () => {
    const preload = source('src/preload/preload.ts');
    expect(preload.match(/exposeInMainWorld/g)).toHaveLength(1);
    expect(preload).toContain("exposeInMainWorld('notreda', bridge)");
    expect(preload).not.toMatch(/require\(|process\.|eval\(|exposeInMainWorld\('ipcRenderer'/);
    const channels = [...Object.values(IPC_CHANNELS), ...Object.values(IPC_EVENTS)];
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels.every((channel) => channel.startsWith('notreda:'))).toBe(true);
  });

  it('verifies the sender of every IPC message and contains no telemetry endpoints', () => {
    const ipc = source('src/main/ipc.ts');
    expect(ipc).toContain('isTrustedSender');
    expect(ipc.match(/ipcMain\.(handle|on)\(/g)).toHaveLength(2);
    for (const file of ['src/main/main.ts', 'src/main/ipc.ts', 'src/main/protocol.ts', 'src/main/window.ts', 'src/preload/preload.ts']) {
      expect(source(file), file).not.toMatch(/https?:\/\/(?!127\.0\.0\.1|localhost)/);
    }
  });
});

describe('application settings', () => {
  it('sanitizes arbitrary input into valid settings', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('nonsense')).toEqual(DEFAULT_SETTINGS);
    const messy = sanitizeSettings({
      language: 'de',
      autosave: { enabled: 'yes', intervalSeconds: 99999 },
      historyLimit: -5,
      ui: { leftPanelWidth: 5, rightPanelWidth: Number.NaN, bottomPanelHeight: 300.4, showPerformance: false },
      viewport: { powerPreference: 'turbo', gridVisible: false, quality: 'ultra' },
      performance: { hardwareAcceleration: false },
      favorites: 'none',
      injected: { __proto__: { admin: true } },
    });
    expect(messy.language).toBe('tr');
    expect(messy.autosave).toEqual({ enabled: true, intervalSeconds: SETTINGS_LIMITS.autosaveIntervalSeconds.max, saveToProjectFile: false });
    expect(messy.historyLimit).toBe(SETTINGS_LIMITS.historyLimit.min);
    expect(messy.ui).toMatchObject({ leftPanelWidth: SETTINGS_LIMITS.leftPanelWidth.min, rightPanelWidth: DEFAULT_SETTINGS.ui.rightPanelWidth, bottomPanelHeight: 300, showPerformance: false });
    // Unknown values of the GPU preference and of the graphics quality fall back to the defaults.
    expect(messy.viewport).toEqual({ gridVisible: false, powerPreference: 'default', quality: 'medium' });
    expect(sanitizeSettings({ viewport: { quality: 'low' } }).viewport.quality).toBe('low');
    expect(messy.performance.hardwareAcceleration).toBe(false);
    expect(messy.favorites).toEqual([]);
    expect(Object.keys(messy).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it('merges partial patches without losing unrelated values', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { autosave: { enabled: false }, ui: { leftPanelOpen: false }, settingsVersion: 99, favorites: ['a.b'] });
    expect(merged.autosave).toEqual({ ...DEFAULT_SETTINGS.autosave, enabled: false });
    expect(merged.ui).toEqual({ ...DEFAULT_SETTINGS.ui, leftPanelOpen: false });
    expect(merged.settingsVersion).toBe(1);
    expect(merged.favorites).toEqual(['a.b']);
    expect(mergeSettings(merged, 'garbage')).toEqual(merged);
    expect(DEFAULT_SETTINGS.language).toBe('tr');
  });
});
