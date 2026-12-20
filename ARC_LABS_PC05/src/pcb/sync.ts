/**
 * Controlled schematic -> PCB update.
 *
 * `computeSyncPlan` compares the shared project state (components, footprint
 * assignments, nets) with the PCB document and lists the differences as
 * individual changes. Nothing is applied automatically: changes that would
 * remove footprints or copper are flagged `destructive` and are only applied
 * when the caller accepts them explicitly (after user review).
 */
import { connectivityFingerprint } from '../connectivity/netDerivation';
import { shapeContainsPoint } from '../geometry/shapes';
import { batch, type BatchCommand, type EditCommand } from '../shared/commands';
import { mmToNm, quantizeMm } from '../shared/units';
import type { Id, PcbFootprintInstance, Project } from '../shared/types';
import { flattenPcb } from './flatten';
import { boardBounds } from './model';
import type { PcbContext } from './operations';

export type SyncChange =
  | { id: string; type: 'add_footprint'; destructive: false; componentId: Id; reference: string; footprintId: string }
  | {
      id: string;
      type: 'remove_footprint';
      destructive: true;
      footprintInstanceId: Id;
      reference: string;
      reason: 'component_removed' | 'excluded_by_user' | 'footprint_unassigned';
      /** Tracks that end on a pad of this footprint and would be left dangling. */
      attachedTracks: number;
    }
  | {
      id: string;
      type: 'replace_footprint';
      destructive: true;
      footprintInstanceId: Id;
      componentId: Id;
      reference: string;
      from: string;
      to: string;
      attachedTracks: number;
    }
  | { id: string; type: 'remove_copper'; destructive: true; netId: Id; trackIds: Id[]; viaIds: Id[] }
  | { id: string; type: 'detach_zone'; destructive: true; zoneId: Id; netId: Id }
  | {
      id: string;
      type: 'decision_required';
      destructive: false;
      componentId: Id;
      reference: string;
      reason: 'no_footprint' | 'no_physical_package' | 'unknown_footprint';
      /** Pin-compatible footprints the user could assign (for example a pin header for off-board wiring). */
      suggestions: string[];
    };

export interface SyncPlan {
  changes: SyncChange[];
  /** Components that are deliberately not on the board. */
  excluded: Array<{ componentId: Id; reference: string; reason: 'prototyping' | 'excluded_by_user' }>;
  hasDestructive: boolean;
  /** True when the PCB already reflects the project (decisions may still be pending). */
  upToDate: boolean;
  pendingDecisions: number;
  fingerprint: string;
}

export function computeSyncPlan(project: Project, context: PcbContext): SyncPlan {
  const changes: SyncChange[] = [];
  const excluded: SyncPlan['excluded'] = [];
  const { pcb } = project;
  const flat = flattenPcb(project, context.footprints, context.symbols);
  const footprintOfComponent = new Map<Id, PcbFootprintInstance>();
  for (const instance of pcb.footprints) {
    if (instance.componentId) {
      footprintOfComponent.set(instance.componentId, instance);
    }
  }
  const attachedTracks = (instanceId: Id): number => {
    const pads = flat.pads.filter((pad) => pad.footprintInstanceId === instanceId && pad.shape);
    let count = 0;
    for (const track of pcb.tracks) {
      const touches = pads.some(
        (pad) =>
          pad.shape !== null &&
          (shapeContainsPoint(pad.shape, mmToNm(track.x1), mmToNm(track.y1)) || shapeContainsPoint(pad.shape, mmToNm(track.x2), mmToNm(track.y2))),
      );
      if (touches) {
        count += 1;
      }
    }
    return count;
  };

  const componentIds = new Set<Id>();
  for (const component of project.components) {
    componentIds.add(component.id);
    const definition = context.symbols.getComponentDefinition(component.definitionId);
    const existing = footprintOfComponent.get(component.id);
    if (definition?.role === 'prototyping') {
      // Breadboards and jumper wires never become footprints.
      excluded.push({ componentId: component.id, reference: component.reference, reason: 'prototyping' });
      if (existing) {
        changes.push({
          id: `remove:${existing.id}`,
          type: 'remove_footprint',
          destructive: true,
          footprintInstanceId: existing.id,
          reference: component.reference,
          reason: 'excluded_by_user',
          attachedTracks: attachedTracks(existing.id),
        });
      }
      continue;
    }
    if (component.pcbPolicy === 'exclude') {
      excluded.push({ componentId: component.id, reference: component.reference, reason: 'excluded_by_user' });
      if (existing) {
        changes.push({
          id: `remove:${existing.id}`,
          type: 'remove_footprint',
          destructive: true,
          footprintInstanceId: existing.id,
          reference: component.reference,
          reason: 'excluded_by_user',
          attachedTracks: attachedTracks(existing.id),
        });
      }
      continue;
    }
    if (!component.footprintId) {
      const suggestions = definition ? context.footprints.pinCompatible(definition).map((footprint) => footprint.id) : [];
      changes.push({
        id: `decide:${component.id}`,
        type: 'decision_required',
        destructive: false,
        componentId: component.id,
        reference: component.reference,
        reason: !definition || definition.role === 'virtual' || (definition.footprintIds ?? []).length === 0 ? 'no_physical_package' : 'no_footprint',
        suggestions,
      });
      if (existing) {
        changes.push({
          id: `remove:${existing.id}`,
          type: 'remove_footprint',
          destructive: true,
          footprintInstanceId: existing.id,
          reference: component.reference,
          reason: 'footprint_unassigned',
          attachedTracks: attachedTracks(existing.id),
        });
      }
      continue;
    }
    if (!context.footprints.has(component.footprintId)) {
      changes.push({
        id: `decide:${component.id}`,
        type: 'decision_required',
        destructive: false,
        componentId: component.id,
        reference: component.reference,
        reason: 'unknown_footprint',
        suggestions: definition ? context.footprints.forDefinition(definition).map((footprint) => footprint.id) : [],
      });
      continue;
    }
    if (!existing) {
      changes.push({
        id: `add:${component.id}`,
        type: 'add_footprint',
        destructive: false,
        componentId: component.id,
        reference: component.reference,
        footprintId: component.footprintId,
      });
    } else if (existing.footprintId !== component.footprintId) {
      changes.push({
        id: `replace:${existing.id}`,
        type: 'replace_footprint',
        destructive: true,
        footprintInstanceId: existing.id,
        componentId: component.id,
        reference: component.reference,
        from: existing.footprintId,
        to: component.footprintId,
        attachedTracks: attachedTracks(existing.id),
      });
    }
  }
  for (const instance of pcb.footprints) {
    if (instance.componentId && !componentIds.has(instance.componentId)) {
      changes.push({
        id: `remove:${instance.id}`,
        type: 'remove_footprint',
        destructive: true,
        footprintInstanceId: instance.id,
        // The component is gone, so its designator is unknown: describe the footprint by type and position.
        reference: `${instance.footprintId} (${instance.x}, ${instance.y})`,
        reason: 'component_removed',
        attachedTracks: attachedTracks(instance.id),
      });
    }
  }
  // Copper that belongs to nets which no longer exist.
  const netIds = new Set(project.nets.map((net) => net.id));
  const orphanTracks = new Map<Id, Id[]>();
  const orphanVias = new Map<Id, Id[]>();
  for (const track of pcb.tracks) {
    if (!netIds.has(track.netId)) {
      orphanTracks.set(track.netId, [...(orphanTracks.get(track.netId) ?? []), track.id]);
    }
  }
  for (const via of pcb.vias) {
    if (!netIds.has(via.netId)) {
      orphanVias.set(via.netId, [...(orphanVias.get(via.netId) ?? []), via.id]);
    }
  }
  for (const netId of new Set([...orphanTracks.keys(), ...orphanVias.keys()])) {
    changes.push({
      id: `copper:${netId}`,
      type: 'remove_copper',
      destructive: true,
      netId,
      trackIds: orphanTracks.get(netId) ?? [],
      viaIds: orphanVias.get(netId) ?? [],
    });
  }
  for (const zone of pcb.zones) {
    if (zone.netId !== null && !netIds.has(zone.netId)) {
      changes.push({ id: `zone:${zone.id}`, type: 'detach_zone', destructive: true, zoneId: zone.id, netId: zone.netId });
    }
  }
  const pendingDecisions = changes.filter((change) => change.type === 'decision_required').length;
  return {
    changes,
    excluded,
    hasDestructive: changes.some((change) => change.destructive),
    upToDate: changes.length === pendingDecisions,
    pendingDecisions,
    fingerprint: connectivityFingerprint(project),
  };
}

export interface ApplySyncOptions {
  /**
   * Which changes to apply. Default: only non-destructive ones. Destructive
   * changes must be listed explicitly by id after the user reviewed them.
   */
  acceptedChangeIds?: ReadonlySet<string>;
  /** Where new footprints are parked (default: a row below the board outline). */
  parkAt?: { x: number; y: number };
}

/**
 * Builds the command for the accepted part of a plan. Never deletes anything
 * that was not accepted. The command is empty when nothing was accepted.
 */
export function applySyncPlan(project: Project, context: PcbContext, plan: SyncPlan, options: ApplySyncOptions = {}): BatchCommand {
  const accepted = (change: SyncChange): boolean =>
    options.acceptedChangeIds ? options.acceptedChangeIds.has(change.id) : !change.destructive;
  const commands: EditCommand[] = [];
  const bounds = boardBounds(project.pcb);
  let cursorX = options.parkAt?.x ?? (bounds ? bounds.minX + 5 : 5);
  const rowY = options.parkAt?.y ?? (bounds ? bounds.maxY + 12 : 12);
  let skipped = 0;
  for (const change of plan.changes) {
    if (!accepted(change)) {
      // A pending decision is not something the plan could have applied.
      if (change.type !== 'decision_required') {
        skipped += 1;
      }
      continue;
    }
    switch (change.type) {
      case 'add_footprint': {
        const definition = context.footprints.get(change.footprintId);
        const width = definition ? definition.courtyard.maxX - definition.courtyard.minX : 5;
        const x = quantizeMm(Math.round((cursorX + width / 2) / 1.27) * 1.27);
        commands.push({
          type: 'pcb.item.add',
          kind: 'footprint',
          item: {
            id: context.idGenerator('fp'),
            componentId: change.componentId,
            footprintId: change.footprintId,
            x,
            y: quantizeMm(Math.round(rowY / 1.27) * 1.27),
            rotation: 0,
            side: 'top',
          },
        });
        cursorX = x + width / 2 + 2.54;
        break;
      }
      case 'remove_footprint':
        commands.push({ type: 'pcb.item.remove', kind: 'footprint', id: change.footprintInstanceId });
        break;
      case 'replace_footprint':
        commands.push({
          type: 'pcb.item.update',
          kind: 'footprint',
          id: change.footprintInstanceId,
          changes: { footprintId: change.to },
        });
        break;
      case 'remove_copper':
        for (const id of change.trackIds) {
          commands.push({ type: 'pcb.item.remove', kind: 'track', id });
        }
        for (const id of change.viaIds) {
          commands.push({ type: 'pcb.item.remove', kind: 'via', id });
        }
        break;
      case 'detach_zone':
        commands.push({ type: 'pcb.item.update', kind: 'zone', id: change.zoneId, changes: { netId: null }, unset: ['fill'] });
        break;
      default:
        break;
    }
  }
  // The board only counts as synchronised when no change was left out. After a
  // partial update `pcbNeedsSync` keeps returning true, so the changes that are
  // still waiting for review cannot be forgotten.
  if (skipped === 0) {
    const sync = { connectivityHash: plan.fingerprint } as { connectivityHash: string; projectRevision?: number };
    if (project.revision !== undefined) {
      sync.projectRevision = project.revision;
    }
    commands.push({ type: 'pcb.sync.set', sync });
  }
  return batch('PCB’yi şemadan güncelle', commands);
}

/**
 * True when components or nets changed since the PCB was last synchronised
 * completely (a cheap check; `computeSyncPlan` lists the actual differences).
 */
export function pcbNeedsSync(project: Project): boolean {
  return project.pcb.sync?.connectivityHash !== connectivityFingerprint(project);
}
