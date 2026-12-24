/**
 * Sözdizimi ağacından yığın makinesinin komutlarına.
 *
 * Önce her işlevin hangi adlara değer verdiği ve hangilerini dışından aldığı bulunur; içteki işlevlerin
 * kullandığı yerel değişkenler "hücre"de tutulur. Sonra komutlar üretilir. Kapsamı ayrı olan liste anlatımları
 * kendi adsız işlevleridir.
 */

import { SketchError } from '../sketch/lexer.ts';
import { Bytes, Float } from './objects.ts';
import type { Value } from './objects.ts';
import type { Argument, Clause, Expr, Param, Stmt } from './parser.ts';

export const OP = {
  CONST: 0, LOCAL: 1, SET_LOCAL: 2, DEL_LOCAL: 3, CELL: 4, SET_CELL: 5, GLOBAL: 6, SET_GLOBAL: 7, DEL_GLOBAL: 8, NAME: 9, SET_NAME: 10,
  POP: 11, DUP: 12, DUP2: 13, SWAP: 14, LIFT: 15,
  BINARY: 16, UNARY: 17, COMPARE: 18, NOT: 19,
  JUMP: 20, IF_FALSE: 21, IF_TRUE: 22, FALSE_KEEP: 23, TRUE_KEEP: 24,
  ATTR: 25, SET_ATTR: 26, DEL_ATTR: 27, ITEM: 28, SET_ITEM: 29, DEL_ITEM: 30,
  LIST: 31, TUPLE: 32, SET: 33, DICT: 34, SLICE: 35, SPREAD: 36,
  CALL: 37, FUNCTION: 38, CLASS: 39, RETURN: 40, YIELD: 41,
  ITER: 42, NEXT: 43, UNPACK: 44,
  TRY: 45, END_TRY: 46, HANDLE: 47, MATCHES: 48, RAISE: 49, RERAISE: 50, UNHANDLE: 51,
  IMPORT: 52, FROM: 53, STAR: 54, FORMAT: 55, JOIN: 56, APPEND: 57, ENTER: 58, EXIT: 59, SUPER: 60, INPLACE: 61,
} as const;

export interface Code {
  readonly name: string;
  /** Kullanıcı programında boş, hazır modüllerde modülün adı. */
  readonly file: string;
  readonly ops: number[];
  readonly args: number[];
  readonly lines: number[];
  /** Bir deyimin ilk komutu: adım adım ilerlemede durulan yer. */
  readonly starts: boolean[];
  readonly consts: Value[];
  readonly names: string[];
  readonly slots: string[];
  /** Adıyla ya da sırasıyla verilebilen, ardından yalnız adıyla verilen değişkenler. */
  readonly positional: readonly string[];
  readonly keywordOnly: readonly string[];
  readonly star: number;
  readonly starStar: number;
  /** Hücrede tutulan yerel değişkenler ve dıştan gelen hücrelerin yerleri. */
  readonly cells: readonly number[];
  readonly frees: readonly number[];
  readonly generator: boolean;
}

export interface CallShape {
  /** Adsız değerlerin sayısı; ardından adlılar gelir. */
  readonly count: number;
  readonly names: readonly string[];
  /** Yıldızlı çağrıda her değerin türü: 0 değer, 1 *dizi, 2 **sözlük, metin: adı. */
  readonly kinds: readonly (0 | 1 | 2 | string)[] | null;
}

export interface FunctionShape {
  readonly code: Code;
  readonly defaults: number;
  readonly keywordDefaults: readonly string[];
  /** Hücrelerin, işlevi kuran çerçevedeki yerleri. */
  readonly sources: readonly number[];
}

export interface ClassShape extends FunctionShape {
  readonly name: string;
  readonly bases: number;
}

type FunctionNode = Extract<Stmt, { k: 'def' | 'class' }> | Extract<Expr, { k: 'lambda' | 'comp' }>;

class Scope {
  readonly assigned = new Set<string>();
  readonly globals = new Set<string>();
  readonly nonlocals = new Set<string>();
  readonly used = new Set<string>();
  readonly captured = new Set<string>();
  readonly frees = new Set<string>();
  readonly children: Scope[] = [];
  yields = false;
  readonly kind: 'module' | 'function' | 'class';
  readonly parent: Scope | null;
  constructor(kind: 'module' | 'function' | 'class', parent: Scope | null) {
    this.kind = kind;
    this.parent = parent;
    parent?.children.push(this);
  }
  owns(name: string): boolean {
    return this.assigned.has(name) && !this.globals.has(name) && !this.nonlocals.has(name);
  }
}

const problem = (text: string, line: number): never => {
  throw new SketchError(text, { file: '', line, column: 1 });
};

/** Adların kapsamı. */
class Scopes {
  readonly of = new Map<FunctionNode, Scope>();

  module(body: readonly Stmt[]): Scope {
    const scope = new Scope('module', null);
    this.block(body, scope);
    this.settle(scope);
    return scope;
  }

  /** Dıştaki işlevlerden alınan adlar, aradaki bütün kapsamlardan geçirilir. */
  private settle(scope: Scope): void {
    for (const name of [...scope.used, ...scope.nonlocals]) {
      if (scope.kind === 'module' || scope.globals.has(name) || scope.owns(name)) continue;
      const between: Scope[] = [scope];
      for (let outer = scope.parent; outer !== null; outer = outer.parent) {
        if (outer.kind === 'function' && outer.owns(name)) {
          outer.captured.add(name);
          for (const inner of between) inner.frees.add(name);
          break;
        }
        between.push(outer);
      }
    }
    for (const child of scope.children) this.settle(child);
  }

  private params(params: readonly Param[], scope: Scope, outer: Scope): void {
    for (const { name, value } of params) {
      scope.assigned.add(name);
      if (value !== null) this.expr(value, outer);
    }
  }

  private block(body: readonly Stmt[], scope: Scope): void {
    for (const statement of body) this.statement(statement, scope);
  }

  private statement(s: Stmt, scope: Scope): void {
    const visit = (...list: (Expr | null)[]): void => list.forEach((e) => e !== null && this.expr(e, scope));
    switch (s.k) {
      case 'expr':
        return visit(s.e);
      case 'assign':
        visit(s.value);
        return s.targets.forEach((target) => this.target(target, scope));
      case 'aug':
        visit(s.value, s.target);
        return this.target(s.target, scope);
      case 'if':
      case 'while':
        visit(s.test);
        this.block(s.body, scope);
        return this.block(s.other, scope);
      case 'for':
        visit(s.iter);
        this.target(s.target, scope);
        this.block(s.body, scope);
        return this.block(s.other, scope);
      case 'def': {
        visit(...s.decorators);
        scope.assigned.add(s.name);
        const inner = new Scope('function', scope);
        this.of.set(s, inner);
        this.params(s.params, inner, scope);
        return this.block(s.body, inner);
      }
      case 'class': {
        visit(...s.decorators, ...s.bases);
        scope.assigned.add(s.name);
        const inner = new Scope('class', scope);
        this.of.set(s, inner);
        return this.block(s.body, inner);
      }
      case 'return':
      case 'raise':
        return visit(s.e);
      case 'import':
        return s.names.forEach(({ module, as }) => scope.assigned.add(as ?? (module.split('.')[0] as string)));
      case 'from':
        return s.names.forEach(({ name, as }) => name !== '*' && scope.assigned.add(as ?? name));
      case 'global':
      case 'nonlocal':
        return s.names.forEach((name) => (s.k === 'global' ? scope.globals : scope.nonlocals).add(name));
      case 'del':
        return s.targets.forEach((target) => this.target(target, scope));
      case 'try':
        this.block(s.body, scope);
        for (const handler of s.handlers) {
          visit(handler.type);
          if (handler.name !== null) scope.assigned.add(handler.name);
          this.block(handler.body, scope);
        }
        this.block(s.other, scope);
        return this.block(s.last, scope);
      case 'with':
        for (const { e, target } of s.items) {
          visit(e);
          if (target !== null) this.target(target, scope);
        }
        return this.block(s.body, scope);
      case 'assert':
        return visit(s.test, s.message);
      default:
    }
  }

  private target(e: Expr, scope: Scope): void {
    if (e.k === 'name') scope.assigned.add(e.id);
    else if (e.k === 'tuple' || e.k === 'list') e.items.forEach((item) => this.target(item, scope));
    else if (e.k === 'star') this.target(e.e, scope);
    else this.expr(e, scope);
  }

  private expr(e: Expr, scope: Scope): void {
    const visit = (...list: (Expr | null)[]): void => list.forEach((item) => item !== null && this.expr(item, scope));
    switch (e.k) {
      case 'name':
        scope.used.add(e.id);
        return;
      case 'fstr':
        return e.parts.forEach((part) => typeof part !== 'string' && visit(part.e, part.spec));
      case 'list':
      case 'tuple':
      case 'set':
      case 'bool':
        return visit(...e.items);
      case 'dict':
        return visit(...e.keys, ...e.values);
      case 'bin':
        return visit(e.l, e.r);
      case 'un':
      case 'star':
        return visit(e.e);
      case 'yield':
        scope.yields = true;
        return visit(e.e);
      case 'cmp':
        return visit(e.l, ...e.rs);
      case 'cond':
        return visit(e.test, e.a, e.b);
      case 'lambda': {
        const inner = new Scope('function', scope);
        this.of.set(e, inner);
        this.params(e.params, inner, scope);
        return this.expr(e.body, inner);
      }
      case 'comp': {
        // İlk dizi dışarıda hesaplanır, gerisi kendi kapsamındadır.
        const inner = new Scope('function', scope);
        this.of.set(e, inner);
        inner.assigned.add('.0');
        if (e.type === 'gen') inner.yields = true;
        e.clauses.forEach((clause, index) => {
          this.expr(clause.iter, index === 0 ? scope : inner);
          this.target(clause.target, inner);
          clause.ifs.forEach((test) => this.expr(test, inner));
        });
        this.expr(e.element, inner);
        if (e.value !== null) this.expr(e.value, inner);
        return;
      }
      case 'attr':
        return visit(e.o);
      case 'sub':
        return visit(e.o, e.index);
      case 'slice':
        return visit(e.a, e.b, e.c);
      case 'call':
        return visit(e.f, ...e.args.map((arg) => arg.value));
      case 'walrus':
        scope.assigned.add(e.id);
        return visit(e.e);
      default:
    }
  }
}

type Cleanup = { kind: 'try'; last: readonly Stmt[] } | { kind: 'with' } | { kind: 'loop'; breaks: number[]; continues: number[]; iterator: boolean };

class Builder {
  readonly ops: number[] = [];
  readonly args: number[] = [];
  readonly lines: number[] = [];
  readonly starts: boolean[] = [];
  readonly consts: Value[] = [];
  readonly names: string[] = [];
  readonly slots: string[] = [];
  readonly frees: number[] = [];
  private readonly scopes: Scopes;
  private readonly scope: Scope;
  private readonly file: string;
  private cleanups: Cleanup[] = [];
  private line = 0;
  private fresh = false;

  constructor(scopes: Scopes, scope: Scope, file: string) {
    this.scopes = scopes;
    this.scope = scope;
    this.file = file;
  }

  /* ------------------------------ yapı taşları ------------------------------ */

  private emit(op: number, arg = 0): number {
    this.ops.push(op);
    this.args.push(arg);
    this.lines.push(this.line);
    this.starts.push(this.fresh);
    this.fresh = false;
    return this.ops.length - 1;
  }
  private get here(): number {
    return this.ops.length;
  }
  private patch(at: number, target = this.here): void {
    this.args[at] = target;
  }
  private constant(value: Value): void {
    this.emit(OP.CONST, this.consts.push(value) - 1);
  }
  private nameIndex(name: string): number {
    const at = this.names.indexOf(name);
    return at >= 0 ? at : this.names.push(name) - 1;
  }
  slot(name: string): number {
    const at = this.slots.indexOf(name);
    return at >= 0 ? at : this.slots.push(name) - 1;
  }

  private access(name: string): 'global' | 'local' | 'cell' | 'name' {
    const { scope } = this;
    if (scope.kind === 'module' || scope.globals.has(name)) return 'global';
    if (scope.kind === 'class') return scope.owns(name) ? 'name' : scope.frees.has(name) ? 'cell' : 'global';
    if (scope.frees.has(name)) return 'cell';
    if (!scope.owns(name)) return 'global';
    return scope.captured.has(name) ? 'cell' : 'local';
  }
  private load(name: string): void {
    const kind = this.access(name);
    if (kind === 'local' || kind === 'cell') this.emit(kind === 'local' ? OP.LOCAL : OP.CELL, this.slot(name));
    else this.emit(kind === 'name' ? OP.NAME : OP.GLOBAL, this.nameIndex(name));
  }
  private store(name: string): void {
    const kind = this.access(name);
    if (kind === 'local' || kind === 'cell') this.emit(kind === 'local' ? OP.SET_LOCAL : OP.SET_CELL, this.slot(name));
    else this.emit(kind === 'name' ? OP.SET_NAME : OP.SET_GLOBAL, this.nameIndex(name));
  }

  /* ------------------------------ deyimler ------------------------------ */

  block(body: readonly Stmt[]): void {
    for (const statement of body) {
      this.line = statement.line;
      this.fresh = true;
      this.statement(statement);
    }
    this.fresh = false;
  }

  private statement(s: Stmt): void {
    switch (s.k) {
      case 'expr':
        this.expr(s.e);
        this.emit(OP.POP);
        return;
      case 'assign':
        this.expr(s.value);
        s.targets.forEach((target, index) => {
          if (index < s.targets.length - 1) this.emit(OP.DUP);
          this.assign(target);
        });
        return;
      case 'aug':
        return this.augment(s);
      case 'if': {
        const skip = this.branch(s.test, false);
        this.block(s.body);
        if (s.other.length === 0) return skip.forEach((at) => this.patch(at));
        const end = this.emit(OP.JUMP);
        skip.forEach((at) => this.patch(at));
        this.block(s.other);
        return this.patch(end);
      }
      case 'while': {
        const start = this.here;
        const loop: Cleanup = { kind: 'loop', breaks: [], continues: [], iterator: false };
        const skip = this.branch(s.test, false);
        this.inside(loop, () => this.block(s.body));
        loop.continues.forEach((at) => this.patch(at, start));
        this.emit(OP.JUMP, start);
        skip.forEach((at) => this.patch(at));
        this.block(s.other);
        return loop.breaks.forEach((at) => this.patch(at));
      }
      case 'for': {
        this.expr(s.iter);
        this.emit(OP.ITER);
        const start = this.here;
        const loop: Cleanup = { kind: 'loop', breaks: [], continues: [], iterator: true };
        this.line = s.line;
        this.fresh = true;
        const next = this.emit(OP.NEXT);
        this.assign(s.target);
        this.inside(loop, () => this.block(s.body));
        loop.continues.forEach((at) => this.patch(at, start));
        this.emit(OP.JUMP, start);
        this.patch(next);
        this.block(s.other);
        return loop.breaks.forEach((at) => this.patch(at));
      }
      case 'break':
      case 'continue':
        return this.leave(s);
      case 'pass':
        // Durulabilen bir yer olsun diye boş bir komut.
        this.constant(null);
        this.emit(OP.POP);
        return;
      case 'return': {
        if (this.scope.kind !== 'function') return problem('"return" yalnızca bir işlevin içinde kullanılır.', s.line);
        if (s.e === null) this.constant(null);
        else this.expr(s.e);
        const waiting = this.cleanups;
        for (let at = waiting.length - 1; at >= 0; at--) this.unwind(waiting, at, true);
        this.cleanups = waiting;
        this.emit(OP.RETURN);
        return;
      }
      case 'def': {
        const inner = this.child(s, s.name);
        s.params.forEach(({ name }) => inner.slot(name));
        inner.block(s.body);
        inner.constant(null);
        inner.emit(OP.RETURN);
        s.decorators.forEach((decorator) => this.expr(decorator));
        this.function(inner, s.name, s.params);
        s.decorators.forEach(() => this.call({ count: 1, names: [], kinds: null }));
        return this.store(s.name);
      }
      case 'class': {
        const inner = this.child(s, s.name);
        inner.block(s.body);
        inner.constant(null);
        inner.emit(OP.RETURN);
        s.decorators.forEach((decorator) => this.expr(decorator));
        s.bases.forEach((base) => this.expr(base));
        const shape: ClassShape = { ...this.shape(inner, s.name, []), name: s.name, bases: s.bases.length };
        this.emit(OP.CLASS, this.consts.push(shape) - 1);
        s.decorators.forEach(() => this.call({ count: 1, names: [], kinds: null }));
        return this.store(s.name);
      }
      case 'import':
        for (const { module, as } of s.names) {
          this.emit(OP.IMPORT, this.nameIndex(module));
          this.store(as ?? (module.split('.')[0] as string));
        }
        return;
      case 'from':
        this.emit(OP.IMPORT, this.nameIndex(s.module));
        for (const { name, as } of s.names) {
          if (name === '*') {
            if (this.scope.kind !== 'module') problem('"from … import *" yalnızca programın en dışında yazılır.', s.line);
            this.emit(OP.STAR);
            return;
          }
          this.emit(OP.FROM, this.nameIndex(name));
          this.store(as ?? name);
        }
        this.emit(OP.POP);
        return;
      case 'global':
      case 'nonlocal':
        return;
      case 'del':
        for (const target of s.targets) {
          if (target.k === 'name') this.emit(this.access(target.id) === 'local' ? OP.DEL_LOCAL : OP.DEL_GLOBAL, this.access(target.id) === 'local' ? this.slot(target.id) : this.nameIndex(target.id));
          else if (target.k === 'attr') {
            this.expr(target.o);
            this.emit(OP.DEL_ATTR, this.nameIndex(target.name));
          } else if (target.k === 'sub') {
            this.expr(target.o);
            this.expr(target.index);
            this.emit(OP.DEL_ITEM);
          }
        }
        return;
      case 'raise':
        if (s.e === null) this.emit(OP.RERAISE);
        else {
          this.expr(s.e);
          this.emit(OP.RAISE);
        }
        return;
      case 'try':
        return this.attempt(s);
      case 'with':
        return this.guard(s, 0);
      case 'assert': {
        const fine = this.branch(s.test, true);
        this.emit(OP.GLOBAL, this.nameIndex('AssertionError'));
        if (s.message !== null) this.expr(s.message);
        this.call({ count: s.message === null ? 0 : 1, names: [], kinds: null });
        this.emit(OP.RAISE);
        return fine.forEach((at) => this.patch(at));
      }
      default:
    }
  }

  private inside(cleanup: Cleanup, work: () => void): void {
    this.cleanups.push(cleanup);
    work();
    this.cleanups.pop();
  }

  /** Bir bloktan erken çıkılırken yapılacaklar; `value`: yığının tepesinde dönüş değeri var. */
  private unwind(all: readonly Cleanup[], at: number, value: boolean): void {
    const cleanup = all[at] as Cleanup;
    this.cleanups = all.slice(0, at);
    if (cleanup.kind === 'try') {
      this.emit(OP.END_TRY);
      this.block(cleanup.last);
    } else if (cleanup.kind === 'with') {
      this.emit(OP.END_TRY);
      if (value) this.emit(OP.SWAP);
      this.emit(OP.EXIT);
    }
  }

  private leave(s: Extract<Stmt, { k: 'break' | 'continue' | 'pass' }>): void {
    const waiting = this.cleanups;
    const at = waiting.findLastIndex((cleanup) => cleanup.kind === 'loop');
    const loop = waiting[at];
    if (loop?.kind !== 'loop') return problem(`"${s.k}" yalnızca bir döngünün içinde kullanılır.`, s.line);
    for (let index = waiting.length - 1; index > at; index--) this.unwind(waiting, index, false);
    this.cleanups = waiting;
    if (s.k === 'break' && loop.iterator) this.emit(OP.POP);
    (s.k === 'break' ? loop.breaks : loop.continues).push(this.emit(OP.JUMP));
  }

  private attempt(s: Extract<Stmt, { k: 'try' }>): void {
    const guarded = s.last.length > 0;
    const outer = guarded ? this.emit(OP.TRY) : -1;
    const body = (): void => {
      if (s.handlers.length === 0) return this.block(s.body);
      const start = this.emit(OP.TRY);
      this.inside({ kind: 'try', last: [] }, () => this.block(s.body));
      this.emit(OP.END_TRY);
      this.block(s.other);
      const ends = [this.emit(OP.JUMP)];
      this.patch(start);
      this.emit(OP.HANDLE);
      s.handlers.forEach((handler, index) => {
        this.line = handler.line;
        let skip = -1;
        if (handler.type !== null) {
          this.emit(OP.DUP);
          this.expr(handler.type);
          this.emit(OP.MATCHES);
          skip = this.emit(OP.IF_FALSE);
        } else if (index < s.handlers.length - 1) problem('Türü yazılmamış "except:" en sonda olmalıdır.', handler.line);
        if (handler.name === null) this.emit(OP.POP);
        else this.store(handler.name);
        this.block(handler.body);
        this.emit(OP.UNHANDLE);
        ends.push(this.emit(OP.JUMP));
        if (skip >= 0) this.patch(skip);
      });
      // Hiçbiri tutmadı: istisna dışarı gider.
      if (s.handlers.every((handler) => handler.type !== null)) this.emit(OP.RAISE);
      ends.forEach((at) => this.patch(at));
    };
    if (!guarded) return body();
    this.inside({ kind: 'try', last: s.last }, body);
    this.emit(OP.END_TRY);
    this.block(s.last);
    const end = this.emit(OP.JUMP);
    this.patch(outer);
    this.block(s.last);
    this.emit(OP.RAISE);
    this.patch(end);
  }

  private guard(s: Extract<Stmt, { k: 'with' }>, index: number): void {
    const item = s.items[index];
    if (item === undefined) return this.block(s.body);
    this.expr(item.e);
    this.emit(OP.ENTER);
    if (item.target === null) this.emit(OP.POP);
    else this.assign(item.target);
    const start = this.emit(OP.TRY);
    this.inside({ kind: 'with' }, () => this.guard(s, index + 1));
    this.emit(OP.END_TRY);
    this.emit(OP.EXIT);
    const end = this.emit(OP.JUMP);
    this.patch(start);
    this.emit(OP.EXIT, 1);
    this.patch(end);
  }

  private assign(target: Expr): void {
    switch (target.k) {
      case 'name':
        return this.store(target.id);
      case 'attr':
        this.expr(target.o);
        this.emit(OP.SET_ATTR, this.nameIndex(target.name));
        return;
      case 'sub':
        this.expr(target.o);
        this.expr(target.index);
        this.emit(OP.SET_ITEM);
        return;
      case 'tuple':
      case 'list': {
        const star = target.items.findIndex((item) => item.k === 'star');
        this.emit(OP.UNPACK, target.items.length * 256 + star + 1);
        return target.items.forEach((item) => this.assign(item.k === 'star' ? item.e : item));
      }
      default:
        return problem('Buna değer atanamaz.', target.line);
    }
  }

  private augment(s: Extract<Stmt, { k: 'aug' }>): void {
    const { target } = s;
    const apply = (): void => {
      this.expr(s.value);
      this.emit(OP.INPLACE, this.nameIndex(s.op));
    };
    if (target.k === 'attr') {
      this.expr(target.o);
      this.emit(OP.DUP);
      this.emit(OP.ATTR, this.nameIndex(target.name));
      apply();
      this.emit(OP.SWAP);
      this.emit(OP.SET_ATTR, this.nameIndex(target.name));
    } else if (target.k === 'sub') {
      this.expr(target.o);
      this.expr(target.index);
      this.emit(OP.DUP2);
      this.emit(OP.ITEM);
      apply();
      this.emit(OP.LIFT);
      this.emit(OP.SET_ITEM);
    } else if (target.k === 'name') {
      this.load(target.id);
      apply();
      this.store(target.id);
    }
  }

  /** Koşul `when` değerini alınca atlayan dallanmaların yerleri. */
  private branch(test: Expr, when: boolean): number[] {
    if (test.k === 'un' && test.op === 'not') return this.branch(test.e, !when);
    if (test.k === 'bool' && (test.op === 'and') === !when) return test.items.flatMap((item) => this.branch(item, when));
    this.expr(test);
    return [this.emit(when ? OP.IF_TRUE : OP.IF_FALSE)];
  }

  /* ------------------------------ işlevler ------------------------------ */

  private child(node: FunctionNode, _name: string): Builder {
    return new Builder(this.scopes, this.scopes.of.get(node) as Scope, this.file);
  }

  finish(name: string, params: readonly Param[] = []): Code {
    const { scope } = this;
    const at = (star: 1 | 2): number => {
      const param = params.find((entry) => entry.star === star);
      return param === undefined ? -1 : this.slot(param.name);
    };
    const frees = [...scope.frees].map((free) => this.slot(free));
    return {
      name,
      file: this.file,
      ops: this.ops,
      args: this.args,
      lines: this.lines,
      starts: this.starts,
      consts: this.consts,
      names: this.names,
      slots: this.slots,
      positional: params.filter((param) => param.star === 0).map((param) => param.name),
      keywordOnly: params.filter((param) => param.star === 3).map((param) => param.name),
      star: at(1),
      starStar: at(2),
      cells: [...scope.captured].filter((captured) => !scope.frees.has(captured)).map((captured) => this.slot(captured)),
      frees,
      generator: scope.yields && scope.kind === 'function',
    };
  }

  private shape(inner: Builder, name: string, params: readonly Param[]): FunctionShape {
    const { scope } = inner;
    return {
      code: inner.finish(name, params),
      defaults: params.filter((param) => param.star === 0 && param.value !== null).length,
      keywordDefaults: params.filter((param) => param.star === 3 && param.value !== null).map((param) => param.name),
      sources: [...scope.frees].map((free) => this.slot(free)),
    };
  }

  private function(inner: Builder, name: string, params: readonly Param[]): void {
    let given = false;
    for (const param of params) {
      if (param.star !== 0) continue;
      if (param.value === null && given) problem(`"${param.name}": öntanımlı değeri olan değişkenden sonra gelenin de öntanımlı değeri olmalıdır.`, this.line);
      given ||= param.value !== null;
    }
    for (const param of params) if (param.star === 0 && param.value !== null) this.expr(param.value);
    for (const param of params) if (param.star === 3 && param.value !== null) this.expr(param.value);
    this.emit(OP.FUNCTION, this.consts.push(this.shape(inner, name, params)) - 1);
  }

  private call(shape: CallShape): void {
    this.emit(OP.CALL, this.consts.push(shape) - 1);
  }

  private arguments(args: readonly Argument[]): CallShape {
    args.forEach((arg) => this.expr(arg.value));
    if (args.some((arg) => arg.star !== 0)) return { count: args.length, names: [], kinds: args.map((arg) => (arg.star !== 0 ? arg.star : (arg.name ?? 0))) };
    const names = args.flatMap((arg) => arg.name ?? []);
    return { count: args.length - names.length, names, kinds: null };
  }

  private comprehension(e: Extract<Expr, { k: 'comp' }>): void {
    const inner = this.child(e, '<listcomp>');
    inner.line = e.line;
    inner.slot('.0');
    const collected = e.type === 'gen' ? null : e.type;
    if (collected !== null) inner.emit(collected === 'list' ? OP.LIST : collected === 'set' ? OP.SET : OP.DICT);
    const walk = (index: number): void => {
      const clause = e.clauses[index] as Clause | undefined;
      if (clause === undefined) {
        inner.expr(e.element);
        if (e.value !== null) inner.expr(e.value);
        if (collected === null) {
          inner.emit(OP.YIELD);
          inner.emit(OP.POP);
        } else inner.emit(OP.APPEND, e.clauses.length * 4 + (collected === 'list' ? 0 : collected === 'set' ? 1 : 2));
        return;
      }
      if (index === 0) inner.emit(OP.LOCAL, 0);
      else {
        inner.expr(clause.iter);
        inner.emit(OP.ITER);
      }
      const start = inner.here;
      const next = inner.emit(OP.NEXT);
      inner.assign(clause.target);
      const skips = clause.ifs.flatMap((test) => inner.branch(test, false));
      walk(index + 1);
      skips.forEach((at) => inner.patch(at, inner.here));
      inner.emit(OP.JUMP, start);
      inner.patch(next);
    };
    walk(0);
    if (collected === null) inner.constant(null);
    inner.emit(OP.RETURN);
    const params: Param[] = [{ name: '.0', value: null, star: 0 }];
    this.emit(OP.FUNCTION, this.consts.push(this.shape(inner, `<${e.type === 'gen' ? 'genexpr' : `${e.type}comp`}>`, params)) - 1);
    this.expr((e.clauses[0] as Clause).iter);
    this.emit(OP.ITER);
    this.call({ count: 1, names: [], kinds: null });
  }

  /* ------------------------------ anlatımlar ------------------------------ */

  expr(e: Expr): void {
    switch (e.k) {
      case 'num':
        return this.constant(e.float ? new Float(Number(e.value)) : e.value);
      case 'str':
      case 'const':
        return this.constant(e.value);
      case 'bytes':
        return this.constant(Bytes.of(e.value));
      case 'fstr':
        for (const part of e.parts) {
          if (typeof part === 'string') {
            this.constant(part);
            continue;
          }
          this.expr(part.e);
          if (part.spec !== null) this.expr(part.spec);
          this.emit(OP.FORMAT, (part.spec === null ? 0 : 4) + (part.conv === 'r' ? 1 : part.conv === 's' ? 2 : 0));
        }
        this.emit(OP.JOIN, e.parts.length);
        return;
      case 'name':
        return this.load(e.id);
      case 'list':
      case 'tuple':
      case 'set': {
        const kind = e.k === 'list' ? OP.LIST : e.k === 'tuple' ? OP.TUPLE : OP.SET;
        if (e.items.some((item) => item.k === 'star')) {
          this.emit(OP.LIST);
          for (const item of e.items) {
            this.expr(item.k === 'star' ? item.e : item);
            this.emit(OP.SPREAD, item.k === 'star' ? 1 : 0);
          }
          if (kind !== OP.LIST) this.emit(OP.SPREAD, kind === OP.TUPLE ? 2 : 3);
          return;
        }
        e.items.forEach((item) => this.expr(item));
        this.emit(kind, e.items.length);
        return;
      }
      case 'dict':
        e.keys.forEach((key, index) => {
          this.expr(key);
          this.expr(e.values[index] as Expr);
        });
        this.emit(OP.DICT, e.keys.length);
        return;
      case 'comp':
        return this.comprehension(e);
      case 'bin':
        this.expr(e.l);
        this.expr(e.r);
        this.line = e.line;
        this.emit(OP.BINARY, this.nameIndex(e.op));
        return;
      case 'un':
        this.expr(e.e);
        this.emit(e.op === 'not' ? OP.NOT : OP.UNARY, e.op === 'not' ? 0 : this.nameIndex(e.op));
        return;
      case 'cmp': {
        this.expr(e.l);
        const ends: number[] = [];
        e.ops.forEach((op, index) => {
          this.expr(e.rs[index] as Expr);
          const last = index === e.ops.length - 1;
          if (!last) {
            // a < b < c: ortadaki değer bir kez hesaplanır, ikinci karşılaştırma için saklanır.
            this.emit(OP.DUP);
            this.emit(OP.LIFT);
          }
          this.emit(OP.COMPARE, this.nameIndex(op));
          if (!last) ends.push(this.emit(OP.FALSE_KEEP));
        });
        if (ends.length > 0) {
          const end = this.emit(OP.JUMP);
          // Zincir erken bitti: yığında saklanan ara değer ile yanlış var.
          ends.forEach((at) => this.patch(at));
          this.emit(OP.SWAP);
          this.emit(OP.POP);
          this.patch(end);
        }
        return;
      }
      case 'bool': {
        const ends: number[] = [];
        e.items.forEach((item, index) => {
          this.expr(item);
          if (index < e.items.length - 1) ends.push(this.emit(e.op === 'and' ? OP.FALSE_KEEP : OP.TRUE_KEEP));
        });
        return ends.forEach((at) => this.patch(at));
      }
      case 'cond': {
        const other = this.branch(e.test, false);
        this.expr(e.a);
        const end = this.emit(OP.JUMP);
        other.forEach((at) => this.patch(at));
        this.expr(e.b);
        return this.patch(end);
      }
      case 'lambda': {
        const inner = this.child(e, '<lambda>');
        inner.line = e.line;
        e.params.forEach(({ name }) => inner.slot(name));
        inner.expr(e.body);
        inner.emit(OP.RETURN);
        return this.function(inner, '<lambda>', e.params);
      }
      case 'attr':
        this.expr(e.o);
        this.line = e.line;
        this.emit(OP.ATTR, this.nameIndex(e.name));
        return;
      case 'sub':
        this.expr(e.o);
        this.expr(e.index);
        this.line = e.line;
        this.emit(OP.ITEM);
        return;
      case 'slice':
        for (const part of [e.a, e.b, e.c]) {
          if (part === null) this.constant(null);
          else this.expr(part);
        }
        this.emit(OP.SLICE);
        return;
      case 'call': {
        if (e.f.k === 'name' && e.f.id === 'super' && e.args.length === 0 && this.scope.kind === 'function') {
          this.emit(OP.SUPER);
          return;
        }
        this.expr(e.f);
        const shape = this.arguments(e.args);
        this.line = e.line;
        return this.call(shape);
      }
      case 'yield': {
        if (this.scope.kind !== 'function') return problem('"yield" yalnızca bir işlevin içinde kullanılır.', e.line);
        if (!e.from) {
          if (e.e === null) this.constant(null);
          else this.expr(e.e);
          this.emit(OP.YIELD);
          return;
        }
        this.expr(e.e as Expr);
        this.emit(OP.ITER);
        const start = this.here;
        const next = this.emit(OP.NEXT);
        this.emit(OP.YIELD);
        this.emit(OP.POP);
        this.emit(OP.JUMP, start);
        this.patch(next);
        return this.constant(null);
      }
      case 'walrus':
        this.expr(e.e);
        this.emit(OP.DUP);
        return this.store(e.id);
      default:
        return problem('"*" burada kullanılamaz.', e.line);
    }
  }

  end(): void {
    this.constant(null);
    this.emit(OP.RETURN);
  }
}

export function compileModule(body: readonly Stmt[], name: string, file = ''): Code {
  const scopes = new Scopes();
  const scope = scopes.module(body);
  const builder = new Builder(scopes, scope, file);
  builder.block(body);
  builder.end();
  return builder.finish(name);
}
