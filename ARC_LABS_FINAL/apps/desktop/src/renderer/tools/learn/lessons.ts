/**
 * Lessons: the circuits of the library in an order one can learn them in, each with three things to do -
 * let it run, measure a value, change something - that the application checks by itself.
 */
import type { CircuitEntry, CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import { parseSI } from '@notreda/core/src/core/units/si';
import type { Project } from '@notreda/shared';

export interface MeasureTask {
  kind: 'measure';
  label: string;
  when: string | null;
  /** The value in the unit without prefix. */
  expected: number;
  /** Unit with its prefix, as the answer is asked for ("mA"). */
  unit: string;
  factor: number;
}

/** Digital circuits: is the output high or low? */
export interface LogicTask {
  kind: 'logic';
  label: string;
  when: string | null;
  expected: 0 | 1;
}

export interface TryTask {
  kind: 'try';
  text: string;
  /** Parts the text names; changing one of them is what is looked for. */
  references: string[];
}

export type LessonTask = { kind: 'run' } | MeasureTask | LogicTask | TryTask;

/** The circuits in the order of the lessons: by subject, the easier ones first. */
export function lessonOrder(index: CircuitLibraryIndex): CircuitEntry[] {
  const rank = new Map(index.categories.map((category, position) => [category.id, position]));
  return index.circuits
    .map((circuit, position) => ({ circuit, position }))
    .sort((a, b) => (rank.get(a.circuit.category) ?? 99) - (rank.get(b.circuit.category) ?? 99) || a.circuit.level - b.circuit.level || a.position - b.position)
    .map(({ circuit }) => circuit);
}

const PREFIXES: Readonly<Record<string, number>> = { p: 1e-12, n: 1e-9, µ: 1e-6, μ: 1e-6, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6 };
const UNIT = /^(p|n|µ|μ|u|m|k|M)?(V|A|Hz|W|Ω|s)$/;

/** "8,975 mA" as a value with its unit; null for texts, percentages and logic levels. */
export function parseQuantity(text: string): { value: number; unit: string; factor: number } | null {
  const match = /^([−-]?[\d.]+(?:,\d+)?)\s*(\S+)$/.exec(text.trim());
  if (!match) return null;
  const unit = UNIT.exec(match[2] ?? '');
  if (!unit) return null;
  const number = Number((match[1] ?? '').replace('−', '-').replace(/\./g, '').replace(',', '.'));
  const factor = unit[1] ? (PREFIXES[unit[1]] ?? 1) : 1;
  return Number.isFinite(number) ? { value: number * factor, unit: match[2] ?? '', factor } : null;
}

/** The value worth measuring: one that is not zero and not simply the supply. */
function measureTask(circuit: CircuitEntry): MeasureTask | null {
  const candidates = circuit.results.flatMap((result) => {
    const quantity = parseQuantity(result.expected);
    return quantity && Math.abs(quantity.value) > 1e-9 ? [{ result, quantity }] : [];
  });
  // A state that needs a part to be operated first is harder: it is taken only when there is no other.
  const chosen = candidates.find(({ result, quantity }) => !result.when && /[VA]$/.test(quantity.unit)) ?? candidates.find(({ result }) => !result.when) ?? candidates[0];
  return chosen ? { kind: 'measure', label: chosen.result.label, when: chosen.result.when ?? null, expected: chosen.quantity.value, unit: chosen.quantity.unit, factor: chosen.quantity.factor } : null;
}

function logicTask(circuit: CircuitEntry): LogicTask | null {
  const level = circuit.results.find((result) => /^[01] \(/.test(result.expected));
  return level ? { kind: 'logic', label: level.label, when: level.when ?? null, expected: level.expected.startsWith('1') ? 1 : 0 } : null;
}

export function tasksOf(circuit: CircuitEntry): LessonTask[] {
  const measure = measureTask(circuit) ?? logicTask(circuit);
  const known = new Set(circuit.materials.map((material) => material.reference));
  return [
    { kind: 'run' },
    ...(measure ? [measure] : []),
    ...circuit.tryIt.map((text): TryTask => ({ kind: 'try', text, references: [...new Set(text.match(/\b[A-Z]{1,3}\d{1,2}\b/g) ?? [])].filter((reference) => known.has(reference)) })),
  ];
}

/** An answer counts when it is within five percent; the unit may be written or left out. */
export function answerFits(input: string, task: MeasureTask): boolean {
  const base = task.unit.replace(/^(p|n|µ|μ|u|m|k|M)(?=.)/, '');
  const plain = /^[−-]?[\d.,]+$/.test(input.trim());
  const value = plain ? (parseSI(input.replace('−', '-'), '') ?? Number.NaN) * task.factor : (parseSI(input.replace('−', '-'), base) ?? Number.NaN);
  return Number.isFinite(value) && Math.abs(Math.abs(value) - Math.abs(task.expected)) <= Math.abs(task.expected) * 0.05;
}

const sketch = (project: Project): string => JSON.stringify((project.extensions?.['@notreda/simulation'] as { sketches?: unknown } | undefined)?.sketches ?? null);

/** Whether a part that a task names was changed, taken out or wired differently since the lesson was opened. */
export function wasTried(task: TryTask, before: Project, now: Project): boolean {
  if (before === now) return false;
  const references = task.references.length > 0 ? task.references : null;
  const describe = (project: Project, reference: string): string => {
    const part = project.components.find((component) => component.reference === reference);
    if (!part) return 'gone';
    const nets = project.nets.filter((net) => net.pins.some((pin) => pin.componentId === part.id)).map((net) => [net.pins.filter((pin) => pin.componentId === part.id).map((pin) => pin.pinId), net.pins.length]);
    return JSON.stringify([part.parameters, nets]);
  };
  if (references) return references.some((reference) => describe(before, reference) !== describe(now, reference)) || sketch(before) !== sketch(now);
  return JSON.stringify([before.components, before.nets, before.settings.simulation]) !== JSON.stringify([now.components, now.nets, now.settings.simulation]) || sketch(before) !== sketch(now);
}

/** Three stars for everything done, at least one for a circuit that ran. */
export function lessonStars(done: number, total: number): number {
  if (done === 0) return 0;
  return done >= total ? 3 : done * 2 >= total ? 2 : 1;
}
