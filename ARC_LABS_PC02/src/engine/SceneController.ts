import { Box3, BoxGeometry, Color, Group, MeshStandardMaterial, Scene, Vector3 } from 'three';
import type { WebGLRenderer } from 'three';
import type { AssetManager, PreparedAsset } from '../assets/AssetManager';
import type { CameraController } from '../camera/CameraController';
import type { ComponentRegistry } from '../components/ComponentRegistry';
import { ComponentVisual } from '../components/ComponentVisual';
import type { VisualContext } from '../components/ComponentVisual';
import { InstancePoseStore } from '../components/InstancePoseStore';
import type { ResolvedDefinition } from '../components/resolvedDefinition';
import { GhostMaterials, GhostVisual } from '../rendering/GhostVisual';
import { InstancingManager } from '../rendering/InstancedPartPool';
import { LAB_COLORS, LabEnvironment } from '../rendering/LabEnvironment';
import { MarkerLayer } from '../rendering/MarkerLayer';
import type { QualitySettings } from '../rendering/quality';
import { BracketOverlay } from '../rendering/SelectionOverlay';
import type { HighlightBox } from '../rendering/SelectionOverlay';
import type { ComponentInstance, ComponentVisualState, Project } from '../shared/contract';
import { EngineError, isEngineError } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { transformsEqual } from '../shared/math';
import { WireSceneManager } from '../wires/WireSceneManager';

/**
 * Keeps the three.js scene in line with the authoritative project snapshot.
 *
 * `sync` compares the new snapshot with the previous one by entity ID and object identity and
 * touches only what changed: an unchanged component keeps its instancing slots, an unchanged
 * wire keeps its geometry. No project data is stored here beyond the reference to the last
 * snapshot that was rendered.
 */

export interface SyncStats {
  componentsAdded: number;
  componentsRemoved: number;
  componentsMoved: number;
  visualsRebuilt: number;
  wiresAdded: number;
  wiresRemoved: number;
  wiresUpdated: number;
}

export interface HighlightState {
  selectedComponents: ReadonlySet<string>;
  hoveredComponent: string | null;
  /** Components shown as "cannot be placed here". */
  invalidComponents: ReadonlySet<string>;
  selectedWires: ReadonlySet<string>;
  hoveredWire: string | null;
}

export interface SceneControllerOptions {
  registry: ComponentRegistry;
  assets: AssetManager;
  quality: QualitySettings;
  instancing: boolean;
  requestRender: () => void;
  onAssetError: (definitionId: string, error: EngineError) => void;
  onAssetWarnings: (definitionId: string, warnings: readonly ValidationIssue[]) => void;
}

export interface SceneStats {
  instances: number;
  instancesWithAsset: number;
  instancingPools: number;
  pooledInstances: number;
  wires: number;
  /** Triangles of all component instances at their current level of detail. */
  componentTriangles: number;
  wireTriangles: number;
}

const DEFAULT_LOD_DISTANCES = [600, 1500];
const LOD_HYSTERESIS = 0.9;
const SELECTION_TINT = new Color(0.72, 0.87, 1.0);
const INVALID_TINT = new Color(1.0, 0.42, 0.4);
const EMPTY_SET: ReadonlySet<string> = new Set();

export class SceneController {
  readonly scene = new Scene();
  readonly componentsRoot = new Group();
  readonly wiresRoot = new Group();
  readonly overlayRoot = new Group();
  readonly poses = new InstancePoseStore();
  readonly wires: WireSceneManager;
  readonly markers: MarkerLayer;
  readonly environment: LabEnvironment;
  readonly ghostMaterials = new GhostMaterials();

  private readonly registry: ComponentRegistry;
  private readonly assets: AssetManager;
  private readonly instancing: InstancingManager | null;
  private readonly visualContext: VisualContext;
  private readonly visuals = new Map<string, ComponentVisual>();
  private readonly components = new Map<string, ComponentInstance>();
  private readonly pendingAssets = new Map<string, Promise<void>>();
  private readonly failedAssets = new Set<string>();
  private readonly selectionBrackets: BracketOverlay;
  private readonly hoverBrackets: BracketOverlay;
  private readonly placeholderGeometry = new BoxGeometry(1, 1, 1);
  private readonly placeholderMaterial = new MeshStandardMaterial({
    color: '#5b626c',
    roughness: 0.85,
    metalness: 0,
    transparent: true,
    opacity: 0.5,
  });
  private readonly options: SceneControllerOptions;
  private quality: QualitySettings;
  private current: Project | null = null;
  private highlight: HighlightState = {
    selectedComponents: EMPTY_SET,
    hoveredComponent: null,
    invalidComponents: EMPTY_SET,
    selectedWires: EMPTY_SET,
    hoveredWire: null,
  };
  private highlightsDirty = true;
  private tinted = new Map<string, Color>();
  private simulationStates: Readonly<Record<string, ComponentVisualState>> | null = null;
  private lodDirty = true;
  private shadowsDirty = true;
  private boundsDirty = true;
  private readonly contentBounds = new Box3();
  private readonly scratchBox = new Box3();
  private readonly scratchVector = new Vector3();
  private readonly unsubscribePoses: () => void;
  private disposed = false;

  constructor(options: SceneControllerOptions) {
    this.options = options;
    this.registry = options.registry;
    this.assets = options.assets;
    this.quality = options.quality;

    this.componentsRoot.name = 'notreda-components';
    this.wiresRoot.name = 'notreda-wires';
    this.overlayRoot.name = 'notreda-overlays';
    this.environment = new LabEnvironment(this.scene);
    this.scene.add(this.componentsRoot, this.wiresRoot, this.overlayRoot);

    this.instancing = options.instancing ? new InstancingManager(this.componentsRoot) : null;
    this.instancing?.setShadows(options.quality.shadows, options.quality.shadows);
    this.visualContext = {
      root: this.componentsRoot,
      instancing: this.instancing,
      shadows: { cast: options.quality.shadows, receive: options.quality.shadows },
      placeholderGeometry: this.placeholderGeometry,
      placeholderMaterial: this.placeholderMaterial,
    };

    this.wires = new WireSceneManager(this.wiresRoot, this.poses, options.quality);
    this.markers = new MarkerLayer(this.overlayRoot);
    this.selectionBrackets = new BracketOverlay(this.overlayRoot, LAB_COLORS.accent, 0.95);
    this.hoverBrackets = new BracketOverlay(this.overlayRoot, LAB_COLORS.neutral, 0.6);

    this.unsubscribePoses = this.poses.subscribe((id, reason) => {
      if (reason !== 'remove') {
        const pose = this.poses.get(id);
        if (pose) {
          this.visuals.get(id)?.setMatrix(pose.matrix);
        }
      }
      this.highlightsDirty = true;
      this.lodDirty = true;
      this.shadowsDirty = true;
      this.boundsDirty = true;
    });
  }

  get project(): Project | null {
    return this.current;
  }

  get usesInstancing(): boolean {
    return this.instancing !== null;
  }

  // -------------------------------------------------------------------------------------------
  // Snapshot synchronisation
  // -------------------------------------------------------------------------------------------

  /** Renders a new authoritative snapshot, updating only what changed. */
  sync(next: Project): SyncStats {
    const stats: SyncStats = {
      componentsAdded: 0,
      componentsRemoved: 0,
      componentsMoved: 0,
      visualsRebuilt: 0,
      wiresAdded: 0,
      wiresRemoved: 0,
      wiresUpdated: 0,
    };
    const previousComponents = this.current?.components;
    if (previousComponents !== next.components) {
      const seen = new Set<string>();
      for (const component of next.components) {
        seen.add(component.id);
        const previous = this.components.get(component.id);
        if (previous === component) {
          continue;
        }
        const definition = this.registry.get(component.definitionId);
        if (!previous) {
          this.components.set(component.id, component);
          this.createVisual(component, definition);
          this.poses.set(component.id, definition, component.transform);
          stats.componentsAdded += 1;
          continue;
        }
        this.components.set(component.id, component);
        if (previous.definitionId !== component.definitionId) {
          this.createVisual(component, definition);
          this.poses.set(component.id, definition, component.transform);
          stats.visualsRebuilt += 1;
        } else if (!transformsEqual(previous.transform, component.transform)) {
          this.poses.set(component.id, definition, component.transform);
          stats.componentsMoved += 1;
        }
      }
      for (const id of Array.from(this.components.keys())) {
        if (!seen.has(id)) {
          this.removeVisual(id);
          this.components.delete(id);
          this.poses.remove(id);
          stats.componentsRemoved += 1;
        }
      }
    }

    if (this.current?.wires !== next.wires) {
      const wireStats = this.wires.sync(next.wires);
      stats.wiresAdded = wireStats.added;
      stats.wiresRemoved = wireStats.removed;
      stats.wiresUpdated = wireStats.updated;
    }

    this.current = next;
    this.highlightsDirty = true;
    this.boundsDirty = true;
    // The shadow map is not flagged here: components that moved, appeared or disappeared flag
    // it through the pose store, wires through their geometry. Snapshots that only change
    // names, colours, nets or settings leave it alone.
    return stats;
  }

  /** Removes every project object from the scene. */
  clear(): void {
    for (const id of Array.from(this.visuals.keys())) {
      this.removeVisual(id);
    }
    this.components.clear();
    this.poses.clear();
    this.wires.sync([]);
    this.current = null;
    this.instancing?.pruneEmpty();
  }

  private createVisual(component: ComponentInstance, definition: ResolvedDefinition | undefined): void {
    this.removeVisual(component.id);
    const asset = definition ? this.assets.get(definition.id) : undefined;
    const visual = new ComponentVisual(this.visualContext, component.id, definition, asset ?? null);
    this.visuals.set(component.id, visual);
    const pose = this.poses.get(component.id);
    if (pose) {
      visual.setMatrix(pose.matrix);
    }
    const tint = this.tinted.get(component.id);
    if (tint) {
      visual.setTint(tint);
    }
    const state = this.simulationStates?.[component.id];
    if (state) {
      visual.applyState(state);
    }
    // A definition without a model stays a box; there is nothing to load for it.
    if (definition && !asset && definition.definition.asset) {
      this.requestAsset(definition);
    }
    this.lodDirty = true;
  }

  private removeVisual(id: string): void {
    const visual = this.visuals.get(id);
    if (visual) {
      visual.dispose();
      this.visuals.delete(id);
    }
  }

  private requestAsset(definition: ResolvedDefinition): void {
    const definitionId = definition.id;
    if (this.pendingAssets.has(definitionId) || this.failedAssets.has(definitionId)) {
      return;
    }
    const promise = this.assets
      .load(definition)
      .then((asset) => {
        this.pendingAssets.delete(definitionId);
        if (this.disposed) {
          return;
        }
        this.onAssetReady(definition, asset);
      })
      .catch((error: unknown) => {
        this.pendingAssets.delete(definitionId);
        if (this.disposed) {
          return;
        }
        this.failedAssets.add(definitionId);
        const engineError = isEngineError(error)
          ? error
          : new EngineError('ASSET_LOAD_FAILED', {
              uri: definition.definition.asset?.uri ?? '',
              reason: error instanceof Error ? error.message.slice(0, 160) : 'unknown',
            });
        if (engineError.code !== 'ENGINE_DISPOSED') {
          this.options.onAssetError(definitionId, engineError);
        }
      });
    this.pendingAssets.set(definitionId, promise);
  }

  private onAssetReady(definition: ResolvedDefinition, asset: PreparedAsset): void {
    if (asset.warnings.length > 0) {
      this.options.onAssetWarnings(definition.id, asset.warnings);
    }
    for (const component of this.components.values()) {
      if (component.definitionId === definition.id && this.registry.get(definition.id) === definition) {
        this.createVisual(component, definition);
      }
    }
    this.shadowsDirty = true;
    this.options.requestRender();
  }

  /** Resolves when every asset that is currently being loaded has finished (or failed). */
  async whenAssetsSettled(): Promise<void> {
    while (this.pendingAssets.size > 0) {
      await Promise.all(Array.from(this.pendingAssets.values()));
    }
  }

  /** Loads the asset of a definition ahead of use. Rejects with an EngineError on failure. */
  async preloadAsset(definition: ResolvedDefinition): Promise<PreparedAsset> {
    const asset = await this.assets.load(definition);
    this.failedAssets.delete(definition.id);
    return asset;
  }

  /** Called when a definition was (re-)registered: instances using it are rebuilt. */
  refreshDefinition(definitionId: string): void {
    const definition = this.registry.get(definitionId);
    this.failedAssets.delete(definitionId);
    for (const component of this.components.values()) {
      if (component.definitionId === definitionId) {
        this.poses.set(component.id, definition, component.transform);
        this.createVisual(component, definition);
      }
    }
    this.wires.markAllDirty();
    this.options.requestRender();
  }

  // -------------------------------------------------------------------------------------------
  // Highlights, simulation states, quality
  // -------------------------------------------------------------------------------------------

  setHighlights(state: HighlightState): void {
    this.highlight = state;
    this.highlightsDirty = true;
    this.wires.setStates(state.selectedWires, state.hoveredWire);

    const nextTints = new Map<string, Color>();
    for (const id of state.selectedComponents) {
      nextTints.set(id, SELECTION_TINT);
    }
    for (const id of state.invalidComponents) {
      nextTints.set(id, INVALID_TINT);
    }
    for (const [id, color] of this.tinted) {
      if (nextTints.get(id) !== color) {
        this.visuals.get(id)?.setTint(null);
      }
    }
    for (const [id, color] of nextTints) {
      if (this.tinted.get(id) !== color) {
        this.visuals.get(id)?.setTint(color);
      }
    }
    this.tinted = nextTints;
  }

  /**
   * Applies visual states supplied by the simulation module, keyed by component instance ID.
   * Null removes all simulation-driven appearance.
   */
  applySimulationStates(states: Readonly<Record<string, ComponentVisualState>> | null): void {
    const previous = this.simulationStates;
    this.simulationStates = states;
    const affected = new Set<string>([...Object.keys(previous ?? {}), ...Object.keys(states ?? {})]);
    for (const id of affected) {
      if (this.visuals.get(id)?.applyState(states?.[id] ?? null)) {
        // A part moved (a pressed button, a turning shaft): its shadow changes with it.
        this.shadowsDirty = true;
      }
    }
  }

  setQuality(quality: QualitySettings): void {
    this.quality = quality;
    this.visualContext.shadows.cast = quality.shadows;
    this.visualContext.shadows.receive = quality.shadows;
    this.instancing?.setShadows(quality.shadows, quality.shadows);
    for (const visual of this.visuals.values()) {
      visual.setShadows(quality.shadows, quality.shadows);
    }
    this.wires.setQuality(quality);
    this.environment.applyQuality(quality);
    this.lodDirty = true;
    this.shadowsDirty = true;
  }

  attachRenderer(renderer: WebGLRenderer, quality: QualitySettings): void {
    this.environment.attachRenderer(renderer, quality);
  }

  detachRenderer(): void {
    this.environment.detachRenderer();
  }

  /** Rebuilds GPU-only resources after a lost WebGL context came back. */
  restoreRenderer(renderer: WebGLRenderer, quality: QualitySettings): void {
    this.environment.restoreAfterContextLoss(renderer, quality);
    this.shadowsDirty = true;
  }

  markCameraChanged(): void {
    this.lodDirty = true;
  }

  // -------------------------------------------------------------------------------------------
  // Frame preparation
  // -------------------------------------------------------------------------------------------

  /**
   * Brings GPU-side data up to date before a frame is rendered.
   * @returns true when objects moved and the shadow map must be refreshed. Changes of
   *          appearance only - selection tints, levels of detail that switch while the camera
   *          moves, the brightness of an LED - upload their data but leave the shadow map alone.
   */
  prepareFrame(camera: CameraController): boolean {
    if (this.lodDirty) {
      this.updateLods(camera);
      this.lodDirty = false;
    }
    this.wires.flush();
    const wiresMoved = this.wires.lastFlushMovedShadowCasters;
    this.instancing?.flush();
    if (this.highlightsDirty) {
      this.updateBrackets();
      this.highlightsDirty = false;
    }
    this.markers.update(camera);
    this.environment.updateFocus(camera.target, camera.distance);

    const moved = this.shadowsDirty || wiresMoved;
    if (moved && this.quality.shadows) {
      this.environment.fitShadows(this.getContentBounds());
    }
    this.shadowsDirty = false;
    return moved;
  }

  private updateLods(camera: CameraController): void {
    const scale = this.quality.lodDistanceScale;
    const perspective = camera.projection === 'perspective';
    const cameraPosition = camera.perspective.position;
    for (const [id, visual] of this.visuals) {
      if (visual.lodCount < 2) {
        continue;
      }
      const pose = this.poses.get(id);
      if (!pose) {
        continue;
      }
      const distance = perspective
        ? this.scratchVector.setFromMatrixPosition(pose.matrix).distanceTo(cameraPosition)
        : camera.distance;
      const thresholds = pose.definition?.definition.asset?.lodDistances ?? DEFAULT_LOD_DISTANCES;
      const current = visual.currentLod;
      let level = 0;
      for (let index = 0; index < thresholds.length; index += 1) {
        const threshold = (thresholds[index] as number) * scale;
        // Hysteresis: moving to a higher detail level requires getting clearly closer.
        const effective = current > index ? threshold * LOD_HYSTERESIS : threshold;
        if (distance > effective) {
          level = index + 1;
        }
      }
      visual.setLod(Math.min(level, visual.lodCount - 1));
    }
  }

  private updateBrackets(): void {
    const selected: HighlightBox[] = [];
    for (const id of this.highlight.selectedComponents) {
      const pose = this.poses.get(id);
      if (pose?.definition) {
        selected.push({ matrix: pose.matrix, bounds: pose.definition.localBounds });
      }
    }
    this.selectionBrackets.setBoxes(selected);
    const hovered: HighlightBox[] = [];
    const hoveredId = this.highlight.hoveredComponent;
    if (hoveredId && !this.highlight.selectedComponents.has(hoveredId)) {
      const pose = this.poses.get(hoveredId);
      if (pose?.definition) {
        hovered.push({ matrix: pose.matrix, bounds: pose.definition.localBounds });
      }
    }
    this.hoverBrackets.setBoxes(hovered);
  }

  // -------------------------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------------------------

  /** World bounds of all component instances (cached). Empty when the scene has no components. */
  getContentBounds(): Box3 {
    if (this.boundsDirty) {
      this.contentBounds.makeEmpty();
      for (const pose of this.poses.values()) {
        const bounds = this.poses.worldBounds(pose.id, this.scratchBox);
        if (bounds) {
          this.contentBounds.union(bounds);
        }
      }
      this.boundsDirty = false;
    }
    return this.contentBounds;
  }

  /** World bounds of the given instances. */
  getBoundsOf(ids: Iterable<string>, target: Box3 = new Box3()): Box3 {
    target.makeEmpty();
    for (const id of ids) {
      const bounds = this.poses.worldBounds(id, this.scratchBox);
      if (bounds) {
        target.union(bounds);
      }
    }
    return target;
  }

  hasVisual(id: string): boolean {
    return this.visuals.has(id);
  }

  getVisual(id: string): ComponentVisual | undefined {
    return this.visuals.get(id);
  }

  /** Creates a placement preview for a definition whose asset has been loaded. */
  createGhost(definitionId: string): GhostVisual | null {
    const asset = this.assets.get(definitionId);
    return asset ? new GhostVisual(this.overlayRoot, this.ghostMaterials, asset) : null;
  }

  getStats(): SceneStats {
    let instancesWithAsset = 0;
    let componentTriangles = 0;
    for (const visual of this.visuals.values()) {
      if (visual.hasAsset) {
        instancesWithAsset += 1;
      }
      componentTriangles += visual.triangleCount;
    }
    const wireStats = this.wires.getStats();
    return {
      instances: this.visuals.size,
      instancesWithAsset,
      instancingPools: this.instancing?.poolCount ?? 0,
      pooledInstances: this.instancing?.instanceCount ?? 0,
      wires: wireStats.wires,
      componentTriangles,
      wireTriangles: wireStats.triangles,
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.unsubscribePoses();
    for (const visual of this.visuals.values()) {
      visual.dispose();
    }
    this.visuals.clear();
    this.components.clear();
    this.wires.dispose();
    this.markers.dispose();
    this.selectionBrackets.dispose();
    this.hoverBrackets.dispose();
    this.instancing?.dispose();
    this.ghostMaterials.dispose();
    this.placeholderGeometry.dispose();
    this.placeholderMaterial.dispose();
    this.environment.dispose();
    this.scene.clear();
    this.current = null;
  }
}
