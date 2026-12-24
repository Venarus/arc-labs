/**
 * The English texts of the circuit library: every text of the Turkish library has one, it says as much
 * (same number of paragraphs, same numbers), and nothing Turkish is left in what a user of the English
 * interface reads. A circuit that is added or changed without its translation fails here.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CircuitLibraryIndex } from '@notreda/core/src/core/library/circuitLibrary';
import { circuitText } from '../../apps/desktop/src/integration/circuitTexts';

const root = path.resolve(import.meta.dirname, '../..');
const read = <T>(file: string): T => JSON.parse(readFileSync(path.join(root, file), 'utf8')) as T;

interface English {
  categories: Record<string, { name: string; description: string }>;
  circuits: Record<string, { title: string; summary: string; explanation: string[]; tryIt: string[] }>;
  labels: Record<string, string>;
}

const library = read<CircuitLibraryIndex>('education/library/index.json');
const english = read<English>('education/translations/en.json');
const parts = Object.values(read<{ definitions: Record<string, { name: { tr: string; en?: string } }> }>('education/library/definitions.json').definitions);

/** Letters no English text has, and the Turkish words the symbols and formulas of the library use. */
const TURKISH = /[ğışçöüĞİŞÇÖÜ]|(?<!\p{L})(?:ve|ile|bir|pil|tepe|toplam|etkin|ort|sigorta|kuyruk|ayar|durgun|kur|sil|diyot|kod|evet|tam)(?!\p{L})/u;
const DECIMAL_COMMA = /\d,\d/;

/** The numbers of a text in order of size, without the decimal separator of the language. */
const numbersOf = (text: string): string[] =>
  [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map(([number]) => number.replace(',', '.')).sort();

describe('English texts of the circuit library', () => {
  it('cover every category and every circuit, and no circuit that does not exist', () => {
    expect(Object.keys(english.categories).sort()).toEqual(library.categories.map((category) => category.id).sort());
    expect(Object.keys(english.circuits).sort()).toEqual(library.circuits.map((circuit) => circuit.id).sort());
  });

  it('say as much as the Turkish texts', () => {
    const differences = library.circuits.flatMap((circuit) => {
      const text = english.circuits[circuit.id];
      if (!text) return [circuit.id];
      const found: string[] = [];
      if (text.explanation.length !== circuit.explanation.length) found.push(`${circuit.id}: paragraphs`);
      if (text.tryIt.length !== circuit.tryIt.length) found.push(`${circuit.id}: suggestions`);
      if ([text.title, text.summary, ...text.explanation, ...text.tryIt].some((part) => part.trim() === '')) found.push(`${circuit.id}: empty`);
      return found;
    });
    expect(differences).toEqual([]);
  });

  it('have a label for every measured quantity', () => {
    const missing = library.circuits.flatMap((circuit) =>
      circuit.results.flatMap((result) => [result.label, result.when].filter((label): label is string => label !== undefined && !(label in english.labels))),
    );
    expect(missing).toEqual([]);
  });

  it('leave no Turkish and no decimal comma in formulas, results and tolerances', () => {
    const left = library.circuits.flatMap((circuit) =>
      circuit.results.flatMap((result) =>
        [
          circuitText.label(result.label, 'en'),
          result.when ? circuitText.label(result.when, 'en') : '',
          circuitText.formula(result.formula, 'en'),
          circuitText.value(result.expected, 'en'),
          circuitText.value(result.simulated, 'en'),
          circuitText.value(result.tolerance, 'en'),
        ].filter((text) => TURKISH.test(text) || DECIMAL_COMMA.test(text)),
      ),
    );
    expect([...new Set(left)]).toEqual([]);
  });

  it('keep the numbers of the formulas and of the results', () => {
    const changed = library.circuits.flatMap((circuit) =>
      circuit.results.flatMap((result) =>
        ([
          [result.formula, circuitText.formula(result.formula, 'en')],
          [result.expected, circuitText.value(result.expected, 'en')],
          [result.tolerance, circuitText.value(result.tolerance, 'en')],
        ] as const).filter(([turkish, translated]) => numbersOf(turkish).join() !== numbersOf(translated).join()),
      ),
    );
    expect(changed).toEqual([]);
  });

  it('name every part of the lists of materials', () => {
    const named = new Set(parts.filter((part) => part.name.en).map((part) => part.name.tr));
    const missing = new Set(library.circuits.flatMap((circuit) => circuit.materials.filter((material) => !named.has(material.name)).map((material) => material.name)));
    expect([...missing]).toEqual([]);
  });

  it('write values the English way', () => {
    expect(circuitText.value('2,877 V', 'en')).toBe('2.877 V');
    expect(circuitText.value('±% 0,1', 'en')).toBe('±0.1%');
    expect(circuitText.value('% 50', 'en')).toBe('50%');
    expect(circuitText.formula('V = V_pil · R2 / (R1 + R2)', 'en')).toBe('V = V_bat · R2 / (R1 + R2)');
    expect(circuitText.value('2,877 V', 'tr')).toBe('2,877 V');
  });
});
