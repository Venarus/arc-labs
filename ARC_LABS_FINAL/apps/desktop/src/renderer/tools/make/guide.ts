/**
 * Assembly guide: the order in which a circuit is built with real parts - flat parts first, then the tall
 * ones, then the wires, the battery last - and drawings of the breadboard seen from above, one per step.
 */
import { electricalPinOf, readSimulationExtension } from '@notreda/components';
import type { ComponentDefinition, ComponentInstance, LocalizedText, Project, Wire } from '@notreda/shared';
import { formatEngineering } from '@notreda/simulation';
import { footprintOf, rotate } from '../../../../../../education/src/builder/geometry';
import { sayIn, type TextTable } from '../say';

type Resolve = (definitionId: string) => ComponentDefinition | undefined;
type Language = 'tr' | 'en';

export interface GuideStep {
  kind: 'board' | 'part' | 'wire' | 'power' | 'program' | 'check';
  title: string;
  /** Sentences, the first one says where it goes. */
  lines: string[];
  componentIds: string[];
  wireIds: string[];
}

export interface Guide {
  name: string;
  description: string;
  materials: { count: number; name: string; value: string; references: string[] }[];
  steps: GuideStep[];
}

const TEXT = {
  boardTitle: ['{part}: önünüze koyun', '{part}: put it in front of you'],
  boardText: ['Harfler ve sayılar okunacak yönde dursun. Çizimlerde de öyle duruyor.', 'Turn it so that the letters and numbers can be read, as in the drawings.'],
  partTitle: ['{reference}: {name}', '{reference}: {name}'],
  holes: ['Bacakları şu deliklere takın: {list}.', 'Put its legs into these holes: {list}.'],
  beside: ['Breadboard’ın yanına koyun; kablolarla bağlanacak.', 'Put it beside the breadboard; wires will connect it.'],
  bands: ['Renkleri: {bands}. Yönü fark etmez.', 'Its colours: {bands}. Either way round will do.'],
  led: ['Uzun bacak artıdır (anot): {hole}. Ters takılırsa yanmaz.', 'The longer leg is plus (anode): {hole}. It stays dark the wrong way round.'],
  diode: ['Çizgili uç katottur: {hole}.', 'The end with the band is the cathode: {hole}.'],
  polar: ['Üzerindeki şerit eksiyi gösterir; artı bacak: {hole}. Ters takılırsa zarar görür.', 'The stripe marks minus; the plus leg: {hole}. It is damaged the wrong way round.'],
  notch: ['Çentik sola baksın; 1 numaralı bacak: {hole}.', 'The notch points left; leg 1: {hole}.'],
  flat: ['Yazılı düz yüzüne ve bacak adlarına bakarak takın: {list}.', 'Look at the flat side with the print and at the names of its legs: {list}.'],
  wireTitle: ['{colour} kablo', '{colour} wire'],
  wires: ['Kablolar', 'Wires'],
  wireText: ['{from} ile {to} arasına.', 'From {from} to {to}.'],
  powerTitle: ['{reference} kablolarını en son takın', 'Connect {reference} last'],
  powerText: ['Önce bütün bağlantıları bir kez daha karşılaştırın; artı ile eksi birbirine değmesin.', 'Compare every connection once more first; plus and minus must not touch.'],
  programTitle: ['Programı {reference} kartına yükleyin', 'Load the program onto {reference}'],
  programText: ['Arc Labs’te Simülasyon › Kod › “Kaydet” ile .ino dosyasını alın, Arduino IDE’de açıp “Yükle”ye basın.', 'Save the .ino file in Arc Labs with Simulation › Code › “Save”, open it in the Arduino IDE and press “Upload”.'],
  checkTitle: ['Çalıştırın', 'Switch it on'],
  checkText: ['Bir parça ısınıyor ya da kokuyorsa hemen pili çıkarın ve kabloları denetleyin.', 'If a part gets hot or smells, take the battery out at once and check the wires.'],
  rail: ['{side} {sign} rayı {number}', '{side} {sign} rail {number}'],
  upper: ['üst', 'upper'],
  lower: ['alt', 'lower'],
  hole: ['{hole}', '{hole}'],
  pinOf: ['{reference} {pin}', '{reference} {pin}'],
  legTo: ['{pin} → {hole}', '{pin} → {hole}'],
  tolerance: ['altın', 'gold'],
} as const satisfies TextTable;

const DIGITS: Readonly<Record<Language, readonly string[]>> = {
  tr: ['siyah', 'kahverengi', 'kırmızı', 'turuncu', 'sarı', 'yeşil', 'mavi', 'mor', 'gri', 'beyaz'],
  en: ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white'],
};

/** Colours of the four bands of a resistor, the tolerance last. */
export function resistorBands(ohms: number, tolerance: number, language: Language): string[] {
  if (!(ohms > 0)) return [];
  let exponent = Math.floor(Math.log10(ohms)) - 1;
  let digits = Math.round(ohms / 10 ** exponent);
  if (digits === 100) {
    digits = 10;
    exponent += 1;
  }
  const names = DIGITS[language];
  const multiplier = exponent >= 0 ? names[exponent] : exponent === -1 ? (language === 'en' ? 'gold' : 'altın') : language === 'en' ? 'silver' : 'gümüş';
  const last = tolerance <= 1 ? names[1] : tolerance <= 2 ? names[2] : tolerance <= 5 ? (language === 'en' ? 'gold' : 'altın') : language === 'en' ? 'silver' : 'gümüş';
  return [names[Math.floor(digits / 10)], names[digits % 10], multiplier, last].filter((name): name is string => name !== undefined);
}

const COLOURS: readonly (readonly [string, string, readonly [number, number, number]])[] = [
  ['siyah', 'black', [38, 39, 42]],
  ['kırmızı', 'red', [208, 49, 45]],
  ['mavi', 'blue', [43, 111, 214]],
  ['yeşil', 'green', [46, 158, 79]],
  ['sarı', 'yellow', [240, 194, 46]],
  ['turuncu', 'orange', [232, 121, 30]],
  ['beyaz', 'white', [233, 233, 230]],
  ['mor', 'purple', [139, 69, 196]],
  ['gri', 'grey', [140, 144, 150]],
  ['kahverengi', 'brown', [122, 74, 42]],
];

/** The everyday name of a wire colour. */
export function colourName(hex: string | undefined, language: Language): string {
  const value = Number.parseInt((hex ?? '#2b6fd6').slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  const nearest = COLOURS.reduce((best, entry) => {
    const distance = Math.hypot(entry[2][0] - r, entry[2][1] - g, entry[2][2] - b);
    return distance < best.distance ? { entry, distance } : best;
  }, { entry: COLOURS[0] as (typeof COLOURS)[number], distance: Number.POSITIVE_INFINITY });
  return nearest.entry[language === 'en' ? 1 : 0];
}

const isBoard = (definition: ComponentDefinition | undefined): boolean => definition?.category === 'breadboards';
const capital = (text: string, language: Language): string => text.charAt(0).toLocaleUpperCase(language) + text.slice(1);

export function valueOf(component: ComponentInstance, definition: ComponentDefinition | undefined, language: Language): string {
  const read = (id: string): number | null => {
    const value = component.parameters[id] ?? definition?.parameters.find((parameter) => parameter.id === id)?.default;
    return typeof value === 'number' ? value : null;
  };
  for (const [id, unit] of [['resistance', 'Ω'], ['capacitance', 'F'], ['inductance', 'H'], ['voltage', 'V']] as const) {
    const value = read(id);
    if (value !== null) return formatEngineering(value, unit, { locale: language, digits: 3 });
  }
  return '';
}

/** "e5" or "lower + rail 7". */
function holeName(pinId: string, language: Language): string {
  const say = sayIn(TEXT, language);
  const rail = /^([tb])([pn])(\d+)$/.exec(pinId);
  if (!rail) return pinId;
  return say('rail', { side: say(rail[1] === 't' ? 'upper' : 'lower'), sign: rail[2] === 'p' ? '+' : '−', number: rail[3] ?? '' });
}

export function buildGuide(project: Project, resolve: Resolve, language: Language): Guide {
  const say = sayIn(TEXT, language);
  const word = (text: LocalizedText | undefined): string => text?.[language] ?? text?.tr ?? '';
  const definitions = new Map(project.components.map((component) => [component.id, resolve(component.definitionId)]));
  const components = new Map(project.components.map((component) => [component.id, component]));
  const boards = project.components.filter((component) => isBoard(definitions.get(component.id)));
  const seats = new Map<string, Map<string, string>>();
  const placeOf = (wire: Wire, own: 'from' | 'to'): string => {
    const pin = wire[own];
    const component = components.get(pin.componentId);
    const definition = definitions.get(pin.componentId);
    if (isBoard(definition)) return `${boards.length > 1 ? `${component?.reference} ` : ''}${holeName(pin.pinId, language)}`;
    const name = definition?.pins.find((entry) => entry.id === pin.pinId)?.name ?? definition?.pins.find((entry) => entry.id === (definition ? electricalPinOf(definition, pin.pinId) : pin.pinId))?.name ?? pin.pinId;
    return say('pinOf', { reference: component?.reference ?? '?', pin: name });
  };
  for (const wire of project.wires) {
    if (wire.kind !== 'contact') continue;
    const [part, hole] = isBoard(definitions.get(wire.to.componentId)) ? ([wire.from, wire.to] as const) : ([wire.to, wire.from] as const);
    if (!isBoard(definitions.get(hole.componentId))) continue;
    const holes = seats.get(part.componentId) ?? new Map<string, string>();
    holes.set(part.pinId, `${boards.length > 1 ? `${components.get(hole.componentId)?.reference} ` : ''}${holeName(hole.pinId, language)}`);
    seats.set(part.componentId, holes);
  }

  const steps: GuideStep[] = boards.map((board) => ({ kind: 'board', title: say('boardTitle', { part: word(definitions.get(board.id)?.name) }), lines: [say('boardText')], componentIds: [board.id], wireIds: [] }));
  const feeds = (component: ComponentInstance): boolean => definitions.get(component.id)?.category === 'power-sources' || definitions.get(component.id)?.category === 'instruments';
  const height = (component: ComponentInstance): number => definitions.get(component.id)?.dimensions.height ?? 0;
  const parts = project.components.filter((component) => !isBoard(definitions.get(component.id))).sort((a, b) => Number(feeds(a)) - Number(feeds(b)) || Number(!seats.has(a.id)) - Number(!seats.has(b.id)) || height(a) - height(b) || a.reference.localeCompare(b.reference, language, { numeric: true }));
  for (const component of parts) {
    const definition = definitions.get(component.id);
    const model = definition ? readSimulationExtension(definition) : null;
    const modelId = model?.kind === 'model' ? model.modelId : '';
    const holes = seats.get(component.id);
    const at = (...pins: string[]): string => pins.map((pin) => holes?.get(pin)).find((hole) => hole !== undefined) ?? '';
    const pinName = (pinId: string): string => definition?.pins.find((pin) => pin.id === pinId)?.name ?? pinId;
    const value = valueOf(component, definition, language);
    const lines: string[] = [];
    const symmetric = modelId === 'resistor' || /ceramic|film|mlcc|button/.test(component.definitionId);
    if (!holes) lines.push(say('beside'));
    else if (symmetric) lines.push(say('holes', { list: [...holes.values()].join(', ') }));
    else lines.push(say('holes', { list: [...holes].map(([pin, hole]) => say('legTo', { pin: pinName(pin), hole })).join(', ') }));
    if (holes) {
      if (modelId === 'resistor') {
        const bands = resistorBands(Number(component.parameters.resistance ?? 0), Number(component.parameters.tolerance ?? 5), language);
        if (bands.length === 4) lines.push(say('bands', { bands: bands.join(', ') }));
      } else if (modelId === 'led' && at('anode')) lines.push(say('led', { hole: at('anode') }));
      else if (definition?.category === 'diodes' && at('cathode')) lines.push(say('diode', { hole: at('cathode') }));
      else if (/electrolytic|tantalum/.test(component.definitionId) && at('pos')) lines.push(say('polar', { hole: at('pos') }));
      else if (/-dip\d*$|-dip-/.test(component.definitionId) && at('p1', '1')) lines.push(say('notch', { hole: at('p1', '1') }));
      else if (definition?.category === 'transistors') lines[0] = say('flat', { list: [...holes].map(([pin, hole]) => say('legTo', { pin: pinName(pin), hole })).join(', ') });
    }
    steps.push({ kind: 'part', title: `${component.reference}: ${word(definition?.name)}${value && !word(definition?.name).includes(value) ? `, ${value}` : ''}`, lines, componentIds: [component.id], wireIds: [] });
  }

  // Wires in the order of where they begin; those of the battery or the supply come last of all.
  const wires = project.wires.filter((wire) => wire.kind !== 'contact');
  const fromPower = (wire: Wire): string | null => [wire.from, wire.to].map((pin) => components.get(pin.componentId)).find((component) => component && feeds(component))?.id ?? null;
  const describe = (wire: Wire): string => `${capital(say('wireTitle', { colour: colourName(wire.color, language) }), language)}: ${say('wireText', { from: placeOf(wire, 'from'), to: placeOf(wire, 'to') })}`;
  const plain = wires.filter((wire) => fromPower(wire) === null);
  for (let at = 0; at < plain.length; at += 3) {
    const group = plain.slice(at, at + 3);
    steps.push({ kind: 'wire', title: `${say('wires')} ${at + 1}${group.length > 1 ? `–${at + group.length}` : ''}`, lines: group.map(describe), componentIds: [], wireIds: group.map((wire) => wire.id) });
  }
  const simulation = project.extensions?.['@notreda/simulation'] as { sketches?: Record<string, unknown> } | undefined;
  for (const id of Object.keys(simulation?.sketches ?? {})) {
    const component = components.get(id);
    if (component) steps.push({ kind: 'program', title: say('programTitle', { reference: component.reference }), lines: [say('programText')], componentIds: [id], wireIds: [] });
  }
  for (const component of parts.filter(feeds)) {
    const own = wires.filter((wire) => fromPower(wire) === component.id);
    if (own.length > 0) steps.push({ kind: 'power', title: say('powerTitle', { reference: component.reference }), lines: [say('powerText'), ...own.map(describe)], componentIds: [component.id], wireIds: own.map((wire) => wire.id) });
  }
  steps.push({ kind: 'check', title: say('checkTitle'), lines: [say('checkText')], componentIds: [], wireIds: [] });

  const groups = new Map<string, Guide['materials'][number]>();
  for (const component of [...boards, ...parts]) {
    const definition = definitions.get(component.id);
    const value = valueOf(component, definition, language);
    const key = `${component.definitionId}|${value}`;
    const entry = groups.get(key) ?? { count: 0, name: word(definition?.name) || component.definitionId, value, references: [] };
    entry.count += 1;
    entry.references.push(component.reference);
    groups.set(key, entry);
  }
  return { name: project.name, description: project.metadata?.description ?? '', materials: [...groups.values()], steps };
}

/* ------------------------------------------------------------------ */
/* Drawings                                                            */
/* ------------------------------------------------------------------ */

const escape = (text: string): string => text.replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character] as string);
const n = (value: number): string => String(Math.round(value * 100) / 100);

interface Extent {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface Drawn extends Extent {
  id: string;
  back: boolean;
  svg(tone: 'new' | 'done'): string;
}

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The rectangle around some parts, with a margin for the wires that bow out. */
function frameAround(parts: readonly Extent[]): Frame {
  if (parts.length === 0) return { x: 0, y: 0, width: 80, height: 50 };
  const margin = 4;
  const x = Math.min(...parts.map((part) => part.minX)) - margin;
  const y = Math.min(...parts.map((part) => part.minY)) - margin;
  return { x, y, width: Math.max(...parts.map((part) => part.maxX)) + margin - x, height: Math.max(...parts.map((part) => part.maxY)) + margin - y };
}

/** The bench from above, in millimetres: X to the right, Z of the bench downwards. */
export class BenchDrawing {
  private readonly parts = new Map<string, Drawn>();
  private readonly wires = new Map<string, (tone: 'new' | 'done') => string>();
  readonly frame: Frame;

  constructor(project: Project, resolve: Resolve) {
    const pins = new Map<string, { x: number; y: number }>();
    for (const component of project.components) {
      const definition = resolve(component.definitionId);
      if (!definition) continue;
      const { position, rotation } = component.transform;
      const turn = (x: number, z: number): { x: number; y: number } => {
        const turned = rotate(x, z, rotation.y);
        return { x: position.x + turned.x, y: position.z + turned.z };
      };
      const footprint = footprintOf(definition);
      for (const pin of footprint.contacts) pins.set(`${component.id}|${pin.pinId}`, turn(pin.x, pin.z));
      const { bounds } = footprint;
      const corners = [turn(bounds.minX, bounds.minZ), turn(bounds.maxX, bounds.minZ), turn(bounds.maxX, bounds.maxZ), turn(bounds.minX, bounds.maxZ)];
      const outline = corners.map((corner) => `${n(corner.x)},${n(corner.y)}`).join(' ');
      const middle = { x: (corners[0]!.x + corners[2]!.x) / 2, y: (corners[0]!.y + corners[2]!.y) / 2 };
      const board = isBoard(definition);
      const legs = footprint.insertion.map((pin) => turn(pin.x, pin.z));
      this.parts.set(component.id, {
        id: component.id,
        back: board,
        minX: Math.min(...corners.map((corner) => corner.x)),
        maxX: Math.max(...corners.map((corner) => corner.x)),
        minY: Math.min(...corners.map((corner) => corner.y)),
        maxY: Math.max(...corners.map((corner) => corner.y)),
        svg: (tone) => {
          if (board) {
            const holes = footprint.contacts.map((pin) => turn(pin.x, pin.z)).map((hole) => `<circle cx="${n(hole.x)}" cy="${n(hole.y)}" r="0.55"/>`).join('');
            return `<g><polygon points="${outline}" fill="#f6f5f1" stroke="#b9b6ad" stroke-width="0.4"/><g fill="#8c8a83">${holes}</g></g>`;
          }
          const strong = tone === 'new';
          const text = Math.min(4.2, Math.max(2, Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 0.6));
          return `<g><polygon points="${outline}" fill="${strong ? '#f3c78d' : '#d9d9dc'}" fill-opacity="0.88" stroke="${strong ? '#9a5a14' : '#8d8d93'}" stroke-width="0.45"/>${legs.map((leg) => `<circle cx="${n(leg.x)}" cy="${n(leg.y)}" r="0.8" fill="${strong ? '#9a5a14' : '#6d6d73'}"/>`).join('')}<text x="${n(middle.x)}" y="${n(middle.y + text * 0.35)}" font-size="${n(text)}" text-anchor="middle" fill="#26262a" font-weight="600">${escape(component.reference)}</text></g>`;
        },
      });
    }
    for (const wire of project.wires) {
      if (wire.kind === 'contact') continue;
      const from = pins.get(`${wire.from.componentId}|${wire.from.pinId}`);
      const to = pins.get(`${wire.to.componentId}|${wire.to.pinId}`);
      if (!from || !to) continue;
      const distance = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      // Wires bow to the side, so that two between the same rows can be told apart.
      const bow = Math.min(14, distance * 0.18);
      const middle = { x: (from.x + to.x) / 2 - ((to.y - from.y) / distance) * bow, y: (from.y + to.y) / 2 + ((to.x - from.x) / distance) * bow };
      this.wires.set(wire.id, (tone) => {
        const line = `M${n(from.x)} ${n(from.y)}Q${n(middle.x)} ${n(middle.y)} ${n(to.x)} ${n(to.y)}`;
        const colour = /^#[0-9a-f]{6}$/i.test(wire.color ?? '') ? (wire.color as string) : '#2b6fd6';
        return `<g fill="none" stroke-linecap="round" opacity="${tone === 'new' ? 1 : 0.35}"><path d="${line}" stroke="#ffffff" stroke-width="${tone === 'new' ? 2.6 : 1.6}"/><path d="${line}" stroke="${colour}" stroke-width="${tone === 'new' ? 1.6 : 0.9}"/><circle cx="${n(from.x)}" cy="${n(from.y)}" r="1" fill="${colour}"/><circle cx="${n(to.x)}" cy="${n(to.y)}" r="1" fill="${colour}"/></g>`;
      });
    }
    this.frame = frameAround([...this.parts.values()]);
  }

  /** The part of the bench that is in use after a step: early steps show the breadboard large. */
  frameAfter(steps: readonly GuideStep[]): Frame {
    return frameAround(steps.flatMap((step) => step.componentIds.map((id) => this.parts.get(id))).filter((part) => part !== undefined));
  }

  /** What stands on the bench after a step; what the step adds is highlighted. */
  draw(done: readonly GuideStep[], current: GuideStep | null): string {
    const fresh = new Set([...(current?.componentIds ?? []), ...(current?.wireIds ?? [])]);
    const ids = new Set([...done.flatMap((step) => [...step.componentIds, ...step.wireIds]), ...fresh]);
    const parts = [...this.parts.values()].filter((part) => ids.has(part.id)).sort((a, b) => Number(b.back) - Number(a.back));
    const wires = [...this.wires].filter(([id]) => ids.has(id));
    return [
      ...parts.map((part) => part.svg(fresh.has(part.id) ? 'new' : 'done')),
      ...wires.filter(([id]) => !fresh.has(id)).map(([, draw]) => draw('done')),
      ...wires.filter(([id]) => fresh.has(id)).map(([, draw]) => draw('new')),
    ].join('');
  }
}

/** A drawing of one step as a picture of its own, for the screen. */
export function stepPicture(drawing: BenchDrawing, steps: readonly GuideStep[], index: number): string {
  const { x, y, width, height } = drawing.frameAfter(steps.slice(0, index + 1));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x)} ${n(y)} ${n(width)} ${n(height)}" font-family="Inter Variable, Segoe UI, sans-serif">${drawing.draw(steps.slice(0, index), steps[index] ?? null)}</svg>`;
}

const PAGE = { width: 210, height: 297, margin: 14 };

/** Breaks a sentence into lines of about a width; the measure is that of the font of the interface. */
export function wrap(text: string, size: number, width: number): string[] {
  const limit = Math.max(8, Math.floor(width / (size * 0.52)));
  const lines: string[] = [];
  let line = '';
  for (const part of text.split(/\s+/)) {
    if (line && line.length + 1 + part.length > limit) {
      lines.push(line);
      line = part;
    } else line = line ? `${line} ${part}` : part;
  }
  if (line) lines.push(line);
  return lines;
}

/** The guide on A4 paper: materials first, then three steps on every page. */
export function guidePages(project: Project, guide: Guide, resolve: Resolve, language: Language): { svg: string; width: number; height: number }[] {
  const drawing = new BenchDrawing(project, resolve);
  const { margin } = PAGE;
  const inner = PAGE.width - 2 * margin;
  const text = (x: number, y: number, size: number, content: string, extra = ''): string => `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" ${extra}>${escape(content)}</text>`;
  const picture = (x: number, y: number, width: number, height: number, content: string, frame: Frame): string => {
    const scale = Math.min(width / frame.width, height / frame.height);
    const [dx, dy] = [x + (width - frame.width * scale) / 2 - frame.x * scale, y + (height - frame.height * scale) / 2 - frame.y * scale];
    return `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" fill="#ffffff" stroke="#d5d3cc" stroke-width="0.25" rx="1.5"/><g transform="translate(${n(dx)} ${n(dy)}) scale(${Math.round(scale * 10000) / 10000})">${content}</g>`;
  };
  const page = (content: string, number: number, total: number): { svg: string; width: number; height: number } => ({
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE.width} ${PAGE.height}" font-family="Inter Variable, Segoe UI, sans-serif" fill="#1d1d20"><rect width="${PAGE.width}" height="${PAGE.height}" fill="#ffffff"/>${content}${text(margin, PAGE.height - 8, 2.7, `Arc Labs · ${guide.name}`, 'fill="#7b7b80"')}${text(PAGE.width - margin, PAGE.height - 8, 2.7, `${number} / ${total}`, 'fill="#7b7b80" text-anchor="end"')}</svg>`,
    width: PAGE.width,
    height: PAGE.height,
  });

  const perPage = 3;
  const sheets: string[] = [];
  let listed = 0;
  do {
    const sheet = sheets.length;
    let y = margin + 9;
    let content = '';
    if (sheet === 0) {
      for (const line of wrap(guide.name, 8, inner)) {
        content += text(margin, y, 8, line, 'font-weight="700"');
        y += 9;
      }
      for (const line of wrap(guide.description, 3.6, inner).slice(0, 4)) {
        content += text(margin, y, 3.6, line, 'fill="#4c4c52"');
        y += 5;
      }
      const height = Math.min(110, (inner * drawing.frame.height) / drawing.frame.width);
      content += picture(margin, y + 1, inner, height, drawing.draw(guide.steps, null), drawing.frame);
      y += height + 12;
    }
    content += text(margin, y, 5, language === 'en' ? 'What you need' : 'Gerekenler', 'font-weight="700"');
    y += 7;
    const fitting = guide.materials.slice(listed, listed + Math.max(1, Math.floor((PAGE.height - 18 - y) / 6)));
    listed += fitting.length;
    for (const material of fitting) {
      content += text(margin, y, 3.6, `${material.count} ×`, 'font-weight="600"');
      content += text(margin + 11, y, 3.6, wrap([material.name, material.value].filter(Boolean).join(', '), 3.6, inner - 55)[0] ?? '');
      content += text(PAGE.width - margin, y, 3.3, material.references.join(', ').slice(0, 30), 'fill="#7b7b80" text-anchor="end"');
      content += `<line x1="${margin}" x2="${PAGE.width - margin}" y1="${n(y + 1.8)}" y2="${n(y + 1.8)}" stroke="#e4e2dc" stroke-width="0.2"/>`;
      y += 6;
    }
    sheets.push(content);
  } while (listed < guide.materials.length);
  const slot = (PAGE.height - 2 * margin - 10) / perPage;
  for (let first = 0; first < guide.steps.length; first += perPage) {
    let content = '';
    guide.steps.slice(first, first + perPage).forEach((step, offset) => {
      const index = first + offset;
      const top = margin + offset * slot;
      const width = 98;
      content += picture(margin, top + 2, width, slot - 8, drawing.draw(guide.steps.slice(0, index), step), drawing.frameAfter(guide.steps.slice(0, index + 1)));
      const x = margin + width + 7;
      let y = top + 9;
      content += `<circle cx="${n(x + 4)}" cy="${n(y - 1.6)}" r="4.4" fill="#9a5a14"/>${text(x + 4, y, 4.4, String(index + 1), 'text-anchor="middle" fill="#ffffff" font-weight="700"')}`;
      for (const line of wrap(step.title, 4.4, inner - width - 18)) {
        content += text(x + 11, y, 4.4, line, 'font-weight="700"');
        y += 5.6;
      }
      y += 2.5;
      for (const sentence of step.lines) {
        for (const line of wrap(sentence, 3.6, inner - width - 7)) {
          content += text(x, y, 3.6, line);
          y += 4.8;
        }
        y += 1.8;
      }
    });
    sheets.push(content);
  }
  return sheets.map((content, index) => page(content, index + 1, sheets.length));
}
