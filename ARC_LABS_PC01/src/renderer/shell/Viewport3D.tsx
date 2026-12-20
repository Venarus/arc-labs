import { Grid3x3, Hand, Maximize2, Minimize2, MousePointer2, Move, Rotate3d, RotateCw, Scan, Spline, TriangleAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';
import { CAPABILITIES } from '../../integration/capabilities';
import type { Engine3DViewport, ViewOrientation, ViewportTool } from '../../integration/moduleApis';
import type { TranslationKey } from '../../locales';
import { actions } from '../app/actions';
import { useModules, useSession, useStore, useT } from '../app/hooks';
import { registry, setOrientation, setPlacementHandler, setSelection, viewportBus } from '../app/services';
import { settingsStore, uiStore } from '../app/stores';
import { Button, EmptyState, IconButton } from '../ui/controls';
import { ICON } from '../ui/icons';
import { ReferenceGrid, type GridMarker } from './ReferenceGrid';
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

/** Calls into the engine view; a throwing engine is recorded as a module fault. */
function guarded(operation: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    registry.reportFault('@notreda/engine3d', operation, error);
  }
}

/**
 * The 3D design workspace: a host-owned container with camera, selection and
 * manipulation controls. The interactive scene itself is mounted by
 * @notreda/engine3d; until that module is registered a reference grid is shown.
 */
export function Viewport3D() {
  const { t, locale } = useT();
  const modules = useModules();
  const engineAvailable = hasCapability(modules, CAPABILITIES.engine3dViewport);
  const tool = useStore(uiStore, (state) => state.tool);
  const orientation = useStore(uiStore, (state) => state.orientation);
  const gridVisible = useStore(uiStore, (state) => state.gridVisible);
  const fullscreen = useStore(uiStore, (state) => state.workspaceFullscreen);
  const selection = useStore(uiStore, (state) => state.selection);
  const powerPreference = useStore(settingsStore, (state) => state.settings.viewport.powerPreference);
  const projectId = useSession((state) => state.document?.id ?? '');
  const gridSize = useSession((state) => state.document?.settings.grid.size ?? 2.54);
  const components = useSession((state) => state.document?.components ?? null);

  const mounted = useMountedView<'@notreda/engine3d', Engine3DViewport>('@notreda/engine3d', 'createViewport', engineAvailable, (api, container) =>
    api.createViewport(container, {
      gridVisible: uiStore.getState().gridVisible,
      gridSize,
      tool: uiStore.getState().tool,
      orientation: uiStore.getState().orientation,
      powerPreference,
      maxPixelRatio: 2,
    }),
  );
  const view = mounted.view;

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
      else guarded('zoom', () => view.zoom(command.direction));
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
    return () => {
      unsubscribe();
      setPlacementHandler(null);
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

  return (
    <div className="nl-viewport" data-testid="viewport" data-engine={engineAvailable ? mounted.status : 'unavailable'}>
      <div className="nl-viewport__surface">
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
        {TOOLS.map((entry, index) => {
          const usable = engineAvailable || entry.id === 'select';
          return (
            <span key={entry.id} className={index === 4 ? 'nl-viewport__toolgap' : undefined}>
              <IconButton
                label={t(entry.label)}
                hint={usable ? undefined : t('viewport.requiresEngine')}
                icon={entry.icon}
                active={tool === entry.id}
                aria-disabled={!usable}
                data-testid={`tool-${entry.id}`}
                onClick={usable ? () => uiStore.setState({ tool: entry.id }) : undefined}
              />
            </span>
          );
        })}
      </div>

      <div className="nl-viewport__camera" role="toolbar" aria-label={t('viewport.camera')}>
        <div className="nl-segmented nl-segmented--compact" role="group" aria-label={t('viewport.orientation')}>
          {VIEW_BUTTONS.map((entry) => (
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
        <IconButton label={t('viewport.toggleGrid')} icon={<Grid3x3 {...ICON} />} active={gridVisible} data-testid="view-grid" onClick={actions.toggleGrid} />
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
  );
}
