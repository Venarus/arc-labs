import { PanelLeft, PanelRight } from 'lucide-react';
import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { SETTINGS_LIMITS } from '@notreda/core/src/shared/settings';
import { useSession, useSimpleView, useStore, useT } from '../app/hooks';
import { log, registry, togglePanel, updateSettings } from '../app/services';
import { panelOpen, reportDiagnostic, uiStore } from '../app/stores';
import { EmptyState, IconButton } from '../ui/controls';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { ICON } from '../ui/icons';
import { BottomPanel } from './BottomPanel';
import { LeftPanel } from './LeftPanel';
import { ModuleSurface } from './ModuleSurface';
import { PropertiesPanel } from './PropertiesPanel';
import { StatusBar } from './StatusBar';
import { Toolbar } from './Toolbar';
import { Viewport3D } from './Viewport3D';

/** Below this window width the properties panel yields its space to the viewport. */
const COMPACT_WIDTH = 1180;

type ResizeTarget = 'left' | 'right' | 'bottom';

function ResizeHandle({ target }: { target: ResizeTarget }) {
  const drag = useRef<{ start: number; initial: number } | null>(null);
  const limits = target === 'left' ? SETTINGS_LIMITS.leftPanelWidth : target === 'right' ? SETTINGS_LIMITS.rightPanelWidth : SETTINGS_LIMITS.bottomPanelHeight;
  const key = target === 'left' ? 'leftPanelWidth' : target === 'right' ? 'rightPanelWidth' : 'bottomPanelHeight';

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { start: target === 'bottom' ? event.clientY : event.clientX, initial: uiStore.getState()[key] };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const state = drag.current;
    if (!state) return;
    const delta = (target === 'bottom' ? event.clientY : event.clientX) - state.start;
    const size = state.initial + (target === 'left' ? delta : -delta);
    uiStore.setState({ [key]: Math.round(Math.min(limits.max, Math.max(limits.min, size))) });
  };
  const onPointerUp = (): void => {
    if (!drag.current) return;
    drag.current = null;
    void updateSettings({ ui: { [key]: uiStore.getState()[key] } });
  };

  return (
    <div
      className={`nl-resize nl-resize--${target}`}
      role="separator"
      aria-orientation={target === 'bottom' ? 'horizontal' : 'vertical'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    />
  );
}

/** Limits of the share the simulation workbench takes of the centre: neither the laboratory nor the workbench disappears. */
const SPLIT_LIMITS = { min: 0.25, max: 0.75 };

/**
 * The line between the 3D laboratory and the simulation workbench, which stands below the laboratory or
 * at its right. Dragging the line gives the one more room and the other less; a double click restores the
 * even split. Arrow keys move it in small steps.
 */
function SplitHandle({ label }: { label: string }) {
  const dragging = useRef(false);
  const split = useStore(uiStore, (state) => state.simulationSplit);
  const beside = useStore(uiStore, (state) => state.simulationLayout) === 'side';
  const setSplit = (share: number): void => uiStore.setState({ simulationSplit: Math.min(SPLIT_LIMITS.max, Math.max(SPLIT_LIMITS.min, share)) });
  const follow = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const centre = event.currentTarget.closest('.nl-center');
    if (!centre) return;
    const box = centre.getBoundingClientRect();
    if (box.height > 0 && box.width > 0) setSplit(beside ? (box.right - event.clientX) / box.width : (box.bottom - event.clientY) / box.height);
  };
  return (
    <div
      className="nl-center__handle"
      role="separator"
      tabIndex={0}
      aria-orientation={beside ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuemin={Math.round(SPLIT_LIMITS.min * 100)}
      aria-valuemax={Math.round(SPLIT_LIMITS.max * 100)}
      aria-valuenow={Math.round(split * 100)}
      title={label}
      data-testid="center-split"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
      }}
      onPointerMove={(event) => {
        if (dragging.current) follow(event);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onDoubleClick={() => setSplit(0.48)}
      onKeyDown={(event) => {
        if (event.key === (beside ? 'ArrowLeft' : 'ArrowUp')) setSplit(split + 0.04);
        else if (event.key === (beside ? 'ArrowRight' : 'ArrowDown')) setSplit(split - 0.04);
        else return;
        event.preventDefault();
      }}
    />
  );
}

/** Collapses the properties panel on narrow windows so the workspace stays dominant, and restores it afterwards. */
function useResponsivePanels(): void {
  useEffect(() => {
    let compact = false;
    let collapsedAutomatically = false;
    // Acts only when the window crosses the threshold, so a panel reopened by the user stays open.
    const update = (): void => {
      const nowCompact = window.innerWidth < COMPACT_WIDTH;
      if (nowCompact === compact) return;
      compact = nowCompact;
      if (nowCompact && uiStore.getState().rightPanelOpen) {
        collapsedAutomatically = true;
        uiStore.setState({ rightPanelOpen: false });
      } else if (!nowCompact && collapsedAutomatically) {
        collapsedAutomatically = false;
        uiStore.setState({ rightPanelOpen: true });
      }
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
}

function RegionFallback({ message }: { message: string }) {
  const { t } = useT();
  return <EmptyState title={t('errors.UNKNOWN')} text={message} />;
}

const reportRegionError = (region: string) => (error: Error) => {
  log('error', 'ui', `Region "${region}" failed: ${error.stack ?? error.message}`);
  reportDiagnostic('error', 'app', `${region}: ${error.message}`);
};

export function Workspace() {
  const { t } = useT();
  const simple = useSimpleView();
  const workspace = useStore(uiStore, (state) => state.workspace);
  const selection = useStore(uiStore, (state) => state.selection);
  const selected = useSession((state) => selection !== null && state.document !== null && (selection.kind === 'component' ? state.document.components : selection.kind === 'wire' ? state.document.wires : state.document.nets).some((entry) => entry.id === selection.id));
  const leftOpen = useStore(uiStore, (state) => panelOpen(state, 'left'));
  const rightOpen = useStore(uiStore, (state) => panelOpen(state, 'right'));
  const leftWidth = useStore(uiStore, (state) => state.leftPanelWidth);
  const rightWidth = useStore(uiStore, (state) => state.rightPanelWidth);
  const bottomOpen = useStore(uiStore, (state) => state.bottomPanelOpen);
  const fullscreen = useStore(uiStore, (state) => state.workspaceFullscreen);
  const simulationSplit = useStore(uiStore, (state) => state.simulationSplit);
  const simulationLayout = useStore(uiStore, (state) => state.simulationLayout);
  useResponsivePanels();

  // The 3D laboratory stays mounted between "3D Tasarım" and "Simülasyon": the simulation
  // workspace shows the same scene above (or left of) the analysis and instrument panels.
  const showsLaboratory = workspace === 'design3d' || workspace === 'simulation';
  // In the simple view the bench takes the whole width. The properties of what is selected float over it
  // and go with the selection; the editors of the schematic and the board keep their panels.
  const floatingProperties = simple && showsLaboratory;
  // Every wire is selected once it is drawn: with the wire tool in hand the card would only be in the way.
  const drawing = useStore(uiStore, (state) => state.tool === 'wire');
  const inspecting = floatingProperties && rightOpen && selected && !drawing && !fullscreen;
  const center = (
    <div
      className={`nl-center${workspace === 'simulation' ? ` nl-center--split nl-center--${simulationLayout}` : ''}`}
      data-layout={workspace === 'simulation' ? simulationLayout : undefined}
      style={workspace === 'simulation' ? ({ '--nl-split': `${(simulationSplit * 100).toFixed(1)}%` } as CSSProperties) : undefined}
    >
      {showsLaboratory && (
        <div className="nl-center__cell" key="laboratory" data-testid="center-laboratory">
          <ErrorBoundary
            onError={(error) => {
              reportRegionError('design3d')(error);
              registry.reportFault('@notreda/engine3d', 'render', error);
            }}
            fallback={(error) => <RegionFallback message={error.message} />}
          >
            <Viewport3D />
          </ErrorBoundary>
          {inspecting && (
            <aside className="nl-inspector" data-testid="right-panel">
              <ErrorBoundary onError={reportRegionError('properties')} fallback={(error) => <RegionFallback message={error.message} />}>
                <PropertiesPanel floating />
              </ErrorBoundary>
            </aside>
          )}
        </div>
      )}
      {workspace !== 'design3d' && (
        <div className="nl-center__cell" key={workspace} data-testid="center-surface">
          {workspace === 'simulation' && <SplitHandle label={t('workspaces.splitHandle')} />}
          <ErrorBoundary onError={reportRegionError(workspace)} fallback={(error) => <RegionFallback message={error.message} />}>
            <ModuleSurface workspace={workspace} />
          </ErrorBoundary>
        </div>
      )}
    </div>
  );

  if (fullscreen) {
    return (
      <div className="nl-workspace nl-workspace--fullscreen" data-testid="workspace" data-fullscreen="true">
        <main className="nl-workspace__center" data-testid="workspace-center" data-workspace={workspace}>
          {center}
        </main>
      </div>
    );
  }

  return (
    <div className="nl-workspace" data-testid="workspace" data-fullscreen="false">
      <Toolbar />
      <div className="nl-workspace__main">
        {/* The editors bring the panels they need; in the simple view the folded ones of the shell leave no rail beside them. */}
        {leftOpen ? (
          <aside className="nl-panel nl-panel--left" style={{ width: leftWidth }} data-testid="left-panel">
            <ErrorBoundary onError={reportRegionError('left-panel')} fallback={(error) => <RegionFallback message={error.message} />}>
              <LeftPanel />
            </ErrorBoundary>
            <ResizeHandle target="left" />
          </aside>
        ) : simple && !showsLaboratory ? null : (
          <div className="nl-rail nl-rail--left" data-testid="left-rail">
            <IconButton label={t('menu.componentPanel')} hint="Ctrl+B" icon={<PanelLeft {...ICON} />} onClick={() => togglePanel('left')} data-testid="left-expand" />
          </div>
        )}
        <div className="nl-workspace__column">
          <main className="nl-workspace__center" data-testid="workspace-center" data-workspace={workspace}>
            {center}
          </main>
          {/* The simple view opens this panel from the status bar and shows nothing of it before. */}
          {(!simple || bottomOpen) && (
            <div className="nl-workspace__bottom">
              {bottomOpen && <ResizeHandle target="bottom" />}
              <BottomPanel />
            </div>
          )}
        </div>
        {floatingProperties ? null : rightOpen ? (
          <aside className="nl-panel nl-panel--right" style={{ width: rightWidth }} data-testid="right-panel">
            <ResizeHandle target="right" />
            <ErrorBoundary onError={reportRegionError('properties')} fallback={(error) => <RegionFallback message={error.message} />}>
              <PropertiesPanel />
            </ErrorBoundary>
          </aside>
        ) : simple ? null : (
          <div className="nl-rail nl-rail--right" data-testid="right-rail">
            <IconButton label={t('menu.propertiesPanel')} hint="Ctrl+Alt+B" icon={<PanelRight {...ICON} />} onClick={() => togglePanel('right')} data-testid="right-expand" />
          </div>
        )}
      </div>
      <StatusBar />
    </div>
  );
}
