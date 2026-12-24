/**
 * MicroPython kaynağının ayrıştırılması: girintiye duyarlı sözcük çözücü ve sözdizimi ağacı.
 *
 * Dilin öğretimde ve kart programlarında kullanılan bölümü tanınır: işlevler, sınıflar, üreteçler, istisnalar,
 * `with`, liste/sözlük anlatımları, f-dizgeleri. `async`, `match` ve tür parametreleri yoktur.
 */

import { SketchError } from '../sketch/lexer.ts';

export type Expr = { readonly line: number } & (
  | { k: 'num'; value: number | bigint; float: boolean }
  | { k: 'str'; value: string }
  | { k: 'bytes'; value: string }
  | { k: 'fstr'; parts: (string | { e: Expr; conv: string; spec: Expr | null })[] }
  | { k: 'name'; id: string }
  | { k: 'const'; value: null | boolean }
  | { k: 'list' | 'tuple' | 'set'; items: Expr[]; wrapped?: boolean }
  | { k: 'dict'; keys: Expr[]; values: Expr[] }
  | { k: 'comp'; type: 'list' | 'set' | 'dict' | 'gen'; element: Expr; value: Expr | null; clauses: Clause[] }
  | { k: 'bin'; op: string; l: Expr; r: Expr }
  | { k: 'un'; op: string; e: Expr }
  | { k: 'cmp'; l: Expr; ops: string[]; rs: Expr[] }
  | { k: 'bool'; op: 'and' | 'or'; items: Expr[] }
  | { k: 'cond'; test: Expr; a: Expr; b: Expr }
  | { k: 'lambda'; params: Param[]; body: Expr }
  | { k: 'attr'; o: Expr; name: string }
  | { k: 'sub'; o: Expr; index: Expr }
  | { k: 'slice'; a: Expr | null; b: Expr | null; c: Expr | null }
  | { k: 'call'; f: Expr; args: Argument[] }
  | { k: 'yield'; e: Expr | null; from: boolean }
  | { k: 'star'; e: Expr }
  | { k: 'walrus'; id: string; e: Expr }
);

export interface Clause {
  target: Expr;
  iter: Expr;
  ifs: Expr[];
}
export interface Argument {
  name: string | null;
  star: 0 | 1 | 2;
  value: Expr;
}
export interface Param {
  name: string;
  value: Expr | null;
  /** 1: *args, 2: **kwargs, 3: yalnız adıyla verilen. */
  star: 0 | 1 | 2 | 3;
}
export interface Handler {
  type: Expr | null;
  name: string | null;
  body: Stmt[];
  line: number;
}

export type Stmt = { readonly line: number } & (
  | { k: 'expr'; e: Expr }
  | { k: 'assign'; targets: Expr[]; value: Expr }
  | { k: 'aug'; target: Expr; op: string; value: Expr }
  | { k: 'if'; test: Expr; body: Stmt[]; other: Stmt[] }
  | { k: 'while'; test: Expr; body: Stmt[]; other: Stmt[] }
  | { k: 'for'; target: Expr; iter: Expr; body: Stmt[]; other: Stmt[] }
  | { k: 'def'; name: string; params: Param[]; body: Stmt[]; decorators: Expr[] }
  | { k: 'class'; name: string; bases: Expr[]; body: Stmt[]; decorators: Expr[] }
  | { k: 'return'; e: Expr | null }
  | { k: 'break' | 'continue' | 'pass' }
  | { k: 'import'; names: { module: string; as: string | null }[] }
  | { k: 'from'; module: string; names: { name: string; as: string | null }[] }
  | { k: 'global' | 'nonlocal'; names: string[] }
  | { k: 'del'; targets: Expr[] }
  | { k: 'raise'; e: Expr | null }
  | { k: 'try'; body: Stmt[]; handlers: Handler[]; other: Stmt[]; last: Stmt[] }
  | { k: 'with'; items: { e: Expr; target: Expr | null }[]; body: Stmt[] }
  | { k: 'assert'; test: Expr; message: Expr | null }
);

type Kind = 'name' | 'num' | 'str' | 'op' | 'newline' | 'indent' | 'dedent' | 'end';
interface Token {
  kind: Kind;
  text: string;
  line: number;
  column: number;
  /** Dizgenin öneki; `text` ham içeriğidir. */
  prefix?: string;
}

const KEYWORDS = new Set('False None True and as assert break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield async await'.split(' '));
const OPERATORS = ['**=', '//=', '>>=', '<<=', '...', '**', '//', '>>', '<<', '<=', '>=', '==', '!=', '->', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', ':=', '+', '-', '*', '/', '%', '@', '&', '|', '^', '~', '<', '>', '(', ')', '[', ']', '{', '}', ',', ':', '.', ';', '='];
const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?/y;
const STRING = /([rRbBfFuU]{0,2})('''|"""|'|")/y;

const fail = (text: string, line: number, column = 1): never => {
  throw new SketchError(text, { file: '', line, column });
};

function tokenize(source: string): Token[] {
  const text = source.replace(/\r\n?/g, '\n').replace(/^\ufeff/, '');
  const tokens: Token[] = [];
  const indents = [0];
  let at = 0;
  let line = 1;
  let start = 0;
  let depth = 0;
  let fresh = true;
  const push = (kind: Kind, value: string): void => void tokens.push({ kind, text: value, line, column: at - start + 1 });

  while (at < text.length) {
    if (fresh && depth === 0) {
      // Satır başı: boş satır ve yalnız açıklama içeren satır dışında girinti blok yapısını belirler.
      let width = 0;
      let look = at;
      for (; text[look] === ' ' || text[look] === '\t'; look++) width = text[look] === '\t' ? (Math.floor(width / 8) + 1) * 8 : width + 1;
      if (look >= text.length) break;
      if (text[look] === '\n' || text[look] === '#') {
        while (look < text.length && text[look] !== '\n') look++;
        at = look + 1;
        line++;
        start = at;
        continue;
      }
      at = look;
      if (width > (indents[indents.length - 1] as number)) {
        indents.push(width);
        push('indent', '');
      }
      while (width < (indents[indents.length - 1] as number)) {
        indents.pop();
        push('dedent', '');
      }
      if (width !== indents[indents.length - 1]) fail('Girinti, üstteki satırlardan hiçbirinin girintisine uymuyor.', line);
      fresh = false;
    }
    const c = text[at] as string;
    if (c === ' ' || c === '\t' || c === '\f') {
      at++;
      continue;
    }
    if (c === '#') {
      while (at < text.length && text[at] !== '\n') at++;
      continue;
    }
    if (c === '\\' && text[at + 1] === '\n') {
      at += 2;
      line++;
      start = at;
      continue;
    }
    if (c === '\n') {
      if (depth === 0) {
        push('newline', '');
        fresh = true;
      }
      at++;
      line++;
      start = at;
      continue;
    }
    STRING.lastIndex = at;
    const quote = STRING.exec(text);
    if (quote !== null) {
      const mark = quote[2] as string;
      const token: Token = { kind: 'str', text: '', line, column: at - start + 1, prefix: (quote[1] as string).toLowerCase() };
      let end = at + quote[0].length;
      while (!text.startsWith(mark, end)) {
        const letter = text[end];
        if (letter === undefined || (letter === '\n' && mark.length === 1)) return fail('Dizge kapanmamış: tırnak eksik.', token.line, token.column);
        const taken = letter === '\\' && end + 1 < text.length ? 2 : 1;
        token.text += text.slice(end, end + taken);
        if (text[end + taken - 1] === '\n') {
          line++;
          start = end + taken;
        }
        end += taken;
      }
      tokens.push(token);
      at = end + mark.length;
      continue;
    }
    NAME.lastIndex = at;
    const name = NAME.exec(text);
    if (name !== null) {
      push('name', name[0]);
      at += name[0].length;
      continue;
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(text[at + 1] ?? ''))) {
      NUMBER.lastIndex = at;
      const number = (NUMBER.exec(text) as RegExpExecArray)[0];
      const tail = /^[\p{L}\p{N}_]+/u.exec(text.slice(at + number.length, at + number.length + 20));
      if (tail !== null) fail(`Geçersiz sayı ya da ad: "${number}${tail[0]}".`, line, at - start + 1);
      push('num', number);
      at += number.length;
      continue;
    }
    const operator = OPERATORS.find((candidate) => text.startsWith(candidate, at));
    if (operator === undefined) return fail(`Beklenmeyen karakter: "${c}".`, line, at - start + 1);
    if ('([{'.includes(operator)) depth++;
    if (')]}'.includes(operator)) depth = Math.max(0, depth - 1);
    push('op', operator);
    at += operator.length;
  }
  if (!fresh) push('newline', '');
  while (indents.length > 1) {
    indents.pop();
    push('dedent', '');
  }
  push('end', '');
  return tokens;
}

const ESCAPES: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'", '"': '"', a: '\x07', b: '\b', f: '\f', v: '\v', '\n': '' };

function unescape(text: string): string {
  return text.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|([0-7]{1,3})|([\s\S]))/g, (all: string, x?: string, u?: string, long?: string, octal?: string, one?: string) => {
    const code = x ?? u ?? long;
    if (code !== undefined) return String.fromCodePoint(parseInt(code, 16));
    if (octal !== undefined) return String.fromCharCode(parseInt(octal, 8));
    return ESCAPES[one as string] ?? all;
  });
}

const COMPARE = new Set(['<', '>', '<=', '>=', '==', '!=', 'in', 'not in', 'is', 'is not']);
/** İkili işlemler, gevşekten sıkıya. */
const LEVELS: readonly (readonly string[])[] = [['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '//', '%', '@']];

class Parser {
  private at = 0;
  private readonly tokens: readonly Token[];
  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  private get next(): Token {
    return this.tokens[this.at] as Token;
  }
  private is(text: string): boolean {
    const { kind, text: found } = this.next;
    return (kind === 'op' || kind === 'name') && found === text;
  }
  private isKind(kind: Kind): boolean {
    return this.next.kind === kind;
  }
  private accept(text: string): boolean {
    if (!this.is(text)) return false;
    this.at++;
    return true;
  }
  private describe(token: Token): string {
    if (token.kind === 'newline') return 'satır sonu';
    if (token.kind === 'indent') return 'girinti';
    return token.kind === 'dedent' || token.kind === 'end' ? 'bloğun sonu' : `"${token.text}"`;
  }
  private expect(text: string, why = ''): void {
    if (!this.accept(text)) this.wrong(`"${text}" bekleniyordu, ${this.describe(this.next)} bulundu.${why === '' ? '' : ` ${why}`}`);
  }
  private wrong(text: string, token = this.next): never {
    return fail(text, token.kind === 'end' ? Math.max(1, token.line - 1) : token.line, token.column);
  }
  private name(): string {
    const token = this.next;
    if (token.kind !== 'name' || KEYWORDS.has(token.text)) this.wrong(`Bir ad bekleniyordu, ${this.describe(token)} bulundu.`);
    this.at++;
    return token.text;
  }

  module(): Stmt[] {
    const body: Stmt[] = [];
    while (this.next.kind !== 'end') {
      if (this.next.kind === 'indent') this.wrong('Beklenmeyen girinti: bu satır bir bloğun içinde değil.');
      body.push(...this.statement());
    }
    return body;
  }

  private block(owner: string): Stmt[] {
    this.expect(':', `"${owner}" satırının sonuna iki nokta konur.`);
    if (!this.isKind('newline')) return this.simple();
    this.at++;
    if (!this.isKind('indent')) this.wrong(`"${owner}" satırından sonra içeri girintili en az bir satır olmalıdır.`);
    this.at++;
    const body: Stmt[] = [];
    while (!this.isKind('dedent') && !this.isKind('end')) {
      if (this.isKind('indent')) this.wrong('Beklenmeyen girinti: aynı bloktaki satırların girintisi eşit olmalıdır.');
      body.push(...this.statement());
    }
    if (this.next.kind === 'dedent') this.at++;
    return body;
  }

  private statement(): Stmt[] {
    const { line, text, kind } = this.next;
    if (kind === 'op' && text === '@') return [this.decorated()];
    if (kind !== 'name') return this.simple();
    switch (text) {
      case 'if':
        this.at++;
        return [this.condition(line)];
      case 'while': {
        this.at++;
        const test = this.named();
        const body = this.block('while');
        return [{ k: 'while', line, test, body, other: this.accept('else') ? this.block('else') : [] }];
      }
      case 'for': {
        this.at++;
        const target = this.targets();
        this.expect('in', '"for x in …:" yazımını kullanın.');
        const iter = this.testList();
        const body = this.block('for');
        return [{ k: 'for', line, target, iter, body, other: this.accept('else') ? this.block('else') : [] }];
      }
      case 'def': {
        this.at++;
        const name = this.name();
        this.expect('(');
        const params = this.params(')');
        this.expect(')');
        if (this.accept('->')) this.test();
        return [{ k: 'def', line, name, params, body: this.block('def'), decorators: [] }];
      }
      case 'class': {
        this.at++;
        const name = this.name();
        const bases: Expr[] = [];
        if (this.accept('(')) {
          while (!this.is(')')) {
            bases.push(this.test());
            if (!this.accept(',')) break;
          }
          this.expect(')');
        }
        return [{ k: 'class', line, name, bases, body: this.block('class'), decorators: [] }];
      }
      case 'try':
        this.at++;
        return [this.attempt(line)];
      case 'with': {
        this.at++;
        const items: { e: Expr; target: Expr | null }[] = [];
        do {
          const e = this.test();
          items.push({ e, target: this.accept('as') ? this.targetOf(this.postfix()) : null });
        } while (this.accept(','));
        return [{ k: 'with', line, items, body: this.block('with') }];
      }
      case 'async':
      case 'await':
        return this.wrong('async/await benzetimde yoktur; machine.Timer ya da time.ticks_ms() ile bekletmeden yazılabilir.');
      case 'elif':
      case 'else':
      case 'except':
      case 'finally':
        return this.wrong(`"${text}" kendi bloğunun hemen ardından ve onunla aynı girintide gelir.`);
      default:
        return this.simple();
    }
  }

  private decorated(): Stmt {
    const decorators: Expr[] = [];
    while (this.accept('@')) {
      decorators.push(this.test());
      if (this.next.kind === 'newline') this.at++;
    }
    const [target] = this.statement();
    if (target?.k !== 'def' && target?.k !== 'class') return this.wrong('"@" satırından sonra bir işlev ya da sınıf gelir.');
    target.decorators.push(...decorators);
    return target;
  }

  private condition(line: number): Stmt {
    const test = this.named();
    const body = this.block('if');
    const at = this.next.line;
    if (this.accept('elif')) return { k: 'if', line, test, body, other: [this.condition(at)] };
    return { k: 'if', line, test, body, other: this.accept('else') ? this.block('else') : [] };
  }

  private attempt(line: number): Stmt {
    const body = this.block('try');
    const handlers: Handler[] = [];
    while (this.is('except')) {
      const at = this.next.line;
      this.at++;
      const type = this.is(':') ? null : this.testList();
      const name = this.accept('as') ? this.name() : null;
      handlers.push({ type, name, body: this.block('except'), line: at });
    }
    const other = this.accept('else') ? this.block('else') : [];
    const last = this.accept('finally') ? this.block('finally') : [];
    if (handlers.length === 0 && last.length === 0) this.wrong('"try" bloğundan sonra "except" ya da "finally" gelir.');
    return { k: 'try', line, body, handlers, other, last };
  }

  private simple(): Stmt[] {
    const body: Stmt[] = [];
    do {
      if (this.next.kind === 'newline') break;
      body.push(this.small());
    } while (this.accept(';'));
    if (this.next.kind !== 'newline' && this.next.kind !== 'end') {
      const before = this.tokens[this.at - 1];
      const old = before?.kind === 'name' && before.text === 'print';
      this.wrong(`Satır burada bitmeliydi, ${this.describe(this.next)} bulundu.${old ? ' Yazdırılacak şey ayraç içine alınır: print(...).' : ''}`);
    }
    if (this.next.kind === 'newline') this.at++;
    return body;
  }

  private small(): Stmt {
    const { line, text, kind } = this.next;
    const known = kind === 'name' ? this.keyword(text, line) : null;
    if (known !== null) return known;
    const first = this.testList();
    if (this.accept(':')) {
      // Tür açıklaması: değeri varsa atamadır.
      this.test();
      return this.accept('=') ? { k: 'assign', line, targets: [this.targetOf(first)], value: this.testList() } : { k: 'pass', line };
    }
    if (this.is('=')) {
      const targets: Expr[] = [];
      let value = first;
      while (this.accept('=')) {
        targets.push(this.targetOf(value));
        value = this.testList();
      }
      return { k: 'assign', line, targets, value };
    }
    const op = /^(\*\*|\/\/|>>|<<|[-+*/%&|^])=$/.exec(this.next.kind === 'op' ? this.next.text : '')?.[1];
    if (op !== undefined) {
      this.at++;
      const target = this.targetOf(first);
      if (target.k === 'tuple' || target.k === 'list') this.wrong(`"${op}=" tek bir değişkene uygulanır.`);
      return { k: 'aug', line, target, op, value: this.testList() };
    }
    return { k: 'expr', line, e: first };
  }

  /** Bir anahtar sözcükle başlayan tek satırlık deyim. */
  private keyword(text: string, line: number): Stmt | null {
    switch (text) {
      case 'pass':
      case 'break':
      case 'continue':
        this.at++;
        return { k: text, line };
      case 'return':
        this.at++;
        return { k: 'return', line, e: this.ends() ? null : this.testList() };
      case 'raise': {
        this.at++;
        const e = this.ends() ? null : this.test();
        if (this.accept('from')) this.test();
        return { k: 'raise', line, e };
      }
      case 'global':
      case 'nonlocal': {
        this.at++;
        const names = [this.name()];
        while (this.accept(',')) names.push(this.name());
        return { k: text, line, names };
      }
      case 'del': {
        this.at++;
        const targets = this.testList();
        return { k: 'del', line, targets: (targets.k === 'tuple' ? targets.items : [targets]).map((target) => this.targetOf(target)) };
      }
      case 'assert': {
        this.at++;
        const test = this.test();
        return { k: 'assert', line, test, message: this.accept(',') ? this.test() : null };
      }
      case 'import': {
        this.at++;
        const names: { module: string; as: string | null }[] = [];
        do names.push({ module: this.dotted(), as: this.accept('as') ? this.name() : null });
        while (this.accept(','));
        return { k: 'import', line, names };
      }
      case 'from': {
        this.at++;
        const module = this.dotted();
        this.expect('import');
        if (this.accept('*')) return { k: 'from', line, module, names: [{ name: '*', as: null }] };
        const wrapped = this.accept('(');
        const names: { name: string; as: string | null }[] = [];
        do {
          if (this.is(')')) break;
          names.push({ name: this.name(), as: this.accept('as') ? this.name() : null });
        } while (this.accept(','));
        if (wrapped) this.expect(')');
        return { k: 'from', line, module, names };
      }
      default:
        return null;
    }
  }

  private ends(): boolean {
    return this.next.kind === 'newline' || this.next.kind === 'end' || this.is(';');
  }

  private dotted(): string {
    let name = this.name();
    while (this.accept('.')) name += `.${this.name()}`;
    return name;
  }

  /** Atamanın solunda bulunabilen bir anlatım mı? */
  private targetOf(e: Expr): Expr {
    if (e.k === 'name' || e.k === 'attr' || e.k === 'sub') return e;
    if (e.k === 'star') return { ...e, e: this.targetOf(e.e) };
    if (e.k === 'tuple' || e.k === 'list') return { ...e, items: e.items.map((item) => this.targetOf(item)) };
    return fail(e.k === 'cmp' ? 'Karşılaştırmaya değer atanamaz; "=" yerine "==" mi demek istediniz?' : 'Buna değer atanamaz: solda bir değişken, öğe ya da özellik olmalıdır.', e.line);
  }

  private targets(): Expr {
    const { line } = this.next;
    const items: Expr[] = [];
    let several = false;
    while (!this.is('in')) {
      items.push(this.accept('*') ? { k: 'star', line, e: this.targetOf(this.postfix()) } : this.targetOf(this.postfix()));
      if (!this.accept(',')) break;
      several = true;
    }
    return several || items.length !== 1 ? { k: 'tuple', line, items } : (items[0] as Expr);
  }

  private params(end: string): Param[] {
    const params: Param[] = [];
    let keyword = false;
    while (!this.is(end)) {
      if (this.accept('**')) params.push({ name: this.name(), value: null, star: 2 });
      else if (this.accept('*')) {
        if (!this.is(',')) params.push({ name: this.name(), value: null, star: 1 });
        keyword = true;
      } else if (!this.accept('/')) {
        const name = this.name();
        if (end === ')' && this.accept(':')) this.test();
        params.push({ name, value: this.accept('=') ? this.test() : null, star: keyword ? 3 : 0 });
      }
      if (end === ')' && this.accept(':')) this.test();
      if (!this.accept(',')) break;
    }
    return params;
  }

  /* ------------------------------ anlatımlar ------------------------------ */

  /** Virgülle ayrılmış anlatımlar: birden çoksa demet. */
  testList(): Expr {
    const { line } = this.next;
    const first = this.starred();
    if (!this.is(',')) return first;
    const items = [first];
    while (this.accept(',')) {
      if (this.ends() || ['=', ')', ':', ']', '}'].some((text) => this.is(text))) break;
      items.push(this.starred());
    }
    return { k: 'tuple', line, items };
  }

  private starred(): Expr {
    const { line } = this.next;
    return this.accept('*') ? { k: 'star', line, e: this.level(0) } : this.named();
  }

  private named(): Expr {
    const e = this.test();
    return e.k === 'name' && this.accept(':=') ? { k: 'walrus', line: e.line, id: e.id, e: this.test() } : e;
  }

  test(): Expr {
    const { line } = this.next;
    if (this.accept('lambda')) {
      const params = this.params(':');
      this.expect(':');
      return { k: 'lambda', line, params, body: this.test() };
    }
    if (this.accept('yield')) {
      const from = this.accept('from');
      return { k: 'yield', line, from, e: this.ends() || this.is(')') ? null : this.testList() };
    }
    const a = this.either();
    if (!this.accept('if')) return a;
    const test = this.either();
    this.expect('else', 'Koşullu anlatım "a if koşul else b" biçimindedir.');
    return { k: 'cond', line, test, a, b: this.test() };
  }

  private either(): Expr {
    const { line } = this.next;
    const items = [this.both()];
    while (this.accept('or')) items.push(this.both());
    return items.length === 1 ? (items[0] as Expr) : { k: 'bool', line, op: 'or', items };
  }

  private both(): Expr {
    const { line } = this.next;
    const items = [this.inverted()];
    while (this.accept('and')) items.push(this.inverted());
    return items.length === 1 ? (items[0] as Expr) : { k: 'bool', line, op: 'and', items };
  }

  private inverted(): Expr {
    const { line } = this.next;
    if (this.accept('not')) return { k: 'un', line, op: 'not', e: this.inverted() };
    const l = this.level(0);
    const ops: string[] = [];
    const rs: Expr[] = [];
    for (;;) {
      let op = this.next.kind === 'op' || this.next.kind === 'name' ? this.next.text : '';
      if (op === 'not' && this.tokens[this.at + 1]?.text === 'in') op = 'not in';
      if (!COMPARE.has(op)) break;
      this.at += op === 'not in' ? 2 : 1;
      if (op === 'is' && this.accept('not')) op = 'is not';
      ops.push(op);
      rs.push(this.level(0));
    }
    return ops.length === 0 ? l : { k: 'cmp', line, l, ops, rs };
  }

  private level(depth: number): Expr {
    const operators = LEVELS[depth];
    if (operators === undefined) return this.unary();
    let l = this.level(depth + 1);
    while (this.next.kind === 'op' && operators.includes(this.next.text)) {
      const { text: op, line } = this.next;
      this.at++;
      l = { k: 'bin', line, op, l, r: this.level(depth + 1) };
    }
    return l;
  }

  private unary(): Expr {
    const { line, kind, text } = this.next;
    if (kind === 'op' && (text === '-' || text === '+' || text === '~')) {
      this.at++;
      return { k: 'un', line, op: text, e: this.unary() };
    }
    const base = this.postfix();
    return this.accept('**') ? { k: 'bin', line, op: '**', l: base, r: this.unary() } : base;
  }

  private postfix(): Expr {
    let e = this.atom();
    for (;;) {
      const { line } = this.next;
      if (this.accept('.')) e = { k: 'attr', line, o: e, name: this.name() };
      else if (this.accept('(')) {
        const args = this.args();
        this.expect(')', 'Ayraç kapanmamış.');
        e = { k: 'call', line, f: e, args };
      } else if (this.accept('[')) {
        const items = [this.subscript()];
        let several = false;
        while (this.accept(',')) {
          several = true;
          if (this.is(']')) break;
          items.push(this.subscript());
        }
        this.expect(']', 'Köşeli ayraç kapanmamış.');
        e = { k: 'sub', line, o: e, index: several ? { k: 'tuple', line, items } : (items[0] as Expr) };
      } else return e;
    }
  }

  private subscript(): Expr {
    const { line } = this.next;
    const a = this.is(':') ? null : this.test();
    if (!this.accept(':')) return a as Expr;
    const empty = (): boolean => this.is(':') || this.is(']') || this.is(',');
    const b = empty() ? null : this.test();
    const c = this.accept(':') && !empty() ? this.test() : null;
    return { k: 'slice', line, a, b, c };
  }

  private args(): Argument[] {
    const args: Argument[] = [];
    while (!this.is(')')) {
      if (this.accept('**')) args.push({ name: null, star: 2, value: this.test() });
      else if (this.accept('*')) args.push({ name: null, star: 1, value: this.test() });
      else {
        const value = this.named();
        if (value.k === 'name' && this.accept('=')) args.push({ name: value.id, star: 0, value: this.test() });
        else if (this.is('for')) args.push({ name: null, star: 0, value: this.comprehension('gen', value, null) });
        else {
          if (args.some((arg) => arg.name !== null)) this.wrong('Adıyla verilen değerden sonra adsız olan gelemez.');
          args.push({ name: null, star: 0, value });
        }
      }
      if (!this.accept(',')) break;
    }
    return args;
  }

  private comprehension(type: 'list' | 'set' | 'dict' | 'gen', element: Expr, value: Expr | null): Expr {
    const clauses: Clause[] = [];
    while (this.accept('for')) {
      const target = this.targets();
      this.expect('in');
      const clause: Clause = { target, iter: this.either(), ifs: [] };
      while (this.accept('if')) clause.ifs.push(this.either());
      clauses.push(clause);
    }
    return { k: 'comp', line: element.line, type, element, value, clauses };
  }

  private atom(): Expr {
    const token = this.next;
    const { line } = token;
    if (token.kind === 'num') {
      this.at++;
      const text = token.text.replace(/_/g, '');
      const float = !/^0[xXbBoO]/.test(text) && /[.eE]/.test(text);
      const value = Number(text);
      return { k: 'num', line, float, value: !float && !Number.isSafeInteger(value) ? BigInt(text) : value };
    }
    if (token.kind === 'str') return this.string();
    if (token.kind === 'name') {
      if (token.text === 'None' || token.text === 'True' || token.text === 'False') {
        this.at++;
        return { k: 'const', line, value: token.text === 'None' ? null : token.text === 'True' };
      }
      if (KEYWORDS.has(token.text)) this.wrong(token.text === 'await' ? 'async/await benzetimde yoktur.' : `Burada "${token.text}" olamaz.`);
      this.at++;
      return { k: 'name', line, id: token.text };
    }
    if (this.accept('(')) {
      if (this.accept(')')) return { k: 'tuple', line, items: [], wrapped: true };
      const e = this.testList();
      const result = this.is('for') ? this.comprehension('gen', e, null) : e;
      this.expect(')', 'Ayraç kapanmamış.');
      return result.k === 'tuple' ? { ...result, wrapped: true } : result;
    }
    if (this.accept('[')) {
      if (this.accept(']')) return { k: 'list', line, items: [] };
      const e = this.testList();
      if (this.is('for')) {
        const made = this.comprehension('list', e, null);
        this.expect(']');
        return made;
      }
      this.expect(']', 'Köşeli ayraç kapanmamış.');
      // `[a, b]` iki öğeli, `[(a, b)]` tek öğelidir.
      return { k: 'list', line, items: e.k === 'tuple' && e.wrapped !== true ? e.items : [e] };
    }
    if (this.accept('{')) return this.braces(line);
    if (this.accept('...')) return { k: 'const', line, value: null };
    return this.wrong(token.kind === 'newline' || token.kind === 'end' ? 'Satır yarım kalmış: bir değer bekleniyordu.' : `Bir değer bekleniyordu, ${this.describe(token)} bulundu.`);
  }

  private braces(line: number): Expr {
    const keys: Expr[] = [];
    const values: Expr[] = [];
    if (this.accept('}')) return { k: 'dict', line, keys, values };
    const first = this.starred();
    if (this.accept(':')) {
      const value = this.test();
      if (this.is('for')) {
        const made = this.comprehension('dict', first, value);
        this.expect('}');
        return made;
      }
      keys.push(first);
      values.push(value);
      while (this.accept(',')) {
        if (this.is('}')) break;
        keys.push(this.test());
        this.expect(':');
        values.push(this.test());
      }
      this.expect('}', 'Süslü ayraç kapanmamış.');
      return { k: 'dict', line, keys, values };
    }
    if (this.is('for')) {
      const made = this.comprehension('set', first, null);
      this.expect('}');
      return made;
    }
    const items = [first];
    while (this.accept(',')) {
      if (this.is('}')) break;
      items.push(this.starred());
    }
    this.expect('}', 'Süslü ayraç kapanmamış.');
    return { k: 'set', line, items };
  }

  /** Yan yana dizgeler birleşir. */
  private string(): Expr {
    const { line } = this.next;
    const parts: Extract<Expr, { k: 'fstr' }>['parts'] = [];
    let bytes = false;
    let formatted = false;
    while (this.next.kind === 'str') {
      const token = this.next;
      this.at++;
      const prefix = token.prefix ?? '';
      const raw = prefix.includes('r');
      if (prefix.includes('b')) bytes = true;
      if (prefix.includes('f')) {
        formatted = true;
        parts.push(...this.formatted(token.text, raw, token.line));
      } else parts.push(raw ? token.text : unescape(token.text));
    }
    if (bytes) return { k: 'bytes', line, value: parts.join('') };
    return formatted ? { k: 'fstr', line, parts } : { k: 'str', line, value: parts.join('') };
  }

  private formatted(text: string, raw: boolean, line: number): Extract<Expr, { k: 'fstr' }>['parts'] {
    const parts: Extract<Expr, { k: 'fstr' }>['parts'] = [];
    let plain = '';
    let at = 0;
    const flush = (): void => {
      if (plain !== '') parts.push(raw ? plain : unescape(plain));
      plain = '';
    };
    while (at < text.length) {
      const c = text[at] as string;
      if ((c === '{' || c === '}') && text[at + 1] === c) {
        plain += c;
        at += 2;
        continue;
      }
      if (c === '}') fail('f-dizgesinde fazladan "}" var; ayracın kendisi için "}}" yazın.', line);
      if (c !== '{') {
        plain += c;
        at++;
        continue;
      }
      flush();
      const { end, cut } = this.hole(text, at + 1, line);
      const inner = text.slice(at + 1, cut);
      let rest = text.slice(cut, end);
      let conv = '';
      if (rest.startsWith('!')) {
        conv = rest[1] ?? '';
        rest = rest.slice(2);
      }
      // f"{x=}": anlatım, değerinden önce olduğu gibi yazılır.
      const shows = /[^=!<>]=\s*$/.test(inner);
      if (shows) parts.push(inner);
      const spec = rest.startsWith(':') ? rest.slice(1) : '';
      parts.push({
        e: expressionOf(shows ? inner.replace(/=\s*$/, '') : inner, line),
        conv: shows && conv === '' && spec === '' ? 'r' : conv,
        spec: spec === '' ? null : spec.includes('{') ? { k: 'fstr', line, parts: this.formatted(spec, raw, line) } : { k: 'str', line, value: spec },
      });
      at = end + 1;
    }
    flush();
    return parts;
  }

  /** f-dizgesindeki anlatımın kapanış ayracı ve biçim bölümünün başladığı yer. */
  private hole(text: string, from: number, line: number): { end: number; cut: number } {
    let depth = 1;
    let quote = '';
    let cut = -1;
    for (let end = from; end < text.length; end++) {
      const letter = text[end] as string;
      if (quote !== '') {
        if (letter === quote) quote = '';
      } else if (letter === '"' || letter === "'") quote = letter;
      else if ('([{'.includes(letter)) depth++;
      else if (')]}'.includes(letter)) {
        depth--;
        if (depth === 0) return { end, cut: cut < 0 ? end : cut };
      } else if (depth === 1 && cut < 0 && (letter === ':' || (letter === '!' && text[end + 1] !== '='))) cut = end;
    }
    return fail('f-dizgesinde "{" kapanmamış.', line);
  }

  finish(): void {
    while (this.next.kind === 'newline') this.at++;
    if (this.next.kind !== 'end') this.wrong(`Beklenmeyen ${this.describe(this.next)}.`);
  }
}

function expressionOf(source: string, line: number): Expr {
  if (source.trim() === '') fail('f-dizgesindeki "{}" boş; içine bir anlatım yazın.', line);
  const parser = new Parser(tokenize(`(${source})`).map((token) => ({ ...token, line })));
  const e = parser.testList();
  parser.finish();
  return e;
}

export function parsePython(source: string): Stmt[] {
  return new Parser(tokenize(source)).module();
}
