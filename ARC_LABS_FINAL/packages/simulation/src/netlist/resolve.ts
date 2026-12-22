/**
 * Bileşen çözümleme: proje örneği -> tanım -> simülasyon modeli -> parametreler.
 * Bileşen kütüphanesinin (PC 3) bacak adları ile model bacak adları arasındaki
 * eşleme burada yapılır.
 */

import type { ConnectivityComponent } from '../connectivity/analyzer.ts';
import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import { resolveParameters } from '../models/params.ts';
import { builtinDefinition } from '../models/registry.ts';
import type { ModelRegistry } from '../models/registry.ts';
import type { ComponentSimulationModel, ParamReader } from '../models/types.ts';
import type { ComponentDefinition, ComponentInstance, Id, ParameterMap } from '../shared/types.ts';

export type ComponentStatus =
  | 'electrical' // analog/sayısal modeli var, simüle edilir
  | 'connectivity' // yalnızca bağlantı (breadboard, tel, toprak)
  | 'unsupported' // model yok
  | 'not-implemented' // model kayıtlı ama uygulanmamış
  | 'invalid'; // parametre hatası

export interface ResolvedComponent {
  instance: ComponentInstance;
  definition: ComponentDefinition;
  model: ComponentSimulationModel | null;
  status: ComponentStatus;
  params: ParamReader;
  state: ParameterMap;
  /** Tanım bacak kimliği -> model bacak kimliği. */
  modelPinOf: Map<string, string>;
  /** Model bacak kimliği -> tanım bacak kimliği. */
  definitionPinOf: Map<string, string>;
  connectivity: ConnectivityComponent;
}

/** Simülasyonla ilgisi olmayan, uyarı üretmeyen yaygın alan adları. */
const NON_SIMULATION_KEYS = new Set([
  'label',
  'name',
  'color',
  'colour',
  'package',
  'footprint',
  'description',
  'manufacturer',
  'partnumber',
  'part',
  'tolerance',
  'notes',
  'datasheet',
  'model3d',
  'asset',
  'reference',
  'preset',
  'ratings',
]);

const EMPTY_PARAMS = resolveParameters([]).reader;

function buildPinMaps(
  definition: ComponentDefinition,
  model: ComponentSimulationModel,
): { modelPinOf: Map<string, string>; definitionPinOf: Map<string, string> } {
  const modelPinOf = new Map<string, string>();
  const definitionPinOf = new Map<string, string>();
  const explicit = definition.simulation?.pinMap ?? {};
  const lowerExplicit = new Map<string, string>();
  for (const [modelPin, definitionPin] of Object.entries(explicit)) lowerExplicit.set(modelPin.toLowerCase(), definitionPin);

  const available = new Map<string, string>();
  for (const pin of definition.pins) {
    available.set(pin.id.toLowerCase(), pin.id);
  }
  // İkincil eşleme anahtarları: bacak adı ve numarası (kimlikle çakışmıyorsa).
  const secondary = new Map<string, string>();
  for (const pin of definition.pins) {
    for (const key of [pin.name, pin.number]) {
      if (typeof key !== 'string') continue;
      const lower = key.toLowerCase();
      if (!available.has(lower) && !secondary.has(lower)) secondary.set(lower, pin.id);
    }
  }

  const taken = new Set<string>();
  for (const modelPin of model.pins) {
    const candidates = [modelPin.id, ...(modelPin.aliases ?? [])].map((name) => name.toLowerCase());
    // Açık eşlemenin anahtarı model bacağının kimliği ya da takma adlarından biri olabilir.
    let target: string | undefined;
    for (const candidate of candidates) target ??= lowerExplicit.get(candidate);
    if (target === undefined) {
      for (const candidate of candidates) {
        const match = available.get(candidate);
        if (match !== undefined && !taken.has(match)) {
          target = match;
          break;
        }
      }
      if (target === undefined) {
        for (const candidate of candidates) {
          const match = secondary.get(candidate);
          if (match !== undefined && !taken.has(match)) {
            target = match;
            break;
          }
        }
      }
    }
    if (target !== undefined && definition.pins.some((pin) => pin.id === target) && !taken.has(target)) {
      taken.add(target);
      modelPinOf.set(target, modelPin.id);
      definitionPinOf.set(modelPin.id, target);
    }
  }
  return { modelPinOf, definitionPinOf };
}

export interface ResolveOptions {
  registry: ModelRegistry;
  definitions: ReadonlyMap<Id, ComponentDefinition>;
  diagnostics: DiagnosticCollector;
  unsupportedPolicy: 'warn-open' | 'error';
}

export function resolveComponent(instance: ComponentInstance, options: ResolveOptions): ResolvedComponent {
  const { registry, definitions, diagnostics } = options;
  const suppliedDefinition = definitions.get(instance.definitionId);
  let model: ComponentSimulationModel | undefined;
  if (suppliedDefinition?.simulation?.modelId !== undefined) model = registry.get(suppliedDefinition.simulation.modelId);
  if (model === undefined) model = registry.get(instance.definitionId);
  if (model === undefined && suppliedDefinition !== undefined) model = registry.get(suppliedDefinition.id);

  const state: ParameterMap = instance.state ?? {};
  const definition: ComponentDefinition =
    suppliedDefinition ??
    (model !== undefined
      ? builtinDefinition(model)
      : { id: instance.definitionId, name: instance.definitionId, pins: [] });

  // Model yok: bileşen açık devre sayılır; bacak adları olduğu gibi kabul edilir.
  if (model === undefined) {
    const code = options.unsupportedPolicy === 'error' ? 'MODEL_UNSUPPORTED_ERROR' : 'MODEL_UNSUPPORTED';
    diagnostics.add(code, {
      params: { componentId: instance.id, definitionId: instance.definitionId },
      componentIds: [instance.id],
    });
    const pinIds = definition.pins.map((pin) => pin.id);
    const known = new Set(pinIds);
    return {
      instance,
      definition,
      model: null,
      status: 'unsupported',
      params: EMPTY_PARAMS,
      state,
      modelPinOf: new Map(),
      definitionPinOf: new Map(),
      connectivity: {
        id: instance.id,
        pinIds,
        // Tanım da yoksa bacak doğrulaması yapılamaz: her ad kabul edilir.
        resolvePin: (name: string) => (suppliedDefinition === undefined || known.has(name) ? name : undefined),
        internalGroups: definition.internalConnections?.map((group) => group.pinIds) ?? [],
        couplesPins: false,
        isGround: false,
      },
    };
  }

  const { modelPinOf, definitionPinOf } = buildPinMaps(definition, model);
  const resolved = resolveParameters(model.parameters, definition.simulation?.parameters, instance.parameters);
  let status: ComponentStatus = 'electrical';
  for (const issue of resolved.issues) {
    if (issue.kind === 'invalid') {
      status = 'invalid';
      diagnostics.add('PARAM_INVALID', {
        params: { componentId: instance.id, parameter: issue.parameter, value: issue.value, detail: issue.detail },
        componentIds: [instance.id],
        dedupeKey: `param|${instance.id}|${issue.parameter}`,
      });
    } else if (!NON_SIMULATION_KEYS.has(issue.parameter.toLowerCase())) {
      diagnostics.add('PARAM_UNKNOWN', {
        params: { componentId: instance.id, parameter: issue.parameter },
        componentIds: [instance.id],
        dedupeKey: `param-unknown|${instance.id}|${issue.parameter}`,
      });
    }
  }

  if (model.capability === 'not-implemented' || model.capability === 'unsupported') {
    status = 'not-implemented';
    const code = options.unsupportedPolicy === 'error' ? 'MODEL_UNSUPPORTED_ERROR' : 'MODEL_NOT_IMPLEMENTED';
    diagnostics.add(code, {
      params: { componentId: instance.id, modelId: model.modelId, definitionId: instance.definitionId },
      componentIds: [instance.id],
    });
  } else if (status !== 'invalid') {
    if (model.domain === 'connectivity') status = 'connectivity';
    if (model.capability === 'experimental') {
      diagnostics.add('MODEL_EXPERIMENTAL', {
        params: { componentId: instance.id, modelId: model.modelId },
        componentIds: [instance.id],
      });
    }
  }

  const pinIds = definition.pins.map((pin) => pin.id);
  const exact = new Set(pinIds);
  const lower = new Map<string, string>();
  for (const pinId of pinIds) lower.set(pinId.toLowerCase(), pinId);
  const resolvePin = (name: string): string | undefined => {
    if (exact.has(name)) return name;
    const caseInsensitive = lower.get(name.toLowerCase());
    if (caseInsensitive !== undefined) return caseInsensitive;
    // Model bacak adı / takma adı üzerinden.
    const key = name.toLowerCase();
    for (const modelPin of (model as ComponentSimulationModel).pins) {
      if (modelPin.id.toLowerCase() === key || (modelPin.aliases ?? []).some((alias) => alias.toLowerCase() === key)) {
        return definitionPinOf.get(modelPin.id);
      }
    }
    // Uygulanmamış model + tanım yok: bacak doğrulaması yapılamaz, her ad kabul edilir (bileşen açık devredir).
    if (status === 'not-implemented' && suppliedDefinition === undefined) return name;
    return undefined;
  };

  let internalGroups: string[][];
  if (definition.internalConnections !== undefined) {
    internalGroups = definition.internalConnections.map((group) => group.pinIds.slice());
  } else if (model.internalConnections !== undefined && status !== 'invalid') {
    internalGroups = model
      .internalConnections(resolved.reader, state)
      .map((group) => group.map((modelPin) => definitionPinOf.get(modelPin)).filter((p): p is string => p !== undefined));
  } else {
    internalGroups = [];
  }

  // Bağlanması gerekmeyen bacaklar: tanımın "bağlantı yok" dediği uçlar (modelde olup parçada
  // bulunmayan uçlar böyle bildirilir) ve modelin "bağlantı yok" rolündeki bacakları.
  const optionalPinIds = new Set<string>();
  const noConnectModelPins = new Set(model.pins.filter((pin) => pin.role === 'no-connect').map((pin) => pin.id));
  for (const pin of definition.pins) {
    const modelPin = modelPinOf.get(pin.id);
    if (pin.electricalType === 'no-connect' || (modelPin !== undefined && noConnectModelPins.has(modelPin))) optionalPinIds.add(pin.id);
  }
  // Olağan kullanımda boş bırakılabilen uçlar (reostanın boş ucu, anahtarın kullanılmayan kontağı,
  // ölçü aletinin kullanılmayan girişi): modelin bacak tanımından gelir.
  const dispensableModelPins = new Set(model.pins.filter((pin) => pin.optional === true).map((pin) => pin.id));
  const dispensablePinIds = new Set<string>();
  for (const pin of definition.pins) {
    const modelPin = modelPinOf.get(pin.id);
    if (modelPin !== undefined && dispensableModelPins.has(modelPin)) dispensablePinIds.add(pin.id);
  }

  const connectivity: ConnectivityComponent = {
    id: instance.id,
    pinIds,
    resolvePin,
    internalGroups,
    couplesPins: status === 'electrical',
    isGround: model.isGround === true,
    ...(optionalPinIds.size > 0 ? { optionalPinIds } : {}),
    ...(dispensablePinIds.size > 0 ? { dispensablePinIds } : {}),
  };
  if (model.sourceTerminals && status === 'electrical') {
    const positive = definitionPinOf.get(model.sourceTerminals[0]);
    const negative = definitionPinOf.get(model.sourceTerminals[1]);
    if (positive !== undefined && negative !== undefined) connectivity.sourceTerminals = [positive, negative];
  }

  return {
    instance,
    definition,
    model,
    status,
    params: resolved.reader,
    state,
    modelPinOf,
    definitionPinOf,
    connectivity,
  };
}
