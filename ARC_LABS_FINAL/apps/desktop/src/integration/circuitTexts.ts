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
  /** Labels and states of the measured values, by their Turkish text. */
  labels: Record<string, string>;
}

const library = english as EnglishLibrary;
const of = (circuit: Pick<CircuitEntry, 'id'>): EnglishCircuit | undefined => library.circuits[circuit.id];

type Language = 'tr' | 'en';

export const circuitText = {
  category: (category: Pick<CircuitCategory, 'id' | 'name'>, language: Language): string => (language === 'en' ? (library.categories[category.id]?.name ?? category.name) : category.name),
  categoryDescription: (category: CircuitCategory, language: Language): string => (language === 'en' ? (library.categories[category.id]?.description ?? category.description) : category.description),
  title: (circuit: Pick<CircuitEntry, 'id' | 'title'>, language: Language): string => (language === 'en' ? (of(circuit)?.title ?? circuit.title) : circuit.title),
  summary: (circuit: Pick<CircuitEntry, 'id' | 'summary'>, language: Language): string => (language === 'en' ? (of(circuit)?.summary ?? circuit.summary) : circuit.summary),
  explanation: (circuit: Pick<CircuitEntry, 'id' | 'explanation'>, language: Language): readonly string[] => (language === 'en' ? (of(circuit)?.explanation ?? circuit.explanation) : circuit.explanation),
  tryIt: (circuit: Pick<CircuitEntry, 'id' | 'tryIt'>, language: Language): readonly string[] => (language === 'en' ? (of(circuit)?.tryIt ?? circuit.tryIt) : circuit.tryIt),
  label: (text: string, language: Language): string => (language === 'en' ? (library.labels[text] ?? text) : text),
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
