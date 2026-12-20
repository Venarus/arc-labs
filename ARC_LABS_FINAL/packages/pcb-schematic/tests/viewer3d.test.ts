/**
 * 3D PCB geometry and GLB asset alignment.
 *
 * These tests run without WebGL: they inspect the Three.js scene graph that the
 * viewer renders (bounding boxes, ray casts, triangle orientation) and load the
 * procedural test asset with Three's own GLTFLoader.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { footprintToBoard, modelPlacement, modelPointToWorld, pcbToWorld, worldToPcb } from '../src/geometry/transform';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { flattenPcb, type FlatPcb } from '../src/pcb/flatten';
import { addCutout, setBoardThickness, setFootprintPlacement } from '../src/pcb/operations';
import type { BoardSide } from '../src/shared/types';
import { MM_PER_METER } from '../src/shared/units';
import { attachModel, buildPcbScene, type PcbSceneOptions, type PcbSceneResult } from '../src/viewer3d/buildPcbScene';
import { isWebglAvailable } from '../src/viewer3d/Pcb3DView';
import { ledCircuit, ROOT } from './helpers';

function sceneOf(b: ProjectBuilder, options: PcbSceneOptions = {}): { flat: FlatPcb; scene: PcbSceneResult } {
  const flat = flattenPcb(b.project, b.footprints, b.symbols);
  const scene = buildPcbScene(b.project, flat, b.footprints, options);
  scene.group.updateMatrixWorld(true);
  return { flat, scene };
}

function mesh(scene: PcbSceneResult, name: string): THREE.Mesh {
  const found = scene.group.getObjectByName(name);
  expect(found, `mesh "${name}"`).toBeInstanceOf(THREE.Mesh);
  return found as THREE.Mesh;
}

function geometryBox(target: THREE.Mesh): THREE.Box3 {
  target.geometry.computeBoundingBox();
  return target.geometry.boundingBox as THREE.Box3;
}

/** Hits of a vertical ray on one mesh; `fromAbove` looks down onto the top side. */
function verticalHits(target: THREE.Mesh, x: number, z: number, fromAbove = true): THREE.Intersection[] {
  const origin = new THREE.Vector3(x, fromAbove ? 50 : -50, z);
  const direction = new THREE.Vector3(0, fromAbove ? -1 : 1, 0);
  return new THREE.Raycaster(origin, direction).intersectObject(target, false);
}

/** Y components of the geometric normals of every non-degenerate triangle of a mesh. */
function triangleNormalsY(target: THREE.Mesh): number[] {
  const position = target.geometry.getAttribute('position');
  const index = target.geometry.getIndex() as THREE.BufferAttribute;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const result: number[] = [];
  for (let offset = 0; offset < index.count; offset += 3) {
    a.fromBufferAttribute(position, index.getX(offset));
    b.fromBufferAttribute(position, index.getX(offset + 1));
    c.fromBufferAttribute(position, index.getX(offset + 2));
    new THREE.Triangle(a, b, c).getNormal(normal);
    if (normal.lengthSq() > 0) {
      result.push(normal.y);
    }
  }
  return result;
}

function twoTimers(sideOfSecond: BoardSide, rotationOfSecond: number): ProjectBuilder {
  const b = new ProjectBuilder('3D test', { idNamespace: 'v' });
  b.place('ne555', 'U1', 60, 60);
  b.place('ne555', 'U2', 140, 60);
  b.board(60, 40);
  b.footprint('U1', 15, 20, 0, 'top');
  b.footprint('U2', 45, 20, rotationOfSecond, sideOfSecond);
  return b;
}

describe('world coordinates', () => {
  it('maps PCB millimetres to a right-handed Y-up world and back', () => {
    expect(pcbToWorld(12.5, 7.25, 1.6)).toEqual({ x: 12.5, y: 1.6, z: 7.25 });
    expect(worldToPcb({ x: 12.5, y: 99, z: 7.25 })).toEqual({ x: 12.5, y: 7.25 });
    // Right-handed: X (pcb +X) cross Y (up) = Z (pcb +Y).
    const z = new THREE.Vector3(1, 0, 0).cross(new THREE.Vector3(0, 1, 0));
    const pcbY = pcbToWorld(0, 1, 0);
    expect([z.x, z.y, z.z]).toEqual([pcbY.x, pcbY.y, pcbY.z]);
  });

  it('places model origins on the board surface of the mounting side, scaled from metres', () => {
    expect(modelPlacement({ x: 10, y: 20, rotation: 90, side: 'top' }, 1.6)).toEqual({
      position: { x: 10, y: 1.6, z: 20 },
      rotationY: Math.PI / 2,
      rotationZ: 0,
      scale: 1000,
    });
    expect(modelPlacement({ x: 10, y: 20, rotation: 0, side: 'bottom' }, 1.6)).toMatchObject({ position: { x: 10, y: 0, z: 20 }, rotationZ: Math.PI });
    expect(MM_PER_METER).toBe(1000);
  });

  it('agrees with the 2D footprint transform for every rotation and side', () => {
    for (const side of ['top', 'bottom'] as const) {
      for (const rotation of [0, 90, 180, 270, 30, 123.5]) {
        const placement = { x: 31.75, y: 17.78, rotation, side };
        for (const [localX, localY] of [[-3.81, -3.81], [3.81, 1.27], [0, 5], [2.54, 0]] as const) {
          const board = footprintToBoard(localX, localY, placement);
          const world = modelPointToWorld({ x: localX, y: 0, z: localY }, placement, 1.6);
          expect(world.x).toBeCloseTo(board.x, 5);
          expect(world.z).toBeCloseTo(board.y, 5);
          expect(world.y).toBe(side === 'top' ? 1.6 : 0);
          // A point 2 mm above the seating plane points away from the board.
          const raised = modelPointToWorld({ x: localX, y: 2, z: localY }, placement, 1.6);
          expect(raised.y).toBeCloseTo(side === 'top' ? 3.6 : -2, 9);
        }
      }
    }
  });
});

describe('board geometry', () => {
  it('extrudes the outline to the document thickness, in millimetres', () => {
    const b = ledCircuit();
    expect(b.project.pcb.board.thickness).toBe(1.6);
    const { scene } = sceneOf(b);
    const box = geometryBox(mesh(scene, 'board'));
    for (const [actual, expected] of [
      [box.min.x, 0],
      [box.min.y, 0],
      [box.min.z, 0],
      [box.max.x, 36],
      [box.max.y, 1.6],
      [box.max.z, 22],
    ] as const) {
      expect(actual).toBeCloseTo(expected, 6);
    }
    expect(scene.bounds.min.toArray()).toEqual([0, 0, 0]);
    expect(scene.bounds.max.toArray()).toEqual([36, 1.6, 22]);
    expect(scene.group.name).toBe('notreda-pcb');
    scene.dispose();

    b.apply(setBoardThickness(b.project, 0.8));
    const thin = sceneOf(b).scene;
    expect(geometryBox(mesh(thin, 'board')).max.y).toBeCloseTo(0.8, 6);
    expect(thin.bounds.max.y).toBe(0.8);
    for (const slot of thin.slots) {
      expect(slot.anchor.position.y).toBe(0.8);
    }
    thin.dispose();
  });

  it('drills pads, vias, mounting holes and cutouts through the board', () => {
    const b = ledCircuit();
    b.hole(4, 18, 3.2);
    b.via('GND', 18, 18);
    b.apply(addCutout(b.project, b.pcbContext, [{ x: 24, y: 2 }, { x: 32, y: 2 }, { x: 32, y: 6 }, { x: 24, y: 6 }]).command);
    const { scene, flat } = sceneOf(b);
    const board = mesh(scene, 'board');
    const drilledPads = flat.pads.filter((pad) => pad.drill !== null);
    expect(drilledPads).toHaveLength(6);
    expect(scene.stats.holes).toBe(drilledPads.length + 1 + 1);

    // Solid board: the first hit from above is the top surface, from below the bottom surface.
    const top = verticalHits(board, 12, 14);
    expect(top.length).toBeGreaterThan(0);
    expect(top[0]!.point.y).toBeCloseTo(1.6, 6);
    const bottom = verticalHits(board, 12, 14, false);
    expect(bottom.length).toBeGreaterThan(0);
    expect(bottom[0]!.point.y).toBeCloseTo(0, 6);

    // Holes are real openings.
    const padCentre = b.pad('R1.1');
    const padDrill = drilledPads.find((pad) => pad.reference === 'R1' && pad.padNumber === '1')!.drill!;
    expect(verticalHits(board, padCentre.x, padCentre.y)).toHaveLength(0);
    expect(verticalHits(board, padCentre.x + padDrill.diameter / 2e6 + 0.15, padCentre.y).length).toBeGreaterThan(0);
    expect(verticalHits(board, 4, 18)).toHaveLength(0);
    expect(verticalHits(board, 4 + 1.6 + 0.15, 18).length).toBeGreaterThan(0);
    expect(verticalHits(board, 18, 18)).toHaveLength(0);
    expect(verticalHits(board, 28, 4)).toHaveLength(0);
    expect(verticalHits(board, 23.5, 4).length).toBeGreaterThan(0);
    // Nothing outside the outline.
    expect(verticalHits(board, -2, 5)).toHaveLength(0);
    expect(verticalHits(board, 37, 5)).toHaveLength(0);

    // Plated barrels line the plated holes only (6 pads + 1 via; the mounting hole is not plated).
    const barrels = mesh(scene, 'barrels');
    const barrelBox = geometryBox(barrels);
    expect(barrelBox.min.y).toBeLessThanOrEqual(0);
    expect(barrelBox.max.y).toBeGreaterThanOrEqual(1.6);
    scene.dispose();

    // Low quality skips via holes and barrels but keeps component holes.
    const low = sceneOf(b, { quality: 'low' }).scene;
    expect(low.stats.holes).toBe(drilledPads.length + 1);
    expect(low.group.getObjectByName('barrels')).toBeUndefined();
    expect(verticalHits(mesh(low, 'board'), padCentre.x, padCentre.y)).toHaveLength(0);
    low.dispose();
  });

  it('draws copper, pads and silkscreen just outside the board, facing outwards', () => {
    const b = ledCircuit();
    const start = b.pad('J1.2');
    const end = b.pad('D1.K');
    b.track('GND', 'bottom_copper', [start, { x: start.x, y: 19 }, { x: end.x, y: 19 }, end]);
    const from = b.pad('J1.1');
    const to = b.pad('R1.1');
    b.track('+5V', 'top_copper', [from, { x: from.x, y: to.y }, to]);
    b.silk('ALT', 12, 12, 1.2, 'bottom');
    const { scene } = sceneOf(b);
    for (const side of ['top', 'bottom'] as const) {
      const surface = side === 'top' ? 1.6 : 0;
      const outward = side === 'top' ? 1 : -1;
      for (const layer of ['copper', 'pads', 'silk']) {
        const target = mesh(scene, `${layer}-${side}`);
        const box = geometryBox(target);
        // Thin decal on the surface: 0 < distance <= 0.05 mm.
        expect((box.min.y - surface) * outward, `${layer}-${side}`).toBeGreaterThan(0);
        expect((box.max.y - surface) * outward, `${layer}-${side}`).toBeLessThanOrEqual(0.05);
        expect(box.max.y - box.min.y, `${layer}-${side}`).toBeCloseTo(0, 9);
        const normals = triangleNormalsY(target);
        expect(normals.length, `${layer}-${side}`).toBeGreaterThan(0);
        expect(normals.every((value) => value * outward > 0.999), `${layer}-${side} faces outwards`).toBe(true);
        // Everything stays inside the board outline.
        expect(box.min.x).toBeGreaterThanOrEqual(0);
        expect(box.max.x).toBeLessThanOrEqual(36);
        expect(box.min.z).toBeGreaterThanOrEqual(0);
        expect(box.max.z).toBeLessThanOrEqual(22);
      }
    }
    // The top track runs where the document says.
    const copperTop = geometryBox(mesh(scene, 'copper-top'));
    expect(copperTop.min.x).toBeLessThanOrEqual(from.x);
    expect(copperTop.max.x).toBeGreaterThanOrEqual(to.x);
    scene.dispose();
  });

  it('renders zone fills only after they were generated and uses more triangles at higher quality', () => {
    const b = ledCircuit();
    b.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }]);
    const unfilled = sceneOf(b).scene;
    expect(unfilled.group.getObjectByName('copper-bottom')).toBeUndefined();
    unfilled.dispose();
    b.fillZones();
    const filled = sceneOf(b).scene;
    const plane = geometryBox(mesh(filled, 'copper-bottom'));
    expect(plane.max.x - plane.min.x).toBeGreaterThan(30);
    expect(plane.max.z - plane.min.z).toBeGreaterThan(17);
    const medium = filled.stats.triangles;
    filled.dispose();
    const low = sceneOf(b, { quality: 'low' }).scene;
    const high = sceneOf(b, { quality: 'high' }).scene;
    expect(low.stats.triangles).toBeLessThan(medium);
    expect(high.stats.triangles).toBeGreaterThan(medium);
    low.dispose();
    high.dispose();
  });
});

describe('component placement', () => {
  it('puts placeholders on the mounting side with the footprint rotation', () => {
    const b = twoTimers('bottom', 90);
    const { scene } = sceneOf(b);
    const body = b.footprints.get('dip8')!.body;
    // JEDEC MS-001 (8 leads): body length D 9.02 - 10.16 mm, body width E1 6.10 - 7.11 mm.
    expect(body.length).toBeGreaterThanOrEqual(9.02);
    expect(body.length).toBeLessThanOrEqual(10.16);
    expect(body.width).toBeGreaterThanOrEqual(6.1);
    expect(body.width).toBeLessThanOrEqual(7.11);
    expect(scene.slots).toHaveLength(2);
    expect(scene.stats.placeholders).toBe(2);
    const [top, bottom] = scene.slots as [typeof scene.slots[number], typeof scene.slots[number]];
    for (const slot of scene.slots) {
      expect(slot.placeholder?.userData.placeholder).toBe(true);
      expect(slot.placeholder?.name).toBe('placeholder:dip8');
      expect(slot.anchor.name).toBe(`footprint:${slot.footprintInstanceId}`);
    }
    const topBox = new THREE.Box3().setFromObject(top.anchor);
    const topSize = topBox.getSize(new THREE.Vector3());
    const topCentre = topBox.getCenter(new THREE.Vector3());
    expect(topBox.min.y).toBeGreaterThanOrEqual(1.6);
    expect(topBox.max.y).toBeCloseTo(1.6 + body.height, 6);
    expect(topSize.x).toBeCloseTo(body.width, 6);
    expect(topSize.z).toBeCloseTo(body.length, 6);
    expect([topCentre.x, topCentre.z].map((value) => Number(value.toFixed(6)))).toEqual([15, 20]);

    const bottomBox = new THREE.Box3().setFromObject(bottom.anchor);
    const bottomSize = bottomBox.getSize(new THREE.Vector3());
    const bottomCentre = bottomBox.getCenter(new THREE.Vector3());
    expect(bottomBox.max.y).toBeLessThanOrEqual(1e-9);
    expect(bottomBox.min.y).toBeCloseTo(-body.height, 6);
    // Rotated by 90 degrees: the long axis now runs along world X.
    expect(bottomSize.x).toBeCloseTo(body.length, 6);
    expect(bottomSize.z).toBeCloseTo(body.width, 6);
    expect([bottomCentre.x, bottomCentre.z].map((value) => Number(value.toFixed(6)))).toEqual([45, 20]);
    scene.dispose();

    const hidden = sceneOf(b, { showComponents: false }).scene;
    expect(hidden.slots).toHaveLength(0);
    expect(hidden.stats.placeholders).toBe(0);
    hidden.dispose();
  });

  it('draws a screw terminal and a pin header as what they are, standing on their pads', () => {
    const b = ledCircuit('conn');
    b.place('conn_01x04', 'J2', 60, 90);
    b.footprint('J2', 20.32, 16.51);
    const { scene } = sceneOf(b);
    const slotOf = (reference: string): (typeof scene.slots)[number] => {
      const component = b.component(reference);
      const instance = b.project.pcb.footprints.find((entry) => entry.componentId === component.id)!;
      return scene.slots.find((slot) => slot.footprintInstanceId === instance.id)!;
    };
    const meshesOf = (slot: (typeof scene.slots)[number]): THREE.Mesh[] => {
      const found: THREE.Mesh[] = [];
      slot.placeholder?.traverse((child) => {
        if (child instanceof THREE.Mesh) found.push(child);
      });
      return found;
    };
    const worldOf = (target: THREE.Object3D): THREE.Vector3 => target.getWorldPosition(new THREE.Vector3());

    // Screw terminal: two green blocks, and per pole a screw with its slot and a wire entry.
    const terminal = slotOf('J1');
    expect(terminal.definition.body.shape).toBe('terminal_block');
    expect(terminal.placeholder?.name).toBe(`placeholder:${terminal.definition.id}`);
    const terminalMeshes = meshesOf(terminal);
    expect(terminalMeshes).toHaveLength(2 + 3 * 2);
    const screws = terminalMeshes.filter((entry) => entry.geometry instanceof THREE.CylinderGeometry);
    expect(screws).toHaveLength(2);
    // The footprint is turned by 270 degrees: its row of poles runs along world Z. Each screw is level
    // with one pad of the row and sits in the higher back half of the block, behind the pads.
    const terminalPads = terminal.definition.pads.map((pad) => footprintToBoard(pad.x, pad.y, terminal.instance));
    for (const screw of screws) {
      const position = worldOf(screw);
      const nearest = Math.min(...terminalPads.map((pad) => Math.abs(pad.y - position.z)));
      expect(nearest).toBeLessThan(1e-6);
      expect(Math.abs(position.x - terminalPads[0]!.x)).toBeLessThan(terminal.definition.body.length / 2);
      expect(position.y).toBeGreaterThan(1.6 + terminal.definition.body.height);
    }
    expect(new Set(screws.map((screw) => worldOf(screw).z.toFixed(3))).size).toBe(2);
    const terminalBox = new THREE.Box3().setFromObject(terminal.anchor);
    expect(terminalBox.min.y).toBeCloseTo(1.6, 6);
    expect(terminalBox.max.y).toBeLessThan(1.6 + terminal.definition.body.height + 0.6);
    const terminalSize = terminalBox.getSize(new THREE.Vector3());
    // Rotated by 270 degrees: the row of poles runs along world Z; nothing leaves the body outline.
    expect(terminalSize.z).toBeCloseTo(terminal.definition.body.width, 6);
    expect(terminalSize.x).toBeLessThanOrEqual(terminal.definition.body.length + 0.11);

    // Pin header: the strip and one square pin per pad, each exactly on its pad.
    const header = slotOf('J2');
    expect(header.definition.body.shape).toBe('header');
    const headerMeshes = meshesOf(header);
    expect(headerMeshes).toHaveLength(1 + 4);
    const pins = headerMeshes.slice(1);
    const headerPads = header.definition.pads.map((pad) => footprintToBoard(pad.x, pad.y, header.instance));
    expect(pins.map((pin) => Number(worldOf(pin).x.toFixed(6))).sort((a, b) => a - b)).toEqual(headerPads.map((pad) => pad.x).sort((a, b) => a - b));
    for (const pin of pins) {
      expect(worldOf(pin).z).toBeCloseTo(headerPads[0]!.y, 6);
    }
    const headerBox = new THREE.Box3().setFromObject(header.anchor);
    expect(headerBox.min.y).toBeCloseTo(1.6, 6);
    expect(headerBox.max.y).toBeCloseTo(1.6 + header.definition.body.height, 6);
    scene.dispose();
  });

  it('follows edits of the PCB document', () => {
    const b = twoTimers('top', 0);
    const before = sceneOf(b).scene;
    const instance = b.project.pcb.footprints[1]!;
    expect(before.slots[1]!.anchor.position.toArray()).toEqual([45, 1.6, 20]);
    before.dispose();
    b.apply(setFootprintPlacement(b.project, b.pcbContext, { id: instance.id, changes: { x: 40, y: 12, rotation: 180, side: 'bottom' } }).command);
    b.board(80, 30);
    const after = sceneOf(b).scene;
    const anchor = after.slots[1]!.anchor;
    expect(anchor.position.toArray()).toEqual([40, 0, 12]);
    expect(anchor.rotation.order).toBe('YXZ');
    expect(anchor.rotation.y).toBeCloseTo(Math.PI, 12);
    expect(anchor.rotation.z).toBeCloseTo(Math.PI, 12);
    expect(after.bounds.max.toArray()).toEqual([80, 1.6, 30]);
    after.dispose();
  });
});

describe('GLB asset alignment', () => {
  const file = readFileSync(join(ROOT, 'assets', 'test-models', 'test-dip8.glb'));
  const arrayBuffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

  function loadTestAsset(): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      new GLTFLoader().parse(arrayBuffer, '', (gltf) => resolve(gltf.scene), reject);
    });
  }

  it('is a well-formed glTF 2.0 binary in metres that is labelled as a test asset', () => {
    const view = new DataView(arrayBuffer);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(4, true)).toBe(2);
    expect(view.getUint32(8, true)).toBe(file.byteLength);
    const jsonLength = view.getUint32(12, true);
    expect(view.getUint32(16, true)).toBe(0x4e4f534a);
    expect(jsonLength % 4).toBe(0);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, 20, jsonLength))) as {
      asset: { version: string; generator: string; extras?: Record<string, unknown> };
      nodes: Array<{ name: string }>;
      accessors: Array<{ type: string; min?: number[]; max?: number[] }>;
      buffers: Array<{ byteLength: number; uri?: string }>;
    };
    const binStart = 20 + jsonLength;
    expect(view.getUint32(binStart + 4, true)).toBe(0x004e4942);
    expect(view.getUint32(binStart, true)).toBe(json.buffers[0]!.byteLength);
    expect(binStart + 8 + json.buffers[0]!.byteLength).toBe(file.byteLength);
    expect(json.asset.version).toBe('2.0');
    expect(json.buffers[0]!.uri).toBeUndefined();
    expect(json.nodes.map((node) => node.name)).toEqual(['NOTREDA_TEST_ASSET_dip8_body', 'NOTREDA_TEST_ASSET_dip8_pin1_marker']);
    expect(JSON.stringify(json.asset)).toMatch(/test asset/i);
    // Position accessors carry their bounds; a DIP-8 body is a few millimetres, i.e. a few thousandths of a metre.
    const positions = json.accessors.filter((accessor) => accessor.type === 'VEC3' && accessor.min && accessor.max);
    expect(positions).toHaveLength(2);
    for (const accessor of positions) {
      for (const value of [...(accessor.min as number[]), ...(accessor.max as number[])]) {
        expect(Math.abs(value)).toBeLessThan(0.01);
      }
    }
  });

  it('loads with GLTFLoader and has the size of the DIP-8 body after the metre to millimetre scale', async () => {
    const asset = await loadTestAsset();
    const b = twoTimers('top', 0);
    const { scene } = sceneOf(b);
    const slot = scene.slots[0]!;
    const body = slot.definition.body;
    const model = attachModel(slot, asset);
    scene.group.updateMatrixWorld(true);
    expect(model.scale.toArray()).toEqual([1000, 1000, 1000]);
    expect(model.userData.placeholder).toBe(false);
    expect(slot.placeholder?.parent).toBeNull();
    expect(slot.anchor.children).toEqual([model]);
    const bodyNode = model.getObjectByName('NOTREDA_TEST_ASSET_dip8_body')!;
    const box = new THREE.Box3().setFromObject(bodyNode);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(body.width, 4);
    expect(size.z).toBeCloseTo(body.length, 4);
    expect(box.min.y).toBeCloseTo(1.6 + (body.standoff ?? 0), 4);
    expect(box.max.y).toBeCloseTo(1.6 + body.height, 4);
    const centre = box.getCenter(new THREE.Vector3());
    expect(centre.x).toBeCloseTo(15, 4);
    expect(centre.z).toBeCloseTo(20, 4);
    scene.dispose();
  });

  it('keeps the pin-1 marker next to pad 1 for every rotation on both sides', async () => {
    const asset = await loadTestAsset();
    for (const side of ['top', 'bottom'] as const) {
      for (const rotation of [0, 90, 180, 270, 33]) {
        const label = `${side} ${rotation}`;
        const b = twoTimers(side, rotation);
        const { scene, flat } = sceneOf(b);
        const slot = scene.slots[1]!;
        const model = attachModel(slot, asset);
        scene.group.updateMatrixWorld(true);
        const markerBox = new THREE.Box3().setFromObject(model.getObjectByName('NOTREDA_TEST_ASSET_dip8_pin1_marker')!);
        const marker = markerBox.getCenter(new THREE.Vector3());
        const pads = flat.pads.filter((pad) => pad.footprintInstanceId === slot.footprintInstanceId);
        expect(pads, label).toHaveLength(8);
        const nearest = pads
          .map((pad) => ({ number: pad.padNumber, distance: Math.hypot(pad.x / 1e6 - marker.x, pad.y / 1e6 - marker.z) }))
          .sort((first, second) => first.distance - second.distance);
        expect(nearest[0]!.number, label).toBe('1');
        expect(nearest[0]!.distance, label).toBeLessThan(2);
        expect(nearest[1]!.distance - nearest[0]!.distance, label).toBeGreaterThan(0.5);
        // The marker sits on the outer face of the body: above a top-side part, below a bottom-side part.
        if (side === 'top') {
          expect(markerBox.min.y, label).toBeGreaterThan(1.6 + 3);
        } else {
          expect(markerBox.max.y, label).toBeLessThan(-3);
        }
        // Independent reference: the documented placement formula applied to the marker centre in millimetres
        // (1 mm square, 0.15 mm high, 0.5 mm in from the pin-1 corner of the body top).
        const dipBody = slot.definition.body;
        const markerLocal = { x: -dipBody.width / 2 + 1, y: dipBody.height + 0.075, z: -dipBody.length / 2 + 1 };
        const expected = modelPointToWorld(markerLocal, slot.instance, 1.6);
        expect(marker.x, label).toBeCloseTo(expected.x, 4);
        expect(marker.y, label).toBeCloseTo(expected.y, 4);
        expect(marker.z, label).toBeCloseTo(expected.z, 4);
        // The pad rows run along the long side of the body: pads are outside the body in local X, inside in local Z.
        const bodySize = slot.definition.body;
        for (const pad of pads) {
          const local = slot.anchor.worldToLocal(new THREE.Vector3(pad.x / 1e6, slot.anchor.position.y, pad.y / 1e6));
          expect(Math.abs(local.x), `${label} pad ${pad.padNumber}`).toBeGreaterThan(bodySize.width / 2);
          expect(Math.abs(local.z), `${label} pad ${pad.padNumber}`).toBeLessThan(bodySize.length / 2);
          expect(local.y, `${label} pad ${pad.padNumber}`).toBeCloseTo(0, 9);
        }
        scene.dispose();
      }
    }
  });

  it('applies the optional offset, rotation and scale of a footprint model reference', async () => {
    const asset = await loadTestAsset();
    const b = twoTimers('top', 0);
    const { scene } = sceneOf(b);
    const slot = scene.slots[0]!;
    const custom = { ...slot, definition: { ...slot.definition, model: { path: 'models/x.glb', offset: { x: 1, y: 0.5, z: -2 }, rotation: { x: 0, y: 90, z: 0 }, scale: 2 } } };
    const model = attachModel(custom, asset);
    expect(model.scale.x).toBe(2000);
    expect(model.position.toArray()).toEqual([1, 0.5, -2]);
    expect(model.rotation.y).toBeCloseTo(Math.PI / 2, 12);
    scene.dispose();
  });
});

describe('resource cleanup', () => {
  it('disposes every geometry and material and empties the scene', () => {
    const b = ledCircuit();
    b.via('GND', 18, 18);
    b.silk('TEST', 10, 3);
    const { scene } = sceneOf(b);
    const tracked = new Set<THREE.BufferGeometry | THREE.Material>();
    scene.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        tracked.add(child.geometry as THREE.BufferGeometry);
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
          tracked.add(material as THREE.Material);
        }
      }
    });
    expect(tracked.size).toBeGreaterThan(8);
    const released = new Set<unknown>();
    for (const resource of tracked) {
      resource.addEventListener('dispose', () => {
        released.add(resource);
      });
    }
    scene.dispose();
    expect(released.size).toBe(tracked.size);
    expect(scene.group.children).toHaveLength(0);
    expect(() => scene.dispose()).not.toThrow();
  });

  it('reports that WebGL is unavailable outside a browser instead of throwing', () => {
    expect(isWebglAvailable()).toBe(false);
  });
});
