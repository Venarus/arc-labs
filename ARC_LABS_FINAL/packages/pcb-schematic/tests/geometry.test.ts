import { describe, expect, it } from 'vitest';
import { booleanPaths, dilatePaths, offsetPaths, pathAreaNm2, pathsToPolyShapes, ringToPath } from '../src/geometry/clipper';
import { outlineProblems, polygonAreaMm2, rectangleOutline } from '../src/geometry/polygon';
import {
  capsuleShape,
  circleShape,
  pointInPolygon,
  polygonSignedArea,
  polyShapeClosest,
  rectShape,
  segmentIntersection,
  shapeContainsPoint,
  shapeDistance,
  shapeToPolygon,
  type PolyShape,
  type RShape,
} from '../src/geometry/shapes';
import { GridIndex } from '../src/geometry/spatialIndex';
import { hasGlyph, strokeText, strokeTextWidth } from '../src/geometry/strokeFont';
import {
  boardToFootprint,
  documentToScreen,
  fitView,
  footprintToBoard,
  modelPlacement,
  modelPointToWorld,
  pcbToFabNm,
  pcbToWorld,
  rotate90,
  screenToDocument,
  sheetToSymbol,
  symbolToSheet,
  worldToPcb,
  zoomAt,
} from '../src/geometry/transform';
import {
  formatEngineering,
  formatMm,
  formatNmAsMm,
  inchToMm,
  metersToMm,
  milToMm,
  mmToInch,
  mmToMeters,
  mmToMil,
  mmToNm,
  nmToMm,
  normalizeDegrees,
  parseEngineering,
  quantizeMm,
  sinCosDeg,
  snapToGrid,
} from '../src/shared/units';
import { readJson } from './helpers';

interface ShapeData {
  pts: number[];
  r: number;
}
interface GeometryReference {
  shapeDistance: { cases: Array<{ a: ShapeData; b: ShapeData; kinds: string[]; expected: number }> };
  polygonDistance: { outer: number[]; holes: number[][]; cases: Array<{ shape: ShapeData; kind: string; expected: number; coreTouchesCopper: boolean }> };
}
const reference = readJson<GeometryReference>('tests/fixtures/geometry-reference.json');

function toShape(data: ShapeData): RShape {
  return { pts: data.pts.map(mmToNm), r: mmToNm(data.r) };
}

describe('units', () => {
  it('converts millimetres to integer nanometres and back without drift', () => {
    expect(mmToNm(0.1)).toBe(100_000);
    expect(mmToNm(2.54)).toBe(2_540_000);
    expect(mmToNm(-0.000001)).toBe(-1);
    expect(nmToMm(2_540_000)).toBe(2.54);
    let value = 0;
    for (let step = 0; step < 1000; step += 1) {
      value = quantizeMm(value + 0.1);
    }
    expect(value).toBe(100);
    // Naive accumulation would not be exact:
    let naive = 0;
    for (let step = 0; step < 1000; step += 1) {
      naive += 0.1;
    }
    expect(naive).not.toBe(100);
  });

  it('converts between millimetres, inches, mils and metres', () => {
    expect(mmToInch(25.4)).toBe(1);
    expect(inchToMm(0.1)).toBeCloseTo(2.54, 12);
    expect(milToMm(100)).toBeCloseTo(2.54, 12);
    expect(mmToMil(2.54)).toBeCloseTo(100, 9);
    expect(mmToMeters(1600)).toBe(1.6);
    expect(metersToMm(0.0016)).toBeCloseTo(1.6, 12);
  });

  it('formats nanometres as decimal millimetres with integer arithmetic only', () => {
    expect(formatNmAsMm(2_540_000)).toBe('2.540000');
    expect(formatNmAsMm(-125_000)).toBe('-0.125000');
    expect(formatNmAsMm(1)).toBe('0.000001');
    expect(formatNmAsMm(1_234_567, 3)).toBe('1.235');
    expect(formatNmAsMm(-400, 3)).toBe('0.000');
    expect(formatMm(1.5)).toBe('1.5');
    expect(formatMm(2)).toBe('2');
  });

  it('normalises angles and returns exact sines and cosines for right angles', () => {
    expect(normalizeDegrees(450)).toBe(90);
    expect(normalizeDegrees(-90)).toBe(270);
    expect(normalizeDegrees(360)).toBe(0);
    expect(sinCosDeg(90)).toEqual({ sin: 1, cos: 0 });
    expect(sinCosDeg(180)).toEqual({ sin: 0, cos: -1 });
    expect(sinCosDeg(270)).toEqual({ sin: -1, cos: 0 });
    expect(sinCosDeg(45).sin).toBeCloseTo(Math.SQRT1_2, 15);
  });

  it('snaps to a grid and parses / formats engineering notation', () => {
    expect(snapToGrid(2.6, 2.54)).toBe(2.54);
    expect(snapToGrid(3.9, 2.54)).toBe(5.08);
    expect(snapToGrid(1.234, 0)).toBe(1.234);
    expect(parseEngineering('4k7')).toBe(4700);
    expect(parseEngineering('10k')).toBe(10_000);
    expect(parseEngineering('100n')).toBeCloseTo(100e-9, 18);
    expect(parseEngineering('2.2M')).toBe(2_200_000);
    expect(parseEngineering('47µ')).toBeCloseTo(47e-6, 15);
    expect(parseEngineering('330')).toBe(330);
    expect(Number.isNaN(parseEngineering('abc'))).toBe(true);
    expect(formatEngineering(4700, 'Ω')).toBe('4.7kΩ');
    expect(formatEngineering(0.000001, 'F')).toBe('1µF');
  });
});

describe('coordinate transformations', () => {
  it('rotates symbols counter-clockwise on a Y-down sheet, exactly', () => {
    expect(rotate90(7.5, 0, 90)).toEqual({ x: 0, y: -7.5 });
    expect(rotate90(7.5, 0, 180)).toEqual({ x: -7.5, y: 0 });
    expect(rotate90(7.5, 0, 270)).toEqual({ x: 0, y: 7.5 });
    expect(Object.is(rotate90(0, 5, 90).y, 0)).toBe(true);
  });

  it('symbol <-> sheet is a bijection for every rotation and mirror state', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      for (const mirror of [false, true]) {
        const placement = { x: 37.5, y: 82.5, rotation, mirror };
        for (const [x, y] of [[0, 0], [7.5, 0], [-2.5, 5], [10, -12.5]] as Array<[number, number]>) {
          const sheet = symbolToSheet(x, y, placement);
          expect(sheetToSymbol(sheet.x, sheet.y, placement)).toEqual({ x, y });
        }
      }
    }
  });

  it('footprint <-> board is a bijection for both sides and any angle', () => {
    for (const side of ['top', 'bottom'] as const) {
      for (const rotation of [0, 90, 180, 270, 45, 33.3]) {
        const placement = { x: 21.59, y: 13.97, rotation, side };
        for (const [x, y] of [[0, 0], [3.81, -3.81], [-5.08, 0], [1.27, 2.54]] as Array<[number, number]>) {
          const board = footprintToBoard(x, y, placement);
          const back = boardToFootprint(board.x, board.y, placement);
          expect(back.x).toBeCloseTo(x, 5);
          expect(back.y).toBeCloseTo(y, 5);
        }
      }
    }
  });

  it('rotates footprints counter-clockwise seen from the top and mirrors X for the bottom side', () => {
    expect(footprintToBoard(1, 0, { x: 10, y: 10, rotation: 0, side: 'top' })).toEqual({ x: 11, y: 10 });
    expect(footprintToBoard(1, 0, { x: 10, y: 10, rotation: 90, side: 'top' })).toEqual({ x: 10, y: 9 });
    expect(footprintToBoard(1, 0, { x: 10, y: 10, rotation: 0, side: 'bottom' })).toEqual({ x: 9, y: 10 });
    expect(footprintToBoard(0, 1, { x: 10, y: 10, rotation: 0, side: 'bottom' })).toEqual({ x: 10, y: 11 });
  });

  it('document <-> screen round trips, also for the mirrored (bottom) view, and zooms about the cursor', () => {
    for (const view of [{ scale: 8, offsetX: 40, offsetY: 25 }, { scale: 3.5, offsetX: -10, offsetY: 60, flipped: true }]) {
      const screen = documentToScreen({ x: 12.5, y: 7.25 }, view);
      const back = screenToDocument(screen, view);
      expect(back.x).toBeCloseTo(12.5, 9);
      expect(back.y).toBeCloseTo(7.25, 9);
    }
    const view = { scale: 4, offsetX: 20, offsetY: 20 };
    const cursor = { x: 300, y: 200 };
    const before = screenToDocument(cursor, view);
    const zoomed = zoomAt(view, cursor, 1.5);
    const after = screenToDocument(cursor, zoomed);
    expect(zoomed.scale).toBe(6);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    const fitted = fitView({ minX: 0, minY: 0, maxX: 100, maxY: 50 }, 800, 600, 20);
    const topLeft = documentToScreen({ x: 0, y: 0 }, fitted);
    const bottomRight = documentToScreen({ x: 100, y: 50 }, fitted);
    expect(topLeft.x).toBeGreaterThanOrEqual(20 - 1e-9);
    expect(bottomRight.x).toBeLessThanOrEqual(780 + 1e-9);
    expect(bottomRight.y).toBeLessThanOrEqual(580 + 1e-9);
  });

  it('maps PCB coordinates into the right-handed, Y-up viewer world and back', () => {
    expect(pcbToWorld(12, 7, 1.6)).toEqual({ x: 12, y: 1.6, z: 7 });
    expect(worldToPcb({ x: 12, y: 1.6, z: 7 })).toEqual({ x: 12, y: 7 });
    // Right-handed: X x Y = Z. PCB +X -> world +X, up -> +Y, PCB +Y -> world +Z.
    const x = [1, 0, 0];
    const y = [0, 1, 0];
    const cross = [x[1]! * y[2]! - x[2]! * y[1]!, x[2]! * y[0]! - x[0]! * y[2]!, x[0]! * y[1]! - x[1]! * y[0]!];
    expect(cross).toEqual([0, 0, 1]);
  });

  it('places models with a proper rotation: bottom-side parts are flipped, never mirrored', () => {
    const top = modelPlacement({ x: 10, y: 20, rotation: 90, side: 'top' }, 1.6);
    expect(top.position).toEqual({ x: 10, y: 1.6, z: 20 });
    expect(top.rotationY).toBeCloseTo(Math.PI / 2, 12);
    expect(top.rotationZ).toBe(0);
    expect(top.scale).toBe(1000);
    const bottom = modelPlacement({ x: 10, y: 20, rotation: 0, side: 'bottom' }, 1.6);
    expect(bottom.position.y).toBe(0);
    expect(bottom.rotationZ).toBeCloseTo(Math.PI, 12);
    // A point 2 mm above the seating plane ends up above the top or below the bottom surface.
    expect(modelPointToWorld({ x: 0, y: 2, z: 0 }, { x: 10, y: 20, rotation: 0, side: 'top' }, 1.6).y).toBeCloseTo(3.6, 9);
    expect(modelPointToWorld({ x: 0, y: 2, z: 0 }, { x: 10, y: 20, rotation: 0, side: 'bottom' }, 1.6).y).toBeCloseTo(-2, 9);
    // The model transform agrees with the footprint transform for every placement.
    for (const side of ['top', 'bottom'] as const) {
      for (const rotation of [0, 90, 180, 270, 30]) {
        const placement = { x: 15, y: 9, rotation, side };
        const pad = footprintToBoard(3.81, -2.54, placement);
        const world = modelPointToWorld({ x: 3.81, y: 0, z: -2.54 }, placement, 1.6);
        expect(world.x).toBeCloseTo(pad.x, 5);
        expect(world.z).toBeCloseTo(pad.y, 5);
      }
    }
  });

  it('flips Y for fabrication output and never writes a negative zero', () => {
    const transform = { originXNm: 0, originYNm: 30_000_000 };
    expect(pcbToFabNm(5_000_000, 10_000_000, transform)).toEqual({ x: 5_000_000, y: 20_000_000 });
    const origin = pcbToFabNm(0, 30_000_000, transform);
    expect(Object.is(origin.x, 0) && Object.is(origin.y, 0)).toBe(true);
  });
});

describe('shape kernel against independent reference values (Shapely / GEOS)', () => {
  it('computes the clearance between rounded shapes', () => {
    expect(reference.shapeDistance.cases.length).toBeGreaterThanOrEqual(50);
    for (const entry of reference.shapeDistance.cases) {
      const distance = nmToMm(shapeDistance(toShape(entry.a), toShape(entry.b)));
      // Inputs are quantised to nanometres; 5 nm covers the rounding of both shapes.
      expect(Math.abs(distance - entry.expected), `${entry.kinds.join(' / ')}: ${JSON.stringify(entry.a)} vs ${JSON.stringify(entry.b)}`).toBeLessThan(5e-6);
    }
  });

  it('is symmetric', () => {
    for (const entry of reference.shapeDistance.cases.slice(0, 20)) {
      expect(shapeDistance(toShape(entry.a), toShape(entry.b))).toBeCloseTo(shapeDistance(toShape(entry.b), toShape(entry.a)), 3);
    }
  });

  it('computes the clearance between a zone island with holes and a shape', () => {
    const poly: PolyShape = { outer: reference.polygonDistance.outer.map(mmToNm), holes: reference.polygonDistance.holes.map((hole) => hole.map(mmToNm)) };
    for (const entry of reference.polygonDistance.cases) {
      const distance = nmToMm(polyShapeClosest(poly, toShape(entry.shape)).distance);
      expect(Math.abs(distance - entry.expected), `${entry.kind} ${JSON.stringify(entry.shape)}`).toBeLessThan(5e-6);
    }
  });

  it('gives the same answer through the edge index of large polygons as by brute force', () => {
    // A plate with a grid of 20 x 20 holes: 1604 edges, far above the index threshold.
    const holes: number[][] = [];
    for (let row = 0; row < 20; row += 1) {
      for (let column = 0; column < 20; column += 1) {
        const cx = mmToNm(2 + column * 2);
        const cy = mmToNm(2 + row * 2);
        const half = mmToNm(0.5);
        holes.push([cx - half, cy - half, cx + half, cy - half, cx + half, cy + half, cx - half, cy + half]);
      }
    }
    const size = mmToNm(42);
    const poly: PolyShape = { outer: [0, 0, size, 0, size, size, 0, size], holes };
    let seed = 12345;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const limit = mmToNm(0.3);
    let compared = 0;
    for (let index = 0; index < 400; index += 1) {
      const x = mmToNm(-2 + random() * 46);
      const y = mmToNm(-2 + random() * 46);
      const shape = index % 2 === 0 ? circleShape(x, y, mmToNm(0.05 + random() * 0.5)) : capsuleShape(x, y, x + mmToNm(random() * 2 - 1), y + mmToNm(random() * 2 - 1), mmToNm(0.1));
      const exact = polyShapeClosest(poly, shape).distance;
      const indexed = polyShapeClosest(poly, shape, limit).distance;
      if (exact <= limit) {
        expect(indexed, `shape ${index}`).toBeCloseTo(exact, 3);
        compared += 1;
      } else {
        expect(indexed, `shape ${index}`).toBeGreaterThan(limit);
      }
    }
    expect(compared).toBeGreaterThan(100);
  });

  it('polygonises shapes conservatively: "outside" contains the shape, "inside" is contained', () => {
    const shape = circleShape(0, 0, mmToNm(1));
    const outside = shapeToPolygon(shape, 2000, 'outside');
    const inside = shapeToPolygon(shape, 2000, 'inside');
    const radius = (flat: number[], pick: (values: number[]) => number): number => {
      const radii: number[] = [];
      for (let index = 0; index < flat.length; index += 2) {
        radii.push(Math.hypot(flat[index] as number, flat[index + 1] as number));
      }
      return pick(radii);
    };
    // Every edge midpoint of the outside polygon is at or beyond the true radius.
    const count = outside.length / 2;
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count;
      const midX = ((outside[index * 2] as number) + (outside[next * 2] as number)) / 2;
      const midY = ((outside[index * 2 + 1] as number) + (outside[next * 2 + 1] as number)) / 2;
      expect(Math.hypot(midX, midY)).toBeGreaterThanOrEqual(mmToNm(1) - 1);
    }
    expect(radius(inside, (values) => Math.max(...values))).toBeLessThanOrEqual(mmToNm(1) + 1);
    expect(polygonSignedArea(outside)).toBeGreaterThan(Math.PI * mmToNm(1) ** 2);
    expect(polygonSignedArea(inside)).toBeLessThan(Math.PI * mmToNm(1) ** 2);
  });

  it('answers point containment and segment intersection', () => {
    const square = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(pointInPolygon(square, 5, 5)).toBe(true);
    expect(pointInPolygon(square, 10, 5)).toBe(true); // boundary counts as inside
    expect(pointInPolygon(square, 11, 5)).toBe(false);
    expect(shapeContainsPoint(rectShape(0, 0, 4, 2, 0), 1.9, 0.9)).toBe(true);
    expect(shapeContainsPoint(rectShape(0, 0, 4, 2, 0), 2.1, 0)).toBe(false);
    expect(segmentIntersection(0, 0, 10, 10, 0, 10, 10, 0)).toMatchObject({ x: 5, y: 5 });
    expect(segmentIntersection(0, 0, 10, 0, 0, 1, 10, 1)).toBeNull();
  });
});

describe('polygons, clipping and the spatial index', () => {
  it('validates board outlines', () => {
    expect(outlineProblems(rectangleOutline(0, 0, 50, 40))).toEqual([]);
    expect(outlineProblems([{ x: 0, y: 0 }, { x: 10, y: 0 }]).length).toBeGreaterThan(0);
    // Self-intersecting "bow tie"
    expect(outlineProblems([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]).length).toBeGreaterThan(0);
    // Zero area
    expect(outlineProblems([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }]).length).toBeGreaterThan(0);
    expect(polygonAreaMm2(rectangleOutline(0, 0, 50, 40))).toBe(2000);
    expect(polygonAreaMm2([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }])).toBe(6);
  });

  it('performs robust integer boolean operations', () => {
    const square = (x: number, y: number, size: number): number[] => [x, y, x + size, y, x + size, y + size, x, y + size].map(mmToNm);
    const a = [ringToPath(square(0, 0, 10))];
    const b = [ringToPath(square(5, 5, 10))];
    const area = (paths: ReturnType<typeof booleanPaths>): number => paths.reduce((sum, path) => sum + pathAreaNm2(path), 0) / 1e12;
    expect(area(booleanPaths('union', a, b))).toBeCloseTo(175, 6);
    expect(area(booleanPaths('intersection', a, b))).toBeCloseTo(25, 6);
    expect(area(booleanPaths('difference', a, b))).toBeCloseTo(75, 6);
    // A hole stays a hole.
    const shapes = pathsToPolyShapes(booleanPaths('difference', a, [ringToPath(square(4, 4, 2))]));
    expect(shapes).toHaveLength(1);
    expect(shapes[0]!.holes).toHaveLength(1);
  });

  it('offsets polygons and dilates regions with holes contour by contour to the same area', () => {
    const square = (x: number, y: number, size: number): number[] => [x, y, x + size, y, x + size, y + size, x, y + size].map(mmToNm);
    const grown = offsetPaths([ringToPath(square(0, 0, 10))], mmToNm(1), 500);
    const grownArea = grown.reduce((sum, path) => sum + pathAreaNm2(path), 0) / 1e12;
    // 10 x 10 square grown by 1 mm with round corners: 100 + 4 * 10 + pi
    expect(grownArea).toBeGreaterThan(100 + 40 + Math.PI - 0.01);
    expect(grownArea).toBeLessThanOrEqual(100 + 40 + Math.PI + 1e-6);
    const plate = booleanPaths('difference', [ringToPath(square(0, 0, 30))], [ringToPath(square(5, 5, 6)), ringToPath(square(18, 16, 4))]);
    const signed = (paths: typeof plate): number => {
      const shapes = pathsToPolyShapes(paths);
      return shapes.reduce((sum, shape) => sum + polygonSignedArea(shape.outer) - shape.holes.reduce((inner, hole) => inner + Math.abs(polygonSignedArea(hole)), 0), 0) / 1e12;
    };
    const all = signed(offsetPaths(plate, mmToNm(0.5), 500));
    const perContour = signed(dilatePaths(plate, mmToNm(0.5), 500));
    expect(perContour).toBeCloseTo(all, 3);
    // Outer grows (30 -> 31 with round corners), holes shrink (6 -> 5, 4 -> 3): 961 - 4 * 0.25 * (1 - pi / 4) - 25 - 9
    expect(perContour).toBeCloseTo(961 - (1 - Math.PI / 4) - 25 - 9, 2);
  });

  it('finds items through the grid index without missing any', () => {
    const index = new GridIndex(1_000_000);
    const boxes = [];
    let seed = 7;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let item = 0; item < 300; item += 1) {
      const x = Math.round(random() * 50_000_000);
      const y = Math.round(random() * 50_000_000);
      const box = { minX: x, minY: y, maxX: x + Math.round(random() * 3_000_000), maxY: y + Math.round(random() * 3_000_000) };
      boxes.push(box);
      index.insert(item, box);
    }
    const query = { minX: 10_000_000, minY: 10_000_000, maxX: 20_000_000, maxY: 22_000_000 };
    const margin = 200_000;
    const found = new Set(index.query(query, margin));
    boxes.forEach((box, item) => {
      const overlaps = box.minX <= query.maxX + margin && box.maxX >= query.minX - margin && box.minY <= query.maxY + margin && box.maxY >= query.minY - margin;
      if (overlaps) {
        expect(found.has(item), `item ${item}`).toBe(true);
      }
    });
  });

  it('draws text with the built-in stroke font, including Turkish letters', () => {
    const layout = strokeText('ŞĞİÇÖÜ ışğçöü R1', 1.2, 'left');
    expect(layout.polylines.length).toBeGreaterThan(30);
    for (const polyline of layout.polylines) {
      expect(polyline.length).toBeGreaterThanOrEqual(4);
      expect(polyline.every((value) => Number.isFinite(value))).toBe(true);
    }
    expect(layout.width).toBeCloseTo(strokeTextWidth('ŞĞİÇÖÜ ışğçöü R1', 1.2), 9);
    for (const letter of 'ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZabcçdefgğhıijklmnoöprsştuüvyz0123456789+-') {
      expect(hasGlyph(letter), letter).toBe(true);
    }
    expect(strokeTextWidth('ABC', 1)).toBeGreaterThan(strokeTextWidth('AB', 1));
    expect(strokeTextWidth('', 1)).toBe(0);
  });
});
