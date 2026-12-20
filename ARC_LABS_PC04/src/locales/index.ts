import type { DiagnosticCode } from '../diagnostics/codes.ts';
import { EN_DIAGNOSTICS } from './en.ts';
import { TR_DIAGNOSTICS } from './tr.ts';
import type { DiagnosticText } from './tr.ts';

export type Locale = 'tr' | 'en';
export const DEFAULT_LOCALE: Locale = 'tr';

const TABLES: Record<Locale, Record<DiagnosticCode, DiagnosticText>> = {
  tr: TR_DIAGNOSTICS,
  en: EN_DIAGNOSTICS,
};

/** `{ad}` yer tutucularını doldurur; verilmeyen parametreler boş bırakılmaz, `?` yazılır. */
export function interpolate(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = params[name];
    return value === undefined ? '?' : String(value);
  });
}

export function diagnosticText(
  code: DiagnosticCode,
  params: Record<string, string | number>,
  locale: Locale = DEFAULT_LOCALE,
): { message: string; hint?: string } {
  const entry = TABLES[locale][code];
  const message = interpolate(entry.message, params);
  if (entry.hint === undefined) return { message };
  return { message, hint: interpolate(entry.hint, params) };
}

export type { DiagnosticText };
export { TR_DIAGNOSTICS, EN_DIAGNOSTICS };
