/**
 * Netlist oluşturucu: doğrulanmış proje anlık görüntüsünden çözülebilir analog
 * devre (`Circuit`) kurar. Adımlar:
 *  1. Bileşen çözümleme (tanım, model, parametreler)
 *  2. Bağlantı analizi (düğümler, bağımsız devreler, referans seçimi)
 *  3. Model kurulumu (analog elemanlar, karma sinyal köprüleri)
 *  4. Yapısal denetimler (boşta düğümler, ideal gerilim kaynağı döngüleri)
 */

import { analyzeConnectivity } from '../connectivity/analyzer.ts';
import type { ConnectivityResult, ElectricalNode } from '../connectivity/analyzer.ts';
import { PotentialUnionFind, UnionFind } from '../connectivity/unionFind.ts';
import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import { Resistor } from '../models/elements/passive.ts';
import type { ModelRegistry } from '../models/registry.ts';
import type { AnalogBuildContext, ComponentSimulationModel, MixedBuildHooks, ResolvedEnvironment } from '../models/types.ts';
import type {
  ComponentDefinition,
  EnvironmentInputs,
  Id,
  NumericalOptions,
  PinReference,
  Project,
  SimulationLimits,
} from '../shared/types.ts';
import { Circuit, GROUND_NODE } from '../solver/circuit.ts';
import type { AnalogElement } from '../solver/circuit.ts';
import { resolveComponent } from './resolve.ts';
import type { ResolvedComponent } from './resolve.ts';

/** Yalıtılmış (kendi kaynağı olan) bir bölümün referans düğümünü devre toprağına bağlayan direnç (Ω). */
const ISOLATED_REFERENCE_RESISTANCE = 1;

/** Bu değere kadar bir seri direnç veri hattını kesmez (sonlandırma / koruma direnci), Ω. */
const MAX_BUS_SERIES_RESISTANCE = 1000;

const PIN_IDS = new WeakMap<ComponentSimulationModel, ReadonlyMap<string, string>>();

/** Modelin bacak adları (kimlik ya da takma ad) -> bacak kimliği. */
function pinIdsOf(model: ComponentSimulationModel): ReadonlyMap<string, string> {
  let ids = PIN_IDS.get(model);
  if (ids === undefined) {
    const entries = new Map<string, string>();
    for (const spec of model.pins) for (const alias of spec.aliases ?? []) entries.set(alias, spec.id);
    for (const spec of model.pins) entries.set(spec.id, spec.id);
    PIN_IDS.set(model, (ids = entries));
  }
  return ids;
}

/** Seri veri yolları (I²C, SPI, UART) için hattın nereye uzandığını ve ölçüldüğünü bildirir. */
function noteBusRole(mixed: MixedBuildHooks, element: AnalogElement): void {
  if (element instanceof Resistor && element.kind === 'resistor') {
    if (element.resistance <= MAX_BUS_SERIES_RESISTANCE) mixed.joinNets(element.nodes[0] as number, element.nodes[1] as number);
  } else if (element.kind === 'oscilloscope') {
    for (const node of element.nodes) mixed.observeNet(node);
  }
}

export interface CompiledComponent {
  resolved: ResolvedComponent;
  elements: AnalogElement[];
  /** Tanım bacak kimliği -> devre düğümü. */
  pinNodes: Map<string, number>;
  /** Simülasyona alındı mı (bağlı değilse veya hatalıysa false). */
  active: boolean;
}

export interface CompiledCircuit {
  projectId: Id;
  circuit: Circuit;
  /** Devre düğüm numarası -> genel düğüm kimliği. */
  nodeIds: string[];
  /** Bağlantı düğümü kimliği -> devre düğüm numarası (referans düğümleri 0). */
  nodeNumberById: Map<string, number>;
  connectivity: ConnectivityResult;
  components: Map<Id, CompiledComponent>;
  /** Proje sırasıyla bileşen kimlikleri. */
  componentOrder: Id[];
  /** Boşta olduğu için toprağa şönt eklenen düğümler. */
  floatingNodes: Set<number>;
  /** Kaynak bileşenleri (özet tablosu için). */
  sourceComponentIds: Id[];
  environment: EnvironmentInputs;
}

export interface CompileOptions {
  registry: ModelRegistry;
  definitions?: readonly ComponentDefinition[];
  numerical: NumericalOptions;
  limits: SimulationLimits;
  environment?: EnvironmentInputs;
  diagnostics: DiagnosticCollector;
  /** DC çalışma noktası gerekecek mi (ideal gerilim döngüsü denetiminde bobinler dahil edilir). */
  requiresOperatingPoint: boolean;
  /** Karma sinyal kurulum kancalarını üretir (sayısal bileşen varsa). */
  mixedFactory?: (circuit: Circuit) => MixedBuildHooks;
}

export class NetlistError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetlistError';
  }
}

function describePins(pins: readonly PinReference[], limit = 6): PinReference[] {
  return pins.slice(0, limit).map((pin) => ({ componentId: pin.componentId, pinId: pin.pinId }));
}

export interface AnalyzedProject {
  /** Proje sırasıyla çözümlenmiş bileşenler (yinelenen kimlikler atılmış). */
  resolved: ResolvedComponent[];
  connectivity: ConnectivityResult;
}

export interface AnalyzeOptions {
  registry: ModelRegistry;
  definitions?: readonly ComponentDefinition[];
  diagnostics: DiagnosticCollector;
}

/**
 * Bileşen çözümleme + bağlantı analizi (analog, sayısal ve karma analizlerin ortak ilk aşaması).
 */
export function analyzeProject(project: Project, options: AnalyzeOptions): AnalyzedProject {
  const { registry, diagnostics } = options;
  const definitions = new Map<Id, ComponentDefinition>();
  for (const definition of [...(project.definitions ?? []), ...(options.definitions ?? [])]) {
    if (definition && typeof definition.id === 'string') definitions.set(definition.id, definition);
  }
  const settings = project.settings?.simulation ?? {};
  const unsupportedPolicy = settings.unsupportedComponentPolicy ?? 'warn-open';

  const resolvedList: ResolvedComponent[] = [];
  const seenIds = new Set<Id>();
  for (const instance of project.components) {
    if (seenIds.has(instance.id)) {
      diagnostics.add('CONN_DUPLICATE_ID', {
        params: { kind: 'bileşen', id: instance.id },
        componentIds: [instance.id],
        dedupeKey: `dup-component|${instance.id}`,
      });
      continue;
    }
    seenIds.add(instance.id);
    resolvedList.push(resolveComponent(instance, { registry, definitions, diagnostics, unsupportedPolicy }));
  }

  const groundNetIds: Id[] = [];
  if (typeof settings.groundNetId === 'string') groundNetIds.push(settings.groundNetId);
  const connectivity = analyzeConnectivity(
    {
      components: resolvedList.map((resolved) => resolved.connectivity),
      nets: project.nets,
      wires: project.wires,
      groundNetIds,
      groundPolicy: settings.groundPolicy ?? 'auto',
    },
    diagnostics,
  );
  return { resolved: resolvedList, connectivity };
}

export function compileProject(project: Project, options: CompileOptions): CompiledCircuit {
  const { diagnostics, numerical, limits } = options;
  if (project.components.length > limits.maxComponents) {
    diagnostics.add('LIMIT_EXCEEDED', {
      params: { limit: 'maxComponents', value: project.components.length, max: limits.maxComponents },
    });
    throw new NetlistError('Bileşen sayısı sınırı aşıldı.');
  }
  const settings = project.settings?.simulation ?? {};

  // 1–2) Bileşen çözümleme ve bağlantı analizi
  const analyzeOptions: AnalyzeOptions = { registry: options.registry, diagnostics };
  if (options.definitions !== undefined) analyzeOptions.definitions = options.definitions;
  const { resolved: resolvedList, connectivity } = analyzeProject(project, analyzeOptions);

  // Düğüm numaralandırma: referans düğümleri 0, diğerleri sırayla.
  const circuit = new Circuit();
  const nodeIds: string[] = ['0'];
  const nodeNumberById = new Map<string, number>();
  const circuitNodeOf = new Int32Array(connectivity.nodes.length).fill(-1);
  for (const island of connectivity.islands) {
    for (const reference of island.referenceNodes) circuitNodeOf[reference] = GROUND_NODE;
  }
  for (const node of connectivity.nodes) {
    if (circuitNodeOf[node.index] === GROUND_NODE) {
      nodeNumberById.set(node.id, GROUND_NODE);
      continue;
    }
    const number = circuit.addNode(node.id);
    circuitNodeOf[node.index] = number;
    nodeIds.push(node.id);
    nodeNumberById.set(node.id, number);
  }
  const externalNodeCount = circuit.nodeCount;

  // 3) Model kurulumu
  const ambient =
    options.environment?.ambientTemperatureC ?? settings.ambientTemperatureC ?? numerical.temperatureC;
  const components = new Map<Id, CompiledComponent>();
  const componentOrder: Id[] = [];
  const sourceComponentIds: Id[] = [];
  const mixed = options.mixedFactory ? options.mixedFactory(circuit) : null;

  for (const resolved of resolvedList) {
    const componentId = resolved.instance.id;
    componentOrder.push(componentId);
    const pinNodes = new Map<string, number>();
    for (const pinId of resolved.connectivity.pinIds) {
      const nodeIndex = connectivity.nodeOfPin(componentId, pinId);
      if (nodeIndex !== undefined) pinNodes.set(pinId, circuitNodeOf[nodeIndex] as number);
    }
    const compiled: CompiledComponent = { resolved, elements: [], pinNodes, active: false };
    components.set(componentId, compiled);

    const model = resolved.model;
    if (resolved.status !== 'electrical' || model === null) continue;
    if (connectivity.disconnectedComponentIds.has(componentId)) continue;
    const privateNodes = new Map<string, number>();
    const pinIds = pinIdsOf(model);
    // Yanlış yazılmış bacak adı sessizce boşta bir düğüm açmasın: modeli yazan kişi hatayı hemen görür.
    const pinIdOf = (name: string): string => {
      const id = pinIds.get(name);
      if (id === undefined) throw new Error(`"${model.modelId}" modelinin "${name}" adlı bir bacağı yok.`);
      return id;
    };
    const nodeOfModelPin = (name: string): number => {
      const pin = pinIdOf(name);
      const definitionPin = resolved.definitionPinOf.get(pin);
      if (definitionPin !== undefined) {
        const node = pinNodes.get(definitionPin);
        if (node !== undefined) return node;
      }
      // Tanımda karşılığı olmayan (bağlanamayan) model bacağı: özel iç düğüm.
      let node = privateNodes.get(pin);
      if (node === undefined) {
        node = circuit.addNode(`${componentId}#pin:${pin}`);
        nodeIds.push(`${componentId}#pin:${pin}`);
        privateNodes.set(pin, node);
      }
      return node;
    };
    // Modelde hiç bulunmayan bacak "bağlı değil" sayılır: ortak model kodu isteğe bağlı bacakları böyle sorar.
    const isModelPinConnected = (name: string): boolean => {
      const definitionPin = resolved.definitionPinOf.get(pinIds.get(name) ?? name);
      if (definitionPin === undefined) return false;
      const nodeIndex = connectivity.nodeOfPin(componentId, definitionPin);
      if (nodeIndex === undefined) return false;
      const node = connectivity.nodes[nodeIndex] as ElectricalNode;
      return node.electricalPinCount > 1 || node.isGround;
    };
    const elementIdOf = (suffix?: string): string => (suffix === undefined ? componentId : `${componentId}:${suffix}`);

    if (model.buildAnalog === undefined) {
      // Sayısal modeller karma sinyal katmanı tarafından kurulur (köprü elemanlarıyla).
      if (model.buildDigital === undefined) continue;
      if (mixed === null) {
        diagnostics.add('MODEL_ANALYSIS_UNSUPPORTED', {
          params: { componentId, modelId: model.modelId, analysis: 'bu' },
          componentIds: [componentId],
        });
        continue;
      }
      const bridges: AnalogElement[] = [];
      try {
        mixed.buildDigitalComponent({
          componentId,
          definitionId: resolved.instance.definitionId,
          model,
          params: resolved.params,
          state: resolved.state,
          node: nodeOfModelPin,
          isConnected: isModelPinConnected,
          definitionPin: (pin: string) => resolved.definitionPinOf.get(pin),
          elementId: elementIdOf,
          add: (element) => bridges.push(element),
          diagnostics,
        });
      } catch (error) {
        diagnostics.add('PARAM_INVALID', {
          params: {
            componentId,
            parameter: typeof (error as { parameter?: unknown }).parameter === 'string' ? (error as { parameter: string }).parameter : '?',
            value: String((error as { value?: unknown }).value ?? '?'),
            detail: error instanceof Error ? error.message : String(error),
          },
          componentIds: [componentId],
          dedupeKey: `build|${componentId}`,
        });
        continue;
      }
      for (const element of bridges) {
        circuit.addElement(element);
        compiled.elements.push(element);
      }
      compiled.active = true;
      continue;
    }

    const componentEnvironment = options.environment?.components?.[componentId] ?? {};
    const environment: ResolvedEnvironment = {
      ...componentEnvironment,
      temperatureC: componentEnvironment.temperatureC ?? ambient,
    };
    let missingInput = false;
    for (const input of model.environmentInputs ?? []) {
      if (input === 'temperatureC') continue; // ortam sıcaklığı her zaman tanımlıdır
      // Etkileşimli durum alanı da (ör. state.illuminanceLux) açık bir giriştir.
      const fromState = resolved.state[input];
      if (typeof fromState === 'number' && Number.isFinite(fromState)) continue;
      if (typeof componentEnvironment[input] !== 'number' || !Number.isFinite(componentEnvironment[input])) {
        diagnostics.add('ENV_INPUT_MISSING', {
          params: { componentId, input },
          componentIds: [componentId],
          dedupeKey: `env|${componentId}|${input}`,
        });
        missingInput = true;
      }
    }
    if (missingInput) continue;

    const pending: AnalogElement[] = [];
    const context: AnalogBuildContext = {
      componentId,
      definitionId: resolved.instance.definitionId,
      params: resolved.params,
      state: resolved.state,
      environment,
      options: numerical,
      diagnostics,
      mixed,
      node: nodeOfModelPin,
      isConnected: isModelPinConnected,
      definitionPin: (pin: string) => resolved.definitionPinOf.get(pin),
      internalNode(name: string): number {
        const id = `${componentId}#${name}`;
        const node = circuit.addNode(id);
        nodeIds.push(id);
        return node;
      },
      elementId: elementIdOf,
      add(element: AnalogElement): void {
        pending.push(element);
      },
    };

    try {
      model.buildAnalog(context);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const parameter =
        typeof (error as { parameter?: unknown }).parameter === 'string'
          ? ((error as { parameter: string }).parameter as string)
          : '?';
      const value = (error as { value?: unknown }).value;
      diagnostics.add('PARAM_INVALID', {
        params: { componentId, parameter, value: value === undefined ? '?' : String(value), detail: message },
        componentIds: [componentId],
        dedupeKey: `build|${componentId}`,
      });
      continue;
    }
    for (const element of pending) {
      circuit.addElement(element);
      compiled.elements.push(element);
      if (mixed !== null) noteBusRole(mixed, element);
    }
    compiled.active = true;
    if (model.sourceTerminals) sourceComponentIds.push(componentId);
  }

  // 4a) Boşta düğüm analizi: DC akım yolu grafiğinde toprağa erişemeyen düğümler.
  const nodeCount = circuit.nodeCount;
  const dcUnion = new UnionFind(nodeCount);
  for (let i = 0; i < nodeCount; i++) dcUnion.add();
  for (const element of circuit.elements) {
    const nodes = element.nodes;
    if (element.dcPairs === undefined) {
      for (let k = 1; k < nodes.length; k++) dcUnion.union(nodes[0] as number, nodes[k] as number);
    } else {
      for (const pair of element.dcPairs) dcUnion.union(nodes[pair[0]] as number, nodes[pair[1]] as number);
    }
    for (const terminal of element.dcGrounded ?? []) dcUnion.union(GROUND_NODE, nodes[terminal] as number);
  }
  const groundRoot = dcUnion.find(GROUND_NODE);
  const floatingGroups = new Map<number, number[]>();
  for (let node = 1; node < nodeCount; node++) {
    const root = dcUnion.find(node);
    if (root === groundRoot) continue;
    const group = floatingGroups.get(root);
    if (group === undefined) floatingGroups.set(root, [node]);
    else group.push(node);
  }
  const floatingNodes = new Set<number>();
  const nodeByNumber = new Map<number, ElectricalNode>();
  for (const node of connectivity.nodes) {
    const number = circuitNodeOf[node.index] as number;
    if (number > 0) nodeByNumber.set(number, node);
  }
  // Kaynak uçlarının devre düğümleri: kendi kaynağı olan yalıtılmış bölümleri ayırt etmek için.
  const sourceNodes: { componentId: Id; positive: number; negative: number }[] = [];
  for (const componentId of [...sourceComponentIds].sort()) {
    const compiledSource = components.get(componentId);
    const terminals = compiledSource?.resolved.model?.sourceTerminals;
    if (compiledSource === undefined || terminals === undefined) continue;
    const nodeOfTerminal = (pin: string): number | undefined => {
      const definitionPin = compiledSource.resolved.definitionPinOf.get(pin);
      return definitionPin === undefined ? undefined : compiledSource.pinNodes.get(definitionPin);
    };
    const positive = nodeOfTerminal(terminals[0]);
    const negative = nodeOfTerminal(terminals[1]);
    if (positive !== undefined && negative !== undefined && positive !== negative) sourceNodes.push({ componentId, positive, negative });
  }
  let shuntIndex = 0;
  for (const group of floatingGroups.values()) {
    // Kendi kaynağı olan bölüm (optokuplörün giriş tarafı, rölenin ayrı beslenen kontak devresi ...) boşta
    // bir düğüm değil, galvanik olarak yalıtılmış bir devredir: gerilimleri kendi içinde tanımlıdır.
    // Kaynağının eksi ucu bölümün referansı (0 V) olur ve bu, uyarı değil bilgi olarak bildirilir.
    const members = new Set(group);
    const own = sourceNodes.find((source) => members.has(source.positive) && members.has(source.negative));
    if (own !== undefined) {
      const reference = nodeByNumber.get(own.negative);
      diagnostics.add('CONN_ISOLATED_CIRCUIT', {
        params: { node: reference?.name ?? own.componentId, componentId: own.componentId },
        netIds: reference !== undefined ? [reference.id] : [],
        componentIds: [own.componentId],
        dedupeKey: `isolated|${own.componentId}`,
      });
      // Bölümün mutlak potansiyeli: referans düğümü devre toprağına tek noktadan bağlanır. Tek bağlantıdan
      // akım geçmez (bölümün toprağa başka iletken yolu yoktur), yani bölümün iç gerilim ve akımları değişmez;
      // bağ yalnızca referansı tam 0 V'ta tutar. (Çok zayıf bir bağ, yuvarlama akımlarını milivoltlara çevirirdi.)
      circuit.addElement(new Resistor(`__isolated_reference_${shuntIndex++}`, '__engine__', own.negative, GROUND_NODE, ISOLATED_REFERENCE_RESISTANCE));
      continue;
    }
    for (const node of group) floatingNodes.add(node);
    const external = group.filter((node) => node < externalNodeCount);
    // Yalnızca elektriksel bacağı olan dış düğümler kullanıcıya bildirilir.
    const reportable = external
      .map((node) => nodeByNumber.get(node))
      .filter((node): node is ElectricalNode => node !== undefined)
      // Tek elektriksel bacağı olan düğümler (bağlanmamış bacaklar) ayrıca "bağlanmamış bacak" olarak
      // bildirilir. Bacağın bir breadboard şeridinde oturması bunu değiştirmez: şeridin öteki
      // delikleri boşsa bacak yine hiçbir yere bağlı değildir.
      .filter((node) => node.electricalPinCount > 1)
      .filter((node) => {
        const owners = new Set(node.pins.map((pin) => pin.componentId));
        return Array.from(owners).some((owner) => components.get(owner)?.active === true);
      });
    if (reportable.length > 0) {
      const first = reportable[0] as ElectricalNode;
      const pins = reportable.flatMap((node) =>
        node.pins.filter((pin) => components.get(pin.componentId)?.resolved.status === 'electrical'),
      );
      diagnostics.add('CONN_FLOATING_NODE', {
        params: { node: first.name },
        netIds: reportable.map((node) => node.id).slice(0, 8),
        pins: describePins(pins),
        componentIds: Array.from(new Set(pins.map((pin) => pin.componentId))).slice(0, 8),
        dedupeKey: `floating|${first.id}`,
      });
    }
    if (numerical.floatingNodeConductance > 0) {
      const anchor = group[0] as number;
      circuit.addElement(
        new Resistor(
          `__float_shunt_${shuntIndex++}`,
          '__engine__',
          anchor,
          GROUND_NODE,
          1 / numerical.floatingNodeConductance,
        ),
      );
    }
  }

  // 4b) İdeal gerilim kısıtı döngüleri (paralel ideal kaynaklar, kısa devre edilmiş kaynak ...)
  const potentials = new PotentialUnionFind(nodeCount);
  for (const element of circuit.elements) {
    if (element.voltageConstraint === undefined) continue;
    if (!options.requiresOperatingPoint && element.kind === 'inductor') continue;
    const constraint = element.voltageConstraint();
    if (constraint === null) continue;
    const [a, b, voltage] = constraint;
    if (a === b) {
      if (Math.abs(voltage) > 0) {
        diagnostics.add('ELEC_SHORT_CIRCUIT', {
          params: { componentId: element.componentId },
          componentIds: [element.componentId],
          dedupeKey: `short|${element.componentId}`,
        });
      }
      continue;
    }
    const outcome = potentials.constrain(a, b, voltage);
    if (outcome === 'merged') continue;
    const existing = potentials.difference(a, b) ?? 0;
    const detail =
      outcome === 'conflict'
        ? `"${element.componentId}" ${voltage} V dayatıyor, ancak aynı iki düğüm arasında başka ideal elemanlar ` +
          `${Number(existing.toPrecision(6))} V tanımlıyor.`
        : `"${element.componentId}" başka ideal gerilim tanımlı elemanlarla kapalı döngü oluşturuyor; ` +
          'akım paylaşımı belirsiz.';
    diagnostics.add('SRC_VOLTAGE_CONFLICT', {
      params: { detail },
      componentIds: [element.componentId],
      dedupeKey: `vloop|${element.id}`,
    });
  }

  circuit.finalize();
  if (circuit.unknownCount > limits.maxUnknowns) {
    diagnostics.add('LIMIT_EXCEEDED', {
      params: { limit: 'maxUnknowns', value: circuit.unknownCount, max: limits.maxUnknowns },
    });
    throw new NetlistError('Bilinmeyen sayısı sınırı aşıldı.');
  }

  return {
    projectId: project.id,
    circuit,
    nodeIds,
    nodeNumberById,
    connectivity,
    components,
    componentOrder,
    floatingNodes,
    sourceComponentIds,
    environment: options.environment ?? {},
  };
}
