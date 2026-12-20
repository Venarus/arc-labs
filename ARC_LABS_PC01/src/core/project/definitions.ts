import type { ComponentDefinition, Id, LocalizedText, Project } from '../../shared/contract/types';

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

/** Picks the text for `language`, falling back to Turkish (always present). */
export function localize(text: LocalizedText | undefined, language: string): string {
  if (!text) return '';
  return text[language] ?? text.tr;
}

/** Returns the internal connection group containing `pinId`, if any. */
export function internalGroupOf(definition: ComponentDefinition | undefined, pinId: Id): readonly Id[] | undefined {
  return definition?.internalConnections?.find((group) => group.includes(pinId));
}
