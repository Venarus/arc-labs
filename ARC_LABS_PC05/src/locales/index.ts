/**
 * Localisation. Turkish is the default language; English is complete as well.
 * Additional languages are added with `registerLocale` – no code change needed.
 * Messages use {placeholder} interpolation.
 */
import { EN_MESSAGES } from './en';
import { TR_MESSAGES } from './tr';

export type MessageParams = Record<string, string | number>;
export type MessageKey = keyof typeof TR_MESSAGES;
export type MessageDictionary = Record<string, string>;

const dictionaries = new Map<string, MessageDictionary>([
  ['tr', TR_MESSAGES],
  ['en', EN_MESSAGES],
]);

export const DEFAULT_LOCALE = 'tr';

/** Adds or extends a language. Unknown keys fall back to Turkish. */
export function registerLocale(code: string, messages: MessageDictionary): void {
  const existing = dictionaries.get(code);
  dictionaries.set(code, existing ? { ...existing, ...messages } : { ...messages });
}

export function availableLocales(): string[] {
  return [...dictionaries.keys()];
}

function interpolate(template: string, params: MessageParams | undefined): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export function translate(key: MessageKey | string, params?: MessageParams, locale: string = DEFAULT_LOCALE): string {
  const template = dictionaries.get(locale)?.[key] ?? dictionaries.get(DEFAULT_LOCALE)?.[key];
  return template === undefined ? key : interpolate(template, params);
}

export type Translator = (key: MessageKey | string, params?: MessageParams) => string;

export function createTranslator(locale: string = DEFAULT_LOCALE): Translator {
  return (key, params) => translate(key, params, locale);
}

/** Keys that exist in Turkish but are missing from another language (used by tests). */
export function missingKeys(locale: string): string[] {
  const reference = dictionaries.get(DEFAULT_LOCALE) ?? {};
  const target = dictionaries.get(locale) ?? {};
  return Object.keys(reference).filter((key) => !(key in target));
}
