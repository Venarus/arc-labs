/**
 * Arduino (C++) kaynağını sözcüklere ayırır ve önişlemciyi çalıştırır: #define (parametreli makrolar
 * dahil), #include, #if/#ifdef/#else/#endif. Metin sabitleri kart belleğindeki gibi UTF-8 baytlarıdır.
 */

export interface SourcePosition {
  /** Kullanıcının dosyasında boş; kitaplık metninde kitaplığın adı. */
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

/** Kaynak koddaki hata: iletisi kullanıcıya olduğu gibi gösterilir. */
export class SketchError extends Error {
  readonly at: SourcePosition;

  constructor(message: string, at: SourcePosition) {
    super(message);
    this.name = 'SketchError';
    this.at = at;
  }

  /** "Satır 12: …" biçiminde. */
  get text(): string {
    const where = this.at.file === '' ? `Satır ${this.at.line}` : `${this.at.file}, satır ${this.at.line}`;
    return `${where}: ${this.message}`;
  }
}

export type TokenKind = 'id' | 'num' | 'str' | 'char' | 'op' | 'end';

export interface Token extends SourcePosition {
  readonly kind: TokenKind;
  readonly text: string;
  /** Sayı ve karakter sabitlerinin değeri. */
  readonly value: number;
  /** Sayı sabitinin eki (küçük harf): u, l, ul, ll, f. */
  readonly suffix: string;
  /** Satırdaki ilk sözcük. */
  readonly first: boolean;
  /** Önünde boşluk var. */
  readonly spaced: boolean;
}

const OPERATORS = [
  '<<=', '>>=', '...', '->*', '::', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||',
  '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '##',
];

const ESCAPES: Readonly<Record<string, number>> = { n: 10, r: 13, t: 9, a: 7, b: 8, f: 12, v: 11, '\\': 92, "'": 39, '"': 34, '?': 63 };

/** Metnin UTF-8 baytları; her karakteri bir bayt olan bir dize. */
export function toByteString(text: string): string {
  let out = '';
  for (const byte of new TextEncoder().encode(text)) out += String.fromCharCode(byte);
  return out;
}

const isLetter = (code: number): boolean => (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || code === 95 || code === 36;
const isDigit = (code: number): boolean => code >= 48 && code <= 57;

export function tokenize(source: string, file = ''): Token[] {
  const tokens: Token[] = [];
  const length = source.length;
  let index = 0;
  let line = 1;
  let lineStart = 0;
  let first = true;
  let spaced = false;
  const push = (kind: TokenKind, text: string, start: number, value = 0, suffix = ''): void => {
    tokens.push({ kind, text, value, suffix, file, line, column: start - lineStart + 1, first, spaced });
    first = false;
    spaced = false;
  };
  const fail = (message: string): never => {
    throw new SketchError(message, { file, line, column: index - lineStart + 1 });
  };
  const escape = (): number => {
    // index, ters bölüden sonraki karakterdedir.
    const letter = source[index++] ?? '';
    if (letter === 'x') {
      let digits = '';
      while (/[0-9a-fA-F]/.test(source[index] ?? '')) digits += source[index++];
      return parseInt(digits === '' ? '0' : digits, 16) & 0xff;
    }
    if (letter >= '0' && letter <= '7') {
      let digits = letter;
      while (digits.length < 3 && (source[index] ?? '') >= '0' && (source[index] ?? '') <= '7') digits += source[index++];
      return parseInt(digits, 8) & 0xff;
    }
    const code = ESCAPES[letter];
    return code ?? letter.charCodeAt(0);
  };

  while (index < length) {
    const code = source.charCodeAt(index);
    if (code === 10) {
      index += 1;
      line += 1;
      lineStart = index;
      first = true;
      continue;
    }
    if (code <= 32 || code === 0xfeff || code === 0xa0) {
      index += 1;
      spaced = true;
      continue;
    }
    // Satır sonu ters bölüsü: satır sürer.
    if (code === 92 && /^\\[ \t\r]*\n/.test(source.slice(index, index + 80))) {
      index = source.indexOf('\n', index) + 1;
      line += 1;
      lineStart = index;
      spaced = true;
      continue;
    }
    if (code === 47 && source[index + 1] === '/') {
      const end = source.indexOf('\n', index);
      index = end < 0 ? length : end;
      continue;
    }
    if (code === 47 && source[index + 1] === '*') {
      const end = source.indexOf('*/', index + 2);
      if (end < 0) fail('Açıklama kapatılmamış: */ eksik.');
      for (let i = index; i < end; i++) {
        if (source.charCodeAt(i) !== 10) continue;
        line += 1;
        lineStart = i + 1;
      }
      index = end + 2;
      spaced = true;
      continue;
    }
    const start = index;
    if (code === 82 && source[index + 1] === '"') {
      const open = source.indexOf('(', index);
      const delimiter = source.slice(index + 2, open);
      const end = source.indexOf(`)${delimiter}"`, open);
      if (open < 0 || end < 0) fail('Ham metin sabiti kapatılmamış.');
      const body = source.slice(open + 1, end);
      push('str', toByteString(body), start);
      for (let i = start; i < end; i++) {
        if (source.charCodeAt(i) !== 10) continue;
        line += 1;
        lineStart = i + 1;
      }
      index = end + delimiter.length + 2;
      continue;
    }
    if (isLetter(code)) {
      while (index < length && (isLetter(source.charCodeAt(index)) || isDigit(source.charCodeAt(index)))) index += 1;
      push('id', source.slice(start, index), start);
      continue;
    }
    if (isDigit(code) || (code === 46 && isDigit(source.charCodeAt(index + 1)))) {
      const rest = source.slice(index, index + 80);
      const match = /^(0[xX][0-9a-fA-F']+|0[bB][01']+|(?:[0-9][0-9']*)?(?:\.[0-9]*)?(?:[eE][+-]?[0-9]+)?)([uUlLfF]*)/.exec(rest);
      const digits = (match?.[1] ?? '').replace(/'/g, '');
      const suffix = (match?.[2] ?? '').toLowerCase();
      index += match?.[0]?.length ?? 1;
      if (isLetter(source.charCodeAt(index)) || isDigit(source.charCodeAt(index))) fail(`Geçersiz sayı: "${source.slice(start, index + 1)}".`);
      const real = !/^0[xXbB]/.test(digits) && (/[.eE]/.test(digits) || suffix.includes('f'));
      const value = real ? Number(digits) : /^0[0-7]+$/.test(digits) ? parseInt(digits, 8) : Number(digits);
      push('num', digits, start, value, real ? (suffix.includes('f') ? 'f' : 'd') : suffix);
      continue;
    }
    if (code === 34) {
      index += 1;
      let text = '';
      let plain = index;
      for (;;) {
        const c = source.charCodeAt(index);
        if (index >= length || c === 10) fail('Metin sabiti kapatılmamış: " eksik.');
        if (c === 34) break;
        if (c === 92) {
          text += toByteString(source.slice(plain, index));
          index += 1;
          if (source[index] === '\n' || source[index] === '\r') {
            index = source.indexOf('\n', index) + 1;
            line += 1;
            lineStart = index;
          } else text += String.fromCharCode(escape());
          plain = index;
          continue;
        }
        index += 1;
      }
      text += toByteString(source.slice(plain, index));
      index += 1;
      push('str', text, start);
      continue;
    }
    if (code === 39) {
      index += 1;
      let value = 0;
      while (index < length && source[index] !== "'" && source[index] !== '\n') {
        let unit: number;
        if (source[index] === '\\') {
          index += 1;
          unit = escape();
          value = ((value << 8) | unit) & 0xffff;
        } else {
          for (const byte of toByteString(source[index] as string)) value = ((value << 8) | byte.charCodeAt(0)) & 0xffff;
          index += 1;
        }
      }
      if (source[index] !== "'") fail("Karakter sabiti kapatılmamış: ' eksik.");
      index += 1;
      push('char', source.slice(start, index), start, value);
      continue;
    }
    const operator = OPERATORS.find((candidate) => source.startsWith(candidate, index)) ?? (source[index] as string);
    if (!/^[-+*/%&|^~!<>=?:;,.(){}[\]#]/.test(operator)) fail(`Beklenmeyen karakter: "${operator}".`);
    index += operator.length;
    push('op', operator, start);
  }
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Önişlemci                                                            */
/* ------------------------------------------------------------------ */

interface Macro {
  readonly params: readonly string[] | null;
  readonly body: readonly Token[];
}

export interface IncludeResult {
  file: string;
  source: string;
}

export interface PreprocessorOptions {
  /** Önceden tanımlı makrolar (kart ve mimari adları). */
  defines: Readonly<Record<string, string>>;
  /** Kitaplık başlığını bulur; null: tanınmıyor. */
  include(name: string, at: SourcePosition): IncludeResult | null;
}

export class Preprocessor {
  private readonly macros = new Map<string, Macro>();
  private readonly options: PreprocessorOptions;
  private readonly included = new Set<string>();
  private readonly out: Token[] = [];

  constructor(options: PreprocessorOptions) {
    this.options = options;
    for (const [name, value] of Object.entries(options.defines)) this.macros.set(name, { params: null, body: tokenize(value, 'kart') });
  }

  /** Metni işler; sözcükler daha önce işlenenlerin sonuna eklenir. */
  process(source: string, file = ''): this {
    const tokens = tokenize(source, file);
    /** Koşul yığını: etkin mi, bir dal alındı mı. */
    const conditions: { active: boolean; taken: boolean; outer: boolean; at: Token }[] = [];
    let index = 0;
    const active = (): boolean => conditions.length === 0 || (conditions[conditions.length - 1] as { active: boolean }).active;
    while (index < tokens.length) {
      const token = tokens[index] as Token;
      if (token.text === '#' && token.kind === 'op' && token.first) {
        let end = index + 1;
        while (end < tokens.length && !(tokens[end] as Token).first) end += 1;
        this.directive(tokens.slice(index + 1, end), token, conditions, active());
        index = end;
        continue;
      }
      if (!active()) {
        index += 1;
        continue;
      }
      index = this.expandAt(tokens, index, new Set(), this.out);
    }
    const open = conditions[conditions.length - 1];
    if (open !== undefined) throw new SketchError('#if koşulu #endif ile kapatılmamış.', open.at);
    return this;
  }

  /** Biriken sözcükler ve bitiş işareti. */
  finish(): Token[] {
    const last = this.out[this.out.length - 1];
    this.out.push({
      kind: 'end', text: 'dosya sonu', value: 0, suffix: '', file: last?.file ?? '', line: last?.line ?? 1, column: last?.column ?? 1, first: true, spaced: false,
    });
    return this.out;
  }

  private directive(tokens: readonly Token[], hash: Token, conditions: { active: boolean; taken: boolean; outer: boolean; at: Token }[], active: boolean): void {
    const name = tokens[0]?.text ?? '';
    const rest = tokens.slice(1);
    const top = conditions[conditions.length - 1];
    switch (name) {
      case 'ifdef':
      case 'ifndef':
      case 'if': {
        const outer = active;
        const met = outer && (name === 'if' ? this.condition(rest, hash) : this.macros.has(rest[0]?.text ?? '') === (name === 'ifdef'));
        conditions.push({ active: met, taken: met, outer, at: hash });
        return;
      }
      case 'elif':
      case 'else': {
        if (top === undefined) throw new SketchError(`#${name} öncesinde #if yok.`, hash);
        const met = top.outer && !top.taken && (name === 'else' || this.condition(rest, hash));
        top.active = met;
        top.taken ||= met;
        return;
      }
      case 'endif':
        if (conditions.pop() === undefined) throw new SketchError('#endif öncesinde #if yok.', hash);
        return;
    }
    if (!active) return;
    switch (name) {
      case 'define': {
        const id = rest[0];
        if (id === undefined || id.kind !== 'id') throw new SketchError('#define sonrasında bir ad bekleniyordu.', hash);
        let params: string[] | null = null;
        let body = 1;
        if (rest[1]?.text === '(' && !rest[1].spaced) {
          params = [];
          body = 2;
          while (body < rest.length && rest[body]?.text !== ')') {
            const word = (rest[body] as Token).text;
            if (word === '...') params.push('__VA_ARGS__');
            else if (word !== ',') params.push(word);
            body += 1;
          }
          body += 1;
        }
        this.macros.set(id.text, { params, body: rest.slice(body) });
        return;
      }
      case 'undef':
        this.macros.delete(rest[0]?.text ?? '');
        return;
      case 'include': {
        const quoted = rest[0]?.kind === 'str';
        const header = quoted ? (rest[0] as Token).text : rest.map((token) => token.text).join('').replace(/^<|>$/g, '');
        if (header === '') throw new SketchError('#include sonrasında dosya adı bekleniyordu.', hash);
        const found = this.options.include(header, hash);
        if (found === null || this.included.has(found.file)) return;
        this.included.add(found.file);
        this.process(found.source, found.file);
        return;
      }
      case 'error':
        throw new SketchError(`#error: ${rest.map((token) => token.text).join(' ')}`, hash);
      // #pragma, #warning, #line ve boş yönergenin davranışa etkisi yoktur.
    }
  }

  /** `index` konumundaki sözcüğü (makroysa açarak) çıktıya ekler; sonraki konumu döner. */
  private expandAt(tokens: readonly Token[], index: number, hidden: ReadonlySet<string>, out: Token[]): number {
    const token = tokens[index] as Token;
    const macro = token.kind === 'id' ? this.macros.get(token.text) : undefined;
    if (macro === undefined || hidden.has(token.text)) {
      if (token.kind === 'id' && token.text === '__LINE__') out.push({ ...token, kind: 'num', value: token.line, text: String(token.line) });
      else out.push(token);
      return index + 1;
    }
    let next = index + 1;
    const values = new Map<string, readonly Token[]>();
    if (macro.params !== null) {
      if (tokens[next]?.text !== '(' || tokens[next]?.kind !== 'op') {
        out.push(token);
        return next;
      }
      const args: Token[][] = [[]];
      let depth = 0;
      for (next += 1; ; next++) {
        const current = tokens[next];
        if (current === undefined) throw new SketchError(`"${token.text}(" makrosunun parantezi kapatılmamış.`, token);
        if (current.kind === 'op' && current.text === ')' && depth === 0) break;
        if (current.kind === 'op' && current.text === ',' && depth === 0 && macro.params[args.length - 1] !== '__VA_ARGS__') {
          args.push([]);
          continue;
        }
        if (current.kind === 'op' && '([{'.includes(current.text)) depth += 1;
        if (current.kind === 'op' && ')]}'.includes(current.text)) depth -= 1;
        (args[args.length - 1] as Token[]).push(current);
      }
      next += 1;
      const given = args.length === 1 && args[0]?.length === 0 ? 0 : args.length;
      const variadic = macro.params.includes('__VA_ARGS__');
      if (given !== macro.params.length && !variadic && !(given === 0 && macro.params.length === 1)) {
        throw new SketchError(`"${token.text}" makrosu ${macro.params.length} değer bekliyor, ${given} değer verilmiş.`, token);
      }
      macro.params.forEach((param, position) => values.set(param, args[position] ?? []));
    }
    // Açılan sözcükler çağrı yerinin konumunu taşır: hata iletisi kullanıcının satırını gösterir.
    const place = (inner: Token): Token => ({ ...inner, file: token.file, line: token.line, column: token.column, first: false });
    const body: Token[] = [];
    for (let i = 0; i < macro.body.length; i++) {
      const part = macro.body[i] as Token;
      const follower = macro.body[i + 1];
      if (part.text === '#' && follower !== undefined && values.has(follower.text)) {
        const raw = (values.get(follower.text) as readonly Token[]).map((inner) => (inner.spaced ? ` ${inner.text}` : inner.text)).join('').trim();
        body.push(place({ ...part, kind: 'str', text: toByteString(raw) }));
        i += 1;
        continue;
      }
      if (follower?.text === '##' && macro.body[i + 2] !== undefined) {
        const raw = (inner: Token): string => (values.has(inner.text) ? (values.get(inner.text) as readonly Token[]).map((t) => t.text).join('') : inner.text);
        for (const joined of tokenize(raw(part) + raw(macro.body[i + 2] as Token), token.file)) body.push(place(joined));
        i += 2;
        continue;
      }
      const value = values.get(part.text);
      if (value === undefined || part.kind !== 'id') {
        body.push(place(part));
        continue;
      }
      const expanded: Token[] = [];
      for (let k = 0; k < value.length; ) k = this.expandAt(value, k, hidden, expanded);
      for (const inner of expanded) body.push(place(inner));
    }
    const nested = new Set(hidden).add(token.text);
    for (let i = 0; i < body.length; ) i = this.expandAt(body, i, nested, out);
    return next;
  }

  /** #if ifadesinin değeri. */
  private condition(tokens: readonly Token[], at: Token): boolean {
    const plain: Token[] = [];
    for (let i = 0; i < tokens.length; ) {
      const token = tokens[i] as Token;
      if (token.text === 'defined') {
        const wrapped = tokens[i + 1]?.text === '(';
        const name = tokens[i + (wrapped ? 2 : 1)]?.text ?? '';
        plain.push({ ...token, kind: 'num', value: this.macros.has(name) ? 1 : 0 });
        i += wrapped ? 4 : 2;
        continue;
      }
      i = this.expandAt(tokens, i, new Set(), plain);
    }
    let index = 0;
    const levels: readonly (readonly string[])[] = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    const unary = (): number => {
      const token = plain[index++];
      if (token === undefined) throw new SketchError('#if ifadesi eksik.', at);
      if (token.text === '!') return unary() === 0 ? 1 : 0;
      if (token.text === '-') return -unary();
      if (token.text === '+') return unary();
      if (token.text === '~') return ~unary();
      if (token.text === '(') {
        const value = level(0);
        index += 1;
        return value;
      }
      return token.kind === 'num' || token.kind === 'char' ? token.value : 0;
    };
    const level = (depth: number): number => {
      const operators = levels[depth];
      if (operators === undefined) return unary();
      let left = level(depth + 1);
      while (operators.includes(plain[index]?.text ?? '')) {
        const operator = (plain[index++] as Token).text;
        const right = level(depth + 1);
        left = foldBinary(operator, left, right) ?? 0;
      }
      return left;
    };
    return level(0) !== 0;
  }
}

/** Sabit ifadelerde iki işlenenli işlem; tanımsızsa undefined. */
export function foldBinary(operator: string, a: number, b: number): number | undefined {
  switch (operator) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? undefined : a / b;
    case '%': return b === 0 ? undefined : a % b;
    case '<<': return a * 2 ** b;
    case '>>': return Math.floor(a / 2 ** b);
    case '&': return a & b;
    case '|': return a | b;
    case '^': return a ^ b;
    case '==': return a === b ? 1 : 0;
    case '!=': return a !== b ? 1 : 0;
    case '<': return a < b ? 1 : 0;
    case '>': return a > b ? 1 : 0;
    case '<=': return a <= b ? 1 : 0;
    case '>=': return a >= b ? 1 : 0;
    case '&&': return a !== 0 && b !== 0 ? 1 : 0;
    case '||': return a !== 0 || b !== 0 ? 1 : 0;
    default: return undefined;
  }
}
