/**
 * Application commands shared by the menu bar, the toolbar and keyboard
 * shortcuts, so every entry point behaves identically.
 */
import { projectController } from './projectController';
import { simulationController } from './simulationController';
import { bridge, log, openDialog, session, setGridVisible, setSelection, setWorkspace, setWorkspaceFullscreen, togglePanel, viewportBus } from './services';
import { reportDiagnostic, uiStore, WORKSPACES } from './stores';
import { i18n } from './services';

/** Runs a session command and reports rejected commands instead of throwing into the UI. */
export function dispatchSafely(run: () => unknown): boolean {
  try {
    run();
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    reportDiagnostic('warning', 'project', i18n.t('messages.commandRejected', { reason }));
    log('warn', 'command', reason);
    return false;
  }
}

export function deleteSelection(): void {
  const { selection } = uiStore.getState();
  if (!selection || !session.getDocument() || selection.kind === 'net') return;
  const done = dispatchSafely(() =>
    session.dispatch(selection.kind === 'component' ? { type: 'component/remove', componentId: selection.id } : { type: 'connectivity/remove-wire', wireId: selection.id }),
  );
  if (done) setSelection(null);
}

export const actions = {
  newProject: () => void projectController.requestNewProject(),
  openProject: () => void projectController.openProject(),
  save: () => void projectController.save(false),
  saveAs: () => void projectController.save(true),
  importProject: () => void projectController.importProject(),
  closeProject: () => void projectController.closeProject(),
  exit: () => bridge.app.quit(),
  undo: () => {
    if (session.undo()) reconcileSelection();
  },
  redo: () => {
    if (session.redo()) reconcileSelection();
  },
  deleteSelection,
  clearSelection: () => setSelection(null),
  renameProject: () => openDialog({ kind: 'rename-project' }),
  toggleLeftPanel: () => togglePanel('left'),
  toggleRightPanel: () => togglePanel('right'),
  toggleBottomPanel: () => togglePanel('bottom'),
  toggleFullscreen: () => void setWorkspaceFullscreen(!uiStore.getState().workspaceFullscreen),
  toggleGrid: () => setGridVisible(!uiStore.getState().gridVisible),
  zoomIn: () => viewportBus.emit({ type: 'zoom', direction: 'in' }),
  zoomOut: () => viewportBus.emit({ type: 'zoom', direction: 'out' }),
  zoomToFit: () => viewportBus.emit({ type: 'fit' }),
  validate: () => void projectController.validate(),
  moduleManager: () => openDialog({ kind: 'modules' }),
  openLogFolder: () => void bridge.log.openFolder(),
  settings: () => openDialog({ kind: 'settings' }),
  help: () => openDialog({ kind: 'help' }),
  shortcuts: () => openDialog({ kind: 'shortcuts' }),
  licenses: () => openDialog({ kind: 'licenses' }),
  about: () => openDialog({ kind: 'about' }),
  startSimulation: () => simulationController.start(),
  pauseSimulation: () => simulationController.pause(),
  stopSimulation: () => simulationController.stop(),
};

/** After undo/redo the selected object may no longer exist. */
function reconcileSelection(): void {
  const { selection } = uiStore.getState();
  const document = session.getDocument();
  if (!selection || !document) return;
  const exists =
    selection.kind === 'component'
      ? document.components.some((component) => component.id === selection.id)
      : selection.kind === 'wire'
        ? document.wires.some((wire) => wire.id === selection.id)
        : document.nets.some((net) => net.id === selection.id);
  if (!exists) setSelection(null);
}

const isEditable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** Global keyboard shortcuts. Returns true when the event was handled. */
export function handleShortcut(event: KeyboardEvent): boolean {
  const { screen, dialog, workspaceFullscreen } = uiStore.getState();
  const control = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const inWorkspace = screen === 'workspace';

  if (dialog) return false;
  if (event.key === 'F1') return run(actions.help);
  if (control && key === ',') return run(actions.settings);
  if (control && !event.shiftKey && key === 'n') return run(actions.newProject);
  if (control && !event.shiftKey && key === 'o') return run(actions.openProject);
  if (!inWorkspace) return false;

  if (control && key === 's') return run(event.shiftKey ? actions.saveAs : actions.save);
  if (control && !event.shiftKey && key === 'b') return run(event.altKey ? actions.toggleRightPanel : actions.toggleLeftPanel);
  if (control && !event.shiftKey && key === 'j') return run(actions.toggleBottomPanel);
  if (event.key === 'F11') return run(actions.toggleFullscreen);
  if (control && /^[1-5]$/.test(event.key)) {
    const workspace = WORKSPACES[Number(event.key) - 1];
    if (workspace) setWorkspace(workspace);
    return true;
  }
  if (event.key === 'Escape') {
    if (workspaceFullscreen) return run(actions.toggleFullscreen);
    if (!isEditable(event.target) && uiStore.getState().selection) return run(actions.clearSelection);
    return false;
  }
  // Inside text fields the browser's own undo/redo and Delete must keep working.
  if (isEditable(event.target)) return false;
  if (control && !event.shiftKey && key === 'z') return run(actions.undo);
  if (control && (key === 'y' || (event.shiftKey && key === 'z'))) return run(actions.redo);
  if (event.key === 'Delete') return run(actions.deleteSelection);
  return false;
}

function run(action: () => void): true {
  action();
  return true;
}
