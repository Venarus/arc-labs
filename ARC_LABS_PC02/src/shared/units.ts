/**
 * Unit conventions of NOTREDA Labs.
 *
 * - Project geometry: millimetres.
 * - GLB / glTF assets: metres (glTF 2.0 specification).
 * - Serialized rotations: degrees.
 */

export const MILLIMETERS_PER_METER = 1000;
export const METERS_PER_MILLIMETER = 1 / MILLIMETERS_PER_METER;

/** Standard 0.1 inch pitch of breadboards and pin headers, in millimetres. */
export const STANDARD_PITCH_MM = 2.54;

export function metersToMillimeters(meters: number): number {
  return meters * MILLIMETERS_PER_METER;
}

export function millimetersToMeters(millimeters: number): number {
  return millimeters * METERS_PER_MILLIMETER;
}

export function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function radiansToDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/** Scale factor that converts a length expressed in `unit` to project millimetres. */
export function assetUnitToMillimeters(unit: string): number | null {
  switch (unit) {
    case 'm':
      return MILLIMETERS_PER_METER;
    default:
      return null;
  }
}
