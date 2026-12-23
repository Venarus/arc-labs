/**
 * Yorumlayıcının tür dizgesi. Bellek "göz"lerden oluşur: her sayı, işaretçi, metin ya da nesne tutacağı
 * bir göz kaplar; dizi ve yapılar art arda gözlerdir. Bayt boyutları (sizeof) gerçek karttaki gibidir.
 */

import type { Expr, FunctionDecl, VariableDecl } from './ast.ts';

/** Mimarinin C++ tür boyutları. */
export interface Architecture {
  readonly intSize: 2 | 4;
  readonly pointerSize: 2 | 4;
  /** AVR'de double, float ile aynıdır. */
  readonly doubleSize: 4 | 8;
}

export interface Field {
  readonly name: string;
  readonly type: Type;
  readonly init: Expr | null;
  /** Yapı içindeki göz konumu; yerleşim hesaplanınca dolar. */
  offset: number;
}

export interface StructDef {
  readonly name: string;
  base: StructDef | null;
  readonly fields: Field[];
  readonly statics: Map<string, VariableDecl>;
  readonly methods: Map<string, FunctionDecl[]>;
  readonly constructors: FunctionDecl[];
  destructor: FunctionDecl | null;
  readonly types: Map<string, Type>;
  /** Sanal işlevler: sıra numarası → bu sınıftaki karşılığı. */
  virtuals: FunctionDecl[];
  defined: boolean;
  slots: number;
  bytes: number;
  laidOut: boolean;
  /** Sanal işlev tablosundaki sınıf numarası (yalnızca sanal işlevi olan sınıflar). */
  classId: number;
}

export type Type =
  | { readonly kind: 'void' }
  | { readonly kind: 'bool' }
  | { readonly kind: 'int'; readonly size: 1 | 2 | 4 | 8; readonly signed: boolean; readonly char?: boolean; readonly name?: string }
  | { readonly kind: 'float'; readonly size: 4 | 8 }
  /** Arduino String: bir gözde tutulan bayt dizesi. */
  | { readonly kind: 'string' }
  | { readonly kind: 'struct'; readonly def: StructDef }
  | { readonly kind: 'ptr'; readonly to: Type }
  | { readonly kind: 'ref'; readonly to: Type; readonly constant: boolean }
  | { readonly kind: 'arr'; readonly of: Type; count: number; readonly countExpr: Expr | null }
  | { readonly kind: 'fn'; readonly ret: Type; readonly params: readonly Type[] }
  /** Kitaplık bildirimlerinde "her türden değer". */
  | { readonly kind: 'any' }
  /** Kitaplık nesnesinin JavaScript karşılığını tutan göz. */
  | { readonly kind: 'handle' }
  | { readonly kind: 'auto' };

export type IntType = Extract<Type, { kind: 'int' }>;
export type ArrayType = Extract<Type, { kind: 'arr' }>;

export const VOID: Type = { kind: 'void' };
export const BOOL: Type = { kind: 'bool' };
export const STRING: Type = { kind: 'string' };
export const ANY: Type = { kind: 'any' };
export const HANDLE: Type = { kind: 'handle' };
export const AUTO: Type = { kind: 'auto' };
export const CHAR: Type = { kind: 'int', size: 1, signed: true, char: true };
export const FLOAT: Type = { kind: 'float', size: 4 };

export const int = (size: 1 | 2 | 4 | 8, signed: boolean, name?: string): Type => ({ kind: 'int', size, signed, ...(name === undefined ? {} : { name }) });
export const pointer = (to: Type): Type => ({ kind: 'ptr', to });
export const array = (of: Type, count: number, countExpr: Expr | null = null): ArrayType => ({ kind: 'arr', of, count, countExpr });

export function newStruct(name: string): StructDef {
  return {
    name, base: null, fields: [], statics: new Map(), methods: new Map(), constructors: [], destructor: null, types: new Map(), virtuals: [],
    defined: false, slots: 0, bytes: 0, laidOut: false, classId: -1,
  };
}

export const isInteger = (type: Type): boolean => type.kind === 'int' || type.kind === 'bool';
export const isNumeric = (type: Type): boolean => isInteger(type) || type.kind === 'float';
export const isPointer = (type: Type): boolean => type.kind === 'ptr' || type.kind === 'arr' || type.kind === 'fn';
/** Değeri tek göze sığan tür. */
export const isScalar = (type: Type): boolean => type.kind !== 'struct' && type.kind !== 'arr';
/** İç içe dizilerin en içteki öge türü. */
export const elementOf = (type: Type): Type => (type.kind === 'arr' ? elementOf(type.of) : type);
export const isByte = (type: Type): boolean => type.kind === 'bool' || (type.kind === 'int' && type.size === 1);

export function slotsOf(type: Type): number {
  if (type.kind === 'arr') return type.count * slotsOf(type.of);
  return type.kind === 'struct' ? type.def.slots : 1;
}

export function sizeOf(type: Type, arch: Architecture): number {
  switch (type.kind) {
    case 'bool': return 1;
    case 'int':
    case 'float': return type.size;
    case 'arr': return type.count * sizeOf(type.of, arch);
    case 'struct': return Math.max(1, type.def.bytes);
    case 'string': return arch.pointerSize * 3;
    case 'ref': return sizeOf(type.to, arch);
    case 'void': return 1;
    default: return arch.pointerSize;
  }
}

export function sameType(a: Type, b: Type): boolean {
  if (a === b) return true;
  if (a.kind === 'int' && b.kind === 'int') return a.size === b.size && a.signed === b.signed && (a.char ?? false) === (b.char ?? false);
  if (a.kind === 'float' && b.kind === 'float') return a.size === b.size;
  if (a.kind === 'struct' && b.kind === 'struct') return a.def === b.def;
  if (a.kind === 'ptr' && b.kind === 'ptr') return sameType(a.to, b.to);
  if (a.kind === 'ref' && b.kind === 'ref') return sameType(a.to, b.to);
  if (a.kind === 'arr' && b.kind === 'arr') return sameType(a.of, b.of);
  if (a.kind === 'fn' && b.kind === 'fn') return sameType(a.ret, b.ret) && a.params.length === b.params.length && a.params.every((p, i) => sameType(p, b.params[i] as Type));
  return a.kind === b.kind && !['int', 'float', 'struct', 'ptr', 'ref', 'arr', 'fn'].includes(a.kind);
}

/** `def`, `base` ile aynı ya da ondan türemiş mi. */
export function derivesFrom(def: StructDef, base: StructDef): boolean {
  for (let at: StructDef | null = def; at !== null; at = at.base) if (at === base) return true;
  return false;
}

/** Hata iletilerinde kullanılan tür adı. */
export function typeName(type: Type): string {
  switch (type.kind) {
    case 'int': {
      if (type.name !== undefined) return type.name;
      if (type.char === true) return 'char';
      return `${type.signed ? '' : 'u'}int${type.size * 8}_t`;
    }
    case 'float': return type.size === 4 ? 'float' : 'double';
    case 'string': return 'String';
    case 'struct': return type.def.name;
    case 'ptr': return type.to.kind === 'fn' ? `${typeName(type.to.ret)} (*)(${type.to.params.map(typeName).join(', ')})` : `${typeName(type.to)}*`;
    case 'ref': return `${typeName(type.to)}&`;
    case 'arr': return `${typeName(type.of)}[${type.count >= 0 ? type.count : ''}]`;
    case 'fn': return `${typeName(type.ret)}(${type.params.map(typeName).join(', ')})`;
    default: return type.kind;
  }
}

/** Sayının türe dönüşürken geçtiği kırpma (VM'deki W… işlemlerinin sabit karşılığı). */
export function wrapNumber(value: number, type: Type): number {
  if (type.kind === 'bool') return value === 0 ? 0 : 1;
  if (type.kind === 'float') return type.size === 4 ? Math.fround(value) : value;
  if (type.kind !== 'int') return value;
  const whole = Number.isFinite(value) ? Math.trunc(value) : 0;
  switch (type.size) {
    case 1: return type.signed ? (whole << 24) >> 24 : whole & 0xff;
    case 2: return type.signed ? (whole << 16) >> 16 : whole & 0xffff;
    case 4: return type.signed ? whole | 0 : whole >>> 0;
    default: {
      if (type.signed ? Math.abs(whole) <= Number.MAX_SAFE_INTEGER : whole >= 0) return whole;
      return Number(type.signed ? BigInt.asIntN(64, BigInt(whole)) : BigInt.asUintN(64, BigInt(whole)));
    }
  }
}
