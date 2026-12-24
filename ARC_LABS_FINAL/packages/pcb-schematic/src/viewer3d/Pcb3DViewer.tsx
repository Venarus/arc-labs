import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import type { FootprintLibrary } from '../footprints/registry';
import { flattenPcb } from '../pcb/flatten';
import type { Project } from '../shared/types';
import type { SymbolLibrary } from '../symbols/registry';
import { ToolButton, ToolSeparator, useTranslator } from '../ui/kit';
import type { ModelResolution, ModelSlot, ViewerQuality } from './buildPcbScene';
import type { Pcb3DView, Projection, ViewPreset } from './Pcb3DView';

/**
 * Everything that needs Three.js is loaded on demand, the first time a viewer
 * is mounted. Importing the React entry of the module therefore does not load
 * (or require) "three"; hosts that only use the 2D editors never pay for it.
 */
type ViewerRuntime = typeof import('./index');
let runtimePromise: Promise<ViewerRuntime> | null = null;
function loadViewerRuntime(): Promise<ViewerRuntime> {
  if (!runtimePromise) {
    runtimePromise = import('./index');
    // A failed load (for example "three" missing in the host) may be retried by the next viewer.
    runtimePromise.catch(() => {
      runtimePromise = null;
    });
  }
  return runtimePromise;
}

export interface Pcb3DViewerProps {
  project: Project;
  footprints: FootprintLibrary;
  symbols: SymbolLibrary;
  quality?: ViewerQuality;
  locale?: string;
  className?: string;
  /** URL of the GLB model for a footprint instance; null keeps the placeholder. */
  resolveModelUrl?: (slot: ModelSlot) => ModelResolution;
  /** Called once with the result of the WebGL probe. */
  onWebglStatus?(available: boolean): void;
}

/** Host element of the viewer with the automation hook used by the end-to-end tests. */
export interface ViewerHostElement extends HTMLDivElement {
  notredaView?: Pcb3DView;
}

export interface Pcb3DViewerHandle {
  getView(): Pcb3DView | null;
  setView(preset: ViewPreset): void;
  /** Time of the most recent scene build in milliseconds. */
  lastBuildMs(): number;
}

/**
 * Interactive 3D view of the PCB document. Rebuilds its scene whenever the
 * board, the footprints, the copper or the components change. When WebGL is not
 * available it shows a notice instead; the 2D editors keep working.
 */
export const Pcb3DViewer = forwardRef<Pcb3DViewerHandle, Pcb3DViewerProps>(function Pcb3DViewer(props, ref): ReactNode {
  const t = useTranslator(props.locale);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<Pcb3DView | null>(null);
  const runtimeRef = useRef<ViewerRuntime | null>(null);
  const buildMsRef = useRef(0);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [projection, setProjection] = useState<Projection>('perspective');
  const [explode, setExplode] = useState(0);
  const [stats, setStats] = useState({ placeholders: 0, triangles: 0, builds: 0, buildMs: 0, models: 0 });
  /** Counts created views, so the scene is rebuilt for a view that appears after an asynchronous load. */
  const [viewGeneration, setViewGeneration] = useState(0);
  const statusRef = useRef(props.onWebglStatus);
  statusRef.current = props.onWebglStatus;
  const resolveRef = useRef(props.resolveModelUrl);
  resolveRef.current = props.resolveModelUrl;

  useImperativeHandle(ref, () => ({
    getView: () => viewRef.current,
    setView: (preset) => viewRef.current?.setView(preset),
    lastBuildMs: () => buildMsRef.current,
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return undefined;
    }
    let view: Pcb3DView | null = null;
    let unmounted = false;
    const report = (ok: boolean): void => {
      setAvailable(ok);
      statusRef.current?.(ok);
    };
    loadViewerRuntime().then(
      (runtime) => {
        if (unmounted) {
          return;
        }
        let ok = runtime.isWebglAvailable();
        if (ok) {
          try {
            view = new runtime.Pcb3DView(host, {
              quality: props.quality ?? 'medium',
              resolveModelUrl: (slot) => resolveRef.current?.(slot) ?? null,
            });
          } catch {
            ok = false;
          }
        }
        runtimeRef.current = runtime;
        viewRef.current = view;
        // Automation hook: lets end-to-end tests inspect the camera and read back rendered pixels.
        (host as ViewerHostElement).notredaView = view ?? undefined;
        if (view) {
          setViewGeneration((generation) => generation + 1);
        }
        report(ok);
      },
      () => {
        // The 3D runtime could not be loaded: same fallback as a missing WebGL context.
        if (!unmounted) {
          report(false);
        }
      },
    );
    return () => {
      unmounted = true;
      delete (host as ViewerHostElement).notredaView;
      view?.dispose();
      viewRef.current = null;
    };
  }, [props.quality]);

  useEffect(() => {
    const view = viewRef.current;
    const runtime = runtimeRef.current;
    if (!view || !runtime || available !== true) {
      return undefined;
    }
    const timer = setTimeout(() => {
      const started = performance.now();
      const flat = flattenPcb(props.project, props.footprints, props.symbols);
      const scene = runtime.buildPcbScene(props.project, flat, props.footprints, { quality: props.quality ?? 'medium' });
      const loading = view.setContent(scene);
      buildMsRef.current = performance.now() - started;
      const buildMs = buildMsRef.current;
      setStats((previous) => ({ placeholders: scene.stats.placeholders, triangles: Math.round(scene.stats.triangles), builds: previous.builds + 1, buildMs, models: 0 }));
      void loading.then((models) => {
        if (viewRef.current === view && models > 0) {
          setStats((previous) => ({ ...previous, models, placeholders: Math.max(0, previous.placeholders - models) }));
        }
      });
    }, 60);
    return () => clearTimeout(timer);
  }, [available, viewGeneration, props.project.pcb, props.project.components, props.project.nets, props.footprints, props.symbols, props.quality, props.project]);

  useEffect(() => {
    viewRef.current?.setExplode(explode);
  }, [explode, viewGeneration]);

  const toggleProjection = (): void => {
    const next: Projection = projection === 'perspective' ? 'orthographic' : 'perspective';
    setProjection(next);
    viewRef.current?.setProjection(next);
  };

  return (
    <div className={`nl-viewer3d ${props.className ?? ''}`}>
      <div className="nl-toolbar nl-toolbar--floating">
        <ToolButton icon="board" title={t('viewer.top')} label={t('viewer.top')} testId="view-top" onClick={() => viewRef.current?.setView('top')} />
        <ToolButton icon="flip" title={t('viewer.bottom')} label={t('viewer.bottom')} testId="view-bottom" onClick={() => viewRef.current?.setView('bottom')} />
        <ToolButton icon="cube" title={t('viewer.isometric')} label={t('viewer.isometric')} testId="view-iso" onClick={() => viewRef.current?.setView('isometric')} />
        <ToolSeparator />
        <ToolButton
          icon="target"
          title={projection === 'perspective' ? t('viewer.toOrthographic') : t('viewer.toPerspective')}
          label={projection === 'perspective' ? t('viewer.perspective') : t('viewer.orthographic')}
          testId="view-projection"
          onClick={toggleProjection}
        />
        <ToolSeparator />
        <label className="nl-explode" title={t('viewer.explodeHint')}>
          <span>{t('viewer.explode')}</span>
          <input type="range" min={0} max={1} step={0.01} value={explode} aria-label={t('viewer.explode')} data-testid="view-explode" onChange={(event) => setExplode(Number(event.target.value))} />
        </label>
      </div>
      <div
        ref={hostRef}
        className="nl-viewer3d__host"
        data-testid="viewer3d-host"
        data-scene-builds={stats.builds}
        data-triangles={stats.triangles}
        data-build-ms={stats.buildMs.toFixed(1)}
        data-models-loaded={stats.models}
      />
      {available === false ? (
        <div className="nl-viewer3d__notice" role="status" data-testid="webgl-unavailable">
          <strong>{t('viewer.webglUnavailableTitle')}</strong>
          <span>{t('viewer.webglUnavailableBody')}</span>
        </div>
      ) : null}
      {available === true && stats.placeholders > 0 ? (
        <div className="nl-viewer3d__legend" data-testid="viewer3d-legend">
          {t('viewer.placeholderNote', { count: stats.placeholders })}
        </div>
      ) : null}
    </div>
  );
});
