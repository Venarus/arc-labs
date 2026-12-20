import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute } from 'three';
import { libraryMaterialKey } from './materialRefinement';

/**
 * How the curved surfaces of library models are shaded.
 *
 * A model file stores a normal for every vertex of a face. Where a round surface was built
 * from two pieces - the dome of an LED on its cylinder, the two halves of a toroid, the start
 * and the end of a turned band - the pieces meet with slightly different normals and the light
 * breaks along that line: a seam the real part does not have. Some round surfaces came out
 * with one normal per face altogether: a collar drawn as a ring of sixteen flat faces, a
 * rounded corner as four flat steps.
 *
 * This module joins the normals across such seams. Nothing but the direction of normals
 * changes: no vertex moves, none is added or removed, so bounds, picking and pin positions
 * stay exactly what the file says.
 *
 * A seam is joined when the faces on both sides meet at up to `SHADING_SEAM_MAX_ANGLE_DEG`
 * and both belong to a round surface:
 * - a face that is smoothly shaded already does;
 * - a flat face does when it sits in a strip, that is when at least two different flat faces
 *   meet it at a shallow angle (its neighbours to the left and to the right on a cylinder).
 *   A flat face with a single shallow neighbour is a deliberate crease - the parting line of
 *   a moulded IC body, a draft angle - and stays crisp.
 *
 * Where faces of very different size meet (the side of a rounded box and the first step of
 * its corner) the large face decides the normal, so flat sides stay flat.
 *
 * Purely a matter of drawing. Geometry, pins and everything electrical are not involved.
 */

/** Largest angle between two faces, in degrees, across which the shading is joined. */
export const SHADING_SEAM_MAX_ANGLE_DEG = 32;

/** Faces closer than this, in degrees, lie in one plane. */
const COPLANAR_ANGLE_DEG = 1;
/** Normals closer than about 1.8 degrees count as the same normal. */
const SAME_NORMAL_COS = 0.9995;
/** Positions closer than this fraction of the size of the mesh are one point. */
const POSITION_GRID = 1e-5;
/** Larger meshes are left alone: joining seams is a cost paid once while a model loads. */
const MAX_TRIANGLES = 250_000;

type VertexAttribute = BufferAttribute | InterleavedBufferAttribute;

export interface ShadingSeamOptions {
  /** Largest angle between two faces, in degrees, across which the shading is joined. */
  maxAngleDeg?: number;
}

/** Disjoint sets over the numbers 0..size-1. */
class DisjointSets {
  private readonly parent: Int32Array;

  constructor(size: number) {
    this.parent = new Int32Array(size);
    for (let item = 0; item < size; item += 1) {
      this.parent[item] = item;
    }
  }

  find(item: number): number {
    let root = item;
    while (this.parent[root] !== root) {
      root = this.parent[root] as number;
    }
    let current = item;
    while (current !== root) {
      const next = this.parent[current] as number;
      this.parent[current] = root;
      current = next;
    }
    return root;
  }

  union(first: number, second: number): void {
    const rootFirst = this.find(first);
    const rootSecond = this.find(second);
    if (rootFirst !== rootSecond) {
      this.parent[rootFirst] = rootSecond;
    }
  }
}

/**
 * Joins the normals of a geometry across the seams of its round surfaces (see above) and
 * returns the number of vertices whose normal changed. Works in place on the `normal`
 * attribute; a geometry without normals, or one that needs nothing, is left untouched.
 */
export function weldShadingSeams(geometry: BufferGeometry, options: ShadingSeamOptions = {}): number {
  const position = geometry.getAttribute('position') as VertexAttribute | undefined;
  const normal = geometry.getAttribute('normal') as VertexAttribute | undefined;
  if (!position || !normal || position.count !== normal.count) {
    return 0;
  }
  const index = geometry.getIndex();
  const vertexCount = position.count;
  const triangleCount = Math.floor((index ? index.count : vertexCount) / 3);
  if (triangleCount === 0 || triangleCount > MAX_TRIANGLES) {
    return 0;
  }
  const maxAngle = Math.min(Math.max(options.maxAngleDeg ?? SHADING_SEAM_MAX_ANGLE_DEG, 0), 89);
  const seamCos = Math.cos((maxAngle * Math.PI) / 180);
  const coplanarCos = Math.cos((COPLANAR_ANGLE_DEG * Math.PI) / 180);

  // Positions and unit normals of every vertex.
  const positions = new Float64Array(vertexCount * 3);
  const normals = new Float64Array(vertexCount * 3);
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const x = position.getX(vertex);
    const y = position.getY(vertex);
    const z = position.getZ(vertex);
    positions[vertex * 3] = x;
    positions[vertex * 3 + 1] = y;
    positions[vertex * 3 + 2] = z;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    maxZ = Math.max(maxZ, z);
    const nx = normal.getX(vertex);
    const ny = normal.getY(vertex);
    const nz = normal.getZ(vertex);
    const length = Math.hypot(nx, ny, nz);
    if (length > 1e-12) {
      normals[vertex * 3] = nx / length;
      normals[vertex * 3 + 1] = ny / length;
      normals[vertex * 3 + 2] = nz / length;
    }
  }
  const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  if (!(extent > 0) || !Number.isFinite(extent)) {
    return 0;
  }

  // Vertices at the same place share a point: the copies a file keeps for different normals.
  const cell = extent * POSITION_GRID;
  const pointOfVertex = new Int32Array(vertexCount);
  const points = new Map<string, number>();
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const key = `${Math.round((positions[vertex * 3] as number) / cell)},${Math.round((positions[vertex * 3 + 1] as number) / cell)},${Math.round((positions[vertex * 3 + 2] as number) / cell)}`;
    let point = points.get(key);
    if (point === undefined) {
      point = points.size;
      points.set(key, point);
    }
    pointOfVertex[vertex] = point;
  }
  const pointCount = points.size;

  // Triangles: corners, unit normal, area, the angle at every corner, and whether the
  // triangle is flat shaded (all three vertex normals are its own normal).
  const corners = new Uint32Array(triangleCount * 3);
  const faceNormals = new Float64Array(triangleCount * 3);
  const faceAreas = new Float64Array(triangleCount);
  const cornerAngles = new Float64Array(triangleCount * 3);
  const usable = new Uint8Array(triangleCount);
  const flat = new Uint8Array(triangleCount);
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const a = index ? index.getX(triangle * 3) : triangle * 3;
    const b = index ? index.getX(triangle * 3 + 1) : triangle * 3 + 1;
    const c = index ? index.getX(triangle * 3 + 2) : triangle * 3 + 2;
    corners[triangle * 3] = a;
    corners[triangle * 3 + 1] = b;
    corners[triangle * 3 + 2] = c;
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) {
      continue;
    }
    const abx = (positions[b * 3] as number) - (positions[a * 3] as number);
    const aby = (positions[b * 3 + 1] as number) - (positions[a * 3 + 1] as number);
    const abz = (positions[b * 3 + 2] as number) - (positions[a * 3 + 2] as number);
    const acx = (positions[c * 3] as number) - (positions[a * 3] as number);
    const acy = (positions[c * 3 + 1] as number) - (positions[a * 3 + 1] as number);
    const acz = (positions[c * 3 + 2] as number) - (positions[a * 3 + 2] as number);
    const bcx = acx - abx;
    const bcy = acy - aby;
    const bcz = acz - abz;
    const crossX = aby * acz - abz * acy;
    const crossY = abz * acx - abx * acz;
    const crossZ = abx * acy - aby * acx;
    const doubleArea = Math.hypot(crossX, crossY, crossZ);
    const lengthAb = Math.hypot(abx, aby, abz);
    const lengthAc = Math.hypot(acx, acy, acz);
    const lengthBc = Math.hypot(bcx, bcy, bcz);
    // A sliver thinner than the point grid has no direction worth trusting.
    if (!(doubleArea > cell * cell * 1e-6) || lengthAb === 0 || lengthAc === 0 || lengthBc === 0) {
      continue;
    }
    usable[triangle] = 1;
    const fx = crossX / doubleArea;
    const fy = crossY / doubleArea;
    const fz = crossZ / doubleArea;
    faceNormals[triangle * 3] = fx;
    faceNormals[triangle * 3 + 1] = fy;
    faceNormals[triangle * 3 + 2] = fz;
    faceAreas[triangle] = doubleArea / 2;
    const angleA = Math.acos(clampUnit((abx * acx + aby * acy + abz * acz) / (lengthAb * lengthAc)));
    const angleB = Math.acos(clampUnit(-(abx * bcx + aby * bcy + abz * bcz) / (lengthAb * lengthBc)));
    cornerAngles[triangle * 3] = angleA;
    cornerAngles[triangle * 3 + 1] = angleB;
    cornerAngles[triangle * 3 + 2] = Math.max(0, Math.PI - angleA - angleB);
    let flatShaded = 1;
    for (let corner = 0; corner < 3; corner += 1) {
      const vertex = corners[triangle * 3 + corner] as number;
      const dot =
        (normals[vertex * 3] as number) * fx + (normals[vertex * 3 + 1] as number) * fy + (normals[vertex * 3 + 2] as number) * fz;
      if (dot <= SAME_NORMAL_COS) {
        flatShaded = 0;
        break;
      }
    }
    flat[triangle] = flatShaded;
  }

  const sameNormal = (first: number, second: number): boolean =>
    (normals[first * 3] as number) * (normals[second * 3] as number) +
      (normals[first * 3 + 1] as number) * (normals[second * 3 + 1] as number) +
      (normals[first * 3 + 2] as number) * (normals[second * 3 + 2] as number) >
    SAME_NORMAL_COS;

  // Pair the triangles along their shared edges. An edge is found from both sides in opposite
  // directions; `open` holds the half that still waits for its partner. Triangles in one
  // plane with flat shading form a facet; shallow edges where the light breaks are seams.
  // Copies of a vertex over which the light already runs smoothly belong together from the
  // start (a file may keep a copy for every triangle).
  const open = new Map<number, number>();
  const facets = new DisjointSets(triangleCount);
  const groups = new DisjointSets(vertexCount);
  const seams: number[] = [];
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    if (usable[triangle] === 0) {
      continue;
    }
    for (let corner = 0; corner < 3; corner += 1) {
      const from = pointOfVertex[corners[triangle * 3 + corner] as number] as number;
      const to = pointOfVertex[corners[triangle * 3 + ((corner + 1) % 3)] as number] as number;
      if (from === to) {
        continue;
      }
      const half = triangle * 3 + corner;
      const partner = open.get(to * pointCount + from);
      if (partner === undefined) {
        open.set(from * pointCount + to, half);
        continue;
      }
      open.delete(to * pointCount + from);
      const other = Math.floor(partner / 3);
      const cos =
        (faceNormals[triangle * 3] as number) * (faceNormals[other * 3] as number) +
        (faceNormals[triangle * 3 + 1] as number) * (faceNormals[other * 3 + 1] as number) +
        (faceNormals[triangle * 3 + 2] as number) * (faceNormals[other * 3 + 2] as number);
      // The edge runs start -> end here and the other way round on the partner.
      const start = corners[half] as number;
      const end = corners[triangle * 3 + ((corner + 1) % 3)] as number;
      const partnerStart = corners[partner] as number;
      const partnerEnd = corners[other * 3 + (((partner % 3) + 1) % 3)] as number;
      const continuous = sameNormal(start, partnerEnd) && sameNormal(end, partnerStart);
      if (continuous) {
        groups.union(start, partnerEnd);
        groups.union(end, partnerStart);
      }
      if (cos >= coplanarCos) {
        if (flat[triangle] === 1 && flat[other] === 1) {
          facets.union(triangle, other);
        }
        continue;
      }
      if (cos < seamCos || continuous) {
        continue;
      }
      seams.push(half, partner);
    }
  }
  if (seams.length === 0) {
    return 0;
  }

  // A flat facet is part of a round surface when two or more different facets meet it at a seam.
  const shallowNeighbours = new Map<number, Set<number>>();
  const noteNeighbour = (facet: number, neighbour: number): void => {
    const known = shallowNeighbours.get(facet);
    if (known) {
      known.add(neighbour);
    } else {
      shallowNeighbours.set(facet, new Set([neighbour]));
    }
  };
  for (let seam = 0; seam < seams.length; seam += 2) {
    const triangle = Math.floor((seams[seam] as number) / 3);
    const other = Math.floor((seams[seam + 1] as number) / 3);
    if (flat[triangle] === 1 && flat[other] === 1) {
      const facet = facets.find(triangle);
      const otherFacet = facets.find(other);
      if (facet !== otherFacet) {
        noteNeighbour(facet, otherFacet);
        noteNeighbour(otherFacet, facet);
      }
    }
  }
  const isRound = (triangle: number): boolean =>
    flat[triangle] === 0 || (shallowNeighbours.get(facets.find(triangle))?.size ?? 0) >= 2;

  // Join the copies of a vertex across every seam between two round surfaces.
  const joinedVertices: number[] = [];
  for (let seam = 0; seam < seams.length; seam += 2) {
    const half = seams[seam] as number;
    const partner = seams[seam + 1] as number;
    const triangle = Math.floor(half / 3);
    const other = Math.floor(partner / 3);
    if (!isRound(triangle) || !isRound(other)) {
      continue;
    }
    const start = corners[half] as number;
    const end = corners[triangle * 3 + (((half % 3) + 1) % 3)] as number;
    const partnerStart = corners[partner] as number;
    const partnerEnd = corners[other * 3 + (((partner % 3) + 1) % 3)] as number;
    groups.union(start, partnerEnd);
    groups.union(end, partnerStart);
    joinedVertices.push(start, end);
  }
  if (joinedVertices.length === 0) {
    return 0;
  }
  // Only the points on a joined seam get a new normal; everything else keeps its own.
  const onSeam = new Uint8Array(vertexCount);
  for (const vertex of joinedVertices) {
    onSeam[groups.find(vertex)] = 1;
  }

  // Every copy speaks for the surface around it: the angle it spans there, times the area of
  // its facet (flat shading) or of its triangle (smooth shading). Large faces decide.
  const facetAreas = new Float64Array(triangleCount);
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    if (usable[triangle] === 1 && flat[triangle] === 1) {
      const facet = facets.find(triangle);
      facetAreas[facet] = (facetAreas[facet] as number) + (faceAreas[triangle] as number);
    }
  }
  const weights = new Float64Array(vertexCount);
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    if (usable[triangle] === 0) {
      continue;
    }
    const area = flat[triangle] === 1 ? (facetAreas[facets.find(triangle)] as number) : (faceAreas[triangle] as number);
    for (let corner = 0; corner < 3; corner += 1) {
      const vertex = corners[triangle * 3 + corner] as number;
      weights[vertex] = (weights[vertex] as number) + (cornerAngles[triangle * 3 + corner] as number) * area;
    }
  }

  const sums = new Float64Array(vertexCount * 3);
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const group = groups.find(vertex);
    if (onSeam[group] === 0) {
      continue;
    }
    const weight = weights[vertex] as number;
    sums[group * 3] = (sums[group * 3] as number) + weight * (normals[vertex * 3] as number);
    sums[group * 3 + 1] = (sums[group * 3 + 1] as number) + weight * (normals[vertex * 3 + 1] as number);
    sums[group * 3 + 2] = (sums[group * 3 + 2] as number) + weight * (normals[vertex * 3 + 2] as number);
  }
  let changed = 0;
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const group = groups.find(vertex);
    if (onSeam[group] === 0) {
      continue;
    }
    const x = sums[group * 3] as number;
    const y = sums[group * 3 + 1] as number;
    const z = sums[group * 3 + 2] as number;
    const length = Math.hypot(x, y, z);
    if (!(length > 1e-12)) {
      continue;
    }
    const nx = x / length;
    const ny = y / length;
    const nz = z / length;
    const dot = nx * (normals[vertex * 3] as number) + ny * (normals[vertex * 3 + 1] as number) + nz * (normals[vertex * 3 + 2] as number);
    if (dot > 1 - 1e-9) {
      continue;
    }
    normal.setXYZ(vertex, nx, ny, nz);
    changed += 1;
  }
  if (changed > 0) {
    normal.needsUpdate = true;
  }
  return changed;
}

function clampUnit(value: number): number {
  return value < -1 ? -1 : value > 1 ? 1 : value;
}

/**
 * The facets of these materials are the part itself and are drawn as the file has them: the
 * dome of a motion sensor is a lens made of flat facets.
 */
const FACETED_ON_PURPOSE = /(^|_)lens_fresnel/;

/**
 * Prepares the geometry of a part of a library model for drawing, given the name of its
 * material: joins the shading across the seams of round surfaces. Returns the number of
 * vertices whose normal changed.
 */
export function refineLibraryGeometry(geometry: BufferGeometry, materialName: string): number {
  if (FACETED_ON_PURPOSE.test(libraryMaterialKey(materialName))) {
    return 0;
  }
  return weldShadingSeams(geometry);
}
