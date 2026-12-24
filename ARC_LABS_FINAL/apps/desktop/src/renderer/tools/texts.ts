/**
 * Texts of the tools: every text stands next to its translation, so neither language can be forgotten.
 * `{name}` in a text is replaced by the parameter of that name.
 */
import { useMemo } from 'react';
import { useT } from '../app/hooks';

export type TextTable = Readonly<Record<string, readonly [turkish: string, english: string]>>;
export type TextParameters = Readonly<Record<string, string | number>>;
export type Say<Table extends TextTable> = (key: keyof Table, parameters?: TextParameters) => string;

export function sayIn<Table extends TextTable>(table: Table, language: 'tr' | 'en'): Say<Table> {
  return (key, parameters) => {
    const pair = table[key] as readonly [string, string];
    const text = language === 'en' ? pair[1] : pair[0];
    return parameters ? text.replace(/\{(\w+)\}/g, (whole, name: string) => String(parameters[name] ?? whole)) : text;
  };
}

/** The texts of a table in the language of the interface. */
export function useTexts<Table extends TextTable>(table: Table): Say<Table> {
  const { language } = useT();
  return useMemo(() => sayIn(table, language), [table, language]);
}
