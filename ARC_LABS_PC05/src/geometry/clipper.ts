/**
 * Thin adapter around clipper-lib (Angus Johnson's Clipper 6.4.2, JS port, BSL-1.0).
 *
 * Clipper works on integers, which makes the boolean operations and offsets
 * used for copper zones robust and deterministic. One Clipper unit is 10 nm:
 * coordinates up to +/-474 mm stay inside Clipper's fast integer range, larger
 * boards still work through its 128-bit code path.
 */
import * as ClipperNamespace from 'clipper-lib';
import type { PolyShape } from './shapes';

const ClipperLib: typeof ClipperNamespace =
  (ClipperNamespace as unknown as { default?: typeof ClipperNamespace }).default ?? ClipperNamespace;

export type ClipperPath = ClipperNamespace.Path;
export type ClipperPaths = ClipperNamespace.Paths;

/** Nanometres per Clipper unit. */
export const CLIPPER_UNIT_NM = 10;

export function nmToClipper(nm: number): number {
  return Math.round(nm / CLIPPER_UNIT_NM);
}

export function clipperToNm(units: number): number {
  return units * CLIPPER_UNIT_NM;
}

/**
 * Flat nanometre ring -> Clipper path with positive orientation.
 * Use for simple polygons that come from documents or shape polygonisation.
 */
export function ringToPath(flatNm: readonly number[]): ClipperPath {
  const path: ClipperPath = [];
  for (let index = 0; index + 1 < flatNm.length; index += 2) {
    path.push({ X: nmToClipper(flatNm[index] as number), Y: nmToClipper(flatNm[index + 1] as number) });
  }
  if (path.length >= 3 && !ClipperLib.Clipper.Orientation(path)) {
    path.reverse();
  }
  return path;
}

export function pathToRing(path: ClipperPath): number[] {
  const flat: number[] = [];
  for (const point of path) {
    flat.push(clipperToNm(point.X), clipperToNm(point.Y));
  }
  return flat;
}

export type BooleanOperation = 'union' | 'difference' | 'intersection';

function clipType(operation: BooleanOperation): ClipperNamespace.ClipType {
  switch (operation) {
    case 'union':
      return ClipperLib.ClipType.ctUnion;
    case 'difference':
      return ClipperLib.ClipType.ctDifference;
    default:
      return ClipperLib.ClipType.ctIntersection;
  }
}

/** Boolean operation with non-zero filling; the result keeps Clipper's outer/hole orientation. */
export function booleanPaths(operation: BooleanOperation, subject: ClipperPaths, clip: ClipperPaths): ClipperPaths {
  const clipper = new ClipperLib.Clipper();
  clipper.StrictlySimple = true;
  if (subject.length > 0) {
    clipper.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  }
  if (clip.length > 0) {
    clipper.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  }
  const solution: ClipperPaths = [];
  clipper.Execute(
    clipType(operation),
    solution,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );
  return solution;
}

export function unionPaths(paths: ClipperPaths): ClipperPaths {
  return booleanPaths('union', paths, []);
}

/**
 * Offsets closed polygons with round joins. Positive delta grows, negative shrinks.
 * Vertices of the generated arcs lie ON the true offset curve, so the chords are
 * up to `arcToleranceNm` inside it – callers that need a guaranteed minimum
 * growth must add the tolerance to delta.
 */
export function offsetPaths(paths: ClipperPaths, deltaNm: number, arcToleranceNm = 2500): ClipperPaths {
  if (paths.length === 0) {
    return [];
  }
  if (deltaNm === 0) {
    return paths.map((path) => path.map((point) => ({ X: point.X, Y: point.Y })));
  }
  const offset = new ClipperLib.ClipperOffset(2, Math.max(1, nmToClipper(arcToleranceNm)));
  offset.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const solution: ClipperPaths = [];
  offset.Execute(solution, nmToClipper(deltaNm));
  return solution;
}

/**
 * Morphological dilation (grow by `deltaNm`, round corners) of a region given
 * as outer contours with holes.
 *
 * It produces the same area as `offsetPaths(paths, +delta)` but offsets every
 * contour on its own: outer contours grow, holes are shrunk as stand-alone
 * polygons, and one final non-zero union puts the pieces together. The
 * reason is purely performance: a hole that shrinks has only concave corners,
 * for which Clipper emits a small spike per vertex. Offsetting hundreds of
 * such holes in ONE Clipper instance creates tens of thousands of local
 * minima, and clipper-lib keeps those in a sorted linked list (quadratic
 * insertion). Per contour the lists stay short.
 */
export function dilatePaths(paths: ClipperPaths, deltaNm: number, arcToleranceNm = 2500): ClipperPaths {
  if (paths.length === 0 || deltaNm <= 0) {
    return offsetPaths(paths, deltaNm, arcToleranceNm);
  }
  const clipper = new ClipperLib.Clipper();
  clipper.StrictlySimple = true;
  clipper.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  clipper.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  const pieces: ClipperPaths = [];
  const positive = (contour: ClipperPath): ClipperPath => {
    const copy = contour.map((point) => ({ X: point.X, Y: point.Y }));
    if (!ClipperLib.Clipper.Orientation(copy)) {
      copy.reverse();
    }
    return copy;
  };
  const visitOuter = (node: ClipperNamespace.PolyNode): void => {
    for (const grown of offsetPaths([positive(node.Contour())], deltaNm, arcToleranceNm)) {
      if (!ClipperLib.Clipper.Orientation(grown)) {
        grown.reverse();
      }
      pieces.push(grown);
    }
    for (const hole of node.Childs()) {
      for (const shrunk of offsetPaths([positive(hole.Contour())], -deltaNm, arcToleranceNm)) {
        // Negative orientation: subtracts from the grown outer contour in the non-zero union below.
        if (ClipperLib.Clipper.Orientation(shrunk)) {
          shrunk.reverse();
        }
        pieces.push(shrunk);
      }
      for (const nested of hole.Childs()) {
        visitOuter(nested);
      }
    }
  };
  for (const node of tree.Childs()) {
    visitOuter(node);
  }
  return booleanPaths('union', pieces, []);
}

/** Removes vertices closer than `distanceNm` to their neighbours' connecting line. */
export function cleanPaths(paths: ClipperPaths, distanceNm = 20): ClipperPaths {
  const cleaned = ClipperLib.Clipper.CleanPolygons(paths, Math.max(1, nmToClipper(distanceNm)));
  return cleaned.filter((path) => path.length >= 3);
}

/**
 * Groups a set of Clipper paths into islands: every outer contour with the holes
 * that belong to it. Nested islands (copper inside a hole) become separate entries.
 * Result rings are flat nanometre arrays.
 */
export function pathsToPolyShapes(paths: ClipperPaths): PolyShape[] {
  if (paths.length === 0) {
    return [];
  }
  const clipper = new ClipperLib.Clipper();
  clipper.StrictlySimple = true;
  clipper.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  clipper.Execute(
    ClipperLib.ClipType.ctUnion,
    tree,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );
  const shapes: PolyShape[] = [];
  const visitOuter = (node: ClipperNamespace.PolyNode): void => {
    const shape: PolyShape = { outer: pathToRing(node.Contour()), holes: [] };
    for (const hole of node.Childs()) {
      shape.holes.push(pathToRing(hole.Contour()));
      for (const nested of hole.Childs()) {
        visitOuter(nested);
      }
    }
    if (shape.outer.length >= 6) {
      shapes.push(shape);
    }
  };
  for (const node of tree.Childs()) {
    visitOuter(node);
  }
  return shapes;
}

/** Absolute area of a Clipper path in square nanometres. */
export function pathAreaNm2(path: ClipperPath): number {
  return Math.abs(ClipperLib.Clipper.Area(path)) * CLIPPER_UNIT_NM * CLIPPER_UNIT_NM;
}
