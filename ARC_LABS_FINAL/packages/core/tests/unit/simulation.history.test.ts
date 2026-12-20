/**
 * The simulation history of a project (core/simulation/history): summaries of the runs, what is
 * accepted when it is read back, comparison of two runs and the CSV export.
 */
import { describe, expect, it } from 'vitest';
import type { Project, SimulationResult } from '@notreda/shared';
import {
  appendRunRecord,
  compareRuns,
  createRunRecord,
  fingerprint,
  isRecordable,
  RUN_HISTORY_LIMITS,
  runHistoryCsv,
  sanitizeRunHistory,
  sanitizeRunRecord,
  summarizeSeries,
} from '../../src/core/simulation/history';

const project = {
  id: 'prj_test',
  name: 'Test',
  metadata: { createdAt: '2026-12-01T10:00:00.000Z', modifiedAt: '2026-12-02T10:00:00.000Z', generator: { name: 'test', version: '0' } },
  components: [
    { id: 'cmp_r1', reference: 'R1' },
    { id: 'cmp_d1', reference: 'D1' },
  ],
  nets: [
    { id: 'net_a', name: 'VCC' },
    { id: 'net_b', name: 'LED' },
  ],
} as unknown as Project;

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    schemaVersion: '1.0.0',
    requestId: 'sim_1',
    status: 'completed',
    analysisType: 'transient',
    startedAt: '2026-12-20T10:00:00.000Z',
    finishedAt: '2026-12-20T10:00:01.000Z',
    sweep: { quantity: 'time', unit: 's', values: [0, 0.001, 0.002] },
    netVoltages: [
      { netId: 'net_b', values: [0, 1.8, 2.0] },
      { netId: 'net_a', values: [9, 9, 9] },
    ],
    pinCurrents: [{ pin: { componentId: 'cmp_d1', pinId: 'anode' }, values: [0, 0.019, 0.021] }],
    diagnostics: [{ severity: 'warning', code: 'W1', message: 'x'.repeat(500) }],
    statistics: { solveTimeMs: 12.5 },
    ...overrides,
  } as SimulationResult;
}

const context = { revision: 7, circuitSignature: 'components|nets#parameters', recordedAt: '2026-12-20T10:00:02.000Z' };

describe('a run record', () => {
  it('summarises every series without keeping the waveforms', () => {
    expect(summarizeSeries([3, Number.NaN, 1, 2])).toEqual({ first: 3, last: 2, min: 1, max: 3, mean: 2, points: 3 });
    expect(summarizeSeries([])).toEqual({ first: null, last: null, min: null, max: null, mean: null, points: 0 });

    const run = createRunRecord(result(), project, context);
    expect(run).toMatchObject({ id: 'sim_1', analysis: 'transient', status: 'completed', revision: 7, components: 2, nets: 2, solveTimeMs: 12.5, projectModifiedAt: '2026-12-02T10:00:00.000Z' });
    expect(run.circuit).toBe(fingerprint(context.circuitSignature));
    expect(run.circuit).toMatch(/^[0-9a-f]{16}$/);
    expect(run.sweep).toEqual({ quantity: 'time', unit: 's', from: 0, to: 0.002, points: 3 });
    // Voltages by name, then currents; labelled with the names of the project.
    expect(run.series.map((series) => `${series.kind}:${series.label}`)).toEqual(['voltage:LED', 'voltage:VCC', 'current:D1.anode']);
    expect(run.series[0]).toMatchObject({ key: 'net_b', unit: 'V', first: 0, last: 2, min: 0, max: 2, points: 3 });
    expect(run.series[2]).toMatchObject({ key: 'cmp_d1.anode', unit: 'A', last: 0.021 });
    expect(run.diagnostics[0]?.message).toHaveLength(RUN_HISTORY_LIMITS.text);
    expect(JSON.stringify(run).length).toBeLessThan(2000);
  });

  it('keeps finished runs and stopped runs that computed something', () => {
    expect(isRecordable(result())).toBe(true);
    expect(isRecordable(result({ status: 'failed', netVoltages: [], pinCurrents: [] }))).toBe(true);
    expect(isRecordable(result({ status: 'cancelled', netVoltages: [], pinCurrents: [] }))).toBe(false);
    expect(isRecordable(result({ status: 'cancelled' }))).toBe(true);
  });

  it('the fingerprint is stable and tells circuits apart', () => {
    expect(fingerprint('a')).toBe(fingerprint('a'));
    expect(fingerprint('R1=330')).not.toBe(fingerprint('R1=331'));
    expect(fingerprint('')).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('reading a history back', () => {
  const good = createRunRecord(result(), project, context);

  it('accepts complete records and drops broken ones', () => {
    expect(sanitizeRunRecord(JSON.parse(JSON.stringify(good)))).toEqual(good);
    for (const broken of [
      { ...good, id: '' },
      { ...good, analysis: 'fourier' },
      { ...good, status: 'done' },
      { ...good, recordedAt: 'yesterday' },
      { ...good, circuit: 'not-a-fingerprint' },
      { ...good, revision: -1 },
      { ...good, components: 1.5 },
      null,
      'run',
    ]) {
      expect(sanitizeRunRecord(broken)).toBeNull();
    }
    // Damaged series are dropped one by one; numbers that are not finite become null.
    const partly = sanitizeRunRecord({ ...good, series: [{ ...good.series[0], last: 'NaN' }, { kind: 'power' }, ...good.series.slice(1)] });
    expect(partly?.series).toHaveLength(3);
    expect(partly?.series[0]?.last).toBeNull();
  });

  it('keeps the runs unique, oldest first, within the limit', () => {
    const runs = Array.from({ length: RUN_HISTORY_LIMITS.runs + 5 }, (_, index) => ({ ...good, id: `sim_${index}`, recordedAt: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString() }));
    const history = sanitizeRunHistory({ version: 1, runs: [...runs].reverse() });
    expect(history).toHaveLength(RUN_HISTORY_LIMITS.runs);
    expect(history[0]?.id).toBe('sim_5');
    expect(history.at(-1)?.id).toBe(`sim_${RUN_HISTORY_LIMITS.runs + 4}`);
    expect(sanitizeRunHistory([good, good])).toHaveLength(1);
    expect(sanitizeRunHistory('nothing')).toEqual([]);
  });

  it('appends a run, replaces one with the same id and drops the oldest beyond the limit', () => {
    const first = { ...good, id: 'a' };
    const second = { ...good, id: 'b' };
    expect(appendRunRecord([first], second).map((run) => run.id)).toEqual(['a', 'b']);
    expect(appendRunRecord([first, second], { ...first, revision: 9 }).map((run) => `${run.id}${run.revision}`)).toEqual(['b7', 'a9']);
    expect(appendRunRecord([first, second], { ...good, id: 'c' }, 2).map((run) => run.id)).toEqual(['b', 'c']);
  });
});

describe('comparing two runs and exporting the history', () => {
  const before = createRunRecord(result(), project, context);
  const changedProject = { ...project, nets: [...project.nets, { id: 'net_c', name: 'NEW' }] } as Project;
  const after = createRunRecord(
    result({
      requestId: 'sim_2',
      netVoltages: [
        { netId: 'net_b', values: [0, 1.9, 2.2] },
        { netId: 'net_c', values: [1, 1] },
      ],
      pinCurrents: [{ pin: { componentId: 'cmp_d1', pinId: 'anode' }, values: [0.03] }],
    }),
    changedProject,
    { ...context, circuitSignature: 'components|nets#other', recordedAt: '2026-12-20T11:00:00.000Z' },
  );

  it('puts the last values side by side, with the difference', () => {
    const comparison = compareRuns(before, after);
    expect(comparison.sameCircuit).toBe(false);
    expect(comparison.sameAnalysis).toBe(true);
    const rows = Object.fromEntries(comparison.rows.map((row) => [row.label, row]));
    expect(rows.LED).toMatchObject({ before: 2, after: 2.2 });
    expect(rows.LED?.delta).toBeCloseTo(0.2, 12);
    expect(rows.LED?.relative).toBeCloseTo(0.1, 12);
    // A net only the earlier run had, and one only the later run has.
    expect(rows.VCC).toMatchObject({ before: 9, after: null, delta: null });
    expect(rows.NEW).toMatchObject({ before: null, after: 1, delta: null, relative: null });
    expect(rows['D1.anode']?.after).toBe(0.03);
    expect(compareRuns(before, before).sameCircuit).toBe(true);
  });

  it('matches a renamed series by its net, and a series of another net by its name', () => {
    const renamed = { ...after, series: after.series.map((series) => (series.key === 'net_b' ? { ...series, label: 'LED2' } : series)) };
    expect(compareRuns(before, renamed).rows.find((row) => row.key === 'net_b')?.after).toBe(2.2);
    const moved = { ...after, series: after.series.map((series) => (series.key === 'net_b' ? { ...series, key: 'net_z' } : series)) };
    expect(compareRuns(before, moved).rows.find((row) => row.label === 'LED')?.after).toBe(2.2);
  });

  it('writes one CSV row per series of every run', () => {
    const csv = runHistoryCsv([before, { ...after, series: [] }]);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('run,recorded_at,analysis,status,revision,circuit,project_saved_at,kind,name,unit,first,last,min,max,mean,points');
    expect(lines).toHaveLength(1 + before.series.length + 1);
    expect(lines[1]).toBe(`sim_1,2026-12-20T10:00:02.000Z,transient,completed,7,${before.circuit},2026-12-02T10:00:00.000Z,voltage,LED,V,0,2,0,2,${(0 + 1.8 + 2) / 3},3`);
    expect(lines.at(-1)).toMatch(/^sim_2,.*,,,,,,,,,0$/);
    expect(runHistoryCsv([{ ...before, series: [{ ...before.series[0]!, label: 'A, "B"' }] }])).toContain('"A, ""B"""');
  });
});
