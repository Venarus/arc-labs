import type { Material, MeshPhysicalMaterial, MeshStandardMaterial, Texture } from 'three';

/**
 * Shares identical materials between all loaded assets.
 *
 * glTF files usually carry their own copies of very similar materials. Interning them by a
 * value signature reduces shader programs, state changes and GPU memory.
 */

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'lightMap',
] as const;

type TextureSlot = (typeof TEXTURE_SLOTS)[number];

function isStandardMaterial(material: Material): material is MeshStandardMaterial {
  return (material as MeshStandardMaterial).isMeshStandardMaterial === true;
}

/** What a physical material adds to a standard one, as far as the engine uses it. */
function physicalSignature(material: MeshPhysicalMaterial): string | null {
  // Only the clear coat is used. A material with any other physical feature stays unshared.
  if (
    material.transmission !== 0 ||
    material.sheen !== 0 ||
    material.iridescence !== 0 ||
    material.anisotropy !== 0 ||
    material.clearcoatMap !== null ||
    material.clearcoatRoughnessMap !== null ||
    material.clearcoatNormalMap !== null
  ) {
    return null;
  }
  return `cc${material.clearcoat.toFixed(3)}/${material.clearcoatRoughness.toFixed(3)}/${material.ior.toFixed(3)}`;
}

/** Value signature of a material, or null when the material type cannot be shared safely. */
export function materialSignature(material: Material): string | null {
  if (!isStandardMaterial(material) || (material.type !== 'MeshStandardMaterial' && material.type !== 'MeshPhysicalMaterial')) {
    return null;
  }
  const physical = material.type === 'MeshPhysicalMaterial' ? physicalSignature(material as MeshPhysicalMaterial) : '';
  if (physical === null) {
    return null;
  }
  const textures = TEXTURE_SLOTS.map((slot) => (material[slot as TextureSlot] as Texture | null)?.uuid ?? '-');
  return [
    material.type,
    physical,
    material.color.getHexString(),
    material.roughness.toFixed(4),
    material.metalness.toFixed(4),
    material.emissive.getHexString(),
    material.emissiveIntensity.toFixed(4),
    material.opacity.toFixed(4),
    material.transparent ? 't' : 'o',
    material.alphaTest.toFixed(4),
    material.side,
    material.vertexColors ? 'vc' : 'nc',
    material.flatShading ? 'flat' : 'smooth',
    material.depthWrite ? 'dw' : 'nd',
    material.envMapIntensity.toFixed(4),
    material.normalScale.x.toFixed(3),
    material.normalScale.y.toFixed(3),
    ...textures,
  ].join('|');
}

export function texturesOf(material: Material): Texture[] {
  const result: Texture[] = [];
  const record = material as unknown as Record<string, unknown>;
  for (const slot of TEXTURE_SLOTS) {
    const texture = record[slot] as Texture | null | undefined;
    if (texture && texture.isTexture) {
      result.push(texture);
    }
  }
  return result;
}

interface Entry {
  material: Material;
  references: number;
  signature: string;
}

export class MaterialLibrary {
  private readonly bySignature = new Map<string, Entry>();
  private readonly byMaterial = new Map<Material, Entry>();
  private uniqueCounter = 0;

  /**
   * Returns the shared instance for `material` and takes one reference on it.
   * When an equivalent material already exists, the given duplicate is disposed.
   */
  acquire(material: Material): Material {
    const known = this.byMaterial.get(material);
    if (known) {
      known.references += 1;
      return known.material;
    }
    const signature = materialSignature(material) ?? `unique|${(this.uniqueCounter += 1)}`;
    const existing = this.bySignature.get(signature);
    if (existing) {
      existing.references += 1;
      material.dispose();
      return existing.material;
    }
    const entry: Entry = { material, references: 1, signature };
    this.bySignature.set(signature, entry);
    this.byMaterial.set(material, entry);
    return material;
  }

  /** Drops one reference. The material and its textures are disposed with the last reference. */
  release(material: Material): void {
    const entry = this.byMaterial.get(material);
    if (!entry) {
      return;
    }
    entry.references -= 1;
    if (entry.references > 0) {
      return;
    }
    this.bySignature.delete(entry.signature);
    this.byMaterial.delete(material);
    for (const texture of texturesOf(material)) {
      texture.dispose();
    }
    material.dispose();
  }

  get size(): number {
    return this.byMaterial.size;
  }

  materials(): Material[] {
    return Array.from(this.byMaterial.keys());
  }

  dispose(): void {
    for (const entry of this.byMaterial.values()) {
      for (const texture of texturesOf(entry.material)) {
        texture.dispose();
      }
      entry.material.dispose();
    }
    this.byMaterial.clear();
    this.bySignature.clear();
  }
}
