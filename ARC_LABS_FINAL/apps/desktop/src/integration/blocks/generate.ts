/** Writes the Arduino program a program of blocks stands for, and tells which block a line comes from. */
import type { SketchBoardInfo } from '@notreda/simulation';
import { eachBlock, type Block, type BlockProgram } from './program';
import { BODY, OTHER, specOf, type Arguments, type CodeContext, type PartOptions, type Slot, type StepSpec, type Value, type ValueSpec } from './spec';

export interface BlockProblem {
  block: string;
  text: string;
}

export interface GeneratedCode {
  code: string;
  /** Block of each line of the code; null for the lines around the steps. */
  owners: readonly (string | null)[];
  problems: readonly BlockProblem[];
}

const RESERVED = new Set(
  'int long float double char bool byte word void if else for while do switch case break continue return static const unsigned signed short true false setup loop delay millis micros map random tone min max abs String Serial Servo DHT lcd HIGH LOW INPUT OUTPUT pin Wire SPI'.split(' '),
);
const LETTERS: Readonly<Record<string, string>> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U' };

/** A name as C++ takes it: "sıcaklık değeri" becomes sicaklik_degeri. */
export function identifier(name: string): string {
  const letters = [...name.trim()].map((letter) => LETTERS[letter] ?? letter).join('').replace(/\W+/g, '_').replace(/^_+|_+$/g, '');
  const valid = letters === '' ? 'x' : /^\d/.test(letters) ? `n${letters}` : letters;
  return RESERVED.has(valid) || /^A\d+$/.test(valid) ? `${valid}_` : valid;
}

const isNumber = (text: string): boolean => /^-?(\d+\.?\d*|\.\d+)$/.test(text);

export function generateCode(program: BlockProgram, info: SketchBoardInfo, options: { language: 'tr' | 'en'; title: string; parts?: PartOptions }): GeneratedCode {
  const say = (turkish: string, english: string): string => (options.language === 'en' ? english : turkish);
  const includes = new Set<string>();
  const globals = new Map<string, string>();
  const setups = new Map<string, string>();
  const helpers = new Map<string, string>();
  const modes = new Map<string, { mode: string; block: string }>();
  const variables = new Map<string, { float: boolean }>();
  const problems: BlockProblem[] = [];
  let serial = false;
  let depth = 0;
  let current = '';

  const problem = (block: string, turkish: string, english: string): void => {
    const text = say(turkish, english);
    if (!problems.some((entry) => entry.block === block && entry.text === text)) problems.push({ block, text });
  };
  const context: CodeContext = {
    info,
    parts: options.parts ?? {},
    say,
    include: (header) => {
      if (!info.headers.includes(header)) problem(current, `Bu kartta ${header} kitaplığı yok.`, `This board has no library ${header}.`);
      includes.add(header);
    },
    global: (key, line) => void globals.set(key, line),
    setup: (key, line) => void setups.set(key, line),
    helper: (key, code) => void helpers.set(key, code),
    mode: (pin, mode) => {
      const known = modes.get(pin);
      if (known && known.mode !== mode) problem(current, `${pin} bacağı hem giriş hem çıkış olarak kullanılıyor.`, `Pin ${pin} is used as an input and as an output.`);
      else modes.set(pin, { mode, block: current });
    },
    problem: (turkish, english) => problem(current, turkish, english),
    counter: () => 'ijkmnpqr'[Math.min(depth, 7)] as string,
    serial: () => {
      serial = true;
      if (info.serialPorts.length === 0) problem(current, 'Bu denetleyicinin seri kapısı yok.', 'This controller has no serial port.');
    },
  };

  function valueOf(block: Block): Value {
    const outer = current;
    current = block.id;
    const value = (specOf(block.type) as ValueSpec).code(argumentsOf(block), context);
    current = outer;
    if (block.type === 'get') {
      const name = value.code;
      if (!variables.has(name)) variables.set(name, { float: false });
      return { ...value, float: variables.get(name)?.float ?? false };
    }
    return value;
  }

  function gap(block: Block, name: string): Value {
    const slot = (specOf(block.type).slots as Record<string, Slot>)[name] as Slot;
    const content = block.slots[name] ?? '';
    if (typeof content !== 'string') return valueOf(content);
    if (slot.kind === 'test') {
      problem(block.id, 'Koşul boş: bir koşul bloğu sürükleyin.', 'The test is empty: drag a test into it.');
      return { code: 'false' };
    }
    if (slot.kind === 'text') return { code: `"${content.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ')}"` };
    if (slot.kind === 'name') return { code: identifier(content) };
    if (slot.kind === 'number') {
      const text = content.trim().replace(',', '.');
      if (isNumber(text)) return { code: text, float: text.includes('.') };
      problem(block.id, `"${content}" bir sayı değil.`, `"${content}" is not a number.`);
      return { code: '0' };
    }
    if (slot.kind === 'pin' && content === '') {
      problem(block.id, 'Bir bacak seçin.', 'Choose a pin.');
      return { code: info.pins[0]?.code ?? '0' };
    }
    return { code: content };
  }

  function argumentsOf(block: Block): Arguments {
    const known = new Map<string, Value>();
    const value = (name: string): Value => {
      let found = known.get(name);
      if (!found) {
        found = gap(block, name);
        known.set(name, found);
      }
      return found;
    };
    return {
      value,
      arg: (name) => value(name).code,
      operand: (name) => (value(name).open || value(name).code.startsWith('-') ? `(${value(name).code})` : value(name).code),
      pick: (name) => value(name).code,
    };
  }

  interface Written {
    text: string;
    block: string | null;
  }
  function steps(list: readonly Block[], indent: string): Written[] {
    return list.flatMap((block) => {
      current = block.id;
      const spec = specOf(block.type) as StepSpec;
      const lines = spec.code(argumentsOf(block), context);
      const written: Written[] = [];
      let inner = indent;
      for (const line of lines) {
        if (typeof line === 'string') {
          written.push({ text: `${indent}${line}`, block: block.id });
          inner = `${indent}${/^ */.exec(line)?.[0] ?? ''}${line.endsWith('{') ? '  ' : ''}`;
          continue;
        }
        depth += 1;
        written.push(...steps((line === BODY ? block.body : line === OTHER ? block.other : []) ?? [], inner));
        depth -= 1;
        current = block.id;
      }
      return written;
    });
  }

  // The kind of number a variable holds follows from everything that is put into it; a variable may get the value of
  // another one, so this is asked again until nothing changes.
  const named = new Set(['set', 'change', 'count']);
  for (let round = 0; round < 6; round += 1) {
    let settled = true;
    eachBlock(program, (block) => {
      if (!named.has(block.type)) return;
      const args = argumentsOf(block);
      const name = args.pick('name');
      const float = block.type === 'count' ? ['from', 'to', 'step'].some((slot) => args.value(slot).float) : Boolean(args.value(block.type === 'set' ? 'value' : 'by').float);
      const known = variables.get(name);
      if (known && (known.float || !float)) return;
      variables.set(name, { float });
      settled = false;
    });
    if (settled) break;
  }
  // Looking at the values has asked for libraries and pins and found problems: the program itself does it again, in its order.
  for (const collected of [globals, setups, helpers, modes]) collected.clear();
  includes.clear();
  problems.length = 0;

  const setup = steps(program.setup, '  ');
  const loop = steps(program.loop, '  ');
  if (serial) {
    for (const port of info.serialPorts.slice(0, 1)) {
      for (const pin of [port.rx, port.tx]) {
        const used = pin === null ? undefined : modes.get(pin);
        if (used) problem(used.block, `${pin} bacağı seri ekrana ayrılmıştır; başka bir bacak seçin.`, `Pin ${pin} belongs to the serial monitor; choose another one.`);
      }
    }
  }

  const lines: Written[] = [];
  const add = (text: string): void => void lines.push({ text, block: null });
  add(`// ${options.title}: ${say('bloklardan oluşturuldu', 'made of blocks')}`);
  if (includes.size > 0) add('');
  for (const header of includes) add(`#include <${header}>`);
  const declared = [...globals.values(), ...[...variables].map(([name, { float }]) => `${float ? 'float' : 'long'} ${name} = 0;`)];
  if (declared.length > 0) add('');
  for (const line of declared) add(line);
  for (const helper of helpers.values()) {
    add('');
    for (const line of helper.split('\n')) add(line);
  }
  add('');
  add('void setup() {');
  for (const [pin, { mode }] of modes) add(`  pinMode(${pin}, ${mode});`);
  if (serial) add('  Serial.begin(9600);');
  for (const line of setups.values()) add(`  ${line}`);
  lines.push(...setup);
  add('}');
  add('');
  add('void loop() {');
  lines.push(...loop);
  add('}');
  return { code: `${lines.map((line) => line.text).join('\n')}\n`, owners: lines.map((line) => line.block), problems };
}
