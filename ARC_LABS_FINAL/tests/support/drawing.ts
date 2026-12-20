/**
 * What makes a schematic a clean drawing, for the tests that look at drawings the application
 * makes itself: no slanted wire, no wire over a symbol, no two wires of different nets on one
 * line, and exactly the nets of the project.
 */
import { analyzeSchematic, deriveNets, indexSheet, placedBounds, runErc, wirePolyline, type Project as EdaProject, type Vec2 } from '@notreda/pcb-schematic';
import type { EdaBench } from './eda';

export interface Segment {
  a: Vec2;
  b: Vec2;
  wireId: string;
  group: number;
}

/** Every straight piece of every wire of the first sheet, with the part of the drawing it belongs to. */
export function segmentsOf(project: EdaProject, bench: EdaBench): Segment[] {
  const sheet = project.schematic.sheets[0];
  if (!sheet) return [];
  const index = indexSheet(sheet, bench.module.symbols);
  const connectivity = analyzeSchematic(project, bench.module.symbols);
  const groupOfWire = new Map<string, number>();
  for (const group of connectivity.groups) for (const wire of group.wires) groupOfWire.set(wire.id, group.index);
  const segments: Segment[] = [];
  for (const wire of sheet.wires) {
    const polyline = wirePolyline(index, wire) ?? [];
    for (let position = 0; position + 1 < polyline.length; position += 1) {
      segments.push({ a: polyline[position] as Vec2, b: polyline[position + 1] as Vec2, wireId: wire.id, group: groupOfWire.get(wire.id) ?? -1 });
    }
  }
  return segments;
}

const horizontal = (segment: Segment): boolean => segment.a.y === segment.b.y;
const span = (segment: Segment): [number, number] => (horizontal(segment) ? [Math.min(segment.a.x, segment.b.x), Math.max(segment.a.x, segment.b.x)] : [Math.min(segment.a.y, segment.b.y), Math.max(segment.a.y, segment.b.y)]);

/** What is wrong with a drawing as a drawing; an empty list for a clean one. */
export function drawingProblems(project: EdaProject, bench: EdaBench): string[] {
  const problems: string[] = [];
  const sheet = project.schematic.sheets[0];
  if (!sheet) return ['no sheet'];
  const segments = segmentsOf(project, bench);
  for (const segment of segments) {
    if (segment.a.x !== segment.b.x && segment.a.y !== segment.b.y) problems.push(`slanted wire ${segment.wireId}`);
  }
  // No wire runs over the body of a symbol.
  for (const symbol of sheet.symbols) {
    const unit = bench.module.symbols.getSymbol(symbol.symbolId)?.units[symbol.unit];
    if (!unit) continue;
    const body = placedBounds(symbol, unit, true);
    for (const segment of segments) {
      const minX = Math.min(segment.a.x, segment.b.x);
      const maxX = Math.max(segment.a.x, segment.b.x);
      const minY = Math.min(segment.a.y, segment.b.y);
      const maxY = Math.max(segment.a.y, segment.b.y);
      // The pins of the symbol end at its body: a piece that merely touches the edge is the wire of such a pin.
      if (maxX > body.minX + 0.6 && minX < body.maxX - 0.6 && maxY > body.minY + 0.6 && minY < body.maxY - 0.6) problems.push(`wire ${segment.wireId} over symbol ${symbol.id}`);
    }
  }
  // No two wires of different nets lie on each other.
  for (let first = 0; first < segments.length; first += 1) {
    for (let second = first + 1; second < segments.length; second += 1) {
      const a = segments[first] as Segment;
      const b = segments[second] as Segment;
      if (a.group === b.group || horizontal(a) !== horizontal(b)) continue;
      const sameLine = horizontal(a) ? a.a.y === b.a.y : a.a.x === b.a.x;
      if (!sameLine) continue;
      const [aLow, aHigh] = span(a);
      const [bLow, bHigh] = span(b);
      if (Math.min(aHigh, bHigh) - Math.max(aLow, bLow) > 1e-6) problems.push(`wires ${a.wireId} and ${b.wireId} of different nets on one line`);
    }
  }
  // A pin never lies on a wire it is not connected to.
  const erc = runErc(project, bench.module.symbols, { locale: 'tr', footprints: bench.module.footprints });
  for (const violation of erc.violations) {
    if (violation.ruleId === 'ERC_VISUAL_OVERLAP' || violation.ruleId === 'ERC_INCONSISTENT_CONNECTIVITY') problems.push(`${violation.ruleId}: ${violation.message}`);
  }
  // The drawing connects the nets of the project and nothing else.
  if (deriveNets(project, bench.module.symbols, bench.module.idGenerator).changed) problems.push('the drawing does not connect the nets of the project');
  if (analyzeSchematic(project, bench.module.symbols).invalidReferences.length > 0) problems.push('a wire ends on something that is not there');
  return problems;
}

/** Places where two wires of different nets cross. */
export function crossings(project: EdaProject, bench: EdaBench): number {
  const segments = segmentsOf(project, bench);
  let count = 0;
  for (const a of segments) {
    if (!horizontal(a)) continue;
    for (const b of segments) {
      if (horizontal(b) || a.group === b.group) continue;
      const [aLow, aHigh] = span(a);
      const [bLow, bHigh] = span(b);
      if (b.a.x > aLow && b.a.x < aHigh && a.a.y > bLow && a.a.y < bHigh) count += 1;
    }
  }
  return count;
}
