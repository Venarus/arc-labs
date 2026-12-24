import { useEffect, useRef } from 'react';
import { AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { Mesh as Triangles } from './enclosure';

export interface PreviewBody {
  mesh: Triangles;
  color: string;
  /** Where the body stands in the picture. */
  offset: readonly [number, number, number];
  /** Turned upside down, as a lid on its box. */
  flipped?: boolean;
}

/** A small picture of the bodies that can be turned with the mouse. */
export function MeshPreview({ bodies, label }: { bodies: readonly PreviewBody[]; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const angle = useRef({ turn: -0.7, tilt: 0.95 });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    element.appendChild(renderer.domElement);
    const scene = new Scene();
    const pivot = new Group();
    scene.add(pivot, new AmbientLight(new Color('#ffffff'), 0.9));
    const light = new DirectionalLight(new Color('#ffffff'), 2.4);
    light.position.set(80, -120, 200);
    scene.add(light);
    const made: { geometry: BufferGeometry; material: MeshStandardMaterial }[] = [];
    for (const body of bodies) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(body.mesh), 3));
      geometry.computeVertexNormals();
      const material = new MeshStandardMaterial({ color: body.color, roughness: 0.75, flatShading: true });
      const mesh = new Mesh(geometry, material);
      if (body.flipped) mesh.rotation.x = Math.PI;
      mesh.position.set(...body.offset);
      pivot.add(mesh);
      made.push({ geometry, material });
    }
    pivot.updateMatrixWorld(true);
    let reach = 1;
    const middle = { x: 0, y: 0, z: 0 };
    const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    pivot.children.forEach((child) => {
      const mesh = child as Mesh<BufferGeometry>;
      const position = mesh.geometry.getAttribute('position');
      const point = mesh.position.clone();
      for (let index = 0; index < position.count; index += 1) {
        point.fromBufferAttribute(position as BufferAttribute, index).applyMatrix4(mesh.matrixWorld);
        [point.x, point.y, point.z].forEach((value, axis) => {
          box.min[axis] = Math.min(box.min[axis] as number, value);
          box.max[axis] = Math.max(box.max[axis] as number, value);
        });
      }
    });
    if (Number.isFinite(box.min[0])) {
      [middle.x, middle.y, middle.z] = box.min.map((value, axis) => (value + (box.max[axis] as number)) / 2) as [number, number, number];
      reach = Math.hypot(...box.min.map((value, axis) => (box.max[axis] as number) - value)) / 2;
    }
    const camera = new PerspectiveCamera(32, 1, reach / 50, reach * 20);
    const draw = (): void => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      const distance = (reach / Math.sin((camera.fov * Math.PI) / 360)) * Math.max(1, 1 / camera.aspect) * 0.95;
      const { turn, tilt } = angle.current;
      camera.position.set(middle.x + distance * Math.cos(tilt) * Math.sin(turn), middle.y - distance * Math.cos(tilt) * Math.cos(turn), middle.z + distance * Math.sin(tilt));
      camera.up.set(0, 0, 1);
      camera.lookAt(middle.x, middle.y, middle.z);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    let last: { x: number; y: number } | null = null;
    const down = (event: PointerEvent): void => {
      last = { x: event.clientX, y: event.clientY };
      element.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent): void => {
      if (!last) return;
      angle.current = { turn: angle.current.turn - (event.clientX - last.x) * 0.01, tilt: Math.min(1.5, Math.max(-0.4, angle.current.tilt + (event.clientY - last.y) * 0.01)) };
      last = { x: event.clientX, y: event.clientY };
      draw();
    };
    const up = (): void => {
      last = null;
    };
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    return () => {
      observer.disconnect();
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      for (const { geometry, material } of made) {
        geometry.dispose();
        material.dispose();
      }
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [bodies]);

  return <div ref={host} className="nl-meshpreview" role="img" aria-label={label} />;
}
