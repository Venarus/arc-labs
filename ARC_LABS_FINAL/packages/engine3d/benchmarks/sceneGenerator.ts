import type { DefinitionLookup } from '../src/components/resolvedDefinition';
import { createEmptyProject } from '../src/integration/projectDocument';
import { normalizeConnectivity } from '../src/integration/projectReducer';
import type { ComponentInstance, PinContact, PinReference, Project, Wire } from '../src/shared/contract';
import { createSequentialIdFactory } from '../src/shared/ids';
import { WIRE_COLOR_PALETTE } from '../src/wires/wireStyle';

/**
 * Deterministic generator of representative benchmark scenes.
 *
 * A scene consists of full-size breadboards populated with resistors, LEDs, push buttons and
 * capacitors, Arduino-compatible boards next to them and roughly one jumper wire per
 * component. All parts are properly seated (explicit pin contacts) and all wires end on
 * connection points, so the scene exercises instancing, wire geometry, connectivity and
 * collision data the same way a real project does.
 *
 * Uses the temporary engineering test assets of @notreda/engine3d.
 */

export const BENCHMARK_DEFINITIONS = {
  breadboard: 'notreda.test.breadboard-830',
  arduino: 'notreda.test.arduino-compatible-uno',
  resistor: 'notreda.test.resistor-axial',
  ledRed: 'notreda.test.led-5mm-red',
  ledGreen: 'notreda.test.led-5mm-green',
  capacitor: 'notreda.test.capacitor-electrolytic',
  button: 'notreda.test.push-button-6mm',
} as const;

export interface BenchmarkScene {
  project: Project;
  /** Number of instances per definition ID. */
  counts: Record<string, number>;
  componentCount: number;
  wireCount: number;
  netCount: number;
}

const PITCH = 2.54;
const BOARD_COLUMNS = 63;
const BOARD_HEIGHT = 8.5;
const BOARD_PITCH_X = 176;
const BOARD_PITCH_Z = 62;
const CELLS_PER_BOARD = 10;
const CELL_COLUMNS = 6;
const PARTS_PER_CELL = 3;
const ARDUINO_HEADER_TOP = 11.9;

function columnX(column: number): number {
  return (column - (BOARD_COLUMNS + 1) / 2) * PITCH;
}

function rowZ(letter: string): number {
  const index = 'ABCDEFGHIJ'.indexOf(letter);
  return index < 5 ? 3.81 + (4 - index) * PITCH : -(3.81 + (index - 5) * PITCH);
}

function round(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

/**
 * Builds a project with exactly `componentCount` component instances.
 * @param lookup Definitions of the test assets; used to derive the nets.
 */
export function generateBenchmarkProject(componentCount: number, lookup: DefinitionLookup): BenchmarkScene {
  const total = Math.max(3, Math.floor(componentCount));
  const idFactory = createSequentialIdFactory();
  const components: ComponentInstance[] = [];
  const wires: Wire[] = [];
  const counts: Record<string, number> = {};
  const designators = new Map<string, number>();

  const arduinoCount = Math.max(1, Math.round(total / 60));
  const boardCount = Math.max(1, Math.ceil((total - arduinoCount) / (CELLS_PER_BOARD * PARTS_PER_CELL + 1)));
  let remainingParts = total - arduinoCount - boardCount;

  const nextName = (prefix: string): string => {
    const number = (designators.get(prefix) ?? 0) + 1;
    designators.set(prefix, number);
    return `${prefix}${number}`;
  };

  const add = (
    definitionId: string,
    prefix: string,
    x: number,
    y: number,
    z: number,
    contacts?: PinContact[],
    properties?: Record<string, unknown>,
  ): string => {
    const component: ComponentInstance = {
      id: idFactory('cmp'),
      definitionId,
      name: nextName(prefix),
      transform: { position: { x: round(x), y: round(y), z: round(z) }, rotation: { x: 0, y: 0, z: 0 } },
    };
    if (contacts) {
      component.contacts = contacts;
    }
    if (properties) {
      component.properties = properties;
    }
    components.push(component);
    counts[definitionId] = (counts[definitionId] ?? 0) + 1;
    return component.id;
  };

  const connect = (start: PinReference, end: PinReference, routeHeight = 0): void => {
    const color = WIRE_COLOR_PALETTE[wires.length % WIRE_COLOR_PALETTE.length]?.color ?? '#2b6fd6';
    wires.push({
      id: idFactory('wire'),
      start: { pin: start },
      end: { pin: end },
      netId: null,
      color,
      route: { points: [], curvature: 0.35 + (wires.length % 4) * 0.1 },
      diameter: 1.4,
    });
    if (routeHeight > 0) {
      (wires[wires.length - 1] as Wire).route.points.push({ x: 0, y: routeHeight, z: 0 });
    }
  };

  // Boards in a grid that is roughly three times deeper than wide (boards are long and narrow).
  const gridColumns = Math.max(1, Math.round(Math.sqrt(boardCount / 3)));
  const gridRows = Math.ceil(boardCount / gridColumns);
  const boards: Array<{ id: string; x: number; z: number }> = [];
  for (let index = 0; index < boardCount; index += 1) {
    const column = index % gridColumns;
    const row = Math.floor(index / gridColumns);
    const x = (column - (gridColumns - 1) / 2) * BOARD_PITCH_X;
    const z = (row - (gridRows - 1) / 2) * BOARD_PITCH_Z;
    boards.push({ id: add(BENCHMARK_DEFINITIONS.breadboard, 'BB', x, 0, z), x, z });
  }

  // Free strips that Arduino signal wires can use later: [board, hole].
  const signalTaps: PinReference[] = [];

  let cellIndex = 0;
  outer: for (const board of boards) {
    for (let cell = 0; cell < CELLS_PER_BOARD; cell += 1) {
      if (remainingParts <= 0) {
        break outer;
      }
      const c = 2 + cell * CELL_COLUMNS;
      const hole = (letter: string, column: number): PinReference => ({ componentId: board.id, pinId: `${letter}${column}` });
      const rail = (code: string, number: number): PinReference => ({ componentId: board.id, pinId: `${code}${number}` });

      // Resistor in row B across four columns.
      add(BENCHMARK_DEFINITIONS.resistor, 'R', board.x + columnX(c + 2), BOARD_HEIGHT, board.z + rowZ('B'), [
        { pinId: '1', target: hole('B', c) },
        { pinId: '2', target: hole('B', c + 4) },
      ], { resistance: 220 });
      remainingParts -= 1;
      connect(hole('A', c + 4), rail('BP', cell * 5 + 1));
      signalTaps.push(hole('A', c));

      if (remainingParts > 0) {
        if (cell % 2 === 0) {
          // LED in row D, in series with the resistor through the strip of column c.
          const definitionId = cellIndex % 4 === 0 ? BENCHMARK_DEFINITIONS.ledGreen : BENCHMARK_DEFINITIONS.ledRed;
          add(definitionId, 'D', board.x + (columnX(c) + columnX(c + 1)) / 2, BOARD_HEIGHT, board.z + rowZ('D'), [
            { pinId: 'A', target: hole('D', c) },
            { pinId: 'K', target: hole('D', c + 1) },
          ]);
          connect(hole('A', c + 1), rail('BN', cell * 5 + 1));
        } else {
          // Push button straddling the centre channel.
          add(BENCHMARK_DEFINITIONS.button, 'SW', board.x + columnX(c + 2), BOARD_HEIGHT, board.z, [
            { pinId: '1', target: hole('E', c + 1) },
            { pinId: '2', target: hole('F', c + 1) },
            { pinId: '3', target: hole('E', c + 3) },
            { pinId: '4', target: hole('F', c + 3) },
          ]);
          connect(hole('J', c + 1), rail('TN', cell * 5 + 1));
        }
        remainingParts -= 1;
      }

      if (remainingParts > 0) {
        // Electrolytic capacitor on the far bank.
        add(BENCHMARK_DEFINITIONS.capacitor, 'C', board.x + (columnX(c + 3) + columnX(c + 4)) / 2, BOARD_HEIGHT, board.z + rowZ('H'), [
          { pinId: 'P', target: hole('H', c + 3) },
          { pinId: 'N', target: hole('H', c + 4) },
        ], { capacitance: 0.0001 });
        remainingParts -= 1;
        connect(hole('J', c + 4), rail('TN', cell * 5 + 3));
      }
      cellIndex += 1;
    }
  }

  // Arduino-compatible boards in a row behind the breadboards, wired to free strips.
  const farEdge = Math.min(...boards.map((board) => board.z)) - BOARD_PITCH_Z / 2 - 45;
  const digitalPins = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13'];
  let tap = 0;
  for (let index = 0; index < arduinoCount; index += 1) {
    const x = (index - (arduinoCount - 1) / 2) * 90;
    const arduino = add(BENCHMARK_DEFINITIONS.arduino, 'U', x, 0, farEdge);
    for (const pinId of digitalPins) {
      const target = signalTaps[tap];
      if (!target) {
        break;
      }
      tap += 1;
      connect({ componentId: arduino, pinId }, target, ARDUINO_HEADER_TOP + 24);
    }
  }

  // Routing points of the Arduino wires: halfway between both ends, lifted above the parts.
  const positions = new Map(components.map((component) => [component.id, component.transform.position]));
  for (const wire of wires) {
    const point = wire.route.points[0];
    if (!point || !wire.start.pin || !wire.end.pin) {
      continue;
    }
    const start = positions.get(wire.start.pin.componentId);
    const end = positions.get(wire.end.pin.componentId);
    if (start && end) {
      point.x = round((start.x + end.x) / 2);
      point.z = round((start.z + end.z) / 2);
    }
  }

  const draft: Project = {
    ...createEmptyProject({ id: `prj_benchmark_${total}`, name: `Benchmark ${total}` }),
    components,
    wires,
  };
  const project = normalizeConnectivity(draft, { lookup, idFactory });
  return {
    project,
    counts,
    componentCount: project.components.length,
    wireCount: project.wires.length,
    netCount: project.nets.length,
  };
}
