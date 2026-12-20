/**
 * The reference project of the product: a 9 V battery, a breadboard, a 330 Ω resistor, a red
 * LED and a push button — built from the real library definitions with the core's commands,
 * turned into nets by the core and simulated by the real engine.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { diodeLoopCurrent, relativeError } from '../support/analytic';
import { buildReferenceCircuit } from '../support/circuits';
import { simulate, type Lab } from '../support/lab';

/** Typical red LED of the engine's colour table (20 mA operating point). */
const RED_LED = { forwardVoltage: 2.0, forwardCurrent: 0.02, n: 2.0, rs: 8 };

describe('reference circuit: battery, breadboard, resistor, LED, push button', () => {
  let lab: Lab;
  beforeAll(async () => {
    lab = await buildReferenceCircuit();
  });

  it('turns breadboard strips and contacts into the expected nets', () => {
    expect(lab.project.components.map((component) => component.reference)).toEqual(['BB1', 'BT1', 'SW1', 'R1', 'D1']);
    // Every connection names a component instance and a pin of its definition.
    for (const wire of lab.project.wires) {
      for (const end of [wire.from, wire.to]) {
        const component = lab.project.components.find((candidate) => candidate.id === end.componentId);
        expect(component, `wire ${wire.id}`).toBeDefined();
        const definition = lab.library.get(component?.definitionId ?? '');
        expect(definition.pins.some((pin) => pin.id === end.pinId), `${component?.reference}.${end.pinId}`).toBe(true);
      }
    }
    expect(lab.sameNet('BT1.pos', 'SW1.p1')).toBe(true);
    expect(lab.sameNet('SW1.p3', 'R1.1')).toBe(true);
    expect(lab.sameNet('R1.2', 'D1.anode')).toBe(true);
    expect(lab.sameNet('D1.cathode', 'BT1.neg')).toBe(true);
    // The open button separates its two sides, and neighbouring strips stay separate.
    expect(lab.sameNet('SW1.p1', 'SW1.p3')).toBe(false);
    expect(lab.sameNet('R1.1', 'R1.2')).toBe(false);
    expect(lab.project.nets).toHaveLength(4);
  });

  it('keeps the LED dark while the button is open', async () => {
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');
    expect(Math.abs(run.current('D1.anode'))).toBeLessThan(1e-6);
    // Only the leakage of the open contact (1 GΩ) flows: nanoamperes, far below visibility.
    expect(Number(run.quantities('D1').brightness)).toBeLessThan(1e-5);
    expect(run.quantities('SW1').closed).toBe(false);
  });

  it('lights the LED with the analytically expected current when the button is pressed', async () => {
    lab.setParameter('SW1', 'pressed', true);
    const run = await simulate(lab);
    expect(run.result.status).toBe('completed');

    // 9 V source; in series: battery (1.7 Ω), button contact (0.1 Ω), resistor (330 Ω), LED.
    const expected = diodeLoopCurrent(9, 1.7 + 0.1 + 330, RED_LED);
    const current = run.current('D1.anode');
    expect(relativeError(current, expected)).toBeLessThan(1e-3);
    expect(expected).toBeGreaterThan(0.019);
    expect(expected).toBeLessThan(0.022);

    // The same current flows through every part of the loop.
    expect(relativeError(Math.abs(run.current('R1.1')), expected)).toBeLessThan(1e-3);
    // Ohm's law on the resistor and Kirchhoff's voltage law around the loop.
    expect(relativeError(run.voltageBetween('R1.1', 'R1.2'), expected * 330)).toBeLessThan(1e-3);
    const batteryTerminal = run.voltageBetween('BT1.pos', 'BT1.neg');
    expect(relativeError(batteryTerminal, 9 - expected * 1.7)).toBeLessThan(1e-4);

    // The LED shows what was computed: brightness = I / 20 mA, limited to 1.
    const state = run.quantities('D1');
    expect(state.brightness).toBeCloseTo(Math.min(1, expected / 0.02), 3);
    expect(state.color).toBe('#e0261c');
    expect(run.quantities('SW1').closed).toBe(true);
    // The state the model reports is passed on as it is; the cap of the button follows it.
    expect(run.quantities('SW1').pressed).toBe(true);
  });

  it('dims the LED when the resistor is larger (the brightness follows the computed current)', async () => {
    lab.setParameter('R1', 'resistance', 2200);
    const run = await simulate(lab);
    const expected = diodeLoopCurrent(9, 1.7 + 0.1 + 2200, RED_LED);
    expect(relativeError(run.current('D1.anode'), expected)).toBeLessThan(1e-3);
    expect(run.quantities('D1').brightness).toBeCloseTo(expected / 0.02, 3);
    expect(Number(run.quantities('D1').brightness)).toBeLessThan(0.2);
    lab.setParameter('R1', 'resistance', 330);
  });

  it('undoes and redoes a connection together with its net', async () => {
    const before = lab.project;
    lab.session.dispatch({ type: 'connectivity/disconnect-pin', pin: lab.pin('D1.cathode') });
    expect(lab.netOf('D1.cathode')).toBeUndefined();
    const open = await simulate(lab);
    expect(Math.abs(open.current('R1.1'))).toBeLessThan(1e-6);
    expect(open.quantities('D1').brightness).toBe(0);

    expect(lab.session.undo()).toBe(true);
    expect(lab.project).toBe(before);
    expect(lab.sameNet('D1.cathode', 'BT1.neg')).toBe(true);
    expect(lab.session.redo()).toBe(true);
    expect(lab.netOf('D1.cathode')).toBeUndefined();
    lab.session.undo();
    const closed = await simulate(lab);
    expect(closed.current('D1.anode')).toBeGreaterThan(0.019);
  });
});
