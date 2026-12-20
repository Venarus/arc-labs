import { Vector3 } from 'three';
import type { EngineCommand } from '../integration/commands';
import type { Vec3 } from '../shared/contract';
import { pinKey } from '../shared/ids';
import { decomposeTransform, roundLength, transformsEqual } from '../shared/math';
import type { PlacementMember, PlacementResult, ProposedContact } from './placementResolver';
import type { InteractionContext } from './types';

/**
 * Helpers shared by all operations that move a rigid group of components
 * (drag, rotate, nudge, numeric transform).
 */

export interface MemberGroup {
  members: PlacementMember[];
  memberIds: Set<string>;
  rootIds: string[];
  primaryId: string;
}

export type GroupProblem = { code: 'COMPONENT_LOCKED' | 'DEFINITION_NOT_FOUND' | 'COMPONENT_NOT_FOUND'; componentId: string };

/**
 * Collects the components that move together with `rootIds`
 * (see `ProjectIndex.collectRigidGroup`) and captures their starting poses.
 */
export function buildMemberGroup(
  ctx: InteractionContext,
  rootIds: readonly string[],
  primaryId: string,
): MemberGroup | GroupProblem {
  const index = ctx.getIndex();
  const roots = rootIds.filter((id) => index.components.has(id));
  if (roots.length === 0) {
    return { code: 'COMPONENT_NOT_FOUND', componentId: primaryId };
  }
  const memberIds = index.collectRigidGroup(roots);
  const rootSet = new Set(roots);
  const members: PlacementMember[] = [];
  for (const id of memberIds) {
    const component = index.components.get(id);
    const pose = ctx.poses.get(id);
    if (!component || !pose) {
      continue;
    }
    if (component.locked) {
      return { code: 'COMPONENT_LOCKED', componentId: id };
    }
    if (!pose.definition) {
      return { code: 'DEFINITION_NOT_FOUND', componentId: id };
    }
    members.push({ id, definition: pose.definition, startMatrix: pose.base.clone(), isRoot: rootSet.has(id) });
  }
  return {
    members,
    memberIds,
    rootIds: roots,
    primaryId: rootSet.has(primaryId) ? primaryId : (roots[0] as string),
  };
}

export function isGroupProblem(value: MemberGroup | GroupProblem): value is GroupProblem {
  return 'code' in value;
}

const TRANSFORM_EPSILON = 5e-4;
const scratchPoint = new Vector3();

/**
 * Translates a resolved placement into explicit commands:
 * pin.disconnect for seats that are given up, component.transform for every member that
 * moved, pin.connect for new seats and wire.update for wires that travel with the group.
 */
export function buildPlacementCommands(
  ctx: InteractionContext,
  group: MemberGroup,
  result: PlacementResult,
): EngineCommand[] {
  const index = ctx.getIndex();
  const project = ctx.getProject();
  const commands: EngineCommand[] = [];
  const proposed = new Map<string, ProposedContact>();
  for (const contact of result.contacts) {
    proposed.set(pinKey(contact.pin.componentId, contact.pin.pinId), contact);
  }

  for (const member of group.members) {
    if (!member.isRoot) {
      continue;
    }
    for (const contact of index.components.get(member.id)?.contacts ?? []) {
      if (group.memberIds.has(contact.target.componentId)) {
        continue;
      }
      const key = pinKey(member.id, contact.pinId);
      const next = proposed.get(key);
      if (next && next.target.componentId === contact.target.componentId && next.target.pinId === contact.target.pinId) {
        proposed.delete(key);
        continue;
      }
      commands.push({
        type: 'pin.disconnect',
        pin: { componentId: member.id, pinId: contact.pinId },
        target: contact.target,
      });
    }
  }

  for (const member of group.members) {
    const component = index.components.get(member.id);
    const matrix = result.matrices.get(member.id);
    if (!component || !matrix) {
      continue;
    }
    const transform = decomposeTransform(matrix);
    if (!transformsEqual(component.transform, transform, TRANSFORM_EPSILON)) {
      commands.push({ type: 'component.transform', componentId: member.id, transform });
    }
  }

  for (const contact of proposed.values()) {
    commands.push({ type: 'pin.connect', pin: contact.pin, target: contact.target });
  }

  // Routing points of wires that lie completely inside the group move with it.
  if (commands.some((command) => command.type === 'component.transform')) {
    for (const wire of project.wires) {
      if (wire.route.points.length === 0) {
        continue;
      }
      const startId = wire.start.pin?.componentId;
      const endId = wire.end.pin?.componentId;
      if (!startId || !endId || !group.memberIds.has(startId) || !group.memberIds.has(endId)) {
        continue;
      }
      const points: Vec3[] = wire.route.points.map((point) => {
        scratchPoint.set(point.x, point.y, point.z).applyMatrix4(result.delta);
        return { x: roundLength(scratchPoint.x), y: roundLength(scratchPoint.y), z: roundLength(scratchPoint.z) };
      });
      commands.push({ type: 'wire.update', wireId: wire.id, patch: { route: { ...wire.route, points } } });
    }
  }
  return commands;
}
