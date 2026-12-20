/**
 * The drawing the schematic workspace makes for a circuit that has none: it has to read like a
 * drawing a person would make, and whatever it looks like it must show exactly the nets of the
 * project - no wire over a symbol, no wire along another one, a junction where branches meet.
 */
import { analyzeSchematic, deriveNets, pinKey, type Project as EdaProject } from '@notreda/pcb-schematic';
import { describe, expect, it } from 'vitest';
import { crossings, drawingProblems, segmentsOf } from '../support/drawing';
import { createEdaBench, type EdaBench } from '../support/eda';
import { Lab } from '../support/lab';

function placed(project: EdaProject, bench: EdaBench, reference: string): { x: number; y: number; mirror: boolean } {
  const id = bench.componentId(reference);
  const symbol = project.schematic.sheets[0]?.symbols.find((candidate) => candidate.componentId === id);
  if (!symbol) throw new Error(`${reference} has no symbol`);
  return { x: symbol.x, y: symbol.y, mirror: symbol.mirror };
}

async function transistorSwitch(): Promise<Lab> {
  const lab = await Lab.create('Transistörlü anahtar');
  lab.add('button-tactile-6mm');
  lab.add('resistor-axial', { parameters: { resistance: 330 } });
  lab.add('led-5mm');
  lab.add('transistor-npn-2n3904');
  lab.add('resistor-axial', { parameters: { resistance: 10_000 } });
  lab.add('battery-9v');
  lab.wire('BT1.pos', 'R1.1');
  lab.wire('BT1.pos', 'SW1.p3');
  lab.wire('R1.2', 'D1.anode');
  lab.wire('D1.cathode', 'Q1.c');
  lab.wire('SW1.p1', 'R2.2');
  lab.wire('R2.1', 'Q1.b');
  lab.wire('Q1.e', 'BT1.neg');
  return lab;
}

describe('automatic drawing of a schematic', () => {
  it('draws a transistor switch the way a textbook does: source at the left, no crossing, a junction at the branch', async () => {
    const lab = await transistorSwitch();
    const bench = createEdaBench(lab);
    try {
      const project = bench.project();
      expect(drawingProblems(project, bench)).toEqual([]);
      expect(crossings(project, bench)).toBe(0);

      // Columns in the order the current meets the parts: battery, then what hangs on its plus, and so on.
      const x = (reference: string): number => placed(project, bench, reference).x;
      const y = (reference: string): number => placed(project, bench, reference).y;
      expect(x('BT1')).toBeLessThan(x('R1'));
      expect(x('R1')).toBe(x('SW1'));
      expect(x('R1')).toBeLessThan(x('D1'));
      expect(x('D1')).toBe(x('R2'));
      expect(x('R2')).toBeLessThan(x('Q1'));
      // Series parts are level with each other: straight wires between them.
      expect(y('R1')).toBe(y('D1'));
      expect(y('SW1')).toBe(y('R2'));
      expect(y('R2')).toBe(y('Q1'));
      // The LED branch lies above the base branch, so the collector is reached without a crossing.
      expect(y('R1')).toBeLessThan(y('SW1'));
      // The button and the base resistor are fed through the pin their symbols draw at the right: they are mirrored.
      expect(placed(project, bench, 'SW1').mirror).toBe(true);
      expect(placed(project, bench, 'R2').mirror).toBe(true);
      expect(placed(project, bench, 'R1').mirror).toBe(false);

      // The plus of the battery feeds two parts: one junction, three wires that end on it.
      const sheet = project.schematic.sheets[0];
      expect(sheet?.junctions).toHaveLength(1);
      const junctionId = sheet?.junctions[0]?.id as string;
      expect(junctionId.startsWith('aj.')).toBe(true);
      expect(sheet?.wires.filter((wire) => [wire.start, wire.end].some((end) => end.kind === 'junction' && end.junctionId === junctionId))).toHaveLength(3);
      // Six nets: five of two pins (one wire each) and the one with the junction.
      expect(sheet?.wires).toHaveLength(8);
      expect(bench.service.getState().reconcile).toEqual({ addedSymbols: 6, removedSymbols: 0, addedWires: 8, removedWires: 0 });

      // The same circuit always gets the same drawing.
      const again = createEdaBench(lab);
      try {
        expect(JSON.stringify(again.project().schematic)).toBe(JSON.stringify(project.schematic));
      } finally {
        again.dispose();
      }
    } finally {
      bench.dispose();
    }
  });

  it('keeps parallel branches in their order and level with what they feed', async () => {
    const lab = await Lab.create('Sekiz LED');
    lab.add('battery-9v');
    for (let index = 1; index <= 8; index += 1) {
      lab.add('resistor-axial', { parameters: { resistance: 470 } });
      lab.add('led-5mm');
      lab.wire('BT1.pos', `R${index}.1`);
      lab.wire(`R${index}.2`, `D${index}.anode`);
      lab.wire(`D${index}.cathode`, 'BT1.neg');
    }
    const bench = createEdaBench(lab);
    try {
      const project = bench.project();
      expect(drawingProblems(project, bench)).toEqual([]);
      const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((index) => placed(project, bench, `R${index}`).y);
      expect(rows).toEqual([...rows].sort((a, b) => a - b));
      expect(new Set(rows).size).toBe(8);
      for (let index = 1; index <= 8; index += 1) {
        expect(placed(project, bench, `D${index}`).y).toBe(placed(project, bench, `R${index}`).y);
        expect(placed(project, bench, `D${index}`).x).toBeGreaterThan(placed(project, bench, `R${index}`).x);
      }
      // Eight branches on the plus and eight on the return: the junctions show where they leave the rails.
      expect(project.schematic.sheets[0]?.junctions.length).toBeGreaterThanOrEqual(12);
      // The sheet grew with the drawing.
      const sheet = project.schematic.sheets[0];
      for (const symbol of sheet?.symbols ?? []) {
        expect(symbol.y).toBeLessThan((sheet?.height ?? 0) - 10);
        expect(symbol.x).toBeLessThan((sheet?.width ?? 0) - 10);
      }
    } finally {
      bench.dispose();
    }
  });

  it('draws the same circuit the same way every time, whatever identifiers its nets got', async () => {
    // The identifiers of components and nets are random strings: two builds of one circuit differ in
    // nothing else. (The order of equal branches once followed the net identifiers; one build in four
    // of the eight LEDs came out upside down.)
    const drawingOf = async (build: () => Promise<Lab>): Promise<string> => {
      const lab = await build();
      const bench = createEdaBench(lab);
      try {
        const project = bench.project();
        const sheet = project.schematic.sheets[0];
        const references = new Map(project.components.map((component) => [component.id, component.reference]));
        const symbols = (sheet?.symbols ?? []).map((symbol) => `${references.get(symbol.componentId ?? '')}@${symbol.x},${symbol.y},${symbol.rotation},${symbol.mirror}`).sort();
        const wires = segmentsOf(project, bench)
          .map((segment) => [`${segment.a.x},${segment.a.y}`, `${segment.b.x},${segment.b.y}`].sort().join('-'))
          .sort();
        const junctions = (sheet?.junctions ?? []).map((junction) => `${junction.x},${junction.y}`).sort();
        return JSON.stringify({ symbols, wires, junctions });
      } finally {
        bench.dispose();
      }
    };
    const eightLeds = async (): Promise<Lab> => {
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
    };
    for (const build of [eightLeds, transistorSwitch]) {
      const first = await drawingOf(build);
      for (let repeat = 0; repeat < 7; repeat += 1) {
        expect(await drawingOf(build)).toBe(first);
      }
    }
  });

  it('puts what hangs on the left pins of a board to its left and what it drives to its right', async () => {
    const lab = await Lab.create('Arduino');
    lab.add('board-arduino-uno-r3');
    lab.add('resistor-axial', { parameters: { resistance: 220 } });
    lab.add('led-5mm');
    lab.add('potentiometer-rotary-9mm');
    lab.wire('A1.d9', 'R1.1');
    lab.wire('R1.2', 'D1.anode');
    lab.wire('D1.cathode', 'A1.gnd');
    lab.wire('RV1.p1', 'A1.5v');
    lab.wire('RV1.p2', 'A1.a0');
    lab.wire('RV1.p3', 'A1.gnd');
    const bench = createEdaBench(lab);
    try {
      const project = bench.project();
      expect(drawingProblems(project, bench)).toEqual([]);
      const x = (reference: string): number => placed(project, bench, reference).x;
      // Without a battery the board is what the drawing starts from.
      expect(x('A1')).toBeLessThan(x('R1'));
      expect(x('R1')).toBeLessThan(x('D1'));
      expect(x('RV1')).toBeLessThan(x('A1'));
    } finally {
      bench.dispose();
    }
  });

  it('draws an integrated circuit with its surroundings: every rule of a clean drawing holds', async () => {
    const lab = await Lab.create('NE555');
    lab.add('battery-9v');
    lab.add('ic-ne555-dip8');
    lab.add('resistor-axial', { parameters: { resistance: 1000 } });
    lab.add('resistor-axial', { parameters: { resistance: 47_000 } });
    lab.add('capacitor-electrolytic-radial', { parameters: { capacitance: 10e-6 } });
    lab.add('capacitor-ceramic-disc', { parameters: { capacitance: 10e-9 } });
    lab.add('resistor-axial', { parameters: { resistance: 330 } });
    lab.add('led-5mm');
    for (const [from, to] of [
      ['BT1.pos', 'U1.p8'],
      ['U1.p8', 'U1.p4'],
      ['BT1.pos', 'R1.1'],
      ['R1.2', 'U1.p7'],
      ['U1.p7', 'R2.1'],
      ['R2.2', 'U1.p6'],
      ['U1.p6', 'U1.p2'],
      ['U1.p6', 'C1.pos'],
      ['C1.neg', 'BT1.neg'],
      ['U1.p5', 'C2.1'],
      ['C2.2', 'BT1.neg'],
      ['U1.p1', 'BT1.neg'],
      ['U1.p3', 'R3.1'],
      ['R3.2', 'D1.anode'],
      ['D1.cathode', 'BT1.neg'],
    ] as const) {
      lab.wire(from, to);
    }
    const bench = createEdaBench(lab);
    try {
      const project = bench.project();
      expect(drawingProblems(project, bench)).toEqual([]);
      // The output stage runs to the right of the timer, level with its output pin.
      expect(placed(project, bench, 'R3').x).toBeGreaterThan(placed(project, bench, 'U1').x);
      expect(placed(project, bench, 'D1').x).toBeGreaterThan(placed(project, bench, 'R3').x);
      expect(placed(project, bench, 'D1').y).toBe(placed(project, bench, 'R3').y);
      expect(bench.pinAt('R3.1').y).toBe(bench.pinAt('U1.p3').y);
      // Every pin of every net is wired: nothing is left to a label.
      expect(project.schematic.sheets[0]?.labels).toEqual([]);
      const connectivity = analyzeSchematic(project, bench.module.symbols);
      for (const net of project.nets) {
        expect(new Set(net.pins.map((pin) => connectivity.groupOfPin.get(pinKey(pin.componentId, pin.pinId)))).size, net.name).toBe(1);
      }
    } finally {
      bench.dispose();
    }
  });

  it('adds to a stored drawing without moving it, and takes a junction away with its last branch', async () => {
    const lab = await transistorSwitch();
    const bench = createEdaBench(lab);
    try {
      const before = bench.project();
      lab.session.dispatch({
        type: 'schematic/replace',
        schematic: { ...lab.project.schematic, extensions: { '@notreda/pcb-schematic': { formatVersion: '1.0.0', document: before.schematic } } },
      });
      expect(bench.project().schematic).toBe(before.schematic);

      // A second LED branch from the plus to the collector is built on the bench.
      lab.add('resistor-axial', { parameters: { resistance: 470 } });
      lab.add('led-5mm');
      lab.wire('BT1.pos', 'R3.1');
      lab.wire('R3.2', 'D2.anode');
      lab.wire('D2.cathode', 'Q1.c');
      const grown = bench.project();
      expect(bench.service.getState().reconcile?.addedSymbols).toBe(2);
      expect(drawingProblems(grown, bench)).toEqual([]);
      // What was drawn stays exactly where it was.
      const sheet = grown.schematic.sheets[0];
      for (const symbol of before.schematic.sheets[0]?.symbols ?? []) expect(sheet?.symbols).toContainEqual(symbol);
      for (const wire of before.schematic.sheets[0]?.wires ?? []) expect(sheet?.wires).toContainEqual(wire);

      // The branch is taken off again: its wires go, and no junction is left that holds nothing.
      lab.session.dispatch({ type: 'component/remove', componentId: lab.component('D2').id });
      lab.session.dispatch({ type: 'component/remove', componentId: lab.component('R3').id });
      const shrunk = bench.project();
      expect(drawingProblems(shrunk, bench)).toEqual([]);
      const junctionUse = new Map<string, number>();
      for (const wire of shrunk.schematic.sheets[0]?.wires ?? []) {
        for (const end of [wire.start, wire.end]) if (end.kind === 'junction') junctionUse.set(end.junctionId, (junctionUse.get(end.junctionId) ?? 0) + 1);
      }
      for (const junction of shrunk.schematic.sheets[0]?.junctions ?? []) expect(junctionUse.get(junction.id) ?? 0, junction.id).toBeGreaterThanOrEqual(2);
    } finally {
      bench.dispose();
    }
  });

  /** A battery and `pairs` resistor-LED branches, in chains of five that each hang on the branch before. */
  async function ladder(pairs: number): Promise<Lab> {
    const lab = await Lab.create('Büyük devre');
    lab.add('battery-9v');
    for (let index = 1; index <= pairs; index += 1) {
      lab.add('resistor-axial', { parameters: { resistance: 470 } });
      lab.add('led-5mm');
      lab.wire(index % 5 === 1 ? 'BT1.pos' : `R${index - 1}.2`, `R${index}.1`);
      lab.wire(`R${index}.2`, `D${index}.anode`);
      lab.wire(`D${index}.cathode`, 'BT1.neg');
    }
    return lab;
  }

  it.each([
    // In columns, with the orders of competing symbols tried.
    { pairs: 39, symbols: 79 },
    // Too many for columns: packed in rows, every wire still led around the symbols.
    { pairs: 75, symbols: 151 },
    // A sheet of the standard width would carry this drawing out of the range of coordinates: it is widened.
    { pairs: 200, symbols: 401 },
  ])('stays fast and correct for a circuit of $symbols symbols', async ({ pairs, symbols }) => {
    const lab = await ladder(pairs);
    const started = performance.now();
    const bench = createEdaBench(lab);
    try {
      const project = bench.project();
      const elapsed = performance.now() - started;
      const sheet = project.schematic.sheets[0];
      expect(sheet?.symbols).toHaveLength(symbols);
      expect(deriveNets(project, bench.module.symbols, bench.module.idGenerator).changed).toBe(false);
      expect(analyzeSchematic(project, bench.module.symbols).invalidReferences).toEqual([]);
      // Everything lies on the sheet, and the sheet inside what a document may use.
      expect(sheet?.width).toBeLessThanOrEqual(1900);
      for (const symbol of sheet?.symbols ?? []) {
        expect(symbol.x).toBeLessThan(sheet?.width ?? 0);
        expect(Math.abs(symbol.y)).toBeLessThan(1950);
      }
      expect(bench.notices).toEqual([]);
      // Generous for a loaded test machine (measured: 0.3 to 1.3 s); the drawing is made once per change of the circuit.
      expect(elapsed).toBeLessThan(10_000);
    } finally {
      bench.dispose();
    }
  });
});
