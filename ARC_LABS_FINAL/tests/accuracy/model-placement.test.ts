/**
 * 3D models on PCB footprints.
 *
 * The GLB models of the component library and the footprints of the PCB editor come from two
 * different sources. For every part the library binds to a footprint, the pins of the model
 * (positions from the library metadata, validated against the GLB) are brought onto the pads
 * of the footprint by a rotation in steps of 90° and a shift. This test measures how well that
 * works for the whole library: a model is only shown on the board when its pins really sit on
 * the pads (within 0.8 mm), otherwise the board shows the bare footprint.
 */
import { readPcbSchematicExtension } from '@notreda/components';
import { createDefaultFootprintLibrary } from '@notreda/pcb-schematic';
import { afterAll, describe, expect, it } from 'vitest';
import { createEdaPart } from '../../apps/desktop/src/integration/eda/library';
import { ALIGNMENT_TOLERANCE_MM, computeModelPlacement } from '../../apps/desktop/src/integration/eda/modelPlacement';
import { loadLibrary } from '../support/library';
import { createRecorder } from '../support/record';

const recorder = createRecorder('model-placement', '3D models on PCB footprints: pins of the model on the pads of the footprint');
afterAll(() => recorder.flush());

describe('placement of the library models on their footprints', () => {
  it('puts the pins of every aligned model onto the pads of its footprint', async () => {
    const library = await loadLibrary();
    const footprints = createDefaultFootprintLibrary();
    const outcome = { aligned: [] as string[], approximate: [] as string[], centred: [] as string[] };
    let worst = 0;

    for (const definition of library.definitions.values()) {
      const binding = readPcbSchematicExtension(definition);
      if (!binding?.footprintId) continue;
      const footprint = footprints.get(binding.footprintId);
      expect(footprint, `${definition.id}: footprint ${binding.footprintId}`).toBeDefined();
      if (!footprint) continue;
      const part = createEdaPart(definition);
      const placement = computeModelPlacement(part.core, part.definition, footprint);
      outcome[placement.quality].push(definition.id);

      // The rotation is a quarter turn about the vertical axis and nothing else.
      expect(placement.rotation.x).toBe(0);
      expect(placement.rotation.z).toBe(0);
      expect(Math.abs(placement.rotation.y) % 90).toBe(0);
      if (placement.quality !== 'aligned') continue;
      expect(placement.matchedPads, definition.id).toBeGreaterThanOrEqual(2);
      worst = Math.max(worst, placement.errorMm);
      recorder.check({
        circuit: `${definition.id} on ${binding.footprintId} (${placement.matchedPads} pads)`,
        quantity: 'RMS distance between model pins and pads',
        unit: 'mm',
        reference: 'pins on pads: 0 mm',
        expected: 0,
        actual: placement.errorMm,
        tolerance: ALIGNMENT_TOLERANCE_MM,
        absolute: true,
      });
    }

    const bound = outcome.aligned.length + outcome.approximate.length + outcome.centred.length;
    expect(bound).toBe(67);
    // Most models fit their footprint; the others are listed so that the report can name them.
    expect(outcome.aligned.length).toBeGreaterThanOrEqual(58);
    // The SIP-9 resistor network stands with all nine leads on its pads.
    expect(outcome.aligned).toContain('resistor-network-sip9');
    expect(worst).toBeLessThan(ALIGNMENT_TOLERANCE_MM);
    recorder.check({ circuit: 'Whole library', quantity: 'models that sit on their footprint', unit: 'count', reference: 'bound footprints: 67', expected: 67, actual: outcome.aligned.length, tolerance: 9, absolute: true });
    // Kept in the log of the test run for the reports.
    console.info(`[model-placement] aligned ${outcome.aligned.length}/${bound}, worst RMS ${worst.toFixed(3)} mm; not aligned: ${[...outcome.approximate, ...outcome.centred].join(', ') || 'none'}`);
  });
});
