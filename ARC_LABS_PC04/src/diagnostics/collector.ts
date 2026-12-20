import type { Diagnostic, Id, PinReference } from '../shared/types.ts';
import { DEFAULT_LOCALE, diagnosticText } from '../locales/index.ts';
import type { Locale } from '../locales/index.ts';
import { DIAGNOSTIC_CODES } from './codes.ts';
import type { DiagnosticCode } from './codes.ts';

export interface DiagnosticInput {
  params?: Record<string, string | number>;
  componentIds?: Id[];
  pins?: PinReference[];
  netIds?: Id[];
  time?: number;
  /** Aynı anahtara sahip tanılamalar bir kez kaydedilir. Verilmezse kod + etkilenen öğelerden türetilir. */
  dedupeKey?: string;
}

/**
 * Tanılama toplayıcı. İletileri yerelleştirir, yinelenenleri eler ve
 * kayıt sayısını sınırlar (sınır aşılırsa `truncated` işaretlenir).
 */
export class DiagnosticCollector {
  readonly locale: Locale;
  readonly maxEntries: number;
  truncated = false;
  private readonly entries: Diagnostic[] = [];
  private readonly seen = new Set<string>();
  private counter = 0;

  constructor(locale: Locale = DEFAULT_LOCALE, maxEntries = 500) {
    this.locale = locale;
    this.maxEntries = maxEntries;
  }

  add(code: DiagnosticCode, input: DiagnosticInput = {}): Diagnostic | null {
    const info = DIAGNOSTIC_CODES[code];
    const params = input.params ?? {};
    const componentIds = input.componentIds ?? [];
    const pins = input.pins ?? [];
    const netIds = input.netIds ?? [];
    const key =
      input.dedupeKey ??
      `${code}|${componentIds.join(',')}|${pins.map((p) => `${p.componentId}.${p.pinId}`).join(',')}|${netIds.join(',')}`;
    if (this.seen.has(key)) return null;
    this.seen.add(key);
    if (this.entries.length >= this.maxEntries) {
      this.truncated = true;
      return null;
    }
    const text = diagnosticText(code, params, this.locale);
    this.counter += 1;
    const diagnostic: Diagnostic = {
      id: `diag-${this.counter}`,
      code,
      severity: info.severity,
      kind: info.kind,
      category: info.category,
      message: text.message,
      messageKey: code,
      params,
      componentIds: [...componentIds],
      pins: pins.map((p) => ({ componentId: p.componentId, pinId: p.pinId })),
      netIds: [...netIds],
    };
    if (text.hint !== undefined) diagnostic.hint = text.hint;
    if (input.time !== undefined) diagnostic.time = input.time;
    this.entries.push(diagnostic);
    return diagnostic;
  }

  /** Başka bir toplayıcının kayıtlarını (yinelenenleri eleyerek) ekler. */
  merge(other: DiagnosticCollector | readonly Diagnostic[]): void {
    const list = other instanceof DiagnosticCollector ? other.list() : other;
    for (const item of list) {
      const key = `${item.code}|${item.componentIds.join(',')}|${item.pins
        .map((p) => `${p.componentId}.${p.pinId}`)
        .join(',')}|${item.netIds.join(',')}|${item.message}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      if (this.entries.length >= this.maxEntries) {
        this.truncated = true;
        return;
      }
      this.counter += 1;
      this.entries.push({ ...item, id: `diag-${this.counter}` });
    }
  }

  hasErrors(): boolean {
    return this.entries.some((entry) => entry.severity === 'error');
  }

  has(code: DiagnosticCode): boolean {
    return this.entries.some((entry) => entry.code === code);
  }

  list(): Diagnostic[] {
    return this.entries.slice();
  }

  errors(): Diagnostic[] {
    return this.entries.filter((entry) => entry.severity === 'error');
  }

  get size(): number {
    return this.entries.length;
  }
}
