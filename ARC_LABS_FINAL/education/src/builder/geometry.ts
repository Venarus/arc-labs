/**
 * Geometry of parts for the layout: which pins go into holes, where the body is, where a wire can
 * be attached. Everything is read from the definitions of the component library - the same
 * numbers the 3D workspace uses (pin positions, contact styles, collision volumes, bounds).
 */
import { electricalPinOf, readLibraryExtension } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface FootprintPin {
  /** Contact of the definition ("d", "d.tab", "gnd.j3_1"). */
  pinId: string;
  /** Electrical pin it belongs to ("d", "gnd"). */
  electricalPin: string;
  contact: string;
  x: number;
  y: number;
  z: number;
  /** How many connections the contact takes (seated pin and wire ends together). */
  capacity: number;
}

export interface PartFootprint {
  definition: ComponentDefinition;
  /** True when the part can be seated on a breadboard. */
  boardCompatible: boolean;
  /** Contacts that go into holes when the part is seated. */
  insertion: FootprintPin[];
  /** Every contact, for wires. */
  contacts: FootprintPin[];
  /** Electrical pins of the part. */
  electricalPins: string[];
  /** Electrical pins the part joins permanently (the two legs of a button on one side). */
  internalGroups: string[][];
  /** Solid volumes of the part in its own frame (millimetres). */
  body: Box[];
  bounds: Box;
}

interface EngineExtension {
  bounds?: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
  placement?: { mounting?: string; insertionPins?: string[] };
  collision?: { id: string; role: string; min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }[];
  pins?: Record<string, { contact?: string; capacity?: number }>;
  pinDefaults?: { contact?: string };
}

/** Connections a contact takes by its style (the rule of the 3D engine, connectivity/compatibility.ts). */
const CAPACITY: Readonly<Record<string, number>> = { 'breadboard-hole': 1, 'female-socket': 1, 'male-pin': 1, lead: 3, pad: 4, 'screw-terminal': 2 };
const PLUG_CONTACTS = new Set(['lead', 'male-pin']);

const toBox = (min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }): Box => ({ minX: min.x, maxX: max.x, minY: min.y, maxY: max.y, minZ: min.z, maxZ: max.z });

export function footprintOf(definition: ComponentDefinition): PartFootprint {
  const engine = (definition.extensions?.['@notreda/engine3d'] ?? {}) as EngineExtension;
  const library = readLibraryExtension(definition);
  const contacts: FootprintPin[] = definition.pins.map((pin) => {
    const contact = engine.pins?.[pin.id]?.contact ?? engine.pinDefaults?.contact ?? 'pad';
    return {
      pinId: pin.id,
      electricalPin: electricalPinOf(definition, pin.id),
      contact,
      x: pin.position?.x ?? 0,
      y: pin.position?.y ?? 0,
      z: pin.position?.z ?? 0,
      capacity: engine.pins?.[pin.id]?.capacity ?? CAPACITY[contact] ?? 1,
    };
  });
  const named = engine.placement?.insertionPins;
  const insertion = contacts.filter((contact, index) => {
    if (named) return named.includes(contact.pinId);
    const direction = definition.pins[index]?.direction;
    return PLUG_CONTACTS.has(contact.contact) && (direction?.y ?? -1) < -0.7;
  });
  const electricalPins = [...new Set(contacts.map((contact) => contact.electricalPin))];
  // Permanent connections between different electrical pins, in terms of electrical pins.
  const internalGroups: string[][] = [];
  for (const group of definition.internalConnections ?? []) {
    const pins = [...new Set((Array.isArray(group) ? group : ((group as { pinIds?: string[] }).pinIds ?? [])).map((pinId) => electricalPinOf(definition, pinId)))];
    if (pins.length > 1) internalGroups.push(pins);
  }
  const bounds = engine.bounds ? toBox(engine.bounds.min, engine.bounds.max) : { minX: -5, maxX: 5, minY: 0, maxY: 5, minZ: -5, maxZ: 5 };
  const body = (engine.collision ?? []).filter((volume) => volume.role === 'body').map((volume) => toBox(volume.min, volume.max));
  return {
    definition,
    boardCompatible: library?.mounting.breadboardCompatible === true && insertion.length > 0,
    insertion,
    contacts,
    electricalPins,
    internalGroups,
    body,
    bounds,
  };
}

/** Rotation about the vertical axis by a multiple of 90 degrees, as the application applies it to a part. */
export function rotate(x: number, z: number, degrees: number): { x: number; z: number } {
  switch (((degrees % 360) + 360) % 360) {
    case 0:
      return { x, z };
    case 90:
      return { x: z, z: -x };
    case 180:
      return { x: -x, z: -z };
    case 270:
      return { x: -z, z: x };
    default:
      throw new Error(`The layout turns parts by quarter turns only (${degrees})`);
  }
}

/** A box of the part's frame in the frame of the bench: turned, then moved. */
export function placeBox(box: Box, degrees: number, position: { x: number; y: number; z: number }): Box {
  const a = rotate(box.minX, box.minZ, degrees);
  const b = rotate(box.maxX, box.maxZ, degrees);
  return {
    minX: Math.min(a.x, b.x) + position.x,
    maxX: Math.max(a.x, b.x) + position.x,
    minY: box.minY + position.y,
    maxY: box.maxY + position.y,
    minZ: Math.min(a.z, b.z) + position.z,
    maxZ: Math.max(a.z, b.z) + position.z,
  };
}

/** True when two boxes share volume; boxes that only touch, or are closer than `slack`, do not count. */
export function boxesOverlap(a: Box, b: Box, slack = 0): boolean {
  return a.minX < b.maxX - slack && b.minX < a.maxX - slack && a.minY < b.maxY - slack && b.minY < a.maxY - slack && a.minZ < b.maxZ - slack && b.minZ < a.maxZ - slack;
}

export const roundTo = (value: number, digits = 4): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor + 0;
};
