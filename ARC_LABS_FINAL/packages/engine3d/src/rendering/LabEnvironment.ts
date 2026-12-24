import {
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Vector2,
  Vector3,
} from 'three';
import type { Box3, Scene, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
import type { QualitySettings } from './quality';
import { StudioEnvironment } from './StudioEnvironment';

/**
 * The virtual electronics lab bench: a matte charcoal work surface with a darker anti-static
 * mat, a subtle technical grid and neutral studio lighting. Deliberately plain - no sky,
 * no bloom, no decorative props.
 */

export interface LabEnvironmentOptions {
  /** Size of the work mat in millimetres (X, Z). */
  matSize?: { x: number; z: number };
  /** Minor / major grid spacing in millimetres. */
  gridMinor?: number;
  gridMajor?: number;
}

export const LAB_COLORS = Object.freeze({
  background: '#131417',
  floor: '#191a1d',
  mat: '#22252a',
  matBorder: '#3a3f47',
  grid: '#6c7684',
  accent: '#4da3ff',
  ok: '#3ecf8e',
  bad: '#f0554f',
  neutral: '#aeb8c4',
});

const FLOOR_SIZE = 12000;

/**
 * Lighting of the bench. Exported so that a view which shows a single part on its own (the 3D
 * preview of the component library) can light it the same way.
 *
 * `environment` is the image-based lighting made from the `StudioEnvironment`: the soft light
 * that fills the shadows and what metal and glass mirror. `hemisphere` is the sky light on top
 * of it; `hemisphereAlone` its strength when there is no environment to fill the shadows.
 */
export const STUDIO_LIGHTING = Object.freeze({
  environment: { intensity: 0.6, blur: 0.03 },
  hemisphere: { sky: '#eef2f8', ground: '#2a2c31', intensity: 0.35 },
  hemisphereAlone: 0.85,
  key: { color: '#fff7ec', intensity: 2.5 },
  fill: { color: '#cdd8ea', intensity: 0.45 },
});

const GRID_VERTEX_DECLARATIONS = /* glsl */ `
varying vec3 vNotredaWorld;
`;

const GRID_VERTEX_BODY = /* glsl */ `
vNotredaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const GRID_FRAGMENT_DECLARATIONS = /* glsl */ `
varying vec3 vNotredaWorld;
uniform vec2 uNotredaMatHalf;
uniform vec3 uNotredaMatColor;
uniform vec3 uNotredaBorderColor;
uniform vec3 uNotredaGridColor;
uniform vec2 uNotredaGridSpacing;
uniform float uNotredaGridStrength;
uniform vec2 uNotredaFocus;
uniform vec2 uNotredaFade;

float notredaGrid(vec2 p, float spacing) {
  vec2 c = p / spacing;
  vec2 w = max(fwidth(c), vec2(1e-6));
  vec2 g = abs(fract(c - 0.5) - 0.5) / w;
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float density = max(w.x, w.y);
  return line * (1.0 - smoothstep(0.1, 0.42, density));
}
`;

const GRID_FRAGMENT_BODY = /* glsl */ `
{
  vec2 p = vNotredaWorld.xz;
  vec2 d = abs(p) - uNotredaMatHalf;
  float outside = max(d.x, d.y);
  float aa = max(fwidth(outside), 1e-4);
  float matMask = 1.0 - smoothstep(-aa, aa, outside);
  vec3 base = mix(diffuseColor.rgb, uNotredaMatColor, matMask);
  float border = 1.0 - smoothstep(0.5, 0.5 + aa * 1.5, abs(outside));
  float minorLine = notredaGrid(p, uNotredaGridSpacing.x);
  float majorLine = notredaGrid(p, uNotredaGridSpacing.y);
  float fade = 1.0 - smoothstep(uNotredaFade.x, uNotredaFade.y, distance(p, uNotredaFocus));
  float strength = max(minorLine * 0.07, majorLine * 0.17) * fade * mix(0.5, 1.0, matMask) * uNotredaGridStrength;
  base = mix(base, uNotredaGridColor, strength);
  base = mix(base, uNotredaBorderColor, border * 0.55 * fade);
  diffuseColor.rgb = base;
}
`;

export class LabEnvironment {
  readonly group = new Group();
  readonly keyLight: DirectionalLight;
  private readonly fillLight: DirectionalLight;
  private readonly hemisphere: HemisphereLight;
  private readonly floor: Mesh;
  private readonly floorMaterial: MeshStandardMaterial;
  private readonly uniforms: {
    uNotredaMatHalf: { value: Vector2 };
    uNotredaMatColor: { value: Color };
    uNotredaBorderColor: { value: Color };
    uNotredaGridColor: { value: Color };
    uNotredaGridSpacing: { value: Vector2 };
    uNotredaGridStrength: { value: number };
    uNotredaFocus: { value: Vector2 };
    uNotredaFade: { value: Vector2 };
  };
  private readonly fog: Fog;
  private environmentTarget: WebGLRenderTarget | null = null;
  private readonly lightDirection = new Vector3(-0.42, 0.82, 0.38).normalize();
  private readonly scratch = new Vector3();
  private daylight = 1;

  constructor(
    private readonly scene: Scene,
    options: LabEnvironmentOptions = {},
  ) {
    const matSize = options.matSize ?? { x: 720, z: 460 };
    this.group.name = 'notreda-lab-environment';
    scene.background = new Color(LAB_COLORS.background);
    // The surface dissolves into the background instead of ending in a visible horizon.
    this.fog = new Fog(LAB_COLORS.background, 1500, 5200);
    scene.fog = this.fog;

    this.uniforms = {
      uNotredaMatHalf: { value: new Vector2(matSize.x / 2, matSize.z / 2) },
      uNotredaMatColor: { value: new Color(LAB_COLORS.mat) },
      uNotredaBorderColor: { value: new Color(LAB_COLORS.matBorder) },
      uNotredaGridColor: { value: new Color(LAB_COLORS.grid) },
      uNotredaGridSpacing: { value: new Vector2(options.gridMinor ?? 10, options.gridMajor ?? 50) },
      uNotredaGridStrength: { value: 1 },
      uNotredaFocus: { value: new Vector2(0, 0) },
      uNotredaFade: { value: new Vector2(700, 2200) },
    };

    this.floorMaterial = new MeshStandardMaterial({ color: LAB_COLORS.floor, roughness: 0.96, metalness: 0 });
    // The work surface is matte: it must not mirror the lighting environment at grazing angles.
    this.floorMaterial.envMapIntensity = 0;
    this.floorMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${GRID_VERTEX_DECLARATIONS}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${GRID_VERTEX_BODY}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${GRID_FRAGMENT_DECLARATIONS}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${GRID_FRAGMENT_BODY}`);
    };
    this.floorMaterial.customProgramCacheKey = () => 'notreda-lab-floor-v2';

    const floorGeometry = new PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE);
    floorGeometry.rotateX(-Math.PI / 2);
    this.floor = new Mesh(floorGeometry, this.floorMaterial);
    this.floor.name = 'notreda-work-surface';
    this.floor.receiveShadow = true;
    this.floor.matrixAutoUpdate = false;
    this.group.add(this.floor);

    // Studio lighting of a product table. Most of the soft light and all of the reflections
    // come from the lighting environment (see `attachRenderer`); the lamps below give the scene
    // its direction: a key light that casts the shadows and a weak cool fill from the other
    // side. There is deliberately no lamp behind the bench: seen from the front, a parallel
    // light from behind glares off every flat glossy face at once (boards, displays). The light
    // on upper edges comes from a soft box of the environment instead.
    this.hemisphere = new HemisphereLight(STUDIO_LIGHTING.hemisphere.sky, STUDIO_LIGHTING.hemisphere.ground, STUDIO_LIGHTING.hemisphere.intensity);
    this.group.add(this.hemisphere);

    this.keyLight = new DirectionalLight(STUDIO_LIGHTING.key.color, STUDIO_LIGHTING.key.intensity);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.5;
    this.keyLight.shadow.radius = 2.4;
    this.group.add(this.keyLight);
    this.group.add(this.keyLight.target);

    this.fillLight = new DirectionalLight(STUDIO_LIGHTING.fill.color, STUDIO_LIGHTING.fill.intensity);
    this.fillLight.position.set(420, 300, -360);
    this.group.add(this.fillLight);


    this.fitShadows(null);
    scene.add(this.group);
  }

  /** Creates the image-based lighting for the given renderer. */
  attachRenderer(renderer: WebGLRenderer, quality: QualitySettings): void {
    this.detachRenderer();
    if (quality.environmentLighting) {
      const generator = new PMREMGenerator(renderer);
      const studio = new StudioEnvironment();
      this.environmentTarget = generator.fromScene(studio.scene, STUDIO_LIGHTING.environment.blur);
      studio.dispose();
      generator.dispose();
      this.scene.environment = this.environmentTarget.texture as Texture;
    }
    this.light();
    this.applyQuality(quality);
  }

  /** Brightness of the room: 1 as usual, 0 a room at night in which only lamps of the bench give light. */
  setDaylight(daylight: number): void {
    this.daylight = Math.min(1, Math.max(0, daylight));
    this.light();
  }

  private light(): void {
    // It never gets so dark that the circuit cannot be seen any more.
    const share = 0.1 + 0.9 * this.daylight;
    this.scene.environmentIntensity = STUDIO_LIGHTING.environment.intensity * share;
    // Without the environment the sky light alone has to fill the shadows.
    this.hemisphere.intensity = (this.environmentTarget ? STUDIO_LIGHTING.hemisphere.intensity : STUDIO_LIGHTING.hemisphereAlone) * share;
    this.keyLight.intensity = STUDIO_LIGHTING.key.intensity * share;
    this.fillLight.intensity = STUDIO_LIGHTING.fill.intensity * share;
  }

  detachRenderer(): void {
    if (this.environmentTarget) {
      this.environmentTarget.dispose();
      this.environmentTarget = null;
    }
    this.scene.environment = null;
  }

  /**
   * Generates again what existed only on the GPU, after the WebGL context was lost and
   * restored. The old render targets died with the old context: they are dropped without
   * disposing them, because deleting objects of a lost context achieves nothing and only makes
   * the browser log warnings.
   */
  restoreAfterContextLoss(renderer: WebGLRenderer, quality: QualitySettings): void {
    this.environmentTarget = null;
    this.scene.environment = null;
    this.keyLight.shadow.map = null;
    this.attachRenderer(renderer, quality);
  }

  applyQuality(quality: QualitySettings): void {
    this.keyLight.castShadow = quality.shadows;
    const size = quality.shadowMapSize;
    if (this.keyLight.shadow.mapSize.x !== size) {
      this.keyLight.shadow.mapSize.set(size, size);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  /** Shows or hides the grid lines of the work surface. The mat itself stays. */
  setGridVisible(visible: boolean): void {
    this.uniforms.uNotredaGridStrength.value = visible ? 1 : 0;
  }

  get gridVisible(): boolean {
    return this.uniforms.uNotredaGridStrength.value > 0;
  }

  /** Keeps the grid centred on the area the user is looking at. */
  updateFocus(target: Vector3, distance: number): void {
    this.uniforms.uNotredaFocus.value.set(target.x, target.z);
    this.uniforms.uNotredaFade.value.set(distance * 1.4 + 350, distance * 4 + 1100);
    this.fog.near = distance * 2.2 + 500;
    this.fog.far = distance * 6 + 2600;
  }

  /** Fits the shadow frustum of the key light around the scene content. */
  fitShadows(bounds: Box3 | null): void {
    const center = this.scratch.set(0, 0, 0);
    let radius = 260;
    if (bounds && !bounds.isEmpty()) {
      bounds.getCenter(center);
      radius = Math.max(160, bounds.min.distanceTo(bounds.max) / 2 + 30);
    }
    const light = this.keyLight;
    light.target.position.copy(center);
    light.target.updateMatrixWorld();
    light.position.copy(center).addScaledVector(this.lightDirection, radius * 2 + 200);
    light.updateMatrixWorld();
    const camera = light.shadow.camera;
    camera.left = -radius;
    camera.right = radius;
    camera.top = radius;
    camera.bottom = -radius;
    camera.near = 10;
    camera.far = radius * 4 + 400;
    camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.detachRenderer();
    this.scene.remove(this.group);
    this.floor.geometry.dispose();
    this.floorMaterial.dispose();
    this.keyLight.shadow.map?.dispose();
    this.keyLight.dispose();
    this.fillLight.dispose();
    this.hemisphere.dispose();
    this.scene.background = null;
    this.scene.fog = null;
  }
}
