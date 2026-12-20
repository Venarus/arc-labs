import type { DefinitionLookup, ResolvedDefinition } from '../../components/resolvedDefinition';
import type { ConfigurableLink, PinReference, Vec3, Wire, WireEndpoint } from '../../shared/contract';
import { EngineError } from '../../shared/errors';
import { createId } from '../../shared/ids';
import type { IdFactory } from '../../shared/ids';
import { DEFAULT_WIRE_COLOR, DEFAULT_WIRE_CURVATURE, DEFAULT_WIRE_DIAMETER } from '../../wires/wireStyle';
import type { CommandBatch, EngineCommand } from '../commands';
import type { ParameterValue, WireKind } from './contract/types';
import { readProjectExtension, serializeProjectExtension } from './extension';
import type { EngineProjectExtension, WireStyle } from './extension';
import type {
  CoreComponentDefinition,
  CoreComponentInstance,
  CorePinReference,
  CoreProject,
  CoreProjectCommand,
  CoreVec3,
} from './hostTypes';
import { ENGINE3D_MODULE_ID } from './hostTypes';
import { bridgeBelongsToLink, linkBridgePins } from './projectMapper';
import type { InternalBridge } from './projectMapper';
import { transformToCore } from './transforms';

/**
 * Edit commands of the engine -> commands of the core (`ProjectCommand`, contract 1.0.0).
 *
 * | engine command          | core command(s)                                                        |
 * | ----------------------- | ---------------------------------------------------------------------- |
 * | `component.add`         | `component/add` (+ definition snapshot), `connectivity/connect` with   |
 * |                         | kind `contact` for every seated pin and every enabled link             |
 * | `component.remove`      | `component/remove`                                                     |
 * | `component.transform`   | `component/set-transform` (rotation converted to the order X, Y, Z)    |
 * | `component.update`      | `component/update`, `component/set-parameter`, link wires              |
 * | `pin.connect`           | `connectivity/connect`, kind `contact`                                 |
 * | `pin.disconnect`        | `connectivity/remove-wire` of the contact wire between the two pins    |
 * | `wire.add`              | `connectivity/connect`, kind `jumper`, with the wire's own ID          |
 * | `wire.remove`           | `connectivity/remove-wire`                                             |
 * | `wire.update`           | `wire/update` (colour, path); a moved end is a new connection          |
 * | `net.rename`            | `net/update`                                                           |
 * | `settings.update`       | `project/update-settings` (grid)                                       |
 *
 * One engine batch becomes one core command (a `batch` when it needs several), which the core
 * applies as a whole or not at all and records as one undo step.
 *
 * The translation only rewrites what the user did. It adds no connection of its own and
 * leaves every check to the core, which owns the project.
 */

export interface TranslateContext {
  /** The document the batch will be applied to (`context.project.getDocument()`). */
  document: CoreProject;
  /** Definitions as the engine knows them (`engine.registry.lookup`). */
  lookup: DefinitionLookup;
  /** Definitions of the contract as the host resolves them: snapshots of the project first. */
  resolveDefinition(definitionId: string): CoreComponentDefinition | undefined;
  idFactory?: IdFactory;
}

export interface Translation {
  /** The command to dispatch, or null when the batch changes nothing in the document. */
  command: CoreProjectCommand | null;
  /** Label for the undo history: the engine's description of the user action. */
  label: string;
  /** Parts of the batch that the contract cannot express and that were therefore left out. */
  omitted: string[];
}

interface DraftWire {
  id: string;
  kind: WireKind;
  from: CorePinReference;
  to: CorePinReference;
  color?: string;
  path?: CoreVec3[];
}

const REFERENCE_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;
const CONTRACT_ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;

const samePin = (a: PinReference, b: PinReference): boolean => a.componentId === b.componentId && a.pinId === b.pinId;
const copyPin = (pin: PinReference): CorePinReference => ({ componentId: pin.componentId, pinId: pin.pinId });
const copyPoint = (point: Vec3): CoreVec3 => ({ x: point.x, y: point.y, z: point.z });

function samePoints(a: readonly Vec3[], b: readonly Vec3[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] as Vec3;
    const right = b[index] as Vec3;
    if (left.x !== right.x || left.y !== right.y || left.z !== right.z) {
      return false;
    }
  }
  return true;
}

/** The part of a wire's appearance that differs from the engine defaults, if any. */
function styleOf(wire: Pick<Wire, 'route' | 'diameter'>): WireStyle | undefined {
  const style: WireStyle = {};
  if (wire.route.curvature !== DEFAULT_WIRE_CURVATURE) {
    style.curvature = wire.route.curvature;
  }
  if (wire.diameter !== undefined && wire.diameter !== DEFAULT_WIRE_DIAMETER) {
    style.diameter = wire.diameter;
  }
  return style.curvature === undefined && style.diameter === undefined ? undefined : style;
}

function sameStyle(a: WireStyle | undefined, b: WireStyle | undefined): boolean {
  return a?.curvature === b?.curvature && a?.diameter === b?.diameter;
}

function isParameterValue(value: unknown): value is ParameterValue {
  return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

/** State of the document as far as the translation needs it, advanced command by command. */
class Draft {
  readonly commands: CoreProjectCommand[] = [];
  readonly omitted: string[] = [];
  /** Contract wires that exist once the commands translated so far are applied. */
  readonly wires = new Map<string, DraftWire>();
  /** Definition ID by component. */
  readonly components = new Map<string, string>();
  readonly references = new Map<string, string>();
  private readonly original: EngineProjectExtension;
  private styles: Record<string, WireStyle>;
  private looseWires: Wire[];
  private extensionDirty = false;
  private readonly idFactory: IdFactory;

  constructor(
    private readonly context: TranslateContext,
    private readonly label: string,
  ) {
    this.idFactory = context.idFactory ?? createId;
    for (const component of context.document.components) {
      this.components.set(component.id, component.definitionId);
      this.references.set(component.id, component.reference);
    }
    for (const wire of context.document.wires) {
      this.wires.set(wire.id, wire);
    }
    this.original = readProjectExtension(context.document);
    this.styles = this.original.wires ?? {};
    this.looseWires = this.original.looseWires ?? [];
  }

  push(command: CoreProjectCommand): void {
    this.commands.push(command);
  }

  definitionOf(componentId: string): ResolvedDefinition | undefined {
    const definitionId = this.components.get(componentId);
    return definitionId === undefined ? undefined : this.context.lookup(definitionId);
  }

  // --- wire appearance and loose wires (project extension) --------------------------------

  private setStyle(wireId: string, style: WireStyle | undefined): void {
    if (sameStyle(this.styles[wireId], style)) {
      return;
    }
    const next = { ...this.styles };
    if (style) {
      next[wireId] = style;
    } else {
      delete next[wireId];
    }
    this.styles = next;
    this.extensionDirty = true;
  }

  findLoose(wireId: string): Wire | undefined {
    return this.looseWires.find((wire) => wire.id === wireId);
  }

  private putLoose(wire: Wire): void {
    const stored: Wire = {
      id: wire.id,
      start: endpointOf(wire.start),
      end: endpointOf(wire.end),
      netId: null,
      color: wire.color,
      route: { points: wire.route.points.map(copyPoint), curvature: wire.route.curvature },
    };
    if (wire.diameter !== undefined) {
      stored.diameter = wire.diameter;
    }
    const index = this.looseWires.findIndex((candidate) => candidate.id === wire.id);
    this.looseWires = index < 0 ? [...this.looseWires, stored] : this.looseWires.map((candidate, at) => (at === index ? stored : candidate));
    this.extensionDirty = true;
  }

  private dropLoose(predicate: (wire: Wire) => boolean): void {
    const remaining = this.looseWires.filter((wire) => !predicate(wire));
    if (remaining.length !== this.looseWires.length) {
      this.looseWires = remaining;
      this.extensionDirty = true;
    }
  }

  // --- contract wires ---------------------------------------------------------------------

  private connect(wire: DraftWire): void {
    const command: CoreProjectCommand = {
      type: 'connectivity/connect',
      from: wire.from,
      to: wire.to,
      kind: wire.kind,
      wireId: wire.id,
    };
    if (wire.color !== undefined) {
      command.color = wire.color;
    }
    if (wire.path !== undefined && wire.path.length > 0) {
      command.path = wire.path;
    }
    this.push(command);
    this.wires.set(wire.id, wire);
  }

  private disconnect(wireId: string): void {
    this.push({ type: 'connectivity/remove-wire', wireId });
    this.wires.delete(wireId);
  }

  private jumperOf(wire: Wire, from: PinReference, to: PinReference): DraftWire {
    const jumper: DraftWire = { id: wire.id, kind: 'jumper', from: copyPin(from), to: copyPin(to), color: wire.color };
    if (wire.route.points.length > 0) {
      jumper.path = wire.route.points.map(copyPoint);
    }
    return jumper;
  }

  /** The wire as the engine sees it at this point of the batch. */
  engineWire(wireId: string): Wire | undefined {
    const loose = this.findLoose(wireId);
    if (loose) {
      return loose;
    }
    const wire = this.wires.get(wireId);
    if (!wire || wire.kind !== 'jumper') {
      return undefined;
    }
    const style = this.styles[wireId];
    const result: Wire = {
      id: wire.id,
      start: { pin: wire.from },
      end: { pin: wire.to },
      netId: null,
      color: wire.color ?? DEFAULT_WIRE_COLOR,
      route: { points: wire.path ?? [], curvature: style?.curvature ?? DEFAULT_WIRE_CURVATURE },
    };
    if (style?.diameter !== undefined) {
      result.diameter = style.diameter;
    }
    return result;
  }

  addWire(wire: Wire): void {
    if (this.wires.has(wire.id) || this.findLoose(wire.id)) {
      throw new EngineError('ID_DUPLICATE', { kind: 'wire', id: wire.id });
    }
    this.placeWire(wire);
  }

  private placeWire(wire: Wire): void {
    if (wire.start.pin && wire.end.pin) {
      this.connect(this.jumperOf(wire, wire.start.pin, wire.end.pin));
      this.setStyle(wire.id, styleOf(wire));
    } else {
      this.putLoose(wire);
    }
  }

  removeWire(wireId: string): void {
    if (this.findLoose(wireId)) {
      this.dropLoose((wire) => wire.id === wireId);
      return;
    }
    if (!this.wires.has(wireId)) {
      throw new EngineError('WIRE_NOT_FOUND', { wireId });
    }
    this.disconnect(wireId);
    this.setStyle(wireId, undefined);
  }

  updateWire(wireId: string, patch: Extract<EngineCommand, { type: 'wire.update' }>['patch']): void {
    const current = this.engineWire(wireId);
    if (!current) {
      throw new EngineError('WIRE_NOT_FOUND', { wireId });
    }
    if (patch.name !== undefined) {
      this.omitted.push(`wire.name:${wireId}`);
    }
    const next: Wire = {
      ...current,
      start: patch.start ?? current.start,
      end: patch.end ?? current.end,
      color: patch.color ?? current.color,
      route: patch.route ?? current.route,
    };
    if (patch.diameter !== undefined) {
      next.diameter = patch.diameter;
    }

    const before = current.start.pin && current.end.pin ? { from: current.start.pin, to: current.end.pin } : null;
    const after = next.start.pin && next.end.pin ? { from: next.start.pin, to: next.end.pin } : null;

    if (before && after) {
      if (samePin(before.from, after.from) && samePin(before.to, after.to)) {
        const change: { color?: string; path?: CoreVec3[] } = {};
        if (next.color !== current.color) {
          change.color = next.color;
        }
        if (!samePoints(next.route.points, current.route.points)) {
          change.path = next.route.points.map(copyPoint);
        }
        if (change.color !== undefined || change.path !== undefined) {
          this.push({ type: 'wire/update', wireId, patch: change });
          const stored = this.wires.get(wireId) as DraftWire;
          const updated: DraftWire = { ...stored, color: next.color };
          if (next.route.points.length > 0) {
            updated.path = next.route.points.map(copyPoint);
          } else {
            delete updated.path;
          }
          this.wires.set(wireId, updated);
        }
        this.setStyle(wireId, styleOf(next));
        return;
      }
      // An end moved to another pin. The contract has no command for that, so the wire is
      // taken out and put in again under the same ID. A helper connection between the new
      // pins holds the net while the wire is out: the net of the end that stays therefore
      // keeps its ID, name and class. The helper is removed in the same atomic batch.
      const helperId = this.idFactory('wire');
      this.connect({ id: helperId, kind: 'logical', from: copyPin(after.from), to: copyPin(after.to) });
      this.disconnect(wireId);
      this.connect(this.jumperOf(next, after.from, after.to));
      this.disconnect(helperId);
      this.setStyle(wireId, styleOf(next));
      return;
    }
    if (before) {
      // An end was pulled off its pin: the connection ends, the wire stays on the bench.
      this.disconnect(wireId);
      this.setStyle(wireId, undefined);
      this.putLoose(next);
      return;
    }
    if (after) {
      // The free end was plugged in: from now on the wire is a connection of the core.
      this.dropLoose((wire) => wire.id === wireId);
      this.placeWire(next);
      return;
    }
    this.putLoose(next);
  }

  // --- seats and links (contact wires) ----------------------------------------------------

  private contactsBetween(a: PinReference, b: PinReference): DraftWire[] {
    const found: DraftWire[] = [];
    for (const wire of this.wires.values()) {
      if (wire.kind !== 'contact') {
        continue;
      }
      if ((samePin(wire.from, a) && samePin(wire.to, b)) || (samePin(wire.from, b) && samePin(wire.to, a))) {
        found.push(wire);
      }
    }
    return found;
  }

  seat(plug: PinReference, socket: PinReference): void {
    if (this.contactsBetween(plug, socket).length > 0) {
      return;
    }
    this.connect({ id: this.idFactory('wire'), kind: 'contact', from: copyPin(plug), to: copyPin(socket) });
  }

  unseat(plug: PinReference, socket: PinReference): void {
    const wires = this.contactsBetween(plug, socket);
    if (wires.length === 0) {
      // Nothing to undo in the document: the pin is not seated there.
      this.omitted.push(`pin.disconnect:${plug.componentId}.${plug.pinId}`);
      return;
    }
    for (const wire of wires) {
      this.disconnect(wire.id);
    }
  }

  private bridgesOf(componentId: string): InternalBridge[] {
    const bridges: InternalBridge[] = [];
    for (const wire of this.wires.values()) {
      if (wire.kind === 'contact' && wire.from.componentId === componentId && wire.to.componentId === componentId) {
        bridges.push({ wireId: wire.id, pinA: wire.from.pinId, pinB: wire.to.pinId });
      }
    }
    return bridges;
  }

  setLink(componentId: string, definition: ResolvedDefinition, link: ConfigurableLink, enabled: boolean): void {
    const bridges = this.bridgesOf(componentId).filter((bridge) => bridgeBelongsToLink(definition, link, bridge));
    if (!enabled) {
      for (const bridge of bridges) {
        this.disconnect(bridge.wireId);
      }
      return;
    }
    // Join the groups that are not joined yet.
    const parent = new Map<string, string>();
    const find = (groupId: string): string => {
      let root = groupId;
      for (;;) {
        const next = parent.get(root);
        if (next === undefined || next === root) {
          break;
        }
        root = next;
      }
      return root;
    };
    const groupOf = (pinId: string): string => definition.pinById.get(pinId)?.groupId ?? pinId;
    for (const bridge of bridges) {
      const rootA = find(groupOf(bridge.pinA));
      const rootB = find(groupOf(bridge.pinB));
      if (rootA !== rootB) {
        parent.set(rootB, rootA);
      }
    }
    for (const [pinA, pinB] of linkBridgePins(definition, link)) {
      const rootA = find(groupOf(pinA));
      const rootB = find(groupOf(pinB));
      if (rootA === rootB) {
        continue;
      }
      parent.set(rootB, rootA);
      this.connect({
        id: this.idFactory('wire'),
        kind: 'contact',
        from: { componentId, pinId: pinA },
        to: { componentId, pinId: pinB },
      });
    }
  }

  // --- components ---------------------------------------------------------------------------

  uniqueReference(name: string, prefix: string | undefined): string {
    const used = new Set(this.references.values());
    const wanted = name.trim();
    if (REFERENCE_PATTERN.test(wanted) && !used.has(wanted)) {
      return wanted;
    }
    const base = prefix !== undefined && /^[A-Za-z][A-Za-z0-9_]{0,15}$/.test(prefix) ? prefix : 'X';
    let number = 1;
    while (used.has(`${base}${number}`)) {
      number += 1;
    }
    return `${base}${number}`;
  }

  parametersOf(
    componentId: string,
    properties: Record<string, unknown> | undefined,
    definition: CoreComponentDefinition | undefined,
  ): Record<string, ParameterValue> {
    const known = definition ? new Set(definition.parameters.map((parameter) => parameter.id)) : null;
    const parameters: Record<string, ParameterValue> = {};
    for (const [key, value] of Object.entries(properties ?? {})) {
      if (!isParameterValue(value) || !CONTRACT_ID_PATTERN.test(key) || (known !== null && !known.has(key))) {
        this.omitted.push(`parameter:${componentId}.${key}`);
        continue;
      }
      parameters[key] = value;
    }
    return parameters;
  }

  removeComponent(componentId: string): void {
    this.push({ type: 'component/remove', componentId });
    this.components.delete(componentId);
    this.references.delete(componentId);
    // The core removes every wire of the component together with it.
    for (const [wireId, wire] of this.wires) {
      if (wire.from.componentId === componentId || wire.to.componentId === componentId) {
        this.wires.delete(wireId);
        this.setStyle(wireId, undefined);
      }
    }
    this.dropLoose((wire) => wire.start.pin?.componentId === componentId || wire.end.pin?.componentId === componentId);
  }

  // --- result -------------------------------------------------------------------------------

  finish(): Translation {
    if (this.extensionDirty) {
      // Appearance entries of wires that no longer exist are dropped on the way.
      const styles: Record<string, WireStyle> = {};
      for (const [wireId, style] of Object.entries(this.styles)) {
        if (this.wires.get(wireId)?.kind === 'jumper') {
          styles[wireId] = style;
        }
      }
      const looseWires = this.looseWires.filter((wire) => {
        const attached = wire.start.pin ?? wire.end.pin;
        return !attached || this.components.has(attached.componentId);
      });
      const next: EngineProjectExtension = { formatVersion: this.original.formatVersion };
      if (Object.keys(styles).length > 0) {
        next.wires = styles;
      }
      if (looseWires.length > 0) {
        next.looseWires = looseWires;
      }
      this.push({ type: 'extensions/set', key: ENGINE3D_MODULE_ID, value: serializeProjectExtension(next) });
    }
    const [first] = this.commands;
    let command: CoreProjectCommand | null = null;
    if (first !== undefined) {
      command = this.commands.length === 1 ? first : { type: 'batch', label: this.label, commands: this.commands };
    }
    return { command, label: this.label, omitted: this.omitted };
  }
}

function endpointOf(endpoint: WireEndpoint): WireEndpoint {
  const result: WireEndpoint = { pin: endpoint.pin ? copyPin(endpoint.pin) : null };
  if (endpoint.position && !endpoint.pin) {
    result.position = copyPoint(endpoint.position);
  }
  return result;
}

function translateCommand(command: EngineCommand, draft: Draft, context: TranslateContext): void {
  switch (command.type) {
    case 'component.add': {
      const source = command.component;
      const definition = context.resolveDefinition(source.definitionId);
      const engineDefinition = context.lookup(source.definitionId);
      if (!definition && !engineDefinition) {
        throw new EngineError('DEFINITION_NOT_FOUND', { definitionId: source.definitionId });
      }
      const reference = draft.uniqueReference(
        source.name,
        definition?.referencePrefix ?? engineDefinition?.definition.designatorPrefix,
      );
      const component: CoreComponentInstance = {
        id: source.id,
        definitionId: source.definitionId,
        reference,
        transform: transformToCore(source.transform),
        parameters: draft.parametersOf(source.id, source.properties, definition),
      };
      const version = definition?.version ?? engineDefinition?.definition.version;
      if (version !== undefined) {
        component.definitionVersion = version;
      }
      if (source.locked) {
        component.locked = true;
      }
      // The snapshot keeps the project readable on a machine with another library version.
      // The core embeds it once per definition.
      draft.push(definition ? { type: 'component/add', component, definition } : { type: 'component/add', component });
      draft.components.set(source.id, source.definitionId);
      draft.references.set(source.id, reference);

      for (const contact of source.contacts ?? []) {
        draft.seat({ componentId: source.id, pinId: contact.pinId }, contact.target);
      }
      for (const link of engineDefinition?.definition.configurableLinks ?? []) {
        if (engineDefinition && (source.links?.[link.id] ?? link.defaultEnabled)) {
          draft.setLink(source.id, engineDefinition, link, true);
        }
      }
      return;
    }

    case 'component.remove':
      draft.removeComponent(command.componentId);
      return;

    case 'component.transform':
      draft.push({
        type: 'component/set-transform',
        componentId: command.componentId,
        transform: transformToCore(command.transform),
      });
      return;

    case 'component.update': {
      const { name, locked, properties, links } = command.patch;
      const patch: { reference?: string; locked?: boolean } = {};
      if (name !== undefined && name !== draft.references.get(command.componentId)) {
        patch.reference = name;
      }
      if (locked !== undefined) {
        patch.locked = locked;
      }
      if (patch.reference !== undefined || patch.locked !== undefined) {
        draft.push({ type: 'component/update', componentId: command.componentId, patch });
        if (patch.reference !== undefined) {
          draft.references.set(command.componentId, patch.reference);
        }
      }
      if (properties) {
        const definitionId = draft.components.get(command.componentId);
        const definition = definitionId === undefined ? undefined : context.resolveDefinition(definitionId);
        const parameters = draft.parametersOf(command.componentId, properties, definition);
        for (const [parameterId, value] of Object.entries(parameters)) {
          draft.push({ type: 'component/set-parameter', componentId: command.componentId, parameterId, value });
        }
      }
      if (links) {
        const definition = draft.definitionOf(command.componentId);
        for (const [linkId, enabled] of Object.entries(links)) {
          const link = definition?.definition.configurableLinks?.find((candidate) => candidate.id === linkId);
          if (!definition || !link) {
            throw new EngineError('COMMAND_INVALID', { type: command.type, reason: `link:${linkId}` });
          }
          draft.setLink(command.componentId, definition, link, enabled);
        }
      }
      return;
    }

    case 'pin.connect':
      draft.seat(command.pin, command.target);
      return;

    case 'pin.disconnect':
      draft.unseat(command.pin, command.target);
      return;

    case 'wire.add':
      draft.addWire(command.wire);
      return;

    case 'wire.remove':
      draft.removeWire(command.wireId);
      return;

    case 'wire.update':
      draft.updateWire(command.wireId, command.patch);
      return;

    case 'net.rename':
      draft.push({ type: 'net/update', netId: command.netId, patch: { name: command.name } });
      return;

    case 'settings.update': {
      const current = context.document.settings.grid;
      const grid: { size?: number; snap?: boolean } = {};
      if (typeof command.patch.gridSize === 'number' && command.patch.gridSize !== current.size) {
        grid.size = command.patch.gridSize;
      }
      if (typeof command.patch.gridSnap === 'boolean' && command.patch.gridSnap !== current.snap) {
        grid.snap = command.patch.gridSnap;
      }
      if (grid.size !== undefined || grid.snap !== undefined) {
        draft.push({ type: 'project/update-settings', grid });
      }
      if (command.patch.camera !== undefined) {
        // View state is not project data in the contract; the adapter keeps it per session.
        draft.omitted.push('settings.camera');
      }
      return;
    }

    default: {
      const unknown = command as { type?: unknown };
      throw new EngineError('COMMAND_INVALID', { type: String(unknown.type), reason: 'unknown-type' });
    }
  }
}

/**
 * Translates one engine batch for the document it is going to be applied to.
 * @throws EngineError when the batch refers to something that does not exist.
 */
export function translateBatch(batch: Pick<CommandBatch, 'commands' | 'label'>, context: TranslateContext): Translation {
  const draft = new Draft(context, batch.label);
  for (const command of batch.commands) {
    translateCommand(command, draft, context);
  }
  return draft.finish();
}
