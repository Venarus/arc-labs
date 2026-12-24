/**
 * Splits Arduino C++ source into coloured pieces for the code editor. A line is coloured on its own;
 * the only thing that crosses a line end is a block comment, so the state between two lines is one bit.
 */
import { highlightPython, TRIPLE_QUOTE } from './highlightPython';

export type TokenKind = 'plain' | 'comment' | 'string' | 'number' | 'keyword' | 'type' | 'constant' | 'function' | 'directive';

export interface Token {
  kind: TokenKind;
  text: string;
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/).filter(Boolean));

const KEYWORDS = words(`
  if else for while do switch case break continue return default const static volatile struct class public private
  protected enum typedef new delete this sizeof virtual override operator namespace using inline extern constexpr
`);

const TYPES = words(`
  void int long short char byte bool boolean float double unsigned signed word auto String size_t
  int8_t uint8_t int16_t uint16_t int32_t uint32_t int64_t uint64_t
`);

const CONSTANTS = words(`
  HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN LED_BUILTIN true false nullptr NULL PI TWO_PI HALF_PI
  DEC HEX OCT BIN MSBFIRST LSBFIRST RISING FALLING CHANGE SDA SCL MOSI MISO SCK SS PROGMEM
`);

const PIN_NAME = /^(?:A\d{1,2}|D\d{1,2}|P[A-H]\d{1,2}|GP\d{1,2})$/;

const TOKEN = /\/\/.*|\/\*|"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|#\s*[a-z]+|0[xX][0-9a-fA-F']+[uUlL]*|0[bB][01']+[uUlL]*|(?:\d[\d']*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fFuUlL]*|[A-Za-z_]\w*|\s+|[^\sA-Za-z_0-9]/gy;

export interface HighlightedLine {
  tokens: Token[];
  /** A block comment is still open at the end of the line. */
  openComment: boolean;
}

/** Colours one line. `openComment` tells whether a block comment runs into it from above. */
export function highlightLine(line: string, openComment = false, python = false): HighlightedLine {
  if (python) return highlightPython(line, openComment);
  const tokens: Token[] = [];
  const push = (kind: TokenKind, text: string): void => {
    if (text === '') return;
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind) last.text += text;
    else tokens.push({ kind, text });
  };

  let position = 0;
  if (openComment) {
    const end = line.indexOf('*/');
    if (end < 0) {
      push('comment', line);
      return { tokens, openComment: true };
    }
    push('comment', line.slice(0, end + 2));
    position = end + 2;
  }

  let include = false;
  while (position < line.length) {
    TOKEN.lastIndex = position;
    const text = TOKEN.exec(line)?.[0] ?? line.charAt(position);
    const next = position + text.length;
    const first = text.charAt(0);
    if (text.startsWith('//')) {
      push('comment', text);
    } else if (text === '/*') {
      const end = line.indexOf('*/', next);
      if (end < 0) {
        push('comment', line.slice(position));
        return { tokens, openComment: true };
      }
      push('comment', line.slice(position, end + 2));
      position = end + 2;
      continue;
    } else if (first === '#') {
      push('directive', text);
      include = /include$/.test(text);
    } else if (include && first === '<') {
      const end = line.indexOf('>', next);
      const stop = end < 0 ? line.length : end + 1;
      push('string', line.slice(position, stop));
      position = stop;
      continue;
    } else if (first === '"' || first === "'") {
      push('string', text);
    } else if (/[0-9]/.test(first) || (first === '.' && text.length > 1)) {
      push('number', text);
    } else if (/[A-Za-z_]/.test(first)) {
      if (KEYWORDS.has(text)) push('keyword', text);
      else if (TYPES.has(text)) push('type', text);
      else if (CONSTANTS.has(text) || PIN_NAME.test(text)) push('constant', text);
      else if (/^\s*\(/.test(line.slice(next))) push('function', text);
      else push('plain', text);
    } else {
      push('plain', text);
    }
    position = next;
  }
  return { tokens, openComment: false };
}

/** For every line whether a block comment runs into it: what the editor needs to colour lines one by one. */
export function commentStates(lines: readonly string[], python = false): boolean[] {
  const states: boolean[] = [];
  let open = false;
  for (const line of lines) {
    states.push(open);
    // Colouring a line is only needed for the state when the line can change it.
    if (python ? TRIPLE_QUOTE.test(line) : open ? line.includes('*/') : line.includes('/*')) open = highlightLine(line, open, python).openComment;
  }
  return states;
}

/** True when the position lies inside a comment or a string: no suggestions are offered there. */
export function insideTextOrComment(line: string, column: number, openComment: boolean, python = false): boolean {
  const { tokens, openComment: open } = highlightLine(line.slice(0, column), openComment, python);
  const last = tokens[tokens.length - 1];
  if (!last) return open;
  if (last.kind === 'comment') return open || python || last.text.startsWith('//');
  if (last.kind !== 'string') return false;
  if (python && open) return true;
  const quote = /["'<]/.exec(last.text)?.[0] ?? '';
  return quote === '<' ? !last.text.endsWith('>') : last.text.length === 1 || !last.text.endsWith(quote);
}
