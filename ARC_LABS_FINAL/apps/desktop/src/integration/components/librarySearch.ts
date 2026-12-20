/**
 * Search of the component library panel: what a query matches and how well.
 *
 * A student types what comes to mind - "direnc" without the cedilla, "555", "pil" - and expects the
 * everyday part at the top: the axial resistor before a resistor array, the NE555 before the
 * 2N5551 transistor whose number merely contains the digits, the 9 V battery before a battery
 * protection IC. The functions here fold the text (case, Turkish letters, accents) and score a
 * component against a query; the panel shows the best matches first.
 */
import { readLibraryExtension } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';

const TURKISH_FOLDS: Readonly<Record<string, string>> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/**
 * Text as the search compares it: lower case by the rules of Turkish ("I" is "ı", "İ" is "i"),
 * then the Turkish letters and every accented letter reduced to their base letter.
 */
export function foldText(text: string): string {
  return text
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşü]/g, (letter) => TURKISH_FOLDS[letter] ?? letter)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '');
}

/** The words of a folded text: runs of letters and digits. */
function wordsOf(folded: string): string[] {
  return folded.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
}

/** What the search knows about one component, prepared once per library and language. */
export interface SearchEntry {
  /** Folded name, and its words. */
  name: string;
  nameWords: readonly string[];
  /** Words of the identifier, the part number and the manufacturer. */
  identifierWords: readonly string[];
  /** Words of the tags, the group of the package and the package of the part. */
  otherWords: readonly string[];
  /** Everything above in one folded text: a term that is not in here does not match. */
  haystack: string;
  /**
   * Added to the score of a match: an everyday part of the core library ranks before a variant.
   * Parts with the same score keep the order of the library, which lists the common form first.
   */
  boost: number;
}

export interface SearchEntryOptions {
  /** The part has a simulation model: what a student usually builds with. */
  simulated?: boolean;
}

export function buildSearchEntry(definition: ComponentDefinition, name: string, options: SearchEntryOptions = {}): SearchEntry {
  const extension = readLibraryExtension(definition);
  const foldedName = foldText(name);
  const alternateName = foldText(definition.name.tr);
  const identifiers = foldText([definition.id, definition.partNumber ?? '', definition.manufacturer ?? ''].join(' '));
  const other = foldText([extension?.group ? `${extension.group.name.tr} ${extension.group.name.en ?? ''}` : '', extension?.mounting.package ?? '', ...(definition.tags ?? [])].join(' '));
  const nameWords = [...new Set([...wordsOf(foldedName), ...wordsOf(alternateName)])];
  // A part of the core library has no group of a package: it is the common form of its kind.
  const core = extension?.group === undefined;
  return {
    name: foldedName,
    nameWords,
    identifierWords: wordsOf(identifiers),
    otherWords: wordsOf(other),
    haystack: [foldedName, alternateName, identifiers, other].join(' '),
    boost: (core ? 8 : 0) + (options.simulated ? 6 : 0),
  };
}

/** The terms of a query: folded, split at white space. */
export function searchTerms(query: string): string[] {
  return foldText(query)
    .split(/\s+/)
    .filter((term) => term !== '');
}

function wordScore(words: readonly string[], term: string, exact: number, start: number, end: number, inside: number): number {
  let best = 0;
  for (const word of words) {
    if (word === term) return exact;
    if (word.startsWith(term)) best = Math.max(best, start);
    else if (word.endsWith(term)) best = Math.max(best, end);
    else if (word.includes(term)) best = Math.max(best, inside);
  }
  return best;
}

/**
 * How well a component matches the terms: 0 when a term is missing, otherwise higher for better
 * matches. A whole word of the name counts most, then the beginning of a word, its end ("555" in
 * "NE555"), then a match inside a word ("555" in "2N5551"); the same in the identifiers and, lower,
 * in tags and groups.
 */
export function scoreEntry(entry: SearchEntry, terms: readonly string[]): number {
  if (terms.length === 0) return 1;
  let weakest = Number.POSITIVE_INFINITY;
  for (const term of terms) {
    if (!entry.haystack.includes(term)) return 0;
    const score = Math.max(
      wordScore(entry.nameWords, term, 70, 60, 52, 40),
      wordScore(entry.identifierWords, term, 66, 56, 50, 38),
      wordScore(entry.otherWords, term, 45, 34, 30, 25),
      // A term with a space-free match across words ("1/4w") still counts as found.
      20,
    );
    weakest = Math.min(weakest, score);
  }
  const whole = terms.join(' ');
  // Only a name that IS the query is ahead. A name that merely begins with it is not: among parts
  // that match equally well the order of the library decides, and the library lists the everyday
  // form first ("Eksenel Direnç" stays before "Direnç Ağı", whichever of them can be simulated).
  const phrase = entry.name === whole ? 30 : 0;
  return weakest + phrase + entry.boost;
}
