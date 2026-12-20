import { PanelLeft, PanelRight } from 'lucide-react';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { SETTINGS_LIMITS } from '../../shared/settings';
import { useStore, useT } from '../app/hooks';
import { log, registry, togglePanel, updateSettings } from '../app/services';
import { reportDiagnostic, uiStore } from '../app/stores';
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
  const workspace = useStore(uiStore, (state) => state.workspace);
  const leftOpen = useStore(uiStore, (state) => state.leftPanelOpen);
  const rightOpen = useStore(uiStore, (state) => state.rightPanelOpen);
  const leftWidth = useStore(uiStore, (state) => state.leftPanelWidth);
  const rightWidth = useStore(uiStore, (state) => state.rightPanelWidth);
  const bottomOpen = useStore(uiStore, (state) => state.bottomPanelOpen);
  const fullscreen = useStore(uiStore, (state) => state.workspaceFullscreen);
  useResponsivePanels();

  const center = (
    <ErrorBoundary
      key={workspace}
      onError={(error) => {
        reportRegionError(workspace)(error);
        if (workspace === 'design3d') registry.reportFault('@notreda/engine3d', 'render', error);
      }}
      fallback={(error) => <RegionFallback message={error.message} />}
    >
      {workspace === 'design3d' ? <Viewport3D /> : <ModuleSurface workspace={workspace} />}
    </ErrorBoundary>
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
        {leftOpen ? (
          <aside className="nl-panel nl-panel--left" style={{ width: leftWidth }} data-testid="left-panel">
            <ErrorBoundary onError={reportRegionError('left-panel')} fallback={(error) => <RegionFallback message={error.message} />}>
              <LeftPanel />
            </ErrorBoundary>
            <ResizeHandle target="left" />
          </aside>
        ) : (
          <div className="nl-rail nl-rail--left" data-testid="left-rail">
            <IconButton label={t('menu.componentPanel')} hint="Ctrl+B" icon={<PanelLeft {...ICON} />} onClick={() => togglePanel('left')} data-testid="left-expand" />
          </div>
        )}
        <div className="nl-workspace__column">
          <main className="nl-workspace__center" data-testid="workspace-center" data-workspace={workspace}>
            {center}
          </main>
          <div className="nl-workspace__bottom">
            {bottomOpen && <ResizeHandle target="bottom" />}
            <BottomPanel />
          </div>
        </div>
        {rightOpen ? (
          <aside className="nl-panel nl-panel--right" style={{ width: rightWidth }} data-testid="right-panel">
            <ResizeHandle target="right" />
            <ErrorBoundary onError={reportRegionError('properties')} fallback={(error) => <RegionFallback message={error.message} />}>
              <PropertiesPanel />
            </ErrorBoundary>
          </aside>
        ) : (
          <div className="nl-rail nl-rail--right" data-testid="right-rail">
            <IconButton label={t('menu.propertiesPanel')} hint="Ctrl+Alt+B" icon={<PanelRight {...ICON} />} onClick={() => togglePanel('right')} data-testid="right-expand" />
          </div>
        )}
      </div>
      <StatusBar />
    </div>
  );
}
