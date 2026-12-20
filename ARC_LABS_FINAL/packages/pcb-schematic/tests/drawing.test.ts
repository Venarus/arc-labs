/**
 * Vector drawings (export/drawing): the SVG canvas the renderers draw into, the schematic and
 * the board drawings. Every SVG is read back with a small XML reader of this file, and the
 * positions in it are compared with the document: a wire ends where its pins are, the board
 * outline has the size of the board at the chosen scale, the drill table agrees with Excellon.
 */
import { describe, expect, it } from 'vitest';
import { buildExcellon, collectDrills } from '../src/export/excellon/excellon';
import { describeDrawing, drillTable, exportPcbDrawing, exportSchematicDrawing, UNITS_PER_MM, type DrawingPage } from '../src/export/drawing/drawing';
import { escapeXml, parseColor, parseFont, SvgCanvas, svgNumber } from '../src/export/drawing/svgCanvas';
import type { FabTransform } from '../src/geometry/transform';
import { flattenPcb } from '../src/pcb/flatten';
import { indexSheet, wirePolyline } from '../src/schematic/model';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { ledCircuit } from './helpers';

/* ------------------------------------------------------------------ */
/* A small XML reader: well-formedness, elements, attributes, text      */
/* ------------------------------------------------------------------ */

interface XmlElement {
  name: string;
  attributes: Record<string, string>;
  text: string;
  children: XmlElement[];
  parent: XmlElement | null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(value: string, at: number): string {
  return value.replace(/&([^;\s]*);?/g, (match, name: string) => {
    if (!match.endsWith(';')) throw new Error(`bare "&" near ${at}`);
    if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)));
    const entity = ENTITIES[name];
    if (entity === undefined) throw new Error(`unknown entity &${name}; near ${at}`);
    return entity;
  });
}

function parseXml(source: string): XmlElement {
  const document: XmlElement = { name: '#document', attributes: {}, text: '', children: [], parent: null };
  let current = document;
  let position = 0;
  const tag = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*"[^"<]*")*)\s*(\/?)>/y;
  while (position < source.length) {
    const next = source.indexOf('<', position);
    const chunk = source.slice(position, next < 0 ? source.length : next);
    if (current === document && chunk.trim() !== '') throw new Error(`text outside the root element near ${position}`);
    current.text += decode(chunk, position);
    if (next < 0) break;
    if (source.startsWith('<?', next)) {
      const end = source.indexOf('?>', next);
      if (end < 0 || next !== 0) throw new Error('misplaced or unterminated processing instruction');
      position = end + 2;
      continue;
    }
    if (source.startsWith('<!--', next)) {
      const end = source.indexOf('-->', next);
      if (end < 0) throw new Error('unterminated comment');
      position = end + 3;
      continue;
    }
    tag.lastIndex = next;
    const match = tag.exec(source);
    if (!match) throw new Error(`malformed tag near ${next}: ${source.slice(next, next + 60)}`);
    const [, closing, name, attributeText, selfClosing] = match as unknown as [string, string, string, string, string];
    if (closing) {
      if (current.name !== name) throw new Error(`</${name}> closes <${current.name}> near ${next}`);
      current = current.parent as XmlElement;
    } else {
      const attributes: Record<string, string> = {};
      for (const attribute of attributeText.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*"([^"]*)"/g)) {
        const key = attribute[1] as string;
        if (key in attributes) throw new Error(`duplicate attribute ${key} near ${next}`);
        attributes[key] = decode(attribute[2] as string, next);
      }
      const element: XmlElement = { name, attributes, text: '', children: [], parent: current };
      if (current === document && document.children.length > 0) throw new Error('second root element');
      current.children.push(element);
      if (!selfClosing) current = element;
    }
    position = tag.lastIndex;
  }
  if (current !== document) throw new Error(`<${current.name}> is not closed`);
  if (document.children.length !== 1) throw new Error('no root element');
  return document.children[0] as XmlElement;
}

function all(root: XmlElement, predicate: (element: XmlElement) => boolean = () => true): XmlElement[] {
  const found: XmlElement[] = [];
  const visit = (element: XmlElement): void => {
    if (predicate(element)) found.push(element);
    element.children.forEach(visit);
  };
  visit(root);
  return found;
}

const byId = (root: XmlElement, id: string): XmlElement | undefined => all(root, (element) => element.attributes.id === id)[0];
const texts = (root: XmlElement): string[] => all(root, (element) => element.name === 'text').map((element) => element.text);

/** Points of the "M x y" / "L x y" commands of a path. */
function pathPoints(d: string): Array<{ command: string; x: number; y: number }> {
  return [...d.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)].map((match) => ({ command: match[1] as string, x: Number(match[2]), y: Number(match[3]) }));
}

function boxOf(points: ReadonlyArray<{ x: number; y: number }>): { minX: number; minY: number; maxX: number; maxY: number } {
  return {
    minX: Math.min(...points.map((point) => point.x)),
    minY: Math.min(...points.map((point) => point.y)),
    maxX: Math.max(...points.map((point) => point.x)),
    maxY: Math.max(...points.map((point) => point.y)),
  };
}

/** Document millimetres → SVG units of a page. */
function toPage(page: DrawingPage, x: number, y: number): { x: number; y: number } {
  const sign = page.mirrored ? -1 : 1;
  return { x: (page.origin.x + sign * x * page.scale) * UNITS_PER_MM, y: (page.origin.y + y * page.scale) * UNITS_PER_MM };
}

const close = (a: number, b: number, tolerance = 0.011): boolean => Math.abs(a - b) <= tolerance;

/* ------------------------------------------------------------------ */
/* SvgCanvas                                                           */
/* ------------------------------------------------------------------ */

describe('the SVG canvas', () => {
  const surface = (): SvgCanvas => new SvgCanvas({ width: 1000, height: 800 });

  it('transforms points like a canvas and scales the line width with the matrix', () => {
    const canvas = surface();
    canvas.setTransform(2, 0, 0, 2, 10, 20);
    canvas.lineWidth = 0.5;
    canvas.strokeStyle = '#123456';
    canvas.beginPath();
    canvas.moveTo(1, 1);
    canvas.lineTo(3, 1);
    canvas.stroke();
    const [path] = all(parseXml(`<g>${canvas.content()}</g>`), (element) => element.name === 'path');
    expect(path?.attributes.d).toBe('M12 22 L16 22');
    expect(path?.attributes['stroke-width']).toBe('1');
    expect(path?.attributes.stroke).toBe('#123456');
    expect(path?.attributes.fill).toBe('none');
  });

  it('composes translate, rotate and scale in the order of the calls; save and restore keep the state', () => {
    const canvas = surface();
    canvas.translate(100, 100);
    canvas.save();
    canvas.rotate(Math.PI / 2);
    canvas.scale(10, 10);
    canvas.fillStyle = '#ff0000';
    canvas.beginPath();
    canvas.moveTo(1, 0);
    canvas.lineTo(0, 1);
    canvas.fill();
    canvas.restore();
    canvas.beginPath();
    canvas.moveTo(1, 0);
    canvas.stroke();
    const paths = all(parseXml(`<g>${canvas.content()}</g>`), (element) => element.name === 'path');
    // (1, 0) turned a quarter to (0, 10), (0, 1) to (-10, 0), then shifted by (100, 100).
    expect(paths[0]?.attributes.d).toBe('M100 110 L90 100');
    expect(paths[0]?.attributes.fill).toBe('#ff0000');
    // After restore: the rotation and scale are gone, the colour is the default black again.
    expect(paths[1]?.attributes.d).toBe('M101 100');
    expect(paths[1]?.attributes.stroke).toBe('#000000');
  });

  it('writes arcs as SVG arcs with the sweep of the canvas; a mirror reverses it, a full circle is two halves', () => {
    const canvas = surface();
    canvas.setTransform(10, 0, 0, 10, 0, 0);
    canvas.beginPath();
    canvas.arc(0, 0, 1, 0, Math.PI / 2);
    canvas.stroke();
    canvas.beginPath();
    canvas.arc(0, 0, 1, 0, Math.PI / 2, true);
    canvas.stroke();
    canvas.setTransform(-10, 0, 0, 10, 0, 0);
    canvas.beginPath();
    canvas.arc(0, 0, 1, 0, Math.PI / 2);
    canvas.stroke();
    canvas.setTransform(1, 0, 0, 1, 0, 0);
    canvas.beginPath();
    canvas.arc(50, 50, 5, 0, Math.PI * 2);
    canvas.fill();
    const paths = all(parseXml(`<g>${canvas.content()}</g>`), (element) => element.name === 'path').map((element) => element.attributes.d);
    expect(paths[0]).toBe('M10 0 A10 10 0 0 1 0 10');
    // Anticlockwise from 0 to 90°: three quarters of the circle the other way round.
    expect(paths[1]).toBe('M10 0 A10 10 0 1 0 0 10');
    expect(paths[2]).toBe('M-10 0 A10 10 0 0 0 0 10');
    expect(paths[3]).toBe('M55 50 A5 5 0 0 1 45 50 A5 5 0 0 1 55 50');
  });

  it('writes rectangles, fill rules, transparency, dashes and line styles', () => {
    const canvas = surface();
    canvas.fillStyle = 'rgba(255, 0, 0, 0.5)';
    canvas.globalAlpha = 0.5;
    canvas.fillRect(1, 2, 3, 4);
    canvas.globalAlpha = 1;
    canvas.fillStyle = 'rgba(0,0,0,0)';
    canvas.fillRect(0, 0, 10, 10);
    canvas.fillStyle = '#0f0';
    canvas.beginPath();
    canvas.rect(0, 0, 10, 10);
    canvas.rect(2, 2, 6, 6);
    canvas.fill('evenodd');
    canvas.setTransform(2, 0, 0, 2, 0, 0);
    canvas.setLineDash([1, 2]);
    canvas.lineCap = 'round';
    canvas.lineJoin = 'round';
    canvas.strokeRect(0, 0, 5, 5);
    const elements = parseXml(`<g>${canvas.content()}</g>`).children;
    expect(elements.map((element) => element.name)).toEqual(['rect', 'path', 'rect']);
    expect(elements[0]?.attributes).toMatchObject({ x: '1', y: '2', width: '3', height: '4', fill: '#ff0000', 'fill-opacity': '0.25' });
    expect(elements[1]?.attributes['fill-rule']).toBe('evenodd');
    expect(elements[1]?.attributes.d).toBe('M0 0 L10 0 L10 10 L0 10 Z M2 2 L8 2 L8 8 L2 8 Z');
    expect(elements[2]?.attributes).toMatchObject({ width: '10', 'stroke-dasharray': '2 4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    expect(canvas.stats.skippedTransparent).toBe(1);
  });

  it('leaves out the background fill of the whole surface when asked to', () => {
    const canvas = new SvgCanvas({ width: 100, height: 50, ignoreFullCanvasFill: true });
    canvas.fillStyle = '#ffffff';
    canvas.fillRect(0, 0, 100, 50);
    canvas.fillRect(10, 10, 5, 5);
    expect(all(parseXml(`<g>${canvas.content()}</g>`), (element) => element.name === 'rect')).toHaveLength(1);
  });

  it('keeps text as text: alignment, baseline, rotation and escaping', () => {
    const canvas = surface();
    canvas.setTransform(10, 0, 0, 10, 0, 0);
    canvas.font = '2px "Segoe UI", sans-serif';
    canvas.textAlign = 'center';
    canvas.textBaseline = 'alphabetic';
    canvas.fillStyle = '#333333';
    canvas.fillText('R1 <&> "330"', 5, 5);
    canvas.translate(10, 10);
    canvas.rotate(-Math.PI / 2);
    canvas.textAlign = 'left';
    canvas.textBaseline = 'middle';
    canvas.fillText('NET', 0, 0);
    const [upright, turned] = all(parseXml(`<g>${canvas.content()}</g>`), (element) => element.name === 'text');
    expect(upright?.attributes).toMatchObject({ x: '50', y: '50', 'font-size': '20', 'text-anchor': 'middle', fill: '#333333', 'font-family': '"Segoe UI", sans-serif' });
    expect(upright?.text).toBe('R1 <&> "330"');
    expect(turned?.attributes.transform).toBe('matrix(0 -10 10 0 100 100)');
    expect(turned?.attributes['font-size']).toBe('2');
    expect(Number(turned?.attributes.y)).toBeCloseTo(0.64, 5);
    expect(turned?.text).toBe('NET');
  });

  it('reads colours and fonts as the renderers write them', () => {
    expect(parseColor('#abc')).toEqual({ color: '#aabbcc', alpha: 1 });
    expect(parseColor('#11223380').alpha).toBeCloseTo(0.502, 3);
    expect(parseColor('rgba(200,100,50,0.42)')).toEqual({ color: '#c86432', alpha: 0.42 });
    expect(parseColor('transparent').alpha).toBe(0);
    expect(parseFont('bold 1.8px "Segoe UI", system-ui')).toEqual({ size: 1.8, family: '"Segoe UI", system-ui', weight: 'bold', style: null });
    expect(svgNumber(-0.001)).toBe('0');
    expect(svgNumber(1.006)).toBe('1.01');
    expect(svgNumber(12.344)).toBe('12.34');
    expect(escapeXml('a\u0001<b>&"')).toBe('a&lt;b&gt;&amp;&quot;');
  });
});

/* ------------------------------------------------------------------ */
/* Schematic                                                           */
/* ------------------------------------------------------------------ */

describe('schematic drawing', () => {
  const builder = ledCircuit('dwg');
  const project = builder.project;
  const sheet = project.schematic.sheets[0];
  if (!sheet) throw new Error('the test circuit has no sheet');

  it('is a well-formed A4 page with frame, title block and every symbol, value, port and label', () => {
    const result = exportSchematicDrawing(project, builder.symbols, { date: '2026-12-20', locale: 'tr' });
    expect(result.warnings).toEqual([]);
    expect(result.pages).toHaveLength(1);
    const page = result.pages[0] as DrawingPage;
    expect([page.width, page.height]).toEqual([297, 210]);
    const svg = parseXml(page.svg);
    expect(svg.name).toBe('svg');
    expect(svg.attributes).toMatchObject({ width: '297mm', height: '210mm', viewBox: '0 0 5940 4200', xmlns: 'http://www.w3.org/2000/svg', 'data-drawing': 'schematic' });
    expect(byId(svg, 'p1-frame')).toBeDefined();
    expect(byId(svg, 'p1-title-block')).toBeDefined();
    expect(all(svg, (element) => element.name === 'clipPath')).toHaveLength(1);
    const words = texts(svg);
    for (const expected of ['J1', 'R1', 'D1', '330', '+5V', 'Test LED', 'Şematik — Sayfa 1', '2026-12-20', 'Sayfa 1/1', 'A4 yatay']) expect(words).toContain(expected);
    expect(words.filter((word) => word === 'GND')).toHaveLength(2);
    expect(words.some((word) => word.startsWith('Ölçek '))).toBe(true);
  });

  it('draws every wire from pin to pin at the scale and position the page reports', () => {
    const result = exportSchematicDrawing(project, builder.symbols, { date: '2026-12-20', scale: 1 });
    const page = result.pages[0] as DrawingPage;
    expect(page.scale).toBe(1);
    const drawing = byId(parseXml(page.svg), 'p1-sheet') as XmlElement;
    const wirePaths = all(drawing, (element) => element.name === 'path' && element.attributes.stroke === '#006b35').map((element) => pathPoints(element.attributes.d ?? ''));
    const index = indexSheet(sheet, builder.symbols);
    expect(sheet.wires.length).toBeGreaterThan(0);
    expect(wirePaths).toHaveLength(sheet.wires.length);
    for (const wire of sheet.wires) {
      const polyline = wirePolyline(index, wire);
      expect(polyline).not.toBeNull();
      const expected = (polyline ?? []).map((point) => toPage(page, point.x, point.y));
      const match = wirePaths.find((points) => points.length === expected.length && points.every((point, i) => close(point.x, (expected[i] as { x: number }).x) && close(point.y, (expected[i] as { y: number }).y)));
      expect(match, `wire ${wire.id}`).toBeDefined();
    }
    // The wires end on the pins of the parts.
    for (const pinRef of ['J1.1', 'R1.1', 'R1.2', 'D1.A', 'D1.K']) {
      const pin = builder.pin(pinRef);
      const at = toPage(page, pin.x, pin.y);
      expect(wirePaths.some((points) => points.some((point) => close(point.x, at.x) && close(point.y, at.y))), pinRef).toBe(true);
    }
    // One junction where the +5V port meets the wire.
    const junctions = all(drawing, (element) => element.name === 'path' && element.attributes.fill === '#006b35' && (element.attributes.d ?? '').includes('A'));
    expect(junctions).toHaveLength(sheet.junctions.length);
  });

  it('draws in black only in monochrome, on a portrait page, and in English', () => {
    const result = exportSchematicDrawing(project, builder.symbols, { colorMode: 'monochrome', orientation: 'portrait', locale: 'en', date: '2026-12-20' });
    const page = result.pages[0] as DrawingPage;
    expect([page.width, page.height]).toEqual([210, 297]);
    const svg = parseXml(page.svg);
    const colours = new Set(all(byId(svg, 'p1-drawing') as XmlElement).flatMap((element) => [element.attributes.fill, element.attributes.stroke]).filter((value): value is string => value !== undefined && value !== 'none'));
    expect([...colours]).toEqual(['#000000']);
    // The whole page, frame and title block included: black on white, nothing grey, nothing translucent.
    const everywhere = new Set(all(svg).flatMap((element) => [element.attributes.fill, element.attributes.stroke]).filter((value): value is string => value !== undefined && value !== 'none'));
    expect([...everywhere].sort()).toEqual(['#000000', '#ffffff']);
    expect(all(svg).filter((element) => Object.keys(element.attributes).some((name) => name.endsWith('opacity')))).toEqual([]);
    const words = texts(svg);
    expect(words).toContain('Schematic — Sayfa 1');
    expect(words).toContain('Page 1/1');
    expect(words).toContain('A4 portrait');
  });

  it('reduces a scale that does not fit and says so; an automatic page fits the drawing', () => {
    const tooLarge = exportSchematicDrawing(project, builder.symbols, { scale: 10 });
    expect(tooLarge.warnings).toHaveLength(1);
    expect(tooLarge.warnings[0]).toMatch(/^10:1 ölçeğinde çizim kâğıda sığmıyor; .+:1 ölçeğinde çizildi\.$/);
    expect((tooLarge.pages[0] as DrawingPage).scale).toBeLessThan(10);
    const auto = exportSchematicDrawing(project, builder.symbols, { paper: 'auto', scale: 1, margin: 5 });
    const page = auto.pages[0] as DrawingPage;
    expect(auto.warnings).toEqual([]);
    expect(page.scale).toBe(1);
    expect(page.width).toBeLessThan(297);
    expect(Number.isInteger(page.width) && Number.isInteger(page.height)).toBe(true);
    // A much reduced drawing without a title block still gets a page (the smallest one), at its scale.
    const small = exportSchematicDrawing(project, builder.symbols, { paper: 'auto', scale: 0.1, margin: 0, titleBlock: false });
    expect(small.warnings).toEqual([]);
    expect(small.pages[0]).toMatchObject({ scale: 0.1, width: 60, height: 40 });
  });

  it('draws the chosen sheets and refuses an empty choice', () => {
    expect(exportSchematicDrawing(project, builder.symbols, { sheetIds: [sheet.id] }).pages).toHaveLength(1);
    expect(() => exportSchematicDrawing(project, builder.symbols, { sheetIds: ['missing'] })).toThrow('Çizilecek şematik sayfası yok.');
    expect(() => exportSchematicDrawing(project, builder.symbols, { scale: 0 })).toThrow('Ölçek 0 ile 100 arasında olmalı.');
  });
});

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

describe('board drawing', () => {
  let routed: ProjectBuilder;
  const ready = (async () => {
    routed = ledCircuit('dwgpcb');
    await routed.autoroute();
  })();

  it('draws the layers of the stackup in their own groups, the far side first', async () => {
    await ready;
    const result = exportPcbDrawing(routed.project, routed.footprints, routed.symbols, { date: '2026-12-20' });
    expect(result.warnings).toEqual([]);
    expect(result.layers).toEqual(['bottom_copper', 'top_copper', 'top_silk', 'outline']);
    const svg = parseXml((result.pages[0] as DrawingPage).svg);
    const groups = all(byId(svg, 'p1-drawing') as XmlElement, (element) => element.name === 'g' && element.attributes['data-layer'] !== undefined).map((element) => element.attributes['data-layer']);
    expect(groups).toEqual(['board', 'bottom_copper', 'top_copper', 'pads', 'top_silk', 'outline']);
    expect(texts(svg)).toContain('Katmanlar: Üst Bakır, Alt Bakır, Üst Serigrafi, Kart Sınırı');
  });

  it('draws the board at 1:1 with its true size, every track, pad and hole', async () => {
    await ready;
    const project = routed.project;
    const result = exportPcbDrawing(project, routed.footprints, routed.symbols, { scale: 1, date: '2026-12-20' });
    const page = result.pages[0] as DrawingPage;
    expect(page.scale).toBe(1);
    const svg = parseXml(page.svg);
    const outline = all(byId(svg, 'p1-layer-outline') as XmlElement, (element) => element.name === 'path')[0];
    const outlineBox = boxOf(pathPoints(outline?.attributes.d ?? ''));
    expect(outlineBox.maxX - outlineBox.minX).toBeCloseTo(36 * UNITS_PER_MM, 1);
    expect(outlineBox.maxY - outlineBox.minY).toBeCloseTo(22 * UNITS_PER_MM, 1);
    const corner = toPage(page, project.pcb.board.outline[0]?.x ?? 0, project.pcb.board.outline[0]?.y ?? 0);
    expect(pathPoints(outline?.attributes.d ?? '')[0]).toMatchObject({ x: expect.closeTo(corner.x, 1), y: expect.closeTo(corner.y, 1) });

    // Tracks: one "M … L …" pair per track of the layer.
    const topTracks = project.pcb.tracks.filter((track) => track.layer === 'top_copper');
    const topPaths = all(byId(svg, 'p1-layer-top_copper') as XmlElement, (element) => element.name === 'path' && element.attributes.fill === 'none');
    const moves = topPaths.flatMap((element) => pathPoints(element.attributes.d ?? '').filter((point) => point.command === 'M'));
    expect(moves).toHaveLength(topTracks.length);
    for (const track of topTracks) {
      const start = toPage(page, track.x1, track.y1);
      expect(moves.some((point) => close(point.x, start.x) && close(point.y, start.y))).toBe(true);
    }

    // Pads and holes: a copper shape per plated pad and a white hole per drill.
    const flat = flattenPcb(project, routed.footprints, routed.symbols);
    const pads = byId(svg, 'p1-pads') as XmlElement;
    const throughHole = flat.pads.filter((pad) => !pad.smd && pad.shape);
    expect(all(pads, (element) => element.name === 'path' && element.attributes.fill === '#b07d10')).toHaveLength(throughHole.length);
    const drills = drillTable(flat).reduce((sum, row) => sum + row.count, 0);
    expect(all(pads, (element) => element.name === 'path' && element.attributes.fill === '#ffffff')).toHaveLength(drills);
    // Pad numbers at a readable size, references on the silkscreen (stroked text).
    expect(texts(pads).filter((word) => word === '1').length).toBeGreaterThanOrEqual(3);
    expect(all(byId(svg, 'p1-layer-top_silk') as XmlElement, (element) => element.name === 'path').length).toBeGreaterThan(0);

    // The scale bar is 20 mm long at 1:1.
    const bar = byId(svg, 'p1-scale-bar') as XmlElement;
    expect(bar.attributes['data-length-mm']).toBe('20');
    const halves = all(bar, (element) => element.name === 'rect').map((element) => Number(element.attributes.width));
    expect((halves[0] ?? 0) + (halves[1] ?? 0)).toBeCloseTo(20 * UNITS_PER_MM, 1);
    expect(texts(svg)).toContain('Ölçek 1:1');
  });

  it('mirrors the view from the bottom side, as the page reports', async () => {
    await ready;
    const project = routed.project;
    const result = exportPcbDrawing(project, routed.footprints, routed.symbols, { scale: 1, mirror: true, layers: ['bottom_copper', 'outline'], colorMode: 'monochrome' });
    const page = result.pages[0] as DrawingPage;
    expect(page.mirrored).toBe(true);
    const svg = parseXml(page.svg);
    const outline = all(byId(svg, 'p1-layer-outline') as XmlElement, (element) => element.name === 'path')[0];
    const points = pathPoints(outline?.attributes.d ?? '');
    project.pcb.board.outline.forEach((corner, index) => {
      const expected = toPage(page, corner.x, corner.y);
      expect(close(points[index]?.x ?? NaN, expected.x, 0.02) && close(points[index]?.y ?? NaN, expected.y, 0.02), `corner ${index}`).toBe(true);
    });
    // Seen from below, the left edge of the board is on the right of the page.
    const left = toPage(page, 0, 0).x;
    const right = toPage(page, 36, 0).x;
    expect(left).toBeGreaterThan(right);
    expect(texts(svg)).toContain('Katmanlar: Alt Bakır, Kart Sınırı');
    const colours = new Set(all(byId(svg, 'p1-drawing') as XmlElement).flatMap((element) => [element.attributes.fill, element.attributes.stroke]).filter((value): value is string => value !== undefined && value !== 'none'));
    expect([...colours].sort()).toEqual(['#000000', '#ffffff']);
  });

  it('agrees with the Excellon export about the holes', async () => {
    await ready;
    const flat = flattenPcb(routed.project, routed.footprints, routed.symbols);
    const rows = drillTable(flat);
    const identity: FabTransform = { originXNm: 0, originYNm: 0 };
    const set = collectDrills(flat, identity);
    const plated = buildExcellon(set.plated, { plated: true, copperLayerCount: 2, softwareVersion: 'test', creationDate: '2026-12-20T00:00:00Z' });
    expect(rows.filter((row) => row.plated).map((row) => [row.diameter, row.count])).toEqual(plated.tools.map((tool) => [tool.diameterMm, tool.count]));
    expect(rows.reduce((sum, row) => sum + row.count, 0)).toBe(set.plated.length + set.nonPlated.length);
    const svg = parseXml((exportPcbDrawing(routed.project, routed.footprints, routed.symbols, {}).pages[0] as DrawingPage).svg);
    const table = texts(byId(svg, 'p1-drill-table') as XmlElement);
    expect(table).toContain('Delik tablosu');
    expect(table).toContain(String(set.plated.length + set.nonPlated.length));
    for (const row of rows) expect(table).toContain(String(row.diameter).replace('.', ','));
  });

  it('skips layers that the board does not have, refuses an empty choice and reduces a scale that does not fit', async () => {
    await ready;
    const partial = exportPcbDrawing(routed.project, routed.footprints, routed.symbols, { layers: ['inner1_copper', 'top_copper'] });
    expect(partial.layers).toEqual(['top_copper']);
    expect(partial.warnings).toEqual(['Kartın katman diziliminde olmayan katmanlar çizilmedi: İç Bakır 1.']);
    expect(() => exportPcbDrawing(routed.project, routed.footprints, routed.symbols, { layers: [] })).toThrow('Çizilecek katman seçilmedi.');
    const tooLarge = exportPcbDrawing(routed.project, routed.footprints, routed.symbols, { scale: 50 });
    expect(tooLarge.warnings[0]).toMatch(/^50:1 ölçeğinde çizim kâğıda sığmıyor/);
    // A new project has a default board outline; without it and without footprints there is nothing to draw.
    const empty = new ProjectBuilder('Boş', { idNamespace: 'empty' });
    const fresh = exportPcbDrawing(empty.project, empty.footprints, empty.symbols, {});
    expect(fresh.drills).toEqual([]);
    const withoutOutline = { ...empty.project, pcb: { ...empty.project.pcb, board: { ...empty.project.pcb.board, outline: [] } } };
    expect(() => exportPcbDrawing(withoutOutline, empty.footprints, empty.symbols, {})).toThrow('Kartta çizilecek bir şey yok');
  });

  it('gives a small board a page of its own at every scale, with or without title block and drill table', async () => {
    await ready;
    for (const titleBlock of [true, false]) {
      for (const drillTable of [true, false]) {
        for (const scale of ['fit', 0.5, 1, 2, 5] as const) {
          for (const margin of [0, 5, 20]) {
            const label = JSON.stringify({ titleBlock, drillTable, scale, margin });
            const result = exportPcbDrawing(routed.project, routed.footprints, routed.symbols, { paper: 'auto', scale, margin, titleBlock, drillTable });
            const page = result.pages[0] as DrawingPage;
            expect(result.warnings, label).toEqual([]);
            if (scale !== 'fit') expect(page.scale, label).toBe(scale);
            expect(Number.isInteger(page.width) && Number.isInteger(page.height), label).toBe(true);
            // The board lies inside the drawing area, and the area inside the paper.
            const outline = all(byId(parseXml(page.svg), 'p1-layer-outline') as XmlElement, (element) => element.name === 'path')[0];
            const box = boxOf(pathPoints(outline?.attributes.d ?? ''));
            const area = { minX: page.area.x * UNITS_PER_MM, minY: page.area.y * UNITS_PER_MM, maxX: (page.area.x + page.area.width) * UNITS_PER_MM, maxY: (page.area.y + page.area.height) * UNITS_PER_MM };
            expect(box.minX >= area.minX - 0.02 && box.maxX <= area.maxX + 0.02 && box.minY >= area.minY - 0.02 && box.maxY <= area.maxY + 0.02, label).toBe(true);
            expect(box.maxX - box.minX, label).toBeCloseTo(36 * page.scale * UNITS_PER_MM, 1);
            expect(page.area.x >= margin && page.area.y >= margin && page.area.x + page.area.width <= page.width - margin && page.area.y + page.area.height <= page.height - margin, label).toBe(true);
          }
        }
      }
    }
  });

  it('describes what can be drawn', async () => {
    await ready;
    const description = describeDrawing(routed.project, routed.footprints, routed.symbols, 'en');
    expect(description.sheets).toEqual([{ id: routed.project.schematic.sheets[0]?.id, name: routed.project.schematic.sheets[0]?.name, symbols: 3 }]);
    expect(description.board).toEqual({ width: 36, height: 22, thickness: routed.project.pcb.board.thickness });
    expect(description.layers.filter((layer) => layer.defaultOn).map((layer) => layer.id)).toEqual(['top_copper', 'bottom_copper', 'top_silk', 'outline']);
    expect(description.layers.find((layer) => layer.id === 'top_copper')?.name).toBe('Top Copper');
    expect(description.footprints).toBe(3);
    expect(description.holes).toBe(6);
  });
});

describe('copper zones, mask and paste in a board drawing', () => {
  const OUTLINE = [
    { x: 1, y: 1 },
    { x: 35, y: 1 },
    { x: 35, y: 21 },
    { x: 1, y: 21 },
  ];
  const REFILLED = 'Bakır bölgelerin dolgusu güncel değildi; çizim için yeniden hesaplandı (proje değişmedi).';

  /** The routed LED board with a ground zone over the bottom side; the zone is not filled yet. */
  const build = async (namespace: string): Promise<ProjectBuilder> => {
    const builder = ledCircuit(namespace);
    await builder.autoroute();
    builder.zone('GND', 'bottom_copper', OUTLINE);
    return builder;
  };
  const copperGroup = (page: DrawingPage): XmlElement => byId(parseXml(page.svg), 'p1-layer-bottom_copper') as XmlElement;
  /** The fills of zones are the only shapes of a copper layer that are filled with the even-odd rule. */
  const zonePaths = (page: DrawingPage): XmlElement[] => all(copperGroup(page), (element) => element.name === 'path' && element.attributes['fill-rule'] === 'evenodd');
  /** The rings of a path: the points from one "M" to the next. */
  const ringsOf = (d: string): Array<Array<{ x: number; y: number }>> => {
    const rings: Array<Array<{ x: number; y: number }>> = [];
    for (const point of pathPoints(d)) {
      if (point.command === 'M') rings.push([]);
      rings[rings.length - 1]?.push({ x: point.x, y: point.y });
    }
    return rings;
  };

  it.each([false, true])('prints the fill as solid copper in black and white, polygon by polygon (mirrored: %s)', async (mirror) => {
    const builder = (await build('dwgzone')).fillZones();
    const fill = builder.project.pcb.zones[0]?.fill;
    expect(fill?.polygons.length).toBeGreaterThan(0);
    const result = exportPcbDrawing(builder.project, builder.footprints, builder.symbols, { scale: 1, colorMode: 'monochrome', mirror, layers: ['bottom_copper', 'outline'] });
    expect(result.warnings).toEqual([]);
    const page = result.pages[0] as DrawingPage;
    const paths = zonePaths(page);
    expect(paths).toHaveLength(fill?.polygons.length ?? 0);
    paths.forEach((path, index) => {
      // As black as a track: no tint.
      expect(path.attributes.fill).toBe('#000000');
      expect(path.attributes['fill-opacity']).toBeUndefined();
      // The shape is the fill of the zone, ring by ring and point by point.
      const polygon = fill?.polygons[index];
      const expected = [polygon?.outer ?? [], ...(polygon?.holes ?? [])];
      const drawn = ringsOf(path.attributes.d ?? '');
      expect(drawn).toHaveLength(expected.length);
      expected.forEach((ring, ringIndex) => {
        expect(drawn[ringIndex]).toHaveLength(ring.length);
        ring.forEach((point, pointIndex) => {
          const at = toPage(page, point.x, point.y);
          const got = drawn[ringIndex]?.[pointIndex];
          expect(close(got?.x ?? NaN, at.x) && close(got?.y ?? NaN, at.y), `polygon ${index}, ring ${ringIndex}, point ${pointIndex}`).toBe(true);
        });
      });
    });
    // The outline the user drew is not copper: nothing of the layer is dashed, nothing is translucent.
    expect(all(copperGroup(page), (element) => element.attributes['stroke-dasharray'] !== undefined)).toEqual([]);
    expect(all(copperGroup(page), (element) => element.attributes['fill-opacity'] !== undefined || element.attributes['stroke-opacity'] !== undefined)).toEqual([]);
    // The tracks of the layer are drawn as before, above the fill.
    const tracks = builder.project.pcb.tracks.filter((track) => track.layer === 'bottom_copper');
    const stroked = all(copperGroup(page), (element) => element.name === 'path' && element.attributes.fill === 'none');
    expect(stroked.flatMap((element) => pathPoints(element.attributes.d ?? '').filter((point) => point.command === 'M'))).toHaveLength(tracks.length);
  });

  it('tints the fill and dashes the outline of the zone in colour, as the editor shows it', async () => {
    const builder = (await build('dwgzone')).fillZones();
    const result = exportPcbDrawing(builder.project, builder.footprints, builder.symbols, { scale: 1, layers: ['bottom_copper', 'outline'] });
    const page = result.pages[0] as DrawingPage;
    const paths = zonePaths(page);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(path.attributes.fill).toBe('#2f5fbf');
      expect(path.attributes['fill-opacity']).toBe('0.42');
    }
    const dashed = all(copperGroup(page), (element) => element.attributes['stroke-dasharray'] !== undefined);
    expect(dashed).toHaveLength(1);
    const corners = pathPoints(dashed[0]?.attributes.d ?? '');
    OUTLINE.forEach((corner, index) => {
      const at = toPage(page, corner.x, corner.y);
      expect(close(corners[index]?.x ?? NaN, at.x) && close(corners[index]?.y ?? NaN, at.y), `corner ${index}`).toBe(true);
    });
  });

  it('draws a zone that was never filled from a fresh fill and leaves the project as it is', async () => {
    const builder = await build('dwgzone');
    const project = builder.project;
    const before = JSON.stringify(project);
    expect(project.pcb.zones[0]?.fill).toBeUndefined();
    const options = { scale: 1, colorMode: 'monochrome', layers: ['bottom_copper'] } as const;
    const drawn = exportPcbDrawing(project, builder.footprints, builder.symbols, options);
    expect(drawn.warnings).toEqual([REFILLED]);
    expect(builder.project).toBe(project);
    expect(JSON.stringify(project)).toBe(before);
    // Drawn again (a preview): the same drawing.
    expect(exportPcbDrawing(project, builder.footprints, builder.symbols, options).pages[0]?.svg).toBe(drawn.pages[0]?.svg);

    // What was drawn is the fill the editor computes for this board.
    const filled = (await build('dwgzone')).fillZones();
    const reference = exportPcbDrawing(filled.project, filled.footprints, filled.symbols, options);
    expect(reference.warnings).toEqual([]);
    const shapes = (page: DrawingPage | undefined): string[] => zonePaths(page as DrawingPage).map((element) => element.attributes.d ?? '');
    expect(shapes(drawn.pages[0]).length).toBeGreaterThan(0);
    expect(shapes(drawn.pages[0])).toEqual(shapes(reference.pages[0]));
  });

  it('does not draw a fill that is out of date: a track laid after the fill is kept clear', async () => {
    const builder = (await build('dwgzone')).fillZones();
    const options = { scale: 1, colorMode: 'monochrome', layers: ['bottom_copper'] } as const;
    const shapes = (result: ReturnType<typeof exportPcbDrawing>): string[] => zonePaths(result.pages[0] as DrawingPage).map((element) => element.attributes.d ?? '');
    const original = shapes(exportPcbDrawing(builder.project, builder.footprints, builder.symbols, options));
    // A track of another net across the zone: the stored fill would short it to ground.
    const other = builder.netOfPin('R1.2')?.name ?? '';
    builder.track(other, 'bottom_copper', [
      { x: 4, y: 3 },
      { x: 32, y: 3 },
    ]);
    const stored = JSON.stringify(builder.project.pcb.zones[0]?.fill);
    const stale = exportPcbDrawing(builder.project, builder.footprints, builder.symbols, options);
    expect(stale.warnings).toEqual([REFILLED]);
    expect(shapes(stale)).not.toEqual(original);
    expect(JSON.stringify(builder.project.pcb.zones[0]?.fill)).toBe(stored);
    // The same copper as after "fill the zones again" in the editor.
    builder.fillZones();
    const refreshed = exportPcbDrawing(builder.project, builder.footprints, builder.symbols, options);
    expect(refreshed.warnings).toEqual([]);
    expect(shapes(stale)).toEqual(shapes(refreshed));
  });

  it('draws the openings of the solder mask and of the paste stencil solid in black and white, as tints in colour', () => {
    const builder = ledCircuit('dwgmask');
    // R1 becomes a surface-mount part: only such a part has paste.
    builder.apply({ type: 'batch', label: 'SMD', commands: [{ type: 'component.update', componentId: builder.component('R1').id, changes: { footprintId: 'chip_0805' } }] });
    const resistor = builder.project.pcb.footprints.find((entry) => entry.componentId === builder.component('R1').id);
    builder.apply({ type: 'batch', label: 'Ayak izi', commands: [{ type: 'pcb.item.update', kind: 'footprint', id: resistor?.id ?? '', changes: { footprintId: 'chip_0805' } }] });
    const flat = flattenPcb(builder.project, builder.footprints, builder.symbols);
    const maskOpenings = flat.pads.filter((pad) => pad.shape && (!pad.smd || pad.side === 'top')).length;
    const pasteOpenings = flat.pads.filter((pad) => pad.shape && pad.smd && pad.side === 'top').length;
    expect([maskOpenings, pasteOpenings]).toEqual([6, 2]);
    const painted = (page: DrawingPage, layer: string): XmlElement[] => all(byId(parseXml(page.svg), `p1-layer-${layer}`) as XmlElement, (element) => element.name === 'path');

    const mono = exportPcbDrawing(builder.project, builder.footprints, builder.symbols, { scale: 1, colorMode: 'monochrome', layers: ['top_copper', 'top_mask', 'top_paste', 'outline'] }).pages[0] as DrawingPage;
    expect(painted(mono, 'top_mask').map((element) => [element.attributes.fill, element.attributes['fill-opacity']])).toEqual(Array.from({ length: maskOpenings }, () => ['#000000', undefined]));
    expect(painted(mono, 'top_paste').map((element) => [element.attributes.fill, element.attributes['fill-opacity']])).toEqual(Array.from({ length: pasteOpenings }, () => ['#000000', undefined]));
    // Black and white is black and white: no other colour and nothing translucent on the whole page.
    const everything = all(parseXml(mono.svg));
    const colours = new Set(everything.flatMap((element) => [element.attributes.fill, element.attributes.stroke]).filter((value): value is string => value !== undefined && value !== 'none'));
    expect([...colours].sort()).toEqual(['#000000', '#ffffff']);
    expect(everything.filter((element) => Object.keys(element.attributes).some((name) => name.endsWith('opacity')))).toEqual([]);

    const colour = exportPcbDrawing(builder.project, builder.footprints, builder.symbols, { scale: 1, layers: ['top_mask', 'top_paste', 'outline'] }).pages[0] as DrawingPage;
    expect(painted(colour, 'top_mask').map((element) => [element.attributes.fill, element.attributes['fill-opacity']])).toEqual(Array.from({ length: maskOpenings }, () => ['#7a3a8a', '0.35']));
    expect(painted(colour, 'top_paste').map((element) => [element.attributes.fill, element.attributes['fill-opacity']])).toEqual(Array.from({ length: pasteOpenings }, () => ['#7f7f7f', '0.6']));
  });

  it('leaves the zones of layers that are not drawn alone', async () => {
    const builder = await build('dwgzone');
    const result = exportPcbDrawing(builder.project, builder.footprints, builder.symbols, { layers: ['top_copper', 'outline'] });
    expect(result.warnings).toEqual([]);
    const svg = parseXml((result.pages[0] as DrawingPage).svg);
    expect(byId(svg, 'p1-layer-bottom_copper')).toBeUndefined();
    const top = byId(svg, 'p1-layer-top_copper') as XmlElement;
    expect(all(top, (element) => element.attributes['fill-rule'] === 'evenodd' || element.attributes['stroke-dasharray'] !== undefined)).toEqual([]);
  });
});
