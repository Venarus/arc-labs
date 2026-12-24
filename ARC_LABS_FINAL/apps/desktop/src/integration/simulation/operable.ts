/**
 * Which parts of a circuit are operated with one click while it runs: a push button is held, a switch is
 * switched over. The Controls panel offers more (knobs, sensors); the schematic only these.
 */
import { readLibraryExtension, readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition, ComponentInstance, Project } from '@notreda/shared';
import { programmablePart } from './programmable';

/** A boolean that stands for something that is pressed: it works while it is held. */
export const PRESSED = /pressed$|^touched$/i;

export interface OperablePart {
  componentId: string;
  parameterId: string;
  mode: 'hold' | 'toggle';
  active: boolean;
}

/** The one movable on/off parameter of a part, or null. The reset key of a board is not meant by a click on the board. */
export function operablePart(component: ComponentInstance, definition: ComponentDefinition | undefined): OperablePart | null {
  if (!definition || readSimulationExtension(definition)?.kind !== 'model' || programmablePart(definition)) return null;
  const movable = new Set((readLibraryExtension(definition)?.movableParts ?? []).map((part) => part.parameter));
  const parameters = definition.parameters.filter((parameter) => parameter.kind === 'boolean' && (movable.has(parameter.id) || PRESSED.test(parameter.id)));
  const parameter = parameters[0];
  if (!parameter || parameters.length > 1) return null;
  return {
    componentId: component.id,
    parameterId: parameter.id,
    mode: PRESSED.test(parameter.id) ? 'hold' : 'toggle',
    active: (component.parameters[parameter.id] ?? parameter.default) === true,
  };
}

/** Whether anything of the circuit can be operated while it runs: a button, a knob, the surroundings of a sensor, a program. */
export function isOperated(project: Pick<Project, 'components'>, definitionOf: (definitionId: string) => ComponentDefinition | undefined): boolean {
  return project.components.some((component) => {
    const definition = definitionOf(component.definitionId);
    const simulation = definition ? readSimulationExtension(definition) : null;
    if (!definition || simulation?.kind !== 'model') return false;
    return (readLibraryExtension(definition)?.movableParts ?? []).length > 0 || Object.keys(simulation.environment ?? {}).length > 0 || programmablePart(definition) !== null;
  });
}

export function operableParts(project: Project, definitionOf: (definitionId: string) => ComponentDefinition | undefined): OperablePart[] {
  return project.components.flatMap((component) => operablePart(component, definitionOf(component.definitionId)) ?? []);
}
