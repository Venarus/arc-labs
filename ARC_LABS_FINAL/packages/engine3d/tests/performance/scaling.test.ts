import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { BENCHMARK_DEFINITIONS, generateBenchmarkProject } from '../../benchmarks/sceneGenerator';
import { validateProjectDocument } from '../../src/integration/projectDocument';
import { normalizeConnectivity } from '../../src/integration/projectReducer';
import { matePairKey } from '../../src/interaction/collision';
import { hasErrors } from '../../src/shared/errors';
import { createTestRegistry, createWorkspace } from '../helpers/workspace';
import type { Workspace } from '../helpers/workspace';

/**
 * Behaviour of the engine logic under increasing component counts (about 50, 100 and 500
 * instances): loading, connectivity, selective scene updates, picking and collision queries.
 *
 * These tests run in Node.js without a GPU, so they measure everything except drawing.
 * Rendering itself is measured by `npm run benchmark` in Electron (PERFORMANCE_REPORT.md).
 * The measured times are written to benchmarks/results/logic-scaling.json; the assertions
 * use generous limits that only catch gross regressions, not machine speed.
 *
 * A single timing of a few milliseconds varies a lot on a desktop that is doing other things,
 * and the first execution of a code path is slower than the later ones. Every timing is
 * therefore repeated; the file states the median together with the lowest and highest value.
 */

const SIZES = [50, 100, 500] as const;
/** Repetitions of every timing (loading is repeated in fresh workspaces). */
const REPEATS = 5;
/** Edits measured per scene. */
const EDITS = 12;
const RESULTS_FILE = join(fileURLToPath(new URL('../../benchmarks/results', import.meta.url)), 'logic-scaling.json');

type RepeatedTiming = 'generateMs' | 'loadMs' | 'firstFrameMs' | 'netRebuildMs' | 'wireRecolorMs' | 'pickMs' | 'collisionSweepMs';

interface Measurement {
  components: number;
  wires: number;
  nets: number;
  breadboards: number;
  /** Medians of `REPEATS` repetitions. */
  generateMs: number;
  loadMs: number;
  firstFrameMs: number;
  netRebuildMs: number;
  /** `EDITS` edits of the same kind, one after the other. */
  editMs: { median: number; min: number; max: number; movedComponents: number; rebuiltWires: number };
  wireRecolorMs: number;
  pickMs: number;
  collisionSweepMs: number;
  collisionPairTestsPerQuery: number;
  /** Lowest and highest repetition behind each median above. */
  spread: Record<RepeatedTiming, { min: number; max: number }>;
}

const measurements: Measurement[] = [];
let workspace: Workspace | null = null;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function timed<T>(body: () => T): { value: T; ms: number } {
  const startedAt = performance.now();
  const value = body();
  return { value, ms: performance.now() - startedAt };
}

function range(values: number[]): { min: number; max: number } {
  return { min: Math.min(...values), max: Math.max(...values) };
}

afterEach(() => {
  workspace?.dispose();
  workspace = null;
});

afterAll(() => {
  if (measurements.length !== SIZES.length) {
    return;
  }
  mkdirSync(join(RESULTS_FILE, '..'), { recursive: true });
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  const roundRange = (value: { min: number; max: number }): { min: number; max: number } => ({ min: round(value.min), max: round(value.max) });
  const report = {
    generatedBy: 'tests/performance/scaling.test.ts (npm test)',
    generatedAt: new Date().toISOString(),
    note:
      'Engine logic in Node.js without rendering. Times in milliseconds, measured on this machine. ' +
      `Each timing is the median of ${REPEATS} repetitions ("spread" holds the lowest and the highest one); ` +
      `"editMs" describes ${EDITS} consecutive edits.`,
    repeats: REPEATS,
    edits: EDITS,
    machine: { cpu: cpus()[0]?.model.trim() ?? 'unknown', logicalCores: cpus().length, memoryGb: round(totalmem() / 2 ** 30), node: process.version },
    scenes: measurements.map((entry) => ({
      ...entry,
      generateMs: round(entry.generateMs),
      loadMs: round(entry.loadMs),
      firstFrameMs: round(entry.firstFrameMs),
      netRebuildMs: round(entry.netRebuildMs),
      editMs: { ...entry.editMs, median: round(entry.editMs.median), min: round(entry.editMs.min), max: round(entry.editMs.max) },
      wireRecolorMs: round(entry.wireRecolorMs),
      pickMs: round(entry.pickMs),
      collisionSweepMs: round(entry.collisionSweepMs),
      collisionPairTestsPerQuery: round(entry.collisionPairTestsPerQuery),
      spread: {
        generateMs: roundRange(entry.spread.generateMs),
        loadMs: roundRange(entry.spread.loadMs),
        firstFrameMs: roundRange(entry.spread.firstFrameMs),
        netRebuildMs: roundRange(entry.spread.netRebuildMs),
        wireRecolorMs: roundRange(entry.spread.wireRecolorMs),
        pickMs: roundRange(entry.spread.pickMs),
        collisionSweepMs: roundRange(entry.spread.collisionSweepMs),
      },
    })),
  };
  writeFileSync(RESULTS_FILE, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
});

describe('benchmark scenes', () => {
  it.each(SIZES)('generates a valid, deterministic scene with exactly %i components', (size) => {
    const registry = createTestRegistry();
    const scene = generateBenchmarkProject(size, registry.lookup);
    expect(scene.componentCount).toBe(size);
    expect(scene.project.components).toHaveLength(size);
    expect(Object.values(scene.counts).reduce((sum, count) => sum + count, 0)).toBe(size);
    expect(scene.wireCount).toBeGreaterThan(size * 0.8);
    expect(hasErrors(validateProjectDocument(scene.project, registry.lookup))).toBe(false);
    // The same input gives the same project (IDs, positions, nets).
    expect(generateBenchmarkProject(size, registry.lookup).project).toEqual(scene.project);
    // The stored nets are exactly what the explicit connection records imply.
    expect(normalizeConnectivity(scene.project, { lookup: registry.lookup }).nets).toEqual(scene.project.nets);
    // Every identifier is unique.
    const ids = [
      ...scene.project.components.map((component) => component.id),
      ...scene.project.wires.map((wire) => wire.id),
      ...scene.project.nets.map((net) => net.id),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('engine logic under increasing component counts', () => {
  it.each(SIZES)('loads, edits, picks and checks collisions with %i components', async (size) => {
    // Loading: the host normalizes connectivity, the engine builds poses, visuals and wires.
    // Repeated in fresh workspaces; the last one is used for everything that follows.
    const generateTimes: number[] = [];
    const loadTimes: number[] = [];
    const firstFrameTimes: number[] = [];
    let lastScene: ReturnType<typeof generateBenchmarkProject> | null = null;
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      workspace?.dispose();
      const current = createWorkspace();
      workspace = current;
      const generated = timed(() => generateBenchmarkProject(size, current.engine.registry.lookup));
      const load = timed(() => current.host.load(generated.value.project));
      await current.engine.loadProject(current.host.project);
      const firstFrame = timed(() => current.engine.renderNow());
      generateTimes.push(generated.ms);
      loadTimes.push(load.ms);
      firstFrameTimes.push(firstFrame.ms);
      lastScene = generated.value;
    }
    if (!workspace || !lastScene) {
      throw new Error('No repetition was run');
    }
    const ws: Workspace = workspace;
    const scene = lastScene;
    const { engine, host } = ws;
    const stats = engine.getStats().scene;
    expect(stats.instances).toBe(size);
    expect(stats.instancesWithAsset).toBe(size);
    expect(stats.wires).toBe(scene.wireCount);
    expect(ws.messages.filter((message) => message.level === 'error')).toEqual([]);

    // Physical consistency: every seated pin sits exactly in its socket ...
    const poses = engine.debug.scene.poses;
    let worstSeatGap = 0;
    for (const component of host.project.components) {
      for (const contact of component.contacts ?? []) {
        const pin = poses.pinWorldPosition({ componentId: component.id, pinId: contact.pinId });
        const socket = poses.pinWorldPosition(contact.target);
        expect(pin && socket).toBeTruthy();
        worstSeatGap = Math.max(worstSeatGap, pin && socket ? pin.distanceTo(socket) : Infinity);
      }
    }
    expect(worstSeatGap).toBeLessThan(1e-3);

    // ... and no two bodies overlap (leads inside their own sockets are intended contact).
    const mates = new Set<string>();
    for (const component of host.project.components) {
      for (const contact of component.contacts ?? []) {
        mates.add(matePairKey(component.id, contact.target.componentId));
      }
    }
    const collision = engine.debug.collision;
    let pairTests = 0;
    const sweepTimes: number[] = [];
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      let blocked = 0;
      let tests = 0;
      const sweep = timed(() => {
        for (const pose of poses.values()) {
          if (!pose.definition) {
            continue;
          }
          const hit = collision.findBlocking({ moving: [{ id: pose.id, definition: pose.definition, matrix: pose.matrix }], mates });
          tests += collision.lastPairTests;
          if (hit) {
            blocked += 1;
          }
        }
      });
      expect(blocked).toBe(0);
      pairTests = tests;
      sweepTimes.push(sweep.ms);
    }

    // Connectivity from scratch.
    const rebuildTimes: number[] = [];
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      const rebuild = timed(() => normalizeConnectivity({ ...host.project, nets: [] }, { lookup: engine.registry.lookup }));
      expect(rebuild.value.nets).toHaveLength(scene.netCount);
      rebuildTimes.push(rebuild.ms);
    }

    // A complete edit: one populated breadboard is moved (command -> reducer -> snapshot ->
    // selective scene update). Only that board, its parts and their wires may be touched.
    const board = host.project.components.find((component) => component.definitionId === BENCHMARK_DEFINITIONS.breadboard);
    expect(board).toBeDefined();
    const boardId = (board as NonNullable<typeof board>).id;
    const moved = new Set([boardId]);
    for (const component of host.project.components) {
      if (component.contacts?.some((contact) => contact.target.componentId === boardId)) {
        moved.add(component.id);
      }
    }
    const attachedWires = host.project.wires.filter(
      (wire) => (wire.start.pin && moved.has(wire.start.pin.componentId)) || (wire.end.pin && moved.has(wire.end.pin.componentId)),
    ).length;
    const netsBefore = host.project.nets;
    const editTimes: number[] = [];
    let rebuiltWires = 0;
    for (let iteration = 0; iteration < EDITS; iteration += 1) {
      const current = ws.component(boardId);
      const offset = iteration % 2 === 0 ? 2.54 : -2.54;
      const edit = timed(() => {
        const accepted = engine.transformComponent(boardId, {
          position: { ...current.transform.position, x: current.transform.position.x + offset },
          rotation: { ...current.transform.rotation },
        });
        engine.renderNow();
        return accepted;
      });
      expect(edit.value).toBe(true);
      rebuiltWires = engine.debug.scene.wires.lastRebuildCount;
      // The wires on the moved parts, and the few wires around them that have to make room.
      expect(rebuiltWires).toBeGreaterThanOrEqual(attachedWires);
      expect(rebuiltWires).toBeLessThanOrEqual(attachedWires * 2);
      editTimes.push(edit.ms);
    }
    // Moving parts never changes which pins are connected, and the net objects are reused.
    expect(host.project.nets).toBe(netsBefore);
    expect(ws.component(boardId).transform.position.x).toBeCloseTo((board as NonNullable<typeof board>).transform.position.x, 6);

    // A colour change touches no geometry at all.
    const firstWire = host.project.wires[0];
    engine.setSelection({ components: [], wires: firstWire ? [firstWire.id] : [] });
    const recolorTimes: number[] = [];
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      const color = repeat % 2 === 0 ? '#8a4fd3' : '#2f7fd6';
      const recolor = timed(() => {
        const accepted = engine.setWireColor(color);
        engine.renderNow();
        return accepted;
      });
      expect(recolor.value).toBe(firstWire !== undefined);
      expect(engine.debug.scene.wires.lastRebuildCount).toBe(0);
      recolorTimes.push(recolor.ms);
    }
    engine.setSelection({ components: [], wires: [] });

    // Picking under the pointer (component and connection point), averaged over the viewport.
    engine.fitAll({ animate: false });
    const picker = engine.debug.picker;
    let hits = 0;
    const samples = 200;
    const pickTimes: number[] = [];
    for (let repeat = 0; repeat < REPEATS; repeat += 1) {
      const pick = timed(() => {
        for (let sample = 0; sample < samples; sample += 1) {
          const ndcX = ((sample * 37) % 100) / 50 - 1;
          const ndcY = ((sample * 53) % 100) / 50 - 1;
          const ray = picker.rayFromNdc(ndcX * 0.8, ndcY * 0.8);
          const occluder = picker.pickComponent(ray);
          picker.pickPin(ray, { tolerancePx: 11, minTolerance: 1.1, occluder });
          if (occluder) {
            hits += 1;
          }
        }
      });
      pickTimes.push(pick.ms / samples);
    }
    expect(hits).toBeGreaterThan(0);

    const measurement: Measurement = {
      components: size,
      wires: scene.wireCount,
      nets: scene.netCount,
      breadboards: scene.counts[BENCHMARK_DEFINITIONS.breadboard] ?? 0,
      generateMs: median(generateTimes),
      loadMs: median(loadTimes),
      firstFrameMs: median(firstFrameTimes),
      netRebuildMs: median(rebuildTimes),
      editMs: { median: median(editTimes), ...range(editTimes), movedComponents: moved.size, rebuiltWires },
      wireRecolorMs: median(recolorTimes),
      pickMs: median(pickTimes),
      collisionSweepMs: median(sweepTimes),
      collisionPairTestsPerQuery: pairTests / size,
      spread: {
        generateMs: range(generateTimes),
        loadMs: range(loadTimes),
        firstFrameMs: range(firstFrameTimes),
        netRebuildMs: range(rebuildTimes),
        wireRecolorMs: range(recolorTimes),
        pickMs: range(pickTimes),
        collisionSweepMs: range(sweepTimes),
      },
    };
    measurements.push(measurement);

    // Generous limits: they flag algorithmic regressions, not slow machines.
    expect(measurement.loadMs).toBeLessThan(2000);
    expect(measurement.firstFrameMs).toBeLessThan(4000);
    expect(measurement.editMs.median).toBeLessThan(400);
    expect(measurement.pickMs).toBeLessThan(25);
  });

  it('rebuilds the same geometry for an edit at every scene size and lets its cost grow slower than the scene', () => {
    expect(measurements.map((entry) => entry.components)).toEqual([...SIZES]);
    const small = measurements[0] as Measurement;
    const large = measurements[measurements.length - 1] as Measurement;
    // About the same amount of geometry is rebuilt, whatever the size of the scene: the wires
    // of the moved parts, and the wires around them that have to make room.
    expect(large.editMs.rebuiltWires).toBeLessThanOrEqual(small.editMs.rebuiltWires * 2);
    expect(large.editMs.movedComponents).toBe(small.editMs.movedComponents);
    // Ten times the components must cost less than ten times the time per edit. The fastest
    // edits are compared: whatever else the machine is doing can only add time to a sample,
    // so the minimum is the value that depends least on background load.
    const floorMs = 1;
    expect(large.editMs.min).toBeLessThan(Math.max(small.editMs.min, floorMs) * 8);
    // The broad phase keeps exact box tests per collision query roughly constant.
    expect(large.collisionPairTestsPerQuery).toBeLessThan(Math.max(small.collisionPairTestsPerQuery, 1) * 3);
  });
});
