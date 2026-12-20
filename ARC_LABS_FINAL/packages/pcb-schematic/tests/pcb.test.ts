import { describe, expect, it } from 'vitest';
import { DRC_RULES, runDrc, type DrcResult, type DrcRuleId } from '../src/drc/drc';
import type { ProjectBuilder } from '../src/integration/projectBuilder';
import { defaultLayerViewState, isSupportedStackup, layersForStackup, LAYERS, nextCopperLayer, outerCopperLayer } from '../src/layers/layers';
import { BUILTIN_FOOTPRINTS } from '../src/footprints/library';
import { FONT_STROKE_RATIO } from '../src/geometry/strokeFont';
import { translate } from '../src/locales';
import { copperConnectivity } from '../src/pcb/connectivity';
import { flattenPcb } from '../src/pcb/flatten';
import { hitTestPcb, pointOnBoard } from '../src/pcb/hitTest';
import { renderPcb } from '../src/pcb/render';
import { DARK_THEME, type Canvas2D } from '../src/shared/theme';
import {
  addCutout,
  addGraphicLine,
  addHole,
  addPcbText,
  addVia,
  alignFootprints,
  deletePcbItems,
  duplicatePcbItems,
  flipFootprints,
  movePcbItems,
  moveTrackEnd,
  placeFootprint,
  rotateFootprints,
  setBoardOutline,
  setBoardRectangle,
  setBoardThickness,
  setDesignRules,
  setFootprintPlacement,
  setStackup,
  setTrackWidth,
} from '../src/pcb/operations';
import { footprintLegendTop, layerStrokes, referenceTextPlacement } from '../src/pcb/silk';
import { checkTrack, checkVia } from '../src/routing/clearance';
import { findRouteStart, routeCorner, RouteSession } from '../src/routing/routeSession';
import { batch } from '../src/shared/commands';
import type { Project } from '../src/shared/types';
import { EXAMPLES } from '../scripts/examples/definitions';
import { ledCircuit } from './helpers';

/** The LED board with all three nets routed by hand on the top layer. */
function routedBoard(namespace = 'r'): ProjectBuilder {
  const b = ledCircuit(namespace);
  b.track('+5V', 'top_copper', [b.pad('J1.1'), { x: 7.62, y: 6.35 }, b.pad('R1.1')]);
  b.track(b.netOfPin('R1.2')!.name, 'top_copper', [b.pad('R1.2'), { x: 30.48, y: 6.35 }, b.pad('D1.A')]);
  b.track('GND', 'top_copper', [b.pad('J1.2'), { x: 7.62, y: 19.05 }, { x: 27.94, y: 19.05 }, b.pad('D1.K')]);
  return b;
}

function drc(b: ProjectBuilder, project: Project = b.project): DrcResult {
  return runDrc(project, b.footprints, b.symbols);
}

function ruleIds(result: DrcResult): DrcRuleId[] {
  return [...new Set(result.violations.map((violation) => violation.ruleId))];
}

describe('board outline, thickness and layers', () => {
  it('creates rectangular and polygonal boards and rejects invalid outlines', () => {
    const b = ledCircuit();
    b.apply(setBoardRectangle(b.project, 0, 0, 60, 45));
    expect(b.project.pcb.board.outline).toEqual([{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 45 }, { x: 0, y: 45 }]);
    const hexagon = [{ x: 10, y: 0 }, { x: 30, y: 0 }, { x: 40, y: 15 }, { x: 30, y: 30 }, { x: 10, y: 30 }, { x: 0, y: 15 }];
    b.apply(setBoardOutline(b.project, hexagon));
    expect(b.project.pcb.board.outline).toHaveLength(6);
    expect(() => setBoardOutline(b.project, [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }])).toThrowError(/simple polygon/);
    expect(() => setBoardRectangle(b.project, 0, 0, -5, 10)).toThrowError(/positive/);
    b.apply(setBoardThickness(b.project, 1.0));
    expect(b.project.pcb.board.thickness).toBe(1);
    expect(() => setBoardThickness(b.project, 0)).toThrowError();
  });

  it('adds board cutouts and tells whether a point is on the board', () => {
    const b = ledCircuit();
    b.apply(addCutout(b.project, b.pcbContext, [{ x: 14, y: 10 }, { x: 22, y: 10 }, { x: 22, y: 16 }, { x: 14, y: 16 }]).command);
    expect(b.project.pcb.board.cutouts).toHaveLength(1);
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    expect(pointOnBoard(flat, { x: 5, y: 5 })).toBe(true);
    expect(pointOnBoard(flat, { x: 18, y: 13 })).toBe(false);
    expect(pointOnBoard(flat, { x: 50, y: 5 })).toBe(false);
  });

  it('supports one, two and four copper layers and nothing else', () => {
    expect(isSupportedStackup({ copperLayers: ['top_copper'], copperThickness: 0.035 })).toBe(true);
    expect(isSupportedStackup({ copperLayers: ['top_copper', 'bottom_copper'], copperThickness: 0.035 })).toBe(true);
    expect(isSupportedStackup({ copperLayers: ['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper'], copperThickness: 0.035 })).toBe(true);
    expect(isSupportedStackup({ copperLayers: ['top_copper', 'inner1_copper', 'bottom_copper'], copperThickness: 0.035 })).toBe(false);
    const b = ledCircuit();
    expect(() => setStackup(b.project, ['top_copper', 'inner1_copper', 'bottom_copper'])).toThrowError(/Unsupported/);
    b.apply(setStackup(b.project, ['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper']));
    expect(layersForStackup(b.project.pcb.stackup)).toContain('inner1_copper');
    expect(nextCopperLayer(b.project.pcb.stackup, 'bottom_copper')).toBe('top_copper');
    expect(outerCopperLayer({ copperLayers: ['top_copper'], copperThickness: 0.035 }, 'bottom')).toBeNull();
  });

  it('has a Turkish and an English name, a colour and a default visibility for every layer', () => {
    const state = defaultLayerViewState({ copperLayers: ['top_copper', 'bottom_copper'], copperThickness: 0.035 });
    for (const [layer, info] of Object.entries(LAYERS)) {
      expect(translate(info.nameKey, {}, 'tr'), layer).not.toBe(info.nameKey);
      expect(translate(info.nameKey, {}, 'en'), layer).not.toBe(info.nameKey);
      expect(info.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(typeof state.visible[layer as keyof typeof state.visible]).toBe('boolean');
    }
    expect(translate(LAYERS.top_copper.nameKey, {}, 'tr')).toBe('Üst Bakır');
    expect(translate(LAYERS.bottom_copper.nameKey, {}, 'tr')).toBe('Alt Bakır');
    expect(state.active).toBe('top_copper');
  });

  it('validates design rules before storing them', () => {
    const b = ledCircuit();
    b.apply(setDesignRules(b.project, { ...b.project.pcb.rules, minClearance: 0.25 }));
    expect(b.project.pcb.rules.minClearance).toBe(0.25);
    expect(() => setDesignRules(b.project, { ...b.project.pcb.rules, minTrackWidth: 0 })).toThrowError(/positive/);
    expect(() => setDesignRules(b.project, { ...b.project.pcb.rules, minClearance: Number.NaN })).toThrowError();
  });
});

describe('footprint placement', () => {
  it('places pads at the exact transformed positions and assigns the nets through pin ids', () => {
    const b = ledCircuit();
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const pad = (reference: string, pinId: string): { x: number; y: number; netId: string | null } => {
      const found = flat.pads.find((entry) => entry.reference === reference && entry.pinId === pinId)!;
      return { x: found.x / 1e6, y: found.y / 1e6, netId: found.netId };
    };
    expect(pad('R1', '1')).toEqual({ x: 15.24, y: 6.35, netId: b.net('+5V').id });
    expect(pad('R1', '2')).toMatchObject({ x: 25.4, y: 6.35 });
    // J1 is rotated by 270 degrees: pad 1 (local -2.54, 0) lands above the origin.
    expect(pad('J1', '1')).toEqual({ x: 7.62, y: 8.89, netId: b.net('+5V').id });
    expect(pad('J1', '2')).toEqual({ x: 7.62, y: 13.97, netId: b.net('GND').id });
    // LED: pad 1 is the cathode.
    expect(pad('D1', 'K')).toEqual({ x: 27.94, y: 15.24, netId: b.net('GND').id });
  });

  it('moves, rotates, flips, locks and aligns footprints', () => {
    const b = ledCircuit();
    const instance = (reference: string) => b.project.pcb.footprints.find((entry) => entry.componentId === b.component(reference).id)!;
    const id = instance('R1').id;
    b.apply(movePcbItems(b.project, b.pcbContext, { items: [{ kind: 'footprint', id }], dx: 2.54, dy: -1.27 }).command);
    expect(instance('R1')).toMatchObject({ x: 22.86, y: 5.08 });
    b.apply(rotateFootprints(b.project, b.pcbContext, { ids: [id], delta: 90 }).command);
    expect(instance('R1').rotation).toBe(90);
    b.apply(flipFootprints(b.project, b.pcbContext, { ids: [id] }).command);
    expect(instance('R1').side).toBe('bottom');
    b.apply(setFootprintPlacement(b.project, b.pcbContext, { id, changes: { locked: true } }).command);
    b.apply(movePcbItems(b.project, b.pcbContext, { items: [{ kind: 'footprint', id }], dx: 5, dy: 5 }).command);
    expect(instance('R1')).toMatchObject({ x: 22.86, y: 5.08 });
    const ids = b.project.pcb.footprints.filter((entry) => !entry.locked).map((entry) => entry.id);
    b.apply(alignFootprints(b.project, b.pcbContext, { ids, mode: 'top' }).command);
    const ys = b.project.pcb.footprints.filter((entry) => ids.includes(entry.id)).map((entry) => entry.y);
    expect(new Set(ys).size).toBe(1);
  });

  it('mirrors the pads of a bottom-side footprint and puts SMD copper on the bottom layer', () => {
    const b = ledCircuit();
    b.apply(batch('SMD', [{ type: 'component.update', componentId: b.component('R1').id, changes: { footprintId: 'chip_0805' } }]));
    const instance = b.project.pcb.footprints.find((entry) => entry.componentId === b.component('R1').id)!;
    b.apply(batch('Ayak izi', [{ type: 'pcb.item.update', kind: 'footprint', id: instance.id, changes: { footprintId: 'chip_0805', side: 'bottom' } }]));
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const pads = flat.pads.filter((entry) => entry.reference === 'R1');
    expect(pads.every((entry) => entry.smd && entry.side === 'bottom' && entry.layerMask === 0b1000)).toBe(true);
    const first = pads.find((entry) => entry.padNumber === '1')!;
    // Local x = -0.975 is mirrored to +0.975 on the bottom side.
    expect(first.x / 1e6).toBeCloseTo(20.32 + 0.975, 6);
  });

  it('refuses a second footprint for the same component and an unknown footprint', () => {
    const b = ledCircuit();
    expect(() => placeFootprint(b.project, b.pcbContext, { componentId: b.component('R1').id, x: 5, y: 5 })).toThrowError(/already has a footprint/);
    expect(() => placeFootprint(b.project, b.pcbContext, { componentId: null, footprintId: 'nope', x: 5, y: 5 })).toThrowError(/Unknown footprint/);
  });

  it('draws reference designators and silkscreen text as strokes', () => {
    const b = ledCircuit();
    b.apply(addPcbText(b.project, b.pcbContext, { layer: 'top_silk', text: 'NOTREDA', x: 12, y: 20 }).command);
    b.apply(addGraphicLine(b.project, b.pcbContext, { layer: 'top_silk', x1: 2, y1: 2, x2: 10, y2: 2 }).command);
    const strokes = layerStrokes(b.project, b.footprints, 'silk', 'top');
    expect(strokes.length).toBeGreaterThan(50);
    expect(layerStrokes(b.project, b.footprints, 'silk', 'bottom')).toHaveLength(0);
    expect(b.project.pcb.texts[0]).toMatchObject({ text: 'NOTREDA', layer: 'top_silk' });
  });

  it('writes the reference designator clear of the silkscreen of every built-in footprint', () => {
    for (const definition of BUILTIN_FOOTPRINTS) {
      // The topmost silkscreen edge, worked out here independently of the editor.
      let silkTop = definition.courtyard.minY;
      for (const graphic of definition.graphics) {
        if (graphic.layer !== 'silk') {
          continue;
        }
        const half = graphic.width / 2;
        if (graphic.type === 'line') {
          silkTop = Math.min(silkTop, graphic.y1 - half, graphic.y2 - half);
        } else if (graphic.type === 'polygon') {
          for (let index = 1; index < graphic.points.length; index += 2) {
            silkTop = Math.min(silkTop, (graphic.points[index] as number) - half);
          }
        } else if (graphic.type === 'circle') {
          silkTop = Math.min(silkTop, graphic.cy - graphic.r - half);
        } else {
          for (let degrees = graphic.startDeg; degrees <= graphic.endDeg; degrees += 0.5) {
            silkTop = Math.min(silkTop, graphic.cy + graphic.r * Math.sin((degrees * Math.PI) / 180) - half);
          }
        }
      }
      const instance = { id: 'fp', componentId: null, footprintId: definition.id, x: 0, y: 0, rotation: 0, side: 'top' as const };
      const placement = referenceTextPlacement(instance, definition);
      const textBottom = placement.y + placement.size / 2 + (placement.size * FONT_STROKE_RATIO) / 2;
      expect(silkTop - textBottom, definition.id).toBeGreaterThanOrEqual(0.2);
      expect(footprintLegendTop(definition), definition.id).toBeLessThanOrEqual(definition.courtyard.minY);
    }
    // The arc of the TO-92 outline reaches beyond its courtyard; the text used to lie on it.
    const to92 = BUILTIN_FOOTPRINTS.find((definition) => definition.id === 'to92_wide_p2.54')!;
    expect(footprintLegendTop(to92)).toBeLessThan(to92.courtyard.minY - 0.25);
  });

  it('duplicates tracks, holes and texts but not component footprints', () => {
    const b = routedBoard();
    b.apply(addHole(b.project, b.pcbContext, { x: 33, y: 3, diameter: 2.2 }).command);
    const footprint = b.project.pcb.footprints[0]!;
    const hole = b.project.pcb.holes[0]!;
    const result = duplicatePcbItems(b.project, b.pcbContext, { items: [{ kind: 'footprint', id: footprint.id }, { kind: 'hole', id: hole.id }], dx: -6, dy: 0 });
    b.apply(result.command);
    expect(result.skippedFootprints).toBe(1);
    expect(b.project.pcb.footprints).toHaveLength(3);
    expect(b.project.pcb.holes).toHaveLength(2);
  });

  it('finds the object under the cursor', () => {
    const b = routedBoard();
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const layers = defaultLayerViewState(b.project.pcb.stackup);
    const onTrack = hitTestPcb(flat, b.project.pcb, { x: 7.62, y: 7.5 }, 0.3, layers);
    expect(onTrack?.kind).toBe('track');
    const onFootprint = hitTestPcb(flat, b.project.pcb, { x: 20.32, y: 6.35 }, 0.3, layers);
    expect(onFootprint?.kind).toBe('footprint');
    expect(hitTestPcb(flat, b.project.pcb, { x: 34, y: 20.5 }, 0.3, layers)).toBeNull();
  });
});

describe('copper connectivity and the ratsnest', () => {
  it('shows one ratsnest line per missing connection and none when routed', () => {
    const unrouted = ledCircuit();
    const before = copperConnectivity(flattenPcb(unrouted.project, unrouted.footprints, unrouted.symbols));
    expect(before.ratsnest).toHaveLength(3);
    const routed = routedBoard();
    const after = copperConnectivity(flattenPcb(routed.project, routed.footprints, routed.symbols));
    expect(after.ratsnest).toHaveLength(0);
    expect(after.nearPairs).toHaveLength(0);
  });

  it('draws the unrouted connections in their own colour, with a dot on each open pad, and brings the active net forward', () => {
    const b = ledCircuit();
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const analysis = copperConnectivity(flat);
    const active = analysis.ratsnest[0]!.netId;
    const ofActive = analysis.ratsnest.filter((line) => line.netId === active).length;

    /** A canvas double that records what is drawn in the ratsnest colour. */
    const record = (ratsnestNetId: string | null) => {
      const state = { strokeStyle: '', fillStyle: '', globalAlpha: 1, dash: [] as number[], segments: 0 };
      const drawn = { lines: [] as { alpha: number; dashed: boolean; segments: number }[], dots: [] as number[] };
      const ctx = new Proxy(state as Record<string, unknown>, {
        get(target, name: string) {
          if (name in target) return target[name];
          return (...args: number[]) => {
            if (name === 'setLineDash') state.dash = (args[0] as unknown as number[]) ?? [];
            if (name === 'beginPath') state.segments = 0;
            if (name === 'lineTo') state.segments += 1;
            if (name === 'stroke' && state.strokeStyle === DARK_THEME.ratsnest) drawn.lines.push({ alpha: state.globalAlpha, dashed: state.dash.length > 0, segments: state.segments });
            if (name === 'fill' && state.fillStyle === DARK_THEME.ratsnest) drawn.dots.push(state.globalAlpha);
          };
        },
        set(target, name: string, value) {
          target[name] = value;
          return true;
        },
      }) as unknown as Canvas2D;
      renderPcb(ctx, b.project, flat, analysis, b.footprints, {
        view: { scale: 10, offsetX: 0, offsetY: 0 },
        width: 800,
        height: 600,
        pixelRatio: 1,
        theme: DARK_THEME,
        layers: defaultLayerViewState(b.project.pcb.stackup),
        selection: new Set(),
        showGrid: false,
        gridSize: 1.27,
        showRatsnest: true,
        ratsnestNetId,
      });
      return drawn;
    };

    // No net chosen: every connection is drawn alike, dashed, with a dot at both ends.
    const all = record(null);
    expect(all.lines).toEqual([{ alpha: 0.95, dashed: true, segments: analysis.ratsnest.length }]);
    expect(all.dots).toHaveLength(analysis.ratsnest.length * 2);
    // A net chosen: its connections at full strength, the others stepped back but still there.
    const focused = record(active);
    expect(focused.lines).toEqual([
      { alpha: 0.35, dashed: true, segments: analysis.ratsnest.length - ofActive },
      { alpha: 1, dashed: true, segments: ofActive },
    ]);
    expect(focused.dots.filter((alpha) => alpha === 1)).toHaveLength(ofActive * 2);
    // The colour is not one of the board: an unrouted connection cannot be mistaken for copper or silk.
    expect(Object.values(defaultLayerViewState(b.project.pcb.stackup).colors)).not.toContain(DARK_THEME.ratsnest);
  });

  it('counts a connection as routed only when copper really touches', () => {
    const b = ledCircuit();
    // The track stops 1 mm short of the resistor pad.
    b.track('+5V', 'top_copper', [b.pad('J1.1'), { x: 7.62, y: 6.35 }, { x: 13.24, y: 6.35 }]);
    const analysis = copperConnectivity(flattenPcb(b.project, b.footprints, b.symbols));
    expect(analysis.ratsnest.filter((line) => line.netId === b.net('+5V').id)).toHaveLength(1);
  });

  it('connects layers only through vias and through-hole pads', () => {
    const b = ledCircuit();
    const net = b.net('+5V');
    // Top track from J1.1, bottom track into R1.1, no via between them at (12, 6.35).
    b.track('+5V', 'top_copper', [b.pad('J1.1'), { x: 7.62, y: 6.35 }, { x: 12, y: 6.35 }]);
    b.track('+5V', 'bottom_copper', [{ x: 12, y: 6.35 }, b.pad('R1.1')]);
    const connectivity = (): number => copperConnectivity(flattenPcb(b.project, b.footprints, b.symbols)).ratsnest.filter((line) => line.netId === net.id).length;
    // J1.1 and R1.1 are through-hole pads; the bottom track reaches R1.1, the top track reaches J1.1, but the two tracks do not meet.
    expect(connectivity()).toBe(1);
    b.apply(addVia(b.project, b.pcbContext, { netId: net.id, x: 12, y: 6.35 }).command);
    expect(connectivity()).toBe(0);
  });
});

describe('manual routing', () => {
  it('starts on a pad, follows 45 degree corners and yields tracks of the pad net', () => {
    const b = ledCircuit();
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const start = findRouteStart(flat, b.pad('J1.1'), 'top_copper', 0.3)!;
    expect(start.netId).toBe(b.net('+5V').id);
    const session = new RouteSession(flat, b.project.pcb.rules, b.project.pcb.stackup, start, { width: 0.4, viaDiameter: 0.8, viaDrill: 0.4, mode: '45', grid: 0 });
    const target = b.pad('R1.1');
    const preview = session.preview(target, 0.3);
    expect(preview.blocked).toBe(false);
    expect(preview.snap.target).not.toBeNull();
    for (const segment of preview.segments) {
      const dx = Math.abs(segment.x2 - segment.x1);
      const dy = Math.abs(segment.y2 - segment.y1);
      expect(dx < 1e-6 || dy < 1e-6 || Math.abs(dx - dy) < 1e-6, `segment ${JSON.stringify(segment)} is not 0 / 45 / 90 degrees`).toBe(true);
    }
    expect(session.addCorner(target, 0.3)).toBe(true);
    const result = session.result();
    expect(result.tracks.length).toBeGreaterThan(0);
    expect(result.tracks.every((track) => track.netId === start.netId && track.layer === 'top_copper' && track.width === 0.4)).toBe(true);
    const last = result.tracks[result.tracks.length - 1]!;
    expect({ x: last.x2, y: last.y2 }).toEqual(target);
  });

  it('builds straight, 45 degree and 90 degree paths from the anchor to the cursor', () => {
    const legs = (path: Array<{ x: number; y: number }>): Array<[number, number]> => path.slice(1).map((point, index) => [point.x - path[index]!.x, point.y - path[index]!.y]);
    const axisOrDiagonal = ([dx, dy]: [number, number]): boolean => Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-9;
    const from = { x: 0, y: 0 };
    const to = { x: 10, y: 4 };
    expect(routeCorner(from, { x: 10, y: 0 }, '45', false)).toEqual([from, { x: 10, y: 0 }]);
    for (const flip of [false, true]) {
      const diagonal = routeCorner(from, to, '45', flip);
      expect(diagonal[0]).toEqual(from);
      expect(diagonal[diagonal.length - 1]).toEqual(to);
      expect(diagonal).toHaveLength(3);
      expect(legs(diagonal).every(axisOrDiagonal)).toBe(true);
      // One leg is diagonal, the other one follows an axis.
      expect(legs(diagonal).filter(([dx, dy]) => Math.abs(dx) > 1e-9 && Math.abs(dy) > 1e-9)).toHaveLength(1);
    }
    expect(routeCorner(from, to, '45', false)).not.toEqual(routeCorner(from, to, '45', true));
    const right = routeCorner(from, to, '90', false);
    const flipped = routeCorner(from, to, '90', true);
    expect(right).toHaveLength(3);
    expect(legs(right).every(([dx, dy]) => Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9)).toBe(true);
    expect([right[1], flipped[1]]).toEqual(expect.arrayContaining([{ x: 10, y: 0 }, { x: 0, y: 4 }]));
    expect(routeCorner(from, to, 'free', false)).toEqual([from, to]);
  });

  it('refuses a corner that would touch or crowd another net and reports the clearance', () => {
    const b = ledCircuit();
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const start = findRouteStart(flat, b.pad('J1.1'), 'top_copper', 0.3)!;
    const session = new RouteSession(flat, b.project.pcb.rules, b.project.pcb.stackup, start, { width: 0.4, viaDiameter: 0.8, viaDrill: 0.4, mode: '90', grid: 0 });
    // Straight down from J1 pad 1 runs into J1 pad 2, which belongs to GND.
    const preview = session.preview({ x: 7.62, y: 18 }, 0.1);
    expect(preview.blocked).toBe(true);
    expect(preview.hits.length).toBeGreaterThan(0);
    expect(preview.hits[0]!.kind).toBe('copper');
    expect(preview.hits[0]!.actual).toBeLessThan(preview.hits[0]!.required);
    expect(session.addCorner({ x: 7.62, y: 18 }, 0.1)).toBe(false);
    expect(session.hasCopper()).toBe(false);
  });

  it('inserts a via, switches the layer and can step back', () => {
    const b = ledCircuit();
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const start = findRouteStart(flat, b.pad('J1.1'), 'top_copper', 0.3)!;
    const session = new RouteSession(flat, b.project.pcb.rules, b.project.pcb.stackup, start, { width: 0.4, viaDiameter: 0.8, viaDrill: 0.4, mode: '45', grid: 0 });
    expect(session.addCorner({ x: 12, y: 8.89 }, 0.1)).toBe(true);
    const via = session.addVia();
    expect(via.ok).toBe(true);
    expect(session.layer).toBe('bottom_copper');
    expect(session.addCorner({ x: 15.24, y: 8.89 }, 0.1)).toBe(true);
    const result = session.result();
    expect(result.vias).toEqual([{ netId: start.netId, x: 12, y: 8.89, diameter: 0.8, drill: 0.4 }]);
    expect(result.tracks.map((track) => track.layer)).toEqual(['top_copper', 'bottom_copper']);
    expect(session.undoStep()).toBe(true);
    expect(session.undoStep()).toBe(true);
    expect(session.layer).toBe('top_copper');
    expect(session.result().vias).toHaveLength(0);
  });

  it('changes the track width of the next segments and refuses a via on a single-layer board', () => {
    const b = ledCircuit();
    b.apply(setStackup(b.project, ['top_copper']));
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const start = findRouteStart(flat, b.pad('J1.1'), 'top_copper', 0.3)!;
    const session = new RouteSession(flat, b.project.pcb.rules, b.project.pcb.stackup, start, { width: 0.4, viaDiameter: 0.8, viaDrill: 0.4, mode: '45', grid: 0 });
    session.setWidth(0.8);
    expect(session.addCorner({ x: 12, y: 8.89 }, 0.1)).toBe(true);
    expect(session.result().tracks[0]!.width).toBe(0.8);
    expect(session.addVia().ok).toBe(false);
  });

  it('checks single tracks and vias against the design rules', () => {
    const b = routedBoard();
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const ground = b.net('GND').id;
    // 0.1 mm beside the +5V track (0.4 mm wide, centre y = 6.35 between x = 7.62 and 15.24).
    const close = checkTrack(flat, b.project.pcb.rules, { netId: ground, layer: 'top_copper', width: 0.4, x1: 9, y1: 6.85, x2: 13, y2: 6.85 });
    expect(close).toHaveLength(1);
    expect(close[0]!.actual).toBeCloseTo(0.1, 6);
    expect(close[0]!.required).toBe(0.2);
    // Same place on the bottom layer: nothing there.
    expect(checkTrack(flat, b.project.pcb.rules, { netId: ground, layer: 'bottom_copper', width: 0.4, x1: 9, y1: 6.85, x2: 13, y2: 6.85 })).toHaveLength(0);
    // A via goes through all layers, so it collides with the top track.
    expect(checkVia(flat, b.project.pcb.rules, { netId: ground, x: 11, y: 6.6, diameter: 0.8, drill: 0.4 }).length).toBeGreaterThan(0);
    // Too close to the board edge.
    expect(checkTrack(flat, b.project.pcb.rules, { netId: ground, layer: 'top_copper', width: 0.4, x1: 0.3, y1: 2, x2: 0.3, y2: 4 }).some((hit) => hit.kind === 'edge')).toBe(true);
  });

  it('edits tracks: width, dragging an end with its neighbours, deleting', () => {
    const b = routedBoard();
    const first = b.project.pcb.tracks[0]!;
    const second = b.project.pcb.tracks[1]!;
    expect({ x: first.x2, y: first.y2 }).toEqual({ x: second.x1, y: second.y1 });
    b.apply(setTrackWidth(b.project, b.pcbContext, { ids: [first.id], width: 0.6 }).command);
    expect(b.project.pcb.tracks[0]!.width).toBe(0.6);
    b.apply(moveTrackEnd(b.project, b.pcbContext, { trackId: first.id, end: 'end', x: 8.5, y: 5.5, dragConnected: true }).command);
    const moved = b.project.pcb.tracks;
    expect({ x: moved[0]!.x2, y: moved[0]!.y2 }).toEqual({ x: 8.5, y: 5.5 });
    expect({ x: moved[1]!.x1, y: moved[1]!.y1 }).toEqual({ x: 8.5, y: 5.5 });
    b.apply(deletePcbItems(b.project, b.pcbContext, { items: [{ kind: 'track', id: first.id }] }).command);
    expect(b.project.pcb.tracks.find((track) => track.id === first.id)).toBeUndefined();
    expect(drc(b).unroutedCount).toBe(1);
  });
});

describe('design rule check', () => {
  it('passes the intentionally correct fixture', () => {
    const result = drc(routedBoard());
    expect(result.violations.map((violation) => `${violation.ruleId} ${violation.message}`)).toEqual([]);
    expect(result.unroutedCount).toBe(0);
    expect(result.checkedObjects).toBeGreaterThan(10);
    expect(result.disclaimer.length).toBeGreaterThan(20);
  });

  it('passes every example project', async () => {
    for (const example of EXAMPLES) {
      const { builder } = await example.build();
      const result = builder.drc();
      expect(result.violations.filter((violation) => violation.severity === 'error').map((violation) => violation.message), example.id).toEqual([]);
      expect(result.unroutedCount, example.id).toBe(0);
    }
  });

  it('reports unrouted connections with both pads and a location', () => {
    const b = ledCircuit();
    const result = drc(b);
    const unrouted = result.violations.filter((violation) => violation.ruleId === 'DRC_UNROUTED');
    expect(unrouted).toHaveLength(3);
    expect(result.unroutedCount).toBe(3);
    expect(unrouted[0]!.severity).toBe('error');
    expect(unrouted[0]!.location).toBeDefined();
    expect(unrouted[0]!.objects.length).toBeGreaterThanOrEqual(2);
  });

  it('measures a clearance violation: actual and required value, layer, location, both objects', () => {
    const b = routedBoard();
    b.track('GND', 'top_copper', [{ x: 9, y: 6.85 }, { x: 13, y: 6.85 }]);
    const violation = drc(b).violations.find((entry) => entry.ruleId === 'DRC_CLEARANCE')!;
    expect(violation.severity).toBe('error');
    expect(violation.actual).toBeCloseTo(0.1, 6);
    expect(violation.required).toBe(0.2);
    expect(violation.layer).toBe('top_copper');
    expect(violation.location!.x).toBeGreaterThanOrEqual(9);
    expect(violation.location!.x).toBeLessThanOrEqual(13);
    expect(violation.location!.y).toBeCloseTo(6.6, 1);
    expect(violation.objects).toHaveLength(2);
    expect(violation.message).toMatch(/0\.100 mm/);
    expect(violation.message).toMatch(/0\.200 mm/);
  });

  it('does not report copper of different nets on different layers', () => {
    const b = routedBoard();
    b.track('GND', 'bottom_copper', [b.pad('J1.2'), { x: 11, y: 13.97 }, { x: 11, y: 4 }]);
    const ids = ruleIds(drc(b));
    expect(ids).not.toContain('DRC_SHORT');
    expect(ids).not.toContain('DRC_CLEARANCE');
  });

  it('reports a short between two nets', () => {
    const b = routedBoard();
    b.track('GND', 'top_copper', [b.pad('J1.2'), { x: 11, y: 13.97 }, { x: 11, y: 4 }]);
    const short = drc(b).violations.find((entry) => entry.ruleId === 'DRC_SHORT')!;
    expect(short.message).toMatch(/^Kısa devre/);
    expect(short.actual ?? 0).toBeLessThanOrEqual(0);
  });

  it('reports track-to-pad and pad clearance, also for a via next to a pad', () => {
    const b = routedBoard();
    const anode = b.pad('D1.A');
    b.apply(addVia(b.project, b.pcbContext, { netId: b.net('GND').id, x: anode.x + 1.35, y: anode.y }).command);
    const result = drc(b);
    const near = result.violations.filter((entry) => entry.ruleId === 'DRC_CLEARANCE' || entry.ruleId === 'DRC_SHORT');
    expect(near.length).toBeGreaterThan(0);
    expect(near.some((entry) => entry.objects.some((object) => object.kind === 'pad') && entry.objects.some((object) => object.kind === 'via'))).toBe(true);
  });

  it('reports copper too close to the board edge and copper outside the board', () => {
    const b = routedBoard();
    b.track('GND', 'top_copper', [b.pad('J1.2'), { x: 0.4, y: 13.97 }]);
    const edge = drc(b).violations.find((entry) => entry.ruleId === 'DRC_EDGE_CLEARANCE')!;
    expect(edge.actual).toBeCloseTo(0.2, 6);
    expect(edge.required).toBe(0.3);
    const outside = routedBoard();
    outside.apply(addVia(outside.project, outside.pcbContext, { netId: outside.net('GND').id, x: -2, y: 5 }).command);
    expect(ruleIds(drc(outside))).toContain('DRC_OUTSIDE_BOARD');
  });

  it('reports track width, via size, drill size and annular ring violations', () => {
    const b = routedBoard();
    const ground = b.net('GND').id;
    b.track('GND', 'top_copper', [b.pad('D1.K'), { x: 27.94, y: 11 }], 0.1);
    b.apply(addVia(b.project, b.pcbContext, { netId: ground, x: 12, y: 19.05, diameter: 0.5, drill: 0.3 }).command);
    b.apply(addVia(b.project, b.pcbContext, { netId: ground, x: 16, y: 19.05, diameter: 0.8, drill: 0.2 }).command);
    b.apply(addVia(b.project, b.pcbContext, { netId: ground, x: 20, y: 19.05, diameter: 0.7, drill: 0.6 }).command);
    const result = drc(b);
    const ids = ruleIds(result);
    expect(ids).toEqual(expect.arrayContaining(['DRC_TRACK_WIDTH', 'DRC_VIA_SIZE', 'DRC_DRILL_SIZE', 'DRC_ANNULAR_RING']));
    const width = result.violations.find((entry) => entry.ruleId === 'DRC_TRACK_WIDTH')!;
    expect(width.actual).toBe(0.1);
    expect(width.required).toBe(0.2);
    // Two of the vias leave less than 0.13 mm of copper around the hole: (0.5 - 0.3) / 2 and (0.7 - 0.6) / 2.
    const rings = result.violations.filter((entry) => entry.ruleId === 'DRC_ANNULAR_RING');
    expect(rings.map((entry) => Number((entry.actual ?? 0).toFixed(6))).sort()).toEqual([0.05, 0.1]);
    expect(rings.every((entry) => entry.required === 0.13)).toBe(true);
  });

  it('reports holes that are too close to each other', () => {
    const b = routedBoard();
    b.apply(addHole(b.project, b.pcbContext, { x: 33, y: 3, diameter: 2 }).command);
    b.apply(addHole(b.project, b.pcbContext, { x: 33, y: 5.3, diameter: 2 }).command);
    const violation = drc(b).violations.find((entry) => entry.ruleId === 'DRC_HOLE_TO_HOLE')!;
    expect(violation.actual).toBeCloseTo(0.3, 6);
    expect(violation.required).toBe(0.5);
  });

  it('reports copper on a layer that is not part of the stackup and an unsupported stackup', () => {
    const b = routedBoard();
    b.track('GND', 'inner1_copper', [b.pad('J1.2'), { x: 12, y: 13.97 }]);
    expect(ruleIds(drc(b))).toContain('DRC_INVALID_LAYER');
    const three: Project = { ...b.project, pcb: { ...b.project.pcb, stackup: { copperLayers: ['top_copper', 'inner1_copper', 'bottom_copper'], copperThickness: 0.035 } } };
    expect(ruleIds(drc(b, three))).toContain('DRC_UNSUPPORTED_STACKUP');
  });

  it('reports overlapping components, unknown footprints, unknown nets and invalid outlines', () => {
    const b = routedBoard();
    const resistor = b.project.pcb.footprints.find((entry) => entry.componentId === b.component('R1').id)!;
    const led = b.project.pcb.footprints.find((entry) => entry.componentId === b.component('D1').id)!;
    const overlapping: Project = { ...b.project, pcb: { ...b.project.pcb, footprints: b.project.pcb.footprints.map((entry) => (entry.id === led.id ? { ...entry, x: resistor.x + 1, y: resistor.y } : entry)) } };
    expect(ruleIds(drc(b, overlapping))).toContain('DRC_COMPONENT_OVERLAP');
    const unknownFootprint: Project = { ...b.project, pcb: { ...b.project.pcb, footprints: [...b.project.pcb.footprints, { id: 'fp_x', componentId: null, footprintId: 'does_not_exist', x: 5, y: 5, rotation: 0, side: 'top' }] } };
    expect(ruleIds(drc(b, unknownFootprint))).toContain('DRC_INVALID_FOOTPRINT');
    const unknownNet: Project = { ...b.project, pcb: { ...b.project.pcb, tracks: [...b.project.pcb.tracks, { id: 't_x', netId: 'net_gone', layer: 'top_copper', width: 0.4, x1: 30, y1: 2, x2: 33, y2: 2 }] } };
    expect(ruleIds(drc(b, unknownNet))).toContain('DRC_UNKNOWN_NET');
    const bowTie: Project = { ...b.project, pcb: { ...b.project.pcb, board: { ...b.project.pcb.board, outline: [{ x: 0, y: 0 }, { x: 36, y: 22 }, { x: 36, y: 0 }, { x: 0, y: 22 }] } } };
    expect(ruleIds(drc(b, bowTie))).toContain('DRC_INVALID_OUTLINE');
  });

  it('warns about dangling tracks', () => {
    const b = routedBoard();
    b.track('GND', 'top_copper', [b.pad('D1.K'), { x: 27.94, y: 11 }]);
    const dangling = drc(b).violations.find((entry) => entry.ruleId === 'DRC_DANGLING_TRACK')!;
    expect(dangling.severity).toBe('warning');
    expect(dangling.location).toEqual({ x: 27.94, y: 11 });
  });

  it('honours changed design rules, disabled rules and the violation limit', () => {
    const b = routedBoard();
    b.apply(setDesignRules(b.project, { ...b.project.pcb.rules, minTrackWidth: 0.5 }));
    const strict = drc(b);
    expect(strict.violations.filter((entry) => entry.ruleId === 'DRC_TRACK_WIDTH').length).toBe(b.project.pcb.tracks.length);
    const disabled = runDrc(b.project, b.footprints, b.symbols, { disabledRules: ['DRC_TRACK_WIDTH'] });
    expect(disabled.violations).toHaveLength(0);
    const limited = runDrc(b.project, b.footprints, b.symbols, { maxViolations: 2 });
    expect(limited.violations.length).toBeLessThanOrEqual(2);
  });

  it('gives stable ids and has Turkish and English text for every rule', () => {
    const b = ledCircuit();
    const first = drc(b).violations.map((violation) => violation.id);
    expect(drc(b).violations.map((violation) => violation.id)).toEqual(first);
    expect(new Set(first).size).toBe(first.length);
    for (const [ruleId, rule] of Object.entries(DRC_RULES)) {
      expect(translate(rule.messageKey, {}, 'tr'), ruleId).not.toBe(rule.messageKey);
      expect(translate(rule.messageKey, {}, 'en'), ruleId).not.toBe(rule.messageKey);
    }
    const english = runDrc(b.project, b.footprints, b.symbols, { locale: 'en' });
    expect(english.violations[0]!.message).toMatch(/[Uu]nrouted|not routed/);
  });
});
