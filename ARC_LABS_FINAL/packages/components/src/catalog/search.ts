/**
 * Turkish-aware catalog search. Text is folded so that "direnc", "DİRENÇ" and "direnç" match each
 * other, and every query word must be found somewhere in the entry (AND semantics, prefix friendly).
 * The index is a flat array, which stays fast for tens of thousands of entries.
 */
import type { CatalogEntry } from '../shared/types.js';

const FOLD: Record<string, string> = {
  ç: 'c', ğ: 'g', ı: 'i', i̇: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u',
};

/** Lower-case, strip diacritics and Turkish-specific letters, collapse punctuation to spaces. */
export function normalizeText(text: string): string {
  const lowered = text.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  let folded = '';
  for (const character of lowered.normalize('NFC')) {
    folded += FOLD[character] ?? character;
  }
  return folded
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.+#]+/g, ' ')
    .trim();
}

export interface SearchIndexEntry {
  entry: CatalogEntry;
  name: string;
  keywords: string;
  identifiers: string;
  summary: string;
}

export interface SearchOptions {
  /** Maximum number of results (default: no limit). */
  limit?: number;
}

export interface SearchResult {
  entry: CatalogEntry;
  score: number;
}

export function buildSearchIndex(entries: CatalogEntry[]): SearchIndexEntry[] {
  return entries.map((entry) => ({
    entry,
    name: normalizeText(`${entry.names.tr} ${entry.names.en ?? ''}`),
    keywords: normalizeText(entry.keywords.join(' ')),
    identifiers: normalizeText(
      `${entry.id} ${entry.variant.partNumber ?? ''} ${entry.variant.manufacturer ?? ''} ${entry.variant.package ?? ''} ${entry.referenceDesignatorPrefix}`,
    ),
    summary: normalizeText(entry.summary?.tr ?? ''),
  }));
}

function scoreField(field: string, token: string, weight: number): number {
  if (field === '') {
    return 0;
  }
  const words = field.split(' ');
  if (words.includes(token)) {
    return weight * 3;
  }
  if (words.some((word) => word.startsWith(token))) {
    return weight * 2;
  }
  return field.includes(token) ? weight : 0;
}

export function searchIndex(index: SearchIndexEntry[], query: string, options: SearchOptions = {}): SearchResult[] {
  const tokens = normalizeText(query).split(' ').filter((token) => token.length > 0);
  if (tokens.length === 0) {
    const all = index.map((item) => ({ entry: item.entry, score: 0 }));
    return options.limit ? all.slice(0, options.limit) : all;
  }
  const results: SearchResult[] = [];
  for (const item of index) {
    let total = 0;
    let matchedAll = true;
    for (const token of tokens) {
      const score =
        scoreField(item.name, token, 8) +
        scoreField(item.keywords, token, 5) +
        scoreField(item.identifiers, token, 4) +
        scoreField(item.summary, token, 1);
      if (score === 0) {
        matchedAll = false;
        break;
      }
      total += score;
    }
    if (matchedAll) {
      results.push({ entry: item.entry, score: total });
    }
  }
  results.sort((a, b) => b.score - a.score || a.entry.typeNumber - b.entry.typeNumber || a.entry.id.localeCompare(b.entry.id));
  return options.limit ? results.slice(0, options.limit) : results;
}
