/**
 * `window.notreda` in a browser. Files are opened and saved with what the browser has for it (a real file where it
 * can, a download otherwise), settings and unsaved work stay in the storage of the browser. What needs the desktop
 * application says so instead of pretending: the compiler of Arduino, language models, the pages of simulated boards.
 */
import { asImportedCopy } from '@notreda/core/src/core/project/exchange';
import { inflateCircuitProject, type CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import { loadProjectFromText, loadProjectFromValue, MAX_PROJECT_FILE_BYTES, serializeProject, type LoadedProject } from '@notreda/core/src/core/project/serialization';
import type { SimulationRunRecord } from '@notreda/core/src/core/simulation/history';
import { codeIn } from '@notreda/core/src/core/project/shareCode';
import type { ImportedFile, NotredaBridge, OpenedProject, RecoveryEntry, SampleInfo } from '@notreda/core/src/shared/ipc';
import { AppError, fail, ok, toErrorInfo, type Result } from '@notreda/core/src/shared/result';
import { DEFAULT_SETTINGS, mergeSettings, sanitizeSettings, type AppSettings } from '@notreda/core/src/shared/settings';
import { shopSearchUrl } from '@notreda/core/src/shared/shops';
import { appendRunRecord } from '@notreda/core/src/core/simulation/history';
import { CONTRACT_VERSION, LEGACY_PROJECT_FILE_EXTENSIONS, PROJECT_FILE_EXTENSION, type ComponentDefinition, type Project } from '@notreda/shared';
import { fetchGallery, GalleryError, isSubmissionUrl } from '../integration/gallery/gallery';
import { keysFrom, readValue, removeValue, writeValue } from './storage';

declare const __APP_VERSION__: string;

const SETTINGS_KEY = 'arc-labs.settings';
const RECOVERY = 'recovery/';
const HISTORY = 'history/';

/** File System Access: Chrome and Edge write into the same file again, other browsers download a new one. */
interface FileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob | string): Promise<void>; close(): Promise<void> }>;
}
interface PickerWindow {
  showOpenFilePicker?(options: object): Promise<FileHandle[]>;
  showSaveFilePicker?(options: object): Promise<FileHandle>;
}
const pickers = (): PickerWindow => window as unknown as PickerWindow;

const attempt = async <T>(work: () => Promise<T> | T): Promise<Result<T>> => {
  try {
    return ok(await work());
  } catch (error) {
    return { ok: false, error: toErrorInfo(error) };
  }
};
const cancelled = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';
const desktopOnly = <T>(what: string): Promise<Result<T>> => Promise.resolve(fail<T>('MODULE_ERROR', `${what} is part of the desktop application`));

const fetchJson = async (path: string): Promise<unknown> => {
  const response = await fetch(new URL(path, document.baseURI));
  if (!response.ok) throw new AppError('IO_READ_FAILED', `${path}: ${response.status}`);
  return response.json();
};

/** Lets the user choose one file; null when nothing was chosen. */
function chooseFile(extensions: readonly string[]): Promise<File | null> {
  return new Promise((done) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = extensions.map((extension) => `.${extension}`).join(',');
    input.addEventListener('change', () => done(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => done(null), { once: true });
    input.click();
  });
}

function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const safeName = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 100) || 'arc-labs';

const textOf = async (file: File): Promise<string> => {
  if (file.size > MAX_PROJECT_FILE_BYTES) throw new AppError('FILE_TOO_LARGE', `${file.name} is ${file.size} bytes`);
  return file.text();
};

const opened = (loaded: LoadedProject, handle: string | null, fileName: string | null): OpenedProject => ({
  handle,
  document: loaded.project,
  filePath: fileName,
  fileName,
  issues: loaded.report.integrityIssues,
  ...(loaded.migratedFrom ? { migratedFrom: loaded.migratedFrom } : {}),
});

export function createWebBridge(): NotredaBridge {
  const handles = new Map<string, FileHandle>();
  const keep = (file: FileHandle): string => {
    const token = crypto.randomUUID();
    handles.set(token, file);
    return token;
  };
  const projectTypes = [{ description: 'Arc Labs', accept: { 'application/json': [PROJECT_FILE_EXTENSION, ...LEGACY_PROJECT_FILE_EXTENSIONS].map((extension) => `.${extension}`) } }];

  const settings = (): AppSettings => {
    try {
      return sanitizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}'));
    } catch {
      return DEFAULT_SETTINGS;
    }
  };
  const store = (value: AppSettings): AppSettings => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
    return value;
  };

  let index: Promise<CircuitLibraryIndex> | null = null;
  let definitions: Promise<Record<string, ComponentDefinition>> | null = null;
  const circuits = (): Promise<CircuitLibraryIndex> => (index ??= fetchJson('circuits/index.json') as Promise<CircuitLibraryIndex>);
  const circuitDefinitions = async (): Promise<Record<string, ComponentDefinition>> => (await (definitions ??= fetchJson('circuits/definitions.json').then((value) => (value as { definitions: Record<string, ComponentDefinition> }).definitions))) ?? {};
  const samples = async (): Promise<(SampleInfo & { file: string })[]> => ((await fetchJson('samples/index.json')) as { samples: (SampleInfo & { file: string })[] }).samples;

  let dirty = false;
  let started = performance.now();
  window.addEventListener('beforeunload', (event) => {
    if (dirty) event.preventDefault();
  });

  const importFile = async (extensions: readonly string[]): Promise<ImportedFile | null> => {
    const file = await chooseFile(extensions);
    return file ? { fileName: file.name, extension: file.name.split('.').at(-1)?.toLowerCase() ?? '', text: await textOf(file) } : null;
  };

  const history = async (projectId: string): Promise<SimulationRunRecord[]> => (await readValue<SimulationRunRecord[]>(`${HISTORY}${projectId}`)) ?? [];

  return {
    app: {
      getInfo: () =>
        attempt(() => ({
          name: 'Arc Labs',
          version: __APP_VERSION__,
          contractVersion: CONTRACT_VERSION,
          isPackaged: true,
          e2e: false,
          platform: 'web',
          arch: '',
          osVersion: '',
          versions: { electron: '', chrome: /Chrom(?:e|ium)\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '', node: '', v8: '' },
          systemLocale: navigator.language,
          hardwareAcceleration: true,
          userDataPath: '',
          startup: { appReadyMs: 0, windowReadyMs: Math.round(started) },
        })),
      getMetrics: () => desktopOnly('Measuring the application'),
      reportReady: ({ firstRenderMs }) => {
        started = firstRenderMs;
      },
      setDocumentState: (state) => {
        dirty = state.dirty;
        document.title = state.title ? `${state.dirty ? '• ' : ''}${state.title} – Arc Labs` : 'Arc Labs';
      },
      confirmClose: () => undefined,
      quit: () => window.close(),
      searchShop: (shop, query) =>
        attempt(() => {
          const url = shopSearchUrl(shop, query);
          if (url) window.open(url, '_blank', 'noopener,noreferrer');
          return url !== null;
        }),
      onBoardWebRequest: () => () => undefined,
      answerBoardWeb: () => undefined,
      onCloseRequested: () => () => undefined,
      onOpenFileRequested: () => () => undefined,
      openGallerySubmission: (url) =>
        attempt(() => {
          if (isSubmissionUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
          return isSubmissionUrl(url);
        }),
      onSharedCircuit: (listener) => {
        const read = (): void => {
          const code = codeIn(location.hash);
          if (!code) return;
          // The link has done its work: a reload shall not open it over what was made meanwhile.
          window.history.replaceState(null, '', location.pathname + location.search);
          listener(code);
        };
        window.addEventListener('hashchange', read);
        read();
        return () => window.removeEventListener('hashchange', read);
      },
    },
    window: {
      setFullScreen: (fullScreen) => attempt(async () => (await (fullScreen ? document.documentElement.requestFullscreen() : document.fullscreenElement ? document.exitFullscreen() : undefined), fullScreen)),
      onFullScreenChanged: (listener) => {
        const changed = (): void => listener(document.fullscreenElement !== null);
        document.addEventListener('fullscreenchange', changed);
        return () => document.removeEventListener('fullscreenchange', changed);
      },
    },
    project: {
      open: () =>
        attempt(async () => {
          const { showOpenFilePicker } = pickers();
          if (showOpenFilePicker) {
            try {
              const [handle] = await showOpenFilePicker.call(window, { types: projectTypes });
              if (!handle) return null;
              return opened(loadProjectFromText(await textOf(await handle.getFile())), keep(handle), handle.name);
            } catch (error) {
              if (cancelled(error)) return null;
              throw error;
            }
          }
          const file = await chooseFile([PROJECT_FILE_EXTENSION, ...LEGACY_PROJECT_FILE_EXTENSIONS]);
          return file ? opened(loadProjectFromText(await textOf(file)), null, file.name) : null;
        }),
      openRecent: () => Promise.resolve(fail('RECENT_NOT_FOUND', 'The browser version keeps no list')),
      openPending: () => Promise.resolve(fail('FILE_NOT_FOUND', 'No file was handed over')),
      save: ({ handle, document: value, saveAs, silent }) =>
        attempt(async () => {
          const { project } = loadProjectFromValue(value);
          const text = serializeProject(project, { appVersion: __APP_VERSION__ });
          const saved = (token: string, name: string) => ({ handle: token, filePath: name, fileName: name, savedAt: new Date().toISOString(), bytes: new Blob([text]).size });
          let target = handle && !saveAs ? handles.get(handle) : undefined;
          let token = handle;
          if (!target && silent) throw new AppError('PROJECT_HANDLE_UNKNOWN', 'The project has no file');
          const name = `${safeName(project.name)}.${PROJECT_FILE_EXTENSION}`;
          const { showSaveFilePicker } = pickers();
          if (!target && showSaveFilePicker) {
            try {
              target = await showSaveFilePicker.call(window, { suggestedName: name, types: projectTypes });
              token = keep(target);
            } catch (error) {
              if (cancelled(error)) return null;
              throw error;
            }
          }
          if (target && token) {
            const writable = await target.createWritable();
            await writable.write(text);
            await writable.close();
            return saved(token, target.name);
          }
          download(name, new Blob([text], { type: 'application/json' }));
          return saved(crypto.randomUUID(), name);
        }),
      release: (handle) => void handles.delete(handle),
      importFile: (extensions) => attempt(() => importFile(extensions)),
      readForCompare: () => attempt(() => importFile([PROJECT_FILE_EXTENSION, ...LEGACY_PROJECT_FILE_EXTENSIONS])),
      exportFile: ({ suggestedName, extension, content }) =>
        attempt(() => {
          const name = `${safeName(suggestedName)}.${extension}`;
          const blob = new Blob([content as BlobPart]);
          download(name, blob);
          return { filePath: name, bytes: blob.size };
        }),
    },
    board: {
      tools: () => attempt(() => ({ found: false, version: '', cores: [] })),
      build: () => desktopOnly('The compiler for Arduino boards'),
      install: () => desktopOnly('The compiler for Arduino boards'),
      stop: () => undefined,
      onOutput: () => () => undefined,
      // The browser shows a list of its own for `navigator.serial`.
      onPorts: () => () => undefined,
      choosePort: () => undefined,
    },
    assistant: {
      state: () => desktopOnly('The language model'),
      save: () => desktopOnly('The language model'),
      models: () => desktopOnly('The language model'),
      ask: () => desktopOnly('The language model'),
      stop: () => undefined,
    },
    gallery: {
      list: () =>
        attempt(() =>
          fetchGallery().catch((error: unknown) => {
            throw error instanceof GalleryError ? new AppError('SHARING_FAILED', error.message, [error.code]) : error;
          }),
        ),
    },
    collab: {
      open: () => desktopOnly('Working together'),
      join: () => desktopOnly('Working together'),
      send: () => undefined,
      leave: () => undefined,
      onEvent: () => () => undefined,
    },
    drawing: {
      exportPdf: ({ pages, title }) =>
        attempt(async () => {
          // The browser prints to PDF; every page gets the size of its drawing.
          const sizes = pages.map(({ width, height }, at) => `@page p${at} { size: ${width}mm ${height}mm; margin: 0 }\n.p${at} { page: p${at}; width: ${width}mm; height: ${height}mm; break-after: page }`).join('\n');
          const frame = document.createElement('iframe');
          frame.style.position = 'fixed';
          frame.style.width = '0';
          frame.style.height = '0';
          document.body.append(frame);
          const inner = frame.contentDocument as Document;
          inner.title = title;
          const Sheet = (frame.contentWindow as unknown as { CSSStyleSheet: typeof CSSStyleSheet }).CSSStyleSheet ?? CSSStyleSheet;
          const own = new Sheet();
          own.replaceSync(`body { margin: 0 } svg { display: block; width: 100%; height: 100% }\n${sizes}`);
          inner.adoptedStyleSheets = [own];
          for (const [at, page] of pages.entries()) {
            const holder = inner.createElement('div');
            holder.className = `p${at}`;
            holder.append(inner.importNode(new DOMParser().parseFromString(page.svg, 'image/svg+xml').documentElement, true));
            inner.body.append(holder);
          }
          frame.contentWindow?.print();
          setTimeout(() => frame.remove(), 60_000);
          return { filePath: `${title}.pdf`, bytes: 0, pages: pages.length };
        }),
    },
    history: {
      list: (projectId) => attempt(() => history(projectId)),
      append: (projectId, run) =>
        attempt(async () => {
          const runs = appendRunRecord(await history(projectId), run);
          await writeValue(`${HISTORY}${projectId}`, runs);
          return runs;
        }),
      clear: (projectId) => attempt(async () => (await removeValue(`${HISTORY}${projectId}`), [])),
    },
    recent: {
      list: () => attempt(() => []),
      remove: () => attempt(() => []),
      clear: () => attempt(() => []),
    },
    recovery: {
      list: () =>
        attempt(async () => {
          const entries = await Promise.all((await keysFrom(RECOVERY)).map((key) => readValue<{ entry: RecoveryEntry }>(key)));
          return entries.flatMap((value) => (value ? [value.entry] : [])).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
        }),
      write: ({ document: value }) =>
        attempt(async () => {
          const { project } = loadProjectFromValue(value);
          const entry: RecoveryEntry = { id: project.id, projectName: project.name, savedAt: new Date().toISOString(), originalPath: null };
          await writeValue(`${RECOVERY}${project.id}`, { entry, project });
          return entry;
        }),
      read: (id) =>
        attempt(async () => {
          const value = await readValue<{ project: Project }>(`${RECOVERY}${id}`);
          if (!value) throw new AppError('RECOVERY_NOT_FOUND', id);
          return opened(loadProjectFromValue(value.project), null, null);
        }),
      discard: (id) => attempt(async () => (await removeValue(`${RECOVERY}${id}`), true)),
    },
    settings: {
      get: () => attempt(settings),
      update: (patch) => attempt(() => store(mergeSettings(settings(), patch))),
      reset: () => attempt(() => store(DEFAULT_SETTINGS)),
    },
    samples: {
      list: () => attempt(async () => (await samples()).map(({ id, name, description, componentCount }) => ({ id, name, description, componentCount }))),
      open: (id) =>
        attempt(async () => {
          const sample = (await samples()).find((entry) => entry.id === id);
          if (!sample) throw new AppError('SAMPLE_NOT_FOUND', id);
          return opened(asImportedCopy(loadProjectFromValue(await fetchJson(`samples/${sample.file}`))), null, null);
        }),
    },
    circuits: {
      index: () => attempt(circuits),
      open: (id) =>
        attempt(async () => {
          const entry = (await circuits()).circuits.find((candidate) => candidate.id === id);
          if (!entry) throw new AppError('CIRCUIT_NOT_FOUND', id);
          const project = (await fetchJson(`circuits/${entry.file}`)) as Project;
          return opened(asImportedCopy(loadProjectFromValue(inflateCircuitProject(project, await circuitDefinitions()))), null, null);
        }),
    },
    log: {
      write: ({ level, scope, message }) => {
        if (level === 'error' || level === 'warn') console[level](`[${scope}] ${message}`);
      },
      openFolder: () => desktopOnly('The log folder'),
    },
    licenses: {
      get: () => attempt(async () => (await fetch(new URL('licenses.txt', document.baseURI))).text().catch(() => null)),
    },
  };
}
