import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AutorouteResult } from '../../autorouting/autorouter';
import type { DrcResult } from '../../drc/drc';
import type { PcbSchematicModule } from '../../integration/module';
import { defaultLayerViewState, LAYERS, type LayerViewState } from '../../layers/layers';
import type { PcbTool } from '../../pcb/controller';
import { fitBoardToContent } from '../../pcb/fitBoard';
import { alignFootprints, deletePcbItems, flipFootprints, rotateFootprints, type AlignMode } from '../../pcb/operations';
import { PcbEditor, type PcbEditorHandle } from '../../pcb/PcbEditor';
import type { PcbMarker } from '../../pcb/render';
import type { RouteMode } from '../../routing/routeSession';
import type { EditCommand } from '../../shared/commands';
import { isCancelledError } from '../../shared/errors';
import type { Id, SelectionItem } from '../../shared/types';
import type { EngineJob } from '../../workers/client';
import { useModuleHistory, useModuleProject, useModuleSelection, useStatusMessage, type FocusRequest } from '../hooks';
import { formatDecimal } from '../format';
import { Badge, CheckField, Field, Icon, Panel, SelectField, ToolButton, ToolSeparator, useTranslator } from '../kit';
import { LayerPanel } from '../panels/LayerPanel';
import { PcbProperties } from '../panels/PcbProperties';
import { SyncPanel } from '../panels/SyncPanel';
import { ViolationList, type AnyViolation } from '../panels/ViolationList';
import { pcbItemsOf, selectionFromPcb } from '../selection';

export interface PcbWorkspaceProps {
  module: PcbSchematicModule;
  locale?: string;
  className?: string;
  focus?: FocusRequest | null;
  /** The board with a strip of tools and the steps from the circuit to a checked board; the rest appears when it is needed. */
  simple?: boolean;
  /** Shows the board in 3D: the last step of the simple layout. */
  onShow3D?(): void;
}

const TOOLS: Array<{ tool: PcbTool; icon: string; key: string; shortcut?: string }> = [
  { tool: 'select', icon: 'select', key: 'ui.tool.select', shortcut: 'S' },
  { tool: 'route', icon: 'route', key: 'ui.tool.route', shortcut: 'X' },
  { tool: 'via', icon: 'via', key: 'ui.tool.via', shortcut: 'V' },
  { tool: 'zone', icon: 'zone', key: 'ui.tool.zone' },
  { tool: 'outline_rect', icon: 'outline', key: 'ui.tool.outlineRect' },
  { tool: 'outline_polygon', icon: 'polygon', key: 'ui.tool.outlinePolygon' },
  { tool: 'cutout', icon: 'cutout', key: 'ui.tool.cutout' },
  { tool: 'hole', icon: 'hole', key: 'ui.tool.hole' },
  { tool: 'text', icon: 'text', key: 'ui.tool.silkText' },
  { tool: 'measure', icon: 'measure', key: 'ui.tool.measure', shortcut: 'M' },
];

const STRIP: ReadonlyArray<ReadonlyArray<{ tool: PcbTool; icon: string; key: string; hint: string; shortcut?: string }>> = [
  [
    { tool: 'select', icon: 'select', key: 'ui.strip.select', hint: 'ui.hint.pcb.select', shortcut: 'S' },
    { tool: 'route', icon: 'route', key: 'ui.strip.route', hint: 'ui.hint.route', shortcut: 'X' },
  ],
  [
    { tool: 'outline_rect', icon: 'outline', key: 'ui.strip.outline', hint: 'ui.hint.pcb.outline_rect' },
    { tool: 'hole', icon: 'hole', key: 'ui.strip.hole', hint: 'ui.hint.pcb.hole' },
    { tool: 'text', icon: 'text', key: 'ui.strip.text', hint: 'ui.hint.pcb.text' },
  ],
  [{ tool: 'measure', icon: 'measure', key: 'ui.strip.measure', hint: 'ui.hint.pcb.measure', shortcut: 'M' }],
];

const GRIDS = [0, 0.1, 0.254, 0.5, 1.27, 2.54];
const ALIGN_MODES: AlignMode[] = ['left', 'centre_x', 'right', 'top', 'centre_y', 'bottom', 'distribute_x', 'distribute_y'];

interface Progress {
  done: number;
  total: number;
}

/** Complete PCB workspace ("PCB Tasarımı"): layout editor, layers, routing, zones, sync and DRC. */
export function PcbWorkspace(props: PcbWorkspaceProps): ReactNode {
  const { module } = props;
  const locale = props.locale ?? module.locale;
  const t = useTranslator(locale);
  const project = useModuleProject(module);
  const selection = useModuleSelection(module);
  const history = useModuleHistory(module);
  const editorRef = useRef<PcbEditorHandle | null>(null);
  const [tool, setTool] = useState<PcbTool>('select');
  const [layers, setLayers] = useState<LayerViewState>(() => defaultLayerViewState(project.pcb.stackup));
  const [grid, setGrid] = useState(0.254);
  const [trackWidth, setTrackWidth] = useState(project.pcb.rules.defaultTrackWidth);
  const [routeMode, setRouteMode] = useState<RouteMode>('45');
  const [activeNetId, setActiveNetId] = useState<Id | ''>('');
  const [showRatsnest, setShowRatsnest] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const [silkText, setSilkText] = useState('ARC LABS');
  const [status, showStatus] = useStatusMessage(9000);
  const [drc, setDrc] = useState<DrcResult | null>(null);
  const [drcProject, setDrcProject] = useState<unknown>(null);
  const [routing, setRouting] = useState<Progress | null>(null);
  const [lastRoute, setLastRoute] = useState<AutorouteResult | null>(null);
  const [checking, setChecking] = useState<Progress | null>(null);
  const [filling, setFilling] = useState(false);
  const jobs = useRef(new Set<EngineJob<unknown>>());
  const alive = useRef(true);
  /** The coordinate readout is written straight into the status bar: a moving pointer must not re-render the workspace. */
  const cursorReadout = useRef<HTMLSpanElement | null>(null);
  /** Which unrouted connection the "next" button of the status bar shows next. */
  const unroutedCursor = useRef(0);
  /** The card of the simple layout that is open while nothing is selected. */
  const [card, setCard] = useState<'board' | 'check' | null>(null);

  useEffect(() => {
    alive.current = true;
    const running = jobs.current;
    return () => {
      alive.current = false;
      for (const job of running) {
        job.cancel();
      }
      running.clear();
    };
  }, []);

  // Keep the layer state valid when the stackup changes.
  const stackupKey = project.pcb.stackup.copperLayers.join('+');
  useEffect(() => {
    setLayers((current) => {
      const next = defaultLayerViewState(project.pcb.stackup);
      const active = project.pcb.stackup.copperLayers.includes(current.active) ? current.active : next.active;
      return { visible: { ...next.visible, ...current.visible }, colors: { ...next.colors, ...current.colors }, active };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stackupKey]);

  useEffect(() => {
    if (activeNetId !== '' && !project.nets.some((net) => net.id === activeNetId)) {
      setActiveNetId('');
    }
  }, [project.nets, activeNetId]);

  useEffect(() => {
    const focus = props.focus;
    if (!focus) {
      return;
    }
    const timer = setTimeout(() => editorRef.current?.focusOn({ x: focus.x, y: focus.y }), 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus?.token]);

  const items = useMemo(() => pcbItemsOf(project, selection), [project, selection]);
  const ratsnest = useMemo(() => {
    try {
      return module.getRatsnest();
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, project]);
  const zonesStale = useMemo(() => {
    try {
      return project.pcb.zones.length > 0 && module.zonesAreStale();
    } catch {
      return false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, project]);
  const drcStale = drc !== null && drcProject !== project;
  const markers = useMemo<PcbMarker[]>(
    () =>
      drcStale
        ? []
        : (drc?.violations ?? [])
            .filter((violation) => violation.location)
            .map((violation) => ({ x: violation.location?.x ?? 0, y: violation.location?.y ?? 0, severity: violation.severity })),
    [drc, drcStale],
  );

  const translateStatus = (text: string): void => showStatus(text.startsWith('pcb.status.') ? t(text) : text);
  const dispatch = (command: EditCommand): void => {
    try {
      module.dispatch(command);
    } catch (error) {
      showStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const setItems = (next: SelectionItem[]): void => module.setSelection(selectionFromPcb(module.getProject(), next));
  const footprintIds = items.filter((item) => item.kind === 'footprint').map((item) => item.id);
  const track = <T,>(job: EngineJob<T>): EngineJob<T> => {
    jobs.current.add(job as EngineJob<unknown>);
    const done = (): void => {
      jobs.current.delete(job as EngineJob<unknown>);
    };
    job.promise.then(done, done);
    return job;
  };

  const startAutoroute = (): void => {
    setRouting({ done: 0, total: 0 });
    setLastRoute(null);
    const job = track(
      module.autoRoute({ trackWidth, netIds: activeNetId === '' ? undefined : [activeNetId], layers: undefined }, (progress) => {
        if (alive.current) {
          setRouting({ done: progress.done, total: progress.total });
        }
      }),
    );
    job.promise.then(
      (result) => {
        if (!alive.current) {
          return;
        }
        setRouting(null);
        setLastRoute(result);
        if (result.status === 'nothing_to_route') {
          showStatus(t('ui.autoroute.nothing'));
          return;
        }
        try {
          module.applyAutoroute(result);
        } catch (error) {
          showStatus(error instanceof Error ? error.message : String(error));
          return;
        }
        showStatus(t(`ui.autoroute.${result.status}`, { routed: result.stats.routedCount, total: result.stats.connections, failed: result.stats.failedCount, ms: Math.round(result.stats.elapsedMs) }));
      },
      (error: unknown) => {
        if (!alive.current) {
          return;
        }
        setRouting(null);
        showStatus(isCancelledError(error) ? t('ui.autoroute.cancelled', { routed: 0, total: 0, failed: 0, ms: 0 }) : error instanceof Error ? error.message : String(error));
      },
    );
  };

  /** Puts the selected footprints - or, with nothing selected, the ones that wait next to the board - on the board. */
  const autoPlace = (): void => {
    try {
      const result = module.autoPlace(footprintIds.length > 0 ? { ids: footprintIds } : undefined);
      if (result.placed.length === 0 && result.unplaced.length === 0 && result.skipped.length === 0) {
        showStatus(t('ui.autoplace.nothing'));
        return;
      }
      const parts = [t('ui.autoplace.done', { count: result.placed.length })];
      if (result.board) {
        parts.push(t('ui.autoplace.grown', { width: formatDecimal(result.board.width, locale), height: formatDecimal(result.board.height, locale) }));
      }
      if (result.unplaced.length > 0) {
        parts.push(t('ui.autoplace.unplaced', { count: result.unplaced.length }));
      }
      if (result.skipped.length > 0) {
        parts.push(t('ui.autoplace.skipped', { count: result.skipped.length }));
      }
      if (result.placed.length > 0 && result.unplaced.length === 0 && !result.board) {
        // The board kept its size. When the parts need much less, say what "Fit Board" would make of it.
        const fit = fitBoardToContent(module.getProject(), module.pcbContext());
        if (fit.reason === 'fitted' && fit.waiting.length === 0 && fit.board.width * fit.board.height < 0.8 * fit.previous.width * fit.previous.height) {
          parts.push(t('ui.autoplace.fitHint', { width: formatDecimal(fit.board.width, locale), height: formatDecimal(fit.board.height, locale) }));
        }
      }
      showStatus(parts.join(' '));
      if (result.placed.length > 0) {
        // The board may have grown, and the footprints left the row below it.
        setTimeout(() => editorRef.current?.zoomToFit(), 30);
      }
    } catch (error) {
      showStatus(error instanceof Error ? error.message : String(error));
    }
  };

  /** Sets the board to the size its content needs: the automatic estimate of a suitable board. */
  const fitBoard = (): void => {
    try {
      const result = module.fitBoard();
      const size = { width: formatDecimal(result.board.width, locale), height: formatDecimal(result.board.height, locale) };
      const parts: string[] = [];
      if (result.reason === 'fitted') {
        parts.push(t('ui.fitboard.done', { ...size, oldWidth: formatDecimal(result.previous.width, locale), oldHeight: formatDecimal(result.previous.height, locale) }));
        if (project.pcb.zones.length > 0) {
          parts.push(t('ui.fitboard.zones'));
        }
      } else {
        parts.push(t(result.reason === 'unchanged' ? 'ui.fitboard.unchanged' : result.reason === 'empty' ? 'ui.fitboard.empty' : 'ui.fitboard.notRectangle', size));
      }
      if (result.waiting.length > 0 && result.reason !== 'not_rectangle') {
        parts.push(t('ui.fitboard.waiting', { count: result.waiting.length }));
      }
      showStatus(parts.join(' '));
      if (result.reason === 'fitted') {
        setTimeout(() => editorRef.current?.zoomToFit(), 30);
      }
    } catch (error) {
      showStatus(error instanceof Error ? error.message : String(error));
    }
  };

  const runDrc = (): void => {
    setChecking({ done: 0, total: 0 });
    const source = project;
    const job = track(
      module.runDrc({ locale }, (progress) => {
        if (alive.current) {
          setChecking({ done: progress.done, total: progress.total });
        }
      }),
    );
    job.promise.then(
      (result) => {
        if (alive.current) {
          setChecking(null);
          setDrc(result);
          setDrcProject(source);
          showStatus(t('ui.check.drcDone', { errors: result.errorCount, warnings: result.warningCount, unrouted: result.unroutedCount }));
        }
      },
      (error: unknown) => {
        if (alive.current) {
          setChecking(null);
          if (!isCancelledError(error)) {
            showStatus(error instanceof Error ? error.message : String(error));
          }
        }
      },
    );
  };

  const refill = (): void => {
    setFilling(true);
    const job = track(module.refillZones());
    job.promise.then(
      (outcome) => {
        if (alive.current) {
          setFilling(false);
          const filled = outcome.reports.filter((report) => report.filled).length;
          const removed = outcome.reports.reduce((sum, report) => sum + report.removedIslands, 0);
          showStatus(t('ui.zones.refilled', { filled, total: outcome.reports.length, removed }));
        }
      },
      (error: unknown) => {
        if (alive.current) {
          setFilling(false);
          if (!isCancelledError(error)) {
            showStatus(error instanceof Error ? error.message : String(error));
          }
        }
      },
    );
  };

  const commitTrackWidth = (value: string): void => {
    const width = Number(value.replace(',', '.'));
    if (Number.isFinite(width) && width > 0 && width <= 10) {
      setTrackWidth(width);
    }
  };

  const navigate = (violation: AnyViolation): void => {
    if (violation.location) {
      editorRef.current?.focusOn({ x: violation.location.x, y: violation.location.y });
    }
    const kinds = ['footprint', 'track', 'via', 'zone', 'hole', 'pcbText', 'cutout'];
    const targets = violation.objects
      .map((object) => (object.kind === 'pad' ? { kind: 'footprint', id: object.id } : object))
      .filter((object) => kinds.includes(object.kind))
      .map((object) => ({ kind: object.kind as SelectionItem['kind'], id: object.id }));
    if (targets.length > 0) {
      setItems(targets);
    }
  };

  const netOptions = [
    { value: '', label: t('ui.pcb.allNets') },
    ...project.nets.map((net) => ({ value: net.id, label: net.name })).sort((a, b) => a.label.localeCompare(b.label, locale)),
  ];
  const hint = tool === 'route' ? 'ui.hint.route' : `ui.hint.pcb.${tool}`;
  const copperLayers = project.pcb.stackup.copperLayers;
  /** Brings the next connection that still has to be routed into view, one after the other. */
  const showNextUnrouted = (): void => {
    if (ratsnest.length === 0) {
      return;
    }
    const line = ratsnest[unroutedCursor.current % ratsnest.length];
    unroutedCursor.current = (unroutedCursor.current + 1) % ratsnest.length;
    if (!line) {
      return;
    }
    setShowRatsnest(true);
    // The net of the connection becomes the active one: its lines stand out, and a track started now belongs to it.
    setActiveNetId(line.netId);
    editorRef.current?.focusOn({ x: (line.x1 + line.x2) / 2, y: (line.y1 + line.y2) / 2 });
    const net = project.nets.find((candidate) => candidate.id === line.netId)?.name ?? line.netId;
    showStatus(t('ui.pcb.unroutedShown', { net, length: formatDecimal(Math.hypot(line.x2 - line.x1, line.y2 - line.y1), locale) }));
  };

  const editor = (
    <PcbEditor
      ref={editorRef}
      project={project}
      symbols={module.symbols}
      footprints={module.footprints}
      idGenerator={module.idGenerator}
      selection={items}
      tool={tool}
      layers={layers}
      grid={grid}
      trackWidth={trackWidth}
      routeMode={routeMode}
      activeNetId={activeNetId === '' ? null : activeNetId}
      showRatsnest={showRatsnest}
      flipped={flipped}
      markers={markers}
      ariaLabel={t('ui.pcb.canvas')}
      onCommand={dispatch}
      onSelectionChange={setItems}
      onToolChange={setTool}
      onActiveLayerChange={(layer) => setLayers((current) => ({ ...current, active: layer, visible: { ...current.visible, [layer]: true } }))}
      onUndo={() => module.undo()}
      onRedo={() => module.redo()}
      onStatus={translateStatus}
      onCursor={(point) => {
        const readout = cursorReadout.current;
        if (readout) {
          readout.textContent = point ? t('ui.pcb.cursor', { x: formatDecimal(point.x, locale, 3), y: formatDecimal(point.y, locale, 3) }) : '';
        }
      }}
      defaultText={() => silkText}
    />
  );

  if (props.simple) {
    const placed = project.pcb.footprints.length > 0;
    const routed = placed && ratsnest.length === 0 && project.pcb.tracks.length > 0;
    const checked = drc !== null && !drcStale;
    let pending = 0;
    try {
      pending = module.computeSyncPlan().changes.filter((change) => change.type !== 'add_footprint').length;
    } catch {
      pending = 0;
    }
    const steps: Array<{ id: string; label: string; hint: string; done: boolean; busy?: string; disabled?: boolean; run(): void }> = [
      { id: 'autoplace-start', label: t('ui.step.place'), hint: t('ui.autoplace.title'), done: placed && module.footprintsOffBoard().length === 0, disabled: !placed, run: autoPlace },
      {
        id: routing ? 'autoroute-cancel' : 'autoroute-start',
        label: t('ui.step.route'),
        hint: t('ui.step.routeHint'),
        done: routed,
        disabled: !placed,
        ...(routing ? { busy: `${routing.done}/${routing.total}` } : {}),
        run: routing ? () => module.cancelAutoRoute() : startAutoroute,
      },
      {
        id: 'drc-run',
        label: t('ui.step.check'),
        hint: t('ui.step.checkHint'),
        done: checked && drc.errorCount === 0,
        disabled: !placed || checking !== null,
        run: () => {
          setCard('check');
          setItems([]);
          runDrc();
        },
      },
      { id: 'show-3d', label: t('ui.step.view'), hint: t('ui.step.viewHint'), done: false, disabled: !placed, run: () => props.onShow3D?.() },
    ];
    const shown = items.length > 0 ? 'selection' : pending > 0 && card === null ? 'sync' : card;
    return (
      <div className={`nl-workspace nl-workspace--pcb nl-workspace--drawing ${props.className ?? ''}`} data-testid="pcb-workspace" data-layout="simple">
        <div className="nl-steps" role="toolbar" aria-label={t('ui.workspace.pcb')}>
          {steps.map((step, position) => (
            <button key={step.id} type="button" className="nl-steps__step" data-done={step.done} disabled={step.disabled} title={step.hint} data-testid={step.id} onClick={step.run}>
              <i>{step.done ? <Icon name="check" size={13} /> : position + 1}</i>
              {step.label}
              {step.busy ? <small>{step.busy}</small> : null}
            </button>
          ))}
          <span className="nl-toolbar__spacer" />
          <div className="nl-segments" role="group" aria-label={t('ui.pcb.layer')}>
            {copperLayers
              .filter((layer) => layer === 'top_copper' || layer === 'bottom_copper')
              .map((layer) => (
                <button key={layer} type="button" aria-pressed={layers.active === layer} title={t('ui.pcb.layerHint')} data-testid={`pcb-layer-${layer}`} onClick={() => setLayers((current) => ({ ...current, active: layer, visible: { ...current.visible, [layer]: true } }))}>
                  <i style={{ background: layers.colors[layer] }} aria-hidden="true" />
                  {t(layer === 'top_copper' ? 'ui.strip.top' : 'ui.strip.bottom')}
                </button>
              ))}
          </div>
        </div>
        <div className="nl-workspace__body">
          <nav className="nl-strip" role="toolbar" aria-orientation="vertical" aria-label={t('ui.workspace.pcb')}>
            {STRIP.map((group, position) => (
              <div key={position} className="nl-strip__group">
                {group.map((entry) => (
                  <button key={entry.tool} type="button" aria-pressed={tool === entry.tool} title={`${t(entry.hint)}${entry.shortcut ? ` (${entry.shortcut})` : ''}`} data-testid={`pcb-tool-${entry.tool}`} onClick={() => setTool(entry.tool)}>
                    <Icon name={entry.icon} />
                    <span>{t(entry.key)}</span>
                  </button>
                ))}
              </div>
            ))}
            <div className="nl-strip__group">
              <button type="button" title={t('ui.fitboard.title')} data-testid="board-fit" onClick={fitBoard}>
                <Icon name="board" />
                <span>{t('ui.strip.fitBoard')}</span>
              </button>
            </div>
            <span className="nl-strip__space" />
            <ToolButton
              icon="layers"
              title={t('ui.strip.boardSettings')}
              active={card === 'board'}
              testId="pcb-board-card"
              onClick={() => {
                setItems([]);
                setCard(card === 'board' ? null : 'board');
              }}
            />
            <ToolButton icon="fit" title={t('ui.action.fit')} testId="pcb-fit" onClick={() => editorRef.current?.zoomToFit()} />
          </nav>
          <main className="nl-workspace__main">
            <div className="nl-drawing">
              {editor}
              {tool === 'route' ? (
                <div className="nl-float nl-float--options">
                  <Field label={t('ui.term.trackWidth')} value={trackWidth} type="number" step={0.05} suffix="mm" testId="pcb-track-width" onCommit={commitTrackWidth} />
                </div>
              ) : null}
              {tool === 'text' ? (
                <div className="nl-float nl-float--options">
                  <Field label={t('ui.props.text')} value={silkText} testId="pcb-silk-text" onCommit={(value) => setSilkText(value.trim() || 'ARC LABS')} />
                </div>
              ) : null}
              {shown === null ? null : (
                <aside className={`nl-float nl-float--card${shown === 'check' ? ' nl-float--wide' : ''}`} data-testid="pcb-card" data-card={shown}>
                  {shown === 'selection' ? (
                    <div className="nl-float__actions" role="toolbar" aria-label={t('ui.props.title')}>
                      <ToolButton icon="rotate" title={t('ui.action.rotate')} shortcut="R" disabled={footprintIds.length === 0} testId="pcb-rotate" onClick={() => dispatch(rotateFootprints(project, module.pcbContext(), { ids: footprintIds, delta: 90 }).command)} />
                      <ToolButton icon="flip" title={t('ui.action.flipSide')} shortcut="F" disabled={footprintIds.length === 0} testId="pcb-flip" onClick={() => dispatch(flipFootprints(project, module.pcbContext(), { ids: footprintIds }).command)} />
                      <ToolButton
                        icon="delete"
                        title={t('ui.action.delete')}
                        shortcut="Del"
                        testId="pcb-delete"
                        onClick={() => {
                          dispatch(deletePcbItems(project, module.pcbContext(), { items }).command);
                          setItems([]);
                        }}
                      />
                    </div>
                  ) : shown !== 'sync' ? (
                    <div className="nl-float__actions nl-float__actions--end">
                      <ToolButton icon="noConnect" title={t('ui.picker.close')} testId="pcb-card-close" onClick={() => setCard(null)} />
                    </div>
                  ) : null}
                  {shown === 'selection' || shown === 'board' ? <PcbProperties module={module} project={project} items={items} locale={locale} onError={showStatus} /> : null}
                  {shown === 'board' ? <LayerPanel stackup={project.pcb.stackup} layers={layers} locale={locale} onChange={setLayers} /> : null}
                  {shown === 'board' || shown === 'sync' ? <SyncPanel module={module} project={project} locale={locale} onError={showStatus} onApplied={() => showStatus(t('ui.sync.applied'))} /> : null}
                  {shown === 'check' ? (
                    drc ? (
                      <div className="nl-panel__body" data-testid="pcb-drc-panel">
                        <Badge tone={drc.errorCount > 0 ? 'error' : drc.warningCount > 0 ? 'warn' : 'ok'}>{t('ui.check.counts', { errors: drc.errorCount, warnings: drc.warningCount })}</Badge>
                        {drcStale ? <p className="nl-hint nl-hint--warn">{t('ui.check.stale')}</p> : null}
                        <ViolationList violations={drc.violations} locale={locale} emptyText={t('ui.check.drcClean')} testId="pcb-drc-list" onNavigate={navigate} />
                        <p className="nl-hint">{drc.disclaimer}</p>
                      </div>
                    ) : (
                      <p className="nl-hint">{t('ui.busy')}</p>
                    )
                  ) : null}
                </aside>
              )}
            </div>
          </main>
        </div>
        <footer className="nl-statusbar nl-statusbar--drawing" data-testid="pcb-status">
          <span className="nl-statusbar__message">{status !== '' ? status : t(hint)}</span>
          <span className="nl-statusbar__cursor" ref={cursorReadout} data-testid="pcb-cursor" />
          {ratsnest.length > 0 ? (
            <button type="button" className="nl-statusbar__check" title={t('ui.pcb.nextUnroutedHint')} data-testid="unrouted-next" onClick={showNextUnrouted}>
              <Badge tone="warn">{t('ui.pcb.unrouted', { count: ratsnest.length })}</Badge>
            </button>
          ) : null}
        </footer>
      </div>
    );
  }

  return (
    <div className={`nl-workspace nl-workspace--pcb ${props.className ?? ''}`} data-testid="pcb-workspace">
      <div className="nl-toolbar" role="toolbar" aria-label={t('ui.workspace.pcb')}>
        {TOOLS.map((entry) => (
          <ToolButton key={entry.tool} icon={entry.icon} title={t(entry.key)} shortcut={entry.shortcut} active={tool === entry.tool} testId={`pcb-tool-${entry.tool}`} onClick={() => setTool(entry.tool)} />
        ))}
        <ToolSeparator />
        <ToolButton icon="rotate" title={t('ui.action.rotate')} shortcut="R" disabled={footprintIds.length === 0} testId="pcb-rotate" onClick={() => dispatch(rotateFootprints(project, module.pcbContext(), { ids: footprintIds, delta: 90 }).command)} />
        <ToolButton icon="flip" title={t('ui.action.flipSide')} shortcut="F" disabled={footprintIds.length === 0} testId="pcb-flip" onClick={() => dispatch(flipFootprints(project, module.pcbContext(), { ids: footprintIds }).command)} />
        <select
          className="nl-input nl-input--compact"
          aria-label={t('ui.action.align')}
          title={t('ui.action.align')}
          value=""
          disabled={footprintIds.length < 2}
          data-testid="pcb-align"
          onChange={(event) => {
            if (event.target.value !== '') {
              dispatch(alignFootprints(project, module.pcbContext(), { ids: footprintIds, mode: event.target.value as AlignMode }).command);
            }
          }}
        >
          <option value="">{t('ui.action.align')}</option>
          {ALIGN_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t(`ui.align.${mode}`)}
            </option>
          ))}
        </select>
        <ToolButton
          icon="delete"
          title={t('ui.action.delete')}
          shortcut="Del"
          disabled={items.length === 0}
          testId="pcb-delete"
          onClick={() => {
            dispatch(deletePcbItems(project, module.pcbContext(), { items }).command);
            setItems([]);
          }}
        />
        <ToolSeparator />
        <ToolButton icon="undo" title={t('ui.action.undo')} shortcut="Ctrl+Z" disabled={!history.canUndo} testId="pcb-undo" onClick={() => module.undo()} />
        <ToolButton icon="redo" title={t('ui.action.redo')} shortcut="Ctrl+Y" disabled={!history.canRedo} testId="pcb-redo" onClick={() => module.redo()} />
        <ToolSeparator />
        <ToolButton icon="fit" title={t('ui.action.fit')} testId="pcb-fit" onClick={() => editorRef.current?.zoomToFit()} />
        <ToolButton icon="mirror" title={t('ui.pcb.bottomView')} active={flipped} testId="pcb-bottom-view" onClick={() => setFlipped(!flipped)} />
        <ToolSeparator />
        <ToolButton icon="place" title={t('ui.autoplace.title')} label={t('ui.autoplace.label')} testId="autoplace-start" onClick={autoPlace} />
        <ToolButton icon="board" title={t('ui.fitboard.title')} label={t('ui.fitboard.label')} testId="board-fit" onClick={fitBoard} />
        {routing ? (
          <ToolButton icon="stop" title={t('ui.autoroute.cancel')} label={t('ui.autoroute.progress', { done: routing.done, total: routing.total })} testId="autoroute-cancel" onClick={() => module.cancelAutoRoute()} />
        ) : (
          <ToolButton icon="play" title={`${t('ui.term.autoroute')} – ${t('ui.experimental.short')}`} label={t('ui.term.autoroute')} testId="autoroute-start" onClick={startAutoroute} />
        )}
        <ToolButton icon="zone" title={`${t('ui.zones.refill')} – ${t('ui.experimental.short')}`} label={t('ui.zones.refillShort')} disabled={filling || project.pcb.zones.length === 0} testId="zones-refill" onClick={refill} />
        <ToolButton icon="check" title={t('ui.term.drc')} label={checking ? t('ui.busy') : t('ui.term.drc')} disabled={checking !== null} testId="drc-run" onClick={runDrc} />
      </div>
      <div className="nl-optionbar">
        <SelectField
          label={t('ui.props.grid')}
          value={String(grid)}
          testId="pcb-grid"
          options={GRIDS.map((size) => ({ value: String(size), label: size === 0 ? t('ui.pcb.gridOff') : `${formatDecimal(size, locale)} mm` }))}
          onChange={(value) => setGrid(Number(value))}
        />
        <Field
          label={t('ui.term.trackWidth')}
          value={trackWidth}
          type="number"
          step={0.05}
          suffix="mm"
          testId="pcb-track-width"
          onCommit={commitTrackWidth}
        />
        <SelectField
          label={t('ui.pcb.routeMode')}
          value={routeMode}
          testId="pcb-route-mode"
          options={[
            { value: '45', label: t('ui.pcb.route45') },
            { value: '90', label: t('ui.pcb.route90') },
            { value: 'free', label: t('ui.pcb.routeFree') },
          ]}
          onChange={(value) => setRouteMode(value as RouteMode)}
        />
        <label className="nl-field nl-field--layer">
          <span className="nl-field__label">{t('ui.pcb.layer')}</span>
          <span className="nl-field__control">
            {/* The colour of the layer the next track is drawn on, next to its name. */}
            <i className="nl-layerchip" style={{ background: layers.colors[layers.active] }} aria-hidden="true" />
            <select
              value={layers.active}
              data-testid="pcb-active-layer"
              title={t('ui.pcb.layerHint')}
              onChange={(event) => {
                const layer = event.target.value as (typeof copperLayers)[number];
                setLayers((current) => ({ ...current, active: layer, visible: { ...current.visible, [layer]: true } }));
              }}
            >
              {copperLayers.map((layer) => (
                <option key={layer} value={layer}>
                  {t(LAYERS[layer].nameKey)}
                </option>
              ))}
            </select>
          </span>
        </label>
        <SelectField label={t('ui.pcb.activeNet')} value={activeNetId} options={netOptions} testId="pcb-active-net" onChange={(value) => setActiveNetId(value)} />
        <CheckField label={t('ui.pcb.showRatsnest')} checked={showRatsnest} testId="pcb-ratsnest" onChange={setShowRatsnest} />
        {tool === 'text' ? <Field label={t('ui.props.text')} value={silkText} testId="pcb-silk-text" onCommit={(value) => setSilkText(value.trim() || 'ARC LABS')} /> : null}
      </div>
      <div className="nl-workspace__body">
        <main className="nl-workspace__main">
          {editor}
          <footer className="nl-statusbar" data-testid="pcb-status">
            <span className="nl-statusbar__message">{status !== '' ? status : t(hint)}</span>
            <span className="nl-statusbar__cursor" ref={cursorReadout} data-testid="pcb-cursor" />
            <span data-testid="unrouted-count">
              <Badge tone={ratsnest.length === 0 ? 'ok' : 'warn'}>{t('ui.pcb.unrouted', { count: ratsnest.length })}</Badge>
            </span>
            {ratsnest.length > 0 ? (
              <button type="button" className="nl-statusbar__action" title={t('ui.pcb.nextUnroutedHint')} data-testid="unrouted-next" onClick={showNextUnrouted}>
                {t('ui.pcb.nextUnrouted')}
              </button>
            ) : null}
            <span>{t('ui.pcb.activeLayer', { layer: t(LAYERS[layers.active].nameKey) })}</span>
            {zonesStale ? (
              <span data-testid="zones-stale">
                <Badge tone="warn">{t('ui.zones.stale')}</Badge>
              </span>
            ) : null}
          </footer>
        </main>
        <aside className="nl-sidebar nl-sidebar--right" aria-label={t('ui.props.title')}>
          <LayerPanel stackup={project.pcb.stackup} layers={layers} locale={locale} onChange={setLayers} />
          <PcbProperties module={module} project={project} items={items} locale={locale} onError={showStatus} />
          <SyncPanel module={module} project={project} locale={locale} onError={showStatus} onApplied={() => showStatus(t('ui.sync.applied'))} />
          {lastRoute && lastRoute.failed.length > 0 ? (
            <Panel title={t('ui.autoroute.failedTitle', { count: lastRoute.failed.length })} testId="autoroute-failed">
              <ul className="nl-list nl-list--plain">
                {lastRoute.failed.slice(0, 50).map((entry, index) => (
                  <li key={`${entry.fromPadId}-${entry.toPadId}-${index}`}>
                    {project.nets.find((net) => net.id === entry.netId)?.name ?? entry.netId}: {t(`ui.autoroute.reason.${entry.reason}`)}
                  </li>
                ))}
              </ul>
              <p className="nl-hint">{t('ui.autoroute.disclaimer')}</p>
            </Panel>
          ) : null}
          {drc ? (
            <Panel title={t('ui.term.drc')} testId="pcb-drc-panel" actions={<Badge tone={drc.errorCount > 0 ? 'error' : drc.warningCount > 0 ? 'warn' : 'ok'}>{t('ui.check.counts', { errors: drc.errorCount, warnings: drc.warningCount })}</Badge>}>
              {drcStale ? <p className="nl-hint nl-hint--warn">{t('ui.check.stale')}</p> : null}
              <ViolationList violations={drc.violations} locale={locale} emptyText={t('ui.check.drcClean')} testId="pcb-drc-list" onNavigate={navigate} />
              <p className="nl-hint">{drc.disclaimer}</p>
            </Panel>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
