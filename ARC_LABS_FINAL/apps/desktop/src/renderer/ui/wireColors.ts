/**
 * The standard colours of jumper wires, in the order they are offered. The values are those of
 * the 3D engine's palette (`WIRE_COLOR_PALETTE`), so a wire drawn here looks like one drawn there.
 */
export const WIRE_COLORS = [
  { id: 'black', color: '#26272a' },
  { id: 'red', color: '#d0312d' },
  { id: 'blue', color: '#2b6fd6' },
  { id: 'green', color: '#2e9e4f' },
  { id: 'yellow', color: '#f0c22e' },
  { id: 'orange', color: '#e8791e' },
  { id: 'white', color: '#e9e9e6' },
  { id: 'purple', color: '#8b45c4' },
  { id: 'gray', color: '#8c9096' },
  { id: 'brown', color: '#7a4a2a' },
] as const;

export type WireColorId = (typeof WIRE_COLORS)[number]['id'];

/** Setting for new wires that leaves the choice to the 3D engine: supply red, ground black, signals in turn. */
export const AUTOMATIC_WIRE_COLOR = 'auto';

export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

/** The palette entry of a colour, or null for a colour of the user's own. */
export function wireColorId(color: string | null | undefined): WireColorId | null {
  const wanted = color?.toLowerCase();
  return WIRE_COLORS.find((entry) => entry.color === wanted)?.id ?? null;
}
