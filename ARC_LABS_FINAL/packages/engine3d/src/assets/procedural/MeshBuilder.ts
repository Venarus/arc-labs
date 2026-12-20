import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  Matrix4,
  PlaneGeometry,
  SphereGeometry,
} from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Small helper for building the temporary engineering test assets from primitives.
 *
 * All primitives of one material are merged into a single vertex-coloured geometry, so every
 * test asset consists of only a few draw calls. Lengths are millimetres; the exporter
 * converts to metres when the GLB file is written.
 */

export type Axis = 'x' | 'y' | 'z';
export type TextRotation = 0 | 90 | 180 | 270;
export type Triple = readonly [number, number, number];

/** 3x5 pixel glyphs (rows from top to bottom) for board markings. Original design. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '001', '001', '001'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['111', '100', '100', '100', '111'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '111', '100', '111'],
  F: ['111', '100', '111', '100', '100'],
  G: ['111', '100', '101', '101', '111'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '111'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['110', '101', '101', '101', '101'],
  O: ['111', '101', '101', '101', '111'],
  P: ['111', '101', '111', '100', '100'],
  Q: ['111', '101', '101', '111', '001'],
  R: ['110', '101', '110', '101', '101'],
  S: ['111', '100', '111', '001', '111'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  '+': ['000', '010', '111', '010', '000'],
  '-': ['000', '000', '111', '000', '000'],
  '.': ['000', '000', '000', '000', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

const GLYPH_WIDTH = 3;
const GLYPH_HEIGHT = 5;
const GLYPH_SPACING = 1;

export interface CylinderOptions {
  radius: number;
  /** Radius at the positive end of the axis. Defaults to `radius`. */
  radiusTop?: number;
  height: number;
  center: Triple;
  axis?: Axis;
  segments?: number;
  openEnded?: boolean;
  thetaStart?: number;
  thetaLength?: number;
}

export interface SphereOptions {
  radius: number;
  center: Triple;
  widthSegments?: number;
  heightSegments?: number;
  /** Polar start angle from +Y in radians. */
  thetaStart?: number;
  thetaLength?: number;
}

export interface TextOptions {
  /** Anchor point on the surface (x, y, z) in millimetres. */
  origin: Triple;
  /** Edge length of one glyph pixel in millimetres. */
  pixel: number;
  rotation?: TextRotation;
  /** Which part of the text sits at the anchor, along the reading direction. */
  align?: 'start' | 'center' | 'end';
}

export class PartBuilder {
  private readonly buckets = new Map<string, BufferGeometry[]>();
  private readonly scratch = new Matrix4();
  private readonly color = new Color();

  /** Adds an arbitrary geometry (millimetres) with a uniform colour to a material bucket. */
  add(material: string, color: string, geometry: BufferGeometry, matrix?: Matrix4): this {
    if (matrix) {
      geometry.applyMatrix4(matrix);
    }
    geometry.deleteAttribute('uv');
    const vertexCount = geometry.getAttribute('position').count;
    const colors = new Float32Array(vertexCount * 3);
    this.color.set(color);
    for (let index = 0; index < vertexCount; index += 1) {
      colors[index * 3] = this.color.r;
      colors[index * 3 + 1] = this.color.g;
      colors[index * 3 + 2] = this.color.b;
    }
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    const bucket = this.buckets.get(material);
    if (bucket) {
      bucket.push(geometry);
    } else {
      this.buckets.set(material, [geometry]);
    }
    return this;
  }

  box(material: string, color: string, size: Triple, center: Triple): this {
    const geometry = new BoxGeometry(size[0], size[1], size[2]);
    return this.add(material, color, geometry, this.scratch.makeTranslation(center[0], center[1], center[2]));
  }

  cylinder(material: string, color: string, options: CylinderOptions): this {
    const geometry = new CylinderGeometry(
      options.radiusTop ?? options.radius,
      options.radius,
      options.height,
      options.segments ?? 16,
      1,
      options.openEnded ?? false,
      options.thetaStart ?? 0,
      options.thetaLength ?? Math.PI * 2,
    );
    const axis = options.axis ?? 'y';
    if (axis === 'x') {
      geometry.rotateZ(-Math.PI / 2);
    } else if (axis === 'z') {
      geometry.rotateX(Math.PI / 2);
    }
    const [x, y, z] = options.center;
    return this.add(material, color, geometry, this.scratch.makeTranslation(x, y, z));
  }

  sphere(material: string, color: string, options: SphereOptions): this {
    const geometry = new SphereGeometry(
      options.radius,
      options.widthSegments ?? 16,
      options.heightSegments ?? 8,
      0,
      Math.PI * 2,
      options.thetaStart ?? 0,
      options.thetaLength ?? Math.PI,
    );
    const [x, y, z] = options.center;
    return this.add(material, color, geometry, this.scratch.makeTranslation(x, y, z));
  }

  /** Flat rectangle facing +Y. `size` is (extent along X, extent along Z). */
  rect(material: string, color: string, size: readonly [number, number], center: Triple): this {
    const geometry = new PlaneGeometry(size[0], size[1]);
    geometry.rotateX(-Math.PI / 2);
    return this.add(material, color, geometry, this.scratch.makeTranslation(center[0], center[1], center[2]));
  }

  /**
   * Round wire following a polyline, built from straight cylinders with spherical joints.
   * Points are (x, y, z) in millimetres; consecutive points must differ along exactly one axis.
   */
  lead(material: string, color: string, points: readonly Triple[], radius: number, segments = 8): this {
    for (let index = 0; index < points.length - 1; index += 1) {
      const from = points[index] as Triple;
      const to = points[index + 1] as Triple;
      const delta: Triple = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
      const length = Math.hypot(delta[0], delta[1], delta[2]);
      const axis: Axis =
        Math.abs(delta[0]) >= Math.abs(delta[1]) && Math.abs(delta[0]) >= Math.abs(delta[2])
          ? 'x'
          : Math.abs(delta[1]) >= Math.abs(delta[2])
            ? 'y'
            : 'z';
      this.cylinder(material, color, {
        radius,
        height: length,
        center: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
        axis,
        segments,
      });
      if (index > 0) {
        this.sphere(material, color, {
          radius,
          center: from,
          widthSegments: segments,
          heightSegments: Math.max(4, Math.floor(segments / 2)),
        });
      }
    }
    return this;
  }

  /**
   * Flat pixel-font text lying on a horizontal surface, readable from above.
   * Rotation 0 reads along +X; 90 reads towards -Z; 180 reads along -X; 270 reads towards +Z.
   */
  text(material: string, color: string, content: string, options: TextOptions): this {
    const pixel = options.pixel;
    const characters = content.toUpperCase().split('');
    const totalWidth = characters.length * GLYPH_WIDTH + Math.max(0, characters.length - 1) * GLYPH_SPACING;
    const align = options.align ?? 'center';
    const startU = align === 'start' ? 0 : align === 'end' ? -totalWidth : -totalWidth / 2;
    const rotation = options.rotation ?? 0;
    const [originX, originY, originZ] = options.origin;

    characters.forEach((character, characterIndex) => {
      const glyph = GLYPHS[character];
      if (!glyph) {
        return;
      }
      const glyphU = startU + characterIndex * (GLYPH_WIDTH + GLYPH_SPACING);
      glyph.forEach((row, rowIndex) => {
        let column = 0;
        while (column < GLYPH_WIDTH) {
          if (row[column] !== '1') {
            column += 1;
            continue;
          }
          let runEnd = column;
          while (runEnd + 1 < GLYPH_WIDTH && row[runEnd + 1] === '1') {
            runEnd += 1;
          }
          const runLength = runEnd - column + 1;
          // Centre of the run in text space: u along the reading direction, v downwards.
          const u = (glyphU + column + runLength / 2) * pixel;
          const v = (rowIndex + 0.5 - GLYPH_HEIGHT / 2) * pixel;
          let x = originX;
          let z = originZ;
          let sizeX = runLength * pixel;
          let sizeZ = pixel;
          if (rotation === 0) {
            x += u;
            z += v;
          } else if (rotation === 180) {
            x -= u;
            z -= v;
          } else if (rotation === 90) {
            x += v;
            z -= u;
            [sizeX, sizeZ] = [sizeZ, sizeX];
          } else {
            x -= v;
            z += u;
            [sizeX, sizeZ] = [sizeZ, sizeX];
          }
          this.rect(material, color, [sizeX, sizeZ], [x, originY, z]);
          column = runEnd + 1;
        }
      });
    });
    return this;
  }

  /** Width in millimetres of `content` rendered with the given pixel size. */
  static textWidth(content: string, pixel: number): number {
    const count = content.length;
    return (count * GLYPH_WIDTH + Math.max(0, count - 1) * GLYPH_SPACING) * pixel;
  }

  get isEmpty(): boolean {
    return this.buckets.size === 0;
  }

  /** Merges all primitives per material. The builder must not be reused afterwards. */
  build(): Map<string, BufferGeometry> {
    const result = new Map<string, BufferGeometry>();
    for (const [material, geometries] of this.buckets) {
      const merged = mergeGeometries(geometries, false);
      if (!merged) {
        throw new Error(`Failed to merge geometries of material "${material}"`);
      }
      for (const geometry of geometries) {
        geometry.dispose();
      }
      result.set(material, merged);
    }
    this.buckets.clear();
    return result;
  }
}
