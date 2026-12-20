/**
 * The simulation history with real runs: the simulation service of the application solves the
 * reference circuit (battery, button, resistor, LED) twice, with 330 Ω and with 1 kΩ; the summaries
 * of the two runs are kept by the store of the main process, read back as after a restart and
 * compared. The comparison shows what the change of the resistor did to the LED current.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SimulationResult } from '@notreda/shared';
import { describe, expect, it } from 'vitest';
import { compareRuns, createRunRecord, runHistoryCsv, type SimulationRunRecord } from '@notreda/core/src/core/simulation/history';
import { SimulationService } from '../../apps/desktop/src/integration/simulation/service';
import { circuitSignature } from '../../apps/desktop/src/integration/simulation/signature';
import { SimulationHistoryStore } from '../../apps/desktop/src/main/services/simulationHistoryStore';
import { buildReferenceCircuit } from '../support/circuits';
import { contextFor, loopbackTransport, start } from '../support/serviceHarness';

describe('simulation history of real runs', () => {
  it('keeps the summaries of two runs on disk; their comparison shows the effect of the changed resistor', async () => {
    const lab = await buildReferenceCircuit('Simülasyon geçmişi');
    lab.setParameter('SW1', 'pressed', true);
    const service = new SimulationService(contextFor(lab), loopbackTransport(1).workers);
    const directory = mkdtempSync(path.join(os.tmpdir(), 'arclabs-history-'));
    const store = new SimulationHistoryStore(directory);
    const anode = lab.pin('D1.anode');
    const anodeKey = `${anode.componentId}.${anode.pinId}`;

    const solve = async (revision: number): Promise<{ result: SimulationResult; run: SimulationRunRecord }> => {
      const run = start(service, lab, { type: 'dc-operating-point' });
      await run.waitForState('completed');
      expect(run.errors).toEqual([]);
      const result = run.results.at(-1) as SimulationResult;
      return { result, run: createRunRecord(result, lab.project, { revision, circuitSignature: circuitSignature(lab.project), recordedAt: new Date(Date.UTC(2026, 11, 20, 10, revision)).toISOString() }) };
    };

    try {
      const first = await solve(1);
      // The summary holds the values of the result (an operating point: one value per series).
      const current = first.result.pinCurrents.find((entry) => `${entry.pin.componentId}.${entry.pin.pinId}` === anodeKey)?.values.at(-1);
      expect(first.run.series.find((series) => series.key === anodeKey)?.last).toBe(current);
      for (const entry of first.result.netVoltages) {
        expect(first.run.series.find((series) => series.key === entry.netId)?.last).toBe(entry.values.at(-1));
      }
      await store.append(lab.project.id, first.run);

      lab.setParameter('R1', 'resistance', 1000);
      const second = await solve(2);
      // Two results that arrive together are both kept.
      await Promise.all([store.append(lab.project.id, second.run), store.append(lab.project.id, { ...second.run, id: `${second.run.id}-copy`, recordedAt: new Date(Date.UTC(2026, 11, 20, 10, 3)).toISOString() })]);

      // As after a restart: a new store reads the file.
      const runs = await new SimulationHistoryStore(directory).list(lab.project.id);
      expect(runs.map((run) => run.id)).toEqual([first.run.id, second.run.id, `${second.run.id}-copy`]);
      expect(runs[0]).toEqual(JSON.parse(JSON.stringify(first.run)));

      const comparison = compareRuns(runs[0] as SimulationRunRecord, runs[1] as SimulationRunRecord);
      expect(comparison.sameCircuit).toBe(false);
      expect(comparison.sameAnalysis).toBe(true);
      const led = comparison.rows.find((row) => row.key === anodeKey);
      // (9 V − V_LED) / R: about a third of the current with three times the resistance.
      const ratio = (led?.after ?? 0) / (led?.before ?? 1);
      expect(ratio).toBeGreaterThan(0.3);
      expect(ratio).toBeLessThan(0.36);
      expect(led?.relative).toBeCloseTo(ratio - 1, 10);
      expect(compareRuns(runs[1] as SimulationRunRecord, runs[2] as SimulationRunRecord).sameCircuit).toBe(true);

      const csv = runHistoryCsv(runs).trimEnd().split('\r\n');
      expect(csv).toHaveLength(1 + runs.reduce((sum, run) => sum + run.series.length, 0));

      // A damaged file reads as an empty history; an id that is not a project id is refused.
      writeFileSync(path.join(directory, `history-${lab.project.id}.json`), '{ not json');
      expect(await store.list(lab.project.id)).toEqual([]);
      await expect(store.list('../escape')).rejects.toThrow('Invalid project id');
      await expect(store.append(lab.project.id, { id: 'x' })).rejects.toThrow('Invalid simulation run');
      expect(await store.clear(lab.project.id)).toEqual([]);
    } finally {
      service.dispose();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 60_000);
});
