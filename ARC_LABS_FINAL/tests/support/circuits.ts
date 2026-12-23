/**
 * Circuits the cross-module tests share, built the way the application builds them.
 */
import { Lab } from './lab';

/**
 * The reference project: a 9 V battery, a half-size breadboard, a push button, a 330 Ω
 * resistor and a red LED.
 *
 *   BT1+ --jumper--> strip 1 --> SW1 --> strip 5 --> R1 --> strip 12 --> D1 --> strip 20 --jumper--> BT1-
 */
export async function buildReferenceCircuit(name = 'Referans devre', options: { unmodelled?: boolean } = {}): Promise<Lab> {
  const lab = await Lab.create(name, options);
  lab.add('breadboard-half-400');
  lab.add('battery-9v');
  lab.add('button-tactile-6mm');
  lab.add('resistor-axial', { parameters: { resistance: 330 } });
  lab.add('led-5mm');
  // Battery leads to the board with jumper wires.
  lab.wire('BT1.pos', 'BB1.a1');
  lab.wire('BT1.neg', 'BB1.a20');
  // Parts seated in the board.
  lab.plug('SW1.p1', 'BB1.c1');
  lab.plug('SW1.p3', 'BB1.c5');
  lab.plug('R1.1', 'BB1.d5');
  lab.plug('R1.2', 'BB1.d12');
  lab.plug('D1.anode', 'BB1.e12');
  lab.plug('D1.cathode', 'BB1.e20');
  return lab;
}
