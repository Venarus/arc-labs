/**
 * Silkscreen, courtyard and fabrication graphics as plain stroked segments in
 * board millimetres. The 2D editor, the Gerber exporter and the 3D viewer all
 * draw these same segments, so the legend that is exported is the legend shown.
 */
import type { FootprintLibrary } from '../footprints/registry';
import type { FootprintDefinition, FootprintGraphic, FootprintGraphicLayer } from '../footprints/types';
import { FONT_STROKE_RATIO, placeStrokeText, strokeText } from '../geometry/strokeFont';
import { footprintToBoard } from '../geometry/transform';
import { normalizeDegrees, quantizeMm } from '../shared/units';
import type { BoardSide, PcbFootprintInstance, PcbLayerId, Project } from '../shared/types';

export interface Stroke {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
}

const ARC_STEP_DEG = 12;

function graphicStrokes(graphic: FootprintGraphic, instance: PcbFootprintInstance, out: Stroke[]): void {
  const place = (x: number, y: number): { x: number; y: number } => footprintToBoard(x, y, instance);
  const push = (ax: number, ay: number, bx: number, by: number): void => {
    const a = place(ax, ay);
    const b = place(bx, by);
    out.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, width: graphic.width });
  };
  switch (graphic.type) {
    case 'line':
      push(graphic.x1, graphic.y1, graphic.x2, graphic.y2);
      break;
    case 'polygon': {
      const count = graphic.points.length >> 1;
      for (let index = 0; index < count; index += 1) {
        const next = (index + 1) % count;
        push(
          graphic.points[index * 2] as number,
          graphic.points[index * 2 + 1] as number,
          graphic.points[next * 2] as number,
          graphic.points[next * 2 + 1] as number,
        );
      }
      break;
    }
    case 'circle':
    case 'arc': {
      const start = graphic.type === 'arc' ? graphic.startDeg : 0;
      const end = graphic.type === 'arc' ? graphic.endDeg : 360;
      const steps = Math.max(2, Math.ceil(Math.abs(end - start) / ARC_STEP_DEG));
      let previousX = graphic.cx + graphic.r * Math.cos((start * Math.PI) / 180);
      let previousY = graphic.cy + graphic.r * Math.sin((start * Math.PI) / 180);
      for (let step = 1; step <= steps; step += 1) {
        const angle = ((start + ((end - start) * step) / steps) * Math.PI) / 180;
        const x = graphic.cx + graphic.r * Math.cos(angle);
        const y = graphic.cy + graphic.r * Math.sin(angle);
        push(previousX, previousY, x, y);
        previousX = x;
        previousY = y;
      }
      break;
    }
    default:
      break;
  }
}

function textStrokes(
  text: string,
  x: number,
  y: number,
  size: number,
  rotation: number,
  mirror: boolean,
  out: Stroke[],
): void {
  if (text === '' || !(size > 0)) {
    return;
  }
  const layout = strokeText(text, size, 'center', mirror);
  const width = quantizeMm(Math.max(0.1, size * FONT_STROKE_RATIO));
  for (const polyline of placeStrokeText(layout, x, y, rotation)) {
    for (let index = 0; index + 3 < polyline.length; index += 2) {
      out.push({
        x1: quantizeMm(polyline[index] as number),
        y1: quantizeMm(polyline[index + 1] as number),
        x2: quantizeMm(polyline[index + 2] as number),
        y2: quantizeMm(polyline[index + 3] as number),
        width,
      });
    }
  }
}

/** Where the reference designator of a footprint is drawn (board millimetres). */
export function referenceTextPlacement(
  instance: PcbFootprintInstance,
  definition: FootprintDefinition,
): { x: number; y: number; rotation: number; size: number; visible: boolean } {
  const style = instance.refText;
  const size = style?.size ?? 1.0;
  const localX = style?.x ?? (definition.courtyard.minX + definition.courtyard.maxX) / 2;
  const localY = style?.y ?? definition.courtyard.minY - size * 0.8;
  const position = footprintToBoard(localX, localY, instance);
  // Keep text readable: never upside down.
  let rotation = normalizeDegrees(instance.rotation + (style?.rotation ?? 0));
  if (rotation > 90 && rotation <= 270) {
    rotation = normalizeDegrees(rotation + 180);
  }
  return { x: position.x, y: position.y, rotation, size, visible: style?.visible ?? true };
}

interface StrokeCacheEntry {
  components: Project['components'];
  footprints: FootprintLibrary;
  byKey: Map<string, Stroke[]>;
}

const strokeCache = new WeakMap<Project['pcb'], StrokeCacheEntry>();

/**
 * All strokes on a graphic layer of one board side: footprint graphics,
 * reference designators (silk only), free texts and lines.
 */
export function layerStrokes(project: Project, footprints: FootprintLibrary, layer: FootprintGraphicLayer, side: BoardSide): Stroke[] {
  const { pcb } = project;
  let entry = strokeCache.get(pcb);
  if (!entry || entry.components !== project.components || entry.footprints !== footprints) {
    entry = { components: project.components, footprints, byKey: new Map() };
    strokeCache.set(pcb, entry);
  }
  const key = `${layer}:${side}`;
  const cached = entry.byKey.get(key);
  if (cached) {
    return cached;
  }
  const out: Stroke[] = [];
  const references = new Map<string, string>();
  for (const component of project.components) {
    references.set(component.id, component.reference);
  }
  for (const instance of pcb.footprints) {
    if (instance.side !== side) {
      continue;
    }
    const definition = footprints.get(instance.footprintId);
    if (!definition) {
      continue;
    }
    for (const graphic of definition.graphics) {
      if (graphic.layer === layer) {
        graphicStrokes(graphic, instance, out);
      }
    }
    if (layer === 'courtyard') {
      const box = definition.courtyard;
      graphicStrokes(
        { type: 'polygon', layer: 'courtyard', points: [box.minX, box.minY, box.maxX, box.minY, box.maxX, box.maxY, box.minX, box.maxY], width: 0.05 },
        instance,
        out,
      );
    }
    if (layer === 'silk') {
      const reference = instance.componentId ? references.get(instance.componentId) : undefined;
      const placement = referenceTextPlacement(instance, definition);
      if (reference && placement.visible) {
        textStrokes(reference, placement.x, placement.y, placement.size, placement.rotation, side === 'bottom', out);
      }
    }
  }
  if (layer === 'silk') {
    const silkLayer: PcbLayerId = side === 'top' ? 'top_silk' : 'bottom_silk';
    for (const text of pcb.texts) {
      if (text.layer === silkLayer) {
        textStrokes(text.text, text.x, text.y, text.size, text.rotation, side === 'bottom', out);
      }
    }
    for (const line of pcb.graphics) {
      if (line.layer === silkLayer) {
        out.push({ x1: line.x1, y1: line.y1, x2: line.x2, y2: line.y2, width: line.width });
      }
    }
  }
  entry.byKey.set(key, out);
  return out;
}

/** Strokes of free texts and lines on any non-silk layer (mechanical, outline annotations...). */
export function freeLayerStrokes(project: Project, layer: PcbLayerId): Stroke[] {
  const out: Stroke[] = [];
  for (const text of project.pcb.texts) {
    if (text.layer === layer) {
      textStrokes(text.text, text.x, text.y, text.size, text.rotation, layer.startsWith('bottom'), out);
    }
  }
  for (const line of project.pcb.graphics) {
    if (line.layer === layer) {
      out.push({ x1: line.x1, y1: line.y1, x2: line.x2, y2: line.y2, width: line.width });
    }
  }
  return out;
}
