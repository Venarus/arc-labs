/** What sensors measure in the virtual environment. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentInstance, Project } from '@notreda/shared';
import { changedReadings, daylightAt, gapTo, measure, placeFor, PROPS, rayInto, readWorld, ROOM, sensorsOf, worldValue, WORLD_EXTENSION_KEY, type PropKind, type World, type WorldProp } from '../../apps/desktop/src/integration/world/world';
import { loadFullLibrary, type TestLibrary } from '../support/library';

let library: TestLibrary;
beforeAll(async () => {
  library = await loadFullLibrary();
});
const resolve = (id: string) => library.resolver(id);
const part = (definitionId: string, x = 0, z = 0, turn = 0): ComponentInstance =>
  ({ id: definitionId, reference: definitionId, definitionId, parameters: {}, transform: { position: { x, y: 0, z }, rotation: { x: 0, y: turn, z: 0 }, scale: { x: 1, y: 1, z: 1 } } }) as unknown as ComponentInstance;
const prop = (kind: PropKind, x: number, y: number, z: number, power = PROPS[kind].power?.start ?? 0): WorldProp => ({ id: kind, kind, x, y, z, power });
const room = (props: WorldProp[], change: Partial<World> = {}): World => ({ ...ROOM, active: true, props, ...change });
const read = (component: ComponentInstance, world: World, moving: string[] = []) =>
  Object.fromEntries(measure({ components: [component] }, world, resolve, new Set(moving)).map((reading) => [reading.sensor.parameterId, reading.value]));

describe('virtual environment', () => {
  it('finds every sensor of the library that reacts to its surroundings', () => {
    const quantities = new Map<string, number>();
    for (const definition of library.definitions.values()) for (const sensor of sensorsOf({ components: [part(definition.id)] }, resolve)) quantities.set(sensor.quantity, (quantities.get(sensor.quantity) ?? 0) + 1);
    expect(quantities.get('light')).toBe(9);
    expect(quantities.get('distance')).toBe(5);
    expect(quantities.get('temperature')).toBeGreaterThanOrEqual(29);
    for (const quantity of ['humidity', 'field', 'magnet', 'motion', 'flame', 'object'] as const) expect(quantities.get(quantity), quantity).toBeGreaterThan(0);
  });

  it('light falls with the square of the distance, and a hand over the sensor makes it dark', () => {
    const at = (height: number) => read(part('photoresistor-gl5528'), room([prop('lamp', 0, height, 0, 100)], { light: 0 })).illuminance as number;
    expect(at(200) / at(400)).toBeCloseTo(4.1, 0);
    expect(at(200)).toBeGreaterThan(1200);
    const open = read(part('photoresistor-gl5528'), room([])).illuminance as number;
    const covered = read(part('photoresistor-gl5528'), room([prop('hand', 0, 8, 0)])).illuminance as number;
    expect(open).toBe(300);
    expect(covered).toBeLessThan(40);
    // The box between the lamp and the sensor throws a shadow.
    const beside = room([prop('lamp', 0, 60, 200, 100)], { light: 0 });
    const shaded = { ...beside, props: [...beside.props, prop('box', 0, 0, 60)] };
    expect(read(part('photoresistor-gl5528'), shaded).illuminance as number).toBeLessThan((read(part('photoresistor-gl5528'), beside).illuminance as number) / 5);
  });

  it('an ultrasonic sensor measures to the front of what stands before it, whichever way it looks', () => {
    const front = (library.get('sensor-hc-sr04').extensions?.['@notreda/engine3d'] as { bounds: { max: { z: number } } }).bounds.max.z;
    const ahead = read(part('sensor-hc-sr04'), room([prop('box', 0, 0, 200)])).distance as number;
    expect(ahead * 1000).toBeCloseTo(200 - PROPS.box.size[2] / 2 - front, -1);
    expect(read(part('sensor-hc-sr04'), room([prop('box', 0, 0, -200)])).distance).toBe(4);
    // Turned by a quarter it looks along +x.
    expect(read(part('sensor-hc-sr04', 0, 0, 90), room([prop('box', 200, 0, 0)])).distance as number).toBeLessThan(0.2);
    expect(read(part('sensor-hc-sr04', 0, 0, 90), room([prop('box', 0, 0, 200)])).distance).toBe(4);
    // A laser sensor that lies flat looks up.
    expect(read(part('ntc.sen.vl53l0x-module'), room([prop('hand', 0, 120, 0)])).distance as number).toBeCloseTo(0.115, 2);
  });

  it('warmth is felt close to the mug only, and a contactless thermometer sees it from a distance', () => {
    const mug = (z: number) => read(part('sensor-lm35'), room([prop('mug', 0, 0, z, 90)])).temperature as number;
    expect(mug(24)).toBeGreaterThan(75);
    expect(mug(60)).toBeLessThan(40);
    expect(mug(400)).toBeCloseTo(22, 0);
    expect(read(part('sensor-lm35'), room([prop('mug', 0, 0, 24, 0)])).temperature as number).toBeLessThan(8);
    const infrared = read(part('ntc.sen.gy-906'), room([prop('hand', 0, 20, 0)]));
    expect(infrared.objectTemperature).toBe(33);
    expect(infrared.temperature as number).toBeLessThan(28);
  });

  it('a magnet switches a reed contact when it is near, and its pole counts for a Hall sensor', () => {
    expect(read(part('switch-reed'), room([prop('magnet', 0, 0, 14)])).magnetPresent).toBe(true);
    expect(read(part('switch-reed'), room([prop('magnet', 0, 0, 80)])).magnetPresent).toBe(false);
    const field = (power: number) => read(part('sensor-hall-a3144'), room([prop('magnet', 0, 0, 14, power)])).magneticField as number;
    expect(field(100)).toBeGreaterThan(0.02);
    expect(field(-100)).toBeCloseTo(-field(100), 6);
  });

  it('a PIR sensor sees a warm body that moves, a radar module anything that moves', () => {
    const world = room([prop('hand', 0, 40, 200), prop('box', 0, 0, 300)]);
    expect(read(part('sensor-pir-hc-sr501'), world).motionDetected).toBe(false);
    expect(read(part('sensor-pir-hc-sr501'), world, ['hand']).motionDetected).toBe(true);
    expect(read(part('sensor-pir-hc-sr501'), world, ['box']).motionDetected).toBe(false);
    expect(read(part('ntc.sen.rcwl-0516'), world, ['box']).motionDetected).toBe(true);
  });

  it('a flame is seen and warms, and the room sets humidity', () => {
    const near = room([prop('candle', 0, 0, 40)], { humidity: 70 });
    expect(read(part('ntc.sen.ky-026'), near).flameLevel as number).toBeGreaterThan(80);
    expect(read(part('ntc.sen.ky-026'), room([])).flameLevel).toBe(0);
    expect(read(part('sensor-dht22'), near).humidity).toBe(70);
  });

  it('never leaves the range of a sensor and gives the same values again', () => {
    const things = [prop('lamp', 5, 0, 5, 100), prop('candle', 0, 0, 0), prop('mug', 0, 0, 0, 100), prop('magnet', 0, 0, 0), prop('box', 0, 0, 0)];
    for (const definition of library.definitions.values()) {
      const component = part(definition.id);
      for (const world of [room([]), room(things), room([], { light: 100_000, temperature: -20 })]) {
        const readings = measure({ components: [component] }, world, resolve);
        for (const { sensor, value } of readings) {
          if (typeof value !== 'number') continue;
          expect(Number.isFinite(value), `${definition.id}.${sensor.parameterId}`).toBe(true);
          expect(value).toBeGreaterThanOrEqual(sensor.min);
          expect(value).toBeLessThanOrEqual(sensor.max);
        }
        const settled = { ...component, parameters: Object.fromEntries(readings.map((reading) => [reading.sensor.parameterId, reading.value])) } as ComponentInstance;
        expect(changedReadings(measure({ components: [settled] }, world, resolve))).toEqual([]);
      }
    }
  });

  it('is read back as it was stored and survives nonsense', () => {
    const world = room([prop('lamp', 10, 130, 20, 55)], { light: 12 });
    expect(readWorld({ extensions: { [WORLD_EXTENSION_KEY]: worldValue(world) } } as unknown as Project)).toEqual(world);
    expect(readWorld(null)).toBe(ROOM);
    const odd = { active: 'yes', light: -4, props: [null, { kind: 'dragon', id: 'x' }, { kind: 'mug', id: 'm', x: 'far', power: 900 }, { kind: 'mug', id: 'm' }] };
    expect(readWorld({ extensions: { [WORLD_EXTENSION_KEY]: odd } } as unknown as Project)).toEqual({ ...ROOM, light: 0, props: [{ id: 'm', kind: 'mug', x: 0, y: 0, z: 0, power: 100 }] });
  });

  it('puts new things beside each other, and knows its geometry', () => {
    let world = room([]);
    for (let index = 0; index < 6; index += 1) world = { ...world, props: [...world.props, { ...prop('mug', 0, 0, 0), id: `m${index}`, ...placeFor('mug', { components: [] }, world) }] };
    expect(new Set(world.props.map((entry) => `${entry.x},${entry.z}`)).size).toBe(6);
    expect(daylightAt(0)).toBe(0);
    expect(daylightAt(300)).toBe(1);
    const volume = { min: [-1, 0, -1], max: [1, 2, 1] } as const;
    expect(gapTo([4, 1, 0], volume)).toBe(3);
    expect(rayInto([5, 1, 0], [-1, 0, 0], volume)).toBe(4);
    expect(rayInto([5, 1, 0], [1, 0, 0], volume)).toBeNull();
  });
});
