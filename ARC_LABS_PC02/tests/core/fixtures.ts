import type {
  CoreComponentInstance,
  CorePinReference,
  CoreProject,
  CoreWire,
} from '../../src/integration/core/hostTypes';
import type { CoreNet } from '../../src/integration/core/hostTypes';

/**
 * Hand-written documents of the shared contract for the adapter tests. The shapes follow
 * `contracts/core-1.0.0/notreda-contract.bundle.schema.json`; the tests that use them also
 * check them against that schema.
 */

export function pin(componentId: string, pinId: string): CorePinReference {
  return { componentId, pinId };
}

export function coreComponent(
  id: string,
  definitionId: string,
  reference: string,
  position: { x: number; y?: number; z: number } = { x: 0, z: 0 },
  extra: Partial<CoreComponentInstance> = {},
): CoreComponentInstance {
  return {
    id,
    definitionId,
    definitionVersion: '1.0.0',
    reference,
    transform: {
      position: { x: position.x, y: position.y ?? 0, z: position.z },
      rotation: { x: 0, y: 0, z: 0 },
    },
    parameters: {},
    ...extra,
  };
}

export function jumper(
  id: string,
  netId: string,
  from: CorePinReference,
  to: CorePinReference,
  extra: Partial<CoreWire> = {},
): CoreWire {
  return { id, netId, kind: 'jumper', from, to, ...extra };
}

export function contact(id: string, netId: string, from: CorePinReference, to: CorePinReference): CoreWire {
  return { id, netId, kind: 'contact', from, to };
}

export function net(id: string, name: string, pins: CorePinReference[], netClass: CoreNet['class'] = 'signal'): CoreNet {
  return { id, name, class: netClass, pins };
}

/** An empty project as the core creates it, with the given parts filled in. */
export function coreProject(parts: Partial<CoreProject> = {}): CoreProject {
  return {
    schemaVersion: '1.0.0',
    id: 'prj_test',
    name: 'Test',
    metadata: {
      createdAt: '2026-12-02T09:00:00.000Z',
      modifiedAt: '2026-12-02T09:00:00.000Z',
      generator: { name: 'NOTREDA Labs', version: '0.1.0' },
    },
    settings: {
      units: { length: 'mm', angle: 'deg' },
      grid: { size: 2.54, visible: true, snap: true },
      simulation: { analysis: 'dc-operating-point', temperature: 300.15 },
    },
    components: [],
    nets: [],
    wires: [],
    schematic: {
      schemaVersion: '1.0.0',
      sheets: [{ id: 'sheet_1', name: 'Sayfa 1', size: { width: 297, height: 210 }, symbols: [], wires: [], labels: [] }],
    },
    pcb: {
      schemaVersion: '1.0.0',
      board: { outline: [], thickness: 1.6, copperLayers: 2 },
      layers: [
        { id: 'copper-top', name: 'Üst Bakır', type: 'copper', side: 'top' },
        { id: 'copper-bottom', name: 'Alt Bakır', type: 'copper', side: 'bottom' },
      ],
      footprints: [],
      traces: [],
      vias: [],
      designRules: { minTraceWidth: 0.2, minClearance: 0.2, minViaDiameter: 0.6, minViaDrill: 0.3 },
    },
    ...parts,
  };
}
