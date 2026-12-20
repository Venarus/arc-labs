import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ErcResult } from '../../erc/erc';
import type { PcbSchematicModule } from '../../integration/module';
import type { SchematicTool } from '../../schematic/controller';
import { addSheet, deleteItems, duplicateItems, removeSheet, transformItems, type TransformKind } from '../../schematic/operations';
import type { SchematicMarker } from '../../schematic/render';
import { SchematicEditor, type SchematicEditorHandle } from '../../schematic/SchematicEditor';
import type { EditCommand } from '../../shared/commands';
import type { Id, SelectionItem } from '../../shared/types';
import { useModuleHistory, useModuleProject, useModuleSelection, useStatusMessage, type FocusRequest } from '../hooks';
import { Badge, Field, Icon, Panel, ToolButton, ToolSeparator, useTranslator } from '../kit';
import type { SaveTarget } from '../panels/ExportPanel';
import { NetlistPanel } from '../panels/NetlistPanel';
import { SchematicProperties } from '../panels/SchematicProperties';
import { SymbolLibraryPanel } from '../panels/SymbolLibraryPanel';
import { ViolationList, type AnyViolation } from '../panels/ViolationList';
import { schematicItemsOf, selectionFromSchematic } from '../selection';

export interface SchematicWorkspaceProps {
  module: PcbSchematicModule;
  locale?: string;
  className?: string;
  /** Bring a location into view (for example from the design check workspace). */
  focus?: FocusRequest | null;
  onSave?(target: SaveTarget): void | Promise<void>;
}

const TOOLS: Array<{ tool: SchematicTool; icon: string; key: string; shortcut: string }> = [
  { tool: 'select', icon: 'select', key: 'ui.tool.select', shortcut: 'V' },
  { tool: 'wire', icon: 'wire', key: 'ui.tool.wire', shortcut: 'W' },
  { tool: 'junction', icon: 'junction', key: 'ui.tool.junction', shortcut: 'J' },
  { tool: 'label', icon: 'label', key: 'ui.tool.label', shortcut: 'L' },
  { tool: 'power_ground', icon: 'ground', key: 'ui.tool.ground', shortcut: 'G' },
  { tool: 'power_supply', icon: 'supply', key: 'ui.tool.supply', shortcut: 'P' },
  { tool: 'text', icon: 'text', key: 'ui.tool.text', shortcut: 'T' },
  { tool: 'no_connect', icon: 'noConnect', key: 'ui.tool.noConnect', shortcut: 'N' },
];

/** Complete schematic workspace ("Şematik Tasarım"): library, editor, properties, live ERC and netlist. */
export function SchematicWorkspace(props: SchematicWorkspaceProps): ReactNode {
  const { module } = props;
  const locale = props.locale ?? module.locale;
  const t = useTranslator(locale);
  const project = useModuleProject(module);
  const selection = useModuleSelection(module);
  const history = useModuleHistory(module);
  const editorRef = useRef<SchematicEditorHandle | null>(null);
  const [sheetId, setSheetId] = useState<Id>(project.schematic.sheets[0]?.id ?? '');
  const [tool, setTool] = useState<SchematicTool>('select');
  const [placing, setPlacing] = useState<string | null>(null);
  // The label tool starts with a name no net has: the name of another net on a label would be refused.
  const [labelName, setLabelName] = useState(() => {
    const taken = new Set(project.nets.map((net) => net.name));
    for (let index = 1; ; index += 1) {
      const candidate = `${locale === 'en' ? 'SIGNAL' : 'SINYAL'}${index}`;
      if (!taken.has(candidate)) {
        return candidate;
      }
    }
  });
  const [supplyName, setSupplyName] = useState('+5V');
  const [noteText, setNoteText] = useState('Not');
  const [status, showStatus] = useStatusMessage();
  const [erc, setErc] = useState<ErcResult | null>(null);

  const sheet = project.schematic.sheets.find((entry) => entry.id === sheetId) ?? project.schematic.sheets[0];
  const activeSheetId = sheet?.id ?? '';
  useEffect(() => {
    if (sheet && sheet.id !== sheetId) {
      setSheetId(sheet.id);
    }
  }, [sheet, sheetId]);

  // Live electrical rule check, debounced so that dragging stays smooth.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setErc(module.runErc({ locale }));
      } catch {
        setErc(null);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [module, project, locale]);

  useEffect(() => {
    const focus = props.focus;
    if (!focus) {
      return;
    }
    if (focus.sheetId && focus.sheetId !== activeSheetId) {
      setSheetId(focus.sheetId);
    }
    const timer = setTimeout(() => editorRef.current?.focusOn({ x: focus.x, y: focus.y }), 30);
    return () => clearTimeout(timer);
    // Only a new request (token) should move the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus?.token]);

  const items = useMemo(() => schematicItemsOf(project, activeSheetId, selection), [project, activeSheetId, selection]);
  const markers = useMemo<SchematicMarker[]>(
    () =>
      (erc?.violations ?? [])
        .filter((violation) => violation.location && violation.location.sheetId === activeSheetId)
        .map((violation) => ({ x: violation.location?.x ?? 0, y: violation.location?.y ?? 0, severity: violation.severity })),
    [erc, activeSheetId],
  );

  const dispatch = (command: EditCommand): void => {
    try {
      module.dispatch(command);
    } catch (error) {
      showStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const setItems = (next: SelectionItem[]): void => module.setSelection(selectionFromSchematic(module.getProject(), activeSheetId, next));
  const chooseTool = (next: SchematicTool): void => {
    setTool(next);
    if (next !== 'place') {
      setPlacing(null);
    }
  };
  const transform = (kind: TransformKind): void => {
    dispatch(transformItems(project, module.schematicContext(), { sheetId: activeSheetId, items, kind }).command);
  };
  const navigate = (violation: AnyViolation): void => {
    const location = violation.location as { sheetId?: Id; x: number; y: number } | undefined;
    if (!location) {
      return;
    }
    if (location.sheetId && location.sheetId !== activeSheetId) {
      setSheetId(location.sheetId);
    }
    setTimeout(() => editorRef.current?.focusOn({ x: location.x, y: location.y }), 30);
    const targetSheet = project.schematic.sheets.find((entry) => entry.id === (location.sheetId ?? activeSheetId));
    const targets: SelectionItem[] = [];
    for (const object of violation.objects) {
      if (['symbol', 'wire', 'junction', 'label', 'port', 'text'].includes(object.kind)) {
        targets.push({ kind: object.kind as SelectionItem['kind'], id: object.id });
      } else if (object.kind === 'pin' || object.kind === 'component') {
        // Pins and components are selected through the symbol (unit) that draws them.
        const candidates = (targetSheet?.symbols ?? []).filter((symbol) => symbol.componentId === object.id);
        const withPin = candidates.find((symbol) => module.symbols.getSymbol(symbol.symbolId)?.units[symbol.unit]?.pins.some((pin) => pin.id === object.pinId));
        const symbol = withPin ?? candidates[0];
        if (symbol && !targets.some((item) => item.id === symbol.id)) {
          targets.push({ kind: 'symbol', id: symbol.id });
        }
      }
    }
    if (targets.length > 0) {
      module.setSelection(selectionFromSchematic(module.getProject(), targetSheet?.id ?? activeSheetId, targets));
    }
  };
  const hasSelection = items.length > 0;
  const toolHint = tool === 'place' ? 'ui.hint.place' : `ui.hint.${tool}`;

  return (
    <div className={`nl-workspace nl-workspace--schematic ${props.className ?? ''}`} data-testid="schematic-workspace">
      <div className="nl-toolbar" role="toolbar" aria-label={t('ui.workspace.schematic')}>
        {TOOLS.map((entry) => (
          <ToolButton key={entry.tool} icon={entry.icon} title={t(entry.key)} shortcut={entry.shortcut} active={tool === entry.tool} testId={`tool-${entry.tool}`} onClick={() => chooseTool(entry.tool)} />
        ))}
        <ToolSeparator />
        <ToolButton icon="rotate" title={t('ui.action.rotate')} shortcut="R" disabled={!hasSelection} testId="action-rotate" onClick={() => transform('rotate_ccw')} />
        <ToolButton icon="mirror" title={t('ui.action.mirror')} shortcut="X" disabled={!hasSelection} testId="action-mirror" onClick={() => transform('mirror_x')} />
        <ToolButton
          icon="duplicate"
          title={t('ui.action.duplicate')}
          shortcut="Ctrl+D"
          disabled={!hasSelection}
          testId="action-duplicate"
          onClick={() => {
            const result = duplicateItems(project, module.schematicContext(), { sheetId: activeSheetId, items });
            dispatch(result.command);
            if (result.created.length > 0) {
              setItems(result.created);
            }
          }}
        />
        <ToolButton
          icon="delete"
          title={t('ui.action.delete')}
          shortcut="Del"
          disabled={!hasSelection}
          testId="action-delete"
          onClick={() => {
            dispatch(deleteItems(project, module.schematicContext(), { sheetId: activeSheetId, items }).command);
            setItems([]);
          }}
        />
        <ToolSeparator />
        <ToolButton icon="undo" title={t('ui.action.undo')} shortcut="Ctrl+Z" disabled={!history.canUndo} testId="action-undo" onClick={() => module.undo()} />
        <ToolButton icon="redo" title={t('ui.action.redo')} shortcut="Ctrl+Y" disabled={!history.canRedo} testId="action-redo" onClick={() => module.redo()} />
        <ToolSeparator />
        <ToolButton icon="fit" title={t('ui.action.fit')} shortcut="F" testId="action-fit" onClick={() => editorRef.current?.zoomToFit()} />
        <span className="nl-toolbar__spacer" />
        {tool === 'label' ? <Field label={t('ui.props.netName')} value={labelName} testId="option-label" onCommit={(value) => value.trim() !== '' && setLabelName(value.trim())} /> : null}
        {tool === 'power_supply' ? <Field label={t('ui.props.netName')} value={supplyName} testId="option-supply" onCommit={(value) => setSupplyName(value.trim() || '+5V')} /> : null}
        {tool === 'text' ? <Field label={t('ui.props.text')} value={noteText} testId="option-text" onCommit={(value) => setNoteText(value || 'Not')} /> : null}
      </div>
      <div className="nl-workspace__body">
        <aside className="nl-sidebar nl-sidebar--left" aria-label={t('ui.library.title')}>
          <SymbolLibraryPanel
            library={module.symbols}
            locale={locale}
            activeDefinitionId={tool === 'place' ? placing : null}
            onPick={(definitionId) => {
              setPlacing(definitionId);
              setTool('place');
              editorRef.current?.getStage()?.focus();
            }}
          />
          <Panel
            title={t('ui.sheets.title')}
            defaultOpen={project.schematic.sheets.length > 1}
            openOn={project.schematic.sheets.length}
            testId="sheet-panel"
            actions={
              <ToolButton
                icon="plus"
                title={t('ui.sheets.add')}
                testId="sheet-add"
                onClick={() => {
                  const result = addSheet(project, module.schematicContext());
                  dispatch(result.command);
                  setSheetId(result.sheetId);
                }}
              />
            }
          >
            <ul className="nl-list">
              {project.schematic.sheets.map((entry) => (
                <li key={entry.id} className="nl-export__file">
                  <button type="button" className={`nl-list__item${entry.id === activeSheetId ? ' nl-list__item--active' : ''}`} onClick={() => setSheetId(entry.id)}>
                    <span className="nl-list__primary">{entry.name}</span>
                    <span className="nl-list__secondary">{entry.symbols.length}</span>
                  </button>
                  {project.schematic.sheets.length > 1 ? (
                    <ToolButton icon="delete" title={t('ui.sheets.remove', { name: entry.name })} onClick={() => dispatch(removeSheet(project, module.schematicContext(), entry.id))} />
                  ) : null}
                </li>
              ))}
            </ul>
          </Panel>
        </aside>
        <main className="nl-workspace__main">
          <SchematicEditor
            ref={editorRef}
            project={project}
            sheetId={activeSheetId}
            library={module.symbols}
            idGenerator={module.idGenerator}
            selection={items}
            tool={tool}
            placingDefinitionId={placing}
            markers={markers}
            ariaLabel={t('ui.schematic.canvas')}
            onCommand={dispatch}
            onSelectionChange={setItems}
            onToolChange={chooseTool}
            onUndo={() => module.undo()}
            onRedo={() => module.redo()}
            onStatus={showStatus}
            defaultText={(kind) => (kind === 'label' ? labelName : kind === 'power' ? supplyName : noteText)}
          />
          <footer className="nl-statusbar" data-testid="schematic-status">
            <span className="nl-statusbar__message">{status !== '' ? status : t(toolHint)}</span>
            <span>{t('ui.status.nets', { count: project.nets.length })}</span>
            <span>{t('ui.status.components', { count: project.components.length })}</span>
            {erc ? (
              <span data-testid="erc-summary">
                <Badge tone={erc.errorCount > 0 ? 'error' : erc.warningCount > 0 ? 'warn' : 'ok'}>{t('ui.check.counts', { errors: erc.errorCount, warnings: erc.warningCount })}</Badge>
              </span>
            ) : null}
          </footer>
        </main>
        <aside className="nl-sidebar nl-sidebar--right" aria-label={t('ui.props.title')}>
          <SchematicProperties module={module} project={project} sheetId={activeSheetId} items={items} locale={locale} />
          <Panel title={t('ui.term.erc')} defaultOpen testId="erc-panel">
            <ViolationList violations={erc?.violations ?? []} locale={locale} emptyText={t('ui.check.ercClean')} testId="erc-list" onNavigate={navigate} />
            <p className="nl-hint">{erc?.disclaimer ?? ''}</p>
          </Panel>
          <NetlistPanelLazy module={module} locale={locale} onSave={props.onSave} />
        </aside>
      </div>
    </div>
  );
}

/** The netlist is only generated while its panel is open. */
function NetlistPanelLazy(props: { module: PcbSchematicModule; locale: string; onSave?: SchematicWorkspaceProps['onSave'] }): ReactNode {
  const t = useTranslator(props.locale);
  const project = useModuleProject(props.module);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <section className="nl-panel nl-panel--closed" data-testid="netlist-closed">
        <header className="nl-panel__header">
          <button type="button" className="nl-panel__toggle" aria-expanded={false} data-testid="netlist-open" onClick={() => setOpen(true)}>
            <Icon name="chevron" size={14} />
            <span>{t('ui.netlist.title')}</span>
          </button>
        </header>
      </section>
    );
  }
  return <NetlistPanel module={props.module} project={project} locale={props.locale} onSave={props.onSave} />;
}
