/**
 * @notreda/engine3d/core - the engine as a module of the NOTREDA Labs core application.
 *
 * Everything that knows the shared contract of @notreda/core (contract 1.0.0) lives behind
 * this entry point: the module object for the core's adapter file, and the pieces it is made
 * of, for hosts that want to wire things differently.
 *
 *   // <core>/src/integration/adapters/engine3d.adapter.ts
 *   import { createEngine3DModule } from '@notreda/engine3d/core';
 *   export default createEngine3DModule();
 *
 * See INTEGRATION_GUIDE.md and SHARED_CONTRACT.md.
 */

// The module ----------------------------------------------------------------------------------
export { createEngine3DModule } from './createCoreModule';
export type { Engine3DHostedViewport, Engine3DModuleOptions } from './createCoreModule';
export { createTestLibraryModule } from './testLibraryModule';
export type { TestLibraryOptions } from './testLibraryModule';

// Its parts -----------------------------------------------------------------------------------
export { CoreBridge, toCoreSelection } from './CoreBridge';
export type { CoreBridgeOptions, ViewMemory } from './CoreBridge';
export { DefinitionSync } from './definitionSync';
export type { DefinitionProblem } from './definitionSync';
export {
  bridgeBelongsToLink,
  classifyWires,
  linkBridgePins,
  linkStates,
  ProjectMapper,
  toEngineProject,
} from './projectMapper';
export type { InternalBridge, ProjectMapperOptions, Seat, WireClassification } from './projectMapper';
export { translateBatch } from './commandTranslator';
export type { TranslateContext, Translation } from './commandTranslator';
export {
  defaultBounds,
  DEFINITION_EXTENSION_VERSION,
  readDefinitionExtension,
  toCoreDefinition,
  toEngineDefinition,
} from './definitions';
export type { EngineDefinitionExtension, EnginePinExtension, ToEngineDefinitionOptions } from './definitions';
export {
  EMPTY_PROJECT_EXTENSION,
  isEmptyProjectExtension,
  PROJECT_EXTENSION_VERSION,
  readProjectExtension,
  serializeProjectExtension,
} from './extension';
export type { EngineProjectExtension, WireStyle } from './extension';
export { rotationToCore, rotationToEngine, transformToCore, transformToEngine } from './transforms';
export { frameFromCoreSimulationResult, SIMULATION_MODULE_ID } from './simulationAdapter';
export type { SimulationDisplayOptions } from './simulationAdapter';

// Host interface (structural copies, see hostTypes.ts) ----------------------------------------
export { ENGINE3D_MODULE_ID } from './hostTypes';
export type {
  CoreComponentDefinition,
  CoreComponentInstance,
  CoreComponentLibraryApi,
  CoreComponentLibraryModule,
  CoreEngine3DApi,
  CoreEngine3DModule,
  CoreEngine3DViewport,
  CoreModuleContext,
  CoreModuleManifest,
  CoreNet,
  CorePinReference,
  CoreProject,
  CoreProjectAccess,
  CoreProjectCommand,
  CoreProjectCommandType,
  CoreSelection,
  CoreSimulationDisplayOptions,
  CoreSimulationResult,
  CoreTransform3D,
  CoreVec3,
  CoreViewOrientation,
  CoreViewportOptions,
  CoreViewportTool,
  CoreViewStats,
  CoreWire,
} from './hostTypes';
export { CONTRACT_VERSION, CONVENTIONS } from './contract/version';
