/**
 * Fitting the board to what is on it: the answer to "how large does this board have to be?".
 * A new project starts with a 50 x 40 mm board; two parts do not need it and forty do not fit.
 */
import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { autoPlaceFootprints } from '../src/pcb/autoPlace';
import { fitBoardToContent } from '../src/pcb/fitBoard';
import { boardBounds, createEmptyPcb } from '../src/pcb/model';
import { setBoardOutline } from '../src/pcb/operations';
import { applySyncPlan, computeSyncPlan } from '../src/pcb/sync';
import { ledCircuit } from './helpers';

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

const size = (b: ProjectBuilder): { width: number; height: number } => {
  const bounds = boardBounds(b.project.pcb)!;
  return { width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY };
};

/** Largest reach of the courtyards of the footprints on the board. */
function courtyardReach(b: ProjectBuilder): { minX: number; minY: number; maxX: number; maxY: number } {
  const reach = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const instance of b.project.pcb.footprints) {
    const { courtyard } = b.footprints.get(instance.footprintId)!;
    const turned = instance.rotation % 180 !== 0;
    const halfX = turned ? [courtyard.minY, courtyard.maxY] : [courtyard.minX, courtyard.maxX];
    const halfY = turned ? [courtyard.minX, courtyard.maxX] : [courtyard.minY, courtyard.maxY];
    const spanX = Math.max(Math.abs(halfX[0]!), Math.abs(halfX[1]!));
    const spanY = Math.max(Math.abs(halfY[0]!), Math.abs(halfY[1]!));
    reach.minX = Math.min(reach.minX, instance.x - spanX);
    reach.maxX = Math.max(reach.maxX, instance.x + spanX);
    reach.minY = Math.min(reach.minY, instance.y - spanY);
    reach.maxY = Math.max(reach.maxY, instance.y + spanY);
  }
  return reach;
}

describe('fitting the board to its content', () => {
  it('cuts the board of a small circuit down to the parts, the routing and a margin', async () => {
    const b = ledCircuit('fit');
    transferToEmptyBoard(b);
    b.apply(autoPlaceFootprints(b.project, b.pcbContext).command);
    expect((await b.autoroute()).status).toBe('complete');
    expect(size(b)).toEqual({ width: 50, height: 40 });

    const result = fitBoardToContent(b.project, b.pcbContext);
    expect(result.reason).toBe('fitted');
    expect(result.previous).toEqual({ width: 50, height: 40 });
    expect(result.waiting).toEqual([]);
    b.apply(result.command);
    const fitted = size(b);
    expect(fitted).toEqual(result.board);
    // Smaller than before, in whole millimetres.
    expect(fitted.width * fitted.height).toBeLessThan(0.75 * 50 * 40);
    expect(fitted.width % 1).toBe(0);
    expect(fitted.height % 1).toBe(0);
    // Every courtyard keeps the margin of the automatic placement (1.27 mm) to the edge, and no
    // more than that margin plus one millimetre of rounding is left on any side.
    const bounds = boardBounds(b.project.pcb)!;
    const reach = courtyardReach(b);
    for (const gap of [reach.minX - bounds.minX, bounds.maxX - reach.maxX, reach.minY - bounds.minY, bounds.maxY - reach.maxY]) {
      expect(gap).toBeGreaterThanOrEqual(1.27 - 1e-6);
    }
    expect(Math.min(reach.minX - bounds.minX, bounds.maxX - reach.maxX)).toBeLessThan(1.27 + 1 + 1e-6);
    expect(Math.min(reach.minY - bounds.minY, bounds.maxY - reach.maxY)).toBeLessThan(1.27 + 1 + 1e-6);
    // Nothing was moved and the board still passes the design rule check: no copper near the edge.
    expect(findings(b)).toEqual({});
    // One step back restores the board.
    expect(result.command.commands).toHaveLength(1);
    // A second fit has nothing to do.
    const again = fitBoardToContent(b.project, b.pcbContext);
    expect(again.reason).toBe('unchanged');
    expect(again.command.commands).toEqual([]);
  });

  it('keeps tracks, vias and mounting holes on the board', () => {
    const b = new ProjectBuilder('Kenar', { idNamespace: 'edge' });
    b.place('resistor', 'R1', 40, 40, { footprintId: 'chip_0805' });
    b.place('resistor', 'R2', 100, 40, { footprintId: 'chip_0805' });
    b.wire('R1.2', 'R2.1');
    b.label('SIG', { x: 70, y: 40 }, 0, -5);
    b.board(60, 50);
    b.footprint('R1', 20, 20);
    b.footprint('R2', 30, 20);
    // A detour far below the parts, a via beside it and a mounting hole to the right.
    b.track('SIG', 'top_copper', [b.pad('R1.2'), { x: 25, y: 34 }, b.pad('R2.1')], 0.4);
    b.via('SIG', 25, 34);
    b.hole(44, 20, 3.2);
    const result = fitBoardToContent(b.project, b.pcbContext);
    expect(result.reason).toBe('fitted');
    b.apply(result.command);
    const bounds = boardBounds(b.project.pcb)!;
    const rules = b.project.pcb.rules;
    // The via (0.8 mm) keeps the copper-to-edge distance, the hole its wall inside the margin.
    expect(bounds.maxY).toBeGreaterThanOrEqual(34 + rules.defaultViaDiameter / 2 + rules.minCopperToEdge - 1e-6);
    expect(bounds.maxY).toBeLessThan(34 + 3);
    expect(bounds.maxX).toBeGreaterThanOrEqual(44 + 1.6 + 1.27 - 1e-6);
    expect(findings(b)).toEqual({});
  });

  it('grows a board whose edge cuts through a part', () => {
    const b = new ProjectBuilder('Dar kart', { idNamespace: 'narrow' });
    b.place('resistor', 'R1', 40, 40, { footprintId: 'chip_0805' });
    b.place('resistor', 'R2', 100, 40, { footprintId: 'chip_0805' });
    b.wire('R1.2', 'R2.1');
    b.board(30, 20);
    b.footprint('R1', 10, 10);
    b.footprint('R2', 20, 10);
    // The user typed a width that ends between the two pads of R2: one pad is off the board.
    b.board(20, 20);
    expect(findings(b).DRC_OUTSIDE_BOARD).toBe(1);
    const result = fitBoardToContent(b.project, b.pcbContext);
    expect(result.reason).toBe('fitted');
    expect(result.waiting).toEqual([]);
    b.apply(result.command);
    // The edge moved out beyond R2 (and in on the empty side): the part is on the board again,
    // and what is left to do is its one connection.
    expect(boardBounds(b.project.pcb)!.maxX).toBeGreaterThan(22);
    expect(findings(b)).toEqual({ DRC_UNROUTED: 1 });
  });

  it('does not count a footprint that has no pad on the board', () => {
    const b = ledCircuit('beside');
    transferToEmptyBoard(b);
    b.apply(autoPlaceFootprints(b.project, b.pcbContext).command);
    const moved = b.project.pcb.footprints[0]!;
    // One footprint is dragged off the board, where it waits like after a transfer.
    b.apply({ type: 'pcb.item.update', kind: 'footprint', id: moved.id, changes: { x: 25, y: 70 } });
    const result = fitBoardToContent(b.project, b.pcbContext);
    expect(result.reason).toBe('fitted');
    expect(result.waiting).toEqual([moved.id]);
    b.apply(result.command);
    const bounds = boardBounds(b.project.pcb)!;
    expect(bounds.maxY).toBeLessThan(60);
  });

  it('leaves footprints that wait next to the board out, and says how many', () => {
    const b = ledCircuit('waiting');
    transferToEmptyBoard(b);
    // Nothing is on the board yet: there is nothing to fit it to.
    const empty = fitBoardToContent(b.project, b.pcbContext);
    expect(empty.reason).toBe('empty');
    expect(empty.command.commands).toEqual([]);
    expect(empty.waiting).toHaveLength(3);
    expect(empty.board).toEqual({ width: 50, height: 40 });
  });

  it('does not touch an outline the user drew as a polygon', () => {
    const b = ledCircuit('polygon');
    b.apply(setBoardOutline(b.project, [{ x: 0, y: 0 }, { x: 36, y: 0 }, { x: 36, y: 14 }, { x: 28, y: 22 }, { x: 0, y: 22 }]));
    const result = fitBoardToContent(b.project, b.pcbContext);
    expect(result.reason).toBe('not_rectangle');
    expect(result.command.commands).toEqual([]);
  });

  it('takes the margin the caller asks for', () => {
    const b = ledCircuit('margin');
    const tight = fitBoardToContent(b.project, b.pcbContext, { margin: 0.5 });
    const wide = fitBoardToContent(b.project, b.pcbContext, { margin: 5 });
    expect(wide.board.width).toBeGreaterThanOrEqual(tight.board.width + 8);
    expect(wide.board.height).toBeGreaterThanOrEqual(tight.board.height + 8);
  });
});
