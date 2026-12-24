/**
 * The commands of the application, registered in the command catalogue (commandCatalogue.ts).
 *
 * Every command runs an action the application already has (actions.ts, the project
 * controller, the session's validated commands, the 3D placement of the library); nothing here
 * edits the project directly. Commands are offered only where they can run: a command for the
 * selected part needs a selected part, the camera commands need the 3D bench.
 */
import type { Selection } from '@notreda/core/src/integration/moduleTypes';
import { VIEW_ORIENTATIONS, type ViewportTool } from '@notreda/core/src/integration/moduleApis';
import { LAYOUT_WORKSPACES, SETTINGS_LIMITS, type LayoutWorkspace, type SavedLayout } from '@notreda/core/src/shared/settings';
import type { Project, SimulationAnalysisType } from '@notreda/shared';
import { actions, dispatchSafely } from './actions';
import { CommandCatalogue, rememberCommand, type Command, type CommandCategory } from './commandCatalogue';
import { projectController } from './projectController';
import { exportHistoryCsv, historyStore } from './simulationHistory';
import {
  canNavigateSelection,
  canRequestPlacement,
  exchange,
  i18n,
  log,
  openDialog,
  registry,
  requestPlacement,
  resolveDefinition,
  session,
  setOrientation,
  setSelection,
  setWorkspace,
  setViewMode,
  showSimulationPanel,
  toggleFavorite,
  updateSettings,
} from './services';
import { openTool, toolsHere } from '../tools/registry';
import { isEditorWorkspace, isSimpleView, libraryStore, panelOpen, settingsStore, SIMULATION_PANELS, simulationStore, uiStore, WORKSPACES, type SimulationStatus, type WorkspaceId } from './stores';

export interface AppCommandContext {
  screen: 'welcome' | 'workspace';
  document: Project | null;
  workspace: WorkspaceId;
  /** The 3D bench is shown (design or simulation workspace). */
  laboratory: boolean;
  selection: Selection;
  canUndo: boolean;
  canRedo: boolean;
  simulation: SimulationStatus;
  /** A 3D view that can place library parts is mounted. */
  canPlace: boolean;
  layouts: readonly SavedLayout[];
}

export function commandContext(): AppCommandContext {
  const ui = uiStore.getState();
  const state = session.getState();
  const inWorkspace = ui.screen === 'workspace' && state.document !== null;
  return {
    screen: ui.screen,
    document: state.document,
    workspace: ui.workspace,
    laboratory: inWorkspace && (ui.workspace === 'design3d' || ui.workspace === 'simulation'),
    selection: ui.selection,
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    simulation: simulationStore.getState().status,
    canPlace: canRequestPlacement(),
    layouts: settingsStore.getState().settings.layouts,
  };
}

const t = (key: string, params?: Record<string, string | number>): string => i18n.tx(`commands.${key}`, params);

/** A command whose title and description come from the catalogue `commands.<key>` / `commands.<key>Hint`. */
function command(id: string, category: CommandCategory, key: string, run: () => void | Promise<unknown>, extra: Partial<Command> & { params?: Record<string, string | number> } = {}): Command {
  const { params, ...rest } = extra;
  return { id, category, title: t(key, params), description: t(`${key}Hint`, params), run, ...rest };
}

/* ------------------------------------------------------------------ */
/* Layouts (workspace presets)                                         */
/* ------------------------------------------------------------------ */

export interface LayoutSpec {
  workspace: WorkspaceId;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  bottomPanelOpen: boolean;
  leftPanelWidth?: number;
  rightPanelWidth?: number;
  bottomPanelHeight?: number;
}

export const BUILT_IN_LAYOUTS = ['design', 'simulation', 'electronics', 'focus'] as const;
export type BuiltInLayout = (typeof BUILT_IN_LAYOUTS)[number];

export function builtInLayout(id: BuiltInLayout, current: WorkspaceId): LayoutSpec {
  switch (id) {
    case 'design':
      return { workspace: 'design3d', leftPanelOpen: true, rightPanelOpen: true, bottomPanelOpen: false };
    case 'simulation':
      return { workspace: 'simulation', leftPanelOpen: false, rightPanelOpen: true, bottomPanelOpen: true };
    case 'electronics':
      return { workspace: 'schematic', leftPanelOpen: false, rightPanelOpen: false, bottomPanelOpen: true };
    case 'focus':
      return { workspace: current, leftPanelOpen: false, rightPanelOpen: false, bottomPanelOpen: false };
  }
}

/** Shows a workspace with its panels arranged as given. Panel choices of the 3D workspaces are remembered. */
export function applyLayout(layout: LayoutSpec): void {
  const editor = isEditorWorkspace(layout.workspace);
  const widths = {
    ...(layout.leftPanelWidth !== undefined ? { leftPanelWidth: layout.leftPanelWidth } : {}),
    ...(layout.rightPanelWidth !== undefined ? { rightPanelWidth: layout.rightPanelWidth } : {}),
    ...(layout.bottomPanelHeight !== undefined ? { bottomPanelHeight: layout.bottomPanelHeight } : {}),
  };
  uiStore.setState({
    workspace: layout.workspace,
    bottomPanelOpen: layout.bottomPanelOpen,
    ...(editor ? { editorLeftPanelOpen: layout.leftPanelOpen, editorRightPanelOpen: layout.rightPanelOpen } : { leftPanelOpen: layout.leftPanelOpen, rightPanelOpen: layout.rightPanelOpen, inspectorOpen: layout.rightPanelOpen }),
    ...widths,
  });
  if (!editor) void updateSettings({ ui: { leftPanelOpen: layout.leftPanelOpen, rightPanelOpen: layout.rightPanelOpen, ...widths } });
  else if (Object.keys(widths).length > 0) void updateSettings({ ui: widths });
}

/** The arrangement on screen now, as a layout to save. */
export function currentLayout(name: string): SavedLayout {
  const state = uiStore.getState();
  const workspace = (LAYOUT_WORKSPACES as readonly string[]).includes(state.workspace) ? (state.workspace as LayoutWorkspace) : 'design3d';
  return {
    name,
    workspace,
    leftPanelOpen: panelOpen(state, 'left'),
    rightPanelOpen: panelOpen(state, 'right'),
    bottomPanelOpen: state.bottomPanelOpen,
    leftPanelWidth: state.leftPanelWidth,
    rightPanelWidth: state.rightPanelWidth,
    bottomPanelHeight: state.bottomPanelHeight,
  };
}

/** Saves the arrangement on screen under a name; a layout of the same name is replaced, the oldest goes when the list is full. */
export function saveCurrentLayout(name: string): void {
  const layout = currentLayout(name.trim().slice(0, SETTINGS_LIMITS.layoutName));
  if (!layout.name) return;
  const others = settingsStore.getState().settings.layouts.filter((entry) => entry.name !== layout.name);
  void updateSettings({ layouts: [...others, layout].slice(-SETTINGS_LIMITS.layouts) });
}

export function deleteLayout(name: string): void {
  void updateSettings({ layouts: settingsStore.getState().settings.layouts.filter((entry) => entry.name !== name) });
}

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

export const commandCatalogue = new CommandCatalogue<AppCommandContext>();

const inWorkspace = (context: AppCommandContext): boolean => context.screen === 'workspace' && context.document !== null;

commandCatalogue.register('file', (context) => {
  const list: Command[] = [
    command('file.new', 'file', 'newProject', actions.newProject, { shortcut: 'Ctrl+N', keywords: ['create', 'oluştur'] }),
    command('file.open', 'file', 'openProject', actions.openProject, { shortcut: 'Ctrl+O' }),
    command('file.circuits', 'file', 'circuitLibrary', actions.circuitLibrary, { shortcut: 'Ctrl+L', keywords: ['örnek', 'eğitim', 'example'] }),
    command('app.settings', 'file', 'settings', actions.settings, { shortcut: 'Ctrl+,', keywords: ['tercih', 'preferences', 'dil', 'language'] }),
    command('app.exit', 'file', 'exit', actions.exit, { shortcut: 'Alt+F4', keywords: ['kapat', 'quit'] }),
  ];
  if (!inWorkspace(context)) return list;
  list.push(
    command('file.save', 'file', 'save', actions.save, { shortcut: 'Ctrl+S' }),
    command('file.save-as', 'file', 'saveAs', actions.saveAs, { shortcut: 'Ctrl+Shift+S' }),
    command('file.import', 'file', 'importProject', actions.importProject),
    command('file.compare-saved', 'file', 'compareSaved', actions.compareWithSaved, { keywords: ['fark', 'diff', 'değişiklik', 'changes'] }),
    command('file.compare-file', 'file', 'compareFile', actions.compareWithFile, { keywords: ['fark', 'diff', 'sürüm', 'version'] }),
    command('file.close', 'file', 'closeProject', actions.closeProject),
  );
  if (registry.getApi('@notreda/pcb-schematic')?.exportDrawing) {
    list.push(
      command('file.export-drawing:schematic', 'schematic', 'exportSchematic', actions.exportSchematicDrawing, { keywords: ['svg', 'pdf', 'yazdır', 'print', 'çizim', 'drawing', 'şema'] }),
      command('file.export-drawing:pcb', 'pcb', 'exportPcb', actions.exportPcbDrawing, { keywords: ['svg', 'pdf', 'yazdır', 'print', 'çizim', 'drawing', 'kart', 'board', 'delik', 'drill'] }),
    );
  }
  for (const format of exchange.listExporters()) {
    const name = format.label[i18n.getLanguage()] ?? format.label.tr ?? format.id;
    const category: CommandCategory = format.id.startsWith('pcb-') ? 'pcb' : format.id.startsWith('spice') ? 'simulation' : 'file';
    list.push(command(`file.export:${format.id}`, category, 'exportFormat', () => projectController.exportProject(format.id), { params: { format: name }, keywords: [format.extension, 'export', 'dışa aktar'] }));
  }
  return list;
});

commandCatalogue.register('edit', (context) => {
  if (!inWorkspace(context)) return [];
  const list: Command[] = [];
  if (context.canUndo) list.push(command('edit.undo', 'edit', 'undo', actions.undo, { shortcut: 'Ctrl+Z' }));
  if (context.canRedo) list.push(command('edit.redo', 'edit', 'redo', actions.redo, { shortcut: 'Ctrl+Y' }));
  const selection = context.selection;
  if (selection && selection.kind !== 'net') list.push(command('edit.delete', 'edit', 'deleteSelection', actions.deleteSelection, { shortcut: 'Del', keywords: ['kaldır', 'remove'] }));
  if (selection) list.push(command('edit.clear-selection', 'edit', 'clearSelection', actions.clearSelection, { shortcut: 'Esc' }));
  if (context.laboratory && selection?.kind === 'component') {
    list.push(
      command('edit.duplicate', 'component', 'duplicate', actions.duplicateSelection, { shortcut: 'Ctrl+D', keywords: ['kopya', 'copy'] }),
      command('edit.rotate-cw', 'component', 'rotateClockwise', actions.rotateClockwise, { shortcut: 'R', keywords: ['çevir', 'turn'] }),
      command('edit.rotate-ccw', 'component', 'rotateCounterClockwise', actions.rotateCounterClockwise, { shortcut: 'Shift+R', keywords: ['çevir', 'turn'] }),
    );
  }
  if (context.laboratory) list.push(command('edit.select-all', 'edit', 'selectAll', actions.selectAll, { shortcut: 'Ctrl+A' }));
  if (canNavigateSelection(-1)) list.push(command('navigate.back', 'view', 'navigateBack', actions.navigateBack, { shortcut: 'Alt+←', keywords: ['geri', 'önceki', 'previous', 'seçim'] }));
  if (canNavigateSelection(1)) list.push(command('navigate.forward', 'view', 'navigateForward', actions.navigateForward, { shortcut: 'Alt+→', keywords: ['ileri', 'sonraki', 'next', 'seçim'] }));
  list.push(
    command('project.rename', 'edit', 'renameProject', actions.renameProject, { keywords: ['ad', 'name'] }),
    command('project.validate', 'schematic', 'validateProject', actions.validate, { keywords: ['erc', 'drc', 'kural', 'rule', 'doğrula', 'check'] }),
  );
  return list;
});

commandCatalogue.register('view', (context) => {
  if (!inWorkspace(context)) return [];
  const list: Command[] = [
    command('view.panel-left', 'view', 'toggleLeft', actions.toggleLeftPanel, { shortcut: 'Ctrl+B', keywords: ['kütüphane', 'library', 'gezgin', 'explorer'] }),
    command('view.panel-right', 'view', 'toggleRight', actions.toggleRightPanel, { shortcut: 'Ctrl+Alt+B', keywords: ['özellik', 'inspector'] }),
    command('view.panel-bottom', 'view', 'toggleBottom', actions.toggleBottomPanel, { shortcut: 'Ctrl+J', keywords: ['mesaj', 'hata', 'messages'] }),
    command('view.fullscreen', 'view', 'fullscreen', actions.toggleFullscreen, { shortcut: 'F11' }),
    isSimpleView()
      ? command('view.mode-full', 'view', 'viewFull', () => setViewMode('full'), { keywords: ['uzman', 'expert', 'ayrıntı', 'detailed', 'mod'] })
      : command('view.mode-simple', 'view', 'viewSimple', () => setViewMode('simple'), { keywords: ['basit', 'kolay', 'sade', 'easy', 'mod'] }),
    command('view.search', 'view', 'focusSearch', actions.focusSearch, { shortcut: 'Ctrl+F', keywords: ['ara', 'bul', 'find', 'search', 'filtre', 'filter', 'gezgin', 'explorer'] }),
  ];
  if (context.laboratory) {
    list.push(
      command('view.grid', 'view', 'grid', actions.toggleGrid),
      command('view.zoom-in', 'view', 'zoomIn', actions.zoomIn, { keywords: ['zoom'] }),
      command('view.zoom-out', 'view', 'zoomOut', actions.zoomOut, { keywords: ['zoom'] }),
      command('view.zoom-fit', 'view', 'zoomFit', actions.zoomToFit, { keywords: ['zoom', 'fit'] }),
    );
    for (const orientation of VIEW_ORIENTATIONS) {
      list.push(command(`view.orientation:${orientation}`, 'view', 'orientation', () => setOrientation(orientation), { params: { orientation: t(`orientations.${orientation}`) }, keywords: ['kamera', 'camera', orientation] }));
    }
  }
  return list;
});

commandCatalogue.register('workspace', (context) => {
  if (!inWorkspace(context)) return [];
  const list: Command[] = [];
  WORKSPACES.forEach((workspace, index) => {
    if (workspace === context.workspace) return;
    const category: CommandCategory = workspace === 'schematic' ? 'schematic' : workspace === 'pcb' || workspace === 'pcb3d' ? 'pcb' : workspace === 'simulation' ? 'simulation' : 'workspace';
    list.push(command(`workspace.${workspace}`, category, 'workspace', () => setWorkspace(workspace), { params: { workspace: i18n.tx(`workspaces.${workspace}`) }, shortcut: `Ctrl+${index + 1}` }));
  });
  for (const preset of BUILT_IN_LAYOUTS) {
    list.push(command(`layout.preset:${preset}`, 'workspace', 'layoutPreset', () => applyLayout(builtInLayout(preset, context.workspace)), { params: { name: t(`presets.${preset}`) }, keywords: ['preset', 'layout', 'yerleşim', 'düzen', 'panel'] }));
  }
  context.layouts.forEach((layout, index) => {
    list.push(
      command(`layout.saved:${index}`, 'workspace', 'layoutSaved', () => applyLayout(layout), { params: { name: layout.name }, keywords: ['preset', 'layout', 'yerleşim', 'düzen'] }),
      command(`layout.delete:${index}`, 'workspace', 'deleteLayout', () => deleteLayout(layout.name), { params: { name: layout.name }, searchOnly: true }),
    );
  });
  list.push(command('layout.save', 'workspace', 'saveLayout', () => openDialog({ kind: 'save-layout' }), { keywords: ['preset', 'layout', 'yerleşim', 'düzen', 'kaydet'] }));
  return list;
});

/** Words a part is found by: its reference, its name, its part identifier and its parameter values. */
function componentKeywords(project: Project, componentId: string): string[] {
  const component = project.components.find((candidate) => candidate.id === componentId);
  if (!component) return [];
  const definition = resolveDefinition(component.definitionId);
  const values = Object.values(component.parameters).filter((value): value is number | string => typeof value === 'number' || typeof value === 'string');
  return [component.reference, component.definitionId, definition?.name.en ?? '', definition?.category ?? '', ...values.map(String)];
}

commandCatalogue.register('components', (context) => {
  if (!inWorkspace(context) || !context.document) return [];
  const project = context.document;
  const language = i18n.getLanguage();
  const list: Command[] = project.components.map((component) => {
    const definition = resolveDefinition(component.definitionId);
    const name = definition?.name[language] ?? definition?.name.tr ?? component.definitionId;
    return command(
      `component.find:${component.id}`,
      'component',
      'findComponent',
      () => {
        setSelection({ kind: 'component', id: component.id });
        const state = uiStore.getState();
        if (!panelOpen(state, 'right')) actions.toggleRightPanel();
      },
      { params: { reference: component.reference, name }, keywords: componentKeywords(project, component.id), searchOnly: true },
    );
  });
  if (context.selection?.kind === 'component') {
    list.push(
      command('component.properties', 'component', 'showProperties', () => {
        if (!panelOpen(uiStore.getState(), 'right')) actions.toggleRightPanel();
      }),
    );
  }
  return list;
});

/** One command per part of the library, built once per library and language. */
let placementCache: { definitions: unknown; language: string; commands: Command[] } | null = null;

commandCatalogue.register('library', (context) => {
  if (!context.laboratory || !context.canPlace) return [];
  const { definitions } = libraryStore.getState();
  const language = i18n.getLanguage();
  if (!placementCache || placementCache.definitions !== definitions || placementCache.language !== language) {
    placementCache = {
      definitions,
      language,
      commands: definitions.map((definition) =>
        command(
          `component.place:${definition.id}`,
          'component',
          'placeComponent',
          () => {
            if (!requestPlacement(definition.id)) log('warn', 'commands', `Placement of ${definition.id} was refused by the 3D view`);
          },
          { params: { name: definition.name[language] ?? definition.name.tr, id: definition.id }, keywords: [definition.id, definition.category, definition.name.en ?? ''], searchOnly: true },
        ),
      ),
    };
  }
  return placementCache.commands;
});

const ANALYSES: readonly SimulationAnalysisType[] = ['dc-operating-point', 'transient', 'ac-sweep', 'dc-sweep', 'interactive'];

commandCatalogue.register('simulation', (context) => {
  if (!inWorkspace(context) || context.simulation === 'unavailable' || !context.document) return [];
  const list: Command[] = [];
  const running = context.simulation === 'running';
  const paused = context.simulation === 'paused';
  if (paused) list.push(command('simulation.resume', 'simulation', 'resumeSimulation', actions.startSimulation));
  else if (!running) list.push(command('simulation.run', 'simulation', 'runSimulation', actions.startSimulation, { keywords: ['başlat', 'start', 'çalıştır'] }));
  if (running) list.push(command('simulation.pause', 'simulation', 'pauseSimulation', actions.pauseSimulation));
  if (running || paused) list.push(command('simulation.stop', 'simulation', 'stopSimulation', actions.stopSimulation));
  if (!running && !paused) {
    const current = context.document.settings.simulation.analysis;
    for (const analysis of ANALYSES) {
      if (analysis === current) continue;
      list.push(
        command(
          `simulation.analysis:${analysis}`,
          'simulation',
          'setAnalysis',
          () => {
            dispatchSafely(() => session.dispatch({ type: 'project/update-settings', simulation: { analysis } }));
          },
          { params: { analysis: i18n.tx(`analyses.${analysis}`, undefined, analysis) }, keywords: ['analiz', 'analysis', analysis] },
        ),
      );
    }
  }
  for (const panel of SIMULATION_PANELS) {
    list.push(
      command(`simulation.panel:${panel}`, 'simulation', 'showPanel', () => showSimulationPanel(panel), {
        params: { panel: t(`panels.${panel}`) },
        keywords: ['panel', 'sekme', 'tab', panel],
        searchOnly: true,
      }),
    );
  }
  return list;
});

/** The tools of the 3D bench with the key each one has there. */
const BENCH_TOOLS: readonly { tool: ViewportTool; label: string; shortcut?: string }[] = [
  { tool: 'select', label: 'viewport.toolSelect', shortcut: 'S' },
  { tool: 'move', label: 'viewport.toolMove', shortcut: 'T' },
  { tool: 'rotate', label: 'viewport.toolRotate', shortcut: 'D' },
  { tool: 'wire', label: 'viewport.toolWire', shortcut: 'K' },
  { tool: 'pan', label: 'viewport.toolPan' },
  { tool: 'orbit', label: 'viewport.toolOrbit' },
];

commandCatalogue.register('bench-tools', (context) => {
  if (!context.laboratory || !context.canPlace) return [];
  const current = uiStore.getState().tool;
  return BENCH_TOOLS.filter(({ tool }) => tool !== current).map(({ tool, label, shortcut }) =>
    command(`view.tool:${tool}`, 'view', 'benchTool', () => uiStore.setState({ tool }), { params: { tool: i18n.tx(label) }, ...(shortcut ? { shortcut } : {}), keywords: ['araç', 'tool', tool] }),
  );
});

/** The simulation history of the project (diagnostics panel); available without the simulation module too. */
commandCatalogue.register('history', (context) => {
  if (!inWorkspace(context)) return [];
  const list: Command[] = [
    command('simulation.history', 'simulation', 'showHistory', () => uiStore.setState({ bottomTab: 'history', bottomPanelOpen: true }), {
      keywords: ['geçmiş', 'history', 'karşılaştır', 'compare', 'çalışma', 'run', 'ölçüm'],
    }),
  ];
  if (historyStore.getState().runs.length > 0) {
    list.push(command('simulation.history-export', 'simulation', 'exportHistory', () => exportHistoryCsv(), { keywords: ['csv', 'geçmiş', 'history', 'export', 'dışa aktar'] }));
  }
  return list;
});

/** The tools (`renderer/tools/registry.tsx`): the same table fills the tools sheet and the menu. */
commandCatalogue.register('tools', (context) => {
  const open = inWorkspace(context) && context.document !== null;
  const pick = (pair: readonly [string, string]): string => (i18n.getLanguage() === 'en' ? pair[1] : pair[0]);
  return toolsHere().filter((tool) => open || tool.anytime).map((tool) => ({
    id: `tools.${tool.id}`,
    category: 'tools' as const,
    title: pick(tool.title),
    description: pick(tool.text),
    keywords: tool.keywords ?? [],
    run: () => openTool(tool.id),
  }));
});

commandCatalogue.register('help', () => [
  command('help.contents', 'help', 'help', actions.help, { shortcut: 'F1' }),
  command('help.shortcuts', 'help', 'shortcuts', actions.shortcuts, { keywords: ['klavye', 'keyboard', 'kısayol'] }),
  command('help.modules', 'help', 'modules', actions.moduleManager, { keywords: ['modül', 'module'] }),
  command('help.logs', 'help', 'logs', actions.openLogFolder, { keywords: ['günlük', 'log'] }),
  command('help.licenses', 'help', 'licenses', actions.licenses),
  command('help.about', 'help', 'about', actions.about, { keywords: ['sürüm', 'version'] }),
]);

/* ------------------------------------------------------------------ */
/* Running                                                             */
/* ------------------------------------------------------------------ */

/** Category labels in the language of the interface (also searched). */
export function categoryLabels(): Record<CommandCategory, string> {
  return {
    file: t('category.file'),
    edit: t('category.edit'),
    view: t('category.view'),
    workspace: t('category.workspace'),
    component: t('category.component'),
    simulation: t('category.simulation'),
    schematic: t('category.schematic'),
    pcb: t('category.pcb'),
  tools: t('category.tools'),
    help: t('category.help'),
  };
}

/** The commands that can run now. */
export function availableCommands(): Command[] {
  return commandCatalogue.list(commandContext(), (provider, error) => log('warn', 'commands', `${provider}: ${error instanceof Error ? error.message : String(error)}`));
}

/** Runs a command and remembers it as recently used. */
export function runCommand(entry: Command): void {
  void updateSettings({ recentCommands: rememberCommand(settingsStore.getState().settings.recentCommands, entry.id, SETTINGS_LIMITS.recentCommands) });
  try {
    const result = entry.run();
    if (result instanceof Promise) result.catch((error: unknown) => log('warn', 'commands', `${entry.id}: ${error instanceof Error ? error.message : String(error)}`));
  } catch (error) {
    log('warn', 'commands', `${entry.id}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Runs the available command with this id; false when it is not available now. */
export function runCommandById(id: string): boolean {
  const entry = commandCatalogue.find(commandContext(), id);
  if (!entry) return false;
  runCommand(entry);
  return true;
}

/* ------------------------------------------------------------------ */
/* Context menus                                                       */
/* ------------------------------------------------------------------ */

export interface ContextMenuEntry {
  id: string;
  label: string;
  shortcut?: string;
  /** A dot of this colour before the text. */
  swatch?: string;
  run(): void;
}

/**
 * The actions of the context menu of an object in the project explorer. The object is selected
 * first; each action is then the same command as in the menus and the palette.
 */
export function contextMenuEntries(target: NonNullable<Selection>): ContextMenuEntry[] {
  const select = (): void => setSelection(target);
  const entries: ContextMenuEntry[] = [
    { id: 'select', label: t(target.kind === 'net' ? 'contextMenu.selectNet' : 'contextMenu.select'), run: select },
  ];
  const ids = target.kind === 'component' ? ['component.properties', 'edit.rotate-cw', 'edit.rotate-ccw', 'edit.duplicate', 'edit.delete'] : target.kind === 'wire' ? ['edit.delete'] : [];
  // The commands as they would be offered with the object selected.
  const context: AppCommandContext = { ...commandContext(), selection: target };
  for (const id of ids) {
    const entry = commandCatalogue.find(context, id);
    if (!entry) continue;
    entries.push({
      id,
      label: entry.title,
      ...(entry.shortcut ? { shortcut: entry.shortcut } : {}),
      run: () => {
        select();
        runCommand(entry);
      },
    });
  }
  return entries;
}

/**
 * The actions of the context menu of a part of the library: placing it on the bench (the same
 * command as in the palette) and keeping it among the favourites.
 */
export function libraryContextMenuEntries(definitionId: string): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];
  const place = commandCatalogue.find(commandContext(), `component.place:${definitionId}`);
  if (place) entries.push({ id: 'place', label: t('contextMenu.place'), run: () => runCommand(place) });
  const favorite = settingsStore.getState().settings.favorites.includes(definitionId);
  entries.push({ id: 'favorite', label: t(favorite ? 'contextMenu.removeFavorite' : 'contextMenu.addFavorite'), run: () => toggleFavorite(definitionId) });
  return entries;
}

/** Opens the command palette (also from the menu). */
export function openCommandPalette(): void {
  if (uiStore.getState().dialog) return;
  openDialog({ kind: 'command-palette' });
}

