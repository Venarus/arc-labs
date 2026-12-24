import type { ViewPreset } from '../../camera/CameraController';
import { Engine3D } from '../../engine/Engine3D';
import type { Engine3DOptions, EngineMessage } from '../../engine/Engine3D';
import type { PropHandlers } from '../../interaction/operations/PropOperation';
import type { ContextMenuRequest } from '../../interaction/types';
import type { BenchProp } from '../../rendering/PropsLayer';
import type { QualityLevel } from '../../rendering/quality';
import type { CameraState } from '../../shared/contract';
import { EngineError } from '../../shared/errors';
import { ENGINE_VERSION } from '../../shared/version';
import { CONTRACT_VERSION } from './contract/version';
import { CoreBridge } from './CoreBridge';
import type { ViewMemory } from './CoreBridge';
import type {
  CoreEngine3DApi,
  CoreEngine3DModule,
  CoreEngine3DViewport,
  CoreModuleContext,
  CorePinReference,
  CoreBenchEffects,
  CoreSimulationDisplayOptions,
  CoreSimulationResult,
  CoreViewOrientation,
  CoreViewportOptions,
  CoreViewportTool,
  CoreViewStats,
} from './hostTypes';
import { ENGINE3D_MODULE_ID } from './hostTypes';
import { frameFromCoreSimulationResult } from './simulationAdapter';
import { ViewportToast } from './viewportToast';

/**
 * @notreda/engine3d as a module of the core application.
 *
 * `createEngine3DModule()` returns exactly what the core expects from a module (or from its
 * adapter file): a manifest, `activate(context)` and `deactivate()`. The API returned by
 * `activate` has one function, `createViewport(container, options)`, which builds an engine
 * inside the container the core provides and keeps it in step with the core's project.
 *
 *   // <core>/src/integration/adapters/engine3d.adapter.ts
 *   import { createEngine3DModule } from '@notreda/engine3d/core';
 *   export default createEngine3DModule();
 *
 * The core's own toolbars drive the viewport (tools, views, zoom, grid). The engine adds
 * nothing to the page outside the container.
 */

export interface Engine3DModuleOptions {
  /** Graphics quality of the viewports: "low", "medium" (default) or "high". */
  quality?: QualityLevel;
  /**
   * How strictly NOTREDA metadata inside model files is checked. "lenient" (default) reports
   * missing or mismatching metadata as warnings and shows the model; "strict" refuses it.
   */
  assetValidation?: 'strict' | 'lenient';
  /**
   * Turns a relative asset path of a component definition into a loadable URL. By default the
   * component library module is asked (`resolveAssetUrl`, when it offers one) and otherwise the
   * host (`context.assets.resolveUrl`, i.e. its `module-assets` folder).
   */
  resolveAssetUrl?: (relativePath: string, context: CoreModuleContext) => string;
  /** Called after a viewport was created, with its engine. For diagnostics and automated tests. */
  onViewportCreated?: (engine: Engine3D, viewport: CoreEngine3DViewport) => void;
}

/** The viewport of this package: the core interface plus the simulation display. */
export type Engine3DHostedViewport = CoreEngine3DViewport;

const MAX_REMEMBERED_VIEWS = 32;
const ZOOM_STEP = 0.8;

function createViewMemory(): ViewMemory {
  const cameras = new Map<string, CameraState>();
  return {
    get: (projectId) => cameras.get(projectId),
    set: (projectId, camera) => {
      cameras.delete(projectId);
      cameras.set(projectId, camera);
      if (cameras.size > MAX_REMEMBERED_VIEWS) {
        const oldest = cameras.keys().next();
        if (!oldest.done) {
          cameras.delete(oldest.value);
        }
      }
    },
  };
}

function defaultResolveAssetUrl(relativePath: string, context: CoreModuleContext): string {
  const library = context.modules?.getApi('@notreda/components');
  if (library && typeof library.resolveAssetUrl === 'function') {
    return library.resolveAssetUrl(relativePath);
  }
  return context.assets.resolveUrl(relativePath);
}

/** The views of the core that the engine has, by name. A view from below does not exist. */
const VIEW_PRESETS: Readonly<Record<Exclude<CoreViewOrientation, 'bottom'>, ViewPreset>> = {
  isometric: 'isometric',
  top: 'top',
  front: 'front',
  right: 'right',
  back: 'back',
  left: 'left',
};

interface SharedState {
  options: Engine3DModuleOptions;
  views: ViewMemory;
  reported: Set<string>;
  release(viewport: HostedViewport): void;
}

class HostedViewport implements CoreEngine3DViewport {
  readonly engine: Engine3D;
  private readonly element: HTMLDivElement;
  private readonly bridge: CoreBridge;
  private readonly toast: ViewportToast;
  private readonly offMessage: () => void;
  private readonly offLoad: () => void;
  /** The view the host's controls show as active. */
  private orientation: CoreViewOrientation;
  private disposed = false;

  constructor(
    container: HTMLElement,
    options: CoreViewportOptions,
    context: CoreModuleContext,
    private readonly shared: SharedState,
  ) {
    const resolve = (relativePath: string): string =>
      (shared.options.resolveAssetUrl ?? defaultResolveAssetUrl)(relativePath, context);

    const engineOptions: Engine3DOptions = {
      locale: context.locale.getLanguage(),
      quality: options.quality ?? shared.options.quality ?? 'medium',
      assetValidation: shared.options.assetValidation ?? 'lenient',
      maxPixelRatio: options.maxPixelRatio,
      settings: {
        // The core shows the active tool in its own toolbar, so only the core changes it.
        toolShortcuts: false,
      },
      fetchAsset: async (_url, relativePath) => {
        const response = await fetch(resolve(relativePath));
        if (!response.ok) {
          throw new EngineError('ASSET_LOAD_FAILED', { uri: relativePath, reason: `http-${response.status}` });
        }
        return response.arrayBuffer();
      },
    };
    if (Number.isFinite(options.gridSize) && options.gridSize > 0 && engineOptions.settings) {
      engineOptions.settings.gridSize = options.gridSize;
    }
    if (options.powerPreference !== 'default') {
      engineOptions.powerPreference = options.powerPreference;
    }
    // Files next to a .gltf model (buffers, textures) are requested relative to this base.
    try {
      const probe = resolve('x');
      if (probe.endsWith('x')) {
        engineOptions.assetBaseUrl = probe.slice(0, -1);
      }
    } catch {
      // The resolver refuses the probe: models that consist of several files cannot be loaded.
    }

    const element = container.ownerDocument.createElement('div');
    element.setAttribute('data-notreda-engine3d', 'viewport');
    element.tabIndex = 0;
    element.style.position = 'absolute';
    element.style.left = '0';
    element.style.top = '0';
    element.style.right = '0';
    element.style.bottom = '0';
    element.style.overflow = 'hidden';
    element.style.outline = 'none';
    container.appendChild(element);
    this.element = element;

    const engine = new Engine3D(engineOptions);
    try {
      engine.mount(element);
    } catch (error) {
      engine.dispose();
      element.remove();
      throw error;
    }
    this.engine = engine;
    this.orientation = options.orientation;
    engine.setGridVisible(options.gridVisible);
    engine.setTool(options.tool);

    this.toast = new ViewportToast(element);
    this.offMessage = engine.on('message', (message) => this.showMessage(message));
    this.offLoad = engine.on('projectLoad', (project) => {
      if (shared.views.get(project.id)) {
        // The camera this project was left with has been restored.
        return;
      }
      // A project is opened for the first time: show it in the view the host's controls
      // name as active, with everything in the picture.
      this.applyView(this.orientation, false, true);
      if (project.components.length > 0) {
        engine.fitAll({ animate: false });
      }
    });

    this.bridge = new CoreBridge(engine, context, { views: shared.views, reported: shared.reported });
    this.bridge.connect();
  }

  setView(orientation: CoreViewOrientation): void {
    this.orientation = orientation;
    this.applyView(orientation, true);
  }

  zoom(direction: 'in' | 'out'): void {
    this.engine.zoomBy(direction === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP);
  }

  zoomToFit(): void {
    this.engine.fitAll();
  }

  setTool(tool: CoreViewportTool): void {
    this.engine.setTool(tool);
  }

  setGridVisible(visible: boolean): void {
    this.engine.setGridVisible(visible);
  }

  beginPlacement(definitionId: string): void {
    this.bridge.beginPlacement(definitionId);
  }

  beginDragPlacement(definitionId: string): boolean {
    return this.bridge.beginDragPlacement(definitionId);
  }

  endDragPlacement(): void {
    this.bridge.endDragPlacement();
  }

  setActive(active: boolean): void {
    this.engine.setRenderingSuspended(!active);
  }

  setQuality(quality: QualityLevel): void {
    this.engine.setQuality(quality);
  }

  duplicateSelection(): boolean {
    return this.engine.duplicateSelection();
  }

  rotateSelection(direction: 'clockwise' | 'counter-clockwise'): boolean {
    return this.engine.rotateSelectionByStep(direction === 'clockwise');
  }

  selectAll(): void {
    this.engine.selectAll();
  }

  /**
   * Figures of the renderer. Draw calls and triangles are those of the last drawn frame. The
   * engine draws on demand, so a frame rate exists only while it is redrawing: `fps` and
   * `frameTimeMs` are measured between consecutive frames of the last second and are left out
   * while the picture stands still.
   */
  getStats(): CoreViewStats | null {
    const render = this.engine.getStats().render;
    if (!render || render.frameCount === 0) {
      return null;
    }
    const stats: CoreViewStats = { drawCalls: render.drawCalls, triangles: render.triangles };
    if (render.frameTimeMs > 0) {
      stats.frameTimeMs = Math.round(render.frameTimeMs * 100) / 100;
      stats.fps = Math.round(10000 / render.frameTimeMs) / 10;
    }
    return stats;
  }

  setEffects(effects: CoreBenchEffects | null): void {
    this.engine.setEffects(effects, effects?.labels ?? []);
  }

  setSurroundings(props: readonly BenchProp[], daylight = 1, handlers: PropHandlers | null = null): void {
    if (!this.disposed) {
      this.engine.setSurroundings(props, daylight, handlers);
    }
  }

  onMenuRequest(listener: (request: ContextMenuRequest) => void): () => void {
    return this.engine.on('menuRequest', listener);
  }

  drawFrame(target: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): boolean {
    return !this.disposed && this.engine.drawFrame(target, x, y, width, height);
  }

  orbitBy(degrees: number): void {
    if (!this.disposed) {
      this.engine.orbitBy(degrees);
    }
  }

  applySimulationResult(result: CoreSimulationResult | null, options?: CoreSimulationDisplayOptions): boolean {
    const frame = result ? frameFromCoreSimulationResult(result, options) : null;
    if (!frame) {
      this.engine.clearSimulationState();
      return false;
    }
    this.engine.applySimulationState(frame);
    return true;
  }

  setComponentDisplay(componentId: string, canvas: HTMLCanvasElement | null): boolean {
    return !this.disposed && this.engine.setComponentDisplay(componentId, canvas);
  }

  refreshComponentDisplay(componentId: string): boolean {
    return !this.disposed && this.engine.refreshComponentDisplay(componentId);
  }

  setWireColor(color: string, options?: { applyToSelection?: boolean }): boolean {
    return !this.disposed && this.engine.setWireColor(color, options?.applyToSelection === true);
  }

  connectPins(from: CorePinReference, to: CorePinReference): boolean {
    return !this.disposed && this.engine.connectPinsPhysically(from, to) !== null;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.offMessage();
    this.offLoad();
    this.bridge.dispose();
    this.toast.dispose();
    this.engine.dispose();
    this.element.remove();
    this.shared.release(this);
  }

  private applyView(orientation: CoreViewOrientation, animate: boolean, quiet = false): void {
    if (orientation === 'bottom') {
      if (!quiet) {
        this.engine.notify('info', 'message.viewUnavailable');
      }
      return;
    }
    const preset = VIEW_PRESETS[orientation];
    if (preset) {
      this.engine.setView(preset, { animate });
    }
  }

  private showMessage(message: EngineMessage): void {
    const code = message.code;
    const aboutData = code !== null && (code.startsWith('ASSET_') || code.startsWith('DEFINITION_'));
    if (aboutData && message.level !== 'error') {
      // Remarks about models and definitions go to the diagnostics of the host, not to the user
      // who is building a circuit.
      return;
    }
    this.toast.show(message.text, message.level);
  }
}

const CAPABILITIES: readonly string[] = Object.freeze([
  'engine3d.viewport',
  'engine3d.placement',
  'engine3d.wiring',
  'engine3d.breadboard',
]);

/**
 * Creates the module object for the core application. One object serves one application; it
 * may be activated again after `deactivate()`.
 */
export function createEngine3DModule(options: Engine3DModuleOptions = {}): CoreEngine3DModule {
  const viewports = new Set<HostedViewport>();
  const shared: SharedState = {
    options,
    views: createViewMemory(),
    reported: new Set(),
    release: (viewport) => {
      viewports.delete(viewport);
    },
  };

  return {
    manifest: {
      id: ENGINE3D_MODULE_ID,
      version: ENGINE_VERSION,
      contractVersion: CONTRACT_VERSION,
      displayName: { tr: '3D Motoru', en: '3D Engine' },
      capabilities: CAPABILITIES,
    },

    activate(context: CoreModuleContext): CoreEngine3DApi {
      return {
        createViewport(container: HTMLElement, viewportOptions: CoreViewportOptions): CoreEngine3DViewport {
          const viewport = new HostedViewport(container, viewportOptions, context, shared);
          viewports.add(viewport);
          options.onViewportCreated?.(viewport.engine, viewport);
          return viewport;
        },
      };
    },

    deactivate(): void {
      for (const viewport of Array.from(viewports)) {
        viewport.dispose();
      }
      viewports.clear();
    },
  };
}
