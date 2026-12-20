/*
 * VENDORED FILE - do not edit.
 *
 * Verbatim copy of `contracts/typescript/version.ts` from ARC_LABS_PC01 (@notreda/core,
 * shared contract 1.0.0), as published by PC 1 for the other modules. It is the only place
 * where this package refers to the shapes of the final shared contract; everything else in
 * the engine works with its own model (src/shared/contract.ts) and reaches this one through
 * the adapter in src/integration/core.
 *
 * To update: copy the file again from the core package and run `npm test`
 * (tests/core/vendoredContract.test.ts compares the copy with a core folder next to this one).
 */
// GENERATED COPY of packages/shared/src/contract/version.ts (contract 1.0.0). Do not edit here.
/**
 * NOTREDA Labs shared contract — version constants.
 *
 * `CONTRACT_VERSION` covers every shared entity (project file, component
 * definitions, simulation request/result, module manifests). Modules declare
 * the contract version they target in their manifest; the host accepts any
 * module whose MAJOR version equals the host's MAJOR version.
 */
export const CONTRACT_VERSION = '1.0.0' as const;

/** `schemaVersion` written into every serialized shared document. */
export const SCHEMA_VERSION = '1.0.0' as const;
export type SchemaVersion = typeof SCHEMA_VERSION;

/** Project file extension (without the dot). */
export const PROJECT_FILE_EXTENSION = 'arclabs' as const;
/** Extensions earlier versions wrote project files with; such files are still opened, and stay as they are when saved. */
export const LEGACY_PROJECT_FILE_EXTENSIONS = ['notreda'] as const;

/** The five shared module names of the NOTREDA Labs product. */
export const CORE_MODULE_ID = '@notreda/core' as const;
export const MODULE_IDS = [
  '@notreda/engine3d',
  '@notreda/components',
  '@notreda/simulation',
  '@notreda/pcb-schematic',
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

/** Measurement conventions shared by all modules. */
export const CONVENTIONS = {
  handedness: 'right',
  upAxis: '+Y',
  workingPlane: 'XZ',
  projectLengthUnit: 'mm',
  assetLengthUnit: 'm',
  /** Multiply glTF/GLB coordinates (meters) by this factor to get project millimeters. */
  assetToProjectScale: 1000,
  rotationUnit: 'deg',
  rotationOrder: 'XYZ',
  electricalUnits: 'SI',
} as const;
