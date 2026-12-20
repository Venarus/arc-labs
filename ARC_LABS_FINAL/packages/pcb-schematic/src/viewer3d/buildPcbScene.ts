/**
 * Builds the Three.js representation of the PCB document.
 *
 * Scene units are millimetres. world.x = pcb.x, world.z = pcb.y, +Y up; the
 * bottom surface of the board is at y = 0 and the top surface at y = thickness
 * (see src/geometry/transform.ts). Everything is generated from the same
 * flattened board that DRC and the exporters use, so the picture cannot drift
 * away from the document.
 *
 * Component bodies are PROCEDURAL PLACEHOLDERS (userData.placeholder = true)
 * sized from the footprint's body description. Real GLB assets from
 * @notreda/components are attached later by `Pcb3DView.loadModels`.
 */
import * as THREE from 'three';
import type { FootprintLibrary } from '../footprints/registry';
import type { FootprintDefinition } from '../footprints/types';
import { shapeToPolygon, type RShape } from '../geometry/shapes';
import { modelPlacement } from '../geometry/transform';
import { MM_PER_METER } from '../shared/units';
import { copperLayerBit } from '../layers/layers';
import type { FlatPad, FlatPcb } from '../pcb/flatten';
import { layerStrokes, type Stroke } from '../pcb/silk';
import type { BoardSide, PcbFootprintInstance, Project, Vec2, Vec3 } from '../shared/types';

export type ViewerQuality = 'low' | 'medium' | 'high';

export interface PcbSceneOptions {
  quality?: ViewerQuality;
  /** Solder mask colour (default green). */
  maskColor?: number;
  /** Surface finish of exposed pads. */
  finish?: 'gold' | 'tin';
  showComponents?: boolean;
}

export interface ModelSlot {
  footprintInstanceId: string;
  definition: FootprintDefinition;
  instance: PcbFootprintInstance;
  /** Group positioned at the footprint origin; children are in footprint-local model space. */
  anchor: THREE.Group;
  placeholder: THREE.Object3D | null;
}

/**
 * A GLB asset for one footprint instance together with the placement of that particular asset.
 * A component library whose models have their own origin and orientation (for example the
 * models of @notreda/components, which are built for the 3D workspace) states here how the
 * asset sits on the footprint; without it `FootprintDefinition.model` is used.
 */
export interface ModelPlacement {
  url: string;
  /** Translation of the asset origin from the footprint origin, millimetres (x, height, y). */
  offset?: Vec3;
  /** Extra rotation in degrees (XYZ). */
  rotation?: Vec3;
  scale?: number;
}

/** What a host returns for a footprint instance: a URL, a URL with its placement, or null for the placeholder. */
export type ModelResolution = string | ModelPlacement | null;

export interface PcbSceneResult {
  group: THREE.Group;
  slots: ModelSlot[];
  stats: { meshes: number; triangles: number; placeholders: number; holes: number };
  /** Board bounding box in scene millimetres. */
  bounds: THREE.Box3;
  dispose(): void;
}

const NM = 1e-6;

/** Accumulates flat, horizontal triangles and turns them into one BufferGeometry. */
class FlatMeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];

  get empty(): boolean {
    return this.indices.length === 0;
  }

  /** Convex polygon given as a flat [x, z, ...] array in millimetres. */
  addConvex(flat: readonly number[], y: number, up: boolean): void {
    const count = flat.length >> 1;
    if (count < 3) {
      return;
    }
    const base = this.positions.length / 3;
    for (let index = 0; index < count; index += 1) {
      this.positions.push(flat[index * 2] as number, y, flat[index * 2 + 1] as number);
      this.normals.push(0, up ? 1 : -1, 0);
    }
    // Decide the winding from the signed area so both orientations work.
    let area = 0;
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count;
      area += (flat[index * 2] as number) * (flat[next * 2 + 1] as number) - (flat[next * 2] as number) * (flat[index * 2 + 1] as number);
    }
    // (B-A) x (C-A) of a triangle with positive shoelace area in (x, z) points to -Y,
    // so its front face looks down.
    const frontUp = area < 0;
    for (let index = 1; index + 1 < count; index += 1) {
      if (frontUp === up) {
        this.indices.push(base, base + index, base + index + 1);
      } else {
        this.indices.push(base, base + index + 1, base + index);
      }
    }
  }

  /** Stroke with square ends (silkscreen). */
  addStroke(stroke: Stroke, y: number, up: boolean): void {
    const dx = stroke.x2 - stroke.x1;
    const dy = stroke.y2 - stroke.y1;
    const length = Math.hypot(dx, dy);
    const half = stroke.width / 2;
    if (length === 0) {
      this.addConvex(
        [stroke.x1 - half, stroke.y1 - half, stroke.x1 + half, stroke.y1 - half, stroke.x1 + half, stroke.y1 + half, stroke.x1 - half, stroke.y1 + half],
        y,
        up,
      );
      return;
    }
    const ux = (dx / length) * half;
    const uy = (dy / length) * half;
    this.addConvex(
      [
        stroke.x1 - ux + uy,
        stroke.y1 - uy - ux,
        stroke.x2 + ux + uy,
        stroke.y2 + uy - ux,
        stroke.x2 + ux - uy,
        stroke.y2 + uy + ux,
        stroke.x1 - ux - uy,
        stroke.y1 - uy + ux,
      ],
      y,
      up,
    );
  }

  /** Polygon with holes, triangulated by Three's earcut. Rings are millimetre points. */
  addPolygon(outer: readonly Vec2[], holes: ReadonlyArray<readonly Vec2[]>, y: number, up: boolean): void {
    if (outer.length < 3) {
      return;
    }
    const contour = outer.map((point) => new THREE.Vector2(point.x, point.y));
    const holeContours = holes.filter((hole) => hole.length >= 3).map((hole) => hole.map((point) => new THREE.Vector2(point.x, point.y)));
    const faces = THREE.ShapeUtils.triangulateShape(contour, holeContours);
    const all = [...contour, ...holeContours.flat()];
    const base = this.positions.length / 3;
    for (const point of all) {
      this.positions.push(point.x, y, point.y);
      this.normals.push(0, up ? 1 : -1, 0);
    }
    for (const face of faces) {
      const a = all[face[0] as number] as THREE.Vector2;
      const b = all[face[1] as number] as THREE.Vector2;
      const c = all[face[2] as number] as THREE.Vector2;
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      const frontUp = area < 0;
      if (frontUp === up) {
        this.indices.push(base + (face[0] as number), base + (face[1] as number), base + (face[2] as number));
      } else {
        this.indices.push(base + (face[0] as number), base + (face[2] as number), base + (face[1] as number));
      }
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setIndex(this.indices);
    return geometry;
  }

  get triangleCount(): number {
    return this.indices.length / 3;
  }
}

function circlePoints(cx: number, cy: number, radius: number, segments: number): Vec2[] {
  const points: Vec2[] = [];
  for (let index = 0; index < segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    points.push({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  }
  return points;
}

function shapePolygonMm(shape: RShape, errorNm: number): number[] {
  return shapeToPolygon(shape, errorNm, 'inside').map((value) => value * NM);
}

function flatToPoints(flat: readonly number[]): Vec2[] {
  const points: Vec2[] = [];
  for (let index = 0; index + 1 < flat.length; index += 2) {
    points.push({ x: flat[index] as number, y: flat[index + 1] as number });
  }
  return points;
}

interface PlaceholderMaterials {
  body: THREE.Material;
  metal: THREE.Material;
  lens: THREE.Material;
  /** The green plastic of a PCB terminal block. */
  terminal: THREE.Material;
}

/** X positions of the numbered pads of a single-row part, one per pad number. */
function poleOffsets(definition: FootprintDefinition): number[] {
  const seen = new Set<string>();
  const offsets: number[] = [];
  for (const pad of definition.pads) {
    if (pad.number !== '' && !seen.has(pad.number)) {
      seen.add(pad.number);
      offsets.push(pad.x);
    }
  }
  return offsets;
}

function placeholderBody(definition: FootprintDefinition, materials: PlaceholderMaterials): THREE.Object3D | null {
  const { body } = definition;
  if (body.shape === 'none' || body.height <= 0) {
    return null;
  }
  const standoff = body.standoff ?? 0;
  const height = Math.max(0.1, body.height - standoff);
  const offsetX = body.offsetX ?? 0;
  const offsetZ = body.offsetY ?? 0;
  let mesh: THREE.Mesh;
  switch (body.shape) {
    case 'terminal_block': {
      // A screw terminal as it is known from the bench: a green block whose front half is lower
      // and has the wire entries, with a screw per pole in the higher back half.
      const group = new THREE.Group();
      const lower = height * 0.62;
      const front = new THREE.Mesh(new THREE.BoxGeometry(body.width, lower, body.length), materials.terminal);
      front.position.set(offsetX, standoff + lower / 2, offsetZ);
      const backDepth = body.length * 0.56;
      const back = new THREE.Mesh(new THREE.BoxGeometry(body.width, height - lower, backDepth), materials.terminal);
      back.position.set(offsetX, standoff + lower + (height - lower) / 2, offsetZ - (body.length - backDepth) / 2);
      group.add(front, back);
      for (const x of poleOffsets(definition)) {
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.5, 18), materials.metal);
        screw.position.set(x, standoff + height + 0.05, offsetZ - (body.length - backDepth) / 2);
        const slot = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.45), materials.body);
        slot.position.set(x, standoff + height + 0.3, offsetZ - (body.length - backDepth) / 2);
        const entry = new THREE.Mesh(new THREE.BoxGeometry(2.8, lower * 0.5, 0.5), materials.body);
        entry.position.set(x, standoff + lower * 0.45, offsetZ + body.length / 2 - 0.2);
        group.add(screw, slot, entry);
      }
      group.userData.placeholder = true;
      group.name = `placeholder:${definition.id}`;
      return group;
    }
    case 'header': {
      // A pin header: the black strip that spaces the pins, and the pins standing in it.
      const group = new THREE.Group();
      const strip = Math.min(2.5, height);
      const base = new THREE.Mesh(new THREE.BoxGeometry(body.width, strip, body.length), materials.body);
      base.position.set(offsetX, standoff + strip / 2, offsetZ);
      group.add(base);
      for (const x of poleOffsets(definition)) {
        const pin = new THREE.Mesh(new THREE.BoxGeometry(0.64, height, 0.64), materials.metal);
        pin.position.set(x, standoff + height / 2, offsetZ);
        group.add(pin);
      }
      group.userData.placeholder = true;
      group.name = `placeholder:${definition.id}`;
      return group;
    }
    case 'cylinder_vertical':
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(body.width / 2, body.width / 2, height, 24), materials.body);
      mesh.position.set(offsetX, standoff + height / 2, offsetZ);
      break;
    case 'led': {
      const radius = body.width / 2 - 0.4;
      const group = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(body.width / 2, body.width / 2, 1, 24), materials.lens);
      base.position.set(offsetX, standoff + 0.5, offsetZ);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, Math.max(0.1, height - 1 - radius), 24), materials.lens);
      barrel.position.set(offsetX, standoff + 1 + Math.max(0.1, height - 1 - radius) / 2, offsetZ);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), materials.lens);
      dome.position.set(offsetX, standoff + Math.max(1.1, height - radius), offsetZ);
      group.add(base, barrel, dome);
      group.userData.placeholder = true;
      group.name = `placeholder:${definition.id}`;
      return group;
    }
    case 'cylinder_axial': {
      const radius = body.length / 2;
      const geometry = new THREE.CylinderGeometry(radius, radius, body.width, 20);
      geometry.rotateZ(Math.PI / 2);
      mesh = new THREE.Mesh(geometry, materials.body);
      mesh.position.set(offsetX, standoff + radius + 0.2, offsetZ);
      break;
    }
    default:
      mesh = new THREE.Mesh(new THREE.BoxGeometry(body.width, height, body.length), materials.body);
      mesh.position.set(offsetX, standoff + height / 2, offsetZ);
      break;
  }
  mesh.userData.placeholder = true;
  mesh.name = `placeholder:${definition.id}`;
  return mesh;
}

export function buildPcbScene(project: Project, flat: FlatPcb, footprints: FootprintLibrary, options: PcbSceneOptions = {}): PcbSceneResult {
  const quality = options.quality ?? 'medium';
  const segments = quality === 'low' ? 10 : quality === 'medium' ? 18 : 32;
  const arcError = quality === 'low' ? 40_000 : quality === 'medium' ? 15_000 : 5_000;
  const { pcb } = project;
  const thickness = pcb.board.thickness;
  const group = new THREE.Group();
  group.name = 'notreda-pcb';
  const disposables: Array<{ dispose(): void }> = [];
  const maskColor = new THREE.Color(options.maskColor ?? 0x17502f);
  const stats = { meshes: 0, triangles: 0, placeholders: 0, holes: 0 };
  const material = <T extends THREE.Material>(value: T): T => {
    disposables.push(value);
    return value;
  };
  const maskMaterial = material(new THREE.MeshStandardMaterial({ color: maskColor, roughness: 0.55, metalness: 0.05 }));
  const edgeMaterial = material(new THREE.MeshStandardMaterial({ color: 0x8a7a4a, roughness: 0.8, metalness: 0 }));
  const traceMaterial = material(
    new THREE.MeshStandardMaterial({ color: maskColor.clone().lerp(new THREE.Color(0x8fd3a0), 0.38), roughness: 0.5, metalness: 0.1 }),
  );
  const padMaterial = material(
    new THREE.MeshStandardMaterial({ color: options.finish === 'tin' ? 0xc9ccd1 : 0xd4af4c, roughness: 0.32, metalness: 0.9, side: THREE.DoubleSide }),
  );
  const silkMaterial = material(new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.9, metalness: 0 }));
  const bodyMaterial = material(new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.75, metalness: 0.05 }));
  const lensMaterial = material(new THREE.MeshStandardMaterial({ color: 0xc23b3b, roughness: 0.25, metalness: 0, transparent: true, opacity: 0.82 }));
  const terminalMaterial = material(new THREE.MeshStandardMaterial({ color: 0x3d8f63, roughness: 0.62, metalness: 0.02 }));
  const add = (geometry: THREE.BufferGeometry, meshMaterial: THREE.Material | THREE.Material[], name: string): THREE.Mesh => {
    disposables.push(geometry);
    const mesh = new THREE.Mesh(geometry, meshMaterial);
    mesh.name = name;
    group.add(mesh);
    stats.meshes += 1;
    stats.triangles += geometry.index ? geometry.index.count / 3 : (geometry.getAttribute('position')?.count ?? 0) / 3;
    return mesh;
  };

  // --- board body with real holes -------------------------------------------------
  if (pcb.board.outline.length >= 3) {
    const shape = new THREE.Shape(pcb.board.outline.map((point) => new THREE.Vector2(point.x, point.y)));
    for (const cutout of pcb.board.cutouts) {
      if (cutout.points.length >= 3) {
        shape.holes.push(new THREE.Path(cutout.points.map((point) => new THREE.Vector2(point.x, point.y))));
      }
    }
    for (const item of flat.items) {
      if (item.kind === 'track' || item.kind === 'zone' || !item.drill) {
        continue;
      }
      if (item.kind === 'via' && quality === 'low') {
        continue;
      }
      const radius = (item.drill.diameter * NM) / 2;
      shape.holes.push(new THREE.Path(circlePoints(item.drill.x * NM, item.drill.y * NM, radius, segments).map((point) => new THREE.Vector2(point.x, point.y))));
      stats.holes += 1;
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: segments });
    geometry.rotateX(Math.PI / 2);
    geometry.translate(0, thickness, 0);
    add(geometry, [maskMaterial, edgeMaterial], 'board');
  }

  // --- copper, pads, silkscreen ------------------------------------------------------
  const sides: Array<{ side: BoardSide; layer: 'top_copper' | 'bottom_copper'; base: number; direction: number }> = [
    { side: 'top', layer: 'top_copper', base: thickness, direction: 1 },
    { side: 'bottom', layer: 'bottom_copper', base: 0, direction: -1 },
  ];
  const barrels: THREE.BufferGeometry[] = [];
  for (const { side, layer, base, direction } of sides) {
    const up = direction > 0;
    const hasLayer = flat.copperLayers.includes(layer);
    const bit = copperLayerBit(layer);
    const traces = new FlatMeshBuilder();
    const pads = new FlatMeshBuilder();
    const silk = new FlatMeshBuilder();
    if (hasLayer) {
      for (const zone of pcb.zones) {
        if (zone.layer !== layer || !zone.fill) {
          continue;
        }
        for (const polygon of zone.fill.polygons) {
          traces.addPolygon(polygon.outer, polygon.holes, base + direction * 0.012, up);
        }
      }
      for (const track of flat.tracks) {
        if (track.layer === layer) {
          traces.addConvex(shapePolygonMm(track.shape, arcError), base + direction * 0.02, up);
        }
      }
      for (const via of flat.vias) {
        const ring = circlePoints(via.drill.x * NM, via.drill.y * NM, via.via.diameter / 2, segments);
        const hole = circlePoints(via.drill.x * NM, via.drill.y * NM, via.via.drill / 2, segments);
        traces.addPolygon(ring, [hole], base + direction * 0.022, up);
      }
    }
    for (const pad of flat.pads) {
      if (!pad.shape || (pad.layerMask & bit) === 0) {
        continue;
      }
      addPad(pads, pad, base + direction * 0.03, up, arcError, segments);
    }
    for (const hole of flat.holes) {
      if (hole.shape) {
        const ring = circlePoints(hole.drill.x * NM, hole.drill.y * NM, hole.hole.padDiameter / 2, segments);
        const inner = circlePoints(hole.drill.x * NM, hole.drill.y * NM, hole.hole.diameter / 2, segments);
        pads.addPolygon(ring, [inner], base + direction * 0.03, up);
      }
    }
    for (const stroke of layerStrokes(project, footprints, 'silk', side)) {
      silk.addStroke(stroke, base + direction * 0.04, up);
    }
    if (!traces.empty) {
      add(traces.build(), traceMaterial, `copper-${side}`);
    }
    if (!pads.empty) {
      add(pads.build(), padMaterial, `pads-${side}`);
    }
    if (!silk.empty) {
      add(silk.build(), silkMaterial, `silk-${side}`);
    }
  }
  // Plated barrels (one merged geometry).
  if (quality !== 'low') {
    for (const item of flat.items) {
      if (item.kind === 'track' || item.kind === 'zone' || !item.drill || !item.drill.plated) {
        continue;
      }
      const geometry = new THREE.CylinderGeometry((item.drill.diameter * NM) / 2, (item.drill.diameter * NM) / 2, thickness + 0.06, Math.max(8, segments / 2), 1, true);
      geometry.translate(item.drill.x * NM, thickness / 2, item.drill.y * NM);
      barrels.push(geometry);
    }
    if (barrels.length > 0) {
      const merged = mergeIndexed(barrels);
      for (const geometry of barrels) {
        geometry.dispose();
      }
      add(merged, padMaterial, 'barrels');
    }
  }

  // --- components -------------------------------------------------------------------------
  const slots: ModelSlot[] = [];
  if (options.showComponents ?? true) {
    for (const instance of pcb.footprints) {
      const definition = flat.footprintDefinitions.get(instance.id);
      if (!definition) {
        continue;
      }
      const placement = modelPlacement(instance, thickness);
      const anchor = new THREE.Group();
      anchor.name = `footprint:${instance.id}`;
      anchor.position.set(placement.position.x, placement.position.y, placement.position.z);
      anchor.rotation.set(0, placement.rotationY, placement.rotationZ, 'YXZ');
      const placeholder = placeholderBody(definition, { body: bodyMaterial, metal: padMaterial, lens: lensMaterial, terminal: terminalMaterial });
      if (placeholder) {
        anchor.add(placeholder);
        stats.placeholders += 1;
        placeholder.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            disposables.push(child.geometry as THREE.BufferGeometry);
          }
        });
      }
      group.add(anchor);
      slots.push({ footprintInstanceId: instance.id, definition, instance, anchor, placeholder });
    }
  }

  const bounds = new THREE.Box3();
  if (flat.boardBBox) {
    bounds.set(
      new THREE.Vector3(flat.boardBBox.minX * NM, 0, flat.boardBBox.minY * NM),
      new THREE.Vector3(flat.boardBBox.maxX * NM, thickness, flat.boardBBox.maxY * NM),
    );
  } else {
    bounds.setFromObject(group);
  }
  return {
    group,
    slots,
    stats,
    bounds,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
      disposables.length = 0;
      group.clear();
    },
  };
}

/**
 * Puts a loaded GLB scene into a model slot and removes the procedural placeholder.
 *
 * The asset is in metres with +Y up, +X = footprint +X and +Z = footprint +Y, its
 * origin on the footprint origin at the board surface. The slot's anchor already
 * carries the board position, rotation and side of the footprint, so the model
 * only needs the metres -> millimetres scale and the optional per-footprint
 * offset / rotation / scale of `FootprintDefinition.model`.
 * The template is cloned; geometries and materials stay shared with it.
 */
export function attachModel(slot: ModelSlot, template: THREE.Object3D, placement?: Omit<ModelPlacement, 'url'>): THREE.Object3D {
  const model = template.clone(true);
  const reference = placement ?? slot.definition.model;
  model.scale.setScalar(MM_PER_METER * (reference?.scale ?? 1));
  if (reference?.offset) {
    model.position.set(reference.offset.x, reference.offset.y, reference.offset.z);
  }
  if (reference?.rotation) {
    model.rotation.set(
      THREE.MathUtils.degToRad(reference.rotation.x),
      THREE.MathUtils.degToRad(reference.rotation.y),
      THREE.MathUtils.degToRad(reference.rotation.z),
    );
  }
  model.userData.placeholder = false;
  slot.placeholder?.removeFromParent();
  slot.anchor.add(model);
  return model;
}

function addPad(builder: FlatMeshBuilder, pad: FlatPad, y: number, up: boolean, arcError: number, segments: number): void {
  if (!pad.shape) {
    return;
  }
  const outline = shapeToPolygon(pad.shape, arcError, 'inside').map((value) => value * NM);
  if (pad.drill && !pad.drill.slot) {
    const hole = circlePoints(pad.drill.x * NM, pad.drill.y * NM, (pad.drill.diameter * NM) / 2, segments);
    builder.addPolygon(flatToPoints(outline), [hole], y, up);
  } else {
    builder.addConvex(outline, y, up);
  }
}

/** Minimal merge of indexed geometries that share the position + normal layout. */
function mergeIndexed(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const geometry of geometries) {
    const base = positions.length / 3;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    for (let index = 0; index < position.count; index += 1) {
      positions.push(position.getX(index), position.getY(index), position.getZ(index));
      normals.push(normal.getX(index), normal.getY(index), normal.getZ(index));
    }
    const sourceIndex = geometry.getIndex();
    if (sourceIndex) {
      for (let index = 0; index < sourceIndex.count; index += 1) {
        indices.push(base + sourceIndex.getX(index));
      }
    }
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setIndex(indices);
  return merged;
}
