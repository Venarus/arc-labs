import { describe, expect, it } from 'vitest';

import type { ComponentDefinition } from '../src/index.js';
import { definitionOf } from './helpers.js';

/**
 * Reference positions read first-hand in the official documents (board files of the Arduino boards,
 * UM1724 for the Nucleo, the Pico datasheet). They are millimetres in the board frame: X from the PCB
 * end that carries the USB connector, Y from the lower long edge. `origin` is the component origin in
 * that frame, so a runtime position p lies at (p.x + origin.x, origin.y - p.z).
 */
interface BoardReference {
  origin: [number, number];
  points: [pin: string, connectionPoint: string, x: number, y: number][];
}

const REFERENCE: Record<string, BoardReference> = {
  'board-arduino-uno-r3': {
    origin: [34.29, 26.67],
    points: [
      ['d0', 'header', 63.5, 50.8], ['d7', 'header', 45.72, 50.8], ['d8', 'header', 41.656, 50.8],
      ['a5', 'scl', 18.796, 50.8], ['nc', 'header', 27.94, 2.54], ['vin', 'header', 45.72, 2.54],
      ['a0', 'header', 50.8, 2.54], ['a5', 'header', 63.5, 2.54],
      ['d12', 'icsp_1', 63.627, 30.48], ['gnd', 'icsp_6', 66.167, 25.4],
    ],
  },
  'board-arduino-leonardo': {
    origin: [34.29, 26.67],
    points: [['d2', 'sda', 21.336, 50.8], ['d3', 'scl', 18.796, 50.8], ['miso', 'icsp_1', 63.627, 30.48]],
  },
  'board-arduino-mega-2560': {
    origin: [50.8, 26.67],
    points: [
      // the 2 x 18 header runs from the GND pair at 7.62 mm to the 5 V pair level with the upper row
      ['5v', 'xio1', 93.98, 50.8], ['5v', 'xio2', 96.52, 50.8], ['d22', 'header', 93.98, 48.26],
      ['d23', 'header', 96.52, 48.26], ['d52', 'header', 93.98, 10.16], ['d53', 'header', 96.52, 10.16],
      ['gnd', 'xio1', 93.98, 7.62], ['gnd', 'xio2', 96.52, 7.62],
      ['d14', 'header', 68.58, 50.8], ['d21', 'header', 86.36, 50.8], ['a15', 'header', 91.44, 2.54],
    ],
  },
  'board-arduino-nano': {
    origin: [21.59, 8.89],
    points: [
      ['d13', 'row_a', 3.81, 1.27], ['vin', 'row_a', 39.37, 1.27], ['d12', 'row_b', 3.81, 16.51],
      ['d1', 'row_b', 39.37, 16.51], ['d12', 'icsp_1', 41.808, 6.35], ['gnd', 'icsp_6', 39.268, 11.43],
    ],
  },
  'board-arduino-micro': {
    origin: [24.13, 8.89],
    points: [
      ['d13', 'row_a', 3.81, 1.27], ['sck', 'row_a', 44.45, 1.27], ['d12', 'row_b', 3.81, 16.51],
      ['ss', 'row_b', 41.91, 16.51], ['mosi', 'row_b', 44.45, 16.51], ['miso', 'icsp_1', 40.64, 3.81],
    ],
  },
};

interface Indicator {
  name: string;
  pin: string | null;
  activeLow: boolean;
  driver: string | null;
  activityOf: string | null;
}

function pointOf(definition: ComponentDefinition, pin: string, connectionPoint: string): [number, number, number] {
  const found = definition.pins.find((item) => item.id === pin)?.connectionPoints.find((item) => item.id === connectionPoint);
  if (!found) throw new Error(`${definition.id}: ${pin}/${connectionPoint} yok`);
  return found.position;
}

function indicatorsOf(id: string): Record<string, Indicator> {
  const list = definitionOf(id).extensions.indicators as Indicator[];
  return Object.fromEntries(list.map((item) => [item.name, item]));
}

describe('geliştirme kartlarının resmi belgelerden okunan başvuru noktaları', () => {
  it('Arduino kartlarında başlık ve ICSP pedleri resmi kart dosyasındaki yerindedir', () => {
    for (const [id, reference] of Object.entries(REFERENCE)) {
      const definition = definitionOf(id);
      for (const [pin, connectionPoint, x, y] of reference.points) {
        const position = pointOf(definition, pin, connectionPoint);
        expect(position[0] + reference.origin[0], `${id} ${pin}/${connectionPoint} x`).toBeCloseTo(x, 2);
        expect(reference.origin[1] - position[2], `${id} ${pin}/${connectionPoint} y`).toBeCloseTo(y, 2);
      }
    }
  });

  it('Mega 2560 çift sıra başlığı 18 satırdır ve hiçbir temas alt başlık sırasına inmez', () => {
    const mega = definitionOf('board-arduino-mega-2560');
    const origin = REFERENCE['board-arduino-mega-2560']!.origin;
    const column = mega.pins.flatMap((pin) => pin.connectionPoints)
      .filter((point) => Math.abs(point.position[0] + origin[0] - 93.98) < 0.01)
      .map((point) => origin[1] - point.position[2]).sort((a, b) => a - b);
    expect(column).toHaveLength(18);
    expect(column[0]).toBeCloseTo(7.62, 2);
    expect(column[17]).toBeCloseTo(50.8, 2);
  });

  it('konnektör taşmaları ve kart ölçüleri resmi çizimlerle aynıdır', () => {
    const uno = definitionOf('board-arduino-uno-r3');
    expect(uno.physical.boundingBox.min[0]).toBeCloseTo(-34.29 - 6.34, 2);     // USB-B 6,34 mm dışarıda
    expect(uno.physical.boundingBox.max[0]).toBeCloseTo(34.29, 2);
    expect(definitionOf('board-arduino-leonardo').physical.boundingBox.min[0]).toBeCloseTo(-34.29 - 1.8, 2);
    expect(definitionOf('board-arduino-nano').physical.boundingBox.min[0]).toBeCloseTo(-21.59 - 1.83, 2);
    expect(definitionOf('board-arduino-micro').physical.boundingBox.min[0]).toBeCloseTo(-24.13 - 0.84, 2);
    for (const id of ['board-arduino-nano', 'board-arduino-micro']) {
      const box = definitionOf(id).physical.boundingBox;
      expect(box.max[2] - box.min[2], id).toBeCloseTo(17.78, 2);                  // hiçbir şey kart kenarını aşmaz
    }
  });

  it('Nucleo morpho dış sütunları 63,50 mm, Pico pin sıraları 17,78 mm aralıklıdır', () => {
    const morpho = definitionOf('board-stm32-nucleo-f401re').pins.flatMap((pin) => pin.connectionPoints)
      .filter((point) => /^cn(7|10)_\d+_top$/.test(point.id)).map((point) => point.position[0]);
    expect(Math.max(...morpho) - Math.min(...morpho)).toBeCloseTo(63.5, 2);
    const pico = definitionOf('board-raspberry-pi-pico').pins.flatMap((pin) => pin.connectionPoints)
      .map((point) => point.position[2]);
    expect(Math.max(...pico) - Math.min(...pico)).toBeCloseTo(17.78, 2);
  });

  it('gösterge LED’leri gerçekte bağlı oldukları kaynağı bildirir', () => {
    for (const id of ['board-arduino-uno-r3', 'board-arduino-mega-2560', 'board-arduino-nano']) {
      const leds = indicatorsOf(id);
      expect(leds.tx, id).toMatchObject({ pin: null, driver: 'usb-bridge', activityOf: 'd1' });
      expect(leds.rx, id).toMatchObject({ pin: null, driver: 'usb-bridge', activityOf: 'd0' });
      expect(leds.l, id).toMatchObject({ pin: 'd13', activeLow: false, driver: null });
    }
    expect(indicatorsOf('board-arduino-leonardo').rx).toMatchObject({ pin: null, driver: 'mcu', activeLow: true });
    expect(indicatorsOf('board-arduino-micro').rx).toMatchObject({ pin: 'ss', driver: 'mcu', activeLow: false });
    expect(indicatorsOf('board-esp8266-nodemcu').user).toMatchObject({ pin: 'd0', activeLow: true });
    for (const id of Object.keys(REFERENCE)) {
      for (const led of Object.values(indicatorsOf(id))) {
        const definition = definitionOf(id);
        if (led.pin !== null) expect(definition.pins.some((pin) => pin.id === led.pin), `${id} ${led.name}`).toBe(true);
        if (led.activityOf !== null) expect(definition.pins.some((pin) => pin.id === led.activityOf), `${id} ${led.name}`).toBe(true);
      }
    }
  });
});
