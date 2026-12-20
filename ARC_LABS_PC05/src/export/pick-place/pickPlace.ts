/**
 * Pick-and-place (component placement) export.
 * Positions are the footprint origins (centre of the footprint) in the same
 * fabrication coordinate system as the Gerber and drill files.
 */
import type { FootprintLibrary } from '../../footprints/registry';
import { pcbToFabNm, type FabTransform } from '../../geometry/transform';
import { translate } from '../../locales';
import { compareReferences } from '../../netlist/netlist';
import { formatNmAsMm, mmToNm, normalizeDegrees } from '../../shared/units';
import type { BoardSide, Project } from '../../shared/types';
import { csvDocument } from '../bom/bom';

export interface PlacementLine {
  reference: string;
  value: string;
  packageName: string;
  /** Fabrication coordinates, nanometres. */
  x: number;
  y: number;
  rotation: number;
  side: BoardSide;
  mounting: string;
}

export interface PickPlaceOptions {
  transform: FabTransform;
  /** Only surface-mount parts (typical for assembly houses). Default false. */
  smdOnly?: boolean;
  /**
   * top_view: rotation counter-clockwise as seen from the top for both sides (default).
   * bottom_mirrored: bottom-side parts are reported as seen from the bottom (360 - angle).
   */
  bottomRotation?: 'top_view' | 'bottom_mirrored';
}

export function buildPlacement(project: Project, footprints: FootprintLibrary, options: PickPlaceOptions): PlacementLine[] {
  const lines: PlacementLine[] = [];
  const components = new Map(project.components.map((component) => [component.id, component]));
  for (const instance of project.pcb.footprints) {
    const component = instance.componentId ? components.get(instance.componentId) : undefined;
    const footprint = footprints.get(instance.footprintId);
    if (!component || !footprint) {
      continue;
    }
    if (options.smdOnly && footprint.mounting === 'through_hole') {
      continue;
    }
    const at = pcbToFabNm(mmToNm(instance.x), mmToNm(instance.y), options.transform);
    const rotation =
      instance.side === 'bottom' && options.bottomRotation === 'bottom_mirrored'
        ? normalizeDegrees(360 - instance.rotation)
        : normalizeDegrees(instance.rotation);
    lines.push({
      reference: component.reference,
      value: component.value,
      packageName: footprint.packageName,
      x: at.x,
      y: at.y,
      rotation,
      side: instance.side,
      mounting: footprint.mounting,
    });
  }
  lines.sort((a, b) => compareReferences(a.reference, b.reference));
  return lines;
}

export function placementToCsv(lines: readonly PlacementLine[], locale = 'tr'): string {
  const header = ['pnp.reference', 'pnp.value', 'pnp.package', 'pnp.x', 'pnp.y', 'pnp.rotation', 'pnp.side', 'pnp.mounting'].map((key) =>
    translate(key, {}, locale),
  );
  const rows: Array<Array<string | number>> = [header];
  for (const line of lines) {
    rows.push([
      line.reference,
      line.value,
      line.packageName,
      formatNmAsMm(line.x, 4),
      formatNmAsMm(line.y, 4),
      Number(line.rotation.toFixed(3)).toString(),
      translate(line.side === 'top' ? 'side.top' : 'side.bottom', {}, locale),
      translate(`mounting.${line.mounting}`, {}, locale),
    ]);
  }
  return csvDocument(rows);
}
