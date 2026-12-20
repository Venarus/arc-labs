/**
 * Project lifecycle: create, open, save, close, import/export, validation,
 * autosave and crash recovery. File access happens in the main process; the
 * renderer only holds the document and an opaque file handle.
 */
import { createEmptyProject } from '../../core/project/factory';
import type { ValidationIssue } from '../../core/validation/projectValidator';
import type { Project } from '../../shared/contract/types';
import type { OpenedProject } from '../../shared/ipc';
import { toErrorInfo, type Result } from '../../shared/result';
import type { AppSettings } from '../../shared/settings';
import { validateInWorker } from '../workers/validationClient';
import { bridge, closeDialog, exchange, i18n, libraryResolver, log, openDialog, refreshRecents, session, setSelection, showError } from './services';
import {
  appInfoStore,
  clearDiagnostics,
  EMPTY_FILE_STATE,
  fileStore,
  libraryStore,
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

/** Replaces the session content with a freshly loaded document. */
function adopt(opened: OpenedProject, options: { dirty?: boolean; message: string }): void {
  const previous = fileStore.getState().handle;
  if (previous && previous !== opened.handle) bridge.project.release(previous);
  session.load(opened.document, options.dirty ? { dirty: true } : {});
  fileStore.setState({ ...EMPTY_FILE_STATE, handle: opened.handle, filePath: opened.filePath, fileName: opened.fileName });
  setSelection(null);
  uiStore.setState({ screen: 'workspace', leftTab: opened.document.components.length > 0 && !libraryStore.getState().available ? 'project' : 'library' });
  reportIssues(opened.issues);
  reportDiagnostic('info', 'project', options.message);
  if (opened.migratedFrom) reportDiagnostic('warning', 'project', i18n.t('messages.projectMigrated', { from: opened.migratedFrom }));
  if (opened.filePath) void refreshRecents();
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
    const document = createEmptyProject({ name, description, appVersion: appVersion() });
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
    uiStore.setState({ screen: 'welcome', workspaceFullscreen: false });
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

  async exportProject(formatId: string): Promise<void> {
    const document = session.getDocument();
    const format = exchange.getExporter(formatId);
    if (!document || !format) return;
    try {
      const content = format.export(document, { appVersion: appVersion(), resolver: libraryResolver });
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
      const clean = report.errorCount === 0 && report.warningCount === 0;
      reportDiagnostic(
        'info',
        'validation',
        clean ? i18n.t('messages.validationClean') : i18n.t('messages.validationSummary', { errors: report.errorCount, warnings: report.warningCount }),
        `${Math.round(durationMs)} ms`,
      );
      uiStore.setState({ bottomPanelOpen: true, bottomTab: report.errorCount > 0 ? 'errors' : report.warningCount > 0 ? 'warnings' : 'messages' });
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
