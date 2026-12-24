/** Python'un yerleşik işlevleri, türleri ve bu türlerin yöntemleri. */

import { after } from '../sketch/runtime.ts';
import {
  Bound, Bytes, Class, Dict, equal, EXCEPTIONS, Float, floatText, formatValue, Func, hash, isInt, isNumber, Iter, List, Module, Native, Obj, order, PySet, raise, Raised, Range, repr, STOP, str, Super,
  toInt, toNumber, Tuple, typeName,
} from './objects.ts';
import type { Keywords, NativeCall, Value } from './objects.ts';
import { collect, Generator } from './vm.ts';
import type { PythonMachine } from './vm.ts';

export function truthy(vm: PythonMachine, value: Value): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return Number(value) !== 0;
  if (typeof value === 'string') return value !== '';
  if (value instanceof Float) return value.v !== 0;
  if (value instanceof List || value instanceof Tuple) return value.items.length > 0;
  if (value instanceof Dict || value instanceof PySet) return value.map.size > 0;
  if (value instanceof Bytes) return value.data.length > 0;
  if (value instanceof Range) return value.length > 0;
  if (value instanceof Obj) {
    const method = value.cls.find('__bool__') ?? value.cls.find('__len__');
    if (method !== undefined) return truthy(vm, vm.callNow(new Bound(value, method), []));
  }
  return true;
}

function overItems(read: (at: number) => Value, length: () => number, name: string): Iter {
  let at = 0;
  return new Iter(() => (at < length() ? read(at++) : STOP), name);
}

const over = (values: Iterable<Value>, name = 'iterator'): Iter => {
  const source = values[Symbol.iterator]();
  return new Iter(() => {
    const next = source.next();
    return next.done === true ? STOP : next.value;
  }, name);
};

/** Bir değerin öğelerini sırayla veren nesne. */
export function iterate(vm: PythonMachine, value: Value): Iter {
  if (value instanceof Iter) return value;
  if (value instanceof List || value instanceof Tuple) return overItems((at) => value.items[at], () => value.items.length, 'iterator');
  if (value instanceof Range) return overItems((at) => value.start + at * value.step, () => value.length, 'iterator');
  if (typeof value === 'string') return over(value);
  if (value instanceof Bytes) return overItems((at) => value.data[at], () => value.data.length, 'iterator');
  if (value instanceof Dict) return over([...value.map.values()].map(([key]) => key));
  if (value instanceof PySet) return over([...value.map.values()]);
  if (value instanceof Generator) return new Iter(() => vm.advance(value), 'generator');
  if (value instanceof Obj) {
    const start = value.cls.find('__iter__');
    if (start !== undefined) {
      const source = vm.callNow(new Bound(value, start), []);
      if (!(source instanceof Obj)) return iterate(vm, source);
      const step = new Bound(source, source.cls.find('__next__') ?? raise('TypeError', `'${source.cls.name}' object isn't an iterator`));
      return new Iter(() => {
        try {
          return vm.callNow(step, []);
        } catch (error) {
          if (error instanceof Raised && error.value.cls.name === 'StopIteration') return STOP;
          throw error;
        }
      });
    }
    const item = value.cls.find('__getitem__');
    if (item !== undefined) {
      let at = 0;
      return new Iter(() => {
        try {
          return vm.callNow(new Bound(value, item), [at++]);
        } catch (error) {
          if (error instanceof Raised && error.value.cls.name === 'IndexError') return STOP;
          throw error;
        }
      });
    }
  }
  return raise('TypeError', `'${typeName(value)}' object isn't iterable`);
}

export const sizeOf = (vm: PythonMachine, value: Value): number => {
  if (typeof value === 'string') return /[\ud800-\udfff]/.test(value) ? [...value].length : value.length;
  if (value instanceof List || value instanceof Tuple) return value.items.length;
  if (value instanceof Dict || value instanceof PySet) return value.map.size;
  if (value instanceof Bytes) return value.data.length;
  if (value instanceof Range) return value.length;
  const method = value instanceof Obj ? value.cls.find('__len__') : undefined;
  return method === undefined ? raise('TypeError', `object of type '${typeName(value)}' has no len()`) : toInt(vm.callNow(new Bound(value, method), []));
};

const utf8 = new TextEncoder();
/** Metnin seri kapıya ya da veri yoluna giden baytları. */
export const encode = (text: string): Bytes => new Bytes(utf8.encode(text));
export const decode = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes);

/** Baytları olan ya da baytlardan kurulabilen değer. */
export function bytesOf(vm: PythonMachine, value: Value): Uint8Array {
  if (value instanceof Bytes) return value.data;
  if (typeof value === 'string') return utf8.encode(value);
  if (value instanceof Obj && value.native instanceof Bytes) return value.native.data;
  return Uint8Array.from(collect(vm, value), (item) => {
    const byte = toInt(item);
    return byte < 0 || byte > 255 ? raise('ValueError', 'bytes value out of range') : byte;
  });
}

function parseInteger(text: string, base: number): number | bigint {
  const clean = text.trim().replace(/_/g, '').toLowerCase();
  const match = /^([-+]?)(0[xbo])?([0-9a-z]+)$/.exec(clean);
  const prefixed = match?.[2] === undefined ? null : { '0x': 16, '0b': 2, '0o': 8 }[match[2]];
  const radix = base === 0 ? (prefixed ?? 10) : base;
  const digits = prefixed === radix ? (match?.[3] ?? '') : `${match?.[2] ?? ''}${match?.[3] ?? ''}`;
  if (match === null || digits === '' || [...digits].some((letter) => !(parseInt(letter, 36) < radix))) return raise('ValueError', `invalid syntax for integer with base ${base === 0 ? 10 : base}: ${repr(text)}`);
  let value = 0n;
  for (const letter of digits) value = value * BigInt(radix) + BigInt(parseInt(letter, 36));
  if (match[1] === '-') value = -value;
  return value >= -9007199254740991n && value <= 9007199254740991n ? Number(value) : value;
}

const compareOrRaise = (vm: PythonMachine, a: Value, b: Value): number => {
  const sign = order(a, b);
  if (sign !== null) return sign;
  return truthy(vm, vm.compare('<', a, b)) ? -1 : truthy(vm, vm.compare('<', b, a)) ? 1 : 0;
};

function sorted(vm: PythonMachine, values: Value[], keywords: Keywords): Value[] {
  const key = keywords.get('key') ?? null;
  const keyed = values.map((value) => ({ value, key: key === null ? value : vm.callNow(key, [value]) }));
  const sign = truthy(vm, keywords.get('reverse') ?? false) ? -1 : 1;
  return keyed.sort((a, b) => sign * compareOrRaise(vm, a.key, b.key)).map((entry) => entry.value);
}

const extreme = (sign: 1 | -1): NativeCall => (vm, args, keywords) => {
  const values = args.length === 1 ? [...collect(vm, args[0])] : args;
  if (values.length === 0) return keywords.has('default') ? keywords.get('default') : raise('ValueError', `${sign < 0 ? 'min' : 'max'}() arg is an empty sequence`);
  const key = keywords.get('key') ?? null;
  let best = values[0];
  let bestKey = key === null ? best : vm.callNow(key, [best]);
  for (const value of values.slice(1)) {
    const measure = key === null ? value : vm.callNow(key, [value]);
    if (sign * compareOrRaise(vm, measure, bestKey) > 0) [best, bestKey] = [value, measure];
  }
  return best;
};

/** Yerleşik tür: çağrılınca `make`, `args[0]` türün kendisidir. */
const type = (name: string, make: NativeCall, members: Record<string, NativeCall> = {}): Class => new Class(name, [], new Map(Object.entries(members).map(([key, call]) => [key, new Native(key, call)])), make);

export const TYPES: Readonly<Record<'int' | 'float' | 'bool' | 'str' | 'bytes' | 'bytearray' | 'list' | 'tuple' | 'set' | 'dict' | 'range' | 'object', Class>> = {
  int: type('int', (vm, [, value = 0, base]) => {
    if (typeof value === 'string' || value instanceof Bytes) return parseInteger(typeof value === 'string' ? value : value.text, base === undefined ? 10 : toInt(base));
    if (value instanceof Float) return Number.isFinite(value.v) ? Math.trunc(value.v) : raise(Number.isNaN(value.v) ? 'ValueError' : 'OverflowError', `can't convert ${floatText(value.v)} to int`);
    if (typeof value === 'bigint') return value;
    if (value instanceof Obj && value.cls.find('__int__') !== undefined) return vm.callNow(vm.getAttribute(value, '__int__'), []);
    return toInt(value);
  }, {
    from_bytes: (vm, [bytes, order_ = 'big']) => {
      const data = [...bytesOf(vm, bytes)];
      if (order_ === 'little') data.reverse();
      const value = data.reduce((sum, byte) => sum * 256n + BigInt(byte), 0n);
      return value <= 9007199254740991n ? Number(value) : value;
    },
  }),
  float: type('float', (_, [, value = 0]) => {
    if (typeof value !== 'string') return new Float(toNumber(value));
    const text = value.trim().toLowerCase();
    if (/^[-+]?(inf|infinity|nan)$/.test(text)) return new Float(text.includes('nan') ? Number.NaN : text.startsWith('-') ? -Infinity : Infinity);
    return text !== '' && /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/.test(text) ? new Float(Number(text)) : raise('ValueError', 'invalid syntax for number');
  }),
  bool: type('bool', (vm, [, value = false]) => truthy(vm, value)),
  str: type('str', (_, [, value = '', encoding]) => (value instanceof Bytes && encoding !== undefined ? decode(value.data) : str(value))),
  bytes: type('bytes', (vm, [, value]) => (value === undefined ? new Bytes(new Uint8Array()) : isInt(value) ? new Bytes(new Uint8Array(toInt(value))) : new Bytes(bytesOf(vm, value).slice()))),
  bytearray: type('bytearray', (vm, [, value]) => (value === undefined ? new Bytes(new Uint8Array(), true) : isInt(value) ? new Bytes(new Uint8Array(toInt(value)), true) : new Bytes(bytesOf(vm, value).slice(), true))),
  list: type('list', (vm, [, value]) => new List(value === undefined ? [] : [...collect(vm, value)])),
  tuple: type('tuple', (vm, [, value]) => new Tuple(value === undefined ? [] : [...collect(vm, value)])),
  set: type('set', (vm, [, value]) => new PySet(value === undefined ? [] : collect(vm, value))),
  dict: type('dict', (vm, [, value], keywords) => {
    const made = new Dict();
    if (value instanceof Dict) for (const [key, item] of value.map.values()) made.set(key, item);
    else if (value !== undefined) {
      for (const pair of collect(vm, value)) {
        const [key, item] = [...collect(vm, pair)];
        made.set(key, item);
      }
    }
    for (const [key, item] of keywords) made.set(key, item);
    return made;
  }),
  range: type('range', (_, [, a, b, c]) => {
    const step = c === undefined ? 1 : toInt(c);
    if (step === 0) return raise('ValueError', 'zero step');
    return b === undefined ? new Range(0, toInt(a), 1) : new Range(toInt(a), toInt(b), step);
  }),
  object: type('object', () => new Obj(TYPES.object)),
};

const wrapper = (name: string): Class => {
  const made: Class = new Class(name, [], new Map(), (_, [, fn = null, setter = null]) => {
    const wrapped = new Obj(made);
    wrapped.native = name === 'property' ? { get: fn, set: setter } : fn;
    return wrapped;
  });
  if (name === 'property') {
    made.dict.set('setter', new Native('setter', (_, [self, fn]) => {
      const wrapped = new Obj(made);
      wrapped.native = { get: self.native.get, set: fn };
      return wrapped;
    }));
  }
  return made;
};

const typeOf = (value: Value): Class => (value instanceof Obj ? value.cls : ((TYPES as Record<string, Class>)[typeName(value)] ?? new Class(typeName(value))));

function isInstance(value: Value, wanted: Value): boolean {
  if (wanted instanceof Tuple) return wanted.items.some((one) => isInstance(value, one));
  if (!(wanted instanceof Class)) return raise('TypeError', 'isinstance() arg 2 must be a type or a tuple of types');
  if (wanted === TYPES.object) return true;
  return typeOf(value).isA(wanted) || (wanted === TYPES.int && typeof value === 'boolean');
}

const digits = (prefix: string, radix: number): NativeCall => (_, [value]) => {
  const size = typeof value === 'bigint' ? value : toInt(value);
  return `${size < 0 ? '-' : ''}${prefix}${(size < 0 ? -size : size).toString(radix)}`;
};

const FUNCTIONS: Record<string, NativeCall> = {
  print: (vm, args, keywords) => vm.output(`${args.map(str).join(str(keywords.get('sep') ?? ' '))}${str(keywords.get('end') ?? '\n')}`),
  input: (vm, [prompt = '']) => after(vm.output(str(prompt)), () => vm.readLine()),
  len: (vm, [value]) => sizeOf(vm, value),
  abs: (vm, [value]) => (value instanceof Float ? new Float(Math.abs(value.v)) : value instanceof Obj ? vm.callNow(vm.getAttribute(value, '__abs__'), []) : typeof value === 'bigint' ? (value < 0n ? -value : value) : Math.abs(toInt(value))),
  min: extreme(-1),
  max: extreme(1),
  sum: (vm, [values, start = 0]) => [...collect(vm, values)].reduce((total, value) => vm.binary('+', total, value), start),
  round: (_, [value, places]) => {
    if (isInt(value) && places === undefined) return value;
    const number = toNumber(value);
    const factor = 10 ** (places === undefined || places === null ? 0 : toInt(places));
    const scaled = Number((number * factor).toPrecision(9));
    const whole = Math.floor(scaled);
    // Tam ortadaki sayı çift olana yuvarlanır.
    const rounded = scaled - whole === 0.5 ? (whole % 2 === 0 ? whole : whole + 1) : Math.round(scaled);
    return places === undefined || places === null ? rounded : isInt(value) ? rounded / factor : new Float(rounded / factor);
  },
  sorted: (vm, [values], keywords) => new List(sorted(vm, [...collect(vm, values)], keywords)),
  reversed: (vm, [values]) => over([...collect(vm, values)].reverse()),
  enumerate: (vm, [values, start], keywords) => {
    const source = iterate(vm, values);
    let at = toInt(start ?? keywords.get('start') ?? 0);
    return new Iter(() => {
      const value = source.next();
      return value === STOP ? STOP : new Tuple([at++, value]);
    }, 'enumerate');
  },
  zip: (vm, args) => {
    const sources = args.map((value) => iterate(vm, value));
    return new Iter(() => {
      const values: Value[] = [];
      for (const source of sources) {
        const value = source.next();
        if (value === STOP) return STOP;
        values.push(value);
      }
      return sources.length === 0 ? STOP : new Tuple(values);
    }, 'zip');
  },
  map: (vm, [fn, ...values]) => {
    const sources = values.map((value) => iterate(vm, value));
    return new Iter(() => {
      const args = sources.map((source) => source.next());
      return args.includes(STOP) ? STOP : vm.callNow(fn, args);
    }, 'map');
  },
  filter: (vm, [fn, values]) => {
    const source = iterate(vm, values);
    return new Iter(() => {
      for (;;) {
        const value = source.next();
        if (value === STOP || truthy(vm, fn === null ? value : vm.callNow(fn, [value]))) return value;
      }
    }, 'filter');
  },
  any: (vm, [values]) => [...collect(vm, values)].some((value) => truthy(vm, value)),
  all: (vm, [values]) => [...collect(vm, values)].every((value) => truthy(vm, value)),
  isinstance: (_, [value, wanted]) => isInstance(value, wanted),
  issubclass: (_, [one, other]) => one instanceof Class && (other instanceof Tuple ? other.items : [other]).some((each) => each instanceof Class && one.isA(each)),
  type: (_, [value]) => typeOf(value),
  id: (_, [value]) => [...String(hash(value instanceof List || value instanceof Dict || value instanceof PySet ? repr(value) : value))].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 0x3fffffff, 0x2000),
  hash: (_, [value]) => [...String(hash(value))].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 0x3fffffff, 7),
  hex: digits('0x', 16),
  bin: digits('0b', 2),
  oct: digits('0o', 8),
  chr: (_, [code]) => (toInt(code) >= 0 && toInt(code) < 0x110000 ? String.fromCodePoint(toInt(code)) : raise('ValueError', 'chr() arg not in range(0x110000)')),
  ord: (_, [letter]) => {
    const letters = typeof letter === 'string' ? [...letter] : letter instanceof Bytes ? [...letter.text] : [];
    return letters.length === 1 ? (letters[0] as string).codePointAt(0) : raise('TypeError', `ord() expected a character, but string of length ${letters.length} found`);
  },
  repr: (_, [value]) => repr(value),
  format: (_, [value, spec = '']) => formatValue(value, spec),
  callable: (_, [value]) => value instanceof Func || value instanceof Native || value instanceof Bound || value instanceof Class || (value instanceof Obj && value.cls.find('__call__') !== undefined),
  iter: (vm, [value]) => (value instanceof Generator || (value instanceof Obj && value.cls.find('__iter__') !== undefined) ? (value instanceof Generator ? value : vm.callNow(vm.getAttribute(value, '__iter__'), [])) : iterate(vm, value)),
  next: (vm, [source, fallback]) => {
    const value = source instanceof Generator ? vm.advance(source) : source instanceof Iter ? source.next() : vm.callNow(vm.getAttribute(source, '__next__'), []);
    return value === STOP ? (fallback === undefined ? raise('StopIteration') : fallback) : value;
  },
  pow: (vm, [a, b, modulo]) => (modulo === undefined ? vm.binary('**', a, b) : vm.binary('%', vm.binary('**', a, b), modulo)),
  divmod: (vm, [a, b]) => new Tuple([vm.binary('//', a, b), vm.binary('%', a, b)]),
  getattr: (vm, [target, name, fallback]) => vm.findAttribute(target, name) ?? (fallback === undefined ? vm.getAttribute(target, name) : fallback),
  setattr: (vm, [target, name, value]) => void vm.setAttribute(target, name, value),
  hasattr: (vm, [target, name]) => vm.findAttribute(target, name) !== undefined,
  globals: (vm) => [...vm.globals].reduce((dict, [key, value]) => dict.set(key, value), new Dict()),
  dir: (vm, [target]) => {
    const names = target === undefined ? [...vm.globals.keys()] : target instanceof Module || target instanceof Class ? [...target.dict.keys()] : target instanceof Obj ? [...target.cls.dict.keys(), ...target.dict.keys()] : [];
    return new List(names.sort());
  },
  super: (_, [cls, self]) => new Super(cls, self),
  open: () => raise('OSError', 2),
};

export const BUILTINS = new Map<string, Value>([
  ...Object.entries(FUNCTIONS).map(([name, call]): [string, Value] => [name, new Native(name, call)]),
  ...Object.entries(TYPES),
  ...['property', 'staticmethod', 'classmethod'].map((name): [string, Value] => [name, wrapper(name)]),
  // Aynı baytlara bakan ikinci bir ad: kopya çıkarılmaz.
  ['memoryview', new Native('memoryview', (_, [bytes]) => bytes)],
]);

/* ------------------------------ yöntemler ------------------------------ */

type Methods = Record<string, NativeCall>;

const strip = (sides: 'both' | 'left' | 'right'): NativeCall => (_, [text, letters]) => {
  const drop = new Set(typeof letters === 'string' ? letters : ' \t\n\r\f\v');
  const all = [...(text as string)];
  let [from, to] = [0, all.length];
  if (sides !== 'right') while (from < to && drop.has(all[from] as string)) from++;
  if (sides !== 'left') while (to > from && drop.has(all[to - 1] as string)) to--;
  return all.slice(from, to).join('');
};

/** `"{} {ad:>5}".format(...)` */
function formatText(vm: PythonMachine, text: string, args: readonly Value[], keywords: Keywords): string {
  let auto = 0;
  return text.replace(/\{\{|\}\}|\{([^{}!:]*)(?:!([rs]))?(?::((?:[^{}]|\{[^{}]*\})*))?\}/g, (all, field: string | undefined, conv: string | undefined, spec: string | undefined) => {
    if (all === '{{') return '{';
    if (all === '}}') return '}';
    const [, head = '', path = ''] = /^([^.[]*)(.*)$/.exec(field ?? '') ?? [];
    let value: Value = head === '' ? args[auto++] : /^\d+$/.test(head) ? args[Number(head)] : keywords.get(head);
    if (value === undefined) return /^\d*$/.test(head) ? raise('IndexError', 'tuple index out of range') : raise('KeyError', head);
    for (const [, name, index] of path.matchAll(/\.(\w+)|\[([^\]]+)\]/g)) value = name !== undefined ? vm.getAttribute(value, name) : vm.getItem(value, /^\d+$/.test(index as string) ? Number(index) : index);
    const inner = (spec ?? '').replace(/\{([^{}]*)\}/g, (_, name: string) => str(name === '' ? args[auto++] : /^\d+$/.test(name) ? args[Number(name)] : keywords.get(name)));
    return formatValue(conv === 'r' ? repr(value) : conv === 's' ? str(value) : value, inner);
  });
}

const count = (text: string, part: string): number => (part === '' ? text.length + 1 : text.split(part).length - 1);
const starts = (text: string, wanted: Value, end: boolean): boolean => (wanted instanceof Tuple ? wanted.items : [wanted]).some((one: string) => (end ? text.endsWith(one) : text.startsWith(one)));
const find = (last: boolean, strict: boolean): NativeCall => (_, [text, part, from = 0, to]) => {
  const area = (text as string).slice(0, to === undefined ? undefined : toInt(to));
  const at = last ? area.lastIndexOf(part) : area.indexOf(part, toInt(from));
  return at < 0 && strict ? raise('ValueError', 'substring not found') : at;
};
const pad = (side: '<' | '>' | '^'): NativeCall => (_, [text, width, fill = ' ']) => formatValue(text, `${fill}${side}${toInt(width)}`);

const STR: Methods = {
  upper: (_, [text]) => text.toUpperCase(),
  lower: (_, [text]) => text.toLowerCase(),
  strip: strip('both'),
  lstrip: strip('left'),
  rstrip: strip('right'),
  split: (_, [text, mark = null, limit = -1]) => {
    if (mark === '') return raise('ValueError', 'empty separator');
    const most = toInt(limit);
    const parts = mark === null ? (text as string).trim().split(/\s+/).filter((part) => part !== '') : (text as string).split(mark);
    if (most < 0 || parts.length <= most + 1) return new List(parts);
    if (mark !== null) return new List([...parts.slice(0, most), parts.slice(most).join(mark)]);
    const kept = parts.slice(0, most);
    let rest = (text as string).trimStart();
    for (const part of kept) rest = rest.slice(part.length).trimStart();
    return new List([...kept, rest]);
  },
  rsplit: (_, [text, mark = null, limit = -1]) => {
    const parts = mark === null ? (text as string).trim().split(/\s+/) : (text as string).split(mark);
    const most = toInt(limit);
    if (most < 0 || parts.length <= most + 1) return new List(parts);
    return new List([parts.slice(0, parts.length - most).join(mark ?? ' '), ...parts.slice(parts.length - most)]);
  },
  splitlines: (_, [text]) => new List((text as string).replace(/\r?\n$/, '').split(/\r?\n/)),
  partition: (_, [text, mark]) => {
    const at = (text as string).indexOf(mark);
    return new Tuple(at < 0 ? [text, '', ''] : [text.slice(0, at), mark, text.slice(at + mark.length)]);
  },
  join: (vm, [mark, values]) => [...collect(vm, values)].map((value) => (typeof value === 'string' ? value : raise('TypeError', 'join expects a list of str/bytes objects consistent with self object'))).join(mark),
  replace: (_, [text, from, to, limit]) => {
    if (limit === undefined || toInt(limit) < 0) return (text as string).split(from).join(to);
    const parts = (text as string).split(from);
    const most = toInt(limit);
    return parts.length <= most + 1 ? parts.join(to) : [...parts.slice(0, most), parts.slice(most).join(from)].join(to);
  },
  find: find(false, false),
  rfind: find(true, false),
  index: find(false, true),
  rindex: find(true, true),
  count: (_, [text, part]) => count(text, part),
  startswith: (_, [text, wanted]) => starts(text, wanted, false),
  endswith: (_, [text, wanted]) => starts(text, wanted, true),
  isdigit: (_, [text]) => /^\d+$/.test(text),
  isalpha: (_, [text]) => /^\p{L}+$/u.test(text),
  isalnum: (_, [text]) => /^[\p{L}\d]+$/u.test(text),
  isspace: (_, [text]) => /^\s+$/.test(text),
  isupper: (_, [text]) => text !== text.toLowerCase() && text === text.toUpperCase(),
  islower: (_, [text]) => text !== text.toUpperCase() && text === text.toLowerCase(),
  center: pad('^'),
  ljust: pad('<'),
  rjust: pad('>'),
  zfill: (_, [text, width]) => (/^[-+]/.test(text) ? `${text[0]}${text.slice(1).padStart(toInt(width) - 1, '0')}` : text.padStart(toInt(width), '0')),
  encode: (_, [text]) => encode(text),
  format: (vm, [text, ...args], keywords) => formatText(vm, text, args, keywords),
};

const place = (at: Value, length: number): number => Math.max(0, Math.min(length, toInt(at) < 0 ? toInt(at) + length : toInt(at)));

const LIST: Methods = {
  append: (_, [list, value]) => void list.items.push(value),
  extend: (vm, [list, values]) => void list.items.push(...collect(vm, values)),
  insert: (_, [list, at, value]) => void list.items.splice(place(at, list.items.length), 0, value),
  pop: (_, [list, at = -1]) => {
    const { items } = list as List;
    if (items.length === 0) return raise('IndexError', 'pop from empty list');
    const where = toInt(at) < 0 ? toInt(at) + items.length : toInt(at);
    return where < 0 || where >= items.length ? raise('IndexError', 'pop index out of range') : items.splice(where, 1)[0];
  },
  remove: (_, [list, value]) => {
    const at = (list as List).items.findIndex((item) => equal(item, value));
    if (at < 0) raise('ValueError', 'object not in sequence');
    list.items.splice(at, 1);
    return null;
  },
  clear: (_, [list]) => void (list.items.length = 0),
  copy: (_, [list]) => new List([...list.items]),
  index: (_, [list, value]) => {
    const at = (list as List).items.findIndex((item) => equal(item, value));
    return at < 0 ? raise('ValueError', 'object not in sequence') : at;
  },
  count: (_, [list, value]) => (list as List).items.filter((item) => equal(item, value)).length,
  reverse: (_, [list]) => void list.items.reverse(),
  sort: (vm, [list], keywords) => void (list.items = sorted(vm, list.items, keywords)),
};

const DICT: Methods = {
  get: (_, [dict, key, fallback = null]) => dict.get(key) ?? fallback,
  keys: (_, [dict]) => new List([...(dict as Dict).map.values()].map(([key]) => key)),
  values: (_, [dict]) => new List([...(dict as Dict).map.values()].map(([, value]) => value)),
  items: (_, [dict]) => new List([...(dict as Dict).map.values()].map(([key, value]) => new Tuple([key, value]))),
  pop: (_, [dict, key, fallback]) => {
    const value = dict.get(key);
    if (value === undefined) return fallback === undefined ? raise('KeyError', key) : fallback;
    dict.delete(key);
    return value;
  },
  popitem: (_, [dict]) => {
    const last = [...(dict as Dict).map.values()].at(-1);
    if (last === undefined) return raise('KeyError', 'dictionary is empty');
    dict.delete(last[0]);
    return new Tuple(last);
  },
  setdefault: (_, [dict, key, value = null]) => dict.get(key) ?? (dict.set(key, value), value),
  update: (vm, [dict, other], keywords) => {
    if (other instanceof Dict) for (const [key, value] of other.map.values()) dict.set(key, value);
    else if (other !== undefined) {
      for (const pair of collect(vm, other)) {
        const [key, value] = [...collect(vm, pair)];
        dict.set(key, value);
      }
    }
    for (const [key, value] of keywords) dict.set(key, value);
    return null;
  },
  clear: (_, [dict]) => void dict.map.clear(),
  copy: (_, [dict]) => [...(dict as Dict).map.values()].reduce((made, [key, value]) => made.set(key, value), new Dict()),
};

const SET: Methods = {
  add: (_, [set, value]) => void set.map.set(hash(value), value),
  discard: (_, [set, value]) => void set.map.delete(hash(value)),
  remove: (_, [set, value]) => (set.map.delete(hash(value)) ? null : raise('KeyError', value)),
  clear: (_, [set]) => void set.map.clear(),
  copy: (_, [set]) => new PySet((set as PySet).map.values()),
  update: (vm, [set, other]) => {
    for (const value of collect(vm, other)) set.map.set(hash(value), value);
    return null;
  },
  pop: (_, [set]) => {
    const [first] = (set as PySet).map;
    if (first === undefined) return raise('KeyError', 'pop from an empty set');
    set.map.delete(first[0]);
    return first[1];
  },
  union: (vm, [set, other]) => new PySet([...set.map.values(), ...collect(vm, other)]),
  intersection: (vm, [set, other]) => vm.binary('&', set, new PySet(collect(vm, other))),
  difference: (vm, [set, other]) => vm.binary('-', set, new PySet(collect(vm, other))),
};

const BYTES: Methods = {
  decode: (_, [bytes]) => decode(bytes.data),
  append: (_, [bytes, value]) => void (bytes.data = Uint8Array.from([...bytes.data, toInt(value) & 0xff])),
  extend: (vm, [bytes, more]) => void (bytes.data = Uint8Array.from([...bytes.data, ...bytesOf(vm, more)])),
  hex: (_, [bytes, mark = '']) => Array.from((bytes as Bytes).data, (byte) => byte.toString(16).padStart(2, '0')).join(mark),
  find: (_, [bytes, part]) => (bytes as Bytes).text.indexOf(part.text),
  startswith: (_, [bytes, part]) => (bytes as Bytes).text.startsWith(part.text),
  endswith: (_, [bytes, part]) => (bytes as Bytes).text.endsWith(part.text),
  strip: (_, [bytes]) => Bytes.of((bytes as Bytes).text.replace(/^[\s\0]+|\s+$/g, '')),
  split: (_, [bytes, mark = null]) => new List((mark === null ? (bytes as Bytes).text.trim().split(/\s+/) : (bytes as Bytes).text.split(mark.text)).map((part) => Bytes.of(part))),
  replace: (_, [bytes, from, to]) => Bytes.of((bytes as Bytes).text.split(from.text).join(to.text)),
};

const NUMBER: Methods = {
  to_bytes: (_, [value, length = 1, order_ = 'big']) => {
    let rest = BigInt.asUintN(8 * toInt(length), BigInt(toInt(value)));
    const bytes: number[] = [];
    for (let at = 0; at < toInt(length); at++) {
      bytes.push(Number(rest & 0xffn));
      rest >>= 8n;
    }
    return new Bytes(Uint8Array.from(order_ === 'little' ? bytes : bytes.reverse()));
  },
  is_integer: (_, [value]) => Number.isInteger(toNumber(value)),
};

const GENERATOR: Methods = {
  send: (vm, [generator, value]) => {
    const next = vm.advance(generator, value);
    return next === STOP ? raise('StopIteration') : next;
  },
  __next__: (vm, [generator]) => {
    const next = vm.advance(generator);
    return next === STOP ? raise('StopIteration') : next;
  },
  close: (_, [generator]) => void (generator.state = 'done'),
};

const bind = (methods: Methods, target: Value, name: string): Value | undefined => {
  const call = Object.hasOwn(methods, name) ? methods[name] : undefined;
  return call === undefined ? undefined : new Bound(target, new Native(name, call));
};

/** Yerleşik türdeki bir değerin yöntemi ya da özelliği. */
export function builtinAttribute(target: Value, name: string): Value | undefined {
  if (typeof target === 'string') return bind(STR, target, name);
  if (target instanceof List) return bind(LIST, target, name);
  if (target instanceof Dict) return bind(DICT, target, name);
  if (target instanceof PySet) return bind(SET, target, name);
  if (target instanceof Bytes) return bind(BYTES, target, name);
  if (target instanceof Tuple) {
    const at = target.fields?.indexOf(name) ?? -1;
    return at >= 0 ? target.items[at] : name === 'count' || name === 'index' ? bind(LIST, target, name) : undefined;
  }
  if (target instanceof Generator) return bind(GENERATOR, target, name);
  if (target instanceof Range) return name === 'start' || name === 'stop' || name === 'step' ? target[name] : undefined;
  if (isNumber(target)) return bind(NUMBER, target, name);
  return undefined;
}

export { EXCEPTIONS };
