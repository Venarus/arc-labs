import { describe, expect, it } from 'vitest';
import { autoroute } from '../src/autorouting/autorouter';
import { buildZoneFillCommand, fillZones, fillZonesSync, hasStaleZones } from '../src/copper-zones/zoneFill';
import { runDrc } from '../src/drc/drc';
import { polygonSignedArea, polyShapeClosest, type PolyShape } from '../src/geometry/shapes';
import { mergeWorkspaceConnectivity } from '../src/integration/adapters';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { copperConnectivity } from '../src/pcb/connectivity';
import { flattenPcb, itemShape } from '../src/pcb/flatten';
import { createEmptyProject } from '../src/pcb/model';
import { addZone, updateZone } from '../src/pcb/operations';
import { applySyncPlan, computeSyncPlan, pcbNeedsSync } from '../src/pcb/sync';
import { deleteItems, updateComponent } from '../src/schematic/operations';
import { applyCommand } from '../src/shared/applyCommand';
import { batch } from '../src/shared/commands';
import { CancelledError, createTaskContext, isCancelledError } from '../src/shared/errors';
import { createSequentialIdGenerator } from '../src/shared/ids';
import type { Project } from '../src/shared/types';
import { mmToNm } from '../src/shared/units';
import { createDefaultSymbolLibrary } from '../src/symbols/registry';
import { generateBenchDesign } from '../benchmarks/generate';
import { ledCircuit, readJson } from './helpers';

function fillArea(project: Project): number {
  let area = 0;
  for (const zone of project.pcb.zones) {
    for (const polygon of zone.fill?.polygons ?? []) {
      area += Math.abs(polygonSignedArea(polygon.outer.flatMap((point) => [point.x, point.y])));
      for (const hole of polygon.holes) {
        area -= Math.abs(polygonSignedArea(hole.flatMap((point) => [point.x, point.y])));
      }
    }
  }
  return area;
}

/** Two 0805 parts on the top side with a wall of foreign copper between them on the top layer. */
function walledBoard(): ProjectBuilder {
  const b = new ProjectBuilder('Wall', { idNamespace: 'w' });
  b.place('resistor', 'R1', 40, 40, { footprintId: 'chip_0805' });
  b.place('resistor', 'R2', 100, 40, { footprintId: 'chip_0805' });
  b.place('resistor', 'R3', 40, 80, { footprintId: 'chip_0805' });
  b.wire('R1.2', 'R2.1');
  b.label('SIG', { x: 70, y: 40 }, 0, -5);
  b.label('WALL', 'R3.1', -10, 0);
  b.board(30, 20);
  b.footprint('R1', 6, 10);
  b.footprint('R2', 24, 10);
  b.footprint('R3', 15, 3);
  // The wall runs from edge to edge on the top layer and belongs to another net.
  b.track('WALL', 'top_copper', [{ x: 15, y: 0.7 }, b.pad('R3.1')]);
  b.track('WALL', 'top_copper', [b.pad('R3.1'), { x: 14.025, y: 19.3 }]);
  return b;
}

describe('automatic routing', () => {
  it('routes a small board completely and the result passes the design rule check', async () => {
    const b = ledCircuit();
    const result = await b.autoroute();
    expect(result.status).toBe('complete');
    expect(result.stats).toMatchObject({ connections: 3, routedCount: 3, failedCount: 0 });
    expect(result.routed).toHaveLength(3);
    expect(result.stats.totalLengthMm).toBeGreaterThan(20);
    const drc = b.drc();
    expect(drc.violations).toEqual([]);
    expect(drc.unroutedCount).toBe(0);
  });

  it('does not change the project by itself: the result has to be applied', async () => {
    const b = ledCircuit();
    const before = b.project;
    const result = await autoroute(b.project, b.footprints, b.symbols);
    expect(result.tracks.length).toBeGreaterThan(0);
    expect(b.project).toBe(before);
    expect(b.project.pcb.tracks).toHaveLength(0);
  });

  it('routes a single net on request and leaves the others alone', async () => {
    const b = ledCircuit();
    const ground = b.net('GND');
    const result = await b.autoroute({ netIds: [ground.id] });
    expect(result.status).toBe('complete');
    expect(result.stats.connections).toBe(1);
    expect(b.project.pcb.tracks.every((track) => track.netId === ground.id)).toBe(true);
    expect(b.drc().unroutedCount).toBe(2);
  });

  it('respects the requested track width and stays inside the board with edge clearance', async () => {
    const b = ledCircuit();
    await b.autoroute({ trackWidth: 0.8 });
    expect(b.project.pcb.tracks.every((track) => track.width === 0.8)).toBe(true);
    const margin = b.project.pcb.rules.minCopperToEdge + 0.4;
    for (const track of b.project.pcb.tracks) {
      for (const [x, y] of [[track.x1, track.y1], [track.x2, track.y2]] as Array<[number, number]>) {
        expect(x).toBeGreaterThanOrEqual(margin - 1e-6);
        expect(x).toBeLessThanOrEqual(36 - margin + 1e-6);
        expect(y).toBeGreaterThanOrEqual(margin - 1e-6);
        expect(y).toBeLessThanOrEqual(22 - margin + 1e-6);
      }
    }
    expect(b.drc().violations.filter((violation) => violation.severity === 'error')).toEqual([]);
  });

  it('goes around an obstacle through the other layer with vias', async () => {
    const b = walledBoard();
    const signal = b.net('SIG');
    const result = await b.autoroute({ netIds: [signal.id] });
    expect(result.status).toBe('complete');
    expect(result.stats.viaCount).toBe(2);
    const layers = new Set(b.project.pcb.tracks.filter((track) => track.netId === signal.id).map((track) => track.layer));
    expect(layers.has('bottom_copper')).toBe(true);
    const drc = b.drc();
    expect(drc.violations.filter((violation) => violation.ruleId === 'DRC_SHORT' || violation.ruleId === 'DRC_CLEARANCE')).toEqual([]);
    expect(copperConnectivity(flattenPcb(b.project, b.footprints, b.symbols)).ratsnest.filter((line) => line.netId === signal.id)).toHaveLength(0);
  });

  it('reports an unroutable connection instead of violating a rule', async () => {
    const b = walledBoard();
    const signal = b.net('SIG');
    const before = b.project.pcb.tracks.length;
    const result = await b.autoroute({ netIds: [signal.id], allowVias: false, layers: ['top_copper'] });
    expect(result.status).toBe('failed');
    expect(result.stats).toMatchObject({ connections: 1, routedCount: 0, failedCount: 1 });
    expect(result.failed[0]).toMatchObject({ netId: signal.id, reason: 'no_path' });
    expect(result.tracks).toHaveLength(0);
    expect(b.project.pcb.tracks).toHaveLength(before);
    const drc = b.drc();
    expect(drc.violations.filter((violation) => violation.ruleId === 'DRC_SHORT' || violation.ruleId === 'DRC_CLEARANCE')).toEqual([]);
  });

  it('returns a partial result when only some connections can be routed', async () => {
    const b = walledBoard();
    b.place('resistor', 'R4', 40, 120, { footprintId: 'chip_0805' });
    b.place('resistor', 'R5', 80, 120, { footprintId: 'chip_0805' });
    b.wire('R4.2', 'R5.1');
    b.footprint('R4', 4, 17);
    b.footprint('R5', 10, 17);
    const result = await b.autoroute({ allowVias: false, layers: ['top_copper'] });
    expect(result.status).toBe('partial');
    expect(result.stats.routedCount).toBeGreaterThan(0);
    expect(result.stats.failedCount).toBeGreaterThan(0);
    expect(result.stats.routedCount + result.stats.failedCount).toBe(result.stats.connections);
    expect(b.drc().violations.filter((violation) => violation.ruleId === 'DRC_SHORT' || violation.ruleId === 'DRC_CLEARANCE')).toEqual([]);
  });

  it('finds the way around a long wall on a large, empty board', async () => {
    // An 80 x 75 mm board with a wall of foreign copper on both layers that leaves a passage at one
    // end only: the search has to look at most of the board before it finds the way round. The
    // connection exists and must be found - the size of an empty board is no reason to give up.
    const b = new ProjectBuilder('Detour', { idNamespace: 'd' });
    b.place('resistor', 'R1', 40, 40, { footprintId: 'chip_0805' });
    b.place('resistor', 'R2', 100, 40, { footprintId: 'chip_0805' });
    b.place('resistor', 'R3', 40, 80, { footprintId: 'chip_0805' });
    b.wire('R1.2', 'R2.1');
    b.label('SIG', { x: 70, y: 40 }, 0, -5);
    b.label('WALL', 'R3.1', -10, 0);
    b.board(80, 75);
    b.footprint('R1', 60, 40);
    b.footprint('R2', 5, 36);
    b.footprint('R3', 12, 3);
    for (const layer of ['top_copper', 'bottom_copper'] as const) {
      b.track('WALL', layer, [{ x: 12, y: 0.7 }, b.pad('R3.1')]);
      b.track('WALL', layer, [b.pad('R3.1'), { x: 11.05, y: 66 }]);
    }
    const signal = b.net('SIG');
    const result = await b.autoroute({ netIds: [signal.id] });
    expect(result.failed).toEqual([]);
    expect(result.status).toBe('complete');
    // Straight across it would be 55 mm; round the end of the wall it is 87 mm as the crow flies.
    expect(result.stats.totalLengthMm).toBeGreaterThan(87);
    expect(result.stats.totalLengthMm).toBeLessThan(100);
    // Every node of the grid is looked at once, not again for every way that leads to it.
    expect(result.stats.expansions, `${result.stats.expansions} expansions on ${result.stats.cells} cells`).toBeLessThan(2 * result.stats.cells);
    expect(b.drc().violations.filter((violation) => violation.ruleId === 'DRC_SHORT' || violation.ruleId === 'DRC_CLEARANCE')).toEqual([]);
  });

  it('routes between through-hole pads on the side the surface-mount pads do not need', async () => {
    const board = (third: 'chip_0805' | 'r_axial_p10.16'): ProjectBuilder => {
      const b = new ProjectBuilder('Sides', { idNamespace: `s${third.length}` });
      b.place('resistor', 'R1', 40, 40, { footprintId: 'r_axial_p10.16' });
      b.place('resistor', 'R2', 100, 40, { footprintId: 'r_axial_p10.16' });
      b.place('resistor', 'R3', 70, 80, { footprintId: third });
      b.wire('R1.2', 'R2.1');
      b.label('SIG', { x: 70, y: 40 }, 0, -5);
      b.board(50, 30);
      b.footprint('R1', 12, 8);
      b.footprint('R2', 38, 8);
      b.footprint('R3', 25, 22);
      return b;
    };
    const sides = async (b: ProjectBuilder): Promise<{ layers: string[]; vias: number }> => {
      const result = await b.autoroute({ netIds: [b.net('SIG').id] });
      expect(result.status).toBe('complete');
      return { layers: [...new Set(result.tracks.map((track) => track.layer))], vias: result.stats.viaCount };
    };
    // A chip resistor has its pads on the top side only: the connection between the two
    // through-hole resistors, free on both sides, leaves that side to it.
    expect(await sides(board('chip_0805'))).toEqual({ layers: ['bottom_copper'], vias: 0 });
    // Without surface-mount pads the order of the stack-up decides: the top side.
    expect(await sides(board('r_axial_p10.16'))).toEqual({ layers: ['top_copper'], vias: 0 });
    // On a board with both kinds of parts this saves vias: the stages of the benchmark design
    // alternate between surface-mount and through-hole parts.
    const mixed = await generateBenchDesign(25).builder.autoroute();
    expect(mixed.stats.failedCount).toBe(0);
    expect(mixed.stats.viaCount).toBeLessThanOrEqual(2);
  });

  it('stops at the expansion limit and says so', async () => {
    const b = ledCircuit();
    const result = await autoroute(b.project, b.footprints, b.symbols, { maxExpansionsPerConnection: 5 });
    expect(result.status).not.toBe('complete');
    expect(result.failed.some((entry) => entry.reason === 'expansion_limit')).toBe(true);
  });

  it('has nothing to do on a routed board and is deterministic', async () => {
    const first = ledCircuit('same');
    const second = ledCircuit('same');
    const a = await first.autoroute();
    const b = await second.autoroute();
    expect(JSON.stringify(a.tracks)).toBe(JSON.stringify(b.tracks));
    const again = await first.autoroute();
    expect(again.status).toBe('nothing_to_route');
    expect(again.tracks).toHaveLength(0);
  });

  it('routes the same board the same way whatever identifiers its footprints carry', async () => {
    // Two connections of the same length that cross each other: the one that is routed first
    // takes the straight way on the first side, the other one has to take the other side.
    const b = new ProjectBuilder('Crossing', { idNamespace: 'x' });
    b.place('resistor', 'R1', 40, 40, { footprintId: 'r_axial_p10.16' });
    b.place('resistor', 'R2', 40, 80, { footprintId: 'r_axial_p10.16' });
    b.place('resistor', 'R3', 100, 40, { footprintId: 'r_axial_p10.16' });
    b.place('resistor', 'R4', 100, 80, { footprintId: 'r_axial_p10.16' });
    b.label('NA', 'R1.2', 10, 0);
    b.label('NA', 'R4.1', -10, 0);
    b.label('NB', 'R2.2', 10, 0);
    b.label('NB', 'R3.1', -10, 0);
    b.board(40, 24);
    b.footprint('R1', 8, 6);
    b.footprint('R2', 8, 18);
    b.footprint('R3', 32, 6);
    b.footprint('R4', 32, 18);
    const original = b.project;
    const lines = copperConnectivity(flattenPcb(original, b.footprints, b.symbols)).ratsnest;
    expect(lines).toHaveLength(2);
    const [one, other] = lines.map((line) => Math.hypot(line.x2 - line.x1, line.y2 - line.y1));
    expect(one).toBe(other);

    // The same board, the identifiers of its footprints in the opposite order: the application
    // gives random identifiers, so two transfers of one circuit differ in exactly this.
    const ids = original.pcb.footprints.map((footprint) => footprint.id);
    let json = JSON.stringify(original);
    ids.forEach((id, index) => {
      json = json.split(`"${id}"`).join(`"renamed_${String(ids.length - index).padStart(4, '0')}"`);
    });
    const renamed = JSON.parse(json) as Project;
    expect(renamed.pcb.footprints.map((footprint) => footprint.id)).not.toEqual(ids);

    const copper = (result: Awaited<ReturnType<typeof autoroute>>): string[] =>
      [...result.tracks.map((track) => `${track.layer} ${track.x1} ${track.y1} ${track.x2} ${track.y2}`), ...result.vias.map((via) => `via ${via.x} ${via.y}`)].sort();
    const first = await autoroute(original, b.footprints, b.symbols);
    const second = await autoroute(renamed, b.footprints, b.symbols);
    expect(first.status).toBe('complete');
    expect(second.status).toBe('complete');
    expect(new Set(first.tracks.map((track) => track.layer)).size).toBe(2);
    expect(copper(second)).toEqual(copper(first));
  });

  it('reports progress and can be cancelled', async () => {
    const design = generateBenchDesign(25);
    const b = design.builder;
    const progress: Array<[number, number]> = [];
    const { context, handle } = createTaskContext({ onProgress: (done, total) => progress.push([done, total]), yieldIntervalMs: 1 });
    const pending = autoroute(b.project, b.footprints, b.symbols, {}, context);
    setTimeout(() => handle.cancel(), 5);
    let outcome: string;
    try {
      const result = await pending;
      outcome = result.status;
      // A cancelled run may return what it had finished so far, clearly marked.
      expect(['cancelled', 'complete']).toContain(result.status);
      if (result.status === 'cancelled') {
        expect(result.stats.routedCount).toBeLessThan(result.stats.connections);
      }
    } catch (error) {
      outcome = 'rejected';
      expect(isCancelledError(error)).toBe(true);
      expect(error).toBeInstanceOf(CancelledError);
    }
    expect(['cancelled', 'rejected', 'complete']).toContain(outcome);
    expect(progress.length).toBeGreaterThan(0);
    for (const [done, total] of progress) {
      expect(done).toBeLessThanOrEqual(total);
    }
  });

  it('routes the 25-component benchmark design completely and without violations', async () => {
    const design = generateBenchDesign(25);
    const result = await design.builder.autoroute();
    expect(result.stats.failedCount).toBe(0);
    const drc = design.builder.drc();
    expect(drc.unroutedCount).toBe(0);
    expect(drc.violations.filter((violation) => violation.severity === 'error')).toEqual([]);
  });
});

describe('copper zones', () => {
  interface ZoneReference {
    zoneFill: {
      boardWidth: number;
      boardHeight: number;
      zoneOutline: Array<{ x: number; y: number }>;
      clearance: number;
      foreignTracks: Array<{ x1: number; y1: number; x2: number; y2: number; width: number }>;
      foreignVias: Array<{ x: number; y: number; diameter: number; drill: number }>;
      groundVia: { x: number; y: number; diameter: number; drill: number };
      expectedAreaMm2: number;
      expectedHoles: number;
    };
  }
  const { zoneFill: reference } = readJson<ZoneReference>('tests/fixtures/geometry-reference.json');

  function referenceBoard(): { project: Project; symbols: ReturnType<typeof createDefaultSymbolLibrary> } {
    const ids = createSequentialIdGenerator('z');
    const base = createEmptyProject(ids, 'Zone reference');
    const project: Project = {
      ...base,
      nets: [
        { id: 'net_gnd', name: 'GND', pins: [], kind: 'ground' },
        { id: 'net_sig', name: 'SIG', pins: [], kind: 'signal' },
      ],
      pcb: {
        ...base.pcb,
        board: { outline: [{ x: 0, y: 0 }, { x: reference.boardWidth, y: 0 }, { x: reference.boardWidth, y: reference.boardHeight }, { x: 0, y: reference.boardHeight }], cutouts: [], thickness: 1.6 },
        tracks: reference.foreignTracks.map((track, index) => ({ id: `t${index}`, netId: 'net_sig', layer: 'top_copper', ...track })),
        vias: [
          ...reference.foreignVias.map((via, index) => ({ id: `v${index}`, netId: 'net_sig', ...via })),
          { id: 'v_gnd', netId: 'net_gnd', ...reference.groundVia },
        ],
      },
    };
    return { project, symbols: createDefaultSymbolLibrary() };
  }

  it('fills a zone to the area an independent calculation (Shapely) predicts', () => {
    const b = new ProjectBuilder('z');
    const { project } = referenceBoard();
    const withZone = applyCommand(project, addZone(project, b.pcbContext, { netId: 'net_gnd', layer: 'top_copper', outline: reference.zoneOutline, clearance: reference.clearance, thermalRelief: false }).command).project;
    const outcome = fillZonesSync(withZone, b.footprints, b.symbols);
    expect(outcome.reports).toEqual([{ zoneId: withZone.pcb.zones[0]!.id, filled: true, islands: 1, removedIslands: 0 }]);
    const filled = applyCommand(withZone, buildZoneFillCommand(withZone, outcome.fills)).project;
    const area = fillArea(filled);
    // The fill keeps a small safety margin and rounds its corners, so it is slightly smaller, never larger.
    expect(area).toBeLessThanOrEqual(reference.expectedAreaMm2);
    expect(reference.expectedAreaMm2 - area).toBeLessThan(0.6);
    expect(filled.pcb.zones[0]!.fill!.polygons[0]!.holes).toHaveLength(reference.expectedHoles);
  });

  it('keeps the clearance to every other net, measured with the exact shape kernel', () => {
    const b = new ProjectBuilder('z');
    const { project } = referenceBoard();
    const withZone = applyCommand(project, addZone(project, b.pcbContext, { netId: 'net_gnd', layer: 'top_copper', outline: reference.zoneOutline, clearance: reference.clearance, thermalRelief: false }).command).project;
    const filled = applyCommand(withZone, buildZoneFillCommand(withZone, fillZonesSync(withZone, b.footprints, b.symbols).fills)).project;
    const flat = flattenPcb(filled, b.footprints, b.symbols);
    const islands = flat.items.filter((item) => item.kind === 'zone');
    expect(islands).toHaveLength(1);
    const poly = (islands[0] as { poly: PolyShape }).poly;
    let checked = 0;
    for (const item of flat.items) {
      const shape = itemShape(item);
      if (item.kind === 'zone' || item.netId === 'net_gnd' || !shape) {
        continue;
      }
      const distance = polyShapeClosest(poly, shape).distance;
      expect(distance, item.id).toBeGreaterThanOrEqual(mmToNm(reference.clearance));
      // ... and not wastefully far away either (safety margin + arc tolerance stay below 30 micrometres).
      expect(distance, item.id).toBeLessThan(mmToNm(reference.clearance) + 30_000);
      checked += 1;
    }
    expect(checked).toBe(reference.foreignTracks.length + reference.foreignVias.length);
    expect(runDrc(filled, b.footprints, b.symbols).violations.filter((violation) => violation.ruleId === 'DRC_CLEARANCE' || violation.ruleId === 'DRC_SHORT')).toEqual([]);
  });

  it('clips the fill at the board outline and keeps the edge clearance', () => {
    const b = ledCircuit();
    b.zone('GND', 'bottom_copper', [{ x: -10, y: -10 }, { x: 60, y: -10 }, { x: 60, y: 40 }, { x: -10, y: 40 }], { thermalRelief: false });
    b.fillZones();
    const edge = b.project.pcb.rules.minCopperToEdge;
    for (const polygon of b.project.pcb.zones[0]!.fill!.polygons) {
      for (const point of polygon.outer) {
        expect(point.x).toBeGreaterThanOrEqual(edge - 1e-6);
        expect(point.x).toBeLessThanOrEqual(36 - edge + 1e-6);
        expect(point.y).toBeGreaterThanOrEqual(edge - 1e-6);
        expect(point.y).toBeLessThanOrEqual(22 - edge + 1e-6);
      }
    }
    expect(b.drc().violations.filter((violation) => violation.ruleId === 'DRC_EDGE_CLEARANCE')).toEqual([]);
  });

  it('connects the pads of its net, with and without thermal relief', () => {
    for (const thermalRelief of [false, true]) {
      const b = ledCircuit(`th${thermalRelief ? 1 : 0}`);
      const ground = b.net('GND');
      b.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }], { thermalRelief });
      const unfilled = copperConnectivity(flattenPcb(b.project, b.footprints, b.symbols)).ratsnest.filter((line) => line.netId === ground.id);
      expect(unfilled, 'a zone without a fill connects nothing').toHaveLength(1);
      b.fillZones();
      const ratsnest = copperConnectivity(flattenPcb(b.project, b.footprints, b.symbols)).ratsnest.filter((line) => line.netId === ground.id);
      expect(ratsnest, `thermal relief ${thermalRelief}`).toHaveLength(0);
      const drc = b.drc();
      expect(drc.violations.filter((violation) => violation.ruleId === 'DRC_CLEARANCE' || violation.ruleId === 'DRC_SHORT')).toEqual([]);
    }
  });

  it('leaves a gap with spokes around a pad when thermal relief is on', () => {
    const solid = ledCircuit('solid');
    solid.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }], { thermalRelief: false });
    solid.fillZones();
    const relieved = ledCircuit('relief');
    relieved.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }], { thermalRelief: true });
    relieved.fillZones();
    expect(fillArea(relieved.project)).toBeLessThan(fillArea(solid.project) - 1);
  });

  it('removes copper islands that touch nothing of their net', () => {
    const b = ledCircuit();
    const other = b.netOfPin('R1.2')!.name;
    // A foreign track from edge to edge cuts the left part of the plane off; no ground pad is in it.
    b.track(other, 'bottom_copper', [{ x: 3.5, y: 0.6 }, { x: 3.5, y: 21.4 }]);
    b.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }], { thermalRelief: false });
    const outcome = fillZonesSync(b.project, b.footprints, b.symbols);
    expect(outcome.reports[0]).toMatchObject({ filled: true, islands: 1, removedIslands: 1 });
    b.fillZones();
    expect(b.project.pcb.zones[0]!.fill!.removedIslands).toBe(1);
    for (const polygon of b.project.pcb.zones[0]!.fill!.polygons) {
      expect(Math.min(...polygon.outer.map((point) => point.x))).toBeGreaterThan(3.5);
    }
  });

  it('marks fills as stale when the board changes and regenerates them', async () => {
    const b = ledCircuit();
    b.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }]);
    expect(hasStaleZones(b.project, b.footprints, b.symbols)).toBe(true);
    expect(b.drc().violations.map((violation) => violation.ruleId)).toContain('DRC_ZONE_UNFILLED');
    b.fillZones();
    expect(hasStaleZones(b.project, b.footprints, b.symbols)).toBe(false);
    const areaBefore = fillArea(b.project);
    b.track(b.netOfPin('R1.2')!.name, 'bottom_copper', [b.pad('R1.2'), { x: 30.48, y: 6.35 }, b.pad('D1.A')]);
    expect(hasStaleZones(b.project, b.footprints, b.symbols)).toBe(true);
    expect(b.drc().violations.map((violation) => violation.ruleId)).toContain('DRC_ZONE_STALE');
    const outcome = await fillZones(b.project, b.footprints, b.symbols);
    b.apply(buildZoneFillCommand(b.project, outcome.fills));
    expect(hasStaleZones(b.project, b.footprints, b.symbols)).toBe(false);
    expect(fillArea(b.project)).toBeLessThan(areaBefore);
    expect(b.drc().violations.filter((violation) => violation.ruleId === 'DRC_CLEARANCE' || violation.ruleId === 'DRC_SHORT')).toEqual([]);
  });

  it('gives the higher priority zone its copper and keeps the other net clear of it', () => {
    const b = ledCircuit();
    b.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }], { thermalRelief: false, priority: 0 });
    b.zone('+5V', 'bottom_copper', [{ x: 1, y: 1 }, { x: 18, y: 1 }, { x: 18, y: 10 }, { x: 1, y: 10 }], { thermalRelief: false, priority: 5 });
    b.fillZones();
    const drc = b.drc();
    expect(drc.violations.filter((violation) => violation.ruleId === 'DRC_SHORT' || violation.ruleId === 'DRC_CLEARANCE')).toEqual([]);
    const [ground, supply] = b.project.pcb.zones;
    expect(supply!.fill!.polygons.length).toBeGreaterThan(0);
    expect(ground!.fill!.polygons.length).toBeGreaterThan(0);
  });

  it('does not fill a zone without a net or on a layer that the board does not have', () => {
    const b = ledCircuit();
    b.apply(addZone(b.project, b.pcbContext, { netId: null, layer: 'top_copper', outline: [{ x: 1, y: 1 }, { x: 10, y: 1 }, { x: 10, y: 10 }] }).command);
    b.apply(addZone(b.project, b.pcbContext, { netId: b.net('GND').id, layer: 'inner1_copper', outline: [{ x: 1, y: 1 }, { x: 10, y: 1 }, { x: 10, y: 10 }] }).command);
    const outcome = fillZonesSync(b.project, b.footprints, b.symbols);
    expect(outcome.reports.map((report) => report.skipped)).toEqual(['no_net', 'layer_not_in_stackup']);
    expect(Object.values(outcome.fills).every((fill) => fill.polygons.length === 0)).toBe(true);
  });

  it('drops the stored fill when a zone is edited', () => {
    const b = ledCircuit();
    b.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }]);
    b.fillZones();
    const zone = b.project.pcb.zones[0]!;
    expect(zone.fill).toBeDefined();
    b.apply(updateZone(b.project, b.pcbContext, { id: zone.id, changes: { clearance: 0.5 } }).command);
    expect(b.project.pcb.zones[0]!.fill).toBeUndefined();
  });

  it('works on the inner layers of a four-layer board', () => {
    const b = ledCircuit();
    b.stackup(['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper']);
    b.zone('GND', 'inner1_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }]);
    b.zone('+5V', 'inner2_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }]);
    b.fillZones();
    const ratsnest = copperConnectivity(flattenPcb(b.project, b.footprints, b.symbols)).ratsnest;
    // Both plane nets are connected through their planes; only the LED-resistor net is left.
    expect(ratsnest).toHaveLength(1);
    expect(ratsnest[0]!.netId).toBe(b.netOfPin('R1.2')!.id);
    expect(b.drc().violations.filter((violation) => violation.ruleId === 'DRC_SHORT' || violation.ruleId === 'DRC_CLEARANCE')).toEqual([]);
  });
});

describe('schematic to PCB synchronisation', () => {
  function schematicOnly(): ProjectBuilder {
    const b = new ProjectBuilder('Sync', { idNamespace: 's' });
    b.place('screw_terminal_2', 'J1', 40, 60);
    b.place('resistor', 'R1', 85, 60);
    b.place('led', 'D1', 115, 60);
    b.wire('J1.1', 'R1.1');
    b.wire('R1.2', 'D1.A');
    b.wire('D1.K', 'J1.2', { bends: [{ x: 130, y: 60 }, { x: 130, y: 80 }, { x: 55, y: 80 }, { x: 55, y: 62.5 }] });
    return b;
  }

  it('adds footprints for new components without touching anything else', () => {
    const b = schematicOnly();
    expect(pcbNeedsSync(b.project)).toBe(true);
    const plan = computeSyncPlan(b.project, b.pcbContext);
    expect(plan.changes.map((change) => change.type)).toEqual(['add_footprint', 'add_footprint', 'add_footprint']);
    expect(plan.hasDestructive).toBe(false);
    expect(plan.upToDate).toBe(false);
    b.apply(applySyncPlan(b.project, b.pcbContext, plan));
    expect(b.project.pcb.footprints.map((footprint) => footprint.footprintId).sort()).toEqual(['led_5mm', 'r_axial_p10.16', 'screw_terminal_1x02_p5.08']);
    expect(new Set(b.project.pcb.footprints.map((footprint) => footprint.componentId)).size).toBe(3);
    // New footprints are parked outside the board outline, not on top of each other.
    const boardBottom = Math.max(...b.project.pcb.board.outline.map((point) => point.y));
    expect(b.project.pcb.footprints.every((footprint) => footprint.y > boardBottom)).toBe(true);
    expect(new Set(b.project.pcb.footprints.map((footprint) => footprint.x)).size).toBe(3);
    const after = computeSyncPlan(b.project, b.pcbContext);
    expect(after.changes).toEqual([]);
    expect(after.upToDate).toBe(true);
    expect(pcbNeedsSync(b.project)).toBe(false);
    // Nets arrive on the pads through component and pin ids.
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    expect(flat.pads.every((pad) => pad.netId !== null)).toBe(true);
    expect(copperConnectivity(flat).ratsnest).toHaveLength(3);
  });

  it('never removes a footprint or copper without explicit acceptance', async () => {
    const b = ledCircuit();
    await b.autoroute();
    b.apply(applySyncPlan(b.project, b.pcbContext, computeSyncPlan(b.project, b.pcbContext)));
    const tracksBefore = b.project.pcb.tracks.length;
    const led = b.project.schematic.sheets[0]!.symbols.find((symbol) => symbol.componentId === b.component('D1').id)!;
    b.apply(deleteItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [{ kind: 'symbol', id: led.id }] }).command);
    const plan = computeSyncPlan(b.project, b.pcbContext);
    const removal = plan.changes.find((change) => change.type === 'remove_footprint')!;
    // The component no longer exists, so the change describes the footprint by type and position.
    expect(removal).toMatchObject({ destructive: true, reference: 'led_5mm (29.21, 15.24)', reason: 'component_removed' });
    expect((removal as { attachedTracks: number }).attachedTracks).toBeGreaterThan(0);
    expect(plan.hasDestructive).toBe(true);
    // Default: destructive changes are NOT applied.
    expect(pcbNeedsSync(b.project)).toBe(true);
    const unreviewed = applySyncPlan(b.project, b.pcbContext, plan);
    expect(unreviewed.commands).toEqual([]);
    b.apply(unreviewed);
    expect(b.project.pcb.footprints).toHaveLength(3);
    expect(b.project.pcb.tracks).toHaveLength(tracksBefore);
    // The skipped change is still pending: the board is not marked as synchronised.
    expect(pcbNeedsSync(b.project)).toBe(true);
    expect(computeSyncPlan(b.project, b.pcbContext).upToDate).toBe(false);
    // After the user accepted exactly this change:
    const again = computeSyncPlan(b.project, b.pcbContext);
    const accepted = again.changes.filter((change) => change.type === 'remove_footprint').map((change) => change.id);
    b.apply(applySyncPlan(b.project, b.pcbContext, again, { acceptedChangeIds: new Set(accepted) }));
    expect(b.project.pcb.footprints).toHaveLength(2);
    expect(pcbNeedsSync(b.project)).toBe(false);
    expect(computeSyncPlan(b.project, b.pcbContext).upToDate).toBe(true);
  });

  it('marks the board as synchronised only when no change was left out', () => {
    const b = ledCircuit();
    b.apply(applySyncPlan(b.project, b.pcbContext, computeSyncPlan(b.project, b.pcbContext)));
    expect(pcbNeedsSync(b.project)).toBe(false);
    // Two changes at once: a new part (harmless) and a footprint replacement (destructive).
    b.place('capacitor', 'C1', 60, 100);
    b.apply(updateComponent(b.project, b.schematicContext, { componentId: b.component('R1').id, changes: { footprintId: 'chip_1206' } }));
    const plan = computeSyncPlan(b.project, b.pcbContext);
    expect(plan.changes.map((change) => change.type).sort()).toEqual(['add_footprint', 'replace_footprint']);
    // The default applies the harmless half and keeps the board flagged.
    const partial = applySyncPlan(b.project, b.pcbContext, plan);
    expect(partial.commands.map((command) => command.type)).toEqual(['pcb.item.add']);
    b.apply(partial);
    expect(b.project.pcb.footprints).toHaveLength(4);
    expect(pcbNeedsSync(b.project)).toBe(true);
    const rest = computeSyncPlan(b.project, b.pcbContext);
    expect(rest.changes.map((change) => change.type)).toEqual(['replace_footprint']);
    b.apply(applySyncPlan(b.project, b.pcbContext, rest, { acceptedChangeIds: new Set(rest.changes.map((change) => change.id)) }));
    expect(pcbNeedsSync(b.project)).toBe(false);
    // A decision that is still open does not keep the board flagged for ever.
    b.place('battery', 'BT1', 60, 130);
    const withDecision = computeSyncPlan(b.project, b.pcbContext);
    expect(withDecision.changes.map((change) => change.type)).toEqual(['decision_required']);
    b.apply(applySyncPlan(b.project, b.pcbContext, withDecision));
    expect(pcbNeedsSync(b.project)).toBe(false);
    expect(computeSyncPlan(b.project, b.pcbContext).pendingDecisions).toBe(1);
  });

  it('offers a footprint change as a reviewed replacement that keeps the placement', () => {
    const b = ledCircuit();
    b.apply(applySyncPlan(b.project, b.pcbContext, computeSyncPlan(b.project, b.pcbContext)));
    const before = b.project.pcb.footprints.find((footprint) => footprint.componentId === b.component('R1').id)!;
    b.apply(updateComponent(b.project, b.schematicContext, { componentId: b.component('R1').id, changes: { footprintId: 'chip_1206' } }));
    const plan = computeSyncPlan(b.project, b.pcbContext);
    const replace = plan.changes.find((change) => change.type === 'replace_footprint')!;
    expect(replace).toMatchObject({ destructive: true, from: 'r_axial_p10.16', to: 'chip_1206', reference: 'R1' });
    b.apply(applySyncPlan(b.project, b.pcbContext, plan, { acceptedChangeIds: new Set([replace.id]) }));
    const after = b.project.pcb.footprints.find((footprint) => footprint.componentId === b.component('R1').id)!;
    expect(after).toMatchObject({ footprintId: 'chip_1206', x: before.x, y: before.y, rotation: before.rotation, side: before.side });
  });

  it('lists copper of nets that no longer exist for removal', async () => {
    const b = ledCircuit();
    await b.autoroute();
    b.apply(applySyncPlan(b.project, b.pcbContext, computeSyncPlan(b.project, b.pcbContext)));
    const gone = b.netOfPin('R1.2')!;
    const wire = b.project.schematic.sheets[0]!.wires.find((entry) => entry.start.kind === 'pin' && entry.end.kind === 'pin' && entry.start.pinId === '2')!;
    b.apply(deleteItems(b.project, b.schematicContext, { sheetId: b.sheetId, items: [{ kind: 'wire', id: wire.id }] }).command);
    expect(b.project.nets.find((net) => net.id === gone.id)).toBeUndefined();
    const plan = computeSyncPlan(b.project, b.pcbContext);
    const copper = plan.changes.find((change) => change.type === 'remove_copper')!;
    expect(copper).toMatchObject({ destructive: true, netId: gone.id });
    expect((copper as { trackIds: string[] }).trackIds.length).toBeGreaterThan(0);
    const remaining = b.project.pcb.tracks.length;
    b.apply(applySyncPlan(b.project, b.pcbContext, plan));
    expect(b.project.pcb.tracks).toHaveLength(remaining);
    b.apply(applySyncPlan(b.project, b.pcbContext, plan, { acceptedChangeIds: new Set([copper.id]) }));
    expect(b.project.pcb.tracks.some((track) => track.netId === gone.id)).toBe(false);
  });

  it('asks for a decision for parts without a PCB mounting option and suggests pin-compatible footprints', () => {
    const b = schematicOnly();
    b.place('battery', 'BT1', 160, 60);
    const plan = computeSyncPlan(b.project, b.pcbContext);
    const decision = plan.changes.find((change) => change.type === 'decision_required')!;
    expect(decision).toMatchObject({ destructive: false, reference: 'BT1', reason: 'no_physical_package' });
    expect((decision as { suggestions: string[] }).suggestions).toEqual(expect.arrayContaining(['screw_terminal_1x02_p5.08', 'pinheader_1x02']));
    expect(plan.pendingDecisions).toBe(1);
    b.apply(applySyncPlan(b.project, b.pcbContext, plan));
    expect(b.project.pcb.footprints.some((footprint) => footprint.componentId === b.component('BT1').id)).toBe(false);
    // Decision 1: leave it off the board.
    const excluded = applyCommand(b.project, updateComponent(b.project, b.schematicContext, { componentId: b.component('BT1').id, changes: { pcbPolicy: 'exclude' } })).project;
    const excludedPlan = computeSyncPlan(excluded, b.pcbContext);
    expect(excludedPlan.pendingDecisions).toBe(0);
    expect(excludedPlan.excluded).toContainEqual({ componentId: b.component('BT1').id, reference: 'BT1', reason: 'excluded_by_user' });
    // Decision 2: wire it through a terminal block (pads mapped to the battery pins).
    const mapped = applyCommand(b.project, updateComponent(b.project, b.schematicContext, { componentId: b.component('BT1').id, changes: { footprintId: 'screw_terminal_1x02_p5.08', padMap: { '1': 'POS', '2': 'NEG' } } })).project;
    const mappedPlan = computeSyncPlan(mapped, b.pcbContext);
    expect(mappedPlan.changes.map((change) => change.type)).toEqual(['add_footprint']);
  });

  it('never turns breadboards or jumper wires into footprints, but keeps their connectivity', () => {
    const b = schematicOnly();
    const symbols = b.symbols;
    symbols.registerComponentDefinition({
      id: 'breadboard',
      name: { tr: 'Breadboard', en: 'Breadboard' },
      category: 'prototyping',
      role: 'prototyping',
      referencePrefix: 'BB',
      pins: [],
      internalConnections: [['A1', 'B1', 'C1'], ['A2', 'B2', 'C2']],
    });
    const r1 = b.component('R1').id;
    const d1 = b.component('D1').id;
    // Workspace state: R1.2 sits in row 1 (hole A1), D1.A in row 2 (hole B2); a jumper joins hole C1 with hole C2.
    const workspace: Project = {
      ...b.project,
      components: [
        ...b.project.components,
        { id: 'bb1', definitionId: 'breadboard', reference: 'BB1', value: '' },
        { id: 'jw1', definitionId: 'jumper_wire', reference: 'JW1', value: '' },
      ],
      nets: [
        ...b.project.nets.filter((net) => !net.pins.some((pin) => pin.componentId === r1 && pin.pinId === '2')),
        { id: 'n_row1', name: 'N$row1', pins: [{ componentId: r1, pinId: '2' }, { componentId: 'bb1', pinId: 'A1' }] },
        { id: 'n_row2', name: 'N$row2', pins: [{ componentId: d1, pinId: 'A' }, { componentId: 'bb1', pinId: 'B2' }] },
      ],
      wires: [{ id: 'w1', from: { componentId: 'bb1', pinId: 'C1' }, to: { componentId: 'bb1', pinId: 'C2' } }],
    };
    const merged = mergeWorkspaceConnectivity(workspace, symbols, createSequentialIdGenerator('m'));
    const joined = merged.find((net) => net.pins.some((pin) => pin.componentId === r1 && pin.pinId === '2'))!;
    expect(joined.pins.some((pin) => pin.componentId === d1 && pin.pinId === 'A')).toBe(true);
    const project: Project = { ...workspace, nets: merged };
    const plan = computeSyncPlan(project, b.pcbContext);
    expect(plan.changes.filter((change) => change.type === 'add_footprint')).toHaveLength(3);
    expect(plan.excluded.map((entry) => `${entry.reference}:${entry.reason}`).sort()).toEqual(['BB1:prototyping', 'JW1:prototyping']);
    const synced = applyCommand(project, applySyncPlan(project, b.pcbContext, plan)).project;
    expect(synced.pcb.footprints).toHaveLength(3);
    // The resistor pad and the LED anode pad are in the same PCB net.
    const flat = flattenPcb(synced, b.footprints, symbols);
    const pad = (componentId: string, pinId: string): string | null => flat.pads.find((entry) => entry.componentId === componentId && entry.pinId === pinId)!.netId;
    expect(pad(r1, '2')).toBe(pad(d1, 'A'));
    expect(pad(r1, '2')).not.toBeNull();
  });

  it('records the synchronised state so that changes can be detected', () => {
    const b = schematicOnly();
    const plan = computeSyncPlan(b.project, b.pcbContext);
    b.apply(applySyncPlan(b.project, b.pcbContext, plan));
    expect(b.project.pcb.sync?.connectivityHash).toBe(plan.fingerprint);
    b.apply(batch('Değer', [{ type: 'component.update', componentId: b.component('R1').id, changes: { value: '1k' } }]));
    expect(pcbNeedsSync(b.project)).toBe(false); // a value change does not affect the board
    b.place('capacitor', 'C1', 60, 100);
    expect(pcbNeedsSync(b.project)).toBe(true);
  });
});
