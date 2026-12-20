import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SHADING_SEAM_MAX_ANGLE_DEG, refineLibraryGeometry, weldShadingSeams } from '../../src/assets/shadingRefinement';

/** Collects vertices and triangles the way a model file stores them. */
class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];

  vertex(position: Vector3, normal: Vector3): number {
    const unit = normal.clone().normalize();
    this.positions.push(position.x, position.y, position.z);
    this.normals.push(unit.x, unit.y, unit.z);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /** A quad a-b-c-d (counter-clockwise from outside) of four existing vertices. */
  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  /** A flat shaded quad with vertices of its own; returns them in the order a, b, c, d. */
  flatQuad(a: Vector3, b: Vector3, c: Vector3, d: Vector3): [number, number, number, number] {
    const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize();
    const ids: [number, number, number, number] = [this.vertex(a, normal), this.vertex(b, normal), this.vertex(c, normal), this.vertex(d, normal)];
    this.quad(...ids);
    return ids;
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.setIndex(this.indices);
    return geometry;
  }
}

const TAU = Math.PI * 2;
const radial = (angle: number): Vector3 => new Vector3(Math.cos(angle), 0, Math.sin(angle));
const degreesBetween = (a: Vector3, b: Vector3): number => (a.angleTo(b) * 180) / Math.PI;

function normalOf(geometry: BufferGeometry, vertex: number): Vector3 {
  return new Vector3().fromBufferAttribute(geometry.getAttribute('normal') as BufferAttribute, vertex);
}

function positionOf(geometry: BufferGeometry, vertex: number): Vector3 {
  return new Vector3().fromBufferAttribute(geometry.getAttribute('position') as BufferAttribute, vertex);
}

function snapshot(geometry: BufferGeometry): { positions: number[]; normals: number[]; indices: number[] } {
  return {
    positions: Array.from((geometry.getAttribute('position') as BufferAttribute).array),
    normals: Array.from((geometry.getAttribute('normal') as BufferAttribute).array),
    indices: Array.from((geometry.getIndex() as BufferAttribute).array),
  };
}

/**
 * A prism over a closed outline in the x-z plane, every side a flat shaded face of its own,
 * with flat caps. Returns the vertex ids of every side as [bottom0, top0, top1, bottom1].
 */
function flatPrism(outline: Vector3[], height: number): { geometry: BufferGeometry; sides: [number, number, number, number][]; caps: number[] } {
  const builder = new MeshBuilder();
  const sides: [number, number, number, number][] = [];
  const up = new Vector3(0, height, 0);
  for (let side = 0; side < outline.length; side += 1) {
    const from = outline[side] as Vector3;
    const to = outline[(side + 1) % outline.length] as Vector3;
    sides.push(builder.flatQuad(from, from.clone().add(up), to.clone().add(up), to));
  }
  const caps: number[] = [];
  const top = outline.map((point) => builder.vertex(point.clone().add(up), new Vector3(0, 1, 0)));
  const bottom = outline.map((point) => builder.vertex(point, new Vector3(0, -1, 0)));
  for (let corner = 1; corner + 1 < outline.length; corner += 1) {
    builder.triangle(top[0] as number, top[corner + 1] as number, top[corner] as number);
    builder.triangle(bottom[0] as number, bottom[corner] as number, bottom[corner + 1] as number);
  }
  caps.push(...top, ...bottom);
  return { geometry: builder.build(), sides, caps };
}

function polygon(sides: number, radius = 1): Vector3[] {
  return Array.from({ length: sides }, (_, side) => radial((side / sides) * TAU).multiplyScalar(radius));
}

/** A box outline with rounded corners, three flat steps for every quarter turn. */
function roundedOutline(width: number, depth: number, radius: number): Vector3[] {
  const centres: [number, number][] = [
    [width / 2 - radius, depth / 2 - radius],
    [-(width / 2 - radius), depth / 2 - radius],
    [-(width / 2 - radius), -(depth / 2 - radius)],
    [width / 2 - radius, -(depth / 2 - radius)],
  ];
  const outline: Vector3[] = [];
  centres.forEach(([x, z], corner) => {
    for (let step = 0; step <= 3; step += 1) {
      const angle = ((corner * 90 + step * 30) * Math.PI) / 180;
      outline.push(new Vector3(x + radius * Math.cos(angle), 0, z + radius * Math.sin(angle)));
    }
  });
  return outline;
}

/**
 * A smoothly shaded band between two rings (a piece of a turned surface) with vertices of its
 * own. Returns the vertex ids of the lower and the upper ring.
 */
function smoothBand(builder: MeshBuilder, segments: number, lower: { y: number; radius: number }, upper: { y: number; radius: number }): { lower: number[]; upper: number[] } {
  // The normal of a turned surface leans by the slope of its profile.
  const lean = Math.atan2(lower.radius - upper.radius, upper.y - lower.y);
  const normalAt = (angle: number): Vector3 => radial(angle).multiplyScalar(Math.cos(lean)).add(new Vector3(0, Math.sin(lean), 0));
  const ring = (level: { y: number; radius: number }): number[] =>
    Array.from({ length: segments }, (_, segment) => {
      const angle = (segment / segments) * TAU;
      return builder.vertex(radial(angle).multiplyScalar(level.radius).setY(level.y), normalAt(angle));
    });
  const lowerRing = ring(lower);
  const upperRing = ring(upper);
  for (let segment = 0; segment < segments; segment += 1) {
    const next = (segment + 1) % segments;
    builder.quad(lowerRing[segment] as number, upperRing[segment] as number, upperRing[next] as number, lowerRing[next] as number);
  }
  return { lower: lowerRing, upper: upperRing };
}

describe('shading of round surfaces of library models', () => {
  it('joins two smoothly shaded pieces of one round surface', () => {
    // The dome of an LED starts on top of its cylinder with a slightly different slope.
    const segments = 16;
    const builder = new MeshBuilder();
    const cylinder = smoothBand(builder, segments, { y: 0, radius: 1 }, { y: 1, radius: 1 });
    const dome = smoothBand(builder, segments, { y: 1, radius: 1 }, { y: 1.5, radius: 0.9 });
    const geometry = builder.build();
    const before = snapshot(geometry);
    const domeNormal = normalOf(geometry, dome.lower[0] as number);
    expect(degreesBetween(normalOf(geometry, cylinder.upper[0] as number), domeNormal)).toBeGreaterThan(10);

    const changed = weldShadingSeams(geometry);

    expect(changed).toBe(segments * 2);
    for (let segment = 0; segment < segments; segment += 1) {
      const below = normalOf(geometry, cylinder.upper[segment] as number);
      const above = normalOf(geometry, dome.lower[segment] as number);
      expect(degreesBetween(below, above)).toBeLessThan(1e-3);
      expect(below.length()).toBeCloseTo(1, 5);
      // Between the two it replaced, nearer to the piece with the larger faces.
      const angle = (segment / segments) * TAU;
      expect(degreesBetween(below, radial(angle))).toBeGreaterThan(0.5);
      expect(degreesBetween(below, radial(angle))).toBeLessThan(degreesBetween(below, turnedAround(domeNormal, angle)));
    }
    // The rings that are not on the seam keep their normals.
    const after = snapshot(geometry);
    for (const vertex of [...cylinder.lower, ...dome.upper]) {
      expect(after.normals.slice(vertex * 3, vertex * 3 + 3)).toEqual(before.normals.slice(vertex * 3, vertex * 3 + 3));
    }
    expect(after.positions).toEqual(before.positions);
    expect(after.indices).toEqual(before.indices);
  });

  it('turns a ring of flat faces into a round collar', () => {
    const sidesCount = 16;
    const { geometry, sides, caps } = flatPrism(polygon(sidesCount), 0.4);
    const before = snapshot(geometry);

    const changed = weldShadingSeams(geometry);

    expect(changed).toBe(sidesCount * 4);
    for (const side of sides) {
      for (const vertex of side) {
        const position = positionOf(geometry, vertex);
        const outward = new Vector3(position.x, 0, position.z).normalize();
        expect(degreesBetween(normalOf(geometry, vertex), outward)).toBeLessThan(0.01);
      }
    }
    // The caps meet the sides at a right angle: a real edge.
    const after = snapshot(geometry);
    for (const vertex of caps) {
      expect(after.normals.slice(vertex * 3, vertex * 3 + 3)).toEqual(before.normals.slice(vertex * 3, vertex * 3 + 3));
    }
    expect(after.positions).toEqual(before.positions);
  });

  it('keeps deliberate creases crisp', () => {
    // A moulded IC body: every side leans in above and below the parting line. Each side face
    // has one shallow neighbour, the other half of its side.
    const builder = new MeshBuilder();
    const ringAt = (y: number, halfWidth: number, halfDepth: number): Vector3[] => [
      new Vector3(halfWidth, y, -halfDepth),
      new Vector3(halfWidth, y, halfDepth),
      new Vector3(-halfWidth, y, halfDepth),
      new Vector3(-halfWidth, y, -halfDepth),
    ];
    const bottom = ringAt(-1, 1, 2);
    const middle = ringAt(0, 1.1, 2.1);
    const top = ringAt(1, 1, 2);
    for (let side = 0; side < 4; side += 1) {
      const next = (side + 1) % 4;
      builder.flatQuad(bottom[side] as Vector3, middle[side] as Vector3, middle[next] as Vector3, bottom[next] as Vector3);
      builder.flatQuad(middle[side] as Vector3, top[side] as Vector3, top[next] as Vector3, middle[next] as Vector3);
    }
    const body = builder.build();
    const before = snapshot(body);
    expect(weldShadingSeams(body)).toBe(0);
    expect(snapshot(body)).toEqual(before);

    // Six or eight sides are corners, not a round surface.
    expect(weldShadingSeams(flatPrism(polygon(6), 1).geometry)).toBe(0);
    expect(weldShadingSeams(flatPrism(polygon(8), 1).geometry)).toBe(0);
    expect(SHADING_SEAM_MAX_ANGLE_DEG).toBeLessThan(45);
    // The limit is a parameter for callers that know better.
    expect(weldShadingSeams(flatPrism(polygon(8), 1).geometry, { maxAngleDeg: 50 })).toBe(8 * 4);
  });

  it('lets the large face decide where a rounded corner begins', () => {
    const outline = roundedOutline(20, 12, 1);
    const { geometry, sides } = flatPrism(outline, 2);

    expect(weldShadingSeams(geometry)).toBeGreaterThan(0);

    // Outline points 3 -> 4 are the long side that faces +z, 7 -> 8 the short side facing -x.
    const flatSides: [number, Vector3][] = [
      [3, new Vector3(0, 0, 1)],
      [7, new Vector3(-1, 0, 0)],
      [11, new Vector3(0, 0, -1)],
      [15, new Vector3(1, 0, 0)],
    ];
    for (const [side, outward] of flatSides) {
      for (const vertex of sides[side] as number[]) {
        expect(degreesBetween(normalOf(geometry, vertex), outward)).toBeLessThan(1.5);
      }
    }
    // The steps of a corner turn evenly: the middle one looks along the diagonal on average.
    const middleStep = sides[1] as [number, number, number, number];
    const mean = new Vector3();
    for (const vertex of middleStep) {
      mean.add(normalOf(geometry, vertex));
    }
    expect(degreesBetween(mean, new Vector3(1, 0, 1))).toBeLessThan(0.5);
    // ...and its two edges no longer share one normal.
    expect(degreesBetween(normalOf(geometry, middleStep[0]), normalOf(geometry, middleStep[3]))).toBeGreaterThan(20);
  });

  it('joins a flat collar to the smooth surface it continues', () => {
    // A smooth cylinder with a chamfer that the file shades face by face.
    const segments = 16;
    const builder = new MeshBuilder();
    const cylinder = smoothBand(builder, segments, { y: 0, radius: 1 }, { y: 1, radius: 1 });
    const collar: [number, number, number, number][] = [];
    for (let segment = 0; segment < segments; segment += 1) {
      const from = (segment / segments) * TAU;
      const to = ((segment + 1) / segments) * TAU;
      collar.push(
        builder.flatQuad(
          radial(from).setY(1),
          radial(from).multiplyScalar(0.9).setY(1.275),
          radial(to).multiplyScalar(0.9).setY(1.275),
          radial(to).setY(1),
        ),
      );
    }
    const geometry = builder.build();

    expect(weldShadingSeams(geometry)).toBeGreaterThan(0);

    for (let segment = 0; segment < segments; segment += 1) {
      const next = (segment + 1) % segments;
      // On the seam the cylinder and the two collar faces that meet there agree...
      const onCylinder = normalOf(geometry, cylinder.upper[next] as number);
      expect(degreesBetween(onCylinder, normalOf(geometry, (collar[segment] as number[])[3] as number))).toBeLessThan(1e-3);
      expect(degreesBetween(onCylinder, normalOf(geometry, (collar[next] as number[])[0] as number))).toBeLessThan(1e-3);
      // ...and so do neighbouring collar faces along their upper edge.
      expect(
        degreesBetween(normalOf(geometry, (collar[segment] as number[])[2] as number), normalOf(geometry, (collar[next] as number[])[1] as number)),
      ).toBeLessThan(1e-3);
    }
  });

  it('settles in one pass and reads geometry without an index', () => {
    const collar = flatPrism(polygon(16), 0.4).geometry;
    expect(weldShadingSeams(collar)).toBeGreaterThan(0);
    expect(weldShadingSeams(collar)).toBe(0);

    const rounded = flatPrism(roundedOutline(20, 12, 1), 2).geometry;
    expect(weldShadingSeams(rounded)).toBeGreaterThan(0);
    expect(weldShadingSeams(rounded)).toBe(0);

    const unindexed = flatPrism(polygon(16), 0.4).geometry.toNonIndexed();
    expect(weldShadingSeams(unindexed)).toBe(16 * 6);
    expect(weldShadingSeams(unindexed)).toBe(0);
  });

  it('leaves alone what it cannot or should not improve', () => {
    // No normals, no triangles.
    const bare = new BufferGeometry();
    bare.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    expect(weldShadingSeams(bare)).toBe(0);
    expect(weldShadingSeams(new BufferGeometry())).toBe(0);

    // The dome of a motion sensor is a lens made of facets, whatever library it comes from.
    for (const name of ['NL_lens_fresnel_white', 'lens_fresnel']) {
      const lens = flatPrism(polygon(16), 0.4).geometry;
      const before = snapshot(lens);
      expect(refineLibraryGeometry(lens, name), name).toBe(0);
      expect(snapshot(lens), name).toEqual(before);
    }
    expect(refineLibraryGeometry(flatPrism(polygon(16), 0.4).geometry, 'NL_plastic_white')).toBe(16 * 4);
    expect(refineLibraryGeometry(flatPrism(polygon(16), 0.4).geometry, '')).toBe(16 * 4);
  });
});

/** A direction given at angle 0, turned around the axis to the place at `angle`. */
function turnedAround(atZero: Vector3, angle: number): Vector3 {
  return atZero.clone().applyAxisAngle(new Vector3(0, 1, 0), -angle);
}
