/**
 * The open points between the schematic and the bench: connections that exist only in the
 * nets, components that wait for their place, and the mark that is cleared when they are moved.
 */
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import { describe, expect, it } from 'vitest';
import { EDA_MODULE_ID } from '../../apps/desktop/src/integration/eda/ids';
import { unplacedComponents, unresolvedConnections, withPlacementResolved } from '../../apps/desktop/src/integration/eda/unresolved';
import { buildReferenceCircuit } from '../support/circuits';
import { Lab } from '../support/lab';

describe('unresolved connections', () => {
  it('lists a logical connection until it is made physically', async () => {
    const lab = await Lab.create('Çözülmemiş bağlantı');
    lab.add('breadboard-half-400');
    lab.add('resistor-axial');
    lab.add('led-5mm');
    expect(unresolvedConnections(lab.project, lab.library.resolver)).toEqual([]);

    // Declared in the schematic: R1.2 — D1.anode.
    lab.wire('R1.2', 'D1.anode', 'logical');
    const open = unresolvedConnections(lab.project, lab.library.resolver);
    expect(open).toHaveLength(1);
    expect(lab.sameNet('R1.2', 'D1.anode')).toBe(true);

    // Made on the bench: both leads in the same breadboard strip.
    lab.plug('R1.2', 'BB1.a5');
    lab.plug('D1.anode', 'BB1.c5');
    expect(unresolvedConnections(lab.project, lab.library.resolver)).toEqual([]);
  });

  it('does not count a connection through another strip as made', async () => {
    const lab = await Lab.create('Yanlış şerit');
    lab.add('breadboard-half-400');
    lab.add('resistor-axial');
    lab.add('led-5mm');
    lab.wire('R1.2', 'D1.anode', 'logical');
    lab.plug('R1.2', 'BB1.a5');
    lab.plug('D1.anode', 'BB1.a6');
    expect(unresolvedConnections(lab.project, lab.library.resolver)).toHaveLength(1);
  });
});

describe('components that wait for their place', () => {
  const mark = (lab: Lab, reference: string, data: Record<string, unknown>): void => {
    lab.session.dispatch({ type: 'component/set-extension', componentId: lab.component(reference).id, key: EDA_MODULE_ID, value: data });
  };

  it('clears the mark in the same undo step when the component is moved', async () => {
    const lab = await buildReferenceCircuit();
    mark(lab, 'R1', { placement: 'unresolved', footprintId: 'r_axial_p10.16' });
    expect(unplacedComponents(lab.project).map((component) => component.reference)).toEqual(['R1']);

    const resistor = lab.component('R1');
    const move: ProjectCommand = { type: 'component/set-transform', componentId: resistor.id, transform: { position: { x: 5, y: 12, z: 3 }, rotation: { x: 0, y: 0, z: 0 } } };
    const command = withPlacementResolved(lab.project, move);
    expect(command.type).toBe('batch');
    const before = lab.project;
    lab.session.dispatch(command);

    expect(unplacedComponents(lab.project)).toEqual([]);
    expect(lab.component('R1').transform.position).toEqual({ x: 5, y: 12, z: 3 });
    // What the editors keep for the component besides the mark is untouched.
    expect(lab.component('R1').extensions?.[EDA_MODULE_ID]).toEqual({ footprintId: 'r_axial_p10.16' });
    // One step back restores position and mark together.
    lab.session.undo();
    expect(lab.project).toBe(before);
  });

  it('removes the extension entry when the mark was all it held', async () => {
    const lab = await buildReferenceCircuit();
    mark(lab, 'D1', { placement: 'unresolved' });
    const led = lab.component('D1');
    lab.session.dispatch(withPlacementResolved(lab.project, { type: 'component/set-transform', componentId: led.id, transform: led.transform }));
    expect(lab.component('D1').extensions?.[EDA_MODULE_ID]).toBeUndefined();
  });

  it('leaves every other command exactly as it is', async () => {
    const lab = await buildReferenceCircuit();
    mark(lab, 'R1', { placement: 'unresolved' });
    const led = lab.component('D1');
    const moveOther: ProjectCommand = { type: 'component/set-transform', componentId: led.id, transform: led.transform };
    expect(withPlacementResolved(lab.project, moveOther)).toBe(moveOther);
    const parameter: ProjectCommand = { type: 'component/set-parameter', componentId: lab.component('R1').id, parameterId: 'resistance', value: 470 };
    expect(withPlacementResolved(lab.project, parameter)).toBe(parameter);
    expect(withPlacementResolved(null, moveOther)).toBe(moveOther);
  });

  it('finds moved components inside a batch', async () => {
    const lab = await buildReferenceCircuit();
    mark(lab, 'R1', { placement: 'unresolved' });
    mark(lab, 'D1', { placement: 'unresolved' });
    const batch: ProjectCommand = {
      type: 'batch',
      label: 'move',
      commands: ['R1', 'D1'].map((reference) => ({ type: 'component/set-transform', componentId: lab.component(reference).id, transform: lab.component(reference).transform })),
    };
    const command = withPlacementResolved(lab.project, batch);
    expect(command.type === 'batch' && command.commands).toHaveLength(4);
    lab.session.dispatch(command);
    expect(unplacedComponents(lab.project)).toEqual([]);
  });
});
