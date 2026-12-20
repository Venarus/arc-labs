import { Matrix4, Vector3 } from 'three';
import type { DefinitionLookup } from '../components/resolvedDefinition';
import {
  checkContact,
  checkWireConnection,
  checkWireEndpoint,
} from '../connectivity/connectionValidation';
import { buildNets, netIdOfWire } from '../connectivity/netBuilder';
import type { PinLink } from '../connectivity/netBuilder';
import { ProjectIndex } from '../connectivity/ProjectIndex';
import type {
  ComponentInstance,
  Net,
  PinContact,
  PinReference,
  Project,
  ProjectSettings,
  Transform3D,
  Wire,
  WireEndpoint,
  WireRoute,
} from '../shared/contract';
import { EngineError, isEngineError } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { isValidId } from '../shared/ids';
import type { IdFactory } from '../shared/ids';
import { composeTransform, isFiniteVec3 } from '../shared/math';
import { affectsConnectivity } from './commands';
import type { EngineCommand } from './commands';

/**
 * Reference implementation of the project reducer.
 *
 * `applyBatch` is a pure function: (project snapshot, commands) -> new project snapshot.
 * It validates every command against stable identifiers, keeps the net list consistent with
 * the explicit connection records and preserves object identity of everything that did not
 * change, so that consumers can diff snapshots cheaply.
 *
 * The core application (PC 1) owns the authoritative state. It can use this reducer directly
 * or treat it as the executable specification of the command semantics.
 */

export interface ReducerContext {
  lookup: DefinitionLookup;
  idFactory?: IdFactory;
  /** Pin-to-pin links owned by other editors that must be merged into the nets. */
  externalLinks?: readonly PinLink[];
  /** Maximum distance in millimetres between a seated pin and its socket. Defaults to 0.6. */
  contactTolerance?: number;
}

export const WIRE_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const MAX_ROUTE_POINTS = 64;
export const MIN_WIRE_DIAMETER = 0.2;
export const MAX_WIRE_DIAMETER = 10;
const MAX_NAME_LENGTH = 64;
const DEFAULT_CONTACT_TOLERANCE = 0.6;
const MIN_CONTACT_DIRECTION_DOT = 0.9;
const TILT_EPSILON_DEG = 1e-3;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidTransform(transform: unknown): transform is Transform3D {
  if (!isRecord(transform) || !isFiniteVec3(transform.position) || !isFiniteVec3(transform.rotation)) {
    return false;
  }
  if (transform.scale !== undefined) {
    const scale = transform.scale;
    if (!isFiniteVec3(scale) || scale.x <= 0 || scale.y <= 0 || scale.z <= 0) {
      return false;
    }
  }
  return true;
}

function isPinReference(value: unknown): value is PinReference {
  return isRecord(value) && isValidId(value.componentId) && isValidId(value.pinId);
}

export function isValidWireEndpoint(endpoint: unknown): endpoint is WireEndpoint {
  if (!isRecord(endpoint)) {
    return false;
  }
  if (endpoint.pin === null) {
    return isFiniteVec3(endpoint.position);
  }
  if (!isPinReference(endpoint.pin)) {
    return false;
  }
  return endpoint.position === undefined || isFiniteVec3(endpoint.position);
}

export function isValidWireRoute(route: unknown): route is WireRoute {
  if (!isRecord(route) || !Array.isArray(route.points) || route.points.length > MAX_ROUTE_POINTS) {
    return false;
  }
  if (typeof route.curvature !== 'number' || !(route.curvature >= 0 && route.curvature <= 1)) {
    return false;
  }
  return route.points.every((point) => isFiniteVec3(point));
}

function isValidName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= MAX_NAME_LENGTH;
}

interface Draft {
  components: Map<string, ComponentInstance>;
  wires: Map<string, Wire>;
  nets: Map<string, Net>;
  settings: ProjectSettings;
  componentsChanged: boolean;
  wiresChanged: boolean;
  netsChanged: boolean;
  connectivityDirty: boolean;
  /** Components whose seated contacts must be re-verified geometrically. */
  touched: Set<string>;
  index: ProjectIndex | null;
}

function fail(problem: ValidationIssue): never {
  throw new EngineError(problem.code, problem.params, [problem]);
}

function snapshotOf(project: Project, draft: Draft): Project {
  return {
    ...project,
    components: draft.componentsChanged ? Array.from(draft.components.values()) : project.components,
    wires: draft.wiresChanged ? Array.from(draft.wires.values()) : project.wires,
    nets: draft.netsChanged ? Array.from(draft.nets.values()) : project.nets,
    settings: draft.settings,
  };
}

function indexOf(project: Project, draft: Draft): ProjectIndex {
  if (!draft.index) {
    draft.index = new ProjectIndex(snapshotOf(project, draft));
  }
  return draft.index;
}

function requireComponent(draft: Draft, componentId: string): ComponentInstance {
  const component = draft.components.get(componentId);
  if (!component) {
    throw new EngineError('COMPONENT_NOT_FOUND', { componentId });
  }
  return component;
}

function requireWire(draft: Draft, wireId: string): Wire {
  const wire = draft.wires.get(wireId);
  if (!wire) {
    throw new EngineError('WIRE_NOT_FOUND', { wireId });
  }
  return wire;
}

function setComponent(draft: Draft, component: ComponentInstance): void {
  draft.components.set(component.id, component);
  draft.componentsChanged = true;
  draft.index = null;
}

function setWire(draft: Draft, wire: Wire): void {
  draft.wires.set(wire.id, wire);
  draft.wiresChanged = true;
  draft.index = null;
}

function validateWireShape(wire: Wire): void {
  if (!isValidId(wire.id)) {
    throw new EngineError('ID_INVALID', { kind: 'wire', id: String(wire.id).slice(0, 64) });
  }
  if (!isValidWireEndpoint(wire.start) || !isValidWireEndpoint(wire.end)) {
    throw new EngineError('WIRE_ENDPOINT_INVALID', { wireId: wire.id });
  }
  if (!isValidWireRoute(wire.route)) {
    throw new EngineError('WIRE_ROUTE_INVALID', { wireId: wire.id });
  }
  if (typeof wire.color !== 'string' || !WIRE_COLOR_PATTERN.test(wire.color)) {
    throw new EngineError('WIRE_COLOR_INVALID', { wireId: wire.id, color: String(wire.color).slice(0, 16) });
  }
  if (
    wire.diameter !== undefined &&
    !(typeof wire.diameter === 'number' && wire.diameter >= MIN_WIRE_DIAMETER && wire.diameter <= MAX_WIRE_DIAMETER)
  ) {
    throw new EngineError('WIRE_ROUTE_INVALID', { wireId: wire.id });
  }
}

function validateWireConnectivity(project: Project, draft: Draft, context: ReducerContext, wire: Wire): void {
  const index = indexOf(project, draft);
  const options = { ignoreWireId: wire.id };
  const start = wire.start.pin;
  const end = wire.end.pin;
  let problem: ValidationIssue | null = null;
  if (start && end) {
    problem = checkWireConnection(index, context.lookup, start, end, options);
  } else if (start) {
    problem = checkWireEndpoint(index, context.lookup, start, options);
  } else if (end) {
    problem = checkWireEndpoint(index, context.lookup, end, options);
  }
  if (problem) {
    fail(problem);
  }
}

function applyOne(project: Project, draft: Draft, command: EngineCommand, context: ReducerContext): void {
  switch (command.type) {
    case 'component.add': {
      const component = command.component;
      if (!isRecord(component) || !isValidId(component.id)) {
        throw new EngineError('ID_INVALID', { kind: 'component', id: String(component?.id).slice(0, 64) });
      }
      if (draft.components.has(component.id)) {
        throw new EngineError('ID_DUPLICATE', { kind: 'component', id: component.id });
      }
      const definition = context.lookup(component.definitionId);
      if (!definition) {
        throw new EngineError('DEFINITION_NOT_FOUND', { definitionId: String(component.definitionId) });
      }
      if (!isValidTransform(component.transform)) {
        throw new EngineError('TRANSFORM_INVALID', { componentId: component.id });
      }
      if (!isValidName(component.name)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'name' });
      }
      const contacts = component.contacts ?? [];
      const bare: ComponentInstance = { ...component };
      delete bare.contacts;
      setComponent(draft, bare);
      for (const contact of contacts) {
        applyOne(
          project,
          draft,
          { type: 'pin.connect', pin: { componentId: component.id, pinId: contact.pinId }, target: contact.target },
          context,
        );
      }
      draft.touched.add(component.id);
      return;
    }

    case 'component.remove': {
      requireComponent(draft, command.componentId);
      draft.components.delete(command.componentId);
      draft.componentsChanged = true;
      for (const [id, component] of draft.components) {
        const contacts = component.contacts;
        if (!contacts || !contacts.some((contact) => contact.target.componentId === command.componentId)) {
          continue;
        }
        const remaining = contacts.filter((contact) => contact.target.componentId !== command.componentId);
        const next: ComponentInstance = { ...component };
        if (remaining.length > 0) {
          next.contacts = remaining;
        } else {
          delete next.contacts;
        }
        draft.components.set(id, next);
      }
      for (const [id, wire] of draft.wires) {
        if (
          wire.start.pin?.componentId === command.componentId ||
          wire.end.pin?.componentId === command.componentId
        ) {
          draft.wires.delete(id);
          draft.wiresChanged = true;
        }
      }
      draft.index = null;
      return;
    }

    case 'component.transform': {
      const component = requireComponent(draft, command.componentId);
      if (component.locked) {
        throw new EngineError('COMPONENT_LOCKED', { componentId: component.id });
      }
      if (!isValidTransform(command.transform)) {
        throw new EngineError('TRANSFORM_INVALID', { componentId: component.id });
      }
      const definition = context.lookup(component.definitionId);
      if (definition?.definition.placement.allowTilt === false) {
        const { x, z } = command.transform.rotation;
        if (Math.abs(x) > TILT_EPSILON_DEG || Math.abs(z) > TILT_EPSILON_DEG) {
          throw new EngineError('PLACEMENT_TILT_NOT_ALLOWED', { componentId: component.id });
        }
      }
      setComponent(draft, { ...component, transform: command.transform });
      draft.touched.add(component.id);
      return;
    }

    case 'component.update': {
      const component = requireComponent(draft, command.componentId);
      const patch = command.patch;
      if (!isRecord(patch)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'patch' });
      }
      const next: ComponentInstance = { ...component };
      if (patch.name !== undefined) {
        if (!isValidName(patch.name)) {
          throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'name' });
        }
        next.name = patch.name;
      }
      if (patch.properties !== undefined) {
        if (!isRecord(patch.properties)) {
          throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'properties' });
        }
        next.properties = { ...component.properties, ...patch.properties };
      }
      if (patch.links !== undefined) {
        const definition = context.lookup(component.definitionId);
        const known = new Set((definition?.definition.configurableLinks ?? []).map((link) => link.id));
        for (const [linkId, enabled] of Object.entries(patch.links)) {
          if (!known.has(linkId) || typeof enabled !== 'boolean') {
            throw new EngineError('COMMAND_INVALID', { type: command.type, reason: `link:${linkId}` });
          }
        }
        next.links = { ...component.links, ...patch.links };
      }
      if (patch.locked !== undefined) {
        next.locked = patch.locked === true;
      }
      setComponent(draft, next);
      return;
    }

    case 'pin.connect': {
      if (!isPinReference(command.pin) || !isPinReference(command.target)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'pin-reference' });
      }
      const problem = checkContact(indexOf(project, draft), context.lookup, command.pin, command.target);
      if (problem) {
        fail(problem);
      }
      const component = requireComponent(draft, command.pin.componentId);
      const contact: PinContact = { pinId: command.pin.pinId, target: { ...command.target } };
      setComponent(draft, { ...component, contacts: [...(component.contacts ?? []), contact] });
      draft.touched.add(component.id);
      return;
    }

    case 'pin.disconnect': {
      if (!isPinReference(command.pin) || !isPinReference(command.target)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'pin-reference' });
      }
      const component = requireComponent(draft, command.pin.componentId);
      const contacts = component.contacts ?? [];
      const remaining = contacts.filter(
        (contact) =>
          !(
            contact.pinId === command.pin.pinId &&
            contact.target.componentId === command.target.componentId &&
            contact.target.pinId === command.target.pinId
          ),
      );
      if (remaining.length === contacts.length) {
        throw new EngineError('CONTACT_NOT_FOUND', {
          componentId: command.pin.componentId,
          pinId: command.pin.pinId,
        });
      }
      const next: ComponentInstance = { ...component };
      if (remaining.length > 0) {
        next.contacts = remaining;
      } else {
        delete next.contacts;
      }
      setComponent(draft, next);
      return;
    }

    case 'wire.add': {
      const wire = command.wire;
      if (!isRecord(wire)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'wire' });
      }
      validateWireShape(wire);
      if (draft.wires.has(wire.id)) {
        throw new EngineError('ID_DUPLICATE', { kind: 'wire', id: wire.id });
      }
      validateWireConnectivity(project, draft, context, wire);
      setWire(draft, { ...wire, netId: null });
      return;
    }

    case 'wire.remove': {
      requireWire(draft, command.wireId);
      draft.wires.delete(command.wireId);
      draft.wiresChanged = true;
      draft.index = null;
      return;
    }

    case 'wire.update': {
      const wire = requireWire(draft, command.wireId);
      const patch = command.patch;
      if (!isRecord(patch)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'patch' });
      }
      const next: Wire = { ...wire };
      if (patch.start !== undefined) {
        next.start = patch.start;
      }
      if (patch.end !== undefined) {
        next.end = patch.end;
      }
      if (patch.color !== undefined) {
        next.color = patch.color;
      }
      if (patch.route !== undefined) {
        next.route = patch.route;
      }
      if (patch.diameter !== undefined) {
        next.diameter = patch.diameter;
      }
      if (patch.name !== undefined) {
        if (!isValidName(patch.name)) {
          throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'name' });
        }
        next.name = patch.name;
      }
      validateWireShape(next);
      if (patch.start !== undefined || patch.end !== undefined) {
        validateWireConnectivity(project, draft, context, next);
      }
      setWire(draft, next);
      return;
    }

    case 'net.rename': {
      const net = draft.nets.get(command.netId);
      if (!net) {
        throw new EngineError('NET_NOT_FOUND', { netId: String(command.netId) });
      }
      if (!isValidName(command.name)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'name' });
      }
      for (const other of draft.nets.values()) {
        if (other.id !== net.id && other.name === command.name) {
          throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'name-in-use' });
        }
      }
      draft.nets.set(net.id, { ...net, name: command.name });
      draft.netsChanged = true;
      draft.index = null;
      return;
    }

    case 'settings.update': {
      if (!isRecord(command.patch)) {
        throw new EngineError('COMMAND_INVALID', { type: command.type, reason: 'patch' });
      }
      draft.settings = {
        ...draft.settings,
        engine3d: { ...draft.settings.engine3d, ...command.patch },
      };
      return;
    }

    default: {
      const unknown = command as { type?: unknown };
      throw new EngineError('COMMAND_INVALID', { type: String(unknown.type), reason: 'unknown-type' });
    }
  }
}

const scratchMatrixA = new Matrix4();
const scratchMatrixB = new Matrix4();
const scratchPointA = new Vector3();
const scratchPointB = new Vector3();
const scratchDirectionA = new Vector3();
const scratchDirectionB = new Vector3();

/**
 * Verifies that every seated contact involving a touched component is geometrically plausible:
 * the plug pin must coincide with its socket and point into it. This keeps the invariant
 * "a contact record exists only while the pin really sits in the socket".
 */
export function findMisalignedContact(
  components: ReadonlyMap<string, ComponentInstance>,
  lookup: DefinitionLookup,
  touched: ReadonlySet<string>,
  tolerance = DEFAULT_CONTACT_TOLERANCE,
): { pin: PinReference; target: PinReference; distance: number } | null {
  if (touched.size === 0) {
    return null;
  }
  for (const component of components.values()) {
    const contacts = component.contacts;
    if (!contacts || contacts.length === 0) {
      continue;
    }
    const plugDefinition = lookup(component.definitionId);
    if (!plugDefinition) {
      continue;
    }
    let plugMatrixReady = false;
    for (const contact of contacts) {
      if (!touched.has(component.id) && !touched.has(contact.target.componentId)) {
        continue;
      }
      const host = components.get(contact.target.componentId);
      const hostDefinition = host ? lookup(host.definitionId) : undefined;
      const plugPin = plugDefinition.pinById.get(contact.pinId);
      const socketPin = hostDefinition?.pinById.get(contact.target.pinId);
      if (!host || !plugPin || !socketPin) {
        continue;
      }
      if (!plugMatrixReady) {
        composeTransform(component.transform, scratchMatrixA);
        plugMatrixReady = true;
      }
      composeTransform(host.transform, scratchMatrixB);
      scratchPointA.copy(plugPin.position).applyMatrix4(scratchMatrixA);
      scratchPointB.copy(socketPin.position).applyMatrix4(scratchMatrixB);
      const distance = scratchPointA.distanceTo(scratchPointB);
      scratchDirectionA.copy(plugPin.direction).transformDirection(scratchMatrixA);
      scratchDirectionB.copy(socketPin.direction).transformDirection(scratchMatrixB);
      if (distance > tolerance || scratchDirectionA.dot(scratchDirectionB) < MIN_CONTACT_DIRECTION_DOT) {
        return {
          pin: { componentId: component.id, pinId: contact.pinId },
          target: contact.target,
          distance,
        };
      }
    }
  }
  return null;
}

function rebuildConnectivity(project: Project, draft: Draft, context: ReducerContext): void {
  const components = Array.from(draft.components.values());
  const wires = Array.from(draft.wires.values());
  const previousNets = Array.from(draft.nets.values());
  const options: Parameters<typeof buildNets>[2] = { previousNets };
  if (context.idFactory) {
    options.idFactory = context.idFactory;
  }
  if (context.externalLinks) {
    options.externalLinks = context.externalLinks;
  }
  const { nets, netIdByPin } = buildNets({ components, wires }, context.lookup, options);

  const unchanged =
    nets.length === project.nets.length && nets.every((net, index) => net === project.nets[index]);
  if (!unchanged || draft.netsChanged) {
    draft.nets = new Map(nets.map((net) => [net.id, net]));
    draft.netsChanged = true;
  }
  for (const wire of wires) {
    const netId = netIdOfWire(wire, netIdByPin);
    if (wire.netId !== netId) {
      draft.wires.set(wire.id, { ...wire, netId });
      draft.wiresChanged = true;
    }
  }
  draft.index = null;
}

/**
 * Applies commands atomically and returns the next project snapshot.
 * @throws EngineError when any command is invalid; the input project is never modified.
 */
export function applyBatch(
  project: Project,
  commands: readonly EngineCommand[],
  context: ReducerContext,
): Project {
  const draft: Draft = {
    components: new Map(project.components.map((component) => [component.id, component])),
    wires: new Map(project.wires.map((wire) => [wire.id, wire])),
    nets: new Map(project.nets.map((net) => [net.id, net])),
    settings: project.settings,
    componentsChanged: false,
    wiresChanged: false,
    netsChanged: false,
    connectivityDirty: false,
    touched: new Set(),
    index: null,
  };

  for (const command of commands) {
    if (!isRecord(command) || typeof command.type !== 'string') {
      throw new EngineError('COMMAND_INVALID', { type: '?', reason: 'not-a-command' });
    }
    applyOne(project, draft, command, context);
    if (affectsConnectivity(command)) {
      draft.connectivityDirty = true;
    }
  }

  const misaligned = findMisalignedContact(
    draft.components,
    context.lookup,
    draft.touched,
    context.contactTolerance ?? DEFAULT_CONTACT_TOLERANCE,
  );
  if (misaligned) {
    throw new EngineError('CONNECTION_MISALIGNED', {
      componentId: misaligned.pin.componentId,
      pinId: misaligned.pin.pinId,
      distance: Math.round(misaligned.distance * 1000) / 1000,
    });
  }

  if (draft.connectivityDirty) {
    rebuildConnectivity(project, draft, context);
  }

  if (
    !draft.componentsChanged &&
    !draft.wiresChanged &&
    !draft.netsChanged &&
    draft.settings === project.settings
  ) {
    return project;
  }
  return snapshotOf(project, draft);
}

export function applyCommand(project: Project, command: EngineCommand, context: ReducerContext): Project {
  return applyBatch(project, [command], context);
}

export type ApplyResult = { ok: true; project: Project } | { ok: false; error: EngineError };

/** Non-throwing variant of {@link applyBatch}. */
export function tryApplyBatch(
  project: Project,
  commands: readonly EngineCommand[],
  context: ReducerContext,
): ApplyResult {
  try {
    return { ok: true, project: applyBatch(project, commands, context) };
  } catch (error) {
    if (isEngineError(error)) {
      return { ok: false, error };
    }
    throw error;
  }
}

/**
 * Re-derives nets and wire/net associations of a project from its explicit connection records.
 * Used after loading a document so that the net list is guaranteed to be consistent.
 */
export function normalizeConnectivity(project: Project, context: ReducerContext): Project {
  const draft: Draft = {
    components: new Map(project.components.map((component) => [component.id, component])),
    wires: new Map(project.wires.map((wire) => [wire.id, wire])),
    nets: new Map(project.nets.map((net) => [net.id, net])),
    settings: project.settings,
    componentsChanged: false,
    wiresChanged: false,
    netsChanged: false,
    connectivityDirty: true,
    touched: new Set(),
    index: null,
  };
  rebuildConnectivity(project, draft, context);
  if (!draft.wiresChanged && !draft.netsChanged) {
    return project;
  }
  return snapshotOf(project, draft);
}
