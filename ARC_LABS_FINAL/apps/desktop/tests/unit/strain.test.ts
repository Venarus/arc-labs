/** Overload, burning, faults and what the bench says about them. */
import type { ComponentDefinition, Net, Project } from '@notreda/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { nextE12 } from '../../src/integration/simulation/benchEffects';
import { currentFaults, damageStore, observeStrain, repair, setExercise } from '../../src/integration/simulation/damage';
import { applyFaults, NO_FAULTS } from '../../src/integration/simulation/faults';
import { AMBIENT_CELSIUS, damageRate, strainOf, thermalConductance, type Strain } from '../../src/integration/simulation/strain';
import type { TranslatedComponent } from '../../src/integration/simulation/circuitTranslator';

const resistorSize = { width: 6.3, height: 2.5, depth: 2.5 };
const definition = { id: 'r', dimensions: resistorSize, pins: [{ id: '1' }, { id: '2' }] } as unknown as ComponentDefinition;
const translated = (ratings: Record<string, number>, modelId = 'resistor'): TranslatedComponent => ({ definition, binding: { kind: 'model', modelId, ratings } }) as unknown as TranslatedComponent;

describe('strain of a part', () => {
  it('warms up by its power over the surface and the leads', () => {
    const conductance = thermalConductance(resistorSize, 2);
    const strain = strainOf(translated({ maxPower: 0.25 }), { power: 0.25, pinCurrents: { a: 0.05, b: -0.05 }, pinVoltages: { a: 5, b: 0 } });
    expect(strain?.temperature).toBeCloseTo(AMBIENT_CELSIUS + 0.25 / conductance, 6);
    // A quarter watt resistor at its limit is clearly hot, but does not glow.
    expect(strain?.temperature).toBeGreaterThan(60);
    expect(strain?.temperature).toBeLessThan(170);
    expect(strain?.load).toMatchObject({ kind: 'power', ratio: 1 });
  });

  it('names the limit that is used most and ignores the power a source delivers', () => {
    const strain = strainOf(translated({ maxCurrent: 0.02, maxPower: 1 }), { power: -3, pinCurrents: { a: -0.1, b: 0.1 }, pinVoltages: { a: 0, b: 3 } });
    expect(strain?.power).toBe(0);
    expect(strain?.temperature).toBe(AMBIENT_CELSIUS);
    expect(strain?.load).toMatchObject({ kind: 'current', limit: 0.02 });
    expect(strain?.load?.ratio).toBeCloseTo(5, 9);
  });

  it('lets a part stand small overloads and none at all beyond them', () => {
    expect(damageRate(1.5, 'current')).toBe(0);
    expect(damageRate(3, 'power')).toBeGreaterThan(1);
    expect(damageRate(10, 'current')).toBeGreaterThan(20);
    expect(damageRate(1.3, 'voltage')).toBe(0);
    expect(damageRate(1.5, 'voltage')).toBeGreaterThan(1);
  });
});

const strained = (ratio: number, kind: 'current' | 'power' = 'current'): Strain => ({ power: 0, temperature: 25, toughness: 1, load: { kind, value: ratio * 0.02, limit: 0.02, ratio } });

describe('burning', () => {
  beforeEach(() => {
    repair();
    setExercise(null);
  });

  it('takes time, burns the weakest part only and opens it', () => {
    observeStrain({ d: strained(4), r: strained(2) }, 0);
    observeStrain({ d: strained(4), r: strained(2) }, 0.2);
    expect(damageStore.getState().burnt.size).toBe(0);
    observeStrain({ d: strained(4), r: strained(2) }, 0.4);
    expect([...damageStore.getState().burnt.keys()]).toEqual(['d']);
    expect(damageStore.getState().burnt.get('d')).toMatchObject({ kind: 'current', limit: 0.02, time: 0.4 });
    expect([...currentFaults().open]).toEqual(['d']);
  });

  it('does not count a pause as an overload and recovers from a short one', () => {
    observeStrain({ d: strained(3) }, 0);
    observeStrain({ d: strained(3) }, 60);
    expect(damageStore.getState().burnt.size).toBe(0);
    for (let time = 60.2; time < 63; time += 0.2) observeStrain({ d: strained(0.5) }, time);
    observeStrain({ d: strained(3) }, 63.2);
    observeStrain({ d: strained(3) }, 63.8);
    expect(damageStore.getState().burnt.size).toBe(0);
  });

  it('counts a state without a course in time as lasting, and gives new parts on request', () => {
    observeStrain({ d: strained(3) }, null);
    expect(damageStore.getState().burnt.has('d')).toBe(true);
    repair('d');
    expect(currentFaults()).toEqual(NO_FAULTS);
  });

  it('keeps the hidden faults of an exercise next to burnt parts', () => {
    setExercise({ open: new Set(['x']), shorted: new Set(), cut: new Set(['w']) });
    observeStrain({ d: strained(20) }, null);
    expect([...currentFaults().open].sort()).toEqual(['d', 'x']);
    expect([...currentFaults().cut]).toEqual(['w']);
  });
});

describe('faults in the circuit', () => {
  const pin = (componentId: string, pinId: string) => ({ componentId, pinId });
  const nets: Net[] = [
    { id: 'n1', name: 'VCC', pins: [pin('b', '+'), pin('r', '1'), pin('m', 'v')] },
    { id: 'n2', name: 'GND', pins: [pin('b', '-'), pin('r', '2')] },
  ] as Net[];
  const project = {
    components: ['b', 'r', 'm'].map((id) => ({ id, definitionId: id })),
    wires: [
      { id: 'w1', netId: 'n1', from: pin('b', '+'), to: pin('r', '1') },
      { id: 'w2', netId: 'n1', from: pin('r', '1'), to: pin('m', 'v') },
      { id: 'w3', netId: 'n2', from: pin('b', '-'), to: pin('r', '2') },
    ],
  } as unknown as Project;
  const circuit = { components: project.components, nets } as never as Parameters<typeof applyFaults>[0];
  const none = () => undefined;

  it('changes nothing without faults', () => {
    expect(applyFaults(circuit, NO_FAULTS, project, none)).toBe(circuit);
  });

  it('takes a dead part off its nets', () => {
    const faulty = applyFaults(circuit, { ...NO_FAULTS, open: new Set(['r']) }, project, none);
    expect(faulty.nets.flatMap((net) => net.pins).some((entry) => entry.componentId === 'r')).toBe(false);
    expect(nets[0]?.pins).toHaveLength(3);
  });

  it('joins the nets of a shorted part', () => {
    const faulty = applyFaults(circuit, { ...NO_FAULTS, shorted: new Set(['r']) }, project, none);
    expect(faulty.nets).toHaveLength(1);
    expect(faulty.nets[0]?.pins).toHaveLength(5);
  });

  it('splits a net where a wire of it is cut', () => {
    const faulty = applyFaults(circuit, { ...NO_FAULTS, cut: new Set(['w2']) }, project, none);
    const pieces = faulty.nets.filter((net) => net.id.startsWith('n1'));
    expect(pieces.map((net) => net.pins.map((entry) => entry.componentId))).toEqual([['b', 'r'], ['m']]);
  });
});

describe('the resistor that is proposed', () => {
  it('is the next value of the E12 series', () => {
    expect(nextE12(350)).toBe(390);
    expect(nextE12(390)).toBe(390);
    expect(nextE12(95)).toBe(100);
    expect(nextE12(0)).toBe(1);
  });
});
