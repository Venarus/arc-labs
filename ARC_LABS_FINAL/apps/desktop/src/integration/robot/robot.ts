/**
 * A car with two driven wheels on a track. The circuit on the bench drives it: the speeds the engine computes
 * for its two motors move the car, and what the sensors of the car would see goes back into the circuit.
 */
import type { ComponentDefinition, ComponentInstance, ParameterValue, Project } from '@notreda/shared';
import { readSimulationExtension } from '@notreda/components';
import { alongLine, clearance, rayToWall, reflectanceAt, type Point, type Track } from './track';

/** The car (mm): common two-wheel chassis with wheels of 65 mm. */
export const CAR = {
  length: 200,
  width: 130,
  /** Distance between the wheels, and their radius. */
  axle: 130,
  wheel: 32.5,
  /** The line sensors sit this far in front of the axle, and this far apart. */
  nose: 82,
  spread: 34,
  /** The distance sensor sits at the very front. */
  eye: 104,
  /** Radius of the space the car needs. */
  body: 74,
} as const;

/** Gear ratio of the motors that are sold as gear motors; the model of the engine computes the motor itself. */
const GEARS: Readonly<Record<string, number>> = {
  'ntc.dmr.tt-gear-motor': 48,
  'ntc.dmr.n20-gear-motor': 100,
  'ntc.dmr.25ga-370': 34,
  'ntc.dmr.jgb37-520': 30,
};
/** Any other small motor gets the usual gear box of such a car. */
const GEAR = 48;

export interface Wheel {
  componentId: string;
  reference: string;
  gear: number;
}

export interface RobotParts {
  left: Wheel;
  right: Wheel;
  /** Line sensors from left to right. */
  line: { componentId: string; reference: string }[];
  eye: { componentId: string; reference: string; range: number } | null;
}

/**
 * The parts of a circuit that make it a car: its first two motors, the line sensors and a distance sensor,
 * each in the order of their designators. Null when it has fewer than two motors.
 */
export function robotParts(project: Pick<Project, 'components'> | null, resolve: (definitionId: string) => ComponentDefinition | undefined, swap = false): RobotParts | null {
  if (!project) return null;
  const order = [...project.components].sort((a, b) => a.reference.localeCompare(b.reference, 'en', { numeric: true }));
  const modelOf = (component: ComponentInstance): string | null => {
    const definition = resolve(component.definitionId);
    const simulation = definition ? readSimulationExtension(definition) : null;
    return simulation?.kind === 'model' ? simulation.modelId : null;
  };
  const wheels = order.filter((component) => modelOf(component) === 'dc-motor').map((component): Wheel => ({ componentId: component.id, reference: component.reference, gear: GEARS[component.definitionId] ?? GEAR }));
  const [first, second] = swap ? [wheels[1], wheels[0]] : wheels;
  if (!first || !second) return null;
  const has = (component: ComponentInstance, parameter: string) => resolve(component.definitionId)?.parameters.find((entry) => entry.id === parameter);
  const eye = order.find((component) => has(component, 'distance'));
  const range = eye ? has(eye, 'distance') : undefined;
  return {
    left: first,
    right: second,
    line: order.filter((component) => has(component, 'reflectance')).map((component) => ({ componentId: component.id, reference: component.reference })),
    eye: eye ? { componentId: eye.id, reference: eye.reference, range: range?.kind === 'number' ? (range.max ?? 4) : 4 } : null,
  };
}

export interface CarState {
  x: number;
  y: number;
  /** Direction it looks in (rad), 0 along x, counter-clockwise. */
  heading: number;
  /** Speed of the wheels on the floor (mm/s) and the angle they have turned (rad). */
  left: number;
  right: number;
  leftTurn: number;
  rightTurn: number;
  time: number;
  distance: number;
  /** Times the car ran into a wall; `touching` while it leans against one. */
  hits: number;
  touching: boolean;
  /** Completed laps with their times (s); a track with a goal counts as one lap. */
  laps: number[];
  lapStart: number;
  /** Furthest place on the line since the lap began (0 … 1). */
  progress: number;
  /** Seconds the car has been away from the line, and whether it lost it. */
  offLine: number;
  lost: boolean;
}

export const carAt = (track: Track): CarState => ({
  x: track.start.x,
  y: track.start.y,
  heading: track.start.heading,
  left: 0,
  right: 0,
  leftTurn: 0,
  rightTurn: 0,
  time: 0,
  distance: 0,
  hits: 0,
  touching: false,
  laps: [],
  lapStart: 0,
  progress: 0,
  offLine: 0,
  lost: false,
});

/** Speed of a wheel on the floor (mm/s) for the speed of its motor (rad/s). */
export const floorSpeed = (motorSpeed: number, gear: number): number => (motorSpeed / gear) * CAR.wheel;

const STEP_S = 0.005;

/** The car after `seconds` with the given speeds of its wheels (mm/s, forwards positive). */
export function drive(track: Track, car: CarState, left: number, right: number, seconds: number): CarState {
  const next: CarState = { ...car, left, right, laps: [...car.laps] };
  const startShare = alongLine(track, track.start)?.share ?? 0;
  for (let rest = seconds; rest > 1e-9; rest -= STEP_S) {
    const step = Math.min(STEP_S, rest);
    const speed = (left + right) / 2;
    const turn = (right - left) / CAR.axle;
    const heading = next.heading + turn * step;
    const middle = (next.heading + heading) / 2;
    const place: Point = { x: next.x + speed * Math.cos(middle) * step, y: next.y + speed * Math.sin(middle) * step };
    next.time += step;
    next.heading = heading;
    next.leftTurn += (left * step) / CAR.wheel;
    next.rightTurn += (right * step) / CAR.wheel;
    const room = clearance(track, place);
    // The wheels slip against a wall; the car can turn there and drive away.
    if (room < CAR.body && room < clearance(track, next)) {
      if (!next.touching) next.hits += 1;
      next.touching = true;
    } else {
      next.distance += Math.hypot(place.x - next.x, place.y - next.y);
      next.x = place.x;
      next.y = place.y;
      if (room > CAR.body + 4) next.touching = false;
    }
    const line = alongLine(track, next);
    if (line && track.line?.closed) {
      const share = (line.share - startShare + 1) % 1;
      // Driving on, never by jumping across the track: a lap counts when it was driven all around.
      if (share > next.progress && share - next.progress < 0.2) next.progress = share;
      if (next.progress > 0.9 && share < 0.05) {
        next.laps.push(next.time - next.lapStart);
        next.lapStart = next.time;
        next.progress = 0;
      }
      next.offLine = line.distance > 90 ? next.offLine + step : 0;
      next.lost = next.offLine > 1.5;
    }
    if (track.goal && next.laps.length === 0 && Math.hypot(next.x - track.goal.x, next.y - track.goal.y) < track.goal.radius) next.laps.push(next.time);
  }
  return next;
}

const ahead = (car: CarState, forward: number, side = 0): Point => ({
  x: car.x + forward * Math.cos(car.heading) - side * Math.sin(car.heading),
  y: car.y + forward * Math.sin(car.heading) + side * Math.cos(car.heading),
});

/** Where the line sensors of the car look at the floor, from left to right. */
export const sensorPlaces = (car: CarState, count: number): Point[] => Array.from({ length: count }, (_, index) => ahead(car, CAR.nose, ((count - 1) / 2 - index) * CAR.spread));

export interface RobotInput {
  componentId: string;
  parameters: Record<string, ParameterValue>;
}

/** What the sensors of the car see: reflection of the floor, distance to the wall in front. */
export function sense(track: Track, car: CarState, parts: RobotParts): RobotInput[] {
  const places = sensorPlaces(car, parts.line.length);
  const inputs: RobotInput[] = parts.line.map((sensor, index) => ({ componentId: sensor.componentId, parameters: { reflectance: reflectanceAt(track, places[index]!) } }));
  if (parts.eye) {
    // An ultrasonic sensor hears the nearest wall inside its cone.
    const seen = [-0.24, -0.12, 0, 0.12, 0.24].flatMap((turn) => rayToWall(track, ahead(car, CAR.eye), car.heading + turn) ?? []);
    const metres = seen.length > 0 ? Math.min(...seen) / 1000 : parts.eye.range;
    inputs.push({ componentId: parts.eye.componentId, parameters: { distance: Number(Math.min(parts.eye.range, Math.max(0.02, metres)).toFixed(3)) } });
  }
  return inputs;
}
