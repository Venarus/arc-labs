/**
 * MicroPython: kart, kaynağın Python olduğunu metinden anlar ve programı bu yorumlayıcıyla çalıştırır.
 * ESP32, ESP8266 ve RP2040 (Pico, Pico W) kartlarında vardır; gerçek kartta da MicroPython yüklü olmalıdır.
 */

import type { SketchBoard } from '../sketch/board.ts';
import { SketchErrors } from '../sketch/compiler.ts';
import { SketchError } from '../sketch/lexer.ts';
import type { BoardProfile } from '../sketch/profiles.ts';
import { encode } from './builtins.ts';
import { compileModule } from './compiler.ts';
import type { Code } from './compiler.ts';
import { HARDWARE_MODULES, readLine } from './hardware.ts';
import { PYTHON_LIBRARY } from './library.ts';
import { PLAIN_MODULES } from './modules.ts';
import { Module } from './objects.ts';
import { parsePython } from './parser.ts';
import { PythonMachine } from './vm.ts';
import { WEB_MODULES } from './web.ts';

/** Açıklama ve dizgelerden arındırılmış satırlar. */
const bare = (source: string): string => source.replace(/('''|""")[\s\S]*?\1/g, '""').replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""').replace(/#(?!\s*(?:include|define|if|ifdef|ifndef|endif|else|pragma)\b).*$/gm, '');

/** Kaynak Python mu? Arduino programında setup() ya da loop() bulunur, satırlar noktalı virgülle biter. */
export function isPython(source: string): boolean {
  if (/^\s*#\s*micropython\b/i.test(source)) return true;
  const text = bare(source);
  if (/\bvoid\s+\w+\s*\(|^\s*#\s*(?:include|define)\b/m.test(text)) return false;
  return /^\s*(?:from\s+[\w.]+\s+import\b|import\s+\w+|def\s+\w+\s*\(.*\).*:|class\s+\w+.*:\s*$|(?:while|for|if|elif|else|try|with)\b[^;{]*:\s*$)/m.test(text) || (/^\s*print\s*\(.*\)\s*$/m.test(text) && !/;\s*$/m.test(text));
}

export const runsPython = (profile: BoardProfile): boolean => /^(?:ESP32|ESP8266|RP2040)/.test(profile.family.name);
const hasRadio = (profile: BoardProfile): boolean => profile.family.name.startsWith('ESP') || /pico-w/.test(profile.id);

const cache = new Map<string, Code | SketchErrors>();
const CACHE_LIMIT = 24;

/** Kaynağı derler; yanlış varsa satır numaralı iletiyle `SketchErrors` atar. */
export function compilePython(source: string, profile: BoardProfile): Code {
  if (!runsPython(profile)) {
    throw new SketchErrors([new SketchError(`${profile.tr} MicroPython çalıştırmaz. Pico, Pico W, ESP32 ya da ESP8266 kartı kullanın veya programı Arduino diliyle yazın.`, { file: '', line: 1, column: 1 })]);
  }
  const known = cache.get(source);
  if (known instanceof SketchErrors) throw known;
  if (known !== undefined) return known;
  let made: Code | SketchErrors;
  try {
    made = compileModule(parsePython(source), '<module>');
  } catch (error) {
    if (!(error instanceof SketchError)) throw error;
    made = new SketchErrors([error]);
  }
  cache.set(source, made);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  if (made instanceof SketchErrors) throw made;
  return made;
}

/** Başına "u" konan eski adlar ve yaygın sürücülerin başka adları. */
const ALIASES: Readonly<Record<string, string>> = {
  urequests: 'requests',
  usocket: 'socket',
  pico_i2c_lcd: 'i2c_lcd',
  machine_i2c_lcd: 'i2c_lcd',
  umqttsimple: 'umqtt.simple',
  imu: 'mpu6050',
};
const plainName = (name: string): string => ALIASES[name] ?? (/^u(?:time|random|json|struct|collections|binascii|errno|os|machine)$/.test(name) ? name.slice(1) : name);

const libraryCode = new Map<string, Code>();

/** Bir kartta import edilebilen modüller. */
export const pythonModules = (profile: BoardProfile): string[] =>
  [...Object.keys(HARDWARE_MODULES).filter((name) => name !== 'esp32' || profile.family.name.startsWith('ESP32')), ...Object.keys(PLAIN_MODULES), 'os', ...Object.keys(PYTHON_LIBRARY), ...(hasRadio(profile) ? Object.keys(WEB_MODULES) : [])].sort();

export function createPython(source: string, board: SketchBoard): PythonMachine {
  const { profile } = board;
  const known = new Set(pythonModules(profile));
  const machine = new PythonMachine(compilePython(source, profile), {
    // MicroPython komutu yaklaşık 60 saat çevrimidir: Pico'da yarım mikrosaniye.
    opPs: Math.round((60 * 1e12) / profile.family.clock),
    load: (vm, wanted) => {
      const name = plainName(wanted);
      if (!known.has(name)) return null;
      const library = PYTHON_LIBRARY[name];
      if (library !== undefined) {
        let code = libraryCode.get(name);
        if (code === undefined) {
          code = compileModule(parsePython(library), '<module>', name);
          libraryCode.set(name, code);
        }
        return code;
      }
      if (name === 'os') return new Module('os', { ...PLAIN_MODULES.gc?.(vm) });
      const build = HARDWARE_MODULES[name] ?? PLAIN_MODULES[name] ?? WEB_MODULES[name];
      if (build === undefined) return null;
      const module = new Module(name, build(vm));
      if (name === 'sys') module.dict.set('platform', profile.family.name === 'RP2040' ? 'rp2' : profile.family.name === 'ESP8266' ? 'esp8266' : 'esp32');
      return module;
    },
  });
  machine.host = board;
  const [line] = board.lines;
  machine.port = {
    // USB seri kapı: MicroPython satır sonuna \r\n yazar ve kapıyı kendisi açar.
    write: (text) => line?.put(encode(text.replace(/\r?\n/g, '\r\n')).text) ?? null,
    readLine: () => readLine(machine),
  };
  return machine;
}

export { PythonMachine };
export { PythonDebugger } from './debugger.ts';
