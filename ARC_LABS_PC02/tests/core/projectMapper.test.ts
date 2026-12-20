import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../../src/components/ComponentRegistry';
import { ENGINE3D_MODULE_ID } from '../../src/integration/core/hostTypes';
import type { CoreProject } from '../../src/integration/core/hostTypes';
import {
  classifyWires,
  linkBridgePins,
  linkStates,
  ProjectMapper,
  toEngineProject,
} from '../../src/integration/core/projectMapper';
import { validateProjectDocument } from '../../src/integration/projectDocument';
import { hasErrors } from '../../src/shared/errors';
import { createTestRegistry, DEF, testDefinitions } from '../helpers/workspace';
import { expectContractValid } from './contractSchema';
import { contact, coreComponent, coreProject, jumper, net, pin } from './fixtures';

/**
 * A project of the shared contract, seen by the engine. The mapping is checked on documents
 * that are valid for the contract schema.
 */

const registry = createTestRegistry();
const lookup = registry.lookup;

/** Breadboard with a resistor and an LED plugged in, an Arduino next to it and two jumpers. */
function blinkDocument(): CoreProject {
  return coreProject({
    components: [
      coreComponent('cmp_bb', DEF.breadboard830, 'BB1'),
      coreComponent('cmp_u', DEF.arduino, 'U1', { x: 0, z: -78.74 }),
      coreComponent('cmp_r', DEF.resistor, 'R1', { x: -50.8, y: 8.5, z: 13.97 }, { parameters: { resistance: 220 } }),
      coreComponent('cmp_d', DEF.ledRed, 'D1', { x: -54.61, y: 8.5, z: 6.35 }, { locked: true, label: 'Durum LED' }),
    ],
    wires: [
      contact('w_r1', 'net_a', pin('cmp_r', '1'), pin('cmp_bb', 'A10')),
      contact('w_r2', 'net_b', pin('cmp_r', '2'), pin('cmp_bb', 'A14')),
      // Written by another tool, socket first.
      contact('w_da', 'net_a', pin('cmp_bb', 'D10'), pin('cmp_d', 'A')),
      contact('w_dk', 'net_c', pin('cmp_d', 'K'), pin('cmp_bb', 'D11')),
      jumper('w_sig', 'net_b', pin('cmp_u', 'D13'), pin('cmp_bb', 'C14'), {
        color: '#B03A2E',
        path: [
          { x: -20, y: 18, z: -30 },
          { x: -40, y: 18, z: 0 },
        ],
      }),
      jumper('w_gnd', 'net_c', pin('cmp_bb', 'C11'), pin('cmp_u', 'GND1')),
      { id: 'w_log', netId: 'net_c', kind: 'logical', from: pin('cmp_u', 'GND2'), to: pin('cmp_u', 'GND1') },
    ],
    nets: [
      net('net_a', 'NET1', [pin('cmp_r', '1'), pin('cmp_bb', 'A10'), pin('cmp_bb', 'D10'), pin('cmp_d', 'A')]),
      net('net_b', 'D13', [pin('cmp_r', '2'), pin('cmp_bb', 'A14'), pin('cmp_u', 'D13'), pin('cmp_bb', 'C14')]),
      net('net_c', 'GND', [pin('cmp_d', 'K'), pin('cmp_bb', 'D11'), pin('cmp_bb', 'C11'), pin('cmp_u', 'GND1'), pin('cmp_u', 'GND2')], 'ground'),
    ],
  });
}

describe('project of the shared contract -> engine project', () => {
  it('starts from a document that is valid for the contract', () => {
    expectContractValid('Project', blinkDocument());
  });

  it('maps components: reference, parameters, lock and transform', () => {
    const project = toEngineProject(blinkDocument(), lookup);
    expect(project.id).toBe('prj_test');
    expect(project.components.map((component) => component.name)).toEqual(['BB1', 'U1', 'R1', 'D1']);
    const resistor = project.components[2];
    expect(resistor).toMatchObject({
      id: 'cmp_r',
      definitionId: DEF.resistor,
      transform: { position: { x: -50.8, y: 8.5, z: 13.97 }, rotation: { x: 0, y: 0, z: 0 } },
      properties: { resistance: 220 },
    });
    expect(project.components[3]?.locked).toBe(true);
    expect(project.components[0]?.locked).toBeUndefined();
    expect(project.components[0]?.properties).toBeUndefined();
  });

  it('reads contact wires as seats of the plugged-in component, whichever way they were written', () => {
    const project = toEngineProject(blinkDocument(), lookup);
    const [board, , resistor, led] = project.components;
    expect(resistor?.contacts).toEqual([
      { pinId: '1', target: { componentId: 'cmp_bb', pinId: 'A10' } },
      { pinId: '2', target: { componentId: 'cmp_bb', pinId: 'A14' } },
    ]);
    // "w_da" has the socket first; the definitions say which end is the lead.
    expect(led?.contacts).toEqual([
      { pinId: 'A', target: { componentId: 'cmp_bb', pinId: 'D10' } },
      { pinId: 'K', target: { componentId: 'cmp_bb', pinId: 'D11' } },
    ]);
    expect(board?.contacts).toBeUndefined();
  });

  it('draws jumper wires only; contact and logical wires are connections without a wire', () => {
    const project = toEngineProject(blinkDocument(), lookup);
    expect(project.wires.map((wire) => wire.id)).toEqual(['w_sig', 'w_gnd']);
    expect(project.wires[0]).toEqual({
      id: 'w_sig',
      start: { pin: { componentId: 'cmp_u', pinId: 'D13' } },
      end: { pin: { componentId: 'cmp_bb', pinId: 'C14' } },
      netId: 'net_b',
      color: '#B03A2E',
      route: {
        points: [
          { x: -20, y: 18, z: -30 },
          { x: -40, y: 18, z: 0 },
        ],
        curvature: 0.45,
      },
    });
    // No colour in the document: the default colour of the engine.
    expect(project.wires[1]?.color).toBe('#2b6fd6');
    expect(project.wires[1]?.route).toEqual({ points: [], curvature: 0.45 });
  });

  it('passes the nets of the core through as they are', () => {
    const document = blinkDocument();
    const project = toEngineProject(document, lookup);
    expect(project.nets).toBe(document.nets);
    // The pins of the logical wire are members of the net even though no wire is drawn.
    expect(project.nets[2]?.pins).toContainEqual({ componentId: 'cmp_u', pinId: 'GND2' });
  });

  it('produces a project the engine accepts', () => {
    const issues = validateProjectDocument(toEngineProject(blinkDocument(), lookup), lookup);
    expect(hasErrors(issues)).toBe(false);
  });

  it('converts a tilted rotation to the order of the engine', () => {
    const document = coreProject({
      components: [
        coreComponent('cmp_r', DEF.resistor, 'R1', { x: 0, z: 0 }, {
          transform: { position: { x: 0, y: 10, z: 0 }, rotation: { x: 90, y: 0, z: 45 }, scale: { x: 1, y: 1, z: 2 } },
        }),
      ],
    });
    const transform = toEngineProject(document, lookup).components[0]?.transform;
    expect(transform?.scale).toEqual({ x: 1, y: 1, z: 2 });
    expect(transform?.rotation).not.toEqual({ x: 90, y: 0, z: 45 });
    expect(transform?.rotation.x).toBeCloseTo(90, 6);
  });

  it('takes grid settings, language and the remembered camera into the 3D settings', () => {
    const camera = { projection: 'perspective' as const, target: { x: 1, y: 2, z: 3 }, distance: 300, azimuth: 20, polar: 50 };
    const mapper = new ProjectMapper({ lookup, getLocale: () => 'en', getCamera: (projectId) => (projectId === 'prj_test' ? camera : undefined) });
    const document = coreProject({ settings: { ...coreProject().settings, grid: { size: 5.08, visible: false, snap: false } } });
    expect(mapper.toEngineProject(document).settings).toEqual({
      lengthUnit: 'mm',
      angleUnit: 'deg',
      locale: 'en',
      engine3d: { gridSnap: false, gridSize: 5.08, camera },
    });
    expect(toEngineProject({ ...document, id: 'prj_other' }, lookup).settings.engine3d).toEqual({ gridSnap: false, gridSize: 5.08 });
  });
});

describe('configurable links', () => {
  const board = registry.require(DEF.breadboard830);
  const links = board.definition.configurableLinks ?? [];

  it('exist on the 830-point test breadboard: one bridge per power rail', () => {
    expect(links.map((link) => link.id)).toEqual(['bridge-TP', 'bridge-TN', 'bridge-BP', 'bridge-BN']);
    expect(linkBridgePins(board, links[0] as (typeof links)[number])).toEqual([['TP1', 'TP26']]);
  });

  it('are open unless the document contains a contact between the rail halves', () => {
    const document = coreProject({ components: [coreComponent('cmp_bb', DEF.breadboard830, 'BB1')] });
    expect(toEngineProject(document, lookup).components[0]?.links).toEqual({
      'bridge-TP': false,
      'bridge-TN': false,
      'bridge-BP': false,
      'bridge-BN': false,
    });
  });

  it('are closed by a contact wire between any two holes of the two halves', () => {
    const document = coreProject({
      components: [coreComponent('cmp_bb', DEF.breadboard830, 'BB1')],
      wires: [
        contact('w_tp', 'net_tp', pin('cmp_bb', 'TP1'), pin('cmp_bb', 'TP26')),
        // Not the holes the engine would use, but the same two rail halves.
        contact('w_bn', 'net_bn', pin('cmp_bb', 'BN30'), pin('cmp_bb', 'BN5')),
        // Two holes of the same half: connects nothing new.
        contact('w_same', 'net_tp', pin('cmp_bb', 'TP2'), pin('cmp_bb', 'TP3')),
      ],
      nets: [
        net('net_tp', 'NET1', [pin('cmp_bb', 'TP1'), pin('cmp_bb', 'TP26'), pin('cmp_bb', 'TP2'), pin('cmp_bb', 'TP3')]),
        net('net_bn', 'NET2', [pin('cmp_bb', 'BN30'), pin('cmp_bb', 'BN5')]),
      ],
    });
    const component = toEngineProject(document, lookup).components[0];
    expect(component?.links).toEqual({ 'bridge-TP': true, 'bridge-TN': false, 'bridge-BP': false, 'bridge-BN': true });
    // A bridge is not a seat: nothing is plugged into anything.
    expect(component?.contacts).toBeUndefined();
    const classification = classifyWires(document, lookup);
    expect(classification.bridgesByComponent.get('cmp_bb')?.map((bridge) => bridge.wireId)).toEqual(['w_tp', 'w_bn', 'w_same']);
    expect(linkStates(board, classification.bridgesByComponent.get('cmp_bb'))).toEqual(component?.links);
  });

  it('are absent on components without them', () => {
    const document = coreProject({ components: [coreComponent('cmp_r', DEF.resistor, 'R1')] });
    expect(toEngineProject(document, lookup).components[0]?.links).toBeUndefined();
  });
});

describe('wire appearance and loose wires from the project extension', () => {
  const base = blinkDocument();
  const looseWire = {
    id: 'w_loose',
    start: { pin: { componentId: 'cmp_u', pinId: 'D12' } },
    end: { pin: null, position: { x: 40, y: 1.3, z: 20 } },
    netId: null,
    color: '#2e9e4f',
    route: { points: [], curvature: 0.45 },
  };

  it('applies slack and thickness by wire ID; the wire itself may carry them too', () => {
    const document: CoreProject = {
      ...base,
      wires: base.wires.map((wire) =>
        wire.id === 'w_gnd' ? { ...wire, extensions: { [ENGINE3D_MODULE_ID]: { curvature: 0.1, diameter: 2.2 } } } : wire,
      ),
      extensions: { [ENGINE3D_MODULE_ID]: { formatVersion: '1.0.0', wires: { w_sig: { curvature: 0.9, diameter: 1 }, w_gnd: { curvature: 0.2 } } } },
    };
    const project = toEngineProject(document, lookup);
    expect(project.wires[0]?.route.curvature).toBe(0.9);
    expect(project.wires[0]?.diameter).toBe(1);
    // The project-level entry wins; what it leaves open is taken from the wire.
    expect(project.wires[1]?.route.curvature).toBe(0.2);
    expect(project.wires[1]?.diameter).toBe(2.2);
  });

  it('adds loose wires after the connected ones', () => {
    const document: CoreProject = { ...base, extensions: { [ENGINE3D_MODULE_ID]: { formatVersion: '1.0.0', looseWires: [looseWire] } } };
    const project = toEngineProject(document, lookup);
    expect(project.wires.map((wire) => wire.id)).toEqual(['w_sig', 'w_gnd', 'w_loose']);
    expect(project.wires[2]).toEqual(looseWire);
    expect(hasErrors(validateProjectDocument(project, lookup))).toBe(false);
  });

  it('leaves out a loose wire whose component is gone or whose ID is taken', () => {
    const document: CoreProject = {
      ...base,
      extensions: {
        [ENGINE3D_MODULE_ID]: {
          formatVersion: '1.0.0',
          looseWires: [
            { ...looseWire, id: 'w_orphan', start: { pin: { componentId: 'cmp_deleted', pinId: 'x' } } },
            { ...looseWire, id: 'w_sig' },
            { ...looseWire, id: 'w_free', start: { pin: null, position: { x: 0, y: 1.3, z: 0 } } },
          ],
        },
      },
    };
    expect(toEngineProject(document, lookup).wires.map((wire) => wire.id)).toEqual(['w_sig', 'w_gnd', 'w_free']);
  });
});

describe('identity of unchanged parts', () => {
  it('returns the same project for the same document', () => {
    const mapper = new ProjectMapper({ lookup });
    const document = blinkDocument();
    expect(mapper.toEngineProject(document)).toBe(mapper.toEngineProject(document));
  });

  it('returns the same project when only data the engine does not use changed', () => {
    const mapper = new ProjectMapper({ lookup });
    const document = blinkDocument();
    const first = mapper.toEngineProject(document);
    const renamedMetadata: CoreProject = { ...document, metadata: { ...(document.metadata as NonNullable<CoreProject['metadata']>), description: 'x' } };
    expect(mapper.toEngineProject(renamedMetadata)).toBe(first);
    const otherModule: CoreProject = { ...document, extensions: { '@notreda/pcb-schematic': { zoom: 2 } } };
    expect(mapper.toEngineProject(otherModule)).toBe(first);
  });

  it('touches only the component that moved', () => {
    const mapper = new ProjectMapper({ lookup });
    const document = blinkDocument();
    const first = mapper.toEngineProject(document);
    const moved: CoreProject = {
      ...document,
      components: document.components.map((component) =>
        component.id === 'cmp_u'
          ? { ...component, transform: { position: { x: 10, y: 0, z: -78.74 }, rotation: { x: 0, y: 90, z: 0 } } }
          : component,
      ),
    };
    const second = mapper.toEngineProject(moved);
    expect(second).not.toBe(first);
    expect(second.components[1]).not.toBe(first.components[1]);
    expect(second.components[1]?.transform.rotation.y).toBe(90);
    for (const index of [0, 2, 3]) {
      expect(second.components[index]).toBe(first.components[index]);
    }
    expect(second.wires).toBe(first.wires);
    expect(second.nets).toBe(first.nets);
    expect(second.settings).toBe(first.settings);
  });

  it('keeps the transform object of a component whose parameter changed', () => {
    const mapper = new ProjectMapper({ lookup });
    const document = blinkDocument();
    const first = mapper.toEngineProject(document);
    const edited: CoreProject = {
      ...document,
      components: document.components.map((component) =>
        component.id === 'cmp_r' ? { ...component, parameters: { resistance: 470 }, reference: 'R7' } : component,
      ),
    };
    const second = mapper.toEngineProject(edited);
    expect(second.components[2]?.name).toBe('R7');
    expect(second.components[2]?.properties).toEqual({ resistance: 470 });
    expect(second.components[2]?.transform).toBe(first.components[2]?.transform);
    expect(second.components[2]?.contacts).toBe(first.components[2]?.contacts);
  });

  it('touches only the wire that changed, and the components whose seats changed', () => {
    const mapper = new ProjectMapper({ lookup });
    const document = blinkDocument();
    const first = mapper.toEngineProject(document);
    const recoloured: CoreProject = {
      ...document,
      wires: document.wires.map((wire) => (wire.id === 'w_gnd' ? { ...wire, color: '#26272a' } : wire)),
    };
    const second = mapper.toEngineProject(recoloured);
    expect(second.wires[0]).toBe(first.wires[0]);
    expect(second.wires[1]).not.toBe(first.wires[1]);
    expect(second.wires[1]?.color).toBe('#26272a');
    expect(second.components).toBe(first.components);

    const unplugged: CoreProject = { ...recoloured, wires: recoloured.wires.filter((wire) => wire.id !== 'w_dk') };
    const third = mapper.toEngineProject(unplugged);
    expect(third.components[3]?.contacts).toEqual([{ pinId: 'A', target: { componentId: 'cmp_bb', pinId: 'D10' } }]);
    expect(third.components[2]).toBe(second.components[2]);
    expect(third.components[0]).toBe(second.components[0]);
    expect(third.wires).toBe(second.wires);
  });

  it('reads the document again when definitions arrive later', () => {
    const late = new ComponentRegistry();
    const mapper = new ProjectMapper({ lookup: late.lookup });
    const document = blinkDocument();
    const before = mapper.toEngineProject(document);
    // Without definitions a contact is read as written: the board looks plugged into the LED.
    expect(before.components[0]?.contacts).toEqual([{ pinId: 'D10', target: { componentId: 'cmp_d', pinId: 'A' } }]);
    expect(before.components[0]?.links).toBeUndefined();

    late.registerAll(testDefinitions());
    expect(mapper.toEngineProject(document)).toBe(before);
    mapper.invalidateDefinitions();
    const after = mapper.toEngineProject(document);
    expect(after.components[0]?.contacts).toBeUndefined();
    expect(after.components[3]?.contacts).toHaveLength(2);
    expect(Object.keys(after.components[0]?.links ?? {})).toHaveLength(4);
  });

  it('forgets everything on reset', () => {
    const mapper = new ProjectMapper({ lookup });
    const document = blinkDocument();
    const first = mapper.toEngineProject(document);
    mapper.reset();
    const second = mapper.toEngineProject(document);
    expect(second).not.toBe(first);
    expect(second).toEqual(first);
  });
});
