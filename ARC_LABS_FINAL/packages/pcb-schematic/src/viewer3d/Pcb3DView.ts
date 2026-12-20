/**
 * WebGL view of a PCB scene: renderer, cameras, orbit controls, view presets,
 * lazy GLB model loading and deterministic resource disposal.
 * Rendering is on demand (no permanent animation loop), which keeps laptops
 * with integrated graphics cool.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { attachModel, type ModelResolution, type ModelSlot, type PcbSceneResult, type ViewerQuality } from './buildPcbScene';

export type ViewPreset = 'top' | 'bottom' | 'isometric' | 'front';
export type Projection = 'perspective' | 'orthographic';

export interface Pcb3DViewOptions {
  quality?: ViewerQuality;
  background?: number;
  /**
   * Returns the URL of the GLB asset for a footprint instance (optionally with the placement of
   * that asset on the footprint), or null to keep the procedural placeholder. Paths must be
   * relative / portable.
   */
  resolveModelUrl?: (slot: ModelSlot) => ModelResolution;
  onModelError?: (slot: ModelSlot, error: unknown) => void;
}

/** True when a WebGL context can be created in this environment. */
export function isWebglAvailable(): boolean {
  try {
    if (typeof document === 'undefined') {
      return false;
    }
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export class Pcb3DView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private readonly container: HTMLElement;
  private readonly perspective: THREE.PerspectiveCamera;
  private readonly orthographic: THREE.OrthographicCamera;
  private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private controls: OrbitControls;
  private content: PcbSceneResult | null = null;
  private readonly options: Pcb3DViewOptions;
  private environment: THREE.Texture | null = null;
  private frame = 0;
  private disposed = false;
  private readonly modelCache = new Map<string, Promise<THREE.Object3D>>();
  private readonly loaded: THREE.Object3D[] = [];
  private readonly resizeObserver: ResizeObserver | null;
  /** Duration of the most recent frame in milliseconds. */
  lastFrameMs = 0;

  /** Throws ModuleError-like Error when WebGL is not available; call isWebglAvailable() first. */
  constructor(container: HTMLElement, options: Pcb3DViewOptions = {}) {
    this.container = container;
    this.options = options;
    const quality = options.quality ?? 'medium';
    this.renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', alpha: false, powerPreference: 'default' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.5));
    this.renderer.setClearColor(options.background ?? 0x121315, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'nl-viewer3d__canvas';
    container.appendChild(this.renderer.domElement);

    this.perspective = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.orthographic = new THREE.OrthographicCamera(-50, 50, 50, -50, -5000, 5000);
    this.camera = this.perspective;
    this.controls = this.createControls();

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2c30, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(80, 160, 60);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xbfd6ff, 0.5);
    fill.position.set(-120, 80, -90);
    this.scene.add(fill);
    if (quality !== 'low') {
      const generator = new THREE.PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.environment = generator.fromScene(room, 0.04).texture;
      this.scene.environment = this.environment;
      this.scene.environmentIntensity = 0.55;
      generator.dispose();
      room.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          (child.geometry as THREE.BufferGeometry).dispose();
          (child.material as THREE.Material).dispose();
        }
      });
    }
    this.resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    this.resizeObserver?.observe(container);
    this.resize();
  }

  private createControls(): OrbitControls {
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.enableDamping = false;
    controls.screenSpacePanning = true;
    controls.addEventListener('change', this.requestRender);
    return controls;
  }

  /**
   * Replaces the displayed board. The previous content is disposed. Resolves
   * with the number of placeholder bodies that were replaced by GLB models.
   */
  setContent(content: PcbSceneResult, keepCamera = true): Promise<number> {
    const first = this.content === null;
    if (this.content) {
      this.scene.remove(this.content.group);
      this.content.dispose();
    }
    for (const object of this.loaded) {
      object.removeFromParent();
    }
    this.loaded.length = 0;
    this.content = content;
    this.scene.add(content.group);
    if (first || !keepCamera) {
      this.setView('isometric');
    }
    this.requestRender();
    return this.loadModels();
  }

  /** Loads GLB assets for footprints that have one and swaps out their placeholders. */
  async loadModels(): Promise<number> {
    const content = this.content;
    const resolve = this.options.resolveModelUrl;
    if (!content || !resolve) {
      return 0;
    }
    let replaced = 0;
    await Promise.all(
      content.slots.map(async (slot) => {
        const resolved = resolve(slot);
        const url = typeof resolved === 'string' ? resolved : resolved?.url;
        if (!url) {
          return;
        }
        try {
          let pending = this.modelCache.get(url);
          if (!pending) {
            pending = new GLTFLoader().loadAsync(url).then((gltf) => gltf.scene);
            this.modelCache.set(url, pending);
          }
          const template = await pending;
          if (this.disposed || this.content !== content) {
            return;
          }
          // GLB assets are in metres with +Y up; attachModel scales them into the millimetre scene.
          this.loaded.push(attachModel(slot, template, typeof resolved === 'object' && resolved !== null ? resolved : undefined));
          replaced += 1;
        } catch (error) {
          this.options.onModelError?.(slot, error);
        }
      }),
    );
    if (replaced > 0) {
      this.requestRender();
    }
    return replaced;
  }

  setProjection(projection: Projection): void {
    const next = projection === 'perspective' ? this.perspective : this.orthographic;
    if (next === this.camera) {
      return;
    }
    const target = this.controls.target.clone();
    next.position.copy(this.camera.position);
    next.up.copy(this.camera.up);
    this.controls.removeEventListener('change', this.requestRender);
    this.controls.dispose();
    this.camera = next;
    this.controls = this.createControls();
    this.controls.target.copy(target);
    this.resize();
    this.controls.update();
    this.requestRender();
  }

  getProjection(): Projection {
    return this.camera === this.perspective ? 'perspective' : 'orthographic';
  }

  setView(preset: ViewPreset): void {
    const bounds = this.content?.bounds ?? new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(50, 1.6, 40));
    const centre = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.z, 20) * 0.5;
    const distance = (radius / Math.tan((this.perspective.fov * Math.PI) / 360)) * 1.35;
    const direction = new THREE.Vector3();
    switch (preset) {
      case 'top':
        direction.set(0, 1, 0.0001);
        break;
      case 'bottom':
        direction.set(0, -1, 0.0001);
        break;
      case 'front':
        direction.set(0, 0.25, 1);
        break;
      default:
        direction.set(0.55, 0.75, 0.75);
        break;
    }
    direction.normalize();
    for (const camera of [this.perspective, this.orthographic]) {
      camera.position.copy(centre).addScaledVector(direction, distance);
      // Looking straight down: keep pcb -Y (world -Z) at the top of the screen, like the 2D editor.
      camera.up.set(0, preset === 'top' || preset === 'bottom' ? 0 : 1, preset === 'top' ? -1 : preset === 'bottom' ? 1 : 0);
    }
    this.orthographicSpan = radius * 2.6;
    this.controls.target.copy(centre);
    this.resize();
    this.controls.update();
    this.requestRender();
  }

  private orthographicSpan = 100;

  resize(): void {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.perspective.aspect = aspect;
    this.perspective.updateProjectionMatrix();
    const span = this.orthographicSpan;
    this.orthographic.left = (-span * aspect) / 2;
    this.orthographic.right = (span * aspect) / 2;
    this.orthographic.top = span / 2;
    this.orthographic.bottom = -span / 2;
    this.orthographic.updateProjectionMatrix();
    this.requestRender();
  }

  readonly requestRender = (): void => {
    if (this.frame !== 0 || this.disposed) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderNow();
    });
  };

  renderNow(): void {
    if (this.disposed) {
      return;
    }
    const started = performance.now();
    this.renderer.render(this.scene, this.camera);
    this.lastFrameMs = performance.now() - started;
  }

  /** Renderer statistics of the last frame. */
  info(): { triangles: number; calls: number; geometries: number; textures: number } {
    const { render, memory } = this.renderer.info;
    return { triangles: render.triangles, calls: render.calls, geometries: memory.geometries, textures: memory.textures };
  }

  /** Releases GPU resources, listeners and the canvas element. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.frame !== 0) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    this.resizeObserver?.disconnect();
    this.controls.removeEventListener('change', this.requestRender);
    this.controls.dispose();
    if (this.content) {
      this.scene.remove(this.content.group);
      this.content.dispose();
      this.content = null;
    }
    for (const pending of this.modelCache.values()) {
      void pending
        .then((object) => {
          object.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              (child.geometry as THREE.BufferGeometry).dispose();
              const materials = Array.isArray(child.material) ? child.material : [child.material];
              for (const entry of materials) {
                (entry as THREE.Material).dispose();
              }
            }
          });
        })
        .catch(() => undefined);
    }
    this.modelCache.clear();
    this.environment?.dispose();
    this.scene.environment = null;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
