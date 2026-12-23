/**
 * Every part of the library against the real engine.
 *
 * The device tables of the components package (packages/components/src/expansions/devices) name models, pins and
 * parameters of the simulation package; both packages are built separately, so only a test of the whole workspace can
 * tell that they agree. It also places every part of the library on a bench once: a part that cannot be placed, built
 * and solved is broken for the user, whatever its table says.
 */
import { readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition, SimulationDiagnostic } from '@notreda/shared';
import { createDefaultRegistry } from '@notreda/simulation';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEVICE_INPUTS, DEVICE_TABLES, pinKey } from '../../packages/components/src/expansions/devices/index';
import { Lab, simulate } from '../support/lab';
import { loadFullLibrary, type TestLibrary } from '../support/library';

const registry = createDefaultRegistry();
const rows = Object.entries(DEVICE_TABLES).flatMap(([table, list]) => list.map((row) => ({ where: `${table} ${String(row.match)}`, row })));

describe('the inputs of the device tables and the parameters of the models', () => {
  it('sets only parameters that take effect while the circuit runs, within the limits of the model', () => {
    const problems: string[] = [];
    for (const { where, row } of rows) {
      const model = registry.get(row.model);
      if (!model) {
        problems.push(`${where}: the engine has no model "${row.model}"`);
        continue;
      }
      for (const [id, start] of Object.entries(row.inputs ?? {})) {
        const input = DEVICE_INPUTS[id];
        if (!input) {
          problems.push(`${where}: no input "${id}"`);
          continue;
        }
        if (input.environment !== undefined) {
          if (!(model.environmentInputs ?? []).includes(input.environment as never)) problems.push(`${where}: "${row.model}" does not read the environment input "${input.environment}"`);
          continue;
        }
        const name = input.model ?? id;
        const spec = model.parameters.find((parameter) => parameter.name === name);
        if (!spec) {
          problems.push(`${where}: "${row.model}" has no parameter "${name}"`);
          continue;
        }
        if (spec.live !== true && input.startValue !== true) problems.push(`${row.model}.${name}: not live, and the input does not say that it is read at the start`);
        const limits = spec as { min?: number; max?: number; values?: readonly string[] };
        if (input.min !== undefined && limits.min !== undefined && input.min < limits.min) problems.push(`${row.model}.${name}: the input goes down to ${input.min}, the model to ${limits.min}`);
        if (input.max !== undefined && limits.max !== undefined && input.max > limits.max) problems.push(`${row.model}.${name}: the input goes up to ${input.max}, the model to ${limits.max}`);
        const offered = [...(input.choices ?? []), start];
        if (spec.type === 'number' && (input.choices || typeof start === 'number')) {
          for (const value of offered.map(Number)) {
            if (!Number.isFinite(value) || (limits.min !== undefined && value < limits.min) || (limits.max !== undefined && value > limits.max)) problems.push(`${row.model}.${name}: the model refuses ${value}`);
          }
        }
        if (limits.values) {
          for (const value of offered) if (!limits.values.includes(String(value))) problems.push(`${row.model}.${name}: the model refuses "${String(value)}"`);
        }
      }
    }
    expect([...new Set(problems)]).toEqual([]);
  });

  it('names the pins of the models by the convention the tables match pin names with', () => {
    // A pin the tables look up by its key has to have an ID or an alias of that form.
    const odd: string[] = [];
    for (const modelId of new Set(rows.map(({ row }) => row.model))) {
      const model = registry.get(modelId);
      for (const pin of model?.pins ?? []) {
        const names = [pin.id, ...(pin.aliases ?? [])];
        if (!names.some((name) => pinKey(name) === name.toLowerCase())) odd.push(`${modelId}.${pin.id}`);
      }
    }
    expect(odd).toEqual([]);
  });
});

describe('every part of the library on a bench', () => {
  let library: TestLibrary;
  beforeAll(async () => {
    library = await loadFullLibrary();
  });

  /** Findings that say something about the bench (nothing is connected, nothing is powered), not about the part. */
  const OF_THE_BENCH = new Set(['CONN_UNCONNECTED_PIN', 'CONN_FLOATING_NET', 'ELEC_SUPPLY_INVALID', 'DIG_FLOATING_INPUT', 'MCU_FIRMWARE_MISSING']);

  it('can be placed, translated and solved: no part is refused by its own model', async () => {
    const problems: string[] = [];
    const parts: ComponentDefinition[] = [...library.definitions.values()].filter((definition) => readSimulationExtension(definition)?.kind === 'model');
    expect(parts.length).toBeGreaterThan(1600);
    const bench = await Lab.create('Tezgâh', { expansions: true });
    for (const definition of parts) {
      const lab = bench.fresh(definition.id);
      lab.add('power-supply-lab', { reference: 'PS1', parameters: { voltage: 5, currentLimit: 1, outputEnabled: true } });
      lab.add(definition.id, { reference: 'DUT' });
      const binding = readSimulationExtension(definition);
      if (binding?.kind !== 'model') continue;
      // The ground of the part (or simply its first pin) is the reference; its supply pins stay open.
      const ground = registry.get(binding.modelId)?.pins.find((pin) => pin.role === 'ground' && binding.pinMap[pin.id] !== undefined)?.id ?? Object.keys(binding.pinMap)[0];
      const pin = ground === undefined ? undefined : binding.pinMap[ground];
      if (pin === undefined) {
        problems.push(`${definition.id}: no pin of the part is a pin of the model`);
        continue;
      }
      lab.wire('PS1.neg', `DUT.${pin}`);
      const run = await simulate(lab, { type: 'dc-operating-point' });
      const errors = run.result.diagnostics.filter((entry: SimulationDiagnostic) => entry.severity === 'error' && !OF_THE_BENCH.has(entry.code));
      if (run.result.status !== 'completed') problems.push(`${definition.id} (${binding.modelId}): ${run.result.status} ${errors.map((entry) => `${entry.code} ${entry.message}`).join(' | ')}`);
      else if (errors.length > 0) problems.push(`${definition.id} (${binding.modelId}): ${errors.map((entry) => `${entry.code} ${entry.message}`).join(' | ')}`);
      const refused = run.result.diagnostics.filter((entry: SimulationDiagnostic) => entry.code === 'PARAM_INVALID' || entry.code === 'PARAM_UNKNOWN');
      for (const entry of refused) problems.push(`${definition.id} (${binding.modelId}): ${entry.code} ${entry.message}`);
    }
    expect(problems).toEqual([]);
  }, 240_000);
});
