import { useEffect, useRef, useState } from 'react';
import { refineLibraryGeometry, refineLibraryMaterial, STUDIO_LIGHTING, StudioEnvironment } from '@notreda/engine3d';
import { Box3, DirectionalLight, HemisphereLight, NeutralToneMapping, PerspectiveCamera, PMREMGenerator, Scene, SRGBColorSpace, Vector3, WebGLRenderer, type BufferGeometry, type Material, type Mesh, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

interface ModelPreviewProps {
  /** URL of the GLB model of the component library. */
  url: string;
  /** Rendered picture of the model, shown until the model itself is on screen. */
  posterUrl: string | null;
  label: string;
  hint: string;
  /** WebGL is not available or the model could not be read: the caller shows the picture instead. */
  onFailed(): void;
}

const FIELD_OF_VIEW = 28;
const START_YAW = -0.65;
const START_PITCH = 0.42;
const MIN_PITCH = -1.35;
const MAX_PITCH = 1.45;

function disposeObject(root: Object3D): void {
  root.traverse((node) => {
    const mesh = node as Object3D & { geometry?: { dispose(): void }; material?: { dispose(): void } | { dispose(): void }[] };
    mesh.geometry?.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) material.dispose();
  });
}

/**
 * The 3D model of a library component, to be turned with the mouse: drag rotates, the wheel
 * zooms, a double click returns to the first view. Lit like the bench of the 3D workspace.
 *
 * The view draws only when something changes (no animation loop), holds one WebGL context and
 * releases it when the card is closed.
 */
export default function ModelPreview({ url, posterUrl, label, hint, onFailed }: ModelPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const failed = useRef(onFailed);
  failed.current = onFailed;
  const [state, setState] = useState<'loading' | 'ready'>('loading');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setState('loading');
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      failed.current();
      return;
    }
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.setClearColor(0x000000, 0);

    // The studio of the bench: the same surroundings, the same lamps, the same materials.
    const scene = new Scene();
    const generator = new PMREMGenerator(renderer);
    const studio = new StudioEnvironment();
    const environment = generator.fromScene(studio.scene, STUDIO_LIGHTING.environment.blur);
    studio.dispose();
    generator.dispose();
    scene.environment = environment.texture as Texture;
    scene.environmentIntensity = STUDIO_LIGHTING.environment.intensity;
    scene.add(new HemisphereLight(STUDIO_LIGHTING.hemisphere.sky, STUDIO_LIGHTING.hemisphere.ground, STUDIO_LIGHTING.hemisphere.intensity));
    const keyLight = new DirectionalLight(STUDIO_LIGHTING.key.color, STUDIO_LIGHTING.key.intensity);
    scene.add(keyLight);

    const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.001, 10);
    let model: Object3D | null = null;
    let disposed = false;
    let yaw = START_YAW;
    let pitch = START_PITCH;
    let fitDistance = 1;
    let zoom = 1;
    let frame = 0;

    const draw = (): void => {
      frame = 0;
      if (disposed) return;
      const distance = fitDistance * zoom;
      camera.position.set(distance * Math.cos(pitch) * Math.sin(yaw), distance * Math.sin(pitch), distance * Math.cos(pitch) * Math.cos(yaw));
      camera.lookAt(0, 0, 0);
      // The key light keeps its place relative to the viewer, so the model is lit from every side.
      keyLight.position.copy(camera.position).add(new Vector3(0, fitDistance, 0));
      renderer.render(scene, camera);
    };
    const invalidate = (): void => {
      if (frame === 0 && !disposed) frame = requestAnimationFrame(draw);
    };
    const resize = (): void => {
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      invalidate();
    };

    new GLTFLoader()
      .loadAsync(url)
      .then((gltf) => {
        if (disposed) {
          disposeObject(gltf.scene);
          return;
        }
        // Drawn the way the bench draws it: materials that look like what they stand for
        // (metals that mirror, black that is not a hole) and round surfaces without seams.
        const refined = new Map<Material, Material>();
        const smoothed = new Set<BufferGeometry>();
        gltf.scene.traverse((node) => {
          const mesh = node as Mesh;
          if (!mesh.isMesh || Array.isArray(mesh.material)) return;
          const original = mesh.material;
          if (!smoothed.has(mesh.geometry)) {
            smoothed.add(mesh.geometry);
            refineLibraryGeometry(mesh.geometry, original.name);
          }
          const material = refined.get(original) ?? refineLibraryMaterial(original);
          refined.set(original, material);
          mesh.material = material;
        });
        // Centred on its bounding box and framed so that it fits from every direction.
        const box = new Box3().setFromObject(gltf.scene);
        if (box.isEmpty()) throw new Error('The model has no geometry');
        gltf.scene.position.sub(box.getCenter(new Vector3()));
        const radius = Math.max(box.getSize(new Vector3()).length() / 2, 1e-5);
        const half = (FIELD_OF_VIEW * Math.PI) / 360;
        fitDistance = (radius / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect)))) * 1.05;
        camera.near = fitDistance / 50;
        camera.far = fitDistance * 20;
        camera.updateProjectionMatrix();
        model = gltf.scene;
        scene.add(model);
        draw();
        // What was drawn, for diagnostics: an empty frame would show zero.
        canvas.dataset.triangles = String(renderer.info.render.triangles);
        setState('ready');
      })
      .catch(() => {
        if (!disposed) failed.current();
      });

    // Drag turns the model, the wheel zooms, a double click returns to the first view.
    let dragging: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return;
      dragging = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent): void => {
      if (!dragging) return;
      yaw -= (event.clientX - dragging.x) * 0.012;
      pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, pitch + (event.clientY - dragging.y) * 0.012));
      dragging = { x: event.clientX, y: event.clientY };
      canvas.dataset.yaw = yaw.toFixed(3);
      invalidate();
    };
    const onPointerUp = (event: PointerEvent): void => {
      dragging = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      zoom = Math.min(3, Math.max(0.35, zoom * Math.exp(event.deltaY * 0.0012)));
      canvas.dataset.zoom = zoom.toFixed(3);
      invalidate();
    };
    const onDoubleClick = (): void => {
      yaw = START_YAW;
      pitch = START_PITCH;
      zoom = 1;
      canvas.dataset.yaw = yaw.toFixed(3);
      canvas.dataset.zoom = zoom.toFixed(3);
      invalidate();
    };
    const onContextLost = (event: Event): void => {
      event.preventDefault();
      if (!disposed) failed.current();
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('webglcontextlost', onContextLost);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    return () => {
      disposed = true;
      if (frame !== 0) cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      if (model) disposeObject(model);
      environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, [url]);

  return (
    <div className="nl-modelpreview" data-testid="library-preview-3d" data-state={state}>
      {posterUrl && state === 'loading' && <img className="nl-modelpreview__poster" src={posterUrl} alt="" decoding="async" />}
      <canvas ref={canvasRef} role="img" aria-label={label} data-tip={hint} />
    </div>
  );
}
