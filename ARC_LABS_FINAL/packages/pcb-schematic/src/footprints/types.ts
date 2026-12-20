import type { LocalizedText, Vec3 } from '../shared/types';

/**
 * Footprint geometry is defined for TOP-side mounting in a local millimetre
 * frame: origin at the footprint centre, +X right, +Y down (looking at the top
 * of the board). Zero rotation: pin 1 at the left / top-left.
 */
export type PadShape = 'circle' | 'rect' | 'oval' | 'roundrect';

/** through_hole = plated hole with copper on every layer; npth = bare mechanical hole. */
export type PadType = 'through_hole' | 'smd' | 'npth';

export interface PadDrill {
  /** Finished hole diameter. */
  diameter: number;
  /** Total length of an oblong (slotted) hole along the pad's local X axis. */
  slotLength?: number;
}

export interface FootprintPad {
  /** Pad number; matched against PinDefinition.number. Empty for mechanical pads. */
  number: string;
  type: PadType;
  shape: PadShape;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees counter-clockwise inside the footprint. */
  rotation?: number;
  /** roundrect only: corner radius / min(width, height). */
  cornerRatio?: number;
  drill?: PadDrill;
  /** Solder mask opening = pad grown by this margin on each side. Default 0.05 mm. */
  maskMargin?: number;
  /** Paste aperture = pad shrunk by this margin on each side (SMD only). Default 0. */
  pasteMargin?: number;
}

export type FootprintGraphicLayer = 'silk' | 'fab' | 'courtyard';

export type FootprintGraphic =
  | { type: 'line'; layer: FootprintGraphicLayer; x1: number; y1: number; x2: number; y2: number; width: number }
  | { type: 'circle'; layer: FootprintGraphicLayer; cx: number; cy: number; r: number; width: number }
  | { type: 'polygon'; layer: FootprintGraphicLayer; points: number[]; width: number }
  | {
      type: 'arc';
      layer: FootprintGraphicLayer;
      cx: number;
      cy: number;
      r: number;
      startDeg: number;
      endDeg: number;
      width: number;
    };

/** Simple body description used for the procedural placeholder model in the 3D viewer. */
export interface FootprintBody {
  shape: 'box' | 'cylinder_vertical' | 'cylinder_axial' | 'led' | 'header' | 'terminal_block' | 'none';
  /** Extent along local X. */
  width: number;
  /** Extent along local Y. */
  length: number;
  /** Height above the board surface (including standoff). */
  height: number;
  offsetX?: number;
  offsetY?: number;
  /** Gap between the board and the bottom of the body. */
  standoff?: number;
}

export interface FootprintModelRef {
  /** Relative, portable path of a GLB asset (metres, +Y up). */
  path: string;
  /** Translation of the asset origin from the footprint origin, millimetres (x, height, y). */
  offset?: Vec3;
  /** Extra rotation in degrees (XYZ). */
  rotation?: Vec3;
  scale?: number;
}

export interface FootprintSource {
  title: string;
  url?: string;
}

/**
 * verified   – pad pattern (positions, sizes, holes) was checked in this build
 *              against the cited manufacturer / standard documents.
 * unverified – entered from engineering knowledge; must be checked against the
 *              actual part before a board is ordered.
 */
export interface FootprintVerification {
  status: 'verified' | 'unverified';
  sources: FootprintSource[];
  note?: string;
}

export interface FootprintDefinition {
  /** Stable footprint identifier. */
  id: string;
  name: LocalizedText;
  packageName: string;
  mounting: 'through_hole' | 'smd' | 'mixed';
  /** Component definition ids this footprint is pin compatible with. */
  compatibleComponents: string[];
  pads: FootprintPad[];
  graphics: FootprintGraphic[];
  /** Placement keep-out rectangle (courtyard). */
  courtyard: { minX: number; minY: number; maxX: number; maxY: number };
  origin: 'centre';
  /** Human readable description of the zero-rotation orientation. */
  orientation: string;
  body: FootprintBody;
  model?: FootprintModelRef;
  /**
   * True when pads that share a number are joined inside the part (tactile
   * switch legs, several GND pins of a module). The ratsnest then does not
   * ask for a copper connection between them.
   */
  internallyConnectedPads?: boolean;
  verification: FootprintVerification;
  keywords: string[];
}
