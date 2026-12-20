/**
 * @notreda/shared — the authoritative shared data contract of NOTREDA Labs.
 *
 * One place defines what a project, a component definition, an electrical connection and a
 * simulation exchange look like: TypeScript interfaces (`contract/types.ts`), machine-readable
 * JSON Schemas (`contract/schemas.ts`, published to `contracts/schemas/`) and the version and
 * measurement constants (`contract/version.ts`). Every other package depends on this one and
 * on nothing else for shared data.
 */
export * from './contract/index.ts';
