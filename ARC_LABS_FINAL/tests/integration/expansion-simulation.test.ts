/**
 * Simulation of the expansion packages as a whole: that every part is bound to a model or is a
 * plain conductor, that every binding fits the model of the engine it names, that every bound model
 * is tested - by a reference circuit in the suites `expansion-simulation-*` or in the engine's own
 * test suite -, that pure conductors conduct, and that a part without a model is reported instead of
 * being simulated as something it is not.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { electricalPinOf, readLibraryExtension, readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';
import { createDefaultRegistry } from '@notreda/simulation';
import { beforeAll, describe, expect, it } from 'vitest';
import { describeCapabilities } from '../../apps/desktop/src/integration/components/capabilities';
import { ANALOG_RECIPES } from '../support/family-circuits/analog';
import { LOGIC_RECIPES } from '../support/family-circuits/logic';
import { PASSIVE_RECIPES } from '../support/family-circuits/passive';
import { SEMICONDUCTOR_RECIPES } from '../support/family-circuits/semiconductor';
import { REFERENCE_KELVIN } from '../support/families';
import { Lab, simulate } from '../support/lab';
import { loadFullLibrary, loadLibrary, readAsset, UNMODELLED_PART, withUnmodelledPart, workspaceRoot, type TestLibrary } from '../support/library';

const RECIPES = { ...PASSIVE_RECIPES, ...SEMICONDUCTOR_RECIPES, ...ANALOG_RECIPES, ...LOGIC_RECIPES };

describe('simulation of the expansion packages', () => {
  let library: TestLibrary;
  let expansion: ComponentDefinition[];
  const registry = createDefaultRegistry();

  beforeAll(async () => {
    const core = await loadLibrary();
    library = await loadFullLibrary();
    expansion = [...library.definitions.values()].filter((definition) => !core.definitions.has(definition.id));
  });

  const bound = () =>
    expansion.flatMap((definition) => {
      const binding = readSimulationExtension(definition);
      return binding?.kind === 'model' ? [{ definition, binding }] : [];
    });
  const conductors = () => expansion.filter((definition) => readSimulationExtension(definition)?.kind === 'connectivity');
  const unbound = () => expansion.filter((definition) => readSimulationExtension(definition) === null);

  it('binds 1577 parts to models (1572 family or device, 5 datasheet-specific), treats 113 as conductors and leaves none without a model', () => {
    expect(expansion).toHaveLength(1690);
    expect(unbound().map((definition) => definition.id)).toEqual([]);
    expect(bound()).toHaveLength(1577);
    expect(conductors()).toHaveLength(113);
    const models = new Set(bound().map((entry) => entry.binding.modelId));
    expect(models.size).toBe(433);
    for (const modelId of models) expect(registry.get(modelId), `model "${modelId}"`).toBeDefined();
  });

  it('has a reference circuit or a test in the engine for every model that is bound', () => {
    const models = [...new Set(bound().map((entry) => entry.binding.modelId))].sort();
    // A model has to be named by a circuit of the engine's own suite, in whichever file that circuit is.
    const engine = path.join(workspaceRoot, 'packages/simulation');
    const suite = readdirSync(path.join(engine, 'tests'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.test.ts'))
      .map((file) => readFileSync(path.join(engine, 'tests', file), 'utf8'))
      .join('\n');
    // The boards are tested as a list: `every-board.test.ts` runs its sketches on every profile there is.
    expect(readFileSync(path.join(engine, 'tests/sketch/every-board.test.ts'), 'utf8')).toContain('...BOARD_PROFILES]');
    const untested = models.filter((modelId) => {
      const model = registry.get(modelId);
      if (modelId in RECIPES || model?.parameters.some((parameter) => parameter.name === 'sketch')) return false;
      const names = [modelId, ...(model?.aliases ?? [])].map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      return !new RegExp(`(?<![\\w-])(?:${names.join('|')})(?![\\w-])`).test(suite);
    });
    expect(untested).toEqual([]);
    // No circuit without parts either: a family that lost all its parts would go unnoticed.
    expect(Object.keys(RECIPES).filter((modelId) => !models.includes(modelId))).toEqual([]);
  });

  it('maps every pin of a model to a pin the part has, or declares it unconnected', () => {
    const problems: string[] = [];
    for (const { definition, binding } of bound()) {
      const model = registry.get(binding.modelId);
      if (!model) continue;
      const modelPins = new Set(model.pins.map((pin) => pin.id));
      const partPins = new Set(definition.pins.map((pin) => electricalPinOf(definition, pin.id)));
      const unconnected = new Set(binding.unconnectedModelPins ?? []);
      for (const [modelPin, partPin] of Object.entries(binding.pinMap)) {
        if (!modelPins.has(modelPin)) problems.push(`${definition.id}: "${binding.modelId}" has no pin "${modelPin}"`);
        if (!partPins.has(partPin)) problems.push(`${definition.id}: the part has no pin "${partPin}" (mapped from "${modelPin}")`);
        if (unconnected.has(modelPin)) problems.push(`${definition.id}: "${modelPin}" is mapped and declared unconnected`);
      }
      for (const pin of unconnected) if (!modelPins.has(pin)) problems.push(`${definition.id}: "${pin}" is declared unconnected but is not a pin of "${binding.modelId}"`);
      for (const pin of modelPins) if (!(pin in binding.pinMap) && !unconnected.has(pin)) problems.push(`${definition.id}: pin "${pin}" of "${binding.modelId}" is neither mapped nor declared unconnected`);
    }
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it('gives every model only parameters it has, with values inside their ranges', () => {
    const problems: string[] = [];
    const inRange = (spec: { type?: string; min?: number; max?: number; exclusiveMin?: boolean; values?: readonly string[] }, value: unknown): string | null => {
      if (spec.type === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) return `${String(value)} is not a number`;
        if (spec.min !== undefined && (spec.exclusiveMin ? value <= spec.min : value < spec.min)) return `${value} is below ${spec.min}`;
        if (spec.max !== undefined && value > spec.max) return `${value} is above ${spec.max}`;
      } else if (spec.type === 'boolean') {
        if (typeof value !== 'boolean') return `${String(value)} is not a boolean`;
      } else if (spec.type === 'enum') {
        if (!(spec.values ?? []).includes(String(value))) return `"${String(value)}" is not one of ${(spec.values ?? []).join(', ')}`;
      }
      return null;
    };
    for (const { definition, binding } of bound()) {
      const model = registry.get(binding.modelId);
      if (!model) continue;
      const specs = new Map(model.parameters.map((parameter) => [parameter.name, parameter] as const));
      for (const [name, value] of Object.entries(binding.fixed)) {
        const spec = specs.get(name);
        if (!spec) problems.push(`${definition.id}: fixed value for "${name}", which "${binding.modelId}" does not have`);
        else {
          const reason = inRange(spec, value);
          if (reason) problems.push(`${definition.id}: fixed "${name}": ${reason}`);
        }
      }
      for (const [parameterId, modelParameter] of Object.entries(binding.parameterMap)) {
        const spec = specs.get(modelParameter);
        const parameter = definition.parameters.find((candidate) => candidate.id === parameterId);
        if (!spec) problems.push(`${definition.id}: "${binding.modelId}" has no parameter "${modelParameter}"`);
        if (!parameter) problems.push(`${definition.id}: "${parameterId}" is mapped but is not a parameter of the part`);
        if (!spec || !parameter) continue;
        // A list of numbers ("0.001") reaches the model as a number, the way the circuit translator hands it over.
        const handedOver = (value: unknown): unknown => (binding.transforms?.[parameterId] === 'number' && typeof value === 'string' && value.trim() !== '' ? Number(value) : value);
        // The default, the limits and the choices the user can reach must all be values the model accepts.
        const reachable: [string, unknown][] = [['default', parameter.default], ['minimum', parameter.min], ['maximum', parameter.max]];
        for (const option of parameter.options ?? []) reachable.push([`choice "${String(option.value)}"`, option.value]);
        for (const [label, value] of reachable) {
          if (value === undefined || value === null) continue;
          const reason = inRange(spec, handedOver(value));
          if (reason) problems.push(`${definition.id}: ${label} of "${parameterId}" -> "${modelParameter}": ${reason}`);
        }
        if (modelParameter in binding.fixed) problems.push(`${definition.id}: "${modelParameter}" is both editable and fixed`);
      }
      const inputs = new Set<string>(model.environmentInputs ?? []);
      for (const [parameterId, input] of Object.entries(binding.environment ?? {})) {
        if (!inputs.has(input)) problems.push(`${definition.id}: "${binding.modelId}" has no environment input "${input}"`);
        if (!definition.parameters.some((candidate) => candidate.id === parameterId)) problems.push(`${definition.id}: the environment input "${parameterId}" is not a parameter of the part`);
      }
    }
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it('says in the library that a family part is simulated with unverified data, and why - and names the datasheet of a part-specific model', () => {
    let fromDatasheet = 0;
    for (const { definition, binding } of bound()) {
      const extension = readLibraryExtension(definition);
      const support = library.support.get(definition.id);
      const capabilities = describeCapabilities(support, extension?.role ?? 'part', { pinDataUnverified: true });
      const simulation = capabilities.find((entry) => entry.id === 'simulation');
      if (support?.simulationData === 'datasheet') {
        fromDatasheet += 1;
        expect(simulation, definition.id).toEqual({ id: 'simulation', level: 'full', note: 'simulationDatasheetModel' });
        expect(binding.note?.tr, definition.id).toMatch(/^Parçaya özgü model: modelin değerleri üretici veri sayfasındandır \(.+\)/);
      } else {
        expect(simulation, definition.id).toEqual({ id: 'simulation', level: 'partial', note: 'simulationDataUnverified' });
        expect(binding.note?.tr, definition.id).toMatch(/^Aile modeli: /);
      }
    }
    // L293D, L298N, L79xx, L79Lxx, LM337, TT gear motor.
    expect(fromDatasheet).toBe(6);
  });

  /** A divider of two 1 kΩ resistors on a 5 V supply at 25 °C: the circuit the next tests put a part into. */
  async function divider(name: string, options: { unmodelled?: boolean } = {}): Promise<Lab> {
    const lab = await Lab.create(name, { expansions: true, ...options });
    lab.session.dispatch({ type: 'project/update-settings', simulation: { temperature: REFERENCE_KELVIN } });
    lab.add('power-supply-lab', { reference: 'PS1', parameters: { voltage: 5, outputEnabled: true } });
    lab.add('resistor-axial', { reference: 'R1', parameters: { resistance: 1000 } });
    lab.add('resistor-axial', { reference: 'R2', parameters: { resistance: 1000 } });
    lab.wire('R1.2', 'R2.1');
    lab.wire('R2.2', 'PS1.neg');
    return lab;
  }

  it('lets the current pass through every conductor: joined pins are one node, separate pins stay separate', async () => {
    const problems: string[] = [];
    let joined = 0;
    for (const definition of conductors()) {
      const lab = await divider(definition.id);
      lab.add(definition.id, { reference: 'J1' });
      const groups = definition.internalConnections ?? [];
      const pair = groups.find((group) => group.length >= 2);
      if (pair) {
        // The supply current runs through two pins the part joins inside: a splice, a jumper cap.
        joined += 1;
        lab.wire('PS1.pos', `J1.${pair[0]}`);
        lab.wire(`J1.${pair[1]}`, 'R1.1');
      } else {
        lab.wire('PS1.pos', 'R1.1');
        if (definition.pins[0]) lab.wire('R1.2', `J1.${definition.pins[0].id}`);
      }
      const run = await simulate(lab);
      if (run.result.status !== 'completed') problems.push(`${definition.id}: ${run.result.status}`);
      else if (Math.abs(run.voltageBetween('R1.2', 'PS1.neg') - 2.5) > 1e-9) problems.push(`${definition.id}: the divider reads ${run.voltageBetween('R1.2', 'PS1.neg')} V`);
      // A conductor is not a part without a model: nothing is reported about it.
      const reported = run.result.diagnostics.filter((diagnostic) => /^MODEL_/.test(diagnostic.code));
      if (reported.length > 0) problems.push(`${definition.id}: ${reported.map((diagnostic) => diagnostic.code).join(', ')}`);
    }
    expect(problems).toEqual([]);
    expect(joined).toBeGreaterThanOrEqual(5);
  }, 300_000);

  it('reports a part without a model and leaves it open, instead of simulating it as something else', async () => {
    // No shipped part is without a model; a package somebody writes can bring one.
    const extended = withUnmodelledPart(library);
    const definition = extended.get(UNMODELLED_PART);
    const capabilities = describeCapabilities(extended.support.get(definition.id), readLibraryExtension(definition)?.role ?? 'part', { pinDataUnverified: true });
    expect(capabilities.find((entry) => entry.id === 'simulation')).toMatchObject({ level: 'none', note: 'simulationNone' });

    const lab = await divider(definition.id, { unmodelled: true });
    lab.add(definition.id, { reference: 'U1' });
    lab.wire('PS1.pos', 'R1.1');
    // Across the lower resistor: a part that conducted would pull the divider away from 2.5 V.
    lab.wire('R1.2', `U1.${definition.pins[0]?.id}`);
    lab.wire(`U1.${definition.pins[1]?.id}`, 'PS1.neg');
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    expect(run.result.diagnostics.filter((diagnostic) => diagnostic.code === 'MODEL_UNSUPPORTED').map((diagnostic) => diagnostic.severity)).toEqual(['warning']);
    expect(run.voltageBetween('R1.2', 'PS1.neg')).toBeCloseTo(2.5, 9);
  });

  it('reports the brightness of every LED of the packages: what the body of its 3D model shines with', async () => {
    const leds = [...library.definitions.values()].filter((definition) => {
      const binding = readSimulationExtension(definition);
      return /^ntc\./.test(definition.id) && binding?.kind === 'model' && binding.modelId === 'led';
    });
    expect(leds.length).toBe(14);
    for (const definition of leds) {
      const binding = readSimulationExtension(definition);
      if (binding?.kind !== 'model') throw new Error(`${definition.id} has no model`);
      const { anode, cathode } = binding.pinMap as { anode: string; cathode: string };
      const circuit = async (forward: boolean) => {
        const lab = await Lab.create(definition.id, { expansions: true });
        lab.session.dispatch({ type: 'project/update-settings', simulation: { temperature: REFERENCE_KELVIN } });
        lab.add('power-supply-lab', { reference: 'PS1', parameters: { voltage: 5, outputEnabled: true } });
        lab.add('resistor-axial', { reference: 'R1', parameters: { resistance: 330 } });
        lab.add(definition.id, { reference: 'D1' });
        lab.wire('PS1.pos', 'R1.1');
        lab.wire('R1.2', `D1.${forward ? anode : cathode}`);
        lab.wire(`D1.${forward ? cathode : anode}`, 'PS1.neg');
        return simulate(lab);
      };
      const run = await circuit(true);
      expect(run.result.status, definition.id).toBe('completed');
      // The current through the series resistor is the current of the LED; 20 mA is full brightness.
      const current = run.voltageBetween('R1.1', 'R1.2') / 330;
      expect(current, definition.id).toBeGreaterThan(0.004);
      expect(Number(run.quantities('D1').brightness), definition.id).toBeCloseTo(Math.min(1, current / 0.02), 3);
      // The same LED the wrong way round stays dark.
      const reversed = await circuit(false);
      expect(Number(reversed.quantities('D1').brightness), `${definition.id} reversed`).toBeLessThan(1e-4);
      // And the definition tells the 3D view which material of the model that brightness lights. The
      // light of an infrared LED cannot be seen, so its body stays dark.
      const { visualBindings = [] } = (definition.extensions?.['@notreda/engine3d'] ?? {}) as { visualBindings?: unknown[] };
      if (definition.id === 'ntc.dsc.tsal6200') expect(visualBindings, definition.id).toEqual([]);
      else expect(visualBindings, definition.id).toMatchObject([{ kind: 'emissive', channel: 'brightness' }]);
    }
  }, 120_000);

  it('does not short the elements of resistor arrays and chokes the package lists as joined pins', async () => {
    const index = (await readAsset('expansions/index.json')) as { packages: { corrections?: { componentId: string; kind: string; removed: string[][] }[] }[] };
    const corrections = index.packages.flatMap((entry) => entry.corrections ?? []);
    expect(corrections.map((entry) => `${entry.componentId}: ${entry.kind}`)).toEqual([
      'ntc.pas.l-cmc-uu10_5: element-ends-joined',
      'ntc.pas.r-array-4x0402: element-ends-joined',
      'ntc.pas.r-array-4x0603: element-ends-joined',
      'ntc.pas.r-dip-16-isolated.dip-16: element-ends-joined',
    ]);
    for (const correction of corrections) {
      const definition = library.get(correction.componentId);
      expect(definition.internalConnections ?? [], correction.componentId).toEqual([]);
      // In a project the two ends of an element are two nets.
      const lab = await Lab.create(correction.componentId, { expansions: true });
      lab.add(correction.componentId, { reference: 'RN1' });
      lab.add('resistor-axial', { reference: 'R1' });
      lab.add('resistor-axial', { reference: 'R2' });
      const [first, last] = [definition.pins[0]?.id as string, definition.pins[definition.pins.length - 1]?.id as string];
      lab.wire('R1.1', `RN1.${first}`);
      lab.wire('R2.1', `RN1.${last}`);
      expect(lab.sameNet(`RN1.${first}`, `RN1.${last}`), correction.componentId).toBe(false);
    }
    // What a package joins rightly stays joined: the two legs on each side of a tactile switch.
    expect(library.get('ntc.dmr.b3f-4055').internalConnections).toEqual([
      ['p1', 'p2'],
      ['p3', 'p4'],
    ]);
  });
});
