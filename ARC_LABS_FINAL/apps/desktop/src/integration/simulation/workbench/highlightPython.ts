/** Colours a line of MicroPython. What crosses the end of a line is a text in three quotes. */
import type { HighlightedLine, Token, TokenKind } from './highlight';

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/).filter(Boolean));

const KEYWORDS = words(`
  and as assert break class continue def del elif else except finally for from global if import in is lambda
  nonlocal not or pass raise return try while with yield
`);
const TYPES = words('int float str bool list dict set tuple bytes bytearray object self range');
const CONSTANTS = words('True False None');

const TOKEN = /#.*|[rRbBfFuU]{0,2}(?:"{3}|'{3})|[rRbBfFuU]{0,2}(?:"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|@\w+|0[xXbBoO][\da-fA-F_]+|(?:\d[\d_]*\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[\p{L}_][\p{L}\p{N}_]*|\s+|./uy;
export const TRIPLE_QUOTE = /"{3}|'{3}/;

export function highlightPython(line: string, openText: boolean): HighlightedLine {
  const tokens: Token[] = [];
  const push = (kind: TokenKind, text: string): void => {
    if (text === '') return;
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind) last.text += text;
    else tokens.push({ kind, text });
  };
  let position = 0;
  let open = openText;
  while (position < line.length) {
    if (open) {
      const rest = line.slice(position);
      const end = TRIPLE_QUOTE.exec(rest);
      push('string', end ? rest.slice(0, end.index + 3) : rest);
      if (!end) return { tokens, openComment: true };
      position += end.index + 3;
      open = false;
      continue;
    }
    TOKEN.lastIndex = position;
    const text = TOKEN.exec(line)?.[0] ?? line.charAt(position);
    position += text.length;
    if (text.startsWith('#')) push('comment', text);
    else if (/^\w{0,2}(?:"{3}|'{3})$/.test(text)) {
      push('string', text);
      open = true;
    } else if (/^\w{0,2}["']/.test(text)) push('string', text);
    else if (text.startsWith('@')) push('directive', text);
    else if (/^\.?\d/.test(text)) push('number', text);
    else if (/^[\p{L}_]/u.test(text)) {
      if (KEYWORDS.has(text)) push('keyword', text);
      else if (CONSTANTS.has(text) || /^[A-Z][A-Z\d_]{2,}$/.test(text)) push('constant', text);
      else if (TYPES.has(text)) push('type', text);
      else push(/^\s*\(/.test(line.slice(position)) ? 'function' : 'plain', text);
    } else push('plain', text);
  }
  return { tokens, openComment: open };
}
