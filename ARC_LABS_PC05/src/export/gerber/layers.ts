/**
 * Builds the Gerber image of each board layer from the flattened PCB.
 * Geometry comes straight from the same nanometre primitives DRC checks, so pad
 * sizes, positions and layer assignments are preserved exactly.
 */
import type { FootprintLibrary } from '../../footprints/registry';
import { pcbToFabNm, type FabTransform } from '../../geometry/transform';
import { COPPER_ORDER, copperLayerBit } from '../../layers/layers';
import { netById } from '../../connectivity/netDerivation';
import type { FlatPad, FlatPcb } from '../../pcb/flatten';
import { layerStrokes } from '../../pcb/silk';
import { mmToNm } from '../../shared/units';
import type { BoardSide, CopperLayerId, Project } from '../../shared/types';
import { GerberWriter, type GerberFileAttributes } from './gerberWriter';

export interface GerberLayerOptions {
  transform: FabTransform;
  attributes: Omit<GerberFileAttributes, 'fileFunction' | 'polarity'>;
  /** Cover vias with solder mask (no mask opening). */
  tentVias: boolean;
  /** Write net / pin / component object attributes on copper layers. */
  netAttributes: boolean;
}

export interface GerberLayerResult {
  content: string;
  flashes: number;
  draws: number;
  regions: number;
}

function result(writer: GerberWriter): GerberLayerResult {
  return { content: writer.toString(), flashes: writer.flashes, draws: writer.draws, regions: writer.regions };
}

function flashPad(
  writer: GerberWriter,
  pad: FlatPad,
  transform: FabTransform,
  growMm: number,
  apertureFunction: string | null,
): void {
  const width = mmToNm(pad.pad.width + 2 * growMm);
  const height = mmToNm(pad.pad.height + 2 * growMm);
  if (width <= 0 || height <= 0) {
    return;
  }
  const smaller = Math.min(width, height);
  const corner =
    pad.pad.shape === 'roundrect'
      ? Math.max(0, Math.round(Math.min(mmToNm(pad.pad.width), mmToNm(pad.pad.height)) * (pad.pad.cornerRatio ?? 0.25) + mmToNm(growMm)))
      : 0;
  const code = writer.padAperture(pad.pad.shape, width, height, pad.rotation, Math.min(corner, smaller / 2), apertureFunction);
  const at = pcbToFabNm(pad.x, pad.y, transform);
  writer.flash(code, at.x, at.y);
}

function ringToFab(ring: ReadonlyArray<{ x: number; y: number }>, transform: FabTransform): number[] {
  const out: number[] = [];
  for (const point of ring) {
    const at = pcbToFabNm(mmToNm(point.x), mmToNm(point.y), transform);
    out.push(at.x, at.y);
  }
  return out;
}

export function copperLayerFunction(layer: CopperLayerId, stackupLayers: readonly CopperLayerId[]): string {
  const ordered = COPPER_ORDER.filter((entry) => stackupLayers.includes(entry));
  const position = ordered.indexOf(layer) + 1;
  const side = layer === 'top_copper' ? 'Top' : layer === 'bottom_copper' ? 'Bot' : 'Inr';
  return `Copper,L${position},${side}`;
}

export function buildCopperLayer(project: Project, flat: FlatPcb, layer: CopperLayerId, options: GerberLayerOptions): GerberLayerResult {
  const writer = new GerberWriter({
    ...options.attributes,
    fileFunction: copperLayerFunction(layer, project.pcb.stackup.copperLayers),
    polarity: 'Positive',
  });
  const bit = copperLayerBit(layer);
  const netName = (netId: string | null): string | null => (netId ? (netById(project.nets, netId)?.name ?? netId) : null);
  const attributes = (value: { net?: string | null; refdes?: string; pin?: string } | null): void => {
    if (options.netAttributes) {
      writer.setObjectAttributes(value);
    }
  };

  // 1. Copper pours first: dark outer contours, then clear holes. Everything
  //    else is drawn afterwards so the clear polarity cannot erase it.
  for (const zone of project.pcb.zones) {
    if (zone.layer !== layer || !zone.fill) {
      continue;
    }
    attributes({ net: netName(zone.netId) });
    for (const polygon of zone.fill.polygons) {
      writer.region(ringToFab(polygon.outer, options.transform), false);
    }
    for (const polygon of zone.fill.polygons) {
      for (const hole of polygon.holes) {
        writer.region(ringToFab(hole, options.transform), true);
      }
    }
  }
  // 2. Tracks.
  for (const track of flat.tracks) {
    if (track.layer !== layer) {
      continue;
    }
    attributes({ net: netName(track.netId) });
    const code = writer.circleAperture(mmToNm(track.track.width), 'Conductor');
    const a = pcbToFabNm(mmToNm(track.track.x1), mmToNm(track.track.y1), options.transform);
    const b = pcbToFabNm(mmToNm(track.track.x2), mmToNm(track.track.y2), options.transform);
    writer.draw(code, a.x, a.y, b.x, b.y);
  }
  // 3. Pads.
  for (const pad of flat.pads) {
    if ((pad.layerMask & bit) === 0 || !pad.shape) {
      continue;
    }
    const pin = pad.padNumber;
    attributes(pad.reference ? { net: netName(pad.netId), refdes: pad.reference, pin } : { net: netName(pad.netId) });
    flashPad(writer, pad, options.transform, 0, pad.smd ? 'SMDPad,CuDef' : 'ComponentPad');
  }
  // 4. Vias and plated mounting-hole lands.
  for (const via of flat.vias) {
    attributes({ net: netName(via.netId) });
    const code = writer.circleAperture(mmToNm(via.via.diameter), 'ViaPad');
    const at = pcbToFabNm(via.drill.x, via.drill.y, options.transform);
    writer.flash(code, at.x, at.y);
  }
  for (const hole of flat.holes) {
    if (!hole.shape) {
      continue;
    }
    attributes({ net: null });
    const code = writer.circleAperture(mmToNm(hole.hole.padDiameter), 'WasherPad');
    const at = pcbToFabNm(hole.drill.x, hole.drill.y, options.transform);
    writer.flash(code, at.x, at.y);
  }
  attributes(null);
  return result(writer);
}

/** Solder mask: the image is the set of OPENINGS (negative polarity file). */
export function buildMaskLayer(flat: FlatPcb, side: BoardSide, options: GerberLayerOptions): GerberLayerResult {
  const writer = new GerberWriter({
    ...options.attributes,
    fileFunction: `Soldermask,${side === 'top' ? 'Top' : 'Bot'}`,
    polarity: 'Negative',
  });
  for (const pad of flat.pads) {
    const margin = pad.pad.maskMargin ?? 0.05;
    if (pad.shape && (pad.smd ? pad.side === side : true)) {
      flashPad(writer, pad, options.transform, margin, null);
    } else if (!pad.shape && pad.drill) {
      const code = writer.circleAperture(pad.drill.diameter + mmToNm(margin * 2));
      const at = pcbToFabNm(pad.drill.x, pad.drill.y, options.transform);
      writer.flash(code, at.x, at.y);
    }
  }
  if (!options.tentVias) {
    for (const via of flat.vias) {
      const code = writer.circleAperture(mmToNm(via.via.diameter + 0.1));
      const at = pcbToFabNm(via.drill.x, via.drill.y, options.transform);
      writer.flash(code, at.x, at.y);
    }
  }
  for (const hole of flat.holes) {
    const diameter = Math.max(hole.hole.diameter, hole.hole.plated ? hole.hole.padDiameter : 0) + 0.1;
    const code = writer.circleAperture(mmToNm(diameter));
    const at = pcbToFabNm(hole.drill.x, hole.drill.y, options.transform);
    writer.flash(code, at.x, at.y);
  }
  return result(writer);
}

export function buildPasteLayer(flat: FlatPcb, side: BoardSide, options: GerberLayerOptions): GerberLayerResult {
  const writer = new GerberWriter({
    ...options.attributes,
    fileFunction: `Paste,${side === 'top' ? 'Top' : 'Bot'}`,
    polarity: 'Positive',
  });
  for (const pad of flat.pads) {
    if (pad.smd && pad.side === side && pad.shape) {
      flashPad(writer, pad, options.transform, -(pad.pad.pasteMargin ?? 0), null);
    }
  }
  return result(writer);
}

export function buildSilkLayer(
  project: Project,
  footprints: FootprintLibrary,
  side: BoardSide,
  options: GerberLayerOptions,
): GerberLayerResult {
  const writer = new GerberWriter({
    ...options.attributes,
    fileFunction: `Legend,${side === 'top' ? 'Top' : 'Bot'}`,
    polarity: 'Positive',
  });
  for (const stroke of layerStrokes(project, footprints, 'silk', side)) {
    const code = writer.circleAperture(mmToNm(stroke.width));
    const a = pcbToFabNm(mmToNm(stroke.x1), mmToNm(stroke.y1), options.transform);
    const b = pcbToFabNm(mmToNm(stroke.x2), mmToNm(stroke.y2), options.transform);
    writer.draw(code, a.x, a.y, b.x, b.y);
  }
  return result(writer);
}

/** Board profile: the outline and every cutout as closed contours. */
export function buildOutlineLayer(project: Project, options: GerberLayerOptions): GerberLayerResult {
  const writer = new GerberWriter({ ...options.attributes, fileFunction: 'Profile,NP', polarity: 'Positive' });
  const code = writer.circleAperture(mmToNm(0.1), 'Profile');
  if (project.pcb.board.outline.length >= 3) {
    writer.polyline(code, ringToFab(project.pcb.board.outline, options.transform), true);
  }
  for (const cutout of project.pcb.board.cutouts) {
    if (cutout.points.length >= 3) {
      writer.polyline(code, ringToFab(cutout.points, options.transform), true);
    }
  }
  return result(writer);
}
