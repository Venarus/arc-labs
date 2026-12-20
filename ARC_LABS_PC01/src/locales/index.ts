import { I18n, type MessageKey, type MessageTree } from '../core/i18n/i18n';
import { en } from './en';
import { tr, type Messages } from './tr';

export const LANGUAGES = ['tr', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Turkish is the default interface language of NOTREDA Labs. */
export const DEFAULT_LANGUAGE: Language = 'tr';

export const catalogs: Record<Language, MessageTree> = { tr, en };

/** BCP 47 locale used for number and date formatting. */
export const LOCALE_TAGS: Record<Language, string> = { tr: 'tr-TR', en: 'en-US' };

export type TranslationKey = MessageKey<Messages>;

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

export function createI18n(language: Language = DEFAULT_LANGUAGE): I18n<Messages, Language> {
  return new I18n<Messages, Language>(catalogs, DEFAULT_LANGUAGE, language);
}

export type AppI18n = I18n<Messages, Language>;
export type { Messages };
