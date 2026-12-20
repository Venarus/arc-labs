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

/**
 * The registrations a task on `project` can need: the definitions of its components, the symbols
 * its sheets draw and the footprints its components and its board name.
 *
 * The payload is copied to the worker with every task. A host that registers its whole catalogue
 * - thousands of parts - would otherwise send megabytes for a rule check of a board with five
 * components, and the worker would register all of them before it starts.
 */
export function scopeLibraryPayload(payload: LibraryPayload, project: Project): LibraryPayload {
  const aliasTarget = new Map(payload.aliases.map((entry) => [entry.alias, entry.definitionId] as const));
  const definitionIds = new Set<string>();
  const footprintIds = new Set<string>();
  const symbolIds = new Set<string>();
  for (const component of project.components) {
    definitionIds.add(component.definitionId);
    const target = aliasTarget.get(component.definitionId);
    if (target !== undefined) definitionIds.add(target);
    if (component.footprintId) footprintIds.add(component.footprintId);
  }
  const components = payload.components.filter((definition) => definitionIds.has(definition.id));
  for (const definition of components) {
    symbolIds.add(definition.symbolId ?? definition.id);
    for (const footprintId of definition.footprintIds ?? []) footprintIds.add(footprintId);
    if (definition.defaultFootprintId) footprintIds.add(definition.defaultFootprintId);
  }
  for (const sheet of project.schematic.sheets) {
    for (const symbol of sheet.symbols) symbolIds.add(symbol.symbolId);
  }
  for (const instance of project.pcb.footprints) footprintIds.add(instance.footprintId);
  return {
    symbols: payload.symbols.filter((symbol) => symbolIds.has(symbol.id)),
    components,
    // An alias travels with its definition as well as with a component that is named by it.
    aliases: payload.aliases.filter((entry) => definitionIds.has(entry.alias) || definitionIds.has(entry.definitionId)),
    footprints: payload.footprints.filter((footprint) => footprintIds.has(footprint.id)),
  };
}
