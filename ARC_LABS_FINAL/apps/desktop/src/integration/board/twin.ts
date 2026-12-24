/**
 * Digital twin: the real board tells what its pins do, and the board of the 3D model does the same.
 *
 * The program of the user stays what it is. Around it a few lines are put that read the wired pins and send them over
 * USB, also while the program waits in delay(). On the other side the simulated board gets a small program of its
 * own that sets its outputs to what was told, so that lamps, motors and buzzers of the model follow the real ones.
 */
import { isPython } from '@notreda/simulation';

export interface TwinPin {
  /** As it is written in a program: 13, A0, 15. */
  code: string;
  /** Number of the pin in a program. */
  number: number;
  analog: boolean;
  /** A servo is wired to it: it gets an angle and not a level. */
  servo: boolean;
  /** By what is wired to it the pin is one that drives; only MicroPython needs to be told. */
  drives: boolean;
}

/** What the real board said last about a pin. */
export interface PinReport {
  /** `level` is one the board gives, `input` one it reads. */
  kind: 'level' | 'input' | 'analog' | 'pwm' | 'servo' | 'tone';
  value: number;
}

const START = '\u0002';
const END = '\u0003';
export const TWIN_RATE = 115_200;
/** Changes of the converter that are only noise are not told. */
const NOISE = 4;

const KINDS: Readonly<Record<string, PinReport['kind']>> = { D: 'level', I: 'input', A: 'analog', P: 'pwm', S: 'servo', T: 'tone' };

/** The rate of the serial line of a program, when it opens one itself. */
export function rateOf(source: string): number | null {
  const constants = new Map([...source.matchAll(/(?:#define\s+(\w+)\s+|(?:const\s+)?(?:int|long|uint32_t|unsigned long)\s+(\w+)\s*=\s*)(\d+)/g)].map((match) => [match[1] ?? (match[2] as string), Number(match[3])]));
  const word = /\bSerial\.begin\s*\(\s*(\w+)/.exec(source.replace(/\/\/.*$/gm, ''))?.[1];
  if (word === undefined) return null;
  return /^\d+$/.test(word) ? Number(word) : (constants.get(word) ?? null);
}

/** Files of an Arduino program: the program itself and headers next to it. */
export interface SketchFiles {
  main: string;
  headers: Readonly<Record<string, string>>;
  /** Lines put before the first one of the user: messages of the compiler count them. */
  offset: number;
}

export interface TwinProgram extends SketchFiles {
  rate: number;
  python: boolean;
}

/** The program for the real board. */
export function twinSketch(source: string, pins: readonly TwinPin[]): TwinProgram {
  if (isPython(source)) return { main: twinPython(source, pins), headers: {}, offset: 0, rate: TWIN_RATE, python: true };
  const own = rateOf(source);
  // Headers come before the replaced names: a library may have a function that is called the same.
  const lines = source.split('\n');
  const included = lines.filter((line) => /^\s*#\s*include\b/.test(line));
  const body = lines.map((line) => (/^\s*#\s*include\b/.test(line) ? '' : line)).join('\n').replace(/\bvoid\s+(setup|loop)\s*\(\s*(?:void)?\s*\)/g, (_, name: string) => `void arcUser_${name}()`);
  return {
    rate: own ?? TWIN_RATE,
    python: false,
    offset: 1,
    headers: { 'arc_twin.h': twinHeader(included, pins) },
    main: `#include "arc_twin.h"
${body}
#undef delay
void setup() {
${own === null ? `  Serial.begin(${TWIN_RATE});\n` : ''}  arcUser_setup();
}
void loop() {
  arcUser_loop();
  arcTick();
}
`,
  };
}

function twinHeader(included: readonly string[], pins: readonly TwinPin[]): string {
  const digital = pins.filter((pin) => !pin.analog);
  const analog = pins.filter((pin) => pin.analog);
  const table = (list: readonly TwinPin[]): string => (list.length > 0 ? list.map((pin) => pin.code).join(', ') : '0');
  const servo = included.some((line) => /Servo\.h/.test(line));
  const [d, a] = [Math.max(1, digital.length), Math.max(1, analog.length)];
  return `// Arc Labs digital twin: tells the levels of the wired pins over USB while the program runs unchanged.
#pragma once
#include <Arduino.h>
${included.join('\n')}
static const uint8_t arcDigital[] = {${table(digital)}};
static const uint8_t arcAnalog[] = {${table(analog)}};
static const uint8_t ARC_DIGITAL = ${digital.length};
static const uint8_t ARC_ANALOG = ${analog.length};
static char arcKind[${d}];
static int arcValue[${d}];
static bool arcDrives[${d}];
static char arcSaidKind[${d}];
static int arcSaid[${d}];
static int arcSaidAnalog[${a}];
static unsigned long arcTime = 0;
static unsigned long arcFull = 0;

// What a pin was told last: PWM, tone and servo pulses cannot be read back from the pin.
static void arcNote(int pin, char kind, int value) {
  for (uint8_t i = 0; i < ARC_DIGITAL; i++) {
    if (arcDigital[i] == pin) {
      arcKind[i] = kind;
      arcValue[i] = value;
    }
  }
}
static void arcPinMode(int pin, int mode) {
  for (uint8_t i = 0; i < ARC_DIGITAL; i++) if (arcDigital[i] == pin) arcDrives[i] = mode == OUTPUT;
  pinMode(pin, mode);
}
// digitalRead() would switch the PWM of a pin off, so the port is read itself.
static int arcLevel(uint8_t pin) {
#if defined(__AVR__)
  return (*portInputRegister(digitalPinToPort(pin)) & digitalPinToBitMask(pin)) ? 1 : 0;
#else
  return digitalRead(pin);
#endif
}
static void arcTell(bool &open, char kind, int pin, int value) {
  Serial.write(open ? ';' : '\\x02');
  open = true;
  Serial.write(kind);
  Serial.print(pin);
  Serial.write('=');
  Serial.print(value);
}
static void arcTick() {
  unsigned long now = millis();
  if (now - arcTime < 60) return;
  arcTime = now;
  bool all = arcFull == 0 || now - arcFull >= 2000;
  if (all) arcFull = now;
  bool open = false;
  for (uint8_t i = 0; i < ARC_DIGITAL; i++) {
    char kind = arcKind[i] ? arcKind[i] : arcDrives[i] ? 'D' : 'I';
    int value = arcKind[i] ? arcValue[i] : arcLevel(arcDigital[i]);
    if (all || kind != arcSaidKind[i] || value != arcSaid[i]) {
      arcSaidKind[i] = kind;
      arcSaid[i] = value;
      arcTell(open, kind, arcDigital[i], value);
    }
  }
  for (uint8_t i = 0; i < ARC_ANALOG; i++) {
    int value = analogRead(arcAnalog[i]);
    if (all || abs(value - arcSaidAnalog[i]) >= ${NOISE}) {
      arcSaidAnalog[i] = value;
      arcTell(open, 'A', arcAnalog[i], value);
    }
  }
  if (open) Serial.write('\\x03');
}
static void arcDelay(unsigned long ms) {
  unsigned long begin = millis();
  do {
    arcTick();
    yield();
  } while (millis() - begin < ms);
}
static void arcDigitalWrite(int pin, int level) {
  arcNote(pin, 0, 0);
  digitalWrite(pin, level);
}
static void arcAnalogWrite(int pin, int value) {
  arcNote(pin, 'P', value);
  analogWrite(pin, value);
}
static void arcTone(int pin, unsigned int hz, unsigned long ms = 0) {
  arcNote(pin, 'T', hz);
  if (ms) tone(pin, hz, ms);
  else tone(pin, hz);
}
static void arcNoTone(int pin) {
  arcNote(pin, 0, 0);
  noTone(pin);
}
${
  servo
    ? `class ArcServo : public Servo {
  int arcPin = -1;

 public:
  int attach(int pin) {
    arcPin = pin;
    return Servo::attach(pin);
  }
  int attach(int pin, int low, int high) {
    arcPin = pin;
    return Servo::attach(pin, low, high);
  }
  void write(int angle) {
    Servo::write(angle);
    arcNote(arcPin, 'S', constrain(angle, 0, 180));
  }
};
#define Servo ArcServo
`
    : ''
}#define delay(ms) arcDelay(ms)
#define pinMode(pin, mode) arcPinMode(pin, mode)
#define digitalWrite(pin, level) arcDigitalWrite(pin, level)
#define analogWrite(pin, value) arcAnalogWrite(pin, value)
#define tone(...) arcTone(__VA_ARGS__)
#define noTone(pin) arcNoTone(pin)
`;
}

/** The same for MicroPython: a timer reads the pins next to the program. */
function twinPython(source: string, pins: readonly TwinPin[]): string {
  const list = (chosen: readonly TwinPin[]): string => chosen.map((pin) => String(pin.number)).join(', ');
  return `# Arc Labs dijital ikiz: programınız aşağıda, değişmedi. Bu satırlar bacakları USB'den bildirir.
import machine as _m
_last = {}
_dig = [(k, n, _m.Pin(n)) for k, n in (${pins.filter((pin) => !pin.analog).map((pin) => `('${pin.drives ? 'D' : 'I'}', ${pin.number}), `).join('')})]
_ana = [(n, _m.ADC(_m.Pin(n))) for n in (${list(pins.filter((pin) => pin.analog))}${pins.filter((pin) => pin.analog).length === 1 ? ',' : ''})]
_turn = [0]
def _tell(_t):
    _turn[0] += 1
    full = _turn[0] % 20 == 1
    out = []
    for k, n, p in _dig:
        v = p.value()
        if full or _last.get(n) != v:
            _last[n] = v
            out.append('%s%d=%d' % (k, n, v))
    for n, p in _ana:
        v = p.read_u16() >> 6
        if full or abs(_last.get(n, -99) - v) >= ${NOISE}:
            _last[n] = v
            out.append('A%d=%d' % (n, v))
    if out:
        print('\\x02' + ';'.join(out) + '\\x03', end='')
_timer = _m.Timer(-1)
_timer.init(period=100, mode=_m.Timer.PERIODIC, callback=_tell)
# ----------------------------------------------------------------
${source}`;
}

/** Tells the reports of a board from the text its program prints. */
export class TwinReader {
  private rest = '';

  read(text: string): { reports: { pin: number; report: PinReport }[]; text: string } {
    this.rest += text;
    const reports: { pin: number; report: PinReport }[] = [];
    let printed = '';
    for (;;) {
      const start = this.rest.indexOf(START);
      if (start < 0) {
        printed += this.rest;
        this.rest = '';
        break;
      }
      printed += this.rest.slice(0, start);
      const end = this.rest.indexOf(END, start);
      if (end < 0) {
        this.rest = this.rest.slice(start);
        // A mark without an end is no report: a program may send any byte it likes.
        if (this.rest.length > 600) {
          printed += this.rest.slice(1);
          this.rest = '';
        }
        break;
      }
      for (const entry of this.rest.slice(start + 1, end).split(';')) {
        const match = /^([DIAPST])(\d{1,3})=(-?\d{1,6})$/.exec(entry);
        if (match) reports.push({ pin: Number(match[2]), report: { kind: KINDS[match[1] as string] as PinReport['kind'], value: Number(match[3]) } });
      }
      this.rest = this.rest.slice(end + 1);
    }
    return { reports, text: printed };
  }
}

/** The program the simulated board runs meanwhile: it does what it is told, one order in a line. */
export function mirrorSketch(outputs: readonly TwinPin[]): string {
  const servos = outputs.filter((pin) => pin.servo);
  return `// Dijital ikiz: bacakları gerçek kart yönetir.
${servos.length > 0 ? '#include <Servo.h>\n' : ''}${servos.map((pin) => `Servo servo${pin.number};`).join('\n')}
void order(char kind, int pin, int value) {
${servos.map((pin) => `  if (pin == ${pin.number}) { if (kind == 'S') servo${pin.number}.write(value); return; }`).join('\n')}
  if (kind == 'I') { noTone(pin); pinMode(pin, INPUT); return; }
  pinMode(pin, OUTPUT);
  if (kind == 'P') analogWrite(pin, value);
  else if (kind == 'T') { if (value > 0) tone(pin, value); else noTone(pin); }
  else { noTone(pin); digitalWrite(pin, value ? HIGH : LOW); }
}
void setup() {
  Serial.begin(${TWIN_RATE});
${servos.map((pin) => `  servo${pin.number}.attach(${pin.code});`).join('\n')}
}
char kind = 0;
int pin = 0;
int value = 0;
bool second = false;
void loop() {
  while (Serial.available() > 0) {
    char c = Serial.read();
    if (c >= '0' && c <= '9') {
      if (second) value = value * 10 + (c - '0');
      else pin = pin * 10 + (c - '0');
    } else if (c == '=') second = true;
    else if (c == '\\n') {
      if (kind != 0 && second) order(kind, pin, value);
      kind = 0;
    } else {
      kind = c;
      pin = 0;
      value = 0;
      second = false;
    }
  }
}
`;
}

const LETTERS: Readonly<Record<PinReport['kind'], string>> = { level: 'D', input: 'I', analog: 'A', pwm: 'P', servo: 'S', tone: 'T' };
/** An order for the mirror program. */
export const orderOf = (pin: number, report: PinReport): string => `${LETTERS[report.kind]}${pin}=${Math.max(0, report.value)}\n`;
