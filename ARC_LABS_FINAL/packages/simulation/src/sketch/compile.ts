/**
 * Kaynak metinden çalıştırılabilir programa giden yol: önsöz → kitaplıklar → kullanıcı kodu → derleyici.
 *
 * Hedef (kart) ne sunduğunu `SketchTarget` ile anlatır: tür genişlikleri, hazır tanımlar, önsöz kaynağı,
 * #include ile gelebilecek kitaplıklar ve yerli işlevler. Aynı kaynak aynı hedefte bir kez derlenir;
 * canlı benzetim yeniden kurulduğunda sonuç bellekten gelir.
 */

import { Compiler, SketchErrors } from './compiler.ts';
import type { Compiled } from './compiler.ts';
import { CORE_NATIVES, CORE_SOURCE } from './core.ts';
import { Preprocessor, SketchError } from './lexer.ts';
import type { SourcePosition } from './lexer.ts';
import { Parser } from './parser.ts';
import type { Native, SketchLibrary } from './runtime.ts';
import type { Architecture } from './types.ts';

export interface SketchTarget {
  /** Aynı hedef için aynı kimlik (derleme belleğinin anahtarı). */
  readonly id: string;
  readonly arch: Architecture;
  readonly defines: Readonly<Record<string, string>>;
  /** Çekirdekten sonra, kullanıcı kodundan önce gelen C++ bildirimleri. */
  readonly prelude: string;
  /** Önsözün yerli işlevleri. */
  readonly natives: Readonly<Record<string, Native>>;
  readonly libraries: readonly SketchLibrary[];
  /** Donanım yazmacının numarası (PORTB …); bilinmeyen ad −1. */
  register?(name: string): number;
  /** Tanınmayan ad için yol gösteren ek açıklama. */
  hint?(name: string): string | null;
}

export interface SketchProgram {
  readonly compiled: Compiled;
  readonly natives: Readonly<Record<string, Native>>;
  /** Kullanılan kitaplıkların başlık adları. */
  readonly libraries: readonly string[];
}

/** Hiçbir şey yapmayan ya da çekirdekte zaten bulunan başlıklar. */
const BUILT_IN_HEADERS = new Set([
  'arduino.h', 'wprogram.h', 'pins_arduino.h', 'print.h', 'printable.h', 'stream.h', 'wstring.h', 'hardwareserial.h',
  'math.h', 'cmath', 'stdint.h', 'cstdint', 'stdlib.h', 'cstdlib', 'stdio.h', 'cstdio', 'string.h', 'cstring', 'stdbool.h', 'stddef.h',
  'cstddef', 'limits.h', 'climits', 'float.h', 'ctype.h', 'cctype', 'inttypes.h', 'binary.h', 'avr/io.h', 'avr/pgmspace.h', 'pgmspace.h',
  'avr/interrupt.h', 'util/delay.h', 'avr/dtostrf.h', 'esp_system.h', 'pico/stdlib.h',
]);

/** Kitaplıkların kendi aralarında kullandığı başlıklar; kullanıcıya gösterilmez. */
const INTERNAL = 'notreda_';

const CACHE_LIMIT = 24;
const cache = new Map<string, SketchProgram | SketchErrors>();

function remember(key: string, value: SketchProgram | SketchErrors): void {
  cache.set(key, value);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
}

/** Desteklenen kitaplık başlıkları (belge ve hata iletileri için). */
export function headersOf(target: SketchTarget): string[] {
  const headers = target.libraries.flatMap((library) => library.headers).filter((header) => !header.startsWith(INTERNAL));
  return [...new Set(headers)].sort((a, b) => a.localeCompare(b, 'en'));
}

/** En yakın başlık adı: yazım yanlışlarında öneri sunar. */
function nearest(name: string, headers: readonly string[]): string | null {
  const wanted = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const stem = wanted.replace(/h$/, '');
  if (stem.length < 3) return null;
  return headers.find((header) => {
    const plain = header.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/h$/, '');
    return plain === stem || plain.includes(stem) || stem.includes(plain);
  }) ?? null;
}

function build(source: string, target: SketchTarget, everything = false): SketchProgram {
  const byHeader = new Map<string, SketchLibrary>();
  for (const library of target.libraries) for (const header of library.headers) byHeader.set(header.toLowerCase(), library);
  const used = new Map<SketchLibrary, string>();
  const natives: Record<string, Native> = { ...CORE_NATIVES, ...target.natives };
  const include = (name: string, at: SourcePosition): { file: string; source: string } | null => {
    const header = name.toLowerCase();
    const library = byHeader.get(header) ?? byHeader.get(header.slice(header.lastIndexOf('/') + 1));
    if (library !== undefined) {
      if (used.has(library)) return null;
      used.set(library, name);
      Object.assign(natives, library.natives);
      return { file: library.headers[0] as string, source: library.source };
    }
    if (BUILT_IN_HEADERS.has(header)) return null;
    const known = headersOf(target);
    const close = nearest(name, known);
    throw new SketchError(
      `"${name}" kitaplığı benzetimde yok.${close !== null ? ` Bunu mu demek istediniz: ${close}?` : ''} Kullanılabilen kitaplıklar: ${known.join(', ')}.`,
      at,
    );
  };
  const preprocessor = new Preprocessor({ defines: { ...target.defines }, include });
  preprocessor.process(CORE_SOURCE, 'Arduino.h');
  if (target.prelude !== '') preprocessor.process(target.prelude, 'Arduino.h');
  preprocessor.process(source, '');
  const program = new Parser(preprocessor.finish(), target.arch).parse();
  const compiled = new Compiler(program, {
    arch: target.arch,
    natives: new Set(Object.keys(natives)),
    register: (name) => target.register?.(name) ?? -1,
    hint: (name) => target.hint?.(name) ?? null,
    everything,
  }).compile();
  return { compiled, natives, libraries: [...used.values()] };
}

/** Kaynağı derler; yanlış varsa satır numaralı iletilerle `SketchErrors` atar. */
export function compileSketch(source: string, target: SketchTarget): SketchProgram {
  const key = `${target.id}\u0000${source}`;
  const known = cache.get(key);
  if (known instanceof SketchErrors) throw known;
  if (known !== undefined) return known;
  let made: SketchProgram;
  try {
    made = build(source, target);
  } catch (error) {
    const errors = error instanceof SketchErrors ? error : error instanceof SketchError ? new SketchErrors([error]) : null;
    if (errors === null) throw error;
    remember(key, errors);
    throw errors;
  }
  remember(key, made);
  return made;
}

/** Bir kitaplığın çağrılmayan işlevleri dahil tamamını derler; geliştirme ve sınama içindir. */
export function checkLibrary(library: SketchLibrary, target: SketchTarget): readonly SketchError[] {
  try {
    build(`#include <${library.headers[0] as string}>\nvoid setup() {}\nvoid loop() {}\n`, target, true);
    return [];
  } catch (error) {
    if (error instanceof SketchErrors) return error.errors;
    if (error instanceof SketchError) return [error];
    throw error;
  }
}

/** Derleme denetimi: iletilerin listesi (boş: kod derleniyor). */
export function checkSketch(source: string, target: SketchTarget): readonly SketchError[] {
  try {
    compileSketch(source, target);
    return [];
  } catch (error) {
    if (error instanceof SketchErrors) return error.errors;
    throw error;
  }
}
