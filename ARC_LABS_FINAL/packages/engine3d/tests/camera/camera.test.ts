import { Box3, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  CameraController,
  DEFAULT_CAMERA_LIMITS,
  DEFAULT_CAMERA_STATE,
  MAX_SENSITIVITY,
  MIN_SENSITIVITY,
} from '../../src/camera/CameraController';
import type { CameraState } from '../../src/shared/contract';

function controller(): CameraController {
  const camera = new CameraController();
  camera.setViewport(1280, 720);
  return camera;
}

function screenOf(camera: CameraController, point: Vector3): { x: number; y: number; visible: boolean } {
  return camera.projectToViewport(point, { x: 0, y: 0, visible: false });
}

function isFinitePose(camera: CameraController): boolean {
  const state = camera.getState();
  const values = [state.distance, state.azimuth, state.polar, state.target.x, state.target.y, state.target.z];
  const position = camera.perspective.position;
  return [...values, position.x, position.y, position.z].every((value) => Number.isFinite(value));
}

describe('camera views', () => {
  it('starts in a perspective three-quarter view above the work surface', () => {
    const camera = controller();
    expect(camera.getState()).toEqual({ ...DEFAULT_CAMERA_STATE, target: { ...DEFAULT_CAMERA_STATE.target } });
    expect(camera.projection).toBe('perspective');
    expect(camera.camera).toBe(camera.perspective);
    expect(camera.perspective.position.y).toBeGreaterThan(100);
  });

  it('provides top, front, side, isometric and perspective views', () => {
    const camera = controller();
    const direction = new Vector3();

    camera.setView('top', { animate: false });
    expect(camera.getState().polar).toBe(0);
    expect(camera.getViewDirection(direction).y).toBeCloseTo(-1, 9);
    // In the top view +X points right and -Z points up on screen.
    const centre = screenOf(camera, camera.target.clone());
    expect(screenOf(camera, camera.target.clone().add(new Vector3(50, 0, 0))).x).toBeGreaterThan(centre.x);
    expect(screenOf(camera, camera.target.clone().add(new Vector3(0, 0, -50))).y).toBeLessThan(centre.y);

    camera.setView('front', { animate: false });
    expect(camera.getState()).toMatchObject({ azimuth: 0, polar: 90 });
    expect(camera.getViewDirection(direction).z).toBeCloseTo(-1, 9);

    camera.setView('side', { animate: false });
    expect(camera.getState()).toMatchObject({ azimuth: 90, polar: 90 });
    expect(camera.getViewDirection(direction).x).toBeCloseTo(-1, 9);

    camera.setView('isometric', { animate: false });
    expect(camera.projection).toBe('orthographic');
    expect(camera.camera).toBe(camera.orthographic);
    expect(camera.getState().azimuth).toBeCloseTo(45, 3);
    expect(camera.getState().polar).toBeCloseTo(54.736, 3);
    // True isometric: the three world axes have the same length on screen.
    const origin = screenOf(camera, new Vector3(0, 0, 0));
    const lengths = [new Vector3(100, 0, 0), new Vector3(0, 100, 0), new Vector3(0, 0, 100)].map((axis) => {
      const projected = screenOf(camera, axis);
      return Math.hypot(projected.x - origin.x, projected.y - origin.y);
    });
    expect(lengths[0]).toBeCloseTo(lengths[1] as number, 3);
    expect(lengths[1]).toBeCloseTo(lengths[2] as number, 3);

    camera.setView('perspective', { animate: false });
    expect(camera.projection).toBe('perspective');
    expect(camera.getState().polar).toBe(DEFAULT_CAMERA_STATE.polar);
  });

  it('keeps apparent size when switching projection', () => {
    const camera = controller();
    // A point of the focal plane (through the target, facing the camera).
    const azimuth = (camera.getState().azimuth * Math.PI) / 180;
    const probe = camera.target.clone().add(new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)).multiplyScalar(40));
    const before = screenOf(camera, probe);
    camera.setProjection('orthographic');
    const after = screenOf(camera, probe);
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
    camera.setProjection('perspective');
    expect(camera.projection).toBe('perspective');
  });

  it('animates view changes and reports when it is done', () => {
    const camera = controller();
    let notifications = 0;
    camera.subscribe(() => {
      notifications += 1;
    });
    camera.setView('top', { animate: true, duration: 200 });
    expect(camera.isAnimating).toBe(true);
    // The serializable state already reports the destination.
    expect(camera.getState().polar).toBe(0);
    expect(camera.update(1000)).toBe(true);
    expect(camera.update(1100)).toBe(true);
    const halfway = camera.perspective.position.clone();
    expect(camera.update(1200)).toBe(false);
    expect(camera.isAnimating).toBe(false);
    expect(camera.perspective.position.distanceTo(halfway)).toBeGreaterThan(1);
    expect(camera.getViewDirection(new Vector3()).y).toBeCloseTo(-1, 9);
    expect(notifications).toBeGreaterThanOrEqual(3);
    expect(camera.update(1300)).toBe(false);
  });

  it('applies a zoom to the destination of a running view change instead of stopping it halfway', () => {
    const camera = controller();
    const distance = camera.getState().distance;
    camera.setView('top', { animate: true, duration: 200 });
    expect(camera.update(1000)).toBe(true);
    expect(camera.update(1080)).toBe(true);
    // "Üst" followed quickly by "Yakınlaştır" (button or wheel): the camera still arrives at the top view.
    camera.zoomByFactor(0.5);
    expect(camera.isAnimating).toBe(true);
    expect(camera.getState().distance).toBeCloseTo(distance * 0.5, 9);
    camera.zoomByWheel(-100, { x: 0.4, y: -0.2 });
    expect(camera.isAnimating).toBe(true);
    expect(camera.update(1200)).toBe(false);
    expect(camera.getState().polar).toBe(0);
    expect(camera.getState().distance).toBeLessThan(distance * 0.5);
    expect(camera.getViewDirection(new Vector3()).y).toBeCloseTo(-1, 9);

    // Without a running view change a zoom acts at once, as before.
    const settled = camera.getState().distance;
    camera.zoomByFactor(2);
    expect(camera.isAnimating).toBe(false);
    expect(camera.getState().distance).toBeCloseTo(settled * 2, 9);
  });

  it('finishes a running view change when the projection is switched meanwhile', () => {
    const camera = controller();
    camera.setView('top', { animate: true, duration: 200 });
    expect(camera.update(1000)).toBe(true);
    expect(camera.update(1080)).toBe(true);
    // "Üst" followed quickly by "Ortografik": the turn to the top view must not stop halfway.
    camera.setProjection('orthographic');
    expect(camera.isAnimating).toBe(true);
    expect(camera.projection).toBe('orthographic');
    expect(camera.camera).toBe(camera.orthographic);
    expect(camera.update(1150)).toBe(true);
    expect(camera.update(1200)).toBe(false);
    expect(camera.getState()).toMatchObject({ projection: 'orthographic', polar: 0, azimuth: 0 });
    expect(camera.getViewDirection(new Vector3()).y).toBeCloseTo(-1, 9);

    // The same holds for the way back.
    camera.setView('perspective', { animate: true, duration: 200 });
    camera.update(2000);
    camera.setProjection('orthographic');
    camera.update(2100);
    camera.update(2200);
    expect(camera.isAnimating).toBe(false);
    expect(camera.getState().projection).toBe('orthographic');
    expect(camera.getState().polar).toBeCloseTo(DEFAULT_CAMERA_STATE.polar, 9);
  });
});

describe('camera navigation', () => {
  it('orbits around the target without changing the distance', () => {
    const camera = controller();
    const before = camera.getState();
    camera.orbitByPixels(120, -40);
    const after = camera.getState();
    expect(after.azimuth).not.toBe(before.azimuth);
    expect(after.polar).toBeGreaterThan(before.polar);
    expect(after.distance).toBe(before.distance);
    expect(camera.perspective.position.distanceTo(camera.target)).toBeCloseTo(before.distance, 6);
  });

  it('pans along the work surface and keeps the target height', () => {
    const camera = controller();
    const probe = camera.target.clone();
    const before = screenOf(camera, probe);
    const height = camera.target.y;
    camera.panByPixels(100, 0);
    const after = screenOf(camera, probe);
    // The scene follows the pointer.
    expect(after.x - before.x).toBeCloseTo(100, 0);
    expect(camera.target.y).toBe(height);
    camera.panByPixels(0, 60);
    expect(camera.target.y).toBe(height);
    expect(screenOf(camera, probe).y).toBeGreaterThan(after.y);
  });

  it('zooms towards the pointer', () => {
    for (const projection of ['perspective', 'orthographic'] as const) {
      const camera = controller();
      camera.setProjection(projection);
      const ndc = { x: 0.5, y: -0.3 };
      const ray = camera.getRay(ndc.x, ndc.y, new Ray());
      // World point under the pointer on the focal plane through the target.
      const forward = camera.getViewDirection(new Vector3());
      const t = camera.target.clone().sub(ray.origin).dot(forward) / ray.direction.dot(forward);
      const anchor = ray.origin.clone().addScaledVector(ray.direction, t);
      const before = screenOf(camera, anchor);
      const distance = camera.distance;
      camera.zoomByFactor(0.5, ndc);
      expect(camera.distance).toBeCloseTo(distance * 0.5, 6);
      const after = screenOf(camera, anchor);
      expect(after.x).toBeCloseTo(before.x, 0);
      expect(after.y).toBeCloseTo(before.y, 0);
    }
  });

  it('frames a box completely', () => {
    const camera = controller();
    const box = new Box3(new Vector3(-82.55, 0, -27.3), new Vector3(82.55, 20, 27.3));
    camera.fitBox(box, { animate: false });
    expect(camera.target.distanceTo(box.getCenter(new Vector3()))).toBeLessThan(1e-6);
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const screen = screenOf(camera, new Vector3(x, y, z));
          expect(screen.visible).toBe(true);
          expect(screen.x).toBeGreaterThan(0);
          expect(screen.x).toBeLessThan(1280);
          expect(screen.y).toBeGreaterThan(0);
          expect(screen.y).toBeLessThan(720);
        }
      }
    }
    // An empty box is ignored.
    const state = camera.getState();
    camera.fitBox(new Box3(), { animate: false });
    expect(camera.getState()).toEqual(state);
  });

  it('builds pick rays for both projections', () => {
    const camera = controller();
    const target = camera.target.clone();
    for (const projection of ['perspective', 'orthographic'] as const) {
      camera.setProjection(projection);
      const ray = camera.getRay(0, 0, new Ray());
      expect(ray.direction.length()).toBeCloseTo(1, 9);
      expect(ray.distanceToPoint(target)).toBeLessThan(1e-3);
    }
    expect(camera.worldUnitsPerPixel(target)).toBeGreaterThan(0);
  });
});

describe('camera safety', () => {
  it('never produces invalid poses from invalid input', () => {
    const camera = controller();
    camera.orbitByPixels(Number.NaN, 5);
    camera.panByPixels(Infinity, 0);
    camera.zoomByFactor(Number.NaN);
    camera.zoomByFactor(-2);
    camera.zoomByFactor(0);
    camera.zoomByWheel(Number.NaN);
    camera.setViewport(Number.NaN, 0);
    camera.setState({
      projection: 'weird' as never,
      target: { x: Number.NaN, y: Infinity, z: 5 },
      distance: Number.NaN,
      azimuth: Number.POSITIVE_INFINITY,
      polar: Number.NaN,
    });
    expect(isFinitePose(camera)).toBe(true);
    expect(camera.projection).toBe('perspective');
    camera.setState(undefined as unknown as CameraState);
    expect(isFinitePose(camera)).toBe(true);
  });

  it('clamps distance, polar angle and target', () => {
    const camera = controller();
    camera.zoomByFactor(1e-9);
    expect(camera.distance).toBe(DEFAULT_CAMERA_LIMITS.minDistance);
    camera.zoomByFactor(1e12);
    expect(camera.distance).toBe(DEFAULT_CAMERA_LIMITS.maxDistance);

    // Orbiting far past the horizon stops at the work surface; past the pole it stops on top.
    camera.orbitByPixels(0, -100000);
    expect(camera.getState().polar).toBe(90);
    expect(camera.perspective.position.y).toBeGreaterThanOrEqual(camera.target.y - 1e-6);
    camera.orbitByPixels(0, 100000);
    expect(camera.getState().polar).toBe(0);

    camera.setState({ ...DEFAULT_CAMERA_STATE, target: { x: 1e7, y: -500, z: -1e7 } });
    const target = camera.getState().target;
    expect(Math.hypot(target.x, target.z)).toBeCloseTo(DEFAULT_CAMERA_LIMITS.targetRadius, 3);
    expect(target.y).toBe(DEFAULT_CAMERA_LIMITS.minTargetY);

    // Many full turns keep the azimuth normalized.
    for (let turn = 0; turn < 50; turn += 1) {
      camera.orbitByPixels(5000, 0);
    }
    expect(Math.abs(camera.getState().azimuth)).toBeLessThanOrEqual(180);
    expect(isFinitePose(camera)).toBe(true);
  });

  it('limits the movement sensitivity', () => {
    const camera = controller();
    camera.setSensitivity({ orbit: 100, pan: 0, zoom: Number.NaN });
    expect(camera.sensitivity.orbit).toBe(MAX_SENSITIVITY);
    expect(camera.sensitivity.pan).toBe(MIN_SENSITIVITY);
    expect(camera.sensitivity.zoom).toBe(1);

    const slow = controller();
    slow.setSensitivity({ orbit: 0.5 });
    const fast = controller();
    fast.setSensitivity({ orbit: 2 });
    slow.orbitByPixels(100, 0);
    fast.orbitByPixels(100, 0);
    const base = DEFAULT_CAMERA_STATE.azimuth;
    expect(Math.abs(fast.getState().azimuth - base)).toBeCloseTo(4 * Math.abs(slow.getState().azimuth - base), 3);
  });

  it('restores a saved state and returns to the home pose', () => {
    const camera = controller();
    const saved: CameraState = {
      projection: 'orthographic',
      target: { x: 12.5, y: 4, z: -30 },
      distance: 222,
      azimuth: -120,
      polar: 35,
    };
    camera.setState(saved);
    expect(camera.getState()).toEqual(saved);
    camera.setHome(saved);
    camera.setView('front', { animate: false });
    camera.reset({ animate: false });
    expect(camera.getState()).toEqual(saved);
  });
});
