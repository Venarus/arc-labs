/**
 * Fitting the board to what is on it.
 *
 * A new project starts with a board of a fixed size, and the automatic placement only ever makes
 * it larger. `fitBoardToContent` answers the question "how large does this board have to be?" for
 * a rectangular board: it sets the outline to the smallest rectangle - in whole millimetres - that
 * holds every footprint, track, via, hole and text that is on the board, with a margin to the edge.
 *
 *   - A courtyard keeps `margin` (1.27 mm, what the automatic placement keeps) to the edge.
 *   - Copper keeps the design rule "copper to board edge", so the result passes that check.
 *   - Footprints that wait next to the board (a transfer parks them there: none of their pads is
 *     on the board) are not counted; the result names them.
 *   - Nothing on the board is moved. The board is cut down as well as enlarged: a board the user
 *     made too small for its parts grows to hold them.
 *   - An outline that is not an axis-parallel rectangle was drawn by the user and is left alone.
 *
 * The result is one command, hence one undo step. Zone fills are not recomputed: they go stale
 * with the outline, as after every other change of the board.
 */
import { rectangleOutline } from '../geometry/polygon';
import { footprintToBoard } from '../geometry/transform';
import { strokeTextHeight, strokeTextWidth } from '../geometry/strokeFont';
import { batch, type BatchCommand } from '../shared/commands';
import { nmToMm, quantizeMm } from '../shared/units';
import type { Id, Project } from '../shared/types';
import { courtyardBox, rectangleOf, type Box } from './autoPlace';
import { flattenPcb } from './flatten';
import type { PcbContext } from './operations';

export interface FitBoardOptions {
  /** Free space between a courtyard (or a hole, or a cutout) and the edge of the board, millimetres. Default: 1.27. */
  margin?: number;
}

export interface FitBoardResult {
  /** Empty when the board stays as it is. */
  command: BatchCommand;
  /**
   * fitted: the outline changes. unchanged: the board already has that size. empty: nothing is on
   * the board yet. not_rectangle: the outline is a polygon the user drew.
   */
  reason: 'fitted' | 'unchanged' | 'empty' | 'not_rectangle';
  /** Size of the board after the fit - its present size when nothing changes. */
  board: { width: number; height: number };
  /** Size of the board before. */
  previous: { width: number; height: number };
  /** Footprints that wait next to the board and were not counted. */
  waiting: Id[];
}

const DEFAULT_MARGIN_MM = 1.27;
/** The board gets a size in whole millimetres. */
const STEP_MM = 1;
const MIN_SIZE_MM = 5;
/** Room around silkscreen texts and lines. */
const SILK_MARGIN_MM = 0.2;
/** Added to the copper-to-edge rule so that the limit itself is never touched. */
const RULE_SLACK_MM = 0.01;
const LABEL = 'Kartı parçalara sığdır';

const overlaps = (a: Box, b: Box): boolean => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

export function fitBoardToContent(project: Project, context: PcbContext, options: FitBoardOptions = {}): FitBoardResult {
  const { pcb } = project;
  const rectangle = rectangleOf(pcb.board.outline);
  const xs = pcb.board.outline.map((point) => point.x);
  const ys = pcb.board.outline.map((point) => point.y);
  const previous = pcb.board.outline.length > 0 ? { width: quantizeMm(Math.max(...xs) - Math.min(...xs)), height: quantizeMm(Math.max(...ys) - Math.min(...ys)) } : { width: 0, height: 0 };
  const nothing = (reason: FitBoardResult['reason'], waiting: Id[] = []): FitBoardResult => ({ command: batch(LABEL, []), reason, board: previous, previous, waiting });
  if (!rectangle) {
    return nothing('not_rectangle');
  }

  const margin = Math.max(0, options.margin ?? DEFAULT_MARGIN_MM);
  const copperMargin = pcb.rules.minCopperToEdge + RULE_SLACK_MM;
  const content: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const include = (box: Box, by: number): void => {
    content.minX = Math.min(content.minX, box.minX - by);
    content.minY = Math.min(content.minY, box.minY - by);
    content.maxX = Math.max(content.maxX, box.maxX + by);
    content.maxY = Math.max(content.maxY, box.maxY + by);
  };

  // Footprints: on the board when one of their pads is; a footprint with every pad outside waits
  // next to the board (a transfer parks new footprints below it).
  const onBoard = new Set<Id>();
  const waiting: Id[] = [];
  const inside = (point: { x: number; y: number }): boolean => point.x > rectangle.minX && point.x < rectangle.maxX && point.y > rectangle.minY && point.y < rectangle.maxY;
  for (const instance of pcb.footprints) {
    const definition = context.footprints.get(instance.footprintId);
    if (!definition) {
      continue;
    }
    const points = definition.pads.length > 0 ? definition.pads.map((pad) => footprintToBoard(pad.x, pad.y, instance)) : [{ x: instance.x, y: instance.y }];
    if (!points.some(inside)) {
      waiting.push(instance.id);
      continue;
    }
    onBoard.add(instance.id);
    include(courtyardBox(definition, instance), margin);
  }

  // Copper and holes, exactly as the design rule check sees them.
  const flat = flattenPcb(project, context.footprints, context.symbols);
  const inMm = (box: { minX: number; minY: number; maxX: number; maxY: number }): Box => ({ minX: nmToMm(box.minX), minY: nmToMm(box.minY), maxX: nmToMm(box.maxX), maxY: nmToMm(box.maxY) });
  for (const pad of flat.pads) {
    if (onBoard.has(pad.footprintInstanceId)) {
      include(inMm(pad.bbox), pad.shape ? copperMargin : margin);
    }
  }
  for (const item of [...flat.tracks, ...flat.vias]) {
    const box = inMm(item.bbox);
    if (overlaps(box, rectangle)) {
      include(box, copperMargin);
    }
  }
  for (const hole of flat.holes) {
    const box = inMm(hole.bbox);
    if (overlaps(box, rectangle)) {
      // A hole keeps the margin from its wall and, when it has a land, the copper rule from the land.
      const radius = nmToMm(hole.drill.diameter) / 2;
      include({ minX: nmToMm(hole.drill.x) - radius, minY: nmToMm(hole.drill.y) - radius, maxX: nmToMm(hole.drill.x) + radius, maxY: nmToMm(hole.drill.y) + radius }, margin);
      include(box, hole.shape ? copperMargin : 0);
    }
  }
  for (const cutout of pcb.board.cutouts ?? []) {
    const cx = cutout.points.map((point) => point.x);
    const cy = cutout.points.map((point) => point.y);
    include({ minX: Math.min(...cx), minY: Math.min(...cy), maxX: Math.max(...cx), maxY: Math.max(...cy) }, margin);
  }
  // Texts and lines of the silkscreen and of the other drawing layers that are on the board.
  for (const text of pcb.texts) {
    const halfWidth = strokeTextWidth(text.text, text.size) / 2;
    const halfHeight = strokeTextHeight(text.text, text.size) / 2;
    const angle = (text.rotation * Math.PI) / 180;
    const reachX = Math.abs(halfWidth * Math.cos(angle)) + Math.abs(halfHeight * Math.sin(angle));
    const reachY = Math.abs(halfWidth * Math.sin(angle)) + Math.abs(halfHeight * Math.cos(angle));
    const box = { minX: text.x - reachX, minY: text.y - reachY, maxX: text.x + reachX, maxY: text.y + reachY };
    if (overlaps(box, rectangle)) {
      include(box, SILK_MARGIN_MM);
    }
  }
  for (const line of pcb.graphics) {
    const box = { minX: Math.min(line.x1, line.x2), minY: Math.min(line.y1, line.y2), maxX: Math.max(line.x1, line.x2), maxY: Math.max(line.y1, line.y2) };
    if (overlaps(inflated(box, line.width / 2 + 1e-6), rectangle)) {
      include(box, line.width / 2 + SILK_MARGIN_MM);
    }
  }

  if (!Number.isFinite(content.minX)) {
    return nothing('empty', waiting);
  }

  // Outwards to whole millimetres; a value that is a whole millimetre up to rounding stays one.
  const minX = Math.floor(content.minX / STEP_MM + 1e-6) * STEP_MM;
  const minY = Math.floor(content.minY / STEP_MM + 1e-6) * STEP_MM;
  const width = Math.max(MIN_SIZE_MM, Math.ceil((content.maxX - minX) / STEP_MM - 1e-6) * STEP_MM);
  const height = Math.max(MIN_SIZE_MM, Math.ceil((content.maxY - minY) / STEP_MM - 1e-6) * STEP_MM);
  const board = { width: quantizeMm(width), height: quantizeMm(height) };
  const same = Math.abs(minX - rectangle.minX) < 1e-9 && Math.abs(minY - rectangle.minY) < 1e-9 && Math.abs(minX + width - rectangle.maxX) < 1e-9 && Math.abs(minY + height - rectangle.maxY) < 1e-9;
  if (same) {
    return { ...nothing('unchanged', waiting), board };
  }
  return {
    command: batch(LABEL, [{ type: 'pcb.board.set', board: { ...pcb.board, outline: rectangleOutline(quantizeMm(minX), quantizeMm(minY), board.width, board.height) } }]),
    reason: 'fitted',
    board,
    previous,
    waiting,
  };
}

function inflated(box: Box, by: number): Box {
  return { minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by };
}
