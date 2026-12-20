import type { ModuleId } from '@notreda/shared';

/** Capability identifiers a module may declare in its manifest. */
export const CAPABILITIES = {
  engine3dViewport: 'engine3d.viewport',
  engine3dPlacement: 'engine3d.placement',
  engine3dWiring: 'engine3d.wiring',
  engine3dBreadboard: 'engine3d.breadboard',
  componentsLibrary: 'components.library',
  componentsModels: 'components.models',
  componentsThumbnails: 'components.thumbnails',
  simulationRun: 'simulation.run',
  simulationAnalog: 'simulation.analog',
  simulationDigital: 'simulation.digital',
  simulationMicrocontroller: 'simulation.microcontroller',
  simulationInstruments: 'simulation.instruments',
  simulationWorkbench: 'simulation.workbench',
  schematicEditor: 'schematic.editor',
  pcbEditor: 'pcb.editor',
  pcbView3d: 'pcb.view3d',
  pcbDesignRuleCheck: 'pcb.drc',
  pcbRouting: 'pcb.routing',
  pcbManufacturingExport: 'pcb.manufacturing-export',
  pcbDrawingExport: 'pcb.drawing-export',
} as const;
export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES];

export interface CapabilityRule {
  /** The only module allowed to provide the capability. */
  module: ModuleId;
  /** API functions that must exist when the capability is declared. */
  requiredApi: readonly string[];
}

export const CAPABILITY_RULES: Record<Capability, CapabilityRule> = {
  'engine3d.viewport': { module: '@notreda/engine3d', requiredApi: ['createViewport'] },
  'engine3d.placement': { module: '@notreda/engine3d', requiredApi: ['createViewport'] },
  'engine3d.wiring': { module: '@notreda/engine3d', requiredApi: ['createViewport'] },
  'engine3d.breadboard': { module: '@notreda/engine3d', requiredApi: ['createViewport'] },
  'components.library': { module: '@notreda/components', requiredApi: ['listDefinitions'] },
  'components.models': { module: '@notreda/components', requiredApi: ['listDefinitions'] },
  'components.thumbnails': { module: '@notreda/components', requiredApi: ['listDefinitions'] },
  'simulation.run': { module: '@notreda/simulation', requiredApi: ['start', 'getSupportedAnalyses'] },
  'simulation.analog': { module: '@notreda/simulation', requiredApi: ['start'] },
  'simulation.digital': { module: '@notreda/simulation', requiredApi: ['start'] },
  'simulation.microcontroller': { module: '@notreda/simulation', requiredApi: ['start'] },
  'simulation.instruments': { module: '@notreda/simulation', requiredApi: ['start'] },
  'simulation.workbench': { module: '@notreda/simulation', requiredApi: ['createWorkbench'] },
  'schematic.editor': { module: '@notreda/pcb-schematic', requiredApi: ['createSchematicEditor'] },
  'pcb.editor': { module: '@notreda/pcb-schematic', requiredApi: ['createPcbEditor'] },
  'pcb.view3d': { module: '@notreda/pcb-schematic', requiredApi: ['createPcb3DView'] },
  'pcb.drc': { module: '@notreda/pcb-schematic', requiredApi: ['runDesignRuleCheck'] },
  'pcb.routing': { module: '@notreda/pcb-schematic', requiredApi: ['createPcbEditor'] },
  'pcb.manufacturing-export': { module: '@notreda/pcb-schematic', requiredApi: [] },
  'pcb.drawing-export': { module: '@notreda/pcb-schematic', requiredApi: ['describeDrawing', 'exportDrawing'] },
};

export function isKnownCapability(value: string): value is Capability {
  return Object.prototype.hasOwnProperty.call(CAPABILITY_RULES, value);
}
