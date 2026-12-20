/**
 * The command catalogue (apps/desktop/src/renderer/app/commandCatalogue): registration rules,
 * search and ranking, recently used commands.
 */
import { describe, expect, it } from 'vitest';
import { CommandCatalogue, normalizeForSearch, rememberCommand, scoreCommand, searchCommands, type Command } from '../../apps/desktop/src/renderer/app/commandCatalogue';

const noop = (): void => undefined;
const command = (id: string, title: string, extra: Partial<Command> = {}): Command => ({ id, category: 'file', title, run: noop, ...extra });

const COMMANDS: Command[] = [
  command('file.save', 'Kaydet', { shortcut: 'Ctrl+S', description: 'Projeyi dosyasına kaydeder.' }),
  command('file.save-as', 'Farklı kaydet'),
  command('simulation.run', 'Simülasyonu çalıştır', { category: 'simulation', keywords: ['başlat', 'start'] }),
  command('simulation.analysis:transient', 'Analiz türü: Geçici durum', { category: 'simulation' }),
  command('workspace.schematic', 'Çalışma alanı: Şematik', { category: 'schematic' }),
  command('component.find:c1', 'R1 — Direnç (eksenel)', { category: 'component', keywords: ['R1', 'resistor-axial', '330'], searchOnly: true }),
  command('component.place:led-5mm', 'Tezgâha yerleştir: LED (5 mm)', { category: 'component', keywords: ['led-5mm'], searchOnly: true }),
  command('help.about', 'Arc Labs hakkında', { category: 'help' }),
];

describe('normalising for search', () => {
  it('ignores case and Turkish diacritics', () => {
    expect(normalizeForSearch('ŞEMATİK')).toBe('sematik');
    expect(normalizeForSearch('Çalışma alanı')).toBe('calisma alani');
    expect(normalizeForSearch('Görünüm IĞDIR')).toBe('gorunum igdir');
  });
});

describe('scoring and search', () => {
  it('every word of the query must be found; titles count more than descriptions', () => {
    const save = COMMANDS[0] as Command;
    expect(scoreCommand(save, 'kaydet')).toBeGreaterThan(scoreCommand(save, 'projeyi'));
    expect(scoreCommand(save, 'projeyi')).toBeGreaterThan(0);
    expect(scoreCommand(save, 'kaydet simülasyon')).toBe(0);
  });

  it('finds commands without diacritics, by keyword, by category and by letters in order', () => {
    const ids = (query: string): string[] => searchCommands(COMMANDS, query, { categoryLabels: { schematic: 'Şematik', simulation: 'Simülasyon' } }).map((match) => match.command.id);
    expect(ids('simulasyon calistir')[0]).toBe('simulation.run');
    expect(ids('baslat')[0]).toBe('simulation.run');
    expect(ids('sematik')[0]).toBe('workspace.schematic');
    expect(ids('gecici')[0]).toBe('simulation.analysis:transient');
    expect(ids('r1')[0]).toBe('component.find:c1');
    expect(ids('330')[0]).toBe('component.find:c1');
    expect(ids('kydt')).toContain('file.save');
    expect(ids('fk')[0]).toBe('file.save-as');
    expect(ids('zzz')).toEqual([]);
  });

  it('letters picked from different words of a long title do not match', () => {
    const long = command('component.place:tl494', 'Tezgâha yerleştir: TL494 darbe genişlik modülasyonu (PWM) denetleyici', { category: 'component', searchOnly: true });
    const preset = command('layout.preset:simulation', 'Yerleşim: Simülasyon (tezgâh, özellikler ve tanılama)', { category: 'workspace' });
    expect(scoreCommand(long, 'yerlesim simulasyon')).toBe(0);
    expect(searchCommands([long, preset], 'yerleşim simülasyon').map((match) => match.command.id)).toEqual(['layout.preset:simulation']);
    // The part is still found by the words of its name.
    expect(scoreCommand(long, 'tl494')).toBeGreaterThan(0);
    expect(scoreCommand(long, 'darbe genislik')).toBeGreaterThan(0);
  });

  it('a word at the start of the title ranks first; the shorter title wins a tie', () => {
    const ids = searchCommands(COMMANDS, 'kaydet').map((match) => match.command.id);
    expect(ids.slice(0, 2)).toEqual(['file.save', 'file.save-as']);
  });

  it('without a query: recent commands first, commands only for a search are left out', () => {
    const matches = searchCommands(COMMANDS, '', { recent: ['help.about', 'simulation.run'] });
    expect(matches.slice(0, 2).map((match) => [match.command.id, match.recent])).toEqual([
      ['help.about', true],
      ['simulation.run', true],
    ]);
    expect(matches.some((match) => match.command.searchOnly)).toBe(false);
    expect(matches).toHaveLength(COMMANDS.length - 2);
    // With a query a recent command gets a small advantage: it decides between close matches ...
    expect(searchCommands(COMMANDS, 'kay')[0]?.command.id).toBe('file.save');
    expect(searchCommands(COMMANDS, 'kay', { recent: ['file.save-as'] })[0]?.command.id).toBe('file.save-as');
    // ... but never outranks a command whose title is exactly what was typed.
    expect(searchCommands(COMMANDS, 'kaydet', { recent: ['file.save-as'] })[0]?.command.id).toBe('file.save');
  });

  it('the result list is limited', () => {
    const many = Array.from({ length: 200 }, (_, index) => command(`file.export:f${index}`, `Dışa aktar: biçim ${index}`));
    expect(searchCommands(many, 'dışa', { limit: 25 })).toHaveLength(25);
  });

  it('remembers the most recent command first, without duplicates, up to a limit', () => {
    expect(rememberCommand(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(rememberCommand(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
});

describe('catalogue', () => {
  it('collects providers, refuses duplicate and malformed identifiers and survives a failing provider', () => {
    const catalogue = new CommandCatalogue<{ ready: boolean }>();
    const errors: string[] = [];
    catalogue.register('one', (context) => (context.ready ? [command('file.save', 'Kaydet'), command('Bad Id', 'Bozuk')] : []));
    catalogue.register('two', () => [command('file.save', 'Kopya'), command('help.about', 'Hakkında')]);
    const remove = catalogue.register('broken', () => {
      throw new Error('provider failed');
    });
    const listed = catalogue.list({ ready: true }, (provider, error) => errors.push(`${provider}: ${(error as Error).message}`));
    expect(listed.map((entry) => entry.id)).toEqual(['file.save', 'help.about']);
    expect(errors).toEqual(['one: Malformed command id "Bad Id"', 'two: Duplicate command id "file.save"', 'broken: provider failed']);
    // Context-aware: a provider offers nothing when its command cannot run.
    expect(catalogue.list({ ready: false }).map((entry) => entry.id)).toEqual(['file.save', 'help.about']);
    expect(catalogue.find({ ready: false }, 'file.save')?.title).toBe('Kopya');
    remove();
    expect(catalogue.list({ ready: true }).length).toBe(2);
  });
});
