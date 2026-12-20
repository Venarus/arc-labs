import { Matrix4, Mesh, MeshStandardMaterial } from 'three';
import type { Object3D } from 'three';
import type { PreparedAsset } from '../assets/AssetManager';
import { LAB_COLORS } from './LabEnvironment';

/**
 * Translucent preview of a component that is about to be placed. It shares the geometry of
 * the loaded asset and uses one of two shared materials (valid / invalid placement).
 */

export class GhostMaterials {
  readonly valid = new MeshStandardMaterial({
    color: '#8fc4ff',
    transparent: true,
    opacity: 0.62,
    roughness: 0.6,
    metalness: 0,
    depthWrite: false,
  });
  readonly invalid = new MeshStandardMaterial({
    color: LAB_COLORS.bad,
    transparent: true,
    opacity: 0.55,
    roughness: 0.6,
    metalness: 0,
    depthWrite: false,
  });

  dispose(): void {
    this.valid.dispose();
    this.invalid.dispose();
  }
}

export class GhostVisual {
  private readonly meshes: Array<{ mesh: Mesh; partMatrix: Matrix4 }> = [];
  private valid = true;

  constructor(
    private readonly parent: Object3D,
    private readonly materials: GhostMaterials,
    asset: PreparedAsset,
  ) {
    const parts = [...(asset.lods[0]?.parts ?? []), ...Array.from(asset.dynamicNodes.values()).flatMap((node) => node.parts)];
    for (const part of parts) {
      const mesh = new Mesh(part.geometry, materials.valid);
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 5;
      parent.add(mesh);
      this.meshes.push({ mesh, partMatrix: part.matrix });
    }
  }

  setMatrix(matrix: Matrix4): void {
    for (const { mesh, partMatrix } of this.meshes) {
      mesh.matrix.multiplyMatrices(matrix, partMatrix);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  setValid(valid: boolean): void {
    if (valid === this.valid) {
      return;
    }
    this.valid = valid;
    const material = valid ? this.materials.valid : this.materials.invalid;
    for (const { mesh } of this.meshes) {
      mesh.material = material;
    }
  }

  setVisible(visible: boolean): void {
    for (const { mesh } of this.meshes) {
      mesh.visible = visible;
    }
  }

  dispose(): void {
    for (const { mesh } of this.meshes) {
      this.parent.remove(mesh);
    }
    this.meshes.length = 0;
  }
}
