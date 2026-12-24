/**
 * What a running simulation shows on the schematic: logic levels at the pins, the colour of a wire by its
 * voltage, the direction and size of the currents, lit lamps, and the readings of probes. The values come
 * from the host; nothing electrical is computed here except how a current divides over the drawn wires,
 * for which the host hands in its own function.
 *
 * Drawn on the overlay layer: a new state of the simulation never redraws the document.
 */
import { pinKey } from '../shared/ids';
import type { Canvas2D, EdaTheme } from '../shared/theme';
import type { Id, PinReference, Project, SchematicSheet, SchematicWireEnd, Vec2 } from '../shared/types';
import { placedBounds, placedPins, type SymbolLibrary } from '../symbols/registry';
import { indexSheet, wirePolyline } from './model';
import { drawText } from './render';

export type ProbeKind = 'voltage' | 'current';

/** A reading the user placed on the drawing. It belongs to a pin, so it follows the part when that is moved. */
export interface SchematicProbe {
  id: Id;
  kind: ProbeKind;
  pin: PinReference;
}

export interface FlowEdge {
  id: string;
  from: string;
  to: string;
}

export interface SchematicLive {
  /** False while the simulation is paused or has ended: the last state stands still. */
  running: boolean;
  /** Volts by net id. */
  voltages: ReadonlyMap<Id, number>;
  /** Amperes by pin ("component:pin"), positive into the pin. */
  currents: ReadonlyMap<string, number>;
  /** Parts that give light: colour ("#rrggbb") and how strongly they shine (0..1). */
  lamps: ReadonlyMap<Id, { color: string; level: number }>;
  /** Parts that are operated by clicking them: held while the button is down, or switched over. */
  operable: ReadonlyMap<Id, { mode: 'hold' | 'toggle'; active: boolean }>;
  /** Divides pin currents over wires (positive from `from` to `to`). */
  divide(edges: readonly FlowEdge[], injected: ReadonlyMap<string, number>): Map<string, number>;
}

export interface LiveDisplay {
  levels: boolean;
  voltageColors: boolean;
  currentFlow: boolean;
}

export const DEFAULT_LIVE_DISPLAY: LiveDisplay = { levels: true, voltageColors: false, currentFlow: true };

/** Logic levels as TTL inputs read them; between the two a level is undefined and shown grey. */
const LEVEL_LOW = 0.8;
const LEVEL_HIGH = 2;
const LEVEL_COLORS = { high: '#e0362c', low: '#2f6fd6', undefined: '#8b8f98' } as const;
export type LogicLevel = keyof typeof LEVEL_COLORS;

export function logicLevel(voltage: number | undefined): LogicLevel {
  if (voltage === undefined || !Number.isFinite(voltage)) return 'undefined';
  return voltage >= LEVEL_HIGH ? 'high' : voltage <= LEVEL_LOW ? 'low' : 'undefined';
}

/** Red for positive, blue for negative voltages, the colour of the wire at zero. */
export function voltageColor(voltage: number, scale: number, neutral: string): string {
  const share = scale > 0 ? Math.max(-1, Math.min(1, voltage / scale)) : 0;
  const target = share >= 0 ? [224, 54, 44] : [47, 111, 214];
  const base = [1, 3, 5].map((at) => Number.parseInt(neutral.slice(at, at + 2), 16));
  const amount = Math.abs(share);
  return `rgb(${base.map((value, position) => Math.round(value + ((target[position] ?? 0) - value) * amount)).join(', ')})`;
}

const PREFIXES: readonly [number, string][] = [
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
];

/** "4,98 V", "12,4 mA": three significant digits with the decimal mark of the language. */
export function formatReading(value: number | undefined, unit: string, locale: string): string {
  if (value === undefined || !Number.isFinite(value)) return `— ${unit}`;
  const size = Math.abs(value);
  const [factor, prefix] = size < 1e-9 ? [1, ''] : (PREFIXES.find(([limit]) => size >= limit * 0.9995) ?? [1e-9, 'n']);
  const text = new Intl.NumberFormat(locale.startsWith('en') ? 'en-US' : 'tr-TR', { maximumSignificantDigits: 3 }).format(size < 1e-9 ? 0 : value / factor);
  return `${text} ${prefix}${unit}`;
}

interface SheetFlow {
  edges: FlowEdge[];
  /** Net of every wire that reaches a pin of a net. */
  wireNets: Map<Id, Id>;
}

const flows = new WeakMap<SchematicSheet, { nets: Project['nets']; flow: SheetFlow }>();

/** The wires of a sheet as a graph: pins and junctions are places, equal names (labels, ports) are one place. */
export function sheetFlow(project: Project, sheet: SchematicSheet): SheetFlow {
  const cached = flows.get(sheet);
  if (cached && cached.nets === project.nets) return cached.flow;
  const labels = new Map(sheet.labels.map((label) => [label.id, label.name]));
  const ports = new Map(sheet.powerPorts.map((port) => [port.id, port.netName]));
  const place = (end: SchematicWireEnd): string => {
    switch (end.kind) {
      case 'pin':
        return pinKey(end.componentId, end.pinId);
      case 'junction':
        return `junction ${end.junctionId}`;
      case 'port':
        return `name ${ports.get(end.portId) ?? end.portId}`;
      case 'label':
        return `name ${labels.get(end.labelId) ?? end.labelId}`;
      case 'free':
        return `free ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
    }
  };
  const edges = sheet.wires.map((wire): FlowEdge => ({ id: wire.id, from: place(wire.start), to: place(wire.end) }));

  const netAt = new Map<string, Id>();
  for (const net of project.nets) {
    netAt.set(`name ${net.name}`, net.id);
    for (const pin of net.pins) netAt.set(pinKey(pin.componentId, pin.pinId), net.id);
  }
  // The net is known at the pins and the names and spreads along the wires.
  const wireNets = new Map<Id, Id>();
  let open = edges;
  for (let progress = true; progress && open.length > 0; ) {
    progress = false;
    const rest: FlowEdge[] = [];
    for (const edge of open) {
      const net = netAt.get(edge.from) ?? netAt.get(edge.to);
      if (net === undefined) {
        rest.push(edge);
        continue;
      }
      wireNets.set(edge.id, net);
      netAt.set(edge.from, net);
      netAt.set(edge.to, net);
      progress = true;
    }
    open = rest;
  }
  const flow: SheetFlow = { edges, wireNets };
  flows.set(sheet, { nets: project.nets, flow });
  return flow;
}

/** Point and direction at a distance along a polyline. */
function along(points: readonly Vec2[], distance: number): { x: number; y: number; dx: number; dy: number } | null {
  let rest = distance;
  for (let position = 1; position < points.length; position += 1) {
    const a = points[position - 1] as Vec2;
    const b = points[position] as Vec2;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > 0 && rest <= length) {
      const dx = (b.x - a.x) / length;
      const dy = (b.y - a.y) / length;
      return { x: a.x + dx * rest, y: a.y + dy * rest, dx, dy };
    }
    rest -= length;
  }
  return null;
}

/** Distance between two arrows on a wire (mm), and how fast they move for a current of 1 mA (mm/s). */
const ARROW_SPACING = 7.5;
const ARROW_SPEED = 5;

/** A tenfold current moves the arrows noticeably faster without a large one becoming a blur. */
export const arrowSpeed = (current: number): number => Math.sign(current) * ARROW_SPEED * Math.min(4, Math.max(0.25, 1 + Math.log10(Math.max(Math.abs(current), 1e-9) / 1e-3) * 0.6));

export interface LiveRenderOptions {
  live: SchematicLive | null;
  display: LiveDisplay;
  probes: readonly SchematicProbe[];
  /** Part under the pointer that can be operated. */
  hovered: Id | null;
  theme: EdaTheme;
  locale: string;
  /** Milliseconds; the arrows move with it. */
  time: number;
  pixel: number;
}

const GLOW_STEPS = 6;

export function renderLive(ctx: Canvas2D, project: Project, sheet: SchematicSheet, library: SymbolLibrary, options: LiveRenderOptions): void {
  const { live, display, theme, pixel } = options;
  const index = indexSheet(sheet, library);

  if (live && (display.voltageColors || display.currentFlow)) {
    const flow = sheetFlow(project, sheet);
    const injected = new Map<string, number>();
    for (const [pin, current] of live.currents) injected.set(pin, -current);
    const currents = display.currentFlow ? live.divide(flow.edges, injected) : new Map<string, number>();
    const scale = Math.max(1, ...[...live.voltages.values()].map(Math.abs));
    for (const wire of sheet.wires) {
      const line = wirePolyline(index, wire);
      if (!line) continue;
      if (display.voltageColors) {
        const net = flow.wireNets.get(wire.id);
        const voltage = net === undefined ? undefined : live.voltages.get(net);
        if (voltage !== undefined) {
          ctx.strokeStyle = voltageColor(voltage, scale, theme.wire);
          ctx.lineWidth = Math.max(0.4, pixel * 2);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          line.forEach((point, position) => (position === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
          ctx.stroke();
        }
      }
      const current = currents.get(wire.id) ?? 0;
      if (Math.abs(current) < 1e-7) continue;
      const length = line.reduce((sum, point, position) => (position === 0 ? 0 : sum + Math.hypot(point.x - (line[position - 1] as Vec2).x, point.y - (line[position - 1] as Vec2).y)), 0);
      const shift = live.running ? (((arrowSpeed(current) * options.time) / 1000) % ARROW_SPACING) + ARROW_SPACING : ARROW_SPACING / 2;
      ctx.fillStyle = theme.accent;
      for (let at = shift % ARROW_SPACING; at < length; at += ARROW_SPACING) {
        const point = along(line, at);
        if (!point) continue;
        const sign = Math.sign(current);
        const dx = point.dx * sign;
        const dy = point.dy * sign;
        ctx.beginPath();
        ctx.moveTo(point.x + dx * 1.1, point.y + dy * 1.1);
        ctx.lineTo(point.x - dx * 0.7 - dy * 0.75, point.y - dy * 0.7 + dx * 0.75);
        ctx.lineTo(point.x - dx * 0.7 + dy * 0.75, point.y - dy * 0.7 - dx * 0.75);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  const netOf = new Map<string, Id>();
  if (live && display.levels) for (const net of project.nets) for (const pin of net.pins) netOf.set(pinKey(pin.componentId, pin.pinId), net.id);
  const anchors = new Map<string, Vec2>();
  for (const symbol of sheet.symbols) {
    const definition = library.getSymbol(symbol.symbolId);
    const unit = definition?.units[symbol.unit];
    if (!definition || !unit) continue;
    const body = placedBounds(symbol, unit, true);
    const lamp = live?.lamps.get(symbol.componentId);
    if (lamp && lamp.level > 0.01) {
      const centre = { x: (body.minX + body.maxX) / 2, y: (body.minY + body.maxY) / 2 };
      const radius = Math.max(body.maxX - body.minX, body.maxY - body.minY) * 0.75 + 2;
      ctx.fillStyle = lamp.color;
      // Rings instead of a gradient: the renderer uses only what every 2D context has.
      for (let ring = GLOW_STEPS; ring >= 1; ring -= 1) {
        ctx.globalAlpha = (0.16 * Math.min(1, lamp.level + 0.15) * (GLOW_STEPS - ring + 1)) / GLOW_STEPS + 0.03;
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, (radius * ring) / GLOW_STEPS, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    const operable = live?.operable.get(symbol.componentId);
    if (operable && live?.running && (options.hovered === symbol.componentId || operable.active)) {
      ctx.strokeStyle = operable.active ? LEVEL_COLORS.high : theme.accent;
      ctx.lineWidth = Math.max(0.35, pixel * 2);
      ctx.strokeRect(body.minX - 1.2, body.minY - 1.2, body.maxX - body.minX + 2.4, body.maxY - body.minY + 2.4);
      if (operable.active) {
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = LEVEL_COLORS.high;
        ctx.fillRect(body.minX - 1.2, body.minY - 1.2, body.maxX - body.minX + 2.4, body.maxY - body.minY + 2.4);
        ctx.globalAlpha = 1;
      }
    }
    for (const placed of placedPins(symbol, definition)) {
      const pin = pinKey(placed.componentId, placed.pinId);
      anchors.set(pin, { x: placed.x, y: placed.y });
      const net = netOf.get(pin);
      if (!live || !display.levels || net === undefined) continue;
      const level = logicLevel(live.voltages.get(net));
      const size = Math.max(0.55, pixel * 3);
      ctx.fillStyle = LEVEL_COLORS[level];
      ctx.fillRect(placed.x - size, placed.y - size, size * 2, size * 2);
    }
  }

  for (const probe of options.probes) {
    const at = anchors.get(pinKey(probe.pin.componentId, probe.pin.pinId));
    if (!at) continue;
    const net = project.nets.find((candidate) => candidate.pins.some((pin) => pin.componentId === probe.pin.componentId && pin.pinId === probe.pin.pinId));
    const value = live ? (probe.kind === 'voltage' ? (net ? live.voltages.get(net.id) : undefined) : live.currents.get(pinKey(probe.pin.componentId, probe.pin.pinId))) : undefined;
    const text = formatReading(value, probe.kind === 'voltage' ? 'V' : 'A', options.locale);
    const box = probeBox(at, text);
    const color = probe.kind === 'voltage' ? LEVEL_COLORS.low : theme.accent;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.25, pixel * 1.4);
    ctx.beginPath();
    ctx.moveTo(at.x, at.y);
    ctx.lineTo(box.minX + 1.5, box.maxY);
    ctx.stroke();
    ctx.fillStyle = theme.surface;
    ctx.fillRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
    ctx.strokeRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
    drawText(ctx, text, box.minX + 0.9, (box.minY + box.maxY) / 2, 2, color, 'left');
  }
}

/** Where the reading of a probe stands: up and to the right of its pin. */
export function probeBox(at: Vec2, text = '0,000 mA'): { minX: number; minY: number; maxX: number; maxY: number } {
  const width = Math.max(9, text.length * 1.18 + 2);
  return { minX: at.x + 1.5, minY: at.y - 11, maxX: at.x + 1.5 + width, maxY: at.y - 7.6 };
}

/** The probe at a point of the sheet, on its reading or at its pin. */
export function probeAt(project: Project, sheet: SchematicSheet, library: SymbolLibrary, probes: readonly SchematicProbe[], point: Vec2): SchematicProbe | null {
  for (const symbol of sheet.symbols) {
    const definition = library.getSymbol(symbol.symbolId);
    if (!definition) continue;
    for (const placed of placedPins(symbol, definition)) {
      const probe = probes.find((candidate) => candidate.pin.componentId === placed.componentId && candidate.pin.pinId === placed.pinId);
      if (!probe) continue;
      const box = probeBox(placed);
      if (point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY) return probe;
    }
  }
  return null;
}
