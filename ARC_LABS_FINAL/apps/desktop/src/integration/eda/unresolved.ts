/**
 * What the schematic declares and the 3D workspace does not show yet.
 *
 * A connection drawn in the schematic becomes a wire of kind `logical` in the core: the nets
 * know it, but no jumper wire exists for it on the bench. Nothing invents such a wire — the
 * connection is listed as unresolved until the user makes it physically (a jumper wire, a
 * shared breadboard strip). The same holds for a component that was added in the schematic and
 * still waits to be placed.
 *
 * Pure functions on the core document; used by the 3D workspace (notice), by the adapter of the
 * editors (which connections may be removed from the schematic side) and by the tests.
 */
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import type { ComponentDefinition, PinReference, Project, Wire } from '@notreda/shared';
import { EDA_MODULE_ID } from './ids';

type Resolver = (definitionId: string) => ComponentDefinition | undefined;

const key = (pin: PinReference): string => `${pin.componentId}\u0000${pin.pinId}`;

class Groups {
  private readonly parent = new Map<string, string>();

  find(item: string): string {
    let root = item;
    for (;;) {
      const parent = this.parent.get(root);
      if (parent === undefined || parent === root) break;
      root = parent;
    }
    let current = item;
    while (current !== root) {
      const parent = this.parent.get(current) ?? root;
      this.parent.set(current, root);
      current = parent;
    }
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent.set(rootB, rootA);
  }
}

/**
 * Groups of pins that are joined physically: by jumper wires, by contacts (a lead in a
 * breadboard hole) and by the permanent connections inside components. Logical wires are left out.
 */
export function physicalGroups(project: Project, resolve: Resolver): (pin: PinReference) => string {
  const groups = new Groups();
  for (const wire of project.wires) {
    if (wire.kind !== 'logical') groups.union(key(wire.from), key(wire.to));
  }
  for (const component of project.components) {
    for (const group of resolve(component.definitionId)?.internalConnections ?? []) {
      const first = group[0];
      if (first === undefined) continue;
      for (const pinId of group) groups.union(`${component.id}\u0000${first}`, `${component.id}\u0000${pinId}`);
    }
  }
  return (pin) => groups.find(key(pin));
}

/** Logical wires whose two ends are not joined physically: connections that still have to be made on the bench. */
export function unresolvedConnections(project: Project, resolve: Resolver): Wire[] {
  const logical = project.wires.filter((wire) => wire.kind === 'logical');
  if (logical.length === 0) return [];
  const groupOf = physicalGroups(project, resolve);
  return logical.filter((wire) => groupOf(wire.from) !== groupOf(wire.to));
}

function isUnplaced(component: Project['components'][number]): boolean {
  const data = component.extensions?.[EDA_MODULE_ID];
  return typeof data === 'object' && data !== null && (data as { placement?: unknown }).placement === 'unresolved';
}

/** Components that were added in the schematic and have not been placed in the 3D workspace. */
export function unplacedComponents(project: Project): Project['components'] {
  return project.components.filter(isUnplaced);
}

function movedComponents(command: ProjectCommand, into: Set<string>): void {
  if (command.type === 'component/set-transform') into.add(command.componentId);
  else if (command.type === 'batch') for (const inner of command.commands) movedComponents(inner, into);
}

/**
 * A component that waits to be placed counts as placed as soon as somebody gives it a position
 * in the 3D workspace. Returns the command to dispatch: the given one, or — when it moves such a
 * component — a batch that clears the mark in the same undo step. Everything else the editors
 * keep for the component (footprint, pad map, PCB policy) stays as it is.
 */
export function withPlacementResolved(project: Project | null, command: ProjectCommand): ProjectCommand {
  if (!project) return command;
  const moved = new Set<string>();
  movedComponents(command, moved);
  if (moved.size === 0) return command;
  const clearing: ProjectCommand[] = [];
  for (const component of project.components) {
    if (!moved.has(component.id) || !isUnplaced(component)) continue;
    const { placement: _placement, ...rest } = component.extensions?.[EDA_MODULE_ID] as { placement?: unknown } & Record<string, unknown>;
    clearing.push({ type: 'component/set-extension', componentId: component.id, key: EDA_MODULE_ID, value: Object.keys(rest).length > 0 ? rest : undefined });
  }
  if (clearing.length === 0) return command;
  const label = command.type === 'batch' ? command.label : command.type;
  const commands = command.type === 'batch' ? [...command.commands, ...clearing] : [command, ...clearing];
  return { type: 'batch', label, commands };
}
