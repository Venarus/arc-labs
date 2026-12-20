/**
 * From the circuit on the breadboard to manufacturing files: the PCB editor works on the same
 * components and nets as every other workspace, prototyping aids never become footprints, and
 * the exported files are read back by independent parsers.
 */
import { createRequire } from 'node:module';
import {
  computeSyncPlan,
  setBoardRectangle,
  setFootprintPlacement,
  updateComponent,
  verifyExcellon,
  verifyGerber,
  type ManufacturingPackage,
} from '@notreda/pcb-schematic';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storedPcb } from '../../apps/desktop/src/integration/eda/projection';
import { buildReferenceCircuit } from '../support/circuits';
import { createEdaBench, type EdaBench } from '../support/eda';
import type { Lab } from '../support/lab';

const require = createRequire(import.meta.url);
const gerberParser = require('gerber-parser') as (options: { filetype: 'gerber' | 'drill' }) => {
  on(event: 'warning', listener: (warning: { message: string; line: number }) => void): void;
  parseSync(text: string): Record<string, unknown>[];
  format: { places: number[]; zero: string };
};
const pcbStackup = require('pcb-stackup') as (layers: { filename: string; gerber: string }[]) => Promise<{
  top: { width: number; height: number; units: string; svg: string };
  bottom: { width: number; height: number; units: string };
  layers: { filename: string; type: string; side: string }[];
}>;
const whatsThatGerber = require('whats-that-gerber') as (names: string[]) => Record<string, { type: string | null; side: string | null }>;

const BOARD = { width: 46, height: 26 };

describe('PCB design of the reference circuit', () => {
  let lab: Lab;
  let bench: EdaBench;
  let pack: ManufacturingPackage;

  beforeAll(async () => {
    lab = await buildReferenceCircuit();
    bench = createEdaBench(lab);
  });
  afterAll(() => bench.dispose());

  it('plans the transfer: parts with a footprint are added, the battery needs a decision, the breadboard is left out', () => {
    bench.module.dispatch(setBoardRectangle(bench.project(), 0, 0, BOARD.width, BOARD.height));
    const plan = computeSyncPlan(bench.project(), bench.module.pcbContext());
    const reference = (id: string): string => lab.project.components.find((component) => component.id === id)?.reference ?? id;

    expect(plan.changes.filter((change) => change.type === 'add_footprint').map((change) => `${change.reference}:${change.type === 'add_footprint' ? change.footprintId : ''}`).sort()).toEqual([
      'D1:led_5mm',
      'R1:r_axial_p10.16',
      'SW1:tact_6x6',
    ]);
    const decisions = plan.changes.filter((change) => change.type === 'decision_required');
    // A battery is not soldered to a board: the plan recommends the screw terminal its wires end in.
    expect(decisions.map((change) => (change.type === 'decision_required' ? `${change.reference}:${change.reason}:${change.recommended}:${change.suggestions.join('+')}` : ''))).toEqual([
      'BT1:no_physical_package:screw_terminal_1x02_p5.08:screw_terminal_1x02_p5.08+pinheader_1x02',
    ]);
    expect(plan.excluded.map((entry) => `${reference(entry.componentId)}:${entry.reason}`)).toEqual(['BB1:prototyping']);
    expect(plan.hasDestructive).toBe(false);
  });

  it('places footprints for the parts only, with the identity of the components', () => {
    // The battery stays off the board: an explicit decision of the user.
    bench.module.dispatch(updateComponent(bench.project(), bench.module.schematicContext(), { componentId: bench.componentId('BT1'), changes: { pcbPolicy: 'exclude' } }));
    const plan = bench.module.computeSyncPlan();
    expect(plan.pendingDecisions).toBe(0);
    bench.module.applySyncPlan(plan);

    const footprints = bench.project().pcb.footprints;
    expect(footprints.map((footprint) => lab.project.components.find((component) => component.id === footprint.componentId)?.reference).sort()).toEqual(['D1', 'R1', 'SW1']);
    // The envelope of the shared contract names the same footprints for the same components.
    expect(lab.project.pcb.footprints.map((footprint) => `${footprint.componentId}:${footprint.footprintId}`).sort()).toEqual(
      footprints.map((footprint) => `${footprint.componentId}:${footprint.footprintId}`).sort(),
    );
    expect(lab.project.pcb.board.outline).toHaveLength(4);
    expect(storedPcb(lab.project)?.footprints).toHaveLength(3);

    const placements: Record<string, { x: number; y: number; rotation: number }> = {
      SW1: { x: 9, y: 13, rotation: 0 },
      R1: { x: 23, y: 13, rotation: 0 },
      D1: { x: 37, y: 13, rotation: 0 },
    };
    for (const [reference, placement] of Object.entries(placements)) {
      const project = bench.project();
      const footprint = project.pcb.footprints.find((entry) => entry.componentId === bench.componentId(reference));
      bench.module.dispatch(setFootprintPlacement(project, bench.module.pcbContext(), { id: footprint?.id ?? '', changes: placement }).command);
    }
    expect(bench.notices).toEqual([]);
  });

  it('routes the nets of the project and passes the design rule check', async () => {
    // Without the battery the board has two nets between parts: SW1-R1 and R1-D1.
    const ratsnest = bench.module.getRatsnest();
    expect(ratsnest).toHaveLength(2);
    const netIds = new Set(lab.project.nets.map((net) => net.id));
    for (const line of ratsnest) expect(netIds.has(line.netId)).toBe(true);

    const routed = await bench.module.autoRoute({}).promise;
    expect(routed.stats.failedCount).toBe(0);
    expect(routed.stats.routedCount).toBe(2);
    bench.module.applyAutoroute(routed);

    const project = bench.project();
    expect(project.pcb.tracks.length).toBeGreaterThan(0);
    for (const track of project.pcb.tracks) expect(netIds.has(track.netId)).toBe(true);
    // Copper is part of the project document: traces of the contract carry the same nets.
    expect(lab.project.pcb.traces).toHaveLength(project.pcb.tracks.length);
    expect(bench.module.getRatsnest()).toHaveLength(0);

    const drc = await bench.service.runDrc();
    expect(drc?.errorCount).toBe(0);
    expect(drc?.unroutedCount).toBe(0);
    // One step back and forward in the history of the project takes the routing with it.
    lab.session.undo();
    expect(bench.project().pcb.tracks).toHaveLength(0);
    lab.session.redo();
    expect(bench.project().pcb.tracks).toHaveLength(project.pcb.tracks.length);
  });

  it('exports manufacturing files that independent parsers accept', async () => {
    pack = (await bench.service.exportManufacturing({ creationDate: '2026-12-02T00:00:00Z', zip: true })) as ManufacturingPackage;
    expect(pack.report.validation.allFilesPassed).toBe(true);
    expect(pack.report.routing.unroutedConnections).toBe(0);
    expect(pack.report.designRules.errors).toBe(0);
    expect(pack.report.board).toMatchObject({ widthMm: BOARD.width, heightMm: BOARD.height });
    // Every land pattern of this board was checked against a manufacturer drawing, so nothing
    // blocks the package. It is still not presented as ready for production: nobody reviewed it.
    expect(pack.report.footprints.unverified).toEqual([]);
    expect(pack.report.status).toBe('not_reviewed');
    expect(pack.report.blockers).toEqual([]);
    expect(pack.report.disclaimer.length).toBeGreaterThan(20);
    expect(pack.zip?.byteLength ?? 0).toBeGreaterThan(1000);

    const fabrication = pack.files.filter((file) => file.kind === 'gerber' || file.kind === 'drill');
    expect(fabrication.length).toBeGreaterThanOrEqual(8);
    for (const file of fabrication) {
      // 1. The structural verifier of the exporter itself (shares no code with the writer).
      const own = file.kind === 'drill' ? verifyExcellon(file.content) : verifyGerber(file.content);
      expect(own.errors, file.name).toEqual([]);
      // 2. An independent third-party parser.
      const parser = gerberParser({ filetype: file.kind === 'drill' ? 'drill' : 'gerber' });
      const warnings: string[] = [];
      parser.on('warning', (warning) => {
        // gerber-parser 4 predates the X2 attributes and says that it skips them; nothing else may be reported.
        if (!/was not recognized and was ignored|zero suppression missing/.test(warning.message)) warnings.push(`${file.name}:${warning.line} ${warning.message}`);
      });
      const commands = parser.parseSync(file.content);
      expect(warnings).toEqual([]);
      expect(commands[commands.length - 1]).toMatchObject({ type: 'done' });
      if (file.kind === 'gerber') expect(commands).toContainEqual(expect.objectContaining({ type: 'set', prop: 'units', value: 'mm' }));
    }
    const identified = whatsThatGerber(fabrication.map((file) => file.name));
    expect(Object.values(identified).every((entry) => entry.type !== null)).toBe(true);
    expect(Object.values(identified).map((entry) => `${entry.type}/${entry.side}`).sort()).toEqual(
      ['copper/bottom', 'copper/top', 'drill/all', 'outline/all', 'silkscreen/bottom', 'silkscreen/top', 'soldermask/bottom', 'soldermask/top'].sort(),
    );
    // Rendered by a third-party stackup builder: the board has the size that was drawn.
    const stackup = await pcbStackup(fabrication.map((file) => ({ filename: file.name, gerber: file.content })));
    expect(stackup.top.units).toBe('mm');
    expect(stackup.top.width).toBeCloseTo(BOARD.width, 2);
    expect(stackup.top.height).toBeCloseTo(BOARD.height, 2);
  });

  it('lists the manufacturable parts in the bill of materials and the placement file', () => {
    const bom = pack.files.find((file) => file.kind === 'bom')?.content ?? '';
    for (const reference of ['R1', 'D1', 'SW1']) expect(bom).toContain(reference);
    // Neither the breadboard nor the excluded battery is a part of the board.
    expect(bom).not.toMatch(/\bBB1\b/);
    expect(bom).not.toMatch(/\bBT1\b/);
    expect(bom).toContain('330 Ω');
    expect(pack.report.components).toMatchObject({ placed: 3, throughHole: 3, smd: 0 });
    // Drill hits: 2 (resistor) + 2 (LED) + 4 (button).
    expect(pack.report.drill.platedHoles).toBe(8);
  });

  it('keeps the board through save and reopen, and flags copper when the circuit changes afterwards', async () => {
    const { serializeProject, loadProjectFromText } = await import('@notreda/core/src/core/project/serialization');
    const reopened = loadProjectFromText(serializeProject(lab.project, { appVersion: '0.0.0-test' }), { resolver: lab.library.resolver });
    expect(reopened.report.errorCount).toBe(0);
    const before = bench.project();
    lab.session.load(reopened.project);
    const after = bench.project();
    expect(JSON.stringify(after.pcb)).toBe(JSON.stringify(before.pcb));
    expect(bench.module.computeSyncPlan().upToDate).toBe(true);

    // The LED is taken off the breadboard in 3D: its net between R1 and D1 no longer exists.
    lab.session.dispatch({ type: 'connectivity/disconnect-pin', pin: lab.pin('D1.anode') });
    const plan = bench.module.computeSyncPlan();
    expect(plan.upToDate).toBe(false);
    expect(plan.hasDestructive).toBe(true);
    expect(plan.changes.map((change) => change.type)).toContain('remove_copper');
    // Nothing was removed: the routing is still there until the user accepts the change.
    expect(bench.project().pcb.tracks).toHaveLength(before.pcb.tracks.length);
    lab.session.undo();
    expect(bench.module.computeSyncPlan().upToDate).toBe(true);
  });
});
