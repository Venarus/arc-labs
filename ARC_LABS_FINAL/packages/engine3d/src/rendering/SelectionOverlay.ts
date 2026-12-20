import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments, Vector3 } from 'three';
import type { Box3, Matrix4, Object3D } from 'three';

/**
 * Restrained highlight for selected / hovered components: thin corner brackets around the
 * oriented bounds of each highlighted instance. All brackets of one kind share a single
 * line geometry, so highlighting any number of components is one draw call.
 */

export interface HighlightBox {
  /** World matrix of the instance. */
  matrix: Matrix4;
  /** Local bounds of the instance in millimetres. */
  bounds: Box3;
}

const VERTICES_PER_BOX = 8 * 3 * 2;
const MARGIN_MM = 0.7;
const scratchCorner = new Vector3();
const scratchEnd = new Vector3();

export class BracketOverlay {
  readonly lines: LineSegments;
  private readonly geometry = new BufferGeometry();
  private readonly material: LineBasicMaterial;
  private positions = new Float32Array(VERTICES_PER_BOX * 3 * 8);
  private attribute: BufferAttribute;

  constructor(parent: Object3D, color: string, opacity: number) {
    this.material = new LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.attribute = new BufferAttribute(this.positions, 3);
    this.attribute.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', this.attribute);
    this.geometry.setDrawRange(0, 0);
    this.lines = new LineSegments(this.geometry, this.material);
    this.lines.frustumCulled = false;
    this.lines.matrixAutoUpdate = false;
    this.lines.renderOrder = 20;
    this.lines.visible = false;
    parent.add(this.lines);
  }

  /** Replaces the highlighted boxes. */
  setBoxes(boxes: readonly HighlightBox[]): void {
    const needed = boxes.length * VERTICES_PER_BOX * 3;
    if (needed > this.positions.length) {
      this.positions = new Float32Array(Math.ceil(needed * 1.5));
      this.geometry.dispose();
      this.attribute = new BufferAttribute(this.positions, 3);
      this.attribute.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute('position', this.attribute);
    }
    const positions = this.positions;
    let cursor = 0;
    for (const { matrix, bounds } of boxes) {
      const min = bounds.min;
      const max = bounds.max;
      const sizes = [max.x - min.x + 2 * MARGIN_MM, max.y - min.y + 2 * MARGIN_MM, max.z - min.z + 2 * MARGIN_MM];
      for (let corner = 0; corner < 8; corner += 1) {
        const signs = [corner & 1 ? 1 : -1, corner & 2 ? 1 : -1, corner & 4 ? 1 : -1];
        const base = [
          (signs[0] as number) > 0 ? max.x + MARGIN_MM : min.x - MARGIN_MM,
          (signs[1] as number) > 0 ? max.y + MARGIN_MM : min.y - MARGIN_MM,
          (signs[2] as number) > 0 ? max.z + MARGIN_MM : min.z - MARGIN_MM,
        ];
        for (let axis = 0; axis < 3; axis += 1) {
          const length = Math.min(Math.max((sizes[axis] as number) * 0.22, 0.8), 9, (sizes[axis] as number) / 2);
          scratchCorner.set(base[0] as number, base[1] as number, base[2] as number);
          scratchEnd.copy(scratchCorner);
          scratchEnd.setComponent(axis, (base[axis] as number) - (signs[axis] as number) * length);
          scratchCorner.applyMatrix4(matrix);
          scratchEnd.applyMatrix4(matrix);
          positions[cursor] = scratchCorner.x;
          positions[cursor + 1] = scratchCorner.y;
          positions[cursor + 2] = scratchCorner.z;
          positions[cursor + 3] = scratchEnd.x;
          positions[cursor + 4] = scratchEnd.y;
          positions[cursor + 5] = scratchEnd.z;
          cursor += 6;
        }
      }
    }
    this.geometry.setDrawRange(0, cursor / 3);
    this.attribute.needsUpdate = true;
    this.lines.visible = cursor > 0;
  }

  dispose(): void {
    this.lines.parent?.remove(this.lines);
    this.geometry.dispose();
    this.material.dispose();
  }
}
