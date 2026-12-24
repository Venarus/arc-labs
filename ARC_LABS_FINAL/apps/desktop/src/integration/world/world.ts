/**
 * The surroundings of the bench: light, temperature and things that stand around it - a lamp, a candle, a mug,
 * an obstacle, a hand, a magnet. This file says what a sensor measures where it stands; the 3D view shows the
 * things and moves them, and `worldLive.ts` writes the measured values into the parts.
 *
 * Lengths are millimetres of the bench (y is the height above it), as everywhere in the 3D view. The laws are
 * those of a physics book, the strengths are round numbers: a lamp is a point source (I · cos θ / d²), a
 * magnet a dipole (1 / d³), warmth fades with the distance to a surface (1 / (1 + (d / r)²)).
 */
import { readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition, ComponentInstance, Project } from '@notreda/shared';

export const WORLD_EXTENSION_KEY = '@notreda/world';

export const PROP_KINDS = ['lamp', 'candle', 'mug', 'box', 'hand', 'magnet'] as const;
export type PropKind = (typeof PROP_KINDS)[number];

export interface WorldProp {
  id: string;
  kind: PropKind;
  x: number;
  /** Height of its lowest point above the bench. */
  y: number;
  z: number;
  /** Strength in the unit of its kind (see `PROPS`). */
  power: number;
}

export interface World {
  active: boolean;
  /** Light of the room (lx), its temperature (°C) and relative humidity (%). */
  light: number;
  temperature: number;
  humidity: number;
  props: WorldProp[];
}

export interface PropSpec {
  /** Width, height, depth in millimetres. */
  size: readonly [number, number, number];
  /** Height a new one is placed at. */
  lift: number;
  power: { min: number; max: number; start: number; step: number; unit: string } | null;
}

export const PROPS: Readonly<Record<PropKind, PropSpec>> = {
  lamp: { size: [56, 44, 56], lift: 130, power: { min: 0, max: 100, start: 60, step: 1, unit: '%' } },
  candle: { size: [22, 62, 22], lift: 0, power: { min: 0, max: 100, start: 100, step: 5, unit: '%' } },
  mug: { size: [44, 48, 44], lift: 0, power: { min: 0, max: 100, start: 80, step: 1, unit: '°C' } },
  box: { size: [70, 60, 18], lift: 0, power: null },
  hand: { size: [74, 22, 110], lift: 45, power: null },
  magnet: { size: [14, 14, 14], lift: 0, power: { min: -100, max: 100, start: 100, step: 5, unit: '%' } },
};

export const MAX_PROPS = 12;
export const MAX_LIFT = 300;
/** How far from the middle of the bench a thing may stand. */
export const REACH = 1200;

export const ROOM: World = { active: false, light: 300, temperature: 22, humidity: 45, props: [] };

const finite = (value: unknown, fallback: number, min: number, max: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);

/** The surroundings as stored in a project; anything unreadable is replaced by a plain room. */
export function readWorld(project: Pick<Project, 'extensions'> | null | undefined): World {
  const stored = project?.extensions?.[WORLD_EXTENSION_KEY];
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return ROOM;
  const source = stored as Record<string, unknown>;
  const props: WorldProp[] = [];
  for (const entry of Array.isArray(source.props) ? (source.props as unknown[]) : []) {
    if (typeof entry !== 'object' || entry === null || props.length >= MAX_PROPS) continue;
    const prop = entry as Record<string, unknown>;
    const kind = PROP_KINDS.find((id) => id === prop.kind);
    if (!kind || typeof prop.id !== 'string' || props.some((other) => other.id === prop.id)) continue;
    const power = PROPS[kind].power;
    props.push({
      id: prop.id,
      kind,
      x: finite(prop.x, 0, -REACH, REACH),
      y: finite(prop.y, 0, 0, MAX_LIFT),
      z: finite(prop.z, 0, -REACH, REACH),
      power: power ? finite(prop.power, power.start, power.min, power.max) : 0,
    });
  }
  return {
    active: source.active === true,
    light: finite(source.light, ROOM.light, 0, 100_000),
    temperature: finite(source.temperature, ROOM.temperature, -20, 60),
    humidity: finite(source.humidity, ROOM.humidity, 0, 100),
    props,
  };
}

/** The surroundings as they are stored: plain data. */
export const worldValue = (world: World): World => JSON.parse(JSON.stringify(world)) as World;

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

type Vector = readonly [x: number, y: number, z: number];

interface Volume {
  min: Vector;
  max: Vector;
}

/** The space a thing takes. The lamp counts with its bulb and shade, not with its thin stand. */
export function volumeOf(prop: WorldProp): Volume {
  const [width, height, depth] = PROPS[prop.kind].size;
  return { min: [prop.x - width / 2, prop.y, prop.z - depth / 2], max: [prop.x + width / 2, prop.y + height, prop.z + depth / 2] };
}

const add = (a: Vector, b: Vector, scale = 1): Vector => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const subtract = (a: Vector, b: Vector): Vector => add(a, b, -1);
const lengthOf = (a: Vector): number => Math.hypot(a[0], a[1], a[2]);
const middleOf = (volume: Volume): Vector => [(volume.min[0] + volume.max[0]) / 2, (volume.min[1] + volume.max[1]) / 2, (volume.min[2] + volume.max[2]) / 2];

/** Distance from a point to the surface of a volume; 0 inside. */
export function gapTo(point: Vector, volume: Volume): number {
  return lengthOf([0, 1, 2].map((axis) => Math.max((volume.min[axis] as number) - (point[axis] as number), 0, (point[axis] as number) - (volume.max[axis] as number))) as unknown as Vector);
}

/** Where a ray enters a volume, in lengths of its direction; null when it passes by or the volume is behind. */
export function rayInto(origin: Vector, direction: Vector, volume: Volume): number | null {
  let near = 0;
  let far = Number.POSITIVE_INFINITY;
  for (const axis of [0, 1, 2]) {
    const step = direction[axis] as number;
    const from = origin[axis] as number;
    const [low, high] = [volume.min[axis] as number, volume.max[axis] as number];
    if (Math.abs(step) < 1e-9) {
      if (from < low || from > high) return null;
      continue;
    }
    const [enter, leave] = step > 0 ? [(low - from) / step, (high - from) / step] : [(high - from) / step, (low - from) / step];
    near = Math.max(near, enter);
    far = Math.min(far, leave);
    if (near > far) return null;
  }
  return near;
}

/* ------------------------------------------------------------------ */
/* Sensors                                                             */
/* ------------------------------------------------------------------ */

/** What a part measures, by the name of the quantity. */
export type Quantity = 'light' | 'temperature' | 'humidity' | 'distance' | 'field' | 'magnet' | 'motion' | 'flame' | 'object';

/** A parameter has one meaning in the whole library, so its name says what it measures. */
const QUANTITY_OF: Readonly<Record<string, Quantity>> = {
  illuminance: 'light',
  temperature: 'temperature',
  humidity: 'humidity',
  distance: 'distance',
  magneticField: 'field',
  magnetPresent: 'magnet',
  motionDetected: 'motion',
  flameLevel: 'flame',
  objectTemperature: 'object',
};

/** Parts whose `temperature` is not the air around them. */
const NOT_AIR = new Set(['ntc.sen.max31855k.soic-8']);

/** Which way a distance sensor looks in its own frame; one that lies flat looks up. */
const FORWARD: Readonly<Record<string, Vector>> = {
  'sensor-hc-sr04': [0, 0, 1],
  'ntc.sen.fc-51': [1, 0, 0],
};
/** Half the opening angle of a distance sensor (degrees). */
const CONE: Readonly<Record<string, number>> = { 'sensor-hc-sr04': 15 };
const NARROW = 6;

export interface Sensor {
  component: ComponentInstance;
  definition: ComponentDefinition;
  parameterId: string;
  quantity: Quantity;
  min: number;
  max: number;
}

/** The parts of a circuit that react to their surroundings. */
export function sensorsOf(project: Pick<Project, 'components'>, resolve: (definitionId: string) => ComponentDefinition | undefined): Sensor[] {
  return project.components.flatMap((component) => {
    const definition = resolve(component.definitionId);
    if (!definition || readSimulationExtension(definition)?.kind !== 'model') return [];
    return definition.parameters.flatMap((parameter) => {
      const quantity = QUANTITY_OF[parameter.id];
      if (!quantity || (quantity === 'temperature' && NOT_AIR.has(definition.id))) return [];
      const [min, max] = parameter.kind === 'number' ? [parameter.min ?? Number.NEGATIVE_INFINITY, parameter.max ?? Number.POSITIVE_INFINITY] : [0, 1];
      return [{ component, definition, parameterId: parameter.id, quantity, min, max }];
    });
  });
}

interface Stance {
  /** Middle of the top of the part. */
  top: Vector;
  middle: Vector;
  /** Where a distance sensor sends from, and which way. */
  eye: Vector;
  forward: Vector;
}

interface EngineBounds {
  bounds?: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
}

/** Where a sensor is on the bench and which way it looks. */
export function stanceOf(component: ComponentInstance, definition: ComponentDefinition): Stance {
  const { position, rotation } = component.transform;
  const angle = (rotation.y * Math.PI) / 180;
  // The same turn about the vertical axis as in the 3D view.
  const turn = ([x, y, z]: Vector): Vector => [x * Math.cos(angle) + z * Math.sin(angle), y, -x * Math.sin(angle) + z * Math.cos(angle)];
  const box = (definition.extensions?.['@notreda/engine3d'] as EngineBounds | undefined)?.bounds ?? { min: { x: -5, y: 0, z: -5 }, max: { x: 5, y: 8, z: 5 } };
  const middle: Vector = [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2];
  const look = FORWARD[definition.id] ?? [0, 1, 0];
  const half: Vector = [(box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2, (box.max.z - box.min.z) / 2];
  const front = add(middle, [look[0] * half[0], look[1] * half[1], look[2] * half[2]]);
  const place = (point: Vector): Vector => add([position.x, position.y, position.z], turn(point));
  return { top: place([middle[0], box.max.y, middle[2]]), middle: place(middle), eye: place(front), forward: turn(look) };
}

/** Directions of the beams that fill a cone: its axis and two rings. */
function beams(forward: Vector, halfAngle: number): Vector[] {
  const side: Vector = Math.abs(forward[1]) > 0.9 ? [1, 0, 0] : [forward[2], 0, -forward[0]];
  const up: Vector = [forward[1] * side[2] - forward[2] * side[1], forward[2] * side[0] - forward[0] * side[2], forward[0] * side[1] - forward[1] * side[0]];
  const directions: Vector[] = [forward];
  for (const [share, count] of [
    [0.5, 6],
    [1, 12],
  ] as const) {
    const tilt = Math.tan((halfAngle * share * Math.PI) / 180);
    for (let index = 0; index < count; index += 1) {
      const turn = (index / count) * 2 * Math.PI;
      const direction = add(add(forward, side, Math.cos(turn) * tilt), up, Math.sin(turn) * tilt);
      directions.push(add([0, 0, 0], direction, 1 / lengthOf(direction)));
    }
  }
  return directions;
}

/* ------------------------------------------------------------------ */
/* Laws                                                                */
/* ------------------------------------------------------------------ */

/** Luminous intensity of the lamp at full brightness and of a candle (cd). */
const LAMP_CD = 60;
const CANDLE_CD = 1;
const SKIN = 33;
/** Field at the pole of the magnet (T), and the size that makes it a dipole. */
const POLE_T = 0.25;

const cube = (value: number): number => value * value * value;

function lightAt(world: World, point: Vector): number {
  // A hand or a box over the sensor keeps the light of the room out.
  let open = 1;
  for (const prop of world.props) {
    if (prop.kind === 'lamp') continue;
    const volume = volumeOf(prop);
    const above = volume.min[1] - point[1];
    const covers = point[0] > volume.min[0] - 4 && point[0] < volume.max[0] + 4 && point[2] > volume.min[2] - 4 && point[2] < volume.max[2] + 4;
    if (covers && above > -1) open = Math.min(open, 0.04 + 0.96 * Math.min(1, above / 120));
  }
  let light = world.light * open;
  for (const prop of world.props) {
    if (prop.kind !== 'lamp' && prop.kind !== 'candle') continue;
    const volume = volumeOf(prop);
    const [x, , z] = middleOf(volume);
    const source: Vector = [x, prop.kind === 'lamp' ? volume.min[1] : volume.max[1], z];
    const path = subtract(source, point);
    const distance = Math.max(12, lengthOf(path));
    const shadowed = world.props.some((other) => other !== prop && other.kind !== 'lamp' && (rayInto(point, path, volumeOf(other)) ?? 2) < 1);
    const strength = (prop.kind === 'lamp' ? LAMP_CD : CANDLE_CD) * (prop.power / 100);
    // Light from below the sensor does not reach it; some of the light always comes back from the bench.
    const cosine = Math.max(0.08, path[1] / distance);
    light += ((strength * cosine) / (distance / 1000) ** 2) * (shadowed ? 0.05 : 1);
  }
  return light;
}

function temperatureAt(world: World, point: Vector): number {
  let temperature = world.temperature;
  for (const prop of world.props) {
    const [source, reach] = prop.kind === 'mug' ? [prop.power, 10] : prop.kind === 'hand' ? [SKIN, 6] : prop.kind === 'candle' ? [world.temperature + 1.1 * prop.power, 16] : [null, 1];
    if (source === null) continue;
    const gap = gapTo(point, volumeOf(prop));
    temperature += (source - world.temperature) / (1 + (gap / reach) ** 2);
  }
  return temperature;
}

/** Flux density along the axis of the sensor: positive for the pole that switches a Hall switch on. */
function fieldAt(world: World, point: Vector): number {
  let field = 0;
  for (const prop of world.props) {
    if (prop.kind !== 'magnet') continue;
    const radius = PROPS.magnet.size[0] / 2;
    const distance = Math.max(radius, lengthOf(subtract(middleOf(volumeOf(prop)), point)));
    field += POLE_T * (prop.power / 100) * cube(radius / distance);
  }
  return field;
}

/** Nearest thing in front of a sensor (mm), and how much of its view the thing fills. */
export function lookAhead(world: World, stance: Stance, halfAngle: number): { distance: number; prop: WorldProp; share: number } | null {
  let nearest: { distance: number; prop: WorldProp } | null = null;
  const directions = beams(stance.forward, halfAngle);
  const hits = new Map<string, number>();
  for (const direction of directions) {
    for (const prop of world.props) {
      const distance = rayInto(stance.eye, direction, volumeOf(prop));
      if (distance === null) continue;
      hits.set(prop.id, (hits.get(prop.id) ?? 0) + 1);
      if (!nearest || distance < nearest.distance) nearest = { distance, prop };
    }
  }
  return nearest && { ...nearest, share: (hits.get(nearest.prop.id) ?? 0) / directions.length };
}

/** Temperature a contactless thermometer sees: that of the thing in front, as far as it fills its view. */
function objectTemperature(world: World, stance: Stance): number {
  const seen = lookAhead(world, stance, 35);
  if (!seen) return world.temperature;
  const own = seen.prop.kind === 'hand' ? SKIN : seen.prop.kind === 'mug' ? seen.prop.power : seen.prop.kind === 'candle' ? world.temperature + 3 * seen.prop.power : world.temperature;
  return world.temperature + (own - world.temperature) * seen.share;
}

const flameAt = (world: World, point: Vector): number =>
  Math.min(100, world.props.reduce((sum, prop) => (prop.kind === 'candle' ? sum + prop.power / (1 + (gapTo(point, volumeOf(prop)) / 180) ** 2) : sum), 0));

/** How far a motion sensor sees something move (mm). */
const MOTION_REACH = 1500;

/** Values stay steady while a thing moves a hair: three digits are more than a sensor of this kind resolves. */
const rounded = (value: number): number => (value === 0 ? 0 : Number(value.toPrecision(3)));

export interface Reading {
  sensor: Sensor;
  value: number | boolean;
}

/**
 * What every sensor of the circuit measures. `moving` holds the things that were moved a moment ago: a
 * pyroelectric sensor (PIR) reacts to a warm body that moves, a radar module to anything.
 */
export function measure(project: Pick<Project, 'components'>, world: World, resolve: (definitionId: string) => ComponentDefinition | undefined, moving: ReadonlySet<string> = new Set()): Reading[] {
  return sensorsOf(project, resolve).map((sensor): Reading => {
    const stance = stanceOf(sensor.component, sensor.definition);
    const inRange = (value: number): number => Math.min(sensor.max, Math.max(sensor.min, rounded(value)));
    switch (sensor.quantity) {
      case 'light':
        return { sensor, value: inRange(lightAt(world, stance.top)) };
      case 'temperature':
        return { sensor, value: inRange(temperatureAt(world, stance.middle)) };
      case 'humidity':
        return { sensor, value: inRange(world.humidity) };
      case 'field':
        return { sensor, value: inRange(fieldAt(world, stance.middle)) };
      case 'magnet':
        return { sensor, value: Math.abs(fieldAt(world, stance.middle)) > 0.005 };
      case 'flame':
        return { sensor, value: inRange(flameAt(world, stance.middle)) };
      case 'object':
        return { sensor, value: inRange(objectTemperature(world, stance)) };
      case 'distance': {
        const seen = lookAhead(world, stance, CONE[sensor.definition.id] ?? NARROW);
        return { sensor, value: seen ? inRange(seen.distance / 1000) : sensor.max };
      }
      case 'motion': {
        const warmOnly = sensor.definition.id === 'sensor-pir-hc-sr501';
        return { sensor, value: world.props.some((prop) => moving.has(prop.id) && (!warmOnly || prop.kind === 'hand' || prop.kind === 'mug') && gapTo(stance.middle, volumeOf(prop)) < MOTION_REACH) };
      }
    }
  });
}

/** The readings that differ from what the parts say now. */
export const changedReadings = (readings: readonly Reading[]): Reading[] => readings.filter(({ sensor, value }) => sensor.component.parameters[sensor.parameterId] !== value);

/** How bright the 3D view is at a light (0 … 1): the eye sees tenfold steps as even ones. */
export const daylightAt = (light: number): number => Math.min(1, Math.log10(1 + light / 3) / Math.log10(1 + 300 / 3));

/** Whether the surroundings set this parameter, so that it is not adjusted by hand. */
export const drivenByWorld = (project: Pick<Project, 'extensions'> | null, definition: ComponentDefinition | undefined, parameterId: string): boolean =>
  QUANTITY_OF[parameterId] !== undefined && definition !== undefined && !(parameterId === 'temperature' && NOT_AIR.has(definition.id)) && readWorld(project).active;

/** Free place for a new thing: in front of the circuit, then beside what stands there. */
export function placeFor(kind: PropKind, project: Pick<Project, 'components'>, world: World): { x: number; y: number; z: number } {
  const positions = project.components.map((component) => component.transform.position);
  const [x, z] = positions.length === 0 ? [0, 0] : [positions.reduce((sum, entry) => sum + entry.x, 0) / positions.length, Math.max(...positions.map((entry) => entry.z))];
  const spots = [0, 1].flatMap((row) => [0, 85, -85, 170, -170, 255].map((side) => ({ x: Math.round(x + side), y: PROPS[kind].lift, z: Math.round(z + 90 + row * 120) })));
  const free = spots.find((spot) => world.props.every((prop) => Math.hypot(prop.x - spot.x, prop.z - spot.z) >= 70));
  return free ?? (spots[spots.length - 1] as (typeof spots)[number]);
}
