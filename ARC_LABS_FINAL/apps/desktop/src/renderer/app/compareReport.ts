/**
 * A project comparison (core: compareProjects) as sections of readable lines, in the language of
 * the interface. The comparison dialog shows them; "Save report" writes the same lines as text.
 */
import { sameCircuit, type ProjectComparison } from '@notreda/core/src/core/project/compare';
import { formatSI } from '@notreda/core/src/core/units/si';
import type { ComponentDefinition, LocalizedText, ParameterValue } from '@notreda/shared';

export type ReportTone = 'added' | 'removed' | 'changed';

export interface ReportLine {
  tone: ReportTone;
  text: string;
}

export interface ReportSection {
  id: 'project' | 'components' | 'nets' | 'wires' | 'settings' | 'extensions' | 'layout';
  title: string;
  lines: ReportLine[];
}

export interface ReportContext {
  /** Translation of the application (keys of the core catalogue). */
  t(key: string, params?: Record<string, string | number>): string;
  language: string;
  /** The definition of a part, from either version or the library. */
  definition(definitionId: string): ComponentDefinition | undefined;
}

/** Pins shown per net before the list is shortened. */
const PIN_LIST_LIMIT = 12;

const localized = (text: LocalizedText | undefined, language: string): string => (text ? (text[language] ?? text.tr ?? '') : '');

function pinList(pins: readonly string[]): string {
  if (pins.length <= PIN_LIST_LIMIT) return pins.join(', ');
  return `${pins.slice(0, PIN_LIST_LIMIT).join(', ')} … (+${pins.length - PIN_LIST_LIMIT})`;
}

function partName(context: ReportContext, definitionId: string): string {
  return localized(context.definition(definitionId)?.name, context.language) || definitionId;
}

function valueText(context: ReportContext, definitionId: string, parameterId: string, value: ParameterValue | null): string {
  const parameter = context.definition(definitionId)?.parameters.find((candidate) => candidate.id === parameterId);
  if (value === null) return context.t('compare.defaultValue');
  if (typeof value === 'number') return formatSI(value, parameter?.unit ?? '', { locale: context.language === 'en' ? 'en-US' : 'tr-TR', digits: 6 });
  if (typeof value === 'boolean') return context.t(value ? 'common.yes' : 'common.no');
  const option = parameter?.options?.find((candidate) => candidate.value === value);
  return option ? localized(option.label, context.language) : String(value);
}

function parameterName(context: ReportContext, definitionId: string, parameterId: string): string {
  const parameter = context.definition(definitionId)?.parameters.find((candidate) => candidate.id === parameterId);
  return localized(parameter?.name, context.language) || parameterId;
}

const plain = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

export function comparisonSections(comparison: ProjectComparison, context: ReportContext): ReportSection[] {
  const { t } = context;
  const sections: ReportSection[] = [];
  const add = (id: ReportSection['id'], title: string, lines: ReportLine[]): void => {
    if (lines.length > 0) sections.push({ id, title, lines });
  };

  add(
    'project',
    t('compare.projectName'),
    comparison.name.before === comparison.name.after ? [] : [{ tone: 'changed', text: `${comparison.name.before} → ${comparison.name.after}` }],
  );

  const components: ReportLine[] = [];
  for (const component of comparison.components.added) components.push({ tone: 'added', text: `${component.reference} — ${partName(context, component.definitionId)}` });
  for (const component of comparison.components.removed) components.push({ tone: 'removed', text: `${component.reference} — ${partName(context, component.definitionId)}` });
  for (const change of comparison.components.changed) {
    const parts: string[] = [];
    if (change.renamed) parts.push(t('compare.renamed', { before: change.before.reference, after: change.after.reference }));
    if (change.replaced) parts.push(t('compare.replaced', { before: partName(context, change.before.definitionId), after: partName(context, change.after.definitionId) }));
    for (const parameter of change.parameters) {
      const definitionId = change.after.definitionId;
      parts.push(`${parameterName(context, definitionId, parameter.parameterId)}: ${valueText(context, change.before.definitionId, parameter.parameterId, parameter.before)} → ${valueText(context, definitionId, parameter.parameterId, parameter.after)}`);
    }
    if (change.moved) parts.push(t('compare.moved'));
    if (change.relabelled) parts.push(t('compare.relabelled'));
    components.push({ tone: 'changed', text: `${change.after.reference}: ${parts.join('; ')}` });
  }
  add('components', t('compare.components'), components);

  const nets: ReportLine[] = [];
  for (const net of comparison.nets.added) nets.push({ tone: 'added', text: `${t('compare.netAdded', { name: net.after ?? '' })}: ${pinList(net.joined)}` });
  for (const net of comparison.nets.removed) nets.push({ tone: 'removed', text: `${t('compare.netRemoved', { name: net.before ?? '' })}: ${pinList(net.left)}` });
  for (const net of comparison.nets.changed) {
    const name = net.before === net.after ? (net.after ?? '') : `${net.before} → ${net.after}`;
    const parts: string[] = [];
    if (net.joined.length > 0) parts.push(`${t('compare.joined')}: ${pinList(net.joined)}`);
    if (net.left.length > 0) parts.push(`${t('compare.left')}: ${pinList(net.left)}`);
    nets.push({ tone: 'changed', text: `${t('compare.netChanged', { name })} — ${parts.join(' · ')}` });
  }
  for (const net of comparison.nets.renamed) nets.push({ tone: 'changed', text: t('compare.netRenamed', { before: net.before, after: net.after }) });
  add('nets', t('compare.nets'), nets);

  const wires: ReportLine[] = [];
  for (const wire of comparison.wires.added) wires.push({ tone: 'added', text: `${wire.from} ↔ ${wire.to} (${t(`wireKinds.${wire.kind}`)})` });
  for (const wire of comparison.wires.removed) wires.push({ tone: 'removed', text: `${wire.from} ↔ ${wire.to} (${t(`wireKinds.${wire.kind}`)})` });
  add('wires', t('compare.wires'), wires);

  add(
    'settings',
    t('compare.settings'),
    comparison.settings.map((change) => ({ tone: 'changed' as const, text: `${change.path}: ${plain(change.before)} → ${plain(change.after)}` })),
  );
  add(
    'extensions',
    t('compare.extensions'),
    comparison.extensions.map((key) => ({ tone: 'changed' as const, text: key })),
  );

  const itemName = (item: string): string => t(`compare.item${item.charAt(0).toUpperCase()}${item.slice(1)}`);
  const layout: ReportLine[] = [];
  const layoutLines = (title: string, differences: ProjectComparison['layout']['pcb'], changed: boolean): void => {
    for (const difference of differences) layout.push({ tone: 'changed', text: `${title}: ${itemName(difference.item)} ${difference.before} → ${difference.after}` });
    if (changed && differences.length === 0) layout.push({ tone: 'changed', text: `${title}: ${t('compare.layoutOther')}` });
  };
  layoutLines(t('compare.schematic'), comparison.layout.schematic, comparison.layout.schematicChanged);
  layoutLines(t('compare.pcb'), comparison.layout.pcb, comparison.layout.pcbChanged);
  add('layout', t('compare.layout'), layout);
  return sections;
}

/** One sentence on the whole: identical, the same circuit, or another circuit. */
export function comparisonVerdict(comparison: ProjectComparison, context: ReportContext): string {
  const { t } = context;
  const verdict = comparison.identical ? t('compare.identical') : sameCircuit(comparison) ? t('compare.sameCircuit') : t('compare.otherCircuit');
  return comparison.sameProject ? verdict : `${verdict} ${t('compare.otherProject')}`;
}

/** The report as text, for saving. */
export function comparisonText(comparison: ProjectComparison, context: ReportContext, versions: { before: string; after: string }): string {
  const marks: Record<ReportTone, string> = { added: '+', removed: '-', changed: '~' };
  const lines = [context.t('compare.title'), `${versions.before} → ${versions.after}`, '', comparisonVerdict(comparison, context)];
  for (const section of comparisonSections(comparison, context)) {
    lines.push('', section.title);
    for (const line of section.lines) lines.push(`  ${marks[line.tone]} ${line.text}`);
  }
  return `${lines.join('\n')}\n`;
}
