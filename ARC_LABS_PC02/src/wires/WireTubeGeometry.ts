import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Sphere, Vector3 } from 'three';

/**
 * Tube mesh around a sampled wire centre line.
 *
 * The vertex and index buffers are owned by the geometry and updated in place. They are only
 * reallocated when a wire needs more segments than its buffers can hold, so moving a component
 * re-uploads a few kilobytes for the attached wires and touches nothing else.
 */
export class WireTubeGeometry {
  readonly geometry = new BufferGeometry();
  private radialSegments: number;
  private ringCapacity = 0;
  private positions = new Float32Array(0);
  private normals = new Float32Array(0);
  private indices = new Uint16Array(0);
  /** Number of in-place updates and buffer reallocations, for diagnostics and tests. */
  updateCount = 0;
  reallocationCount = 0;

  private readonly tangent = new Vector3();
  private readonly normal = new Vector3();
  private readonly binormal = new Vector3();
  private readonly previous = new Vector3();
  private readonly current = new Vector3();
  private readonly next = new Vector3();

  constructor(radialSegments: number) {
    this.radialSegments = Math.max(3, Math.floor(radialSegments));
    this.geometry.boundingSphere = new Sphere();
  }

  get triangleCount(): number {
    return this.geometry.drawRange.count / 3;
  }

  /** Changes the number of sides. Takes effect with the next update. */
  setRadialSegments(radialSegments: number): void {
    const value = Math.max(3, Math.floor(radialSegments));
    if (value !== this.radialSegments) {
      this.radialSegments = value;
      this.ringCapacity = 0;
    }
  }

  private allocate(ringCount: number): void {
    const radial = this.radialSegments;
    const capacity = Math.ceil(ringCount * 1.25);
    const vertexCount = capacity * radial + 2 * (radial + 1);
    const indexCount = (capacity - 1) * radial * 6 + 2 * radial * 3;
    this.positions = new Float32Array(vertexCount * 3);
    this.normals = new Float32Array(vertexCount * 3);
    this.indices = new Uint16Array(indexCount);
    // Frees the GPU buffers of the previous attributes; the geometry object itself stays valid.
    this.geometry.dispose();
    const position = new BufferAttribute(this.positions, 3);
    const normal = new BufferAttribute(this.normals, 3);
    const index = new BufferAttribute(this.indices, 1);
    position.setUsage(DynamicDrawUsage);
    normal.setUsage(DynamicDrawUsage);
    index.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', position);
    this.geometry.setAttribute('normal', normal);
    this.geometry.setIndex(index);
    this.ringCapacity = capacity;
    this.reallocationCount += 1;
  }

  /**
   * Rebuilds the tube.
   * @param points XYZ triplets of the centre line.
   * @param pointCount Number of valid points (at least 2).
   * @param radius Tube radius in millimetres.
   */
  update(points: Float32Array, pointCount: number, radius: number): void {
    const rings = Math.max(2, pointCount);
    const radial = this.radialSegments;
    if (rings > this.ringCapacity) {
      this.allocate(rings);
    }
    const positions = this.positions;
    const normals = this.normals;
    const indices = this.indices;
    const tangent = this.tangent;
    const normal = this.normal;
    const binormal = this.binormal;

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (let ring = 0; ring < rings; ring += 1) {
      const source = Math.min(ring, pointCount - 1);
      this.current.fromArray(points, source * 3);
      this.previous.fromArray(points, Math.max(source - 1, 0) * 3);
      this.next.fromArray(points, Math.min(source + 1, pointCount - 1) * 3);
      tangent.subVectors(this.next, this.previous);
      if (tangent.lengthSq() < 1e-12) {
        tangent.set(0, 1, 0);
      } else {
        tangent.normalize();
      }

      if (ring === 0) {
        // Any vector perpendicular to the first tangent.
        const ax = Math.abs(tangent.x);
        const ay = Math.abs(tangent.y);
        const az = Math.abs(tangent.z);
        if (ax <= ay && ax <= az) {
          normal.set(1, 0, 0);
        } else if (ay <= az) {
          normal.set(0, 1, 0);
        } else {
          normal.set(0, 0, 1);
        }
      }
      // Parallel transport: remove the component along the new tangent.
      normal.addScaledVector(tangent, -normal.dot(tangent));
      if (normal.lengthSq() < 1e-10) {
        normal.set(tangent.y, tangent.z, tangent.x).addScaledVector(tangent, -(tangent.y * tangent.x + tangent.z * tangent.y + tangent.x * tangent.z));
      }
      normal.normalize();
      binormal.crossVectors(tangent, normal);

      const cx = this.current.x;
      const cy = this.current.y;
      const cz = this.current.z;
      minX = Math.min(minX, cx);
      minY = Math.min(minY, cy);
      minZ = Math.min(minZ, cz);
      maxX = Math.max(maxX, cx);
      maxY = Math.max(maxY, cy);
      maxZ = Math.max(maxZ, cz);

      for (let side = 0; side < radial; side += 1) {
        const angle = (side / radial) * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const nx = cos * normal.x + sin * binormal.x;
        const ny = cos * normal.y + sin * binormal.y;
        const nz = cos * normal.z + sin * binormal.z;
        const offset = (ring * radial + side) * 3;
        positions[offset] = cx + nx * radius;
        positions[offset + 1] = cy + ny * radius;
        positions[offset + 2] = cz + nz * radius;
        normals[offset] = nx;
        normals[offset + 1] = ny;
        normals[offset + 2] = nz;
      }

      // End caps reuse the ring positions with axial normals.
      if (ring === 0 || ring === rings - 1) {
        const isStart = ring === 0;
        const capBase = rings * radial + (isStart ? 0 : radial + 1);
        const sign = isStart ? -1 : 1;
        for (let side = 0; side < radial; side += 1) {
          const from = (ring * radial + side) * 3;
          const to = (capBase + side) * 3;
          positions[to] = positions[from] as number;
          positions[to + 1] = positions[from + 1] as number;
          positions[to + 2] = positions[from + 2] as number;
          normals[to] = tangent.x * sign;
          normals[to + 1] = tangent.y * sign;
          normals[to + 2] = tangent.z * sign;
        }
        const centre = (capBase + radial) * 3;
        positions[centre] = cx;
        positions[centre + 1] = cy;
        positions[centre + 2] = cz;
        normals[centre] = tangent.x * sign;
        normals[centre + 1] = tangent.y * sign;
        normals[centre + 2] = tangent.z * sign;
      }
    }

    let cursor = 0;
    for (let ring = 0; ring < rings - 1; ring += 1) {
      for (let side = 0; side < radial; side += 1) {
        const a = ring * radial + side;
        const b = ring * radial + ((side + 1) % radial);
        const c = (ring + 1) * radial + side;
        const d = (ring + 1) * radial + ((side + 1) % radial);
        indices[cursor] = a;
        indices[cursor + 1] = b;
        indices[cursor + 2] = c;
        indices[cursor + 3] = b;
        indices[cursor + 4] = d;
        indices[cursor + 5] = c;
        cursor += 6;
      }
    }
    const startCap = rings * radial;
    const endCap = startCap + radial + 1;
    for (let side = 0; side < radial; side += 1) {
      const nextSide = (side + 1) % radial;
      indices[cursor] = startCap + radial;
      indices[cursor + 1] = startCap + nextSide;
      indices[cursor + 2] = startCap + side;
      indices[cursor + 3] = endCap + radial;
      indices[cursor + 4] = endCap + side;
      indices[cursor + 5] = endCap + nextSide;
      cursor += 6;
    }

    const geometry = this.geometry;
    geometry.setDrawRange(0, cursor);
    (geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('normal') as BufferAttribute).needsUpdate = true;
    (geometry.getIndex() as BufferAttribute).needsUpdate = true;

    const sphere = geometry.boundingSphere as Sphere;
    sphere.center.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    sphere.radius = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2 + radius;
    geometry.boundingBox = null;
    this.updateCount += 1;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
