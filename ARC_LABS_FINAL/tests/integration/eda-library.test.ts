/**
 * Every component of the library is registered with the schematic and PCB editors under its
 * own identifier and with its own pin identifiers.
 */
import { electricalPinOf } from '@notreda/components';
import { createPcbSchematicModule, SymbolLibrary, validateSymbolDefinition } from '@notreda/pcb-schematic';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEdaPart, EdaLibrary, formatValue, parseValue, valueText, type EdaPart } from '../../apps/desktop/src/integration/eda/library';
import { loadLibrary, type TestLibrary } from '../support/library';

describe('component library in the schematic and PCB editors', () => {
  let library: TestLibrary;
  let parts: EdaPart[];
  beforeAll(async () => {
    library = await loadLibrary();
    parts = [...library.definitions.values()].map(createEdaPart);
  });

  it('gives every real part a valid symbol and keeps prototyping aids out of the schematic', () => {
    const prototyping = parts.filter((part) => part.role === 'prototyping');
    const bound = parts.filter((part) => part.role === 'part' && !part.generated);
    const generated = parts.filter((part) => part.generated);
    expect(parts).toHaveLength(103);
    expect(prototyping.map((part) => part.core.id).sort()).toEqual(
      ['breadboard-full-830', 'breadboard-half-400', 'breadboard-mini-170', 'jumper-wire-ff', 'jumper-wire-mf', 'jumper-wire-mm', 'pin-header-1x40'].sort(),
    );
    expect(bound).toHaveLength(82);
    expect(generated).toHaveLength(14);
    for (const part of parts) {
      if (part.role === 'prototyping') {
        expect(part.symbol, part.core.id).toBeNull();
        continue;
      }
      expect(part.symbol, part.core.id).not.toBeNull();
      expect(validateSymbolDefinition(part.symbol as NonNullable<EdaPart['symbol']>), part.core.id).toEqual([]);
      expect(part.definition.id).toBe(part.core.id);
      expect(part.definition.symbolId).toBe(part.symbol?.id);
    }
  });

  it('uses the pin identifiers of the library on every symbol', () => {
    const notShown: string[] = [];
    const extraSymbolPins: string[] = [];
    for (const part of parts.filter((candidate) => candidate.role === 'part')) {
      const electrical = new Set(part.core.pins.map((pin) => electricalPinOf(part.core, pin.id)));
      const symbolPins = (part.symbol?.units ?? []).flatMap((unit) => unit.pins.map((pin) => pin.id));
      expect(new Set(symbolPins).size, `${part.core.id}: duplicate pin`).toBe(symbolPins.length);
      for (const pin of symbolPins) {
        if (!electrical.has(pin)) extraSymbolPins.push(`${part.core.id}.${pin}`);
      }
      for (const pin of electrical) {
        const drawn = part.drawnPinOf.get(pin);
        if (drawn === undefined) notShown.push(`${part.core.id}.${pin}`);
        else expect(part.drawnPins.has(drawn), `${part.core.id}.${pin}`).toBe(true);
      }
      // A generated symbol draws every electrical pin.
      if (part.generated) expect(part.drawnPins.size, part.core.id).toBe(electrical.size);
    }
    // Recorded so that a change of the bindings shows up here.
    expect({ notShown, extraSymbolPins }).toMatchSnapshot();
  });

  it('registers all parts with an instance of the editors that starts with an empty library', () => {
    const module = createPcbSchematicModule({ mode: 'controlled', locale: 'tr', symbols: new SymbolLibrary() });
    try {
      const registered = new EdaLibrary(module);
      for (const definition of library.definitions.values()) registered.register(definition);
      // The editors offer exactly the parts of the application's catalogue that can be drawn.
      expect(module.symbols.listSymbols()).toHaveLength(96);
      expect(module.symbols.listComponentDefinitions()).toHaveLength(103);
      expect(module.symbols.symbolForDefinition('led-5mm')?.units[0]?.pins.map((pin) => pin.id).sort()).toEqual(['anode', 'cathode']);
      expect(module.symbols.getComponentDefinition('breadboard-half-400')?.role).toBe('prototyping');
      // Registering the same definition again does nothing; the footprints come from the bindings.
      expect(registered.register(library.get('led-5mm'))).toBe(registered.get('led-5mm'));
      expect(module.footprints.forDefinition(registered.get('resistor-axial')?.definition as never).map((footprint) => footprint.id)).toEqual(['r_axial_p10.16']);
      for (const part of registered.list()) {
        for (const footprintId of part.definition.footprintIds ?? []) {
          expect(module.footprints.has(footprintId), `${part.core.id}: ${footprintId}`).toBe(true);
          // Every pin of the part has a pad on the bound footprint (a pad without a pin is a not-connected lead).
          const pads = new Set(module.footprints.padNumbers(footprintId) ?? []);
          for (const pin of part.definition.pins) {
            if (pin.electricalType !== 'no_connect') expect(pads.has(pin.number), `${part.core.id}: pin ${pin.id} (number ${pin.number}) on ${footprintId}`).toBe(true);
          }
        }
      }
    } finally {
      module.dispose();
    }
  });

  it('writes and reads component values the way they are printed in a schematic', () => {
    expect(formatValue(330, 'Ω')).toBe('330 Ω');
    expect(formatValue(4700, 'Ω')).toBe('4,7 kΩ');
    expect(formatValue(1e-7, 'F')).toBe('100 nF');
    expect(formatValue(0.001, 'H')).toBe('1 mH');
    expect(parseValue('4,7 kΩ')).toBeCloseTo(4700, 9);
    expect(parseValue('4k7')).toBeCloseTo(4700, 9);
    expect(parseValue('100n')).toBeCloseTo(1e-7, 15);
    expect(parseValue('220')).toBe(220);
    expect(parseValue('9 V')).toBe(9);
    expect(parseValue('1,5V')).toBeCloseTo(1.5, 12);
    expect(Number.isNaN(parseValue('abc'))).toBe(true);
  });

  it('prints the quantity a schematic names as the value of a part, not any parameter with a matching unit', () => {
    const printed = (definitionId: string, parameters: Record<string, number> = {}): string => valueText(createEdaPart(library.get(definitionId)), parameters);
    // The principal quantity of the part, with the value of the instance.
    expect(printed('resistor-axial', { resistance: 330 })).toBe('330 Ω');
    expect(printed('capacitor-electrolytic-radial')).toBe('100 µF');
    expect(printed('inductor-axial')).toBe('1 mH');
    expect(printed('thermistor-ntc-10k')).toBe('10 kΩ');
    expect(printed('photoresistor-gl5528')).toBe('15 kΩ');
    // A battery is named by its voltage, not by its internal resistance.
    expect(printed('battery-9v')).toBe('9 V');
    expect(printed('battery-aa')).toBe('1,5 V');
    expect(printed('battery-coin-cr2032')).toBe('3 V');
    expect(printed('power-supply-lab', { voltage: 12 })).toBe('12 V');
    // Contact, winding and element values are properties of the model, not the value of the part.
    expect(printed('button-tactile-6mm')).toBe('B3F-1000');
    expect(printed('switch-reed')).toBe(library.get('switch-reed').partNumber);
    expect(printed('motor-dc-130')).toBe('FA-130RA-2270');
    expect(printed('motor-stepper-28byj48')).toBe('28BYJ-48-5V');
    expect(printed('buzzer-piezo-passive')).toBe('PKM13EPYH4000-A0');
    expect(printed('battery-holder-2aa')).toBe(library.get('battery-holder-2aa').partNumber);
    // Whatever is chosen is a numeric parameter of the definition, so an edited value can be written back.
    const chosen = Object.fromEntries(parts.filter((part) => part.valueParameter !== null).map((part) => [part.core.id, part.valueParameter]));
    for (const [definitionId, parameterId] of Object.entries(chosen)) {
      expect(library.get(definitionId).parameters.find((parameter) => parameter.id === parameterId)?.kind, definitionId).toBe('number');
    }
    expect(chosen).toMatchSnapshot();
  });
});
