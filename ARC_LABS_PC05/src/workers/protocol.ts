/**
 * Message protocol between the UI thread and the engine worker.
 * Everything is plain structured-cloneable data.
 */
import type { AutorouteOptions, AutorouteResult } from '../autorouting/autorouter';
import type { ZoneFillOutcome } from '../copper-zones/zoneFill';
import type { DrcOptions, DrcResult } from '../drc/drc';
import type { ErcResult, ErcRuleId } from '../erc/erc';
import type { ManufacturingExportSettings, ManufacturingPackage } from '../export/manufacturing';
import type { FootprintDefinition } from '../footprints/types';
import type { ComponentDefinition, Id, Project } from '../shared/types';
import type { SymbolDefinition } from '../symbols/types';

/** Definitions registered at runtime (the built-in libraries exist in the worker already). */
export interface LibraryPayload {
  symbols: SymbolDefinition[];
  components: ComponentDefinition[];
  aliases: Array<{ alias: string; definitionId: string }>;
  footprints: FootprintDefinition[];
}

export interface EngineTaskMap {
  drc: { input: { project: Project; options: DrcOptions }; output: DrcResult };
  erc: { input: { project: Project; options: { locale?: string; disabledRules?: ErcRuleId[] } }; output: ErcResult };
  autoroute: { input: { project: Project; options: AutorouteOptions }; output: AutorouteResult };
  zones: { input: { project: Project; zoneIds?: Id[] }; output: ZoneFillOutcome };
  export: { input: { project: Project; settings: ManufacturingExportSettings }; output: ManufacturingPackage };
}

export type EngineTaskKind = keyof EngineTaskMap;

export type EngineRequest =
  | { type: 'run'; id: number; kind: EngineTaskKind; input: EngineTaskMap[EngineTaskKind]['input']; libraries: LibraryPayload }
  | { type: 'cancel'; id: number };

export type EngineResponse =
  | { type: 'progress'; id: number; done: number; total: number; phase?: string }
  | { type: 'result'; id: number; result: EngineTaskMap[EngineTaskKind]['output'] }
  | { type: 'error'; id: number; code: string; message: string };

export const EMPTY_LIBRARY_PAYLOAD: LibraryPayload = { symbols: [], components: [], aliases: [], footprints: [] };
