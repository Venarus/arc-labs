import { app } from 'electron';
import path from 'node:path';

export interface AppPaths {
  /** Folder that contains `main/`, `preload/` and `renderer/` build output. */
  bundleRoot: string;
  rendererDir: string;
  preloadFile: string;
  userData: string;
  logs: string;
  recovery: string;
  /** Summaries of the simulation runs of every project (see simulationHistoryStore.ts). */
  simulationHistory: string;
  settingsFile: string;
  recentFile: string;
  assistantFile: string;
  /** Programs on their way to a real board. */
  boardBuilds: string;
  windowStateFile: string;
  samplesDir: string;
  /** The educational circuit library (`npm run circuits`, copied by `npm run assets:sync`). */
  circuitsDir: string;
  licensesFile: string;
  /**
   * Root of the runtime assets of the modules (GLB models, thumbnails, component metadata,
   * symbols, footprints), served as `notreda://app/module-assets/...`. In the installed product
   * this is `resources/module-assets`; in the workspace it is the `assets/` folder that
   * `npm run assets:sync` assembles from the packages.
   */
  moduleAssetsDir: string;
  iconFile: string;
}

/**
 * Resolves every location used by the main process.
 *
 * User data:
 * - `NOTREDA_USER_DATA_DIR` (absolute path) when set — portable mode and tests,
 * - `<project>/.userdata/dev` for unpackaged development runs, so development
 *   never touches the real profile,
 * - the standard per-user application data folder for the installed product.
 *
 * Electron creates the standard folder as soon as `app.getPath('userData')` is
 * called, so it is only asked for when that folder is really going to be used.
 */
export function resolveAppPaths(): AppPaths {
  const bundleRoot = path.resolve(__dirname, '..');
  const projectRoot = path.resolve(bundleRoot, '..');
  const override = process.env.NOTREDA_USER_DATA_DIR;
  let userData: string;
  if (override && path.isAbsolute(override)) userData = path.normalize(override);
  else if (!app.isPackaged) userData = path.join(projectRoot, '.userdata', 'dev');
  else userData = app.getPath('userData');

  const resources = app.isPackaged ? process.resourcesPath : projectRoot;
  return {
    bundleRoot,
    rendererDir: path.join(bundleRoot, 'renderer'),
    preloadFile: path.join(bundleRoot, 'preload', 'preload.cjs'),
    userData,
    logs: path.join(userData, 'logs'),
    recovery: path.join(userData, 'recovery'),
    simulationHistory: path.join(userData, 'simulation-history'),
    settingsFile: path.join(userData, 'settings.json'),
    recentFile: path.join(userData, 'recent-projects.json'),
    assistantFile: path.join(userData, 'assistant.json'),
    boardBuilds: path.join(userData, 'board-builds'),
    windowStateFile: path.join(userData, 'window-state.json'),
    samplesDir: app.isPackaged ? path.join(resources, 'samples') : path.join(projectRoot, 'assets', 'samples'),
    circuitsDir: app.isPackaged ? path.join(resources, 'circuits') : path.join(projectRoot, 'assets', 'circuits'),
    licensesFile: app.isPackaged
      ? path.join(resources, 'licenses', 'THIRD_PARTY_NOTICES.txt')
      : path.join(projectRoot, 'assets', 'licenses', 'THIRD_PARTY_NOTICES.txt'),
    moduleAssetsDir: app.isPackaged ? path.join(resources, 'module-assets') : path.resolve(projectRoot, '..', '..', 'assets'),
    iconFile: app.isPackaged ? path.join(resources, 'icons', 'icon.ico') : path.join(projectRoot, 'assets', 'icons', 'icon.ico'),
  };
}
