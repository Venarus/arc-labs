import { createRequire } from 'node:module';
import { isAbsolute, join, relative } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { bomToCsv, buildBom, csvField } from '../src/export/bom/bom';
import { buildExcellon, collectDrills } from '../src/export/excellon/excellon';
import { exportManufacturing, reportToText, type ManufacturingPackage } from '../src/export/manufacturing';
import { isPortableAssetPath, isSafeRelativeName, resolveInsideDirectory, sanitizeFileStem } from '../src/export/paths';
import { buildPlacement } from '../src/export/pick-place/pickPlace';
import { verifyExcellon, verifyGerber } from '../src/export/verify';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { flattenPcb } from '../src/pcb/flatten';
import { addHole, addVia, flipFootprints } from '../src/pcb/operations';
import { batch } from '../src/shared/commands';
import { EXAMPLES } from '../scripts/examples/definitions';
import { ledCircuit, ROOT } from './helpers';

const require = createRequire(import.meta.url);
const gerberParser = require('gerber-parser') as (options: { filetype: 'gerber' | 'drill' }) => {
  on(event: 'warning', listener: (warning: { message: string; line: number }) => void): void;
  parseSync(text: string): Array<Record<string, unknown>>;
  format: { places: number[]; zero: string };
};
const pcbStackup = require('pcb-stackup') as (layers: Array<{ filename: string; gerber: string }>) => Promise<{
  top: { width: number; height: number; units: string; svg: string };
  bottom: { width: number; height: number; units: string; svg: string };
  layers: Array<{ filename: string; type: string; side: string }>;
}>;
const whatsThatGerber = require('whats-that-gerber') as (names: string[]) => Record<string, { type: string | null; side: string | null }>;
const electronPaths = require(join(ROOT, 'src/preview/electron/paths.cjs')) as { isSafeFileName(name: unknown): boolean; resolveInside(directory: string, name: unknown): string | null };
const electronProtocol = require(join(ROOT, 'src/preview/electron/protocol.cjs')) as { resolveRequest(root: string, url: string): string | null };

const DATE = '2026-12-02T00:00:00Z';

async function routed(namespace = 'e'): Promise<ProjectBuilder> {
  const b = ledCircuit(namespace);
  await b.autoroute();
  return b;
}

function file(pack: ManufacturingPackage, pattern: RegExp): string {
  const found = pack.files.find((entry) => pattern.test(entry.name));
  if (!found) {
    throw new Error(`no file matches ${pattern}; have ${pack.files.map((entry) => entry.name).join(', ')}`);
  }
  return found.content;
}

/** Aperture table and flashes of a Gerber file, read with a few regular expressions (test-side reader). */
function readGerber(text: string): { apertures: Map<number, string>; flashes: Array<{ x: number; y: number; aperture: number }>; functions: string[] } {
  const apertures = new Map<number, string>();
  for (const match of text.matchAll(/%ADD(\d+)([^*]+)\*%/g)) {
    apertures.set(Number(match[1]), match[2] as string);
  }
  const flashes: Array<{ x: number; y: number; aperture: number }> = [];
  let current = -1;
  let x = 0;
  let y = 0;
  for (const line of text.split('\n')) {
    const select = /^D(\d+)\*$/.exec(line);
    if (select && Number(select[1]) >= 10) {
      current = Number(select[1]);
      continue;
    }
    const operation = /^(?:X(-?\d+))?(?:Y(-?\d+))?D0([123])\*$/.exec(line);
    if (operation) {
      x = operation[1] !== undefined ? Number(operation[1]) / 1e6 : x;
      y = operation[2] !== undefined ? Number(operation[2]) / 1e6 : y;
      if (operation[3] === '3') {
        flashes.push({ x, y, aperture: current });
      }
    }
  }
  return { apertures, flashes, functions: [...text.matchAll(/%TF\.FileFunction,([^*]+)\*%/g)].map((match) => match[1] as string) };
}

/** Overall width and height of every aperture macro of a file (primitive 21 = centre-line rectangle, 1 = circle). */
function macroExtents(text: string): Array<{ width: number; height: number }> {
  const extents: Array<{ width: number; height: number }> = [];
  for (const match of text.matchAll(/%AM[^*]+\*([\s\S]*?)%/g)) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const primitive of (match[1] as string).split('*').map((entry) => entry.trim()).filter((entry) => /^\d/.test(entry))) {
      const values = primitive.split(',').map(Number);
      if (values[0] === 21) {
        const [, , width, height, cx, cy] = values as [number, number, number, number, number, number];
        minX = Math.min(minX, cx - width / 2);
        maxX = Math.max(maxX, cx + width / 2);
        minY = Math.min(minY, cy - height / 2);
        maxY = Math.max(maxY, cy + height / 2);
      } else if (values[0] === 1) {
        const [, , diameter, cx, cy] = values as [number, number, number, number, number];
        minX = Math.min(minX, cx - diameter / 2);
        maxX = Math.max(maxX, cx + diameter / 2);
        minY = Math.min(minY, cy - diameter / 2);
        maxY = Math.max(maxY, cy + diameter / 2);
      }
    }
    extents.push({ width: Number((maxX - minX).toFixed(6)), height: Number((maxY - minY).toFixed(6)) });
  }
  return extents;
}

describe('Gerber export', () => {
  it('writes one X2 file per layer with the right file function', async () => {
    const pack = (await routed()).export({ creationDate: DATE });
    const functions = Object.fromEntries(pack.files.filter((entry) => entry.kind === 'gerber').map((entry) => [entry.name.split('.').pop(), readGerber(entry.content).functions[0]]));
    expect(functions).toEqual({
      GTL: 'Copper,L1,Top',
      GBL: 'Copper,L2,Bot',
      GTS: 'Soldermask,Top',
      GBS: 'Soldermask,Bot',
      GTO: 'Legend,Top',
      GBO: 'Legend,Bot',
      GKO: 'Profile,NP',
    });
  });

  it('follows the Gerber syntax: header, format, units, defined apertures, end of file', async () => {
    const pack = (await routed()).export({ creationDate: DATE });
    for (const entry of pack.files.filter((candidate) => candidate.kind === 'gerber')) {
      const text = entry.content;
      expect(text, entry.name).toMatch(/^%TF\.GenerationSoftware,Arc Labs,pcb-schematic,/);
      expect(text, entry.name).toContain('%FSLAX46Y46*%');
      expect(text, entry.name).toContain('%MOMM*%');
      expect(text.trimEnd().endsWith('M02*'), entry.name).toBe(true);
      expect(/^[\x20-\x7e\n]*$/.test(text), `${entry.name}: only printable ASCII`).toBe(true);
      for (const line of text.split('\n').filter((candidate) => candidate !== '')) {
        expect(line.endsWith('*') || line.endsWith('*%'), `${entry.name}: "${line}"`).toBe(true);
      }
      const { apertures } = readGerber(text);
      for (const match of text.matchAll(/^D(\d+)\*$/gm)) {
        if (Number(match[1]) >= 10) {
          expect(apertures.has(Number(match[1])), `${entry.name}: aperture D${match[1]} is used but not defined`).toBe(true);
        }
      }
      expect(verifyGerber(text), entry.name).toMatchObject({ ok: true, errors: [] });
    }
  });

  it('flashes every pad at its exact position with its exact size (top copper)', async () => {
    const b = await routed();
    const pack = b.export({ creationDate: DATE });
    const { apertures, flashes } = readGerber(file(pack, /\.GTL$/));
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const height = 22;
    expect(flashes).toHaveLength(flat.pads.length);
    for (const pad of flat.pads) {
      const x = pad.x / 1e6;
      const y = height - pad.y / 1e6; // fabrication Y points up, origin at the bottom-left board corner
      const flash = flashes.find((entry) => Math.abs(entry.x - x) < 1e-6 && Math.abs(entry.y - y) < 1e-6);
      expect(flash, `${pad.reference} pad ${pad.padNumber} at (${x}, ${y})`).toBeDefined();
      const aperture = apertures.get(flash!.aperture)!;
      const expected = pad.pad.shape === 'circle' ? `C,${pad.pad.width}` : `R,${pad.pad.width}X${pad.pad.height}`;
      expect(aperture, `${pad.reference} pad ${pad.padNumber}`).toBe(expected);
    }
  });

  it('draws every track with an aperture of the track width', async () => {
    const b = await routed();
    const text = file(b.export({ creationDate: DATE }), /\.GTL$/);
    const draws = [...text.matchAll(/^X(-?\d+)Y(-?\d+)D01\*$/gm)];
    const topTracks = b.project.pcb.tracks.filter((track) => track.layer === 'top_copper');
    expect(draws).toHaveLength(topTracks.length);
    expect(text).toContain('%ADD10C,0.4*%');
    for (const track of topTracks) {
      const end = `X${Math.round(track.x2 * 1e6)}Y${Math.round((22 - track.y2) * 1e6)}D01*`;
      expect(text, `track end ${end}`).toContain(end);
    }
  });

  it('opens the solder mask around every pad by the mask margin and keeps SMD paste on its side', async () => {
    const b = ledCircuit('m');
    b.apply(batch('SMD', [{ type: 'component.update', componentId: b.component('R1').id, changes: { footprintId: 'chip_0805' } }]));
    const instance = b.project.pcb.footprints.find((entry) => entry.componentId === b.component('R1').id)!;
    b.apply(batch('Ayak izi', [{ type: 'pcb.item.update', kind: 'footprint', id: instance.id, changes: { footprintId: 'chip_0805' } }]));
    await b.autoroute();
    const pack = b.export({ creationDate: DATE });
    // The 0805 pads are rounded rectangles (0.95 x 1.45 mm) and are written as aperture macros.
    const mask = file(pack, /\.GTS$/);
    expect(macroExtents(mask)).toContainEqual({ width: 1.05, height: 1.55 }); // opened by 0.05 mm on each side
    const pasteText = file(pack, /\.GTP$/);
    const paste = readGerber(pasteText);
    expect(paste.flashes).toHaveLength(2);
    expect(macroExtents(pasteText)).toEqual([{ width: 0.95, height: 1.45 }]);
    expect(readGerber(pasteText).functions).toEqual(['Paste,Top']);
    expect(pack.files.some((entry) => /\.GBP$/.test(entry.name))).toBe(false);
    // Bottom copper has the through-hole pads but not the SMD pads of the top side.
    const bottom = readGerber(file(pack, /\.GBL$/));
    expect(bottom.flashes).toHaveLength(4);
    b.apply(flipFootprints(b.project, b.pcbContext, { ids: [instance.id] }).command);
    const flipped = b.export({ creationDate: DATE });
    expect(readGerber(file(flipped, /\.GBP$/)).flashes).toHaveLength(2);
    expect(flipped.files.some((entry) => /\.GTP$/.test(entry.name))).toBe(false);
  });

  it('draws the board outline as a closed contour of the board size', async () => {
    const text = file((await routed()).export({ creationDate: DATE }), /\.GKO$/);
    expect(text).toContain('X0Y22000000D02*');
    for (const point of ['X36000000Y22000000D01*', 'X36000000Y0D01*', 'X0Y0D01*', 'X0Y22000000D01*']) {
      expect(text).toContain(point);
    }
  });

  it('exports zone fills as regions with their holes, and inner layers of a four-layer board', async () => {
    const example = EXAMPLES.find((entry) => entry.id === 'four-layer-oscillator')!;
    const { builder } = await example.build();
    const pack = builder.export({ creationDate: DATE });
    const inner1 = file(pack, /\.G2$/);
    const inner2 = file(pack, /\.G3$/);
    expect(readGerber(inner1).functions).toEqual(['Copper,L2,Inr']);
    expect(readGerber(inner2).functions).toEqual(['Copper,L3,Inr']);
    expect(readGerber(file(pack, /\.GBL$/)).functions).toEqual(['Copper,L4,Bot']);
    for (const text of [inner1, inner2]) {
      expect(text).toContain('G36*');
      expect(text).toContain('G37*');
      expect((text.match(/G36\*/g) ?? []).length).toBe((text.match(/G37\*/g) ?? []).length);
      expect(text).toContain('%LPC*%'); // holes are cleared out of the dark region
      expect(verifyGerber(text).ok).toBe(true);
    }
    expect(file(pack, /-PTH\.DRL$/)).toContain('TF.FileFunction,Plated,1,4,PTH');
    expect(pack.report.board.copperLayers).toHaveLength(4);
    expect(pack.report.unsupported.join(' ')).toMatch(/Dört katmanlı kart desteği deneyseldir/);
  });

  it('is byte-for-byte reproducible for the same input and creation date', async () => {
    const first = (await routed('same')).export({ creationDate: DATE });
    const second = (await routed('same')).export({ creationDate: DATE });
    expect(first.files.map((entry) => entry.name)).toEqual(second.files.map((entry) => entry.name));
    for (const [index, entry] of first.files.entries()) {
      expect(second.files[index]!.content, entry.name).toBe(entry.content);
    }
    expect(Buffer.from(first.zip!).equals(Buffer.from(second.zip!))).toBe(true);
  });

  it('is accepted by independent parsers (gerber-parser, whats-that-gerber, pcb-stackup)', async () => {
    const pack = (await routed()).export({ creationDate: DATE });
    const fabrication = pack.files.filter((entry) => entry.kind === 'gerber' || entry.kind === 'drill');
    for (const entry of fabrication) {
      const parser = gerberParser({ filetype: entry.kind === 'drill' ? 'drill' : 'gerber' });
      const warnings: string[] = [];
      parser.on('warning', (warning) => {
        // gerber-parser 4 predates the X2 attributes and reports that it skips them; nothing else may be reported.
        if (!/was not recognized and was ignored|zero suppression missing/.test(warning.message)) {
          warnings.push(`${entry.name}:${warning.line} ${warning.message}`);
        }
      });
      const commands = parser.parseSync(entry.content);
      expect(warnings).toEqual([]);
      expect(commands[commands.length - 1]).toMatchObject({ type: 'done' });
      if (entry.kind === 'gerber') {
        expect(parser.format).toMatchObject({ places: [4, 6], zero: 'L' });
        expect(commands).toContainEqual(expect.objectContaining({ type: 'set', prop: 'units', value: 'mm' }));
      }
    }
    const identified = whatsThatGerber(fabrication.map((entry) => entry.name));
    const types = Object.fromEntries(Object.entries(identified).map(([name, value]) => [name.replace(/^.*?([.-][A-Za-z0-9-]+\.?[A-Z0-9]*)$/, '$1'), `${value.type}/${value.side}`]));
    expect(Object.values(identified).every((value) => value.type !== null)).toBe(true);
    expect(Object.values(types).sort()).toEqual(['copper/bottom', 'copper/top', 'drill/all', 'outline/all', 'silkscreen/bottom', 'silkscreen/top', 'soldermask/bottom', 'soldermask/top']);
    const stackup = await pcbStackup(fabrication.map((entry) => ({ filename: entry.name, gerber: entry.content })));
    expect(stackup.top.units).toBe('mm');
    expect(stackup.top.width).toBeCloseTo(36, 3);
    expect(stackup.top.height).toBeCloseTo(22, 3);
    expect(stackup.bottom.width).toBeCloseTo(36, 3);
    expect(stackup.top.svg.length).toBeGreaterThan(1000);
  });

  it('has a verifier that rejects malformed Gerber files', () => {
    const good = '%FSLAX46Y46*%\n%MOMM*%\n%LPD*%\n%ADD10C,0.4*%\nD10*\nX0Y0D02*\nX1000000Y0D01*\nM02*\n';
    expect(verifyGerber(good)).toMatchObject({ ok: true });
    expect(verifyGerber(good.replace('M02*\n', '')).ok).toBe(false);
    expect(verifyGerber(good.replace('%ADD10C,0.4*%\n', '')).ok).toBe(false);
    expect(verifyGerber(good.replace('%FSLAX46Y46*%\n', '')).ok).toBe(false);
    expect(verifyGerber(good.replace('%MOMM*%\n', '')).ok).toBe(false);
    expect(verifyGerber(good.replace('X1000000Y0D01*', 'X1000000Y0D01')).ok).toBe(false);
    expect(verifyGerber('G36*\nM02*\n').ok).toBe(false);
    expect(verifyGerber('').ok).toBe(false);
  });
});

describe('drill export (Excellon / XNC)', () => {
  it('lists every plated hole with tool diameter and position, in millimetres', async () => {
    const b = await routed();
    const text = file(b.export({ creationDate: DATE }), /-PTH\.DRL$/);
    expect(text.startsWith('M48\n')).toBe(true);
    expect(text).toContain('\nMETRIC\n');
    expect(text.trimEnd().endsWith('M30')).toBe(true);
    expect(verifyExcellon(text)).toMatchObject({ ok: true, errors: [] });
    const tools = new Map([...text.matchAll(/^T(\d+)C([\d.]+)$/gm)].map((match) => [Number(match[1]), Number(match[2])]));
    const hits: Array<{ x: number; y: number; diameter: number }> = [];
    let current = 0;
    for (const line of text.split('\n')) {
      const tool = /^T(\d+)$/.exec(line);
      if (tool) {
        current = tools.get(Number(tool[1])) ?? 0;
      }
      const hit = /^X(-?[\d.]+)Y(-?[\d.]+)$/.exec(line);
      if (hit) {
        hits.push({ x: Number(hit[1]), y: Number(hit[2]), diameter: current });
      }
    }
    const flat = flattenPcb(b.project, b.footprints, b.symbols);
    const expected = flat.pads.filter((pad) => pad.drill).map((pad) => ({ x: pad.drill!.x / 1e6, y: 22 - pad.drill!.y / 1e6, diameter: pad.drill!.diameter / 1e6 }));
    expect(hits).toHaveLength(expected.length);
    for (const drill of expected) {
      expect(hits.some((hit) => Math.abs(hit.x - drill.x) < 1e-4 && Math.abs(hit.y - drill.y) < 1e-4 && Math.abs(hit.diameter - drill.diameter) < 1e-6), JSON.stringify(drill)).toBe(true);
    }
  });

  it('separates plated and non-plated holes and includes vias', async () => {
    const b = await routed();
    b.apply(addHole(b.project, b.pcbContext, { x: 32.5, y: 3.5, diameter: 3.2 }).command);
    b.apply(addHole(b.project, b.pcbContext, { x: 3.5, y: 3.5, diameter: 3.2, plated: true, padDiameter: 5.5 }).command);
    b.apply(addVia(b.project, b.pcbContext, { netId: b.net('GND').id, x: 18, y: 19.5 }).command);
    const pack = b.export({ creationDate: DATE });
    const plated = file(pack, /-PTH\.DRL$/);
    const nonPlated = file(pack, /-NPTH\.DRL$/);
    expect(plated).toContain('TF.FileFunction,Plated,1,2,PTH');
    expect(nonPlated).toContain('TF.FileFunction,NonPlated,1,2,NPTH');
    expect(plated).toMatch(/^T\d+C0\.400$/m); // via drill
    expect(plated).toContain('X18.0000Y2.5000');
    expect(plated).toContain('X3.5000Y18.5000');
    expect(nonPlated).toContain('X32.5000Y18.5000');
    expect(nonPlated).not.toContain('X3.5000Y18.5000');
    expect(pack.report.drill).toMatchObject({ platedHoles: 8, nonPlatedHoles: 1, slots: 0 });
    const drills = collectDrills(flattenPcb(b.project, b.footprints, b.symbols), { originXNm: 0, originYNm: 22_000_000 });
    expect(drills.plated).toHaveLength(8);
    expect(drills.nonPlated).toHaveLength(1);
    expect(drills.plated.map((drill) => drill.source).sort()).toEqual(['hole', 'pad', 'pad', 'pad', 'pad', 'pad', 'pad', 'via']);
  });

  it('writes no non-plated file when there is nothing to drill, sorts tools by size, and its verifier rejects broken files', async () => {
    const pack = (await routed()).export({ creationDate: DATE });
    expect(pack.files.some((entry) => /-NPTH\.DRL$/.test(entry.name))).toBe(false);
    const built = buildExcellon(
      [
        { x: 2_000_000, y: 3_000_000, diameter: 1_000_000, source: 'pad' },
        { x: 5_000_000, y: 3_000_000, diameter: 800_000, source: 'via' },
        { x: 9_000_000, y: 3_000_000, diameter: 1_000_000, source: 'pad', slotTo: { x: 11_000_000, y: 3_000_000 } },
      ],
      { plated: true, copperLayerCount: 2, softwareVersion: 'test', creationDate: DATE },
    );
    expect(built).toMatchObject({ toolCount: 2, hitCount: 3, slotCount: 1 });
    expect(built.tools).toEqual([{ number: 1, diameterMm: 0.8, count: 1 }, { number: 2, diameterMm: 1, count: 2 }]);
    expect(built.content).toContain('T01C0.800\nT02C1.000');
    expect(built.content).toContain('G00X9.0000Y3.0000\nM15\nG01X11.0000Y3.0000\nM16');
    expect(verifyExcellon(built.content).ok).toBe(true);
    expect(verifyExcellon('M48\nMETRIC\nT01C0.8\n%\nT01\nX1.0Y1.0\nM30\n').ok).toBe(true);
    expect(verifyExcellon('M48\nMETRIC\nT01C0.8\n%\nT02\nX1.0Y1.0\nM30\n').ok).toBe(false); // undefined tool
    expect(verifyExcellon('M48\nMETRIC\nT01C0.8\n%\nT01\nX1.0Y1.0\n').ok).toBe(false); // no end of file
    expect(verifyExcellon('M48\nT01C0.8\n%\nT01\nX1.0Y1.0\nM30\n').ok).toBe(false); // no unit
  });
});

describe('bill of materials and pick-and-place', () => {
  it('groups identical parts, sorts references naturally and writes Turkish or English headers', async () => {
    const b = ledCircuit('bom');
    b.place('resistor', 'R2', 85, 100, { value: '330' });
    b.place('resistor', 'R10', 85, 120, { value: '330' });
    b.place('resistor', 'R3', 85, 140, { value: '10k' });
    b.footprint('R2', 20.32, 10.16);
    b.footprint('R10', 20.32, 13.97);
    b.footprint('R3', 20.32, 17.78);
    const lines = buildBom(b.project, b.symbols, b.footprints);
    const same = lines.find((line) => line.value === '330')!;
    expect(same).toMatchObject({ references: ['R1', 'R2', 'R10'], quantity: 3, footprintId: 'r_axial_p10.16' });
    expect(lines.find((line) => line.value === '10k')!.quantity).toBe(1);
    expect(lines.reduce((sum, line) => sum + line.quantity, 0)).toBe(b.project.pcb.footprints.length);
    const turkish = bomToCsv(lines, 'tr');
    expect(turkish.charCodeAt(0)).toBe(0xfeff);
    expect(turkish.split('\r\n')[0]).toBe('\uFEFFReferanslar,Adet,Değer,Açıklama,Kılıf,Ayak İzi,Montaj');
    expect(bomToCsv(lines, 'en').split('\r\n')[0]).toBe('\uFEFFReferences,Quantity,Value,Description,Package,Footprint,Mounting');
    expect(turkish).toContain('R1 R2 R10,3,330,');
  });

  it('leaves parts that are not on the board out of the PCB bill of materials', () => {
    const b = ledCircuit('bom2');
    b.place('battery', 'BT1', 150, 60);
    expect(buildBom(b.project, b.symbols, b.footprints).flatMap((line) => line.references)).not.toContain('BT1');
    expect(buildBom(b.project, b.symbols, b.footprints, { scope: 'all' }).flatMap((line) => line.references)).toContain('BT1');
  });

  it('quotes CSV fields and neutralises spreadsheet formulas', () => {
    expect(csvField('10k')).toBe('10k');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvField('@cmd')).toBe("'@cmd");
    expect(csvField('+5V')).toBe('+5V');
    expect(csvField('-12V')).toBe('-12V');
    expect(csvField('+1+cmd|x!A1')).toBe("'+1+cmd|x!A1");
  });

  it('reports placement in fabrication coordinates with side and rotation', async () => {
    const b = ledCircuit('pnp');
    const transform = { originXNm: 0, originYNm: 22_000_000 };
    const lines = buildPlacement(b.project, b.footprints, { transform });
    const resistor = lines.find((line) => line.reference === 'R1')!;
    expect(resistor).toMatchObject({ x: 20_320_000, y: 15_650_000, rotation: 0, side: 'top' });
    expect(lines.find((line) => line.reference === 'J1')).toMatchObject({ rotation: 270 });
    const instance = b.project.pcb.footprints.find((entry) => entry.componentId === b.component('R1').id)!;
    b.apply(batch('Döndür', [{ type: 'pcb.item.update', kind: 'footprint', id: instance.id, changes: { rotation: 90, side: 'bottom' } }]));
    const topView = buildPlacement(b.project, b.footprints, { transform }).find((line) => line.reference === 'R1')!;
    expect(topView).toMatchObject({ rotation: 90, side: 'bottom' });
    const mirrored = buildPlacement(b.project, b.footprints, { transform, bottomRotation: 'bottom_mirrored' }).find((line) => line.reference === 'R1')!;
    expect(mirrored.rotation).toBe(270);
    expect(buildPlacement(b.project, b.footprints, { transform, smdOnly: true })).toHaveLength(0);
  });
});

describe('export report, packaging and file safety', () => {
  it('describes the board and never calls an unreviewed or blocked design ready', async () => {
    const b = await routed();
    const pack = b.export({ creationDate: DATE });
    const { report } = pack;
    expect(report.board).toMatchObject({ widthMm: 36, heightMm: 22, thicknessMm: 1.6, cutouts: 0 });
    expect(report.board.copperLayers).toEqual(['top_copper', 'bottom_copper']);
    expect(report.drill).toMatchObject({ platedHoles: 6, nonPlatedHoles: 0 });
    expect(report.components).toMatchObject({ placed: 3, smd: 0, throughHole: 3, bomLines: 3 });
    expect(report.routing.unroutedConnections).toBe(0);
    expect(report.designRules).toMatchObject({ errors: 0 });
    expect(report.layers.map((layer) => layer.file)).toEqual(pack.files.filter((entry) => entry.kind === 'gerber').map((entry) => entry.name));
    expect(report.validation.allFilesPassed).toBe(true);
    // Every footprint of this board is verified: nothing blocks it, and nobody has reviewed it yet.
    expect(report.footprints.unverified).toEqual([]);
    expect(report.blockers).toEqual([]);
    expect(report.status).toBe('not_reviewed');
    expect(report.disclaimer.length).toBeGreaterThan(40);
    const text = reportToText(report, 'tr');
    expect(text).toContain('Bağlantısız hatlar');
    expect(reportToText(report, 'en')).toMatch(/Unrouted/);
  });

  it('blocks a board with an unverified footprint, whatever the user confirms, and names the parts that use it', async () => {
    // The LED of this board is an 0805 chip LED: a land pattern that was not compared with the
    // drawing of a manufacturer, because LED packages of this size differ from maker to maker.
    const builder = new ProjectBuilder('Doğrulanmamış ayak izi', { idNamespace: 'unverified' });
    builder.place('screw_terminal_2', 'J1', 40, 60);
    builder.place('resistor', 'R1', 85, 60, { value: '330' });
    builder.place('led', 'D1', 115, 60, { footprintId: 'led_0805' });
    builder.wire('J1.1', 'R1.1');
    builder.wire('R1.2', 'D1.A');
    builder.supply('+5V', { x: 62.5, y: 60 }, 0, -7.5);
    builder.ground('D1.K', 7.5, 7.5, 'GND', 'horizontal');
    builder.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
    builder.board(36, 22);
    builder.footprint('J1', 7.62, 11.43, 270);
    builder.footprint('R1', 20.32, 6.35);
    builder.footprint('D1', 29.21, 15.24);
    const routed = await builder.autoroute();
    expect(routed.status).toBe('complete');
    const { report } = builder.export({ creationDate: DATE });
    expect(report.designRules.errors).toBe(0);
    expect(report.footprints.unverified).toEqual(['led_0805']);
    expect(report.status).toBe('blocked');
    expect(builder.export({ creationDate: DATE, userReviewConfirmed: true }).report.status).toBe('blocked');
    // The blocker says which footprint and which part: that is where the user has to look.
    expect(report.blockers).toEqual(['Doğrulanmamış ayak izleri kullanılıyor: led_0805 (D1).']);
    expect(reportToText(report, 'tr')).toContain('led_0805');

    // The socket of the Arduino Nano was compared with the drawing of its data sheet: the example board is not blocked.
    const example = EXAMPLES.find((entry) => entry.id === 'arduino-nano-board')!;
    const nano = (await example.build()).builder.export({ creationDate: DATE }).report;
    expect(nano.footprints.unverified).toEqual([]);
    expect(nano.status).toBe('not_reviewed');
  });

  it('needs an explicit user review before the status becomes "reviewed_by_user"', async () => {
    const example = EXAMPLES.find((entry) => entry.id === 'voltage-divider')!;
    const { builder } = await example.build();
    const plain = builder.export({ creationDate: DATE });
    expect(plain.report.blockers).toEqual([]);
    expect(plain.report.status).toBe('not_reviewed');
    const reviewed = builder.export({ creationDate: DATE, userReviewConfirmed: true });
    expect(reviewed.report.status).toBe('reviewed_by_user');
    expect(reviewed.report.disclaimer).toBe(plain.report.disclaimer);
  });

  it('blocks a board with unrouted connections or rule violations', () => {
    const b = ledCircuit('blocked');
    const pack = b.export({ creationDate: DATE, userReviewConfirmed: true });
    expect(pack.report.status).toBe('blocked');
    expect(pack.report.routing.unroutedConnections).toBe(3);
    expect(pack.report.designRules.errors).toBeGreaterThan(0);
    expect(pack.report.blockers.length).toBeGreaterThan(0);
    expect(pack.drc.unroutedCount).toBe(3);
  });

  it('packs all files into a ZIP archive that unpacks to the same content', async () => {
    const pack = (await routed()).export({ creationDate: DATE, zip: true });
    expect(pack.zipName).toMatch(/\.zip$/);
    const unpacked = unzipSync(pack.zip!);
    expect(Object.keys(unpacked).sort()).toEqual(pack.files.map((entry) => entry.name).sort());
    for (const entry of pack.files) {
      // Compared as bytes: the CSV files start with a UTF-8 byte order mark that a text decoder would drop.
      expect(Buffer.from(unpacked[entry.name]!).equals(Buffer.from(entry.content, 'utf8')), entry.name).toBe(true);
    }
    expect(strFromU8(unpacked[pack.files[0]!.name]!).startsWith('%TF.GenerationSoftware')).toBe(true);
    expect((await routed()).export({ creationDate: DATE, zip: false }).zip).toBeUndefined();
  });

  it('honours the export settings: naming, origin, optional files', async () => {
    const b = await routed();
    const descriptive = b.export({ creationDate: DATE, naming: 'descriptive', includeBom: false, includePickPlace: false });
    expect(descriptive.files.filter((entry) => entry.kind === 'gerber').every((entry) => entry.name.endsWith('.gbr'))).toBe(true);
    expect(descriptive.files.some((entry) => entry.kind === 'bom' || entry.kind === 'pick_place')).toBe(false);
    b.board(36, 22, 10, 5); // the same board moved away from the document origin
    const moved = ledCircuit('moved');
    moved.board(36, 22, 10, 5);
    const outline = file(moved.export({ creationDate: DATE }), /\.GKO$/);
    expect(outline).toContain('X0Y22000000D02*'); // origin = bottom-left corner of the board
    const documentOrigin = file(moved.export({ creationDate: DATE, origin: 'document' }), /\.GKO$/);
    expect(documentOrigin).toContain('X10000000Y-5000000D02*');
  });

  it('only produces plain, safe file names from any project name', async () => {
    const b = await routed();
    b.apply(batch('Ad', [{ type: 'project.rename', name: '../../etc/passwd  Şemam: <v2>?' }]));
    const pack = b.export({ creationDate: DATE });
    for (const entry of pack.files) {
      expect(isSafeRelativeName(entry.name), entry.name).toBe(true);
      expect(entry.name).toMatch(/^[A-Za-z0-9._-]+$/);
    }
    expect(isSafeRelativeName(pack.zipName)).toBe(true);
    expect(sanitizeFileStem('Şemam: Güç Kartı')).toBe('Semam_Guc_Karti');
    expect(sanitizeFileStem('')).toBe('notreda-pcb');
    expect(sanitizeFileStem('CON')).toBe('notreda-pcb');
    expect(sanitizeFileStem('..')).toBe('notreda-pcb');
  });

  it('rejects unsafe paths in the module and in the Electron shell alike', () => {
    const unsafe = ['../evil.gbr', '..\\evil.gbr', '/etc/passwd', 'C:\\Windows\\system.ini', 'a/b.gbr', 'a\\b.gbr', 'nul', 'COM1.txt', 'x:y', '', '..', 'trailing.', 'bad\u0000name', 'what?.gbr', 'pipe|.gbr'];
    for (const name of unsafe) {
      expect(isSafeRelativeName(name), `module accepts "${name}"`).toBe(false);
      expect(electronPaths.isSafeFileName(name), `electron accepts "${name}"`).toBe(false);
      expect(electronPaths.resolveInside('C:\\exports', name)).toBeNull();
      expect(() => resolveInsideDirectory('C:\\exports', name, '\\')).toThrowError(/unsafe/i);
    }
    for (const name of ['board.GTL', 'LED_Devresi-PTH.DRL', 'rapor-2026.txt', 'a.b.c.zip']) {
      expect(isSafeRelativeName(name)).toBe(true);
      expect(electronPaths.isSafeFileName(name)).toBe(true);
    }
    expect(resolveInsideDirectory('C:\\exports\\', 'board.GTL', '\\')).toBe('C:\\exports\\board.GTL');
    expect(electronPaths.resolveInside('C:\\exports', 'board.GTL')).toMatch(/exports[\\/]board\.GTL$/);
    expect(electronPaths.isSafeFileName(42)).toBe(false);
    expect(isPortableAssetPath('models/dip8.glb')).toBe(true);
    for (const path of ['../models/dip8.glb', '/models/dip8.glb', 'C:/models/dip8.glb', 'models\\dip8.glb', 'https://example.com/x.glb', 'models/dip8.exe', 'models//dip8.glb', './dip8.glb']) {
      expect(isPortableAssetPath(path), path).toBe(false);
    }
  });

  it('serves only files inside the application folder through the Electron protocol handler', () => {
    const root = join(ROOT, 'dist-preview');
    expect(electronProtocol.resolveRequest(root, 'notreda://app/index.html')).toBe(join(root, 'index.html'));
    expect(electronProtocol.resolveRequest(root, 'notreda://app/')).toBe(join(root, 'index.html'));
    expect(electronProtocol.resolveRequest(root, 'notreda://app/assets/a.js')).toBe(join(root, 'assets', 'a.js'));
    const hostile = [
      'notreda://app/../package.json',
      'notreda://app/%2e%2e/%2e%2e/package.json',
      'notreda://app/..%5c..%5cpackage.json',
      'notreda://app/assets/..%2f..%2f..%2fpackage.json',
      'notreda://app/C:%5cWindows%5cwin.ini',
      'notreda://other/index.html',
      'file:///C:/Windows/win.ini',
      'https://example.com/index.html',
      'notreda://app/%00',
      'notreda://app/%zz',
      'not a url',
    ];
    for (const url of hostile) {
      const resolved = electronProtocol.resolveRequest(root, url);
      // Either refused, or a path strictly inside the application folder (the URL parser removes dot segments).
      if (resolved !== null) {
        const inside = relative(root, resolved);
        expect(inside !== '' && !inside.startsWith('..') && !isAbsolute(inside), `${url} -> ${resolved}`).toBe(true);
      }
    }
    for (const url of ['notreda://other/index.html', 'file:///C:/Windows/win.ini', 'https://example.com/index.html', 'not a url', 'notreda://app/%zz']) {
      expect(electronProtocol.resolveRequest(root, url), url).toBeNull();
    }
  });
});
