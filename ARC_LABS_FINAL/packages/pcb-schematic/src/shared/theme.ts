/**
 * Arc Labs visual language for the EDA workspaces: matte black / charcoal
 * surfaces, white and silver type, restrained technical accents.
 * The same tokens are exposed as CSS variables in src/ui/notreda-eda.css.
 */
export interface EdaTheme {
  background: string;
  surface: string;
  gridMinor: string;
  gridMajor: string;
  sheetBorder: string;
  text: string;
  textMuted: string;
  accent: string;
  selection: string;
  hover: string;
  error: string;
  warning: string;
  // schematic
  symbolStroke: string;
  symbolFill: string;
  pin: string;
  pinText: string;
  wire: string;
  junction: string;
  label: string;
  power: string;
  reference: string;
  value: string;
  noConnect: string;
  // pcb
  boardFill: string;
  boardEdge: string;
  ratsnest: string;
  drill: string;
  padThroughHole: string;
  via: string;
  courtyard: string;
  measure: string;
}

export const DARK_THEME: EdaTheme = {
  background: '#131416',
  surface: '#1b1c1f',
  gridMinor: '#26282d',
  gridMajor: '#32353b',
  sheetBorder: '#3b3e45',
  text: '#eceef2',
  textMuted: '#9a9ea8',
  accent: '#5aa9e6',
  selection: '#ffffff',
  hover: '#8fc7f2',
  error: '#e5484d',
  warning: '#f0a431',
  symbolStroke: '#d5d8de',
  symbolFill: '#202227',
  pin: '#aeb2bb',
  pinText: '#9a9ea8',
  wire: '#58b89a',
  junction: '#58b89a',
  label: '#d9b35c',
  power: '#d98a6a',
  reference: '#eceef2',
  value: '#9fb7d1',
  noConnect: '#7f8591',
  boardFill: '#101a14',
  boardEdge: '#d9c45a',
  // Unrouted connections stand out against copper and silk: amber, the colour of things left to do.
  ratsnest: '#ffb020',
  drill: '#0b0c0d',
  padThroughHole: '#c9a94a',
  via: '#b9bec8',
  courtyard: '#6d5a8a',
  measure: '#f0e6a0',
};

/**
 * The schematic on light paper: dark red symbols with a pale yellow body and green wires, as drawings of
 * circuits are printed and as many schematic programs show them. The board keeps the dark theme.
 */
export const PAPER_THEME: EdaTheme = {
  ...DARK_THEME,
  background: '#d3d0c6',
  surface: '#f6f3e8',
  gridMinor: '#ebe6d6',
  gridMajor: '#dad4bf',
  sheetBorder: '#40609c',
  text: '#26282c',
  textMuted: '#6c695f',
  accent: '#b8651b',
  selection: '#d21f3c',
  hover: '#c98a4b',
  error: '#c8261d',
  warning: '#b97a08',
  symbolStroke: '#8a2622',
  symbolFill: '#fbf0c0',
  pin: '#8a2622',
  pinText: '#5b594f',
  wire: '#1f7040',
  junction: '#1f7040',
  label: '#23428f',
  power: '#8a2622',
  reference: '#1f2c4a',
  value: '#5e5b50',
  noConnect: '#2b5aa8',
};

/** Minimal 2D context surface used by the renderers (real canvas or a test double). */
export type Canvas2D = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'setTransform'
  | 'translate'
  | 'rotate'
  | 'scale'
  | 'beginPath'
  | 'closePath'
  | 'moveTo'
  | 'lineTo'
  | 'arc'
  | 'rect'
  | 'stroke'
  | 'fill'
  | 'fillRect'
  | 'strokeRect'
  | 'clearRect'
  | 'fillText'
  | 'setLineDash'
  | 'strokeStyle'
  | 'fillStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
  | 'globalAlpha'
>;

export const UI_FONT = '"Segoe UI", "Inter", system-ui, sans-serif';
export const MONO_FONT = '"Cascadia Mono", "Consolas", monospace';
