import type { EngineError, MessageParams, ValidationIssue } from '../shared/errors';
import { en } from './en';
import { tr } from './tr';
import type { LocaleMessages, MessageKey } from './tr';

/**
 * Localization of all user-visible engine text.
 *
 * Turkish ("tr") is the default and the reference catalogue: its keys define `MessageKey`.
 * Additional languages are registered with `registerLocale`; missing keys fall back to the
 * fallback locale and finally to Turkish.
 */

export type { LocaleMessages, MessageKey };

export const DEFAULT_LOCALE = 'tr';

export type LocaleListener = (locale: string) => void;

const PLACEHOLDER = /\{(\w+)\}/g;

export function formatMessage(template: string, params: MessageParams = {}): string {
  return template.replace(PLACEHOLDER, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export class I18n {
  private readonly catalogues = new Map<string, Partial<LocaleMessages>>();
  private readonly listeners = new Set<LocaleListener>();
  private current: string;
  private fallback: string;

  constructor(locale: string = DEFAULT_LOCALE, fallback: string = DEFAULT_LOCALE) {
    this.catalogues.set('tr', tr);
    this.catalogues.set('en', en);
    this.current = this.catalogues.has(locale) ? locale : DEFAULT_LOCALE;
    this.fallback = this.catalogues.has(fallback) ? fallback : DEFAULT_LOCALE;
  }

  get locale(): string {
    return this.current;
  }

  get availableLocales(): string[] {
    return Array.from(this.catalogues.keys());
  }

  /** Adds a language or overrides individual messages of an existing one. */
  registerLocale(locale: string, messages: Partial<LocaleMessages>): void {
    this.catalogues.set(locale, { ...this.catalogues.get(locale), ...messages });
  }

  /** Switches the active language. Unknown languages are ignored and `false` is returned. */
  setLocale(locale: string): boolean {
    if (!this.catalogues.has(locale)) {
      return false;
    }
    if (locale !== this.current) {
      this.current = locale;
      for (const listener of this.listeners) {
        listener(locale);
      }
    }
    return true;
  }

  subscribe(listener: LocaleListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  has(key: string): key is MessageKey {
    return key in tr;
  }

  /** Translates a message key and substitutes `{name}` placeholders. */
  t(key: MessageKey, params?: MessageParams): string {
    const template =
      this.catalogues.get(this.current)?.[key] ?? this.catalogues.get(this.fallback)?.[key] ?? tr[key] ?? key;
    return formatMessage(template, params);
  }

  /**
   * A number as the current language writes it: a decimal comma in Turkish ("-7,62"), a decimal
   * point in English. Used for the readouts next to the pointer.
   */
  number(value: number, decimals = 2): string {
    const text = value.toFixed(decimals);
    return this.current === 'en' ? text : text.replace('.', ',');
  }

  /** Localized, human readable text for an engine error. */
  errorMessage(error: Pick<EngineError, 'code' | 'params'>): string {
    return this.t(`error.${error.code}`, error.params);
  }

  /** Localized text for a validation issue. */
  issueMessage(entry: ValidationIssue): string {
    return this.t(`error.${entry.code}`, entry.params);
  }
}
