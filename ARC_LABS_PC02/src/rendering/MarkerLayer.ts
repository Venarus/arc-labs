import { DoubleSide, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, SphereGeometry, Vector3 } from 'three';
import type { BufferGeometry, Object3D } from 'three';
import type { CameraController } from '../camera/CameraController';
import { LAB_COLORS } from './LabEnvironment';

/**
 * Small screen-space-sized markers drawn on top of the scene: rings around connection points
 * (compatible / incompatible / selected) and round handles for wire editing.
 */

export type MarkerTone = 'ok' | 'bad' | 'accent' | 'neutral' | 'muted';
export type MarkerShape = 'ring' | 'dot';

export interface Marker {
  position: Vector3;
  /** Axis the ring faces. Defaults to +Y. Ignored for dots. */
  normal?: Vector3;
  tone: MarkerTone;
  shape: MarkerShape;
  /** Radius in CSS pixels. */
  radiusPx: number;
  /** Smallest radius in millimetres regardless of zoom. */
  minRadius?: number;
}

const TONE_COLORS: Readonly<Record<MarkerTone, { color: string; opacity: number }>> = {
  ok: { color: LAB_COLORS.ok, opacity: 0.95 },
  bad: { color: LAB_COLORS.bad, opacity: 0.95 },
  accent: { color: LAB_COLORS.accent, opacity: 0.95 },
  neutral: { color: '#f2f4f7', opacity: 0.95 },
  muted: { color: '#aeb8c4', opacity: 0.55 },
};

const Z_AXIS = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);

export class MarkerLayer {
  private readonly ringGeometry: BufferGeometry = new RingGeometry(0.62, 1, 28);
  private readonly dotGeometry: BufferGeometry = new SphereGeometry(1, 14, 10);
  private readonly materials = new Map<MarkerTone, MeshBasicMaterial>();
  private readonly meshes: Mesh[] = [];
  private markers: Marker[] = [];
  private readonly quaternion = new Quaternion();

  constructor(private readonly parent: Object3D) {}

  private materialFor(tone: MarkerTone): MeshBasicMaterial {
    let material = this.materials.get(tone);
    if (!material) {
      const { color, opacity } = TONE_COLORS[tone];
      material = new MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        fog: false,
      });
      this.materials.set(tone, material);
    }
    return material;
  }

  /** Replaces all markers. Positions are copied. */
  setMarkers(markers: readonly Marker[]): void {
    this.markers = markers.map((marker) => {
      const copy: Marker = { ...marker, position: marker.position.clone() };
      if (marker.normal) {
        copy.normal = marker.normal.clone();
      }
      return copy;
    });
    while (this.meshes.length < this.markers.length) {
      const mesh = new Mesh(this.ringGeometry, this.materialFor('neutral'));
      mesh.renderOrder = 30;
      mesh.frustumCulled = false;
      this.parent.add(mesh);
      this.meshes.push(mesh);
    }
    this.meshes.forEach((mesh, index) => {
      const marker = this.markers[index];
      mesh.visible = marker !== undefined;
      if (marker) {
        mesh.geometry = marker.shape === 'ring' ? this.ringGeometry : this.dotGeometry;
        mesh.material = this.materialFor(marker.tone);
        mesh.position.copy(marker.position);
        if (marker.shape === 'ring') {
          this.quaternion.setFromUnitVectors(Z_AXIS, marker.normal ?? UP);
          mesh.quaternion.copy(this.quaternion);
        } else {
          mesh.quaternion.identity();
        }
      }
    });
  }

  get count(): number {
    return this.markers.length;
  }

  /** Keeps markers at a constant size on screen. Call before rendering. */
  update(camera: CameraController): void {
    this.markers.forEach((marker, index) => {
      const mesh = this.meshes[index] as Mesh;
      const radius = Math.max(marker.minRadius ?? 0, marker.radiusPx * camera.worldUnitsPerPixel(marker.position));
      mesh.scale.setScalar(radius);
    });
  }

  /** World radius a marker currently has, used for picking handles. */
  worldRadius(index: number, camera: CameraController): number {
    const marker = this.markers[index];
    if (!marker) {
      return 0;
    }
    return Math.max(marker.minRadius ?? 0, marker.radiusPx * camera.worldUnitsPerPixel(marker.position));
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      this.parent.remove(mesh);
    }
    this.meshes.length = 0;
    this.markers = [];
    this.ringGeometry.dispose();
    this.dotGeometry.dispose();
    for (const material of this.materials.values()) {
      material.dispose();
    }
    this.materials.clear();
  }
}
