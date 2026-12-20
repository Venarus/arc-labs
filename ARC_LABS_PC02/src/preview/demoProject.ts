import type { Engine3D } from '../engine/Engine3D';
import type { PinReference, Vec3 } from '../shared/contract';

/**
 * Demo circuit of the standalone preview, built exclusively through the public engine API
 * (the same calls a user triggers with the pointer). Every placement and every wire therefore
 * passes the normal validation, snapping and collision rules.
 *
 * Circuit: Arduino-compatible board D13 -> 220 Ω resistor -> red LED -> GND, a push button
 * with pull-down resistor on D2, a capacitor across the power rails.
 */

const DEFINITIONS = {
  breadboard: 'notreda.test.breadboard-830',
  arduino: 'notreda.test.arduino-compatible-uno',
  resistor: 'notreda.test.resistor-axial',
  led: 'notreda.test.led-5mm-red',
  capacitor: 'notreda.test.capacitor-electrolytic',
  button: 'notreda.test.push-button-6mm',
} as const;

const PITCH = 2.54;
const BOARD_ORIGIN = { x: 0, z: 20.32 };
const ARDUINO_ORIGIN = { x: 0, z: -60.96 };

const COLORS = {
  red: '#d0312d',
  black: '#26272a',
  yellow: '#f0c22e',
  green: '#2e9e4f',
  blue: '#2b6fd6',
  white: '#e9e9e6',
} as const;

function column(number: number): number {
  return (number - 32) * PITCH;
}

function row(letter: string): number {
  const index = 'ABCDEFGHIJ'.indexOf(letter);
  return index < 5 ? 3.81 + (4 - index) * PITCH : -(3.81 + (index - 5) * PITCH);
}

/** World position of a point given in breadboard-local coordinates. */
function onBoard(x: number, z: number): Vec3 {
  return { x: BOARD_ORIGIN.x + x, y: 0, z: BOARD_ORIGIN.z + z };
}

/**
 * Builds the demo circuit in the (empty) project of the engine's host.
 * @returns false when any step was rejected; the reason is reported through `message` events.
 */
export function buildDemoCircuit(engine: Engine3D): boolean {
  const place = (definitionId: string, position: Vec3, rotation = 0): string => {
    const id = engine.placeComponent(definitionId, position, rotation);
    if (id === null) {
      throw new Error(`placement rejected: ${definitionId}`);
    }
    return id;
  };
  const wire = (color: string, start: PinReference, end: PinReference, via?: Vec3): string => {
    // "Kablo Rengi" also recolours the selected wires, so nothing may be selected here.
    engine.setSelection({ components: [], wires: [] });
    engine.setWireColor(color);
    const id = engine.connectPins(start, end);
    if (id === null) {
      throw new Error(`wire rejected: ${start.pinId} -> ${end.pinId}`);
    }
    if (via) {
      engine.interaction.insertRoutePoint(id, 0, via);
    }
    return id;
  };

  const previousColor = engine.getSettings().wireColor;
  try {
    const board = place(DEFINITIONS.breadboard, onBoard(0, 0));
    const arduino = place(DEFINITIONS.arduino, { x: ARDUINO_ORIGIN.x, y: 0, z: ARDUINO_ORIGIN.z });
    const hole = (pinId: string): PinReference => ({ componentId: board, pinId });
    const header = (pinId: string): PinReference => ({ componentId: arduino, pinId });

    // LED branch on the far bank: D13 -> R1 (H12..H16) -> D1 (F16 anode, F17 cathode) -> GND rail.
    place(DEFINITIONS.resistor, onBoard(column(14), row('H')));
    place(DEFINITIONS.led, onBoard((column(16) + column(17)) / 2, row('F')));

    // Push button across the centre channel with a pull-down resistor on the near bank.
    place(DEFINITIONS.button, onBoard(column(31), 0));
    place(DEFINITIONS.resistor, onBoard(column(34), row('C')));

    // Decoupling capacitor across the far power rails (+ in TP30, - in TN30).
    place(DEFINITIONS.capacitor, onBoard(column(37), (-21.59 - 24.13) / 2), -90);

    // Power.
    wire(COLORS.red, header('5V'), hole('TP1'), { x: -30, y: 34, z: -24 });
    wire(COLORS.black, header('GND2'), hole('TN2'), { x: -24, y: 30, z: -22 });
    wire(COLORS.white, hole('TN50'), hole('BN50'), onRoute(column(63) + 6, 24, 0));

    // LED branch.
    wire(COLORS.green, header('D13'), hole('J12'), { x: -44, y: 38, z: -18 });
    wire(COLORS.black, hole('J17'), hole('TN13'));

    // Button branch: 5 V -> SW1 -> D2, with R2 pulling D2 down to ground.
    wire(COLORS.red, hole('J30'), hole('TP24'));
    wire(COLORS.yellow, header('D2'), hole('I32'), { x: 14, y: 40, z: -12 });
    wire(COLORS.blue, hole('A36'), hole('BN29'));

    engine.setSelection({ components: [], wires: [] });
    return true;
  } catch (error) {
    engine.reportError(error);
    return false;
  } finally {
    engine.setSelection({ components: [], wires: [] });
    engine.setWireColor(previousColor);
  }
}

function onRoute(x: number, y: number, z: number): Vec3 {
  return { x: BOARD_ORIGIN.x + x, y, z: BOARD_ORIGIN.z + z };
}

/** Camera pose that shows the demo circuit well. */
export const DEMO_CAMERA = {
  projection: 'perspective',
  target: { x: -4, y: 8, z: -12 },
  distance: 345,
  azimuth: 24,
  polar: 50,
} as const;
