/**
 * SPICE netlist ayrıştırıcı (desteklenen alt küme: SPICE_COMPATIBILITY.md).
 *
 * GÜVENLİK: İçe aktarılan netlist yalnızca VERİ olarak işlenir.
 *  - `.control … .endc` blokları ve kabuk/komut yönergeleri hiçbir zaman
 *    çalıştırılmaz; açık hata (SPICE_FORBIDDEN) ile reddedilir.
 *  - `.include` / `.lib` dosya sisteminden OKUNMAZ. Yalnızca çağıranın verdiği
 *    `resolveInclude` geri çağrısı (izin verilen proje kaynakları) kullanılır;
 *    geri çağrı yoksa yönerge reddedilir.
 *  - Girdi boyutu, iç içe dahil etme derinliği ve eleman sayısı sınırlıdır.
 */

import { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { Locale } from '../locales/index.ts';
import type { Diagnostic } from '../shared/types.ts';
import { parseSpiceNumber } from '../shared/units.ts';

export type SpiceSourceFunction =
  | { type: 'sin'; args: number[] }
  | { type: 'pulse'; args: number[] }
  | { type: 'pwl'; args: number[] };

export interface SpiceElement {
  /** Küçük harfe çevrilmiş eleman adı (ör. "r1"). */
  name: string;
  /** Eleman türü harfi (r, c, l, v, i, d, q, m, e, g, f, h, x). */
  kind: string;
  /** Konumsal belirteçler (ad hariç, parametre atamaları hariç). */
  tokens: string[];
  /** `ad=değer` atamaları (değerler çözümlenmemiş metin). */
  params: Record<string, string>;
  /** Bağımsız kaynaklar: DC değeri, AC genlik/faz ve zaman işlevi. */
  dc?: number;
  ac?: { magnitude: number; phase: number };
  source?: SpiceSourceFunction;
  line: number;
}

export interface SpiceModelCard {
  name: string;
  type: string;
  params: Record<string, number>;
  line: number;
}

export interface SpiceSubcircuit {
  name: string;
  ports: string[];
  elements: SpiceElement[];
  line: number;
}

export type SpiceAnalysis =
  | { type: 'op' }
  | { type: 'dc'; source: string; start: number; stop: number; step: number }
  | { type: 'ac'; sweep: 'dec' | 'oct' | 'lin'; points: number; start: number; stop: number }
  | { type: 'tran'; step: number; stop: number; start: number; maxStep: number | null; uic: boolean };

export interface SpiceNetlist {
  title: string;
  elements: SpiceElement[];
  models: Map<string, SpiceModelCard>;
  subcircuits: Map<string, SpiceSubcircuit>;
  analyses: SpiceAnalysis[];
  options: Record<string, number>;
  parameters: Map<string, number>;
  /** `.temp` veya `.options temp=` (°C). */
  temperatureC: number | null;
  diagnostics: Diagnostic[];
  /** Hata (sözdizimi / yasak yönerge) var mı. */
  ok: boolean;
}

export interface SpiceParseOptions {
  /** En büyük netlist boyutu (bayt; dahil edilen dosyalar dahil). */
  maxBytes?: number;
  maxElements?: number;
  /**
   * `.include` / `.lib` içeriğini sağlayan geri çağrı. Yalnızca açıkça izin verilen proje
   * kaynaklarını döndürmelidir; null dönerse yönerge reddedilir. Verilmezse tüm dahil etmeler reddedilir.
   */
  resolveInclude?: (path: string) => string | null;
  /** İlk satır başlık mı (SPICE geleneği; varsayılan true). */
  firstLineIsTitle?: boolean;
  locale?: Locale;
}

const FORBIDDEN_DIRECTIVES = new Set(['.control', '.endc', '.shell', '.system', '.exec', '.python', '.csparam', '.codemodel', '.osdi', '.pre_osdi', '.load', '.source']);
const IGNORED_DIRECTIVES = new Set(['.save', '.print', '.plot', '.probe', '.meas', '.measure', '.four', '.width', '.backanno', '.end']);
const SUPPORTED_ELEMENTS = new Set(['r', 'c', 'l', 'v', 'i', 'd', 'q', 'm', 'e', 'g', 'f', 'h', 'x']);
const MAX_INCLUDE_DEPTH = 4;

interface LogicalLine {
  text: string;
  line: number;
}

/** Yorumları ayıklar ve devam satırlarını ('+') birleştirir. */
function logicalLines(text: string, firstLineIsTitle: boolean): { title: string; lines: LogicalLine[] } {
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  const lines: LogicalLine[] = [];
  raw.forEach((original, index) => {
    if (index === 0 && firstLineIsTitle) {
      title = original.trim();
      return;
    }
    let line = original;
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('*')) return;
    // Satır içi yorumlar: ';' ve boşlukla ayrılmış '$'
    const semicolon = line.indexOf(';');
    if (semicolon >= 0) line = line.slice(0, semicolon);
    const dollar = line.search(/(^|\s)\$(\s|$)/);
    if (dollar >= 0) line = line.slice(0, dollar);
    line = line.trim();
    if (line.length === 0) return;
    if (line.startsWith('+')) {
      const previous = lines[lines.length - 1];
      if (previous !== undefined) {
        previous.text += ` ${line.slice(1).trim()}`;
        return;
      }
      line = line.slice(1).trim();
    }
    lines.push({ text: line, line: index + 1 });
  });
  return { title, lines };
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[^\s,()=]+|=/g) ?? [];
}

export function parseSpiceNetlist(text: string, options: SpiceParseOptions = {}): SpiceNetlist {
  const diagnostics = new DiagnosticCollector(options.locale ?? 'tr');
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const maxElements = options.maxElements ?? 20_000;
  const netlist: SpiceNetlist = {
    title: '',
    elements: [],
    models: new Map(),
    subcircuits: new Map(),
    analyses: [],
    options: {},
    parameters: new Map(),
    temperatureC: null,
    diagnostics: [],
    ok: false,
  };
  const syntax = (line: number, detail: string): void => {
    diagnostics.add('SPICE_SYNTAX', { params: { line, detail }, dedupeKey: `syntax|${line}|${detail}` });
  };
  const unsupported = (line: number, detail: string): void => {
    diagnostics.add('SPICE_UNSUPPORTED', { params: { line, detail }, dedupeKey: `${line}|${detail}` });
  };
  const forbidden = (line: number, detail: string): void => {
    diagnostics.add('SPICE_FORBIDDEN', { params: { line, detail }, dedupeKey: `forbidden|${line}|${detail}` });
  };
  if (typeof text !== 'string') {
    syntax(0, 'netlist metin olmalı.');
    netlist.diagnostics = diagnostics.list();
    return netlist;
  }
  let totalBytes = text.length;
  if (totalBytes > maxBytes) {
    diagnostics.add('LIMIT_EXCEEDED', { params: { limit: 'maxNetlistBytes', value: totalBytes, max: maxBytes } });
    netlist.diagnostics = diagnostics.list();
    return netlist;
  }

  /** Sayı çözümleme: SPICE ekleri, {parametre} ve çıplak parametre adları. */
  const number = (token: string | undefined, line: number, what: string): number => {
    if (token === undefined) {
      syntax(line, `${what} eksik.`);
      return Number.NaN;
    }
    let cleaned = token;
    if (cleaned.startsWith('{') && cleaned.endsWith('}')) cleaned = cleaned.slice(1, -1).trim();
    if (cleaned.startsWith("'") && cleaned.endsWith("'")) cleaned = cleaned.slice(1, -1).trim();
    const fromParameter = netlist.parameters.get(cleaned);
    if (fromParameter !== undefined) return fromParameter;
    const value = parseSpiceNumber(cleaned);
    if (!Number.isFinite(value)) syntax(line, `${what} sayısal değil: "${token}" (ifadeler desteklenmez).`);
    return value;
  };

  let scope: SpiceSubcircuit | null = null;
  let controlBlock = false;
  let elementCount = 0;

  const parseElement = (tokens: string[], line: number): void => {
    const name = tokens[0] as string;
    const kind = name[0] as string;
    if (!SUPPORTED_ELEMENTS.has(kind)) {
      unsupported(line, `"${name}" eleman türü (${kind.toUpperCase()}) desteklenmiyor; eleman yok sayıldı.`);
      return;
    }
    if (++elementCount > maxElements) {
      if (elementCount === maxElements + 1) diagnostics.add('LIMIT_EXCEEDED', { params: { limit: 'maxComponents', value: elementCount, max: maxElements } });
      return;
    }
    // Parametre atamalarını ayır.
    const positional: string[] = [];
    const params: Record<string, string> = {};
    for (let i = 1; i < tokens.length; i++) {
      if (tokens[i + 1] === '=') {
        const value = tokens[i + 2];
        if (value === undefined) {
          syntax(line, `"${tokens[i]}" parametresinin değeri eksik.`);
          return;
        }
        params[tokens[i] as string] = value;
        i += 2;
      } else if (tokens[i] !== '=') positional.push(tokens[i] as string);
    }
    const element: SpiceElement = { name, kind, tokens: positional, params, line };
    if (kind === 'v' || kind === 'i') {
      // <n+> <n-> [[dc] değer] [ac genlik [faz]] [işlev(...)]
      const rest = positional.slice(2);
      let k = 0;
      while (k < rest.length) {
        const token = rest[k] as string;
        if (token === 'dc') {
          element.dc = number(rest[k + 1], line, 'DC değeri');
          k += 2;
        } else if (token === 'ac') {
          const magnitude = rest[k + 1] !== undefined && Number.isFinite(parseSpiceNumber(rest[k + 1] as string)) ? number(rest[k + 1], line, 'AC genliği') : 1;
          const hasMagnitude = rest[k + 1] !== undefined && Number.isFinite(parseSpiceNumber(rest[k + 1] as string));
          const hasPhase = hasMagnitude && rest[k + 2] !== undefined && Number.isFinite(parseSpiceNumber(rest[k + 2] as string));
          element.ac = { magnitude, phase: hasPhase ? number(rest[k + 2], line, 'AC fazı') : 0 };
          k += 1 + (hasMagnitude ? 1 : 0) + (hasPhase ? 1 : 0);
        } else if (token === 'sin' || token === 'pulse' || token === 'pwl') {
          const args: number[] = [];
          k++;
          while (k < rest.length && !['dc', 'ac', 'sin', 'pulse', 'pwl'].includes(rest[k] as string)) {
            args.push(number(rest[k], line, `${token.toUpperCase()} bağımsız değişkeni`));
            k++;
          }
          element.source = { type: token, args };
        } else if (token === 'exp' || token === 'sffm' || token === 'am' || token === 'trnoise' || token === 'trrandom') {
          unsupported(line, `"${name}": ${token.toUpperCase()} kaynak işlevi desteklenmiyor (DC değeri kullanıldı).`);
          break;
        } else {
          element.dc = number(token, line, 'kaynak değeri');
          k++;
        }
      }
      element.tokens = positional.slice(0, 2);
    }
    if (scope !== null) scope.elements.push(element);
    else netlist.elements.push(element);
  };

  const parseText = (source: string, depth: number, firstLineIsTitle: boolean): void => {
    const { title, lines } = logicalLines(source, firstLineIsTitle);
    if (depth === 0) netlist.title = title;
    for (const { text: lineText, line } of lines) {
      const tokens = tokenize(lineText);
      const head = tokens[0];
      if (head === undefined) continue;
      if (controlBlock) {
        if (head === '.endc') controlBlock = false;
        continue; // blok içeriği hiçbir zaman yorumlanmaz
      }
      if (!head.startsWith('.')) {
        parseElement(tokens, line);
        continue;
      }
      if (head === '.control') {
        controlBlock = true;
        forbidden(line, '.control bloğu (komut betiği) çalıştırılmaz.');
        continue;
      }
      if (FORBIDDEN_DIRECTIVES.has(head)) {
        forbidden(line, `${head} yönergesi desteklenmez ve çalıştırılmaz.`);
        continue;
      }
      if (IGNORED_DIRECTIVES.has(head)) continue;
      switch (head) {
        case '.title':
          netlist.title = lineText.slice(6).trim();
          break;
        case '.include':
        case '.inc':
        case '.lib': {
          const path = lineText.replace(/^\S+\s*/, '').trim().replace(/^["']|["']$/g, '').split(/\s+/)[0] ?? '';
          if (options.resolveInclude === undefined) {
            forbidden(line, `${head} "${path}": dış dosya dahil etme için izin verilen bir kaynak çözücü tanımlı değil.`);
            break;
          }
          if (depth >= MAX_INCLUDE_DEPTH) {
            forbidden(line, `${head} "${path}": iç içe dahil etme derinliği sınırı (${MAX_INCLUDE_DEPTH}) aşıldı.`);
            break;
          }
          const included = options.resolveInclude(path);
          if (included === null) {
            forbidden(line, `${head} "${path}": kaynak izin verilen proje kaynakları arasında değil.`);
            break;
          }
          totalBytes += included.length;
          if (totalBytes > maxBytes) {
            diagnostics.add('LIMIT_EXCEEDED', { params: { limit: 'maxNetlistBytes', value: totalBytes, max: maxBytes } });
            break;
          }
          parseText(included, depth + 1, false);
          break;
        }
        case '.param': {
          for (let i = 1; i + 2 < tokens.length + 1; i += 3) {
            if (tokens[i + 1] !== '=' || tokens[i] === undefined) {
              syntax(line, '.param "ad = değer" biçiminde olmalı.');
              break;
            }
            netlist.parameters.set(tokens[i] as string, number(tokens[i + 2], line, `"${tokens[i]}" parametresi`));
          }
          break;
        }
        case '.model': {
          const name = tokens[1];
          const type = tokens[2];
          if (name === undefined || type === undefined) {
            syntax(line, '.model "ad tür (parametreler)" biçiminde olmalı.');
            break;
          }
          const params: Record<string, number> = {};
          for (let i = 3; i < tokens.length; i += 3) {
            if (tokens[i + 1] !== '=') {
              syntax(line, `.model ${name}: "${tokens[i]}" için "ad = değer" bekleniyor.`);
              break;
            }
            params[tokens[i] as string] = number(tokens[i + 2], line, `.model ${name} ${tokens[i]}`);
          }
          netlist.models.set(name, { name, type, params, line });
          break;
        }
        case '.subckt': {
          if (scope !== null) {
            unsupported(line, 'iç içe .subckt tanımı desteklenmiyor.');
            break;
          }
          const name = tokens[1];
          if (name === undefined) {
            syntax(line, '.subckt adı eksik.');
            break;
          }
          const ports: string[] = [];
          for (let i = 2; i < tokens.length; i++) {
            if (tokens[i + 1] === '=') break; // varsayılan parametreler desteklenmez
            ports.push(tokens[i] as string);
          }
          if (tokens.includes('=')) unsupported(line, `.subckt ${name}: parametreli alt devreler desteklenmiyor (parametreler yok sayıldı).`);
          scope = { name, ports, elements: [], line };
          break;
        }
        case '.ends': {
          if (scope === null) syntax(line, 'eşleşen .subckt olmadan .ends.');
          else netlist.subcircuits.set(scope.name, scope);
          scope = null;
          break;
        }
        case '.op':
          netlist.analyses.push({ type: 'op' });
          break;
        case '.dc': {
          if (tokens.length > 5) unsupported(line, '.dc: iç içe (ikinci kaynak) tarama desteklenmiyor.');
          const source = tokens[1];
          if (source === undefined) {
            syntax(line, '.dc kaynak adı eksik.');
            break;
          }
          const analysis = { type: 'dc' as const, source, start: number(tokens[2], line, '.dc başlangıç'), stop: number(tokens[3], line, '.dc bitiş'), step: number(tokens[4], line, '.dc adım') };
          if (analysis.step === 0) syntax(line, '.dc adımı sıfır olamaz.');
          else netlist.analyses.push(analysis);
          break;
        }
        case '.ac': {
          const sweep = tokens[1];
          if (sweep !== 'dec' && sweep !== 'oct' && sweep !== 'lin') {
            syntax(line, '.ac tarama türü dec, oct veya lin olmalı.');
            break;
          }
          netlist.analyses.push({ type: 'ac', sweep, points: number(tokens[2], line, '.ac nokta sayısı'), start: number(tokens[3], line, '.ac başlangıç frekansı'), stop: number(tokens[4], line, '.ac bitiş frekansı') });
          break;
        }
        case '.tran': {
          const uic = tokens.includes('uic');
          const values = tokens.slice(1).filter((token) => token !== 'uic');
          netlist.analyses.push({
            type: 'tran',
            step: number(values[0], line, '.tran adım'),
            stop: number(values[1], line, '.tran bitiş zamanı'),
            start: values[2] !== undefined ? number(values[2], line, '.tran başlangıç') : 0,
            maxStep: values[3] !== undefined ? number(values[3], line, '.tran en büyük adım') : null,
            uic,
          });
          break;
        }
        case '.options':
        case '.option': {
          for (let i = 1; i < tokens.length; i++) {
            if (tokens[i + 1] === '=') {
              const value = parseSpiceNumber(tokens[i + 2] ?? '');
              if (Number.isFinite(value)) netlist.options[tokens[i] as string] = value;
              i += 2;
            }
          }
          if (netlist.options.temp !== undefined) netlist.temperatureC = netlist.options.temp;
          break;
        }
        case '.temp':
          netlist.temperatureC = number(tokens[1], line, '.temp');
          break;
        case '.ic':
        case '.nodeset':
        case '.global':
        case '.func':
        case '.step':
        case '.noise':
        case '.tf':
        case '.sens':
        case '.pz':
        case '.disto':
          unsupported(line, `${head} yönergesi desteklenmiyor; yok sayıldı.`);
          break;
        default:
          unsupported(line, `bilinmeyen yönerge ${head}; yok sayıldı.`);
      }
    }
  };

  parseText(text, 0, options.firstLineIsTitle !== false);
  if (controlBlock) syntax(0, '.control bloğu .endc ile kapatılmamış.');
  if (scope !== null) syntax((scope as SpiceSubcircuit).line, `.subckt ${(scope as SpiceSubcircuit).name} .ends ile kapatılmamış.`);
  netlist.diagnostics = diagnostics.list();
  netlist.ok = !diagnostics.hasErrors();
  return netlist;
}
