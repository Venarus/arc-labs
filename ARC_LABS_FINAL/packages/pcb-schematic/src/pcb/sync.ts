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
import { LIMITS } from '../shared/limits';
import { mmToNm, quantizeMm } from '../shared/units';
import type { ComponentDefinition, Id, PcbFootprintInstance, Project } from '../shared/types';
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
      /** Pin-compatible footprints the user could assign (for example a pin header for off-board wiring), the recommended one first. */
      suggestions: string[];
      /**
       * The footprint that suits the part best, when there is one: its own package, or - for a part
       * that stays off the board (a battery, a motor) - the connector its wires end in.
       */
      recommended: string | null;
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

const padded = (count: number): string => String(count).padStart(2, '0');
const isConnector = (footprintId: string): boolean => footprintId.startsWith('screw_terminal_') || footprintId.startsWith('pinheader_');

/**
 * Which of the pin-compatible footprints a part without an assigned one is best given.
 *
 * A part with a package of its own gets that package. A part that is not soldered to a board at
 * all - a battery, a motor, a switch on a front panel - is wired to it: screw terminals for
 * supplies and loads, a pin header for everything else.
 */
function recommendFootprint(definition: ComponentDefinition | undefined, suggestions: readonly string[]): string | null {
  if (!definition) {
    return null;
  }
  if (definition.defaultFootprintId && suggestions.includes(definition.defaultFootprintId)) {
    return definition.defaultFootprintId;
  }
  const pins = new Set(definition.pins.map((pin) => pin.number)).size;
  const terminal = `screw_terminal_1x${padded(pins)}_p5.08`;
  const header = `pinheader_1x${padded(pins)}`;
  const wired = definition.category === 'source' || definition.category === 'motor';
  return (wired ? [terminal, header] : [header, terminal]).find((id) => suggestions.includes(id)) ?? null;
}

/** The suggestions in the order a list offers them: the recommended one, the other connectors, then the rest. */
function orderSuggestions(suggestions: readonly string[], recommended: string | null): string[] {
  const rank = (id: string): number => (id === recommended ? 0 : isConnector(id) ? 1 : 2);
  return suggestions.map((id, index) => ({ id, index })).sort((a, b) => rank(a.id) - rank(b.id) || a.index - b.index).map((entry) => entry.id);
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
      const compatible = definition ? context.footprints.pinCompatible(definition).map((footprint) => footprint.id) : [];
      const offBoard = !definition || definition.role === 'virtual' || (definition.footprintIds ?? []).length === 0;
      // A part without a package of its own is wired to the board. Pads that merely carry the same
      // numbers - the land pattern of a resistor for a battery - are no way to mount it, so only
      // connectors are offered; the properties panel still lists every pin-compatible footprint.
      const connectors = compatible.filter(isConnector);
      const offered = offBoard && connectors.length > 0 ? connectors : compatible;
      const recommended = offBoard ? recommendFootprint(definition, offered) : recommendFootprint(definition, compatible.filter((id) => (definition?.footprintIds ?? []).includes(id)));
      changes.push({
        id: `decide:${component.id}`,
        type: 'decision_required',
        destructive: false,
        componentId: component.id,
        reference: component.reference,
        reason: offBoard ? 'no_physical_package' : 'no_footprint',
        suggestions: orderSuggestions(offered, recommended),
        recommended,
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
        recommended: definition ? (context.footprints.forDefinition(definition)[0]?.id ?? null) : null,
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

/** Footprints an update adds are parked in rows of this width, or of the width of the board when that is larger. */
const PARKING_ROW_MM = 300;
const PARKING_GAP_MM = 2.54;
/** Distance of the first parking row below the board, for footprints that are not taller than that. */
const PARKING_OFFSET_MM = 12;
/** Parked footprints stay this far inside the coordinate range the validators accept. */
const PARKING_LIMIT_MM = LIMITS.maxCoordinateMm - 50;

/**
 * Where the footprints an update adds are put down: side by side below the board outline,
 * starting at `parkAt`. A row ends at the width of the board (at least PARKING_ROW_MM); the next
 * one starts below the tallest footprint of the row above. One endless row would carry a large
 * transfer out of the coordinate range of the document, which the validators then refuse.
 */
function parkingPlaces(project: Project, context: PcbContext, changes: readonly SyncChange[], parkAt?: { x: number; y: number }): Map<string, { x: number; y: number }> {
  const bounds = boardBounds(project.pcb);
  const rowStart = bounds ? bounds.minX + 5 : 5;
  const rowEnd = rowStart + Math.max(PARKING_ROW_MM, bounds ? bounds.maxX - bounds.minX : 0);
  interface Parked {
    id: string;
    x: number;
    above: number;
    below: number;
  }
  const rows: Parked[][] = [[]];
  let cursorX = parkAt?.x ?? rowStart;
  for (const change of changes) {
    if (change.type !== 'add_footprint') {
      continue;
    }
    const courtyard = context.footprints.get(change.footprintId)?.courtyard;
    const width = courtyard ? courtyard.maxX - courtyard.minX : 5;
    let row = rows[rows.length - 1] as Parked[];
    if (row.length > 0 && cursorX + width > rowEnd) {
      row = [];
      rows.push(row);
      cursorX = rowStart;
    }
    const x = quantizeMm(Math.round((cursorX + width / 2) / 1.27) * 1.27);
    row.push({ id: change.id, x, above: courtyard ? Math.max(0, -courtyard.minY) : 2.5, below: courtyard ? Math.max(0, courtyard.maxY) : 2.5 });
    cursorX = x + width / 2 + PARKING_GAP_MM;
  }
  const places = new Map<string, { x: number; y: number }>();
  let centreY = parkAt?.y ?? (bounds ? bounds.maxY + PARKING_OFFSET_MM : PARKING_OFFSET_MM);
  let reachBelow = 0;
  rows.forEach((row, index) => {
    if (index > 0) {
      centreY += reachBelow + PARKING_GAP_MM + Math.max(0, ...row.map((entry) => entry.above));
    } else if (bounds) {
      // A tall footprint - the socket of a controller board - is parked further down, so that it
      // waits below the board and not on it.
      centreY = Math.max(centreY, bounds.maxY + PARKING_GAP_MM + Math.max(0, ...row.map((entry) => entry.above)));
    }
    reachBelow = Math.max(0, ...row.map((entry) => entry.below));
    const y = quantizeMm(Math.round(Math.min(centreY, PARKING_LIMIT_MM) / 1.27) * 1.27);
    for (const entry of row) {
      places.set(entry.id, { x: Math.min(entry.x, PARKING_LIMIT_MM), y });
    }
  });
  return places;
}

/**
 * Builds the command for the accepted part of a plan. Never deletes anything
 * that was not accepted. The command is empty when nothing was accepted.
 */
export function applySyncPlan(project: Project, context: PcbContext, plan: SyncPlan, options: ApplySyncOptions = {}): BatchCommand {
  const accepted = (change: SyncChange): boolean =>
    options.acceptedChangeIds ? options.acceptedChangeIds.has(change.id) : !change.destructive;
  const commands: EditCommand[] = [];
  const parking = parkingPlaces(project, context, plan.changes.filter((change) => change.type === 'add_footprint' && accepted(change)), options.parkAt);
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
        const place = parking.get(change.id) ?? { x: 0, y: 0 };
        commands.push({
          type: 'pcb.item.add',
          kind: 'footprint',
          item: {
            id: context.idGenerator('fp'),
            componentId: change.componentId,
            footprintId: change.footprintId,
            x: place.x,
            y: place.y,
            rotation: 0,
            side: 'top',
          },
        });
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
