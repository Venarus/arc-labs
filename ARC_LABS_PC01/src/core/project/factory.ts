import { SCHEMA_VERSION } from '../../shared/contract/version';
import type {
  ComponentDefinition,
  ComponentInstance,
  ParameterValue,
  PcbDocument,
  Project,
  ProjectSettings,
  SchematicDocument,
  Transform3D,
} from '../../shared/contract/types';
import { createId } from '../ids';
import { nextReference } from './connectivity';

export const GENERATOR_NAME = 'NOTREDA Labs';

/** Standard breadboard pitch (0.1 inch) in millimeters. */
export const DEFAULT_GRID_SIZE_MM = 2.54;

export function createDefaultProjectSettings(): ProjectSettings {
  return {
    units: { length: 'mm', angle: 'deg' },
    grid: { size: DEFAULT_GRID_SIZE_MM, visible: true, snap: true },
    simulation: { analysis: 'dc-operating-point', temperature: 300.15 },
  };
}

export function createEmptySchematic(sheetName = 'Sayfa 1'): SchematicDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    sheets: [{ id: createId('sheet'), name: sheetName, size: { width: 297, height: 210 }, symbols: [], wires: [], labels: [] }],
  };
}

export function createEmptyPcb(): PcbDocument {
  return {
    schemaVersion: SCHEMA_VERSION,
    board: { outline: [], thickness: 1.6, copperLayers: 2 },
    layers: [
      { id: 'copper-top', name: 'Üst Bakır', type: 'copper', side: 'top' },
      { id: 'copper-bottom', name: 'Alt Bakır', type: 'copper', side: 'bottom' },
      { id: 'silkscreen-top', name: 'Üst Serigrafi', type: 'silkscreen', side: 'top' },
      { id: 'silkscreen-bottom', name: 'Alt Serigrafi', type: 'silkscreen', side: 'bottom' },
      { id: 'soldermask-top', name: 'Üst Lehim Maskesi', type: 'soldermask', side: 'top' },
      { id: 'soldermask-bottom', name: 'Alt Lehim Maskesi', type: 'soldermask', side: 'bottom' },
      { id: 'edge-cuts', name: 'Kart Kenarı', type: 'edge-cuts' },
    ],
    footprints: [],
    traces: [],
    vias: [],
    designRules: { minTraceWidth: 0.2, minClearance: 0.2, minViaDiameter: 0.6, minViaDrill: 0.3 },
  };
}

export interface NewProjectOptions {
  name: string;
  description?: string;
  appVersion: string;
  now?: Date;
}

/** Creates a valid, empty project document with a fresh stable id. */
export function createEmptyProject(options: NewProjectOptions): Project {
  const timestamp = (options.now ?? new Date()).toISOString();
  const description = options.description?.trim();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: createId('prj'),
    name: options.name.trim() || 'Adsız Proje',
    metadata: {
      createdAt: timestamp,
      modifiedAt: timestamp,
      ...(description ? { description } : {}),
      generator: { name: GENERATOR_NAME, version: options.appVersion },
    },
    settings: createDefaultProjectSettings(),
    components: [],
    nets: [],
    wires: [],
    schematic: createEmptySchematic(),
    pcb: createEmptyPcb(),
  };
}

export const IDENTITY_TRANSFORM: Transform3D = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
};

/** Creates an instance of a library definition with default parameters and the next free reference. */
export function createComponentInstance(
  project: Project,
  definition: ComponentDefinition,
  transform: Transform3D = IDENTITY_TRANSFORM,
): ComponentInstance {
  const parameters: Record<string, ParameterValue> = {};
  for (const parameter of definition.parameters) parameters[parameter.id] = parameter.default;
  return {
    id: createId('cmp'),
    definitionId: definition.id,
    definitionVersion: definition.version,
    reference: nextReference(project.components, definition.referencePrefix),
    transform: {
      position: { ...transform.position },
      rotation: { ...transform.rotation },
      ...(transform.scale ? { scale: { ...transform.scale } } : {}),
    },
    parameters,
  };
}
