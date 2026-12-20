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
