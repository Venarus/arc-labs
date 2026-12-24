/**
 * The command catalogue: every command a user can run, with what the command palette, the
 * context menus and the tests need to know about it.
 *
 * Commands are produced by providers each time the catalogue is read, in the language of the
 * interface and for the state of the application at that moment (context-aware): a command that
 * cannot run now is not offered. Providers wrap the application's own actions; the catalogue
 * never changes the project itself.
 *
 * This module is pure (no services, no DOM), so search and ranking are tested in Node.
 */

export const COMMAND_CATEGORIES = ['file', 'edit', 'view', 'workspace', 'component', 'simulation', 'schematic', 'pcb', 'tools', 'help'] as const;
export type CommandCategory = (typeof COMMAND_CATEGORIES)[number];

/** Identifier of a command: lower-case words separated by ".", an optional argument after ":". */
export const COMMAND_ID = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*(:[A-Za-z0-9_.:-]{1,120})?$/;

export interface Command {
  id: string;
  category: CommandCategory;
  title: string;
  description?: string;
  /** Further words the command is found by (synonyms, the reference of a part …). */
  keywords?: readonly string[];
  /** Shortcut shown next to the title, e.g. "Ctrl+S". */
  shortcut?: string;
  /**
   * Only offered for a search, never in the list shown before typing (one command per part
   * of the library, for example).
   */
  searchOnly?: boolean;
  run(): void | Promise<unknown>;
}

/** Produces the commands that can run in the given state. */
export type CommandProvider<Context> = (context: Context) => readonly Command[];

export interface CommandMatch {
  command: Command;
  score: number;
  /** The command was used recently (it is listed first when nothing is typed). */
  recent: boolean;
}

/** Lower case without diacritics, "ı" as "i": "Şematik" and "sematik" are the same word. */
export function normalizeForSearch(text: string): string {
  return text
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');
}

const words = (text: string): string[] => normalizeForSearch(text).split(/[^a-z0-9]+/).filter((word) => word.length > 0);

/** True when the characters of `needle` appear in `haystack` in order. */
function isSubsequence(needle: string, haystack: string): boolean {
  let position = 0;
  for (const character of haystack) {
    if (character === needle[position]) position += 1;
    if (position === needle.length) return true;
  }
  return needle.length === 0;
}

/**
 * Score of a command for a query: every word of the query must be found in the title, the
 * keywords, the category or the description; a word that starts a word of the title counts
 * most. Typing errors are forgiven inside one word of the title ("kydt" finds "Kaydet"), and
 * the first letters of the title words find it too ("fk" finds "Farklı kaydet"); letters
 * picked from different words of a long title never match. Returns 0 when the command does
 * not match.
 */
export function scoreCommand(command: Command, query: string, categoryLabel = ''): number {
  const tokens = words(query);
  if (tokens.length === 0) return 1;
  const title = normalizeForSearch(command.title);
  const titleWords = words(command.title);
  const keywords = (command.keywords ?? []).map(normalizeForSearch);
  const keywordWords = keywords.flatMap((keyword) => keyword.split(/[^a-z0-9]+/));
  const category = normalizeForSearch(categoryLabel);
  const description = normalizeForSearch(command.description ?? '');
  const initials = titleWords.map((word) => word[0]).join('');
  let score = 0;
  for (const token of tokens) {
    let best = 0;
    if (titleWords[0]?.startsWith(token)) best = 40;
    else if (titleWords.some((word) => word.startsWith(token))) best = 30;
    else if (title.includes(token)) best = 18;
    else if (keywordWords.some((word) => word.startsWith(token))) best = 14;
    else if (keywords.some((keyword) => keyword.includes(token))) best = 10;
    else if (category.includes(token)) best = 8;
    else if (token.length >= 2 && initials.startsWith(token)) best = 6;
    else if (description.includes(token)) best = 4;
    else if (token.length >= 3 && titleWords.some((word) => word[0] === token[0] && isSubsequence(token, word))) best = 2;
    if (best === 0) return 0;
    score += best;
  }
  if (title === normalizeForSearch(query).trim()) score += 25;
  // Of two equally good matches the shorter title is the more specific one.
  return score + Math.max(0, 10 - title.length / 8);
}

export interface SearchOptions {
  /** Ids of recently used commands, most recent first. */
  recent?: readonly string[];
  /** Label of each category in the language of the interface (also searched). */
  categoryLabels?: Partial<Record<CommandCategory, string>>;
  limit?: number;
}

/**
 * The commands for a query, best first. Without a query: the recently used commands, then the
 * others in the order of their categories (commands marked `searchOnly` are left out).
 */
export function searchCommands(commands: readonly Command[], query: string, options: SearchOptions = {}): CommandMatch[] {
  const recent = options.recent ?? [];
  const recentRank = new Map(recent.map((id, index) => [id, index]));
  const empty = words(query).length === 0;
  // Without a search the list is the overview of everything that can run now: it is shown whole.
  const limit = options.limit ?? (empty ? Number.POSITIVE_INFINITY : 60);
  const categoryOrder = new Map(COMMAND_CATEGORIES.map((category, index) => [category, index]));
  const matches: CommandMatch[] = [];
  for (const command of commands) {
    if (empty && command.searchOnly) continue;
    const base = scoreCommand(command, query, options.categoryLabels?.[command.category] ?? '');
    if (base <= 0) continue;
    const rank = recentRank.get(command.id);
    const recentBonus = rank === undefined ? 0 : empty ? 1000 - rank : Math.max(0, 12 - rank);
    matches.push({ command, score: base + recentBonus, recent: rank !== undefined });
  }
  matches.sort(
    (a, b) =>
      b.score - a.score ||
      (empty ? (categoryOrder.get(a.command.category) ?? 0) - (categoryOrder.get(b.command.category) ?? 0) : 0) ||
      a.command.title.localeCompare(b.command.title, 'tr'),
  );
  return matches.slice(0, limit);
}

/** The recent list after `id` was used: most recent first, no duplicates, at most `limit`. */
export function rememberCommand(recent: readonly string[], id: string, limit = 10): string[] {
  return [id, ...recent.filter((entry) => entry !== id)].slice(0, limit);
}

/** Collects the commands of all providers; refuses duplicate or malformed identifiers. */
export class CommandCatalogue<Context> {
  private readonly providers: { name: string; provide: CommandProvider<Context> }[] = [];

  /** Adds a provider; returns the function that removes it again. */
  register(name: string, provide: CommandProvider<Context>): () => void {
    const entry = { name, provide };
    this.providers.push(entry);
    return () => {
      const index = this.providers.indexOf(entry);
      if (index >= 0) this.providers.splice(index, 1);
    };
  }

  /** The commands that can run in this context. A failing provider is skipped, never fatal. */
  list(context: Context, onError?: (provider: string, error: unknown) => void): Command[] {
    const seen = new Set<string>();
    const commands: Command[] = [];
    for (const provider of this.providers) {
      let provided: readonly Command[];
      try {
        provided = provider.provide(context);
      } catch (error) {
        onError?.(provider.name, error);
        continue;
      }
      for (const command of provided) {
        if (!COMMAND_ID.test(command.id)) {
          onError?.(provider.name, new Error(`Malformed command id "${command.id}"`));
          continue;
        }
        if (seen.has(command.id)) {
          onError?.(provider.name, new Error(`Duplicate command id "${command.id}"`));
          continue;
        }
        seen.add(command.id);
        commands.push(command);
      }
    }
    return commands;
  }

  /** Finds an available command by id. */
  find(context: Context, id: string): Command | undefined {
    return this.list(context).find((command) => command.id === id);
  }
}
