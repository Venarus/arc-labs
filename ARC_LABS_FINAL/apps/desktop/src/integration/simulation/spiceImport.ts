/**
 * Opens a SPICE netlist (.cir, .net, .sp) as a circuit on the bench. Every element becomes the part of the
 * library that comes closest; what has no counterpart is named, never left out silently.
 */
import { validateProjectDocument } from '@notreda/core/src/core/validation/projectValidator';
import type { LoadedProject } from '@notreda/core/src/core/project/serialization';
import type { ComponentDefinition, ParameterValue } from '@notreda/shared';
import { parseSpiceNetlist, type SpiceElement, type SpiceModelCard, type SpiceNetlist } from '@notreda/simulation';
import { assembleCircuit, type CircuitPlan, type PartPlan } from '../build/assemble';

interface Mapped {
  definitionId: string;
  prefix: string;
  parameters?: Record<string, ParameterValue>;
  /** Pin of the part for every node of the element, in the order of the netlist. */
  pins: readonly (string | null)[];
  note?: string;
}

const MULTIPLIERS: readonly (readonly [RegExp, number])[] = [
  [/^meg/i, 1e6],
  [/^t/i, 1e12],
  [/^g/i, 1e9],
  [/^k/i, 1e3],
  [/^m/i, 1e-3],
  [/^u|^µ/i, 1e-6],
  [/^n/i, 1e-9],
  [/^p/i, 1e-12],
  [/^f/i, 1e-15],
];

/** "4.7k", "100nF", "10MEG". */
export function spiceValue(text: string | undefined): number | null {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-zµ]*)$/i.exec(text ?? '');
  if (!match) return null;
  const factor = MULTIPLIERS.find(([pattern]) => pattern.test(match[2] ?? ''))?.[1] ?? 1;
  return Number(match[1]) * factor;
}

/** The function generator turns a dial from 0.1 to 1 … 10 over ranges of ten. */
function generatorSetting(frequency: number, ranges: readonly string[]): { dial: number; range: string } {
  const numbers = ranges.map(Number).filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  const range = [...numbers].reverse().find((value) => value <= frequency) ?? numbers[0] ?? 1;
  return { dial: Number((frequency / range).toPrecision(6)), range: String(range) };
}

function source(element: SpiceElement, resolve: (id: string) => ComponentDefinition | undefined): Mapped {
  const wave = element.source;
  const steady = element.dc ?? spiceValue(element.tokens.slice(2).find((token) => spiceValue(token) !== null)) ?? 0;
  const ranges = resolve('instrument-function-generator')?.parameters.find((parameter) => parameter.id === 'range')?.options?.map((option) => String(typeof option === 'object' && option !== null ? (option as { value: unknown }).value : option)) ?? ['1', '10', '100', '1000', '10000', '100000', '1000000'];
  const generator = (waveform: string, frequency: number, amplitude: number, offset: number): Mapped => ({
    definitionId: 'instrument-function-generator',
    prefix: 'FG',
    parameters: { waveform, ...generatorSetting(frequency, ranges), amplitude, offset, outputEnabled: true },
    pins: ['out', 'gnd'],
  });
  if (wave?.type === 'sin') return generator('sine', wave.args[2] || 1000, Math.abs(wave.args[1] ?? 1), wave.args[0] ?? 0);
  if (wave?.type === 'pulse') {
    const [low = 0, high = 5, , , , , period = 1e-3] = wave.args;
    return generator('square', 1 / (period || 1e-3), Math.abs(high - low) / 2, (high + low) / 2);
  }
  if (element.ac && steady === 0) return generator('sine', 1000, element.ac.magnitude || 1, 0);
  const supply: Mapped = { definitionId: 'power-supply-lab', prefix: 'PS', parameters: { voltage: Math.abs(steady), currentLimit: 1, outputEnabled: true }, pins: steady < 0 ? ['neg', 'pos'] : ['pos', 'neg'] };
  return wave ? { ...supply, note: 'PWL' } : supply;
}

function transistor(element: SpiceElement, card: SpiceModelCard | undefined): Mapped {
  const pnp = card?.type === 'pnp' || /pnp|2n3906|2n2907|bc557|bc327/i.test(element.tokens[3] ?? element.tokens[4] ?? '');
  const beta = card?.params.bf;
  return { definitionId: pnp ? 'transistor-pnp-2n3906' : 'transistor-npn-2n3904', prefix: 'Q', ...(beta ? { parameters: { beta } } : {}), pins: ['c', 'b', 'e'] };
}

function mosfet(element: SpiceElement, card: SpiceModelCard | undefined): Mapped {
  const channelP = card?.type === 'pmos' || /pmos|irf9540/i.test(element.tokens[4] ?? '');
  const threshold = card?.params.vto;
  return { definitionId: channelP ? 'mosfet-p-irf9540n' : 'mosfet-n-irlz44n', prefix: 'Q', ...(threshold ? { parameters: { thresholdVoltage: threshold } } : {}), pins: ['d', 'g', 's', null] };
}

function diode(element: SpiceElement, card: SpiceModelCard | undefined): Mapped {
  const model = (element.tokens[2] ?? '').toLowerCase();
  const breakdown = card?.params.bv;
  if (/led/.test(model)) return { definitionId: 'led-5mm', prefix: 'D', pins: ['anode', 'cathode'] };
  if (breakdown && breakdown < 40) return { definitionId: 'diode-zener-1n4733a', prefix: 'D', parameters: { zenerVoltage: breakdown }, pins: ['anode', 'cathode'] };
  if (/5819|5817|schottky|bat/.test(model)) return { definitionId: 'diode-schottky-1n5819', prefix: 'D', pins: ['anode', 'cathode'] };
  if (/400\d|540\d/.test(model)) return { definitionId: 'diode-rectifier-1n4007', prefix: 'D', pins: ['anode', 'cathode'] };
  return { definitionId: 'diode-signal-1n4148', prefix: 'D', pins: ['anode', 'cathode'] };
}

function map(element: SpiceElement, netlist: SpiceNetlist, resolve: (id: string) => ComponentDefinition | undefined): Mapped | null {
  const cardAt = (index: number): SpiceModelCard | undefined => netlist.models.get((element.tokens[index] ?? '').toLowerCase());
  const value = spiceValue(element.tokens[2]);
  switch (element.kind) {
    case 'r':
      return { definitionId: 'resistor-axial', prefix: 'R', parameters: { resistance: value ?? spiceValue(element.params.r) ?? 1000 }, pins: ['1', '2'] };
    case 'c': {
      const capacitance = value ?? spiceValue(element.params.c) ?? 1e-7;
      return capacitance >= 1e-6
        ? { definitionId: 'capacitor-electrolytic-radial', prefix: 'C', parameters: { capacitance }, pins: ['pos', 'neg'] }
        : { definitionId: 'capacitor-ceramic-disc', prefix: 'C', parameters: { capacitance }, pins: ['1', '2'] };
    }
    case 'l':
      return { definitionId: 'inductor-axial', prefix: 'L', parameters: { inductance: value ?? spiceValue(element.params.l) ?? 1e-3 }, pins: ['1', '2'] };
    case 'v':
      return source(element, resolve);
    case 'd':
      return diode(element, cardAt(2));
    case 'q':
      return transistor(element, cardAt(3) ?? cardAt(4));
    case 'm':
      return mosfet(element, cardAt(4));
    default:
      return null;
  }
}

/** Subcircuits are opened up: their elements get the names of the call in front, their inner nodes too. */
function flatten(netlist: SpiceNetlist, elements: readonly SpiceElement[], prefix: string, nodes: ReadonlyMap<string, string>, depth: number, missing: string[]): SpiceElement[] {
  const nodeCount: Readonly<Record<string, number>> = { r: 2, c: 2, l: 2, v: 2, i: 2, d: 2, q: 3, m: 4 };
  const rename = (node: string): string => nodes.get(node) ?? (node === '0' || node === 'gnd' ? '0' : `${prefix}${node}`);
  return elements.flatMap((element): SpiceElement[] => {
    if (element.kind !== 'x') {
      const count = nodeCount[element.kind] ?? 2;
      return [{ ...element, name: `${element.name}${prefix && `_${prefix.replace(/\W+$/, '')}`}`, tokens: element.tokens.map((token, index) => (index < count ? rename(token.toLowerCase()) : token)) }];
    }
    const name = [...element.tokens].reverse().find((token) => netlist.subcircuits.has(token.toLowerCase()));
    const inner = name ? netlist.subcircuits.get(name.toLowerCase()) : undefined;
    if (!inner || depth > 6) {
      missing.push(element.name.toUpperCase());
      return [];
    }
    const ports = new Map(inner.ports.map((port, index) => [port.toLowerCase(), rename((element.tokens[index] ?? '0').toLowerCase())]));
    return flatten(netlist, inner.elements, `${prefix}${element.name}.`, ports, depth + 1, missing);
  });
}

export interface SpiceImport extends LoadedProject {
  notes: string[];
}

export function openSpiceNetlist(text: string, context: { appVersion: string; resolve(id: string): ComponentDefinition | undefined; locale: 'tr' | 'en' }): SpiceImport {
  const say = (turkish: string, english: string): string => (context.locale === 'en' ? english : turkish);
  const netlist = parseSpiceNetlist(text);
  if (!netlist.ok) throw new Error(netlist.diagnostics.map((diagnostic) => diagnostic.message).slice(0, 3).join(' ') || say('SPICE dosyası okunamadı.', 'The SPICE file cannot be read.'));
  const missing: string[] = [];
  const notes: string[] = [];
  const elements = flatten(netlist, netlist.elements, '', new Map([['0', '0'], ['gnd', '0']]), 0, missing);
  const parts: PartPlan[] = [];
  const nets = new Map<string, string[]>();
  const counters = new Map<string, number>();
  const references = new Map<string, string>();
  const taken = new Set<string>();
  for (const element of elements) {
    const mapped = map(element, netlist, context.resolve);
    if (!mapped || !context.resolve(mapped.definitionId)) {
      missing.push(element.name.toUpperCase());
      continue;
    }
    // The name of the netlist stays when it is a designator of this kind of part ("r3" is R3).
    const own = new RegExp(`^${mapped.prefix}\\d+$`, 'i').test(element.name) ? element.name.toUpperCase() : null;
    let reference = own && !taken.has(own) ? own : '';
    while (reference === '' || taken.has(reference)) {
      const next = (counters.get(mapped.prefix) ?? 0) + 1;
      counters.set(mapped.prefix, next);
      reference = `${mapped.prefix}${next}`;
      if (elements.some((other) => other.name.toUpperCase() === reference && other !== element)) reference = '';
    }
    taken.add(reference);
    references.set(element.name.toLowerCase(), reference);
    parts.push({ reference, definitionId: mapped.definitionId, ...(mapped.parameters ? { parameters: mapped.parameters } : {}) });
    mapped.pins.forEach((pin, index) => {
      const node = element.tokens[index];
      if (pin === null || node === undefined) return;
      const key = node.toLowerCase() === 'gnd' ? '0' : node.toLowerCase();
      nets.set(key, [...(nets.get(key) ?? []), `${reference}.${pin}`]);
    });
  }
  if (parts.length === 0) throw new Error(say('Dosyada tezgâha konabilecek bir parça yok.', 'The file holds no part that can be placed on the bench.'));
  if (missing.length > 0) notes.push(say(`Karşılığı olmayan elemanlar atlandı: ${missing.join(', ')}`, `Elements without a counterpart were left out: ${missing.join(', ')}`));
  const named = Object.fromEntries([...nets].map(([node, pins]) => [node === '0' ? 'GND' : node.toUpperCase().replace(/[^A-Z0-9_]/g, '_'), pins]));
  const feeding = parts.find((part) => part.definitionId === 'power-supply-lab');
  const plus = Object.entries(named).find(([name, pins]) => name !== 'GND' && feeding && pins.includes(`${feeding.reference}.pos`))?.[0];
  const transient = netlist.analyses.find((analysis) => analysis.type === 'tran');
  const sweep = netlist.analyses.find((analysis) => analysis.type === 'ac');
  const plan: CircuitPlan = {
    name: (netlist.title || say('SPICE devresi', 'SPICE circuit')).replace(/^[*\s]+/, '').slice(0, 120) || say('SPICE devresi', 'SPICE circuit'),
    parts,
    nets: named,
    rails: { ...(named.GND ? { minus: 'GND' } : {}), ...(plus ? { plus } : {}) },
    analysis: transient ? 'transient' : sweep ? 'ac-sweep' : netlist.analyses.some((analysis) => analysis.type === 'op') ? 'dc-operating-point' : 'interactive',
    configure: (settings, idOf) => {
      if (transient) Object.assign(settings.analysis.transient, { stopTime: transient.stop, timeStep: Math.min(transient.step, transient.stop / 100), start: transient.uic ? 'zero-state' : 'operating-point' });
      if (sweep) {
        const input = elements.find((element) => element.kind === 'v' && element.ac);
        Object.assign(settings.analysis.ac, { startFrequency: sweep.start, stopFrequency: sweep.stop, inputComponentId: input ? idOf(references.get(input.name.toLowerCase()) ?? '') : null });
      }
    },
  };
  const { project, dropped } = assembleCircuit(plan, { appVersion: context.appVersion, resolve: context.resolve });
  if (dropped.length > 0) notes.push(say(`Bağlanamayan uçlar: ${dropped.join(', ')}`, `Pins that could not be connected: ${dropped.join(', ')}`));
  const report = validateProjectDocument(project, context.resolve);
  return { project, report, notes };
}
