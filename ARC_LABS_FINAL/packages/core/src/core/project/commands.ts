/**
 * Typed project commands. Every change to a project document — whether it
 * originates from the core UI or from a module (3D engine, schematic, PCB,
 * simulation) — is expressed as a command and applied by `applyCommand`.
 * Commands are pure: the input document is never mutated.
 */
import { COLOR_PATTERN, EXTENSION_KEY_PATTERN } from '@notreda/shared';
import type {
  ComponentDefinition,
  ComponentInstance,
  Id,
  NetClass,
  ParameterValue,
  PcbDocument,
  PinReference,
  Project,
  ProjectSettings,
  SchematicDocument,
  Transform3D,
  Vec3,
  WireKind,
} from '@notreda/shared';
import { NET_CLASSES, WIRE_KINDS } from '@notreda/shared';
import { AppError } from '../../shared/result';
import { connectPins, disconnectPin, removeComponent, removeWire } from './connectivity';
import { chainResolvers, embeddedDefinitionResolver, type DefinitionResolver } from './definitions';

export type ProjectCommand =
  | { type: 'project/rename'; name: string }
  | { type: 'project/set-description'; description: string }
  | {
      type: 'project/update-settings';
      grid?: Partial<ProjectSettings['grid']>;
      simulation?: Partial<ProjectSettings['simulation']>;
    }
  | { type: 'component/add'; component: ComponentInstance; definition?: ComponentDefinition }
  | { type: 'component/remove'; componentId: Id }
  | { type: 'component/update'; componentId: Id; patch: { reference?: string; label?: string; locked?: boolean } }
  | { type: 'component/set-transform'; componentId: Id; transform: Transform3D }
  | { type: 'component/set-parameter'; componentId: Id; parameterId: Id; value: ParameterValue }
  /** Module-owned data of one component instance (`ComponentInstance.extensions`); `undefined` removes the key. */
  | { type: 'component/set-extension'; componentId: Id; key: string; value: unknown }
  | {
      type: 'connectivity/connect';
      from: PinReference;
      to: PinReference;
      kind?: WireKind;
      wireId?: Id;
      netId?: Id;
      netName?: string;
      color?: string;
      path?: Vec3[];
    }
  | { type: 'connectivity/remove-wire'; wireId: Id }
  | { type: 'connectivity/disconnect-pin'; pin: PinReference }
  | { type: 'wire/update'; wireId: Id; patch: { color?: string; path?: Vec3[]; kind?: WireKind } }
  | { type: 'net/update'; netId: Id; patch: { name?: string; class?: NetClass } }
  | { type: 'schematic/replace'; schematic: SchematicDocument }
  | { type: 'pcb/replace'; pcb: PcbDocument }
  | { type: 'extensions/set'; key: string; value: unknown }
  | { type: 'batch'; label: string; commands: ProjectCommand[] };

export type ProjectCommandType = ProjectCommand['type'];

export interface CommandContext {
  /** Resolver for library definitions (the embedded snapshots are always consulted first). */
  resolver?: DefinitionResolver;
}

const invalid = (message: string): AppError => new AppError('COMMAND_INVALID', message);

const referenceExpression = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;
const colorExpression = new RegExp(COLOR_PATTERN, 'u');
const extensionKeyExpression = new RegExp(EXTENSION_KEY_PATTERN, 'u');

function finiteVector(vector: Vec3 | undefined): boolean {
  return vector !== undefined && [vector.x, vector.y, vector.z].every((value) => typeof value === 'number' && Number.isFinite(value));
}

function replaceComponent(project: Project, componentId: Id, update: (component: ComponentInstance) => ComponentInstance): Project {
  let found = false;
  let changed = false;
  const components = project.components.map((component) => {
    if (component.id !== componentId) return component;
    found = true;
    const next = update(component);
    if (next !== component) changed = true;
    return next;
  });
  if (!found) throw invalid(`Unknown component "${componentId}"`);
  // An update that leaves the component as it is leaves the document as it is (no history entry).
  return changed ? { ...project, components } : project;
}

function validateParameter(definition: ComponentDefinition | undefined, parameterId: Id, value: ParameterValue): void {
  if (typeof value === 'number' && !Number.isFinite(value)) throw invalid(`Parameter "${parameterId}" must be a finite number`);
  if (!definition) return;
  const parameter = definition.parameters.find((candidate) => candidate.id === parameterId);
  if (!parameter) throw invalid(`Definition "${definition.id}" has no parameter "${parameterId}"`);
  switch (parameter.kind) {
    case 'number':
    case 'integer':
      if (typeof value !== 'number') throw invalid(`Parameter "${parameterId}" expects a number`);
      if (parameter.kind === 'integer' && !Number.isInteger(value)) throw invalid(`Parameter "${parameterId}" expects an integer`);
      if (parameter.min !== undefined && value < parameter.min) throw invalid(`Parameter "${parameterId}" must be >= ${parameter.min}`);
      if (parameter.max !== undefined && value > parameter.max) throw invalid(`Parameter "${parameterId}" must be <= ${parameter.max}`);
      break;
    case 'boolean':
      if (typeof value !== 'boolean') throw invalid(`Parameter "${parameterId}" expects true or false`);
      break;
    case 'string':
      if (typeof value !== 'string') throw invalid(`Parameter "${parameterId}" expects text`);
      break;
    case 'enum':
      if (!(parameter.options ?? []).some((option) => option.value === value)) {
        throw invalid(`Parameter "${parameterId}" does not allow the value ${JSON.stringify(value)}`);
      }
      break;
  }
}

/** Applies one command and returns the resulting document (the same reference when nothing changed). */
export function applyCommand(project: Project, command: ProjectCommand, context: CommandContext = {}): Project {
  const resolver = chainResolvers(embeddedDefinitionResolver(project), context.resolver);

  switch (command.type) {
    case 'project/rename': {
      const name = command.name.trim();
      if (name.length === 0 || name.length > 200) throw invalid('Project name must contain 1 to 200 characters');
      return name === project.name ? project : { ...project, name };
    }

    case 'project/set-description': {
      if (!project.metadata) return project;
      const description = command.description.trim().slice(0, 4000);
      if ((project.metadata.description ?? '') === description) return project;
      const { description: _previous, ...rest } = project.metadata;
      return { ...project, metadata: description ? { ...rest, description } : rest };
    }

    case 'project/update-settings': {
      const grid = { ...project.settings.grid, ...command.grid };
      const simulation = { ...project.settings.simulation, ...command.simulation };
      if (!(grid.size > 0 && grid.size <= 1000)) throw invalid('Grid size must be within (0, 1000] millimeters');
      if (!(simulation.temperature >= 0 && simulation.temperature <= 10_000)) throw invalid('Temperature must be within [0, 10000] kelvin');
      return { ...project, settings: { ...project.settings, grid, simulation } };
    }

    case 'component/add': {
      const { component, definition } = command;
      if (project.components.some((existing) => existing.id === component.id)) throw invalid(`Component id "${component.id}" is already in use`);
      if (!referenceExpression.test(component.reference)) throw invalid(`Invalid reference designator "${component.reference}"`);
      if (definition && definition.id !== component.definitionId) throw invalid('The supplied definition does not match the component');
      if (!finiteVector(component.transform.position) || !finiteVector(component.transform.rotation)) throw invalid('Transform must contain finite numbers');
      const embedded = project.definitions ?? [];
      const definitions = definition && !embedded.some((existing) => existing.id === definition.id) ? [...embedded, definition] : project.definitions;
      return { ...project, components: [...project.components, component], ...(definitions ? { definitions } : {}) };
    }

    case 'component/remove':
      return removeComponent(project, command.componentId, resolver);

    case 'component/update':
      return replaceComponent(project, command.componentId, (component) => {
        const next: ComponentInstance = { ...component };
        if (command.patch.reference !== undefined) {
          const reference = command.patch.reference.trim();
          if (!referenceExpression.test(reference)) throw invalid(`Invalid reference designator "${reference}"`);
          next.reference = reference;
        }
        if (command.patch.label !== undefined) {
          const label = command.patch.label.trim().slice(0, 200);
          if (label) next.label = label;
          else delete next.label;
        }
        if (command.patch.locked !== undefined) {
          if (command.patch.locked) next.locked = true;
          else delete next.locked;
        }
        return next;
      });

    case 'component/set-transform': {
      const { position, rotation, scale } = command.transform;
      if (!finiteVector(position) || !finiteVector(rotation) || (scale !== undefined && !finiteVector(scale))) {
        throw invalid('Transform must contain finite numbers');
      }
      return replaceComponent(project, command.componentId, (component) => ({
        ...component,
        transform: { position: { ...position }, rotation: { ...rotation }, ...(scale ? { scale: { ...scale } } : {}) },
      }));
    }

    case 'component/set-parameter':
      return replaceComponent(project, command.componentId, (component) => {
        validateParameter(resolver(component.definitionId), command.parameterId, command.value);
        if (component.parameters[command.parameterId] === command.value) return component;
        return { ...component, parameters: { ...component.parameters, [command.parameterId]: command.value } };
      });

    case 'component/set-extension': {
      if (!extensionKeyExpression.test(command.key)) throw invalid(`Invalid extension key "${command.key}"`);
      return replaceComponent(project, command.componentId, (component) => {
        if (command.value === undefined && !(component.extensions && command.key in component.extensions)) return component;
        const extensions = { ...component.extensions };
        if (command.value === undefined) delete extensions[command.key];
        else extensions[command.key] = command.value;
        if (Object.keys(extensions).length === 0) {
          const { extensions: _removed, ...rest } = component;
          return rest;
        }
        return { ...component, extensions };
      });
    }

    case 'connectivity/connect': {
      if (command.kind !== undefined && !WIRE_KINDS.includes(command.kind)) throw invalid(`Unknown wire kind "${String(command.kind)}"`);
      if (command.color !== undefined && !colorExpression.test(command.color)) throw invalid('Wire color must use the #RRGGBB format');
      return connectPins(project, command.from, command.to, {
        resolver,
        ...(command.kind ? { kind: command.kind } : {}),
        ...(command.wireId ? { wireId: command.wireId } : {}),
        ...(command.netId ? { netId: command.netId } : {}),
        ...(command.netName ? { netName: command.netName } : {}),
        ...(command.color ? { color: command.color } : {}),
        ...(command.path ? { path: command.path } : {}),
      }).project;
    }

    case 'connectivity/remove-wire':
      return removeWire(project, command.wireId, resolver);

    case 'connectivity/disconnect-pin':
      return disconnectPin(project, command.pin, resolver);

    case 'wire/update': {
      const { color, path, kind } = command.patch;
      if (color !== undefined && color !== '' && !colorExpression.test(color)) throw invalid('Wire color must use the #RRGGBB format');
      if (kind !== undefined && !WIRE_KINDS.includes(kind)) throw invalid(`Unknown wire kind "${String(kind)}"`);
      if (path !== undefined && !path.every(finiteVector)) throw invalid('Wire path must contain finite numbers');
      let found = false;
      const wires = project.wires.map((wire) => {
        if (wire.id !== command.wireId) return wire;
        found = true;
        const next = { ...wire };
        if (kind !== undefined) next.kind = kind;
        if (color !== undefined) {
          if (color) next.color = color;
          else delete next.color;
        }
        if (path !== undefined) {
          if (path.length > 0) next.path = path.map((point) => ({ ...point }));
          else delete next.path;
        }
        return next;
      });
      if (!found) throw invalid(`Unknown wire "${command.wireId}"`);
      return { ...project, wires };
    }

    case 'net/update': {
      const { name, class: netClass } = command.patch;
      if (netClass !== undefined && !NET_CLASSES.includes(netClass)) throw invalid(`Unknown net class "${String(netClass)}"`);
      const trimmed = name?.trim();
      if (trimmed !== undefined && (trimmed.length === 0 || trimmed.length > 64)) throw invalid('Net name must contain 1 to 64 characters');
      let found = false;
      const nets = project.nets.map((net) => {
        if (net.id !== command.netId) return net;
        found = true;
        return { ...net, ...(trimmed !== undefined ? { name: trimmed } : {}), ...(netClass !== undefined ? { class: netClass } : {}) };
      });
      if (!found) throw invalid(`Unknown net "${command.netId}"`);
      return { ...project, nets };
    }

    case 'schematic/replace':
      return { ...project, schematic: command.schematic };

    case 'pcb/replace':
      return { ...project, pcb: command.pcb };

    case 'extensions/set': {
      if (!extensionKeyExpression.test(command.key)) throw invalid(`Invalid extension key "${command.key}"`);
      const extensions = { ...project.extensions };
      if (command.value === undefined) delete extensions[command.key];
      else extensions[command.key] = command.value;
      if (Object.keys(extensions).length === 0) {
        const { extensions: _removed, ...rest } = project;
        return rest;
      }
      return { ...project, extensions };
    }

    case 'batch': {
      let next = project;
      for (const entry of command.commands) next = applyCommand(next, entry, context);
      return next;
    }
  }
}
