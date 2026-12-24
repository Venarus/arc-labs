/**
 * Texts of the circuit library in the language of the interface. The library itself is Turkish; the English
 * texts stand in a file of their own (education/translations/en.json) and are looked up by circuit.
 */
import type { CircuitCategory, CircuitEntry } from '@notreda/core/src/core/library/circuitLibrary';
import english from '../../../../education/translations/en.json';

interface EnglishCircuit {
  title: string;
  summary: string;
  explanation: string[];
  tryIt: string[];
}

interface EnglishLibrary {
  categories: Record<string, { name: string; description: string }>;
  circuits: Record<string, EnglishCircuit>;
  /** Labels and conditions of the measured values, by their Turkish text. */
  labels: Record<string, string>;
  /** Formulas with words in them, by their Turkish text. */
  formulas: Record<string, string>;
  /** Symbols named after a Turkish word ("V_pil"), for the formulas that need nothing else. */
  symbols: Record<string, string>;
  /** Words that stand alone in such a formula. */
  words: Record<string, string>;
  /** Results that are words. */
  values: Record<string, string>;
}

const library = english as EnglishLibrary;
const of = (circuit: Pick<CircuitEntry, 'id'>): EnglishCircuit | undefined => library.circuits[circuit.id];

type Language = 'tr' | 'en';

/** "2,877" → "2.877"; a comma between two values of a list keeps its space and is left alone. */
const decimalPoints = (text: string): string => text.replace(/(\d),(?=\d)/g, '$1.');

const symbols = Object.entries(library.symbols).map(([from, to]) => [new RegExp(`${from}(?!\\p{L})`, 'gu'), to] as const);
const words = Object.entries(library.words).map(([from, to]) => [new RegExp(`(?<!\\p{L})${from}(?!\\p{L})`, 'gu'), to] as const);

function englishFormula(text: string): string {
  const written = library.formulas[text];
  if (written !== undefined) return written;
  return decimalPoints([...symbols, ...words].reduce((result, [from, to]) => result.replace(from, to), text));
}

/** "2,877 V" → "2.877 V", "% 50" → "50%", "±% 0,1" → "±0.1%", "evet" → "yes". */
function englishValue(text: string): string {
  return library.values[text] ?? decimalPoints(text).replace(/% (\d[\d.]*(?:e-?\d+)?)/, '$1%');
}

export const circuitText = {
  category: (category: Pick<CircuitCategory, 'id' | 'name'>, language: Language): string => (language === 'en' ? (library.categories[category.id]?.name ?? category.name) : category.name),
  categoryDescription: (category: CircuitCategory, language: Language): string => (language === 'en' ? (library.categories[category.id]?.description ?? category.description) : category.description),
  title: (circuit: Pick<CircuitEntry, 'id' | 'title'>, language: Language): string => (language === 'en' ? (of(circuit)?.title ?? circuit.title) : circuit.title),
  summary: (circuit: Pick<CircuitEntry, 'id' | 'summary'>, language: Language): string => (language === 'en' ? (of(circuit)?.summary ?? circuit.summary) : circuit.summary),
  explanation: (circuit: Pick<CircuitEntry, 'id' | 'explanation'>, language: Language): readonly string[] => (language === 'en' ? (of(circuit)?.explanation ?? circuit.explanation) : circuit.explanation),
  tryIt: (circuit: Pick<CircuitEntry, 'id' | 'tryIt'>, language: Language): readonly string[] => (language === 'en' ? (of(circuit)?.tryIt ?? circuit.tryIt) : circuit.tryIt),
  label: (text: string, language: Language): string => (language === 'en' ? (library.labels[text] ?? text) : text),
  formula: (text: string, language: Language): string => (language === 'en' ? englishFormula(text) : text),
  /** A result, a tolerance or the value of a part. */
  value: (text: string, language: Language): string => (language === 'en' ? englishValue(text) : text),
  /** A sentence of "try it", found by its Turkish text. */
  sentence: (text: string, language: Language): string => (language === 'en' ? (sentences().get(text) ?? text) : text),
};

let known: Map<string, string> | null = null;
let turkish: readonly CircuitEntry[] = [];

/** The Turkish library, once it was read: only then can its sentences be found. */
export function setTurkishLibrary(circuits: readonly CircuitEntry[]): void {
  turkish = circuits;
  known = null;
}

function sentences(): Map<string, string> {
  known ??= new Map(turkish.flatMap((circuit) => circuit.tryIt.map((text, index) => [text, of(circuit)?.tryIt[index] ?? text] as const)));
  return known;
}
