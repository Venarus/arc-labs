# Shared contract — assumptions made by PC 3

PC 1 owns the authoritative shared interfaces and they were **not available** while this module was
built. This file lists every assumption so that PC 1 can confirm or correct it. All of them are isolated
in `src/shared/types.ts` and `src/integration/adapters.ts`; nothing else needs to change.

## Followed as specified

| Topic | Implementation |
| --- | --- |
| Module name | `@notreda/components`, public entry `src/index.ts` (`dist/index.js`), Node entry `@notreda/components/node` |
| `schemaVersion` | `"1.0.0"` in the catalog, every definition, schemas and reports |
| Stack | TypeScript strict, Vite, npm with lockfile, React + Three.js (viewer only), Blender Python for assets, GLB/glTF 2.0 |
| Coordinates | Right-handed, +Y up, X/Z working surface |
| Units | Project geometry in millimetres, GLB in metres, rotations in degrees, electrical values in SI |
| Paths | Relative, forward slashes, validated against traversal |
| Language | Turkish default for names, descriptions, categories and error messages; English alongside |
| Connectivity | `PinReference` = instance id + pin id (+ optional connection point id); never coordinates |

## Assumed (needs confirmation by PC 1)

| Entity | Assumption in this module |
| --- | --- |
| `Transform3D` | `{ position: {x,y,z} mm, rotation: {x,y,z} degrees, scale?: {x,y,z} }`, intrinsic Euler order **XYZ** (Three.js default). Verified against Three.js in `tests/helpers.test.ts`. |
| `ComponentDefinition` | The shared entity is assumed to be a subset: `id`, `name`, `category`, `pins`, `parameters`, asset and model references. `toSharedComponentDefinition()` produces that subset from the richer local definition. |
| `PinDefinition` | `{ id, number, name, type }`; this module adds `connectionPoints`, `displayName`, `polarity`, `functions`. |
| `PinReference` | `{ componentInstanceId, pinId, connectionPointId? }` |
| `ComponentInstance` | `{ id, definitionId, referenceDesignator?, transform, parameters, partTransforms? }`; `partTransforms` positions independently movable nodes (jumper ends, plugs) relative to the component root. |
| `Net` | `{ id, name?, pins: PinReference[] }` |
| `Wire` | Not defined here. A wire is expected to reference two `PinReference`s and own its 3D path (PC 2). |
| `Project`, `SimulationRequest`, `SimulationResult`, `SchematicDocument`, `PcbDocument` | Not defined or consumed by this module. |
| Identifiers | Component ids `[a-z0-9][a-z0-9_-]*`; pin and connection-point ids `[a-z0-9][a-z0-9_]*`; stable across releases. |
| Reference strings | `notreda.sim.<model>`, `notreda.sym.<symbol>`, `notreda.fp.<footprint>` are stable *names* proposed to PC 4 / PC 5; no model, symbol or footprint is shipped here. |

## Not verified

Compatibility with `@notreda/core`, `@notreda/engine3d`, `@notreda/simulation` and
`@notreda/pcb-schematic` has **not** been tested: those packages were not available. The adapters compile
and are unit-tested only against the assumptions above.

## How to change an assumption

1. Edit the type in `src/shared/types.ts`.
2. Adjust the mapping in `src/integration/adapters.ts`.
3. Run `npm run check`. The asset metadata files do not depend on these assumptions.
