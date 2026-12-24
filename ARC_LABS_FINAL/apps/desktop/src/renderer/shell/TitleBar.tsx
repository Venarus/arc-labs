import { useMemo } from 'react';
import { actions } from '../app/actions';
import { useSession, useSimpleView, useStore, useT } from '../app/hooks';
import { applyLayout, BUILT_IN_LAYOUTS, builtInLayout } from '../app/commands';
import { projectController } from '../app/projectController';
import { exchange, setViewMode, setWorkspace } from '../app/services';
import { catalogStore, panelOpen, settingsStore, uiStore, WORKSPACES } from '../app/stores';
import { GROUP_TITLES, openTool, TOOL_GROUPS, toolsHere } from '../tools/registry';
import { BrandMark } from '../ui/icons';
import { MenuBar, type MenuDefinition, type MenuEntry } from '../ui/Menu';
import { startTour } from './Tour';

const separator: MenuEntry = { kind: 'separator' };

function AppMenuBar() {
  const { t, tx, language } = useT();
  const hasDocument = useSession((state) => state.document !== null);
  const canUndo = useSession((state) => state.canUndo);
  const canRedo = useSession((state) => state.canRedo);
  const undoLabel = useSession((state) => state.undoLabel);
  const redoLabel = useSession((state) => state.redoLabel);
  const recents = useStore(catalogStore, (state) => state.recents);
  const leftOpen = useStore(uiStore, (state) => panelOpen(state, 'left'));
  const rightOpen = useStore(uiStore, (state) => panelOpen(state, 'right'));
  const bottomOpen = useStore(uiStore, (state) => state.bottomPanelOpen);
  const workspace = useStore(uiStore, (state) => state.workspace);
  const gridVisible = useStore(uiStore, (state) => state.gridVisible);
  const selectionKind = useStore(uiStore, (state) => state.selection?.kind ?? null);
  const simple = useSimpleView();
  const layouts = useStore(settingsStore, (state) => state.settings.layouts);

  const menus = useMemo<MenuDefinition[]>(() => {
    const item = (id: string, label: string, onSelect: () => void, extra: Partial<Extract<MenuEntry, { kind: 'item' }>> = {}): MenuEntry => ({
      kind: 'item',
      id,
      label,
      onSelect,
      ...extra,
    });
    const history = (base: string, label: string | null): string => (label ? `${base}: ${tx(`history.${label}`, undefined, label)}` : base);
    // Turning and duplicating are edits of the 3D bench: the editors of the other workspaces have their own.
    const laboratory = workspace === 'design3d' || workspace === 'simulation';

    const recentEntries: MenuEntry[] =
      recents.length > 0
        ? [
            { kind: 'heading', label: t('menu.recentProjects') },
            ...recents.slice(0, 6).map((recent) =>
              item(`recent-${recent.id}`, `${recent.name} — ${recent.fileName}`, () => void projectController.openRecent(recent.id), { disabled: !recent.exists }),
            ),
            separator,
          ]
        : [];
    const exportEntries: MenuEntry[] = exchange
      .listExporters()
      .map((format) => item(`export-${format.id}`, format.label[language] ?? format.label.tr, () => void projectController.exportProject(format.id), { disabled: !hasDocument }));

    return [
      {
        id: 'file',
        label: t('menu.file'),
        entries: [
          item('new', t('menu.newProject'), actions.newProject, { shortcut: 'Ctrl+N' }),
          item('open', t('menu.openProject'), actions.openProject, { shortcut: 'Ctrl+O' }),
          item('circuits', t('menu.circuitLibrary'), actions.circuitLibrary, { shortcut: 'Ctrl+L' }),
          separator,
          ...recentEntries,
          item('save', t('menu.save'), actions.save, { shortcut: 'Ctrl+S', disabled: !hasDocument }),
          item('save-as', t('menu.saveAs'), actions.saveAs, { shortcut: 'Ctrl+Shift+S', disabled: !hasDocument }),
          separator,
          item('import', t('menu.importProject'), actions.importProject),
          item('compare-saved', t('menu.compareSaved'), actions.compareWithSaved, { disabled: !hasDocument }),
          item('compare-file', t('menu.compareFile'), actions.compareWithFile, { disabled: !hasDocument }),
          { kind: 'heading', label: t('menu.exportProject') },
          ...exportEntries,
          item('export-drawing-schematic', t('menu.exportSchematicDrawing'), actions.exportSchematicDrawing, { disabled: !hasDocument }),
          item('export-drawing-pcb', t('menu.exportPcbDrawing'), actions.exportPcbDrawing, { disabled: !hasDocument }),
          separator,
          item('close', t('menu.closeProject'), actions.closeProject, { disabled: !hasDocument }),
          item('settings', t('menu.settings'), actions.settings, { shortcut: 'Ctrl+,' }),
          separator,
          item('exit', t('menu.exit'), actions.exit, { shortcut: 'Alt+F4' }),
        ],
      },
      {
        id: 'edit',
        label: t('menu.edit'),
        entries: [
          item('undo', history(t('menu.undo'), undoLabel), actions.undo, { shortcut: 'Ctrl+Z', disabled: !canUndo }),
          item('redo', history(t('menu.redo'), redoLabel), actions.redo, { shortcut: 'Ctrl+Y', disabled: !canRedo }),
          separator,
          item('duplicate', t('menu.duplicateSelection'), actions.duplicateSelection, { shortcut: 'Ctrl+D', disabled: !laboratory || selectionKind !== 'component' }),
          item('rotate-clockwise', t('menu.rotateClockwise'), actions.rotateClockwise, { shortcut: 'R', disabled: !laboratory || selectionKind !== 'component' }),
          item('rotate-counter-clockwise', t('menu.rotateCounterClockwise'), actions.rotateCounterClockwise, { shortcut: 'Shift+R', disabled: !laboratory || selectionKind !== 'component' }),
          separator,
          item('select-all', t('menu.selectAll'), actions.selectAll, { shortcut: 'Ctrl+A', disabled: !laboratory || !hasDocument }),
          item('delete', t('menu.deleteSelection'), actions.deleteSelection, { shortcut: 'Del', disabled: selectionKind === null || selectionKind === 'net' }),
          item('deselect', t('menu.clearSelection'), actions.clearSelection, { shortcut: 'Esc', disabled: selectionKind === null }),
          separator,
          item('rename', t('menu.renameProject'), actions.renameProject, { disabled: !hasDocument }),
        ],
      },
      {
        id: 'view',
        label: t('menu.view'),
        entries: [
          item('view-simple', t('status.viewSimpleLong'), () => setViewMode('simple'), { checked: simple }),
          item('view-full', t('status.viewFullLong'), () => setViewMode('full'), { checked: !simple }),
          separator,
          item('panel-left', t('menu.componentPanel'), actions.toggleLeftPanel, { shortcut: 'Ctrl+B', checked: leftOpen }),
          item('panel-right', t('menu.propertiesPanel'), actions.toggleRightPanel, { shortcut: 'Ctrl+Alt+B', checked: rightOpen }),
          item('panel-bottom', t('menu.diagnosticsPanel'), actions.toggleBottomPanel, { shortcut: 'Ctrl+J', checked: bottomOpen }),
          separator,
          ...WORKSPACES.map((id, index) => item(`workspace-${id}`, t(`workspaces.${id}`), () => setWorkspace(id), { shortcut: `Ctrl+${index + 1}`, checked: workspace === id })),
          separator,
          item('zoom-in', t('menu.zoomIn'), actions.zoomIn),
          item('zoom-out', t('menu.zoomOut'), actions.zoomOut),
          item('zoom-fit', t('menu.zoomToFit'), actions.zoomToFit),
          item('grid', t('menu.showGrid'), actions.toggleGrid, { checked: gridVisible }),
          separator,
          item('fullscreen', t('menu.fullscreenWorkspace'), actions.toggleFullscreen, { shortcut: 'F11' }),
          separator,
          item('command-palette', t('menu.commandPalette'), actions.commandPalette, { shortcut: 'Ctrl+K' }),
          { kind: 'heading', label: tx('commands.category.workspace') },
          ...BUILT_IN_LAYOUTS.map((preset) => item(`layout-${preset}`, tx(`commands.presets.${preset}`), () => applyLayout(builtInLayout(preset, workspace)), { disabled: !hasDocument })),
          ...layouts.map((layout, index) => item(`layout-saved-${index}`, layout.name, () => applyLayout(layout), { disabled: !hasDocument })),
          item('save-layout', t('menu.saveLayout'), actions.saveLayout, { disabled: !hasDocument }),
        ],
      },
      {
        id: 'tools',
        label: t('menu.tools'),
        entries: [
          ...TOOL_GROUPS.flatMap((group): MenuEntry[] => {
            const tools = toolsHere().filter((tool) => tool.group === group);
            const word = (pair: readonly [string, string]): string => (language === 'en' ? pair[1] : pair[0]);
            if (tools.length === 0) return [];
            return [{ kind: 'heading', label: word(GROUP_TITLES[group]) }, ...tools.map((tool) => item(`tool-${tool.id}`, word(tool.title), () => openTool(tool.id), { disabled: !hasDocument }))];
          }),
          separator,
          item('validate', t('menu.validateProject'), actions.validate, { disabled: !hasDocument }),
          item('modules', t('menu.moduleManager'), actions.moduleManager),
          separator,
          item('logs', t('menu.openLogFolder'), actions.openLogFolder),
        ],
      },
      {
        id: 'help',
        label: t('menu.help'),
        entries: [
          item('help', t('menu.helpContents'), actions.help, { shortcut: 'F1' }),
          item('shortcuts', t('menu.shortcuts'), actions.shortcuts),
          item('tour', t('menu.tour'), startTour, { disabled: !hasDocument }),
          separator,
          item('licenses', t('menu.licenses'), actions.licenses),
          item('about', t('menu.about'), actions.about),
        ],
      },
    ];
  }, [t, tx, language, hasDocument, canUndo, canRedo, undoLabel, redoLabel, recents, leftOpen, rightOpen, bottomOpen, workspace, gridVisible, selectionKind, layouts, simple]);

  return <MenuBar menus={menus} />;
}

/** Custom title bar: brand, application menus and the document title. The native window buttons overlay its right edge. */
export function TitleBar() {
  const { t } = useT();
  const screen = useStore(uiStore, (state) => state.screen);
  const fullscreen = useStore(uiStore, (state) => state.workspaceFullscreen);
  const name = useSession((state) => state.document?.name ?? null);
  const dirty = useSession((state) => state.dirty);
  if (fullscreen) return null;
  return (
    <header className="nl-titlebar">
      <div className="nl-titlebar__left">
        <div className="nl-titlebar__brand">
          <BrandMark size={17} />
          <span className="nl-wordmark">
            ARC <span>Labs</span>
          </span>
        </div>
        {screen === 'workspace' && <AppMenuBar />}
      </div>
      <div className="nl-titlebar__title" data-testid="titlebar-title">
        {screen === 'workspace' && name && (
          <>
            <span className="nl-titlebar__name">{name}</span>
            {dirty && <span className="nl-titlebar__dirty" role="img" aria-label={t('status.unsaved')} data-tip={t('status.unsaved')} />}
          </>
        )}
      </div>
      <div className="nl-titlebar__controls" aria-hidden="true" />
    </header>
  );
}
