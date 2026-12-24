/** The texts of a tool in the language of the interface. */
import { useMemo } from 'react';
import { useT } from '../app/hooks';
import { sayIn, type Say, type TextTable } from './say';

export { sayIn, type Say, type TextParameters, type TextTable } from './say';

export function useTexts<Table extends TextTable>(table: Table): Say<Table> {
  const { language } = useT();
  return useMemo(() => sayIn(table, language), [table, language]);
}
