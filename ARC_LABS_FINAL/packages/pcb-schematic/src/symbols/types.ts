import type { PinSide } from '../geometry/transform';
import type { LocalizedText, ParameterDefinition, PinElectricalType } from '../shared/types';

/**
 * Symbol geometry lives in a local millimetre frame: origin at the symbol
 * centre, +X right, +Y down. Pin connection points sit on the 2.5 mm module.
 */
export type SymbolFill = 'none' | 'body' | 'solid';

export type SymbolGraphic =
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { type: 'polyline'; points: number[]; closed?: boolean; fill?: SymbolFill }
  | { type: 'rect'; x: number; y: number; width: number; height: number; fill?: SymbolFill }
  | { type: 'circle'; cx: number; cy: number; r: number; fill?: SymbolFill }
  /** Arc from startDeg to endDeg in increasing angle; point = (cx + r cos a, cy + r sin a). */
  | { type: 'arc'; cx: number; cy: number; r: number; startDeg: number; endDeg: number }
  | { type: 'text'; x: number; y: number; text: string; size: number; anchor?: 'start' | 'middle' | 'end' };

export type PinDecoration = 'none' | 'invert' | 'clock';

export interface SymbolPin {
  /** Electrical pin id – identical to PinDefinition.id of the component definition. */
  id: string;
  name: string;
  number: string;
  /** Connection point (outer end of the pin). */
  x: number;
  y: number;
  /** Direction the pin points, away from the symbol body. */
  side: PinSide;
  length: number;
  electricalType: PinElectricalType;
  required?: boolean;
  decoration?: PinDecoration;
  hideName?: boolean;
  hideNumber?: boolean;
}

export interface SymbolUnit {
  /** Unit suffix, for example "A"; empty for single-unit symbols. */
  name: string;
  graphics: SymbolGraphic[];
  pins: SymbolPin[];
}

/**
 * generic    – no manufacturer specific pin mapping (resistor, generic diode ...).
 * datasheet  – pin mapping checked against the cited manufacturer documentation.
 * unverified – pin mapping entered from engineering knowledge but not re-checked;
 *              must be reviewed before it is trusted for a real board.
 */
export type SymbolVerificationStatus = 'generic' | 'datasheet' | 'unverified';

export interface VerificationSource {
  title: string;
  url?: string;
}

export interface SymbolVerification {
  status: SymbolVerificationStatus;
  sources: VerificationSource[];
  note?: string;
}

export interface SymbolDefinition {
  /** Stable symbol identifier. */
  id: string;
  /** Component definition this symbol draws. */
  componentDefinitionId: string;
  name: LocalizedText;
  category: string;
  referencePrefix: string;
  units: SymbolUnit[];
  parameters: ParameterDefinition[];
  defaultValue: string;
  keywords: string[];
  verification: SymbolVerification;
  /**
   * Rank among the parts of a list: symbols with a higher number are listed first, so that the
   * everyday part of a kind comes before its variants. Defaults to 0.
   */
  priority?: number;
}

export interface SymbolBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
