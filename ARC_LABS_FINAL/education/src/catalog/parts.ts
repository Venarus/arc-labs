/**
 * The parts the circuits of the library are made of, by the names a recipe uses for them.
 * Every function returns a part of the component library with the parameters that matter.
 */
import type { ParameterValue } from '@notreda/shared';
import type { PartSpec } from '../builder/types';

const part = (type: string, parameters?: Record<string, ParameterValue>): PartSpec => (parameters ? { type, parameters } : { type });

/* ------------------------------------------------------------------ sources */

/** Internal resistance of the 9 V battery of the library, ohms. */
export const R_BATTERY_9V = 1.7;
/** Internal resistance of an AA cell of the library, ohms. */
export const R_BATTERY_AA = 0.15;
/** Output resistance of the function generators, ohms. */
export const R_GENERATOR = 50;

export const battery9 = (voltage = 9): PartSpec => part('battery-9v', { voltage });
export const batteryAA = (voltage = 1.5): PartSpec => part('battery-aa', { voltage });
export const coinCell = (): PartSpec => part('battery-coin-cr2032');
/** Laboratory supply with its output switched on. */
export const supply = (voltage: number, currentLimit = 1): PartSpec => part('power-supply-lab', { voltage, currentLimit, outputEnabled: true });
/** Bench function generator: frequency = dial × range. */
export const generator = (waveform: 'sine' | 'square' | 'triangle', dial: number, range: '1' | '10' | '100' | '1000' | '10000' | '100000', amplitude: number, offset = 0): PartSpec =>
  part('instrument-function-generator', { waveform, dial, range, amplitude, offset, outputEnabled: true });
export const multimeter = (mode: 'dc-voltage' | 'ac-voltage' | 'dc-current' | 'ac-current' | 'resistance' | 'continuity' | 'diode' | 'frequency' = 'dc-voltage'): PartSpec => part('instrument-multimeter', { mode });
export const oscilloscope = (timeDiv = '0.001', voltsDiv1 = '1', voltsDiv2 = '1'): PartSpec => part('instrument-oscilloscope', { timeDiv, voltsDiv1, voltsDiv2 });

/* ------------------------------------------------------------------ passives */

export const r = (resistance: number): PartSpec => part('resistor-axial', { resistance });
/** Metal-oxide film power resistor, 2 W (pins p1 and p2): a load that would burn a 1/4 W resistor. */
export const rPower = (resistance: number): PartSpec => part('ntc.pas.r-mo-2w', { resistance });
/** Panel potentiometer (stands beside the board); `position` 0 = wiper at pin 1, 1 = at pin 3. */
export const pot = (resistance: number, position = 0.5): PartSpec => part('potentiometer-rotary-9mm', { resistance, position });
/** Trimmer that sits on the breadboard. */
export const trimmer = (resistance: number, position = 0.5): PartSpec => part('trimmer-pot-3362p', { resistance, position });
export const c = (capacitance: number): PartSpec => part('capacitor-ceramic-disc', { capacitance });
export const cFilm = (capacitance: number): PartSpec => part('capacitor-film-box', { capacitance });
/** Electrolytic capacitor; the series resistance of the library part is 0.5 Ω unless given. */
export const cPolar = (capacitance: number, esr = 0.5): PartSpec => part('capacitor-electrolytic-radial', { capacitance, esr });
export const l = (inductance: number, dcResistance = 10): PartSpec => part('inductor-axial', { inductance, dcResistance });
export const lRadial = (inductance: number, dcResistance = 2): PartSpec => part('inductor-radial', { inductance, dcResistance });

/* ------------------------------------------------------------------ diodes and LEDs */

/** Colour and typical forward voltage at 20 mA of the LEDs of the library. */
export const LED = {
  red: { color: '#e0261c', forwardVoltage: 2.0, n: 2.0, rs: 8 },
  green: { color: '#2fbf4a', forwardVoltage: 2.2, n: 2.0, rs: 10 },
  blue: { color: '#2463ff', forwardVoltage: 3.2, n: 2.5, rs: 12 },
  yellow: { color: '#f2c31f', forwardVoltage: 2.1, n: 2.0, rs: 8 },
  white: { color: '#f5f5f0', forwardVoltage: 3.2, n: 2.5, rs: 12 },
  orange: { color: '#ff7a1a', forwardVoltage: 2.05, n: 2.0, rs: 8 },
} as const;
export type LedColor = keyof typeof LED;

export const led = (color: LedColor = 'red'): PartSpec => part('led-5mm', { color: LED[color].color, forwardVoltage: LED[color].forwardVoltage });
export const rgbLed = (): PartSpec => part('led-rgb-5mm');
export const diode = (): PartSpec => part('diode-rectifier-1n4007');
export const signalDiode = (): PartSpec => part('diode-signal-1n4148');
export const schottky = (): PartSpec => part('diode-schottky-1n5819');
export const zener = (zenerVoltage = 5.1): PartSpec => part('diode-zener-1n4733a', { zenerVoltage });
export const bridge = (): PartSpec => part('bridge-rectifier-db107');
export const photodiode = (illuminance = 500): PartSpec => part('photodiode-bpw34', { illuminance });

/* ------------------------------------------------------------------ switches */

export const button = (pressed = false): PartSpec => part('button-tactile-6mm', { pressed });
/** Toggle switch with a common pin (p2) and two throws (p1, p3). */
export const toggle = (position: '1' | '3' = '1'): PartSpec => part('switch-toggle-spdt', { position });
export const slide = (position: '1' | '3' = '1'): PartSpec => part('switch-slide-spdt', { position });
export const rocker = (closed = false): PartSpec => part('switch-rocker-spst', { closed });
export const dip4 = (switches: [boolean, boolean, boolean, boolean] = [false, false, false, false]): PartSpec =>
  part('switch-dip-4', { switch1: switches[0], switch2: switches[1], switch3: switches[2], switch4: switches[3] });
export const reed = (magnetPresent = false): PartSpec => part('switch-reed', { magnetPresent });
export const relay = (): PartSpec => part('relay-spdt-5v');

/* ------------------------------------------------------------------ transistors and thyristors */

export const npn = (beta = 150): PartSpec => part('transistor-npn-2n3904', { beta });
export const pnp = (beta = 150): PartSpec => part('transistor-pnp-2n3906', { beta });
export const nmos = (thresholdVoltage = 1.5): PartSpec => part('mosfet-n-irlz44n', { thresholdVoltage });
export const pmos = (thresholdVoltage = -3): PartSpec => part('mosfet-p-irf9540n', { thresholdVoltage });
export const jfet = (idss = 0.003, pinchOffVoltage = -2): PartSpec => part('jfet-n-2n5457', { idss, pinchOffVoltage });
export const scr = (): PartSpec => part('scr-bt151');
export const triac = (): PartSpec => part('triac-bt136');
export const optocoupler = (ctr = 100): PartSpec => part('optocoupler-pc817', { ctr });

/* ------------------------------------------------------------------ integrated circuits */

export const ne555 = (): PartSpec => part('ic-ne555-dip8');
export const lm358 = (): PartSpec => part('ic-lm358-dip8');
export const lm324 = (): PartSpec => part('ic-lm324-dip14');
export const lm393 = (): PartSpec => part('ic-lm393-dip8');
export const lm741 = (): PartSpec => part('ic-lm741-dip8');
export const hc00 = (): PartSpec => part('ic-74hc00-dip14');
export const hc04 = (): PartSpec => part('ic-74hc04-dip14');
export const hc08 = (): PartSpec => part('ic-74hc08-dip14');
export const hc32 = (): PartSpec => part('ic-74hc32-dip14');
export const hc86 = (): PartSpec => part('ic-74hc86-dip14');
export const hc74 = (): PartSpec => part('ic-74hc74-dip14');
export const hc595 = (): PartSpec => part('ic-74hc595-dip16');
export const cd4017 = (): PartSpec => part('ic-cd4017-dip16');
export const uln2003 = (): PartSpec => part('ic-uln2003a-dip16');

/* ------------------------------------------------------------------ sensors, outputs, boards */

export const ldr = (illuminance = 100): PartSpec => part('photoresistor-gl5528', { illuminance });
export const ntc = (temperature = 25): PartSpec => part('thermistor-ntc-10k', { temperature });
export const ptc = (temperature = 25): PartSpec => part('thermistor-ptc', { temperature });
export const tmp36 = (temperature = 25): PartSpec => part('sensor-tmp36', { temperature });
export const lm35 = (temperature = 25): PartSpec => part('sensor-lm35', { temperature });
export const hall = (magneticField = 0): PartSpec => part('sensor-hall-a3144', { magneticField });
export const pir = (motionDetected = false): PartSpec => part('sensor-pir-hc-sr501', { motionDetected });
export const motor = (): PartSpec => part('motor-dc-130');
export const servo = (): PartSpec => part('motor-servo-sg90');
export const buzzer = (): PartSpec => part('buzzer-active');
export const sevenSegment = (): PartSpec => part('display-7segment-056');
export const uno = (): PartSpec => part('board-arduino-uno-r3');
export const nano = (): PartSpec => part('board-arduino-nano');

/** Any other part of the library by its identifier (the parts of the expansion package). */
export const other = part;
