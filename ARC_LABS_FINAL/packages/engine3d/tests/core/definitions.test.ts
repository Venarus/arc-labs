import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../../src/components/ComponentRegistry';
import { resolveDefinition } from '../../src/components/resolvedDefinition';
import {
  defaultBounds,
  DEFINITION_EXTENSION_VERSION,
  readDefinitionExtension,
  toCoreDefinition,
  toEngineDefinition,
} from '../../src/integration/core/definitions';
import { DefinitionSync } from '../../src/integration/core/definitionSync';
import type { DefinitionProblem } from '../../src/integration/core/definitionSync';
import type { CoreComponentDefinition } from '../../src/integration/core/hostTypes';
import { ENGINE3D_MODULE_ID } from '../../src/integration/core/hostTypes';
import type { ComponentDefinition } from '../../src/shared/contract';
import { isEngineError } from '../../src/shared/errors';
import { DEF, testDefinitions } from '../helpers/workspace';
import { expectContractValid } from './contractSchema';

/**
 * Component definitions travel between the shared contract and the engine. The contract has
 * the fields every module needs; what only the 3D engine needs is carried in
 * `extensions['@notreda/engine3d']`.
 */

/** A definition as another module would write it: contract fields only, no engine extension. */
function plainResistor(): CoreComponentDefinition {
  return {
    schemaVersion: '1.0.0',
    id: 'sample.resistor',
    version: '1.0.0',
    name: { tr: 'Direnç', en: 'Resistor' },
    description: { tr: 'Eksenel bacaklı direnç.', en: 'Axial resistor.' },
    category: 'resistors',
    referencePrefix: 'R',
    pins: [
      { id: 'p1', name: '1', number: '1', electricalType: 'passive', position: { x: -5.08, y: 0, z: 0 } },
      { id: 'p2', name: '2', number: '2', electricalType: 'passive', position: { x: 5.08, y: 0, z: 0 } },
    ],
    parameters: [
      { id: 'resistance', name: { tr: 'Direnç', en: 'Resistance' }, kind: 'number', unit: 'Ω', default: 1000 },
      { id: 'tolerance', name: { tr: 'Tolerans' }, kind: 'string', default: '5%' },
    ],
    dimensions: { width: 10.16, height: 2.3, depth: 2.3 },
    assets: {},
  };
}

/** What the conversion to the contract and back is allowed to change. */
function normalized(definition: ComponentDefinition): ComponentDefinition {
  return {
    ...definition,
    pins: definition.pins.map((pin) => ({ ...pin, electricalType: pin.electricalType ?? 'unspecified' })),
  };
}

describe('engine definition -> shared contract', () => {
  const definitions = testDefinitions();

  it('covers all temporary test components', () => {
    expect(definitions.map((definition) => definition.id).sort()).toEqual(Object.values(DEF).sort());
  });

  it.each(definitions.map((definition) => [definition.id, definition] as const))(
    '%s is a valid ComponentDefinition of contract 1.0.0',
    (_id, definition) => {
      const core = toCoreDefinition(definition);
      expectContractValid('ComponentDefinition', core);
      expect(core.schemaVersion).toBe('1.0.0');
      expect(core.pins.map((pin) => pin.id)).toEqual(definition.pins.map((pin) => pin.id));
      expect(core.assets.model).toBe(definition.asset?.uri);
      // The contract knows millimetres as width (X), height (Y), depth (Z).
      expect(core.dimensions).toEqual({ width: definition.dimensions.x, height: definition.dimensions.y, depth: definition.dimensions.z });
    },
  );

  it.each(definitions.map((definition) => [definition.id, definition] as const))(
    '%s comes back unchanged from the contract',
    (_id, definition) => {
      const back = toEngineDefinition(toCoreDefinition(definition));
      expect(back).toEqual(normalized(definition));
    },
  );

  it('survives JSON serialization, as a definition embedded in a project file does', () => {
    for (const definition of definitions) {
      const stored = JSON.parse(JSON.stringify(toCoreDefinition(definition))) as CoreComponentDefinition;
      expect(toEngineDefinition(stored)).toEqual(normalized(definition));
    }
  });

  it('maps the engine categories to categories of the contract and keeps its own in the extension', () => {
    const byId = new Map(definitions.map((definition) => [definition.id, toCoreDefinition(definition)]));
    expect(byId.get(DEF.breadboard830)?.category).toBe('breadboards');
    expect(byId.get(DEF.arduino)?.category).toBe('microcontrollers');
    expect(byId.get(DEF.resistor)?.category).toBe('resistors');
    expect(byId.get(DEF.capacitor)?.category).toBe('capacitors');
    expect(byId.get(DEF.ledRed)?.category).toBe('diodes');
    for (const [id, core] of byId) {
      const original = definitions.find((definition) => definition.id === id) as ComponentDefinition;
      const extension = readDefinitionExtension(core);
      expect(extension?.formatVersion).toBe(DEFINITION_EXTENSION_VERSION);
      expect(extension?.category ?? core.category).toBe(original.category);
    }
  });

  it('writes internal connections as plain pin groups and keeps their names in the extension', () => {
    const board = definitions.find((definition) => definition.id === DEF.breadboard830) as ComponentDefinition;
    const core = toCoreDefinition(board);
    const groups = (board.connectionGroups ?? []).filter((group) => group.pinIds.length >= 2);
    expect(core.internalConnections).toEqual(groups.map((group) => group.pinIds));
    expect(readDefinitionExtension(core)?.connectionGroups?.map((group) => group.id)).toEqual(groups.map((group) => group.id));
    // Split power rails: the bridges between the rail halves are engine data.
    expect(readDefinitionExtension(core)?.configurableLinks?.map((link) => link.id)).toEqual(
      (board.configurableLinks ?? []).map((link) => link.id),
    );
  });

  it('stores what most pins share once, not once per pin', () => {
    const board = definitions.find((definition) => definition.id === DEF.breadboard830) as ComponentDefinition;
    const extension = readDefinitionExtension(toCoreDefinition(board));
    // The holes state no electrical type; the contract requires one ("passive"), so the
    // engine's own value is kept next to the contact style.
    expect(extension?.pinDefaults).toEqual({ contact: 'breadboard-hole', electricalType: 'unspecified' });
    expect(Object.keys(extension?.pins ?? {})).toHaveLength(0);
    expect(board.pins).toHaveLength(830);
  });

  it('marks the test components as temporary', () => {
    for (const definition of definitions) {
      expect(readDefinitionExtension(toCoreDefinition(definition))?.temporaryTestAsset).toBe(true);
      expect(toCoreDefinition(definition).name.tr).toMatch(/\(test\)$/);
    }
  });
});

describe('shared contract -> engine definition', () => {
  it('uses documented defaults for a definition without the engine extension', () => {
    const engine = toEngineDefinition(plainResistor());
    expect(engine.name).toBe('Direnç');
    expect(engine.names).toEqual({ tr: 'Direnç', en: 'Resistor' });
    expect(engine.description).toBe('Eksenel bacaklı direnç.');
    expect(engine.designatorPrefix).toBe('R');
    expect(engine.category).toBe('resistors');
    expect(engine.asset).toBeUndefined();
    expect(engine.dimensions).toEqual({ x: 10.16, y: 2.3, z: 2.3 });
    // Centred on the origin in X and Z, standing on the bench.
    expect(engine.bounds).toEqual({ min: { x: -5.08, y: 0, z: -1.15 }, max: { x: 5.08, y: 2.3, z: 1.15 } });
    expect(engine.placement).toEqual({ mounting: 'free', rotationStep: 90 });
    expect(engine.pins).toEqual([
      { id: 'p1', name: '1', label: '1', electricalType: 'passive', contact: 'lead', position: { x: -5.08, y: 0, z: 0 } },
      { id: 'p2', name: '2', label: '2', electricalType: 'passive', contact: 'lead', position: { x: 5.08, y: 0, z: 0 } },
    ]);
    expect(engine.defaultProperties).toEqual({ resistance: 1000, tolerance: '5%' });
    expect(engine.connectionGroups).toBeUndefined();
  });

  it('names the definition in the requested language and falls back to Turkish', () => {
    expect(toEngineDefinition(plainResistor(), { language: 'en' }).name).toBe('Resistor');
    expect(toEngineDefinition(plainResistor(), { language: 'de' }).name).toBe('Direnç');
    expect(toEngineDefinition(plainResistor(), { language: 'en' }).description).toBe('Axial resistor.');
  });

  it('treats the pins of a breadboard as holes and those of everything else as leads', () => {
    const board: CoreComponentDefinition = { ...plainResistor(), id: 'sample.board', category: 'breadboards', referencePrefix: 'BB' };
    expect(toEngineDefinition(board).pins.every((pin) => pin.contact === 'breadboard-hole')).toBe(true);
    expect(toEngineDefinition(plainResistor()).pins.every((pin) => pin.contact === 'lead')).toBe(true);
  });

  it('reads the model path, the simulation model and the pin directions', () => {
    const definition: CoreComponentDefinition = {
      ...plainResistor(),
      assets: { model: 'parts/resistor.gltf', symbol: 'symbols/resistor.svg' },
      simulation: { model: 'spice.resistor' },
      pins: [
        { id: 'p1', name: '1', electricalType: 'power-in', position: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: -1, z: 0 } },
        { id: 'p2', name: '2', electricalType: 'no-connect', position: { x: 1, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } },
      ],
    };
    const engine = toEngineDefinition(definition);
    expect(engine.asset).toEqual({ uri: 'parts/resistor.gltf', format: 'gltf', units: 'm' });
    expect(engine.simulationModel).toBe('spice.resistor');
    expect(engine.schematicSymbol).toBe('symbols/resistor.svg');
    expect(engine.pins[0]?.electricalType).toBe('power');
    expect(engine.pins[0]?.direction).toEqual({ x: 0, y: -1, z: 0 });
    // A direction without length says nothing; the engine default applies.
    expect(engine.pins[1]?.direction).toBeUndefined();
    expect(engine.pins[1]?.electricalType).toBe('unspecified');
  });

  it('merges overlapping internal connections into one group', () => {
    const definition: CoreComponentDefinition = {
      ...plainResistor(),
      pins: ['a', 'b', 'c', 'd', 'e'].map((id, index) => ({
        id,
        name: id,
        electricalType: 'passive' as const,
        position: { x: index * 2.54, y: 0, z: 0 },
      })),
      internalConnections: [
        ['a', 'b'],
        ['d', 'e'],
        ['b', 'c'],
        ['a', 'missing'],
      ],
    };
    const groups = toEngineDefinition(definition).connectionGroups ?? [];
    expect(groups.map((group) => [...group.pinIds].sort())).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ]);
    const resolved = resolveDefinition(toEngineDefinition(definition));
    expect(resolved.pinById.get('a')?.groupId).toBe(resolved.pinById.get('c')?.groupId);
    expect(resolved.pinById.get('a')?.groupId).not.toBe(resolved.pinById.get('d')?.groupId);
  });

  it('applies the engine extension: contact styles, bounds, placement, per-pin data', () => {
    const definition: CoreComponentDefinition = {
      ...plainResistor(),
      extensions: {
        [ENGINE3D_MODULE_ID]: {
          formatVersion: '1.0.0',
          category: 'passive',
          bounds: { min: { x: -6, y: -3, z: -1.2 }, max: { x: 6, y: 1.2, z: 1.2 } },
          placement: { mounting: 'through-hole', rotationStep: 90, allowTilt: false },
          pinDefaults: { contact: 'lead', capacity: 2 },
          pins: { p2: { contact: 'male-pin', wireAnchor: { x: 5.08, y: 1, z: 0 }, label: 'İKİ' } },
        },
        'another.module': { anything: true },
      },
    };
    const engine = toEngineDefinition(definition);
    expect(engine.category).toBe('passive');
    expect(engine.bounds.min.y).toBe(-3);
    expect(engine.placement.mounting).toBe('through-hole');
    expect(engine.pins[0]).toMatchObject({ contact: 'lead', capacity: 2, label: '1' });
    // An entry for a pin replaces the defaults as a whole.
    expect(engine.pins[1]).toMatchObject({ contact: 'male-pin', label: 'İKİ', wireAnchor: { x: 5.08, y: 1, z: 0 } });
    expect(engine.pins[1]?.capacity).toBeUndefined();
  });

  it('ignores an extension of another major version or of the wrong shape', () => {
    const withExtension = (extension: unknown): CoreComponentDefinition => ({
      ...plainResistor(),
      extensions: { [ENGINE3D_MODULE_ID]: extension },
    });
    expect(readDefinitionExtension(withExtension({ formatVersion: '2.0.0', category: 'x' }))).toBeNull();
    expect(readDefinitionExtension(withExtension('text'))).toBeNull();
    expect(readDefinitionExtension(withExtension({ category: 'x' }))).toBeNull();
    expect(readDefinitionExtension(plainResistor())).toBeNull();
    expect(toEngineDefinition(withExtension({ formatVersion: '2.0.0', category: 'x' })).category).toBe('resistors');
  });

  it('rejects a definition whose extension cannot be used, and says why', () => {
    const broken: CoreComponentDefinition = {
      ...plainResistor(),
      extensions: {
        [ENGINE3D_MODULE_ID]: { formatVersion: '1.0.0', placement: { mounting: 'upside-down' } },
      },
    };
    let caught: unknown;
    try {
      toEngineDefinition(broken);
    } catch (error) {
      caught = error;
    }
    expect(isEngineError(caught)).toBe(true);
    expect(isEngineError(caught) && caught.code).toBe('DEFINITION_INVALID');
    expect(isEngineError(caught) && caught.params).toMatchObject({ definitionId: 'sample.resistor', reason: 'placement' });
  });

  it('gives a definition without size a small box instead of failing', () => {
    const flat: CoreComponentDefinition = { ...plainResistor(), dimensions: { width: 0, height: 0, depth: 0 } };
    const engine = toEngineDefinition(flat);
    expect(engine.dimensions).toEqual({ x: 0.1, y: 0.1, z: 0.1 });
    expect(engine.bounds).toEqual(defaultBounds({ width: 0, height: 0, depth: 0 }));
    expect(engine.bounds.max.y).toBeGreaterThan(engine.bounds.min.y);
  });
});

describe('definitions of the host in the registry of the engine', () => {
  function setup(initial: CoreComponentDefinition[]): {
    registry: ComponentRegistry;
    sync: DefinitionSync;
    problems: DefinitionProblem[];
    host: Map<string, CoreComponentDefinition>;
  } {
    const host = new Map(initial.map((definition) => [definition.id, definition]));
    const registry = new ComponentRegistry();
    const problems: DefinitionProblem[] = [];
    const sync = new DefinitionSync(
      registry,
      { resolve: (definitionId) => host.get(definitionId), list: () => Array.from(host.values()), subscribe: () => () => undefined },
      (problem) => problems.push(problem),
    );
    return { registry, sync, problems, host };
  }

  it('registers a definition when it is first needed and not again', () => {
    const { registry, sync } = setup([plainResistor()]);
    expect(registry.has('sample.resistor')).toBe(false);
    expect(sync.ensure('sample.resistor')).toBe(true);
    expect(registry.get('sample.resistor')?.definition.name).toBe('Direnç');
    expect(sync.ensure('sample.resistor')).toBe(false);
  });

  it('does not rebuild anything for an equal copy, and rebuilds for a changed definition', () => {
    const { registry, sync, host } = setup([plainResistor()]);
    sync.ensure('sample.resistor');
    const first = registry.get('sample.resistor');

    host.set('sample.resistor', JSON.parse(JSON.stringify(plainResistor())) as CoreComponentDefinition);
    expect(sync.refresh()).toBe(false);
    expect(registry.get('sample.resistor')).toBe(first);

    host.set('sample.resistor', { ...plainResistor(), dimensions: { width: 12, height: 3, depth: 3 } });
    expect(sync.refresh()).toBe(true);
    expect(registry.get('sample.resistor')?.definition.dimensions.x).toBe(12);
  });

  it('leaves an unknown definition unknown and picks it up when the library delivers it', () => {
    const { registry, sync, host, problems } = setup([]);
    expect(sync.ensure('sample.resistor')).toBe(false);
    expect(registry.has('sample.resistor')).toBe(false);
    host.set('sample.resistor', plainResistor());
    expect(sync.refresh()).toBe(true);
    expect(registry.has('sample.resistor')).toBe(true);
    expect(problems).toEqual([]);
  });

  it('reports an unusable engine extension and falls back to the defaults', () => {
    const broken: CoreComponentDefinition = {
      ...plainResistor(),
      extensions: { [ENGINE3D_MODULE_ID]: { formatVersion: '1.0.0', placement: { mounting: 'upside-down' } } },
    };
    const { registry, sync, problems } = setup([broken]);
    expect(sync.ensure('sample.resistor')).toBe(true);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.definitionId).toBe('sample.resistor');
    expect(problems[0]?.error.code).toBe('DEFINITION_INVALID');
    expect(sync.problemOf('sample.resistor')?.code).toBe('DEFINITION_INVALID');
    // Usable with the defaults: the user can still see and wire the part.
    expect(registry.get('sample.resistor')?.definition.placement).toEqual({ mounting: 'free', rotationStep: 90 });
    // The same problem is not reported again for the same definition.
    sync.refresh();
    expect(problems).toHaveLength(1);
  });

  it('keeps a definition out when even the shared part cannot be used', () => {
    const duplicatePins: CoreComponentDefinition = {
      ...plainResistor(),
      pins: [
        { id: 'p1', name: '1', electricalType: 'passive', position: { x: 0, y: 0, z: 0 } },
        { id: 'p1', name: '1 again', electricalType: 'passive', position: { x: 1, y: 0, z: 0 } },
      ],
    };
    const { registry, sync, problems } = setup([duplicatePins]);
    expect(sync.ensure('sample.resistor')).toBe(false);
    expect(registry.has('sample.resistor')).toBe(false);
    expect(problems[0]?.error.code).toBe('ID_DUPLICATE');
  });
});
