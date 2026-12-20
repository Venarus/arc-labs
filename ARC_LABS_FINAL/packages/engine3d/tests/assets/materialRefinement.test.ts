import { BackSide, Color, DoubleSide, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Texture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MaterialLibrary, materialSignature } from '../../src/assets/MaterialLibrary';
import { libraryMaterialKey, refineLibraryMaterial } from '../../src/assets/materialRefinement';
import { STUDIO_LIGHTING } from '../../src/rendering/LabEnvironment';
import { StudioEnvironment } from '../../src/rendering/StudioEnvironment';

/** A material the way a library model brings it: a name, a colour, roughness and metalness. */
function plain(name: string, color: [number, number, number], roughness: number, metalness = 0): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: new Color(...color), roughness, metalness });
  material.name = name;
  return material;
}

const luminance = (color: Color): number => 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;

describe('materials of library models', () => {
  it('reads the names of both libraries the same way', () => {
    expect(libraryMaterialKey('NL_metal_tin')).toBe('metal_tin');
    expect(libraryMaterialKey('pin_tin')).toBe('pin_tin');
  });

  it('lifts black plastic off pure black and keeps its hue', () => {
    for (const name of ['NL_plastic_black', 'plastic_black', 'NL_epoxy_black', 'NL_rubber_black', 'band_black']) {
      const material = refineLibraryMaterial(plain(name, [0.006, 0.006, 0.007], 0.6)) as MeshStandardMaterial;
      expect(luminance(material.color), name).toBeGreaterThan(0.015);
      expect(luminance(material.color), name).toBeLessThan(0.04);
      expect(material.color.b, name).toBeGreaterThan(material.color.r);
    }
    // A colour that is not dark is left alone.
    const red = refineLibraryMaterial(plain('NL_plastic_red', [0.54, 0.024, 0.027], 0.55)) as MeshStandardMaterial;
    expect(red.color.r).toBeCloseTo(0.54, 6);
  });

  it('leaves printing, engraving and the dark of a hole as they are', () => {
    for (const name of ['NL_ink_black', 'NL_silk_black', 'marking_dark', 'hole_dark', 'NL_breadboard_hole', 'epoxy_mark']) {
      const material = refineLibraryMaterial(plain(name, [0.005, 0.005, 0.005], 0.7)) as MeshStandardMaterial;
      expect(material.color.r, name).toBeCloseTo(0.005, 6);
      expect(material.roughness, name).toBeCloseTo(0.7, 6);
      expect(material.type, name).toBe('MeshStandardMaterial');
    }
  });

  it('makes metals mirror their surroundings', () => {
    const tin = refineLibraryMaterial(plain('pin_tin', [0.58, 0.6, 0.62], 0.34, 1)) as MeshStandardMaterial;
    expect(tin.metalness).toBe(1);
    expect(tin.roughness).toBeLessThanOrEqual(0.22);
    expect(tin.envMapIntensity).toBeGreaterThan(1.5);
    // Gold that came out too dark is brightened; its colour stays gold.
    const gold = refineLibraryMaterial(plain('NL_metal_gold', [0.716, 0.468, 0.102], 0.32, 1)) as MeshStandardMaterial;
    expect(gold.color.r).toBeGreaterThan(0.9);
    expect(gold.color.g / gold.color.r).toBeCloseTo(0.468 / 0.716, 4);
    expect(gold.color.b).toBeLessThan(0.2);
    // A metal whose name says nothing is recognised by its values.
    const unknown = refineLibraryMaterial(plain('weird_alloy', [0.5, 0.5, 0.5], 0.6, 1)) as MeshStandardMaterial;
    expect(unknown.roughness).toBeLessThan(0.35);
    expect(unknown.envMapIntensity).toBeGreaterThan(1.5);
  });

  it('gives lenses, glass, screens and solder mask a clear coat and keeps the name', () => {
    for (const name of ['NL_dyn_led_lens', 'led_red', 'display_glass', 'NL_pcb_teal', 'glass_orange', 'lcd_blue']) {
      const source = plain(name, [0.3, 0.05, 0.05], 0.4);
      const material = refineLibraryMaterial(source);
      expect(material, name).toBeInstanceOf(MeshPhysicalMaterial);
      expect((material as MeshPhysicalMaterial).clearcoat, name).toBeGreaterThan(0);
      // Visual bindings address a material by its name.
      expect(material.name, name).toBe(name);
    }
    // The laminate edge and the pads of a board are not lacquered.
    expect(refineLibraryMaterial(plain('NL_pcb_fr4_edge', [0.48, 0.4, 0.19], 0.6)).type).toBe('MeshStandardMaterial');
  });

  it('lets light through clear glass, and keeps a solid body solid', () => {
    const glass = refineLibraryMaterial(plain('glass_clear', [0.74, 0.79, 0.82], 0.08));
    expect(glass.transparent).toBe(true);
    expect(glass.opacity).toBeLessThan(0.5);
    // A lens the model made translucent stays as translucent as it was.
    const lens = plain('NL_dyn_led_lens', [0.745, 0.019, 0.012], 0.25);
    lens.transparent = true;
    lens.opacity = 0.78;
    lens.side = DoubleSide;
    const refined = refineLibraryMaterial(lens);
    expect(refined.transparent).toBe(true);
    expect(refined.opacity).toBeCloseTo(0.78, 6);
    expect(refined.side).toBe(DoubleSide);
    // The solid body of an LED of an expansion package has nothing inside to show.
    expect(refineLibraryMaterial(plain('led_green', [0.02, 0.56, 0.07], 0.15)).transparent).toBe(false);
  });

  it('does not touch materials with textures or of other types', () => {
    const textured = plain('NL_plastic_black', [0, 0, 0], 0.6);
    textured.map = new Texture();
    expect(refineLibraryMaterial(textured)).toBe(textured);
    expect(textured.color.r).toBe(0);
    const basic = new MeshBasicMaterial({ color: '#000000' });
    expect(refineLibraryMaterial(basic)).toBe(basic);
  });

  it('shares equal refined materials between models, coated ones included', () => {
    const library = new MaterialLibrary();
    const first = library.acquire(refineLibraryMaterial(plain('led_red', [0.76, 0.02, 0.01], 0.15)));
    const second = library.acquire(refineLibraryMaterial(plain('led_red', [0.76, 0.02, 0.01], 0.15)));
    const other = library.acquire(refineLibraryMaterial(plain('led_green', [0.02, 0.56, 0.07], 0.15)));
    expect(second).toBe(first);
    expect(other).not.toBe(first);
    expect(library.size).toBe(2);
    expect(materialSignature(first)).not.toBeNull();
    // A physical material that uses more than the clear coat is never shared by value.
    const transmissive = new MeshPhysicalMaterial({ transmission: 0.5 });
    expect(materialSignature(transmissive)).toBeNull();
    library.dispose();
  });
});

describe('studio environment', () => {
  it('is a closed room with soft boxes that face the bench', () => {
    const studio = new StudioEnvironment();
    const meshes: Mesh[] = [];
    studio.scene.traverse((node) => {
      if ((node as Mesh).isMesh) {
        meshes.push(node as Mesh);
      }
    });
    const [room, ...boxes] = meshes as [Mesh, ...Mesh[]];
    // The room is seen from the inside.
    expect((room.material as MeshBasicMaterial[]).every((material) => material.side === BackSide)).toBe(true);
    expect(boxes.length).toBeGreaterThanOrEqual(3);
    for (const box of boxes) {
      const material = box.material as MeshBasicMaterial;
      // Brighter than any lit surface: these are the light sources.
      expect(Math.max(material.color.r, material.color.g, material.color.b)).toBeGreaterThan(2);
      // Above the bench and turned towards it.
      expect(box.position.y).toBeGreaterThan(0);
      const facing = new Vector3(0, 0, 1).applyQuaternion(box.quaternion);
      expect(facing.dot(box.position.clone().normalize())).toBeLessThan(-0.99);
    }
    // The walls are darker than the ceiling and the floor darker than the walls.
    const [wall, , ceiling, floor] = room.material as MeshBasicMaterial[];
    expect((ceiling as MeshBasicMaterial).color.r).toBeGreaterThan((wall as MeshBasicMaterial).color.r);
    expect((wall as MeshBasicMaterial).color.r).toBeGreaterThan((floor as MeshBasicMaterial).color.r);
    studio.dispose();
  });

  it('publishes the lighting values of the bench for other views of a part', () => {
    expect(STUDIO_LIGHTING.environment.intensity).toBeGreaterThan(0);
    expect(STUDIO_LIGHTING.key.intensity).toBeGreaterThan(STUDIO_LIGHTING.fill.intensity);
    expect(STUDIO_LIGHTING.hemisphereAlone).toBeGreaterThan(STUDIO_LIGHTING.hemisphere.intensity);
  });
});
