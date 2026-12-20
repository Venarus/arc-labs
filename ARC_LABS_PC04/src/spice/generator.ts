/**
 * SPICE netlist üretici: derlenmiş analog devrenin ilkel elemanlarından
 * (motorun gerçekten çözdüğü denklemlerin kaynağı) SPICE3 uyumlu netlist yazar.
 *
 * Üretilen netlist, modelin iç yapısını (seri dirençler, iç düğümler, çözümlenmiş
 * `.model` parametreleri) olduğu gibi yansıtır; bu sayede aynı devre harici bir
 * SPICE arka ucunda çalıştırılıp sonuçlar karşılaştırılabilir. SPICE karşılığı
 * olmayan davranışsal elemanlar (makro işlemsel yükselteç, 555, köprüler …)
 * atlanır ve SPICE_UNSUPPORTED tanılamasıyla bildirilir (`complete = false`).
 */

import { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { Locale } from '../locales/index.ts';
import { Bjt } from '../models/elements/bjt.ts';
import { Diode } from '../models/elements/diode.ts';
import { Mosfet } from '../models/elements/mosfet.ts';
import { Capacitor, IdealShort, Inductor, Resistor } from '../models/elements/passive.ts';
import { Cccs, Ccvs, CurrentSource, Vccs, Vcvs, VoltageSource } from '../models/elements/sources.ts';
import type { WaveformSpec } from '../models/elements/waveform.ts';
import type { CompiledCircuit } from '../netlist/builder.ts';
import type { AnalysisSpec, Diagnostic } from '../shared/types.ts';

export interface SpiceGenerationOptions {
  title?: string;
  /** Eklenecek analiz yönergesi. */
  analysis?: AnalysisSpec;
  /** Devre sıcaklığı (°C); `.options temp/tnom` olarak yazılır. */
  temperatureC?: number;
  locale?: Locale;
}

export interface SpiceGenerationResult {
  netlist: string;
  /** Tüm elemanlar SPICE'a aktarılabildi mi. */
  complete: boolean;
  /** Motor düğüm kimliği → SPICE düğüm adı. */
  nodeNames: Map<string, string>;
  /** Eleman kimliği → SPICE eleman adı. */
  elementNames: Map<string, string>;
  diagnostics: Diagnostic[];
}

function fmt(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`SPICE üretici: sonlu olmayan değer (${value}).`);
  return Number(value.toPrecision(15)).toString();
}

function safeName(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'n';
}

function sourceText(waveform: WaveformSpec, diagnostics: DiagnosticCollector, name: string): string {
  switch (waveform.type) {
    case 'dc':
      return `DC ${fmt(waveform.value)}`;
    case 'sine':
      return `DC ${fmt(waveform.offset)} SIN(${fmt(waveform.offset)} ${fmt(waveform.amplitude)} ${fmt(waveform.frequency)} ${fmt(waveform.delay ?? 0)} ${fmt(waveform.damping ?? 0)} ${fmt(waveform.phaseDeg ?? 0)})`;
    case 'pulse':
      return `DC ${fmt(waveform.low)} PULSE(${fmt(waveform.low)} ${fmt(waveform.high)} ${fmt(waveform.delay)} ${fmt(waveform.rise)} ${fmt(waveform.fall)} ${fmt(waveform.width)} ${fmt(waveform.period)})`;
    case 'triangle': {
      const period = 1 / waveform.frequency;
      const symmetry = waveform.symmetry ?? 0.5;
      if ((waveform.phaseDeg ?? 0) !== 0) diagnostics.add('SPICE_UNSUPPORTED', { params: { line: 0, detail: `"${name}": üçgen dalga fazı SPICE PULSE ile ifade edilemedi (0° alındı).` } });
      const low = waveform.offset - waveform.amplitude;
      const high = waveform.offset + waveform.amplitude;
      return `DC ${fmt(low)} PULSE(${fmt(low)} ${fmt(high)} ${fmt(waveform.delay ?? 0)} ${fmt(symmetry * period)} ${fmt((1 - symmetry) * period)} 0 ${fmt(period)})`;
    }
    case 'pwl':
      if (waveform.repeat === true) diagnostics.add('SPICE_UNSUPPORTED', { params: { line: 0, detail: `"${name}": yinelenen PWL SPICE3'te ifade edilemedi (tek geçiş yazıldı).` } });
      return `PWL(${waveform.points.map(([time, value]) => `${fmt(time)} ${fmt(value)}`).join(' ')})`;
  }
}

function modelCard(name: string, type: string, parameters: Record<string, number>): string {
  const parts = Object.entries(parameters)
    .filter(([, value]) => Number.isFinite(value))
    .map(([key, value]) => `${key}=${fmt(value)}`);
  return `.model ${name} ${type}(${parts.join(' ')})`;
}

export function generateSpiceNetlist(compiled: CompiledCircuit, options: SpiceGenerationOptions = {}): SpiceGenerationResult {
  const diagnostics = new DiagnosticCollector(options.locale ?? 'tr');
  const circuit = compiled.circuit;
  const nodeNames = new Map<string, string>();
  const used = new Set<string>(['0']);
  const spiceNode: string[] = ['0'];
  for (let node = 1; node < circuit.nodeCount; node++) {
    const id = compiled.nodeIds[node] ?? circuit.nodeNames[node] ?? `n${node}`;
    let name = safeName(id);
    if (/^\d+$/.test(name) || used.has(name)) name = `n${node}_${name}`;
    while (used.has(name)) name = `${name}_`;
    used.add(name);
    spiceNode[node] = name;
    nodeNames.set(id, name);
  }
  for (const [id, number] of compiled.nodeNumberById) if (number === 0) nodeNames.set(id, '0');

  const lines: string[] = [];
  const models: string[] = [];
  const elementNames = new Map<string, string>();
  const usedNames = new Set<string>();
  const nameOf = (prefix: string, id: string): string => {
    let name = `${prefix}${safeName(id)}`;
    while (usedNames.has(name)) name = `${name}_`;
    usedNames.add(name);
    elementNames.set(id, name);
    return name;
  };
  const n = (element: { nodes: number[] }, index: number): string => spiceNode[element.nodes[index] as number] as string;
  let complete = true;
  let internal = 0;
  // Akım kontrollü kaynaklar için: bileşen kimliği → akımı ölçülen gerilim kaynağının SPICE adı.
  const senseOf = new Map<string, string>();
  const deferred: (() => void)[] = [];

  for (const element of circuit.elements) {
    if (element.componentId === '__engine__' && !(element instanceof Resistor)) continue;
    if (element instanceof Resistor) {
      lines.push(`${nameOf('r', element.id)} ${n(element, 0)} ${n(element, 1)} ${fmt(element.resistance)}`);
    } else if (element instanceof Capacitor) {
      const ic = element.initialVoltage !== null ? ` ic=${fmt(element.initialVoltage)}` : '';
      lines.push(`${nameOf('c', element.id)} ${n(element, 0)} ${n(element, 1)} ${fmt(element.capacitance)}${ic}`);
    } else if (element instanceof Inductor) {
      const ic = element.initialCurrent !== null ? ` ic=${fmt(element.initialCurrent)}` : '';
      if (element.seriesResistance > 0) {
        const middle = `x${internal++}_${safeName(element.id)}`;
        lines.push(`${nameOf('l', element.id)} ${n(element, 0)} ${middle} ${fmt(element.inductance)}${ic}`);
        lines.push(`${nameOf('r', `${element.id}_dcr`)} ${middle} ${n(element, 1)} ${fmt(element.seriesResistance)}`);
      } else {
        lines.push(`${nameOf('l', element.id)} ${n(element, 0)} ${n(element, 1)} ${fmt(element.inductance)}${ic}`);
      }
    } else if (element instanceof IdealShort) {
      const name = nameOf('v', element.id);
      lines.push(`${name} ${n(element, 0)} ${n(element, 1)} DC 0`);
      if (!senseOf.has(element.componentId)) senseOf.set(element.componentId, name);
    } else if (element instanceof VoltageSource) {
      const name = nameOf('v', element.id);
      const ac = element.acMagnitude > 0 ? ` AC ${fmt(element.acMagnitude)} ${fmt(element.acPhaseDeg)}` : '';
      const drive = element.enabled ? sourceText(element.waveform, diagnostics, element.id) : 'DC 0';
      if (element.seriesResistance > 0) {
        const middle = `x${internal++}_${safeName(element.id)}`;
        lines.push(`${name} ${middle} ${n(element, 1)} ${drive}${ac}`);
        lines.push(`${nameOf('r', `${element.id}_rs`)} ${n(element, 0)} ${middle} ${fmt(element.seriesResistance)}`);
      } else {
        lines.push(`${name} ${n(element, 0)} ${n(element, 1)} ${drive}${ac}`);
      }
      if (!senseOf.has(element.componentId)) senseOf.set(element.componentId, name);
    } else if (element instanceof CurrentSource) {
      // Modelde akım "pos" ucundan devreye çıkar; SPICE'ta n+ → kaynak → n−.
      const ac = element.acMagnitude > 0 ? ` AC ${fmt(element.acMagnitude)} ${fmt(element.acPhaseDeg)}` : '';
      const drive = element.enabled ? sourceText(element.waveform, diagnostics, element.id) : 'DC 0';
      lines.push(`${nameOf('i', element.id)} ${n(element, 1)} ${n(element, 0)} ${drive}${ac}`);
    } else if (element instanceof Vcvs) {
      lines.push(`${nameOf('e', element.id)} ${n(element, 0)} ${n(element, 1)} ${n(element, 2)} ${n(element, 3)} ${fmt(element.gain)}`);
    } else if (element instanceof Vccs) {
      lines.push(`${nameOf('g', element.id)} ${n(element, 0)} ${n(element, 1)} ${n(element, 2)} ${n(element, 3)} ${fmt(element.transconductance)}`);
    } else if (element instanceof Cccs || element instanceof Ccvs) {
      const prefix = element instanceof Cccs ? 'f' : 'h';
      const gain = element instanceof Cccs ? element.gain : element.transresistance;
      const name = nameOf(prefix, element.id);
      const position = lines.length;
      lines.push('');
      deferred.push(() => {
        const sense = senseOf.get(element.controlComponentId);
        if (sense === undefined) {
          complete = false;
          diagnostics.add('SPICE_UNSUPPORTED', { params: { line: 0, detail: `"${element.id}": kontrol akımı "${element.controlComponentId}" bir gerilim kaynağı üzerinden ölçülemiyor; eleman atlandı.` } });
          lines[position] = `* ${name} atlandı`;
          return;
        }
        lines[position] = `${name} ${n(element, 0)} ${n(element, 1)} ${sense} ${fmt(gain)}`;
      });
    } else if (element instanceof Diode) {
      const p = element.parameters;
      const model = `d_${safeName(element.id)}`;
      const card: Record<string, number> = { is: p.is, n: p.n, cjo: p.cjo, vj: p.vj, m: p.m, fc: p.fc, tt: p.tt, eg: p.eg, xti: p.xti, tnom: p.tnomC };
      if (Number.isFinite(p.bv)) Object.assign(card, { bv: p.bv, ibv: p.ibv, nbv: p.nbv });
      models.push(modelCard(model, 'D', card));
      lines.push(`${nameOf('d', element.id)} ${n(element, 0)} ${n(element, 1)} ${model}`);
    } else if (element instanceof Bjt) {
      const p = element.parameters;
      const model = `q_${safeName(element.id)}`;
      models.push(
        modelCard(model, element.polarity === 1 ? 'NPN' : 'PNP', {
          is: p.is, bf: p.bf, br: p.br, nf: p.nf, nr: p.nr, vaf: p.vaf, var: p.var, ikf: p.ikf, ikr: p.ikr, ise: p.ise, ne: p.ne, isc: p.isc, nc: p.nc,
          cje: p.cje, vje: p.vje, mje: p.mje, cjc: p.cjc, vjc: p.vjc, mjc: p.mjc, fc: p.fc, tf: p.tf, tr: p.tr, eg: p.eg, xti: p.xti, tnom: p.tnomC,
        }),
      );
      lines.push(`${nameOf('q', element.id)} ${n(element, 0)} ${n(element, 1)} ${n(element, 2)} ${model}`);
    } else if (element instanceof Mosfet) {
      const p = element.parameters;
      const model = `m_${safeName(element.id)}`;
      // Modelde eşik büyüklük olarak tutulur; SPICE PMOS için negatif ister. Gövde kaynağa bağlıdır.
      models.push(modelCard(model, element.polarity === 1 ? 'NMOS' : 'PMOS', { level: 1, vto: element.polarity * p.vto, kp: p.kp, lambda: p.lambda }));
      lines.push(`${nameOf('m', element.id)} ${n(element, 0)} ${n(element, 1)} ${n(element, 2)} ${n(element, 2)} ${model} W=${fmt(p.wOverL * 1e-4)} L=1e-4`);
    } else {
      complete = false;
      diagnostics.add('SPICE_UNSUPPORTED', {
        params: { line: 0, detail: `"${element.id}" (${element.kind}) elemanının SPICE karşılığı yok; netliste yazılmadı.` },
        componentIds: element.componentId.startsWith('__') ? [] : [element.componentId],
        dedupeKey: `gen|${element.id}`,
      });
    }
  }
  for (const action of deferred) action();

  // SPICE çekirdekleri ASCII dışı karakterlerde hata verebilir: başlık ASCII'ye indirgenir.
  const title = (options.title ?? `NOTREDA Labs - ${compiled.projectId}`).replace(/[^\x20-\x7e]/g, '?');
  const output: string[] = [`* ${title}`];
  if (options.temperatureC !== undefined) output.push(`.options temp=${fmt(options.temperatureC)} tnom=${fmt(options.temperatureC)}`);
  output.push(...lines, ...models);
  const analysis = options.analysis;
  if (analysis !== undefined) {
    switch (analysis.type) {
      case 'dc':
        output.push('.op');
        break;
      case 'dc-sweep': {
        const source = Array.from(elementNames.entries()).find(([id]) => id === analysis.sourceComponentId)?.[1];
        const step = analysis.points > 1 ? (analysis.stop - analysis.start) / (analysis.points - 1) : 1;
        if (source === undefined) diagnostics.add('SPICE_UNSUPPORTED', { params: { line: 0, detail: `.dc: "${analysis.sourceComponentId}" kaynağı netlistte bulunamadı.` } });
        else output.push(`.dc ${source} ${fmt(analysis.start)} ${fmt(analysis.stop)} ${fmt(step)}`);
        break;
      }
      case 'ac':
        output.push(`.ac ${analysis.sweep === 'decade' ? 'dec' : analysis.sweep === 'octave' ? 'oct' : 'lin'} ${Math.max(1, Math.round(analysis.points))} ${fmt(analysis.startFrequency)} ${fmt(analysis.stopFrequency)}`);
        break;
      case 'transient':
      case 'mixed': {
        const step = analysis.timeStep ?? analysis.maxStep ?? analysis.stopTime / 1000;
        const maxStep = analysis.maxStep ?? Math.min(step, analysis.stopTime / 100);
        output.push(`.tran ${fmt(step)} ${fmt(analysis.stopTime)} ${fmt(analysis.recordStart ?? 0)} ${fmt(maxStep)}${analysis.startMode === 'initial-conditions' ? ' uic' : ''}`);
        break;
      }
      default:
        diagnostics.add('SPICE_UNSUPPORTED', { params: { line: 0, detail: `"${analysis.type}" analizinin SPICE karşılığı yok.` } });
    }
  }
  output.push('.end', '');
  return { netlist: output.join('\n'), complete, nodeNames, elementNames, diagnostics: diagnostics.list() };
}
