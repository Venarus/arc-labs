/**
 * The blocks: what they say, which gaps they have and the Arduino code they stand for. A new block is one entry of
 * `BLOCKS`; the palette, the editor and the generator all read this table.
 */
import type { SketchBoardInfo } from '@notreda/simulation';

export type Localized = readonly [turkish: string, english: string];

export const CATEGORIES = ['pins', 'time', 'control', 'logic', 'variables', 'screen', 'parts'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_NAMES: Readonly<Record<Category, Localized>> = {
  pins: ['Bacaklar', 'Pins'],
  time: ['Zaman', 'Time'],
  control: ['Denetim', 'Control'],
  logic: ['Sayı ve koşul', 'Numbers and tests'],
  variables: ['Değişken', 'Variables'],
  screen: ['Ekrana yaz', 'Show'],
  parts: ['Parçalar', 'Parts'],
};

export type PinKind = 'output' | 'input' | 'pwm' | 'analog';

/**
 * A gap of a block. Numbers, texts and tests take another block as well; the others are chosen or typed.
 * `wants` names the simulation models a pin gap is meant for: the pin of such a part is chosen first.
 */
export type Slot =
  | { kind: 'number' | 'text' | 'name'; start: string }
  | { kind: 'test' }
  | { kind: 'pin'; pins: PinKind; wants?: readonly string[]; modelPin?: string }
  | { kind: 'choice'; start: string; options: readonly (readonly [value: string, turkish: string, english: string])[] };

export interface Value {
  code: string;
  /** An operator is at its top: it needs brackets as a part of another expression. */
  open?: boolean;
  float?: boolean;
}

/** What the code of a block may ask for around itself. */
export interface CodeContext {
  readonly info: SketchBoardInfo;
  readonly parts: PartOptions;
  /** Text of the language the program is written in. */
  say(turkish: string, english: string): string;
  include(header: string): void;
  /** Once per key, however many blocks ask for it. */
  global(key: string, line: string): void;
  setup(key: string, line: string): void;
  helper(key: string, code: string): void;
  mode(pin: string, mode: 'OUTPUT' | 'INPUT' | 'INPUT_PULLUP'): void;
  problem(turkish: string, english: string): void;
  /** Name of a loop counter that is free here. */
  counter(): string;
  serial(): void;
}

/** Things the circuit knows and a block cannot ask for. */
export interface PartOptions {
  lcdAddress?: number;
  pixelCount?: number;
}

export interface Arguments {
  /** The gap as an argument or a whole expression. */
  arg(slot: string): string;
  /** The gap as a part of an expression, in brackets where it needs them. */
  operand(slot: string): string;
  /** The bare choice, pin or name. */
  pick(slot: string): string;
  value(slot: string): Value;
}

export const BODY = Symbol('body');
export const OTHER = Symbol('other');
export type Line = string | typeof BODY | typeof OTHER;

interface Common {
  category: Category;
  /** `{gap}` stands for a gap. */
  text: Localized;
  slots: Readonly<Record<string, Slot>>;
}
export interface StepSpec extends Common {
  shape: 'step';
  /** Text above the second list of steps; a block with it has two. */
  other?: Localized;
  body?: boolean;
  code(args: Arguments, context: CodeContext): readonly Line[];
}
export interface ValueSpec extends Common {
  /** A number or text, or a test that is true or false. */
  shape: 'value' | 'test';
  /** Gives text, which is no number. */
  isText?: boolean;
  code(args: Arguments, context: CodeContext): Value;
}
export type BlockSpec = StepSpec | ValueSpec;

const output = (wants?: readonly string[], modelPin?: string): Slot => ({ kind: 'pin', pins: 'output', ...(wants ? { wants } : {}), ...(modelPin ? { modelPin } : {}) });
const input = (wants: readonly string[], modelPin?: string): Slot => ({ kind: 'pin', pins: 'input', wants, ...(modelPin ? { modelPin } : {}) });
const number = (start: string): Slot => ({ kind: 'number', start });

const LAMPS = ['led', 'relay-module', 'relay', 'buzzer', 'bjt-npn', 'mosfet-n', 'dc-motor'] as const;
const BUTTONS = ['push-button', 'push-button-4pin', 'switch-spst'] as const;
const SENSORS = ['pir-sensor', 'touch-switch', 'touch-module', 'obstacle-sensor-module', 'line-sensor-module', 'hall-sensor', 'flame-sensor-module', 'sound-module'] as const;
const KNOBS = ['potentiometer', 'photoresistor', 'thermistor', 'lm35', 'tmp36', 'soil-moisture-sensor', 'water-level-sensor'] as const;

const identifier = (prefix: string, pin: string): string => `${prefix}${pin}`;

/** Declares a servo once and gives its name. */
function servoAt(pin: string, context: CodeContext): string {
  const name = identifier('servo', pin);
  context.include(context.info.headers.includes('ESP32Servo.h') ? 'ESP32Servo.h' : 'Servo.h');
  context.global(name, `Servo ${name};`);
  context.setup(name, `${name}.attach(${pin});`);
  return name;
}

function displayOf(context: CodeContext): void {
  const address = `0x${(context.parts.lcdAddress ?? 0x27).toString(16).toUpperCase()}`;
  context.include('LiquidCrystal_I2C.h');
  context.global('lcd', `LiquidCrystal_I2C lcd(${address}, 16, 2);`);
  context.setup('lcd', 'lcd.init();');
  context.setup('lcd-light', 'lcd.backlight();');
}

function stripAt(pin: string, context: CodeContext): string {
  const name = identifier(context.say('serit', 'strip'), pin);
  context.include('Adafruit_NeoPixel.h');
  context.global(name, `Adafruit_NeoPixel ${name}(${context.parts.pixelCount ?? 8}, ${pin}, NEO_GRB + NEO_KHZ800);`);
  context.setup(name, `${name}.begin();`);
  return name;
}

const isLiteral = (value: Value): boolean => value.code.startsWith('"');

export const BLOCKS = {
  /* ---------------- pins ---------------- */
  write: {
    category: 'pins',
    shape: 'step',
    text: ['{pin} bacağını {level}', 'switch pin {pin} {level}'],
    slots: { pin: output(LAMPS), level: { kind: 'choice', start: 'HIGH', options: [['HIGH', 'aç', 'on'], ['LOW', 'kapat', 'off']] } },
    code: (args, context) => {
      context.mode(args.pick('pin'), 'OUTPUT');
      return [`digitalWrite(${args.pick('pin')}, ${args.pick('level')});`];
    },
  },
  toggle: {
    category: 'pins',
    shape: 'step',
    text: ['{pin} bacağını tersine çevir', 'toggle pin {pin}'],
    slots: { pin: output(LAMPS) },
    code: (args, context) => {
      context.mode(args.pick('pin'), 'OUTPUT');
      return [`digitalWrite(${args.pick('pin')}, !digitalRead(${args.pick('pin')}));`];
    },
  },
  power: {
    category: 'pins',
    shape: 'step',
    text: ['{pin} bacağının gücünü {level} yap (0–255)', 'set the power of pin {pin} to {level} (0–255)'],
    slots: { pin: { kind: 'pin', pins: 'pwm', wants: LAMPS }, level: number('128') },
    code: (args, context) => {
      context.mode(args.pick('pin'), 'OUTPUT');
      return [`analogWrite(${args.pick('pin')}, ${args.arg('level')});`];
    },
  },
  pressed: {
    category: 'pins',
    shape: 'test',
    text: ['{pin} butonuna basılı', 'button at {pin} is pressed'],
    slots: { pin: input(BUTTONS) },
    // The button is between the pin and ground: the resistor inside of the board pulls the pin up.
    code: (args, context) => {
      context.mode(args.pick('pin'), 'INPUT_PULLUP');
      return { code: `digitalRead(${args.pick('pin')}) == LOW`, open: true };
    },
  },
  high: {
    category: 'pins',
    shape: 'test',
    text: ['{pin} bacağı {level}', 'pin {pin} is {level}'],
    slots: { pin: input(SENSORS), level: { kind: 'choice', start: 'HIGH', options: [['HIGH', 'yüksek (1)', 'high (1)'], ['LOW', 'düşük (0)', 'low (0)']] } },
    code: (args, context) => {
      context.mode(args.pick('pin'), 'INPUT');
      return { code: `digitalRead(${args.pick('pin')}) == ${args.pick('level')}`, open: true };
    },
  },
  analog: {
    category: 'pins',
    shape: 'value',
    text: ['{pin} analog değeri', 'analog value of {pin}'],
    slots: { pin: { kind: 'pin', pins: 'analog', wants: KNOBS } },
    code: (args) => ({ code: `analogRead(${args.pick('pin')})` }),
  },

  /* ---------------- time ---------------- */
  wait: {
    category: 'time',
    shape: 'step',
    text: ['{ms} milisaniye bekle', 'wait {ms} milliseconds'],
    slots: { ms: number('500') },
    code: (args) => [`delay(${args.arg('ms')});`],
  },
  every: {
    category: 'time',
    shape: 'step',
    body: true,
    text: ['beklemeden, her {ms} ms’de bir', 'every {ms} ms, without waiting'],
    slots: { ms: number('1000') },
    code: (args, context) => {
      const name = context.say('sonZaman', 'lastTime');
      return ['{', `  static unsigned long ${name} = 0;`, `  if (millis() - ${name} >= ${args.operand('ms')}) {`, `    ${name} = millis();`, BODY, '  }', '}'];
    },
  },
  millis: { category: 'time', shape: 'value', text: ['açılıştan beri geçen ms', 'ms since the start'], slots: {}, code: () => ({ code: 'millis()' }) },

  /* ---------------- control ---------------- */
  if: {
    category: 'control',
    shape: 'step',
    body: true,
    text: ['eğer {test} ise', 'if {test}'],
    slots: { test: { kind: 'test' } },
    code: (args) => [`if (${args.arg('test')}) {`, BODY, '}'],
  },
  ifelse: {
    category: 'control',
    shape: 'step',
    body: true,
    other: ['değilse', 'else'],
    text: ['eğer {test} ise', 'if {test}'],
    slots: { test: { kind: 'test' } },
    code: (args) => [`if (${args.arg('test')}) {`, BODY, '} else {', OTHER, '}'],
  },
  repeat: {
    category: 'control',
    shape: 'step',
    body: true,
    text: ['{times} kez tekrarla', 'repeat {times} times'],
    slots: { times: number('4') },
    code: (args, context) => {
      const name = context.counter();
      const times = args.arg('times');
      // A number that is measured or drawn is asked for once, not again before every round.
      return [times.includes('(') ? `for (int ${name} = ${times}; ${name} > 0; ${name}--) {` : `for (int ${name} = 0; ${name} < ${args.operand('times')}; ${name}++) {`, BODY, '}'];
    },
  },
  count: {
    category: 'control',
    shape: 'step',
    body: true,
    text: ['{name} değişkenini {from} – {to} arasında {step} artırarak say', 'count {name} from {from} to {to} in steps of {step}'],
    slots: { name: { kind: 'name', start: 'i' }, from: number('0'), to: number('255'), step: number('5') },
    code: (args) => {
      const name = args.pick('name');
      const down = args.arg('step').startsWith('-');
      return [`for (${name} = ${args.arg('from')}; ${name} ${down ? '>=' : '<='} ${args.operand('to')}; ${name} += ${args.arg('step')}) {`, BODY, '}'];
    },
  },
  while: {
    category: 'control',
    shape: 'step',
    body: true,
    text: ['{test} olduğu sürece', 'while {test}'],
    slots: { test: { kind: 'test' } },
    code: (args) => [`while (${args.arg('test')}) {`, BODY, '}'],
  },
  until: {
    category: 'control',
    shape: 'step',
    text: ['{test} olana kadar bekle', 'wait until {test}'],
    slots: { test: { kind: 'test' } },
    code: (args) => [`while (!(${args.arg('test')})) delay(1);`],
  },

  /* ---------------- numbers and tests ---------------- */
  compare: {
    category: 'logic',
    shape: 'test',
    text: ['{a} {is} {b}', '{a} {is} {b}'],
    slots: { a: number('0'), is: { kind: 'choice', start: '>', options: [['>', '>', '>'], ['<', '<', '<'], ['>=', '≥', '≥'], ['<=', '≤', '≤'], ['==', '=', '='], ['!=', '≠', '≠']] }, b: number('512') },
    code: (args) => ({ code: `${args.operand('a')} ${args.pick('is')} ${args.operand('b')}`, open: true }),
  },
  both: {
    category: 'logic',
    shape: 'test',
    text: ['{a} {join} {b}', '{a} {join} {b}'],
    slots: { a: { kind: 'test' }, join: { kind: 'choice', start: '&&', options: [['&&', 've', 'and'], ['||', 'veya', 'or']] }, b: { kind: 'test' } },
    code: (args) => ({ code: `${args.operand('a')} ${args.pick('join')} ${args.operand('b')}`, open: true }),
  },
  not: { category: 'logic', shape: 'test', text: ['{test} değil', 'not {test}'], slots: { test: { kind: 'test' } }, code: (args) => ({ code: `!${args.operand('test')}` }) },
  math: {
    category: 'logic',
    shape: 'value',
    text: ['{a} {sign} {b}', '{a} {sign} {b}'],
    slots: { a: number('1'), sign: { kind: 'choice', start: '+', options: [['+', '+', '+'], ['-', '−', '−'], ['*', '×', '×'], ['/', '÷', '÷'], ['%', 'kalan', 'mod']] }, b: number('1') },
    code: (args) => {
      const [a, sign, b] = [args.value('a'), args.pick('sign'), args.value('b')];
      // Whole numbers of C divide to whole numbers; whoever writes 5 ÷ 2 means 2.5.
      if (sign === '/' && !a.float && !b.float) return { code: `${args.operand('a')} / ${/^\d+$/.test(b.code) ? `${b.code}.0` : `(float)${args.operand('b')}`}`, open: true, float: true };
      if (sign === '%') return { code: `${a.float ? `(long)${args.operand('a')}` : args.operand('a')} % ${b.float ? `(long)${args.operand('b')}` : args.operand('b')}`, open: true };
      return { code: `${args.operand('a')} ${sign} ${args.operand('b')}`, open: true, float: Boolean(a.float || b.float) };
    },
  },
  random: {
    category: 'logic',
    shape: 'value',
    text: ['{from} ile {to} arasında rastgele', 'random from {from} to {to}'],
    slots: { from: number('1'), to: number('6') },
    code: (args) => ({ code: `random(${args.arg('from')}, ${/^\d+$/.test(args.arg('to')) ? String(Number(args.arg('to')) + 1) : `${args.operand('to')} + 1`})` }),
  },
  map: {
    category: 'logic',
    shape: 'value',
    text: ['{value} değerini {a}–{b} aralığından {c}–{d} aralığına çevir', 'map {value} from {a}–{b} to {c}–{d}'],
    slots: { value: number('0'), a: number('0'), b: number('1023'), c: number('0'), d: number('255') },
    code: (args) => ({ code: `map(${['value', 'a', 'b', 'c', 'd'].map((slot) => args.arg(slot)).join(', ')})` }),
  },
  limit: {
    category: 'logic',
    shape: 'value',
    text: ['{value} değerini {low}–{high} arasında tut', 'keep {value} between {low} and {high}'],
    slots: { value: number('0'), low: number('0'), high: number('255') },
    code: (args) => ({ code: `constrain(${args.arg('value')}, ${args.arg('low')}, ${args.arg('high')})`, float: Boolean(args.value('value').float) }),
  },

  /* ---------------- variables ---------------- */
  set: {
    category: 'variables',
    shape: 'step',
    text: ['{name} = {value}', '{name} = {value}'],
    slots: { name: { kind: 'name', start: 'x' }, value: number('0') },
    code: (args) => [`${args.pick('name')} = ${args.arg('value')};`],
  },
  change: {
    category: 'variables',
    shape: 'step',
    text: ['{name} değişkenini {by} artır', 'change {name} by {by}'],
    slots: { name: { kind: 'name', start: 'x' }, by: number('1') },
    code: (args) => [args.arg('by') === '1' ? `${args.pick('name')}++;` : `${args.pick('name')} += ${args.arg('by')};`],
  },
  get: { category: 'variables', shape: 'value', text: ['{name}', '{name}'], slots: { name: { kind: 'name', start: 'x' } }, code: (args) => ({ code: args.pick('name') }) },

  /* ---------------- show ---------------- */
  print: {
    category: 'screen',
    shape: 'step',
    text: ['seri ekrana {text} yaz', 'print {text} to the serial monitor'],
    slots: { text: { kind: 'text', start: 'Merhaba' } },
    code: (args, context) => {
      context.serial();
      return [`Serial.println(${args.arg('text')});`];
    },
  },
  label: {
    category: 'screen',
    shape: 'step',
    text: ['seri ekrana {name}: {value} yaz', 'print {name}: {value} to the serial monitor'],
    slots: { name: { kind: 'text', start: 'x' }, value: number('0') },
    code: (args, context) => {
      context.serial();
      const name = args.value('name');
      return [isLiteral(name) ? `Serial.print(${name.code.slice(0, -1)}: ");` : `Serial.print(${name.code});`, `Serial.println(${args.arg('value')});`];
    },
  },
  lcd: {
    category: 'screen',
    shape: 'step',
    text: ['LCD {row} satırına {text} yaz', 'write {text} on {row} line of the LCD'],
    slots: { row: { kind: 'choice', start: '0', options: [['0', '1.', 'the 1st'], ['1', '2.', 'the 2nd']] }, text: { kind: 'text', start: 'Merhaba' } },
    code: (args, context) => {
      displayOf(context);
      const [write, row, text] = [context.say('satiraYaz', 'writeLine'), context.say('satir', 'row'), context.say('metin', 'text')];
      context.helper('lcd', [`// ${context.say('Satırın kalanını boşlukla siler.', 'Clears the rest of the line with blanks.')}`, `void ${write}(int ${row}, String ${text}) {`, `  while (${text}.length() < 16) ${text} += " ";`, `  lcd.setCursor(0, ${row});`, `  lcd.print(${text});`, '}'].join('\n'));
      const value = args.value('text');
      return [`${write}(${args.pick('row')}, ${isLiteral(value) ? value.code : `String(${value.code})`});`];
    },
  },
  join: {
    category: 'screen',
    shape: 'value',
    isText: true,
    text: ['{a} ve {b} yan yana', '{a} and {b} side by side'],
    slots: { a: { kind: 'text', start: 'x = ' }, b: { kind: 'text', start: '' } },
    code: (args) => ({ code: `String(${args.arg('a')}) + ${isLiteral(args.value('b')) ? args.arg('b') : `String(${args.arg('b')})`}`, open: true }),
  },

  /* ---------------- parts ---------------- */
  servo: {
    category: 'parts',
    shape: 'step',
    text: ['{pin} servosunu {angle}° açısına getir', 'turn the servo at {pin} to {angle}°'],
    slots: { pin: { kind: 'pin', pins: 'pwm', wants: ['servo-motor'] }, angle: number('90') },
    code: (args, context) => [`${servoAt(args.pick('pin'), context)}.write(${args.arg('angle')});`],
  },
  tone: {
    category: 'parts',
    shape: 'step',
    text: ['{pin} bacağından {hz} Hz ses çal, {ms} ms', 'play {hz} Hz at pin {pin} for {ms} ms'],
    slots: { pin: output(['buzzer-passive', 'speaker', 'buzzer']), hz: number('440'), ms: number('250') },
    code: (args, context) => {
      context.mode(args.pick('pin'), 'OUTPUT');
      return [`tone(${args.pick('pin')}, ${args.arg('hz')}, ${args.arg('ms')});`, `delay(${args.arg('ms')});`];
    },
  },
  distance: {
    category: 'parts',
    shape: 'value',
    text: ['mesafe (cm), TRIG {trig} ECHO {echo}', 'distance (cm), TRIG {trig} ECHO {echo}'],
    slots: { trig: output(['ultrasonic-hc-sr04'], 'trig'), echo: input(['ultrasonic-hc-sr04'], 'echo') },
    code: (args, context) => {
      const [measure, time] = [context.say('mesafeOlc', 'measureDistance'), context.say('sure', 'time')];
      context.mode(args.pick('trig'), 'OUTPUT');
      context.mode(args.pick('echo'), 'INPUT');
      context.helper('distance', [`// ${context.say('Sesin gidiş dönüşü 1 cm için 58 mikrosaniye sürer; yankı yoksa 400 cm.', 'Sound takes 58 microseconds for 1 cm and back; 400 cm without an echo.')}`, `float ${measure}(int trig, int echo) {`, '  digitalWrite(trig, LOW);', '  delayMicroseconds(2);', '  digitalWrite(trig, HIGH);', '  delayMicroseconds(10);', '  digitalWrite(trig, LOW);', `  long ${time} = pulseIn(echo, HIGH, 30000);`, `  return ${time} == 0 ? 400 : ${time} / 58.0;`, '}'].join('\n'));
      return { code: `${measure}(${args.pick('trig')}, ${args.pick('echo')})`, float: true };
    },
  },
  climate: {
    category: 'parts',
    shape: 'value',
    text: ['{pin} bacağındaki {sensor} {what}', '{what} of the {sensor} at {pin}'],
    slots: {
      pin: input(['dht22', 'dht11'], 'data'),
      sensor: { kind: 'choice', start: 'DHT22', options: [['DHT22', 'DHT22', 'DHT22'], ['DHT11', 'DHT11', 'DHT11']] },
      what: { kind: 'choice', start: 'Temperature', options: [['Temperature', 'sıcaklığı (°C)', 'temperature (°C)'], ['Humidity', 'nemi (%)', 'humidity (%)']] },
    },
    code: (args, context) => {
      const name = identifier('dht', args.pick('pin'));
      context.include('DHT.h');
      context.global(name, `DHT ${name}(${args.pick('pin')}, ${args.pick('sensor')});`);
      context.setup(name, `${name}.begin();`);
      return { code: `${name}.read${args.pick('what')}()`, float: true };
    },
  },
  pixel: {
    category: 'parts',
    shape: 'step',
    text: ['{pin} şeridinin {index}. ışığını {color} yap', 'make light {index} of the strip at {pin} {color}'],
    slots: {
      pin: output(['ws2812b'], 'din'),
      index: number('1'),
      color: { kind: 'choice', start: '255, 0, 0', options: [['255, 0, 0', 'kırmızı', 'red'], ['0, 255, 0', 'yeşil', 'green'], ['0, 0, 255', 'mavi', 'blue'], ['255, 160, 0', 'turuncu', 'orange'], ['255, 255, 0', 'sarı', 'yellow'], ['160, 0, 255', 'mor', 'purple'], ['255, 255, 255', 'beyaz', 'white'], ['0, 0, 0', 'sönük', 'dark']] },
    },
    code: (args, context) => {
      const strip = stripAt(args.pick('pin'), context);
      const index = /^\d+$/.test(args.arg('index')) ? String(Math.max(0, Number(args.arg('index')) - 1)) : `${args.operand('index')} - 1`;
      return [`${strip}.setPixelColor(${index}, ${strip}.Color(${args.pick('color')}));`, `${strip}.show();`];
    },
  },
} as const satisfies Readonly<Record<string, BlockSpec>>;

export type BlockType = keyof typeof BLOCKS;
export const BLOCK_TYPES = Object.keys(BLOCKS) as BlockType[];
export const specOf = (type: BlockType): BlockSpec => BLOCKS[type];
export const isBlockType = (value: unknown): value is BlockType => typeof value === 'string' && Object.hasOwn(BLOCKS, value);
