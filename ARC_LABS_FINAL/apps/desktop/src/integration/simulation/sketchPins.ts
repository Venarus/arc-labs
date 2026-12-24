/**
 * Which pins of the board an Arduino program works with. The program is read, not run: pin numbers that are
 * written out, named by `#define`, `const` or an ordinary variable, and the pins given to a library object
 * are found; a pin that is only computed at run time is left out rather than guessed.
 */
import { isPython, type SketchBoardInfo } from '@notreda/simulation';

/** Functions whose first argument is a pin, and those with more than one. */
const PIN_FUNCTIONS: Readonly<Record<string, number>> = {
  pinMode: 1,
  digitalWrite: 1,
  digitalRead: 1,
  analogRead: 1,
  analogWrite: 1,
  tone: 1,
  noTone: 1,
  pulseIn: 1,
  attach: 1,
  shiftOut: 2,
  shiftIn: 2,
  digitalPinToInterrupt: 1,
};

/** The program without comments and strings, so that a pin in a remark is not a pin in use. */
export function withoutRemarks(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (match) => match.replace(/[^\n]/g, ' '));
}

/** Names with one fixed value: `#define LED 9`, `const int led = 9;`, `int led = A0;`. */
export function namedValues(source: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const match of source.matchAll(/^[ \t]*#define[ \t]+(\w+)[ \t]+\(?([A-Za-z]?\w+)\)?[ \t]*$/gm)) values.set(match[1]!, match[2]!);
  for (const match of source.matchAll(/\b(?:const\s+|static\s+|constexpr\s+)*(?:unsigned\s+)?(?:int|byte|char|short|long|uint8_t|int8_t|uint16_t|int16_t|uint32_t)\s+([^;(){}]+);/g)) {
    for (const part of match[1]!.split(',')) {
      const assignment = /^\s*(\w+)\s*=\s*(\w+)\s*$/.exec(part);
      if (assignment && !values.has(assignment[1]!)) values.set(assignment[1]!, assignment[2]!);
    }
  }
  return values;
}

/** Pin of the board a word of the program stands for. */
function resolvePin(word: string, values: ReadonlyMap<string, string>, info: SketchBoardInfo): SketchBoardInfo['pins'][number] | null {
  let current = word.trim();
  for (let depth = 0; depth < 6; depth += 1) {
    const next = values.get(current);
    if (next === undefined || next === current) break;
    current = next;
  }
  if (current === 'LED_BUILTIN') return info.pins.find((pin) => pin.number === info.led?.number) ?? null;
  const number = /^\d+$/.test(current) ? Number(current) : null;
  return info.pins.find((pin) => (number === null ? pin.code === current || pin.id.toUpperCase() === current.toUpperCase() : pin.number === number)) ?? null;
}

/** The pins a MicroPython program names: `Pin(15)`, `ADC(26)`, `Servo(9)`, `HCSR04(trigger_pin=3, echo_pin=2)`. */
function pinsOfPython(source: string, info: SketchBoardInfo): string[] {
  const text = source.replace(/#.*$/gm, '');
  const values = new Map([...text.matchAll(/^[ \t]*(\w+)\s*=\s*(\d+)\s*$/gm)].map((match) => [match[1]!, match[2]!]));
  const found = new Set<string>();
  const note = (word: string): void => {
    const plain = word.trim().replace(/^["']|["']$/g, '').replace(/^GP(?:IO)?(?=\d)/, '');
    const pin = plain === 'LED' ? info.pins.find((entry) => entry.number === info.led?.number) : resolvePin(plain, values, info);
    if (pin) found.add(pin.id);
  };
  for (const match of text.matchAll(/\b(?:Pin|ADC|Servo)\s*\(\s*(["']?\w+["']?)/g)) {
    note(match[1]!);
    // `[Pin(n, Pin.OUT) for n in (2, 3, 4)]`: every pin of the list.
    const list = new RegExp(`\\bfor\\s+${match[1]!.replace(/\W/g, '')}\\s+in\\s*[([]([\\d,\\s]+)[)\\]]`).exec(text);
    list?.[1]!.split(',').forEach(note);
  }
  for (const match of text.matchAll(/\bHCSR04\s*\(([^()]*)\)/g)) match[1]!.split(',').slice(0, 2).forEach((part) => note(part.slice(part.indexOf('=') + 1)));
  return [...found];
}

/** The pins (IDs of the simulation model of the board) a program names. */
export function pinsOfSketch(source: string, info: SketchBoardInfo): string[] {
  if (isPython(source)) return pinsOfPython(source, info);
  const text = withoutRemarks(source);
  const values = namedValues(text);
  const found = new Set<string>();
  const note = (word: string | undefined): void => {
    const pin = word === undefined ? null : resolvePin(word, values, info);
    if (pin) found.add(pin.id);
  };
  for (const match of text.matchAll(/\b(\w+)\s*\(([^()]*)\)/g)) {
    const count = PIN_FUNCTIONS[match[1]!];
    if (count === undefined) continue;
    match[2]!.split(',').slice(0, count).forEach(note);
  }
  // `const int leds[] = {2, 3, 4};` used by a loop: every pin of the list.
  for (const match of text.matchAll(/\b(\w+)\s*\[\s*\w*\s*\]\s*=\s*\{([^{}]*)\}/g)) {
    const used = new RegExp(`\\b(?:${Object.keys(PIN_FUNCTIONS).join('|')})\\s*\\(\\s*${match[1]!}\\s*\\[`).test(text);
    if (used) match[2]!.split(',').forEach(note);
  }
  return [...found];
}
