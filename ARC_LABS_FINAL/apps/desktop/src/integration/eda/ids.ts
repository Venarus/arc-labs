import { createId } from '@notreda/core/src/core/ids';

/** Key of the data the schematic and PCB editors keep in the extensions of the project and of its components. */
export const EDA_MODULE_ID = '@notreda/pcb-schematic';

/**
 * Identifiers for objects the editors create (symbols, wires, tracks, components, nets): the
 * form of the core's identifiers with the class prefix the editors ask for, e.g. `track_3f2b…`.
 */
export function createEdaId(prefix: string): string {
  const safe = prefix.replace(/[^A-Za-z0-9]/g, '').slice(0, 16) || 'id';
  return `${safe}_${createId('id').slice(3)}`;
}
