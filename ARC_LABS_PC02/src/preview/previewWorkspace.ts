import { loadComponentLibrary } from '../components/libraryLoader';
import { createEngine } from '../engine/Engine3D';
import type { AssetPreloadResult, Engine3D } from '../engine/Engine3D';
import { connectLocalHost } from '../integration/connectLocalHost';
import { LocalProjectHost } from '../integration/LocalProjectHost';
import { createEmptyProject, parseProjectJson, serializeProject } from '../integration/projectDocument';
import { isQualityLevel } from '../rendering/quality';
import type { QualityLevel } from '../rendering/quality';
import type { ComponentDefinition, Project } from '../shared/contract';
import { EngineError } from '../shared/errors';
import { buildDemoCircuit, DEMO_CAMERA } from './demoProject';

/**
 * Wiring of the standalone preview: engine + reference project host + temporary test library.
 *
 * This file plays the part that the core application (PC 1) plays after integration. It is a
 * local test fixture: `LocalProjectHost` owns the project, applies the engine's command
 * batches with the reference reducer and hands every new snapshot back to the engine.
 * No other NOTREDA module is imitated here.
 */

const AUTOSAVE_KEY = 'notreda.engine3d.preview.project.v1';
const QUALITY_KEY = 'notreda.engine3d.preview.quality';
const LOCALE_KEY = 'notreda.engine3d.preview.locale';
const LIBRARY_MANIFEST = 'test/manifest.json';

export interface PreviewWorkspace {
  engine: Engine3D;
  host: LocalProjectHost;
  definitions: ComponentDefinition[];
  libraryName: string;
  /** True when the project of the previous session was restored from local storage. */
  restored: boolean;
  /** Result of loading the 3D assets of the test library at start-up. */
  assetPreload: AssetPreloadResult[];
  /** Wall time in milliseconds of loading all assets of the test library at start-up. */
  assetPreloadWallMs: number;
  newProject(name: string): Promise<void>;
  loadDemo(name: string): Promise<boolean>;
  openProject(text: string): Promise<void>;
  /** Current project as JSON text, including the camera of the 3D view. */
  serialize(): string;
  setQuality(level: QualityLevel): void;
  setLocale(locale: string): void;
  dispose(): void;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage may be unavailable (private mode, quota). The preview works without it.
  }
}

export interface PreviewWorkspaceOptions {
  /** Skip local storage (used by automated tests and benchmarks for reproducible runs). */
  ephemeral?: boolean;
  quality?: QualityLevel;
  instancing?: boolean;
}

export async function createPreviewWorkspace(options: PreviewWorkspaceOptions = {}): Promise<PreviewWorkspace> {
  const ephemeral = options.ephemeral === true;
  const assetBaseUrl = new URL('assets/', document.baseURI).href;
  const storedQuality = ephemeral ? null : readStorage(QUALITY_KEY);
  const storedLocale = ephemeral ? null : readStorage(LOCALE_KEY);

  const engine = createEngine({
    assetBaseUrl,
    quality: options.quality ?? (isQualityLevel(storedQuality) ? storedQuality : 'medium'),
    locale: storedLocale ?? 'tr',
    instancing: options.instancing ?? true,
  });

  const library = await loadComponentLibrary({ baseUrl: assetBaseUrl, manifestPath: LIBRARY_MANIFEST });
  const registration = engine.registerComponentDefinitions(library.definitions);
  for (const rejected of [...library.rejected.map((entry) => entry.issues), ...registration.rejected.map((entry) => entry.issues)]) {
    for (const problem of rejected) {
      engine.reportError(new EngineError(problem.code, problem.params));
    }
  }
  const preloadStartedAt = performance.now();
  const assetPreload = await engine.preloadAssets();
  const assetPreloadWallMs = performance.now() - preloadStartedAt;
  for (const entry of assetPreload) {
    if (entry.error) {
      engine.reportError(entry.error);
    }
  }

  const host = new LocalProjectHost({
    lookup: engine.registry.lookup,
    project: createEmptyProject({ name: '', locale: engine.i18n.locale }),
  });
  const disconnect = connectLocalHost(engine, host);

  let autosaveTimer: number | null = null;
  const serialize = (): string => {
    engine.commitViewSettings();
    return serializeProject(host.project);
  };
  const unsubscribeAutosave = host.subscribe(() => {
    if (ephemeral) {
      return;
    }
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
    }
    autosaveTimer = window.setTimeout(() => {
      autosaveTimer = null;
      writeStorage(AUTOSAVE_KEY, serializeProject(host.project));
    }, 400);
  });

  const load = async (project: Project): Promise<void> => {
    host.load(project);
    await engine.loadProject(host.project);
  };

  const workspace: PreviewWorkspace = {
    engine,
    host,
    definitions: engine.getComponentDefinitions(),
    libraryName: library.manifest.name,
    restored: false,
    assetPreload,
    assetPreloadWallMs,
    newProject: async (name) => {
      await load(createEmptyProject({ name, locale: engine.i18n.locale }));
    },
    loadDemo: async (name) => {
      await load(createEmptyProject({ name, locale: engine.i18n.locale }));
      const complete = buildDemoCircuit(engine);
      engine.setCameraState(DEMO_CAMERA);
      engine.commitViewSettings();
      // The demo is the starting point: it is not something to undo step by step.
      host.load(host.project);
      await engine.loadProject(host.project);
      return complete;
    },
    openProject: async (text) => {
      const { project, warnings } = parseProjectJson(text, engine.registry.lookup);
      await load(project);
      for (const warning of warnings) {
        engine.reportError(new EngineError(warning.code, warning.params));
      }
    },
    serialize,
    setQuality: (level) => {
      engine.setQuality(level);
      if (!ephemeral) {
        writeStorage(QUALITY_KEY, level);
      }
    },
    setLocale: (locale) => {
      if (engine.setLocale(locale) && !ephemeral) {
        writeStorage(LOCALE_KEY, locale);
      }
    },
    dispose: () => {
      if (autosaveTimer !== null) {
        window.clearTimeout(autosaveTimer);
      }
      unsubscribeAutosave();
      disconnect();
      engine.dispose();
    },
  };

  const saved = ephemeral ? null : readStorage(AUTOSAVE_KEY);
  if (saved) {
    try {
      await workspace.openProject(saved);
      workspace.restored = true;
    } catch {
      writeStorage(AUTOSAVE_KEY, null);
    }
  }
  return workspace;
}
