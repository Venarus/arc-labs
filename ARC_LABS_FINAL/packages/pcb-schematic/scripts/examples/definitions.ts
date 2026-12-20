/**
 * Reproducible example projects of @notreda/pcb-schematic.
 *
 * Every example is built with the same operations the interactive editors
 * use (through ProjectBuilder), so the generated project.json files contain
 * nothing that a user could not draw. `scripts/build-examples.ts` runs these
 * definitions, checks the results (intended netlist, ERC, routing, DRC,
 * export verification) and writes the files into /examples.
 *
 * Schematic conventions used below: 2.5 mm grid; vertical two-pin parts are
 * placed with rotation 270 so that pin 1 / the anode is at the top.
 */
import type { AutorouteResult } from '../../src/autorouting/autorouter';
import { ProjectBuilder } from '../../src/integration/projectBuilder';
import type { Vec2 } from '../../src/shared/types';

export interface ExampleDefinition {
  id: string;
  title: { tr: string; en: string };
  description: string;
  /** Limitations that apply to this example in particular. */
  limitations: string[];
  /**
   * The intended electrical connectivity, written down independently of the
   * drawing: every net as a list of "REFERENCE.pinId". Named nets use their
   * name as key, unnamed nets a key that starts with "#".
   */
  expectedNets: Record<string, string[]>;
  build(): Promise<ExampleBuild>;
}

export interface ExampleBuild {
  builder: ProjectBuilder;
  routing: AutorouteResult[];
  /** Number of tracks / vias that were placed manually by the definition. */
  manual: { tracks: number; vias: number };
}

function start(id: string, name: string): ProjectBuilder {
  return new ProjectBuilder(name, { idNamespace: id });
}

function done(builder: ProjectBuilder, routing: AutorouteResult[], manual = { tracks: 0, vias: 0 }): ExampleBuild {
  return { builder, routing, manual };
}

/** Rectangle with a margin inside the board, used for plane zones. */
function inset(width: number, height: number, margin: number): Vec2[] {
  return [
    { x: margin, y: margin },
    { x: width - margin, y: margin },
    { x: width - margin, y: height - margin },
    { x: margin, y: height - margin },
  ];
}

// ---------------------------------------------------------------------------
// 1. LED + resistor
// ---------------------------------------------------------------------------
async function ledResistor(): Promise<ExampleBuild> {
  const b = start('led', 'LED ve Direnç Devresi');
  b.place('screw_terminal_2', 'J1', 40, 60, { value: '5V GİRİŞ' });
  b.place('resistor', 'R1', 85, 60, { value: '330' });
  b.place('led', 'D1', 115, 60, { value: 'Kırmızı' });
  b.wire('J1.1', 'R1.1');
  b.wire('R1.2', 'D1.A');
  b.supply('+5V', { x: 62.5, y: 60 }, 0, -7.5);
  b.ground('D1.K', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.note('I = (5 V - 2 V) / 330 Ω ≈ 9 mA', 75, 40);

  b.board(36, 22);
  b.footprint('J1', 7.62, 11.43, 270);
  b.footprint('R1', 20.32, 6.35);
  b.footprint('D1', 29.21, 15.24);
  b.hole(32.5, 3.5, 2.2);
  b.silk('LED', 14, 19.5, 1.2);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 2. Voltage divider
// ---------------------------------------------------------------------------
async function voltageDivider(): Promise<ExampleBuild> {
  const b = start('div', 'Gerilim Bölücü');
  b.place('conn_01x02', 'J1', 40, 70, { value: 'GİRİŞ' });
  b.place('resistor', 'R1', 90, 60, { value: '10k', rotation: 270 });
  b.place('resistor', 'R2', 90, 90, { value: '10k', rotation: 270 });
  b.place('conn_01x02', 'J2', 150, 75, { value: 'ÇIKIŞ', mirror: true });
  b.wire('J1.1', 'R1.1', { bends: [{ x: 65, y: 70 }, { x: 65, y: 45 }, { x: 90, y: 45 }] });
  b.wire('R1.2', 'R2.1');
  b.wire({ x: 90, y: 75 }, 'J2.1');
  b.ground('R2.2', 0, 5);
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J2.2', -7.5, 7.5, 'GND', 'horizontal');
  b.label('VIN', { x: 75, y: 45 }, 0, -5);
  b.label('VOUT', { x: 115, y: 75 }, 0, -5);
  b.note('VOUT = VIN × R2 / (R1 + R2)', 105, 45);

  b.board(34, 20);
  b.footprint('J1', 5.08, 10.16, 270);
  b.footprint('R1', 17.78, 5.08);
  b.footprint('R2', 17.78, 15.24);
  b.footprint('J2', 29.21, 10.16, 90);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 3. RC low-pass filter
// ---------------------------------------------------------------------------
async function rcLowPass(): Promise<ExampleBuild> {
  const b = start('rc', 'RC Alçak Geçiren Filtre');
  b.place('conn_01x02', 'J1', 40, 60, { value: 'GİRİŞ' });
  b.place('resistor', 'R1', 85, 60, { value: '1.6k' });
  b.place('capacitor', 'C1', 115, 72.5, { value: '100n', rotation: 270 });
  b.place('conn_01x02', 'J2', 165, 60, { value: 'ÇIKIŞ', mirror: true });
  b.wire('J1.1', 'R1.1');
  b.wire('R1.2', 'J2.1');
  b.wire('C1.1', { x: 115, y: 60 });
  b.ground('C1.2', 0, 5);
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J2.2', -7.5, 7.5, 'GND', 'horizontal');
  b.label('IN', { x: 65, y: 60 }, 0, -5);
  b.label('OUT', { x: 135, y: 60 }, 0, -5);
  b.note('fc = 1 / (2π R C) ≈ 995 Hz', 75, 40);

  b.board(34, 18);
  b.footprint('J1', 5.08, 8.89, 270);
  b.footprint('R1', 16.51, 5.08);
  b.footprint('C1', 20.32, 12.7);
  b.footprint('J2', 29.21, 8.89, 90);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 4. Push-button LED
// ---------------------------------------------------------------------------
async function pushButtonLed(): Promise<ExampleBuild> {
  const b = start('btn', 'Butonlu LED Devresi');
  b.place('screw_terminal_2', 'J1', 40, 60, { value: '5V GİRİŞ' });
  b.place('push_button', 'SW1', 85, 60, { value: 'BUTON' });
  b.place('resistor', 'R1', 115, 60, { value: '330' });
  b.place('led', 'D1', 145, 60, { value: 'Yeşil' });
  b.wire('J1.1', 'SW1.1');
  b.wire('SW1.2', 'R1.1');
  b.wire('R1.2', 'D1.A');
  b.supply('+5V', { x: 62.5, y: 60 }, 0, -7.5);
  b.ground('D1.K', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');

  b.board(44, 22);
  b.footprint('J1', 7.62, 11.43, 270);
  b.footprint('SW1', 20.32, 11.43);
  b.footprint('R1', 31.75, 5.08);
  b.footprint('D1', 36.83, 15.24);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 5. Transistor switch
// ---------------------------------------------------------------------------
async function transistorSwitch(): Promise<ExampleBuild> {
  const b = start('npn', 'Transistörlü Anahtarlama Devresi');
  b.place('screw_terminal_2', 'J1', 40, 45, { value: '5V GİRİŞ' });
  b.place('conn_01x02', 'J2', 40, 90, { value: 'KONTROL' });
  b.place('resistor', 'R1', 85, 90, { value: '4.7k' });
  b.place('bc547', 'Q1', 120, 90);
  b.place('led', 'D1', 122.5, 67.5, { value: 'Kırmızı', rotation: 270 });
  b.place('resistor', 'R2', 122.5, 45, { value: '330', rotation: 270 });
  b.wire('R2.2', 'D1.A');
  b.wire('D1.K', 'Q1.C');
  b.wire('J2.1', 'R1.1');
  b.wire('R1.2', 'Q1.B');
  b.supply('+5V', 'R2.1', 0, -5);
  b.supply('+5V', 'J1.1', 10, -7.5, 'horizontal');
  b.ground('Q1.E', 0, 5);
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J2.2', 7.5, 7.5, 'GND', 'horizontal');
  b.label('KONTROL', { x: 62.5, y: 90 }, 0, -5);
  b.note('Q1 doyumda: IB ≈ (5 V - 0.7 V) / 4.7 kΩ ≈ 0.9 mA', 135, 92.5);

  b.board(40, 26);
  b.footprint('J1', 7.62, 8.89, 270);
  b.footprint('J2', 5.08, 20.32, 270);
  b.footprint('R1', 17.78, 20.32);
  b.footprint('Q1', 30.48, 20.32);
  b.footprint('R2', 21.59, 5.08);
  b.footprint('D1', 33.02, 10.16);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 6. NE555 astable oscillator (also used on the four-layer board)
// ---------------------------------------------------------------------------
function ne555Schematic(b: ProjectBuilder): void {
  b.place('screw_terminal_2', 'J1', 30, 60, { value: '5V GİRİŞ' });
  b.place('ne555', 'U1', 120, 80);
  b.place('resistor', 'R1', 80, 50, { value: '1k', rotation: 270 });
  b.place('resistor', 'R2', 80, 72.5, { value: '47k', rotation: 270 });
  b.place('capacitor_polarized', 'C1', 80, 95, { value: '10u', rotation: 270 });
  b.place('capacitor', 'C2', 100, 97.5, { value: '10n', rotation: 270 });
  b.place('resistor', 'R3', 155, 77.5, { value: '330' });
  b.place('led', 'D1', 175, 90, { value: 'Kırmızı', rotation: 270 });
  // Supply
  b.supply('+5V', 'R1.1', 0, -5);
  b.supply('+5V', 'U1.VCC', 0, -5);
  b.supply('+5V', 'U1.RESET', -12.5, -17.5, 'horizontal');
  b.supply('+5V', 'J1.1', 10, -7.5, 'horizontal');
  // Timing network
  b.wire('R1.2', 'R2.1');
  b.wire('U1.DIS', { x: 80, y: 60 }, { bends: [{ x: 137.5, y: 80 }, { x: 137.5, y: 115 }, { x: 70, y: 115 }, { x: 70, y: 60 }] });
  b.wire('R2.2', 'C1.1');
  b.wire('U1.THR', 'R2.2');
  b.wire('U1.TRIG', { x: 102.5, y: 80 }, { bends: [{ x: 102.5, y: 77.5 }] });
  b.wire('U1.CTRL', 'C2.1', { bends: [{ x: 100, y: 85 }] });
  // Output
  b.wire('U1.OUT', 'R3.1');
  b.wire('R3.2', 'D1.A', { bends: [{ x: 175, y: 77.5 }] });
  // Ground
  b.ground('C1.2', 0, 5);
  b.ground('C2.2', 0, 5);
  b.ground('U1.GND', 0, 5);
  b.ground('D1.K', 0, 5);
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.label('OSC', { x: 90, y: 80 }, 0, -5);
  b.label('OUT', { x: 140, y: 77.5 }, 0, -5);
  b.note('f ≈ 1.44 / ((R1 + 2·R2) · C1) ≈ 1.5 Hz', 135, 50);
}

function ne555Placement(b: ProjectBuilder): void {
  b.footprint('J1', 7.62, 10.16, 270);
  b.footprint('U1', 25.4, 16.51);
  b.footprint('R1', 25.4, 5.08);
  b.footprint('R2', 13.97, 26.67);
  b.footprint('C1', 13.97, 19.05);
  b.footprint('C2', 27.94, 26.67);
  b.footprint('R3', 39.37, 8.89);
  b.footprint('D1', 41.91, 21.59);
}

const NE555_NETS: Record<string, string[]> = {
  '+5V': ['J1.1', 'R1.1', 'U1.VCC', 'U1.RESET'],
  GND: ['J1.2', 'C1.2', 'C2.2', 'U1.GND', 'D1.K'],
  OSC: ['R2.2', 'C1.1', 'U1.THR', 'U1.TRIG'],
  OUT: ['U1.OUT', 'R3.1'],
  '#discharge': ['R1.2', 'R2.1', 'U1.DIS'],
  '#control': ['U1.CTRL', 'C2.1'],
  '#led': ['R3.2', 'D1.A'],
};

async function ne555Oscillator(): Promise<ExampleBuild> {
  const b = start('ne555', 'NE555 Osilatör');
  ne555Schematic(b);
  b.board(50, 32);
  ne555Placement(b);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 7. Operational amplifier (non-inverting, gain 11)
// ---------------------------------------------------------------------------
async function opAmp(): Promise<ExampleBuild> {
  const b = start('opamp', 'İşlemsel Yükselteç (Evirmeyen)');
  b.place('lm358', 'U1', 110, 65);
  b.unit('U1', 1, 110, 135);
  b.unit('U1', 2, 165, 110);
  b.place('conn_01x02', 'J1', 40, 62.5, { value: 'GİRİŞ' });
  b.place('conn_01x02', 'J2', 160, 65, { value: 'ÇIKIŞ', mirror: true });
  b.place('screw_terminal_2', 'J3', 40, 110, { value: '9V GİRİŞ' });
  b.place('resistor', 'R1', 112.5, 85, { value: '10k' });
  b.place('resistor', 'R2', 92.5, 97.5, { value: '1k', rotation: 270 });
  b.place('capacitor', 'C1', 185, 110, { value: '100n', rotation: 270 });
  // Signal path and feedback
  b.wire('J1.1', 'U1.INA_P');
  b.wire('U1.OUTA', 'J2.1');
  b.wire('R1.2', { x: 130, y: 65 }, { bends: [{ x: 130, y: 85 }] });
  b.wire('R1.1', 'U1.INA_N', { bends: [{ x: 92.5, y: 85 }, { x: 92.5, y: 67.5 }] });
  b.wire('R2.1', { x: 92.5, y: 85 });
  b.ground('R2.2', 0, 5);
  // Unused half of the LM358: follower with its input on ground.
  b.wire('U1.OUTB', 'U1.INB_N', { bends: [{ x: 127.5, y: 135 }, { x: 127.5, y: 145 }, { x: 95, y: 145 }, { x: 95, y: 137.5 }] });
  b.ground('U1.INB_P', -10, 5, 'GND', 'horizontal');
  // Supply and decoupling
  b.supply('+9V', 'U1.VCC', 0, -5);
  b.ground('U1.VEE', 0, 5);
  b.wire('C1.1', { x: 165, y: 97.5 }, { bends: [{ x: 185, y: 97.5 }] });
  b.wire('C1.2', { x: 165, y: 122.5 }, { bends: [{ x: 185, y: 122.5 }] });
  b.supply('+9V', 'J3.1', 10, -7.5, 'horizontal');
  b.ground('J3.2', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('J2.2', -7.5, 7.5, 'GND', 'horizontal');
  b.label('IN', { x: 75, y: 62.5 }, 0, -5);
  b.label('OUT', { x: 140, y: 65 }, 0, -5);
  b.note('Kazanç = 1 + R1 / R2 = 11', 95, 45);

  b.board(46, 30);
  b.footprint('J1', 5.08, 8.89, 270);
  b.footprint('J3', 7.62, 21.59, 270);
  b.footprint('U1', 24.13, 13.97);
  b.footprint('R1', 24.13, 24.13);
  b.footprint('R2', 24.13, 5.08);
  b.footprint('C1', 35.56, 21.59);
  b.footprint('J2', 40.64, 8.89, 90);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 8. Digital logic: SR latch from two NAND gates
// ---------------------------------------------------------------------------
async function logicLatch(): Promise<ExampleBuild> {
  const b = start('logic', 'Lojik Devre (NAND SR Mandalı)');
  b.place('74hc00', 'U1', 130, 70);
  b.unit('U1', 1, 130, 110);
  b.unit('U1', 2, 130, 150);
  b.unit('U1', 3, 180, 150);
  b.unit('U1', 4, 225, 145);
  b.place('screw_terminal_2', 'J1', 30, 60, { value: '5V GİRİŞ' });
  b.place('resistor', 'R1', 80, 50, { value: '10k', rotation: 270 });
  b.place('push_button', 'SW1', 80, 85, { value: 'SET', rotation: 270 });
  b.place('resistor', 'R2', 95, 97.5, { value: '10k', rotation: 270 });
  b.place('push_button', 'SW2', 95, 127.5, { value: 'RESET', rotation: 270 });
  b.place('resistor', 'R3', 170, 70, { value: '330' });
  b.place('led', 'D1', 190, 82.5, { value: 'Kırmızı', rotation: 270 });
  b.place('capacitor', 'C1', 245, 145, { value: '100n', rotation: 270 });
  // Active-low inputs with pull-ups
  b.wire('R1.2', 'SW1.1');
  b.wire({ x: 80, y: 67.5 }, 'U1.1A');
  b.wire('R2.2', 'SW2.1');
  b.wire({ x: 95, y: 112.5 }, 'U1.2B');
  // Output and cross coupling (the two feedback wires cross without touching)
  b.wire('U1.1Y', 'R3.1');
  b.wire({ x: 145, y: 70 }, 'U1.2A', { bends: [{ x: 145, y: 90 }, { x: 112.5, y: 90 }, { x: 112.5, y: 107.5 }] });
  b.wire('U1.2Y', 'U1.1B', { bends: [{ x: 150, y: 110 }, { x: 150, y: 95 }, { x: 107.5, y: 95 }, { x: 107.5, y: 72.5 }] });
  b.wire('R3.2', 'D1.A', { bends: [{ x: 190, y: 70 }] });
  // Unused gates: inputs on ground, outputs explicitly not connected
  b.wire('U1.3A', 'U1.3B', { bends: [{ x: 115, y: 147.5 }, { x: 115, y: 152.5 }] });
  b.ground({ x: 115, y: 150 }, -7.5, 7.5, 'GND', 'horizontal');
  b.wire('U1.4A', 'U1.4B', { bends: [{ x: 165, y: 147.5 }, { x: 165, y: 152.5 }] });
  b.ground({ x: 165, y: 150 }, -7.5, 7.5, 'GND', 'horizontal');
  b.noConnect('U1.3Y');
  b.noConnect('U1.4Y');
  // Supply, ground and decoupling
  b.supply('+5V', 'U1.VCC', 0, -5);
  b.ground('U1.GND', 0, 5);
  b.wire('C1.1', { x: 225, y: 132.5 }, { bends: [{ x: 245, y: 132.5 }] });
  b.wire('C1.2', { x: 225, y: 157.5 }, { bends: [{ x: 245, y: 157.5 }] });
  b.supply('+5V', 'R1.1', 0, -5);
  b.supply('+5V', 'R2.1', 0, -5);
  b.ground('SW1.2', 0, 5);
  b.ground('SW2.2', 0, 5);
  b.ground('D1.K', 0, 5);
  b.supply('+5V', 'J1.1', 10, -7.5, 'horizontal');
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.label('Q', { x: 152.5, y: 70 }, 0, -5);
  b.label('SET_N', { x: 100, y: 67.5 }, 0, -5);
  b.label('RESET_N', { x: 102.5, y: 112.5 }, 0, 5);

  b.board(52, 36);
  b.footprint('J1', 7.62, 8.89, 270);
  b.footprint('U1', 26.67, 17.78);
  b.footprint('R1', 15.24, 22.86, 90);
  b.footprint('R2', 38.1, 22.86, 90);
  b.footprint('SW1', 8.89, 29.21);
  b.footprint('SW2', 44.45, 30.48);
  b.footprint('R3', 38.1, 5.08);
  b.footprint('D1', 46.99, 13.97);
  b.footprint('C1', 26.67, 32.5);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 9. Arduino Nano compatible connection board
// ---------------------------------------------------------------------------
const NANO_UNUSED = ['3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A6', 'A7', 'RST', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D0', 'D1'];

async function arduinoBoard(): Promise<ExampleBuild> {
  const b = start('nano', 'Arduino Nano Bağlantı Kartı');
  b.place('arduino_nano', 'A1', 120, 90);
  b.place('conn_01x04', 'J2', 50, 90, { value: 'I2C' });
  b.place('screw_terminal_2', 'J1', 50, 117.5, { value: '7-12V GİRİŞ' });
  b.place('resistor', 'R1', 80, 72.5, { value: '330' });
  b.place('led', 'D1', 55, 72.5, { value: 'Durum', mirror: true });
  b.place('push_button', 'SW1', 165, 97.5, { value: 'BUTON' });
  // I2C header: 1 +5V, 2 SDA, 3 SCL, 4 GND
  b.supply('+5V', 'J2.1', 7.5, -5, 'horizontal');
  b.wire('J2.2', 'A1.A4');
  b.wire('J2.3', 'A1.A5');
  b.ground('J2.4', 7.5, 7.5, 'GND', 'horizontal');
  // Supply pins of the board
  b.supply('+5V', 'A1.5V', -10, 0);
  b.ground('A1.GND', -15, 5, 'GND', 'horizontal');
  b.wire('A1.VIN', 'J1.1', { bends: [{ x: 95, y: 107.5 }, { x: 95, y: 117.5 }] });
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  // Status LED on D13
  b.wire('A1.D13', 'R1.2');
  b.wire('R1.1', 'D1.A');
  b.ground('D1.K', -7.5, 7.5, 'GND', 'horizontal');
  // Push button on D2 (uses the internal pull-up of the microcontroller)
  b.wire('A1.D2', 'SW1.1');
  b.ground('SW1.2', 7.5, 7.5, 'GND', 'horizontal');
  for (const pin of NANO_UNUSED) {
    b.noConnect(`A1.${pin}`);
  }
  b.label('SDA', { x: 80, y: 90 }, 0, -5);
  b.label('SCL', { x: 75, y: 92.5 }, 0, 5);
  b.label('VIN', { x: 80, y: 117.5 }, 0, 5);
  b.note('Arduino Nano soket kartı: I2C bağlantısı, durum LED\'i ve buton', 90, 55);

  b.board(48, 58);
  b.footprint('A1', 30.48, 26.0);
  b.footprint('J1', 8.89, 46.99, 270);
  b.footprint('J2', 8.89, 10.16, 270);
  b.footprint('R1', 8.89, 24.13, 90);
  b.footprint('D1', 8.89, 36.83);
  b.footprint('SW1', 30.48, 52.5);
  b.hole(44, 4, 3.2);
  b.hole(44, 54, 3.2);
  const routed = await b.autoroute();
  return done(b, [routed]);
}

// ---------------------------------------------------------------------------
// 10. Two-layer board: 5 V regulator with a ground plane, manual tracks and a via
// ---------------------------------------------------------------------------
async function twoLayerRegulator(): Promise<ExampleBuild> {
  const b = start('reg', 'İki Katmanlı PCB: 5V Regülatör');
  b.place('screw_terminal_2', 'J1', 30, 60, { value: '9-12V GİRİŞ' });
  b.place('diode', 'D1', 65, 60, { value: '1N4007' });
  b.place('capacitor_polarized', 'C1', 87.5, 72.5, { value: '100u', rotation: 270 });
  b.place('lm7805', 'U1', 115, 60);
  b.place('capacitor', 'C2', 140, 72.5, { value: '100n', rotation: 270 });
  b.place('resistor', 'R1', 155, 70, { value: '1k', rotation: 270 });
  b.place('led', 'D2', 155, 92.5, { value: 'Güç', rotation: 270 });
  b.place('screw_terminal_2', 'J2', 190, 60, { value: '5V ÇIKIŞ', mirror: true });
  b.wire('J1.1', 'D1.A');
  b.wire('D1.K', 'U1.IN');
  b.wire('C1.1', { x: 87.5, y: 60 });
  b.wire('U1.OUT', 'J2.1');
  b.wire('C2.1', { x: 140, y: 60 });
  b.wire('R1.1', { x: 155, y: 60 });
  b.wire('R1.2', 'D2.A');
  b.ground('J1.2', 7.5, 7.5, 'GND', 'horizontal');
  b.ground('C1.2', 0, 5);
  b.ground('U1.GND', 0, 5);
  b.ground('C2.2', 0, 5);
  b.ground('D2.K', 0, 5);
  b.ground('J2.2', -7.5, 7.5, 'GND', 'horizontal');
  b.label('VIN', { x: 50, y: 60 }, 0, -5);
  b.label('VREG', { x: 95, y: 60 }, 0, -5);
  b.supply('+5V', { x: 167.5, y: 60 }, 0, -5);

  b.board(52, 30);
  b.footprint('J1', 7.62, 15.24, 270);
  b.footprint('D1', 19.05, 6.35, 180);
  b.footprint('C1', 19.05, 19.05);
  b.footprint('U1', 29.21, 13.97);
  b.footprint('C2', 36.83, 22.86);
  b.footprint('R1', 38.1, 6.35);
  b.footprint('D2', 29.21, 24.13);
  b.footprint('J2', 45.72, 15.24, 90);
  b.hole(3.5, 3.5, 2.2);
  b.hole(48.5, 26.5, 2.2);
  b.silk('5V REG', 20, 28.2, 1.2);

  // Manually routed 0.8 mm power track on the top layer: input terminal -> diode anode.
  const input = b.pad('J1.1');
  const anode = b.pad('D1.A');
  b.track('VIN', 'top_copper', [input, { x: input.x, y: anode.y }, anode], 0.8);
  // Ground is carried by a plane on the bottom layer; the other nets are routed on top.
  const signalNets = b.project.nets.filter((net) => net.name !== 'GND').map((net) => net.id);
  const routed = await b.autoroute({ netIds: signalNets, layers: ['top_copper'], trackWidth: 0.6 });
  // A short manual ground track with a via that drops into the plane.
  const cathode = b.pad('D2.K');
  const viaAt = { x: cathode.x - 3.81, y: cathode.y };
  b.track('GND', 'top_copper', [cathode, viaAt], 0.6);
  b.via('GND', viaAt.x, viaAt.y);
  b.zone('GND', 'bottom_copper', inset(52, 30, 0.6), { thermalRelief: true });
  b.fillZones();
  return done(b, [routed], { tracks: 3, vias: 1 });
}

// ---------------------------------------------------------------------------
// 11. Four-layer board: NE555 oscillator with inner ground and supply planes
// ---------------------------------------------------------------------------
async function fourLayerOscillator(): Promise<ExampleBuild> {
  const b = start('fourlayer', 'Dört Katmanlı PCB: NE555 Osilatör');
  ne555Schematic(b);
  b.board(50, 32);
  b.stackup(['top_copper', 'inner1_copper', 'inner2_copper', 'bottom_copper']);
  ne555Placement(b);
  // Signals on the outer layers; ground and supply on the inner planes.
  const planeNets = new Set(['GND', '+5V']);
  const signalNets = b.project.nets.filter((net) => !planeNets.has(net.name)).map((net) => net.id);
  const routed = await b.autoroute({ netIds: signalNets, layers: ['top_copper', 'bottom_copper'] });
  b.zone('GND', 'inner1_copper', inset(50, 32, 0.6), { thermalRelief: true });
  b.zone('+5V', 'inner2_copper', inset(50, 32, 0.6), { thermalRelief: true });
  b.fillZones();
  return done(b, [routed]);
}

export const EXAMPLES: ExampleDefinition[] = [
  {
    id: 'led-resistor',
    title: { tr: 'LED ve Direnç Devresi', en: 'Basic LED and resistor circuit' },
    description: 'A 5 V supply terminal, a 330 Ω series resistor and a red LED on a small two-layer board.',
    limitations: ['The 5 mm LED footprint is not verified against a manufacturer drawing, so the export report stays "blocked".'],
    expectedNets: { '+5V': ['J1.1', 'R1.1'], GND: ['J1.2', 'D1.K'], '#led': ['R1.2', 'D1.A'] },
    build: ledResistor,
  },
  {
    id: 'voltage-divider',
    title: { tr: 'Gerilim Bölücü', en: 'Voltage divider' },
    description: 'Two 10 kΩ resistors between an input header and an output header.',
    limitations: [],
    expectedNets: { VIN: ['J1.1', 'R1.1'], VOUT: ['R1.2', 'R2.1', 'J2.1'], GND: ['R2.2', 'J1.2', 'J2.2'] },
    build: voltageDivider,
  },
  {
    id: 'rc-low-pass',
    title: { tr: 'RC Alçak Geçiren Filtre', en: 'RC low-pass filter' },
    description: 'First-order RC low-pass filter (1.6 kΩ, 100 nF, about 1 kHz).',
    limitations: [],
    expectedNets: { IN: ['J1.1', 'R1.1'], OUT: ['R1.2', 'C1.1', 'J2.1'], GND: ['C1.2', 'J1.2', 'J2.2'] },
    build: rcLowPass,
  },
  {
    id: 'push-button-led',
    title: { tr: 'Butonlu LED Devresi', en: 'Push-button LED circuit' },
    description: 'A tactile switch in series with a resistor and an LED.',
    limitations: ['The 5 mm LED footprint is not verified.'],
    expectedNets: { '+5V': ['J1.1', 'SW1.1'], GND: ['J1.2', 'D1.K'], '#switch': ['SW1.2', 'R1.1'], '#led': ['R1.2', 'D1.A'] },
    build: pushButtonLed,
  },
  {
    id: 'transistor-switch',
    title: { tr: 'Transistörlü Anahtarlama Devresi', en: 'Transistor switching circuit' },
    description: 'A BC547 low-side switch that drives an LED from a logic-level control input.',
    limitations: ['The 5 mm LED footprint is not verified.'],
    expectedNets: {
      '+5V': ['J1.1', 'R2.1'],
      GND: ['J1.2', 'J2.2', 'Q1.E'],
      KONTROL: ['J2.1', 'R1.1'],
      '#base': ['R1.2', 'Q1.B'],
      '#led': ['R2.2', 'D1.A'],
      '#collector': ['D1.K', 'Q1.C'],
    },
    build: transistorSwitch,
  },
  {
    id: 'ne555-oscillator',
    title: { tr: 'NE555 Osilatör', en: 'NE555 oscillator' },
    description: 'NE555 in astable mode (about 1.5 Hz) blinking an LED.',
    limitations: ['The 5 mm LED footprint is not verified.'],
    expectedNets: NE555_NETS,
    build: ne555Oscillator,
  },
  {
    id: 'op-amp-amplifier',
    title: { tr: 'İşlemsel Yükselteç (Evirmeyen)', en: 'Operational amplifier circuit' },
    description: 'LM358 non-inverting amplifier with a gain of 11; the unused half is wired as a follower with its input on ground.',
    limitations: ['Single-supply operation: the input must stay within the common-mode range of the LM358.'],
    expectedNets: {
      IN: ['J1.1', 'U1.INA_P'],
      OUT: ['U1.OUTA', 'J2.1', 'R1.2'],
      '+9V': ['J3.1', 'U1.VCC', 'C1.1'],
      GND: ['J1.2', 'J2.2', 'J3.2', 'R2.2', 'U1.INB_P', 'U1.VEE', 'C1.2'],
      '#feedback': ['R1.1', 'R2.1', 'U1.INA_N'],
      '#follower': ['U1.OUTB', 'U1.INB_N'],
    },
    build: opAmp,
  },
  {
    id: 'digital-logic-latch',
    title: { tr: 'Lojik Devre (NAND SR Mandalı)', en: 'Simple digital logic circuit' },
    description: 'SR latch made of two 74HC00 NAND gates with two push buttons, pull-ups and an LED.',
    limitations: ['The 5 mm LED footprint is not verified.'],
    expectedNets: {
      '+5V': ['J1.1', 'R1.1', 'R2.1', 'U1.VCC', 'C1.1'],
      GND: ['J1.2', 'SW1.2', 'SW2.2', 'D1.K', 'U1.GND', 'C1.2', 'U1.3A', 'U1.3B', 'U1.4A', 'U1.4B'],
      SET_N: ['R1.2', 'SW1.1', 'U1.1A'],
      RESET_N: ['R2.2', 'SW2.1', 'U1.2B'],
      Q: ['U1.1Y', 'U1.2A', 'R3.1'],
      '#qn': ['U1.2Y', 'U1.1B'],
      '#led': ['R3.2', 'D1.A'],
    },
    build: logicLatch,
  },
  {
    id: 'arduino-nano-board',
    title: { tr: 'Arduino Nano Bağlantı Kartı', en: 'Arduino-compatible connection board' },
    description: 'Carrier board for an Arduino Nano with an I2C header, a status LED, a push button and a power terminal.',
    limitations: [
      'The Arduino Nano socket footprint is NOT verified: its row spacing and pin positions must be checked against the actual board before ordering.',
      'The 5 mm LED footprint is not verified.',
    ],
    expectedNets: {
      '+5V': ['J2.1', 'A1.5V'],
      GND: ['J2.4', 'A1.GND', 'J1.2', 'D1.K', 'SW1.2'],
      SDA: ['J2.2', 'A1.A4'],
      SCL: ['J2.3', 'A1.A5'],
      VIN: ['A1.VIN', 'J1.1'],
      '#d13': ['A1.D13', 'R1.2'],
      '#led': ['R1.1', 'D1.A'],
      '#button': ['A1.D2', 'SW1.1'],
    },
    build: arduinoBoard,
  },
  {
    id: 'two-layer-regulator',
    title: { tr: 'İki Katmanlı PCB: 5V Regülatör', en: 'Two-layer PCB example' },
    description: 'LM7805 regulator board: signals on the top layer, a ground plane on the bottom layer, manually routed tracks and a via into the plane.',
    limitations: ['No thermal design was done for the regulator; a heat sink may be required.', 'The 5 mm LED footprint is not verified.'],
    expectedNets: {
      VIN: ['J1.1', 'D1.A'],
      VREG: ['D1.K', 'C1.1', 'U1.IN'],
      '+5V': ['U1.OUT', 'C2.1', 'R1.1', 'J2.1'],
      GND: ['J1.2', 'C1.2', 'U1.GND', 'C2.2', 'D2.K', 'J2.2'],
      '#led': ['R1.2', 'D2.A'],
    },
    build: twoLayerRegulator,
  },
  {
    id: 'four-layer-oscillator',
    title: { tr: 'Dört Katmanlı PCB: NE555 Osilatör', en: 'Four-layer PCB example (experimental)' },
    description: 'The NE555 oscillator on a four-layer stackup with a ground plane on inner layer 1 and a +5 V plane on inner layer 2.',
    limitations: [
      'Four-layer support is EXPERIMENTAL. The geometry is checked by the built-in DRC and the exported inner-layer Gerber files are re-parsed by an independent parser, but no manufacturer has validated this stackup.',
      'Vias and through-hole pads always span all four layers (no blind or buried vias).',
      'The 5 mm LED footprint is not verified.',
    ],
    expectedNets: NE555_NETS,
    build: fourLayerOscillator,
  },
];

/** Compares the nets of a built project with the intended connectivity. Returns human readable differences. */
export function compareNets(builder: ProjectBuilder, expected: Record<string, string[]>): string[] {
  const problems: string[] = [];
  const references = new Map(builder.project.components.map((component) => [component.id, component.reference]));
  const actual = builder.project.nets.map((net) => ({
    name: net.name,
    pins: net.pins.map((pin) => `${references.get(pin.componentId) ?? '?'}.${pin.pinId}`).sort(),
  }));
  const used = new Set<number>();
  for (const [key, pins] of Object.entries(expected)) {
    const wanted = [...pins].sort();
    const index = actual.findIndex((net, position) => !used.has(position) && net.pins.join(',') === wanted.join(','));
    if (index < 0) {
      problems.push(`expected net ${key} = [${wanted.join(', ')}] was not found`);
      continue;
    }
    used.add(index);
    const found = actual[index];
    if (found && !key.startsWith('#') && found.name !== key) {
      problems.push(`net [${wanted.join(', ')}] is named "${found.name}" instead of "${key}"`);
    }
  }
  actual.forEach((net, index) => {
    if (!used.has(index)) {
      problems.push(`unexpected net "${net.name}" = [${net.pins.join(', ')}]`);
    }
  });
  return problems;
}
