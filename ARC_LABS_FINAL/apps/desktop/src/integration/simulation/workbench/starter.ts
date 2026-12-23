/**
 * "Create code from the circuit": reads what the pins of a board are wired to and writes a working first
 * program - the pins as constants, every part read or driven, the readings on the serial port. It is a
 * start to build on, so it stays short, never blocks and explains what it leaves out.
 *
 * To teach it a part, add a rule under the simulation model of the part in RULES. Every rule is compiled
 * for the boards in `apps/desktop/tests/unit/starter-sketch.test.ts`.
 */
import { readSimulationExtension } from '@notreda/components';
import type { Project } from '@notreda/shared';
import type { SketchBoardInfo } from '@notreda/simulation';
import { modelPinsOf, wiringOf, type BoardPart, type Rail } from './boards';
import { definitionOf } from './environment';

type BoardPin = SketchBoardInfo['pins'][number];
type Locale = 'tr' | 'en';

/** One part of the circuit as the board sees it. */
export interface StarterUse {
  reference: string;
  name: string;
  modelId: string;
  /** Values of the parameters of the model. */
  parameters: Readonly<Record<string, unknown>>;
  /** Pin of the board by the pin of the model it is wired to. */
  pins: Readonly<Record<string, BoardPin>>;
  /** Pins of the model that are on a supply rail of the board. */
  rails: Readonly<Record<string, Rail>>;
}

export interface StarterSketch {
  source: string;
  /** References of the parts the program uses. */
  parts: string[];
}

/** A statement can wait for another part to be described first (an output follows an input). */
type Late = () => string[];

class Program {
  readonly includes = new Set<string>();
  readonly wiring: string[] = [];
  readonly notes: string[] = [];
  readonly globals: string[] = [];
  readonly functions: string[] = [];
  readonly setup: string[] = [];
  readonly reads: string[] = [];
  readonly outputs: Late[] = [];
  /** Slow readings: taken before every report instead of in every turn of the loop. */
  readonly slowReads: string[] = [];
  readonly displays: Late[] = [];
  readonly values: { label: string; expression: string; unit: string }[] = [];
  /** True/false expressions outputs can follow, and readings scaled to 0..255. */
  readonly conditions: string[] = [];
  readonly levels: string[] = [];
  readonly parts = new Set<string>();
  reportEvery = 500;
  steps = 0;

  readonly info: SketchBoardInfo;
  readonly locale: Locale;
  private readonly names = new Set<string>();

  constructor(info: SketchBoardInfo, locale: Locale) {
    this.info = info;
    this.locale = locale;
    for (const pin of info.pins) this.names.add(pin.code.toUpperCase());
  }

  t(tr: string, en: string): string {
    return this.locale === 'en' ? en : tr;
  }

  include(header: string): boolean {
    if (!this.info.headers.includes(header)) return false;
    this.includes.add(header);
    return true;
  }

  /** A name the program does not use yet: the kind of the part and its reference ("LED_D1", "LED1"). */
  name(kind: string, use: StarterUse, suffix = ''): string {
    const reference = use.reference.replace(/[^A-Za-z0-9]/g, '');
    const joined = reference.toUpperCase().startsWith(kind.toUpperCase()) ? reference : `${kind}_${reference}`;
    let name = suffix ? `${joined}_${suffix}` : joined;
    while (this.names.has(name.toUpperCase())) name = `${name}_`;
    this.names.add(name.toUpperCase());
    return name;
  }

  constant(kind: string, use: StarterUse, pin: BoardPin, suffix = ''): string {
    const name = this.name(kind, use, suffix);
    this.globals.push(`const int ${name} = ${pin.code};`);
    this.parts.add(use.reference);
    return name;
  }

  /** Lower-case name of a variable that holds what a part says. */
  variable(kind: string, use: StarterUse): string {
    return this.name(kind, use).replace(/^[A-Z]+/, (head) => head.toLowerCase());
  }

  value(label: string, expression: string, unit = ''): void {
    this.values.push({ label, expression, unit });
  }

  /** What the output with this number follows: an input when the circuit has one, else its turn in a cycle. */
  condition(index: number, count: number): string {
    const input = this.conditions[index] ?? this.conditions[0];
    if (input !== undefined) return input;
    this.steps = Math.max(this.steps, count, 2);
    return `${this.t('adim', 'step')} % ${Math.max(count, 2)} == ${index}`;
  }
}

/** An input runs before the outputs, so that they can follow it. */
type Rule = { role: 'input' | 'output' | 'display'; write(use: StarterUse, program: Program): boolean };

const input = (write: Rule['write']): Rule => ({ role: 'input', write });
const output = (write: Rule['write']): Rule => ({ role: 'output', write });
const display = (write: Rule['write']): Rule => ({ role: 'display', write });

const firstPin = (use: StarterUse, names: readonly string[]): { name: string; pin: BoardPin } | null => {
  for (const name of names) {
    const pin = use.pins[name];
    if (pin) return { name, pin };
  }
  return null;
};

/** Boards with a 5 V controller; the others work with 3.3 V. */
const referenceVoltage = (info: SketchBoardInfo): string => (/^AT(?:mega|tiny)/i.test(info.processor) ? '5.0' : '3.3');

/** A contact between the pin and a rail: to ground with the internal pull-up, to the supply without it. */
function contact(program: Program, use: StarterUse, names: readonly string[], kind: [string, string]): boolean {
  const wired = firstPin(use, names);
  if (!wired) return false;
  const constant = program.constant(program.t(kind[0], kind[1]).toUpperCase(), use, wired.pin);
  const variable = program.variable(program.t(`${kind[0]}Basili`, `${kind[1]}Pressed`), use);
  const toSupply = Object.values(use.rails).includes('supply');
  program.setup.push(`pinMode(${constant}, ${toSupply ? 'INPUT' : 'INPUT_PULLUP'});`);
  program.reads.push(`bool ${variable} = digitalRead(${constant}) == ${toSupply ? 'HIGH' : 'LOW'};`);
  program.conditions.push(variable);
  program.value(use.reference, variable);
  return true;
}

/** Output of a sensor that says yes or no. */
function detector(kind: [string, string], pinName: string, active: 'HIGH' | 'LOW', pullUp = false): Rule {
  return input((use, program) => {
    const pin = use.pins[pinName];
    if (!pin) return false;
    const constant = program.constant(program.t(kind[0], kind[1]).toUpperCase(), use, pin);
    const variable = program.variable(program.t(kind[0], kind[1]).toLowerCase(), use);
    const level = active === 'HIGH' && use.parameters.activeLow === true ? 'LOW' : active;
    program.setup.push(`pinMode(${constant}, ${pullUp ? 'INPUT_PULLUP' : 'INPUT'});`);
    program.reads.push(`bool ${variable} = digitalRead(${constant}) == ${level};`);
    program.conditions.push(variable);
    program.value(use.reference, variable);
    return true;
  });
}

function reading(program: Program, use: StarterUse, pin: BoardPin, kind: [string, string]): string | null {
  if (!pin.analog) {
    program.notes.push(program.t(`${use.reference}: ${pin.code} bacağı analog okuyamaz, analog bir bacağa bağlayın.`, `${use.reference}: ${pin.code} cannot read analog values, wire it to an analog pin.`));
    return null;
  }
  const constant = program.constant(program.t(kind[0], kind[1]).toUpperCase(), use, pin);
  const variable = program.variable(program.t(kind[0], kind[1]).toLowerCase(), use);
  program.reads.push(`int ${variable} = analogRead(${constant});`);
  program.levels.push(`map(${variable}, 0, ${program.info.analogMaximum}, 0, 255)`);
  return variable;
}

/** Sensor or knob on an analog input. */
function analog(kind: [string, string], ...pinNames: string[]): Rule {
  return input((use, program) => {
    const wired = firstPin(use, pinNames);
    if (!wired) return false;
    const variable = reading(program, use, wired.pin, kind);
    if (variable === null) return false;
    program.value(use.reference, variable);
    program.conditions.push(`${variable} > ${Math.ceil(program.info.analogMaximum / 2)}`);
    return true;
  });
}

/** Module with a comparator: a digital output, and the measured voltage beside it. */
function comparator(kind: [string, string], active: 'HIGH' | 'LOW'): Rule {
  const digital = detector(kind, 'do', active);
  return input((use, program) => {
    const found = digital.write(use, program);
    const pin = use.pins.ao;
    if (!pin) return found;
    const variable = reading(program, use, pin, [`${kind[0]}_deger`, `${kind[1]}_level`]);
    if (variable !== null) program.value(`${use.reference} AO`, variable);
    return found || variable !== null;
  });
}

/** Temperature sensor with 10 mV per degree. */
function linearTemperature(offset: string): Rule {
  return input((use, program) => {
    const pin = use.pins.out;
    if (!pin) return false;
    const raw = reading(program, use, pin, ['olcum', 'reading']);
    if (raw === null) return false;
    const celsius = program.variable(program.t('sicaklik', 'temperature'), use);
    program.reads.push(`float ${celsius} = (${raw} * ${referenceVoltage(program.info)} / ${program.info.analogMaximum}${offset}) * 100.0;`);
    program.value(use.reference, celsius, ' C');
    program.conditions.push(`${celsius} > 30`);
    return true;
  });
}

/** Load the pin switches: LED, buzzer, transistor, relay input. */
function switched(program: Program, use: StarterUse, pin: BoardPin, kind: [string, string], activeLow: boolean, dims: boolean, suffix = ''): void {
  if (pin.inputOnly) {
    program.notes.push(program.t(`${use.reference}: ${pin.code} yalnızca giriş bacağıdır, çıkış olamaz.`, `${use.reference}: ${pin.code} is an input-only pin and cannot drive it.`));
    return;
  }
  const constant = program.constant(program.t(kind[0], kind[1]).toUpperCase(), use, pin, suffix);
  program.setup.push(`pinMode(${constant}, OUTPUT);`);
  const index = program.outputs.length;
  program.outputs.push(() => {
    const level = program.levels[0];
    if (dims && pin.pwm && level !== undefined && program.conditions.length <= program.levels.length) return [`analogWrite(${constant}, ${activeLow ? `255 - ${level}` : level});`];
    const condition = program.condition(index, program.outputs.length);
    return [`digitalWrite(${constant}, ${condition} ? ${activeLow ? 'LOW : HIGH' : 'HIGH : LOW'});`];
  });
}

/** The pin feeds the anode, or pulls the cathode of a lamp that hangs on the supply. */
const lamp = (kind: [string, string], anode: string, cathode: string): Rule =>
  output((use, program) => {
    const pin = use.pins[anode] ?? use.pins[cathode];
    if (!pin) return false;
    switched(program, use, pin, kind, use.pins[anode] === undefined, true);
    return true;
  });

const gate = (pinName: string, activeLow = false): Rule =>
  output((use, program) => {
    const pin = use.pins[pinName];
    if (!pin) return false;
    switched(program, use, pin, ['transistor', 'transistor'], activeLow, true);
    return true;
  });

const tones: Rule = output((use, program) => {
  const pin = use.pins.pos ?? use.pins.neg;
  if (!pin || pin.inputOnly) return false;
  const constant = program.constant(program.t('HOPARLOR', 'SPEAKER'), use, pin);
  const index = program.outputs.length;
  program.setup.push(`pinMode(${constant}, OUTPUT);`);
  program.outputs.push(() => [`if (${program.condition(index, program.outputs.length)}) {`, `  tone(${constant}, 880);`, '} else {', `  noTone(${constant});`, '}']);
  return true;
});

/** Three colours on three pins: they take turns, or change from red to green with an input. */
const colours: Rule = output((use, program) => {
  const pins = (['red', 'green', 'blue'] as const).flatMap((colour) => (use.pins[colour] ? [{ colour, pin: use.pins[colour] }] : []));
  if (pins.length === 0) return false;
  const common = use.parameters.commonType === 'anode' || (use.parameters.commonType !== 'cathode' && use.rails.common === 'supply');
  const names = pins.map(({ colour, pin }) => program.constant('LED', use, pin, colour.toUpperCase()));
  for (const name of names) program.setup.push(`pinMode(${name}, OUTPUT);`);
  program.outputs.push(() => {
    const [on, off] = common ? ['LOW', 'HIGH'] : ['HIGH', 'LOW'];
    if (program.conditions.length > 0 && names.length >= 2) {
      const condition = program.condition(0, 1);
      return names.map((name, index) => `digitalWrite(${name}, ${index === 0 ? `${condition} ? ${off} : ${on}` : index === 1 ? `${condition} ? ${on} : ${off}` : off});`);
    }
    return names.map((name, index) => `digitalWrite(${name}, ${program.condition(index, names.length)} ? ${on} : ${off});`);
  });
  return true;
});

const servo: Rule = output((use, program) => {
  const pin = use.pins.signal;
  if (!pin || pin.inputOnly || !program.include('Servo.h')) return false;
  const constant = program.constant('SERVO', use, pin);
  const object = program.variable('motor', use);
  program.globals.push(`Servo ${object};`);
  program.setup.push(`${object}.attach(${constant});`);
  const index = program.outputs.length;
  program.outputs.push(() => {
    const level = program.levels[0];
    return [`${object}.write(${level !== undefined ? level.replace(/255\)$/, '180)') : `${program.condition(index, program.outputs.length)} ? 150 : 30`});`];
  });
  return true;
});

/** Inputs of a motor driver: one direction while the condition holds, stopped otherwise. */
const motorDriver = (channels: readonly { forward: string; backward: string; enable?: string }[], standby?: string): Rule =>
  output((use, program) => {
    let found = false;
    if (standby && use.pins[standby]) {
      const name = program.constant(program.t('SURUCU', 'DRIVER'), use, use.pins[standby], 'STBY');
      program.setup.push(`pinMode(${name}, OUTPUT);`, `digitalWrite(${name}, HIGH);`);
    }
    channels.forEach((channel, number) => {
      const letter = String.fromCharCode(65 + number);
      const [forward, backward, enable] = [use.pins[channel.forward], use.pins[channel.backward], channel.enable ? use.pins[channel.enable] : undefined];
      if (!forward && !backward) return;
      found = true;
      const names = [forward, backward].flatMap((pin, side) => (pin ? [program.constant(program.t('MOTOR', 'MOTOR'), use, pin, `${letter}${side + 1}`)] : []));
      for (const name of names) program.setup.push(`pinMode(${name}, OUTPUT);`);
      const speed = enable ? program.constant(program.t('HIZ', 'SPEED'), use, enable, letter) : null;
      if (speed) program.setup.push(`pinMode(${speed}, OUTPUT);`);
      const index = program.outputs.length;
      program.outputs.push(() => {
        const level = program.levels[0];
        const lines = names[1] ? [`digitalWrite(${names[1]}, LOW);`] : [];
        if (speed) lines.push(enable?.pwm && level !== undefined ? `analogWrite(${speed}, ${level});` : `digitalWrite(${speed}, HIGH);`);
        lines.push(`digitalWrite(${names[0]}, ${speed && level !== undefined ? 'HIGH' : `${program.condition(index, program.outputs.length)} ? HIGH : LOW`});`);
        return lines;
      });
    });
    return found;
  });

const relayModule: Rule = output((use, program) => {
  const inputs = Object.entries(use.pins).filter(([name]) => /^in\d$/.test(name));
  for (const [name, pin] of inputs) switched(program, use, pin, ['role', 'relay'], use.parameters.trigger !== 'high', false, inputs.length > 1 ? name.slice(2) : '');
  return inputs.length > 0;
});

/** Every input that is wired switches one channel (ULN2003A); four of them are a stepper motor. */
const driverArray: Rule = output((use, program) => {
  const inputs = Object.entries(use.pins).filter(([name]) => /^in\d$/.test(name)).sort(([a], [b]) => a.localeCompare(b));
  if (inputs.length === 0) return false;
  const [in1, in2, in3, in4] = [use.pins.in1, use.pins.in2, use.pins.in3, use.pins.in4];
  if (inputs.length === 4 && in1 && in2 && in3 && in4 && program.include('Stepper.h')) {
    const object = program.variable('stepper', use);
    program.parts.add(use.reference);
    program.globals.push(program.t('// 28BYJ-48: bir tur 2048 adım, bobin sırası 1-3-2-4', '// 28BYJ-48: 2048 steps per turn, coil order 1-3-2-4'), `Stepper ${object}(2048, ${in1.code}, ${in3.code}, ${in2.code}, ${in4.code});`);
    program.setup.push(`${object}.setSpeed(10);`);
    program.outputs.push(() => (program.conditions.length > 0 ? [`if (${program.conditions[0]}) ${object}.step(4);`] : [`${object}.step(4);`]));
    return true;
  }
  for (const [name, pin] of inputs) switched(program, use, pin, ['kanal', 'channel'], false, false, name.slice(2));
  return true;
});

const stepDirection: Rule = output((use, program) => {
  const { step, dir, enable } = use.pins;
  if (!step) return false;
  const stepName = program.constant(program.t('ADIM', 'STEP'), use, step);
  program.setup.push(`pinMode(${stepName}, OUTPUT);`);
  if (dir) {
    const name = program.constant(program.t('YON', 'DIR'), use, dir);
    program.setup.push(`pinMode(${name}, OUTPUT);`, `digitalWrite(${name}, HIGH);`);
  }
  if (enable) {
    const name = program.constant(program.t('IZIN', 'ENABLE'), use, enable);
    program.setup.push(`pinMode(${name}, OUTPUT);`, `digitalWrite(${name}, LOW);`);
  }
  program.outputs.push(() => {
    const pulse = [`digitalWrite(${stepName}, HIGH);`, 'delayMicroseconds(5);', `digitalWrite(${stepName}, LOW);`, 'delayMicroseconds(1000);'];
    return program.conditions.length > 0 ? [`if (${program.conditions[0]}) {`, ...pulse.map((line) => `  ${line}`), '}'] : pulse;
  });
  return true;
});

const ultrasonic: Rule = input((use, program) => {
  const { trig, echo } = use.pins;
  if (!trig || !echo) return false;
  const [trigger, answer] = [program.constant('TRIG', use, trig), program.constant('ECHO', use, echo)];
  const distance = program.variable(program.t('mesafe', 'distance'), use);
  program.setup.push(`pinMode(${trigger}, OUTPUT);`, `pinMode(${answer}, INPUT);`);
  program.globals.push(`float ${distance} = 0;`);
  program.functions.push(
    [
      `float ${program.t('mesafeOlc', 'measure')}(int trig, int echo) {`,
      '  digitalWrite(trig, HIGH);',
      '  delayMicroseconds(10);',
      '  digitalWrite(trig, LOW);',
      `  return pulseIn(echo, HIGH, 30000) * 0.0343 / 2;  ${program.t('// cm, 0 = yankı yok', '// cm, 0 = no echo')}`,
      '}',
    ].join('\n'),
  );
  program.reportEvery = Math.min(program.reportEvery, 200);
  program.slowReads.push(`${distance} = ${program.t('mesafeOlc', 'measure')}(${trigger}, ${answer});`);
  program.value(use.reference, distance, ' cm');
  program.conditions.push(`(${distance} > 0 && ${distance} < 20)`);
  return true;
});

const dht = (type: string): Rule =>
  input((use, program) => {
    const pin = use.pins.data;
    if (!pin || !program.include('DHT.h')) return false;
    const constant = program.constant('DHT', use, pin);
    const object = program.variable('sensor', use);
    const [temperature, humidity] = [program.variable(program.t('sicaklik', 'temperature'), use), program.variable(program.t('nem', 'humidity'), use)];
    program.globals.push(`DHT ${object}(${constant}, ${type});`, `float ${temperature} = 0;`, `float ${humidity} = 0;`);
    program.setup.push(`${object}.begin();`);
    program.reportEvery = 2000;
    program.slowReads.push(`${temperature} = ${object}.readTemperature();`, `${humidity} = ${object}.readHumidity();`);
    program.value(program.t('Sicaklik', 'Temperature'), temperature, ' C');
    program.value(program.t('Nem', 'Humidity'), humidity, ' %');
    program.conditions.push(`${temperature} > 28`);
    return true;
  });

const oneWireTemperature: Rule = input((use, program) => {
  const pin = use.pins.dq;
  if (!pin || !program.include('OneWire.h') || !program.include('DallasTemperature.h')) return false;
  const constant = program.constant('DQ', use, pin);
  const [bus, sensors, celsius] = [program.variable(program.t('hat', 'bus'), use), program.variable(program.t('sensor', 'sensors'), use), program.variable(program.t('sicaklik', 'temperature'), use)];
  program.globals.push(`OneWire ${bus}(${constant});`, `DallasTemperature ${sensors}(&${bus});`, `float ${celsius} = 0;`);
  program.setup.push(`${sensors}.begin();`);
  program.reportEvery = Math.max(program.reportEvery, 1000);
  program.slowReads.push(`${sensors}.requestTemperatures();`, `${celsius} = ${sensors}.getTempCByIndex(0);`);
  program.value(use.reference, celsius, ' C');
  program.conditions.push(`${celsius} > 28`);
  return true;
});

const joystick: Rule = input((use, program) => {
  const readings = (['x', 'y'] as const).flatMap((axis) => {
    const pin = use.pins[axis];
    const variable = pin ? reading(program, use, pin, [`eksen_${axis}`, `axis_${axis}`]) : null;
    if (variable !== null) program.value(`${use.reference} ${axis.toUpperCase()}`, variable);
    return variable === null ? [] : [variable];
  });
  if (use.pins.sw) {
    const constant = program.constant(program.t('DUGME', 'KEY'), use, use.pins.sw);
    const pressed = program.variable(program.t('basili', 'pressed'), use);
    program.setup.push(`pinMode(${constant}, INPUT_PULLUP);`);
    program.reads.push(`bool ${pressed} = digitalRead(${constant}) == LOW;`);
    program.conditions.push(pressed);
    program.value(`${use.reference} SW`, pressed);
  }
  return readings.length > 0 || use.pins.sw !== undefined;
});

const encoder = (clockPin: string, dataPin: string, keys: readonly string[]): Rule =>
  input((use, program) => {
    const [clock, data] = [use.pins[clockPin], use.pins[dataPin]];
    if (!clock || !data) return false;
    const [clk, dt] = [program.constant('CLK', use, clock), program.constant('DT', use, data)];
    const [count, last, now] = [program.variable(program.t('konum', 'position'), use), program.variable(program.t('onceki', 'last'), use), program.variable(program.t('simdi', 'now'), use)];
    program.globals.push(`int ${count} = 0;`, `int ${last} = HIGH;`);
    program.setup.push(`pinMode(${clk}, INPUT_PULLUP);`, `pinMode(${dt}, INPUT_PULLUP);`);
    program.reads.push(`int ${now} = digitalRead(${clk});`, `if (${now} != ${last} && ${now} == LOW) ${count} += digitalRead(${dt}) == HIGH ? 1 : -1;`, `${last} = ${now};`);
    program.value(use.reference, count);
    const key = firstPin(use, keys);
    if (key) {
      const constant = program.constant('SW', use, key.pin);
      program.setup.push(`pinMode(${constant}, INPUT_PULLUP);`);
      program.reads.push(`if (digitalRead(${constant}) == LOW) ${count} = 0;`);
    }
    return true;
  });

const keypad: Rule = input((use, program) => {
  const rows = [1, 2, 3, 4].map((number) => use.pins[`r${number}`]);
  const columns = [1, 2, 3, 4].flatMap((number) => use.pins[`c${number}`] ?? []);
  if (rows.some((pin) => !pin) || columns.length < 3 || !program.include('Keypad.h')) return false;
  const suffix = use.reference.replace(/[^A-Za-z0-9]/g, '');
  const [pad, key] = [program.variable(program.t('tuslar', 'keypad'), use), program.variable(program.t('tus', 'key'), use)];
  const legend = ['123A', '456B', '789C', '*0#D'].map((line) => `  {${[...line.slice(0, columns.length)].map((character) => `'${character}'`).join(', ')}}`);
  program.parts.add(use.reference);
  program.globals.push(
    `char ${program.t('harita', 'legend')}${suffix}[4][${columns.length}] = {\n${legend.join(',\n')}\n};`,
    `byte ${program.t('satirlar', 'rows')}${suffix}[4] = {${rows.map((pin) => pin?.code).join(', ')}};`,
    `byte ${program.t('sutunlar', 'columns')}${suffix}[${columns.length}] = {${columns.map((pin) => pin.code).join(', ')}};`,
    `Keypad ${pad} = Keypad(makeKeymap(${program.t('harita', 'legend')}${suffix}), ${program.t('satirlar', 'rows')}${suffix}, ${program.t('sutunlar', 'columns')}${suffix}, 4, ${columns.length});`,
    `char ${key} = '-';`,
  );
  program.reads.push(`char ${program.t('basilan', 'pressed')}${suffix} = ${pad}.getKey();`, `if (${program.t('basilan', 'pressed')}${suffix}) ${key} = ${program.t('basilan', 'pressed')}${suffix};`);
  program.value(use.reference, key);
  return true;
});

const remote: Rule = input((use, program) => {
  const pin = use.pins.out;
  if (!pin || !program.include('IRremote.h')) return false;
  const constant = program.constant('IR', use, pin);
  const command = program.variable(program.t('komut', 'command'), use);
  program.globals.push(`int ${command} = 0;`);
  program.setup.push(`IrReceiver.begin(${constant});`);
  program.reads.push('if (IrReceiver.decode()) {', `  ${command} = IrReceiver.decodedIRData.command;`, '  IrReceiver.resume();', '}');
  program.value(use.reference, command);
  return true;
});

const loadCell: Rule = input((use, program) => {
  const { dout, pd_sck: clock } = use.pins;
  if (!dout || !clock || !program.include('HX711.h')) return false;
  const [data, sck] = [program.constant('DOUT', use, dout), program.constant('SCK', use, clock)];
  const [scale, weight] = [program.variable(program.t('terazi', 'scale'), use), program.variable(program.t('agirlik', 'weight'), use)];
  program.globals.push(`HX711 ${scale};`, `float ${weight} = 0;`);
  program.setup.push(`${scale}.begin(${data}, ${sck});`, `${scale}.set_scale(420.0);  ${program.t('// bilinen bir ağırlıkla ayarlayın', '// adjust with a known weight')}`, `${scale}.tare();`);
  program.slowReads.push(`${weight} = ${scale}.get_units();`);
  program.value(use.reference, weight);
  return true;
});

/** Two lines of text: the first two readings, or a greeting and the running time. */
function texts(program: Program, print: (line: number, statements: string[]) => string[]): string[] {
  const lines = program.values.slice(0, 2);
  const shown = lines.length > 0 ? lines.map((value) => [`"${value.label}: "`, value.expression, `"${value.unit}   "`]) : [['"Arc Labs"'], ['millis() / 1000', '" s   "']];
  return shown.flatMap((statements, line) => print(line, statements));
}

const characterDisplay = (object: string) => (program: Program) => texts(program, (line, statements) => [`${object}.setCursor(0, ${line});`, ...statements.map((statement) => `${object}.print(${statement});`)]);

const parallelDisplay: Rule = display((use, program) => {
  const { rs, e, d4, d5, d6, d7 } = use.pins;
  if (!rs || !e || !d4 || !d5 || !d6 || !d7 || !program.include('LiquidCrystal.h')) return false;
  const object = program.variable('lcd', use);
  program.parts.add(use.reference);
  program.globals.push(`LiquidCrystal ${object}(${[rs, e, d4, d5, d6, d7].map((pin) => pin.code).join(', ')});`);
  program.setup.push(`${object}.begin(${Number(use.parameters.columns) || 16}, ${Number(use.parameters.rows) || 2});`);
  program.displays.push(() => characterDisplay(object)(program));
  return true;
});

/** The I²C bus of the board has fixed pins; another pair needs code this program does not write. */
function onBus(program: Program, use: StarterUse): boolean {
  const { sda, scl } = use.pins;
  if (!sda || !scl) return false;
  if (program.info.i2c && sda.code === program.info.i2c.sda && scl.code === program.info.i2c.scl) return true;
  if (program.info.i2c) {
    program.notes.push(program.t(`${use.reference}: bu kartta I²C bacakları SDA = ${program.info.i2c.sda}, SCL = ${program.info.i2c.scl}.`, `${use.reference}: the I²C pins of this board are SDA = ${program.info.i2c.sda}, SCL = ${program.info.i2c.scl}.`));
  }
  return false;
}

const backpackDisplay: Rule = display((use, program) => {
  if (!onBus(program, use) || !program.include('Wire.h') || !program.include('LiquidCrystal_I2C.h')) return false;
  const object = program.variable('lcd', use);
  program.parts.add(use.reference);
  program.globals.push(`LiquidCrystal_I2C ${object}(${String(use.parameters.i2cAddress ?? '0x27')}, 16, 2);`);
  program.setup.push(`${object}.init();`, `${object}.backlight();`);
  program.displays.push(() => characterDisplay(object)(program));
  return true;
});

const graphicDisplay = (header: string, type: string, height: number): Rule =>
  display((use, program) => {
    if (!onBus(program, use) || !program.include('Wire.h') || !program.include('Adafruit_GFX.h') || !program.include(header)) return false;
    const object = program.variable('oled', use);
    const address = String(use.parameters.i2cAddress ?? '0x3C');
    const colour = header.includes('SH110') ? 'SH110X_WHITE' : 'SSD1306_WHITE';
    program.parts.add(use.reference);
    program.globals.push(`${type} ${object}(128, ${height}, &Wire, -1);`);
    program.setup.push(header.includes('SH110') ? `${object}.begin(${address}, true);` : `${object}.begin(SSD1306_SWITCHCAPVCC, ${address});`, `${object}.setTextColor(${colour});`);
    program.displays.push(() => [
      `${object}.clearDisplay();`,
      ...texts(program, (line, statements) => [`${object}.setCursor(0, ${line * 16});`, ...statements.map((statement) => `${object}.print(${statement});`)]),
      `${object}.display();`,
    ]);
    return true;
  });

const pixels: Rule = output((use, program) => {
  const pin = use.pins.din;
  if (!pin || !program.include('Adafruit_NeoPixel.h')) return false;
  const constant = program.constant(program.t('PIKSEL', 'PIXEL'), use, pin);
  const object = program.variable(program.t('serit', 'strip'), use);
  const count = Math.max(1, Math.round(Number(use.parameters.leds) || 1));
  const tone = program.variable(program.t('ton', 'hue'), use);
  program.globals.push(`Adafruit_NeoPixel ${object}(${count}, ${constant}, NEO_GRB + NEO_KHZ800);`, `unsigned int ${tone} = 0;`);
  program.setup.push(`${object}.begin();`, `${object}.setBrightness(80);`);
  program.displays.push(() => [
    `for (int i = 0; i < ${object}.numPixels(); i++) {`,
    `  ${object}.setPixelColor(i, ${object}.ColorHSV(${tone} + i * 65536L / ${object}.numPixels()));`,
    '}',
    `${object}.show();`,
    `${tone} += 4000;`,
  ]);
  return true;
});

/** What a display with digits shows: the first number of the circuit, else the seconds. */
const number = (program: Program): string => {
  const value = program.values.find(({ expression }) => !program.conditions.includes(expression));
  return value ? `(int)${value.expression}` : 'millis() / 1000';
};

const clockDigits: Rule = display((use, program) => {
  const { clk, dio } = use.pins;
  if (!clk || !dio || !program.include('TM1637Display.h')) return false;
  const object = program.variable(program.t('gosterge', 'digits'), use);
  program.parts.add(use.reference);
  program.globals.push(`TM1637Display ${object}(${clk.code}, ${dio.code});`);
  program.setup.push(`${object}.setBrightness(5);`);
  program.displays.push(() => [`${object}.showNumberDec(${number(program)});`]);
  return true;
});

const ledController = (matrix: boolean): Rule =>
  display((use, program) => {
    const { din, clk, load } = use.pins;
    if (!din || !clk || !load || !program.include('LedControl.h')) return false;
    const object = program.variable(program.t(matrix ? 'matris' : 'gosterge', matrix ? 'matrix' : 'digits'), use);
    program.parts.add(use.reference);
    program.globals.push(`LedControl ${object} = LedControl(${din.code}, ${clk.code}, ${load.code}, 1);`);
    program.setup.push(`${object}.shutdown(0, false);`, `${object}.setIntensity(0, 8);`, `${object}.clearDisplay(0);`);
    if (matrix) {
      const [picture, turn] = [program.variable(program.t('resim', 'picture'), use), program.variable(program.t('sira', 'turn'), use)];
      program.globals.push(`const byte ${picture}[8] = {0x3C, 0x42, 0xA5, 0x81, 0xA5, 0x99, 0x42, 0x3C};`, `bool ${turn} = false;`);
      program.displays.push(() => [`for (int row = 0; row < 8; row++) ${object}.setRow(0, row, ${turn} ? ~${picture}[row] : ${picture}[row]);`, `${turn} = !${turn};`]);
    } else {
      const rest = program.variable(program.t('kalan', 'rest'), use);
      program.displays.push(() => [`long ${rest} = ${number(program)};`, 'for (int digit = 0; digit < 8; digit++) {', `  ${object}.setDigit(0, digit, ${rest} % 10, false);`, `  ${rest} /= 10;`, '}']);
    }
    return true;
  });

const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;

/** One digit on seven pins counts; the picture of each digit is a constant of the program. */
const digit: Rule = display((use, program) => {
  const pins = SEGMENTS.flatMap((segment) => use.pins[segment] ?? []);
  if (pins.length !== SEGMENTS.length) return false;
  const common = use.parameters.commonType === 'anode' || (use.parameters.commonType !== 'cathode' && (use.rails.com === 'supply' || use.rails.com2 === 'supply'));
  const [segments, pictures, shown] = [program.variable(program.t('segment', 'segments'), use), program.variable(program.t('rakamlar', 'pictures'), use), program.variable(program.t('rakam', 'digit'), use)];
  program.parts.add(use.reference);
  program.globals.push(
    `const int ${segments}[7] = {${pins.map((pin) => pin.code).join(', ')}};  // a b c d e f g`,
    `const byte ${pictures}[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};`,
    `int ${shown} = 0;`,
  );
  program.setup.push(`for (int i = 0; i < 7; i++) pinMode(${segments}[i], OUTPUT);`);
  program.displays.push(() => [`for (int i = 0; i < 7; i++) digitalWrite(${segments}[i], bitRead(${pictures}[${shown}], i) ? ${common ? 'LOW : HIGH' : 'HIGH : LOW'});`, `${shown} = (${shown} + 1) % 10;`]);
  return true;
});

const shiftRegister: Rule = display((use, program) => {
  const [data, clock, latch] = [use.pins.SER, use.pins.SRCLK, use.pins.RCLK];
  if (!data || !clock || !latch) return false;
  const [ser, clk, rclk] = [program.constant('DATA', use, data), program.constant('CLOCK', use, clock), program.constant('LATCH', use, latch)];
  const pattern = program.variable(program.t('desen', 'pattern'), use);
  program.globals.push(`byte ${pattern} = 1;`);
  for (const name of [ser, clk, rclk]) program.setup.push(`pinMode(${name}, OUTPUT);`);
  program.displays.push(() => [`digitalWrite(${rclk}, LOW);`, `shiftOut(${ser}, ${clk}, MSBFIRST, ${pattern});`, `digitalWrite(${rclk}, HIGH);`, `${pattern} = ${pattern} == 0x80 ? 1 : ${pattern} << 1;`]);
  return true;
});

/** What the program does with a part, by its simulation model. */
const RULES: Readonly<Record<string, Rule>> = {
  'push-button': input((use, program) => contact(program, use, ['a', 'b'], ['buton', 'button'])),
  'push-button-4pin': input((use, program) => contact(program, use, ['a1', 'a2', 'b1', 'b2'], ['buton', 'button'])),
  'switch-spst': input((use, program) => contact(program, use, ['a', 'b'], ['anahtar', 'switch'])),
  'switch-spdt': input((use, program) => contact(program, use, ['common', 'a', 'b'], ['anahtar', 'switch'])),
  potentiometer: analog(['pot', 'pot'], 'wiper', 'a', 'b'),
  photoresistor: analog(['isik', 'light'], 'a', 'b'),
  thermistor: analog(['termistor', 'thermistor'], 'a', 'b'),
  'thermistor-ptc': analog(['termistor', 'thermistor'], 'a', 'b'),
  'soil-moisture-sensor': analog(['nem', 'moisture'], 'aout'),
  'water-level-sensor': analog(['su', 'water'], 'out'),
  'linear-hall-sensor': analog(['alan', 'field'], 'out'),
  'ir-distance-sensor': analog(['mesafe', 'distance'], 'out'),
  'thermistor-divider': analog(['termistor', 'thermistor'], 'out'),
  lm35: linearTemperature(''),
  tmp36: linearTemperature(' - 0.5'),
  'gas-sensor-module': comparator(['gaz', 'gas'], 'LOW'),
  'line-sensor-module': comparator(['cizgi', 'line'], 'HIGH'),
  'soil-comparator-module': comparator(['nem', 'moisture'], 'LOW'),
  'flame-sensor-module': comparator(['alev', 'flame'], 'HIGH'),
  'thermistor-module': comparator(['sicak', 'hot'], 'HIGH'),
  'touch-module': comparator(['dokunma', 'touch'], 'HIGH'),
  'hall-comparator-module': comparator(['miknatis', 'magnet'], 'HIGH'),
  'sound-module': comparator(['ses', 'sound'], 'HIGH'),
  'pir-sensor': detector(['hareket', 'motion'], 'out', 'HIGH'),
  'touch-switch': detector(['dokunma', 'touch'], 'out', 'HIGH'),
  'hall-sensor': detector(['miknatis', 'magnet'], 'out', 'LOW', true),
  'hall-switch-module': detector(['miknatis', 'magnet'], 'out', 'LOW', true),
  'obstacle-sensor-module': detector(['engel', 'obstacle'], 'out', 'LOW'),
  'ir-receiver': remote,
  'ir-remote-receiver': remote,
  'ultrasonic-hc-sr04': ultrasonic,
  dht11: dht('DHT11'),
  dht22: dht('DHT22'),
  ds18b20: oneWireTemperature,
  joystick,
  'encoder-module': encoder('clk', 'dt', ['sw']),
  'rotary-encoder': encoder('a', 'b', ['s1', 's2']),
  'keypad-matrix': keypad,
  'hx711-module': loadCell,
  led: lamp(['led', 'led'], 'anode', 'cathode'),
  'rgb-led': colours,
  'led-bicolor': colours,
  buzzer: lamp(['buzzer', 'buzzer'], 'pos', 'neg'),
  'buzzer-passive': tones,
  speaker: tones,
  optocoupler: lamp(['opto', 'opto'], 'anode', 'cathode'),
  'bjt-npn': gate('base'),
  'darlington-npn': gate('base'),
  'mosfet-n': gate('gate'),
  igbt: gate('gate'),
  'bjt-pnp': gate('base', true),
  'darlington-pnp': gate('base', true),
  'mosfet-p': gate('gate', true),
  relay: lamp(['role', 'relay'], 'coil1', 'coil2'),
  'relay-module': relayModule,
  'servo-motor': servo,
  'dc-motor': lamp(['motor', 'motor'], 'pos', 'neg'),
  uln2003a: driverArray,
  uln2803a: driverArray,
  a4988: stepDirection,
  drv8825: stepDirection,
  l293d: motorDriver([{ forward: 'in1', backward: 'in2', enable: 'en12' }, { forward: 'in3', backward: 'in4', enable: 'en34' }]),
  l298: motorDriver([{ forward: 'in1', backward: 'in2', enable: 'ena' }, { forward: 'in3', backward: 'in4', enable: 'enb' }]),
  'l298n-module': motorDriver([{ forward: 'in1', backward: 'in2', enable: 'ena' }, { forward: 'in3', backward: 'in4', enable: 'enb' }]),
  l9110s: motorDriver([{ forward: 'ia', backward: 'ib' }]),
  'l9110s-module': motorDriver([{ forward: 'aia', backward: 'aib' }, { forward: 'bia', backward: 'bib' }]),
  drv8833: motorDriver([{ forward: 'ain1', backward: 'ain2' }, { forward: 'bin1', backward: 'bin2' }], 'sleep'),
  tb6612fng: motorDriver([{ forward: 'ain1', backward: 'ain2', enable: 'pwma' }, { forward: 'bin1', backward: 'bin2', enable: 'pwmb' }], 'stby'),
  'lcd-1602': parallelDisplay,
  'lcd-i2c-backpack': backpackDisplay,
  'oled-ssd1306': graphicDisplay('Adafruit_SSD1306.h', 'Adafruit_SSD1306', 64),
  'oled-ssd1306-128x32': graphicDisplay('Adafruit_SSD1306.h', 'Adafruit_SSD1306', 32),
  'oled-sh1106': graphicDisplay('Adafruit_SH110X.h', 'Adafruit_SH1106G', 64),
  ws2812b: pixels,
  'tm1637-module': clockDigits,
  'max7219-digit-module': ledController(false),
  'max7219-matrix-module': ledController(true),
  'seven-segment': digit,
  '74hc595': shiftRegister,
};

/** Models the generated program knows how to use; the tests go through all of them. */
export const STARTER_MODELS: readonly string[] = Object.keys(RULES);

const indent = (lines: readonly string[]): string[] => lines.map((line) => (line === '' ? '' : `  ${line}`));

/** Writes the program for the parts around a board. */
export function buildStarter(uses: readonly StarterUse[], info: SketchBoardInfo, locale: Locale, title: string): StarterSketch {
  const program = new Program(info, locale);
  const { t } = program;
  const say = t.bind(program);
  for (const role of ['input', 'output', 'display'] as const) {
    for (const use of uses) {
      const rule = RULES[use.modelId];
      const pins = Object.entries(use.pins).map(([name, pin]) => `${name} → ${pin.code}`);
      if (!rule) {
        if (role === 'input') program.notes.push(say(`${use.reference} (${use.name}): ${pins.join(', ')} — bu parça için kod eklenmedi.`, `${use.reference} (${use.name}): ${pins.join(', ')} — no code was written for this part.`));
        continue;
      }
      if (rule.role !== role) continue;
      if (rule.write(use, program)) program.wiring.push(`${use.reference} (${use.name}): ${pins.join(', ')}`);
      else program.notes.push(say(`${use.reference} (${use.name}): bağlantı eksik ya da uygun değil.`, `${use.reference} (${use.name}): the wiring is incomplete or does not fit.`));
    }
  }

  const loop: string[] = [];
  const outputs = program.outputs.flatMap((write) => write());
  const displays = program.displays.flatMap((write) => write());
  if (program.steps > 0) {
    const [step, at] = [say('adim', 'step'), say('sonAdim', 'lastStep')];
    program.globals.push(`int ${step} = 0;`, `unsigned long ${at} = 0;`);
    loop.push(`if (millis() - ${at} >= 500) {`, `  ${at} = millis();`, `  ${step}++;`, '}');
  }
  if (program.reads.length > 0) loop.push(...(loop.length > 0 ? [''] : []), ...program.reads);
  if (outputs.length > 0) loop.push(...(loop.length > 0 ? [''] : []), ...outputs);

  const printing = program.values.length > 0 && info.serialPorts.length > 0;
  const report = [
    ...program.slowReads,
    ...(printing ? program.values.flatMap((value, index) => [`Serial.print("${index > 0 ? '  ' : ''}${value.label}: ");`, `Serial.print(${value.expression});`, ...(value.unit ? [`Serial.print("${value.unit}");`] : [])]) : []),
    ...(printing ? ['Serial.println();'] : []),
    ...displays,
  ];
  if (report.length > 0) {
    const at = say('sonOkuma', 'lastReport');
    program.globals.push(`unsigned long ${at} = 0;`);
    loop.push(...(loop.length > 0 ? [''] : []), `if (millis() - ${at} >= ${program.reportEvery}) {`, `  ${at} = millis();`, ...indent(report), '}');
  }

  // Without parts the light on the board shows that the program runs.
  if (program.parts.size === 0 && info.led) {
    program.setup.push('pinMode(LED_BUILTIN, OUTPUT);');
    loop.push('digitalWrite(LED_BUILTIN, HIGH);', 'delay(500);', 'digitalWrite(LED_BUILTIN, LOW);', 'delay(500);');
  }

  const head = [`// ${title}`, ...program.wiring.map((line) => `//   ${line}`), ...(program.notes.length > 0 ? [`// ${say('Not:', 'Note:')}`, ...program.notes.map((line) => `//   ${line}`)] : [])];
  const setup = [...program.setup, ...(printing ? ['Serial.begin(9600);'] : [])];
  const blocks = [
    head.join('\n'),
    [...program.includes].map((header) => `#include <${header}>`).join('\n'),
    program.globals.join('\n'),
    [...new Set(program.functions)].join('\n\n'),
    ['void setup() {', ...indent(setup), '}'].join('\n'),
    ['void loop() {', ...indent(loop), '}'].join('\n'),
  ];
  return { source: `${blocks.filter((block) => block !== '').join('\n\n')}\n`, parts: [...program.parts] };
}

/** The parts wired to a board, as the rules want them. */
export function usesAround(project: Project, board: BoardPart): StarterUse[] {
  const wiring = wiringOf(project, board.id);
  const found = new Map<string, { modelId: string; pins: Record<string, BoardPin> }>();
  for (const pin of board.info.pins) {
    for (const part of wiring.pins.get(pin.id)?.parts ?? []) {
      if (part.modelPin === null) continue;
      let entry = found.get(part.component.id);
      if (!entry) {
        entry = { modelId: part.modelId, pins: {} };
        found.set(part.component.id, entry);
      }
      entry.pins[part.modelPin] ??= pin;
    }
  }
  return project.components.flatMap((component) => {
    const entry = found.get(component.id);
    // A plain resistor on a pin is a divider or a pull-up, two boards are a link the program cannot guess.
    if (!entry || entry.modelId === 'resistor' || entry.modelId === 'capacitor') return [];
    const definition = definitionOf(component);
    const binding = definition ? readSimulationExtension(definition) : null;
    const parameters: Record<string, unknown> = binding?.kind === 'model' ? { ...binding.fixed } : {};
    if (binding?.kind === 'model') {
      for (const parameter of definition?.parameters ?? []) {
        const name = binding.parameterMap[parameter.id];
        if (name !== undefined) parameters[name] = component.parameters[parameter.id] ?? parameter.default;
      }
    }
    const rails: Record<string, Rail> = {};
    for (const [modelPin, pinId] of Object.entries(modelPinsOf(component))) {
      const rail = wiring.railAt(component.id, pinId);
      if (rail) rails[modelPin] = rail;
    }
    return [{ reference: component.reference, name: definition?.name.tr ?? component.reference, modelId: entry.modelId, parameters, pins: entry.pins, rails }];
  });
}

/** A first program for the circuit a board is wired into. */
export function sketchFromCircuit(project: Project, board: BoardPart, locale: Locale): StarterSketch {
  return buildStarter(usesAround(project, board), board.info, locale, locale === 'en' ? `${project.name}: created from the circuit` : `${project.name}: devreden oluşturuldu`);
}
