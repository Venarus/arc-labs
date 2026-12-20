/**
 * The capability indicators of the library panel, computed for the whole library from the
 * support matrix the build generates.
 */
import { readLibraryExtension } from '@notreda/components';
import type { ComponentDefinition } from '@notreda/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { CAPABILITY_IDS, describeCapabilities, hasCapability, type CapabilityId } from '../../apps/desktop/src/integration/components/capabilities';
import { loadLibrary, type TestLibrary } from '../support/library';

describe('capability indicators of the component library', () => {
  let library: TestLibrary;
  let definitions: ComponentDefinition[];
  beforeAll(async () => {
    library = await loadLibrary();
    definitions = [...library.definitions.values()];
  });

  const roleOf = (definition: ComponentDefinition): 'part' | 'prototyping' => readLibraryExtension(definition)?.role ?? 'part';
  const capabilitiesOf = (definition: ComponentDefinition) => describeCapabilities(library.support.get(definition.id), roleOf(definition));

  it('describes every component of the library with the four indicators', () => {
    expect(definitions).toHaveLength(103);
    for (const definition of definitions) {
      expect(capabilitiesOf(definition).map((entry) => entry.id), definition.id).toEqual([...CAPABILITY_IDS]);
    }
  });

  it('counts what the library offers for each workspace', () => {
    const count = (id: CapabilityId, level?: 'full' | 'partial'): number =>
      definitions.filter((definition) => {
        const entry = capabilitiesOf(definition).find((candidate) => candidate.id === id);
        return entry !== undefined && (level ? entry.level === level : entry.level !== 'none');
      }).length;
    // Every component has a validated 3D model.
    expect(count('model3d', 'full')).toBe(103);
    // 79 validated simulation models; one experimental model and eight conductors (breadboards, jumper wires, header, battery holder).
    expect(count('simulation', 'full')).toBe(79);
    expect(count('simulation', 'partial')).toBe(9);
    // Schematic: 65 drawn symbols; 17 unverified ones and 14 generated block symbols count as restricted.
    expect(count('schematic', 'full')).toBe(65);
    expect(count('schematic', 'partial')).toBe(31);
    // PCB: 48 verified footprints, 19 usable with a restriction (a compatible pattern, an unverified one, wire pads).
    expect(count('pcb', 'full')).toBe(48);
    expect(count('pcb', 'partial')).toBe(19);
  });

  it('never offers prototyping aids for the schematic or the board', () => {
    const prototyping = definitions.filter((definition) => roleOf(definition) === 'prototyping');
    expect(prototyping.map((definition) => definition.id).sort()).toEqual(
      ['breadboard-full-830', 'breadboard-half-400', 'breadboard-mini-170', 'jumper-wire-ff', 'jumper-wire-mf', 'jumper-wire-mm', 'pin-header-1x40'].sort(),
    );
    for (const definition of prototyping) {
      const support = library.support.get(definition.id);
      expect(hasCapability(support, 'prototyping', 'schematic'), definition.id).toBe(false);
      expect(hasCapability(support, 'prototyping', 'pcb'), definition.id).toBe(false);
      expect(hasCapability(support, 'prototyping', 'model3d'), definition.id).toBe(true);
    }
  });

  it('shows nothing rather than guessing when the support matrix is missing', () => {
    expect(describeCapabilities(undefined, 'part')).toEqual([]);
    expect(hasCapability(undefined, 'part', 'simulation')).toBe(false);
  });
});
