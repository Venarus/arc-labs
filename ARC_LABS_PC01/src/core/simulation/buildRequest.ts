import { SCHEMA_VERSION } from '../../shared/contract/version';
import type { ComponentDefinition, Project, SimulationAnalysis, SimulationRequest } from '../../shared/contract/types';
import { createId } from '../ids';
import { chainResolvers, embeddedDefinitionResolver, type DefinitionResolver } from '../project/definitions';

/** Default analysis parameters for each analysis type selectable in project settings. */
export function defaultAnalysis(project: Project): SimulationAnalysis {
  switch (project.settings.simulation.analysis) {
    case 'transient':
      return { type: 'transient', stopTime: 0.01, timeStep: 0.00001 };
    case 'ac-sweep':
      return { type: 'ac-sweep', startFrequency: 1, stopFrequency: 1_000_000, pointsPerDecade: 20 };
    case 'interactive':
      return { type: 'interactive', timeStep: 0.0001 };
    case 'dc-sweep':
    case 'dc-operating-point':
      return { type: 'dc-operating-point' };
  }
}

export interface BuiltSimulationRequest {
  request: SimulationRequest;
  /** Definition ids used by the circuit that could not be resolved. */
  unresolvedDefinitionIds: string[];
}

/**
 * Builds a self-contained simulation request from the authoritative
 * connectivity model. The simulation engine never reads 3D coordinates.
 */
export function buildSimulationRequest(
  project: Project,
  libraryResolver?: DefinitionResolver,
  analysis: SimulationAnalysis = defaultAnalysis(project),
  now: Date = new Date(),
): BuiltSimulationRequest {
  const resolver = chainResolvers(embeddedDefinitionResolver(project), libraryResolver);
  const definitions = new Map<string, ComponentDefinition>();
  const unresolved = new Set<string>();
  for (const component of project.components) {
    if (definitions.has(component.definitionId) || unresolved.has(component.definitionId)) continue;
    const definition = resolver(component.definitionId);
    if (definition) definitions.set(definition.id, definition);
    else unresolved.add(component.definitionId);
  }
  const ground = project.nets.find((net) => net.class === 'ground');
  const request: SimulationRequest = {
    schemaVersion: SCHEMA_VERSION,
    id: createId('sim'),
    projectId: project.id,
    createdAt: now.toISOString(),
    analysis,
    circuit: { components: project.components, nets: project.nets, definitions: [...definitions.values()] },
    ...(ground ? { groundNetId: ground.id } : {}),
    options: { temperature: project.settings.simulation.temperature },
  };
  return { request, unresolvedDefinitionIds: [...unresolved] };
}
