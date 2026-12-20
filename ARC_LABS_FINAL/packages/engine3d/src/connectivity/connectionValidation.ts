import type { DefinitionLookup, ResolvedPin } from '../components/resolvedDefinition';
import type { PinReference } from '../shared/contract';
import { issue } from '../shared/errors';
import type { ValidationIssue } from '../shared/errors';
import { canSeat } from './compatibility';
import { usageCount } from './ProjectIndex';
import type { ProjectIndex } from './ProjectIndex';

/**
 * Identifier based validation of electrical connections.
 *
 * Every check resolves the component instance and the pin through their stable IDs.
 * A result of `null` means "valid".
 */

export interface ResolvedPinReference {
  reference: PinReference;
  pin: ResolvedPin;
}

/** Resolves a pin reference or returns the reason why it cannot be resolved. */
export function resolvePinReference(
  index: ProjectIndex,
  lookup: DefinitionLookup,
  reference: PinReference,
): ResolvedPinReference | ValidationIssue {
  const component = index.components.get(reference.componentId);
  if (!component) {
    return issue('COMPONENT_NOT_FOUND', { componentId: reference.componentId });
  }
  const definition = lookup(component.definitionId);
  if (!definition) {
    return issue('DEFINITION_NOT_FOUND', { definitionId: component.definitionId });
  }
  const pin = definition.pinById.get(reference.pinId);
  if (!pin) {
    return issue('PIN_NOT_FOUND', { componentId: reference.componentId, pinId: reference.pinId });
  }
  return { reference, pin };
}

function isIssue(value: ResolvedPinReference | ValidationIssue): value is ValidationIssue {
  return 'code' in value;
}

export interface WireCheckOptions {
  /** Wire that is being edited; its own ends do not count as occupancy. */
  ignoreWireId?: string;
}

/** Checks that a wire end may be attached to `reference`. */
export function checkWireEndpoint(
  index: ProjectIndex,
  lookup: DefinitionLookup,
  reference: PinReference,
  options: WireCheckOptions = {},
): ValidationIssue | null {
  const resolved = resolvePinReference(index, lookup, reference);
  if (isIssue(resolved)) {
    return resolved;
  }
  const used = usageCount(index.pinUsage(reference), { wireId: options.ignoreWireId });
  if (used >= resolved.pin.capacity) {
    return issue('CONNECTION_OCCUPIED', { componentId: reference.componentId, pinId: reference.pinId });
  }
  return null;
}

/** Checks that a wire may connect pins `a` and `b`. */
export function checkWireConnection(
  index: ProjectIndex,
  lookup: DefinitionLookup,
  a: PinReference,
  b: PinReference,
  options: WireCheckOptions = {},
): ValidationIssue | null {
  if (a.componentId === b.componentId && a.pinId === b.pinId) {
    return issue('CONNECTION_SAME_PIN', { componentId: a.componentId, pinId: a.pinId });
  }
  const problem = checkWireEndpoint(index, lookup, a, options) ?? checkWireEndpoint(index, lookup, b, options);
  if (problem) {
    return problem;
  }
  for (const wireEnd of index.pinUsage(a).wireEnds) {
    if (wireEnd.wireId === options.ignoreWireId) {
      continue;
    }
    const wire = index.wires.get(wireEnd.wireId);
    const other = wireEnd.end === 'start' ? wire?.end.pin : wire?.start.pin;
    if (other && other.componentId === b.componentId && other.pinId === b.pinId) {
      return issue('CONNECTION_DUPLICATE', { wireId: wireEnd.wireId });
    }
  }
  return null;
}

export interface ContactCheckOptions {
  /** Components that are being re-seated; their existing contacts do not count as occupancy. */
  ignoreComponentIds?: ReadonlySet<string>;
}

/** Checks that pin `plug` may be seated in pin `socket`. */
export function checkContact(
  index: ProjectIndex,
  lookup: DefinitionLookup,
  plug: PinReference,
  socket: PinReference,
  options: ContactCheckOptions = {},
): ValidationIssue | null {
  if (plug.componentId === socket.componentId) {
    return issue('CONNECTION_SAME_COMPONENT', { componentId: plug.componentId });
  }
  const resolvedPlug = resolvePinReference(index, lookup, plug);
  if (isIssue(resolvedPlug)) {
    return resolvedPlug;
  }
  const resolvedSocket = resolvePinReference(index, lookup, socket);
  if (isIssue(resolvedSocket)) {
    return resolvedSocket;
  }
  if (!canSeat(resolvedPlug.pin.definition.contact, resolvedSocket.pin.definition.contact)) {
    return issue('CONNECTION_INCOMPATIBLE', {
      from: resolvedPlug.pin.definition.contact,
      to: resolvedSocket.pin.definition.contact,
    });
  }
  const ignore = { componentIds: options.ignoreComponentIds };
  const plugUsage = index.pinUsage(plug);
  if (plugUsage.seatedIn && !options.ignoreComponentIds?.has(plug.componentId)) {
    return issue('CONNECTION_OCCUPIED', { componentId: plug.componentId, pinId: plug.pinId });
  }
  if (usageCount(index.pinUsage(socket), ignore) >= resolvedSocket.pin.capacity) {
    return issue('CONNECTION_OCCUPIED', { componentId: socket.componentId, pinId: socket.pinId });
  }
  return null;
}
