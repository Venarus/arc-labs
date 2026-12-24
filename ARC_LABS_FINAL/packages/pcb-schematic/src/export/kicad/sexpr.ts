/** Writing of the S-expressions KiCad files consist of. */

export type Atom = string | number;
export type Expression = readonly (Atom | Quoted | Expression)[];

/** Text that stands in quotes; plain strings are keywords. */
export class Quoted {
  constructor(readonly text: string) {}
}

export const quote = (text: string): Quoted => new Quoted(text);

/** Millimetres with at most six digits after the point, never in exponent form. */
export const number = (value: number): string => {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) || rounded === 0 ? '0' : rounded.toFixed(6).replace(/\.?0+$/, '');
};

function atom(item: Atom | Quoted): string {
  if (typeof item === 'number') return number(item);
  if (item instanceof Quoted) return `"${item.text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`;
  return item;
}

const isList = (item: Atom | Quoted | Expression): item is Expression => Array.isArray(item);

export function write(expression: Expression, depth = 0): string {
  const indent = '  '.repeat(depth);
  // A list of atoms stays on one line; nested lists go below each other.
  if (!expression.some(isList)) return `${indent}(${expression.map((item) => atom(item as Atom | Quoted)).join(' ')})`;
  const head = [];
  let index = 0;
  while (index < expression.length && !isList(expression[index] as Atom)) head.push(atom(expression[index++] as Atom | Quoted));
  const rest = expression.slice(index).map((item) => (isList(item) ? write(item, depth + 1) : `${indent}  ${atom(item)}`));
  return `${indent}(${head.join(' ')}\n${rest.join('\n')}\n${indent})`;
}

/** An identifier in the form of a UUID that is always the same for the same name: exporting twice gives the same file. */
export function stableUuid(name: string): string {
  const parts: string[] = [];
  for (let round = 0; round < 4; round += 1) {
    let hash = 0x811c9dc5 ^ (round * 0x9e3779b9);
    for (let index = 0; index < name.length; index += 1) {
      hash ^= name.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
      hash ^= hash >>> 15;
    }
    parts.push((hash >>> 0).toString(16).padStart(8, '0'));
  }
  const hex = parts.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
