/**
 * Homework as files: the teacher writes a task (`.arcodev`), the learner opens it, builds the circuit and hands
 * in a file (`.arcteslim`) that the teacher opens again. No account and no server: the files go the way the
 * class already uses. The points are computed anew when the work is opened, never taken from the file.
 */
import { loadProjectFromValue, safeJsonParse } from '@notreda/core/src/core/project/serialization';
import { readLibraryExtension } from '@notreda/components';
import type { ComponentDefinition, ParameterValue, Project } from '@notreda/shared';
import { formatEngineering } from '@notreda/simulation';
import { currentOf, type Goal } from '../../../integration/simulation/goals';
import type { HeadlessRun } from '../../../integration/simulation/headless';

export const HOMEWORK_FORMAT = 'arc-labs-odev';
export const HANDED_IN_FORMAT = 'arc-labs-teslim';

export interface Homework {
  format: typeof HOMEWORK_FORMAT;
  version: 1;
  id: string;
  title: string;
  instructions: string;
  goals: Goal[];
  /** The circuit the learner starts from. */
  project: Project;
}

export interface HandedIn {
  format: typeof HANDED_IN_FORMAT;
  version: 1;
  homeworkId: string;
  title: string;
  student: string;
  handedInAt: string;
  goals: Goal[];
  project: Project;
}

const KINDS = new Set<Goal['kind']>(['lit', 'dark', 'current', 'voltage', 'quantity', 'serial', 'safe']);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, limit: number): string => (typeof value === 'string' ? value.slice(0, limit) : '');
const number = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/** Goals from a file: only what the checker knows, with bounded texts. */
export function readGoals(value: unknown): Goal[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 40).flatMap((entry): Goal[] => {
    if (!isRecord(entry) || !KINDS.has(entry.kind as Goal['kind'])) return [];
    const words = Array.isArray(entry.text) ? entry.text : [];
    const turkish = text(words[0], 300);
    const state = isRecord(entry.state)
      ? Object.fromEntries(
          Object.entries(entry.state)
            .slice(0, 20)
            .flatMap(([reference, values]) => (isRecord(values) ? [[reference.slice(0, 20), Object.fromEntries(Object.entries(values).filter(([, item]) => ['string', 'number', 'boolean'].includes(typeof item)))]] : [])),
        )
      : undefined;
    const goal: Record<string, unknown> = { kind: entry.kind, text: [turkish, text(words[1], 300) || turkish] };
    for (const key of ['part', 'plus', 'minus', 'quantity', 'contains']) if (typeof entry[key] === 'string') goal[key] = text(entry[key], 120);
    for (const key of ['min', 'max'] as const) if (number(entry[key]) !== undefined) goal[key] = entry[key];
    if (entry.magnitude === true) goal.magnitude = true;
    if (state) goal.state = state;
    const after = number(entry.after);
    if (after !== undefined) goal.after = Math.min(10, Math.max(1e-4, after));
    return [goal as unknown as Goal];
  });
}

function readFile(source: string, format: string): Record<string, unknown> | null {
  try {
    const value = safeJsonParse(source);
    return isRecord(value) && value.format === format && value.version === 1 ? value : null;
  } catch {
    return null;
  }
}

function readProject(value: unknown): Project | null {
  try {
    return loadProjectFromValue(value).project;
  } catch {
    return null;
  }
}

export function readHomework(source: string): Homework | null {
  const value = readFile(source, HOMEWORK_FORMAT);
  const project = value && readProject(value.project);
  if (!value || !project) return null;
  return { format: HOMEWORK_FORMAT, version: 1, id: text(value.id, 80), title: text(value.title, 200), instructions: text(value.instructions, 4000), goals: readGoals(value.goals), project };
}

export function readHandedIn(source: string): HandedIn | null {
  const value = readFile(source, HANDED_IN_FORMAT);
  const project = value && readProject(value.project);
  if (!value || !project) return null;
  return {
    format: HANDED_IN_FORMAT,
    version: 1,
    homeworkId: text(value.homeworkId, 80),
    title: text(value.title, 200),
    student: text(value.student, 120),
    handedInAt: text(value.handedInAt, 40),
    goals: readGoals(value.goals),
    project,
  };
}

const E = (value: number): number => Number(value.toPrecision(3));

/**
 * Goals a finished circuit suggests: what its lamps, motors and resistors do right now, with room for part
 * tolerances. The positions of its switches and sensors belong to the goal.
 */
export function suggestGoals(run: HeadlessRun, resolve: (definitionId: string) => ComponentDefinition | undefined): Goal[] {
  const { project, result } = run;
  const goals: Goal[] = [];
  const state: Record<string, Record<string, ParameterValue>> = {};
  for (const component of project.components) {
    const definition = resolve(component.definitionId);
    const movable = new Set((definition ? (readLibraryExtension(definition)?.movableParts ?? []) : []).map((part) => part.parameter));
    const values = Object.fromEntries((definition?.parameters ?? []).filter((parameter) => movable.has(parameter.id)).map((parameter) => [parameter.id, component.parameters[parameter.id] ?? parameter.default]));
    if (Object.keys(values).length > 0) state[component.reference] = values;
  }
  const shared = Object.keys(state).length > 0 ? { state } : {};
  const format = (value: number, unit: string, locale: 'tr' | 'en'): string => formatEngineering(value, unit, { locale, digits: 3 });
  const range = (value: number, unit: string, locale: 'tr' | 'en'): string => `${format(value * 0.9, unit, locale)} – ${format(value * 1.1, unit, locale)}`;
  for (const component of project.components) {
    const quantities = result.componentStates?.find((entry) => entry.componentId === component.id)?.quantities ?? {};
    const { reference } = component;
    if (typeof quantities.brightness === 'number') {
      const lit = quantities.brightness >= 0.02;
      goals.push({ kind: lit ? 'lit' : 'dark', part: reference, ...shared, text: lit ? [`${reference} yanıyor`, `${reference} is lit`] : [`${reference} sönük`, `${reference} is dark`] });
    }
    if (typeof quantities.motorSpeed === 'number') {
      const turning = Math.abs(quantities.motorSpeed) > 1;
      goals.push({ kind: 'quantity', part: reference, quantity: 'motorSpeed', magnitude: true, ...(turning ? { min: E(Math.abs(quantities.motorSpeed) * 0.5) } : { max: 1 }), ...shared, text: turning ? [`${reference} dönüyor`, `${reference} turns`] : [`${reference} duruyor`, `${reference} stands still`] });
    }
    const model = resolve(component.definitionId);
    const passive = model?.category === 'resistors' || typeof quantities.brightness === 'number';
    const current = currentOf(project, result, reference);
    if (passive && current !== null && current > 1e-7) {
      goals.push({ kind: 'current', part: reference, min: E(current * 0.9), max: E(current * 1.1), ...shared, text: [`${reference} akımı ${range(current, 'A', 'tr')}`, `Current of ${reference} ${range(current, 'A', 'en')}`] });
    }
  }
  goals.push({ kind: 'safe', ...shared, text: ['Hiçbir parça sınırını aşmıyor', 'No part is beyond its limits'] });
  return goals;
}

/** Points of a hundred. */
export const pointsOf = (met: number, total: number): number => (total === 0 ? 0 : Math.round((met / total) * 100));

/** A table for a spreadsheet; a semicolon separates, as spreadsheets in Turkish expect it. */
export function gradesCsv(rows: readonly { student: string; title: string; met: number; total: number; handedInAt: string }[], heads: readonly string[]): string {
  // A cell that begins like a formula would be run by the spreadsheet.
  const cell = (value: string | number): string => {
    const plain = String(value).replace(/^([=+\-@\t\r])/, "'$1");
    return /[";\n]/.test(plain) ? `"${plain.replace(/"/g, '""')}"` : plain;
  };
  return [heads, ...rows.map((row) => [row.student, row.title, row.met, row.total, pointsOf(row.met, row.total), row.handedInAt])].map((line) => line.map(cell).join(';')).join('\r\n');
}
