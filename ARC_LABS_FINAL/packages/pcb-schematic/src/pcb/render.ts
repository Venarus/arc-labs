/**
 * Canvas renderer for the PCB editor. Draws from the flattened board (exact
 * nanometre geometry), layer by layer, with viewport culling.
 */
import type { FootprintLibrary } from '../footprints/registry';
import type { BBox } from '../geometry/shapes';
import type { ViewTransform } from '../geometry/transform';
import { COPPER_ORDER, type LayerViewState } from '../layers/layers';
import { UI_FONT, type Canvas2D, type EdaTheme } from '../shared/theme';
import { nmToMm } from '../shared/units';
import type { CopperLayerId, Id, Project } from '../shared/types';
import type { CopperAnalysis, RatsnestLine } from './connectivity';
import type { FlatPad, FlatPcb, FlatTrack } from './flatten';
import { layerStrokes, type Stroke } from './silk';

export interface PcbMarker {
  x: number;
  y: number;
  severity: 'error' | 'warning';
}

export interface PcbRenderOptions {
  view: ViewTransform;
  width: number;
  height: number;
  pixelRatio: number;
  theme: EdaTheme;
  layers: LayerViewState;
  /** Selected objects as "kind:id". */
  selection: ReadonlySet<string>;
  showGrid: boolean;
  gridSize: number;
  showRatsnest: boolean;
  /** Net whose unrouted connections are emphasised (the net the user works on); null treats all alike. */
  ratsnestNetId?: Id | null;
  highlightNetId?: Id | null;
  markers?: readonly PcbMarker[];
  /**
   * How areas are drawn: the fills of copper zones and the openings of the solder mask and of
   * the paste stencil. "tint" (the editors): translucent, so what lies below stays visible, and
   * a zone has the dashed outline the user drew. "solid" (a print in one colour): an area is as
   * dark as a track; the outline of a zone is not copper and is left out.
   */
  areaStyle?: 'tint' | 'solid';
}

export interface PcbRenderStats {
  itemsDrawn: number;
  culled: number;
}

const NM = 1e-6;

function visibleBox(options: PcbRenderOptions): BBox {
  const { view } = options;
  const pixel = 1 / view.scale;
  const x0 = -view.offsetX * pixel;
  const x1 = (options.width - view.offsetX) * pixel;
  return {
    minX: view.flipped ? -x1 : x0,
    maxX: view.flipped ? -x0 : x1,
    minY: -view.offsetY * pixel,
    maxY: (options.height - view.offsetY) * pixel,
  };
}

function bboxVisible(box: BBox, visible: BBox): boolean {
  return box.minX * NM <= visible.maxX && box.maxX * NM >= visible.minX && box.minY * NM <= visible.maxY && box.maxY * NM >= visible.minY;
}

function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function drawPadShape(ctx: Canvas2D, pad: FlatPad, grow = 0): void {
  const width = pad.pad.width + grow * 2;
  const height = pad.pad.height + grow * 2;
  ctx.save();
  ctx.translate(pad.x * NM, pad.y * NM);
  if (pad.rotation !== 0) {
    ctx.rotate((-pad.rotation * Math.PI) / 180);
  }
  ctx.beginPath();
  if (pad.pad.shape === 'circle') {
    ctx.arc(0, 0, Math.min(width, height) / 2, 0, Math.PI * 2);
  } else {
    const radius =
      pad.pad.shape === 'oval'
        ? Math.min(width, height) / 2
        : pad.pad.shape === 'roundrect'
          ? Math.min(width, height) * (pad.pad.cornerRatio ?? 0.25)
          : 0;
    const hw = width / 2;
    const hh = height / 2;
    if (radius <= 0) {
      ctx.rect(-hw, -hh, width, height);
    } else {
      ctx.moveTo(-hw + radius, -hh);
      ctx.lineTo(hw - radius, -hh);
      ctx.arc(hw - radius, -hh + radius, radius, -Math.PI / 2, 0);
      ctx.lineTo(hw, hh - radius);
      ctx.arc(hw - radius, hh - radius, radius, 0, Math.PI / 2);
      ctx.lineTo(-hw + radius, hh);
      ctx.arc(-hw + radius, hh - radius, radius, Math.PI / 2, Math.PI);
      ctx.lineTo(-hw, -hh + radius);
      ctx.arc(-hw + radius, -hh + radius, radius, Math.PI, Math.PI * 1.5);
      ctx.closePath();
    }
  }
  ctx.fill();
  ctx.restore();
}

function drawStrokes(ctx: Canvas2D, strokes: readonly Stroke[], color: string, minWidth: number, visible: BBox): void {
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  let currentWidth = -1;
  let open = false;
  for (const stroke of strokes) {
    if (
      Math.max(stroke.x1, stroke.x2) < visible.minX ||
      Math.min(stroke.x1, stroke.x2) > visible.maxX ||
      Math.max(stroke.y1, stroke.y2) < visible.minY ||
      Math.min(stroke.y1, stroke.y2) > visible.maxY
    ) {
      continue;
    }
    const width = Math.max(stroke.width, minWidth);
    if (width !== currentWidth) {
      if (open) {
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.lineWidth = width;
      currentWidth = width;
      open = true;
    }
    ctx.moveTo(stroke.x1, stroke.y1);
    ctx.lineTo(stroke.x2, stroke.y2);
  }
  if (open) {
    ctx.stroke();
  }
}

export function renderPcb(
  ctx: Canvas2D,
  project: Project,
  flat: FlatPcb,
  analysis: CopperAnalysis | null,
  footprints: FootprintLibrary,
  options: PcbRenderOptions,
): PcbRenderStats {
  const { view, theme, pixelRatio, layers } = options;
  const { pcb } = project;
  const stats: PcbRenderStats = { itemsDrawn: 0, culled: 0 };
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, options.width, options.height);
  const mirror = view.flipped ? -1 : 1;
  ctx.setTransform(pixelRatio * view.scale * mirror, 0, 0, pixelRatio * view.scale, pixelRatio * view.offsetX, pixelRatio * view.offsetY);
  const pixel = 1 / view.scale;
  const visible = visibleBox(options);

  // Board body -------------------------------------------------------------------
  if (pcb.board.outline.length >= 3) {
    ctx.beginPath();
    pcb.board.outline.forEach((point, index) => {
      if (index === 0) {
        ctx.moveTo(point.x, point.y);
      } else {
        ctx.lineTo(point.x, point.y);
      }
    });
    ctx.closePath();
    for (const cutout of pcb.board.cutouts) {
      cutout.points.forEach((point, index) => {
        if (index === 0) {
          ctx.moveTo(point.x, point.y);
        } else {
          ctx.lineTo(point.x, point.y);
        }
      });
      ctx.closePath();
    }
    ctx.fillStyle = theme.boardFill;
    ctx.fill('evenodd');
  }

  // Grid ---------------------------------------------------------------------------
  if (options.showGrid && options.gridSize > 0) {
    let step = options.gridSize;
    while (step * view.scale < 8) {
      step *= 5;
    }
    ctx.strokeStyle = theme.gridMinor;
    ctx.lineWidth = pixel;
    ctx.beginPath();
    for (let x = Math.floor(visible.minX / step) * step; x <= visible.maxX; x += step) {
      ctx.moveTo(x, visible.minY);
      ctx.lineTo(x, visible.maxY);
    }
    for (let y = Math.floor(visible.minY / step) * step; y <= visible.maxY; y += step) {
      ctx.moveTo(visible.minX, y);
      ctx.lineTo(visible.maxX, y);
    }
    ctx.stroke();
  }

  // Copper layers: active layer last so it ends up on top ---------------------------
  const order: CopperLayerId[] = [...COPPER_ORDER].reverse().filter((layer) => flat.copperLayers.includes(layer) && layers.visible[layer]);
  const activeIndex = order.indexOf(layers.active);
  if (activeIndex >= 0) {
    order.push(...order.splice(activeIndex, 1));
  }
  const dim = (netId: Id | null): boolean => options.highlightNetId != null && netId !== options.highlightNetId;
  for (const layer of order) {
    const color = layers.colors[layer];
    // zones
    for (const zone of pcb.zones) {
      if (zone.layer !== layer) {
        continue;
      }
      const selected = options.selection.has(`zone:${zone.id}`);
      const solid = options.areaStyle === 'solid';
      if (zone.fill && zone.fill.polygons.length > 0) {
        ctx.fillStyle = solid ? color : withAlpha(color, dim(zone.netId) ? 0.14 : 0.42);
        for (const polygon of zone.fill.polygons) {
          ctx.beginPath();
          for (const ring of [polygon.outer, ...polygon.holes]) {
            ring.forEach((point, index) => {
              if (index === 0) {
                ctx.moveTo(point.x, point.y);
              } else {
                ctx.lineTo(point.x, point.y);
              }
            });
            ctx.closePath();
          }
          ctx.fill('evenodd');
        }
      }
      if (solid && !selected) {
        continue;
      }
      ctx.strokeStyle = selected ? theme.selection : withAlpha(color, 0.9);
      ctx.lineWidth = Math.max(0.1, pixel * (selected ? 2 : 1));
      ctx.setLineDash([pixel * 6, pixel * 4]);
      ctx.beginPath();
      zone.outline.forEach((point, index) => {
        if (index === 0) {
          ctx.moveTo(point.x, point.y);
        } else {
          ctx.lineTo(point.x, point.y);
        }
      });
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // tracks grouped by width (fewer state changes)
    const byWidth = new Map<string, FlatTrack[]>();
    for (const track of flat.tracks) {
      if (track.layer !== layer) {
        continue;
      }
      if (!bboxVisible(track.bbox, visible)) {
        stats.culled += 1;
        continue;
      }
      const key = `${track.track.width}|${dim(track.netId) ? 1 : 0}`;
      const list = byWidth.get(key);
      if (list) {
        list.push(track);
      } else {
        byWidth.set(key, [track]);
      }
    }
    ctx.lineCap = 'round';
    for (const [key, tracks] of byWidth) {
      const dimmed = key.endsWith('|1');
      ctx.strokeStyle = dimmed ? withAlpha(color, 0.3) : color;
      ctx.lineWidth = Math.max((tracks[0] as FlatTrack).track.width, pixel);
      ctx.beginPath();
      for (const track of tracks) {
        ctx.moveTo(track.track.x1, track.track.y1);
        ctx.lineTo(track.track.x2, track.track.y2);
        stats.itemsDrawn += 1;
      }
      ctx.stroke();
    }
    // surface-mount pads of this layer
    for (const pad of flat.pads) {
      if (!pad.smd || pad.layerMask === 0 || (pad.side === 'top') !== (layer === 'top_copper') || (layer !== 'top_copper' && layer !== 'bottom_copper')) {
        continue;
      }
      if (!bboxVisible(pad.bbox, visible)) {
        stats.culled += 1;
        continue;
      }
      ctx.fillStyle = dim(pad.netId) ? withAlpha(color, 0.35) : color;
      drawPadShape(ctx, pad);
      stats.itemsDrawn += 1;
    }
  }

  // Through-hole pads, vias, holes ---------------------------------------------------
  for (const pad of flat.pads) {
    if (pad.smd || !bboxVisible(pad.bbox, visible)) {
      continue;
    }
    if (pad.shape) {
      ctx.fillStyle = dim(pad.netId) ? withAlpha(theme.padThroughHole, 0.35) : theme.padThroughHole;
      drawPadShape(ctx, pad);
    }
    if (pad.drill) {
      ctx.fillStyle = theme.drill;
      ctx.beginPath();
      if (pad.drill.slot) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = theme.drill;
        ctx.lineWidth = pad.drill.diameter * NM;
        ctx.moveTo(pad.drill.slot.x1 * NM, pad.drill.slot.y1 * NM);
        ctx.lineTo(pad.drill.slot.x2 * NM, pad.drill.slot.y2 * NM);
        ctx.stroke();
      } else {
        ctx.arc(pad.x * NM, pad.y * NM, (pad.drill.diameter * NM) / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    stats.itemsDrawn += 1;
  }
  for (const via of flat.vias) {
    if (!bboxVisible(via.bbox, visible)) {
      continue;
    }
    const selected = options.selection.has(`via:${via.id}`);
    ctx.fillStyle = selected ? theme.selection : dim(via.netId) ? withAlpha(theme.via, 0.35) : theme.via;
    ctx.beginPath();
    ctx.arc(via.via.x, via.via.y, via.via.diameter / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = theme.drill;
    ctx.beginPath();
    ctx.arc(via.via.x, via.via.y, via.via.drill / 2, 0, Math.PI * 2);
    ctx.fill();
    stats.itemsDrawn += 1;
  }
  for (const hole of flat.holes) {
    const selected = options.selection.has(`hole:${hole.id}`);
    if (hole.shape) {
      ctx.fillStyle = theme.padThroughHole;
      ctx.beginPath();
      ctx.arc(hole.hole.x, hole.hole.y, hole.hole.padDiameter / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = theme.drill;
    ctx.beginPath();
    ctx.arc(hole.hole.x, hole.hole.y, hole.hole.diameter / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = selected ? theme.selection : theme.textMuted;
    ctx.lineWidth = Math.max(0.08, pixel);
    ctx.stroke();
  }

  // Mask / paste openings (outlines only, optional layers) ------------------------------
  for (const side of ['top', 'bottom'] as const) {
    const maskLayer = side === 'top' ? 'top_mask' : 'bottom_mask';
    const pasteLayer = side === 'top' ? 'top_paste' : 'bottom_paste';
    if (!layers.visible[maskLayer] && !layers.visible[pasteLayer]) {
      continue;
    }
    for (const pad of flat.pads) {
      if (!pad.shape || !bboxVisible(pad.bbox, visible)) {
        continue;
      }
      const onSide = pad.smd ? pad.side === side : true;
      if (!onSide) {
        continue;
      }
      if (layers.visible[maskLayer]) {
        ctx.fillStyle = options.areaStyle === 'solid' ? layers.colors[maskLayer] : withAlpha(layers.colors[maskLayer], 0.35);
        drawPadShape(ctx, pad, pad.pad.maskMargin ?? 0.05);
      }
      if (layers.visible[pasteLayer] && pad.smd) {
        ctx.fillStyle = options.areaStyle === 'solid' ? layers.colors[pasteLayer] : withAlpha(layers.colors[pasteLayer], 0.6);
        drawPadShape(ctx, pad, -(pad.pad.pasteMargin ?? 0));
      }
    }
  }

  // Silkscreen and courtyards --------------------------------------------------------------
  for (const side of ['bottom', 'top'] as const) {
    const silkLayer = side === 'top' ? 'top_silk' : 'bottom_silk';
    const courtyardLayer = side === 'top' ? 'top_courtyard' : 'bottom_courtyard';
    if (layers.visible[silkLayer]) {
      drawStrokes(ctx, layerStrokes(project, footprints, 'silk', side), layers.colors[silkLayer], pixel, visible);
    }
    if (layers.visible[courtyardLayer]) {
      drawStrokes(ctx, layerStrokes(project, footprints, 'courtyard', side), layers.colors[courtyardLayer], pixel, visible);
    }
  }

  // Board outline ---------------------------------------------------------------------------
  if (layers.visible.outline && pcb.board.outline.length >= 2) {
    ctx.strokeStyle = layers.colors.outline;
    ctx.lineWidth = Math.max(0.12, pixel * 1.5);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pcb.board.outline.forEach((point, index) => {
      if (index === 0) {
        ctx.moveTo(point.x, point.y);
      } else {
        ctx.lineTo(point.x, point.y);
      }
    });
    ctx.closePath();
    ctx.stroke();
    for (const cutout of pcb.board.cutouts) {
      const selected = options.selection.has(`cutout:${cutout.id}`);
      ctx.strokeStyle = selected ? theme.selection : layers.colors.outline;
      ctx.beginPath();
      cutout.points.forEach((point, index) => {
        if (index === 0) {
          ctx.moveTo(point.x, point.y);
        } else {
          ctx.lineTo(point.x, point.y);
        }
      });
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Ratsnest -----------------------------------------------------------------------------------
  if (options.showRatsnest && analysis && analysis.ratsnest.length > 0) {
    // A connection that still has to be routed: a dashed line that stays readable at every zoom
    // level, with a dot at each of the two pads it joins. With an active net chosen, the lines of
    // the other nets step back.
    const active = options.ratsnestNetId ?? null;
    const draw = (lines: readonly RatsnestLine[], alpha: number): void => {
      if (lines.length === 0) {
        return;
      }
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = theme.ratsnest;
      ctx.fillStyle = theme.ratsnest;
      ctx.lineWidth = Math.max(0.09, pixel * 1.6);
      ctx.setLineDash([pixel * 6, pixel * 4]);
      ctx.beginPath();
      for (const line of lines) {
        ctx.moveTo(line.x1, line.y1);
        ctx.lineTo(line.x2, line.y2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const radius = Math.max(0.16, pixel * 2.6);
      for (const line of lines) {
        ctx.beginPath();
        ctx.arc(line.x1, line.y1, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(line.x2, line.y2, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    if (active === null) {
      draw(analysis.ratsnest, 0.95);
    } else {
      draw(
        analysis.ratsnest.filter((line) => line.netId !== active),
        0.35,
      );
      draw(
        analysis.ratsnest.filter((line) => line.netId === active),
        1,
      );
    }
    ctx.globalAlpha = 1;
  }

  // Selection overlays ----------------------------------------------------------------------------
  if (options.selection.size > 0) {
    ctx.lineCap = 'round';
    for (const track of flat.tracks) {
      if (options.selection.has(`track:${track.id}`)) {
        ctx.strokeStyle = theme.selection;
        ctx.lineWidth = Math.max(track.track.width * 0.5, pixel * 2);
        ctx.beginPath();
        ctx.moveTo(track.track.x1, track.track.y1);
        ctx.lineTo(track.track.x2, track.track.y2);
        ctx.stroke();
      }
    }
    for (const instance of pcb.footprints) {
      if (!options.selection.has(`footprint:${instance.id}`)) {
        continue;
      }
      ctx.fillStyle = withAlpha(theme.accent, 0.16);
      ctx.strokeStyle = theme.selection;
      ctx.lineWidth = Math.max(0.08, pixel * 1.5);
      for (const pad of flat.pads) {
        if (pad.footprintInstanceId === instance.id && pad.shape) {
          ctx.fillStyle = withAlpha(theme.selection, 0.55);
          drawPadShape(ctx, pad);
        }
      }
      const definition = flat.footprintDefinitions.get(instance.id);
      if (definition) {
        const box = definition.courtyard;
        ctx.save();
        ctx.translate(instance.x, instance.y);
        ctx.rotate((-instance.rotation * Math.PI) / 180);
        if (instance.side === 'bottom') {
          ctx.scale(-1, 1);
        }
        ctx.setLineDash([pixel * 5, pixel * 3]);
        ctx.strokeRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
    for (const text of pcb.texts) {
      if (options.selection.has(`pcbText:${text.id}`)) {
        ctx.strokeStyle = theme.selection;
        ctx.lineWidth = Math.max(0.06, pixel);
        ctx.strokeRect(text.x - text.text.length * text.size * 0.5, text.y - text.size, text.text.length * text.size, text.size * 2);
      }
    }
  }

  // Pad labels at high zoom ---------------------------------------------------------------------------
  if (view.scale >= 14 && !view.flipped) {
    ctx.fillStyle = theme.background;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const pad of flat.pads) {
      if (pad.padNumber === '' || !bboxVisible(pad.bbox, visible)) {
        continue;
      }
      const size = Math.min(pad.pad.width, pad.pad.height) * 0.42;
      if (size * view.scale < 6) {
        continue;
      }
      ctx.font = `${Math.min(size, 0.9)}px ${UI_FONT}`;
      ctx.fillStyle = pad.drill ? theme.text : theme.background;
      ctx.fillText(pad.padNumber, nmToMm(pad.x), nmToMm(pad.y) + (pad.drill ? (pad.pad.height / 2) * 0.72 : 0));
    }
  }

  // Check markers ----------------------------------------------------------------------------------------
  for (const marker of options.markers ?? []) {
    const color = marker.severity === 'error' ? theme.error : theme.warning;
    const radius = Math.max(0.5, pixel * 8);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.08, pixel * 2);
    ctx.beginPath();
    ctx.arc(marker.x, marker.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  return stats;
}
