/**
 * A component without an assigned footprint waits for a decision. The plan says which footprint
 * suits it and lists what else may be chosen.
 */
import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { computeSyncPlan, type SyncChange } from '../src/pcb/sync';
import { updateComponent } from '../src/schematic/operations';

type Decision = Extract<SyncChange, { type: 'decision_required' }>;

function decisionsOf(b: ProjectBuilder): Record<string, Decision> {
  const plan = computeSyncPlan(b.project, b.pcbContext);
  return Object.fromEntries(plan.changes.filter((change): change is Decision => change.type === 'decision_required').map((change) => [change.reference, change]));
}

describe('footprint decisions of a schematic -> PCB update', () => {
  it('recommends the connector an off-board part is wired through and offers connectors only', () => {
    const b = new ProjectBuilder('Kart dışı parçalar', { idNamespace: 'dec' });
    b.place('battery', 'BT1', 40, 40);
    b.place('dc_motor', 'M1', 80, 40);
    b.place('switch_spst', 'SW1', 120, 40);
    b.place('potentiometer', 'RV1', 160, 40);
    b.place('resistor', 'R1', 200, 40);
    const decisions = decisionsOf(b);
    // The resistor has its package: it needs no decision.
    expect(Object.keys(decisions).sort()).toEqual(['BT1', 'M1', 'RV1', 'SW1']);

    // Supplies and loads end in screw terminals, everything else in a pin header.
    expect(decisions.BT1).toMatchObject({ reason: 'no_physical_package', recommended: 'screw_terminal_1x02_p5.08' });
    expect(decisions.M1).toMatchObject({ reason: 'no_physical_package', recommended: 'screw_terminal_1x02_p5.08' });
    expect(decisions.SW1).toMatchObject({ reason: 'no_physical_package', recommended: 'pinheader_1x02' });
    expect(decisions.RV1).toMatchObject({ reason: 'no_physical_package', recommended: 'pinheader_1x03' });

    // The recommended footprint is listed first; land patterns of other parts are not offered.
    expect(decisions.BT1!.suggestions).toEqual(['screw_terminal_1x02_p5.08', 'pinheader_1x02']);
    expect(decisions.SW1!.suggestions).toEqual(['pinheader_1x02', 'screw_terminal_1x02_p5.08']);
    expect(decisions.RV1!.suggestions).toEqual(['pinheader_1x03', 'screw_terminal_1x03_p5.08']);
    for (const decision of Object.values(decisions)) {
      expect(decision.suggestions.every((id) => b.footprints.has(id))).toBe(true);
    }
  });

  it('recommends the own package of a part whose footprint assignment was removed', () => {
    const b = new ProjectBuilder('Atama kaldırıldı', { idNamespace: 'own' });
    b.place('resistor', 'R1', 40, 40);
    b.place('led', 'D1', 80, 40);
    b.apply(updateComponent(b.project, b.schematicContext, { componentId: b.component('R1').id, changes: { footprintId: null } }));
    const decisions = decisionsOf(b);
    expect(Object.keys(decisions)).toEqual(['R1']);
    const own = b.symbols.getComponentDefinition('resistor')!.defaultFootprintId!;
    expect(decisions.R1).toMatchObject({ reason: 'no_footprint', recommended: own });
    expect(decisions.R1!.suggestions[0]).toBe(own);
    // Here every pin-compatible footprint may be chosen: the part does have a package.
    expect(decisions.R1!.suggestions.length).toBeGreaterThan(3);
  });

  it('names a footprint of the library for a part that carries an unknown one', () => {
    const b = new ProjectBuilder('Bilinmeyen ayak izi', { idNamespace: 'unk' });
    b.place('led', 'D1', 40, 40, { footprintId: 'led_9mm_does_not_exist' });
    const decisions = decisionsOf(b);
    expect(decisions.D1).toMatchObject({ reason: 'unknown_footprint' });
    expect(decisions.D1!.recommended).toBe(b.symbols.getComponentDefinition('led')!.footprintIds![0]);
  });
});
