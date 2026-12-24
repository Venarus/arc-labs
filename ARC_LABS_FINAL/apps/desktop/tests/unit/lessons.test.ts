/** The order of the lessons, their tasks and the checks of what the learner did. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import type { Project } from '@notreda/shared';
import { describe, expect, it } from 'vitest';
import { answerFits, lessonOrder, lessonStars, parseQuantity, tasksOf, wasTried, type MeasureTask, type TryTask } from '../../src/renderer/tools/learn/lessons';

const library = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../education/library');
const index = JSON.parse(readFileSync(path.join(library, 'index.json'), 'utf8')) as CircuitLibraryIndex;
const open = (id: string): Project => JSON.parse(readFileSync(path.join(library, 'projects', `${id}.json`), 'utf8')) as Project;

describe('lessons', () => {
  const order = lessonOrder(index);
  it('hold every circuit once, by subject and from easy to hard', () => {
    expect(new Set(order.map((circuit) => circuit.id)).size).toBe(index.circuits.length);
    for (const category of index.categories) {
      const levels = order.filter((circuit) => circuit.category === category.id).map((circuit) => circuit.level);
      expect(levels).toEqual([...levels].sort());
    }
    expect(order[0]?.category).toBe('temel-dc');
  });

  it('give every circuit something to do and 200 of them a value to find', () => {
    const tasks = order.map(tasksOf);
    expect(tasks.every((list) => list.length >= 2)).toBe(true);
    expect(tasks.filter((list) => list.some((task) => task.kind === 'measure' || task.kind === 'logic')).length).toBeGreaterThanOrEqual(200);
  });
});

describe('measured values', () => {
  it('are read with prefix and unit', () => {
    expect(parseQuantity('8,975 mA')).toMatchObject({ unit: 'mA', factor: 1e-3 });
    expect(parseQuantity('8,975 mA')?.value).toBeCloseTo(0.008975, 12);
    expect(parseQuantity('1.250,5 Hz')?.value).toBeCloseTo(1250.5, 9);
    expect(parseQuantity('−2 V')?.value).toBe(-2);
    expect(parseQuantity('%50')).toBeNull();
    expect(parseQuantity('yüksek')).toBeNull();
  });

  it('are accepted within five percent, with or without the unit', () => {
    const task: MeasureTask = { kind: 'measure', label: '', when: null, expected: 0.008975, unit: 'mA', factor: 1e-3 };
    for (const answer of ['8,98', '9', '8.98 mA', '0,009 A']) expect(answerFits(answer, task), answer).toBe(true);
    for (const answer of ['8,2', '8,98 V', 'dokuz', '', '0,009']) expect(answerFits(answer, task), answer).toBe(false);
  });
});

describe('trying something', () => {
  const project = open('paralel-direncler');
  const task: TryTask = { kind: 'try', text: 'R3’ü devreden çıkarın', references: ['R3'] };
  const change = (reference: string, value: number): Project => ({ ...project, components: project.components.map((part) => (part.reference === reference ? { ...part, parameters: { ...part.parameters, resistance: value } } : part)) });
  it('counts when the part that is named was changed or taken out', () => {
    expect(wasTried(task, project, project)).toBe(false);
    expect(wasTried(task, project, change('R1', 5))).toBe(false);
    expect(wasTried(task, project, change('R3', 5))).toBe(true);
    expect(wasTried(task, project, { ...project, components: project.components.filter((part) => part.reference !== 'R3') })).toBe(true);
    expect(wasTried({ ...task, references: [] }, project, change('R1', 5))).toBe(true);
  });
  it('gives stars for what is done', () => {
    expect([lessonStars(0, 3), lessonStars(1, 3), lessonStars(2, 3), lessonStars(3, 3)]).toEqual([0, 1, 2, 3]);
  });
});
