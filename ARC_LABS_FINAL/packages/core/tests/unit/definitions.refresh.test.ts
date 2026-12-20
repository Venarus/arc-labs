/**
 * Definition snapshots of a project file and the component library.
 *
 * A project carries a snapshot of the definition of every component it uses. When the library has
 * a newer definition for the same component, the snapshot is replaced only where that cannot change
 * the circuit of the project; every other snapshot stays exactly as it is in the file.
 */
import { describe, expect, it } from 'vitest';
import { embeddedDefinitionResolver, refreshEmbeddedDefinitions, type DefinitionResolver } from '../../src/core/project/definitions';
import { validateProjectDocument } from '../../src/core/validation/projectValidator';
import type { ComponentDefinition, Project } from '@notreda/shared';
import { breadboardDefinition, exampleProject, instanceOf, projectWithParts, readJson, twoPinDefinition } from './helpers';

const libraryOf = (...definitions: ComponentDefinition[]): DefinitionResolver => {
  const byId = new Map(definitions.map((definition) => [definition.id, definition] as const));
  return (id) => byId.get(id);
};

/** The definition the library has today: a control on the 3D model and one more parameter. */
function newerTwoPin(): ComponentDefinition {
  const definition = twoPinDefinition();
  return {
    ...definition,
    parameters: [...definition.parameters, { id: 'pressed', name: { tr: 'Basılı' }, kind: 'boolean', default: false }],
    extensions: { '@notreda/engine3d': { controls: [{ id: 'control-1', node: 'PART__cap', property: 'pressed', action: 'momentary' }] } },
  };
}

describe('refreshing the definition snapshots of a project', () => {
  it('leaves a project alone whose snapshots are what the library has', () => {
    const project = projectWithParts(2);
    const result = refreshEmbeddedDefinitions(project, libraryOf(twoPinDefinition()));
    expect(result.project).toBe(project);
    expect(result.refreshed).toEqual([]);
    expect(result.kept).toEqual([]);
    // The order of the keys of a definition is no difference.
    const reordered = Object.fromEntries(Object.entries(twoPinDefinition()).reverse()) as unknown as ComponentDefinition;
    expect(refreshEmbeddedDefinitions(project, libraryOf(reordered)).project).toBe(project);
  });

  it('leaves a snapshot alone that the library does not know', () => {
    const project = projectWithParts(1);
    const result = refreshEmbeddedDefinitions(project, libraryOf());
    expect(result.project).toBe(project);
    expect(result).toMatchObject({ refreshed: [], kept: [] });
  });

  it('takes the definition of the library when the circuit cannot change, and gives the instances the new parameters', () => {
    const project = projectWithParts(2);
    const edited: Project = { ...project, components: project.components.map((component, index) => (index === 0 ? { ...component, parameters: { value: 470 } } : component)) };
    const frozen = JSON.stringify(edited);
    const newer = newerTwoPin();
    const result = refreshEmbeddedDefinitions(edited, libraryOf(newer));

    expect(result.refreshed).toEqual(['test.two-pin']);
    expect(result.kept).toEqual([]);
    expect(result.project).not.toBe(edited);
    expect(result.project.definitions).toEqual([newer]);
    expect(embeddedDefinitionResolver(result.project)('test.two-pin')).toBe(newer);
    // The value the user set stays; the parameter the definition gained starts with its default.
    expect(result.project.components.map((component) => component.parameters)).toEqual([
      { value: 470, pressed: false },
      { value: 100, pressed: false },
    ]);
    // Everything else of the project is the very same object, and the input was not touched.
    expect(result.project.nets).toBe(edited.nets);
    expect(result.project.wires).toBe(edited.wires);
    expect(result.project.settings).toBe(edited.settings);
    expect(JSON.stringify(edited)).toBe(frozen);
    expect(validateProjectDocument(JSON.parse(JSON.stringify(result.project))).schemaIssues).toEqual([]);
    // Refreshing what is already up to date changes nothing.
    expect(refreshEmbeddedDefinitions(result.project, libraryOf(newer)).project).toBe(result.project);
  });

  it('does not touch the instances when the definition gained no parameter', () => {
    const project = projectWithParts(2);
    const newer: ComponentDefinition = { ...twoPinDefinition(), description: { tr: 'Düzeltilmiş açıklama' } };
    const result = refreshEmbeddedDefinitions(project, libraryOf(newer));
    expect(result.refreshed).toEqual(['test.two-pin']);
    expect(result.project.components).toBe(project.components);
  });

  it('keeps a snapshot whose pins differ from the library: nets and wires address pins by their ID', () => {
    const project = projectWithParts(1);
    const renamed: ComponentDefinition = { ...newerTwoPin(), pins: twoPinDefinition().pins.map((pin) => (pin.id === 'p2' ? { ...pin, id: 'k' } : pin)) };
    const extended: ComponentDefinition = { ...newerTwoPin(), pins: [...twoPinDefinition().pins, { id: 'p3', name: '3', electricalType: 'passive', position: { x: 0, y: 0, z: 0 } }] };
    for (const library of [renamed, extended]) {
      const result = refreshEmbeddedDefinitions(project, libraryOf(library));
      expect(result.project).toBe(project);
      expect(result.refreshed).toEqual([]);
      expect(result.kept).toEqual([{ id: 'test.two-pin', reason: 'pins' }]);
    }
  });

  it('keeps a snapshot whose internal connections differ: they decide which pins share a net', () => {
    const board = breadboardDefinition(2);
    const base = projectWithParts(0);
    const project: Project = { ...base, definitions: [board], components: [instanceOf(board, 'bb1', 'BB1')] };
    const rewired: ComponentDefinition = { ...board, internalConnections: [['A1', 'B1'], ['C1', 'D1', 'E1'], ['A2', 'B2', 'C2', 'D2', 'E2']] };
    expect(refreshEmbeddedDefinitions(project, libraryOf(rewired))).toMatchObject({ refreshed: [], kept: [{ id: 'test.breadboard', reason: 'internal-connections' }] });
    // The same groups written in another order are the same connections.
    const shuffled: ComponentDefinition = {
      ...board,
      description: { tr: 'Yeni açıklama' },
      internalConnections: [...(board.internalConnections ?? [])].reverse().map((group) => [...group].reverse()),
    };
    expect(refreshEmbeddedDefinitions(project, libraryOf(shuffled))).toMatchObject({ refreshed: ['test.breadboard'], kept: [] });
  });

  it('keeps a snapshot when a parameter of the instances is gone, changed its kind or lost an option', () => {
    const withMode: ComponentDefinition = {
      ...twoPinDefinition(),
      parameters: [
        ...twoPinDefinition().parameters,
        { id: 'mode', name: { tr: 'Kip' }, kind: 'enum', default: 'a', options: [{ value: 'a', label: { tr: 'A' } }, { value: 'b', label: { tr: 'B' } }] },
      ],
    };
    const base = projectWithParts(0);
    const project: Project = { ...base, definitions: [withMode], components: [instanceOf(withMode, 'c1', 'X1')] };
    const removed: ComponentDefinition = { ...withMode, parameters: withMode.parameters.filter((parameter) => parameter.id !== 'value') };
    const retyped: ComponentDefinition = { ...withMode, parameters: withMode.parameters.map((parameter) => (parameter.id === 'value' ? { ...parameter, kind: 'string', default: '100' } : parameter)) };
    const fewerOptions: ComponentDefinition = {
      ...withMode,
      parameters: withMode.parameters.map((parameter) => (parameter.id === 'mode' ? { ...parameter, options: [{ value: 'a', label: { tr: 'A' } }] } : parameter)),
    };
    for (const library of [removed, retyped, fewerOptions]) {
      expect(refreshEmbeddedDefinitions(project, libraryOf(library))).toMatchObject({ project, refreshed: [], kept: [{ id: 'test.two-pin', reason: 'parameters' }] });
    }
    // One more option, another default, other limits: the values of the instances are still valid.
    const moreOptions: ComponentDefinition = {
      ...withMode,
      parameters: withMode.parameters.map((parameter) =>
        parameter.id === 'mode' ? { ...parameter, default: 'c', options: [...(parameter.options ?? []), { value: 'c', label: { tr: 'C' } }] } : { ...parameter, max: 2_000_000 },
      ),
    };
    const result = refreshEmbeddedDefinitions(project, libraryOf(moreOptions));
    expect(result.refreshed).toEqual(['test.two-pin']);
    expect(result.project.components[0]?.parameters).toEqual({ value: 100, mode: 'a' });
  });

  it('keeps a snapshot whose symbol or footprint differs: the schematic and the board were drawn with them', () => {
    const drawn: ComponentDefinition = { ...twoPinDefinition(), assets: { symbol: 'symbols/block.json' }, extensions: { '@notreda/pcb-schematic': { symbolId: 'block', footprintId: 'dip8' } } };
    const base = projectWithParts(0);
    const project: Project = { ...base, definitions: [drawn], components: [instanceOf(drawn, 'c1', 'X1')] };
    const otherSymbol: ComponentDefinition = { ...drawn, extensions: { '@notreda/pcb-schematic': { symbolId: 'jfet_n', footprintId: 'dip8' } } };
    const otherAsset: ComponentDefinition = { ...drawn, assets: { symbol: 'symbols/jfet.json' } };
    const otherFootprint: ComponentDefinition = { ...drawn, extensions: { '@notreda/pcb-schematic': { symbolId: 'block', footprintId: 'soic8' } } };
    for (const library of [otherSymbol, otherAsset, otherFootprint]) {
      expect(refreshEmbeddedDefinitions(project, libraryOf(library))).toMatchObject({ project, refreshed: [], kept: [{ id: 'test.two-pin', reason: 'schematic-pcb' }] });
    }
    // What the other modules keep in the definition may change freely.
    const newModel: ComponentDefinition = { ...drawn, simulation: { model: 'resistor' }, extensions: { ...drawn.extensions, '@notreda/simulation': { kind: 'model', modelId: 'resistor' } } };
    expect(refreshEmbeddedDefinitions(project, libraryOf(newModel))).toMatchObject({ refreshed: ['test.two-pin'], kept: [] });
  });

  it('decides for every snapshot on its own', () => {
    const board = breadboardDefinition(2);
    const part = twoPinDefinition();
    const base = projectWithParts(0);
    const project: Project = { ...base, definitions: [board, part], components: [instanceOf(board, 'bb1', 'BB1'), instanceOf(part, 'c1', 'X1')] };
    const rewired: ComponentDefinition = { ...board, internalConnections: [] };
    const result = refreshEmbeddedDefinitions(project, libraryOf(rewired, newerTwoPin()));
    expect(result.refreshed).toEqual(['test.two-pin']);
    expect(result.kept).toEqual([{ id: 'test.breadboard', reason: 'internal-connections' }]);
    expect(result.project.definitions?.[0]).toBe(board);
    expect(result.project.components[0]).toBe(project.components[0]);
    expect(result.project.components[1]?.parameters).toEqual({ value: 100, pressed: false });
  });

  it('works on the example project of the contract and on a project without snapshots', () => {
    const example = exampleProject();
    const library = libraryOf(...(example.definitions ?? []).map((definition) => ({ ...definition, description: { tr: 'Kütüphanedeki güncel tanım' } })));
    const result = refreshEmbeddedDefinitions(example, library);
    expect(result.refreshed.sort()).toEqual((example.definitions ?? []).map((definition) => definition.id).sort());
    expect(validateProjectDocument(JSON.parse(JSON.stringify(result.project))).schemaIssues).toEqual([]);
    const { definitions: _definitions, ...bare } = example;
    expect(refreshEmbeddedDefinitions(bare as Project, library).project).toBe(bare);
    // The file of the contract itself is not written by this test.
    expect(readJson<Project>('contracts/examples/project.example.json')).toEqual(example);
  });
});
