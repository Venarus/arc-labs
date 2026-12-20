/**
 * Sonda çözümleme: istek içindeki sonda tanımlarını çözüm vektörü üzerinde
 * değerlendirilebilir işlevlere dönüştürür.
 */

import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { CompiledCircuit } from '../netlist/builder.ts';
import type { PinReference, ProbeRequest } from '../shared/types.ts';
import type { AnalogElement } from '../solver/circuit.ts';

export interface ResolvedProbe {
  id: string;
  label: string;
  quantity: 'voltage' | 'current' | 'power';
  unit: string;
  evaluate(x: Float64Array, time: number): number;
  /** Bilinmeyenlerin doğrusal bileşimi olarak ifade edilebiliyorsa (AC analizi için). */
  linear?: { index: number; coefficient: number }[];
}

function pinLabel(pin: PinReference): string {
  return `${pin.componentId}.${pin.pinId}`;
}

/** Bacağın devre düğümünü bulur (tanım bacak kimliği veya model takma adıyla). */
export function nodeOfPinReference(compiled: CompiledCircuit, pin: PinReference): number | undefined {
  const component = compiled.components.get(pin.componentId);
  if (component === undefined) return undefined;
  const canonical = component.resolved.connectivity.resolvePin(pin.pinId);
  if (canonical === undefined) return undefined;
  return component.pinNodes.get(canonical);
}

function invalid(diagnostics: DiagnosticCollector, detail: string): null {
  diagnostics.add('PROBE_UNRESOLVED', { params: { detail }, dedupeKey: `probe|${detail}` });
  return null;
}

/** Sonda tanımının biçim denetimi (dış veri): hata metni veya null. */
export function probeShapeError(request: unknown): string | null {
  if (typeof request !== 'object' || request === null) return 'sonda tanımı bir nesne olmalı.';
  const probe = request as Record<string, unknown>;
  const isPin = (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).componentId === 'string' &&
    typeof (value as Record<string, unknown>).pinId === 'string';
  if (probe.id !== undefined && typeof probe.id !== 'string') return 'sonda kimliği (id) metin olmalı.';
  switch (probe.kind) {
    case 'node-voltage':
      return typeof probe.nodeId === 'string' ? null : 'sonda: nodeId metin olmalı.';
    case 'pin-voltage':
    case 'digital-pin':
      if (!isPin(probe.pin)) return 'sonda: pin alanı { componentId, pinId } biçiminde olmalı.';
      if (probe.reference !== undefined && !isPin(probe.reference)) return 'sonda: reference alanı { componentId, pinId } biçiminde olmalı.';
      return null;
    case 'component-current':
      if (typeof probe.componentId !== 'string') return 'sonda: componentId metin olmalı.';
      return probe.pinId === undefined || typeof probe.pinId === 'string' ? null : 'sonda: pinId metin olmalı.';
    case 'component-power':
      return typeof probe.componentId === 'string' ? null : 'sonda: componentId metin olmalı.';
    default:
      return `sonda: bilinmeyen tür "${String(probe.kind)}".`;
  }
}

export function resolveProbe(  compiled: CompiledCircuit,
  request: ProbeRequest,
  diagnostics: DiagnosticCollector,
): ResolvedProbe | null {
  const shapeError = probeShapeError(request);
  if (shapeError !== null) return invalid(diagnostics, shapeError);
  const circuit = compiled.circuit;
  switch (request.kind) {
    case 'node-voltage': {
      const node = compiled.nodeNumberById.get(request.nodeId);
      if (node === undefined) return invalid(diagnostics, `sonda: "${request.nodeId}" düğümü bulunamadı.`);
      const index = circuit.eq(node);
      return {
        id: request.id ?? `v(${request.nodeId})`,
        label: `V(${request.nodeId})`,
        quantity: 'voltage',
        unit: 'V',
        evaluate: (x) => x[index] as number,
        linear: [{ index, coefficient: 1 }],
      };
    }
    case 'pin-voltage': {
      const node = nodeOfPinReference(compiled, request.pin);
      if (node === undefined) return invalid(diagnostics, `sonda: "${pinLabel(request.pin)}" bacağı bulunamadı.`);
      const index = circuit.eq(node);
      if (request.reference === undefined) {
        return {
          id: request.id ?? `v(${pinLabel(request.pin)})`,
          label: `V(${pinLabel(request.pin)})`,
          quantity: 'voltage',
          unit: 'V',
          evaluate: (x) => x[index] as number,
          linear: [{ index, coefficient: 1 }],
        };
      }
      const referenceNode = nodeOfPinReference(compiled, request.reference);
      if (referenceNode === undefined) {
        return invalid(diagnostics, `sonda: "${pinLabel(request.reference)}" referans bacağı bulunamadı.`);
      }
      const referenceIndex = circuit.eq(referenceNode);
      return {
        id: request.id ?? `v(${pinLabel(request.pin)},${pinLabel(request.reference)})`,
        label: `V(${pinLabel(request.pin)}) − V(${pinLabel(request.reference)})`,
        quantity: 'voltage',
        unit: 'V',
        evaluate: (x) => (x[index] as number) - (x[referenceIndex] as number),
        linear: [
          { index, coefficient: 1 },
          { index: referenceIndex, coefficient: -1 },
        ],
      };
    }
    case 'component-current': {
      const component = compiled.components.get(request.componentId);
      if (component === undefined || !component.active || component.resolved.model === null) {
        return invalid(diagnostics, `sonda: "${request.componentId}" simüle edilen bir bileşen değil.`);
      }
      const model = component.resolved.model;
      let modelPin: string | undefined;
      if (request.pinId !== undefined) {
        const canonical = component.resolved.connectivity.resolvePin(request.pinId);
        modelPin = canonical === undefined ? undefined : component.resolved.modelPinOf.get(canonical);
        if (modelPin === undefined) {
          return invalid(diagnostics, `sonda: "${request.componentId}.${request.pinId}" bacağı bulunamadı.`);
        }
      } else {
        modelPin = model.pins[0]?.id;
      }
      if (modelPin === undefined) return invalid(diagnostics, `sonda: "${request.componentId}" bacaksız.`);
      const terms: { element: AnalogElement; terminal: number }[] = [];
      for (const element of component.elements) {
        for (let k = 0; k < element.pins.length; k++) {
          if (element.pins[k] === modelPin) terms.push({ element, terminal: k });
        }
      }
      const label = `I(${request.componentId}${request.pinId !== undefined ? `.${request.pinId}` : ''})`;
      const probe: ResolvedProbe = {
        id: request.id ?? `i(${request.componentId}${request.pinId !== undefined ? `.${request.pinId}` : ''})`,
        label,
        quantity: 'current',
        unit: 'A',
        evaluate: (x, time) => {
          let sum = 0;
          for (const term of terms) sum += term.element.probe(x, time).currents[term.terminal] ?? 0;
          return sum;
        },
      };
      // Dal bilinmeyeni taşıyan tek elemanlı durum: AC'de doğrudan okunabilir.
      if (terms.length === 1) {
        const { element, terminal } = terms[0] as { element: AnalogElement; terminal: number };
        if (element.branchIndex >= 0 && (terminal === 0 || terminal === 1) && element.branchCount === 1) {
          probe.linear = [{ index: element.branchIndex, coefficient: terminal === 0 ? 1 : -1 }];
        }
      }
      return probe;
    }
    case 'component-power': {
      const component = compiled.components.get(request.componentId);
      if (component === undefined || !component.active) {
        return invalid(diagnostics, `sonda: "${request.componentId}" simüle edilen bir bileşen değil.`);
      }
      const elements = component.elements;
      return {
        id: request.id ?? `p(${request.componentId})`,
        label: `P(${request.componentId})`,
        quantity: 'power',
        unit: 'W',
        evaluate: (x, time) => {
          let sum = 0;
          for (const element of elements) sum += element.probe(x, time).power;
          return sum;
        },
      };
    }
    case 'digital-pin':
      // Sayısal izler ayrı olarak (olay listesi) kaydedilir.
      return null;
  }
}

/**
 * Sondaları çözümler. Hiç sonda istenmemişse varsayılan olarak tüm dış düğüm
 * gerilimleri ve kaynak akımları (sınır dahilinde) izlenir.
 */
export function resolveProbes(
  compiled: CompiledCircuit,
  requests: readonly ProbeRequest[] | undefined,
  diagnostics: DiagnosticCollector,
  maxSignals: number,
): ResolvedProbe[] {
  const probes: ResolvedProbe[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  const push = (probe: ResolvedProbe | null): void => {
    if (probe === null || seen.has(probe.id)) return;
    if (probes.length >= maxSignals) {
      dropped += 1;
      return;
    }
    seen.add(probe.id);
    probes.push(probe);
  };
  if (requests !== undefined && requests.length > 0) {
    for (const request of requests) push(resolveProbe(compiled, request, diagnostics));
    // Yalnızca açıkça istenen sondalar için bildirilir; varsayılan sonda kümesi sessizce sınırlanır.
    if (dropped > 0) diagnostics.add('PROBE_LIMIT_REACHED', { params: { max: maxSignals, dropped } });
    return probes;
  }
  for (const [nodeId, number] of compiled.nodeNumberById) {
    if (number === 0) continue;
    push(resolveProbe(compiled, { kind: 'node-voltage', nodeId }, diagnostics));
  }
  for (const componentId of compiled.sourceComponentIds) {
    push(resolveProbe(compiled, { kind: 'component-current', componentId }, diagnostics));
  }
  return probes;
}
