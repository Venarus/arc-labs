/** Blocks for the circuit at hand: which pin a gap suggests, and a first program for the parts that are wired. */
import type { SketchBoardInfo } from '@notreda/simulation';
import type { CircuitPlan } from '../build/assemble';
import { makeBlock, startOf, type Block, type BlockProgram } from './program';
import { specOf, type BlockType, type PartOptions, type Slot } from './spec';

/** A part at the pins of a board, as `usesAround` finds it. */
export interface WiredUse {
  reference: string;
  name: string;
  modelId: string;
  parameters: Readonly<Record<string, unknown>>;
  /** Pin of the model → pin of the board. */
  pins: Readonly<Record<string, SketchBoardInfo['pins'][number]>>;
}

export interface PinChoice {
  code: string;
  /** What is wired to it. */
  label: string;
}

type PinSlot = Extract<Slot, { kind: 'pin' }>;

const suits = (pin: SketchBoardInfo['pins'][number], slot: PinSlot): boolean => (slot.pins === 'analog' ? pin.analog : slot.pins === 'pwm' ? pin.pwm : slot.pins === 'output' ? !pin.inputOnly : true);

/** The pins of a gap: the ones with a part come first. */
export function pinChoices(slot: PinSlot, info: SketchBoardInfo, uses: readonly WiredUse[]): PinChoice[] {
  const wired = new Map<string, string[]>();
  for (const use of uses) for (const pin of Object.values(use.pins)) wired.set(pin.code, [...new Set([...(wired.get(pin.code) ?? []), use.reference])]);
  return info.pins
    .filter((pin) => suits(pin, slot))
    .map((pin) => ({ code: pin.code, label: [wired.get(pin.code)?.join(', '), info.led?.number === pin.number ? 'LED_BUILTIN' : ''].filter(Boolean).join(' · ') }))
    .sort((a, b) => Number(b.label !== '') - Number(a.label !== ''));
}

/** The pin a gap begins with: that of a part it is meant for, else the first free one of the board. */
export function suggestPin(slot: PinSlot, info: SketchBoardInfo, uses: readonly WiredUse[], avoid: ReadonlySet<string> = new Set()): string {
  for (const model of slot.wants ?? []) {
    for (const use of uses) {
      if (use.modelId !== model) continue;
      const pins = slot.modelPin ? [use.pins[slot.modelPin]] : Object.values(use.pins);
      const pin = pins.find((entry) => entry && suits(entry, slot));
      if (pin) return pin.code;
    }
  }
  const taken = new Set(uses.flatMap((use) => Object.values(use.pins).map((pin) => pin.code)));
  const free = slot.pins === 'analog' ? info.free.analog : slot.pins === 'pwm' ? info.free.pwm : info.free.digital;
  return free.find((code) => !taken.has(code) && !avoid.has(code)) ?? info.pins.find((pin) => suits(pin, slot) && !avoid.has(pin.code))?.code ?? '';
}

/** A block as it comes out of the palette, its pins chosen for this circuit. */
export function freshBlock(type: BlockType, info: SketchBoardInfo, uses: readonly WiredUse[], slots: Readonly<Record<string, string | Block>> = {}, body: readonly Block[] = [], other: readonly Block[] = []): Block {
  const filled: Record<string, string | Block> = {};
  const chosen = new Set<string>();
  for (const [name, slot] of Object.entries(specOf(type).slots as Record<string, Slot>)) {
    filled[name] = slots[name] ?? (slot.kind === 'pin' ? suggestPin(slot, info, uses, chosen) : startOf(slot));
    // Two gaps of a block, like TRIG and ECHO, are two pins.
    if (slot.kind === 'pin' && typeof filled[name] === 'string') chosen.add(filled[name]);
  }
  const sensor = uses.find((use) => use.modelId === 'dht11' || use.modelId === 'dht22');
  if (type === 'climate' && sensor && !slots.sensor) filled.sensor = sensor.modelId.toUpperCase();
  return makeBlock(type, filled, body, other);
}

export function partOptions(uses: readonly WiredUse[]): PartOptions {
  const display = uses.find((use) => use.modelId === 'lcd-i2c-backpack');
  const strip = uses.find((use) => use.modelId === 'ws2812b');
  const address = Number(display?.parameters.i2cAddress);
  const count = Math.round(Number(strip?.parameters.leds));
  return { ...(address > 0 ? { lcdAddress: address } : {}), ...(count > 0 ? { pixelCount: count } : {}) };
}

const LAMPS = ['led', 'relay-module', 'relay', 'buzzer', 'bjt-npn', 'mosfet-n'];

/** A small program that does something with the parts that are there; without any it blinks a pin. */
export function firstProgram(info: SketchBoardInfo, uses: readonly WiredUse[], language: 'tr' | 'en'): BlockProgram {
  const say = (turkish: string, english: string): string => (language === 'en' ? english : turkish);
  const block = (type: BlockType, slots?: Record<string, string | Block>, body?: readonly Block[], other?: readonly Block[]): Block => freshBlock(type, info, uses, slots, body, other);
  const has = (...models: string[]): WiredUse | undefined => uses.find((use) => models.includes(use.modelId));
  const lamp = has(...LAMPS);
  const analogPart = has('potentiometer', 'photoresistor', 'thermistor', 'soil-moisture-sensor');

  if (has('ultrasonic-hc-sr04')) {
    const name = say('mesafe', 'distance');
    const near = block('compare', { a: block('get', { name }), is: '<', b: '20' });
    return { setup: [], loop: [block('set', { name, value: block('distance') }), block('label', { name, value: block('get', { name }) }), ...(lamp ? [block('ifelse', { test: near }, [block('write', { level: 'HIGH' })], [block('write', { level: 'LOW' })])] : []), block('wait', { ms: '100' })] };
  }
  if (has('dht22', 'dht11')) return { setup: [], loop: [block('label', { name: say('Sicaklik', 'Temperature'), value: block('climate') }), block('wait', { ms: '2000' })] };
  if (has('push-button', 'push-button-4pin') && lamp) return { setup: [], loop: [block('ifelse', { test: block('pressed') }, [block('write', { level: 'HIGH' })], [block('write', { level: 'LOW' })])] };
  if (has('servo-motor')) return { setup: [], loop: analogPart ? [block('servo', { angle: block('map', { value: block('analog'), b: String(info.analogMaximum), d: '180' }) }), block('wait', { ms: '20' })] : [block('servo', { angle: '0' }), block('wait', { ms: '1000' }), block('servo', { angle: '180' }), block('wait', { ms: '1000' })] };
  if (analogPart) return { setup: [], loop: [block('label', { name: say('deger', 'value'), value: block('analog') }), block('wait', { ms: '200' })] };
  return { setup: [], loop: [block('write', { level: 'HIGH' }), block('wait'), block('write', { level: 'LOW' }), block('wait')] };
}

/** A circuit to begin with: a lamp, a button and a knob at an Uno. */
export const blocksPlan = (language: 'tr' | 'en'): CircuitPlan => ({
  name: language === 'en' ? 'My First Blocks' : 'İlk Bloklarım',
  description: language === 'en' ? 'An LED, a button and a potentiometer at an Arduino Uno, to be programmed with blocks.' : 'Arduino Uno’ya bağlı bir LED, bir buton ve bir potansiyometre; bloklarla programlanır.',
  parts: [
    { reference: 'A1', definitionId: 'board-arduino-uno-r3' },
    { reference: 'R1', definitionId: 'resistor-axial', parameters: { resistance: 220 } },
    { reference: 'D1', definitionId: 'led-5mm' },
    { reference: 'S1', definitionId: 'button-tactile-6mm' },
    { reference: 'RV1', definitionId: 'potentiometer-rotary-9mm' },
  ],
  nets: { LED: ['A1.d9', 'R1.1'], ANOT: ['R1.2', 'D1.anode'], BUTON: ['A1.d2', 'S1.p1'], POT: ['A1.a0', 'RV1.p2'], '5V': ['A1.5v', 'RV1.p3'], GND: ['A1.gnd', 'D1.cathode', 'S1.p3', 'RV1.p1'] },
  rails: { plus: '5V', minus: 'GND' },
  analysis: 'interactive',
});
