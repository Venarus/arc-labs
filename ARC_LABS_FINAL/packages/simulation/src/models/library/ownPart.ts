/**
 * Kullanıcının formla tanımladığı parça: bacakları ve birkaç kuralı vardır, kodu yoktur. Kurallar `behavior`
 * parametresinde JSON olarak gelir; tanınmayan ya da sınır dışı bir kural parçayı değil, koşuyu açıklayan bir
 * hata verir. Uygulama metni form alanlarından üretir (apps/desktop/src/integration/ownParts).
 *
 *   {"supply":["p1","p2"],"rules":[
 *     {"t":"analog","out":"p3","input":1,"from":0,"to":100,"low":0,"high":5},
 *     {"t":"logic","out":"p4","of":["p5","p6","!","&"]} ]}
 */

import type { ComponentSimulationModel } from '../types.ts';
import { ParameterError } from '../types.ts';
import { Toggle, toggling } from '../elements/functional.ts';
import type { Flow } from '../elements/functional.ts';
import { booleanParam, clamp, live, numberParam } from './helpers.ts';
import { part, type PartBuilder } from './part.ts';

export const OWN_PART_PINS = 16;
export const OWN_PART_INPUTS = 4;
const MAX_RULES = 24;
const MAX_TOKENS = 40;
/** Besleme bunun altındaysa parça çalışmaz. */
const DEAD_SUPPLY = 1.5;
const HYSTERESIS = 0.05;
const OUTPUT_OHMS = 50;

type Contact = { switch: number } | { pin: string; above: number };
type Rule =
  | { t: 'resistor'; a: string; b: string; ohms: number }
  | { t: 'capacitor'; a: string; b: string; farad: number }
  | { t: 'diode'; a: string; b: string; volts: number }
  | { t: 'light'; a: string; b: string; volts: number }
  | { t: 'source'; a: string; b: string; volts: number; ohms: number }
  | { t: 'contact'; a: string; b: string; ohms: number; when: Contact }
  | { t: 'draw'; amps: number }
  | { t: 'analog'; out: string; input: number; from: number; to: number; low: number; high: number }
  | { t: 'digital'; out: string; when: { input: number; level: number; above: boolean } | { switch: number }; inverted: boolean }
  | { t: 'logic'; out: string; of: readonly string[] };

interface Behavior {
  supply: readonly [string, string] | null;
  ground: string | null;
  rules: readonly Rule[];
}

const PIN = /^p(?:[1-9]|1[0-6])$/;

/** Metni okur ve her alanını denetler: proje dosyasından gelen veri güvenilir değildir. */
export function readBehavior(text: string): Behavior {
  const wrong = (reason: string): never => {
    throw new ParameterError('behavior', text.slice(0, 80), `Parçanın davranışı okunamadı: ${reason}.`);
  };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return wrong('JSON değil');
  }
  const record = (entry: unknown): Record<string, unknown> => (typeof entry === 'object' && entry !== null && !Array.isArray(entry) ? (entry as Record<string, unknown>) : wrong('beklenmeyen biçim'));
  const pin = (entry: unknown): string => (typeof entry === 'string' && PIN.test(entry) ? entry : wrong(`bacak "${String(entry).slice(0, 12)}"`));
  const number = (entry: unknown, low: number, high: number, name: string): number => (typeof entry === 'number' && Number.isFinite(entry) && entry >= low && entry <= high ? entry : wrong(`${name} ${String(entry).slice(0, 20)}`));
  const index = (entry: unknown): number => number(entry, 1, OWN_PART_INPUTS, 'ayar numarası');
  const volts = (entry: unknown, name = 'gerilim'): number => number(entry, -400, 400, name);
  const ohms = (entry: unknown): number => number(entry, 1e-3, 1e12, 'direnç');

  const root = record(value);
  const supply = Array.isArray(root.supply) ? ([pin(root.supply[0]), pin(root.supply[1])] as const) : null;
  const ground = supply ? supply[1] : root.ground === undefined || root.ground === null ? null : pin(root.ground);
  const list = Array.isArray(root.rules) ? root.rules : wrong('kural listesi yok');
  if (list.length > MAX_RULES) wrong(`en çok ${MAX_RULES} kural olabilir`);
  const rules = list.map((entry): Rule => {
    const rule = record(entry);
    const ends = (): { a: string; b: string } => {
      const [a, b] = [pin(rule.a), pin(rule.b)];
      return a === b ? wrong('iki uç aynı bacak') : { a, b };
    };
    const output = (): string => (ground === null ? wrong('çıkış için toprak bacağı gerekir') : pin(rule.out));
    switch (rule.t) {
      case 'resistor':
        return { t: 'resistor', ...ends(), ohms: ohms(rule.ohms) };
      case 'capacitor':
        return { t: 'capacitor', ...ends(), farad: number(rule.farad, 1e-13, 10, 'kapasite') };
      case 'diode':
        return { t: 'diode', ...ends(), volts: number(rule.volts, 0.1, 10, 'diyot gerilimi') };
      case 'light':
        return { t: 'light', ...ends(), volts: number(rule.volts, 1, 10, 'LED gerilimi') };
      case 'source':
        return { t: 'source', ...ends(), volts: volts(rule.volts), ohms: ohms(rule.ohms) };
      case 'contact': {
        const when = record(rule.when);
        const cause: Contact = when.switch !== undefined ? { switch: index(when.switch) } : { pin: pin(when.pin), above: volts(when.above) };
        if ('pin' in cause && ground === null) wrong('gerilimle kapanan kontak için toprak bacağı gerekir');
        return { t: 'contact', ...ends(), ohms: ohms(rule.ohms), when: cause };
      }
      case 'draw':
        if (supply === null) wrong('akım çekmek için besleme bacağı gerekir');
        return { t: 'draw', amps: number(rule.amps, 0, 100, 'akım') };
      case 'analog': {
        const [from, to] = [number(rule.from, -1e9, 1e9, 'alt değer'), number(rule.to, -1e9, 1e9, 'üst değer')];
        if (from === to) wrong('analog çıkışın değer aralığı boş');
        return { t: 'analog', out: output(), input: index(rule.input), from, to, low: volts(rule.low), high: volts(rule.high) };
      }
      case 'digital': {
        const when = record(rule.when);
        const cause = when.switch !== undefined ? { switch: index(when.switch) } : { input: index(when.input), level: number(when.level, -1e9, 1e9, 'eşik'), above: when.above === true };
        return { t: 'digital', out: output(), when: cause, inverted: rule.inverted === true };
      }
      case 'logic': {
        const of = Array.isArray(rule.of) ? rule.of.map(String) : wrong('mantık ifadesi yok');
        if (of.length === 0 || of.length > MAX_TOKENS) wrong('mantık ifadesi boş ya da çok uzun');
        let depth = 0;
        for (const token of of) {
          if (PIN.test(token)) depth += 1;
          else if (token === '!') depth = depth >= 1 ? depth : wrong('mantık ifadesi eksik');
          else if (token === '&' || token === '|' || token === '^') depth = depth >= 2 ? depth - 1 : wrong('mantık ifadesi eksik');
          else wrong(`mantık işareti "${token.slice(0, 6)}"`);
        }
        if (depth !== 1) wrong('mantık ifadesi tek sonuç vermiyor');
        return { t: 'logic', out: output(), of };
      }
      default:
        return wrong(`kural "${String(rule.t).slice(0, 20)}"`);
    }
  });
  return { supply, ground, rules };
}

/**
 * İfadenin payı (V): pozitifse sonuç 1'dir ve sıfıra uzaklığı, kararın ne kadar kesin olduğudur. VE en küçük,
 * VEYA en büyük payı alır; böylece birden çok giriş için de tek bir histerezis yeter.
 */
function marginOf(tokens: readonly string[], level: (pin: string) => number): number {
  const stack: number[] = [];
  for (const token of tokens) {
    if (token === '!') stack.push(-(stack.pop() as number));
    else if (token === '&' || token === '|' || token === '^') {
      const [b, a] = [stack.pop() as number, stack.pop() as number];
      stack.push(token === '&' ? Math.min(a, b) : token === '|' ? Math.max(a, b) : Math.max(Math.min(a, -b), Math.min(-a, b)));
    } else stack.push(level(token));
  }
  return stack[0] as number;
}

function build(p: PartBuilder): void {
  const { supply, ground, rules } = readBehavior(p.text('behavior'));
  const terminals: string[] = [];
  const at = (name: string): number => {
    const found = terminals.indexOf(name);
    if (found >= 0) return found;
    terminals.push(name);
    return terminals.length - 1;
  };
  const lights: { sense: number; low: number }[] = [];
  const vcc = supply ? at(supply[0]) : -1;
  const gnd = ground ? at(ground) : -1;

  // Doğrusal ve yarı iletken elemanlar çözücünün kendi elemanlarıyla kurulur.
  rules.forEach((rule, index) => {
    const id = `k${index + 1}`;
    if (rule.t === 'resistor') p.r(id, rule.a, rule.b, rule.ohms);
    else if (rule.t === 'capacitor') p.c(id, rule.a, rule.b, rule.farad);
    else if (rule.t === 'diode') p.led(id, rule.a, rule.b, rule.volts, 10e-3, 1.5, 1);
    else if (rule.t === 'source') p.v(id, rule.a, rule.b, rule.volts, rule.ohms);
    else if (rule.t === 'light') {
      p.led(id, rule.a, `#${id}.i`, rule.volts, 20e-3);
      p.r(`${id}.i`, `#${id}.i`, rule.b, 1);
      lights.push({ sense: at(`#${id}.i`), low: at(rule.b) });
    }
  });

  const read = (volts: Float64Array, index: number): number => (volts[index] as number) - (gnd >= 0 ? (volts[gnd] as number) : 0);
  const rail = (volts: Float64Array): number => (vcc >= 0 ? (volts[vcc] as number) - (volts[gnd] as number) : 5);
  const alive = (volts: Float64Array): boolean => vcc < 0 || rail(volts) >= DEAD_SUPPLY;
  const toggles: Toggle[] = [];
  const toggle = (margin: (volts: Float64Array) => number, seconds: number): Toggle => {
    const made = new Toggle({ rise: (v) => (alive(v) ? margin(v) : -1) - HYSTERESIS, fall: (v) => (alive(v) ? -margin(v) : 1) - HYSTERESIS, seconds });
    toggles.push(made);
    return made;
  };
  const drawn: ((f: Flow) => void)[] = [];
  const outputs: { name: string; made: Toggle }[] = [];

  for (const rule of rules) {
    if (rule.t === 'draw') drawn.push((f) => f.load(vcc, gnd, rule.amps));
    else if (rule.t === 'contact') {
      const [a, b] = [at(rule.a), at(rule.b)];
      const { when } = rule;
      const control = 'pin' in when ? at(when.pin) : -1;
      const made = toggle((v) => ('pin' in when ? read(v, control) - when.above : p.flag(`switch${when.switch}`) ? 1 : -1), 1e-5);
      drawn.push((f) => void f.switch(a, b, f.level(made.ramp), rule.ohms, 1e10));
    } else if (rule.t === 'analog') {
      const out = at(rule.out);
      drawn.push((f) => {
        const share = clamp((p.num(`input${rule.input}`) - rule.from) / (rule.to - rule.from), 0, 1);
        const wanted = rule.low + (rule.high - rule.low) * share;
        if (vcc < 0) f.source(out, gnd, wanted, OUTPUT_OHMS);
        else {
          const available = Math.max(f.v(vcc, gnd), 0);
          f.drive(out, gnd, vcc, available < DEAD_SUPPLY ? 0 : clamp(wanted, 0, available), OUTPUT_OHMS);
        }
      });
    } else if (rule.t === 'digital' || rule.t === 'logic') {
      const out = at(rule.out);
      if (rule.t === 'logic') for (const token of rule.of) if (PIN.test(token)) at(token);
      const margin = (v: Float64Array): number => {
        if (rule.t === 'logic') return marginOf(rule.of, (name) => read(v, terminals.indexOf(name)) - rail(v) / 2);
        const { when } = rule;
        const on = 'switch' in when ? p.flag(`switch${when.switch}`) : when.above ? p.num(`input${when.input}`) > when.level : p.num(`input${when.input}`) < when.level;
        return on !== rule.inverted ? 1 : -1;
      };
      const made = toggle(margin, 1e-7);
      outputs.push({ name: rule.out, made });
      drawn.push((f) => {
        const on = f.level(made.ramp);
        if (vcc < 0) f.source(out, gnd, 5 * on, OUTPUT_OHMS);
        else f.drive(out, gnd, vcc, Math.max(f.v(vcc, gnd), 0) * on, OUTPUT_OHMS);
      });
    }
  }
  if (terminals.length === 0) return;
  p.f('own', 'own-part', terminals, () => ({
    ...toggling(toggles),
    currents(f) {
      for (const draw of drawn) draw(f);
    },
    state: () => Object.fromEntries(outputs.map(({ name, made }) => [name, made.on])),
    ...(lights.length > 0 ? { visual: (volts) => ({ ledIntensity: clamp(Math.max(...lights.map(({ sense, low }) => ((volts[sense] as number) - (volts[low] as number)) / 20e-3)), 0, 1) }) } : {}),
  }));
}

const NUMBERS = Array.from({ length: OWN_PART_INPUTS }, (_, index) => index + 1);

export const ownPartModel: ComponentSimulationModel = part({
  id: 'own-part',
  tr: 'Kullanıcının tanımladığı parça',
  en: 'Part defined by the user',
  category: 'basic',
  pins: `p1..${OWN_PART_PINS}:a?`,
  params: [
    { name: 'behavior', type: 'string', description: 'Parçanın kuralları (JSON; uygulama formdan üretir).', default: '{"supply":null,"rules":[]}' },
    ...NUMBERS.map((index) => live(numberParam(`input${index}`, '', `${index}. ayarlanabilir değer.`, { default: 0 }))),
    ...NUMBERS.map((index) => live(booleanParam(`switch${index}`, `${index}. açık/kapalı ayarı.`))),
  ],
  limits: [
    'Davranış kullanıcının seçtiği kurallardan oluşur; gerçek bir parçanın veri sayfasıyla karşılaştırılmamıştır.',
    'Mantık girişlerinin eşiği beslemenin yarısıdır; çıkış direnci 50 Ω alınır. Gecikme, sıcaklık ve sınır değerler modellenmez.',
  ],
  check: 'Her kural türünün ucundaki gerilim ve akım, elle hesapla',
  tests: ['tests/models/own-part.test.ts'],
  build,
});

export const OWN_PART_MODELS: ComponentSimulationModel[] = [ownPartModel];
