/**
 * Mapping between the shared module selection and the selection of one editor.
 * Selecting a symbol also selects its component, so the PCB (and the 3D
 * workspace of the host) can highlight the same part, and vice versa.
 */
import { PCB_ITEM_KINDS, SCHEMATIC_ITEM_KINDS } from '../shared/commands';
import type { Id, Project, Selection, SelectionItem } from '../shared/types';

const SCHEMATIC_KINDS = new Set<string>(SCHEMATIC_ITEM_KINDS);
const PCB_KINDS = new Set<string>(PCB_ITEM_KINDS);

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

/** Items of the shared selection that the schematic editor of `sheetId` should show as selected. */
export function schematicItemsOf(project: Project, sheetId: Id, selection: Selection): SelectionItem[] {
  const own = selection.items.filter((item) => SCHEMATIC_KINDS.has(item.kind));
  if (own.length > 0 || selection.componentIds.length === 0) {
    return own;
  }
  const sheet = project.schematic.sheets.find((entry) => entry.id === sheetId);
  const wanted = new Set(selection.componentIds);
  return (sheet?.symbols ?? []).filter((symbol) => wanted.has(symbol.componentId)).map((symbol) => ({ kind: 'symbol', id: symbol.id }));
}

/** Items of the shared selection that the PCB editor should show as selected. */
export function pcbItemsOf(project: Project, selection: Selection): SelectionItem[] {
  const own = selection.items.filter((item) => PCB_KINDS.has(item.kind));
  if (own.length > 0 || selection.componentIds.length === 0) {
    return own;
  }
  const wanted = new Set(selection.componentIds);
  return project.pcb.footprints
    .filter((footprint) => footprint.componentId !== null && wanted.has(footprint.componentId))
    .map((footprint) => ({ kind: 'footprint', id: footprint.id }));
}

export function selectionFromSchematic(project: Project, sheetId: Id, items: readonly SelectionItem[]): Selection {
  const sheet = project.schematic.sheets.find((entry) => entry.id === sheetId);
  const symbolIds = new Set(items.filter((item) => item.kind === 'symbol').map((item) => item.id));
  const componentIds = unique((sheet?.symbols ?? []).filter((symbol) => symbolIds.has(symbol.id)).map((symbol) => symbol.componentId));
  return { componentIds, netIds: [], items: [...items] };
}

export function selectionFromPcb(project: Project, items: readonly SelectionItem[]): Selection {
  const byKind = (kind: string): Set<Id> => new Set(items.filter((item) => item.kind === kind).map((item) => item.id));
  const footprints = byKind('footprint');
  const tracks = byKind('track');
  const vias = byKind('via');
  const zones = byKind('zone');
  const componentIds = unique(
    project.pcb.footprints.filter((footprint) => footprints.has(footprint.id) && footprint.componentId).map((footprint) => footprint.componentId as Id),
  );
  const netIds = unique([
    ...project.pcb.tracks.filter((track) => tracks.has(track.id)).map((track) => track.netId),
    ...project.pcb.vias.filter((via) => vias.has(via.id)).map((via) => via.netId),
    ...project.pcb.zones.filter((zone) => zones.has(zone.id) && zone.netId).map((zone) => zone.netId as Id),
  ]);
  return { componentIds, netIds, items: [...items] };
}
