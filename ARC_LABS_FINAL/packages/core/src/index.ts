/**
 * @notreda/core — public entry point.
 *
 * Everything another Arc Labs module may import from the core:
 * the shared data contract (types + JSON Schemas), validation, the
 * authoritative connectivity model, project commands and the module
 * registration interfaces. The application shell (Electron main process,
 * React user interface) is intentionally not part of this surface.
 */
export * from '@notreda/shared';
export * from './shared/result';
export * from './core/ids';
export * from './core/semver';
export * from './core/validation/jsonSchemaValidator';
export * from './core/validation/projectValidator';
export * from './core/project/definitions';
export * from './core/project/connectivity';
export * from './core/project/commands';
export * from './core/project/projectSession';
export * from './core/project/factory';
export * from './core/project/serialization';
export * from './core/project/exchange';
export * from './core/project/compare';
export * from './core/simulation/buildRequest';
export * from './core/simulation/benchCurrents';
export * from './core/simulation/wireCurrents';
export * from './core/units/si';
export * from './integration/moduleApis';
export * from './integration/moduleTypes';
export * from './integration/capabilities';
export * from './integration/moduleRegistry';
export * from './integration/moduleLoader';
