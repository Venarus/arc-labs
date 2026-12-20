/**
 * Single-model 3D preview. Exactly one GLB is in memory at a time: selecting another component
 * disposes every geometry and material of the previous one before the next file is fetched.
 * Rendering is on demand (camera change / data change) - there is no permanent animation loop.
 */
import { useEffect, useRef, useState } from 'react';
import {
  AmbientLight, ArrowHelper, Box3, Box3Helper, BufferGeometry, Color, DirectionalLight, GridHelper, Group,
  HemisphereLight, InstancedMesh, Material, Matrix4, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Scene,
  SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { mmToMetres, type ComponentDefinition } from '@notreda/components';

export interface ViewerOptions {
  showPins: boolean;
  showDirections: boolean;
  showBounds: boolean;
  lowQuality: boolean;
}

export interface ViewerProps {
  modelUrl: string;
  definition: ComponentDefinition;
  options: ViewerOptions;
  selectedPinId: string | null;
  resetToken: number;
  onLoaded: (info: { loadMs: number; drawCalls: number; triangles: number }) => void;
  onError: (message: string) => void;
}

const PIN_COLOURS: Record<string, number> = {
  'power-in': 0xff5a52, 'power-out': 0xff8a3d, ground: 0x9aa0a6, input: 0x4fc3f7, output: 0x81c784,
  bidirectional: 0x7986cb, passive: 0xe0e0e0, 'analog-in': 0xba68c8, 'analog-out': 0xf06292,
  'open-collector': 0xffd54f, 'open-drain': 0xffd54f, 'no-connect': 0x616161,
};
const SELECTED_COLOUR = 0xffee58;

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function disposeObject(root: Object3D): void {
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.geometry instanceof BufferGeometry) {
      mesh.geometry.dispose();
    }
    const material = mesh.material as Material | Material[] | undefined;
    for (const item of Array.isArray(material) ? material : material ? [material] : []) {
      item.dispose();
    }
  });
}

interface Stage {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  model: Group;
  overlay: Group;
  render: () => void;
  frame: (box: Box3) => void;
}

export function Viewer3D(props: ViewerProps): React.JSX.Element {
  const { modelUrl, definition, options, selectedPinId, resetToken, onLoaded, onError } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Stage | null>(null);
  const boundsRef = useRef<Box3 | null>(null);
  const [busy, setBusy] = useState(false);

  // one renderer for the lifetime of the viewer
  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return undefined;
    }
    const renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    renderer.setClearColor(new Color(0x16171a));
    host.appendChild(renderer.domElement);
    const scene = new Scene();
    scene.add(new HemisphereLight(0xffffff, 0x3a3d42, 1.6));
    scene.add(new AmbientLight(0xffffff, 0.35));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(0.4, 1.0, 0.6);
    scene.add(key);
    const camera = new PerspectiveCamera(35, 1, 0.001, 20);
    camera.position.set(0.08, 0.07, 0.12);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.zoomSpeed = 1.2;
    const model = new Group();
    const overlay = new Group();
    scene.add(model, overlay);
    let scheduled = false;
    const render = (): void => {
      if (scheduled) {
        return;
      }
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        renderer.render(scene, camera);
      });
    };
    const frame = (box: Box3): void => {
      const size = box.getSize(new Vector3());
      const centre = box.getCenter(new Vector3());
      const radius = Math.max(size.length() / 2, 0.002);
      const distance = radius / Math.sin((camera.fov * Math.PI) / 360) * 1.15;
      const direction = new Vector3(0.55, 0.5, 0.67).normalize();
      camera.position.copy(centre).addScaledVector(direction, distance);
      camera.near = Math.max(distance / 200, 0.0002);
      camera.far = distance * 40;
      camera.updateProjectionMatrix();
      controls.target.copy(centre);
      controls.minDistance = radius * 0.3;
      controls.maxDistance = distance * 8;
      controls.update();
      render();
    };
    const resize = (): void => {
      const width = Math.max(host.clientWidth, 16);
      const height = Math.max(host.clientHeight, 16);
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    controls.addEventListener('change', render);
    stageRef.current = { renderer, scene, camera, controls, model, overlay, render, frame };
    resize();
    return () => {
      observer.disconnect();
      controls.dispose();
      disposeObject(model);
      disposeObject(overlay);
      renderer.dispose();
      renderer.domElement.remove();
      stageRef.current = null;
    };
  }, []);

  // quality switch
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }
    stage.renderer.setPixelRatio(options.lowQuality ? 0.75 : Math.min(window.devicePixelRatio || 1, 2));
    const host = hostRef.current;
    if (host) {
      stage.renderer.setSize(Math.max(host.clientWidth, 16), Math.max(host.clientHeight, 16), false);
    }
    stage.render();
  }, [options.lowQuality]);

  // load the selected model (and only that one)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return undefined;
    }
    let cancelled = false;
    setBusy(true);
    disposeObject(stage.model);
    stage.model.clear();
    const started = performance.now();
    new GLTFLoader().load(
      modelUrl,
      (gltf) => {
        if (cancelled) {
          disposeObject(gltf.scene);
          return;
        }
        stage.model.add(gltf.scene);
        stage.model.updateMatrixWorld(true);
        const box = new Box3().setFromObject(stage.model);
        boundsRef.current = box;
        stage.frame(box);
        stage.renderer.render(stage.scene, stage.camera);
        const info = stage.renderer.info.render;
        setBusy(false);
        onLoaded({ loadMs: performance.now() - started, drawCalls: info.calls, triangles: info.triangles });
      },
      undefined,
      (error) => {
        if (!cancelled) {
          setBusy(false);
          onError(error instanceof Error ? error.message : String(error));
        }
      },
    );
    return () => {
      cancelled = true;
    };
    // onLoaded/onError are stable callbacks from the parent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelUrl]);

  // overlays: pin markers, directions, bounding box, grid
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }
    disposeObject(stage.overlay);
    stage.overlay.clear();
    const { min, max } = definition.physical.boundingBox;
    const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const points = definition.pins.flatMap((pin) => pin.connectionPoints.map((point) => ({ pin, point })));
    if (options.showPins) {
      const radius = mmToMetres(Math.min(Math.max(size * 0.012, 0.22), 0.9));
      const geometry = new SphereGeometry(radius, options.lowQuality ? 6 : 10, options.lowQuality ? 4 : 8);
      const markers = new InstancedMesh(geometry, new MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.92 }), points.length);
      markers.renderOrder = 10;
      const matrix = new Matrix4();
      const colour = new Color();
      points.forEach(({ pin, point }, index) => {
        const selected = pin.id === selectedPinId;
        const scale = selected ? 1.8 : 1;
        matrix.makeScale(scale, scale, scale);
        matrix.setPosition(mmToMetres(point.position[0]), mmToMetres(point.position[1]), mmToMetres(point.position[2]));
        markers.setMatrixAt(index, matrix);
        markers.setColorAt(index, colour.setHex(selected ? SELECTED_COLOUR : (PIN_COLOURS[pin.electricalType] ?? 0xffffff)));
      });
      markers.instanceMatrix.needsUpdate = true;
      if (markers.instanceColor) {
        markers.instanceColor.needsUpdate = true;
      }
      stage.overlay.add(markers);
    }
    if (options.showDirections && points.length <= 200) {
      const length = mmToMetres(Math.min(Math.max(size * 0.08, 1.5), 6));
      for (const { pin, point } of points) {
        const arrow = new ArrowHelper(
          new Vector3(point.direction[0], point.direction[1], point.direction[2]),
          new Vector3(mmToMetres(point.position[0]), mmToMetres(point.position[1]), mmToMetres(point.position[2])),
          length, pin.id === selectedPinId ? SELECTED_COLOUR : 0x90caf9, length * 0.3, length * 0.18);
        stage.overlay.add(arrow);
      }
    }
    if (options.showBounds) {
      const box = new Box3(
        new Vector3(mmToMetres(min[0]), mmToMetres(min[1]), mmToMetres(min[2])),
        new Vector3(mmToMetres(max[0]), mmToMetres(max[1]), mmToMetres(max[2])));
      stage.overlay.add(new Box3Helper(box, new Color(0xb0bec5)));
      const span = mmToMetres(Math.max(size * 1.6, 10));
      const grid = new GridHelper(span, 10, 0x4a4d52, 0x2c2e32);
      grid.position.y = mmToMetres(Math.min(min[1], 0));
      stage.overlay.add(grid);
    }
    stage.render();
  }, [definition, options.showPins, options.showDirections, options.showBounds, options.lowQuality, selectedPinId]);

  useEffect(() => {
    const stage = stageRef.current;
    if (stage && boundsRef.current) {
      stage.frame(boundsRef.current);
    }
  }, [resetToken]);

  return (
    <div className="viewport" ref={hostRef} aria-label="3B önizleme">
      {busy ? <div className="viewport-status">Model yükleniyor…</div> : null}
    </div>
  );
}
