/**
 * Project lifecycle: create, open, save, close, import/export, validation,
 * autosave and crash recovery. File access happens in the main process; the
 * renderer only holds the document and an opaque file handle.
 */
import { compareProjects } from '@notreda/core/src/core/project/compare';
import { localize, refreshEmbeddedDefinitions, type DefinitionRefreshResult } from '@notreda/core/src/core/project/definitions';
import { createEmptyProject } from '@notreda/core/src/core/project/factory';
import type { ValidationIssue } from '@notreda/core/src/core/validation/projectValidator';
import type { Project } from '@notreda/shared';
import type { OpenedProject } from '@notreda/core/src/shared/ipc';
import { toErrorInfo, type Result } from '@notreda/core/src/shared/result';
import type { AppSettings } from '@notreda/core/src/shared/settings';
import { circuitText } from '../../integration/circuitTexts';
import { validateInWorker } from '../workers/validationClient';
import { loadProjectFromText } from '@notreda/core/src/core/project/serialization';
import { bridge, closeDialog, exchange, i18n, libraryResolver, log, openDialog, refreshRecents, registry, session, setSelection, showError, showNotice } from './services';
import {
  appInfoStore,
  clearDiagnostics,
  EMPTY_FILE_STATE,
  fileStore,
  isSimpleView,
  libraryStore,
  markDiagnostics,
  reportDiagnostic,
  settingsStore,
  uiStore,
  type UnsavedChoice,
} from './stores';

const appVersion = (): string => appInfoStore.getState().info?.version ?? __APP_VERSION__;

function localizeIssue(issue: ValidationIssue): string {
  return i18n.tx(`validation.${issue.code}`, { ...issue.params, path: issue.path }, issue.code);
}

function reportIssues(issues: readonly ValidationIssue[]): void {
  clearDiagnostics((entry) => entry.source === 'validation');
  for (const issue of issues) {
    reportDiagnostic(issue.severity === 'error' ? 'error' : issue.severity === 'warning' ? 'warning' : 'info', 'validation', localizeIssue(issue), issue.path);
  }
}

/**
 * Runs the rule checks of the schematic and PCB module on the open project and lists the
 * findings with the validation results. Without the module nothing is reported: the shell
 * has no rule check of its own to put in its place.
 */
async function designRuleFindings(document: Project): Promise<{ errors: number; warnings: number }> {
  const count = { errors: 0, warnings: 0 };
  const check = registry.getApi('@notreda/pcb-schematic')?.runDesignRuleCheck;
  if (!check || session.getDocument() !== document) return count;
  try {
    const violations = await check(document);
    // The document changed while the check ran: these findings describe a circuit that no longer exists.
    if (session.getDocument() !== document) return count;
    for (const violation of violations) {
      const scope = violation.code.startsWith('DRC/') ? 'validation.drcIssue' : 'validation.ercIssue';
      if (violation.severity === 'error') count.errors += 1;
      else if (violation.severity === 'warning') count.warnings += 1;
      reportDiagnostic(violation.severity, 'validation', i18n.t(scope, { detail: violation.message }), violation.code);
    }
  } catch (error) {
    count.warnings += 1;
    reportDiagnostic('warning', 'validation', i18n.t('validation.designCheckFailed', { reason: error instanceof Error ? error.message : String(error) }));
  }
  return count;
}

function askUnsaved(name: string): Promise<UnsavedChoice> {
  return new Promise((resolve) => {
    openDialog({
      kind: 'unsaved',
      name,
      resolve: (choice) => {
        closeDialog();
        resolve(choice);
      },
    });
  });
}

/** Names of component definitions for a message, at most six of them written out. */
function definitionNames(document: Project, ids: readonly string[]): string {
  const language = i18n.getLanguage();
  const names = ids.map((id) => {
    const definition = libraryResolver(id) ?? document.definitions?.find((candidate) => candidate.id === id);
    return definition ? localize(definition.name, language) : id;
  });
  return names.length > 6 ? `${names.slice(0, 6).join(', ')} (+${names.length - 6})` : names.join(', ');
}

/** A circuit of the library with the name and the description of the language of the interface. */
function nameInLanguage(document: Project, circuitId: string): Project {
  const language = i18n.getLanguage();
  if (language === 'tr') return document;
  const name = circuitText.title({ id: circuitId, title: document.name }, language);
  const { metadata } = document;
  if (metadata?.description === undefined) return { ...document, name };
  return { ...document, name, metadata: { ...metadata, description: circuitText.summary({ id: circuitId, summary: metadata.description }, language) } };
}

/** Tells the user which definition snapshots of the opened file were refreshed and which were kept. */
function reportDefinitionRefresh(document: Project, refresh: DefinitionRefreshResult): void {
  if (refresh.refreshed.length > 0) {
    reportDiagnostic('info', 'project', i18n.t('messages.definitionsRefreshed', { names: definitionNames(document, refresh.refreshed) }));
  }
  if (refresh.kept.length > 0) {
    reportDiagnostic('info', 'project', i18n.t('messages.definitionsKept', { names: definitionNames(document, refresh.kept.map((entry) => entry.id)) }));
  }
}

/**
 * The document whose definition snapshots wait for the component library: a project that was
 * opened before the library was there (a file passed on the command line) is refreshed as soon
 * as the library arrives, provided nothing was edited in between.
 */
let awaitingLibrary: Project | null = null;

/** Replaces the session content with a freshly loaded document. */
function adopt(opened: OpenedProject, options: { dirty?: boolean; message: string }): void {
  const previous = fileStore.getState().handle;
  if (previous && previous !== opened.handle) bridge.project.release(previous);
  // A file of an earlier version carries the component definitions of that version. Where the
  // library has a newer one that cannot change the circuit, the project is opened with it.
  const refresh = refreshEmbeddedDefinitions(opened.document, libraryResolver);
  session.load(refresh.project, options.dirty ? { dirty: true } : {});
  // Snapshots the library does not know yet (the library or an expansion package is still loading)
  // are looked at again when the library changes.
  awaitingLibrary = (refresh.project.definitions ?? []).some((definition) => !libraryResolver(definition.id)) ? refresh.project : null;
  fileStore.setState({ ...EMPTY_FILE_STATE, handle: opened.handle, filePath: opened.filePath, fileName: opened.fileName });
  setSelection(null);
  // A tool that was open on the start page has done its work there.
  if (uiStore.getState().screen === 'welcome') uiStore.setState({ benchCard: null });
  uiStore.setState({ screen: 'workspace', leftTab: opened.document.components.length > 0 && !libraryStore.getState().available && !isSimpleView() ? 'project' : 'library' });
  markDiagnostics('projectMark');
  reportIssues(opened.issues);
  reportDiagnostic('info', 'project', options.message);
  if (opened.migratedFrom) reportDiagnostic('warning', 'project', i18n.t('messages.projectMigrated', { from: opened.migratedFrom }));
  reportDefinitionRefresh(refresh.project, refresh);
  if (opened.filePath) void refreshRecents();
}

/** The library arrived or grew: refresh the snapshots of a document that was opened before it. */
function refreshAwaitingDocument(): void {
  const waiting = awaitingLibrary;
  if (!waiting) return;
  const state = session.getState();
  // Another document, or the user already worked on this one: its history is not thrown away.
  if (state.document !== waiting || state.canUndo || state.canRedo) {
    awaitingLibrary = null;
    return;
  }
  const refresh = refreshEmbeddedDefinitions(waiting, libraryResolver);
  if (refresh.project === waiting) return;
  session.load(refresh.project, state.dirty ? { dirty: true } : {});
  awaitingLibrary = refresh.project;
  reportDefinitionRefresh(refresh.project, refresh);
}

async function adoptResult(result: Result<OpenedProject | null>, describeMessage: (name: string) => string, dirty = false): Promise<boolean> {
  if (!result.ok) {
    showError(result.error, 'project');
    return false;
  }
  if (!result.value) return false;
  adopt(result.value, { dirty, message: describeMessage(result.value.document.name) });
  return true;
}

export const projectController = {
  /** The bench of somebody else, shared with this window: whoever asked for it has been asked about unsaved work. */
  adoptShared(document: Project): void {
    const { benchCard } = uiStore.getState();
    adopt({ handle: null, document, filePath: null, fileName: null, issues: [] }, { dirty: true, message: i18n.t('messages.circuitOpened', { name: document.name }) });
    uiStore.setState({ benchCard });
  },

  /**
   * Guards operations that would discard the open document. Resolves true
   * when it is safe to continue (saved, deliberately discarded or clean).
   */
  async confirmDiscardChanges(): Promise<boolean> {
    const { document, dirty } = session.getState();
    if (!document || !dirty) return true;
    const choice = await askUnsaved(document.name);
    if (choice === 'cancel') return false;
    if (choice === 'save') return projectController.save();
    await bridge.recovery.discard(document.id);
    return true;
  },

  async requestNewProject(): Promise<void> {
    if (await projectController.confirmDiscardChanges()) openDialog({ kind: 'new-project' });
  },

  createProject(name: string, description: string): void {
    const empty = createEmptyProject({ name, description, appVersion: appVersion() });
    // In the simple view a new circuit runs live, as on a real bench: buttons and knobs answer while it runs.
    const document: Project = isSimpleView() ? { ...empty, settings: { ...empty.settings, simulation: { ...empty.settings.simulation, analysis: 'interactive' } } } : empty;
    adopt({ handle: null, document, filePath: null, fileName: null, issues: [] }, { message: i18n.t('messages.projectCreated', { name: document.name }) });
  },

  async openProject(): Promise<void> {
    if (!(await projectController.confirmDiscardChanges())) return;
    await adoptResult(await bridge.project.open(), (name) => i18n.t('messages.projectOpened', { name }));
  },

  async openRecent(recentId: string): Promise<void> {
    if (!(await projectController.confirmDiscardChanges())) return;
    await adoptResult(await bridge.project.openRecent(recentId), (name) => i18n.t('messages.projectOpened', { name }));
  },

  async openPending(token: string): Promise<void> {
    if (!(await projectController.confirmDiscardChanges())) return;
    await adoptResult(await bridge.project.openPending(token), (name) => i18n.t('messages.projectOpened', { name }));
  },

  async openSample(sampleId: string): Promise<void> {
    if (!(await projectController.confirmDiscardChanges())) return;
    await adoptResult(await bridge.samples.open(sampleId), (name) => i18n.t('messages.sampleOpened', { name }));
  },

  /**
   * Opens a circuit of the educational library as an unsaved copy. Resolves true when it was opened.
   * `ask: false` leaves the open document without a question (the copy of the last lesson); `prepare`
   * changes the circuit before it is shown (a puzzle takes parts out).
   */
  async openCircuit(circuitId: string, { ask = true, prepare }: { ask?: boolean; prepare?: (project: Project) => Project } = {}): Promise<boolean> {
    if (ask && !(await projectController.confirmDiscardChanges())) return false;
    const opened = await bridge.circuits.open(circuitId);
    if (!opened.ok) return adoptResult(opened, (name) => i18n.t('messages.circuitOpened', { name }));
    const circuit = nameInLanguage(opened.value.document, circuitId);
    adopt({ ...opened.value, document: prepare ? prepare(circuit) : circuit }, { message: i18n.t('messages.circuitOpened', { name: circuit.name }) });
    return true;
  },

  /** Opens a document that came with something else (homework), as an unsaved copy. */
  async openDocument(document: Project): Promise<boolean> {
    if (!(await projectController.confirmDiscardChanges())) return false;
    adopt({ handle: null, document, filePath: null, fileName: null, issues: [] }, { dirty: true, message: i18n.t('messages.circuitOpened', { name: document.name }) });
    return true;
  },

  /** Saves the document. Resolves true only when the file was actually written. */
  async save(saveAs = false): Promise<boolean> {
    const document = session.getDocument();
    if (!document) return false;
    const file = fileStore.getState();
    fileStore.setState({ saveState: 'saving' });
    const result = await bridge.project.save({ handle: file.handle, document, saveAs });
    if (!result.ok) {
      fileStore.setState({ saveState: 'error' });
      showError(result.error, 'project');
      return false;
    }
    if (!result.value) {
      fileStore.setState({ saveState: 'idle' });
      return false;
    }
    // Edits made while the write was in flight keep the session dirty: only the written document counts as saved.
    session.markSaved(document);
    if (file.handle && file.handle !== result.value.handle) bridge.project.release(file.handle);
    fileStore.setState({
      handle: result.value.handle,
      filePath: result.value.filePath,
      fileName: result.value.fileName,
      saveState: 'idle',
      lastSavedAt: result.value.savedAt,
    });
    reportDiagnostic('info', 'project', i18n.t('messages.projectSaved', { path: result.value.filePath }));
    void refreshRecents();
    return true;
  },

  async closeProject(): Promise<boolean> {
    const document = session.getDocument();
    if (!document) return true;
    if (!(await projectController.confirmDiscardChanges())) return false;
    const { handle } = fileStore.getState();
    if (handle) bridge.project.release(handle);
    session.close();
    fileStore.setState(EMPTY_FILE_STATE);
    setSelection(null);
    uiStore.setState({ screen: 'welcome', workspaceFullscreen: false, benchCard: null });
    reportDiagnostic('info', 'project', i18n.t('messages.projectClosed', { name: document.name }));
    return true;
  },

  async importProject(): Promise<void> {
    if (!(await projectController.confirmDiscardChanges())) return;
    const extensions = [...new Set(exchange.listImporters().flatMap((format) => format.extensions))];
    const picked = await bridge.project.importFile(extensions);
    if (!picked.ok) {
      showError(picked.error, 'import');
      return;
    }
    if (!picked.value) return;
    const importer = exchange.findImporterForExtension(picked.value.extension);
    if (!importer) {
      showError({ code: 'FILE_TYPE_UNSUPPORTED', message: `No importer for .${picked.value.extension}` }, 'import');
      return;
    }
    try {
      const loaded = importer.import(picked.value.text, { appVersion: appVersion(), resolver: libraryResolver });
      adopt(
        { handle: null, document: loaded.project, filePath: null, fileName: null, issues: loaded.report.integrityIssues, ...(loaded.migratedFrom ? { migratedFrom: loaded.migratedFrom } : {}) },
        { dirty: true, message: i18n.t('messages.imported', { name: loaded.project.name }) },
      );
    } catch (error) {
      showError(toErrorInfo(error), 'import');
    }
  },

  /** Shows what changed in the open project since it was last saved. */
  compareWithSaved(): void {
    const document = session.getDocument();
    if (!document) return;
    const saved = session.getSavedDocument();
    if (!saved) {
      showNotice(i18n.t('compare.title'), i18n.t('compare.noSaved'));
      return;
    }
    openDialog({ kind: 'compare', comparison: compareProjects(saved, document), before: saved, beforeLabel: i18n.t('compare.savedVersion'), afterLabel: i18n.t('compare.currentVersion') });
  },

  /** Compares the open project with a project file the user chooses; the file is read, not opened. */
  async compareWithFile(): Promise<void> {
    const document = session.getDocument();
    if (!document) return;
    const picked = await bridge.project.readForCompare();
    if (!picked.ok) {
      showError(picked.error, 'compare');
      return;
    }
    if (!picked.value) return;
    try {
      const loaded = loadProjectFromText(picked.value.text, { resolver: libraryResolver });
      // The open project may have changed while the dialog was open.
      const current = session.getDocument();
      if (!current) return;
      openDialog({ kind: 'compare', comparison: compareProjects(loaded.project, current), before: loaded.project, beforeLabel: picked.value.fileName, afterLabel: i18n.t('compare.currentVersion') });
    } catch (error) {
      showError(toErrorInfo(error), 'compare');
    }
  },

  async exportProject(formatId: string): Promise<void> {
    const document = session.getDocument();
    const format = exchange.getExporter(formatId);
    if (!document || !format) return;
    try {
      const content = await format.export(document, { appVersion: appVersion(), resolver: libraryResolver });
      const result = await bridge.project.exportFile({
        suggestedName: document.name,
        extension: format.extension,
        formatLabel: format.label[i18n.getLanguage()] ?? format.label.tr,
        content,
      });
      if (!result.ok) showError(result.error, 'export');
      else if (result.value) reportDiagnostic('info', 'project', i18n.t('messages.exported', { path: result.value.filePath }));
    } catch (error) {
      showError({ code: 'MODULE_ERROR', message: error instanceof Error ? error.message : String(error) }, 'export');
    }
  },

  /** Full schema and integrity validation in a background thread; results go to the diagnostics panel. */
  async validate(): Promise<void> {
    const document = session.getDocument();
    if (!document) return;
    try {
      const { report, durationMs } = await validateInWorker(document, libraryStore.getState().definitions);
      clearDiagnostics((entry) => entry.source === 'validation');
      for (const issue of report.schemaIssues) {
        reportDiagnostic('error', 'validation', i18n.t('validation.schemaIssue', { detail: `${issue.path || '/'}: ${issue.message}` }));
      }
      for (const issue of report.integrityIssues) {
        reportDiagnostic(issue.severity === 'error' ? 'error' : issue.severity === 'warning' ? 'warning' : 'info', 'validation', localizeIssue(issue), issue.path);
      }
      // The electrical rules of the schematic and the design rules of the board belong to the same verdict.
      const design = await designRuleFindings(document);
      const errorCount = report.errorCount + design.errors;
      const warningCount = report.warningCount + design.warnings;
      const clean = errorCount === 0 && warningCount === 0;
      reportDiagnostic(
        'info',
        'validation',
        clean ? i18n.t('messages.validationClean') : i18n.t('messages.validationSummary', { errors: errorCount, warnings: warningCount }),
        `${Math.round(durationMs)} ms`,
      );
      uiStore.setState({ bottomPanelOpen: true, bottomTab: errorCount > 0 ? 'errors' : warningCount > 0 ? 'warnings' : 'messages' });
    } catch (error) {
      showError({ code: 'UNKNOWN', message: error instanceof Error ? error.message : String(error) }, 'validation');
    }
  },

  async recover(recoveryId: string): Promise<void> {
    const result = await bridge.recovery.read(recoveryId);
    closeDialog();
    await adoptResult(result, (name) => i18n.t('messages.projectRecovered', { name }), true);
  },

  async discardRecovery(recoveryId: string): Promise<void> {
    await bridge.recovery.discard(recoveryId);
  },
};

/* ------------------------------------------------------------------ */
/* Autosave                                                            */
/* ------------------------------------------------------------------ */

let autosaveTimer: ReturnType<typeof setInterval> | undefined;
let autosaveKey = '';
let lastSnapshot: Project | null = null;
let autosaveBusy = false;

/**
 * One autosave pass. A recovery snapshot of unsaved work is written to the
 * application data folder; optionally the saved project file is updated too.
 * Nothing happens while the document is clean or unchanged since the last pass.
 */
export async function runAutosave(): Promise<void> {
  const { document, dirty } = session.getState();
  if (!document || !dirty || document === lastSnapshot || autosaveBusy) return;
  autosaveBusy = true;
  try {
    const { handle } = fileStore.getState();
    const settings = settingsStore.getState().settings;
    if (settings.autosave.saveToProjectFile && handle) {
      const saved = await bridge.project.save({ handle, document, saveAs: false, silent: true });
      if (saved.ok && saved.value) {
        session.markSaved(document);
        lastSnapshot = document;
        fileStore.setState({ lastSavedAt: saved.value.savedAt });
        reportDiagnostic('info', 'project', i18n.t('messages.autosaved', { path: saved.value.filePath }));
        return;
      }
    }
    const written = await bridge.recovery.write({ handle, document });
    if (written.ok) {
      lastSnapshot = document;
      fileStore.setState({ lastRecoveryAt: written.value.savedAt });
      log('info', 'autosave', 'Recovery snapshot written');
    } else {
      reportDiagnostic('warning', 'project', i18n.t('messages.recoveryFailed', { reason: i18n.tx(`errors.${written.error.code}`) }), written.error.message);
    }
  } finally {
    autosaveBusy = false;
  }
}

function configureAutosave(settings: AppSettings): void {
  const key = `${settings.autosave.enabled}:${settings.autosave.intervalSeconds}`;
  if (key === autosaveKey) return;
  autosaveKey = key;
  clearInterval(autosaveTimer);
  autosaveTimer = settings.autosave.enabled ? setInterval(() => void runAutosave(), settings.autosave.intervalSeconds * 1000) : undefined;
}

/** Wires the controller to the session, the settings and the main process. Called once at startup. */
export function initializeProjectController(): void {
  configureAutosave(settingsStore.getState().settings);
  settingsStore.subscribe(() => configureAutosave(settingsStore.getState().settings));

  let lastDirty: boolean | null = null;
  let lastTitle: string | null = null;
  const syncDocumentState = (): void => {
    const { document, dirty } = session.getState();
    const title = document?.name ?? '';
    if (dirty === lastDirty && title === lastTitle) return;
    lastDirty = dirty;
    lastTitle = title;
    bridge.app.setDocumentState({ dirty, title });
  };
  session.subscribe(syncDocumentState);
  syncDocumentState();
  libraryStore.subscribe(refreshAwaitingDocument);

  // Put away or closed without a word, as a browser does it: what is on the bench is kept at once.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && settingsStore.getState().settings.autosave.enabled) void runAutosave();
  });

  // The window is closing: unsaved work must be saved or deliberately discarded first.
  bridge.app.onCloseRequested(() => {
    void projectController.confirmDiscardChanges().then((proceed) => {
      if (proceed) bridge.app.confirmClose();
    });
  });
  bridge.app.onOpenFileRequested((token) => void projectController.openPending(token));
  bridge.window.onFullScreenChanged((fullScreen) => {
    if (!fullScreen && uiStore.getState().workspaceFullscreen) uiStore.setState({ workspaceFullscreen: false });
  });
}

/** Offers recovery snapshots left behind by an unclean exit. */
export async function checkForRecovery(): Promise<void> {
  const result = await bridge.recovery.list();
  if (result.ok && result.value.length > 0) openDialog({ kind: 'recovery', entries: result.value });
}
