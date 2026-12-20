import { BackSide, BoxGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, Scene, Vector3 } from 'three';

/**
 * The surroundings that the parts on the bench reflect: a small photo studio.
 *
 * Nothing of it is ever seen directly. It is rendered once into the lighting environment of the
 * scene, where it does two things: it is the soft light that fills the shadows, and it is what
 * metal, glass and glossy plastic mirror. The second is why it is built by hand instead of
 * taking a ready-made room. Electronic parts are small, dark and full of flat faces; under a
 * bright ceiling every flat glossy face - a display, a solder mask, the top of an IC - mirrors
 * that ceiling and turns milky. A studio keeps the walls dark and puts the light into a few
 * soft boxes, so that flat faces stay deep while pins, cans and lenses pick up clear highlights.
 *
 * Soft boxes (directions as seen from the bench, +Y up, the default camera looks from +X/+Z):
 *   key   high in front on the left, the same direction as the key light that casts the shadows
 *   strip a tall, narrow box low on the right: the long highlight on cylinders and pin rows
 *   rim   a wide box high behind the bench: light on upper edges, away from the default mirror
 *         direction of flat faces
 */

interface SoftBox {
  /** Direction from the bench to the middle of the box. */
  direction: readonly [number, number, number];
  width: number;
  height: number;
  /** Radiance of the box; 1 is the white of a lit surface. */
  radiance: number;
  /** Colour temperature of the box as a tint. */
  tint: string;
}

const ROOM_SIZE = 40;
const BOX_DISTANCE = 10;

const SOFT_BOXES: readonly SoftBox[] = [
  { direction: [-0.42, 0.82, 0.38], width: 5.2, height: 5.2, radiance: 6, tint: '#fff4e6' },
  { direction: [0.86, 0.34, 0.38], width: 1.5, height: 7.5, radiance: 3, tint: '#eaf1ff' },
  { direction: [-0.3, 0.88, -0.36], width: 8.5, height: 1.8, radiance: 3.5, tint: '#e6eeff' },
];

/**
 * Radiance of the room itself: a soft ceiling, grey walls and a floor that is darker than the
 * walls but lighter than the bench. The walls are what polished metal mirrors over most of its
 * surface; they are bright enough for tin to read as silver and dark enough for the soft boxes
 * to stand out in it. The floor is what the upright faces of pins mirror when they are seen
 * from above: with a floor as dark as the bench, a row of gold pins would be nearly black.
 */
const ROOM = { ceiling: 0.85, wall: 0.4, floor: 0.15 } as const;

function glow(radiance: number, tint = '#ffffff'): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(radiance), side: DoubleSide });
  material.toneMapped = false;
  return material;
}

/** Builds the studio. Hand `scene` to `PMREMGenerator.fromScene` and dispose the studio afterwards. */
export class StudioEnvironment {
  readonly scene = new Scene();

  constructor() {
    this.scene.name = 'notreda-studio-environment';

    const wall = glow(ROOM.wall);
    wall.side = BackSide;
    const ceiling = glow(ROOM.ceiling);
    ceiling.side = BackSide;
    const floor = glow(ROOM.floor);
    floor.side = BackSide;
    // Material order of a box: +X, -X, +Y, -Y, +Z, -Z.
    const room = new Mesh(new BoxGeometry(ROOM_SIZE, ROOM_SIZE, ROOM_SIZE), [wall, wall, ceiling, floor, wall, wall]);
    this.scene.add(room);

    const centre = new Vector3(0, 0, 0);
    for (const box of SOFT_BOXES) {
      const panel = new Mesh(new PlaneGeometry(box.width, box.height), glow(box.radiance, box.tint));
      panel.position.set(box.direction[0], box.direction[1], box.direction[2]).normalize().multiplyScalar(BOX_DISTANCE);
      panel.lookAt(centre);
      this.scene.add(panel);
    }
  }

  dispose(): void {
    const materials = new Set<MeshBasicMaterial>();
    this.scene.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) {
        return;
      }
      mesh.geometry.dispose();
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        materials.add(material as MeshBasicMaterial);
      }
    });
    for (const material of materials) {
      material.dispose();
    }
  }
}
