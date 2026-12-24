import {
  Box3,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Ray,
} from 'three';

/**
 * Things that stand around the circuit and are no part of it: a lamp, a candle, a mug, an obstacle, a hand and
 * a magnet. The host says where they are and how strong; this layer draws them and finds the one under the
 * pointer. What a sensor makes of them is the business of the host.
 */
export type PropKind = 'lamp' | 'candle' | 'mug' | 'box' | 'hand' | 'magnet';

export interface BenchProp {
  id: string;
  kind: PropKind;
  /** Millimetres on the bench; y is the height of its lowest point. */
  position: { x: number; y: number; z: number };
  /** 0 … 1: brightness of a lamp or a flame, warmth of the mug. The sign of a magnet is its pole. */
  strength: number;
  selected?: boolean;
}

export interface PropPick {
  id: string;
  distance: number;
  point: Vector3;
}

interface PropVisual {
  kind: PropKind;
  root: Group;
  size: Vector3;
  shadow: Mesh;
  frame: Mesh;
  light: PointLight | null;
  setStrength(strength: number): void;
}

const LAMP_LIGHT = 62_000;
const CANDLE_LIGHT = 7000;

export class PropsLayer {
  readonly root = new Group();
  private readonly visuals = new Map<string, PropVisual>();
  private props: readonly BenchProp[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly box = new Box3();
  private readonly hit = new Vector3();

  constructor(
    parent: Object3D,
    private shadows: boolean,
  ) {
    this.root.name = 'notreda-props';
    parent.add(this.root);
  }

  get count(): number {
    return this.visuals.size;
  }

  set(props: readonly BenchProp[]): void {
    const ids = new Set(props.map((prop) => prop.id));
    for (const [id, visual] of this.visuals) {
      if (!ids.has(id)) {
        this.root.remove(visual.root);
        visual.light?.dispose();
        this.visuals.delete(id);
      }
    }
    for (const prop of props) {
      let visual = this.visuals.get(prop.id);
      if (visual && visual.kind !== prop.kind) {
        this.root.remove(visual.root);
        visual = undefined;
      }
      if (!visual) {
        visual = this.build(prop.kind);
        this.visuals.set(prop.id, visual);
        this.root.add(visual.root);
      }
      visual.root.position.set(prop.position.x, prop.position.y, prop.position.z);
      // The shade below something that hovers stays on the bench and tells how high it is.
      visual.shadow.position.y = 0.3 - prop.position.y;
      visual.shadow.visible = prop.position.y > 1 && prop.kind !== 'lamp';
      visual.shadow.scale.setScalar(1 / (1 + prop.position.y / 160));
      visual.frame.visible = prop.selected === true;
      visual.frame.position.y = 0.4 - prop.position.y;
      visual.setStrength(prop.strength);
    }
    this.props = props;
  }

  /** The thing the ray meets first. */
  pick(ray: Ray): PropPick | null {
    let nearest: PropPick | null = null;
    for (const prop of this.props) {
      const bounds = this.boundsOf(prop.id, this.box);
      if (!bounds) continue;
      const point = ray.intersectBox(bounds, this.hit);
      if (!point) continue;
      const distance = point.distanceTo(ray.origin);
      if (!nearest || distance < nearest.distance) nearest = { id: prop.id, distance, point: point.clone() };
    }
    return nearest;
  }

  get(id: string): BenchProp | null {
    return this.props.find((prop) => prop.id === id) ?? null;
  }

  /** Space of one thing on the bench. */
  boundsOf(id: string, target: Box3 = new Box3()): Box3 | null {
    const visual = this.visuals.get(id);
    if (!visual) return null;
    const { position } = visual.root;
    const { size } = visual;
    target.min.set(position.x - size.x / 2, position.y, position.z - size.z / 2);
    target.max.set(position.x + size.x / 2, position.y + size.y, position.z + size.z / 2);
    return target;
  }

  setShadows(shadows: boolean): void {
    this.shadows = shadows;
    for (const visual of this.visuals.values()) {
      visual.root.traverse((object) => {
        if (object instanceof Mesh && object.userData.solid === true) object.castShadow = shadows;
      });
    }
  }

  dispose(): void {
    this.set([]);
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.root.removeFromParent();
  }

  private build(kind: PropKind): PropVisual {
    const root = new Group();
    const solid = (geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh => {
      this.geometries.push(geometry);
      if (!this.materials.includes(material)) this.materials.push(material);
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = this.shadows;
      mesh.userData.solid = true;
      root.add(mesh);
      return mesh;
    };
    const matte = (color: string, roughness = 0.62, metalness = 0): MeshStandardMaterial => new MeshStandardMaterial({ color, roughness, metalness });
    let size: Vector3;
    let light: PointLight | null = null;
    let setStrength: (strength: number) => void = () => undefined;

    switch (kind) {
      case 'lamp': {
        size = new Vector3(56, 44, 56);
        const metal = matte('#c79a6b', 0.38, 0.55);
        const dark = matte('#2b2c30', 0.5, 0.3);
        const shade = solid(new LatheGeometry([new Vector2(9, 44), new Vector2(14, 42), new Vector2(28, 8), new Vector2(26.8, 8), new Vector2(12.6, 41)], 40), metal);
        (shade.material as MeshStandardMaterial).side = 2;
        const glass = new MeshStandardMaterial({ color: '#fff3d6', emissive: new Color('#ffd9a0'), emissiveIntensity: 1, roughness: 0.4 });
        const bulb = solid(new SphereGeometry(9, 24, 18), glass, 0, 13, 0);
        bulb.castShadow = false;
        // A thin stand behind the shade carries it; it follows the height of the lamp.
        const stand = solid(new CylinderGeometry(1.6, 1.6, 1, 14), dark, 0, 0, -44);
        const arm = solid(new CylinderGeometry(1.6, 1.6, 44, 14), dark, 0, 42, -22);
        arm.rotation.x = Math.PI / 2;
        const foot = solid(new CylinderGeometry(24, 26, 5, 36), dark, 0, 0, -44);
        // The cone of light is only hinted at: too much of it would hide the circuit.
        const beamMaterial = new MeshBasicMaterial({ color: '#ffe2b0', transparent: true, opacity: 0.05, depthWrite: false, fog: false });
        const beam = solid(new ConeGeometry(1, 1, 40, 1, true), beamMaterial);
        beam.castShadow = false;
        beam.receiveShadow = false;
        beam.userData.solid = false;
        light = new PointLight('#ffdca8', 0, 0, 2);
        light.position.set(0, 4, 0);
        root.add(light);
        const lampLight = light;
        setStrength = (strength) => {
          const height = root.position.y;
          stand.scale.y = height + 43;
          stand.position.y = (43 - height) / 2;
          foot.position.y = 2.5 - height;
          beam.scale.set(26 + height * 0.55, Math.max(1, height + 8), 26 + height * 0.55);
          beam.position.y = (8 - height) / 2;
          beamMaterial.opacity = 0.06 * strength;
          glass.emissiveIntensity = 0.05 + 2.4 * strength;
          lampLight.intensity = LAMP_LIGHT * strength;
        };
        break;
      }
      case 'candle': {
        size = new Vector3(22, 62, 22);
        solid(new CylinderGeometry(11, 11, 42, 32), matte('#efe6d2', 0.55), 0, 21, 0);
        solid(new CylinderGeometry(0.6, 0.6, 6, 8), matte('#2a2622'), 0, 44, 0);
        const outer = new MeshBasicMaterial({ color: '#ff9a3c', transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false, fog: false });
        const inner = new MeshBasicMaterial({ color: '#fff1b8', toneMapped: false, fog: false });
        const profile = (scale: number): Vector2[] => [0, 0.12, 0.3, 0.55, 0.8, 1].map((share, index) => new Vector2([0, 0.62, 1, 0.72, 0.3, 0][index]! * 4.2 * scale, share * 17 * scale));
        const flames = [solid(new LatheGeometry(profile(1), 20), outer, 0, 44.5, 0), solid(new LatheGeometry(profile(0.5), 16), inner, 0, 45, 0)];
        for (const flame of flames) {
          flame.castShadow = false;
          flame.receiveShadow = false;
          flame.userData.solid = false;
        }
        light = new PointLight('#ffb35c', 0, 0, 2);
        light.position.set(0, 58, 0);
        root.add(light);
        const flameLight = light;
        setStrength = (strength) => {
          for (const flame of flames) {
            flame.visible = strength > 0.01;
            flame.scale.setScalar(0.45 + 0.55 * strength);
          }
          flameLight.intensity = CANDLE_LIGHT * strength;
        };
        break;
      }
      case 'mug': {
        size = new Vector3(44, 48, 44);
        const glaze = matte('#e9e6df', 0.28);
        const cup = solid(new LatheGeometry([new Vector2(0, 0), new Vector2(19, 0), new Vector2(21.5, 3), new Vector2(21.5, 48), new Vector2(19.5, 48), new Vector2(19.5, 4)], 44), glaze);
        (cup.material as MeshStandardMaterial).side = 2;
        const handle = solid(new TorusGeometry(11, 3, 14, 28, Math.PI), glaze, 20, 25, 0);
        handle.rotation.z = -Math.PI / 2;
        const drink = matte('#5b3420', 0.18);
        const surface = solid(new CylinderGeometry(19.4, 19.4, 0.6, 40), drink, 0, 42, 0);
        surface.castShadow = false;
        // Red band for hot, blue for cold: the one thing that cannot be seen on a real mug.
        const band = matte('#c0392b', 0.4);
        solid(new CylinderGeometry(21.8, 21.8, 7, 44, 1, true), band, 0, 14, 0);
        const [cold, warm, hot] = [new Color('#3d7fc4'), new Color('#d8b26a'), new Color('#c9402f')];
        setStrength = (strength) => {
          band.color.copy(strength < 0.25 ? cold : warm).lerp(strength < 0.25 ? warm : hot, strength < 0.25 ? strength * 4 : (strength - 0.25) / 0.75);
        };
        break;
      }
      case 'box': {
        size = new Vector3(70, 60, 18);
        const body = matte('#a98a63', 0.85);
        solid(new BoxGeometry(70, 60, 18), body, 0, 30, 0);
        const stripe = matte('#e0c9a4', 0.8);
        solid(new BoxGeometry(70.4, 8, 18.4), stripe, 0, 30, 0);
        break;
      }
      case 'hand': {
        size = new Vector3(74, 22, 110);
        const skin = matte('#d9a583', 0.7);
        // The palm is made of round bars side by side, so that nothing has a hard edge.
        for (const [index, x] of [-14, -3, 8, 19].entries()) {
          const bar = solid(new CapsuleGeometry(7.4, 38, 8, 16), skin, x, 10, 24);
          bar.rotation.x = Math.PI / 2;
          const lengths = [34, 40, 36, 26];
          const finger = solid(new CapsuleGeometry(5.6 - index * 0.3, lengths[index]!, 8, 16), skin, x * 1.12, 10, -8 - lengths[index]! / 2);
          finger.rotation.x = Math.PI / 2;
        }
        const thumb = solid(new CapsuleGeometry(6, 26, 8, 16), skin, -26, 9, 10);
        thumb.rotation.set(Math.PI / 2, 0, -0.65);
        const wrist = solid(new CapsuleGeometry(13, 16, 8, 18), skin, 3, 11, 42);
        wrist.rotation.x = Math.PI / 2;
        wrist.scale.set(1.35, 1, 0.75);
        break;
      }
      case 'magnet': {
        size = new Vector3(14, 14, 14);
        const [red, blue] = [matte('#c8372d', 0.4, 0.1), matte('#2f62b5', 0.4, 0.1)];
        const [upper, lower] = [solid(new CylinderGeometry(7, 7, 7, 32), red, 0, 10.5, 0), solid(new CylinderGeometry(7, 7, 7, 32), blue, 0, 3.5, 0)];
        setStrength = (strength) => {
          upper.position.y = strength >= 0 ? 10.5 : 3.5;
          lower.position.y = strength >= 0 ? 3.5 : 10.5;
        };
        break;
      }
    }

    const shadowMaterial = new MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.28, depthWrite: false, fog: false });
    const shadow = new Mesh(new CylinderGeometry(0.5, 0.5, 0.1, 40), shadowMaterial);
    shadow.geometry.scale(size.x, 1, size.z);
    const frameMaterial = new MeshBasicMaterial({ color: '#6fb1ff', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, fog: false });
    const frame = new Mesh(new TorusGeometry(Math.hypot(size.x, size.z) / 2 + 5, 0.7, 8, 72), frameMaterial);
    frame.rotation.x = Math.PI / 2;
    this.geometries.push(shadow.geometry, frame.geometry);
    this.materials.push(shadowMaterial, frameMaterial);
    root.add(shadow, frame);
    return { kind, root, size, shadow, frame, light, setStrength };
  }
}
