/**
 * Coordinate systems and the explicit transformations between them.
 *
 * SCHEMATIC  millimetres on the sheet, origin top-left, +X right, +Y DOWN.
 *            Symbol rotation is counter-clockwise on screen in 90 degree steps;
 *            mirroring flips the symbol's local X axis BEFORE rotation.
 * PCB        millimetres, +X right, +Y DOWN when looking at the TOP copper side.
 *            Footprint rotation is counter-clockwise seen from the top side.
 *            Bottom-side parts mirror their local X axis before rotation.
 * SCREEN     CSS pixels, origin top-left of the canvas, +Y down.
 * WORLD      Three.js scene of the PCB viewer: right-handed, +Y up, millimetres.
 *            world.x = pcb.x, world.z = pcb.y, world.y = height above the board bottom.
 * FAB        Gerber / drill / pick-and-place: millimetres, +X right, +Y UP.
 * ASSET      GLB models: metres, +Y up, +X = footprint +X, +Z = footprint +Y.
 *            (Blender: X = footprint X, -Y = footprint +Y, Z up; exported with "+Y up".)
 */
import { MM_PER_METER, normalizeDegrees, quantizeMm, sinCosDeg } from '../shared/units';
import type { BoardSide, Rotation90, Vec2, Vec3 } from '../shared/types';

// ---------------------------------------------------------------------------
// Schematic
// ---------------------------------------------------------------------------

export type PinSide = 'left' | 'right' | 'up' | 'down';

export interface SymbolPlacement {
  x: number;
  y: number;
  rotation: Rotation90;
  mirror: boolean;
}

/** Rotate a vector counter-clockwise on screen (+Y down) by a multiple of 90 degrees. Exact. */
export function rotate90(x: number, y: number, rotation: Rotation90): Vec2 {
  switch (rotation) {
    case 90:
      return { x: y, y: x === 0 ? 0 : -x };
    case 180:
      return { x: x === 0 ? 0 : -x, y: y === 0 ? 0 : -y };
    case 270:
      return { x: y === 0 ? 0 : -y, y: x };
    default:
      return { x, y };
  }
}

export function symbolToSheet(localX: number, localY: number, placement: SymbolPlacement): Vec2 {
  const mirroredX = placement.mirror ? -localX : localX;
  const rotated = rotate90(mirroredX, localY, placement.rotation);
  return { x: quantizeMm(placement.x + rotated.x), y: quantizeMm(placement.y + rotated.y) };
}

export function sheetToSymbol(sheetX: number, sheetY: number, placement: SymbolPlacement): Vec2 {
  const inverse = ((360 - placement.rotation) % 360) as Rotation90;
  const rotated = rotate90(sheetX - placement.x, sheetY - placement.y, inverse);
  return { x: quantizeMm(placement.mirror ? -rotated.x : rotated.x), y: quantizeMm(rotated.y) };
}

const SIDE_VECTORS: Record<PinSide, Vec2> = {
  right: { x: 1, y: 0 },
  left: { x: -1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};

export function sideVector(side: PinSide): Vec2 {
  return SIDE_VECTORS[side];
}

export function vectorToSide(x: number, y: number): PinSide {
  if (Math.abs(x) >= Math.abs(y)) {
    return x >= 0 ? 'right' : 'left';
  }
  return y >= 0 ? 'down' : 'up';
}

/** Direction a pin points (away from the symbol body) after placement. */
export function transformPinSide(side: PinSide, placement: SymbolPlacement): PinSide {
  const vector = SIDE_VECTORS[side];
  const mirroredX = placement.mirror ? -vector.x : vector.x;
  const rotated = rotate90(mirroredX, vector.y, placement.rotation);
  return vectorToSide(rotated.x, rotated.y);
}

export function nextRotation(rotation: Rotation90, clockwise = false): Rotation90 {
  return (((rotation + (clockwise ? 270 : 90)) % 360) as Rotation90);
}

// ---------------------------------------------------------------------------
// PCB
// ---------------------------------------------------------------------------

export interface FootprintPlacement {
  x: number;
  y: number;
  rotation: number;
  side: BoardSide;
}

/** Footprint-local millimetres -> board millimetres. */
export function footprintToBoard(localX: number, localY: number, placement: FootprintPlacement): Vec2 {
  const mirroredX = placement.side === 'bottom' ? -localX : localX;
  const { sin, cos } = sinCosDeg(placement.rotation);
  return {
    x: quantizeMm(placement.x + mirroredX * cos + localY * sin),
    y: quantizeMm(placement.y - mirroredX * sin + localY * cos),
  };
}

/** Board millimetres -> footprint-local millimetres. */
export function boardToFootprint(boardX: number, boardY: number, placement: FootprintPlacement): Vec2 {
  const { sin, cos } = sinCosDeg(placement.rotation);
  const dx = boardX - placement.x;
  const dy = boardY - placement.y;
  const mirroredX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;
  return {
    x: quantizeMm(placement.side === 'bottom' ? -mirroredX : mirroredX),
    y: quantizeMm(localY),
  };
}

/** Rotation of a pad on the board given its rotation inside the footprint. */
export function padRotationOnBoard(padRotation: number, placement: FootprintPlacement): number {
  const local = placement.side === 'bottom' ? -padRotation : padRotation;
  return normalizeDegrees(placement.rotation + local);
}

/** Rotate a vector counter-clockwise (top view, +Y down) by any angle in degrees. */
export function rotatePcbVector(x: number, y: number, degrees: number): Vec2 {
  const { sin, cos } = sinCosDeg(degrees);
  return { x: x * cos + y * sin, y: -x * sin + y * cos };
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

/** Document -> screen mapping used by both 2D editors. */
export interface ViewTransform {
  /** Pixels per millimetre. */
  scale: number;
  offsetX: number;
  offsetY: number;
  /** PCB only: true when looking at the board from the bottom side (X mirrored). */
  flipped?: boolean;
}

export function documentToScreen(point: Vec2, view: ViewTransform): Vec2 {
  const x = view.flipped ? -point.x : point.x;
  return { x: x * view.scale + view.offsetX, y: point.y * view.scale + view.offsetY };
}

export function screenToDocument(point: Vec2, view: ViewTransform): Vec2 {
  const x = (point.x - view.offsetX) / view.scale;
  return { x: view.flipped ? -x : x, y: (point.y - view.offsetY) / view.scale };
}

/** Zoom by `factor` while keeping the document point under the cursor fixed. */
export function zoomAt(view: ViewTransform, screenPoint: Vec2, factor: number, minScale = 0.2, maxScale = 400): ViewTransform {
  const scale = Math.min(maxScale, Math.max(minScale, view.scale * factor));
  const applied = scale / view.scale;
  return {
    ...view,
    scale,
    offsetX: screenPoint.x - (screenPoint.x - view.offsetX) * applied,
    offsetY: screenPoint.y - (screenPoint.y - view.offsetY) * applied,
  };
}

/** View that shows the given document rectangle centred with a margin. */
export function fitView(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewportWidth: number,
  viewportHeight: number,
  marginPx = 40,
  flipped = false,
): ViewTransform {
  const width = Math.max(bounds.maxX - bounds.minX, 1e-6);
  const height = Math.max(bounds.maxY - bounds.minY, 1e-6);
  const availableWidth = Math.max(viewportWidth - marginPx * 2, 10);
  const availableHeight = Math.max(viewportHeight - marginPx * 2, 10);
  const scale = Math.min(400, Math.max(0.2, Math.min(availableWidth / width, availableHeight / height)));
  const centreX = (bounds.minX + bounds.maxX) / 2;
  const centreY = (bounds.minY + bounds.maxY) / 2;
  return {
    scale,
    offsetX: viewportWidth / 2 - (flipped ? -centreX : centreX) * scale,
    offsetY: viewportHeight / 2 - centreY * scale,
    flipped,
  };
}

// ---------------------------------------------------------------------------
// Three.js world
// ---------------------------------------------------------------------------

/** PCB point at a given height above the board's bottom surface -> viewer world millimetres. */
export function pcbToWorld(x: number, y: number, height: number): Vec3 {
  return { x, y: height, z: y };
}

export function worldToPcb(world: Vec3): Vec2 {
  return { x: world.x, y: world.z };
}

export interface ModelPlacement {
  /** World position of the model origin in millimetres. */
  position: Vec3;
  /** Euler angles in radians, applied in THREE order 'YXZ' (Y first). */
  rotationY: number;
  rotationZ: number;
  /** Uniform scale that converts the asset's metres into scene millimetres. */
  scale: number;
}

/**
 * Placement of a component model for a footprint instance.
 * The asset origin sits on the footprint origin at the board surface. Bottom-side
 * parts are turned 180 degrees about the footprint's local Y axis (world Z before
 * rotation), which mirrors local X and points the part downwards – a proper
 * rotation, so the model is never reflected.
 */
export function modelPlacement(placement: FootprintPlacement, boardThickness: number): ModelPlacement {
  const bottom = placement.side === 'bottom';
  return {
    position: { x: placement.x, y: bottom ? 0 : boardThickness, z: placement.y },
    rotationY: (placement.rotation * Math.PI) / 180,
    rotationZ: bottom ? Math.PI : 0,
    scale: MM_PER_METER,
  };
}

/**
 * Applies `modelPlacement` to a model-local point given in millimetres
 * (x = footprint X, y = height above the seating plane, z = footprint Y).
 * Pure reference implementation used by tests and by the viewer.
 */
export function modelPointToWorld(local: Vec3, placement: FootprintPlacement, boardThickness: number): Vec3 {
  const bottom = placement.side === 'bottom';
  // Rz(180): (x, y, z) -> (-x, -y, z)
  const lx = bottom ? -local.x : local.x;
  const ly = bottom ? -local.y : local.y;
  const lz = local.z;
  // Ry(theta): x' = x cos + z sin, z' = -x sin + z cos
  const { sin, cos } = sinCosDeg(placement.rotation);
  return {
    x: placement.x + lx * cos + lz * sin,
    y: (bottom ? 0 : boardThickness) + ly,
    z: placement.y - lx * sin + lz * cos,
  };
}

// ---------------------------------------------------------------------------
// Fabrication
// ---------------------------------------------------------------------------

export interface FabTransform {
  /** PCB X (nm) that maps to fabrication X = 0. */
  originXNm: number;
  /** PCB Y (nm) that maps to fabrication Y = 0. */
  originYNm: number;
}

/** PCB nanometres (+Y down) -> fabrication nanometres (+Y up). */
export function pcbToFabNm(xNm: number, yNm: number, transform: FabTransform): { x: number; y: number } {
  const x = xNm - transform.originXNm;
  const y = transform.originYNm - yNm;
  return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
}
