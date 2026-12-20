/** Bill of materials (Malzeme Listesi). */
import type { FootprintLibrary } from '../../footprints/registry';
import { translate } from '../../locales';
import { compareReferences } from '../../netlist/netlist';
import type { Project } from '../../shared/types';
import type { SymbolLibrary } from '../../symbols/registry';

export interface BomLine {
  references: string[];
  quantity: number;
  value: string;
  definitionId: string;
  description: string;
  footprintId: string;
  packageName: string;
  mounting: string;
}

export interface BomOptions {
  /** pcb = only parts that have a footprint on the board; all = every real part. */
  scope?: 'pcb' | 'all';
  locale?: string;
}

/**
 * Quotes a CSV field (RFC 4180) and neutralises spreadsheet formulas: a cell
 * that a spreadsheet would execute is prefixed with an apostrophe.
 */
export function csvField(value: string | number): string {
  let text = String(value);
  if (/^[=@\t\r]/.test(text) || (/^[+-]/.test(text) && /[(|!]/.test(text))) {
    text = `'${text}`;
  }
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvDocument(rows: Array<Array<string | number>>): string {
  // UTF-8 byte order mark so spreadsheet programs keep Turkish characters intact.
  return `\uFEFF${rows.map((row) => row.map((cell) => csvField(cell)).join(',')).join('\r\n')}\r\n`;
}

export function buildBom(project: Project, symbols: SymbolLibrary, footprints: FootprintLibrary, options: BomOptions = {}): BomLine[] {
  const scope = options.scope ?? 'pcb';
  const locale = options.locale === 'en' ? 'en' : 'tr';
  const placed = new Set(project.pcb.footprints.map((instance) => instance.componentId).filter((id): id is string => id !== null));
  const groups = new Map<string, BomLine>();
  for (const component of project.components) {
    const definition = symbols.getComponentDefinition(component.definitionId);
    if (!definition || definition.role !== 'part') {
      continue;
    }
    if (scope === 'pcb' && !placed.has(component.id)) {
      continue;
    }
    const footprintId = component.footprintId ?? '';
    const footprint = footprintId ? footprints.get(footprintId) : undefined;
    const key = `${definition.id}\u001f${component.value}\u001f${footprintId}`;
    let line = groups.get(key);
    if (!line) {
      line = {
        references: [],
        quantity: 0,
        value: component.value,
        definitionId: definition.id,
        description: definition.name[locale],
        footprintId,
        packageName: footprint?.packageName ?? '',
        mounting: footprint ? footprint.mounting : '',
      };
      groups.set(key, line);
    }
    line.references.push(component.reference);
    line.quantity += 1;
  }
  const lines = [...groups.values()];
  for (const line of lines) {
    line.references.sort(compareReferences);
  }
  lines.sort((a, b) => compareReferences(a.references[0] ?? '', b.references[0] ?? ''));
  return lines;
}

export function bomToCsv(lines: readonly BomLine[], locale = 'tr'): string {
  const header = ['bom.references', 'bom.quantity', 'bom.value', 'bom.description', 'bom.package', 'bom.footprint', 'bom.mounting'].map(
    (key) => translate(key, {}, locale),
  );
  const rows: Array<Array<string | number>> = [header];
  for (const line of lines) {
    rows.push([
      line.references.join(' '),
      line.quantity,
      line.value,
      line.description,
      line.packageName,
      line.footprintId,
      line.mounting === '' ? '' : translate(`mounting.${line.mounting}`, {}, locale),
    ]);
  }
  return csvDocument(rows);
}
