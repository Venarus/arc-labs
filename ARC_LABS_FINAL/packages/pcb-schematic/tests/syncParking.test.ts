/**
 * Footprints an update adds to the board are parked below the outline. A transfer of many parts
 * fills several rows; it never leaves the coordinate range the document validators accept.
 */
import { describe, expect, it } from 'vitest';
import { createPcbSchematicModule, LIMITS, placeComponent, validateProject } from '../src/index';
import { createSequentialIdGenerator } from '../src/shared/ids';

function moduleWithParts(count: number): ReturnType<typeof createPcbSchematicModule> {
  const module = createPcbSchematicModule({ mode: 'standalone', idGenerator: createSequentialIdGenerator('park') });
  // The widest footprints of the built-in library, so that the rows fill quickly.
  const widest = module.symbols
    .listComponentDefinitions()
    .filter((definition) => definition.role === 'part' && definition.defaultFootprintId !== undefined && module.footprints.has(definition.defaultFootprintId))
    .map((definition) => {
      const courtyard = module.footprints.get(definition.defaultFootprintId as string)!.courtyard;
      return { definition, width: courtyard.maxX - courtyard.minX };
    })
    .sort((a, b) => b.width - a.width)
    .slice(0, 6);
  const sheetId = module.getSchematicDocument().sheets[0]!.id;
  for (let index = 0; index < count; index += 1) {
    const { definition } = widest[index % widest.length]!;
    module.dispatch(placeComponent(module.getProject(), module.schematicContext(), { sheetId, definitionId: definition.id, x: 20 + (index % 20) * 40, y: 20 + Math.floor(index / 20) * 40 }).command);
  }
  return module;
}

describe('parking of transferred footprints', () => {
  it('keeps a small transfer in one row below the board, as before', () => {
    const module = moduleWithParts(4);
    module.applySyncPlan(module.computeSyncPlan());
    const footprints = module.getPcbDocument().footprints;
    expect(footprints).toHaveLength(4);
    expect(new Set(footprints.map((instance) => instance.y)).size).toBe(1);
    const xs = footprints.map((instance) => instance.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    module.dispose();
  });

  it('fills several rows with a large transfer and stays inside the coordinate range', () => {
    const module = moduleWithParts(240);
    const plan = module.computeSyncPlan();
    expect(plan.changes.filter((change) => change.type === 'add_footprint')).toHaveLength(240);
    module.applySyncPlan(plan);
    const project = module.getProject();
    const footprints = project.pcb.footprints;
    expect(footprints).toHaveLength(240);
    // The document the update produced is one the validators accept.
    expect(validateProject(project).issues).toEqual([]);
    for (const instance of footprints) {
      expect(Math.abs(instance.x)).toBeLessThan(LIMITS.maxCoordinateMm);
      expect(Math.abs(instance.y)).toBeLessThan(LIMITS.maxCoordinateMm);
    }
    const rows = [...new Set(footprints.map((instance) => instance.y))].sort((a, b) => a - b);
    expect(rows.length).toBeGreaterThan(3);
    // No two parked footprints lie on top of each other: their courtyards are apart.
    const boxes = footprints.map((instance) => {
      const courtyard = module.footprints.get(instance.footprintId)!.courtyard;
      return { minX: instance.x + courtyard.minX, maxX: instance.x + courtyard.maxX, minY: instance.y + courtyard.minY, maxY: instance.y + courtyard.maxY };
    });
    let overlaps = 0;
    for (let a = 0; a < boxes.length; a += 1) {
      for (let b = a + 1; b < boxes.length; b += 1) {
        const first = boxes[a]!;
        const second = boxes[b]!;
        if (first.minX < second.maxX - 0.6 && second.minX < first.maxX - 0.6 && first.minY < second.maxY - 0.6 && second.minY < first.maxY - 0.6) overlaps += 1;
      }
    }
    expect(overlaps).toBe(0);
    // Every row starts at the left edge again and none runs far past the width of a row.
    for (const y of rows) {
      const inRow = footprints.filter((instance) => instance.y === y);
      expect(Math.max(...inRow.map((instance) => instance.x))).toBeLessThan(420);
    }
    // The board counts as synchronised: nothing was left out.
    expect(module.computeSyncPlan().upToDate).toBe(true);
    module.dispose();
  });

  it('parks a tall footprint below the board, not on it', () => {
    // The socket of a controller board is taller than the usual distance of the parking row from
    // the board: parked at that distance it would lie across the lower half of the board, with a
    // row of its pads on it. It waits further down - and the same holds when the application
    // names the place of the row itself.
    for (const parkAt of [undefined, { x: 5, y: 52 }]) {
      const module = createPcbSchematicModule({ mode: 'standalone', idGenerator: createSequentialIdGenerator('tall') });
      const sheetId = module.getSchematicDocument().sheets[0]!.id;
      const tall = module.symbols
        .listComponentDefinitions()
        .filter((definition) => definition.role === 'part' && definition.defaultFootprintId !== undefined && module.footprints.has(definition.defaultFootprintId))
        .map((definition) => ({ definition, courtyard: module.footprints.get(definition.defaultFootprintId as string)!.courtyard }))
        .sort((a, b) => a.courtyard.minY - b.courtyard.minY)[0]!;
      expect(-tall.courtyard.minY).toBeGreaterThan(20);
      module.dispatch(placeComponent(module.getProject(), module.schematicContext(), { sheetId, definitionId: tall.definition.id, x: 40, y: 40 }).command);
      module.applySyncPlan(module.computeSyncPlan(), parkAt ? { parkAt } : undefined);
      const [instance] = module.getPcbDocument().footprints;
      const lowerEdge = Math.max(...module.getPcbDocument().board.outline.map((point) => point.y));
      expect(instance!.y + tall.courtyard.minY).toBeGreaterThanOrEqual(lowerEdge + 2.54 - 0.64);
      // None of its pads is on the board: it waits, and the fit of the board does not count it.
      expect(module.footprintsOffBoard()).toEqual([instance!.id]);
      const fit = module.fitBoard();
      expect(fit.reason).toBe('empty');
      expect(fit.waiting).toEqual([instance!.id]);
      module.dispose();
    }
  });
});
