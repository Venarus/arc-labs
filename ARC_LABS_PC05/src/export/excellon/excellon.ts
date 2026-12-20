/**
 * NC drill export in the XNC subset of the Excellon format
 * (Ucamco "XNC Format Specification", revision 2021.11):
 *   header  M48 / METRIC / TnnCd.ddd / %
 *   body    G05 (drill mode), tool selection, X..Y.. with explicit decimal points,
 *           routed slots as G00 / M15 / G01 / M16, end of file M30
 * Plated and non-plated holes go into separate files, announced with
 * "; #@! TF.FileFunction" comment attributes.
 */
import { pcbToFabNm, type FabTransform } from '../../geometry/transform';
import type { FlatPcb } from '../../pcb/flatten';
import { formatNmAsMm } from '../../shared/units';

export interface DrillHit {
  /** Fabrication coordinates in nanometres (+Y up). */
  x: number;
  y: number;
  diameter: number;
  /** End point of an oblong hole. */
  slotTo?: { x: number; y: number };
  source: 'pad' | 'via' | 'hole';
}

export interface DrillSet {
  plated: DrillHit[];
  nonPlated: DrillHit[];
}

export function collectDrills(flat: FlatPcb, transform: FabTransform): DrillSet {
  const set: DrillSet = { plated: [], nonPlated: [] };
  for (const item of flat.items) {
    if (item.kind === 'track' || item.kind === 'zone' || !item.drill) {
      continue;
    }
    const at = pcbToFabNm(item.drill.x, item.drill.y, transform);
    const hit: DrillHit = { x: at.x, y: at.y, diameter: item.drill.diameter, source: item.kind };
    if (item.drill.slot) {
      const a = pcbToFabNm(item.drill.slot.x1, item.drill.slot.y1, transform);
      const b = pcbToFabNm(item.drill.slot.x2, item.drill.slot.y2, transform);
      hit.x = a.x;
      hit.y = a.y;
      hit.slotTo = { x: b.x, y: b.y };
    }
    (item.drill.plated ? set.plated : set.nonPlated).push(hit);
  }
  const order = (a: DrillHit, b: DrillHit): number => a.diameter - b.diameter || a.x - b.x || a.y - b.y;
  set.plated.sort(order);
  set.nonPlated.sort(order);
  return set;
}

export interface ExcellonOptions {
  plated: boolean;
  copperLayerCount: number;
  softwareVersion: string;
  creationDate: string;
}

export interface ExcellonResult {
  content: string;
  toolCount: number;
  hitCount: number;
  slotCount: number;
  tools: Array<{ number: number; diameterMm: number; count: number }>;
}

function coordinate(nm: number): string {
  return formatNmAsMm(nm, 4);
}

export function buildExcellon(hits: readonly DrillHit[], options: ExcellonOptions): ExcellonResult {
  const diameters = [...new Set(hits.map((hit) => hit.diameter))].sort((a, b) => a - b);
  const toolOf = new Map<number, number>();
  diameters.forEach((diameter, index) => {
    toolOf.set(diameter, index + 1);
  });
  const lines: string[] = ['M48'];
  lines.push(`; DRILL file {NOTREDA Labs pcb-schematic ${options.softwareVersion}}`);
  lines.push('; FORMAT={-:-/ absolute / metric / decimal}');
  lines.push(`; #@! TF.CreationDate,${options.creationDate}`);
  lines.push(`; #@! TF.GenerationSoftware,NOTREDA Labs,pcb-schematic,${options.softwareVersion}`);
  lines.push(
    options.plated
      ? `; #@! TF.FileFunction,Plated,1,${Math.max(1, options.copperLayerCount)},PTH`
      : `; #@! TF.FileFunction,NonPlated,1,${Math.max(1, options.copperLayerCount)},NPTH`,
  );
  lines.push('METRIC');
  for (const diameter of diameters) {
    lines.push(`T${String(toolOf.get(diameter)).padStart(2, '0')}C${formatNmAsMm(diameter, 3)}`);
  }
  lines.push('%');
  lines.push('G05');
  let slotCount = 0;
  const tools: ExcellonResult['tools'] = [];
  for (const diameter of diameters) {
    const number = toolOf.get(diameter) as number;
    const members = hits.filter((hit) => hit.diameter === diameter);
    tools.push({ number, diameterMm: diameter / 1e6, count: members.length });
    lines.push(`T${String(number).padStart(2, '0')}`);
    for (const hit of members) {
      if (hit.slotTo) {
        slotCount += 1;
        lines.push(`G00X${coordinate(hit.x)}Y${coordinate(hit.y)}`);
        lines.push('M15');
        lines.push(`G01X${coordinate(hit.slotTo.x)}Y${coordinate(hit.slotTo.y)}`);
        lines.push('M16');
        lines.push('G05');
      } else {
        lines.push(`X${coordinate(hit.x)}Y${coordinate(hit.y)}`);
      }
    }
  }
  lines.push('M30');
  return { content: `${lines.join('\n')}\n`, toolCount: diameters.length, hitCount: hits.length, slotCount, tools };
}
