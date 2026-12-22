/**
 * LED dizileri: birden çok LED'i tek çözücü elemanında toplar (çok renkli LED, çubuk gösterge, LED matrisi,
 * çok haneli 7 segment). Her LED, anma noktası (V_F, I_F) verilen bir eklemdir; parlaklık = I / I_anma.
 *
 * Taramalı göstergelerde görünen parlaklık, son birkaç taramanın ortalamasıdır (bkz. `Glow`).
 */

import type { ComponentVisualState } from '../../shared/types.ts';
import { Glow, softplus } from '../elements/functional.ts';
import type { ElementState } from '../elements/functional.ts';
import type { PartBuilder } from './part.ts';

export const LED_OHMS = 8;
export const LED_WIDTH = 0.045;

/** Eklemin, anma noktasında tam (V_F, I_F) veren eşik gerilimi. */
export function ledDrop(volts: number, amps: number): number {
  return volts - LED_WIDTH * Math.log(Math.expm1((amps * LED_OHMS) / LED_WIDTH));
}

/** Kabul edilen gerilimlerden LED akımı (A). */
export function ledCurrent(volts: Float64Array, anode: number, cathode: number, drop: number): number {
  return softplus((volts[anode] as number) - (volts[cathode] as number) - drop, LED_WIDTH) / LED_OHMS;
}

export interface ArrayLed {
  readonly anode: string;
  readonly cathode: string;
  readonly volts: number;
  readonly amps: number;
}

export interface ArrayView {
  visual: ComponentVisualState;
  state?: ElementState;
}

/** `show`, LED sırasıyla 0–1 arası parlaklıkları alır. */
export function ledArray(p: PartBuilder, id: string, leds: readonly ArrayLed[], show: (levels: Float64Array) => ArrayView): void {
  const terminals = [...new Set(leds.flatMap((led) => [led.anode, led.cathode]))];
  const position = new Map(terminals.map((name, index) => [name, index]));
  const junctions = leds.map((led) => ({
    a: position.get(led.anode) as number,
    k: position.get(led.cathode) as number,
    drop: ledDrop(led.volts, led.amps),
    amps: led.amps,
  }));
  const instant = new Float64Array(leds.length);
  const glow = new Glow(leds.length);
  let running = false;
  const measure = (volts: Float64Array): Float64Array => {
    junctions.forEach(({ a, k, drop, amps }, index) => {
      instant[index] = Math.min(1, ledCurrent(volts, a, k, drop) / amps);
    });
    return instant;
  };
  const view = (volts: Float64Array): ArrayView => show(running ? glow.levels : measure(volts));
  p.f(
    id,
    'led-array',
    terminals,
    () => ({
      currents(f) {
        for (const { a, k, drop } of junctions) f.diode(a, k, drop, LED_OHMS, LED_WIDTH);
      },
      start(volts) {
        running = true;
        glow.settle(measure(volts));
      },
      accept(volts, _time, dt) {
        glow.follow(measure(volts), dt);
      },
      visual: (volts) => view(volts).visual,
      state: (volts) => view(volts).state ?? {},
    }),
    { dcPairs: junctions.map(({ a, k }) => [a, k] as const) },
  );
}
