import { describe, expect, it } from 'vitest';
import { createCustomFootprint, createDefaultFootprintLibrary, pinIdForPad, validateFootprintDefinition } from '../src/footprints/registry';
import type { FootprintDefinition, FootprintPad } from '../src/footprints/types';
import { createDefaultSymbolLibrary, validateSymbolDefinition } from '../src/symbols/registry';
import type { SymbolDefinition } from '../src/symbols/types';
import { SYMBOL_VERIFICATION } from '../src/symbols/verification';
import { readJson } from './helpers';

const symbols = createDefaultSymbolLibrary();
const footprints = createDefaultFootprintLibrary();

interface PinoutFixture {
  pinouts: Record<string, Record<string, string[]> | string>;
  headers: Record<string, { left: string[]; right: string[] } | string>;
}
const pinoutFixture = readJson<PinoutFixture>('tests/fixtures/datasheet-pinouts.json');

function normalise(label: string): string {
  return label.toUpperCase().replace(/[^A-Z0-9+\-_]/g, '');
}

function pad(definition: FootprintDefinition, number: string): FootprintPad {
  const found = definition.pads.find((entry) => entry.number === number);
  if (!found) {
    throw new Error(`${definition.id} has no pad ${number}`);
  }
  return found;
}

describe('symbol library', () => {
  it('contains at least 100 symbols and every definition is structurally valid', () => {
    const all = symbols.listSymbols();
    expect(all.length).toBeGreaterThanOrEqual(100);
    for (const symbol of all) {
      expect(validateSymbolDefinition(symbol), symbol.id).toEqual([]);
    }
  });

  it('gives every symbol Turkish and English names, a reference prefix and unique pin ids', () => {
    for (const symbol of symbols.listSymbols()) {
      expect(symbol.name.tr.length, symbol.id).toBeGreaterThan(0);
      expect(symbol.name.en.length, symbol.id).toBeGreaterThan(0);
      expect(symbol.referencePrefix, symbol.id).toMatch(/^[A-Z]{1,3}$/);
      const ids = symbol.units.flatMap((unit) => unit.pins.map((pin) => pin.id));
      expect(new Set(ids).size, `${symbol.id}: duplicate pin id`).toBe(ids.length);
    }
  });

  it('keeps every pin connection point on the 2.5 mm module and pointing away from the body', () => {
    for (const symbol of symbols.listSymbols()) {
      for (const unit of symbol.units) {
        for (const pin of unit.pins) {
          expect(Number.isInteger(pin.x / 2.5) && Number.isInteger(pin.y / 2.5), `${symbol.id}.${pin.id} at (${pin.x}, ${pin.y})`).toBe(true);
          expect(['left', 'right', 'up', 'down']).toContain(pin.side);
        }
        const positions = unit.pins.map((pin) => `${pin.x},${pin.y}`);
        expect(new Set(positions).size, `${symbol.id}: two pins on one point`).toBe(positions.length);
      }
    }
  });

  it('draws every pin of the component definition; only "no connect" pins may be left out', () => {
    for (const symbol of symbols.listSymbols()) {
      const definition = symbols.getComponentDefinition(symbol.componentDefinitionId);
      expect(definition, symbol.id).toBeDefined();
      const key = (pin: { id: string; number: string; electricalType: string }): string => `${pin.id}/${pin.number}/${pin.electricalType}`;
      const drawn = new Set(symbol.units.flatMap((unit) => unit.pins).map(key));
      const defined = new Set((definition?.pins ?? []).map(key));
      for (const pin of drawn) {
        expect(defined.has(pin), `${symbol.id}: symbol pin ${pin} is not in the component definition`).toBe(true);
      }
      for (const pin of definition?.pins ?? []) {
        if (!drawn.has(key(pin))) {
          expect(pin.electricalType, `${symbol.id}: pin ${pin.id} is not drawn`).toBe('no_connect');
        }
      }
    }
  });

  it('covers the prioritised component families', () => {
    const categories = new Set(symbols.categories());
    for (const category of ['passive', 'diode', 'transistor', 'switch', 'relay', 'source', 'opamp', 'logic', 'timer', 'ic', 'mcu', 'mcu_board', 'sensor', 'motor', 'display', 'connector', 'regulator']) {
      expect(categories.has(category), category).toBe(true);
    }
    for (const id of ['resistor', 'capacitor', 'inductor', 'potentiometer', 'diode', 'led', 'bjt_npn', 'mosfet_n', 'switch_spst', 'relay_spdt', 'battery', 'dc_source', 'opamp_ideal', 'gate_nand', 'ne555', 'arduino_uno', 'esp32_devkitc', 'stm32_bluepill', 'dht11', 'dc_motor', 'lcd1602', 'conn_01x04']) {
      expect(symbols.getSymbol(id), id).toBeDefined();
    }
  });

  it('finds symbols case and diacritic insensitively in Turkish and English', () => {
    expect(symbols.search('direnç').map((symbol) => symbol.id)).toContain('resistor');
    expect(symbols.search('DIRENC').map((symbol) => symbol.id)).toContain('resistor');
    expect(symbols.search('resistor', 'en').map((symbol) => symbol.id)).toContain('resistor');
    expect(symbols.search('zzz-no-such-part')).toEqual([]);
  });

  it('lists the best match first and everyday parts before their variants', () => {
    const ids = (query: string): string[] => symbols.search(query).map((symbol) => symbol.id);
    // A whole word of the name before a name that merely contains the query.
    expect(ids('led')[0]).toBe('led');
    expect(ids('direnç')[0]).toBe('resistor');
    // The digits end the name of the timer.
    expect(ids('555')[0]).toBe('ne555');
    expect(ids('npn')[0]).toBe('bjt_npn');

    // A host marks its common parts with a priority: they lead the list and win among equal matches.
    const library = createDefaultSymbolLibrary();
    const resistor = library.getSymbol('resistor') as SymbolDefinition;
    const register = (id: string, name: string, priority?: number): void =>
      library.registerSymbol({ ...resistor, id, componentDefinitionId: id, name: { tr: name, en: name }, keywords: [], ...(priority === undefined ? {} : { priority }) });
    register('zz.variant', 'Ayarlı film direnç (özel seri)');
    register('zz.everyday', 'Zımba direnç', 2);
    expect(library.search('')[0]?.id).toBe('zz.everyday');
    const found = library.search('direnç').map((symbol) => symbol.id);
    // An exact name stays first; among the others the marked part wins although it was registered last.
    expect(found[0]).toBe('resistor');
    expect(found.indexOf('zz.everyday')).toBeLessThan(found.indexOf('zz.variant'));
    expect(found.indexOf('zz.everyday')).toBe(1);
    const listed = library.search('').map((symbol) => symbol.id);
    // Symbols without a priority follow by name.
    const names = library.search('').slice(1).map((symbol) => symbol.name.tr);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'tr')));
    expect(listed).toContain('zz.variant');
  });

  it('agrees with the datasheet pin tables for every symbol marked as verified', () => {
    const verified = symbols.listSymbols().filter((symbol) => symbol.verification.status === 'datasheet');
    expect(verified.length).toBe(Object.keys(SYMBOL_VERIFICATION).length);
    for (const symbol of verified) {
      expect(symbol.verification.sources.length, `${symbol.id}: no source`).toBeGreaterThan(0);
      expect(symbol.verification.sources[0]?.url, symbol.id).toMatch(/^https:\/\//);
      const pins = symbol.units.flatMap((unit) => unit.pins);
      const header = pinoutFixture.headers[symbol.id];
      if (header && typeof header !== 'string') {
        // Header boards: pin ids equal the labels printed on the board; every header label must exist.
        const ids = new Set(pins.map((pin) => pin.id));
        for (const label of [...header.left, ...header.right]) {
          expect(ids.has(label), `${symbol.id}: header pin ${label}`).toBe(true);
        }
        expect(ids.size, symbol.id).toBe(new Set([...header.left, ...header.right]).size);
        continue;
      }
      const reference = pinoutFixture.pinouts[symbol.id];
      expect(reference, `${symbol.id} is marked verified but has no reference table`).toBeDefined();
      if (!reference || typeof reference === 'string') {
        continue;
      }
      expect(pins.length, `${symbol.id}: pin count`).toBe(Object.keys(reference).length);
      for (const [number, accepted] of Object.entries(reference)) {
        const pin = pins.find((entry) => entry.number === number);
        expect(pin, `${symbol.id}: no pin with number ${number}`).toBeDefined();
        const labels = [normalise(pin?.id ?? ''), normalise(pin?.name ?? '')];
        expect(labels.some((label) => accepted.map(normalise).includes(label)), `${symbol.id} pin ${number}: ${pin?.id} (${pin?.name}) is not one of ${accepted.join(' / ')}`).toBe(true);
      }
    }
  });

  it('does not mark anything as verified without an entry in the verification table', () => {
    for (const symbol of symbols.listSymbols()) {
      if (symbol.verification.status === 'datasheet') {
        expect(SYMBOL_VERIFICATION[symbol.id], symbol.id).toBeDefined();
      }
    }
  });

  it('never offers breadboards or jumper wires as schematic symbols', () => {
    for (const id of ['breadboard', 'jumper_wire', 'power_rail']) {
      expect(symbols.getComponentDefinition(id)?.role).toBe('prototyping');
      expect(symbols.symbolForDefinition(id)).toBeUndefined();
    }
  });
});

describe('footprint library', () => {
  it('validates every built-in footprint and requires a source for every verified one', () => {
    const all = footprints.list();
    expect(all.length).toBeGreaterThanOrEqual(40);
    for (const footprint of all) {
      expect(validateFootprintDefinition(footprint), footprint.id).toEqual([]);
      if (footprint.verification.status === 'verified') {
        expect(footprint.verification.sources.length, `${footprint.id}: verified without a source`).toBeGreaterThan(0);
      }
      expect(footprint.courtyard.maxX).toBeGreaterThan(footprint.courtyard.minX);
      expect(footprint.courtyard.maxY).toBeGreaterThan(footprint.courtyard.minY);
      for (const entry of footprint.pads) {
        // Every pad lies inside the courtyard, and a drill is smaller than its pad.
        expect(entry.x).toBeGreaterThanOrEqual(footprint.courtyard.minX);
        expect(entry.x).toBeLessThanOrEqual(footprint.courtyard.maxX);
        expect(entry.y).toBeGreaterThanOrEqual(footprint.courtyard.minY);
        expect(entry.y).toBeLessThanOrEqual(footprint.courtyard.maxY);
        if (entry.type === 'through_hole') {
          expect(entry.drill, `${footprint.id} pad ${entry.number}`).toBeDefined();
          expect(entry.drill?.diameter ?? 0).toBeLessThan(Math.min(entry.width, entry.height));
        } else if (entry.type === 'smd') {
          expect(entry.drill, `${footprint.id} pad ${entry.number}`).toBeUndefined();
        }
      }
    }
  });

  it('resolves every footprint a component refers to, and the pads cover all pin numbers', () => {
    for (const definition of symbols.listComponentDefinitions()) {
      for (const footprintId of definition.footprintIds ?? []) {
        const footprint = footprints.get(footprintId);
        expect(footprint, `${definition.id} -> ${footprintId}`).toBeDefined();
        const pads = new Set(footprint?.pads.map((entry) => entry.number));
        for (const pin of definition.pins) {
          expect(pads.has(pin.number), `${definition.id}: pin ${pin.id} (number ${pin.number}) has no pad in ${footprintId}`).toBe(true);
        }
      }
      if (definition.defaultFootprintId) {
        expect(definition.footprintIds ?? []).toContain(definition.defaultFootprintId);
      }
    }
  });

  it('maps pads to pin ids through the pin number, with a per-instance override', () => {
    const definition = symbols.getComponentDefinition('led')!;
    const footprint = footprints.get('led_5mm')!;
    const component = { id: 'c', definitionId: 'led', reference: 'D1', value: '' };
    expect(pinIdForPad(component, definition, pad(footprint, '1'))).toBe('K');
    expect(pinIdForPad(component, definition, pad(footprint, '2'))).toBe('A');
    expect(pinIdForPad({ ...component, padMap: { '1': 'A', '2': 'K' } }, definition, pad(footprint, '1'))).toBe('A');
  });

  describe('dimensions against independent reference values', () => {
    interface PackageReference {
      dip: { pitch: number; rowSpacing: number; footprints: Record<string, number> };
      soic: { pitch: number; footprints: Record<string, number>; rowSpacingRange: [number, number] };
      headers: { pitch: number; footprints: Record<string, number> };
      screwTerminals: { pitch: number; footprints: Record<string, number> };
      axial: Record<string, number>;
      radial: Record<string, number>;
      to: Record<string, number>;
      sot23: { outerLeadSpan: number; rowDistance: number; rowDistanceTolerance: number };
      chip: Record<string, { G: number; Y: number; X: number } | string>;
      tact_6x6: { spanX: number; spanY: number };
      leds: Record<string, { pitch: number; hole: number } | string>;
      arduino_uno_shield: { outline: [number, number]; headers: Array<[string, number, number]>; mountingHoles: Array<[number, number]>; mountingHoleDiameter: number };
      moduleSockets: Record<string, { pitch: number; rowSpacing: number; board: [number, number]; overhangTop: number; left: string[]; right: string[] } | string>;
      'seven_segment_0.56': { pitch: number; rowSpacing: number; hole: number; body: [number, number]; lower: string[]; upper: string[] };
    }
    const reference = readJson<PackageReference>('tests/fixtures/package-reference.json');

    it('dual in-line packages: 2.54 mm pitch, 7.62 mm rows, pin 1 top-left, counter-clockwise numbering', () => {
      for (const [id, count] of Object.entries(reference.dip.footprints)) {
        const footprint = footprints.get(id)!;
        expect(footprint.pads, id).toHaveLength(count);
        const half = count / 2;
        for (let pin = 1; pin <= count; pin += 1) {
          const entry = pad(footprint, String(pin));
          const left = pin <= half;
          const row = left ? pin - 1 : count - pin;
          expect(entry.x, `${id} pin ${pin}`).toBeCloseTo((left ? -1 : 1) * (reference.dip.rowSpacing / 2), 6);
          expect(entry.y, `${id} pin ${pin}`).toBeCloseTo((row - (half - 1) / 2) * reference.dip.pitch, 6);
          expect(entry.type).toBe('through_hole');
        }
        expect(pad(footprint, '1').shape, `${id}: pin 1 marker`).toBe('rect');
      }
    });

    it('SOIC packages: 1.27 mm pitch and a land row distance inside the JEDEC MS-012 range', () => {
      for (const [id, count] of Object.entries(reference.soic.footprints)) {
        const footprint = footprints.get(id)!;
        expect(footprint.pads, id).toHaveLength(count);
        expect(footprint.mounting).toBe('smd');
        const half = count / 2;
        expect(pad(footprint, '2').y - pad(footprint, '1').y, id).toBeCloseTo(reference.soic.pitch, 6);
        const rows = pad(footprint, String(count)).x - pad(footprint, '1').x;
        expect(rows, id).toBeGreaterThanOrEqual(reference.soic.rowSpacingRange[0]);
        expect(rows, id).toBeLessThanOrEqual(reference.soic.rowSpacingRange[1]);
        // Pin 1 and the last pin face each other; pins half and half + 1 too.
        expect(pad(footprint, String(count)).y, id).toBeCloseTo(pad(footprint, '1').y, 6);
        expect(pad(footprint, String(half + 1)).y, id).toBeCloseTo(pad(footprint, String(half)).y, 6);
      }
    });

    it('pin headers and screw terminals: constant pitch along X', () => {
      for (const group of [reference.headers, reference.screwTerminals]) {
        for (const [id, count] of Object.entries(group.footprints)) {
          const footprint = footprints.get(id)!;
          expect(footprint.pads, id).toHaveLength(count);
          for (let pin = 1; pin < count; pin += 1) {
            expect(pad(footprint, String(pin + 1)).x - pad(footprint, String(pin)).x, `${id} ${pin}`).toBeCloseTo(group.pitch, 6);
            expect(pad(footprint, String(pin)).y).toBe(0);
          }
        }
      }
    });

    it('two-lead through-hole parts and TO packages: lead spacing', () => {
      for (const [id, pitch] of Object.entries({ ...reference.axial, ...reference.radial })) {
        const footprint = footprints.get(id)!;
        expect(pad(footprint, '2').x - pad(footprint, '1').x, id).toBeCloseTo(pitch, 6);
      }
      for (const [id, pitch] of Object.entries(reference.to)) {
        const footprint = footprints.get(id)!;
        expect(pad(footprint, '2').x - pad(footprint, '1').x, id).toBeCloseTo(pitch, 6);
        expect(pad(footprint, '3').x - pad(footprint, '2').x, id).toBeCloseTo(pitch, 6);
      }
    });

    it('round LEDs equal the recommended PCB layout of the Kingbright data sheets', () => {
      for (const [id, values] of Object.entries(reference.leds)) {
        if (typeof values === 'string') {
          continue;
        }
        const footprint = footprints.get(id)!;
        expect(footprint.verification.status, id).toBe('verified');
        expect(footprint.pads, id).toHaveLength(2);
        expect(pad(footprint, '2').x - pad(footprint, '1').x, `${id}: lead spacing`).toBeCloseTo(values.pitch, 6);
        for (const number of ['1', '2']) {
          expect(pad(footprint, number).drill?.diameter, `${id}: hole of pad ${number}`).toBeCloseTo(values.hole, 6);
          // The copper ring around the hole is at least 0.3 mm wide.
          expect((pad(footprint, number).width - values.hole) / 2, `${id}: ring of pad ${number}`).toBeGreaterThanOrEqual(0.3);
        }
        // The square pad marks the cathode.
        expect(pad(footprint, '1').shape, id).toBe('rect');
        expect(pad(footprint, '2').shape, id).not.toBe('rect');
      }
    });

    it('Arduino Uno shield: every header hole and mounting hole is where the board file of the Uno R3 has it', () => {
      const uno = reference.arduino_uno_shield;
      const footprint = footprints.get('arduino_uno_shield')!;
      expect(footprint.verification.status).toBe('verified');
      const [width, height] = uno.outline;
      // The board file counts from the lower left corner, Y upwards; the footprint from its centre, Y downwards.
      const local = (x: number, y: number): { x: number; y: number } => ({ x: x - width / 2, y: height / 2 - y });
      const at = (x: number, y: number, type: string) => {
        const target = local(x, y);
        return footprint.pads.find((entry) => entry.type === type && Math.abs(entry.x - target.x) < 1e-6 && Math.abs(entry.y - target.y) < 1e-6);
      };
      expect(footprint.pads.filter((entry) => entry.type === 'through_hole')).toHaveLength(uno.headers.length);
      for (const [label, x, y] of uno.headers) {
        const found = at(x, y, 'through_hole');
        expect(found, `a hole at ${x}, ${y} (${label})`).toBeDefined();
        expect(found?.number, `the signal at ${x}, ${y}`).toBe(label);
      }
      expect(footprint.pads.filter((entry) => entry.type === 'npth')).toHaveLength(uno.mountingHoles.length);
      for (const [x, y] of uno.mountingHoles) {
        expect(at(x, y, 'npth')?.drill?.diameter, `mounting hole at ${x}, ${y}`).toBeCloseTo(uno.mountingHoleDiameter, 6);
      }
      // Between D7 and D8 the headers leave the 2.54 mm grid: 160 mil instead of 100.
      expect(pad(footprint, 'D7').x - pad(footprint, 'D8').x).toBeCloseTo(4.064, 6);
      // The outline that is drawn is the outline of the board.
      expect(footprint.body.width).toBeCloseTo(width, 6);
      expect(footprint.body.length).toBeCloseTo(height, 6);
    });

    it('plug-in boards: pin rows, pitch and pin order of the Arduino Nano and the ESP32-DevKitC', () => {
      for (const [id, values] of Object.entries(reference.moduleSockets)) {
        if (typeof values === 'string') {
          continue;
        }
        const footprint = footprints.get(id)!;
        expect(footprint.verification.status, id).toBe('verified');
        expect(footprint.pads, id).toHaveLength(values.left.length + values.right.length);
        const top = -((values.left.length - 1) * values.pitch) / 2;
        const row = (labels: string[], offset: number, x: number): void => {
          labels.forEach((label, index) => {
            const entry = footprint.pads[offset + index]!;
            expect(entry.number, `${id} pin ${offset + index}`).toBe(label);
            expect(entry.x, `${id} ${label}`).toBeCloseTo(x, 6);
            expect(entry.y, `${id} ${label}`).toBeCloseTo(top + index * values.pitch, 6);
            expect(entry.drill?.diameter, `${id} ${label}`).toBeCloseTo(1.0, 6);
          });
        };
        row(values.left, 0, -values.rowSpacing / 2);
        row(values.right, values.left.length, values.rowSpacing / 2);
        // The body is the board plus what reaches beyond its upper edge (an antenna); the courtyard covers both.
        const [width, length] = values.board;
        expect(footprint.body.width, id).toBeCloseTo(width, 6);
        expect(footprint.body.length, id).toBeCloseTo(length + values.overhangTop, 6);
        expect(footprint.courtyard.minY, id).toBeLessThanOrEqual(-(length / 2 + values.overhangTop));
        expect(footprint.courtyard.maxY, id).toBeGreaterThanOrEqual(length / 2);
        expect(footprint.courtyard.maxY, id).toBeLessThan(length / 2 + 1);
      }
    });

    it('0.56 inch seven-segment display equals the recommended PCB layout of the Kingbright data sheet', () => {
      const values = reference['seven_segment_0.56'];
      const footprint = footprints.get('seven_segment_0.56')!;
      expect(footprint.verification.status).toBe('verified');
      expect(footprint.pads).toHaveLength(values.lower.length + values.upper.length);
      const row = (numbers: string[], y: number): void => {
        numbers.forEach((number, index) => {
          const entry = pad(footprint, number);
          expect(entry.x, `pin ${number}`).toBeCloseTo((index - (numbers.length - 1) / 2) * values.pitch, 6);
          expect(entry.y, `pin ${number}`).toBeCloseTo(y, 6);
          expect(entry.drill?.diameter, `pin ${number}`).toBeCloseTo(values.hole, 6);
          expect((entry.width - values.hole) / 2, `ring of pin ${number}`).toBeGreaterThanOrEqual(0.3);
        });
      };
      // Seen from the front: pins 1-5 along the lower edge, 10-6 along the upper edge.
      row(values.lower, values.rowSpacing / 2);
      row(values.upper, -values.rowSpacing / 2);
      expect(pad(footprint, '1').shape).toBe('rect');
      expect(footprint.body.width).toBeCloseTo(values.body[0], 6);
      expect(footprint.body.length).toBeCloseTo(values.body[1], 6);
    });

    it('chip resistor land patterns equal the Vishay reflow recommendation', () => {
      for (const [id, values] of Object.entries(reference.chip)) {
        if (typeof values === 'string') {
          continue;
        }
        const footprint = footprints.get(id)!;
        const first = pad(footprint, '1');
        const second = pad(footprint, '2');
        expect(second.x - first.x, `${id}: centre distance`).toBeCloseTo(values.G + values.Y, 6);
        expect(first.width, `${id}: pad length`).toBeCloseTo(values.Y, 6);
        expect(first.height, `${id}: pad width`).toBeCloseTo(values.X, 6);
        expect(second.x - second.width / 2 - (first.x + first.width / 2), `${id}: gap`).toBeCloseTo(values.G, 6);
      }
    });

    it('SOT-23 and the 6 mm tactile switch', () => {
      const sot = footprints.get('sot23')!;
      expect(pad(sot, '2').x - pad(sot, '1').x).toBeCloseTo(reference.sot23.outerLeadSpan, 6);
      expect(Math.abs(pad(sot, '1').y - pad(sot, '3').y - reference.sot23.rowDistance)).toBeLessThanOrEqual(reference.sot23.rowDistanceTolerance);
      const tact = footprints.get('tact_6x6')!;
      const xs = tact.pads.map((entry) => entry.x);
      const ys = tact.pads.map((entry) => entry.y);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(reference.tact_6x6.spanX, 6);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(reference.tact_6x6.spanY, 6);
      expect(tact.internallyConnectedPads).toBe(true);
    });
  });

  describe('custom footprints and validation of imported definitions', () => {
    it('builds a DIP from the template and marks it unverified', () => {
      const custom = createCustomFootprint({ template: 'dip', id: 'my_dip6', name: 'DIP-6', pins: 6 });
      expect(validateFootprintDefinition(custom)).toEqual([]);
      expect(custom.pads).toHaveLength(6);
      expect(custom.verification.status).toBe('unverified');
      expect(pad(custom, '2').y - pad(custom, '1').y).toBeCloseTo(2.54, 6);
    });

    it('builds a two-pad chip footprint with the requested dimensions', () => {
      const custom = createCustomFootprint({ template: 'chip', id: 'my_chip', name: 'Chip', padWidth: 1.2, padLength: 0.9, gap: 1.1 });
      expect(validateFootprintDefinition(custom)).toEqual([]);
      expect(pad(custom, '2').x - pad(custom, '1').x).toBeCloseTo(0.9 + 1.1, 6);
    });

    it('rejects malformed definitions with a path to the problem', () => {
      const good = footprints.get('dip8')!;
      const broken = [
        { ...good, id: '' },
        { ...good, pads: [] },
        { ...good, pads: [{ ...good.pads[0]!, width: -1 }, ...good.pads.slice(1)] },
        { ...good, pads: [{ ...good.pads[0]!, drill: { diameter: 5 } }, ...good.pads.slice(1)] },
        { ...good, pads: [{ ...good.pads[0]!, x: Number.NaN }, ...good.pads.slice(1)] },
        { ...good, model: { path: '../../secret/model.glb' } },
        { ...good, model: { path: 'C:/models/part.glb' } },
      ];
      for (const candidate of broken) {
        const issues = validateFootprintDefinition(candidate as FootprintDefinition);
        expect(issues.length, JSON.stringify(candidate).slice(0, 80)).toBeGreaterThan(0);
        expect(issues[0]?.path).toBeTypeOf('string');
      }
      expect(() => footprints.register({ ...good, pads: [] })).toThrowError(/Invalid footprint/);
    });

    it('rejects non-objects without throwing', () => {
      for (const value of [null, undefined, 42, 'dip8', []]) {
        expect(validateFootprintDefinition(value as unknown as FootprintDefinition).length).toBeGreaterThan(0);
      }
    });
  });
});

describe('committed catalogs and provenance record', () => {
  interface CatalogEntry {
    id: string;
    file: string;
    verification: { status: string; sources: Array<{ title: string; url?: string }> };
  }
  interface ProvenanceEntry {
    id: string;
    file: string;
    status: string;
    countsAsValidated: boolean;
  }
  const symbolCatalog = readJson<{ counts: Record<string, number>; symbols: CatalogEntry[] }>('SYMBOL_CATALOG.json');
  const footprintCatalog = readJson<{ counts: Record<string, number>; footprints: CatalogEntry[] }>('FOOTPRINT_CATALOG.json');
  const provenance = readJson<{
    summary: { symbols: Record<string, number>; footprints: Record<string, number> };
    symbols: ProvenanceEntry[];
    footprints: ProvenanceEntry[];
    statements: string[];
  }>('ASSET_PROVENANCE.json');

  it('describe exactly the built-in libraries (run "npm run catalogs" after a library change)', () => {
    const symbolStatus = Object.fromEntries(symbols.listSymbols().map((symbol) => [symbol.id, symbol.verification.status]));
    const footprintStatus = Object.fromEntries(footprints.list().map((footprint) => [footprint.id, footprint.verification.status]));
    expect(Object.fromEntries(symbolCatalog.symbols.map((entry) => [entry.id, entry.verification.status]))).toEqual(symbolStatus);
    expect(Object.fromEntries(footprintCatalog.footprints.map((entry) => [entry.id, entry.verification.status]))).toEqual(footprintStatus);
    expect(Object.fromEntries(provenance.symbols.map((entry) => [entry.id, entry.status]))).toEqual(symbolStatus);
    expect(Object.fromEntries(provenance.footprints.map((entry) => [entry.id, entry.status]))).toEqual(footprintStatus);
    // The exported definition files are the library definitions.
    for (const entry of symbolCatalog.symbols) {
      expect(readJson<unknown>(entry.file), entry.file).toEqual(JSON.parse(JSON.stringify(symbols.getSymbol(entry.id))));
    }
    for (const entry of footprintCatalog.footprints) {
      expect(readJson<unknown>(entry.file), entry.file).toEqual(JSON.parse(JSON.stringify(footprints.get(entry.id))));
    }
  });

  it('count only document-checked entries as validated', () => {
    const count = (entries: ProvenanceEntry[], status: string): number => entries.filter((entry) => entry.status === status).length;
    expect(symbolCatalog.counts).toMatchObject({
      available: symbols.listSymbols().length,
      generic: count(provenance.symbols, 'generic'),
      datasheetVerified: count(provenance.symbols, 'datasheet'),
      unverified: count(provenance.symbols, 'unverified'),
    });
    expect(provenance.summary.symbols).toEqual(symbolCatalog.counts);
    expect(footprintCatalog.counts).toMatchObject({
      available: footprints.list().length,
      verified: count(provenance.footprints, 'verified'),
      unverified: count(provenance.footprints, 'unverified'),
    });
    expect(provenance.symbols.every((entry) => entry.countsAsValidated === (entry.status === 'datasheet'))).toBe(true);
    expect(provenance.footprints.every((entry) => entry.countsAsValidated === (entry.status === 'verified'))).toBe(true);
    // Every validated entry names the document it was compared with.
    for (const entry of [...symbolCatalog.symbols, ...footprintCatalog.footprints]) {
      if (entry.verification.status === 'datasheet' || entry.verification.status === 'verified') {
        expect(entry.verification.sources.length, entry.id).toBeGreaterThan(0);
        expect(entry.verification.sources.every((source) => /^https:\/\//.test(source.url ?? '')), entry.id).toBe(true);
      }
    }
    expect(provenance.statements.join(' ')).toMatch(/No file of another schematic or footprint library/);
  });
});
