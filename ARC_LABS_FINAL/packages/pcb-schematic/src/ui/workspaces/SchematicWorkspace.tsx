import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ErcResult } from '../../erc/erc';
import type { PcbSchematicModule } from '../../integration/module';
import type { SchematicTool } from '../../schematic/controller';
import { addSheet, deleteItems, duplicateItems, removeSheet, transformItems, type TransformKind } from '../../schematic/operations';
import { DEFAULT_LIVE_DISPLAY, type LiveDisplay, type ProbeKind, type SchematicLive, type SchematicProbe } from '../../schematic/live';
import type { SchematicMarker } from '../../schematic/render';
import { SchematicEditor, type SchematicEditorHandle } from '../../schematic/SchematicEditor';
import type { ViewTransform } from '../../geometry/transform';
import type { EditCommand } from '../../shared/commands';
import { DARK_THEME, PAPER_THEME } from '../../shared/theme';
import type { Id, PinReference, Project, SelectionItem } from '../../shared/types';
import { useModuleHistory, useModuleProject, useModuleSelection, useStatusMessage, type FocusRequest } from '../hooks';
import { Badge, Field, Icon, Panel, ToolButton, ToolSeparator, useTranslator } from '../kit';
import type { SaveTarget } from '../panels/ExportPanel';
import { NetlistPanel } from '../panels/NetlistPanel';
import { PartPicker } from '../panels/PartPicker';
import { SchematicProperties } from '../panels/SchematicProperties';
import { SymbolLibraryPanel } from '../panels/SymbolLibraryPanel';
import { ViolationList, type AnyViolation } from '../panels/ViolationList';
import { SheetOverview, SymbolPreview } from '../previews';
import { schematicItemsOf, selectionFromSchematic } from '../selection';

/** What the workspace needs to show and to operate a running simulation of the circuit. The host owns it. */
export interface SchematicSimulation {
  subscribe(listener: () => void): () => void;
  /** The same object as long as nothing changed. */
  getState(): SchematicSimulationState;
  run(): void;
  pause(): void;
  stop(): void;
  operate(componentId: Id, down: boolean): void;
  addProbe(kind: ProbeKind, pin: PinReference): void;
  removeProbe(probeId: Id): void;
}

export interface SchematicSimulationState {
  status: 'unavailable' | 'ready' | 'running' | 'paused' | 'failed';
  /** Simulated time in seconds. */
  time: number | null;
  live: SchematicLive | null;
  probes: readonly SchematicProbe[];
  /** Why the last run failed. */
  message: string | null;
}

export type SchematicPaper = 'light' | 'dark';

export interface SchematicWorkspaceProps {
  module: PcbSchematicModule;
  locale?: string;
  className?: string;
  /** Bring a location into view (for example from the design check workspace). */
  focus?: FocusRequest | null;
  onSave?(target: SaveTarget): void | Promise<void>;
  /**
   * The drawing with a strip of tools, the overview of the sheet, the parts of the circuit and the controls
   * of the simulation around it. Without it every panel of the editor is laid out side by side.
   */
  simple?: boolean;
  simulation?: SchematicSimulation;
  paper?: SchematicPaper;
  onPaperChange?(paper: SchematicPaper): void;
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

/** The strip of the simple layout, in groups. The remaining tools keep their letters on the keyboard. */
const STRIP: ReadonlyArray<ReadonlyArray<{ tool: SchematicTool; icon: string; key: string; shortcut?: string }>> = [
  [
    { tool: 'select', icon: 'select', key: 'ui.strip.select', shortcut: 'V' },
    { tool: 'wire', icon: 'wire', key: 'ui.strip.wire', shortcut: 'W' },
    { tool: 'label', icon: 'label', key: 'ui.strip.label', shortcut: 'L' },
  ],
  [
    { tool: 'power_ground', icon: 'ground', key: 'ui.strip.ground', shortcut: 'G' },
    { tool: 'power_supply', icon: 'supply', key: 'ui.strip.supply', shortcut: 'P' },
  ],
  [
    { tool: 'probe_voltage', icon: 'probeVoltage', key: 'ui.strip.probeVoltage' },
    { tool: 'probe_current', icon: 'probeCurrent', key: 'ui.strip.probeCurrent' },
  ],
  [{ tool: 'text', icon: 'text', key: 'ui.strip.text', shortcut: 'T' }],
];

const NO_SIMULATION: SchematicSimulationState = { status: 'unavailable', time: null, live: null, probes: [], message: null };
const noSubscription = (): (() => void) => () => undefined;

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
  const { simulation } = props;
  const running = useSyncExternalStore(simulation?.subscribe ?? noSubscription, () => simulation?.getState() ?? NO_SIMULATION);
  const [display, setDisplay] = useState<LiveDisplay>(DEFAULT_LIVE_DISPLAY);
  const paper = props.paper ?? 'dark';
  const theme = paper === 'light' ? PAPER_THEME : DARK_THEME;
  const [picking, setPicking] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [view, setView] = useState<ViewTransform | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);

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
  const pick = (definitionId: string): void => {
    setPicking(false);
    setPlacing(definitionId);
    setTool('place');
    // The picker is still in the document while this runs; the drawing gets the keys once it is gone.
    setTimeout(() => editorRef.current?.getStage()?.focus(), 0);
  };
  const duplicate = (): void => {
    const result = duplicateItems(project, module.schematicContext(), { sheetId: activeSheetId, items });
    dispatch(result.command);
    if (result.created.length > 0) {
      setItems(result.created);
    }
  };
  const remove = (): void => {
    dispatch(deleteItems(project, module.schematicContext(), { sheetId: activeSheetId, items }).command);
    setItems([]);
  };
  const simple = props.simple === true;
  const editor = (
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
      theme={theme}
      ariaLabel={t('ui.schematic.canvas')}
      onCommand={dispatch}
      onSelectionChange={setItems}
      onToolChange={chooseTool}
      onUndo={() => module.undo()}
      onRedo={() => module.redo()}
      onStatus={showStatus}
      defaultText={(kind) => (kind === 'label' ? labelName : kind === 'power' ? supplyName : noteText)}
      live={running.live}
      liveDisplay={display}
      probes={running.probes}
      locale={locale}
      onOperate={(componentId, down) => simulation?.operate(componentId, down)}
      onProbeAdd={(kind, pin) => simulation?.addProbe(kind, pin)}
      onProbeRemove={(probeId) => simulation?.removeProbe(probeId)}
      {...(simple ? { onViewChange: (next: ViewTransform) => setView({ ...next }) } : {})}
    />
  );
  const options = (
    <>
      {tool === 'label' ? <Field label={t('ui.props.netName')} value={labelName} testId="option-label" onCommit={(value) => value.trim() !== '' && setLabelName(value.trim())} /> : null}
      {tool === 'power_supply' ? <Field label={t('ui.props.netName')} value={supplyName} testId="option-supply" onCommit={(value) => setSupplyName(value.trim() || '+5V')} /> : null}
      {tool === 'text' ? <Field label={t('ui.props.text')} value={noteText} testId="option-text" onCommit={(value) => setNoteText(value || 'Not')} /> : null}
    </>
  );
  const transport = simulation ? <SimulationControls simulation={simulation} state={running} locale={locale} /> : null;
  const paperSwitch = props.onPaperChange ? (
    <ToolButton icon={paper === 'light' ? 'moon' : 'sun'} title={t(paper === 'light' ? 'ui.paper.dark' : 'ui.paper.light')} testId="paper-switch" onClick={() => props.onPaperChange?.(paper === 'light' ? 'dark' : 'light')} />
  ) : null;
  const ercBadge = erc ? <Badge tone={erc.errorCount > 0 ? 'error' : erc.warningCount > 0 ? 'warn' : 'ok'}>{t('ui.check.counts', { errors: erc.errorCount, warnings: erc.warningCount })}</Badge> : null;
  const violations = <ViolationList violations={erc?.violations ?? []} locale={locale} emptyText={t('ui.check.ercClean')} testId="erc-list" onNavigate={navigate} />;
  const picker = picking ? <PartPicker library={module.symbols} footprints={module.footprints} locale={locale} theme={theme} onPick={pick} onClose={() => setPicking(false)} /> : null;

  if (simple) {
    // A breadboard has no symbol: it carries the circuit on the bench and is no part of the drawing.
    const parts = partsOf(project).filter((part) => module.symbols.symbolForDefinition(part.definitionId));
    const placed = tool === 'place' ? placing : null;
    const box = stage.current?.getBoundingClientRect();
    return (
      <div
        className={`nl-workspace nl-workspace--schematic nl-workspace--drawing ${props.className ?? ''}`}
        data-testid="schematic-workspace"
        data-layout="simple"
        onKeyDownCapture={(event) => {
          // "P" opens the parts, as the button with that letter says; the supply port keeps its tool in the strip.
          if (event.key.toLowerCase() === 'p' && !event.ctrlKey && !event.altKey && !picking && !(event.target instanceof HTMLInputElement)) {
            event.preventDefault();
            event.stopPropagation();
            setPicking(true);
          }
        }}
      >
        <div className="nl-workspace__body">
          <nav className="nl-strip" role="toolbar" aria-orientation="vertical" aria-label={t('ui.workspace.schematic')}>
            {STRIP.map((group, position) => (
              <div key={position} className="nl-strip__group">
                {group.map((entry) => (
                  <button key={entry.tool} type="button" aria-pressed={tool === entry.tool} title={`${t(`ui.hint.${entry.tool}`)}${entry.shortcut && entry.shortcut !== 'P' ? ` (${entry.shortcut})` : ''}`} data-testid={`tool-${entry.tool}`} onClick={() => chooseTool(entry.tool)}>
                    <Icon name={entry.icon} />
                    <span>{t(entry.key)}</span>
                  </button>
                ))}
              </div>
            ))}
            <span className="nl-strip__space" />
            {paperSwitch}
            <ToolButton icon="fit" title={t('ui.action.fit')} shortcut="F" testId="action-fit" onClick={() => editorRef.current?.zoomToFit()} />
          </nav>
          <aside className="nl-selector" aria-label={t('ui.parts.title')}>
            {placed ? (
              <SymbolPreview library={module.symbols} definitionId={placed} theme={theme} className="nl-overview" label={t('ui.picker.symbol')} />
            ) : (
              <SheetOverview
                project={project}
                sheetId={activeSheetId}
                library={module.symbols}
                theme={theme}
                view={view}
                viewport={{ width: box?.width ?? 0, height: box?.height ?? 0 }}
                label={t('ui.overview')}
                onFocus={(point) => editorRef.current?.focusOn(point, view?.scale ?? 4)}
              />
            )}
            <header>
              <button type="button" className="nl-selector__pick" title={`${t('ui.picker.title')} (P)`} data-testid="parts-pick" onClick={() => setPicking(true)}>
                <kbd>P</kbd>
                {t('ui.picker.title')}
              </button>
            </header>
            <h3>{t('ui.parts.title')}</h3>
            <ul data-testid="parts-list">
              {parts.map((part) => (
                <li key={part.definitionId}>
                  <button type="button" aria-pressed={placed === part.definitionId} title={t('ui.parts.again')} data-testid={`part-${part.definitionId}`} onClick={() => pick(part.definitionId)}>
                    <span>{module.symbols.symbolForDefinition(part.definitionId)?.name[locale === 'en' ? 'en' : 'tr'] ?? part.definitionId}</span>
                    <small>{part.count}</small>
                  </button>
                </li>
              ))}
              {parts.length === 0 ? <li className="nl-list__empty">{t('ui.parts.empty')}</li> : null}
            </ul>
            {running.probes.length > 0 ? (
              <>
                <h3>{t('ui.probes.title')}</h3>
                <ul data-testid="probe-list">
                  {running.probes.map((probe) => (
                    <li key={probe.id} className="nl-selector__probe" data-kind={probe.kind}>
                      <span>
                        <Icon name={probe.kind === 'voltage' ? 'probeVoltage' : 'probeCurrent'} size={14} /> {project.components.find((component) => component.id === probe.pin.componentId)?.reference ?? '?'}.{probe.pin.pinId}
                      </span>
                      <ToolButton icon="noConnect" title={t('ui.probes.remove')} onClick={() => simulation?.removeProbe(probe.id)} />
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </aside>
          <main className="nl-workspace__main">
            {project.schematic.sheets.length > 1 ? (
              <div className="nl-sheettabs" role="tablist" aria-label={t('ui.sheets.title')}>
                {project.schematic.sheets.map((entry) => (
                  <button key={entry.id} type="button" role="tab" aria-selected={entry.id === activeSheetId} onClick={() => setSheetId(entry.id)}>
                    {entry.name}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="nl-drawing" ref={stage}>
              {editor}
              {['label', 'power_supply', 'text'].includes(tool) ? <div className="nl-float nl-float--options">{options}</div> : null}
              {hasSelection && !running.live?.running ? (
                <aside className="nl-float nl-float--card" data-testid="selection-card">
                  <div className="nl-float__actions" role="toolbar" aria-label={t('ui.props.title')}>
                    <ToolButton icon="rotate" title={t('ui.action.rotate')} shortcut="R" testId="action-rotate" onClick={() => transform('rotate_ccw')} />
                    <ToolButton icon="mirror" title={t('ui.action.mirror')} shortcut="X" testId="action-mirror" onClick={() => transform('mirror_x')} />
                    <ToolButton icon="duplicate" title={t('ui.action.duplicate')} shortcut="Ctrl+D" testId="action-duplicate" onClick={duplicate} />
                    <ToolButton icon="delete" title={t('ui.action.delete')} shortcut="Del" testId="action-delete" onClick={remove} />
                  </div>
                  <SchematicProperties module={module} project={project} sheetId={activeSheetId} items={items} locale={locale} />
                </aside>
              ) : null}
              {checkOpen ? (
                <aside className="nl-float nl-float--check" data-testid="erc-panel">
                  {violations}
                  <p className="nl-hint">{erc?.disclaimer ?? ''}</p>
                </aside>
              ) : null}
            </div>
          </main>
        </div>
        <footer className="nl-statusbar nl-statusbar--drawing" data-testid="schematic-status">
          {transport}
          <span className="nl-statusbar__message">{status !== '' ? status : (running.message ?? t(running.live?.running && tool === 'select' ? 'ui.sim.operateHint' : toolHint))}</span>
          {running.live ? (
            <span className="nl-livetoggles">
              {(['levels', 'voltageColors', 'currentFlow'] as const).map((key) => (
                <button key={key} type="button" aria-pressed={display[key]} title={t(`ui.live.${key}Hint`)} data-testid={`live-${key}`} onClick={() => setDisplay({ ...display, [key]: !display[key] })}>
                  {t(`ui.live.${key}`)}
                </button>
              ))}
            </span>
          ) : null}
          {ercBadge ? (
            <button type="button" className="nl-statusbar__check" aria-expanded={checkOpen} title={t('ui.term.erc')} data-testid="erc-summary" onClick={() => setCheckOpen(!checkOpen)}>
              {ercBadge}
            </button>
          ) : null}
        </footer>
        {picker}
      </div>
    );
  }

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
          onClick={duplicate}
        />
        <ToolButton
          icon="delete"
          title={t('ui.action.delete')}
          shortcut="Del"
          disabled={!hasSelection}
          testId="action-delete"
          onClick={remove}
        />
        <ToolSeparator />
        <ToolButton icon="undo" title={t('ui.action.undo')} shortcut="Ctrl+Z" disabled={!history.canUndo} testId="action-undo" onClick={() => module.undo()} />
        <ToolButton icon="redo" title={t('ui.action.redo')} shortcut="Ctrl+Y" disabled={!history.canRedo} testId="action-redo" onClick={() => module.redo()} />
        <ToolSeparator />
        <ToolButton icon="fit" title={t('ui.action.fit')} shortcut="F" testId="action-fit" onClick={() => editorRef.current?.zoomToFit()} />
        <span className="nl-toolbar__spacer" />
        {options}
        {paperSwitch}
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
          {editor}
          <footer className="nl-statusbar" data-testid="schematic-status">
            {transport}
            <span className="nl-statusbar__message">{status !== '' ? status : t(toolHint)}</span>
            <span>{t('ui.status.nets', { count: project.nets.length })}</span>
            <span>{t('ui.status.components', { count: project.components.length })}</span>
            {ercBadge ? <span data-testid="erc-summary">{ercBadge}</span> : null}
          </footer>
        </main>
        <aside className="nl-sidebar nl-sidebar--right" aria-label={t('ui.props.title')}>
          <SchematicProperties module={module} project={project} sheetId={activeSheetId} items={items} locale={locale} />
          <Panel title={t('ui.term.erc')} defaultOpen testId="erc-panel">
            {violations}
            <p className="nl-hint">{erc?.disclaimer ?? ''}</p>
          </Panel>
          <NetlistPanelLazy module={module} locale={locale} onSave={props.onSave} />
        </aside>
      </div>
    </div>
  );
}

/** Which parts the circuit is made of and how many of each, in the order they were first used. */
function partsOf(project: Project): Array<{ definitionId: string; count: number }> {
  const counts = new Map<string, number>();
  for (const component of project.components) {
    counts.set(component.definitionId, (counts.get(component.definitionId) ?? 0) + 1);
  }
  return [...counts].map(([definitionId, count]) => ({ definitionId, count }));
}

/** Run, pause and stop at the foot of the drawing, with the state and the simulated time. */
function SimulationControls(props: { simulation: SchematicSimulation; state: SchematicSimulationState; locale: string }): ReactNode {
  const { simulation, state } = props;
  const t = useTranslator(props.locale);
  const { status } = state;
  const busy = status === 'running' || status === 'paused';
  const time = state.time === null ? '' : `${new Intl.NumberFormat(props.locale === 'en' ? 'en-US' : 'tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(state.time)} s`;
  return (
    <span className="nl-transport" data-testid="schematic-transport" data-status={status}>
      <button type="button" className="nl-transport__run" disabled={status === 'unavailable' || status === 'running'} title={t('ui.sim.run')} aria-label={t('ui.sim.run')} data-testid="schematic-run" onClick={() => simulation.run()}>
        <Icon name="play" />
      </button>
      <button type="button" disabled={status !== 'running'} title={t('ui.sim.pause')} aria-label={t('ui.sim.pause')} data-testid="schematic-pause" onClick={() => simulation.pause()}>
        <Icon name="pause" />
      </button>
      <button type="button" disabled={!busy} title={t('ui.sim.stop')} aria-label={t('ui.sim.stop')} data-testid="schematic-stop" onClick={() => simulation.stop()}>
        <Icon name="stop" />
      </button>
      {busy ? (
        <span className="nl-transport__time">
          {t(status === 'running' ? 'ui.sim.running' : 'ui.sim.paused')} {time}
        </span>
      ) : null}
    </span>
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
