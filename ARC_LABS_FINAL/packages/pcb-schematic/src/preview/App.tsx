import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { documentToScreen, type ViewTransform } from '../geometry/transform';
import type { PcbSchematicModule } from '../integration/module';
import { flattenPcb } from '../pcb/flatten';
import { createEmptyProject } from '../pcb/model';
import { indexSheet } from '../schematic/model';
import { batch } from '../shared/commands';
import { pinKey } from '../shared/ids';
import { nmToMm } from '../shared/units';
import { serializeProject } from '../shared/validate';
import type { StageElement } from '../ui/CanvasStage';
import { useModuleProject, useStatusMessage, type FocusRequest } from '../ui/hooks';
import { Badge, Field, Icon, ToolButton, useTranslator } from '../ui/kit';
import { downloadInBrowser, type SaveTarget } from '../ui/panels/ExportPanel';
import { DesignCheckWorkspace } from '../ui/workspaces/DesignCheckWorkspace';
import { ManufacturingWorkspace } from '../ui/workspaces/ManufacturingWorkspace';
import { PcbWorkspace } from '../ui/workspaces/PcbWorkspace';
import { SchematicWorkspace } from '../ui/workspaces/SchematicWorkspace';
import { listExamples, type ExampleEntry } from './examples';

// Three.js is only downloaded and parsed when the 3D workspace is opened.
const Viewer3DWorkspace = lazy(() => import('../ui/workspaces/Viewer3DWorkspace').then((loaded) => ({ default: loaded.Viewer3DWorkspace })));

type WorkspaceId = 'schematic' | 'pcb' | 'viewer' | 'check' | 'manufacturing';

const WORKSPACES: Array<{ id: WorkspaceId; icon: string }> = [
  { id: 'schematic', icon: 'schematic' },
  { id: 'pcb', icon: 'board' },
  { id: 'viewer', icon: 'cube' },
  { id: 'check', icon: 'check' },
  { id: 'manufacturing', icon: 'export' },
];

const STORAGE_KEY = 'notreda.pcb-schematic.preview.project';

/**
 * The real component models belong to @notreda/components (PC 3) and are not
 * available here. To exercise the GLB loading path the preview maps ONE
 * footprint to a procedural test asset (assets/test-models); every other part
 * keeps its placeholder body.
 */
const TEST_MODEL_URL = new URL('../../assets/test-models/test-dip8.glb', import.meta.url).href;
function resolveTestModel(slot: { definition: { id: string } }): string | null {
  return slot.definition.id === 'dip8' ? TEST_MODEL_URL : null;
}
const MAX_PROJECT_FILE_BYTES = 20 * 1024 * 1024;

/** Optional desktop bridge exposed by src/preview/electron/preload.cjs. */
interface DesktopBridge {
  saveFile(request: { name: string; mimeType: string; text?: string; bytes?: Uint8Array }): Promise<{ saved: boolean; error?: string }>;
  saveFiles(files: Array<{ name: string; text?: string; bytes?: Uint8Array }>): Promise<{ saved: number; error?: string }>;
}

declare global {
  interface Window {
    notredaDesktop?: DesktopBridge;
    /** Hook for the automated end-to-end tests of the preview application. */
    __NOTREDA_PREVIEW__?: {
      module: PcbSchematicModule;
      setWorkspace(id: WorkspaceId): void;
      loadExample(id: string): Promise<boolean>;
      examples(): string[];
      /** Sheet position (mm) of a schematic pin. */
      pinPosition(reference: string, pinId: string): { x: number; y: number } | null;
      /** Board position (mm) of the pad that carries a pin. */
      padPosition(reference: string, pinId: string): { x: number; y: number } | null;
      /** Client pixel position of a document point in the editor of the visible workspace. */
      toClient(point: { x: number; y: number }): { x: number; y: number } | null;
    };
  }
}

function readHash(): { workspace?: WorkspaceId; example?: string; fresh: boolean } {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const workspace = params.get('workspace');
  return {
    workspace: WORKSPACES.some((entry) => entry.id === workspace) ? (workspace as WorkspaceId) : undefined,
    example: params.get('example') ?? undefined,
    fresh: params.get('fresh') === '1',
  };
}

export function App({ module }: { module: PcbSchematicModule }): ReactNode {
  const initial = useMemo(readHash, []);
  const [locale, setLocale] = useState(module.locale);
  const t = useTranslator(locale);
  const project = useModuleProject(module);
  const [workspace, setWorkspace] = useState<WorkspaceId>(initial.workspace ?? 'schematic');
  const [examples, setExamples] = useState<ExampleEntry[]>([]);
  const [focus, setFocus] = useState<{ schematic: FocusRequest | null; pcb: FocusRequest | null }>({ schematic: null, pcb: null });
  const [status, showStatus] = useStatusMessage(5000);
  const [infoOpen, setInfoOpen] = useState(false);
  /** True once the start-up sequence (example / restored session) has finished. */
  const [started, setStarted] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const examplesRef = useRef<ExampleEntry[]>([]);

  const loadSnapshot = useCallback(
    (snapshot: unknown, name: string): boolean => {
      const result = module.loadProject(snapshot);
      if (!result.ok) {
        showStatus(t('app.invalidFile', { detail: result.issues[0] ? `${result.issues[0].path}: ${result.issues[0].message}` : '?' }));
        return false;
      }
      module.setSelection({ componentIds: [], netIds: [], items: [] });
      showStatus(t('app.loaded', { name }));
      return true;
    },
    [module, showStatus, t],
  );

  const loadExample = useCallback(
    async (id: string): Promise<boolean> => {
      const entry = examplesRef.current.find((candidate) => candidate.id === id);
      if (!entry) {
        return false;
      }
      try {
        return loadSnapshot(await entry.load(), entry.title[locale === 'en' ? 'en' : 'tr']);
      } catch (error) {
        showStatus(t('app.exampleFailed', { detail: error instanceof Error ? error.message : String(error) }));
        return false;
      }
    },
    [loadSnapshot, locale, showStatus, t],
  );

  // Start-up: example list, then (in this order) hash example, autosaved project, first example.
  useEffect(() => {
    let cancelled = false;
    void listExamples().then(async (list) => {
      if (cancelled) {
        return;
      }
      examplesRef.current = list;
      setExamples(list);
      if (initial.example) {
        await loadExample(initial.example);
        return;
      }
      if (!initial.fresh) {
        try {
          const stored = window.localStorage.getItem(STORAGE_KEY);
          if (stored && module.loadProject(JSON.parse(stored)).ok) {
            showStatus(t('app.restored'));
            return;
          }
        } catch {
          // Corrupt or unavailable storage: fall through to the first example.
        }
        if (list[0]) {
          await loadExample(list[0].id);
        }
      }
    })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setStarted(true);
        }
      });
    return () => {
      cancelled = true;
    };
    // Start-up only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave (debounced) so that a reload restores the session. Nothing is written
  // before the start-up sequence has finished: the empty initial project must never
  // replace a stored session that is still being restored.
  useEffect(() => {
    if (!started) {
      return undefined;
    }
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, serializeProject(project));
      } catch {
        // Storage may be full or disabled; saving to a file still works.
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [project, started]);

  useEffect(() => {
    window.__NOTREDA_PREVIEW__ = {
      module,
      setWorkspace,
      loadExample,
      examples: () => examplesRef.current.map((entry) => entry.id),
      pinPosition(reference, pinId) {
        const current = module.getProject();
        const component = current.components.find((entry) => entry.reference === reference);
        if (!component) {
          return null;
        }
        for (const sheet of current.schematic.sheets) {
          const placed = indexSheet(sheet, module.symbols).pins.get(pinKey(component.id, pinId));
          if (placed) {
            return { x: placed.x, y: placed.y };
          }
        }
        return null;
      },
      padPosition(reference, pinId) {
        const current = module.getProject();
        const component = current.components.find((entry) => entry.reference === reference);
        const pad = component ? flattenPcb(current, module.footprints, module.symbols).pads.find((entry) => entry.componentId === component.id && entry.pinId === pinId) : undefined;
        return pad ? { x: nmToMm(pad.x), y: nmToMm(pad.y) } : null;
      },
      toClient(point) {
        const overlay = document.querySelector<StageElement>('.nl-stage__overlay');
        const view = (overlay?.notredaStage?.controller as { view?: ViewTransform } | undefined)?.view;
        if (!overlay || !view) {
          return null;
        }
        const rect = overlay.getBoundingClientRect();
        const screen = documentToScreen(point, view);
        return { x: rect.left + screen.x, y: rect.top + screen.y };
      },
    };
    return () => {
      delete window.__NOTREDA_PREVIEW__;
    };
  }, [module, loadExample]);

  const save = useCallback(async (target: SaveTarget): Promise<void> => {
    const bridge = window.notredaDesktop;
    if (!bridge) {
      downloadInBrowser(target);
      return;
    }
    const result = await bridge.saveFile(
      typeof target.content === 'string' ? { name: target.name, mimeType: target.mimeType, text: target.content } : { name: target.name, mimeType: target.mimeType, bytes: target.content },
    );
    if (result.error) {
      showStatus(result.error);
    }
  }, [showStatus]);

  const desktop = typeof window !== 'undefined' ? window.notredaDesktop : undefined;
  const saveAll = desktop
    ? async (targets: SaveTarget[]): Promise<void> => {
        const result = await desktop.saveFiles(
          targets.map((target) => (typeof target.content === 'string' ? { name: target.name, text: target.content } : { name: target.name, bytes: target.content })),
        );
        showStatus(result.error ?? t('app.savedFiles', { count: result.saved }));
      }
    : undefined;

  const openFile = (file: File): void => {
    if (file.size > MAX_PROJECT_FILE_BYTES) {
      showStatus(t('app.invalidFile', { detail: `${Math.round(file.size / 1024 / 1024)} MB` }));
      return;
    }
    void file.text().then((text) => {
      try {
        loadSnapshot(JSON.parse(text), file.name);
      } catch (error) {
        showStatus(t('app.invalidFile', { detail: error instanceof Error ? error.message : String(error) }));
      }
    });
  };

  const capabilities = infoOpen ? module.getCapabilities() : null;
  const stateText = (value: boolean | null): string => (value === null ? t('app.info.unknown') : value ? t('app.info.on') : t('app.info.off'));

  return (
    <div className="nl-theme nlp-app" lang={locale}>
      <header className="nlp-header">
        <div className="nlp-brand" title={t('app.subtitle')}>
          <span className="nlp-brand__mark" aria-hidden="true">
            <Icon name="board" size={18} />
          </span>
          <span className="nlp-brand__name">{t('app.title')}</span>
          <span className="nlp-brand__subtitle">{t('app.subtitle')}</span>
        </div>
        <nav className="nlp-tabs" role="tablist" aria-label="NOTREDA Labs">
          {WORKSPACES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={workspace === entry.id}
              className={`nlp-tab${workspace === entry.id ? ' nlp-tab--active' : ''}`}
              title={t(`ui.workspace.${entry.id}`)}
              data-testid={`tab-${entry.id}`}
              onClick={() => setWorkspace(entry.id)}
            >
              <Icon name={entry.icon} size={15} />
              <span>{t(`ui.workspace.${entry.id}`)}</span>
            </button>
          ))}
        </nav>
        <div className="nlp-actions">
          <Field
            label={t('app.projectName')}
            value={project.name}
            testId="project-name"
            onCommit={(value) => value.trim() !== '' && module.dispatch(batch(t('app.projectName'), [{ type: 'project.rename', name: value.trim() }]))}
          />
          <select
            className="nl-input nlp-examples"
            aria-label={t('app.examples')}
            title={t('app.examples')}
            value=""
            data-testid="example-select"
            onChange={(event) => {
              if (event.target.value !== '') {
                void loadExample(event.target.value);
              }
            }}
          >
            <option value="">{t('app.chooseExample')}</option>
            {examples.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title[locale === 'en' ? 'en' : 'tr']}
              </option>
            ))}
          </select>
          <ToolButton
            icon="file"
            title={t('app.new')}
            testId="project-new"
            onClick={() => {
              module.loadProject(createEmptyProject(module.idGenerator));
              module.setSelection({ componentIds: [], netIds: [], items: [] });
            }}
          />
          <ToolButton icon="open" title={t('app.open')} testId="project-open" onClick={() => fileInput.current?.click()} />
          <ToolButton
            icon="save"
            title={t('app.save')}
            testId="project-save"
            onClick={() => {
              void save({ name: `${project.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'proje'}.notreda.json`, mimeType: 'application/json', content: serializeProject(project) }).then(() =>
                showStatus(t('app.saved')),
              );
            }}
          />
          <ToolButton
            icon="target"
            title={t('app.language')}
            label={locale.toUpperCase()}
            testId="language-toggle"
            onClick={() => {
              const next = locale === 'tr' ? 'en' : 'tr';
              module.locale = next;
              setLocale(next);
            }}
          />
          <ToolButton icon="warning" title={t('app.info')} testId="module-info" onClick={() => setInfoOpen(!infoOpen)} />
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            data-testid="project-file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                openFile(file);
              }
              event.target.value = '';
            }}
          />
        </div>
      </header>
      {status !== '' ? (
        <div className="nlp-toast" role="status" data-testid="app-status">
          {status}
        </div>
      ) : null}
      {capabilities ? (
        <aside className="nlp-info" role="dialog" aria-label={t('app.info')} data-testid="module-info-panel">
          <header>
            <strong>{t('app.info')}</strong>
            <ToolButton icon="noConnect" title={t('app.info.close')} onClick={() => setInfoOpen(false)} />
          </header>
          <p>{t('app.info.version', { version: capabilities.moduleVersion, schema: capabilities.schemaVersion })}</p>
          <p>{t('app.info.workers', { state: stateText(capabilities.workers) })}</p>
          <p>{t('app.info.webgl', { state: stateText(capabilities.viewer3d) })}</p>
          <strong>{t('app.info.experimental')}</strong>
          <ul>
            {capabilities.experimental.map((entry) => (
              <li key={entry}>
                <Badge tone="warn">{t('ui.experimental.short')}</Badge> {t(`app.cap.${entry}`)}
              </li>
            ))}
          </ul>
          <strong>{t('app.info.unsupported')}</strong>
          <ul>
            {capabilities.unsupported.map((entry) => (
              <li key={entry}>{t(`app.cap.${entry}`)}</li>
            ))}
          </ul>
          <p className="nl-hint">{t('app.info.note')}</p>
        </aside>
      ) : null}
      <main className="nlp-main">
        {workspace === 'schematic' ? <SchematicWorkspace module={module} locale={locale} focus={focus.schematic} onSave={save} /> : null}
        {workspace === 'pcb' ? <PcbWorkspace module={module} locale={locale} focus={focus.pcb} /> : null}
        {workspace === 'viewer' ? (
          <Suspense fallback={<p className="nl-hint nlp-loading">{t('ui.busy')}</p>}>
            <Viewer3DWorkspace module={module} locale={locale} resolveModelUrl={resolveTestModel} />
          </Suspense>
        ) : null}
        {workspace === 'check' ? (
          <DesignCheckWorkspace
            module={module}
            locale={locale}
            onNavigate={(target) => {
              setFocus((current) => ({ ...current, [target.workspace]: target.focus }));
              setWorkspace(target.workspace);
            }}
          />
        ) : null}
        {workspace === 'manufacturing' ? <ManufacturingWorkspace module={module} locale={locale} onSave={save} onSaveAll={saveAll} /> : null}
      </main>
    </div>
  );
}
