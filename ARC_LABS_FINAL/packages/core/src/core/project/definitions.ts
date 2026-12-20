import type { ComponentDefinition, Id, LocalizedText, Project } from '@notreda/shared';

/** Looks up a component definition by id. Returns `undefined` when unknown. */
export type DefinitionResolver = (definitionId: Id) => ComponentDefinition | undefined;

const embeddedCache = new WeakMap<Project, Map<Id, ComponentDefinition>>();

/** Resolver backed by the definition snapshots embedded in the project file. */
export function embeddedDefinitionResolver(project: Project): DefinitionResolver {
  let map = embeddedCache.get(project);
  if (!map) {
    map = new Map();
    for (const definition of project.definitions ?? []) {
      if (!map.has(definition.id)) map.set(definition.id, definition);
    }
    embeddedCache.set(project, map);
  }
  const lookup = map;
  return (definitionId) => lookup.get(definitionId);
}

/** Tries each resolver in order and returns the first hit. */
export function chainResolvers(...resolvers: (DefinitionResolver | undefined)[]): DefinitionResolver {
  const active = resolvers.filter((resolver): resolver is DefinitionResolver => resolver !== undefined);
  return (definitionId) => {
    for (const resolver of active) {
      const definition = resolver(definitionId);
      if (definition) return definition;
    }
    return undefined;
  };
}

/** Why a definition snapshot of a project was not replaced by the definition of the library. */
export type DefinitionRefreshObstacle = 'pins' | 'internal-connections' | 'parameters' | 'schematic-pcb';

export interface DefinitionRefreshResult {
  /** The project with its refreshed snapshots; the project itself when nothing was refreshed. */
  project: Project;
  /** Definitions whose snapshot was replaced by the definition of the library. */
  refreshed: Id[];
  /** Snapshots that differ from the library and were kept as they are, with the reason. */
  kept: { id: Id; reason: DefinitionRefreshObstacle }[];
}

/** Structural equality of two JSON values; the order of object keys does not matter. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((entry, index) => sameJson(entry, b[index]));
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);
  if (keys.length !== Object.keys(right).filter((key) => right[key] !== undefined).length) return false;
  return keys.every((key) => sameJson(left[key], right[key]));
}

/** Groups of internally connected pins in a form that does not depend on their order. */
function connectionKey(definition: ComponentDefinition): string {
  return (definition.internalConnections ?? [])
    .map((group) => [...group].sort().join('\u0001'))
    .sort()
    .join('\u0002');
}

const EDA_EXTENSION = '@notreda/pcb-schematic';

/** What stands in the way of using `next` for the instances that were made from `previous`; null: nothing. */
function refreshObstacle(previous: ComponentDefinition, next: ComponentDefinition): DefinitionRefreshObstacle | null {
  // Nets, wires and pads address pins by their ID: the two definitions must have the same pins.
  const pins = new Set(next.pins.map((pin) => pin.id));
  if (previous.pins.length !== next.pins.length || previous.pins.some((pin) => !pins.has(pin.id))) return 'pins';
  // The nets of the project were derived with these groups: a change would rewire the circuit.
  if (connectionKey(previous) !== connectionKey(next)) return 'internal-connections';
  // The instances hold values for the parameters of the snapshot: every one of them must still
  // exist with the same kind, and a chosen option must still be offered. New parameters are fine.
  const parameters = new Map(next.parameters.map((parameter) => [parameter.id, parameter] as const));
  for (const parameter of previous.parameters) {
    const current = parameters.get(parameter.id);
    if (!current || current.kind !== parameter.kind) return 'parameters';
    const offered = new Set((current.options ?? []).map((option) => option.value));
    if ((parameter.options ?? []).some((option) => !offered.has(option.value))) return 'parameters';
  }
  // The schematic and the board of the project were drawn with this symbol and this footprint.
  if (previous.assets.symbol !== next.assets.symbol || previous.assets.footprint !== next.assets.footprint) return 'schematic-pcb';
  if (!sameJson(previous.extensions?.[EDA_EXTENSION], next.extensions?.[EDA_EXTENSION])) return 'schematic-pcb';
  return null;
}

/**
 * Brings the definition snapshots of a project up to date with the component library.
 *
 * A project file carries a snapshot of the definition of every component it uses, and that
 * snapshot is preferred over the library: the file stays readable when the library changes. The
 * price is that a project made with an earlier version does not see what the library learned
 * since - a control on the 3D model, a simulation model, a corrected value. A snapshot is therefore
 * replaced by the definition of the library when that cannot change the circuit: the same pins, the
 * same internal connections, every parameter of the snapshot still present, the same symbol and
 * footprint. Parameters the definition gained are added to the instances with their defaults, as
 * they are for a component placed today. Anything else is kept exactly as it is in the file.
 */
export function refreshEmbeddedDefinitions(project: Project, library: DefinitionResolver): DefinitionRefreshResult {
  const refreshed: Id[] = [];
  const kept: DefinitionRefreshResult['kept'] = [];
  const replacements = new Map<Id, ComponentDefinition>();
  for (const snapshot of project.definitions ?? []) {
    const current = library(snapshot.id);
    if (!current || sameJson(snapshot, current)) continue;
    const obstacle = refreshObstacle(snapshot, current);
    if (obstacle) kept.push({ id: snapshot.id, reason: obstacle });
    else if (!replacements.has(snapshot.id)) {
      replacements.set(snapshot.id, current);
      refreshed.push(snapshot.id);
    }
  }
  if (replacements.size === 0) return { project, refreshed, kept };

  const definitions = (project.definitions ?? []).map((snapshot) => replacements.get(snapshot.id) ?? snapshot);
  const components = project.components.map((component) => {
    const definition = replacements.get(component.definitionId);
    if (!definition) return component;
    const added = definition.parameters.filter((parameter) => !(parameter.id in component.parameters));
    if (added.length === 0) return component;
    const parameters = { ...component.parameters };
    for (const parameter of added) parameters[parameter.id] = parameter.default;
    return { ...component, parameters };
  });
  const unchanged = components.every((component, index) => component === project.components[index]);
  return { project: { ...project, definitions, components: unchanged ? project.components : components }, refreshed, kept };
}

/** Picks the text for `language`, falling back to Turkish (always present). */
export function localize(text: LocalizedText | undefined, language: string): string {
  if (!text) return '';
  return text[language] ?? text.tr;
}

/** Returns the internal connection group containing `pinId`, if any. */
export function internalGroupOf(definition: ComponentDefinition | undefined, pinId: Id): readonly Id[] | undefined {
  return definition?.internalConnections?.find((group) => group.includes(pinId));
}
