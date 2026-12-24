/**
 * Between the pins of a real board and the circuit on the bench: which pins are worth telling, and what a voltage at
 * a pin says about the part that is wired to it - how far a potentiometer is turned, whether a button is pressed,
 * how bright or warm it is. A part whose voltage does not tell that is left as it stands on the bench.
 */
import type { ParameterValue } from '@notreda/shared';
import { isPython, type SketchBoardInfo } from '@notreda/simulation';
import type { PinReport, TwinPin } from './twin';

type BoardPin = SketchBoardInfo['pins'][number];

export interface TwinPart {
  componentId: string;
  reference: string;
  name: string;
  modelId: string;
  /** Pin of its simulation model that is on the pin of the board. */
  modelPin: string | null;
  /** Its other pins that are on a supply rail of the board, by model pin. */
  rails: Readonly<Record<string, 'ground' | 'supply'>>;
  parameters: Readonly<Record<string, ParameterValue>>;
}

export interface TwinWire {
  pin: BoardPin;
  parts: readonly TwinPart[];
}

/** Parts that do something when their pin changes. */
const DRIVEN = /^(?:led|rgb-led|buzzer|speaker|servo|relay|solid-state-relay|dc-motor|stepper-motor|stepper-bipolar|bjt|mosfet|darlington|igbt|uln|l293|l298|l9110|drv8833|tb6612|irf520|optocoupler|opto-|seven-segment|gate-driver)/;
/** Parts that are talked to in pulses too short to be told one by one. */
const SPOKEN = /^(?:ultrasonic|echo-|dht|ds1|ds3|lcd|oled|tft|tm1637|max|hx711|ws28|ir-re|rf-|rfm|hc-0|ftdi|ch340|ft232|sim800|neo-|xbee|dfplayer|rc522|microsd|mcp|ads|adc0832|74|cd4|eeprom|flash|sram|pc[af]|keypad|rotary|encoder|a4988|drv8825)/;
const SERVO = /^servo/;

/** Pins a program hands to a function, by the names of its constants too; null when a name says nothing. */
function pinsIn(source: string, call: RegExp): { numbers: Set<string>; vague: boolean } {
  const names = new Map<string, string>();
  for (const match of source.matchAll(/^\s*#define\s+(\w+)\s+(\w+)/gm)) names.set(match[1] as string, match[2] as string);
  for (const match of source.matchAll(/\b(\w+)\s*=\s*(\w+)\s*(?:[;,)#]|$)/gm)) if (!names.has(match[1] as string)) names.set(match[1] as string, match[2] as string);
  const numbers = new Set<string>();
  let vague = false;
  for (const match of source.matchAll(call)) {
    let word = match[1] as string;
    for (let depth = 0; depth < 5 && names.has(word); depth += 1) word = names.get(word) as string;
    if (/^(?:A?\d+|GP\d+)$/.test(word)) numbers.add(word.replace(/^GP/, ''));
    else vague = true;
  }
  return { numbers, vague };
}

/** The pins the real board shall tell about: those that something is wired to, without the ones USB needs. */
export function twinPins(wires: readonly TwinWire[], info: SketchBoardInfo, source: string): TwinPin[] {
  const [line] = info.serialPorts;
  // The first serial port is the USB line itself on these boards.
  const usb = new Set([line?.rx, line?.tx].filter((code): code is string => typeof code === 'string'));
  const read = pinsIn(source, isPython(source) ? /\bADC\(\s*(?:(?:machine\.)?Pin\(\s*)?(\w+)/g : /\banalogRead\s*\(\s*(\w+)/g);
  return wires.flatMap(({ pin, parts }) => {
    if (parts.every((part) => SPOKEN.test(part.modelId)) || usb.has(pin.code) || usb.has(pin.id)) return [];
    const drives = parts.some((part) => DRIVEN.test(part.modelId));
    const named = read.numbers.has(pin.code) || read.numbers.has(String(pin.number));
    return [{ code: pin.code, number: pin.number, analog: pin.analog && !drives && (named || (read.vague && /^A\d/.test(pin.code))), servo: parts.some((part) => SERVO.test(part.modelId) && part.modelPin === 'signal'), drives }];
  });
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const number = (value: ParameterValue | undefined, usual: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : usual);

/** Resistance of a part from a pin to a rail, when a fixed resistor to the other rail makes the divider whole. */
function dividerOhms(parts: readonly TwinPart[], part: TwinPart, share: number): number | null {
  const far = part.modelPin === 'a' ? part.rails.b : part.rails.a;
  if (!far) return null;
  const fixed = parts.find((other) => other.modelId === 'resistor' && (other.modelPin === 'a' ? other.rails.b : other.rails.a) === (far === 'ground' ? 'supply' : 'ground'));
  const ohms = number(fixed?.parameters.resistance, Number.NaN);
  const part1 = clamp(share, 0.002, 0.998);
  if (!Number.isFinite(ohms)) return null;
  return far === 'ground' ? (ohms * part1) / (1 - part1) : (ohms * (1 - part1)) / part1;
}

export interface TwinInput {
  componentId: string;
  parameters: Record<string, ParameterValue>;
}

/** What a reading at a pin says about the parts there. `share` is the part of the supply voltage, 0 … 1. */
export function inputsAt(parts: readonly TwinPart[], report: PinReport, share: number, supply: number): TwinInput[] {
  const inputs: TwinInput[] = [];
  const set = (part: TwinPart, name: string, value: ParameterValue): void => {
    if (part.parameters[name] !== undefined) inputs.push({ componentId: part.componentId, parameters: { [name]: value } });
  };
  for (const part of parts) {
    if (report.kind === 'analog') {
      const volts = share * supply;
      if (part.modelId === 'potentiometer' && part.modelPin === 'wiper' && part.rails.a && part.rails.b && part.rails.a !== part.rails.b) set(part, 'position', clamp(part.rails.a === 'ground' ? share : 1 - share, 0, 1));
      else if (part.modelId === 'photoresistor') {
        const ohms = dividerOhms(parts, part, share);
        if (ohms !== null) set(part, 'illuminance', clamp(10 * (number(part.parameters.resistanceAt10Lux, 10_000) / ohms) ** (1 / number(part.parameters.gamma, 0.7)), 0.01, 100_000));
      } else if (part.modelId === 'thermistor') {
        const ohms = dividerOhms(parts, part, share);
        if (ohms !== null) set(part, 'temperature', clamp(1 / (1 / 298.15 + Math.log(ohms / number(part.parameters.resistanceAt25C, 10_000)) / number(part.parameters.beta, 3950)) - 273.15, -40, 150));
      } else if (part.modelId === 'lm35' && part.modelPin === 'out') set(part, 'temperature', clamp(volts * 100, 2, 150));
      else if (part.modelId === 'tmp36' && part.modelPin === 'out') set(part, 'temperature', clamp((volts - 0.5) * 100, -40, 125));
      continue;
    }
    if (report.kind !== 'input') continue;
    const high = report.value !== 0;
    if (/^push-button|^switch-spst$/.test(part.modelId)) {
      // Closed, the pin has the level of the rail behind the contact.
      const behind = Object.entries(part.rails).find(([pin]) => pin.slice(0, 1) !== part.modelPin?.slice(0, 1))?.[1];
      if (behind) for (const name of ['pressed', 'closed', 'magnetPresent']) set(part, name, behind === 'ground' ? !high : high);
    } else if (part.modelId === 'pir-sensor' && part.modelPin === 'out') set(part, 'motionDetected', high);
    else if (part.modelId === 'touch-switch' && part.modelPin === 'out') set(part, 'touched', high);
  }
  return inputs;
}

/** The voltage a board measures against and gives at its pins. */
export const supplyOf = (info: SketchBoardInfo): number => (info.processor === 'AVR' ? 5 : 3.3);
