/**
 * How a model of the component library sits on a PCB footprint.
 *
 * The GLB models are built for the 3D workspace: each has the origin and orientation that suit
 * the bench. A footprint has its own origin (the centre of its pads) and its own pin-1
 * orientation. What both have in common are the pins: every pad belongs to a pin, and the
 * library knows where that pin is on the model. The placement is therefore computed, not
 * guessed: the rotation about the vertical axis (a multiple of 90 degrees) and the shift that
 * bring the pins of the model onto their pads, together with the remaining error.
 *
 * Conventions: model in millimetres with +Y up; footprint +X = model +X, footprint +Y = model +Z
 * (the convention of the PCB viewer of @notreda/pcb-schematic).
 */
import { electricalPinOf, readPcbSchematicExtension } from '@notreda/components';
import type { ComponentDefinition as EdaDefinition, FootprintDefinition } from '@notreda/pcb-schematic';
import type { ComponentDefinition } from '@notreda/shared';

export interface FootprintModelPlacement {
  /** Shift of the model origin from the footprint origin, millimetres (x, height, y). */
  offset: { x: number; y: number; z: number };
  /** Rotation of the model in degrees (only about the vertical axis). */
  rotation: { x: number; y: number; z: number };
  /** Root mean square distance between the pins of the model and their pads, millimetres. */
  errorMm: number;
  /** Number of pads that were matched to a pin of the model. */
  matchedPads: number;
  /** `aligned`: the pins sit on their pads. `approximate`: the model is centred, the pins do not fit this footprint. */
  quality: 'aligned' | 'approximate' | 'centred';
}

/** Pins further away from their pads than this do not count as fitting (half a 2.54 mm pitch would be a wrong hole). */
export const ALIGNMENT_TOLERANCE_MM = 0.8;

interface Pair {
  pin: { x: number; z: number };
  pad: { x: number; y: number };
}

/**
 * False for a part that is wired to the board from outside (a motor, a battery, an instrument):
 * its footprint is a row of wire pads, and the board never shows the part itself - not even
 * where its terminals happen to be as far apart as the pads.
 */
export function isMountedOnBoard(core: ComponentDefinition): boolean {
  return readPcbSchematicExtension(core)?.footprintMounting !== 'off-board';
}

/** Rotation about +Y by `degrees`, as three.js applies it to a point of the model. */
function rotate(point: { x: number; z: number }, degrees: number): { x: number; z: number } {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.round(Math.cos(angle));
  const sin = Math.round(Math.sin(angle));
  return { x: point.x * cos + point.z * sin, z: -point.x * sin + point.z * cos };
}

export function computeModelPlacement(
  core: ComponentDefinition,
  definition: EdaDefinition,
  footprint: Pick<FootprintDefinition, 'pads'>,
  padMap?: Readonly<Record<string, string>>,
): FootprintModelPlacement {
  const pinOfNumber = new Map(definition.pins.map((pin) => [pin.number, pin.id]));
  // Wire pads lie next to the part, not under its pins: the part is placed by its soldered pins alone.
  const wirePads = new Set(readPcbSchematicExtension(core)?.wirePads ?? []);
  const pairs: Pair[] = [];
  const seen = new Set<string>();
  for (const pad of footprint.pads) {
    if (pad.number === '' || seen.has(pad.number) || wirePads.has(pad.number)) continue;
    const pinId = padMap?.[pad.number] ?? pinOfNumber.get(pad.number);
    if (pinId === undefined) continue;
    // The contact of the pin the library places on the model (the primary contact carries the pin's own ID).
    const contact = core.pins.find((candidate) => candidate.id === pinId) ?? core.pins.find((candidate) => electricalPinOf(core, candidate.id) === pinId);
    if (!contact) continue;
    seen.add(pad.number);
    pairs.push({ pin: { x: contact.position.x, z: contact.position.z }, pad: { x: pad.x, y: pad.y } });
  }
  if (pairs.length === 0) return { offset: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, errorMm: Number.NaN, matchedPads: 0, quality: 'centred' };

  const padCentre = { x: 0, y: 0 };
  for (const pair of pairs) {
    padCentre.x += pair.pad.x / pairs.length;
    padCentre.y += pair.pad.y / pairs.length;
  }
  let best: FootprintModelPlacement | null = null;
  for (const degrees of [0, 90, 180, 270]) {
    const rotated = pairs.map((pair) => rotate(pair.pin, degrees));
    const pinCentre = { x: 0, z: 0 };
    for (const point of rotated) {
      pinCentre.x += point.x / rotated.length;
      pinCentre.z += point.z / rotated.length;
    }
    const shift = { x: padCentre.x - pinCentre.x, z: padCentre.y - pinCentre.z };
    let squared = 0;
    rotated.forEach((point, index) => {
      const pad = (pairs[index] as Pair).pad;
      squared += (point.x + shift.x - pad.x) ** 2 + (point.z + shift.z - pad.y) ** 2;
    });
    const errorMm = Math.sqrt(squared / pairs.length);
    if (!best || errorMm < best.errorMm - 1e-9) {
      best = {
        offset: { x: Number(shift.x.toFixed(4)), y: 0, z: Number(shift.z.toFixed(4)) },
        rotation: { x: 0, y: degrees, z: 0 },
        errorMm,
        matchedPads: pairs.length,
        // One pad fixes the position but not the orientation.
        quality: pairs.length >= 2 && errorMm <= ALIGNMENT_TOLERANCE_MM ? 'aligned' : 'approximate',
      };
    }
  }
  return best as FootprintModelPlacement;
}
