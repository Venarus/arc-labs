import { indexSheet, pinKey } from '@notreda/pcb-schematic';
import type { EdaService } from '../../integration/eda/service';

/**
 * What the schematic and PCB editors hold, for the end-to-end tests (test builds only): the
 * tests compare it with the project of the application to prove that both describe the same
 * components, pins and nets, and they use the positions to aim the mouse at symbols and pads.
 */
export function installEdaProbe(service: EdaService): void {
  const probe = {
    /** The project of the editors for the open document (a projection of the core document). */
    project: () => service.getState().project,
    notes: () => service.getState().notes,
    /** Identifiers of the footprints that are not on the board (a transfer parks new ones next to it). */
    offBoard: () => service.module.footprintsOffBoard(),
    /** Position of a pin on its schematic sheet, millimetres. */
    pinOnSheet(componentId: string, pinId: string): { x: number; y: number; sheetId: string } | null {
      const project = service.getState().project;
      if (!project) return null;
      for (const sheet of project.schematic.sheets) {
        const placed = indexSheet(sheet, service.module.symbols).pins.get(pinKey(componentId, pinId));
        if (placed) return { x: placed.x, y: placed.y, sheetId: sheet.id };
      }
      return null;
    },
  };
  Object.defineProperty(window, '__NOTREDA_EDA_PROBE__', { configurable: true, enumerable: false, writable: false, value: Object.freeze(probe) });
}
