/**
 * SPICE netlist → NOTREDA proje anlık görüntüsü + simülasyon istekleri.
 *
 * Elemanlar yerleşik simülasyon modellerine eşlenir (bkz. SPICE_COMPATIBILITY.md):
 * R, C, L, V, I, D, Q, M (düzey 1), E, G, F, H ve X (alt devreler düzleştirilir).
 * Eşlenemeyen her öğe SPICE_UNSUPPORTED tanılamasıyla bildirilir; sessizce yok sayılmaz.
 */

import { DiagnosticCollector } from '../diagnostics/collector.ts';
import { SCHEMA_VERSION } from '../shared/types.ts';
import type { ComponentInstance, Diagnostic, Net, NumericalOptions, ParameterMap, Project, SimulationRequest } from '../shared/types.ts';
import { parseSpiceNumber } from '../shared/units.ts';
import { parseSpiceNetlist } from './parser.ts';
import type { SpiceElement, SpiceModelCard, SpiceNetlist, SpiceParseOptions, SpiceSubcircuit } from './parser.ts';

export interface SpiceImportResult {
  ok: boolean;
  project: Project | null;
  /** Netlistteki her analiz yönergesi için bir istek (sırayla). */
  requests: SimulationRequest[];
  netlist: SpiceNetlist;
  diagnostics: Diagnostic[];
}

export interface SpiceImportOptions extends SpiceParseOptions {
  projectId?: string;
  /** En büyük alt devre iç içe derinliği (varsayılan 16). */
  maxSubcircuitDepth?: number;
}

const GROUND_NAMES = new Set(['0', 'gnd', 'gnd!']);
const DIODE_KEYS = ['is', 'n', 'rs', 'cjo', 'vj', 'm', 'fc', 'tt', 'bv', 'ibv', 'nbv', 'eg', 'xti', 'tnom'];
const BJT_KEYS = ['is', 'bf', 'br', 'nf', 'nr', 'vaf', 'var', 'ikf', 'ikr', 'ise', 'ne', 'isc', 'nc', 'rb', 'rc', 're', 'cje', 'vje', 'mje', 'cjc', 'vjc', 'mjc', 'fc', 'tf', 'tr', 'eg', 'xti', 'tnom'];
const MODEL_ALIASES: Record<string, string> = { cj0: 'cjo', va: 'vaf', vb: 'var', ik: 'ikf', pe: 'vje', pc: 'vjc', me: 'mje', mc: 'mjc' };

export function importSpiceNetlist(text: string, options: SpiceImportOptions = {}): SpiceImportResult {
  const netlist = parseSpiceNetlist(text, options);
  const diagnostics = new DiagnosticCollector(options.locale ?? 'tr');
  diagnostics.merge(netlist.diagnostics);
  if (!netlist.ok) return { ok: false, project: null, requests: [], netlist, diagnostics: diagnostics.list() };

  const components: ComponentInstance[] = [];
  const nets = new Map<string, Net>();
  const maxDepth = options.maxSubcircuitDepth ?? 16;
  const unsupported = (line: number, detail: string): void => {
    diagnostics.add('SPICE_UNSUPPORTED', { params: { line, detail }, dedupeKey: `${line}|${detail}` });
  };
  const syntax = (line: number, detail: string): void => {
    diagnostics.add('SPICE_SYNTAX', { params: { line, detail }, dedupeKey: `syntax|${line}|${detail}` });
  };
  const value = (token: string | undefined, line: number, what: string): number => {
    if (token === undefined) {
      syntax(line, `${what} eksik.`);
      return Number.NaN;
    }
    const cleaned = token.replace(/^[{']|[}']$/g, '');
    const parameter = netlist.parameters.get(cleaned);
    if (parameter !== undefined) return parameter;
    const parsed = parseSpiceNumber(cleaned);
    if (!Number.isFinite(parsed)) syntax(line, `${what} sayısal değil: "${token}".`);
    return parsed;
  };
  const connect = (node: string, componentId: string, pinId: string): void => {
    const id = GROUND_NAMES.has(node) ? '0' : node;
    let net = nets.get(id);
    if (net === undefined) {
      net = { id, pins: [] };
      if (id === '0') net.role = 'ground';
      nets.set(id, net);
    }
    net.pins.push({ componentId, pinId });
  };
  const add = (id: string, definitionId: string, parameters: ParameterMap, pins: [string, string][]): void => {
    components.push({ id, definitionId, reference: id, parameters });
    for (const [pinId, node] of pins) connect(node, id, pinId);
  };
  const modelParameters = (card: SpiceModelCard, keys: string[], line: number, owner: string): ParameterMap => {
    const result: ParameterMap = {};
    for (const [rawKey, parameter] of Object.entries(card.params)) {
      const key = MODEL_ALIASES[rawKey] ?? rawKey;
      if (key === 'level') continue;
      if (keys.includes(key)) result[key] = parameter;
      else unsupported(line, `"${owner}": .model ${card.name} parametresi "${rawKey}" desteklenmiyor; yok sayıldı.`);
    }
    return result;
  };

  const sourceParameters = (element: SpiceElement, dcName: string): ParameterMap => {
    const parameters: ParameterMap = { [dcName]: element.dc ?? 0 };
    if (element.ac !== undefined) {
      parameters.acMagnitude = element.ac.magnitude;
      parameters.acPhase = element.ac.phase;
    }
    const source = element.source;
    if (source === undefined) return parameters;
    const a = source.args;
    if (source.type === 'sin') {
      if (a.length < 3) syntax(element.line, `"${element.name}": SIN(VO VA FREQ ...) en az üç değer ister.`);
      Object.assign(parameters, { waveform: 'sine', offset: a[0] ?? 0, amplitude: a[1] ?? 0, frequency: a[2] ?? 1, delay: a[3] ?? 0, damping: a[4] ?? 0, phase: a[5] ?? 0 });
    } else if (source.type === 'pulse') {
      if (a.length < 7) syntax(element.line, `"${element.name}": PULSE(V1 V2 TD TR TF PW PER) yedi değer ister.`);
      Object.assign(parameters, { waveform: 'pulse', low: a[0] ?? 0, high: a[1] ?? 0, delay: a[2] ?? 0, riseTime: a[3] ?? 0, fallTime: a[4] ?? 0, width: a[5] ?? 0, period: a[6] ?? 1 });
    } else {
      if (a.length < 2 || a.length % 2 !== 0) syntax(element.line, `"${element.name}": PWL çift sayıda (zaman, değer) ister.`);
      const points: [number, number][] = [];
      for (let k = 0; k + 1 < a.length; k += 2) points.push([a[k] as number, a[k + 1] as number]);
      Object.assign(parameters, { waveform: 'pwl', points });
    }
    return parameters;
  };

  /** Elemanı (alt devre önekiyle) projeye ekler. `map`: yerel düğüm adı → genel düğüm adı. */
  const emit = (element: SpiceElement, prefix: string, map: (node: string) => string, depth: number): void => {
    const id = `${prefix}${element.name}`;
    const t = element.tokens;
    const line = element.line;
    const node = (index: number): string => {
      const name = t[index];
      if (name === undefined) {
        syntax(line, `"${element.name}": ${index + 1}. düğüm eksik.`);
        return '0';
      }
      return map(name);
    };
    switch (element.kind) {
      case 'r': {
        const resistance = value(t[2] ?? element.params.r, line, `"${element.name}" direnci`);
        add(id, 'resistor', { resistance }, [['a', node(0)], ['b', node(1)]]);
        break;
      }
      case 'c': {
        const parameters: ParameterMap = { capacitance: value(t[2] ?? element.params.c, line, `"${element.name}" kapasitesi`) };
        if (element.params.ic !== undefined) parameters.initialVoltage = value(element.params.ic, line, 'IC');
        add(id, 'capacitor', parameters, [['pos', node(0)], ['neg', node(1)]]);
        break;
      }
      case 'l': {
        const parameters: ParameterMap = { inductance: value(t[2] ?? element.params.l, line, `"${element.name}" endüktansı`) };
        if (element.params.ic !== undefined) parameters.initialCurrent = value(element.params.ic, line, 'IC');
        add(id, 'inductor', parameters, [['a', node(0)], ['b', node(1)]]);
        break;
      }
      case 'v':
        add(id, 'voltage-source', sourceParameters(element, 'voltage'), [['pos', node(0)], ['neg', node(1)]]);
        break;
      case 'i':
        // SPICE: akım n+ ucundan kaynağın içinden n− ucuna akar; modelde akım "pos" ucundan devreye çıkar.
        add(id, 'current-source', sourceParameters(element, 'current'), [['neg', node(0)], ['pos', node(1)]]);
        break;
      case 'd': {
        const card = netlist.models.get(t[2] ?? '');
        if (card === undefined || card.type !== 'd') {
          syntax(line, `"${element.name}": diyot modeli "${t[2] ?? ''}" tanımlı değil.`);
          break;
        }
        if (t[3] !== undefined && value(t[3], line, 'alan çarpanı') !== 1) unsupported(line, `"${element.name}": alan çarpanı desteklenmiyor (1 alındı).`);
        add(id, 'diode', modelParameters(card, DIODE_KEYS, line, element.name), [['anode', node(0)], ['cathode', node(1)]]);
        break;
      }
      case 'q': {
        // Qad C B E [S] model [alan]
        let modelName = t[3];
        if (modelName !== undefined && !netlist.models.has(modelName) && t[4] !== undefined && netlist.models.has(t[4])) {
          unsupported(line, `"${element.name}": altlık (substrate) düğümü yok sayıldı.`);
          modelName = t[4];
        }
        const card = netlist.models.get(modelName ?? '');
        if (card === undefined || (card.type !== 'npn' && card.type !== 'pnp')) {
          syntax(line, `"${element.name}": BJT modeli "${modelName ?? ''}" tanımlı değil.`);
          break;
        }
        add(id, card.type === 'npn' ? 'bjt-npn' : 'bjt-pnp', modelParameters(card, BJT_KEYS, line, element.name), [['collector', node(0)], ['base', node(1)], ['emitter', node(2)]]);
        break;
      }
      case 'm': {
        // Mad D G S B model [L= W=]
        const card = netlist.models.get(t[4] ?? '');
        if (card === undefined || (card.type !== 'nmos' && card.type !== 'pmos')) {
          syntax(line, `"${element.name}": MOSFET modeli "${t[4] ?? ''}" tanımlı değil.`);
          break;
        }
        if ((card.params.level ?? 1) !== 1) unsupported(line, `"${element.name}": yalnızca düzey 1 (Shichman–Hodges) desteklenir; düzey ${card.params.level} düzey 1 gibi işlendi.`);
        if (t[3] !== undefined && map(t[3]) !== map(t[2] ?? '')) unsupported(line, `"${element.name}": gövde ucu kaynağa bağlı varsayılır (gövde etkisi modellenmez).`);
        const parameters: ParameterMap = {};
        const pmos = card.type === 'pmos';
        for (const [key, parameter] of Object.entries(card.params)) {
          if (key === 'level') continue;
          // SPICE'ta PMOS eşiği negatiftir; modelde büyüklük olarak verilir.
          if (key === 'vto') parameters.vto = pmos ? -parameter : parameter;
          else if (key === 'kp' || key === 'lambda' || key === 'rd' || key === 'rs') parameters[key] = parameter;
          else unsupported(line, `"${element.name}": .model ${card.name} parametresi "${key}" desteklenmiyor; yok sayıldı.`);
        }
        const width = element.params.w !== undefined ? value(element.params.w, line, 'W') : (card.params.w ?? 1e-4);
        const length = element.params.l !== undefined ? value(element.params.l, line, 'L') : (card.params.l ?? 1e-4);
        parameters.wOverL = width / length;
        add(id, pmos ? 'mosfet-p' : 'mosfet-n', parameters, [['drain', node(0)], ['gate', node(1)], ['source', node(2)]]);
        break;
      }
      case 'e':
        add(id, 'vcvs', { gain: value(t[4], line, 'kazanç') }, [['pos', node(0)], ['neg', node(1)], ['cpos', node(2)], ['cneg', node(3)]]);
        break;
      case 'g':
        add(id, 'vccs', { transconductance: value(t[4], line, 'geçiş iletkenliği') }, [['pos', node(0)], ['neg', node(1)], ['cpos', node(2)], ['cneg', node(3)]]);
        break;
      case 'f':
      case 'h': {
        const control = t[2];
        if (control === undefined) {
          syntax(line, `"${element.name}": kontrol kaynağı adı eksik.`);
          break;
        }
        const gain = value(t[3], line, 'kazanç');
        add(id, element.kind === 'f' ? 'cccs' : 'ccvs', element.kind === 'f' ? { gain, controlSource: `${prefix}${control}` } : { transresistance: gain, controlSource: `${prefix}${control}` }, [
          ['pos', node(0)],
          ['neg', node(1)],
        ]);
        break;
      }
      case 'x': {
        const name = t[t.length - 1];
        const definition: SpiceSubcircuit | undefined = name === undefined ? undefined : netlist.subcircuits.get(name);
        if (definition === undefined) {
          syntax(line, `"${element.name}": alt devre "${name ?? ''}" tanımlı değil.`);
          break;
        }
        if (depth >= maxDepth) {
          syntax(line, `"${element.name}": alt devre iç içe derinliği sınırı (${maxDepth}) aşıldı (özyineleme?).`);
          break;
        }
        const actual = t.slice(0, -1);
        if (actual.length !== definition.ports.length) {
          syntax(line, `"${element.name}": ${definition.ports.length} bağlantı bekleniyor, ${actual.length} verildi.`);
          break;
        }
        const ports = new Map<string, string>();
        definition.ports.forEach((port, index) => ports.set(port, map(actual[index] as string)));
        const inner = (local: string): string => (GROUND_NAMES.has(local) ? '0' : (ports.get(local) ?? `${id}.${local}`));
        for (const child of definition.elements) emit(child, `${id}.`, inner, depth + 1);
        break;
      }
      default:
        unsupported(line, `"${element.name}" eleman türü desteklenmiyor.`);
    }
  };

  for (const element of netlist.elements) emit(element, '', (name) => name, 0);

  // Toprak bileşeni
  const ground = nets.get('0');
  if (ground !== undefined) {
    components.push({ id: 'gnd', definitionId: 'ground', reference: 'GND' });
    ground.pins.unshift({ componentId: 'gnd', pinId: 'gnd' });
  }
  const project: Project = {
    schemaVersion: SCHEMA_VERSION,
    id: options.projectId ?? 'spice-import',
    name: netlist.title.length > 0 ? netlist.title : 'SPICE netlist',
    revision: 1,
    components,
    nets: Array.from(nets.values()),
    wires: [],
    schematic: null,
    pcb: null,
    settings: {},
  };

  // Analizler → istekler
  const numerical: Partial<NumericalOptions> = {};
  for (const key of ['reltol', 'abstol', 'vntol', 'gmin'] as const) {
    const option = netlist.options[key];
    if (option !== undefined) numerical[key] = option;
  }
  if (netlist.temperatureC !== null) numerical.temperatureC = netlist.temperatureC;
  const requests: SimulationRequest[] = netlist.analyses.map((analysis) => {
    const request: SimulationRequest = { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } };
    if (Object.keys(numerical).length > 0) request.options = numerical;
    if (analysis.type === 'dc') {
      const points = Math.floor(Math.abs((analysis.stop - analysis.start) / analysis.step) + 1e-9) + 1;
      request.analysis = { type: 'dc-sweep', sourceComponentId: analysis.source, start: analysis.start, stop: analysis.start + (points - 1) * Math.sign(analysis.stop - analysis.start || 1) * Math.abs(analysis.step), points };
    } else if (analysis.type === 'ac') {
      request.analysis = {
        type: 'ac',
        sweep: analysis.sweep === 'dec' ? 'decade' : analysis.sweep === 'oct' ? 'octave' : 'linear',
        points: analysis.points,
        startFrequency: analysis.start,
        stopFrequency: analysis.stop,
      };
    } else if (analysis.type === 'tran') {
      // SPICE: TMAX verilmezse min(TSTEP, (TSTOP − TSTART)/50).
      const maxStep = analysis.maxStep ?? Math.min(analysis.step, (analysis.stop - analysis.start) / 50);
      request.analysis = { type: 'transient', stopTime: analysis.stop, maxStep };
      if (analysis.start > 0) request.analysis.recordStart = analysis.start;
      if (analysis.uic) request.analysis.startMode = 'initial-conditions';
    }
    return request;
  });

  const list = diagnostics.list();
  return { ok: !diagnostics.hasErrors(), project: diagnostics.hasErrors() ? null : project, requests, netlist, diagnostics: list };
}
