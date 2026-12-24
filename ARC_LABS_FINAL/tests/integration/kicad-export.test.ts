/**
 * KiCad files of finished circuits: well-formed, complete, the same every time, and with the nets and the
 * geometry of the project. `npm run verify:kicad` opens them with KiCad itself.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { exportKicad, kicadArchive } from '@notreda/pcb-schematic';
import { kicadCase, type KicadCase } from '../support/kicadCircuits';

type Node = (string | Node)[];

/** A small reader: enough to see that the parentheses close and to look things up. */
function parse(text: string): Node {
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[()]|[^\s()]+/g) ?? [];
  const stack: Node[] = [[]];
  for (const token of tokens) {
    if (token === '(') stack.push([]);
    else if (token === ')') {
      const done = stack.pop() as Node;
      if (stack.length === 0) throw new Error('unbalanced');
      stack[stack.length - 1]?.push(done);
    } else stack[stack.length - 1]?.push(token.startsWith('"') ? token.slice(1, -1).replace(/\\(.)/g, '$1') : token);
  }
  if (stack.length !== 1) throw new Error('unbalanced');
  return stack[0]?.[0] as Node;
}
const children = (node: Node, name: string): Node[] => node.filter((entry): entry is Node => Array.isArray(entry) && entry[0] === name);
const numbers = (node: Node | undefined): number[] => (node ?? []).slice(1).map(Number);

let led: KicadCase;
let gate: KicadCase;
beforeAll(async () => {
  led = await kicadCase('led-on-direnci');
  gate = await kicadCase('npn-anahtar-led');
}, 60_000);

const file = (found: KicadCase, ending: string): string => found.result.files.find((entry) => entry.name.endsWith(ending))?.content ?? '';

describe('KiCad files', () => {
  it('are a project with sheet, board and libraries, the same every time', () => {
    const names = led.result.files.map((entry) => entry.name);
    expect(names).toContain('LED_ve_On_Direnc.kicad_pro');
    for (const ending of ['.kicad_sch', '.kicad_pcb', '.kicad_sym', 'sym-lib-table', 'fp-lib-table']) expect(names.some((name) => name.endsWith(ending)), ending).toBe(true);
    expect(names.filter((name) => name.endsWith('.kicad_mod')).length).toBeGreaterThanOrEqual(3);
    expect(JSON.parse(file(led, '.kicad_pro')).net_settings.classes[0].name).toBe('Default');
    const archive = unzipSync(kicadArchive(led.result));
    expect(Object.keys(archive).every((name) => name.startsWith('LED_ve_On_Direnc/'))).toBe(true);
    expect(strFromU8(archive['LED_ve_On_Direnc/LED_ve_On_Direnc.kicad_sch'] as Uint8Array)).toBe(file(led, '.kicad_sch'));
  });

  it('draw every part on the grid of KiCad, with its reference and value', () => {
    const sheet = parse(file(gate, '.kicad_sch'));
    expect(sheet[0]).toBe('kicad_sch');
    const placed = children(sheet, 'symbol');
    const drawn = new Set(gate.eda.schematic.sheets.flatMap((entry) => entry.symbols.map((symbol) => symbol.componentId)));
    expect(placed).toHaveLength(gate.eda.schematic.sheets.flatMap((entry) => entry.symbols).length);
    const references = placed.map((symbol) => children(symbol, 'property').find((entry) => entry[1] === 'Reference')?.[2]);
    expect([...references].sort()).toEqual(gate.eda.components.filter((component) => drawn.has(component.id)).map((component) => component.reference).sort());
    for (const wire of children(sheet, 'wire')) {
      for (const point of children(children(wire, 'pts')[0] as Node, 'xy')) for (const value of numbers(point)) expect(Math.abs(value / 1.27 - Math.round(value / 1.27))).toBeLessThan(1e-4);
    }
    const library = children(sheet, 'lib_symbols')[0] as Node;
    const known = new Set(children(library, 'symbol').map((symbol) => symbol[1]));
    for (const symbol of placed) expect(known.has(children(symbol, 'lib_id')[0]?.[1] as string)).toBe(true);
  });

  it('carry footprints, tracks and nets of the board', () => {
    for (const found of [led, gate]) {
      const board = parse(file(found, '.kicad_pcb'));
      const { pcb, nets } = found.eda;
      expect(children(board, 'footprint')).toHaveLength(pcb.footprints.length + pcb.holes.length);
      expect(children(board, 'segment')).toHaveLength(pcb.tracks.length);
      expect(children(board, 'via')).toHaveLength(pcb.vias.length);
      const joined = nets.filter((net) => net.pins.length > 1);
      const named = children(board, 'net').map((net) => net[2] as string);
      expect(named.filter((name) => name !== '' && !name.startsWith('unconnected'))).toHaveLength(joined.length);
      // Every pad of a net carries it: as many as the net has pins on the board.
      const pads = children(board, 'footprint').flatMap((footprint) => children(footprint, 'pad'));
      expect(pads.filter((pad) => children(pad, 'net').length > 0).length).toBeGreaterThanOrEqual(joined.reduce((sum, net) => sum + net.pins.filter((pin) => pcb.footprints.some((entry) => entry.componentId === pin.componentId)).length, 0));
      const edge = children(board, 'gr_line').filter((entry) => children(entry, 'layer')[0]?.[1] === 'Edge.Cuts');
      expect(edge).toHaveLength(pcb.board.outline.length);
    }
  });

  it('say what they do not hold', () => {
    const bare = { ...led.eda, pcb: { ...led.eda.pcb, footprints: [], tracks: [], vias: [], zones: [] } };
    const empty = { get: () => undefined } as never;
    const symbols = { getSymbol: () => undefined, symbolForComponent: () => undefined, getComponentDefinition: () => undefined } as never;
    expect(exportKicad({ ...bare, schematic: { ...bare.schematic, sheets: [] } }, empty, symbols, { locale: 'en' }).notes.join(' ')).toContain('nothing is placed yet');
  });
});
