/**
 * Lightweight, dependency-free localization with compile-time checked keys.
 * Catalogs are plain nested objects (`src/locales/*.ts`); keys are dot paths.
 */
export interface MessageTree {
  [key: string]: string | MessageTree;
}

/** Union of all dot-separated leaf paths of a message tree. */
export type MessageKey<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : T[K] extends MessageTree
      ? MessageKey<T[K], `${Prefix}${K}.`>
      : never;
}[keyof T & string];

/** Same shape as `T` with every leaf typed as `string` (used to type-check translations). */
export type MessageShape<T> = { [K in keyof T]: T[K] extends string ? string : MessageShape<T[K]> };

export type MessageParams = Record<string, string | number>;

function lookup(tree: MessageTree, key: string): string | undefined {
  let node: string | MessageTree | undefined = tree;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || !Object.prototype.hasOwnProperty.call(node, part)) return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** Replaces `{name}` placeholders. Unknown placeholders are left untouched. */
export function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder,
  );
}

/** Lists every leaf key of a catalog (used by tests to verify catalog parity). */
export function listMessageKeys(tree: MessageTree, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') keys.push(`${prefix}${key}`);
    else keys.push(...listMessageKeys(value, `${prefix}${key}.`));
  }
  return keys;
}

export class I18n<Catalog extends MessageTree, Language extends string> {
  private language: Language;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly catalogs: Record<Language, MessageTree>,
    private readonly fallbackLanguage: Language,
    initialLanguage: Language = fallbackLanguage,
  ) {
    this.language = initialLanguage;
  }

  getLanguage = (): Language => this.language;

  setLanguage(language: Language): void {
    if (language === this.language || !this.catalogs[language]) return;
    this.language = language;
    for (const listener of [...this.listeners]) listener();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Translates a statically known key. */
  t = (key: MessageKey<Catalog>, params?: MessageParams): string => this.translate(key, params);

  /** Translates a key assembled at runtime; returns `fallback` (or the key) when missing. */
  tx = (key: string, params?: MessageParams, fallback?: string): string => this.translate(key, params, fallback);

  has(key: string): boolean {
    return lookup(this.catalogs[this.language], key) !== undefined || lookup(this.catalogs[this.fallbackLanguage], key) !== undefined;
  }

  private translate(key: string, params?: MessageParams, fallback?: string): string {
    const template = lookup(this.catalogs[this.language], key) ?? lookup(this.catalogs[this.fallbackLanguage], key);
    return template === undefined ? (fallback ?? key) : interpolate(template, params);
  }
}
