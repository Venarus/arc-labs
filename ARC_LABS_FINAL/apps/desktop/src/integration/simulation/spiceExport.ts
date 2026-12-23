/**
 * The circuit of the project as a SPICE3 netlist.
 *
 * The netlist is written by the generator of the simulation engine from the compiled circuit,
 * that is from the primitive elements and the resolved model parameters the engine really
 * solves (series resistances, internal nodes, `.model` cards). Nothing is derived here: this
 * module only gives the engine project readable identifiers first - the reference designators
 * and net names of the application instead of its internal IDs - and reports what the engine
 * could not express in SPICE.
 *
 * The engine is imported here and nowhere else in the interface thread; the module is loaded
 * when a netlist is first exported.
 */
import {
  compileMixedProject,
  createDefaultRegistry,
  DEFAULT_LIMITS,
  DiagnosticCollector,
  generateSpiceNetlist,
  resolveNumericalOptions,
  type AnalysisSpec,
  type Project as EngineProject,
  type SimulationRequest as EngineRequest,
} from '@notreda/simulation';
import { INSTRUMENT_PREFIX, isBlocked } from './circuitTranslator';
import type { RunPlan } from './runPlan';

export interface SpiceNetlistResult {
  /** The netlist; plain ASCII, lines ending with a line feed. */
  text: string;
  /** False when a part of the circuit has no SPICE equivalent and was left out. */
  complete: boolean;
  /** What was left out or replaced, in Turkish; also written into the netlist as comments. */
  notes: string[];
  /** Component ID of the project -> the name its elements carry in the netlist. */
  componentNames: ReadonlyMap<string, string>;
  /** Net ID of the project -> node name in the netlist ("0" for the reference node). */
  nodeNames: ReadonlyMap<string, string>;
}

export interface SpiceNetlistOptions {
  /** Name of the project, for the title line. */
  title: string;
  appVersion: string;
}

const FOLDED: Readonly<Record<string, string>> = {
  ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U',
  '−': '-', '–': '-', '—': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '·': '-', '…': '...', Ω: 'Ohm', µ: 'u', '°': ' deg', '×': 'x',
};

/** SPICE programs read ASCII: Turkish letters are written without their marks. Line breaks stay. */
const ascii = (text: string): string => text.replace(/[^\n\x20-\x7e]/g, (character) => FOLDED[character] ?? '?');

/** Names for identifiers: letters, digits and underscores, each name once. */
function createNamer(): (wanted: string, fallback: string) => string {
  const used = new Set<string>();
  return (wanted, fallback) => {
    const base = ascii(wanted).replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || fallback;
    let name = base;
    for (let suffix = 2; used.has(name.toLowerCase()); suffix += 1) name = `${base}_${suffix}`;
    used.add(name.toLowerCase());
    return name;
  };
}

/** The analysis directive of the netlist. A live run has no end; it is written as an operating point. */
function analysisFor(plan: RunPlan, renamed: (componentId: string) => string): { analysis: AnalysisSpec; replaced: boolean } {
  const analysis = plan.circuit.request.analysis;
  if (isBlocked(plan.circuit) || plan.request.analysis.type === 'interactive') return { analysis: { type: 'dc' }, replaced: true };
  if (analysis.type === 'dc-sweep') return { analysis: { ...analysis, sourceComponentId: renamed(analysis.sourceComponentId) }, replaced: false };
  if (analysis.type === 'ac') {
    const copy: AnalysisSpec = { ...analysis };
    if (analysis.inputSourceComponentId !== undefined) copy.inputSourceComponentId = renamed(analysis.inputSourceComponentId);
    if (analysis.output !== undefined) {
      copy.output = { ...analysis.output, pin: { ...analysis.output.pin, componentId: renamed(analysis.output.pin.componentId) } };
      if (analysis.output.reference !== undefined) copy.output.reference = { ...analysis.output.reference, componentId: renamed(analysis.output.reference.componentId) };
    }
    return { analysis: copy, replaced: false };
  }
  return { analysis, replaced: false };
}

export function writeSpiceNetlist(plan: RunPlan, options: SpiceNetlistOptions): SpiceNetlistResult {
  const source = plan.circuit.project;
  const notes: string[] = [];

  // Readable identifiers: reference designators for components, net names for nodes.
  const nameComponent = createNamer();
  const componentNames = new Map<string, string>();
  for (const component of source.components) componentNames.set(component.id, nameComponent(component.reference ?? component.id, 'X'));
  const nameNet = createNamer();
  const netNames = new Map<string, string>();
  for (const net of source.nets) {
    // The leads of a virtual source that sit on otherwise unconnected pins: "FG_pos", "PS_neg".
    const wanted = net.id.startsWith(INSTRUMENT_PREFIX) ? net.id.slice(INSTRUMENT_PREFIX.length).replace(/^fg_/, 'FG_').replace(/^ps_/, 'PS_') : (net.name ?? net.id);
    netNames.set(net.id, nameNet(wanted, 'N'));
  }
  const renamedComponent = (componentId: string): string => componentNames.get(componentId) ?? componentId;
  const renamedNet = (netId: string): string => netNames.get(netId) ?? netId;

  const simulationSettings = source.settings?.simulation;
  const project: EngineProject = {
    ...source,
    components: source.components.map((component) => ({ ...component, id: renamedComponent(component.id) })),
    nets: source.nets.map((net) => ({ ...net, id: renamedNet(net.id), pins: net.pins.map((pin) => ({ ...pin, componentId: renamedComponent(pin.componentId) })) })),
    settings: {
      ...source.settings,
      ...(simulationSettings ? { simulation: { ...simulationSettings, ...(simulationSettings.groundNetId !== undefined ? { groundNetId: renamedNet(simulationSettings.groundNetId) } : {}) } } : {}),
    },
  };

  const environment: EngineRequest['environment'] = plan.circuit.request.environment
    ? {
        ...plan.circuit.request.environment,
        ...(plan.circuit.request.environment.components
          ? { components: Object.fromEntries(Object.entries(plan.circuit.request.environment.components).map(([componentId, state]) => [renamedComponent(componentId), state])) }
          : {}),
      }
    : undefined;

  const diagnostics = new DiagnosticCollector('tr');
  const { compiled } = compileMixedProject(project, {
    registry: createDefaultRegistry(),
    numerical: resolveNumericalOptions(plan.circuit.request.options),
    limits: { ...DEFAULT_LIMITS },
    diagnostics,
    requiresOperatingPoint: true,
    ...(environment !== undefined ? { environment } : {}),
  });

  const { analysis, replaced } = analysisFor(plan, renamedComponent);
  const temperature = simulationSettings?.ambientTemperatureC;
  const generated = generateSpiceNetlist(compiled, {
    title: ascii(`${options.title} - Arc Labs ${options.appVersion}`),
    analysis,
    locale: 'tr',
    ...(typeof temperature === 'number' ? { temperatureC: temperature } : {}),
  });

  // What the netlist does not contain, said in terms of the project.
  for (const component of plan.circuit.components.values()) {
    if (component.role === 'unsupported') notes.push(`${component.reference}: simülasyon modeli yok; devrede açık devre sayılır ve netliste yazılmadı.`);
  }
  // A board or a chip is made of a dozen elements SPICE has no equivalent for: one line names the parts.
  const behavioural = new Set<string>();
  for (const diagnostic of generated.diagnostics) {
    const components = diagnostic.code === 'SPICE_UNSUPPORTED' ? (diagnostic.componentIds ?? []) : [];
    if (components.length === 0) notes.push(diagnostic.message);
    for (const name of components) behavioural.add(name);
  }
  if (behavioural.size > 0) {
    const references = source.components.filter((component) => behavioural.has(renamedComponent(component.id))).map((component) => component.reference ?? component.id);
    notes.push(`${references.join(', ')}: kart, çip ve sayısal parçaların SPICE karşılığı yoktur; netliste yalnızca bacaklarındaki direnç ve kaynaklar yazıldı.`);
  }
  for (const note of plan.circuit.notes) if (note.severity === 'error') notes.push(note.message);
  if (replaced) {
    notes.push(
      plan.request.analysis.type === 'interactive'
        ? 'Canlı analizin SPICE karşılığı yoktur; netliste çalışma noktası analizi (.op) yazıldı.'
        : 'Seçili analiz bu devreyle çalıştırılamıyor; netliste çalışma noktası analizi (.op) yazıldı.',
    );
  }

  // Node names of the netlist for the nets of the project; the reference node is "0".
  const nodeNames = new Map<string, string>();
  for (const [netId, name] of netNames) {
    const node = generated.nodeNames.get(name);
    if (node !== undefined) nodeNames.set(netId, node);
  }
  const reference = [...netNames.values()].find((name) => generated.nodeNames.get(name) === '0');

  const [title = '* Arc Labs', ...body] = generated.netlist.split(/\r?\n/);
  const header = [
    title,
    '* Devrenin simulasyon motorunda cozulen hali: ilkel elemanlar ve cozumlenmis model parametreleri.',
    `* Dugum adlari projedeki ag adlaridir; referans dugumu (0): ${reference ?? 'motorun sectigi dugum'}.`,
    ...notes.map((note) => `* Not: ${ascii(note).replace(/\n+/g, ' ')}`),
  ];
  const text = `${[...header, ...body].join('\n').trimEnd()}\n`;
  return { text: ascii(text), complete: generated.complete && !notes.some((note) => note.includes('netliste yazılmadı')), notes, componentNames, nodeNames };
}
