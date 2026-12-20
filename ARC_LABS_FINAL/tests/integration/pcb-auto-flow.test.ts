/**
 * From a circuit on the bench to production files with the automatic steps of the PCB workspace.
 *
 * None of these circuits is an example project: each is put together from library parts and
 * jumper wires the way a student does it. Every one of them must reach a finished board without
 * a part being dragged or a track being drawn by hand:
 *
 *   decisions as recommended -> transfer -> automatic placement -> automatic routing
 *   -> design rule check without findings -> production files that verify.
 */
import { updateComponent, type ManufacturingPackage } from '@notreda/pcb-schematic';
import { describe, expect, it } from 'vitest';
import { createEdaBench } from '../support/eda';
import { Lab } from '../support/lab';

interface Circuit {
  name: string;
  build(): Promise<Lab>;
  /** Parts that are wired to the board instead of soldered to it, with the connector that is recommended for them. */
  offBoard: Record<string, string>;
  /** Footprints on the finished board. */
  footprints: number;
  /** Land patterns of the board that were not compared with a manufacturer drawing: they keep the export from being reviewed. */
  unverified?: string[];
  /** The board a new project starts with (50 x 40 mm) is too small for the parts: the placement enlarges it. */
  grows?: boolean;
}

const CIRCUITS: Circuit[] = [
  {
    name: 'transistor switch with a push button',
    offBoard: { BT1: 'screw_terminal_1x02_p5.08' },
    footprints: 6,
    async build() {
      const lab = await Lab.create('Transistörlü LED Anahtarı');
      lab.add('battery-9v');
      lab.add('button-tactile-6mm');
      lab.add('resistor-axial', { parameters: { resistance: 330 } });
      lab.add('resistor-axial', { parameters: { resistance: 10000 } });
      lab.add('led-5mm');
      lab.add('transistor-npn-2n3904');
      lab.wire('BT1.pos', 'R1.1');
      lab.wire('R1.2', 'D1.anode');
      lab.wire('D1.cathode', 'Q1.c');
      lab.wire('Q1.e', 'BT1.neg');
      lab.wire('BT1.pos', 'SW1.p3');
      lab.wire('SW1.p1', 'R2.2');
      lab.wire('R2.1', 'Q1.b');
      return lab;
    },
  },
  {
    name: 'NE555 astable oscillator',
    offBoard: { BT1: 'screw_terminal_1x02_p5.08' },
    footprints: 8,
    async build() {
      const lab = await Lab.create('NE555 Astable');
      lab.add('battery-9v');
      lab.add('ic-ne555-dip8');
      lab.add('resistor-axial', { parameters: { resistance: 1000 } });
      lab.add('resistor-axial', { parameters: { resistance: 47000 } });
      lab.add('capacitor-electrolytic-radial', { parameters: { capacitance: 10e-6 } });
      lab.add('capacitor-ceramic-disc', { parameters: { capacitance: 10e-9 } });
      lab.add('resistor-axial', { parameters: { resistance: 330 } });
      lab.add('led-5mm');
      // NE555: 1 GND, 2 TRIG, 3 OUT, 4 RESET, 5 CTRL, 6 THR, 7 DIS, 8 VCC
      lab.wire('BT1.pos', 'U1.p8');
      lab.wire('U1.p8', 'U1.p4');
      lab.wire('BT1.pos', 'R1.1');
      lab.wire('R1.2', 'U1.p7');
      lab.wire('U1.p7', 'R2.1');
      lab.wire('R2.2', 'U1.p6');
      lab.wire('U1.p6', 'U1.p2');
      lab.wire('U1.p6', 'C1.pos');
      lab.wire('C1.neg', 'BT1.neg');
      lab.wire('U1.p5', 'C2.1');
      lab.wire('C2.2', 'BT1.neg');
      lab.wire('U1.p1', 'BT1.neg');
      lab.wire('U1.p3', 'R3.1');
      lab.wire('R3.2', 'D1.anode');
      lab.wire('D1.cathode', 'BT1.neg');
      return lab;
    },
  },
  {
    name: 'two-transistor flasher',
    offBoard: { BT1: 'screw_terminal_1x02_p5.08' },
    footprints: 11,
    async build() {
      const lab = await Lab.create('Flip Flop Flaşör');
      lab.add('battery-9v');
      for (const value of [470, 47000, 47000, 470]) lab.add('resistor-axial', { parameters: { resistance: value } });
      lab.add('led-5mm');
      lab.add('led-5mm');
      lab.add('capacitor-electrolytic-radial', { parameters: { capacitance: 10e-6 } });
      lab.add('capacitor-electrolytic-radial', { parameters: { capacitance: 10e-6 } });
      lab.add('transistor-npn-2n3904');
      lab.add('transistor-npn-2n3904');
      for (const reference of ['R1', 'R2', 'R3', 'R4']) lab.wire('BT1.pos', `${reference}.1`);
      lab.wire('R1.2', 'D1.anode');
      lab.wire('D1.cathode', 'Q1.c');
      lab.wire('R4.2', 'D2.anode');
      lab.wire('D2.cathode', 'Q2.c');
      lab.wire('Q1.c', 'C1.pos');
      lab.wire('C1.neg', 'Q2.b');
      lab.wire('R3.2', 'Q2.b');
      lab.wire('Q2.c', 'C2.pos');
      lab.wire('C2.neg', 'Q1.b');
      lab.wire('R2.2', 'Q1.b');
      lab.wire('Q1.e', 'BT1.neg');
      lab.wire('Q2.e', 'BT1.neg');
      return lab;
    },
  },
  {
    name: 'eight LEDs with their resistors',
    offBoard: { BT1: 'screw_terminal_1x02_p5.08' },
    footprints: 17,
    grows: true,
    async build() {
      const lab = await Lab.create('Sekiz LED');
      lab.add('battery-9v');
      for (let index = 1; index <= 8; index += 1) {
        lab.add('resistor-axial', { parameters: { resistance: 470 } });
        lab.add('led-5mm');
        lab.wire('BT1.pos', `R${index}.1`);
        lab.wire(`R${index}.2`, `D${index}.anode`);
        lab.wire(`D${index}.cathode`, 'BT1.neg');
      }
      return lab;
    },
  },
  {
    name: 'inverting amplifier on a split supply',
    offBoard: { BT1: 'screw_terminal_1x02_p5.08', BT2: 'screw_terminal_1x02_p5.08' },
    footprints: 7,
    async build() {
      const lab = await Lab.create('Eviren Yükselteç');
      lab.add('battery-9v');
      lab.add('battery-9v');
      lab.add('ic-lm358-dip8');
      lab.add('resistor-axial', { parameters: { resistance: 10000 } });
      lab.add('resistor-axial', { parameters: { resistance: 100000 } });
      lab.add('resistor-axial', { parameters: { resistance: 10000 } });
      lab.add('capacitor-ceramic-disc', { parameters: { capacitance: 100e-9 } });
      // LM358: 1 OUTA, 2 IN-A, 3 IN+A, 4 V-, 5 IN+B, 6 IN-B, 7 OUTB, 8 V+
      lab.wire('BT1.pos', 'U1.p8');
      lab.wire('BT1.neg', 'BT2.pos');
      lab.wire('BT2.neg', 'U1.p4');
      lab.wire('U1.p3', 'BT1.neg');
      lab.wire('R1.2', 'U1.p2');
      lab.wire('R2.1', 'U1.p2');
      lab.wire('R2.2', 'U1.p1');
      lab.wire('U1.p1', 'R3.1');
      lab.wire('R3.2', 'BT1.neg');
      lab.wire('C1.1', 'BT1.pos');
      lab.wire('C1.2', 'BT2.neg');
      return lab;
    },
  },
  {
    name: 'Arduino Uno traffic light with potentiometer, buzzer and push button',
    // The potentiometer of the library has no land pattern yet: it is wired to a pin header.
    offBoard: { RV1: 'pinheader_1x03' },
    footprints: 10,
    // The shield headers of the Uno are verified; the 12 mm buzzer pattern is not (no pin diameter in its data sheet).
    unverified: ['buzzer_12mm_p7.6'],
    grows: true,
    async build() {
      const lab = await Lab.create('Trafik Işığı');
      lab.add('board-arduino-uno-r3');
      for (const [index, pin] of ['d8', 'd9', 'd10'].entries()) {
        lab.add('resistor-axial', { parameters: { resistance: 220 } });
        lab.add('led-5mm');
        lab.wire(`A1.${pin}`, `R${index + 1}.1`);
        lab.wire(`R${index + 1}.2`, `D${index + 1}.anode`);
        lab.wire(`D${index + 1}.cathode`, 'A1.gnd');
      }
      lab.add('potentiometer-rotary-9mm');
      lab.wire('RV1.p1', 'A1.5v');
      lab.wire('RV1.p2', 'A1.a0');
      lab.wire('RV1.p3', 'A1.gnd');
      lab.add('buzzer-active');
      lab.wire('A1.d3', 'BZ1.pos');
      lab.wire('BZ1.neg', 'A1.gnd');
      lab.add('button-tactile-6mm');
      lab.wire('A1.d2', 'SW1.p1');
      lab.wire('SW1.p3', 'A1.gnd');
      return lab;
    },
  },
];

describe('a circuit built on the bench reaches production files with the automatic steps', () => {
  for (const circuit of CIRCUITS) {
    it(circuit.name, async () => {
      const lab = await circuit.build();
      const bench = createEdaBench(lab);
      try {
        // 1. What is not soldered to a board gets the connector the plan recommends.
        const before = bench.module.computeSyncPlan();
        const recommended: Record<string, string> = {};
        for (const change of before.changes) {
          if (change.type !== 'decision_required') continue;
          expect(change.recommended, `${change.reference} has a recommendation`).not.toBeNull();
          recommended[change.reference] = change.recommended as string;
          bench.module.dispatch(
            updateComponent(bench.project(), bench.module.schematicContext(), { componentId: change.componentId, changes: { footprintId: change.recommended, pcbPolicy: 'include' } }),
          );
        }
        expect(recommended).toEqual(circuit.offBoard);

        // 2. Transfer: every part of the circuit gets its footprint, parked below the board.
        const plan = bench.module.computeSyncPlan();
        expect(plan.pendingDecisions).toBe(0);
        expect(plan.hasDestructive).toBe(false);
        bench.module.applySyncPlan(plan);
        expect(bench.project().pcb.footprints).toHaveLength(circuit.footprints);
        expect(bench.module.footprintsOffBoard()).toHaveLength(circuit.footprints);

        // 3. Automatic placement: nothing waits next to the board and nothing found no room.
        const placement = bench.module.autoPlace();
        expect(placement.placed).toHaveLength(circuit.footprints);
        expect(placement.unplaced).toEqual([]);
        expect(placement.board !== null, 'the board grows only when the parts do not fit').toBe(circuit.grows === true);
        expect(bench.module.footprintsOffBoard()).toEqual([]);
        // The placement is part of the project document, like every other edit.
        expect(lab.project.pcb.footprints).toHaveLength(circuit.footprints);

        // 4. Automatic routing: every connection gets its copper.
        const routed = await bench.module.autoRoute({}).promise;
        expect(`${routed.status} ${routed.stats.routedCount}/${routed.stats.connections}`).toBe(`complete ${routed.stats.connections}/${routed.stats.connections}`);
        bench.module.applyAutoroute(routed);
        expect(bench.module.getRatsnest()).toEqual([]);

        // 5. Design rule check: not a single finding, error or warning.
        const drc = await bench.service.runDrc();
        expect(drc?.violations.map((violation) => violation.ruleId)).toEqual([]);

        // 6. Production files: well-formed, complete, and blocked by nothing.
        const pack = (await bench.service.exportManufacturing({ creationDate: '2026-12-05T00:00:00Z', zip: true })) as ManufacturingPackage;
        expect(pack.report.validation.allFilesPassed).toBe(true);
        expect(pack.report.routing.unroutedConnections).toBe(0);
        expect(pack.report.designRules.errors).toBe(0);
        expect(pack.report.components.placed).toBe(circuit.footprints);
        // Nothing blocks the files - except a land pattern that was never compared with a drawing of
        // its manufacturer, which the report names together with the part that uses it.
        const unverified = circuit.unverified ?? [];
        expect(pack.report.footprints.unverified).toEqual(unverified);
        expect(pack.report.blockers).toHaveLength(unverified.length === 0 ? 0 : 1);
        for (const footprintId of unverified) expect(pack.report.blockers[0]).toContain(footprintId);
        expect(pack.report.status).toBe(unverified.length === 0 ? 'not_reviewed' : 'blocked');
        expect(pack.zip?.byteLength ?? 0).toBeGreaterThan(1000);
        expect(bench.notices).toEqual([]);

        // One step back in the history of the project takes the routing with it, the next one the placement.
        lab.session.undo();
        expect(bench.project().pcb.tracks).toHaveLength(0);
        lab.session.undo();
        expect(bench.module.footprintsOffBoard()).toHaveLength(circuit.footprints);
      } finally {
        bench.dispose();
      }
    });
  }

  it('sets the board to the size its parts need, before the routing or after it', async () => {
    // "Kartı Sığdır": the automatic estimate of a suitable board. A new project starts with a
    // 50 x 40 mm board; the fit cuts it down to the parts and a margin - or keeps a board that had
    // to grow as tight as it is - without moving anything.
    const sizeOf = (outline: readonly { x: number; y: number }[]): { width: number; height: number } => {
      const xs = outline.map((point) => point.x);
      const ys = outline.map((point) => point.y);
      return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    };
    for (const order of ['before-routing', 'after-routing'] as const) {
      for (const circuit of CIRCUITS) {
        const lab = await circuit.build();
        const bench = createEdaBench(lab);
        try {
          for (const change of bench.module.computeSyncPlan().changes) {
            if (change.type !== 'decision_required') continue;
            bench.module.dispatch(
              updateComponent(bench.project(), bench.module.schematicContext(), { componentId: change.componentId, changes: { footprintId: change.recommended, pcbPolicy: 'include' } }),
            );
          }
          bench.module.applySyncPlan(bench.module.computeSyncPlan());
          // Nothing is on the board yet: there is nothing to fit it to.
          expect(bench.module.fitBoard().reason, circuit.name).toBe('empty');
          bench.module.autoPlace();
          const placed = bench.project().pcb.footprints.map((footprint) => `${footprint.id}@${footprint.x},${footprint.y},${footprint.rotation}`);
          const before = sizeOf(bench.project().pcb.board.outline);

          if (order === 'before-routing') expect(bench.module.fitBoard().reason, circuit.name).toBe('fitted');
          const routed = await bench.module.autoRoute({}).promise;
          expect(`${circuit.name}: ${routed.status} ${routed.stats.routedCount}/${routed.stats.connections}`).toBe(`${circuit.name}: complete ${routed.stats.connections}/${routed.stats.connections}`);
          bench.module.applyAutoroute(routed);
          if (order === 'after-routing') expect(bench.module.fitBoard().reason, circuit.name).toBe('fitted');

          const after = sizeOf(bench.project().pcb.board.outline);
          expect(after.width * after.height, `${circuit.name}: ${after.width} x ${after.height} mm`).toBeLessThan(before.width * before.height);
          expect(Number.isInteger(after.width) && Number.isInteger(after.height), `${circuit.name}: whole millimetres`).toBe(true);
          // The size is part of the project document; no footprint was moved.
          expect(sizeOf(lab.project.pcb.board.outline)).toEqual(after);
          expect(bench.project().pcb.footprints.map((footprint) => `${footprint.id}@${footprint.x},${footprint.y},${footprint.rotation}`)).toEqual(placed);
          expect(bench.module.footprintsOffBoard()).toEqual([]);
          // A second fit has nothing to do.
          expect(bench.module.fitBoard().reason).toBe('unchanged');

          const drc = await bench.service.runDrc();
          expect(drc?.violations.map((violation) => violation.ruleId), circuit.name).toEqual([]);
          const pack = (await bench.service.exportManufacturing({ creationDate: '2026-12-05T00:00:00Z', zip: false })) as ManufacturingPackage;
          expect(pack.report.validation.allFilesPassed, circuit.name).toBe(true);
          expect(pack.report.designRules.errors).toBe(0);
          expect(bench.notices).toEqual([]);
        } finally {
          bench.dispose();
        }
      }
    }
  });

  it('gives the same board for the same circuit, whatever identifiers its parts and nets got', async () => {
    // Identifiers are random strings; two builds of one circuit differ in nothing else. The board of
    // a circuit - where the parts stand and where the copper runs - must not depend on them.
    const boardOf = async (circuit: Circuit): Promise<string> => {
      const lab = await circuit.build();
      const bench = createEdaBench(lab);
      try {
        for (const change of bench.module.computeSyncPlan().changes) {
          if (change.type !== 'decision_required') continue;
          bench.module.dispatch(
            updateComponent(bench.project(), bench.module.schematicContext(), { componentId: change.componentId, changes: { footprintId: change.recommended, pcbPolicy: 'include' } }),
          );
        }
        bench.module.applySyncPlan(bench.module.computeSyncPlan());
        bench.module.autoPlace();
        bench.module.applyAutoroute(await bench.module.autoRoute({}).promise);
        const project = bench.project();
        const reference = new Map(project.components.map((component) => [component.id, component.reference]));
        const parts = project.pcb.footprints.map((footprint) => `${reference.get(footprint.componentId ?? '')}@${footprint.x},${footprint.y},${footprint.rotation},${footprint.side}`).sort();
        const copper = project.pcb.tracks.map((track) => `${track.layer}:${[`${track.x1},${track.y1}`, `${track.x2},${track.y2}`].sort().join('-')}`).sort();
        const vias = project.pcb.vias.map((via) => `${via.x},${via.y}`).sort();
        return JSON.stringify({ outline: project.pcb.board.outline, parts, copper, vias });
      } finally {
        bench.dispose();
      }
    };
    for (const circuit of CIRCUITS) {
      const first = await boardOf(circuit);
      for (let repeat = 0; repeat < 4; repeat += 1) {
        expect(await boardOf(circuit), circuit.name).toBe(first);
      }
    }
  });
});
