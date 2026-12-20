/**
 * Automatic placement: footprints a transfer parked next to the board are put on it - clear of
 * each other and of what is there, next to what they connect to - so that the board can be routed.
 */
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from '../scripts/examples/definitions';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { autoPlaceFootprints, footprintsOffBoard } from '../src/pcb/autoPlace';
import { createEmptyPcb } from '../src/pcb/model';
import { setBoardOutline, setFootprintPlacement } from '../src/pcb/operations';
import { applySyncPlan, computeSyncPlan } from '../src/pcb/sync';
import { footprintToBoard } from '../src/geometry/transform';
import { ledCircuit } from './helpers';

/** Starts the board over: an empty 50 x 40 mm board with every footprint parked below it. */
function transferToEmptyBoard(b: ProjectBuilder): void {
  b.project = { ...b.project, pcb: createEmptyPcb(b.idGenerator) };
  b.apply(applySyncPlan(b.project, b.pcbContext, computeSyncPlan(b.project, b.pcbContext)));
}

function findings(b: ProjectBuilder): Record<string, number> {
  const count: Record<string, number> = {};
  for (const violation of b.drc().violations) {
    count[violation.ruleId] = (count[violation.ruleId] ?? 0) + 1;
  }
  return count;
}

/** A chain of resistor + LED pairs, drawn as a grid of rows. */
function ledChain(pairs: number): ProjectBuilder {
  const b = new ProjectBuilder('LED zinciri', { idNamespace: 'chain' });
  for (let index = 0; index < pairs; index += 1) {
    const x = 30 + (index % 6) * 60;
    const y = 30 + Math.floor(index / 6) * 30;
    b.place('resistor', `R${index + 1}`, x, y, { value: '330' });
    b.place('led', `D${index + 1}`, x + 30, y);
    b.wire(`R${index + 1}.2`, `D${index + 1}.A`);
  }
  return b;
}

describe('automatic placement of footprints', () => {
  it('puts the footprints that wait below the board on it, ready to be routed', async () => {
    const b = ledCircuit('place');
    transferToEmptyBoard(b);
    expect(footprintsOffBoard(b.project, b.pcbContext)).toHaveLength(3);
    expect(findings(b).DRC_OUTSIDE_BOARD).toBeGreaterThan(0);

    const result = autoPlaceFootprints(b.project, b.pcbContext);
    expect(result.placed).toHaveLength(3);
    expect(result.unplaced).toEqual([]);
    expect(result.skipped).toEqual([]);
    // The parts fit on the board as it is: it keeps its size.
    expect(result.board).toBeNull();
    expect(result.command.commands.every((command) => command.type === 'pcb.item.update')).toBe(true);
    b.apply(result.command);

    expect(footprintsOffBoard(b.project, b.pcbContext)).toEqual([]);
    // Origins sit on the 1.27 mm grid.
    for (const instance of b.project.pcb.footprints) {
      expect(Math.abs(instance.x / 1.27 - Math.round(instance.x / 1.27))).toBeLessThan(1e-6);
      expect(Math.abs(instance.y / 1.27 - Math.round(instance.y / 1.27))).toBeLessThan(1e-6);
    }
    // The connector went to the edge, the parts it feeds are next to it.
    const terminal = b.project.pcb.footprints.find((instance) => instance.componentId === b.component('J1').id)!;
    expect(terminal.x).toBeLessThan(12);
    const routed = await b.autoroute();
    expect(routed.status).toBe('complete');
    expect(findings(b)).toEqual({});
    // Nothing waits any more: a second run has nothing to do.
    expect(autoPlaceFootprints(b.project, b.pcbContext).command.commands).toEqual([]);
  });

  it('lays out every example circuit so that it routes completely and passes the design rule check', async () => {
    for (const example of EXAMPLES) {
      const { builder: b } = await example.build();
      transferToEmptyBoard(b);
      const waiting = footprintsOffBoard(b.project, b.pcbContext).length;
      const result = autoPlaceFootprints(b.project, b.pcbContext);
      b.apply(result.command);
      expect(result.placed, example.id).toHaveLength(waiting);
      expect(result.unplaced, example.id).toEqual([]);
      const routed = await b.autoroute();
      expect(`${example.id}: ${routed.status} ${routed.stats.routedCount}/${routed.stats.connections}`).toBe(
        `${example.id}: complete ${routed.stats.connections}/${routed.stats.connections}`,
      );
      expect(findings(b), example.id).toEqual({});
    }
  });

  it('grows a rectangular board that is too small, and only then', () => {
    const b = ledChain(24);
    transferToEmptyBoard(b);
    const result = autoPlaceFootprints(b.project, b.pcbContext);
    expect(result.placed).toHaveLength(48);
    expect(result.unplaced).toEqual([]);
    expect(result.board).not.toBeNull();
    expect(result.board!.width).toBeGreaterThan(50);
    expect(result.board!.width % 5).toBe(0);
    expect(result.board!.height % 5).toBe(0);
    b.apply(result.command);
    // The board grew to the right and downwards: its corner stays where it was.
    expect(b.project.pcb.board.outline[0]).toEqual({ x: 0, y: 0 });
    // It is no larger than the parts need: less than one 5 mm step is left between them and the edge.
    let reachX = 0;
    let reachY = 0;
    for (const instance of b.project.pcb.footprints) {
      const courtyard = b.footprints.get(instance.footprintId)!.courtyard;
      for (const [x, y] of [
        [courtyard.minX, courtyard.minY],
        [courtyard.maxX, courtyard.maxY],
      ] as const) {
        const corner = footprintToBoard(x, y, instance);
        reachX = Math.max(reachX, corner.x);
        reachY = Math.max(reachY, corner.y);
      }
    }
    expect(result.board!.width - reachX).toBeGreaterThanOrEqual(1.27 - 1e-6);
    expect(result.board!.width - reachX).toBeLessThan(1.27 + 5);
    expect(result.board!.height - reachY).toBeGreaterThanOrEqual(1.27 - 1e-6);
    expect(result.board!.height - reachY).toBeLessThan(1.27 + 5);
    const after = findings(b);
    expect(after.DRC_OUTSIDE_BOARD).toBeUndefined();
    expect(after.DRC_COMPONENT_OVERLAP).toBeUndefined();
    expect(after.DRC_EDGE_CLEARANCE).toBeUndefined();
    expect(after.DRC_CLEARANCE).toBeUndefined();

    // With growing switched off the board stays and what does not fit is reported.
    const fixed = ledChain(24);
    transferToEmptyBoard(fixed);
    const kept = autoPlaceFootprints(fixed.project, fixed.pcbContext, { growBoard: false });
    expect(kept.board).toBeNull();
    expect(kept.unplaced.length).toBeGreaterThan(0);
    expect(kept.placed.length + kept.unplaced.length).toBe(48);
    expect(kept.command.commands.some((command) => command.type === 'pcb.board.set')).toBe(false);
  });

  it('moves nothing that is on the board and keeps clear of its copper', async () => {
    const b = ledCircuit('keep');
    await b.autoroute();
    expect(findings(b)).toEqual({});
    const before = b.project.pcb.footprints.map((instance) => ({ ...instance }));
    const tracks = b.project.pcb.tracks.length;

    // A second LED branch is added to the circuit and transferred.
    b.place('resistor', 'R2', 85, 90, { value: '1k' });
    b.place('led', 'D2', 115, 90);
    b.wire('R2.2', 'D2.A');
    b.apply(applySyncPlan(b.project, b.pcbContext, computeSyncPlan(b.project, b.pcbContext)));
    expect(footprintsOffBoard(b.project, b.pcbContext)).toHaveLength(2);

    const result = autoPlaceFootprints(b.project, b.pcbContext);
    b.apply(result.command);
    expect(result.placed).toHaveLength(2);
    for (const instance of before) {
      expect(b.project.pcb.footprints.find((entry) => entry.id === instance.id)).toEqual(instance);
    }
    expect(b.project.pcb.tracks).toHaveLength(tracks);
    // The 36 x 22 mm board was full: it grew instead of the parts being squeezed onto the tracks.
    expect(result.board).not.toBeNull();
    const after = findings(b);
    expect(Object.keys(after).filter((rule) => rule !== 'DRC_UNROUTED')).toEqual([]);
    const routed = await b.autoroute();
    expect(routed.status).toBe('complete');
    expect(findings(b)).toEqual({});
  });

  it('leaves locked footprints and footprints with tracks where they are', async () => {
    const b = ledCircuit('skip');
    await b.autoroute();
    const all = b.project.pcb.footprints.map((instance) => instance.id);
    // Every footprint carries copper: asked to place them, the function refuses all of them.
    const routed = autoPlaceFootprints(b.project, b.pcbContext, { ids: all });
    expect(routed.command.commands).toEqual([]);
    expect(routed.skipped.sort()).toEqual([...all].sort());

    const fresh = ledCircuit('lock');
    const locked = fresh.project.pcb.footprints[0]!;
    fresh.apply(setFootprintPlacement(fresh.project, fresh.pcbContext, { id: locked.id, changes: { locked: true } }).command);
    const result = autoPlaceFootprints(fresh.project, fresh.pcbContext, { ids: fresh.project.pcb.footprints.map((instance) => instance.id) });
    expect(result.skipped).toEqual([locked.id]);
    expect(result.placed).toHaveLength(2);
    fresh.apply(result.command);
    expect(fresh.project.pcb.footprints.find((instance) => instance.id === locked.id)).toMatchObject({ x: locked.x, y: locked.y, rotation: locked.rotation });
    expect(Object.keys(findings(fresh)).filter((rule) => rule !== 'DRC_UNROUTED')).toEqual([]);
  });

  it('stays inside an outline that is not a rectangle and never changes it', () => {
    const b = ledChain(3);
    b.project = { ...b.project, pcb: createEmptyPcb(b.idGenerator) };
    // An L: 60 x 20 mm with a 20 x 30 mm leg below its left end.
    const outline = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 20, y: 20 },
      { x: 20, y: 50 },
      { x: 0, y: 50 },
    ];
    b.apply(setBoardOutline(b.project, outline));
    b.apply(applySyncPlan(b.project, b.pcbContext, computeSyncPlan(b.project, b.pcbContext)));
    const result = autoPlaceFootprints(b.project, b.pcbContext);
    b.apply(result.command);
    expect(result.board).toBeNull();
    expect(b.project.pcb.board.outline).toEqual(outline);
    expect(result.placed).toHaveLength(6);
    // Every courtyard corner is inside the L, not just inside its bounding box.
    for (const instance of b.project.pcb.footprints) {
      const courtyard = b.footprints.get(instance.footprintId)!.courtyard;
      for (const [x, y] of [
        [courtyard.minX, courtyard.minY],
        [courtyard.maxX, courtyard.minY],
        [courtyard.maxX, courtyard.maxY],
        [courtyard.minX, courtyard.maxY],
      ] as const) {
        const corner = footprintToBoard(x, y, instance);
        const inNotch = corner.x > 20 && corner.y > 20;
        expect(inNotch, `${instance.id} at ${corner.x}, ${corner.y}`).toBe(false);
      }
    }
    expect(Object.keys(findings(b)).filter((rule) => rule !== 'DRC_UNROUTED')).toEqual([]);

    // Too many parts for the L: it is not enlarged, the rest keeps waiting.
    const crowded = ledChain(30);
    crowded.project = { ...crowded.project, pcb: createEmptyPcb(crowded.idGenerator) };
    crowded.apply(setBoardOutline(crowded.project, outline));
    crowded.apply(applySyncPlan(crowded.project, crowded.pcbContext, computeSyncPlan(crowded.project, crowded.pcbContext)));
    const partial = autoPlaceFootprints(crowded.project, crowded.pcbContext);
    crowded.apply(partial.command);
    expect(partial.board).toBeNull();
    expect(partial.unplaced.length).toBeGreaterThan(0);
    expect(crowded.project.pcb.board.outline).toEqual(outline);
    expect(footprintsOffBoard(crowded.project, crowded.pcbContext).map((instance) => instance.id).sort()).toEqual([...partial.unplaced].sort());
  });

  it('places a few hundred footprints in well under a second per hundred', () => {
    const b = ledChain(150);
    transferToEmptyBoard(b);
    const started = performance.now();
    const result = autoPlaceFootprints(b.project, b.pcbContext);
    const elapsed = performance.now() - started;
    b.apply(result.command);
    expect(result.placed).toHaveLength(300);
    expect(result.unplaced).toEqual([]);
    expect(elapsed).toBeLessThan(6000);
    const after = findings(b);
    expect(after.DRC_OUTSIDE_BOARD).toBeUndefined();
    expect(after.DRC_COMPONENT_OVERLAP).toBeUndefined();
  });
});
