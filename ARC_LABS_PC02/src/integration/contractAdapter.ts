import type { DefinitionLookup } from '../components/resolvedDefinition';
import { SCHEMA_VERSION } from '../shared/contract';
import type { Project } from '../shared/contract';
import type { CommandBatch } from './commands';
import { importProjectDocument } from './projectDocument';

/**
 * Isolation layer between the engine's LOCAL copy of the shared contract and the final
 * contract published by @notreda/core (PC 1).
 *
 * The engine only ever sees `Project` (src/shared/contract.ts) and emits `CommandBatch`.
 * If the final shared interfaces differ, the host supplies an adapter that translates in both
 * directions; no other engine code needs to change. Compatibility with the other modules has
 * NOT been verified - they were not available to PC 2.
 */
export interface ContractAdapter<TDocument = unknown, TCommand = unknown> {
  /** Version of the external contract this adapter targets. */
  readonly contractVersion: string;
  /** External project document -> engine project. Must validate untrusted input. */
  toEngineProject(document: TDocument): Project;
  /** Engine project -> external project document. */
  fromEngineProject(project: Project): TDocument;
  /** Engine command batch -> command(s) understood by the host. */
  toHostCommands(batch: CommandBatch): TCommand;
}

/**
 * Adapter for hosts that use the local contract unchanged (the standalone preview and the
 * tests). Documents are validated on the way in and passed through otherwise.
 */
export function createLocalContractAdapter(lookup?: DefinitionLookup): ContractAdapter<unknown, CommandBatch> {
  return {
    contractVersion: SCHEMA_VERSION,
    toEngineProject: (document) => importProjectDocument(document, lookup).project,
    fromEngineProject: (project) => project,
    toHostCommands: (batch) => batch,
  };
}
