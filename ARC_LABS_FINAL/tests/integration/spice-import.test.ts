/** SPICE netlists opened as circuits on the bench: the parts, the nets and what the engine computes for them. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createSimulationEngine } from '@notreda/simulation';
import { currentOf, voltageAt } from '../../apps/desktop/src/integration/simulation/goals';
import { runHeadless, type HeadlessEngine, type HeadlessOptions } from '../../apps/desktop/src/integration/simulation/headless';
import { openSpiceNetlist, spiceValue } from '../../apps/desktop/src/integration/simulation/spiceImport';
import type { Project } from '@notreda/shared';
import { loadFullLibrary, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});
const resolve = (id: string) => library.resolver(id);
const open = (text: string) => openSpiceNetlist(text, { appVersion: '0.0.0', resolve, locale: 'tr' });
const compute = (project: Project, options: Omit<HeadlessOptions, 'resolve'> = {}) => runHeadless(createSimulationEngine({ locale: 'tr' }) as unknown as HeadlessEngine, project, { ...options, resolve });
const partNames = (project: Project) => project.components.map((component) => component.reference).filter((reference) => !reference.startsWith('BB')).sort();

describe('SPICE netlists', () => {
  it('reads values with the multipliers of SPICE', () => {
    expect(spiceValue('4.7k')).toBeCloseTo(4700, 9);
    expect(spiceValue('100nF')).toBeCloseTo(1e-7, 20);
    expect(spiceValue('10MEG')).toBeCloseTo(1e7, 3);
    expect(spiceValue('5m')).toBeCloseTo(0.005, 12);
    expect(spiceValue('abc')).toBeNull();
  });

  it('puts a divider on a breadboard and computes it', async () => {
    const { project, report, notes } = open(`* Gerilim bolucu\nV1 in 0 DC 9\nR1 in out 10k\nR2 out 0 4.7k\n.op\n.end\n`);
    expect(notes).toEqual([]);
    expect(report.loadable).toBe(true);
    expect(project.name).toBe('Gerilim bolucu');
    expect(partNames(project)).toEqual(['PS1', 'R1', 'R2']);
    expect(project.components.some((component) => component.definitionId.startsWith('breadboard'))).toBe(true);
    const run = await compute(project);
    expect(voltageAt(project, run.result, 'R2.1')! - voltageAt(project, run.result, 'R2.2')!).toBeCloseTo((9 * 4.7) / 14.7, 3);
  });

  it('opens subcircuits and names what it cannot place', async () => {
    const { project, notes } = open(`.title iki kat\n.subckt bol a b\nR1 a m 1k\nR2 m b 1k\n.ends\nV1 vcc 0 5\nX1 vcc 0 bol\nX2 vcc 0 bol\nE1 z 0 vcc 0 2\nR9 z 0 1k\n.end\n`);
    expect(partNames(project).filter((name) => name.startsWith('R'))).toHaveLength(5);
    expect(notes.join(' ')).toContain('E1');
    const run = await compute(project);
    expect(currentOf(project, run.result, 'PS1')).toBeCloseTo(5 / 1000, 5);
  });

  it('takes the generator, the transistor and the transient analysis over', async () => {
    const { project } = open(`rc devresi\nV1 in 0 SIN(0 2 50)\nR1 in out 1k\nC1 out 0 1u\nQ1 c out 0 bc547\nR2 c vcc 1k\nV2 vcc 0 5\n.model bc547 npn(bf=200)\n.tran 0.1m 40m\n.end\n`);
    const generator = project.components.find((component) => component.definitionId === 'instrument-function-generator');
    expect(generator?.parameters).toMatchObject({ waveform: 'sine', amplitude: 2 });
    expect(Number(generator?.parameters.dial) * Number(generator?.parameters.range)).toBeCloseTo(50, 6);
    expect(project.components.find((component) => component.reference === 'Q1')?.parameters.beta).toBe(200);
    expect(project.settings.simulation.analysis).toBe('transient');
    const run = await compute(project, { after: 0.04 });
    expect(run.result.status).toBe('completed');
  });

  it('refuses a file that is no netlist', () => {
    expect(() => open('merhaba')).toThrow();
    expect(() => open('')).toThrow();
  });

  it('lays a circuit too large for a breadboard out on the bench', () => {
    const lines = Array.from({ length: 120 }, (_, index) => `R${index + 1} n${index} n${index + 1} 1k`);
    const { project } = open(`zincir\nV1 n0 0 5\n${lines.join('\n')}\nR900 n120 0 1k\n.end\n`);
    expect(partNames(project)).toHaveLength(122);
    expect(project.components.some((component) => component.definitionId.startsWith('breadboard'))).toBe(false);
    expect(project.nets.length).toBe(122);
  });
});
