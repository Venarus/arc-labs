/**
 * Compile-time check: do the module objects of this package fit the module interface of the
 * core application?
 *
 *   npm run typecheck:core        (needs NOTREDA_LABS_PC01 next to this package)
 *
 * This file is the adapter file of the integration kit with the import paths of this
 * repository: the two assignments below are exactly what the core's own type check does when
 * `engine3d.adapter.ts` (and, optionally, the temporary `components.adapter.ts`) is in place.
 * It is not part of the normal type check, which must work without the core package.
 */
import type { ModuleContext, NotredaModule } from '../../../NOTREDA_LABS_PC01/src/integration/moduleTypes';
import type { Engine3DViewport } from '../../../NOTREDA_LABS_PC01/src/integration/moduleApis';
import type { ProjectCommand } from '../../../NOTREDA_LABS_PC01/src/core/project/commands';
import type { Project } from '../../../NOTREDA_LABS_PC01/src/shared/contract/types';
import { createEngine3DModule, createTestLibraryModule } from '../../src/integration/core';
import type {
  CoreEngine3DViewport,
  CoreModuleContext,
  CoreProject,
  CoreProjectCommand,
} from '../../src/integration/core';

/** The module object is what the core expects an adapter file to export. */
export const engineModule: NotredaModule<'@notreda/engine3d'> = createEngine3DModule();

/** So is the optional, temporary test library. */
export const testLibraryModule: NotredaModule<'@notreda/components'> = createTestLibraryModule();

/** The host services of the core are what the engine's bridge asks for. */
export function acceptsHostContext(context: ModuleContext): CoreModuleContext {
  return context;
}

/** Every command the engine sends is a command of the core. */
export function isCoreCommand(command: CoreProjectCommand): ProjectCommand {
  return command;
}

/** Documents are the same shape on both sides (the contract types are a verbatim copy). */
export function sameDocument(document: Project): CoreProject {
  return document;
}

export function sameDocumentBack(document: CoreProject): Project {
  return document;
}

/** The viewport handed to the core has everything the core calls. */
export function isCoreViewport(viewport: CoreEngine3DViewport): Engine3DViewport {
  return viewport;
}
