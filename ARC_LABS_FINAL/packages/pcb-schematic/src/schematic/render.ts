/**
 * Canvas renderer for schematic sheets.
 *
 * Rendering architecture (see PERFORMANCE_REPORT.md for the measurements that
 * led to it): immediate-mode Canvas 2D in document millimetres, viewport
 * culling per object, and level of detail for text. The editor keeps this
 * "document" layer separate from a cheap overlay layer for tool previews, so
 * pointer movement never forces a full redraw.
 */
import { sideVector, symbolToSheet, type ViewTransform } from '../geometry/transform';
import { pinKey } from '../shared/ids';
import { UI_FONT, type Canvas2D, type EdaTheme } from '../shared/theme';
import type {
  ComponentInstance,
  Id,
  Project,
  SchematicNetLabel,
  SchematicPowerPort,
  SchematicSheet,
  SchematicSymbolInstance,
  Vec2,
} from '../shared/types';
import { pinInnerEnd, placedBounds, placedPins, type SymbolLibrary } from '../symbols/registry';
import type { SymbolDefinition, SymbolGraphic, SymbolUnit } from '../symbols/types';
import { indexSheet, wirePolyline } from './model';

export interface SchematicMarker {
  x: number;
  y: number;
  severity: 'error' | 'warning';
}

export interface SchematicRenderOptions {
  view: ViewTransform;
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  pixelRatio: number;
  theme: EdaTheme;
  /** Selected objects as "kind:id". */
  selection: ReadonlySet<string>;
  showGrid: boolean;
  gridSize: number;
  markers?: readonly SchematicMarker[];
}

export interface SchematicRenderStats {
  symbolsDrawn: number;
  wiresDrawn: number;
  culled: number;
}

interface Visible {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function intersects(visible: Visible, minX: number, minY: number, maxX: number, maxY: number): boolean {
  return minX <= visible.maxX && maxX >= visible.minX && minY <= visible.maxY && maxY >= visible.minY;
}

const componentIndexCache = new WeakMap<readonly ComponentInstance[], Map<Id, ComponentInstance>>();

export function componentIndex(components: readonly ComponentInstance[]): Map<Id, ComponentInstance> {
  const cached = componentIndexCache.get(components);
  if (cached) {
    return cached;
  }
  const index = new Map<Id, ComponentInstance>();
  for (const component of components) {
    index.set(component.id, component);
  }
  componentIndexCache.set(components, index);
  return index;
}

function drawGraphic(ctx: Canvas2D, graphic: SymbolGraphic, theme: EdaTheme, stroke: string): void {
  const fillFor = (fill: string | undefined): string | null =>
    fill === 'body' ? theme.symbolFill : fill === 'solid' ? stroke : null;
  switch (graphic.type) {
    case 'line':
      ctx.beginPath();
      ctx.moveTo(graphic.x1, graphic.y1);
      ctx.lineTo(graphic.x2, graphic.y2);
      ctx.stroke();
      break;
    case 'polyline': {
      ctx.beginPath();
      for (let index = 0; index + 1 < graphic.points.length; index += 2) {
        const x = graphic.points[index] as number;
        const y = graphic.points[index + 1] as number;
        if (index === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      if (graphic.closed) {
        ctx.closePath();
        const fill = fillFor(graphic.fill);
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
      }
      ctx.stroke();
      break;
    }
    case 'rect': {
      const fill = fillFor(graphic.fill);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fillRect(graphic.x, graphic.y, graphic.width, graphic.height);
      }
      ctx.strokeRect(graphic.x, graphic.y, graphic.width, graphic.height);
      break;
    }
    case 'circle': {
      ctx.beginPath();
      ctx.arc(graphic.cx, graphic.cy, graphic.r, 0, Math.PI * 2);
      const fill = fillFor(graphic.fill);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.stroke();
      break;
    }
    case 'arc':
      ctx.beginPath();
      ctx.arc(
        graphic.cx,
        graphic.cy,
        graphic.r,
        (graphic.startDeg * Math.PI) / 180,
        (graphic.endDeg * Math.PI) / 180,
        graphic.endDeg < graphic.startDeg,
      );
      ctx.stroke();
      break;
    default:
      break;
  }
}

/** Size a text is set in before it is scaled to millimetres. */
const FONT_PIXELS = 40;

export function drawText(
  ctx: Canvas2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  align: CanvasTextAlign,
  vertical = false,
  baseline: CanvasTextBaseline = 'middle',
): void {
  ctx.fillStyle = color;
  // Sizes are millimetres of the sheet. A font of 1.8 px would get its letter widths rounded before the view
  // is scaled ("5 m m"), so the text is set in a large font and scaled down.
  ctx.font = `${FONT_PIXELS}px ${UI_FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.save();
  ctx.translate(x, y);
  if (vertical) {
    ctx.rotate(-Math.PI / 2);
  }
  ctx.scale(size / FONT_PIXELS, size / FONT_PIXELS);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawSymbol(
  ctx: Canvas2D,
  instance: SchematicSymbolInstance,
  definition: SymbolDefinition,
  unit: SymbolUnit,
  component: ComponentInstance | undefined,
  theme: EdaTheme,
  selected: boolean,
  lineWidth: number,
  detail: boolean,
  noConnects: ReadonlySet<string>,
): void {
  const stroke = selected ? theme.selection : theme.symbolStroke;
  ctx.save();
  ctx.translate(instance.x, instance.y);
  if (instance.rotation !== 0) {
    ctx.rotate((-instance.rotation * Math.PI) / 180);
  }
  if (instance.mirror) {
    ctx.scale(-1, 1);
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Pin lines first so the body covers their inner ends.
  ctx.strokeStyle = selected ? theme.selection : theme.pin;
  for (const pin of unit.pins) {
    const direction = sideVector(pin.side);
    const shorten = pin.decoration === 'invert' ? 1.6 : 0;
    ctx.beginPath();
    ctx.moveTo(pin.x, pin.y);
    ctx.lineTo(pin.x - direction.x * (pin.length - shorten), pin.y - direction.y * (pin.length - shorten));
    ctx.stroke();
    if (pin.decoration === 'invert') {
      ctx.beginPath();
      ctx.arc(pin.x - direction.x * (pin.length - 0.8), pin.y - direction.y * (pin.length - 0.8), 0.8, 0, Math.PI * 2);
      ctx.stroke();
    } else if (pin.decoration === 'clock') {
      const ix = pin.x - direction.x * pin.length;
      const iy = pin.y - direction.y * pin.length;
      ctx.beginPath();
      ctx.moveTo(ix - direction.y * 1, iy + direction.x * 1);
      ctx.lineTo(ix - direction.x * 1.4, iy - direction.y * 1.4);
      ctx.lineTo(ix + direction.y * 1, iy - direction.x * 1);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = stroke;
  for (const graphic of unit.graphics) {
    if (graphic.type !== 'text') {
      drawGraphic(ctx, graphic, theme, stroke);
    }
  }
  ctx.restore();

  // Text is drawn in sheet space so it is never mirrored or upside down.
  for (const graphic of unit.graphics) {
    if (graphic.type === 'text') {
      const position = symbolToSheet(graphic.x, graphic.y, instance);
      drawText(ctx, graphic.text, position.x, position.y, graphic.size, theme.textMuted, 'center');
    }
  }
  const pins = placedPins(instance, definition);
  for (const placed of pins) {
    const key = pinKey(placed.componentId, placed.pinId);
    if (noConnects.has(key)) {
      ctx.strokeStyle = theme.noConnect;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(placed.x - 0.8, placed.y - 0.8);
      ctx.lineTo(placed.x + 0.8, placed.y + 0.8);
      ctx.moveTo(placed.x + 0.8, placed.y - 0.8);
      ctx.lineTo(placed.x - 0.8, placed.y + 0.8);
      ctx.stroke();
    }
    if (!detail) {
      continue;
    }
    const direction = sideVector(placed.side);
    const inner = pinInnerEnd(placed);
    const vertical = placed.side === 'up' || placed.side === 'down';
    if (!placed.pin.hideName && placed.pin.name !== '') {
      const gap = 0.7;
      const tx = inner.x - direction.x * gap;
      const ty = inner.y - direction.y * gap;
      // Names sit inside the body, running away from the pin.
      const align: CanvasTextAlign = placed.side === 'left' || placed.side === 'down' ? 'left' : 'right';
      drawText(ctx, placed.pin.name, tx, ty, 1.4, theme.pinText, align, vertical);
    }
    if (!placed.pin.hideNumber && (!placed.pin.hideName || unit.pins.length > 3)) {
      const mid = Math.min(placed.pin.length * 0.5, 1.6);
      const nx = inner.x + direction.x * mid + (vertical ? -0.5 : 0);
      const ny = inner.y + direction.y * mid + (vertical ? 0 : -0.5);
      drawText(ctx, placed.pin.number, nx, ny, 1.1, theme.pinText, 'center', vertical, 'bottom');
    }
  }
  // Reference and value: above and below the body, or beside it when pins leave upwards or
  // downwards (a battery, a transistor) and a text above the body would lie on their wires.
  const bounds = placedBounds(instance, unit, true);
  const centreX = (bounds.minX + bounds.maxX) / 2;
  const reference = `${component?.reference ?? '?'}${unit.name && definition.units.length > 1 ? unit.name : ''}`;
  const value = component && component.value !== '' && instance.unit === 0 ? component.value : '';
  const referenceColor = selected ? theme.selection : theme.reference;
  if (pins.some((placed) => placed.side === 'up' || placed.side === 'down')) {
    const centreY = (bounds.minY + bounds.maxY) / 2;
    // The side without pins takes the texts; with pins on both sides they stand at the right.
    const leftSide = pins.some((placed) => placed.side === 'right') && !pins.some((placed) => placed.side === 'left');
    const x = leftSide ? bounds.minX - 1.2 : bounds.maxX + 1.2;
    const align: CanvasTextAlign = leftSide ? 'right' : 'left';
    drawText(ctx, reference, x, value === '' ? centreY + 0.9 : centreY - 0.4, 1.8, referenceColor, align, false, 'bottom');
    if (value !== '') {
      drawText(ctx, value, x, centreY + 0.4, 1.6, theme.value, align, false, 'top');
    }
    return;
  }
  drawText(ctx, reference, centreX, bounds.minY - 1, 1.8, referenceColor, 'center', false, 'bottom');
  if (value !== '') {
    drawText(ctx, value, centreX, bounds.maxY + 1, 1.6, theme.value, 'center', false, 'top');
  }
}

function drawPowerPort(ctx: Canvas2D, port: SchematicPowerPort, theme: EdaTheme, selected: boolean, lineWidth: number): void {
  const color = selected ? theme.selection : theme.power;
  ctx.save();
  ctx.translate(port.x, port.y);
  if (port.rotation !== 0) {
    ctx.rotate((-port.rotation * Math.PI) / 180);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (port.style === 'ground') {
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 1.8);
    ctx.moveTo(-2.2, 1.8);
    ctx.lineTo(2.2, 1.8);
    ctx.moveTo(-1.4, 2.7);
    ctx.lineTo(1.4, 2.7);
    ctx.moveTo(-0.6, 3.6);
    ctx.lineTo(0.6, 3.6);
  } else {
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -2.2);
    ctx.moveTo(-1.8, -2.2);
    ctx.lineTo(1.8, -2.2);
  }
  ctx.stroke();
  ctx.restore();
  // Name: below ground symbols, above supply symbols (in sheet space).
  const offset = port.style === 'ground' ? 5.2 : -3.4;
  const rotated = port.rotation === 90 || port.rotation === 270;
  const sign = port.rotation === 180 || port.rotation === 90 ? -1 : 1;
  const tx = rotated ? port.x + offset * sign : port.x;
  const ty = rotated ? port.y : port.y + offset * sign;
  drawText(ctx, port.netName, tx, ty, 1.6, color, 'center');
}

function drawLabel(ctx: Canvas2D, label: SchematicNetLabel, theme: EdaTheme, selected: boolean, lineWidth: number): void {
  const color = selected ? theme.selection : theme.label;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(label.x, label.y, 0.45, 0, Math.PI * 2);
  ctx.stroke();
  const text = label.scope === 'global' ? `◈ ${label.name}` : label.name;
  drawText(ctx, text, label.x + 1, label.y - 0.6, 1.7, color, 'left', false, 'bottom');
}

/** Draws one sheet. Returns counters that the benchmarks record. */
export function renderSheet(
  ctx: Canvas2D,
  project: Project,
  sheet: SchematicSheet,
  library: SymbolLibrary,
  options: SchematicRenderOptions,
): SchematicRenderStats {
  const { view, theme, pixelRatio } = options;
  const stats: SchematicRenderStats = { symbolsDrawn: 0, wiresDrawn: 0, culled: 0 };
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, options.width, options.height);
  ctx.setTransform(
    pixelRatio * view.scale,
    0,
    0,
    pixelRatio * view.scale,
    pixelRatio * view.offsetX,
    pixelRatio * view.offsetY,
  );
  const pixel = 1 / view.scale;
  const visible: Visible = {
    minX: -view.offsetX * pixel,
    minY: -view.offsetY * pixel,
    maxX: (options.width - view.offsetX) * pixel,
    maxY: (options.height - view.offsetY) * pixel,
  };
  const thin = Math.max(0.12, pixel);
  const normal = Math.max(0.22, pixel * 1.2);

  // Sheet and grid ----------------------------------------------------------
  ctx.fillStyle = theme.surface;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  if (options.showGrid && options.gridSize > 0) {
    const minor = options.gridSize;
    const major = minor * 4;
    const x0 = Math.max(0, Math.floor(visible.minX / minor) * minor);
    const x1 = Math.min(sheet.width, visible.maxX);
    const y0 = Math.max(0, Math.floor(visible.minY / minor) * minor);
    const y1 = Math.min(sheet.height, visible.maxY);
    ctx.lineWidth = pixel;
    if (minor * view.scale >= 7) {
      ctx.strokeStyle = theme.gridMinor;
      ctx.beginPath();
      for (let x = x0; x <= x1; x += minor) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
      }
      for (let y = y0; y <= y1; y += minor) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.stroke();
    }
    if (major * view.scale >= 7) {
      ctx.strokeStyle = theme.gridMajor;
      ctx.beginPath();
      for (let x = Math.max(0, Math.floor(visible.minX / major) * major); x <= x1; x += major) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
      }
      for (let y = Math.max(0, Math.floor(visible.minY / major) * major); y <= y1; y += major) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.stroke();
    }
  }
  ctx.strokeStyle = theme.sheetBorder;
  ctx.lineWidth = thin;
  ctx.strokeRect(0, 0, sheet.width, sheet.height);

  const index = indexSheet(sheet, library);
  const components = componentIndex(project.components);
  const noConnects = new Set(sheet.noConnects.map((marker) => pinKey(marker.componentId, marker.pinId)));
  const detail = view.scale >= 2.4;

  // Wires -------------------------------------------------------------------
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const danglingEnds: Vec2[] = [];
  for (const wire of sheet.wires) {
    const polyline = wirePolyline(index, wire);
    if (!polyline) {
      continue;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of polyline) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    if (!intersects(visible, minX - 1, minY - 1, maxX + 1, maxY + 1)) {
      stats.culled += 1;
      continue;
    }
    const selected = options.selection.has(`wire:${wire.id}`);
    ctx.strokeStyle = selected ? theme.selection : theme.wire;
    ctx.lineWidth = selected ? normal * 1.6 : normal;
    ctx.beginPath();
    polyline.forEach((point, pointIndex) => {
      if (pointIndex === 0) {
        ctx.moveTo(point.x, point.y);
      } else {
        ctx.lineTo(point.x, point.y);
      }
    });
    ctx.stroke();
    stats.wiresDrawn += 1;
    if (wire.start.kind === 'free') {
      danglingEnds.push(polyline[0] as Vec2);
    }
    if (wire.end.kind === 'free') {
      danglingEnds.push(polyline[polyline.length - 1] as Vec2);
    }
  }
  ctx.strokeStyle = theme.warning;
  ctx.lineWidth = thin;
  for (const point of danglingEnds) {
    ctx.strokeRect(point.x - 0.5, point.y - 0.5, 1, 1);
  }

  // Symbols -----------------------------------------------------------------
  for (const symbol of sheet.symbols) {
    const definition = library.getSymbol(symbol.symbolId);
    const unit = definition?.units[symbol.unit];
    if (!definition || !unit) {
      // Unknown symbol: draw a placeholder so the problem is visible.
      ctx.strokeStyle = theme.error;
      ctx.lineWidth = normal;
      ctx.setLineDash([1, 1]);
      ctx.strokeRect(symbol.x - 5, symbol.y - 5, 10, 10);
      ctx.setLineDash([]);
      drawText(ctx, '?', symbol.x, symbol.y, 4, theme.error, 'center');
      continue;
    }
    const bounds = placedBounds(symbol, unit, false);
    if (!intersects(visible, bounds.minX - 6, bounds.minY - 6, bounds.maxX + 6, bounds.maxY + 6)) {
      stats.culled += 1;
      continue;
    }
    const selected = options.selection.has(`symbol:${symbol.id}`);
    drawSymbol(ctx, symbol, definition, unit, components.get(symbol.componentId), theme, selected, normal, detail, noConnects);
    if (selected) {
      const body = placedBounds(symbol, unit, true);
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = thin;
      ctx.setLineDash([pixel * 4, pixel * 3]);
      ctx.strokeRect(body.minX - 1, body.minY - 1, body.maxX - body.minX + 2, body.maxY - body.minY + 2);
      ctx.setLineDash([]);
    }
    stats.symbolsDrawn += 1;
  }

  // Junctions, ports, labels, texts -----------------------------------------
  for (const junction of sheet.junctions) {
    const selected = options.selection.has(`junction:${junction.id}`);
    ctx.fillStyle = selected ? theme.selection : theme.junction;
    ctx.beginPath();
    ctx.arc(junction.x, junction.y, selected ? 0.85 : 0.65, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const port of sheet.powerPorts) {
    drawPowerPort(ctx, port, theme, options.selection.has(`port:${port.id}`), normal);
  }
  for (const label of sheet.labels) {
    drawLabel(ctx, label, theme, options.selection.has(`label:${label.id}`), thin);
  }
  for (const text of sheet.texts) {
    const selected = options.selection.has(`text:${text.id}`);
    const lines = text.text.split('\n');
    lines.forEach((line, lineIndex) => {
      drawText(
        ctx,
        line,
        text.x,
        text.y + lineIndex * text.size * 1.3,
        text.size,
        selected ? theme.selection : theme.text,
        'left',
        false,
        'alphabetic',
      );
    });
  }

  // Check markers -----------------------------------------------------------
  for (const marker of options.markers ?? []) {
    const color = marker.severity === 'error' ? theme.error : theme.warning;
    const radius = Math.max(1.6, pixel * 7);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.3, pixel * 2);
    ctx.beginPath();
    ctx.arc(marker.x, marker.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    // An error is filled so that it is found at a glance; a warning is a ring that leaves the symbol readable.
    if (marker.severity === 'error') {
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  return stats;
}
