/** Donanıma dokunmayan hazır modüller: time, math, random, json, struct, collections, sys, gc ve benzerleri. */

import { Pending } from '../sketch/runtime.ts';
import { bytesOf, decode, truthy, TYPES } from './builtins.ts';
import { Bytes, Class, Dict, exceptionOf, Float, floatText, isInt, List, Native, Obj, raise, Raised, str, toInt, toNumber, Tuple, typeName } from './objects.ts';
import type { NativeCall, Value } from './objects.ts';
import { collect } from './vm.ts';
import type { PythonMachine } from './vm.ts';

export const functions = (table: Readonly<Record<string, NativeCall>>): Record<string, Value> => Object.fromEntries(Object.entries(table).map(([name, call]) => [name, new Native(name, call)]));

/** Yöntemleri JavaScript'te yazılmış sınıf; nesnenin verisi `native` alanındadır. */
export function nativeClass(name: string, make: (vm: PythonMachine, self: Obj, args: Value[], keywords: ReadonlyMap<string, Value>) => unknown, members: Readonly<Record<string, NativeCall>>, constants: Readonly<Record<string, Value>> = {}): Class {
  const start = new Native('__init__', (vm, [self, ...args], keywords) => settle(make(vm, self, args, keywords), null));
  return new Class(name, [], new Map<string, Value>([['__init__', start], ...Object.entries(functions(members)), ...Object.entries(constants)]), (vm, [cls, ...args], keywords) => {
    const self = new Obj(cls);
    return settle(make(vm, self, args, keywords), self);
  });
}

/** Bekleyen işler bitince `self`i verir. */
const settle = (value: unknown, self: Obj | null): unknown => (value instanceof Pending ? new Pending(value.wait, (met) => settle(value.resume(met), self)) : self);

const MS = 1e9;

/** Programı `ps` kadar bekletir. */
export const pause = (vm: PythonMachine, ps: number): unknown => (ps <= 0 ? null : new Pending({ until: vm.time + ps }, () => null));

/** Kartın saati: ağ ya da pil olmadığından her açılışta aynı andan başlar. */
export const BOOT = Date.UTC(2025, 0, 1, 9, 0, 0);
const PERIOD = 2 ** 30;

const calendar = (seconds: number): Tuple => {
  const date = new Date(seconds * 1000);
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  return new Tuple([date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), (date.getUTCDay() + 6) % 7, Math.floor((date.getTime() - start) / 86400e3) + 1]);
};
const now = (vm: PythonMachine): number => Math.floor(BOOT / 1000 + (vm.time - vm.epoch) / 1e12);

const TIME = (): Record<string, Value> =>
  functions({
    sleep: (vm, [seconds]) => pause(vm, toNumber(seconds) * 1000 * MS),
    sleep_ms: (vm, [ms]) => pause(vm, toInt(ms) * MS),
    sleep_us: (vm, [us]) => pause(vm, toInt(us) * 1e6),
    ticks_ms: (vm) => Math.floor((vm.time - vm.epoch) / MS) % PERIOD,
    ticks_us: (vm) => vm.micros % PERIOD,
    ticks_cpu: (vm) => vm.micros % PERIOD,
    ticks_diff: (_, [a, b]) => ((((toInt(a) - toInt(b)) % PERIOD) + PERIOD + PERIOD / 2) % PERIOD) - PERIOD / 2,
    ticks_add: (_, [a, b]) => (((toInt(a) + toInt(b)) % PERIOD) + PERIOD) % PERIOD,
    time: (vm) => now(vm),
    time_ns: (vm) => BigInt(now(vm)) * 1_000_000_000n,
    localtime: (vm, [seconds = null]) => calendar(seconds === null ? now(vm) : toInt(seconds)),
    gmtime: (vm, [seconds = null]) => calendar(seconds === null ? now(vm) : toInt(seconds)),
    mktime: (_, [fields]) => {
      const [year, month, day, hour, minute, second] = (fields as Tuple).items.map(toInt) as [number, number, number, number, number, number];
      return Date.UTC(year, month - 1, day, hour, minute, second) / 1000;
    },
  });

const one = (compute: (value: number) => number): NativeCall => (_, [value]) => {
  const result = compute(toNumber(value));
  return Number.isNaN(result) && !Number.isNaN(toNumber(value)) ? raise('ValueError', 'math domain error') : new Float(result);
};

const MATH = (): Record<string, Value> => ({
  pi: new Float(Math.PI),
  e: new Float(Math.E),
  tau: new Float(2 * Math.PI),
  inf: new Float(Infinity),
  nan: new Float(Number.NaN),
  ...functions({
    ...Object.fromEntries((['sqrt', 'exp', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'log2', 'log10', 'expm1', 'cbrt'] as const).map((name) => [name, one(Math[name])])),
    log: (_, [value, base]) => (toNumber(value) <= 0 ? raise('ValueError', 'math domain error') : new Float(Math.log(toNumber(value)) / (base === undefined ? 1 : Math.log(toNumber(base))))),
    floor: (_, [value]) => Math.floor(toNumber(value)),
    ceil: (_, [value]) => Math.ceil(toNumber(value)),
    trunc: (_, [value]) => Math.trunc(toNumber(value)),
    fabs: one(Math.abs),
    pow: (_, [a, b]) => new Float(toNumber(a) ** toNumber(b)),
    atan2: (_, [a, b]) => new Float(Math.atan2(toNumber(a), toNumber(b))),
    hypot: (_, [a, b]) => new Float(Math.hypot(toNumber(a), toNumber(b))),
    fmod: (_, [a, b]) => new Float(toNumber(a) % toNumber(b)),
    radians: one((value) => (value * Math.PI) / 180),
    degrees: one((value) => (value * 180) / Math.PI),
    isnan: (_, [value]) => Number.isNaN(toNumber(value)),
    isinf: (_, [value]) => Math.abs(toNumber(value)) === Infinity,
    isfinite: (_, [value]) => Number.isFinite(toNumber(value)),
    copysign: (_, [a, b]) => new Float(Math.abs(toNumber(a)) * (toNumber(b) < 0 || Object.is(toNumber(b), -0) ? -1 : 1)),
  }),
});

/** 0 … 1: her açılışta aynı sırayı veren sözde rastgele sayı. */
export function chance(vm: PythonMachine): number {
  vm.seed = (Math.imul(vm.seed, 1664525) + 1013904223) >>> 0;
  let value = vm.seed;
  value = Math.imul(value ^ (value >>> 15), 0x2c1b3c6d);
  value = Math.imul(value ^ (value >>> 12), 0x297a2d39);
  return ((value ^ (value >>> 15)) >>> 0) / 2 ** 32;
}
const between = (vm: PythonMachine, low: number, high: number): number => (high < low ? raise('ValueError') : low + Math.floor(chance(vm) * (high - low + 1)));

const RANDOM = (): Record<string, Value> =>
  functions({
    random: (vm) => new Float(chance(vm)),
    uniform: (vm, [a, b]) => new Float(toNumber(a) + (toNumber(b) - toNumber(a)) * chance(vm)),
    randint: (vm, [a, b]) => between(vm, toInt(a), toInt(b)),
    randrange: (vm, [a, b, step = 1]) => {
      const [low, high] = b === undefined ? [0, toInt(a)] : [toInt(a), toInt(b)];
      const size = Math.ceil((high - low) / toInt(step));
      return size <= 0 ? raise('ValueError') : low + toInt(step) * between(vm, 0, size - 1);
    },
    choice: (vm, [values]) => {
      const items = [...collect(vm, values)];
      return items.length === 0 ? raise('IndexError', 'index out of range') : items[between(vm, 0, items.length - 1)];
    },
    getrandbits: (vm, [bits]) => Math.floor(chance(vm) * 2 ** toInt(bits)),
    seed: (vm, [value = 1]) => void (vm.seed = value === null ? 1 : Math.floor(toNumber(value)) >>> 0),
  });

function toJson(value: Value): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (isInt(value)) return String(value);
  if (value instanceof Float) return floatText(value.v);
  if (typeof value === 'string') return JSON.stringify(value);
  if (value instanceof List || value instanceof Tuple) return `[${value.items.map(toJson).join(', ')}]`;
  if (value instanceof Dict) return `{${[...value.map.values()].map(([key, item]) => `${JSON.stringify(typeof key === 'string' ? key : str(key))}: ${toJson(item)}`).join(', ')}}`;
  return raise('TypeError', `object of type '${typeName(value)}' isn't JSON serializable`);
}

function fromJson(text: string): Value {
  // Kesirli yazılmış sayı kesirli kalır: 21.0 → float.
  let at = 0;
  const fail = (): never => raise('ValueError', 'syntax error in JSON');
  const space = (): void => {
    while (/\s/.test(text[at] ?? '')) at++;
  };
  const value = (): Value => {
    space();
    const letter = text[at];
    if (letter === '{') {
      const dict = new Dict();
      at++;
      for (space(); text[at] !== '}'; space()) {
        const key = value();
        space();
        if (typeof key !== 'string' || text[at++] !== ':') fail();
        dict.set(key, value());
        space();
        if (text[at] === ',') at++;
        else if (text[at] !== '}') fail();
      }
      at++;
      return dict;
    }
    if (letter === '[') {
      const items: Value[] = [];
      at++;
      for (space(); text[at] !== ']'; space()) {
        items.push(value());
        space();
        if (text[at] === ',') at++;
        else if (text[at] !== ']') fail();
      }
      at++;
      return new List(items);
    }
    const token = /^(?:"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|null)/.exec(text.slice(at))?.[0];
    if (token === undefined) return fail();
    at += token.length;
    if (token.startsWith('"')) return JSON.parse(token) as string;
    if (token === 'null') return null;
    if (token === 'true' || token === 'false') return token === 'true';
    return /[.eE]/.test(token) ? new Float(Number(token)) : Number(token);
  };
  const result = value();
  space();
  return at < text.length ? fail() : result;
}

export const jsonOf = fromJson;

/** struct biçimindeki her harfin boyu ve okunuşu. */
const SIZES: Readonly<Record<string, number>> = { x: 1, b: 1, B: 1, '?': 1, c: 1, h: 2, H: 2, i: 4, I: 4, l: 4, L: 4, q: 8, Q: 8, f: 4, d: 8, s: 1 };
function layout(format: string): { little: boolean; fields: { type: string; count: number }[]; size: number } {
  const order = /^[<>!=@]/.exec(format)?.[0];
  const fields = [...format.slice(order === undefined ? 0 : 1).matchAll(/(\d*)([xbB?chHiIlLqQfds])/g)].flatMap(([, count, type]) => {
    const times = count === '' ? 1 : Number(count);
    return type === 's' ? [{ type, count: times }] : Array.from({ length: times }, () => ({ type: type as string, count: 1 }));
  });
  // Hizalama yalnız '@' (öntanımlı) düzeninde vardır.
  let size = 0;
  for (const { type, count } of fields) {
    if (order === undefined || order === '@') size = Math.ceil(size / (SIZES[type] as number)) * (SIZES[type] as number);
    size += (SIZES[type] as number) * count;
  }
  return { little: order !== '>' && order !== '!', fields, size };
}
const walk = (format: string, visit: (type: string, count: number, at: number, little: boolean) => void): void => {
  const { fields, little } = layout(format);
  const aligned = !/^[<>!=]/.test(format);
  let at = 0;
  for (const { type, count } of fields) {
    const size = SIZES[type] as number;
    if (aligned) at = Math.ceil(at / size) * size;
    visit(type, count, at, little);
    at += size * count;
  }
};
const GETTERS = { b: 'getInt8', B: 'getUint8', h: 'getInt16', H: 'getUint16', i: 'getInt32', I: 'getUint32', l: 'getInt32', L: 'getUint32', f: 'getFloat32', d: 'getFloat64' } as const;
const SETTERS = { b: 'setInt8', B: 'setUint8', h: 'setInt16', H: 'setUint16', i: 'setInt32', I: 'setUint32', l: 'setInt32', L: 'setUint32', f: 'setFloat32', d: 'setFloat64' } as const;

function unpack(format: string, data: Uint8Array): Tuple {
  if (layout(format).size > data.length) return raise('ValueError', 'buffer too small');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const values: Value[] = [];
  walk(format, (type, count, at, little) => {
    if (type === 'x') return;
    if (type === 's') values.push(new Bytes(data.slice(at, at + count)));
    else if (type === 'c') values.push(new Bytes(data.slice(at, at + 1)));
    else if (type === '?') values.push(data[at] !== 0);
    else if (type === 'q' || type === 'Q') {
      const wide = type === 'q' ? view.getBigInt64(at, little) : view.getBigUint64(at, little);
      values.push(Number.isSafeInteger(Number(wide)) ? Number(wide) : wide);
    } else {
      const number = view[GETTERS[type as keyof typeof GETTERS]](at, little);
      values.push(type === 'f' || type === 'd' ? new Float(number) : number);
    }
  });
  return new Tuple(values);
}

function pack(vm: PythonMachine, format: string, values: readonly Value[]): Uint8Array {
  const data = new Uint8Array(layout(format).size);
  const view = new DataView(data.buffer);
  let used = 0;
  walk(format, (type, count, at, little) => {
    if (type === 'x') return;
    const value = values[used++];
    if (value === undefined) raise('ValueError', 'not enough arguments to pack');
    if (type === 's' || type === 'c') data.set(bytesOf(vm, value).slice(0, count), at);
    else if (type === '?') data[at] = truthy(vm, value) ? 1 : 0;
    else if (type === 'q' || type === 'Q') view.setBigInt64(at, BigInt.asIntN(64, BigInt(toInt(value))), little);
    else view[SETTERS[type as keyof typeof SETTERS]](at, type === 'f' || type === 'd' ? toNumber(value) : toInt(value), little);
  });
  return data;
}

const STRUCT = (): Record<string, Value> =>
  functions({
    calcsize: (_, [format]) => layout(format).size,
    pack: (vm, [format, ...values]) => new Bytes(pack(vm, format, values)),
    pack_into: (vm, [format, target, offset, ...values]) => void (target as Bytes).data.set(pack(vm, format, values), toInt(offset)),
    unpack: (vm, [format, data]) => unpack(format, bytesOf(vm, data)),
    unpack_from: (vm, [format, data, offset = 0]) => unpack(format, bytesOf(vm, data).slice(toInt(offset))),
  });

const deque = (): Class =>
  nativeClass('deque', (vm, self, [values = new Tuple([]), size = 1e9]) => {
    self.native = { items: [...collect(vm, values)], size: toInt(size) };
  }, {
    append: (_, [self, value]) => {
      const { items, size } = self.native as { items: Value[]; size: number };
      items.push(value);
      if (items.length > size) items.shift();
      return null;
    },
    appendleft: (_, [self, value]) => void self.native.items.unshift(value),
    popleft: (_, [self]) => (self.native.items.length === 0 ? raise('IndexError', 'empty') : self.native.items.shift()),
    pop: (_, [self]) => (self.native.items.length === 0 ? raise('IndexError', 'empty') : self.native.items.pop()),
    __len__: (_, [self]) => self.native.items.length,
    __iter__: (_, [self]) => new List([...self.native.items]),
    __getitem__: (vm, [self, at]) => vm.getItem(new List(self.native.items), at),
  });

const COLLECTIONS = (): Record<string, Value> => ({
  deque: deque(),
  // MicroPython sözlükleri de öğelerin sırasını korur.
  OrderedDict: TYPES.dict,
  ...functions({
    namedtuple: (vm, [name, fields]) => {
      const names = typeof fields === 'string' ? fields.split(/[\s,]+/).filter(Boolean) : ([...collect(vm, fields)] as string[]);
      return new Native(name, (_, args, keywords) => {
        const values = names.map((field, at) => args[at] ?? keywords.get(field) ?? raise('TypeError', `function missing required positional argument '${field}'`));
        return new Tuple(values, names, name);
      });
    },
  }),
});
const nothing: NativeCall = () => null;

/** Modülü kuran işlevler; `u` ile başlayan eski adlar aynı modüldür. */
export const PLAIN_MODULES: Readonly<Record<string, (vm: PythonMachine) => Record<string, Value>>> = {
  time: TIME,
  math: MATH,
  random: RANDOM,
  json: () =>
    functions({
      dumps: (_, [value]) => toJson(value),
      loads: (_, [text]) => fromJson(text instanceof Bytes ? decode(text.data) : text),
    }),
  struct: STRUCT,
  collections: COLLECTIONS,
  binascii: () =>
    functions({
      hexlify: (vm, [data, mark = '']) => Bytes.of(Array.from(bytesOf(vm, data), (byte) => byte.toString(16).padStart(2, '0')).join(mark instanceof Bytes ? mark.text : mark)),
      unhexlify: (vm, [text]) => new Bytes(Uint8Array.from(new TextDecoder().decode(bytesOf(vm, text)).match(/../g) ?? [], (pair) => parseInt(pair, 16))),
    }),
  gc: () => functions({ collect: nothing, enable: nothing, disable: nothing, mem_free: () => 150_000, mem_alloc: () => 40_000, threshold: nothing }),
  micropython: () => ({ ...functions({ const: (_, [value]) => value, native: (_, [fn]) => fn, viper: (_, [fn]) => fn, alloc_emergency_exception_buf: nothing, mem_info: nothing, schedule: (vm, [fn, value]) => void vm.callNow(fn, [value]) }) }),
  sys: () => ({
    version: '3.4.0; MicroPython v1.24.1 (Arc Labs)',
    implementation: new Tuple(['micropython', new Tuple([1, 24, 1, ''])], ['name', 'version'], 'implementation'),
    path: new List(['', '/lib']),
    modules: new Dict(),
    maxsize: 2147483647,
    byteorder: 'little',
    ...functions({
      exit: (_, args) => {
        throw new Raised(exceptionOf('SystemExit', ...args));
      },
      print_exception: (vm, [error]) => vm.output(`${(error as Obj).cls.name}: ${str(error)}\n`),
    }),
  }),
  errno: () => ({ EPERM: 1, ENOENT: 2, EIO: 5, EAGAIN: 11, ENODEV: 19, EINVAL: 22, ETIMEDOUT: 110 }),
};
