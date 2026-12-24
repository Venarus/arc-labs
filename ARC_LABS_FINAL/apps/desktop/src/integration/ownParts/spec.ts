/**
 * A part the user describes in a form: what it looks like, its pins, the values that can be set while it runs and a
 * few rules in plain words. From this the definition, the 3D model, the land pattern and the simulation follow.
 */
export const OWN_PART_KEY = '@notreda/own-part';
export const MAX_PINS = 16;
export const MAX_SETTINGS = 4;
export const MAX_RULES = 24;

export const HOUSINGS = ['module', 'dip', 'leads'] as const;
export type Housing = (typeof HOUSINGS)[number];
export const ROLES = ['supply', 'ground', 'input', 'output', 'passive'] as const;
export type Role = (typeof ROLES)[number];
export const RULE_KINDS = ['resistor', 'light', 'contact', 'contact-volts', 'analog', 'digital', 'logic', 'draw', 'source', 'diode', 'capacitor'] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

export interface OwnPin {
  name: string;
  role: Role;
}

export interface OwnSetting {
  name: string;
  kind: 'number' | 'switch';
  unit: string;
  min: number;
  max: number;
  value: number;
}

/** One rule; which fields count follows from its kind. Pins and settings are counted from 0. */
export interface OwnRule {
  kind: RuleKind;
  /** First and second end, or the output in `a`. */
  a: number;
  b: number;
  /** Ω, V, mA or nF, as its kind says. */
  value: number;
  /** Inner resistance of a source or a contact (Ω). */
  ohms: number;
  setting: number;
  /** Pin that closes a contact. */
  control: number;
  /** Threshold of a digital output, or volts at which a contact closes. */
  level: number;
  above: boolean;
  inverted: boolean;
  low: number;
  high: number;
  /** "A & !B" with the names of pins. */
  formula: string;
}

export interface OwnPart {
  id: string;
  revision: number;
  name: string;
  description: string;
  housing: Housing;
  color: string;
  pins: OwnPin[];
  settings: OwnSetting[];
  rules: OwnRule[];
}

export type FieldProblem = 'name' | 'pins' | 'pin-name' | 'pin-twice' | 'leads' | 'dip' | 'setting-name' | 'setting-range' | 'same-pin' | 'no-pin' | 'no-setting' | 'needs-number' | 'needs-ground' | 'needs-supply' | 'value' | 'formula' | 'no-rules';
export interface Problem {
  code: FieldProblem;
  /** Which entry of the list it is about; -1 for the part itself. */
  at: number;
  detail?: string;
}

export const newRule = (kind: RuleKind, change: Partial<OwnRule> = {}): OwnRule => ({
  kind,
  a: 0,
  b: 1,
  value: { resistor: 1000, light: 2, contact: 0, 'contact-volts': 0, analog: 0, digital: 0, logic: 0, draw: 5, source: 5, diode: 0.7, capacitor: 100 }[kind],
  ohms: kind === 'source' ? 1 : 0.1,
  setting: 0,
  control: 0,
  level: kind === 'contact-volts' ? 2 : 50,
  above: true,
  inverted: false,
  low: 0,
  high: 5,
  formula: '',
  ...change,
});

/* ------------------------------------------------------------------ */
/* Logic formulas                                                      */
/* ------------------------------------------------------------------ */

const WORDS: Readonly<Record<string, string>> = { VE: '&', AND: '&', '&&': '&', '&': '&', '·': '&', VEYA: '|', OR: '|', '||': '|', '|': '|', '+': '|', YA: '^', XOR: '^', '^': '^', DEĞİL: '!', DEGIL: '!', NOT: '!', '!': '!', '(': '(', ')': ')' };
const STRENGTH: Readonly<Record<string, number>> = { '!': 3, '&': 2, '^': 1, '|': 0 };

/** Turns "A VE DEĞİL B" into the order the simulation reads; names of pins become p1 … p16. Null: not readable. */
export function readFormula(formula: string, pins: readonly OwnPin[]): string[] | null {
  const names = new Map(pins.map((pin, index) => [pin.name.trim().toLocaleUpperCase('tr'), `p${index + 1}`]));
  const words = formula.match(/&&|\|\||[&|^!()+·]|[^\s&|^!()+·]+/g) ?? [];
  const output: string[] = [];
  const waiting: string[] = [];
  let operand = true;
  for (const word of words) {
    const upper = word.toLocaleUpperCase('tr');
    const pin = names.get(upper);
    const sign = pin ? undefined : (WORDS[word] ?? WORDS[upper] ?? WORDS[word.toUpperCase()]);
    if (pin) {
      if (!operand) return null;
      output.push(pin);
      operand = false;
    } else if (sign === '(') {
      if (!operand) return null;
      waiting.push(sign);
    } else if (sign === ')') {
      if (operand) return null;
      while (waiting.length > 0 && waiting[waiting.length - 1] !== '(') output.push(waiting.pop() as string);
      if (waiting.pop() !== '(') return null;
    } else if (sign === '!') {
      if (!operand) return null;
      waiting.push(sign);
    } else if (sign) {
      if (operand) return null;
      while (waiting.length > 0 && waiting[waiting.length - 1] !== '(' && (STRENGTH[waiting[waiting.length - 1] as string] as number) >= (STRENGTH[sign] as number)) output.push(waiting.pop() as string);
      waiting.push(sign);
      operand = true;
    } else return null;
  }
  if (operand) return null;
  while (waiting.length > 0) {
    const sign = waiting.pop() as string;
    if (sign === '(') return null;
    output.push(sign);
  }
  return output.length <= 40 ? output : null;
}

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

export const supplyPin = (part: Pick<OwnPart, 'pins'>): number => part.pins.findIndex((pin) => pin.role === 'supply');
export const groundPin = (part: Pick<OwnPart, 'pins'>): number => part.pins.findIndex((pin) => pin.role === 'ground');

const between = (value: unknown, low: number, high: number): boolean => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;

/** Which fields a kind of rule needs. */
export const TWO_ENDS: ReadonlySet<RuleKind> = new Set(['resistor', 'light', 'contact', 'contact-volts', 'source', 'diode', 'capacitor']);
export const AN_OUTPUT: ReadonlySet<RuleKind> = new Set(['analog', 'digital', 'logic']);

/** What keeps a part from working, with the place in the form. */
export function problemsOf(part: OwnPart): Problem[] {
  const problems: Problem[] = [];
  const add = (code: FieldProblem, at = -1, detail?: string): void => void problems.push({ code, at, ...(detail ? { detail } : {}) });
  if (part.name.trim() === '') add('name');
  if (part.pins.length < 2 || part.pins.length > MAX_PINS) add('pins');
  if (part.housing === 'leads' && part.pins.length !== 2) add('leads');
  if (part.housing === 'dip' && part.pins.length % 2 !== 0) add('dip');
  const seen = new Set<string>();
  part.pins.forEach((pin, index) => {
    const name = pin.name.trim().toLocaleUpperCase('tr');
    if (name === '' || /[\s&|^!()+·]/.test(name) || WORDS[name]) add('pin-name', index, pin.name);
    else if (seen.has(name)) add('pin-twice', index, pin.name);
    seen.add(name);
  });
  part.settings.forEach((setting, index) => {
    if (setting.name.trim() === '') add('setting-name', index);
    if (setting.kind === 'number' && !(between(setting.min, -1e9, 1e9) && between(setting.max, -1e9, 1e9) && setting.min < setting.max && between(setting.value, setting.min, setting.max))) add('setting-range', index);
  });
  if (part.rules.length === 0) add('no-rules');
  part.rules.forEach((rule, index) => {
    const pin = (at: number): boolean => between(at, 0, part.pins.length - 1);
    const setting = part.settings[rule.setting];
    if (TWO_ENDS.has(rule.kind)) {
      if (!pin(rule.a) || !pin(rule.b)) add('no-pin', index);
      else if (rule.a === rule.b) add('same-pin', index);
    }
    if (AN_OUTPUT.has(rule.kind)) {
      if (!pin(rule.a)) add('no-pin', index);
      if (groundPin(part) < 0) add('needs-ground', index);
    }
    if (rule.kind === 'draw' && (supplyPin(part) < 0 || groundPin(part) < 0)) add('needs-supply', index);
    if (rule.kind === 'contact-volts') {
      if (!pin(rule.control)) add('no-pin', index);
      if (groundPin(part) < 0) add('needs-ground', index);
      if (!between(rule.level, -400, 400)) add('value', index);
    }
    if ((rule.kind === 'contact' || rule.kind === 'analog' || rule.kind === 'digital') && !setting) add('no-setting', index);
    if (rule.kind === 'analog' && setting?.kind === 'switch') add('needs-number', index);
    const limits: Partial<Record<RuleKind, readonly [number, number]>> = { resistor: [1e-3, 1e12], light: [1, 10], source: [-400, 400], diode: [0.1, 10], capacitor: [1e-4, 1e10], draw: [0, 100_000] };
    const limit = limits[rule.kind];
    if (limit && !between(rule.value, ...limit)) add('value', index);
    if ((rule.kind === 'source' || rule.kind === 'contact' || rule.kind === 'contact-volts') && !between(rule.ohms, 1e-3, 1e12)) add('value', index);
    if (rule.kind === 'analog' && !(between(rule.low, -400, 400) && between(rule.high, -400, 400))) add('value', index);
    if (rule.kind === 'logic' && readFormula(rule.formula, part.pins) === null) add('formula', index, rule.formula);
  });
  return problems;
}

/** The rules as the simulation reads them (`own-part` of @notreda/simulation). */
export function behaviorOf(part: OwnPart): string {
  const p = (at: number): string => `p${at + 1}`;
  const [supply, ground] = [supplyPin(part), groundPin(part)];
  const rules = part.rules.map((rule) => {
    const ends = { a: p(rule.a), b: p(rule.b) };
    const setting = part.settings[rule.setting];
    const input = rule.setting + 1;
    switch (rule.kind) {
      case 'resistor':
        return { t: 'resistor', ...ends, ohms: rule.value };
      case 'capacitor':
        return { t: 'capacitor', ...ends, farad: rule.value * 1e-9 };
      case 'light':
        return { t: 'light', ...ends, volts: rule.value };
      case 'diode':
        return { t: 'diode', ...ends, volts: rule.value };
      case 'source':
        return { t: 'source', ...ends, volts: rule.value, ohms: rule.ohms };
      case 'contact':
        return { t: 'contact', ...ends, ohms: rule.ohms, when: { switch: input } };
      case 'contact-volts':
        return { t: 'contact', ...ends, ohms: rule.ohms, when: { pin: p(rule.control), above: rule.level } };
      case 'draw':
        return { t: 'draw', amps: rule.value / 1000 };
      case 'analog':
        return { t: 'analog', out: p(rule.a), input, from: setting?.min ?? 0, to: setting?.max ?? 1, low: rule.low, high: rule.high };
      case 'digital':
        return { t: 'digital', out: p(rule.a), when: setting?.kind === 'switch' ? { switch: input } : { input, level: rule.level, above: rule.above }, inverted: rule.inverted };
      case 'logic':
        return { t: 'logic', out: p(rule.a), of: readFormula(rule.formula, part.pins) ?? [] };
    }
  });
  return JSON.stringify({ supply: supply >= 0 && ground >= 0 ? [p(supply), p(ground)] : null, ground: ground >= 0 ? p(ground) : null, rules });
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

const text = (value: unknown, limit: number): string => (typeof value === 'string' ? value.slice(0, limit) : '');
const number = (value: unknown, usual: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : usual);
const whole = (value: unknown, usual: number, high: number): number => Math.min(high, Math.max(0, Math.round(number(value, usual))));
const list = (value: unknown, limit: number): Record<string, unknown>[] => (Array.isArray(value) ? value : []).slice(0, limit).filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null);
const oneOf = <T extends string>(value: unknown, known: readonly T[]): T => (known.includes(value as T) ? (value as T) : (known[0] as T));

/** Reads a part out of a file or a project; null when it is none. */
export function readOwnPart(value: unknown): OwnPart | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.pins) || !Array.isArray(raw.rules) || typeof raw.name !== 'string') return null;
  return {
    id: /^[a-z0-9]{4,16}$/.test(String(raw.id)) ? String(raw.id) : newId(),
    revision: Math.max(1, whole(raw.revision, 1, 9999)),
    name: text(raw.name, 60),
    description: text(raw.description, 300),
    housing: oneOf(raw.housing, HOUSINGS),
    color: /^#[0-9a-f]{6}$/i.test(String(raw.color)) ? String(raw.color) : '#1f5f8b',
    pins: list(raw.pins, MAX_PINS).map((pin) => ({ name: text(pin.name, 12), role: oneOf(pin.role, [...ROLES].reverse()) })),
    settings: list(raw.settings, MAX_SETTINGS).map((setting) => ({ name: text(setting.name, 40), kind: setting.kind === 'switch' ? 'switch' : 'number', unit: text(setting.unit, 8), min: number(setting.min, 0), max: number(setting.max, 100), value: number(setting.value, 0) })),
    rules: list(raw.rules, MAX_RULES)
      .filter((rule) => RULE_KINDS.includes(rule.kind as RuleKind))
      .map((rule) => {
        const usual = newRule(rule.kind as RuleKind);
        return {
          kind: usual.kind,
          a: whole(rule.a, usual.a, MAX_PINS - 1),
          b: whole(rule.b, usual.b, MAX_PINS - 1),
          value: number(rule.value, usual.value),
          ohms: number(rule.ohms, usual.ohms),
          setting: whole(rule.setting, 0, MAX_SETTINGS - 1),
          control: whole(rule.control, 0, MAX_PINS - 1),
          level: number(rule.level, usual.level),
          above: rule.above !== false,
          inverted: rule.inverted === true,
          low: number(rule.low, usual.low),
          high: number(rule.high, usual.high),
          formula: text(rule.formula, 200),
        };
      }),
  };
}

export const newId = (): string => Math.random().toString(36).slice(2, 10).padEnd(8, '0');

/* ------------------------------------------------------------------ */
/* Beginnings                                                          */
/* ------------------------------------------------------------------ */

export const TEMPLATES = ['analog-sensor', 'digital-sensor', 'relay', 'lamp', 'gate', 'empty'] as const;
export type Template = (typeof TEMPLATES)[number];

export function templateOf(template: Template, language: 'tr' | 'en'): OwnPart {
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  const board: OwnPin[] = [
    { name: 'VCC', role: 'supply' },
    { name: 'GND', role: 'ground' },
  ];
  const base = { id: newId(), revision: 1, description: '', color: '#1f5f8b' };
  switch (template) {
    case 'analog-sensor':
      return { ...base, name: say('Basınç sensörü', 'Pressure sensor'), housing: 'module', pins: [...board, { name: 'OUT', role: 'output' }], settings: [{ name: say('Basınç', 'Pressure'), kind: 'number', unit: 'kPa', min: 0, max: 100, value: 20 }], rules: [newRule('analog', { a: 2, low: 0.5, high: 4.5 }), newRule('draw', { value: 5 })] };
    case 'digital-sensor':
      return { ...base, name: say('Seviye algılayıcı', 'Level switch'), housing: 'module', color: '#7a2f2f', pins: [...board, { name: 'OUT', role: 'output' }], settings: [{ name: say('Seviye', 'Level'), kind: 'number', unit: '%', min: 0, max: 100, value: 20 }], rules: [newRule('digital', { a: 2, level: 60 }), newRule('draw', { value: 4 })] };
    case 'relay':
      return { ...base, name: say('Anahtar modülü', 'Switch module'), housing: 'module', color: '#2c6b45', pins: [...board, { name: 'IN', role: 'input' }, { name: 'COM', role: 'passive' }, { name: 'NO', role: 'passive' }], settings: [], rules: [newRule('contact-volts', { a: 3, b: 4, control: 2, level: 2 }), newRule('resistor', { a: 2, b: 1, value: 10_000 }), newRule('draw', { value: 15 })] };
    case 'lamp':
      return { ...base, name: say('Gösterge lambası', 'Indicator lamp'), housing: 'leads', color: '#e8e2d0', pins: [{ name: '+', role: 'input' }, { name: '-', role: 'passive' }].map((pin, index) => ({ name: index === 0 ? 'A' : 'K', role: pin.role as Role })), settings: [], rules: [newRule('light', { a: 0, b: 1, value: 2 })] };
    case 'gate':
      return { ...base, name: say('Çoğunluk kapısı', 'Majority gate'), housing: 'dip', color: '#1c1c1f', pins: [{ name: 'A', role: 'input' }, { name: 'B', role: 'input' }, { name: 'GND', role: 'ground' }, { name: 'C', role: 'input' }, { name: 'Y', role: 'output' }, { name: 'VCC', role: 'supply' }], settings: [], rules: [newRule('logic', { a: 4, formula: say('(A VE B) VEYA (A VE C) VEYA (B VE C)', '(A AND B) OR (A AND C) OR (B AND C)') })] };
    default:
      return { ...base, name: '', housing: 'module', pins: [...board], settings: [], rules: [] };
  }
}
