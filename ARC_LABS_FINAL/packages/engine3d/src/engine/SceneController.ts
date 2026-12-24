import { Box3, BoxGeometry, CanvasTexture, Color, Group, LinearFilter, MeshStandardMaterial, Ray, Scene, SRGBColorSpace, Vector3 } from 'three';
import type { WebGLRenderer } from 'three';
import type { AssetManager, PreparedAsset } from '../assets/AssetManager';
import type { CameraController } from '../camera/CameraController';
import type { ComponentRegistry } from '../components/ComponentRegistry';
import { channelValue, ComponentVisual } from '../components/ComponentVisual';
import type { VisualContext } from '../components/ComponentVisual';
import { InstancePoseStore } from '../components/InstancePoseStore';
import { mergeVisualState, propertyState, samePropertyState } from '../components/partControls';
import type { PropertyState } from '../components/partControls';
import type { ResolvedDefinition } from '../components/resolvedDefinition';
import { GhostMaterials, GhostVisual } from '../rendering/GhostVisual';
import { InstancingManager } from '../rendering/InstancedPartPool';
import { LAB_COLORS, LabEnvironment } from '../rendering/LabEnvironment';
import { EffectsLayer, type BenchEffects } from '../rendering/EffectsLayer';
import { PropsLayer, type BenchProp } from '../rendering/PropsLayer';
import { MarkerLayer } from '../rendering/MarkerLayer';
import type { QualitySettings } from '../rendering/quality';
import { BracketOverlay } from '../rendering/SelectionOverlay';
import type { HighlightBox } from '../rendering/SelectionOverlay';
import type { ComponentInstance, ComponentVisualState, PartControl, Project } from '../shared/contract';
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

/**
 * A picture the host draws for the screen of a component: a canvas (or a bitmap) it owns and
 * repaints. The engine only shows it.
 */
export type DisplaySource = HTMLCanvasElement | OffscreenCanvas | ImageBitmap;

/** A part of a component that the pointer can operate, as found under a pick ray. */
export interface ControlHit {
  componentId: string;
  node: string;
  /** The controls the node carries (a shaft that is turned and pushed has two). */
  controls: readonly PartControl[];
  /** Distance from the ray origin in millimetres. */
  distance: number;
  /** World position of the hit. */
  point: Vector3;
}

/** Parts are picked as boxes grown by this much, so that small ones are easy to take hold of. */
const CONTROL_PICK_MARGIN_MM = 0.35;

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
  readonly effects: EffectsLayer;
  /** Lamp, candle, obstacle …: what stands around the circuit. */
  readonly props: PropsLayer;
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
  /** What the properties of a component put into its picture (positions of controls, colours), per component. */
  private readonly controlStates = new Map<string, PropertyState>();
  /** Pictures of the hosts for the screens of components, per component. */
  private readonly displays = new Map<string, { source: DisplaySource; texture: CanvasTexture }>();
  private readonly pickRay = new Ray();
  private lodDirty = true;
  private shadowsDirty = true;
  private shownProps: readonly BenchProp[] = [];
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

    // Which connector a wire end takes is written on the anchor nodes of the component models.
    this.wires = new WireSceneManager(
      this.wiresRoot,
      this.poses,
      options.quality,
      (definitionId, pinId) => this.assets.get(definitionId)?.pinConnectors.get(pinId) ?? null,
    );
    this.markers = new MarkerLayer(this.overlayRoot);
    this.effects = new EffectsLayer(this.overlayRoot, {
      polyline: (wireId) => this.wires.getPolyline(wireId),
      vent: (componentId) => {
        const bounds = this.poses.worldBounds(componentId, this.scratchBox);
        if (!bounds) return null;
        const size = bounds.getSize(new Vector3());
        return { position: new Vector3((bounds.min.x + bounds.max.x) / 2, bounds.max.y, (bounds.min.z + bounds.max.z) / 2), size: Math.min(size.x, size.z) * 0.6 };
      },
    });
    this.props = new PropsLayer(this.scene, options.quality.shadows);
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
        } else {
          if (!transformsEqual(previous.transform, component.transform)) {
            this.poses.set(component.id, definition, component.transform);
            stats.componentsMoved += 1;
          }
          if (previous.properties !== component.properties && this.refreshControlState(component, definition)) {
            this.applyVisualState(component.id);
          }
        }
      }
      for (const id of Array.from(this.components.keys())) {
        if (!seen.has(id)) {
          this.removeVisual(id);
          this.components.delete(id);
          this.controlStates.delete(id);
          this.releaseDisplay(id);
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
    this.controlStates.clear();
    for (const id of Array.from(this.displays.keys())) {
      this.releaseDisplay(id);
    }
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
    this.refreshControlState(component, definition);
    const own = this.controlStates.get(component.id);
    const state = mergeVisualState(own?.channels ?? null, this.simulationStates?.[component.id], own?.tints ?? null);
    if (state) {
      visual.applyState(state);
    }
    const display = this.displays.get(component.id);
    if (display) {
      for (const node of definition?.displayNodes ?? []) {
        visual.setDisplay(node, display.texture, definition?.lampNodes.has(node));
      }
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
        // The model says which connector its contacts take (a snap cap, a banana plug).
        if (asset.pinConnectors.size > 0) {
          this.wires.markComponentDirty(component.id);
        }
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

    this.applyTints();
  }

  /** Arrows on the wires, temperatures and destroyed parts of a running circuit; null removes them. */
  setEffects(effects: BenchEffects | null): void {
    this.effects.set(effects);
    this.applyTints();
  }

  /**
   * The surroundings of the circuit: the things that stand around it, and how bright the room is
   * (0 dark … 1 daylight).
   */
  setSurroundings(props: readonly BenchProp[], daylight: number): void {
    this.props.set(props);
    this.shownProps = props;
    this.environment.setDaylight(daylight);
    this.shadowsDirty = true;
  }

  /** The colour of a component: what the circuit did to it, over that the selection and a collision. */
  private applyTints(): void {
    const state = this.highlight;
    const nextTints = new Map<string, Color>(this.effects.componentTints);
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
      this.applyVisualState(id);
    }
  }

  /**
   * What a set of simulation states shows on the components, as text: the values of the channels
   * that visual bindings use, to four significant digits. Everything else a simulation reports
   * for a component (power, counters, readings for the screens) does not change the 3D picture,
   * so two sets with the same signature look the same.
   */
  simulationSignature(states: Readonly<Record<string, ComponentVisualState>>): string {
    const parts: string[] = [];
    for (const id of Object.keys(states)) {
      const component = this.components.get(id);
      const bindings = component ? this.registry.get(component.definitionId)?.definition.visualBindings : undefined;
      const state = states[id];
      if (!bindings || bindings.length === 0 || !state) {
        continue;
      }
      let text = id;
      for (const binding of bindings) {
        if (binding.kind === 'display' || binding.kind === 'color') {
          continue;
        }
        const value = channelValue(state, binding.channel);
        text += `|${value === undefined || !Number.isFinite(value) ? '' : Number(value.toPrecision(4))}`;
        if (binding.kind === 'emissive') {
          text += `,${state.color ?? ''}`;
        }
      }
      parts.push(text);
    }
    return parts.join(';');
  }

  /**
   * Recomputes where the properties of a component put its controls.
   * @returns true when a control moved.
   */
  private refreshControlState(component: ComponentInstance, definition: ResolvedDefinition | undefined): boolean {
    const next = propertyState(component, definition);
    const previous = this.controlStates.get(component.id);
    if (!next) {
      return this.controlStates.delete(component.id);
    }
    if (samePropertyState(previous, next)) {
      return false;
    }
    this.controlStates.set(component.id, next);
    return true;
  }

  /** Draws a component with its controls where its properties put them and with what the simulation reported. */
  private applyVisualState(id: string): void {
    const own = this.controlStates.get(id);
    const state = mergeVisualState(own?.channels ?? null, this.simulationStates?.[id], own?.tints ?? null);
    if (this.visuals.get(id)?.applyState(state)) {
      // A part moved (a pressed button, a turning shaft): its shadow changes with it.
      this.shadowsDirty = true;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Screens and controls of components
  // -------------------------------------------------------------------------------------------

  /**
   * Shows a picture of the host on the screen of a component (null removes it). The component
   * must have a definition with a `display` binding; the picture stays assigned while the
   * component exists, also when its model is loaded later.
   * @returns false when the component does not exist or has no screen.
   */
  setComponentDisplay(componentId: string, source: DisplaySource | null): boolean {
    const component = this.components.get(componentId);
    const definition = component ? this.registry.get(component.definitionId) : undefined;
    if (!component || !definition || definition.displayNodes.length === 0) {
      this.releaseDisplay(componentId);
      return false;
    }
    const current = this.displays.get(componentId);
    if (current?.source === source) {
      return true;
    }
    this.releaseDisplay(componentId);
    if (source) {
      const texture = new CanvasTexture(source as HTMLCanvasElement);
      // The UV coordinates of a model follow glTF: the first row of the picture is at v = 0.
      texture.flipY = false;
      texture.colorSpace = SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
      this.displays.set(componentId, { source, texture });
      const visual = this.visuals.get(componentId);
      for (const node of definition.displayNodes) {
        visual?.setDisplay(node, texture, definition.lampNodes.has(node));
      }
    }
    return true;
  }

  /** The host repainted the picture of a component: it is uploaded with the next frame. */
  refreshComponentDisplay(componentId: string): boolean {
    const display = this.displays.get(componentId);
    if (!display) {
      return false;
    }
    display.texture.needsUpdate = true;
    return true;
  }

  /** Components that have a screen, with a picture or without. */
  displayComponents(): string[] {
    const ids: string[] = [];
    for (const component of this.components.values()) {
      if ((this.registry.get(component.definitionId)?.displayNodes.length ?? 0) > 0) {
        ids.push(component.id);
      }
    }
    return ids;
  }

  get displayCount(): number {
    return this.displays.size;
  }

  private releaseDisplay(componentId: string): void {
    const display = this.displays.get(componentId);
    if (!display) {
      return;
    }
    this.displays.delete(componentId);
    const visual = this.visuals.get(componentId);
    const definition = this.registry.get(this.components.get(componentId)?.definitionId ?? '');
    for (const node of definition?.displayNodes ?? []) {
      visual?.setDisplay(node, null);
    }
    display.texture.dispose();
  }

  /**
   * The part nearest to the origin of a ray that the pointer can operate: a button cap, a knob,
   * the slider of a switch. Parts are found where their bindings have moved them. Only components
   * whose model is loaded have such parts.
   */
  pickControl(ray: Ray): ControlHit | null {
    let best: ControlHit | null = null;
    for (const [id, visual] of this.visuals) {
      const pose = this.poses.get(id);
      const definition = pose?.definition;
      if (!pose || !definition || definition.controlsByNode.size === 0 || !visual.hasAsset) {
        continue;
      }
      const reach = definition.boundingRadius + 1;
      if (ray.distanceSqToPoint(this.scratchVector.setFromMatrixPosition(pose.matrix)) > reach * reach) {
        continue;
      }
      const inverse = this.poses.inverseOf(id);
      if (!inverse) {
        continue;
      }
      const hit = visual.pickNode(this.pickRay.copy(ray).applyMatrix4(inverse), definition.controlsByNode.keys(), CONTROL_PICK_MARGIN_MM);
      if (!hit) {
        continue;
      }
      const point = hit.point.applyMatrix4(pose.matrix);
      const distance = point.distanceTo(ray.origin);
      if (!best || distance < best.distance) {
        best = { componentId: id, node: hit.node, controls: definition.controlsByNode.get(hit.node) ?? [], distance, point };
      }
    }
    return best;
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
    this.props.setShadows(quality.shadows);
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
      this.environment.fitShadows(this.getSceneBounds());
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

  /** World bounds of the circuit and of what stands around it. */
  getSceneBounds(): Box3 {
    const bounds = new Box3().copy(this.getContentBounds());
    for (const prop of this.shownProps) {
      const space = this.props.boundsOf(prop.id);
      if (space) {
        bounds.union(space);
      }
    }
    return bounds;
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
    this.controlStates.clear();
    for (const display of this.displays.values()) {
      display.texture.dispose();
    }
    this.displays.clear();
    this.wires.dispose();
    this.markers.dispose();
    this.props.dispose();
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
