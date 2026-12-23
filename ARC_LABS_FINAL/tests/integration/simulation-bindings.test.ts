/**
 * The binding table that connects the component library with the simulation engine
 * (packages/components/src/bindings/componentBindings.ts), checked against both sides for every
 * component: the model exists, every mapped pin and parameter exists on the side it names, and
 * no pin of a model is left out by accident.
 */
import { bindingOf, electricalPinOf } from '@notreda/components';
import { createDefaultRegistry, createSimulationEngine } from '@notreda/simulation';
import { beforeAll, describe, expect, it } from 'vitest';
import { translateCircuit } from '../../apps/desktop/src/integration/simulation/circuitTranslator';
import { Lab } from '../support/lab';
import { loadLibrary, type TestLibrary } from '../support/library';

describe('simulation bindings of the component library', () => {
  let library: TestLibrary;
  const registry = createDefaultRegistry();
  beforeAll(async () => {
    library = await loadLibrary();
  });

  const modelBindings = () =>
    [...library.definitions.values()].flatMap((definition) => {
      const binding = bindingOf(definition.id)?.simulation;
      return binding?.kind === 'model' ? [{ definition, binding }] : [];
    });

  it('binds 95 components to models that exist in the engine', () => {
    const bound = modelBindings();
    expect(bound).toHaveLength(95);
    for (const { definition, binding } of bound) expect(registry.get(binding.modelId), `${definition.id}: model "${binding.modelId}"`).toBeDefined();
    // Eight more components are plain conductors (breadboards, jumper wires, pin header, battery holder).
    const conductors = [...library.definitions.values()].filter((definition) => bindingOf(definition.id)?.simulation?.kind === 'connectivity');
    expect(conductors).toHaveLength(8);
  });

  it('maps model pins to pins the library part really has, and leaves no model pin out', () => {
    const problems: string[] = [];
    for (const { definition, binding } of modelBindings()) {
      const model = registry.get(binding.modelId);
      if (!model) continue;
      const modelPins = new Set(model.pins.map((pin) => pin.id));
      const libraryPins = new Set(definition.pins.map((pin) => electricalPinOf(definition, pin.id)));
      for (const [modelPin, libraryPin] of Object.entries(binding.pinMap)) {
        if (!modelPins.has(modelPin)) problems.push(`${definition.id}: the model "${binding.modelId}" has no pin "${modelPin}"`);
        if (!libraryPins.has(libraryPin)) problems.push(`${definition.id}: the part has no pin "${libraryPin}" (mapped from "${modelPin}")`);
      }
      const unconnected = new Set(binding.unconnectedModelPins ?? []);
      for (const pin of unconnected) {
        if (!modelPins.has(pin)) problems.push(`${definition.id}: "${pin}" is listed as unconnected but is not a pin of "${binding.modelId}"`);
        if (pin in binding.pinMap) problems.push(`${definition.id}: "${pin}" is both mapped and listed as unconnected`);
      }
      for (const pin of modelPins) {
        if (!(pin in binding.pinMap) && !unconnected.has(pin)) problems.push(`${definition.id}: pin "${pin}" of "${binding.modelId}" is neither mapped nor declared unconnected`);
      }
    }
    expect(problems).toEqual([]);
  });

  /** The binding as the application's definition carries it: what the circuit translator reads. */
  const extensionOf = (definition: { extensions?: Record<string, unknown> }) =>
    definition.extensions?.['@notreda/simulation'] as
      | { kind?: string; modelId?: string; pinMap?: Record<string, string>; parameterMap?: Record<string, string>; fixed?: Record<string, unknown>; environment?: Record<string, string> }
      | undefined;

  it('writes the binding into the definition the application uses', () => {
    for (const { definition, binding } of modelBindings()) {
      const extension = extensionOf(definition);
      expect(extension?.kind, definition.id).toBe('model');
      expect(extension?.modelId, definition.id).toBe(binding.modelId);
      expect(extension?.pinMap, definition.id).toEqual(binding.pinMap);
    }
  });

  it('carries every bound parameter to the model: editable ones by name, data sheet values as fixed values', () => {
    const problems: string[] = [];
    for (const { definition, binding } of modelBindings()) {
      const model = registry.get(binding.modelId);
      const extension = extensionOf(definition);
      if (!model || !extension) continue;
      const modelParameters = new Set(model.parameters.map((parameter) => parameter.name));
      const editable = new Set(definition.parameters.map((parameter) => parameter.id));
      // A parameter the user can edit is passed on by its name ...
      for (const [libraryParameter, modelParameter] of Object.entries(extension.parameterMap ?? {})) {
        if (!editable.has(libraryParameter)) problems.push(`${definition.id}: "${libraryParameter}" is mapped but is not a parameter of the part`);
        if (!modelParameters.has(modelParameter)) problems.push(`${definition.id}: the model "${binding.modelId}" has no parameter "${modelParameter}"`);
      }
      // ... a value of the data sheet is handed over as a fixed value of this part.
      for (const modelParameter of Object.keys(extension.fixed ?? {})) {
        if (!modelParameters.has(modelParameter)) problems.push(`${definition.id}: fixed value for "${modelParameter}", which "${binding.modelId}" does not have`);
      }
      // Nothing the binding names is dropped on the way.
      for (const [libraryParameter, modelParameter] of Object.entries(binding.parameters ?? {})) {
        const carried = libraryParameter in (extension.parameterMap ?? {}) || modelParameter in (extension.fixed ?? {});
        if (!carried) problems.push(`${definition.id}: "${libraryParameter}" -> "${modelParameter}" does not reach the model`);
      }
      for (const libraryParameter of Object.keys(binding.transforms ?? {})) {
        if (!(libraryParameter in (binding.parameters ?? {}))) problems.push(`${definition.id}: a transform for "${libraryParameter}", which is not mapped`);
      }
      for (const libraryParameter of Object.keys(extension.environment ?? {})) {
        if (!editable.has(libraryParameter)) problems.push(`${definition.id}: the environment input "${libraryParameter}" is not a parameter of the part`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('hands every bound component to the engine in a form the engine accepts', async () => {
    // What the application sends for a part - model, pins, fixed values, ratings - has to pass the
    // validation of the engine for every part on its own: a part the engine rejects makes every
    // circuit it is used in unsimulatable (as the negative ratings of the P-type parts once did).
    const problems: string[] = [];
    for (const { definition } of modelBindings()) {
      const lab = await Lab.create(`Yükleme: ${definition.id}`);
      lab.add(definition.id);
      const circuit = translateCircuit(lab.request());
      const engine = createSimulationEngine({ locale: 'tr' });
      try {
        const loaded = engine.loadProject(circuit.project);
        for (const diagnostic of loaded.diagnostics) {
          if (/^(PROJECT_|MODEL_|PARAM_)/.test(diagnostic.code)) problems.push(`${definition.id}: ${diagnostic.code} ${diagnostic.message}`);
        }
      } finally {
        engine.dispose();
      }
      for (const [field, value] of Object.entries((circuit.project.definitions ?? []).find((candidate) => candidate.id === definition.id)?.ratings ?? {})) {
        if (typeof value === 'number' && !(value > 0)) problems.push(`${definition.id}: rating ${field} = ${value}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
