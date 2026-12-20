/**
 * Developer tool for writing recipes: builds circuits of the catalog and prints what the
 * simulation computes for them - every net voltage, every pin current and every quantity a
 * component reports - so that a hand calculation can be compared before it becomes a check.
 *
 *   node scripts/run-ts-module.mjs education/src/probe.ts <id> [<id> ...] [--set R1.resistance=2200 ...]
 *
 * The values printed here are never copied into a recipe as "expected": an expected value is a
 * hand calculation with the formula it comes from.
 */
import type { ParameterValue } from '@notreda/shared';
import { runCircuit } from './builder/checks';
import { formatValue } from './builder/format';
import { applyAnalysis, buildCircuit } from './builder/project';
import { RECIPES } from './catalog';

export async function main(argv: string[]): Promise<number> {
  const overrides: [string, string, ParameterValue][] = [];
  const ids: string[] = [];
  /** Moments of a transient run at which every net voltage is printed (`--at 0.1,0.2`). */
  const moments: number[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] as string;
    if (argument === '--at') {
      moments.push(...(argv[index + 1] ?? '').split(',').map(Number).filter((value) => Number.isFinite(value)));
      index += 1;
    } else if (argument === '--set') {
      const [target, raw] = (argv[index + 1] ?? '').split('=') as [string, string | undefined];
      const [reference, parameter] = target.split('.') as [string, string | undefined];
      if (!reference || !parameter || raw === undefined) throw new Error('--set expects <reference>.<parameter>=<value>');
      const value: ParameterValue = raw === 'true' ? true : raw === 'false' ? false : Number.isFinite(Number(raw)) && raw.trim() !== '' ? Number(raw) : raw;
      overrides.push([reference, parameter, value]);
      index += 1;
    } else {
      ids.push(argument);
    }
  }
  for (const id of ids) {
    const recipe = RECIPES.find((candidate) => candidate.id === id);
    if (!recipe) throw new Error(`No circuit is called "${id}"`);
    const built = await buildCircuit(recipe);
    for (const [reference, parameter, value] of overrides) {
      if (recipe.parts[reference]) built.lab.setParameter(reference, parameter, value);
    }
    const settings = JSON.parse(JSON.stringify(built.settings)) as typeof built.settings;
    applyAnalysis(settings, recipe.analysis, built.pin, (reference) => built.lab.component(reference).id);
    const type = recipe.analysis.type === 'transient' ? 'transient' : recipe.analysis.type === 'ac' ? 'ac-sweep' : recipe.analysis.type === 'dc-sweep' ? 'dc-sweep' : 'dc-operating-point';
    const run = await runCircuit(built, settings, type);
    const { lab } = built;
    const references = new Map(lab.project.components.map((component) => [component.id, component.reference]));
    console.log(`\n== ${id} (${type}) status ${run.result.status}, ${run.times.length} point(s)`);
    for (const diagnostic of run.result.diagnostics) console.log(`   [${diagnostic.severity}] ${diagnostic.code}: ${diagnostic.message}`);
    const groundNet = lab.netOf(built.pin(recipe.ground));
    const groundValues = run.result.netVoltages.find((entry) => entry.netId === groundNet?.id)?.values ?? [];
    const last = (values: readonly number[]): number => values[values.length - 1] ?? Number.NaN;
    for (const net of lab.project.nets) {
      if (!/^NET\d+$/.test(net.name) || net.pins.filter((pin) => references.get(pin.componentId) !== 'BB1').length > 1) {
        const values = run.result.netVoltages.find((entry) => entry.netId === net.id)?.values ?? [];
        const extremes = values.length > 1 ? `  [min ${formatValue(Math.min(...values.map((value, index) => value - (groundValues[index] ?? 0))), 'V', 4)}, max ${formatValue(Math.max(...values.map((value, index) => value - (groundValues[index] ?? 0))), 'V', 4)}]` : '';
        console.log(`   V(${net.name}) = ${formatValue(last(values) - last(groundValues), 'V', 5)}${extremes}`);
      }
    }
    for (const moment of moments) {
      const sample = run.times.findIndex((time) => time >= moment);
      if (sample < 0) continue;
      const row = lab.project.nets
        .filter((net) => !/^NET\d+$/.test(net.name))
        .map((net) => {
          const values = run.result.netVoltages.find((entry) => entry.netId === net.id)?.values ?? [];
          return `${net.name}=${formatValue((values[sample] ?? Number.NaN) - (groundValues[sample] ?? 0), 'V', 3)}`;
        });
      console.log(`   t = ${run.times[sample]} s: ${row.join('  ')}`);
    }
    for (const entry of run.result.pinCurrents) {
      const reference = references.get(entry.pin.componentId);
      if (reference === 'BB1') continue;
      console.log(`   I(${reference}.${entry.pin.pinId}) = ${formatValue(last(entry.values), 'A', 5)}`);
    }
    for (const state of run.result.componentStates ?? []) {
      const reference = references.get(state.componentId);
      if (reference === 'BB1' || Object.keys(state.quantities).length === 0) continue;
      console.log(`   ${reference}: ${JSON.stringify(state.quantities)}`);
    }
  }
  return 0;
}
