/**
 * Vector drawings of circuits of the educational library, made through the application's EDA
 * service the way the export dialog makes them: the schematic drawn from the nets of the project,
 * the board after the automatic steps of the PCB workspace (transfer, placement, routing).
 *
 * Each SVG is read back: it is well-formed, every part drawn in the schematic has its reference
 * on the page, the board has its true size at 1:1, and the drill table of the drawing lists
 * exactly the holes of the Excellon files of the manufacturing export. A copper zone added in
 * the editor is printed in black and white as the copper of the Gerber file, from a fresh fill.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Project } from '@notreda/shared';
import { describe, expect, it } from 'vitest';
import { addZone, updateComponent } from '@notreda/pcb-schematic';
import { CircuitLibraryStore } from '../../apps/desktop/src/main/services/circuitLibraryStore';
import { validatePdfPages } from '../../apps/desktop/src/main/services/printDocument';
import { createEdaBench } from '../support/eda';
import { Lab } from '../support/lab';
import { workspaceRoot } from '../support/library';

const store = new CircuitLibraryStore(path.join(workspaceRoot, 'apps', 'desktop', 'assets', 'circuits'));
const CIRCUITS = ['npn-anahtar-led', 'ne555-kararsiz-flasor', 've-kapisi-74hc08'];
const DATE = '2026-12-20';

const decode = (value: string): string => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** Tag balance of an SVG document (the drawings have no comments, CDATA or entities beyond the five). */
function assertWellFormed(svg: string): void {
  const stack: string[] = [];
  const body = svg.replace(/^<\?xml[^>]*\?>\s*/, '');
  for (const match of body.matchAll(/<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g)) {
    const [, closing, name, , selfClosing] = match as unknown as [string, string, string, string, string];
    if (closing) expect(stack.pop(), `</${name}>`).toBe(name);
    else if (!selfClosing) stack.push(name);
  }
  expect(stack).toEqual([]);
  // Nothing that looks like a tag was left unparsed (an unquoted attribute, a stray "<").
  const tags = body.match(/</g)?.length ?? 0;
  const parsed = [...body.matchAll(/<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g)].length;
  expect(parsed).toBe(tags);
}

const textsOf = (svg: string): string[] => [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((match) => decode(match[1] as string));

describe.each(CIRCUITS)('drawings of the library circuit %s', (id) => {
  it('draws the schematic and the routed board; the drill table and a copper zone agree with the manufacturing export', async () => {
    const index = await store.index();
    const entry = index.circuits.find((circuit) => circuit.id === id);
    expect(entry).toBeDefined();
    const loaded = await store.open(id);
    const lab = await Lab.create(entry?.title ?? id, { expansions: true });
    lab.session.load(loaded.project);
    const bench = createEdaBench(lab);
    try {
      // Schematic ---------------------------------------------------------------------------
      const description = bench.service.describeDrawing();
      expect(description?.sheets.length).toBeGreaterThan(0);
      const schematic = bench.service.exportDrawing({ kind: 'schematic', paper: 'A4', orientation: 'landscape', margin: 10, scale: 'fit', colorMode: 'color', titleBlock: true, date: DATE });
      expect(schematic.warnings).toEqual([]);
      expect(schematic.pages).toHaveLength(description?.sheets.length ?? 0);
      const sheetSvg = schematic.pages[0]?.svg ?? '';
      assertWellFormed(sheetSvg);
      const words = textsOf(sheetSvg);
      const drawn = new Set(bench.project().schematic.sheets.flatMap((sheet) => sheet.symbols.map((symbol) => symbol.componentId)));
      expect(drawn.size).toBeGreaterThan(0);
      for (const componentId of drawn) {
        const reference = lab.project.components.find((component) => component.id === componentId)?.reference ?? '';
        // A part with several units is labelled per unit ("U1A", "U1B").
        expect(words.some((word) => word === reference || word.startsWith(reference)), `${id}: ${reference}`).toBe(true);
      }
      expect(words).toContain(loaded.project.name);
      // The pages pass the checks of the PDF printer of the main process.
      expect(validatePdfPages(schematic.pages.map((page) => ({ svg: page.svg, width: page.width, height: page.height })))).toHaveLength(schematic.pages.length);

      // Board: the automatic steps of the PCB workspace ---------------------------------------
      const first = bench.module.computeSyncPlan();
      for (const change of first.changes) {
        if (change.type !== 'decision_required' || !change.recommended) continue;
        bench.module.dispatch(updateComponent(bench.project(), bench.module.schematicContext(), { componentId: change.componentId, changes: { footprintId: change.recommended, pcbPolicy: 'include' } }));
      }
      bench.module.applySyncPlan(bench.module.computeSyncPlan());
      bench.module.autoPlace();
      const routed = await bench.module.autoRoute({}).promise;
      bench.module.applyAutoroute(routed);

      const board = bench.service.describeDrawing()?.board;
      expect(board).not.toBeNull();
      const pcb = bench.service.exportDrawing({ kind: 'pcb', paper: 'auto', orientation: 'landscape', margin: 5, scale: 1, colorMode: 'color', titleBlock: true, date: DATE });
      expect(pcb.warnings).toEqual([]);
      const pcbSvg = pcb.pages[0]?.svg ?? '';
      assertWellFormed(pcbSvg);
      expect(pcb.pages[0]?.scale).toBe(1);
      // The outline at 1:1: as wide and as high as the board (20 SVG units per millimetre).
      const outline = /<g id="p1-layer-outline"[^>]*>\s*<path d="([^"]+)"/.exec(pcbSvg)?.[1] ?? '';
      const points = [...outline.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((match) => [Number(match[1]), Number(match[2])] as const);
      const xs = points.map((point) => point[0]);
      const ys = points.map((point) => point[1]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo((board?.width ?? 0) * 20, 0);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo((board?.height ?? 0) * 20, 0);

      // The drill table lists the holes of the Excellon files.
      const pack = await bench.service.exportManufacturing({ creationDate: '2026-12-20T00:00:00Z' });
      const tools = (pack?.report.drill.tools ?? []).map((tool) => [tool.diameterMm, tool.count] as const);
      const holes = tools.reduce((sum, [, count]) => sum + count, 0);
      const table = /<g id="p1-drill-table"[\s\S]*?<\/g>/.exec(pcbSvg)?.[0] ?? '';
      const tableWords = textsOf(table);
      expect(tableWords).toContain('Delik tablosu');
      const total = tableWords.indexOf('Toplam');
      expect(Number(tableWords[total + 1])).toBe(holes);
      for (const [diameter] of tools) expect(tableWords).toContain(String(diameter).replace('.', ','));

      // A copper zone as the PCB editor adds it, not filled yet -------------------------------
      const routedBoard = bench.project();
      const cornersX = routedBoard.pcb.board.outline.map((point) => point.x);
      const cornersY = routedBoard.pcb.board.outline.map((point) => point.y);
      const [left, right, top, bottom] = [Math.min(...cornersX) + 1, Math.max(...cornersX) - 1, Math.min(...cornersY) + 1, Math.max(...cornersY) - 1];
      const busiest = [...routedBoard.nets].sort((a, b) => b.pins.length - a.pins.length)[0];
      bench.module.dispatch(
        addZone(routedBoard, bench.module.pcbContext(), {
          netId: busiest?.id ?? null,
          layer: 'bottom_copper',
          name: busiest?.name ?? '',
          outline: [
            { x: left, y: top },
            { x: right, y: top },
            { x: right, y: bottom },
            { x: left, y: bottom },
          ],
        }).command,
      );
      expect(bench.project().pcb.zones).toHaveLength(1);
      expect(bench.project().pcb.zones[0]?.fill).toBeUndefined();
      const documentBefore = lab.session.getDocument();
      const revisionBefore = lab.session.getState().revision;

      // The black-and-white print of the bottom copper, seen from below: solid copper from a fresh fill.
      const artwork = bench.service.exportDrawing({ kind: 'pcb', paper: 'auto', orientation: 'landscape', margin: 5, scale: 1, colorMode: 'monochrome', titleBlock: false, layers: ['bottom_copper', 'outline'], mirror: true, drillTable: false, padNumbers: false, date: DATE });
      expect(artwork.warnings).toEqual(['Bakır bölgelerin dolgusu güncel değildi; çizim için yeniden hesaplandı (proje değişmedi).']);
      const artworkSvg = artwork.pages[0]?.svg ?? '';
      assertWellFormed(artworkSvg);
      const copper = /<g id="p1-layer-bottom_copper"[\s\S]*?<\/g>/.exec(artworkSvg)?.[0] ?? '';
      const fills = [...copper.matchAll(/<path d="([^"]+)" fill="([^"]+)"( fill-opacity="[^"]+")? fill-rule="evenodd"\/>/g)];
      expect(fills.length).toBeGreaterThan(0);
      for (const fill of fills) {
        expect(fill[2]).toBe('#000000');
        expect(fill[3]).toBeUndefined();
      }
      expect(copper).not.toContain('stroke-dasharray');
      expect(copper).not.toContain('opacity');
      // Making the drawing only read the project: the zone is still unfilled there.
      expect(lab.session.getDocument()).toBe(documentBefore);
      expect(lab.session.getState().revision).toBe(revisionBefore);
      expect(bench.project().pcb.zones[0]?.fill).toBeUndefined();

      // The same copper as the Gerber file of the layer: one region there per ring of the print.
      const fabrication = await bench.service.exportManufacturing({ creationDate: '2026-12-20T00:00:00Z' });
      expect(fabrication?.report.zones).toEqual({ count: 1, regenerated: true });
      const regions = fabrication?.report.layers.find((layer) => layer.function === 'Bottom Copper')?.regions ?? 0;
      const rings = fills.reduce((sum, fill) => sum + ((fill[1] as string).match(/M/g)?.length ?? 0), 0);
      expect(regions).toBeGreaterThan(0);
      expect(rings).toBe(regions);
    } finally {
      bench.dispose();
    }
  });
});

describe('drawings of projects saved with version 0.10.0', () => {
  const fixtures = path.join(workspaceRoot, 'tests', 'fixtures', 'projects-0.10.0');

  it.each(['led-buton.arclabs', 'gerilim-bolucu.arclabs', 'rc-sarj.arclabs', 'arduino-blink.arclabs', 'park-sensoru.arclabs', 'akilli-istasyon.arclabs'])('%s is drawn as it is, and stays as it is', async (file) => {
    const project = JSON.parse(readFileSync(path.join(fixtures, file), 'utf8')) as Project;
    const lab = await Lab.create(project.name, { expansions: true });
    lab.session.load(project);
    const before = lab.session.getDocument();
    const revision = lab.session.getState().revision;
    const bench = createEdaBench(lab);
    try {
      const drawing = bench.service.exportDrawing({ kind: 'schematic', paper: 'A4', orientation: 'landscape', margin: 10, scale: 'fit', colorMode: 'monochrome', titleBlock: true, date: DATE });
      const svg = drawing.pages[0]?.svg ?? '';
      assertWellFormed(svg);
      const words = textsOf(svg);
      const drawn = new Set(bench.project().schematic.sheets.flatMap((sheet) => sheet.symbols.map((symbol) => symbol.componentId)));
      expect(drawn.size).toBeGreaterThan(0);
      for (const componentId of drawn) {
        const reference = project.components.find((component) => component.id === componentId)?.reference ?? '';
        expect(words.some((word) => word === reference || word.startsWith(reference)), `${file}: ${reference}`).toBe(true);
      }
      expect(words).toContain(project.name);
      // The board of the example that has one is drawn too.
      if (project.pcb.footprints.length > 0) {
        const board = bench.service.exportDrawing({ kind: 'pcb', paper: 'A4', orientation: 'landscape', margin: 10, scale: 'fit', colorMode: 'color', titleBlock: true, date: DATE });
        assertWellFormed(board.pages[0]?.svg ?? '');
      }
      // A drawing reads the project; it never edits it.
      expect(lab.session.getDocument()).toBe(before);
      expect(lab.session.getState().revision).toBe(revision);
      expect(lab.session.getState().dirty).toBe(false);
      expect(bench.notices).toEqual([]);
    } finally {
      bench.dispose();
    }
  });
});
