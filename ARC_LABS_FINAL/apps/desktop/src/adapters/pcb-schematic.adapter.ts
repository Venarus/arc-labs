/**
 * @notreda/pcb-schematic inside the application: schematic editor, PCB editor, 3D PCB view,
 * rule checks, manufacturing export and vector drawings of the schematic and the board.
 *
 * The editors work on the one circuit of the project. They hold a projection of the core
 * document, their edits become commands of the core, and nothing electrical is stored twice
 * (integration/eda). The parts they offer are the parts of the application's component library.
 */
import type { DesignRuleViolation } from '@notreda/core/src/integration/moduleApis';
import type { NotredaModule } from '@notreda/core/src/integration/moduleTypes';
import { exportKicad, exportManufacturing, kicadArchive, type ExportFile, type ManufacturingPackage, type WorkerLike } from '@notreda/pcb-schematic';
import pcbSchematicPackage from '@notreda/pcb-schematic/package.json';
import EngineWorker from '@notreda/pcb-schematic/workers/engine.worker?worker';
import { CONTRACT_VERSION } from '@notreda/shared';
import { expansionFootprint } from '../integration/components/libraryCatalog';
import { ownAssetUrl } from '../integration/ownParts/picture';
import { ownFootprint } from '../integration/ownParts/store';
import { createEdaId } from '../integration/eda/ids';
import { describeBoard, setBoardSource } from '../integration/eda/boardInfo';
import { EdaService } from '../integration/eda/service';
import { createLiveSchematic } from '../integration/eda/liveSchematic';
import type { EdaSurfaceHost, EdaSurfaceKind, EdaView } from '../integration/eda/surface';
import { actions } from '../renderer/app/actions';
import { installEdaProbe } from '../renderer/app/e2eEdaProbe';
import { bridge, i18n, resolveDefinition, session, setSelection, setWorkspace, showError, showNotice, updateSettings } from '../renderer/app/services';
import { libraryStore, reportDiagnostic, settingsStore, uiStore } from '../renderer/app/stores';

let service: EdaService | null = null;
const cleanups: (() => void)[] = [];

const WORKSPACE_OF: Record<EdaSurfaceKind, 'schematic' | 'pcb' | 'pcb3d'> = { schematic: 'schematic', pcb: 'pcb', pcb3d: 'pcb3d' };
const language = (): 'tr' | 'en' => (i18n.getLanguage() === 'en' ? 'en' : 'tr');

function fileParts(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return { stem: name, extension: 'txt' };
  return { stem: name.slice(0, dot), extension: name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'txt' };
}

let shownView: EdaView = { simple: true, paper: 'light' };
/** The part of the settings the editors follow, as one object that changes only with them. */
function currentView(): EdaView {
  const { mode, schematicPaper } = settingsStore.getState().settings.ui;
  const simple = mode === 'simple';
  if (shownView.simple !== simple || shownView.paper !== schematicPaper) shownView = { simple, paper: schematicPaper };
  return shownView;
}

const surfaceHost: EdaSurfaceHost = {
  view: currentView,
  subscribeView: (listener) => settingsStore.subscribe(listener),
  setPaper: (schematicPaper) => void updateSettings({ ui: { schematicPaper } }),
  simulation: createLiveSchematic(),
  locale: language,
  subscribeLocale: (listener) => i18n.subscribe(listener),
  async save(target) {
    const { stem, extension } = fileParts(target.name);
    const result = await bridge.project.exportFile({ suggestedName: stem, extension, formatLabel: target.name, content: target.content });
    if (!result.ok) showError(result.error, 'export');
    else if (result.value) reportDiagnostic('info', 'project', i18n.t('messages.exported', { path: result.value.filePath }));
  },
  assetUrl: (relativePath) => ownAssetUrl(relativePath, session.getDocument()?.definitions ?? []) ?? new URL(`module-assets/${relativePath}`, document.baseURI).toString(),
  quality: () => settingsStore.getState().settings.viewport.quality,
  showWorkspace: (kind) => setWorkspace(WORKSPACE_OF[kind]),
};

/** The manufacturing package of the board as it is now, computed in this thread for the export menu. */
function manufacturingPackage(active: EdaService): ManufacturingPackage {
  const project = active.sync();
  if (!project) throw new Error(language() === 'en' ? 'No project is open.' : 'Açık proje yok.');
  return exportManufacturing(project, active.module.footprints, active.module.symbols, { zip: true, locale: language() });
}

function fileOfKind(pack: ManufacturingPackage, kind: ExportFile['kind']): string {
  const file = pack.files.find((entry) => entry.kind === kind);
  if (!file) throw new Error(language() === 'en' ? 'The board has nothing to export for this file yet.' : 'Kartta bu dosya için dışa aktarılacak içerik henüz yok.');
  return file.content;
}

const adapter: NotredaModule<'@notreda/pcb-schematic'> = {
  manifest: {
    id: '@notreda/pcb-schematic',
    version: pcbSchematicPackage.version,
    contractVersion: CONTRACT_VERSION,
    displayName: { tr: 'Şematik ve PCB', en: 'Schematic and PCB' },
    capabilities: ['schematic.editor', 'pcb.editor', 'pcb.view3d', 'pcb.drc', 'pcb.routing', 'pcb.manufacturing-export', 'pcb.drawing-export'],
  },
  activate(context) {
    const active = new EdaService(
      {
        getDocument: session.getDocument,
        subscribe: session.subscribe,
        dispatch: (command) => session.dispatch(command),
        undo: () => {
          actions.undo();
          return true;
        },
        redo: () => {
          actions.redo();
          return true;
        },
        history: () => {
          const state = session.getState();
          return { canUndo: state.canUndo, canRedo: state.canRedo };
        },
        resolve: resolveDefinition,
        definitions: () => libraryStore.getState().definitions,
        footprint: (id) => expansionFootprint(id) ?? ownFootprint(id, session.getDocument()?.definitions),
        createId: createEdaId,
        locale: language,
        getSelection: () => uiStore.getState().selection,
        setSelection,
        subscribeSelection: (listener) => {
          let last = uiStore.getState().selection;
          return uiStore.subscribe(() => {
            const selection = uiStore.getState().selection;
            if (selection !== last) {
              last = selection;
              listener();
            }
          });
        },
        notify: (notice) => {
          if (notice.severity === 'info') reportDiagnostic('info', 'module', notice.message, notice.details);
          else showNotice(language() === 'en' ? 'Schematic and PCB' : 'Şematik ve PCB', notice.message, notice.details);
        },
      },
      // A DOM worker has what the engine client needs (postMessage, terminate, onmessage, onerror).
      { workerFactory: () => new EngineWorker() as unknown as WorkerLike },
    );
    service = active;
    // Test builds only: lets the end-to-end tests compare what the editors hold with the project.
    if (__NOTREDA_E2E__) installEdaProbe(active);

    // New definitions of the component library reach the editors when they are next used.
    let definitions = libraryStore.getState().definitions;
    cleanups.push(
      libraryStore.subscribe(() => {
        const next = libraryStore.getState().definitions;
        if (next !== definitions) {
          definitions = next;
          active.libraryChanged();
        }
      }),
      i18n.subscribe(() => active.setLocale(language())),
      context.exchange.registerExporter({
        id: 'pcb-manufacturing-zip',
        label: { tr: 'PCB üretim paketi (Gerber, Excellon, BOM, yerleşim)', en: 'PCB manufacturing package (Gerber, Excellon, BOM, placement)' },
        extension: 'zip',
        export: () => {
          const pack = manufacturingPackage(active);
          if (!pack.zip) throw new Error('The manufacturing package could not be archived');
          // The archive contains the export report with its status and every open issue; nothing is hidden.
          for (const blocker of pack.report.blockers) reportDiagnostic('warning', 'module', blocker);
          return pack.zip;
        },
      }),
    );
    context.exchange.registerExporter({
      id: 'pcb-bom-csv',
      label: { tr: 'PCB malzeme listesi (BOM)', en: 'PCB bill of materials (BOM)' },
      extension: 'csv',
      export: () => fileOfKind(manufacturingPackage(active), 'bom'),
    });
    context.exchange.registerExporter({
      id: 'pcb-pick-place-csv',
      label: { tr: 'PCB yerleşim dosyası (pick-and-place)', en: 'PCB placement file (pick-and-place)' },
      extension: 'csv',
      export: () => fileOfKind(manufacturingPackage(active), 'pick_place'),
    });

    setBoardSource(() => {
      const project = active.sync();
      return project ? describeBoard(project, active.module.footprints) : null;
    });
    context.exchange.registerExporter({
      id: 'kicad-project',
      label: { tr: 'KiCad projesi (şema ve kart, .zip)', en: 'KiCad project (schematic and board, .zip)' },
      extension: 'zip',
      export: () => {
        const project = active.sync();
        if (!project) throw new Error(language() === 'en' ? 'No project is open.' : 'Açık proje yok.');
        const result = exportKicad(project, active.module.footprints, active.module.symbols, { locale: language() });
        for (const note of result.notes) reportDiagnostic('info', 'module', `KiCad: ${note}`);
        return kicadArchive(result);
      },
    });

    const mount = async (container: HTMLElement, kind: EdaSurfaceKind) => {
      // The editors and their stylesheet are loaded when a workspace is first opened.
      const { mountEdaSurface } = await import('../integration/eda/surface');
      return mountEdaSurface(container, kind, active, surfaceHost);
    };
    return {
      createSchematicEditor: (container) => mount(container, 'schematic'),
      createPcbEditor: (container) => mount(container, 'pcb'),
      createPcb3DView: (container) => mount(container, 'pcb3d'),
      describeDrawing: () => active.describeDrawing(),
      /** Drawings are made in this thread: the renderers write SVG text, which takes milliseconds. */
      exportDrawing(request) {
        const result = active.exportDrawing(request);
        return {
          kind: result.kind,
          pages: result.pages.map((page) => ({ name: page.name, svg: page.svg, width: page.width, height: page.height, scale: page.scale })),
          warnings: result.warnings,
        };
      },
      /**
       * Electrical rules of the schematic (codes "ERC/…") and, once the board holds footprints,
       * the design rules of the PCB (codes "DRC/…"). A board nobody has started is not checked:
       * its findings would only say that nothing has been designed yet.
       */
      async runDesignRuleCheck() {
        const violations: DesignRuleViolation[] = [];
        const project = active.sync();
        const boardStarted = project !== null && project.pcb.footprints.length > 0;
        const erc = active.runErc();
        for (const violation of erc?.violations ?? []) {
          const component = violation.objects.find((object) => object.kind === 'component' || object.kind === 'pin');
          // Two findings are notes rather than warnings for a circuit on the bench: a battery circuit
          // needs no ground symbol (the simulation says which node it takes as reference), and a part
          // without a footprint only matters once a board is being designed.
          const note = violation.severity === 'warning' && (violation.ruleId === 'ERC_NO_GROUND_NET' || (violation.ruleId === 'ERC_MISSING_FOOTPRINT' && !boardStarted));
          violations.push({ severity: note ? 'info' : violation.severity, code: `ERC/${violation.ruleId}`, message: violation.message, ...(component ? { componentId: component.id } : {}) });
        }
        if (boardStarted) {
          const drc = await active.runDrc();
          for (const violation of drc?.violations ?? []) {
            violations.push({
              severity: violation.severity,
              code: `DRC/${violation.ruleId}`,
              message: violation.message,
              ...(violation.location ? { position: { x: violation.location.x, y: violation.location.y } } : {}),
            });
          }
        }
        return violations;
      },
    };
  },
  deactivate() {
    for (const cleanup of cleanups.splice(0)) cleanup();
    service?.dispose();
    service = null;
  },
};

export default adapter;
