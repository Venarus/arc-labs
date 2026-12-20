/** Visual constants of jumper wires. Lengths in millimetres. */

export const DEFAULT_WIRE_DIAMETER = 1.4;
export const DEFAULT_WIRE_CURVATURE = 0.45;
/** Length of the rigid connector housing at a plugged wire end. */
export const WIRE_HOUSING_LENGTH = 9;
export const WIRE_HOUSING_WIDTH = 2.3;
/** Length of the sleeve drawn where a wire is clipped / soldered to a lead or pad. */
export const WIRE_CLIP_LENGTH = 2.6;
/** Length of the exposed contact pin of a loose wire end. */
export const WIRE_TIP_LENGTH = 6;

/**
 * Snap connector of a 9 V battery ("pil başlığı"): a cap that is pressed onto the stud. The
 * cap covers the stud down to the cell and stands a little above it; the lead leaves the cap
 * sideways through a short sleeve.
 */
export const SNAP_CAP_DIAMETER = 10.4;
/** Part of the cap below the top of the stud (the stud of a PP3 cell is about 2.4 mm high). */
export const SNAP_CAP_BELOW = 2.2;
/** Part of the cap above the top of the stud. */
export const SNAP_CAP_ABOVE = 1.5;
/** Height above the top of the stud at which the lead leaves the cap. */
export const SNAP_LEAD_HEIGHT = 0.55;
export const SNAP_SLEEVE_LENGTH = 3.4;
/** Two leads that leave the same end of a connector lie this far to either side of its middle. */
export const SNAP_LEAD_OFFSET = 1.9;

/** 4 mm banana plug in a binding post or in the socket of an instrument. */
export const BANANA_PLUG_DIAMETER = 8.4;
export const BANANA_PLUG_LENGTH = 24;

/** Dedicated connector drawn at a wire end, for contacts that take more than a plain clip. */
export type WireTerminalStyle = 'snap' | 'banana';

/**
 * Connector of a wire end by the kind of contact the model of the component names (the anchor
 * nodes of the library models carry it; see `AssetPinAnchor.connector`).
 */
const TERMINAL_BY_CONNECTOR: Readonly<Record<string, WireTerminalStyle>> = {
  'battery-snap-9v': 'snap',
  'binding-post-4mm': 'banana',
  banana_socket_4mm: 'banana',
};

export function wireTerminalFor(connector: string | null | undefined): WireTerminalStyle | null {
  return (connector ? TERMINAL_BY_CONNECTOR[connector] : undefined) ?? null;
}
/** Lowest height of a loose wire end above the work surface. */
export const LOOSE_END_HEIGHT = 1.3;

export interface WireColorOption {
  /** Message key suffix: `wireColor.<id>`. */
  id: 'red' | 'black' | 'yellow' | 'green' | 'blue' | 'orange' | 'white' | 'purple' | 'brown' | 'gray';
  color: string;
}

/** Standard jumper wire colours offered by the "Kablo Rengi" control. */
export const WIRE_COLOR_PALETTE: readonly WireColorOption[] = [
  { id: 'red', color: '#d0312d' },
  { id: 'black', color: '#26272a' },
  { id: 'yellow', color: '#f0c22e' },
  { id: 'green', color: '#2e9e4f' },
  { id: 'blue', color: '#2b6fd6' },
  { id: 'orange', color: '#e8791e' },
  { id: 'white', color: '#e9e9e6' },
  { id: 'purple', color: '#8b45c4' },
  { id: 'brown', color: '#7a4a2a' },
  { id: 'gray', color: '#8c9096' },
];

export const DEFAULT_WIRE_COLOR = '#2b6fd6';
