/** The cars of the robot track: the whole loop of program, driver, motors, wheels and sensors. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createSimulationEngine } from '@notreda/simulation';
import { buildSimulationRequest } from '@notreda/core/src/core/simulation/buildRequest';
import type { Project } from '@notreda/shared';
import { assembleCircuit } from '../../apps/desktop/src/integration/build/assemble';
import { liveInput, planRun } from '../../apps/desktop/src/integration/simulation/runPlan';
import { readSimulationSettings } from '../../apps/desktop/src/integration/simulation/settings';
import { CAR, carAt, drive, floorSpeed, robotParts, sense, type CarState } from '../../apps/desktop/src/integration/robot/robot';
import { robotPlan, type RobotKind } from '../../apps/desktop/src/integration/robot/robotCircuits';
import { alongLine, rayToWall, reflectanceAt, TRACKS, trackById, type Track } from '../../apps/desktop/src/integration/robot/track';
import { loadFullLibrary, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});
const resolve = (id: string) => library.resolver(id);
const build = (kind: RobotKind, language: 'tr' | 'en' = 'tr'): Project => {
  const { project, dropped } = assembleCircuit(robotPlan(kind, language), { appVersion: '0.0.0', resolve });
  expect(dropped).toEqual([]);
  return project;
};

/** Drives for some seconds at the pace of real time, as in the application. */
async function race(project: Project, track: Track, seconds: number): Promise<CarState> {
  const parts = robotParts(project, resolve);
  if (!parts) throw new Error('This is no car');
  const engine = createSimulationEngine({ locale: 'tr' }) as any;
  const settings = readSimulationSettings(project);
  const { request } = buildSimulationRequest(project, resolve);
  const plan = planRun(request, settings, 'interactive');
  expect((await engine.loadProject(plan.circuit.project)).ok).toBe(true);
  let car = carAt(track);
  await new Promise<void>((finish, fail) => {
    const handle = engine.start({ ...plan.circuit.request, progressIntervalMs: 24 });
    for (const input of sense(track, car, parts)) handle.setComponentState(input.componentId, liveInput(plan.circuit, input.componentId, input.parameters));
    handle.onProgress((progress: any) => {
      const speed = (id: string): number => progress.components?.[id]?.visual?.motorSpeed ?? 0;
      const step = progress.simulationTime - car.time;
      if (step <= 0) return;
      car = drive(track, car, floorSpeed(speed(parts.left.componentId), parts.left.gear), floorSpeed(speed(parts.right.componentId), parts.right.gear), step);
      for (const input of sense(track, car, parts)) handle.setComponentState(input.componentId, liveInput(plan.circuit, input.componentId, input.parameters));
      if (progress.simulationTime >= seconds) handle.cancel();
    });
    handle.result.then((result: any) => (result.status === 'cancelled' || result.status === 'completed' ? finish() : fail(new Error(result.diagnostics.filter((entry: any) => entry.severity === 'error').map((entry: any) => entry.message).join(' ')))), fail);
  });
  return car;
}

describe('robot track', () => {
  it('the line follower drives a lap: program, driver, motors, wheels and sensors in one loop', async () => {
    const car = await race(build('line'), trackById('oval'), 5);
    expect(car.lost).toBe(false);
    expect(car.laps.length).toBe(1);
    expect(car.laps[0]).toBeGreaterThan(2.5);
  }, 120_000);

  it('the obstacle avoider turns before the walls', async () => {
    const car = await race(build('avoid', 'en'), trackById('arena'), 8);
    expect(car.hits).toBe(0);
    // Further than the arena is wide: it has turned at least twice.
    expect(car.distance).toBeGreaterThan(3000);
  }, 120_000);

  it('finds the parts of a car in the order of their designators', () => {
    const parts = robotParts(build('line'), resolve);
    expect([parts?.left.reference, parts?.right.reference]).toEqual(['M1', 'M2']);
    expect(parts?.line.map((sensor) => sensor.reference)).toEqual(['S1', 'S2']);
    expect(parts?.eye).toBeNull();
    expect(robotParts(build('avoid'), resolve)?.eye).toMatchObject({ reference: 'S1', range: 4 });
    expect(robotParts(build('line'), resolve, true)?.left.reference).toBe('M2');
    expect(robotParts({ components: [] }, resolve)).toBeNull();
  });

  it('drives as the wheels turn', () => {
    const arena = { ...trackById('arena'), walls: [] };
    const start = { ...carAt(arena), heading: 0 };
    const straight = drive(arena, start, 200, 200, 2);
    expect(straight.x - start.x).toBeCloseTo(400, 6);
    expect(straight.distance).toBeCloseTo(400, 6);
    // Wheels against each other turn it on the spot: the way of a wheel is the arc of half the axle.
    const spun = drive(arena, start, -CAR.axle * Math.PI * 0.25, CAR.axle * Math.PI * 0.25, 1);
    expect(spun.heading).toBeCloseTo(Math.PI / 2, 6);
    expect(Math.hypot(spun.x - start.x, spun.y - start.y)).toBeLessThan(1e-6);
    // 1:48 gear, 65 mm wheel: 12 000 rpm of the motor are 0.85 m/s.
    expect(floorSpeed((12_000 * 2 * Math.PI) / 60, 48)).toBeCloseTo(850.8, 1);
  });

  it('stops at a wall, counts it once and can turn away', () => {
    const arena = trackById('arena');
    const start = { ...carAt(arena), x: 1500, y: 600, heading: 0 };
    const stuck = drive(arena, start, 300, 300, 2);
    expect(stuck.hits).toBe(1);
    expect(stuck.x).toBeLessThan(arena.width - CAR.body);
    const free = drive(arena, drive(arena, stuck, -200, 200, 1), 300, 300, 1);
    expect(free.distance).toBeGreaterThan(stuck.distance + 150);
  });

  it('the sensors see the tape and the walls', () => {
    const oval = trackById('oval');
    const onTape = oval.line!.points[0]!;
    expect(reflectanceAt(oval, onTape)).toBe(5);
    expect(reflectanceAt(oval, { x: onTape.x, y: onTape.y + 60 })).toBe(85);
    expect(alongLine(oval, onTape)?.distance).toBeCloseTo(0, 6);
    expect(rayToWall(trackById('arena'), { x: 100, y: 1100 }, Math.PI)).toBeCloseTo(94, 6);
    for (const track of TRACKS) {
      // Every track can be begun: the car stands free and its line lies between its sensors.
      const car = carAt(track);
      expect(drive(track, car, 0, 0, 0.1).hits, track.id).toBe(0);
      const line = alongLine(track, track.start);
      if (line) expect(line.distance, track.id).toBeLessThan(8);
    }
  });

  it('a closed line counts laps only when it is driven all around', () => {
    const oval = trackById('oval');
    const points = oval.line!.points;
    let car = carAt(oval);
    const begin = points.findIndex((point) => Math.hypot(point.x - oval.start.x, point.y - oval.start.y) < 40);
    for (let index = 0; index < points.length + 12; index += 1) {
      const target = points[(begin + index) % points.length]!;
      car = { ...car, heading: Math.atan2(target.y - car.y, target.x - car.x) };
      car = drive(oval, car, 300, 300, Math.hypot(target.x - car.x, target.y - car.y) / 300);
    }
    expect(car.laps).toHaveLength(1);
    // Going to and fro over the start is no lap.
    let idle = carAt(oval);
    for (let turn = 0; turn < 6; turn += 1) idle = drive(oval, idle, turn % 2 === 0 ? 200 : -200, turn % 2 === 0 ? 200 : -200, 0.4);
    expect(idle.laps).toHaveLength(0);
  });
});
