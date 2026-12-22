/**
 * Sonuç işleme: çözüm vektöründen düğüm gerilimleri, bileşen akımları, güç,
 * ayrık durumlar ve görselleştirme çıktıları üretir.
 *
 * Elektriksel durum (gerilim, akım, güç) ile grafik gösterim (normalize
 * parlaklık vb.) ayrı alanlarda tutulur; `visual` alanındaki değerlerin
 * türetimi modellerin `describeState` yönteminde belgelenmiştir.
 */

import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { ComponentStateContext } from '../models/types.ts';
import type { CompiledCircuit, CompiledComponent } from '../netlist/builder.ts';
import type { ComponentRatings, ComponentResult, Id, SourceSummary } from '../shared/types.ts';
import { formatEngineering } from '../shared/units.ts';
import type { AnalogElement, Circuit } from '../solver/circuit.ts';

export const ENGINE_COMPONENT_ID = '__engine__';

export interface SolutionSnapshot {
  nodeVoltages: Record<Id, number>;
  branchCurrents: Record<Id, number>;
  components: Record<Id, ComponentResult>;
  sources: SourceSummary[];
  totalPowerDissipated: number;
  totalPowerDelivered: number;
}

function elementSuffix(element: AnalogElement): string {
  const prefix = `${element.componentId}:`;
  return element.id.startsWith(prefix) ? element.id.slice(prefix.length) : '';
}

/** Tek bir bileşenin sonucunu hesaplar. */
export function evaluateComponent(
  compiled: CompiledComponent,
  circuit: Circuit,
  x: Float64Array,
  time: number,
): { result: ComponentResult; context: ComponentStateContext } {
  const resolved = compiled.resolved;
  const componentId = resolved.instance.id;
  const model = resolved.model;

  const pinVoltages: Record<string, number> = {};
  const modelPinVoltages: Record<string, number> = {};
  const pinCurrents: Record<string, number> = {};
  const modelPinCurrents: Record<string, number> = {};
  for (const [pinId, node] of compiled.pinNodes) {
    const voltage = x[circuit.eq(node)] as number;
    pinVoltages[pinId] = voltage;
    const modelPin = resolved.modelPinOf.get(pinId);
    if (modelPin !== undefined) {
      modelPinVoltages[modelPin] = voltage;
      modelPinCurrents[modelPin] = 0;
      pinCurrents[pinId] = 0;
    }
  }

  let power = 0;
  const quantities: Record<string, number> = {};
  for (const element of compiled.elements) {
    const probe = element.probe(x, time);
    power += probe.power;
    for (let k = 0; k < element.pins.length; k++) {
      const modelPin = element.pins[k];
      if (modelPin === null || modelPin === undefined) continue;
      const current = probe.currents[k] ?? 0;
      modelPinCurrents[modelPin] = (modelPinCurrents[modelPin] ?? 0) + current;
      const definitionPin = resolved.definitionPinOf.get(modelPin);
      if (definitionPin !== undefined) pinCurrents[definitionPin] = (pinCurrents[definitionPin] ?? 0) + current;
    }
    if (probe.quantities) {
      const suffix = elementSuffix(element);
      for (const [name, value] of Object.entries(probe.quantities)) {
        quantities[suffix.length > 0 ? `${suffix}.${name}` : name] = value;
      }
    }
  }

  const context: ComponentStateContext = {
    componentId,
    definitionId: resolved.instance.definitionId,
    params: resolved.params,
    state: resolved.state,
    pinVoltages: modelPinVoltages,
    pinCurrents: modelPinCurrents,
    power,
    quantities,
    elements: compiled.elements,
    time,
  };
  const result: ComponentResult = {
    componentId,
    modelId: model?.modelId ?? null,
    pinVoltages,
    pinCurrents,
    power,
    quantities,
    state: {},
  };
  if (model?.describeState && compiled.active) {
    const described = model.describeState(context);
    if (described.quantities) Object.assign(result.quantities, described.quantities);
    if (described.state) result.state = described.state;
    if (described.visual) result.visual = described.visual;
  }
  if (compiled.active) {
    // Karma sinyal bileşenleri: mantık seviyeleri ve sayısal iç durum.
    for (const element of compiled.elements) {
      const described = element.describeComponent?.(x, time);
      if (described === undefined) continue;
      if (described.state) result.state = { ...result.state, ...described.state };
      if (described.digitalLevels) {
        const levels = result.visual?.digitalLevels ?? {};
        for (const [modelPin, level] of Object.entries(described.digitalLevels)) {
          levels[resolved.definitionPinOf.get(modelPin) ?? modelPin] = level;
        }
        result.visual = { ...(result.visual ?? {}), digitalLevels: levels };
      }
      if (described.visual) result.visual = { ...(result.visual ?? {}), ...described.visual };
    }
  }
  return { result, context };
}

export interface SnapshotOptions {
  /** Yalnızca bu bileşenler değerlendirilsin (verilmezse tümü). */
  componentIds?: readonly Id[];
  /** Sınır denetimi tanılamaları buraya yazılır (verilmezse denetim yapılmaz). */
  diagnostics?: DiagnosticCollector;
  definitionsRatings?: boolean;
}

/** Çözüm vektöründen tam anlık görüntü üretir. */
export function buildSnapshot(
  compiled: CompiledCircuit,
  x: Float64Array,
  time: number,
  options: SnapshotOptions = {},
): SolutionSnapshot {
  const circuit = compiled.circuit;
  const nodeVoltages: Record<Id, number> = {};
  for (const [nodeId, number] of compiled.nodeNumberById) {
    nodeVoltages[nodeId] = number === 0 ? 0 : (x[circuit.eq(number)] as number);
  }
  const branchCurrents: Record<Id, number> = {};
  const nodeUnknowns = circuit.nodeUnknowns;
  for (let k = 0; k < circuit.branchLabels.length; k++) {
    const label = circuit.branchLabels[k] as string;
    if (label.startsWith('__')) continue;
    branchCurrents[label] = x[nodeUnknowns + k] as number;
  }

  const components: Record<Id, ComponentResult> = {};
  const sources: SourceSummary[] = [];
  let dissipated = 0;
  let delivered = 0;
  const ids = options.componentIds ?? compiled.componentOrder;
  for (const componentId of ids) {
    const compiledComponent = compiled.components.get(componentId);
    if (compiledComponent === undefined) continue;
    const { result, context } = evaluateComponent(compiledComponent, circuit, x, time);
    components[componentId] = result;
    if (!compiledComponent.active) continue;
    if (result.power >= 0) dissipated += result.power;
    else delivered -= result.power;

    const model = compiledComponent.resolved.model;
    if (model?.sourceTerminals) {
      const positive = context.pinVoltages[model.sourceTerminals[0]] ?? 0;
      const negative = context.pinVoltages[model.sourceTerminals[1]] ?? 0;
      const voltage = positive - negative;
      const current = -(context.pinCurrents[model.sourceTerminals[0]] ?? 0);
      sources.push({
        componentId,
        voltage,
        current,
        powerDelivered: -result.power,
        equivalentResistance: Math.abs(current) > 1e-15 ? voltage / current : null,
      });
    }
    if (options.diagnostics) checkComponentRatings(compiledComponent, context, result, options.diagnostics);
  }
  return {
    nodeVoltages,
    branchCurrents,
    components,
    sources,
    totalPowerDissipated: dissipated,
    totalPowerDelivered: delivered,
  };
}

/**
 * Yalnızca sınır denetimi: verilen bileşenleri `time` anındaki çözümde değerlendirir ve aşımları
 * tanılama olarak yazar. Tam anlık görüntü (düğüm/dal haritaları, kaynak özeti) kurulmaz; geçici
 * durum analizinde her kabul edilen adımda çağrılır.
 */
export function checkRatingsAt(
  compiled: CompiledCircuit,
  x: Float64Array,
  time: number,
  componentIds: readonly Id[],
  diagnostics: DiagnosticCollector,
): void {
  const circuit = compiled.circuit;
  for (const componentId of componentIds) {
    const component = compiled.components.get(componentId);
    if (component === undefined || !component.active) continue;
    const { result, context } = evaluateComponent(component, circuit, x, time);
    checkComponentRatings(component, context, result, diagnostics);
  }
}

function numericRating(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Modellenmiş sınır denetimi. Sınırlar yalnızca açıkça verilmiş kaynaklardan
 * alınır (örnek parametreleri, bileşen tanımı, doğrulanmış model sınırları);
 * motor sınır değeri uydurmaz. Bu denetim fiziksel güvenlik garantisi DEĞİLDİR.
 */
export function checkComponentRatings(
  compiled: CompiledComponent,
  context: ComponentStateContext,
  result: ComponentResult,
  diagnostics: DiagnosticCollector,
): void {
  const resolved = compiled.resolved;
  const model = resolved.model;
  if (model === null) return;
  const params = resolved.params;
  const instanceRatings = (resolved.instance.parameters?.ratings ?? {}) as Record<string, unknown>;
  const ratings: ComponentRatings = {
    ...(model.ratings ?? {}),
    ...(resolved.definition.ratings ?? {}),
  };
  for (const key of ['maxCurrent', 'maxVoltage', 'maxPower', 'maxReverseVoltage'] as const) {
    const fromParams = params.has(key) ? params.numOr(key, Number.NaN) : numericRating(instanceRatings[key]);
    if (fromParams !== undefined && Number.isFinite(fromParams)) ratings[key] = fromParams;
  }
  const componentId = resolved.instance.id;

  if (ratings.maxCurrent !== undefined) {
    let largest = 0;
    // Eleman başına sınır: ortak uçta toplanan akım değil, sınırın ait olduğu bacakların akımı.
    const rated = model.currentRatingPins;
    for (const [pinId, current] of Object.entries(context.pinCurrents)) {
      if (rated !== undefined && !rated.includes(pinId)) continue;
      largest = Math.max(largest, Math.abs(current));
    }
    if (largest > ratings.maxCurrent * (1 + 1e-9)) {
      diagnostics.add('ELEC_OVERCURRENT', {
        params: {
          componentId,
          value: formatEngineering(largest, 'A'),
          limit: formatEngineering(ratings.maxCurrent, 'A'),
        },
        componentIds: [componentId],
        time: context.time,
      });
    }
  }
  if (ratings.maxVoltage !== undefined) {
    const voltages = Object.values(context.pinVoltages);
    if (voltages.length >= 2) {
      const span = Math.max(...voltages) - Math.min(...voltages);
      if (span > ratings.maxVoltage * (1 + 1e-9)) {
        diagnostics.add('ELEC_OVERVOLTAGE', {
          params: {
            componentId,
            value: formatEngineering(span, 'V'),
            limit: formatEngineering(ratings.maxVoltage, 'V'),
          },
          componentIds: [componentId],
          time: context.time,
        });
      }
    }
  }
  if (ratings.maxPower !== undefined && result.power > ratings.maxPower * (1 + 1e-9)) {
    diagnostics.add('ELEC_OVERPOWER', {
      params: {
        componentId,
        value: formatEngineering(result.power, 'W'),
        limit: formatEngineering(ratings.maxPower, 'W'),
      },
      componentIds: [componentId],
      time: context.time,
    });
  }
  model.checkRatings?.({ ...context, ratings, diagnostics });
}
