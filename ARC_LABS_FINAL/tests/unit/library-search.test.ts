/**
 * The search of the library panel with the whole library (core and expansion packages): what a
 * student types finds the part, and the everyday part of a kind comes first.
 */
import type { ComponentDefinition } from '@notreda/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildSearchEntry, foldText, scoreEntry, searchTerms, type SearchEntry } from '../../apps/desktop/src/integration/components/librarySearch';
import { loadFullLibrary } from '../support/library';

describe('search of the component library', () => {
  let definitions: ComponentDefinition[];
  let entries: Map<string, SearchEntry>;
  beforeAll(async () => {
    const library = await loadFullLibrary();
    definitions = [...library.definitions.values()];
    entries = new Map(
      definitions.map((definition) => {
        const simulation = library.support.get(definition.id)?.simulation ?? 'none';
        return [definition.id, buildSearchEntry(definition, definition.name.tr, { simulated: simulation !== 'none' && simulation !== 'connectivity' })];
      }),
    );
  });

  /** Identifiers of the matches, best first. */
  const search = (query: string): string[] => {
    const terms = searchTerms(query);
    return definitions
      .map((definition) => ({ id: definition.id, score: scoreEntry(entries.get(definition.id) as SearchEntry, terms) }))
      .filter((match) => match.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((match) => match.id);
  };

  it('folds case, Turkish letters and accents', () => {
    expect(foldText('DİRENÇ')).toBe('direnc');
    expect(foldText('Işık Şiddeti')).toBe('isik siddeti');
    expect(foldText('IC LM358')).toBe('ic lm358');
    expect(foldText('Röle, Göstergé, Âlet')).toBe('role, gosterge, alet');
    expect(searchTerms('  Kondansatör   100 µF ')).toEqual(['kondansator', '100', 'µf']);
  });

  it('finds the same parts with and without Turkish letters', () => {
    for (const [plain, turkish] of [
      ['direnc', 'direnç'],
      ['kondansator', 'kondansatör'],
      ['role', 'röle'],
      ['isik', 'ışık'],
      ['transistor', 'transistör'],
      ['yukseltec', 'yükselteç'],
      ['DIRENC', 'direnç'],
    ] as const) {
      const expected = search(turkish);
      expect(expected.length, turkish).toBeGreaterThan(0);
      expect(search(plain), `${plain} = ${turkish}`).toEqual(expected);
    }
  });

  it('lists the everyday part of a kind first', () => {
    // The plain resistor, not a resistor array or a potentiometer whose description mentions resistance.
    expect(search('direnç')[0]).toBe('resistor-axial');
    expect(search('led')[0]).toBe('led-5mm');
    expect(search('buton')[0]).toBe('button-tactile-6mm');
    // A whole word of the name before a word that merely contains the query.
    expect(search('pil').slice(0, 3).sort()).toEqual(['battery-9v', 'battery-aa', 'battery-coin-cr2032']);
    // The digits end the name of the timer; they are in the middle of "2N5551".
    expect(search('555')[0]).toBe('ic-ne555-dip8');
    expect(search('kondansatör').slice(0, 5)).toEqual(expect.arrayContaining(['capacitor-ceramic-disc', 'capacitor-electrolytic-radial']));
    expect(search('arduino')[0]).toBe('board-arduino-uno-r3');
    expect(search('lm358')[0]).toBe('ic-lm358-dip8');
    expect(search('transistör').slice(0, 2).sort()).toEqual(['transistor-npn-2n3904', 'transistor-pnp-2n3906']);
  });

  it('matches every term of a query and nothing else', () => {
    const matches = search('npn transistör');
    expect(matches[0]).toBe('transistor-npn-2n3904');
    for (const id of matches) {
      const haystack = (entries.get(id) as SearchEntry).haystack;
      expect(haystack, id).toContain('npn');
      expect(haystack, id).toContain('transistor');
    }
    expect(search('xyzabc')).toEqual([]);
    // Without a query every component is a match.
    expect(search('')).toHaveLength(definitions.length);
  });

  it('finds a part by its identifier and by its part number', () => {
    expect(search('led-5mm')[0]).toBe('led-5mm');
    expect(search('2n3904')[0]).toBe('transistor-npn-2n3904');
    expect(search('breadboard-half-400')[0]).toBe('breadboard-half-400');
  });
});
