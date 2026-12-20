/**
 * Application commands shared by the menu bar, the toolbar and keyboard
 * shortcuts, so every entry point behaves identically.
 */
import { projectController } from './projectController';
import { simulationController } from './simulationController';
import { bridge, log, navigateSelection, openDialog, session, setGridVisible, setSelection, setWorkspace, setWorkspaceFullscreen, togglePanel, viewportBus } from './services';
import { panelOpen, reportDiagnostic, uiStore, WORKSPACES } from './stores';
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

/**
 * Puts the cursor into the search field of the left panel: the library search or the filter of
 * the project explorer, whichever tab is shown. The panel is opened first when it is folded.
 */
export function focusPanelSearch(): void {
  const state = uiStore.getState();
  if (state.screen !== 'workspace') return;
  if (!panelOpen(state, 'left')) togglePanel('left');
  const selector = `[data-testid="${state.leftTab === 'project' ? 'outline-filter' : 'library-search'}"]`;
  // After the panel has been rendered.
  window.setTimeout(() => {
    const field = document.querySelector<HTMLInputElement>(selector);
    field?.focus();
    field?.select();
  }, 0);
}

export const actions = {
  navigateBack: () => void navigateSelection(-1),
  navigateForward: () => void navigateSelection(1),
  focusSearch: focusPanelSearch,
  newProject: () => void projectController.requestNewProject(),
  openProject: () => void projectController.openProject(),
  circuitLibrary: () => openDialog({ kind: 'circuits' }),
  commandPalette: () => openDialog({ kind: 'command-palette' }),
  saveLayout: () => openDialog({ kind: 'save-layout' }),
  exportSchematicDrawing: () => openDialog({ kind: 'drawing-export', drawing: 'schematic' }),
  exportPcbDrawing: () => openDialog({ kind: 'drawing-export', drawing: 'pcb' }),
  save: () => void projectController.save(false),
  saveAs: () => void projectController.save(true),
  importProject: () => void projectController.importProject(),
  compareWithSaved: () => projectController.compareWithSaved(),
  compareWithFile: () => void projectController.compareWithFile(),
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
  duplicateSelection: () => viewportBus.emit({ type: 'edit', action: 'duplicate' }),
  rotateClockwise: () => viewportBus.emit({ type: 'edit', action: 'rotate-clockwise' }),
  rotateCounterClockwise: () => viewportBus.emit({ type: 'edit', action: 'rotate-counter-clockwise' }),
  selectAll: () => viewportBus.emit({ type: 'edit', action: 'select-all' }),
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

/**
 * The element that really received the key. Events leaving a shadow tree are
 * retargeted to the shadow host, so `event.target` alone would hide a text
 * field that lives inside a module surface.
 */
function originOf(event: KeyboardEvent): EventTarget | null {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  return path[0] ?? event.target;
}

/**
 * True when the key was pressed inside a module surface that manages its own
 * editing keys (`data-module-keys="own"`), such as the schematic and PCB editors.
 */
function insideOwnKeySurface(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  return path.some((node) => node instanceof HTMLElement && node.dataset.moduleKeys === 'own');
}

/** Global keyboard shortcuts. Returns true when the event was handled. */
export function handleShortcut(event: KeyboardEvent): boolean {
  const { screen, dialog, workspaceFullscreen } = uiStore.getState();
  const control = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const inWorkspace = screen === 'workspace';

  if (dialog) return false;
  // The command palette opens from everywhere, also from a text field (Ctrl+Shift+P as in other editors).
  if (control && !event.altKey && ((!event.shiftKey && key === 'k') || (event.shiftKey && key === 'p'))) return run(actions.commandPalette);
  if (event.key === 'F1') return run(actions.help);
  if (control && key === ',') return run(actions.settings);
  if (control && !event.shiftKey && key === 'n') return run(actions.newProject);
  if (control && !event.shiftKey && key === 'o') return run(actions.openProject);
  if (control && !event.shiftKey && key === 'l') return run(actions.circuitLibrary);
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
  const origin = originOf(event);
  const moduleOwnsKeys = insideOwnKeySurface(event);
  // Search of the left panel; an editor that has a search of its own keeps the key.
  if (control && !event.shiftKey && !event.altKey && key === 'f' && !moduleOwnsKeys) return run(actions.focusSearch);
  if (event.key === 'Escape') {
    if (workspaceFullscreen) return run(actions.toggleFullscreen);
    // A module surface cancels its own tools with Escape; the shell must not also drop the selection.
    if (!moduleOwnsKeys && !isEditable(origin) && uiStore.getState().selection) return run(actions.clearSelection);
    return false;
  }
  // Inside text fields the browser's own undo/redo and Delete must keep working.
  if (isEditable(origin)) return false;
  // A key the module already handled never reaches this point (it stops propagation);
  // `defaultPrevented` covers modules that only cancel the default action.
  if (event.defaultPrevented) return false;
  // Back and forward through the selections (the parts, nets and connections looked at before).
  if (event.altKey && !control && !event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !moduleOwnsKeys) {
    return run(event.key === 'ArrowLeft' ? actions.navigateBack : actions.navigateForward);
  }
  // Undo/redo is one project-wide history, so it works from every surface.
  if (control && !event.shiftKey && key === 'z') return run(actions.undo);
  if (control && (key === 'y' || (event.shiftKey && key === 'z'))) return run(actions.redo);
  // Delete belongs to the surface that has the focus: the module decides what it removes.
  if (event.key === 'Delete' && !moduleOwnsKeys) return run(actions.deleteSelection);
  return false;
}

function run(action: () => void): true {
  action();
  return true;
}
