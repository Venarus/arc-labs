/**
 * Parts that got a proper schematic symbol - junction FET, thyristor, triac, PTC thermistor, DIP
 * switch, rotary encoder, stepper motor - and the bench instruments: built on the bench, drawn in
 * the schematic with their own symbols, connected pin for pin, and kept off the board where they
 * do not belong on one.
 */
import { analyzeSchematic, deriveNets, generateNetlist, pinKey, type Net as EdaNet } from '@notreda/pcb-schematic';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEdaBench, type EdaBench } from '../support/eda';
import { Lab, simulate } from '../support/lab';

const partition = (nets: readonly EdaNet[]): string[] => nets.map((net) => net.pins.map((pin) => `${pin.componentId}.${pin.pinId}`).sort().join(' ')).sort();

describe('schematic symbols of thyristors, JFETs, switches and bench instruments', () => {
  let lab: Lab;
  let bench: EdaBench;

  beforeAll(async () => {
    lab = await Lab.create('Yeni simgeler');
    // A lamp dimmer in miniature and a measuring set-up around it; the circuit only has to be
    // connected well enough to give every pin of every new symbol a net.
    lab.add('power-supply-lab', { reference: 'PS1', parameters: { voltage: 12, outputEnabled: true } });
    lab.add('jfet-n-2n5457', { reference: 'Q1' });
    lab.add('scr-bt151', { reference: 'Q2' });
    lab.add('triac-bt136', { reference: 'Q3' });
    lab.add('thermistor-ptc', { reference: 'TH1' });
    lab.add('switch-dip-4', { reference: 'SW1' });
    lab.add('encoder-rotary-ec11', { reference: 'SW2' });
    lab.add('motor-stepper-28byj48', { reference: 'M1' });
    lab.add('instrument-multimeter', { reference: 'MM1' });
    lab.add('instrument-oscilloscope', { reference: 'OSC1' });
    lab.add('instrument-function-generator', { reference: 'FG1' });
    lab.add('resistor-axial', { reference: 'R1', parameters: { resistance: 100 } });
    lab.add('resistor-axial', { reference: 'R2', parameters: { resistance: 470 } });
    lab.add('resistor-axial', { reference: 'R3', parameters: { resistance: 100 } });

    // Supply rail through the PTC to two loads; the thyristor switches one to ground, the triac the other.
    lab.wire('PS1.pos', 'TH1.1');
    lab.wire('TH1.2', 'R1.1');
    lab.wire('R1.2', 'Q2.a');
    lab.wire('Q2.k', 'PS1.neg');
    lab.wire('TH1.2', 'R3.1');
    lab.wire('R3.2', 'Q3.mt2');
    lab.wire('Q3.mt1', 'PS1.neg');
    // Gates: the DIP switch feeds them from the rail through R2.
    lab.wire('PS1.pos', 'R2.1');
    lab.wire('R2.2', 'SW1.p1');
    lab.wire('SW1.p8', 'Q2.g');
    lab.wire('R2.2', 'SW1.p2');
    lab.wire('SW1.p7', 'Q3.g');
    // JFET as a source follower on the generator signal.
    lab.wire('FG1.out', 'Q1.g');
    lab.wire('FG1.gnd', 'PS1.neg');
    lab.wire('Q1.d', 'PS1.pos');
    lab.wire('Q1.s', 'SW1.p3');
    lab.wire('SW1.p6', 'PS1.neg');
    // Encoder contacts and the stepper coils on the fourth switch.
    lab.wire('SW2.c', 'PS1.neg');
    lab.wire('SW2.a', 'SW1.p4');
    lab.wire('SW2.b', 'SW1.p5');
    lab.wire('SW2.s1', 'M1.blue');
    lab.wire('SW2.s2', 'M1.pink');
    lab.wire('M1.red', 'PS1.pos');
    lab.wire('M1.yellow', 'PS1.neg');
    lab.wire('M1.orange', 'PS1.neg');
    // Instruments: the meter across the load, the oscilloscope on the gate and the source.
    lab.wire('MM1.v', 'R1.2');
    lab.wire('MM1.com', 'PS1.neg');
    lab.wire('OSC1.ch1', 'Q1.g');
    lab.wire('OSC1.ch2', 'Q1.s');
    lab.wire('OSC1.gnd', 'PS1.neg');
    bench = createEdaBench(lab);
  });
  afterAll(() => bench?.dispose());

  it('draws every part with its own symbol instead of a generated block', () => {
    const project = bench.project();
    const symbolOf = (reference: string) => {
      const definitionId = lab.component(reference).definitionId;
      const definition = bench.module.symbols.getComponentDefinition(definitionId);
      const symbol = definition?.symbolId ? bench.module.symbols.getSymbol(definition.symbolId) : undefined;
      if (!symbol) throw new Error(`${reference} has no symbol`);
      return symbol;
    };
    const expected: Record<string, { pins: string[]; note?: RegExp }> = {
      Q1: { pins: ['d', 'g', 's'] },
      Q2: { pins: ['a', 'g', 'k'] },
      Q3: { pins: ['g', 'mt1', 'mt2'] },
      TH1: { pins: ['1', '2'] },
      SW1: { pins: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'] },
      SW2: { pins: ['a', 'b', 'c', 's1', 's2'] },
      M1: { pins: ['blue', 'orange', 'pink', 'red', 'yellow'] },
      MM1: { pins: ['a', 'com', 'v'] },
      OSC1: { pins: ['ch1', 'ch2', 'gnd'] },
      FG1: { pins: ['gnd', 'out'] },
    };
    for (const [reference, { pins }] of Object.entries(expected)) {
      const symbol = symbolOf(reference);
      // A generated block symbol says so in its verification note; these are drawn symbols.
      expect(symbol.verification?.note ?? '', reference).not.toMatch(/Generated block symbol/);
      expect(symbol.units.flatMap((unit) => unit.pins.map((pin) => pin.id)).sort(), reference).toEqual(pins);
    }
    // The pad numbers of the transistor-like parts are those of their packages.
    const numbers = (reference: string): Record<string, string> => Object.fromEntries(symbolOf(reference).units.flatMap((unit) => unit.pins.map((pin) => [pin.id, pin.number])));
    expect(numbers('Q1')).toEqual({ d: '1', s: '2', g: '3' });
    expect(numbers('Q2')).toEqual({ k: '1', a: '2', g: '3' });
    expect(numbers('Q3')).toEqual({ mt1: '1', mt2: '2', g: '3' });
    expect(numbers('SW1')).toEqual({ p1: '1', p2: '2', p3: '3', p4: '4', p5: '5', p6: '6', p7: '7', p8: '8' });
    expect(numbers('M1')).toEqual({ blue: '1', pink: '2', yellow: '3', orange: '4', red: '5' });
    expect(project.components).toHaveLength(14);
  });

  it('connects in the drawing exactly the nets of the bench, pin for pin', () => {
    const project = bench.project();
    expect(bench.service.getState().notes).toEqual([]);
    const derived = deriveNets(project, bench.module.symbols, bench.module.idGenerator);
    expect(partition(derived.nets)).toEqual(partition(project.nets));
    const connectivity = analyzeSchematic(project, bench.module.symbols);
    expect(connectivity.invalidReferences).toEqual([]);
    for (const net of project.nets) {
      const groups = new Set(net.pins.map((pin) => connectivity.groupOfPin.get(pinKey(pin.componentId, pin.pinId))));
      expect(groups.size, net.name).toBe(1);
      expect(groups.has(undefined), net.name).toBe(false);
    }
    // Every pin of the project that is wired on the bench is in a net of the schematic.
    const drawn = new Set(project.nets.flatMap((net) => net.pins.map((pin) => `${pin.componentId}.${pin.pinId}`)));
    for (const net of lab.project.nets) {
      for (const pin of net.pins) expect(drawn.has(`${pin.componentId}.${pin.pinId}`), `${lab.project.components.find((component) => component.id === pin.componentId)?.reference}.${pin.pinId}`).toBe(true);
    }
  });

  it('keeps the bench instruments off the board and sends the parts with a package to it', () => {
    // The netlist the board is made from: what has no place on a board is listed as excluded, with the reason.
    const netlist = generateNetlist(bench.project(), bench.module.symbols, 'pcb');
    const placed = netlist.components.map((component) => component.reference).sort();
    const excluded = Object.fromEntries(netlist.excluded.map((entry) => [entry.reference, entry.reason]));
    // Instruments have no land pattern: they are measuring equipment, not parts of the product.
    for (const instrument of ['MM1', 'OSC1', 'FG1', 'PS1']) {
      expect(placed, instrument).not.toContain(instrument);
      expect(['virtual', 'no_footprint'], instrument).toContain(excluded[instrument]);
    }
    for (const part of ['Q1', 'Q2', 'Q3', 'TH1', 'SW1', 'M1', 'R1', 'R2', 'R3']) expect(placed, part).toContain(part);
    const footprints = Object.fromEntries(netlist.components.map((component) => [component.reference, component.footprintId]));
    expect(footprints).toMatchObject({ Q1: 'to92_wide_p2.54', Q2: 'to220_vertical', Q3: 'to220_vertical', SW1: 'dip8', M1: 'pinheader_1x05' });
  });

  it('simulates the same circuit the schematic shows', async () => {
    // All switches open: no gate current, thyristor and triac block, the meter sees the supply.
    const blocked = await simulate(lab);
    expect(blocked.result.status).toBe('completed');
    expect(Math.abs(blocked.current('R1.1'))).toBeLessThan(1e-4);
    expect(Number(blocked.quantities('MM1').reading)).toBeGreaterThan(11);

    // Switch 1 and 2 closed: both gates get more than their trigger current, both loads carry current.
    lab.setParameter('SW1', 'switch1', true);
    lab.setParameter('SW1', 'switch2', true);
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    // The PTC in the rail limits the current; each load still carries tens of milliamperes.
    expect(Math.abs(run.current('R1.1'))).toBeGreaterThan(0.02);
    expect(Math.abs(run.current('R3.1'))).toBeGreaterThan(0.02);
    // The meter across the conducting thyristor reads its on-state voltage, far below the supply.
    const reading = Number(run.quantities('MM1').reading);
    expect(reading).toBeGreaterThan(0.3);
    expect(reading).toBeLessThan(2.5);
  });
});
