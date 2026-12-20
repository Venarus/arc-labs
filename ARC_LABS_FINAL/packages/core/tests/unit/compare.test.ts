import { describe, expect, it } from 'vitest';
import { compareProjects, sameCircuit } from '../../src/core/project/compare';
import { connectPins, removeWire } from '../../src/core/project/connectivity';
import { embeddedDefinitionResolver } from '../../src/core/project/definitions';
import { ProjectSession } from '../../src/core/project/projectSession';
import type { Project } from '@notreda/shared';
import { instanceOf, pin, projectWithParts, twoPinDefinition } from './helpers';

const connect = (project: Project, a: [string, string], b: [string, string]): Project =>
  connectPins(project, pin(...a), pin(...b), { resolver: embeddedDefinitionResolver(project) }).project;

/** X1 — X2 — X3 in a chain: NET1 = X1.p2 + X2.p1, NET2 = X2.p2 + X3.p1. */
function chain(): Project {
  let project = projectWithParts(3);
  project = connect(project, ['c1', 'p2'], ['c2', 'p1']);
  project = connect(project, ['c2', 'p2'], ['c3', 'p1']);
  return project;
}

describe('project comparison', () => {
  it('a document compared with itself or with a copy is identical', () => {
    const project = chain();
    const same = compareProjects(project, project);
    expect(same.identical).toBe(true);
    expect(same.sameProject).toBe(true);
    // Key order in a stored file does not matter.
    const reverseKeys = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reverseKeys);
      if (value === null || typeof value !== 'object') return value;
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).reverse().map(([key, entry]) => [key, reverseKeys(entry)]));
    };
    const reordered = reverseKeys(project) as Project;
    expect(Object.keys(reordered)[0]).not.toBe(Object.keys(project)[0]);
    expect(compareProjects(project, reordered).identical).toBe(true);
  });

  it('reports added and removed parts with the pins that joined or left nets', () => {
    const before = chain();
    const definition = twoPinDefinition();
    let after: Project = { ...before, components: [...before.components.filter((component) => component.id !== 'c3'), instanceOf(definition, 'c4', 'X4')] };
    after = { ...after, nets: after.nets.map((net) => ({ ...net, pins: net.pins.filter((entry) => entry.componentId !== 'c3') })), wires: after.wires.filter((wire) => wire.from.componentId !== 'c3' && wire.to.componentId !== 'c3') };
    after = connect(after, ['c2', 'p2'], ['c4', 'p1']);
    const comparison = compareProjects(before, after);
    expect(comparison.components.added).toEqual([{ reference: 'X4', definitionId: definition.id }]);
    expect(comparison.components.removed).toEqual([{ reference: 'X3', definitionId: definition.id }]);
    // NET2 lost X3.p1 and gained X4.p1: the same node, another part on it.
    expect(comparison.nets.changed).toEqual([{ before: 'NET2', after: 'NET2', joined: ['X4.p1'], left: ['X3.p1'] }]);
    expect(comparison.wires.added).toEqual([{ kind: 'jumper', from: 'X2.p2', to: 'X4.p1' }]);
    expect(comparison.wires.removed).toEqual([{ kind: 'jumper', from: 'X2.p2', to: 'X3.p1' }]);
    expect(comparison.identical).toBe(false);
    expect(sameCircuit(comparison)).toBe(false);
  });

  it('reports changed values, references, parts and positions of matched components', () => {
    const before = chain();
    const after: Project = {
      ...before,
      components: before.components.map((component) => {
        if (component.id === 'c1') return { ...component, parameters: { ...component.parameters, value: 4700 } };
        if (component.id === 'c2') return { ...component, reference: 'R7', transform: { ...component.transform, position: { x: 10, y: 0, z: 0 } } };
        if (component.id === 'c3') return { ...component, transform: { ...component.transform, rotation: { x: 0, y: 0.0001, z: 0 } } };
        return component;
      }),
    };
    const comparison = compareProjects(before, after);
    expect(comparison.components.changed).toEqual([
      {
        before: { reference: 'X2', definitionId: 'test.two-pin' },
        after: { reference: 'R7', definitionId: 'test.two-pin' },
        renamed: true,
        replaced: false,
        parameters: [],
        moved: true,
        relabelled: false,
      },
      {
        before: { reference: 'X1', definitionId: 'test.two-pin' },
        after: { reference: 'X1', definitionId: 'test.two-pin' },
        renamed: false,
        replaced: false,
        parameters: [{ parameterId: 'value', before: 100, after: 4700 }],
        moved: false,
        relabelled: false,
      },
    ]);
    // A turn of 0.0001° is below the tolerance; nets keep their pins: the wiring is unchanged.
    expect(comparison.nets).toEqual({ added: [], removed: [], changed: [], renamed: [] });
    // Pins are named by the reference of the later version.
    expect(comparison.wires).toEqual({ added: [], removed: [] });
    expect(sameCircuit(comparison)).toBe(false);
  });

  it('a renamed net or a connection drawn again is no electrical change', () => {
    const before = chain();
    const renamed: Project = { ...before, nets: before.nets.map((net) => (net.name === 'NET1' ? { ...net, name: 'GIRIS' } : net)) };
    let comparison = compareProjects(before, renamed);
    expect(comparison.nets.renamed).toEqual([{ before: 'NET1', after: 'GIRIS' }]);
    expect(comparison.nets.changed).toEqual([]);
    expect(sameCircuit(comparison)).toBe(true);
    expect(comparison.identical).toBe(false);

    // The wire X1–X2 removed and drawn again (new wire and net identities): same circuit.
    const wire = before.wires.find((entry) => entry.from.componentId === 'c1') as Project['wires'][number];
    const redrawn = connect(removeWire(before, wire.id, embeddedDefinitionResolver(before)), ['c2', 'p1'], ['c1', 'p2']);
    comparison = compareProjects(before, redrawn);
    expect(comparison.wires).toEqual({ added: [], removed: [] });
    expect(comparison.nets.changed).toEqual([]);
    expect(comparison.nets.added).toEqual([]);
    expect(sameCircuit(comparison)).toBe(true);
  });

  it('two nets merged by a new wire: one net gains the pins of the other, which disappears', () => {
    const before = chain();
    const after = connect(before, ['c1', 'p2'], ['c3', 'p1']);
    const comparison = compareProjects(before, after);
    expect(comparison.nets.changed).toHaveLength(1);
    expect(comparison.nets.removed).toHaveLength(1);
    const [changed] = comparison.nets.changed;
    const [removed] = comparison.nets.removed;
    // The surviving net gains exactly the pins of the net it absorbed.
    expect(changed?.joined).toEqual(removed?.left);
    expect([['X1.p2', 'X2.p1'], ['X2.p2', 'X3.p1']]).toContainEqual(changed?.joined);
    expect(changed?.left).toEqual([]);
    expect(comparison.wires.added).toEqual([{ kind: 'jumper', from: 'X1.p2', to: 'X3.p1' }]);
  });

  it('two different projects are matched by reference designator and part', () => {
    const before = chain();
    // The same circuit built again: new identities of the project, the parts and the nets.
    let rebuilt = projectWithParts(3);
    rebuilt = { ...rebuilt, id: 'prj_other', components: rebuilt.components.map((component) => ({ ...component, id: `n${component.id}` })) };
    rebuilt = connect(rebuilt, ['nc1', 'p2'], ['nc2', 'p1']);
    rebuilt = connect(rebuilt, ['nc2', 'p2'], ['nc3', 'p1']);
    const comparison = compareProjects(before, rebuilt);
    expect(comparison.sameProject).toBe(false);
    expect(comparison.components).toEqual({ added: [], removed: [], changed: [] });
    expect(sameCircuit(comparison)).toBe(true);
    // Within one project, identity decides: a part deleted and added again under its old name is another part.
    const again: Project = { ...before, components: before.components.map((component) => (component.id === 'c3' ? { ...component, id: 'c9' } : component)) };
    const within = compareProjects(before, again);
    expect(within.components.added.map((entry) => entry.reference)).toEqual(['X3']);
    expect(within.components.removed.map((entry) => entry.reference)).toEqual(['X3']);
  });

  it('reports settings, module data, layouts and the name', () => {
    const before = chain();
    const after: Project = {
      ...before,
      name: 'Yeni ad',
      settings: { ...before.settings, simulation: { ...before.settings.simulation, temperature: 310.15 } },
      extensions: { ...before.extensions, '@notreda/simulation': { firmware: {} } },
      pcb: { ...before.pcb, vias: [{ id: 'v1', position: { x: 1, y: 1 }, drill: 0.3, diameter: 0.6, netId: before.nets[0]?.id ?? '' } as never] },
    };
    const comparison = compareProjects(before, after);
    expect(comparison.name).toEqual({ before: 'Test', after: 'Yeni ad' });
    expect(comparison.settings).toEqual([{ path: 'simulation.temperature', before: before.settings.simulation.temperature, after: 310.15 }]);
    expect(comparison.extensions).toEqual(['@notreda/simulation']);
    expect(comparison.layout.pcb).toEqual([{ item: 'vias', before: 0, after: 1 }]);
    expect(comparison.layout.pcbChanged).toBe(true);
    expect(comparison.layout.schematicChanged).toBe(false);
    expect(sameCircuit(comparison)).toBe(true);
  });

  it('the session keeps the saved document for comparison', () => {
    const session = new ProjectSession();
    const project = chain();
    session.load(project);
    expect(session.getSavedDocument()).toBe(project);
    session.dispatch({ type: 'component/set-parameter', componentId: 'c1', parameterId: 'value', value: 220 });
    const changes = compareProjects(session.getSavedDocument() as Project, session.getDocument() as Project);
    expect(changes.components.changed.map((change) => change.parameters)).toEqual([[{ parameterId: 'value', before: 100, after: 220 }]]);
    session.markSaved();
    expect(compareProjects(session.getSavedDocument() as Project, session.getDocument() as Project).identical).toBe(true);
    session.load(project, { dirty: true });
    expect(session.getSavedDocument()).toBeNull();
  });
});
