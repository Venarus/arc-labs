/**
 * Vector drawings of the schematic and of the board.
 *
 * Every page is an SVG document in paper millimetres (UNITS_PER_MM units per millimetre) with a
 * frame, a title block and the drawing itself. The drawing is made by the renderers of the
 * editors (schematic/render.ts, pcb/render.ts) drawing into an SvgCanvas with a print theme, so
 * what is exported is what the editors show: symbols, pins, wires, junctions, labels, power
 * ports, references and values; board outline, copper, pads, vias, holes, silkscreen.
 *
 * A board is drawn layer by layer, each layer in its own SVG group, at a scale the user chooses
 * (1:1 for a print that matches the board) or fitted to the paper; a scale that does not fit is
 * reduced and reported. The drill table is taken from the same flattened board as the Excellon
 * export, so the two always agree. Copper zones are drawn from fills that are up to date (as the
 * manufacturing export makes them). In black and white every area is solid (the fill of a zone
 * is copper as it is etched, a mask opening is an opening); in colour areas are tints, so that
 * the layers below stay readable.
 */
import { buildZoneFillCommand, fillZonesSync, hasStaleZones } from '../../copper-zones/zoneFill';
import type { FootprintLibrary } from '../../footprints/registry';
import { isCopperLayer, LAYERS, LAYER_ORDER, layersForStackup, type LayerKind, type LayerViewState } from '../../layers/layers';
import { translate, type MessageParams } from '../../locales';
import { flattenPcb, type FlatPcb } from '../../pcb/flatten';
import { renderPcb } from '../../pcb/render';
import { freeLayerStrokes, layerStrokes, type Stroke } from '../../pcb/silk';
import { indexSheet, wirePolyline } from '../../schematic/model';
import { renderSheet } from '../../schematic/render';
import { applyCommand } from '../../shared/applyCommand';
import { DARK_THEME, type EdaTheme } from '../../shared/theme';
import type { CopperLayerId, PcbLayerId, Project, SchematicSheet } from '../../shared/types';
import { placedBounds, type SymbolLibrary } from '../../symbols/registry';
import { formatDecimal } from '../../ui/format';
import { MODULE_VERSION } from '../manufacturing';
import { escapeXml, SvgCanvas, svgNumber } from './svgCanvas';

/** SVG units per millimetre of paper. */
export const UNITS_PER_MM = 20;

/** Paper sizes in millimetres, landscape. */
export const PAPER_SIZES = {
  A4: { width: 297, height: 210 },
  A3: { width: 420, height: 297 },
  A2: { width: 594, height: 420 },
  Letter: { width: 279.4, height: 215.9 },
  Tabloid: { width: 431.8, height: 279.4 },
} as const;
export type PaperName = keyof typeof PAPER_SIZES;
/** A paper size, or "auto": a page just large enough for the drawing at its scale. */
export type PaperChoice = PaperName | 'auto';
export const PAPER_CHOICES: readonly PaperChoice[] = ['A4', 'A3', 'A2', 'Letter', 'Tabloid', 'auto'];

export interface DrawingOptions {
  paper?: PaperChoice;
  orientation?: 'landscape' | 'portrait';
  /** Distance of the frame from the paper edge, millimetres (0 … 40). */
  margin?: number;
  /** "fit", or paper millimetres per document millimetre (1 = 1:1, 2 = 2:1). */
  scale?: 'fit' | number;
  colorMode?: 'color' | 'monochrome';
  titleBlock?: boolean;
  locale?: string;
  /** Title in the title block; the project name by default. */
  title?: string;
  /** Date in the title block (YYYY-MM-DD); today by default. */
  date?: string;
}

export interface SchematicDrawingOptions extends DrawingOptions {
  /** Sheets to draw (all when omitted), one page each. */
  sheetIds?: readonly string[];
}

export interface PcbDrawingOptions extends DrawingOptions {
  /** Layers to draw; copper, silkscreen and outline of the stackup when omitted. */
  layers?: readonly PcbLayerId[];
  /** Seen from the bottom side (mirrored), as for a bottom-layer print. */
  mirror?: boolean;
  drillTable?: boolean;
  padNumbers?: boolean;
}

export interface DrawingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DrawingPage {
  name: string;
  svg: string;
  /** Paper size in millimetres. */
  width: number;
  height: number;
  /** Paper millimetres per document millimetre. */
  scale: number;
  /** Paper position (mm) of the document origin. With `mirrored` the document x axis runs to the left. */
  origin: { x: number; y: number };
  mirrored: boolean;
  /** Drawing area inside the frame, paper millimetres. */
  area: DrawingBox;
}

export interface DrillTableRow {
  /** Finished hole diameter in millimetres. */
  diameter: number;
  plated: boolean;
  slot: boolean;
  count: number;
  pads: number;
  vias: number;
  holes: number;
}

export interface DrawingResult {
  kind: 'schematic' | 'pcb';
  pages: DrawingPage[];
  warnings: string[];
  /** Board drawings: the holes listed in the drill table. */
  drills?: DrillTableRow[];
  /** Board drawings: the layers drawn, in drawing order. */
  layers?: PcbLayerId[];
}

export interface DrawingDescription {
  sheets: Array<{ id: string; name: string; symbols: number }>;
  layers: Array<{ id: PcbLayerId; name: string; kind: LayerKind; defaultOn: boolean }>;
  /** Size of the board outline in millimetres, null without an outline. */
  board: { width: number; height: number; thickness: number } | null;
  footprints: number;
  tracks: number;
  vias: number;
  holes: number;
}

/* ------------------------------------------------------------------ */
/* Themes                                                              */
/* ------------------------------------------------------------------ */

const NONE = 'rgba(0,0,0,0)';
const INK = '#000000';
const PAPER = '#ffffff';
const FONT = 'Segoe UI, Arial, Helvetica, sans-serif';

function schematicTheme(mode: 'color' | 'monochrome'): EdaTheme {
  const base: EdaTheme = { ...DARK_THEME, background: NONE, surface: NONE, gridMinor: NONE, gridMajor: NONE, sheetBorder: NONE, selection: INK, hover: INK, accent: INK };
  if (mode === 'monochrome') {
    return {
      ...base,
      text: INK,
      textMuted: INK,
      error: INK,
      warning: INK,
      symbolStroke: INK,
      symbolFill: NONE,
      pin: INK,
      pinText: INK,
      wire: INK,
      junction: INK,
      label: INK,
      power: INK,
      reference: INK,
      value: INK,
      noConnect: INK,
    };
  }
  return {
    ...base,
    text: '#1a1a1a',
    textMuted: '#4a4a4a',
    error: '#c0262d',
    warning: '#b8860b',
    symbolStroke: '#7a1c1c',
    symbolFill: '#fff8e1',
    pin: '#7a1c1c',
    pinText: '#3c5a78',
    wire: '#006b35',
    junction: '#006b35',
    label: '#7a4a00',
    power: '#a8320a',
    reference: '#0f3a66',
    value: '#0f3a66',
    noConnect: '#1f3fa0',
  };
}

/** Print colours of the layers (the editor colours are made for a dark screen). */
const PRINT_LAYER_COLORS: Record<PcbLayerId, string> = {
  top_copper: '#c43c32',
  inner1_copper: '#b08a00',
  inner2_copper: '#2e8b57',
  bottom_copper: '#2f5fbf',
  top_mask: '#7a3a8a',
  bottom_mask: '#3a6a8a',
  top_silk: '#262626',
  bottom_silk: '#5b4a8a',
  top_paste: '#7f7f7f',
  bottom_paste: '#6b7580',
  outline: '#000000',
  mechanical: '#5a5a5a',
  top_courtyard: '#8a5ac0',
  bottom_courtyard: '#5a6ac0',
};

type PcbPass = 'board' | 'layer' | 'pads';

function pcbTheme(mode: 'color' | 'monochrome', pass: PcbPass, padNumbers: boolean): EdaTheme {
  const mono = mode === 'monochrome';
  const pads = pass === 'pads';
  return {
    ...DARK_THEME,
    // Used by the renderer for the numbers on surface-mount pads (light on copper).
    background: pads && padNumbers ? PAPER : NONE,
    surface: NONE,
    gridMinor: NONE,
    gridMajor: NONE,
    sheetBorder: NONE,
    selection: NONE,
    hover: NONE,
    accent: NONE,
    error: NONE,
    warning: NONE,
    ratsnest: NONE,
    measure: NONE,
    boardFill: pass === 'board' && !mono ? '#f2efe2' : NONE,
    boardEdge: NONE,
    padThroughHole: pads ? (mono ? INK : '#b07d10') : NONE,
    via: pads ? (mono ? INK : '#707070') : NONE,
    drill: pads ? PAPER : NONE,
    // Numbers on through-hole pads are written on the copper ring.
    text: pads && padNumbers ? (mono ? PAPER : INK) : NONE,
    textMuted: pads ? (mono ? INK : '#444444') : NONE,
  };
}

function layerViewState(visibleLayer: PcbLayerId | null, mode: 'color' | 'monochrome'): LayerViewState {
  const visible = {} as Record<PcbLayerId, boolean>;
  const colors = {} as Record<PcbLayerId, string>;
  for (const layer of LAYER_ORDER) {
    visible[layer] = layer === visibleLayer;
    colors[layer] = mode === 'monochrome' ? INK : PRINT_LAYER_COLORS[layer];
  }
  const active: CopperLayerId = visibleLayer && isCopperLayer(visibleLayer) ? visibleLayer : 'top_copper';
  return { visible, colors, active };
}

/* ------------------------------------------------------------------ */
/* Page layout                                                         */
/* ------------------------------------------------------------------ */

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const emptyBox = (): Box => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
const isEmpty = (box: Box): boolean => !(box.maxX >= box.minX && box.maxY >= box.minY);

function include(box: Box, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  box.minX = Math.min(box.minX, x);
  box.minY = Math.min(box.minY, y);
  box.maxX = Math.max(box.maxX, x);
  box.maxY = Math.max(box.maxY, y);
}

function padded(box: Box, amount: number): Box {
  return { minX: box.minX - amount, minY: box.minY - amount, maxX: box.maxX + amount, maxY: box.maxY + amount };
}

/** Space the frame keeps free inside its line, millimetres. */
const FRAME_PADDING = 3;
const TITLE_BLOCK = { width: 130, height: 28 };
const FRAME_LINE = 0.35;
/** The smallest frame and the smallest drawing area (a side) a page may have, millimetres. */
const MIN_FRAME = { width: 60, height: 40 };
const MIN_AREA = 20;

interface PageLayout {
  width: number;
  height: number;
  frame: DrawingBox;
  area: DrawingBox;
  /** Bottom strip inside the frame (title block, drill table, scale bar). */
  strip: DrawingBox | null;
  scale: number;
  fitted: boolean;
}

interface StripNeeds {
  /** Width and height of the blocks left of the title block (drill table, scale bar). */
  left: { width: number; height: number };
}

function clampMargin(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(40, value as number)) : 10;
}

function layoutPage(options: DrawingOptions, content: Box, needs: StripNeeds, maxFitScale: number, warnings: string[], t: Translate): PageLayout {
  const margin = clampMargin(options.margin);
  const titleBlock = options.titleBlock !== false;
  const contentWidth = Math.max(1, content.maxX - content.minX);
  const contentHeight = Math.max(1, content.maxY - content.minY);
  const leftBlocks = needs.left;
  const stripWidthNeeded = (titleBlock ? TITLE_BLOCK.width : 0) + (leftBlocks.width > 0 ? leftBlocks.width + 6 : 0);
  const stripHeight = titleBlock || leftBlocks.width > 0 ? Math.max(titleBlock ? TITLE_BLOCK.height : 0, leftBlocks.height) : 0;
  const requested = options.scale === undefined || options.scale === 'fit' ? 'fit' : Number(options.scale);
  if (requested !== 'fit' && !(requested > 0 && requested <= 100)) throw new Error(t('drawing.error.scale'));

  let width: number;
  let height: number;
  if ((options.paper ?? 'A4') === 'auto') {
    // A page just large enough for the drawing at its scale and the blocks of the strip, and
    // never smaller than the smallest page: a small board without a title block has a page too.
    const scale = requested === 'fit' ? 1 : requested;
    const areaWidth = Math.max(contentWidth * scale, MIN_AREA);
    const areaHeight = Math.max(contentHeight * scale, MIN_AREA);
    const frameWidth = Math.max(areaWidth + 2 * FRAME_PADDING, stripWidthNeeded + 2 * FRAME_PADDING, MIN_FRAME.width);
    const frameHeight = Math.max(areaHeight + 2 * FRAME_PADDING + (stripHeight > 0 ? stripHeight + FRAME_PADDING : 0), MIN_FRAME.height);
    width = Math.ceil(frameWidth + 2 * margin);
    height = Math.ceil(frameHeight + 2 * margin);
  } else {
    const paper = PAPER_SIZES[(options.paper ?? 'A4') as PaperName] ?? PAPER_SIZES.A4;
    const portrait = options.orientation === 'portrait';
    width = portrait ? paper.height : paper.width;
    height = portrait ? paper.width : paper.height;
  }

  const frame: DrawingBox = { x: margin, y: margin, width: width - 2 * margin, height: height - 2 * margin };
  if (frame.width < MIN_FRAME.width || frame.height < MIN_FRAME.height) throw new Error(t('drawing.error.paperTooSmall'));
  // The strip of the title block: blocks that do not fit beside the title block go above it.
  let stripBox: DrawingBox | null = null;
  let stripTotal = stripHeight;
  if (stripHeight > 0) {
    const inner = frame.width - 2 * FRAME_PADDING;
    if (stripWidthNeeded > inner && titleBlock && leftBlocks.width > 0) stripTotal = TITLE_BLOCK.height + leftBlocks.height + FRAME_PADDING;
    stripBox = { x: frame.x, y: frame.y + frame.height - stripTotal, width: frame.width, height: stripTotal };
  }
  const area: DrawingBox = {
    x: frame.x + FRAME_PADDING,
    y: frame.y + FRAME_PADDING,
    width: frame.width - 2 * FRAME_PADDING,
    height: frame.height - 2 * FRAME_PADDING - (stripBox ? stripTotal + FRAME_PADDING : 0),
  };
  if (area.width < MIN_AREA || area.height < MIN_AREA) throw new Error(t('drawing.error.paperTooSmall'));

  const fit = Math.min(area.width / contentWidth, area.height / contentHeight);
  let scale: number;
  let fitted = false;
  if (requested === 'fit') {
    scale = Math.min(fit, maxFitScale);
    fitted = true;
  } else if (requested > fit * (1 + 1e-9)) {
    warnings.push(t('drawing.warning.scaleReduced', { requested: scaleLabel(requested, options.locale), used: scaleLabel(fit, options.locale) }));
    scale = fit;
    fitted = true;
  } else {
    scale = requested;
  }
  return { width, height, frame, area, strip: stripBox, scale, fitted };
}

/** "1:1", "2:1", "1:2,5" (Turkish decimal comma). */
export function scaleLabel(scale: number, locale: string | undefined): string {
  if (Math.abs(scale - 1) < 1e-6) return '1:1';
  if (scale > 1) return `${formatDecimal(scale, locale, 2)}:1`;
  return `1:${formatDecimal(1 / scale, locale, 2)}`;
}

type Translate = (key: string, params?: MessageParams) => string;

/* ------------------------------------------------------------------ */
/* Frame, title block, tables (paper millimetres → SVG units)          */
/* ------------------------------------------------------------------ */

const u = (mm: number): string => svgNumber(mm * UNITS_PER_MM);

function text(x: number, y: number, size: number, content: string, options: { anchor?: 'start' | 'middle' | 'end'; bold?: boolean; color?: string } = {}): string {
  return `<text x="${u(x)}" y="${u(y)}" font-size="${u(size)}" font-family="${FONT}"${options.bold ? ' font-weight="bold"' : ''}${options.anchor && options.anchor !== 'start' ? ` text-anchor="${options.anchor}"` : ''} fill="${options.color ?? INK}">${escapeXml(content)}</text>`;
}

function line(x1: number, y1: number, x2: number, y2: number, width = 0.25, color = INK): string {
  return `<path d="M${u(x1)} ${u(y1)} L${u(x2)} ${u(y2)}" fill="none" stroke="${color}" stroke-width="${u(width)}"/>`;
}

function rect(box: DrawingBox, width = 0.25, color = INK): string {
  return `<rect x="${u(box.x)}" y="${u(box.y)}" width="${u(box.width)}" height="${u(box.height)}" fill="none" stroke="${color}" stroke-width="${u(width)}"/>`;
}

/** Text that fits a width: shortened with "…" (an estimate of the glyph widths, generous). */
function fitText(content: string, width: number, size: number): string {
  const capacity = Math.floor(width / (size * 0.56));
  return content.length <= capacity ? content : `${content.slice(0, Math.max(1, capacity - 1))}…`;
}

interface TitleBlockInfo {
  title: string;
  drawing: string;
  details: string;
  scale: string;
  paper: string;
  date: string;
  page: string;
  /** Black and white: the secondary line is black too. */
  monochrome: boolean;
}

function titleBlockMarkup(layout: PageLayout, info: TitleBlockInfo, t: Translate, prefix: string): string {
  const box: DrawingBox = {
    x: layout.frame.x + layout.frame.width - TITLE_BLOCK.width,
    y: layout.frame.y + layout.frame.height - TITLE_BLOCK.height,
    width: TITLE_BLOCK.width,
    height: TITLE_BLOCK.height,
  };
  const { x, y, width } = box;
  const rows = [y + 9, y + 15, y + 21];
  const cells = [x + 42, x + 66, x + 92, x + 112];
  const parts = [
    `<g id="${prefix}-title-block" data-role="title-block">`,
    `<rect x="${u(box.x)}" y="${u(box.y)}" width="${u(box.width)}" height="${u(box.height)}" fill="${PAPER}" stroke="${INK}" stroke-width="${u(0.35)}"/>`,
    ...rows.map((rowY) => line(x, rowY, x + width, rowY)),
    ...cells.map((cellX) => line(cellX, rows[2] as number, cellX, y + TITLE_BLOCK.height)),
    text(x + 2, y + 6.6, 4.4, fitText(info.title, width - 4, 4.4), { bold: true }),
    text(x + 2, y + 13.2, 2.9, fitText(info.drawing, width - 4, 2.9)),
    text(x + 2, y + 19.1, 2.4, fitText(info.details, width - 4, 2.4), { color: info.monochrome ? INK : '#333333' }),
    text(x + 2, y + 25.4, 2.4, fitText(`${t('drawing.scale')} ${info.scale}`, 39, 2.4)),
    text(cells[0] + 2, y + 25.4, 2.4, fitText(info.paper, 21, 2.4)),
    text(cells[1] + 2, y + 25.4, 2.4, fitText(info.date, 23, 2.4)),
    text(cells[2] + 2, y + 25.4, 2.4, fitText(info.page, 17, 2.4)),
    text(cells[3] + 2, y + 25.4, 2.4, 'Arc Labs'),
    '</g>',
  ];
  return parts.join('\n');
}

function frameMarkup(layout: PageLayout, prefix: string): string {
  return `<g id="${prefix}-frame" data-role="frame">${rect(layout.frame, FRAME_LINE)}</g>`;
}

const DRILL_COLUMNS = [16, 26, 12, 34];
const DRILL_TABLE_WIDTH = DRILL_COLUMNS.reduce((sum, value) => sum + value, 0);
const DRILL_ROW = 4.5;

function drillTableHeight(rows: readonly DrillTableRow[]): number {
  return rows.length === 0 ? 0 : 5 + DRILL_ROW * (rows.length + 2);
}

function drillTableMarkup(rows: readonly DrillTableRow[], at: { x: number; y: number }, t: Translate, locale: string, prefix: string): string {
  const { x, y } = at;
  const height = drillTableHeight(rows);
  const parts = [`<g id="${prefix}-drill-table" data-role="drill-table">`];
  parts.push(`<rect x="${u(x)}" y="${u(y)}" width="${u(DRILL_TABLE_WIDTH)}" height="${u(height)}" fill="${PAPER}" stroke="${INK}" stroke-width="${u(0.3)}"/>`);
  parts.push(text(x + 2, y + 3.7, 2.8, t('drawing.drill.title'), { bold: true }));
  let rowY = y + 5;
  const columnX = DRILL_COLUMNS.reduce<number[]>((list, columnWidth, index) => [...list, (list[index] as number) + columnWidth], [x]);
  const writeRow = (cells: string[], bold: boolean): void => {
    parts.push(line(x, rowY, x + DRILL_TABLE_WIDTH, rowY, 0.2));
    cells.forEach((cell, index) => {
      if (cell === '') return;
      const right = index === 0 || index === 2;
      const cellX = right ? (columnX[index + 1] as number) - 1.5 : (columnX[index] as number) + 1.5;
      parts.push(text(cellX, rowY + 3.3, 2.3, fitText(cell, (DRILL_COLUMNS[index] as number) - 3, 2.3), { anchor: right ? 'end' : 'start', bold }));
    });
    rowY += DRILL_ROW;
  };
  writeRow([t('drawing.drill.diameter'), t('drawing.drill.kind'), t('drawing.drill.count'), t('drawing.drill.source')], true);
  for (const row of rows) {
    const kind = `${t(row.plated ? 'drawing.drill.plated' : 'drawing.drill.nonPlated')}${row.slot ? ` · ${t('drawing.drill.slot')}` : ''}`;
    const sources = [
      row.pads > 0 ? t('drawing.drill.pads', { count: row.pads }) : '',
      row.vias > 0 ? t('drawing.drill.vias', { count: row.vias }) : '',
      row.holes > 0 ? t('drawing.drill.holes', { count: row.holes }) : '',
    ].filter(Boolean);
    writeRow([formatDecimal(row.diameter, locale, 3), kind, String(row.count), sources.join(' · ')], false);
  }
  writeRow([t('drawing.drill.total'), '', String(rows.reduce((sum, row) => sum + row.count, 0)), ''], true);
  for (const columnEdge of columnX.slice(1, -1)) parts.push(line(columnEdge, y + 5, columnEdge, y + height, 0.2));
  parts.push('</g>');
  return parts.join('\n');
}

/** A bar of 10 document millimetres (or 1, 5, 50 to suit the scale) to check the scale of a print. */
function scaleBarMarkup(scale: number, at: { x: number; y: number }, locale: string, prefix: string): { markup: string; width: number } {
  const lengths = [1, 2, 5, 10, 20, 50, 100];
  const length = lengths.find((candidate) => candidate * scale >= 15) ?? 100;
  const paperLength = length * scale;
  const { x, y } = at;
  const parts = [`<g id="${prefix}-scale-bar" data-role="scale-bar" data-length-mm="${length}">`];
  parts.push(`<rect x="${u(x)}" y="${u(y)}" width="${u(paperLength / 2)}" height="${u(1.2)}" fill="${INK}"/>`);
  parts.push(`<rect x="${u(x + paperLength / 2)}" y="${u(y)}" width="${u(paperLength / 2)}" height="${u(1.2)}" fill="${PAPER}" stroke="${INK}" stroke-width="${u(0.15)}"/>`);
  parts.push(line(x, y - 1, x, y + 2.2, 0.2), line(x + paperLength, y - 1, x + paperLength, y + 2.2, 0.2));
  parts.push(text(x + paperLength / 2, y + 5, 2.3, `${formatDecimal(length, locale)} mm`, { anchor: 'middle' }));
  parts.push('</g>');
  return { markup: parts.join('\n'), width: paperLength };
}

function svgDocument(layout: PageLayout, body: string, meta: { title: string; description: string; kind: string; scale: number }): string {
  const width = layout.width * UNITS_PER_MM;
  const height = layout.height * UNITS_PER_MM;
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${svgNumber(layout.width)}mm" height="${svgNumber(layout.height)}mm" viewBox="0 0 ${svgNumber(width)} ${svgNumber(height)}" data-drawing="${meta.kind}" data-scale="${meta.scale}" data-generator="Arc Labs pcb-schematic ${MODULE_VERSION}">`,
    `<title>${escapeXml(meta.title)}</title>`,
    `<desc>${escapeXml(meta.description)}</desc>`,
    `<rect x="0" y="0" width="${svgNumber(width)}" height="${svgNumber(height)}" fill="${PAPER}" data-role="paper"/>`,
    body,
    '</svg>',
    '',
  ].join('\n');
}

function clipDefinition(prefix: string, area: DrawingBox): string {
  return `<defs><clipPath id="${prefix}-area"><rect x="${u(area.x)}" y="${u(area.y)}" width="${u(area.width)}" height="${u(area.height)}"/></clipPath></defs>`;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function paperLabel(options: DrawingOptions, layout: PageLayout, t: Translate, locale: string): string {
  const paper = options.paper ?? 'A4';
  if (paper === 'auto') return `${formatDecimal(layout.width, locale, 1)} × ${formatDecimal(layout.height, locale, 1)} mm`;
  return `${paper} ${t(options.orientation === 'portrait' ? 'drawing.portrait' : 'drawing.landscape')}`;
}

/* ------------------------------------------------------------------ */
/* Schematic                                                           */
/* ------------------------------------------------------------------ */

/** The part of a sheet that holds something, with room for the texts beside the symbols. */
export function sheetContentBounds(project: Project, sheet: SchematicSheet, symbols: SymbolLibrary): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const box = emptyBox();
  const components = new Map(project.components.map((component) => [component.id, component]));
  for (const symbol of sheet.symbols) {
    const unit = symbols.getSymbol(symbol.symbolId)?.units[symbol.unit];
    if (!unit) {
      include(box, symbol.x - 6, symbol.y - 6);
      include(box, symbol.x + 6, symbol.y + 6);
      continue;
    }
    const bounds = placedBounds(symbol, unit, false);
    const component = components.get(symbol.componentId);
    const label = Math.max(component?.reference.length ?? 2, component?.value.length ?? 0) * 1.8 * 0.62 + 1.5;
    include(box, bounds.minX - label, bounds.minY - 3.5);
    include(box, bounds.maxX + label, bounds.maxY + 3.5);
  }
  const index = indexSheet(sheet, symbols);
  for (const wire of sheet.wires) {
    for (const point of wirePolyline(index, wire) ?? []) include(box, point.x, point.y);
  }
  for (const junction of sheet.junctions) {
    include(box, junction.x - 1, junction.y - 1);
    include(box, junction.x + 1, junction.y + 1);
  }
  for (const port of sheet.powerPorts) {
    const reach = 6.5 + port.netName.length * 0.5;
    include(box, port.x - reach, port.y - reach);
    include(box, port.x + reach, port.y + reach);
  }
  for (const label of sheet.labels) {
    include(box, label.x - 1, label.y - 3);
    include(box, label.x + 2 + (label.name.length + 2) * 1.7 * 0.62, label.y + 1);
  }
  for (const note of sheet.texts) {
    const lines = note.text.split('\n');
    const longest = Math.max(...lines.map((entry) => entry.length));
    include(box, note.x - 0.5, note.y - note.size);
    include(box, note.x + longest * note.size * 0.62, note.y + lines.length * note.size * 1.3);
  }
  return isEmpty(box) ? null : box;
}

export function exportSchematicDrawing(project: Project, symbols: SymbolLibrary, options: SchematicDrawingOptions = {}): DrawingResult {
  const locale = options.locale ?? 'tr';
  const t: Translate = (key, params) => translate(key, params, locale);
  const warnings: string[] = [];
  const sheets = project.schematic.sheets.filter((sheet) => !options.sheetIds || options.sheetIds.includes(sheet.id));
  if (sheets.length === 0) throw new Error(t('drawing.error.noSheets'));
  const theme = schematicTheme(options.colorMode ?? 'color');
  const date = options.date ?? today();
  const title = (options.title ?? project.name).trim() || project.name;
  const pages = sheets.map((sheet, index): DrawingPage => {
    const prefix = `p${index + 1}`;
    const found = sheetContentBounds(project, sheet, symbols);
    if (!found) warnings.push(t('drawing.warning.emptySheet', { sheet: sheet.name }));
    const content = padded(found ?? { minX: 0, minY: 0, maxX: sheet.width, maxY: sheet.height }, 2);
    const layout = layoutPage(options, content, { left: { width: 0, height: 0 } }, 2, warnings, t);
    const scale = layout.scale;
    const contentWidth = content.maxX - content.minX;
    const contentHeight = content.maxY - content.minY;
    const origin = {
      x: layout.area.x + (layout.area.width - contentWidth * scale) / 2 - content.minX * scale,
      y: layout.area.y + (layout.area.height - contentHeight * scale) / 2 - content.minY * scale,
    };
    const width = layout.width * UNITS_PER_MM;
    const height = layout.height * UNITS_PER_MM;
    const canvas = new SvgCanvas({ width, height, ignoreFullCanvasFill: true });
    canvas.raw(clipDefinition(prefix, layout.area));
    canvas.beginGroup({ id: `${prefix}-drawing`, 'clip-path': `url(#${prefix}-area)`, 'data-role': 'drawing' });
    canvas.beginGroup({ id: `${prefix}-sheet`, 'data-sheet': sheet.id });
    renderSheet(canvas, project, sheet, symbols, {
      view: { scale: UNITS_PER_MM * scale, offsetX: UNITS_PER_MM * origin.x, offsetY: UNITS_PER_MM * origin.y },
      width,
      height,
      pixelRatio: 1,
      theme,
      selection: new Set(),
      showGrid: false,
      gridSize: 0,
    });
    canvas.endGroup();
    canvas.endGroup();
    canvas.raw(frameMarkup(layout, prefix));
    const pageLabel = t('drawing.page', { page: index + 1, pages: sheets.length });
    if (options.titleBlock !== false) {
      const counts = t('drawing.schematicDetails', { symbols: sheet.symbols.length, nets: project.nets.length });
      canvas.raw(
        titleBlockMarkup(
          layout,
          {
            title,
            drawing: `${t('drawing.schematic')} — ${sheet.name}`,
            details: counts,
            scale: `${scaleLabel(scale, locale)}${layout.fitted ? ` (${t('drawing.fitted')})` : ''}`,
            paper: paperLabel(options, layout, t, locale),
            date,
            page: pageLabel,
            monochrome: options.colorMode === 'monochrome',
          },
          t,
          prefix,
        ),
      );
    }
    const svg = svgDocument(layout, canvas.content(), { title: `${title} — ${sheet.name}`, description: `${t('drawing.schematic')} · ${pageLabel} · ${scaleLabel(scale, locale)}`, kind: 'schematic', scale });
    return { name: sheet.name, svg, width: layout.width, height: layout.height, scale, origin, mirrored: false, area: layout.area };
  });
  return { kind: 'schematic', pages, warnings };
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

/** Holes of the board grouped by size and kind, from the flattened board (as the Excellon export). */
export function drillTable(flat: FlatPcb): DrillTableRow[] {
  const rows = new Map<string, DrillTableRow>();
  for (const item of flat.items) {
    if (item.kind === 'track' || item.kind === 'zone' || !item.drill) continue;
    const diameter = Math.round(item.drill.diameter / 1000) / 1000;
    const slot = item.drill.slot !== undefined;
    const key = `${diameter}|${item.drill.plated}|${slot}`;
    const row = rows.get(key) ?? { diameter, plated: item.drill.plated, slot, count: 0, pads: 0, vias: 0, holes: 0 };
    row.count += 1;
    if (item.kind === 'pad') row.pads += 1;
    else if (item.kind === 'via') row.vias += 1;
    else row.holes += 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.diameter - b.diameter || Number(b.plated) - Number(a.plated) || Number(a.slot) - Number(b.slot));
}

function defaultPcbLayers(project: Project): PcbLayerId[] {
  const available = layersForStackup(project.pcb.stackup);
  const bottomParts = project.pcb.footprints.some((footprint) => footprint.side === 'bottom');
  return available.filter((layer) => {
    const kind = LAYERS[layer].kind;
    if (kind === 'copper' || kind === 'outline') return true;
    if (layer === 'top_silk') return true;
    return layer === 'bottom_silk' && bottomParts;
  });
}

const NM_PER_MM = 1e6;

function strokesBox(strokes: readonly Stroke[], box: Box): void {
  for (const stroke of strokes) {
    include(box, Math.min(stroke.x1, stroke.x2) - stroke.width / 2, Math.min(stroke.y1, stroke.y2) - stroke.width / 2);
    include(box, Math.max(stroke.x1, stroke.x2) + stroke.width / 2, Math.max(stroke.y1, stroke.y2) + stroke.width / 2);
  }
}

/** Drawing order: the far side first, so the side the drawing is seen from lies on top. */
function drawingOrder(layers: readonly PcbLayerId[], mirrored: boolean): PcbLayerId[] {
  const near = mirrored ? 'bottom' : 'top';
  const rank = (layer: PcbLayerId): number => {
    const info = LAYERS[layer];
    const sideRank = info.side === near ? 2 : info.side === 'inner' || info.side === 'both' ? 1 : 0;
    const kindRank: Record<LayerKind, number> = { copper: 0, mask: 1, paste: 2, silk: 4, courtyard: 5, mechanical: 6, outline: 7 };
    // Copper of the far side, then inner, then near; graphics above all copper.
    if (info.kind === 'copper') {
      const copperIndex = ['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper'].indexOf(layer);
      return mirrored ? copperIndex : 3 - copperIndex;
    }
    return 10 + kindRank[info.kind] * 3 + sideRank;
  };
  return [...layers].sort((a, b) => rank(a) - rank(b));
}

/** Boards whose zone fills were computed again for a drawing: a preview that is drawn again finds them here. */
const refilled = new WeakMap<Project, Project>();

/**
 * The board with zone fills that are up to date, as the manufacturing export uses it: the copper
 * of a drawing is the copper that is checked and exported. The project that was given is not
 * changed; a board whose fills are fresh is returned as it is.
 */
function withFreshZoneFills(project: Project, footprints: FootprintLibrary, symbols: SymbolLibrary): { project: Project; regenerated: boolean } {
  if (project.pcb.zones.length === 0 || !hasStaleZones(project, footprints, symbols)) return { project, regenerated: false };
  let fresh = refilled.get(project);
  if (!fresh) {
    const outcome = fillZonesSync(project, footprints, symbols);
    fresh = applyCommand(project, buildZoneFillCommand(project, outcome.fills)).project;
    refilled.set(project, fresh);
  }
  return { project: fresh, regenerated: true };
}

export function exportPcbDrawing(source: Project, footprints: FootprintLibrary, symbols: SymbolLibrary, options: PcbDrawingOptions = {}): DrawingResult {
  const locale = options.locale ?? 'tr';
  const t: Translate = (key, params) => translate(key, params, locale);
  const warnings: string[] = [];
  const mode = options.colorMode ?? 'color';
  const mirrored = options.mirror === true;
  const padNumbers = options.padNumbers !== false;
  const available = layersForStackup(source.pcb.stackup);
  const requested = options.layers ?? defaultPcbLayers(source);
  const unknown = requested.filter((layer) => !available.includes(layer));
  if (unknown.length > 0) warnings.push(t('drawing.warning.layersSkipped', { layers: unknown.map((layer) => t(LAYERS[layer]?.nameKey ?? layer)).join(', ') }));
  const layers = drawingOrder(requested.filter((layer) => available.includes(layer)), mirrored);
  if (layers.length === 0) throw new Error(t('drawing.error.noLayers'));

  // Zones of the layers that are drawn are drawn from fresh fills (on a copy of the board).
  const zonesDrawn = source.pcb.zones.some((zone) => layers.includes(zone.layer));
  const { project, regenerated } = zonesDrawn ? withFreshZoneFills(source, footprints, symbols) : { project: source, regenerated: false };
  if (regenerated) warnings.push(t('drawing.warning.zonesRefilled'));

  const flat = flattenPcb(project, footprints, symbols);
  const content = emptyBox();
  if (flat.boardBBox) {
    include(content, flat.boardBBox.minX / NM_PER_MM, flat.boardBBox.minY / NM_PER_MM);
    include(content, flat.boardBBox.maxX / NM_PER_MM, flat.boardBBox.maxY / NM_PER_MM);
  }
  for (const item of flat.items) {
    include(content, item.bbox.minX / NM_PER_MM, item.bbox.minY / NM_PER_MM);
    include(content, item.bbox.maxX / NM_PER_MM, item.bbox.maxY / NM_PER_MM);
  }
  for (const layer of layers) {
    if (layer === 'top_silk' || layer === 'bottom_silk') strokesBox(layerStrokes(project, footprints, 'silk', layer === 'top_silk' ? 'top' : 'bottom'), content);
  }
  if (isEmpty(content)) throw new Error(t('drawing.error.emptyBoard'));
  const box = padded(content, 1.5);

  const hasCopper = layers.some((layer) => isCopperLayer(layer));
  const drills = options.drillTable === false ? [] : drillTable(flat);
  const tableHeight = drillTableHeight(drills);
  const scaleBarWidth = 40;
  const leftWidth = scaleBarWidth + (drills.length > 0 ? DRILL_TABLE_WIDTH + 6 : 0);
  const layout = layoutPage(options, box, { left: { width: leftWidth, height: Math.max(tableHeight, 12) } }, 20, warnings, t);
  const scale = layout.scale;
  const contentWidth = box.maxX - box.minX;
  const contentHeight = box.maxY - box.minY;
  const left = layout.area.x + (layout.area.width - contentWidth * scale) / 2;
  const origin = {
    x: mirrored ? left + box.maxX * scale : left - box.minX * scale,
    y: layout.area.y + (layout.area.height - contentHeight * scale) / 2 - box.minY * scale,
  };
  const width = layout.width * UNITS_PER_MM;
  const height = layout.height * UNITS_PER_MM;
  const view = { scale: UNITS_PER_MM * scale, offsetX: UNITS_PER_MM * origin.x, offsetY: UNITS_PER_MM * origin.y, flipped: mirrored };
  const canvas = new SvgCanvas({ width, height, ignoreFullCanvasFill: true });
  const prefix = 'p1';
  const draw = (pass: PcbPass, layer: PcbLayerId | null): void => {
    renderPcb(canvas, project, flat, null, footprints, {
      view,
      width,
      height,
      pixelRatio: 1,
      theme: pcbTheme(mode, pass, padNumbers),
      layers: layerViewState(layer, mode),
      selection: new Set(),
      showGrid: false,
      gridSize: 0,
      showRatsnest: false,
      // Black and white is black and white: a zone fill or a mask opening is as black as a track.
      areaStyle: mode === 'monochrome' ? 'solid' : 'tint',
    });
  };
  canvas.raw(clipDefinition(prefix, layout.area));
  canvas.beginGroup({ id: `${prefix}-drawing`, 'clip-path': `url(#${prefix}-area)`, 'data-role': 'drawing' });
  canvas.beginGroup({ id: `${prefix}-board`, 'data-layer': 'board' });
  draw('board', null);
  canvas.endGroup();
  let padsDrawn = false;
  for (const layer of layers) {
    // Plated holes and vias go through every copper layer: drawn once, above the copper.
    if (!padsDrawn && hasCopper && !isCopperLayer(layer)) {
      canvas.beginGroup({ id: `${prefix}-pads`, 'data-layer': 'pads' });
      draw('pads', null);
      canvas.endGroup();
      padsDrawn = true;
    }
    canvas.beginGroup({ id: `${prefix}-layer-${layer}`, 'data-layer': layer, 'data-name': t(LAYERS[layer].nameKey) });
    if (layer === 'mechanical') {
      const strokes = freeLayerStrokes(project, 'mechanical');
      canvas.setTransform(view.scale * (mirrored ? -1 : 1), 0, 0, view.scale, view.offsetX, view.offsetY);
      canvas.strokeStyle = mode === 'monochrome' ? INK : PRINT_LAYER_COLORS.mechanical;
      canvas.lineCap = 'round';
      for (const stroke of strokes) {
        canvas.lineWidth = Math.max(stroke.width, 0.1);
        canvas.beginPath();
        canvas.moveTo(stroke.x1, stroke.y1);
        canvas.lineTo(stroke.x2, stroke.y2);
        canvas.stroke();
      }
    } else {
      draw('layer', layer);
    }
    canvas.endGroup();
  }
  if (!padsDrawn && hasCopper) {
    canvas.beginGroup({ id: `${prefix}-pads`, 'data-layer': 'pads' });
    draw('pads', null);
    canvas.endGroup();
  }
  canvas.endGroup();
  canvas.raw(frameMarkup(layout, prefix));

  // Bottom strip: drill table and scale bar at the left, title block at the right.
  if (layout.strip) {
    const strip = layout.strip;
    // Stacked when the blocks do not fit beside the title block: the drill table goes above it.
    const stacked = layout.strip.height > Math.max(TITLE_BLOCK.height, tableHeight, 12) + 0.01;
    const left = strip.x + FRAME_PADDING;
    canvas.raw(scaleBarMarkup(scale, { x: left, y: strip.y + strip.height - 7 }, locale, prefix).markup);
    if (drills.length > 0) {
      const tableAt = stacked
        ? { x: strip.x + strip.width - DRILL_TABLE_WIDTH, y: strip.y }
        : { x: left + scaleBarWidth + 6, y: strip.y + strip.height - tableHeight };
      canvas.raw(drillTableMarkup(drills, tableAt, t, locale, prefix));
    }
  }
  const boardSize = flat.boardBBox
    ? `${formatDecimal((flat.boardBBox.maxX - flat.boardBBox.minX) / NM_PER_MM, locale, 2)} × ${formatDecimal((flat.boardBBox.maxY - flat.boardBBox.minY) / NM_PER_MM, locale, 2)} mm`
    : t('drawing.noOutline');
  if (!flat.boardBBox) warnings.push(t('drawing.warning.noOutline'));
  const viewName = t(mirrored ? 'drawing.viewBottom' : 'drawing.viewTop');
  const title = (options.title ?? project.name).trim() || project.name;
  if (options.titleBlock !== false) {
    canvas.raw(
      titleBlockMarkup(
        layout,
        {
          title,
          drawing: `${t('drawing.pcb')} — ${viewName} · ${boardSize}`,
          details: `${t('drawing.layers')}: ${LAYER_ORDER.filter((layer) => layers.includes(layer)).map((layer) => t(LAYERS[layer].nameKey)).join(', ')}`,
          scale: `${scaleLabel(scale, locale)}${layout.fitted ? ` (${t('drawing.fitted')})` : ''}`,
          paper: paperLabel(options, layout, t, locale),
          date: options.date ?? today(),
          page: t('drawing.page', { page: 1, pages: 1 }),
          monochrome: mode === 'monochrome',
        },
        t,
        prefix,
      ),
    );
  }
  const svg = svgDocument(layout, canvas.content(), { title: `${title} — ${t('drawing.pcb')}`, description: `${viewName} · ${scaleLabel(scale, locale)} · ${boardSize}`, kind: 'pcb', scale });
  return {
    kind: 'pcb',
    pages: [{ name: t('drawing.pcb'), svg, width: layout.width, height: layout.height, scale, origin, mirrored, area: layout.area }],
    warnings,
    drills,
    layers,
  };
}

/** What can be drawn: the sheets, the layers of the stackup and the size of the board. */
export function describeDrawing(project: Project, footprints: FootprintLibrary, symbols: SymbolLibrary, locale = 'tr'): DrawingDescription {
  const t: Translate = (key, params) => translate(key, params, locale);
  const defaults = new Set(defaultPcbLayers(project));
  const flat = project.pcb.footprints.length > 0 || project.pcb.board.outline.length >= 3 ? flattenPcb(project, footprints, symbols) : null;
  const box = flat?.boardBBox ?? null;
  return {
    sheets: project.schematic.sheets.map((sheet) => ({ id: sheet.id, name: sheet.name, symbols: sheet.symbols.length })),
    layers: layersForStackup(project.pcb.stackup).map((layer) => ({ id: layer, name: t(LAYERS[layer].nameKey), kind: LAYERS[layer].kind, defaultOn: defaults.has(layer) })),
    board: box ? { width: (box.maxX - box.minX) / NM_PER_MM, height: (box.maxY - box.minY) / NM_PER_MM, thickness: project.pcb.board.thickness } : null,
    footprints: project.pcb.footprints.length,
    tracks: project.pcb.tracks.length,
    vias: project.pcb.vias.length,
    holes: flat ? flat.items.filter((item) => item.kind !== 'track' && item.kind !== 'zone' && item.drill).length : 0,
  };
}
