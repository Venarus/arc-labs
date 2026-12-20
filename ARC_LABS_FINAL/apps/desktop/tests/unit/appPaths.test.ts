import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectRoot, workspaceRoot } from './helpers';

const STANDARD_PROFILE = path.join('C:', 'Users', 'tester', 'AppData', 'Roaming', 'Arc Labs');
const RESOURCES = path.join('C:', 'Program Files', 'Arc Labs', 'resources');

// The real module only exists inside Electron; a double records which paths the main process asks for.
const electronApp = vi.hoisted(() => ({
  isPackaged: false,
  getPath: vi.fn<(name: string) => string>(),
}));
vi.mock('electron', () => ({ app: electronApp }));

import { resolveAppPaths } from '../../src/main/appPaths';

function asInstalledProduct(): void {
  electronApp.isPackaged = true;
  Object.defineProperty(process, 'resourcesPath', { value: RESOURCES, configurable: true });
}

describe('application paths', () => {
  afterEach(() => {
    delete process.env.NOTREDA_USER_DATA_DIR;
    electronApp.isPackaged = false;
    electronApp.getPath.mockReset();
    Reflect.deleteProperty(process, 'resourcesPath');
  });

  it('keeps development data inside the project folder and never asks for the standard profile folder', () => {
    const paths = resolveAppPaths();
    expect(paths.userData).toBe(path.join(projectRoot, '.userdata', 'dev'));
    expect(paths.logs).toBe(path.join(projectRoot, '.userdata', 'dev', 'logs'));
    expect(paths.samplesDir).toBe(path.join(projectRoot, 'assets', 'samples'));
    // The runtime assets of the modules are assembled in the workspace by `npm run assets:sync`.
    expect(paths.moduleAssetsDir).toBe(path.join(workspaceRoot, 'assets'));
    // Electron creates the standard folder as a side effect of this call.
    expect(electronApp.getPath).not.toHaveBeenCalled();
  });

  it('uses the folder given by NOTREDA_USER_DATA_DIR in development and in the packaged application', () => {
    const portable = path.join('D:', 'Tasinabilir', 'NOTREDA Verileri');
    process.env.NOTREDA_USER_DATA_DIR = portable;
    expect(resolveAppPaths().userData).toBe(portable);

    asInstalledProduct();
    const packaged = resolveAppPaths();
    expect(packaged.userData).toBe(portable);
    expect(packaged.settingsFile).toBe(path.join(portable, 'settings.json'));
    expect(packaged.recovery).toBe(path.join(portable, 'recovery'));
    expect(packaged.samplesDir).toBe(path.join(RESOURCES, 'samples'));
    expect(electronApp.getPath).not.toHaveBeenCalled();
  });

  it('ignores a relative override instead of writing next to the working directory', () => {
    process.env.NOTREDA_USER_DATA_DIR = path.join('..', 'somewhere');
    expect(resolveAppPaths().userData).toBe(path.join(projectRoot, '.userdata', 'dev'));
  });

  it('uses the standard per-user folder only for the installed product', () => {
    electronApp.getPath.mockReturnValue(STANDARD_PROFILE);
    asInstalledProduct();
    const paths = resolveAppPaths();
    expect(electronApp.getPath).toHaveBeenCalledTimes(1);
    expect(electronApp.getPath).toHaveBeenCalledWith('userData');
    expect(paths.userData).toBe(STANDARD_PROFILE);
    expect(paths.licensesFile).toBe(path.join(RESOURCES, 'licenses', 'THIRD_PARTY_NOTICES.txt'));
    expect(paths.moduleAssetsDir).toBe(path.join(RESOURCES, 'module-assets'));
  });
});
