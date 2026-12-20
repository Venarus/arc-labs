/**
 * Reference grid shown in the 3D workspace while no 3D engine is installed.
 *
 * This is deliberately NOT a 3D engine: it draws an orthographic technical
 * grid, the coordinate axes and one position marker per component on a 2D
 * canvas, on demand only (no render loop). Component models, placement and
 * wiring are the responsibility of @notreda/engine3d.
 */
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { formatNumber } from '@notreda/core/src/core/units/si';
import type { ViewOrientation } from '@notreda/core/src/integration/moduleApis';
import type { Vec3 } from '@notreda/shared';
import { viewportBus } from '../app/services';
import { uiStore } from '../app/stores';

export interface GridMarker {
  id: string;
  label: string;
  position: Vec3;
}

interface ReferenceGridProps {
  markers: readonly GridMarker[];
  selectedId: string | null;
  gridVisible: boolean;
  /** Grid pitch in millimeters. */
  gridSize: number;
  /** Changes when another project is shown; the view is fitted again. */
  fitKey: string;
  locale: string;
  onSelect: (id: string | null) => void;
}

interface Camera {
  azimuth: number;
  elevation: number;
  /** Pixels per millimeter. */
  scale: number;
  target: Vec3;
}

const ORIENTATIONS: Record<ViewOrientation, { azimuth: number; elevation: number }> = {
  isometric: { azimuth: 45, elevation: 35.264 },
  top: { azimuth: 0, elevation: 90 },
  bottom: { azimuth: 0, elevation: -90 },
  front: { azimuth: 0, elevation: 0 },
  back: { azimuth: 180, elevation: 0 },
  right: { azimuth: 90, elevation: 0 },
  left: { azimuth: -90, elevation: 0 },
};

const MIN_SCALE = 0.05;
const MAX_SCALE = 400;
const DEFAULT_SCALE = 4;
const X_AXIS: Vec3 = { x: 1, y: 0, z: 0 };
const Y_AXIS: Vec3 = { x: 0, y: 1, z: 0 };
const Z_AXIS: Vec3 = { x: 0, y: 0, z: 1 };

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const combine = (a: Vec3, scaleA: number, b: Vec3, scaleB: number): Vec3 => ({ x: a.x * scaleA + b.x * scaleB, y: a.y * scaleA + b.y * scaleB, z: a.z * scaleA + b.z * scaleB });
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Screen-space basis of the orthographic camera (right-handed, +Y up). */
function basisOf(camera: Camera): { right: Vec3; up: Vec3 } {
  const azimuth = (camera.azimuth * Math.PI) / 180;
  const elevation = (camera.elevation * Math.PI) / 180;
  return {
    right: { x: Math.cos(azimuth), y: 0, z: -Math.sin(azimuth) },
    up: { x: -Math.sin(elevation) * Math.sin(azimuth), y: Math.cos(elevation), z: -Math.sin(elevation) * Math.cos(azimuth) },
  };
}

interface Palette {
  minor: string;
  major: string;
  axisX: string;
  axisY: string;
  axisZ: string;
  text: string;
  muted: string;
  accent: string;
  background: string;
}

function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
  return {
    minor: read('--nl-grid-minor', 'rgba(255,255,255,0.045)'),
    major: read('--nl-grid-major', 'rgba(255,255,255,0.105)'),
    axisX: read('--nl-axis-x', '#b0605a'),
    axisY: read('--nl-axis-y', '#5f9f73'),
    axisZ: read('--nl-axis-z', '#5a86b8'),
    text: read('--nl-fg-1', '#c8c9ce'),
    muted: read('--nl-fg-3', '#5c5e65'),
    accent: read('--nl-accent', '#c79a6b'),
    background: read('--nl-bg-0', '#0b0b0c'),
  };
}

function niceLength(maximum: number): number {
  const exponent = Math.floor(Math.log10(maximum));
  const fraction = maximum / 10 ** exponent;
  const nice = fraction >= 5 ? 5 : fraction >= 2 ? 2 : 1;
  return nice * 10 ** exponent;
}

export function ReferenceGrid(props: ReferenceGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const camera = useRef<Camera>({ ...ORIENTATIONS[uiStore.getState().orientation ?? 'isometric'], scale: DEFAULT_SCALE, target: { x: 0, y: 0, z: 0 } });
  const size = useRef({ width: 0, height: 0 });
  const frame = useRef(0);
  const palette = useRef<Palette | null>(null);
  const drag = useRef<{ x: number; y: number; moved: number; pan: boolean } | null>(null);
  const screenMarkers = useRef<{ id: string; x: number; y: number }[]>([]);

  const draw = (): void => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const { width, height } = size.current;
    if (width === 0 || height === 0) return;
    const colors = (palette.current ??= readPalette());
    const view = camera.current;
    const { right, up } = basisOf(view);
    const ratio = window.devicePixelRatio || 1;
    const { markers, selectedId, gridVisible, gridSize, locale } = latest.current;

    const toScreen = (point: Vec3): { x: number; y: number } => {
      const relative = combine(point, 1, view.target, -1);
      return { x: width / 2 + dot(relative, right) * view.scale, y: height / 2 - dot(relative, up) * view.scale };
    };
    const line = (from: Vec3, to: Vec3): void => {
      const a = toScreen(from);
      const b = toScreen(to);
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
    };

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineWidth = 1;
    context.lineCap = 'butt';

    // The grid lies on the plane that faces the camera best: ground (XZ), front (XY) or side (ZY).
    const facingGround = Math.abs(Math.sin((view.elevation * Math.PI) / 180)) > 0.08;
    const facingFront = Math.abs(Math.cos((view.azimuth * Math.PI) / 180)) >= Math.SQRT1_2;
    const u = facingGround || facingFront ? X_AXIS : Z_AXIS;
    const v = facingGround ? Z_AXIS : Y_AXIS;
    const ur = dot(u, right);
    const uu = dot(u, up);
    const vr = dot(v, right);
    const vu = dot(v, up);
    const determinant = ur * vu - vr * uu;
    const targetRight = dot(view.target, right);
    const targetUp = dot(view.target, up);
    // Point of the grid plane that appears at the centre of the screen.
    const centerU = Math.abs(determinant) > 1e-6 ? (targetRight * vu - vr * targetUp) / determinant : dot(view.target, u);
    const centerV = Math.abs(determinant) > 1e-6 ? (ur * targetUp - targetRight * uu) / determinant : dot(view.target, v);
    const stretch = Math.max(0.12, Math.min(Math.hypot(ur, uu), Math.hypot(vr, vu)));
    const reach = Math.hypot(width, height) / 2 / view.scale / stretch;

    if (gridVisible) {
      let minor = gridSize > 0 ? gridSize : 2.54;
      while (minor * view.scale * stretch < 7 || (2 * reach) / minor > 320) minor *= 10;
      const major = minor * 10;
      const strokeFamily = (step: number, color: string, skipMultipleOf: number | null): void => {
        context.beginPath();
        for (const [axis, other, origin, across] of [
          [u, v, centerU, centerV],
          [v, u, centerV, centerU],
        ] as const) {
          const first = Math.ceil((origin - reach) / step);
          const last = Math.floor((origin + reach) / step);
          for (let index = first; index <= last; index += 1) {
            if (skipMultipleOf !== null && index % skipMultipleOf === 0) continue;
            line(combine(axis, index * step, other, across - reach), combine(axis, index * step, other, across + reach));
          }
        }
        context.strokeStyle = color;
        context.stroke();
      };
      strokeFamily(minor, colors.minor, 10);
      strokeFamily(major, colors.major, null);
    }

    // Coordinate axes through the origin.
    const axisReach = reach + Math.hypot(view.target.x, view.target.y, view.target.z);
    for (const [axis, color, from] of [
      [X_AXIS, colors.axisX, -axisReach],
      [Z_AXIS, colors.axisZ, -axisReach],
      [Y_AXIS, colors.axisY, 0],
    ] as const) {
      context.beginPath();
      line(combine(axis, from, axis, 0), combine(axis, axis === Y_AXIS ? Math.min(axisReach, (height * 0.3) / view.scale) : axisReach, axis, 0));
      context.strokeStyle = color;
      context.globalAlpha = 0.75;
      context.stroke();
      context.globalAlpha = 1;
    }

    // Component position markers (data from the project document, not rendered models).
    context.font = '500 10.5px "JetBrains Mono Variable", "Cascadia Mono", Consolas, monospace';
    context.textBaseline = 'middle';
    screenMarkers.current = [];
    for (const marker of markers) {
      const point = toScreen(marker.position);
      if (point.x < -40 || point.y < -40 || point.x > width + 40 || point.y > height + 40) continue;
      screenMarkers.current.push({ id: marker.id, x: point.x, y: point.y });
      const selected = marker.id === selectedId;
      const x = Math.round(point.x) + 0.5;
      const y = Math.round(point.y) + 0.5;
      context.beginPath();
      context.moveTo(x - 7, y);
      context.lineTo(x + 7, y);
      context.moveTo(x, y - 7);
      context.lineTo(x, y + 7);
      context.strokeStyle = selected ? colors.accent : colors.text;
      context.stroke();
      context.beginPath();
      context.rect(x - 3.5, y - 3.5, 7, 7);
      context.fillStyle = selected ? colors.accent : colors.background;
      context.fill();
      context.stroke();
      context.fillStyle = selected ? colors.accent : colors.text;
      context.fillText(marker.label, x + 11, y - 9);
    }

    // Scale bar: the real length of the drawn segment at the current zoom.
    const barLength = niceLength(110 / view.scale);
    const barPixels = barLength * view.scale;
    const barX = width - 96 - barPixels;
    const barY = height - 22.5;
    context.beginPath();
    context.moveTo(barX, barY - 4);
    context.lineTo(barX, barY);
    context.lineTo(barX + barPixels, barY);
    context.lineTo(barX + barPixels, barY - 4);
    context.strokeStyle = colors.muted;
    context.stroke();
    context.fillStyle = colors.muted;
    context.textAlign = 'center';
    context.fillText(`${formatNumber(barLength, locale)} mm`, barX + barPixels / 2, barY - 11);
    context.textAlign = 'left';

    // Orientation gizmo.
    const gizmoX = width - 46;
    const gizmoY = height - 46;
    for (const [axis, color, name] of [
      [X_AXIS, colors.axisX, 'X'],
      [Y_AXIS, colors.axisY, 'Y'],
      [Z_AXIS, colors.axisZ, 'Z'],
    ] as const) {
      const dx = dot(axis, right) * 24;
      const dy = -dot(axis, up) * 24;
      context.beginPath();
      context.moveTo(gizmoX, gizmoY);
      context.lineTo(gizmoX + dx, gizmoY + dy);
      context.strokeStyle = color;
      context.lineWidth = 1.5;
      context.stroke();
      context.lineWidth = 1;
      context.fillStyle = color;
      context.textAlign = 'center';
      context.fillText(name, gizmoX + dx * 1.38, gizmoY + dy * 1.38);
      context.textAlign = 'left';
    }
  };

  const schedule = (): void => {
    if (frame.current !== 0) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      draw();
    });
  };

  const fit = (): void => {
    const { markers } = latest.current;
    const { width, height } = size.current;
    if (markers.length === 0 || width === 0) {
      camera.current = { ...camera.current, scale: DEFAULT_SCALE, target: { x: 0, y: 0, z: 0 } };
      return;
    }
    const min = { x: Infinity, y: Infinity, z: Infinity };
    const max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const { position } of markers) {
      for (const axis of ['x', 'y', 'z'] as const) {
        min[axis] = Math.min(min[axis], position[axis]);
        max[axis] = Math.max(max[axis], position[axis]);
      }
    }
    const extent = Math.max(40, Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z));
    camera.current = {
      ...camera.current,
      target: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 },
      scale: clamp((Math.min(width, height) * 0.55) / extent, MIN_SCALE, MAX_SCALE),
    };
  };

  const zoomAt = (factor: number, x: number, y: number): void => {
    const view = camera.current;
    const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
    const { right, up } = basisOf(view);
    const offsetX = x - size.current.width / 2;
    const offsetY = y - size.current.height / 2;
    // Keep the point under the cursor fixed while zooming.
    const shiftRight = offsetX / view.scale - offsetX / scale;
    const shiftUp = -(offsetY / view.scale - offsetY / scale);
    camera.current = { ...view, scale, target: combine(combine(view.target, 1, right, shiftRight), 1, up, shiftUp) };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    let fitted = false;
    const resize = (): void => {
      const width = parent.clientWidth;
      const height = parent.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      size.current = { width, height };
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      if (!fitted && width > 0) {
        fitted = true;
        fit();
      }
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(parent);
    resize();
    void document.fonts.ready.then(schedule);
    const unsubscribe = viewportBus.subscribe((command) => {
      if (command.type === 'view') camera.current = { ...camera.current, ...ORIENTATIONS[command.orientation] };
      else if (command.type === 'fit') fit();
      else if (command.type === 'zoom') zoomAt(command.direction === 'in' ? 1.25 : 0.8, size.current.width / 2, size.current.height / 2);
      else return;
      schedule();
    });
    return () => {
      observer.disconnect();
      unsubscribe();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
    // The canvas is wired once; current props are read through `latest`.
  }, []);

  useEffect(() => {
    fit();
    schedule();
  }, [props.fitKey]);

  useEffect(schedule);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (event.button !== 0 && event.button !== 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, moved: 0, pan: event.shiftKey || event.button === 1 };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const state = drag.current;
    if (!state) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    state.x = event.clientX;
    state.y = event.clientY;
    state.moved += Math.abs(dx) + Math.abs(dy);
    if (state.moved < 4) return;
    const view = camera.current;
    if (state.pan) {
      const { right, up } = basisOf(view);
      camera.current = { ...view, target: combine(combine(view.target, 1, right, -dx / view.scale), 1, up, dy / view.scale) };
    } else {
      camera.current = { ...view, azimuth: view.azimuth - dx * 0.4, elevation: clamp(view.elevation + dy * 0.4, -90, 90) };
    }
    schedule();
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    const state = drag.current;
    drag.current = null;
    if (!state || state.moved >= 4 || event.button !== 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    let best: { id: string; distance: number } | null = null;
    for (const marker of screenMarkers.current) {
      const distance = Math.hypot(marker.x - x, marker.y - y);
      if (distance <= 14 && (!best || distance < best.distance)) best = { id: marker.id, distance };
    }
    latest.current.onSelect(best?.id ?? null);
  };

  const onWheel = (event: ReactWheelEvent<HTMLCanvasElement>): void => {
    const bounds = event.currentTarget.getBoundingClientRect();
    zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - bounds.left, event.clientY - bounds.top);
    schedule();
  };

  return (
    <canvas
      ref={canvasRef}
      className="nl-refgrid"
      data-testid="reference-grid"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onWheel={onWheel}
    />
  );
}
