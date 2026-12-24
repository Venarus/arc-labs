/**
 * Tolerance, battery life and fault finding on circuits of the library, computed by the real engine and
 * compared with what can be worked out by hand.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Project } from '@notreda/shared';
import { createSimulationEngine } from '@notreda/simulation';
import { cellsOf, cellVoltage, DISCHARGE_STEPS, dischargedState, lifeOf } from '../../apps/desktop/src/integration/simulation/batteryLife';
import { faultsOf, isFound, isNoticeable, possibleFaults } from '../../apps/desktop/src/integration/simulation/faultGame';
import { currentOf } from '../../apps/desktop/src/integration/simulation/goals';
import { runHeadless, type HeadlessEngine, type HeadlessOptions } from '../../apps/desktop/src/integration/simulation/headless';
import { drawValues, histogram, judge, randomFrom, varyingValues, watchable } from '../../apps/desktop/src/integration/simulation/tolerance';
import { loadFullLibrary, workspaceRoot, type TestLibrary } from '../support/library';

let library: TestLibrary;
let engine: HeadlessEngine;
beforeAll(async () => {
  library = await loadFullLibrary();
  engine = createSimulationEngine({ locale: 'tr' }) as unknown as HeadlessEngine;
});
const resolve = (id: string) => library.resolver(id);
const open = (id: string): Project => JSON.parse(readFileSync(path.join(workspaceRoot, 'education/library/projects', `${id}.json`), 'utf8')) as Project;
const compute = (project: Project, options: Omit<HeadlessOptions, 'resolve'> = {}) => runHeadless(engine, project, { ...options, resolve });
const withResistance = (project: Project, reference: string, resistance: number): Project => ({ ...project, components: project.components.map((part) => (part.reference === reference ? { ...part, parameters: { ...part.parameters, resistance } } : part)) });

describe('tolerance', () => {
  it('varies what is known to vary, by the tolerance that is written on it', () => {
    const varying = varyingValues(open('led-on-direnci'), resolve);
    expect(varying).toContainEqual({ reference: 'R1', parameter: 'resistance', value: 470, share: 0.05 });
    expect(varying.map((entry) => `${entry.reference}.${entry.parameter}`).sort()).toEqual(['BT1.voltage', 'D1.forwardVoltage', 'R1.resistance']);
    const random = randomFrom(1);
    for (let index = 0; index < 500; index += 1) expect(Math.abs((drawValues(varying, random).R1?.resistance ?? 0) - 470)).toBeLessThanOrEqual(23.5);
    expect(randomFrom(7)()).toBe(randomFrom(7)());
  });

  it('finds a sound circuit reliable and one at its limit not', async () => {
    const trial = async (project: Project) => {
      const nominal = await compute(project);
      const watched = watchable(nominal)[0]!;
      expect(watched).toEqual({ reference: 'D1', kind: 'current' });
      const varying = varyingValues(project, resolve);
      const random = randomFrom(3);
      const runs = [];
      for (let index = 0; index < 60; index += 1) runs.push(await compute(project, { state: drawValues(varying, random) }));
      return judge(nominal, runs, watched, 0.2);
    };
    const sound = await trial(open('led-on-direnci'));
    expect(sound).toMatchObject({ runs: 60, good: 60 });
    // (9 V ± 5 % − 2 V ± 5 %) / (470 Ω ± 5 %): between 13 and 17 mA.
    expect(Math.min(...sound.values)).toBeGreaterThan(0.0125);
    expect(Math.max(...sound.values)).toBeLessThan(0.0172);
    // 340 Ω: about 20.4 mA through an LED for 20 mA; with real parts many circuits are clearly beyond it.
    const tight = await trial(withResistance(open('led-on-direnci'), 'R1', 340));
    expect(tight.overloaded).toBeGreaterThan(5);
    expect(tight.good + tight.different + tight.overloaded + tight.strayed).toBe(60);
  });

  it('counts into bars', () => {
    expect(histogram([1, 2, 2, 3], 3)).toEqual({ from: 1, to: 3, counts: [1, 2, 1] });
    expect(histogram([5, 5], 3).counts).toEqual([0, 2, 0]);
  });
});

describe('battery life', () => {
  const life = async (project: Project) => {
    const cells = cellsOf(project, resolve);
    const runs = [];
    for (const used of DISCHARGE_STEPS) runs.push({ used, run: await compute(project, { state: dischargedState(cells, used) }) });
    return lifeOf(cells, runs);
  };

  it('is the capacity over the current that falls with the voltage', async () => {
    const found = (await life(open('led-on-direnci')))!;
    expect(found.reference).toBe('BT1');
    expect(found.current).toBeGreaterThan(0.014);
    expect(found.current).toBeLessThan(0.0156);
    // By hand: 0.55 Ah over the mean of (9 V · curve − 2 V) / 472 Ω.
    let hours = 0;
    for (let step = 0; step < 200; step += 1) hours += 0.55 / 200 / ((9 * cellVoltage((step + 0.5) / 200, false) - 1.98) / 473);
    expect(found.hours).toBeGreaterThan(hours * 0.93);
    expect(found.hours).toBeLessThan(hours * 1.07);
    expect(found.consumers[0]?.reference).toBe('R1');
    expect(found.course[0]?.voltage).toBeGreaterThan(9);
    expect(found.course.at(-1)?.voltage).toBeLessThan(6);
  });

  it('ends with the shelf life when next to nothing is drawn', async () => {
    expect(await life(withResistance(open('ohm-kanunu'), 'R1', 5e8))).toMatchObject({ shelf: true, reference: 'BT1' });
    expect(lifeOf([], [])).toBeNull();
  });
});

describe('fault finding', () => {
  it('breaks parts and wires in ways that can be measured', async () => {
    const project = open('led-on-direnci');
    const sound = await compute(project);
    const faults = possibleFaults(project, resolve);
    const reference = (id: string) => project.components.find((component) => component.id === id)?.reference;
    expect(faults.filter((fault) => fault.kind === 'open').map((fault) => reference(fault.id)).sort()).toEqual(['D1', 'R1']);
    expect(faults.some((fault) => fault.kind === 'cut')).toBe(true);
    const open_ = faults.find((fault) => fault.kind === 'open' && reference(fault.id) === 'R1')!;
    const broken = await compute(project, { faults: faultsOf(open_) });
    expect(currentOf(project, broken.result, 'D1') ?? 0).toBeLessThan(1e-6);
    expect(isNoticeable(sound, broken)).toBe(true);
    expect(isNoticeable(sound, sound)).toBe(false);
    // The drawn circuit is the same as before: a fault lives in the engine only.
    expect(project).toEqual(open('led-on-direnci'));
  });

  it('accepts the broken part or wire and nothing else', () => {
    expect(isFound({ kind: 'cut', id: 'w' }, { kind: 'wire', id: 'w' })).toBe(true);
    expect(isFound({ kind: 'cut', id: 'w' }, { kind: 'component', id: 'w' })).toBe(false);
    expect(isFound({ kind: 'open', id: 'r' }, { kind: 'component', id: 'r' })).toBe(true);
    expect(isFound({ kind: 'open', id: 'r' }, null)).toBe(false);
  });
});
