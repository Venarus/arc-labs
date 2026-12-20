import { MeshPhysicalMaterial } from 'three';
import type { Color, Material, MeshStandardMaterial } from 'three';

/**
 * How the materials of library models are drawn.
 *
 * The models of the component library and of the expansion packages carry plain glTF
 * materials: one colour, a roughness, "metal or not", no textures. Their numbers were chosen
 * for an offline renderer with a bright studio around the part. In the real-time view of the
 * bench the same numbers give flat pictures: black plastic so dark that a part is only a
 * silhouette, pins that look like grey paint, an LED lens like a blob of wax.
 *
 * Both libraries name their materials consistently ("NL_metal_tin", "pin_gold",
 * "epoxy_black", "led_red"...). This module reads the name and gives the material the look of
 * what it stands for: metals reflect their surroundings, black plastic is the dark grey that
 * black plastic really is, lenses and glass are glossy, clear glass lets light through, solder
 * mask and screens have a clear coat. Names it does not know are judged by their values: anything
 * metallic is treated as metal, anything very dark is lifted off pure black.
 *
 * Purely a matter of drawing. Geometry, pins and everything electrical are not involved.
 */

interface Look {
  /** Dark colours are lifted to this luminance (linear); the hue is kept. */
  minLuminance?: number;
  /** The brightest channel of the colour is scaled to this value (metals that came out too dark). */
  peak?: number;
  roughness?: number;
  /** Upper bound of the roughness; a smoother value of the model is kept. */
  maxRoughness?: number;
  envMapIntensity?: number;
  /** Makes the material translucent with this opacity; an opacity the model brings is kept if lower. */
  opacity?: number;
  /** A clear, glossy layer on top (lacquer, glass, moulded lens). */
  clearcoat?: number;
  clearcoatRoughness?: number;
}

type Rule = readonly [pattern: RegExp, look: Look];

/** Luminance black plastic is lifted to. Real "black" ABS reflects three to five percent. */
const BLACK_PLASTIC = 0.023;

/**
 * First match wins. Names are compared in lower case without the "NL_" prefix of the component
 * library; "dyn_" marks materials that a simulation state drives.
 */
const RULES: readonly Rule[] = [
  // Printing, engraving and the dark of a hole stay as they are: they have to read as marks.
  [/(^|_)(ink|silk|marking|mark|hole|track)(_|$)/, {}],

  // Light sources and lenses.
  [/(^|_)lens_fresnel/, { roughness: 0.38, envMapIntensity: 1.4 }],
  [/(^|_)(lens_ir|led_ir)/, { roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 2, minLuminance: 0.012 }],
  // A lens the model made translucent stays as translucent as it is; a solid coloured body
  // stays solid (there is nothing inside it to see) and only becomes glossy.
  [/(^|_)(led_lens|lens_clear)/, { roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 2 }],
  [/(^|_)led_phosphor/, { roughness: 0.35 }],
  [/(^|_)(dyn_led|led_)/, { roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 2 }],

  // Glass and clear plastic.
  [/(^|_)(display_glass|glass_dark|dyn_screen)/, { roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04, minLuminance: 0.004 }],
  [/(^|_)(screen|lcd|dyn_lcd)/, { roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.06 }],
  [/(^|_)glass_clear/, { roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.2, opacity: 0.36 }],
  [/(^|_)glass_/, { roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 2 }],
  [/(^|_)plastic_clear/, { roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 2, opacity: 0.55 }],
  [/(^|_)(segment|seg)_/, { maxRoughness: 0.4, minLuminance: 0.012 }],

  // Metals.
  [/(^|_)(gold|brass)|_(gold|brass)(_|$)/, { peak: 0.96, roughness: 0.22, envMapIntensity: 2.3 }],
  [/(^|_)copper/, { peak: 0.9, roughness: 0.28, envMapIntensity: 2.2 }],
  [/(^|_)(metal_dark|metal_black)/, { roughness: 0.38, envMapIntensity: 1.8, minLuminance: 0.06 }],
  [/(^|_)(pin_tin|metal_tin|solder|nickel|metal_can|metal_shell)/, { peak: 0.86, roughness: 0.2, envMapIntensity: 2.3 }],
  [/(^|_)(metal_steel|metal_alu|sticker_silver|label_silver|band_silver)/, { peak: 0.8, roughness: 0.3, envMapIntensity: 2.1 }],

  // Boards: the solder mask is a glossy lacquer.
  [/(^|_)pcb_(?!fr4|pad)/, { roughness: 0.34, clearcoat: 0.4, clearcoatRoughness: 0.22, minLuminance: 0.01 }],

  // Dark, matte things.
  [/(^|_)rubber/, { minLuminance: 0.016, roughness: 0.85 }],
  [/(^|_)ferrite/, { minLuminance: 0.026, roughness: 0.7 }],
  [/(^|_)epoxy/, { minLuminance: 0.024, roughness: 0.56 }],
  [/(^|_)(plastic|bezel|label|sleeve|wire|coat|resistor|band|ceramic|relay|battery|instrument|breadboard)/, {
    minLuminance: BLACK_PLASTIC,
    maxRoughness: 0.5,
  }],
];

/** Looks for materials that no rule names, by what their values say. */
const UNKNOWN_METAL: Look = { roughness: 0.28, envMapIntensity: 2.1 };
const UNKNOWN_OTHER: Look = { minLuminance: BLACK_PLASTIC };

function luminance(color: Color): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

/** Name of a library material without the prefix of its library, in lower case. */
export function libraryMaterialKey(name: string): string {
  return name.replace(/^NL_/i, '').toLowerCase();
}

function lookFor(material: MeshStandardMaterial): Look {
  const key = libraryMaterialKey(material.name);
  for (const [pattern, look] of RULES) {
    if (pattern.test(key)) {
      return look;
    }
  }
  return material.metalness >= 0.75 ? UNKNOWN_METAL : UNKNOWN_OTHER;
}

function isPlainStandard(material: Material): material is MeshStandardMaterial {
  const standard = material as MeshStandardMaterial;
  return standard.isMeshStandardMaterial === true && material.type === 'MeshStandardMaterial' && standard.map === null;
}

/**
 * Returns the material with which a part of a library model is drawn: the given material with
 * adjusted values, or a physical material that replaces it where a clear coat is needed (the
 * given one is disposed then). Materials with textures and materials of other types pass
 * through untouched; a model that brings its own detailed materials is taken at its word.
 */
export function refineLibraryMaterial(material: Material): Material {
  if (!isPlainStandard(material)) {
    return material;
  }
  const look = lookFor(material);
  const color = material.color;

  if (look.peak !== undefined) {
    const peak = Math.max(color.r, color.g, color.b);
    if (peak > 1e-4 && peak < look.peak) {
      color.multiplyScalar(look.peak / peak);
    }
  }
  if (look.minLuminance !== undefined) {
    const current = luminance(color);
    if (current < look.minLuminance) {
      if (current < 1e-5) {
        color.setRGB(look.minLuminance, look.minLuminance, look.minLuminance);
      } else {
        color.multiplyScalar(look.minLuminance / current);
      }
    }
  }
  if (look.roughness !== undefined) {
    material.roughness = look.roughness;
  } else if (look.maxRoughness !== undefined) {
    material.roughness = Math.min(material.roughness, look.maxRoughness);
  }
  if (look.envMapIntensity !== undefined) {
    material.envMapIntensity = look.envMapIntensity;
  }
  if (look.opacity !== undefined) {
    material.opacity = material.transparent ? Math.min(material.opacity, look.opacity) : look.opacity;
    material.transparent = true;
  }
  if (look.clearcoat === undefined) {
    return material;
  }

  const coated = new MeshPhysicalMaterial({
    color: material.color,
    roughness: material.roughness,
    metalness: material.metalness,
    emissive: material.emissive,
    emissiveIntensity: material.emissiveIntensity,
    opacity: material.opacity,
    transparent: material.transparent,
    alphaTest: material.alphaTest,
    side: material.side,
    depthWrite: material.depthWrite,
    flatShading: material.flatShading,
    vertexColors: material.vertexColors,
    envMapIntensity: material.envMapIntensity,
    clearcoat: look.clearcoat,
    clearcoatRoughness: look.clearcoatRoughness ?? 0.1,
  });
  coated.name = material.name;
  material.dispose();
  return coated;
}
