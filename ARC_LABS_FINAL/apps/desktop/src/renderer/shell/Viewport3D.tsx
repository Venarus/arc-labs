import { Grid3x3, Hand, Maximize2, Minimize2, MousePointer2, Move, Rotate3d, RotateCw, Scan, Spline, TriangleAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { SimulationResult } from '@notreda/shared';
import { CAPABILITIES } from '@notreda/core/src/integration/capabilities';
import type { Engine3DViewport, ViewOrientation, ViewportTool } from '@notreda/core/src/integration/moduleApis';
import type { TranslationKey } from '@notreda/core/src/locales/index';
import { actions, dispatchSafely } from '../app/actions';
import { useModules, useSession, useSimpleView, useStore, useT } from '../app/hooks';
import { dispatchEdit, registry, resolveDefinition, setDragPlacementHandler, setOrientation, setPlacementHandler, setSelection, viewportBus } from '../app/services';
import { libraryStore, settingsStore, simulationStore, uiStore } from '../app/stores';
import { unplacedComponents, unresolvedConnections } from '../../integration/eda/unresolved';
import { ScreenDock } from '../../integration/simulation/screens/Screens';
import { readSimulationSettings } from '../../integration/simulation/settings';
import { visualsStore } from '../../integration/simulation/visuals';
import { Button, EmptyState, IconButton } from '../ui/controls';
import { ICON } from '../ui/icons';
import { WireColorPalette } from '../ui/WireColorPalette';
import { AUTOMATIC_WIRE_COLOR } from '../ui/wireColors';
import { ComponentDisplays } from './componentDisplays';
import { ReferenceGrid, type GridMarker } from './ReferenceGrid';
import { OpenBenchCard } from '../tools/registry';
import { Timeline } from '../tools/Timeline';
import { benchView } from '../app/benchView';
import { openBenchMenu } from './benchMenu';
import { BurntNotice, LiveLayers, useBenchEffects, useSurroundings } from './BenchLive';
import { NextStepHint, StartCard } from './StartGuide';
import { hasCapability } from './Toolbar';
import { useMountedView } from './useMountedView';

const TOOLS: { id: ViewportTool; label: TranslationKey; icon: ReactNode; shortcutGroup: 'edit' | 'navigate' }[] = [
  { id: 'select', label: 'viewport.toolSelect', icon: <MousePointer2 {...ICON} />, shortcutGroup: 'edit' },
  { id: 'move', label: 'viewport.toolMove', icon: <Move {...ICON} />, shortcutGroup: 'edit' },
  { id: 'rotate', label: 'viewport.toolRotate', icon: <RotateCw {...ICON} />, shortcutGroup: 'edit' },
  { id: 'wire', label: 'viewport.toolWire', icon: <Spline {...ICON} />, shortcutGroup: 'edit' },
  { id: 'pan', label: 'viewport.toolPan', icon: <Hand {...ICON} />, shortcutGroup: 'navigate' },
  { id: 'orbit', label: 'viewport.toolOrbit', icon: <Rotate3d {...ICON} />, shortcutGroup: 'navigate' },
];

const VIEW_BUTTONS: { id: ViewOrientation; label: TranslationKey }[] = [
  { id: 'isometric', label: 'viewport.viewIsometric' },
  { id: 'top', label: 'viewport.viewTop' },
  { id: 'front', label: 'viewport.viewFront' },
  { id: 'right', label: 'viewport.viewRight' },
];

/** What the simple view keeps: parts are moved by dragging them, and the mouse turns and pans the view with every tool. */
const SIMPLE_TOOLS: readonly ViewportTool[] = ['select', 'wire', 'rotate'];
/** One word under each tool of the simple view. */
const TOOL_CAPTIONS: Record<ViewportTool, TranslationKey> = {
  select: 'viewport.toolSelect',
  move: 'viewport.toolMove',
  rotate: 'viewport.toolRotate',
  wire: 'viewport.toolWireShort',
  pan: 'viewport.toolPan',
  orbit: 'viewport.toolOrbit',
};
const SIMPLE_VIEWS: readonly ViewOrientation[] = ['isometric', 'top'];

const simpleRank = (tool: ViewportTool): number => (SIMPLE_TOOLS.includes(tool) ? SIMPLE_TOOLS.indexOf(tool) : SIMPLE_TOOLS.length);

/** Calls into the engine view; a throwing engine is recorded as a module fault. */
function guarded(operation: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    registry.reportFault('@notreda/engine3d', operation, error);
  }
}

/** A shaft is drawn turning at most this fast, so that its motion stays visible on screen. */
const MAX_DISPLAYED_SHAFT_SPEED = 540;
const SHAFT_FRAME_MS = 33;

/** Rotation speeds the simulation computed, in degrees per second, per component. */
function shaftSpeeds(result: SimulationResult | null): Map<string, number> {
  const speeds = new Map<string, number>();
  for (const state of result?.status === 'completed' ? (result.componentStates ?? []) : []) {
    const speed = state.quantities.motorSpeed;
    if (typeof speed === 'number' && Number.isFinite(speed) && Math.abs(speed) > 1e-6) speeds.set(state.componentId, (speed * 180) / Math.PI);
  }
  return speeds;
}

/** How many entries of each kind the notice lists before it summarises the rest. */
const UNRESOLVED_LISTED = 4;

/**
 * What the schematic declares and the bench does not show: connections that exist in the nets
 * without a wire, and components that were added in the schematic and wait for their place.
 * Nothing is routed or placed automatically; the notice says what is left to do.
 */
function UnresolvedNotice() {
  const { t } = useT();
  const project = useSession((state) => state.document);
  // Internal connections of the definitions decide what counts as joined physically.
  const definitions = useStore(libraryStore, (state) => state.byId);
  const summary = useMemo(() => {
    if (!project) return null;
    const connections = unresolvedConnections(project, resolveDefinition);
    const waiting = unplacedComponents(project);
    if (connections.length === 0 && waiting.length === 0) return null;
    const references = new Map(project.components.map((component) => [component.id, component.reference]));
    const pin = (reference: { componentId: string; pinId: string }): string => `${references.get(reference.componentId) ?? '?'}.${reference.pinId}`;
    return {
      connections: connections.map((wire) => ({ id: wire.id, text: `${pin(wire.from)} ↔ ${pin(wire.to)}`, from: wire.from, to: wire.to })),
      waiting: waiting.map((component) => ({ id: component.id, reference: component.reference })),
    };
    // `definitions` is a dependency on purpose: `resolveDefinition` reads the library that just changed.
  }, [project, definitions]);
  if (!summary) return null;

  const rest = (total: number): string => (total > UNRESOLVED_LISTED ? ` ${t('viewport.unresolvedMore', { count: total - UNRESOLVED_LISTED })}` : '');
  return (
    <div className="nl-viewport__notice nl-viewport__notice--unresolved" data-testid="unresolved-notice" role="status">
      <strong>{t('viewport.unresolvedTitle')}</strong>
      {summary.connections.length > 0 && (
        <>
          <p data-testid="unresolved-connections">
            {t('viewport.unresolvedConnections', { count: summary.connections.length, list: '' })}
            {summary.connections.slice(0, UNRESOLVED_LISTED).map((connection) => (
              // One click makes this connection with a jumper wire - where there is room for one.
              <button
                key={connection.id}
                type="button"
                className="nl-viewport__link"
                data-tip={t('viewport.unresolvedConnectOne')}
                data-testid={`unresolved-connect-${connection.id}`}
                onClick={() => viewportBus.emit({ type: 'connect', connections: [{ from: connection.from, to: connection.to }] })}
              >
                {connection.text}
              </button>
            ))}
            {rest(summary.connections.length)}
          </p>
          <button
            type="button"
            className="nl-viewport__action"
            data-testid="unresolved-connect-all"
            onClick={() => viewportBus.emit({ type: 'connect', connections: summary.connections.map((connection) => ({ from: connection.from, to: connection.to })) })}
          >
            {t('viewport.unresolvedConnectAll')}
          </button>
        </>
      )}
      {summary.waiting.length > 0 && (
        <p data-testid="unresolved-components">
          {t('viewport.unresolvedComponents', { count: summary.waiting.length, list: '' })}
          {summary.waiting.slice(0, UNRESOLVED_LISTED).map((component) => (
            <button key={component.id} type="button" className="nl-viewport__link" onClick={() => setSelection({ kind: 'component', id: component.id })}>
              {component.reference}
            </button>
          ))}
          {rest(summary.waiting.length)}
        </p>
      )}
      <p className="nl-viewport__hint nl-viewport__hint--text">{t('viewport.unresolvedHint')}</p>
    </div>
  );
}

/**
 * The 3D design workspace: a host-owned container with camera, selection and
 * manipulation controls. The interactive scene itself is mounted by
 * @notreda/engine3d; until that module is registered a reference grid is shown.
 */
export function Viewport3D() {
  const { t, locale } = useT();
  const simple = useSimpleView();
  const modules = useModules();
  const engineAvailable = hasCapability(modules, CAPABILITIES.engine3dViewport);
  const tool = useStore(uiStore, (state) => state.tool);
  const orientation = useStore(uiStore, (state) => state.orientation);
  const gridVisible = useStore(uiStore, (state) => state.gridVisible);
  const fullscreen = useStore(uiStore, (state) => state.workspaceFullscreen);
  const selection = useStore(uiStore, (state) => state.selection);
  const powerPreference = useStore(settingsStore, (state) => state.settings.viewport.powerPreference);
  const quality = useStore(settingsStore, (state) => state.settings.viewport.quality);
  // Only a result of the circuit as it is now is displayed.
  const computed = useStore(simulationStore, (state) => (state.outdated ? null : (state.results[state.results.length - 1] ?? null)));
  const display = useSession((state) => readSimulationSettings(state.document).display);
  const projectId = useSession((state) => state.document?.id ?? '');
  const gridSize = useSession((state) => state.document?.settings.grid.size ?? 2.54);
  const components = useSession((state) => state.document?.components ?? null);
  const definitions = useStore(libraryStore, (state) => state.byId);

  const mounted = useMountedView<'@notreda/engine3d', Engine3DViewport>('@notreda/engine3d', 'createViewport', engineAvailable, (api, container) =>
    api.createViewport(container, {
      gridVisible: uiStore.getState().gridVisible,
      gridSize,
      tool: uiStore.getState().tool,
      orientation: uiStore.getState().orientation ?? 'isometric',
      powerPreference,
      maxPixelRatio: 2,
      quality: settingsStore.getState().settings.viewport.quality,
    }),
  );
  const view = mounted.view;

  useEffect(() => {
    if (view?.setQuality) guarded('setQuality', () => view.setQuality?.(quality));
  }, [view, quality]);

  // What the simulation module computed is shown on the components: LED light, indicator
  // states, moving parts. The view displays values; it never produces any.
  useEffect(() => {
    if (!view?.applySimulationResult) return;
    const options = { netVoltages: display.netVoltages, pinCurrents: display.pinCurrents };
    // Notes about the whole circuit (which node is the reference, for example) belong to the
    // result panel. In the 3D view only findings that concern a place on the bench are labelled.
    const result = computed && { ...computed, diagnostics: computed.diagnostics.filter((entry) => entry.severity !== 'info') };
    guarded('applySimulationResult', () => view.applySimulationResult?.(result, options));
    const speeds = shaftSpeeds(result);
    if (!result || speeds.size === 0) return;

    // A motor shaft turns while the computed speed is not zero. The angle shown is the speed
    // integrated over real time, limited so that the rotation remains visible.
    const angles = new Map<string, number>();
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now: number) {
      frame = requestAnimationFrame(tick);
      const elapsed = now - last;
      if (elapsed < SHAFT_FRAME_MS || document.hidden) return;
      last = now;
      const componentStates = (result.componentStates ?? []).map((state) => {
        const speed = speeds.get(state.componentId);
        if (speed === undefined) return state;
        const shown = Math.sign(speed) * Math.min(Math.abs(speed), MAX_DISPLAYED_SHAFT_SPEED);
        const angle = ((angles.get(state.componentId) ?? 0) + (shown * Math.min(elapsed, 100)) / 1000) % 360;
        angles.set(state.componentId, angle);
        // `angularVelocityDeg` is the channel the motor models of the library bind their shaft to.
        return { ...state, quantities: { ...state.quantities, angularVelocityDeg: angle } };
      });
      guarded('applySimulationResult', () => view.applySimulationResult?.({ ...result, componentStates }, options));
    });
    return () => cancelAnimationFrame(frame);
  }, [view, computed, display.netVoltages, display.pinCurrents]);

  useEffect(() => {
    benchView.setState({ view });
    return () => benchView.setState({ view: null });
  }, [view]);

  useEffect(
    () =>
      view?.onMenuRequest?.((request) => {
        const box = mounted.containerRef.current?.getBoundingClientRect();
        if (box) openBenchMenu(request, box);
      }),
    [view, mounted.containerRef],
  );

  useBenchEffects(view);
  useSurroundings(view);

  // The screens of instruments and display modules show what the simulation reported for them:
  // the reading of a multimeter, the traces of an oscilloscope, the characters of an LCD, the
  // pixels of an OLED.
  const displays = useMemo(() => (view ? new ComponentDisplays(view, resolveDefinition) : null), [view]);
  useEffect(() => () => displays?.dispose(), [displays]);
  const document_ = useSession((state) => state.document);
  const visuals = useStore(visualsStore, (state) => state.visuals);
  useEffect(() => {
    if (!displays) return;
    guarded('setComponentDisplay', () => displays.update(document_, computed, visuals));
    // How many screens the bench has and how many of them show a picture, for diagnostics and tests.
    const { screens, lit, paints } = displays.getStatistics();
    mounted.containerRef.current?.setAttribute('data-screens', `${lit}/${screens}`);
    mounted.containerRef.current?.setAttribute('data-screen-paints', String(paints));
    // `definitions` is a dependency on purpose: a screen appears once its definition is known.
  }, [displays, document_, computed, visuals, definitions, mounted.containerRef]);

  // The colour of the wires that are drawn next. A selected wire shows its own colour in the
  // palette, and choosing a colour there recolours it - one command, one undo step; the two
  // pins the wire joins are not touched.
  const wireColor = useStore(uiStore, (state) => state.wireColor);
  const selectedWire = useSession((state) => (selection?.kind === 'wire' ? (state.document?.wires.find((wire) => wire.id === selection.id) ?? null) : null));
  useEffect(() => {
    if (view?.setWireColor) guarded('setWireColor', () => view.setWireColor?.(wireColor));
  }, [view, wireColor]);
  // With the wire tool the palette belongs to the wires that are about to be drawn - also right
  // after a wire was finished and is still selected. With the other tools it belongs to the
  // selected wire.
  const recolouring = tool !== 'wire' && selectedWire !== null;
  const chooseWireColor = (color: string): void => {
    // A single wire of another colour leaves the automatic colours of new wires on.
    if (!recolouring || wireColor !== AUTOMATIC_WIRE_COLOR) uiStore.setState({ wireColor: color });
    if (recolouring && selectedWire.color?.toLowerCase() !== color.toLowerCase()) {
      dispatchSafely(() => dispatchEdit({ type: 'wire/update', wireId: selectedWire.id, patch: { color: color.toUpperCase() } }));
    }
  };

  // Keep the engine view in step with the host controls.
  useEffect(() => {
    if (view) guarded('setTool', () => view.setTool(tool));
  }, [view, tool]);
  useEffect(() => {
    if (view) guarded('setGridVisible', () => view.setGridVisible(gridVisible));
  }, [view, gridVisible]);
  useEffect(() => {
    if (!view) return;
    const unsubscribe = viewportBus.subscribe((command) => {
      if (command.type === 'view') guarded('setView', () => view.setView(command.orientation));
      else if (command.type === 'fit') guarded('zoomToFit', () => view.zoomToFit());
      else if (command.type === 'zoom') guarded('zoom', () => view.zoom(command.direction));
      else if (command.type === 'connect') {
        // Each connection is made where there is room for a wire; the view says which ones are not.
        guarded('connectPins', () => {
          for (const connection of command.connections) view.connectPins?.(connection.from, connection.to);
        });
      } else if (command.action === 'duplicate') guarded('duplicateSelection', () => view.duplicateSelection?.());
      else if (command.action === 'select-all') guarded('selectAll', () => view.selectAll?.());
      else guarded('rotateSelection', () => view.rotateSelection?.(command.action === 'rotate-clockwise' ? 'clockwise' : 'counter-clockwise'));
    });
    setPlacementHandler(
      typeof view.beginPlacement === 'function' && registry.hasCapability(CAPABILITIES.engine3dPlacement)
        ? (definitionId) => {
            let started = false;
            guarded('beginPlacement', () => {
              view.beginPlacement?.(definitionId);
              started = true;
            });
            return started;
          }
        : null,
    );
    // A component dragged out of the library panel is placed where it is dropped on the view.
    setDragPlacementHandler(
      typeof view.beginDragPlacement === 'function' && registry.hasCapability(CAPABILITIES.engine3dPlacement)
        ? {
            begin: (definitionId) => {
              let started = false;
              guarded('beginDragPlacement', () => {
                started = view.beginDragPlacement?.(definitionId) === true;
              });
              return started;
            },
            end: () => guarded('endDragPlacement', () => view.endDragPlacement?.()),
          }
        : null,
    );
    return () => {
      unsubscribe();
      setPlacementHandler(null);
      setDragPlacementHandler(null);
    };
  }, [view]);

  // Without an engine only selection is meaningful; fall back to it.
  useEffect(() => {
    if (!engineAvailable && tool !== 'select') uiStore.setState({ tool: 'select' });
  }, [engineAvailable, tool]);

  const markers = useMemo<GridMarker[]>(
    () => (components ?? []).map((component) => ({ id: component.id, label: component.reference, position: component.transform.position })),
    [components],
  );

  // A view that was turned by hand is no longer "Üst" or "İzometrik": the button of the named
  // view loses its highlight as soon as a turning drag has moved. The right button turns the view
  // (with Shift it pans), the middle button turns it with Shift, the orbit tool with the left button.
  const turning = useRef<{ x: number; y: number } | null>(null);
  const onPointerDownCapture = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const turns = event.button === 2 ? !event.shiftKey : event.button === 1 ? event.shiftKey : event.button === 0 && uiStore.getState().tool === 'orbit';
    turning.current = turns ? { x: event.clientX, y: event.clientY } : null;
  };
  const onPointerMoveCapture = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const start = turning.current;
    if (!start || uiStore.getState().orientation === null) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) uiStore.setState({ orientation: null });
  };
  const onPointerUpCapture = (): void => {
    turning.current = null;
  };

  // A tool or a view that was chosen with the keyboard or the menu shows its button also in the simple view.
  const tools = simple ? [...TOOLS].sort((a, b) => simpleRank(a.id) - simpleRank(b.id)).filter((entry) => SIMPLE_TOOLS.includes(entry.id) || entry.id === tool) : TOOLS;
  const views = simple ? VIEW_BUTTONS.filter((entry) => SIMPLE_VIEWS.includes(entry.id) || entry.id === orientation) : VIEW_BUTTONS;

  return (
    <div className="nl-bench">
      <OpenBenchCard />
    <div className={`nl-viewport${simple ? ' nl-viewport--simple' : ''}`} data-testid="viewport" data-engine={engineAvailable ? mounted.status : 'unavailable'} data-orientation={orientation ?? 'free'}>
      <div className="nl-viewport__surface" onPointerDownCapture={onPointerDownCapture} onPointerMoveCapture={onPointerMoveCapture} onPointerUpCapture={onPointerUpCapture} onPointerCancelCapture={onPointerUpCapture}>
        <div className="nl-viewport__engine" ref={mounted.containerRef} />
        {!engineAvailable && (
          <ReferenceGrid
            markers={markers}
            selectedId={selection?.kind === 'component' ? selection.id : null}
            gridVisible={gridVisible}
            gridSize={gridSize}
            fitKey={projectId}
            locale={locale}
            onSelect={(id) => setSelection(id ? { kind: 'component', id } : null)}
          />
        )}
      </div>

      <div className="nl-viewport__tools" role="toolbar" aria-label={t('viewport.tools')} aria-orientation="vertical">
        {tools.map((entry, index) => {
          const usable = engineAvailable || entry.id === 'select';
          return (
            <span key={entry.id} className={!simple && index === 4 ? 'nl-viewport__toolgap' : undefined}>
              <IconButton
                label={t(entry.label)}
                hint={usable ? undefined : t('viewport.requiresEngine')}
                icon={entry.icon}
                active={tool === entry.id}
                aria-disabled={!usable}
                data-testid={`tool-${entry.id}`}
                onClick={usable ? () => uiStore.setState({ tool: entry.id }) : undefined}
              />
              {simple && <small aria-hidden="true">{t(TOOL_CAPTIONS[entry.id])}</small>}
            </span>
          );
        })}
      </div>

      {engineAvailable && (tool === 'wire' || selectedWire) && (
        <div className="nl-viewport__wirecolor" data-testid="viewport-wire-color" data-mode={recolouring ? 'selected' : 'new'} data-tip={t('viewport.wireColorHint')}>
          <span>{t(recolouring ? 'viewport.wireColor' : 'viewport.wireColorNew')}</span>
          <WireColorPalette value={recolouring ? (selectedWire.color ?? null) : wireColor} label={t('viewport.wireColor')} testId="wire-color" automatic={!recolouring} onChange={chooseWireColor} />
        </div>
      )}

      <div className="nl-viewport__camera" role="toolbar" aria-label={t('viewport.camera')}>
        <div className="nl-segmented nl-segmented--compact" role="group" aria-label={t('viewport.orientation')}>
          {views.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={orientation === entry.id ? 'is-active' : ''}
              aria-pressed={orientation === entry.id}
              data-testid={`view-${entry.id}`}
              onClick={() => setOrientation(entry.id)}
            >
              {t(entry.label)}
            </button>
          ))}
        </div>
        <span className="nl-viewport__divider" />
        <IconButton label={t('viewport.zoomOut')} icon={<ZoomOut {...ICON} />} data-testid="view-zoom-out" onClick={actions.zoomOut} />
        <IconButton label={t('viewport.zoomIn')} icon={<ZoomIn {...ICON} />} data-testid="view-zoom-in" onClick={actions.zoomIn} />
        <IconButton label={t('viewport.zoomToFit')} icon={<Scan {...ICON} />} data-testid="view-zoom-fit" onClick={actions.zoomToFit} />
        <span className="nl-viewport__divider" />
        {!simple && <IconButton label={t('viewport.toggleGrid')} icon={<Grid3x3 {...ICON} />} active={gridVisible} data-testid="view-grid" onClick={actions.toggleGrid} />}
        <IconButton
          label={fullscreen ? t('viewport.exitFullscreen') : t('viewport.enterFullscreen')}
          hint="F11"
          icon={fullscreen ? <Minimize2 {...ICON} /> : <Maximize2 {...ICON} />}
          active={fullscreen}
          data-testid="view-fullscreen"
          onClick={actions.toggleFullscreen}
        />
      </div>

      {!engineAvailable && (
        <div className="nl-viewport__notice" data-testid="engine-notice">
          <strong>{t('viewport.engineMissingTitle')}</strong>
          <p>{t('viewport.engineMissingText')}</p>
          <p className="nl-viewport__hint">{t('viewport.navigationHint')}</p>
          <p className="nl-viewport__hint">
            {t('viewport.gridPitch', { size: new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(gridSize) })} · {t('viewport.markersLegend')}
          </p>
        </div>
      )}

      {engineAvailable && mounted.status !== 'failed' && <UnresolvedNotice />}
      {engineAvailable && mounted.status === 'ready' && <ScreenDock project={document_} result={computed} />}

      {/* An empty bench says how a circuit is started; the note goes with the first part. */}
      {simple && engineAvailable && mounted.status === 'ready' && components?.length === 0 && <StartCard />}
      {engineAvailable && mounted.status === 'ready' && <NextStepHint />}
      {engineAvailable && mounted.status === 'ready' && <LiveLayers />}
      {engineAvailable && mounted.status === 'ready' && <Timeline />}
      {engineAvailable && mounted.status === 'ready' && <BurntNotice />}
      {!simple && engineAvailable && mounted.status === 'ready' && components !== null && components.length === 0 && (
        <div className="nl-viewport__notice nl-viewport__notice--start" data-testid="bench-empty-hint" role="note">
          <strong>{t('viewport.emptyTitle')}</strong>
          <ol>
            <li>{t('viewport.emptyStep1')}</li>
            <li>{t('viewport.emptyStep2')}</li>
            <li>{t('viewport.emptyStep3')}</li>
          </ol>
          <p className="nl-viewport__hint nl-viewport__hint--text">{t('viewport.emptyNavigation')}</p>
        </div>
      )}

      {engineAvailable && mounted.status === 'failed' && (
        <div className="nl-surface__overlay">
          <EmptyState
            icon={<TriangleAlert size={26} strokeWidth={1.3} />}
            title={t('viewport.engineFailedTitle')}
            text={mounted.error ?? ''}
            action={
              <Button variant="secondary" onClick={mounted.retry}>
                {t('common.retry')}
              </Button>
            }
          />
        </div>
      )}
    </div>
    </div>
  );
}
