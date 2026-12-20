/**
 * The schematic and PCB editors for tests: the application's own service around a real
 * instance of @notreda/pcb-schematic, hosted by the project session of a lab.
 */
import { indexSheet, pinKey, type PcbSchematicModule, type Project as EdaProject, type Vec2 } from '@notreda/pcb-schematic';
import { createEdaId } from '../../apps/desktop/src/integration/eda/ids';
import { EdaService, type HostSelection } from '../../apps/desktop/src/integration/eda/service';
import type { Lab } from './lab';

export interface EdaBench {
  service: EdaService;
  module: PcbSchematicModule;
  /** Warnings and refusals the service reported to the application. */
  notices: { severity: string; message: string; details?: string }[];
  selection: { current: HostSelection };
  /** The project the editors hold for the current document of the lab. */
  project(): EdaProject;
  /** Sheet position of a pin written as "R1.2". */
  pinAt(pin: string): Vec2;
  componentId(reference: string): string;
  dispose(): void;
}

export function createEdaBench(lab: Lab): EdaBench {
  const notices: EdaBench['notices'] = [];
  const selection: { current: HostSelection } = { current: null };
  const selectionListeners = new Set<() => void>();
  // The same list for the lifetime of the bench, like the library store of the application.
  const definitions = [...lab.library.definitions.values()];
  const service = new EdaService({
    getDocument: () => lab.session.getDocument(),
    subscribe: (listener) => lab.session.subscribe(listener),
    dispatch: (command) => lab.session.dispatch(command),
    undo: () => lab.session.undo(),
    redo: () => lab.session.redo(),
    history: () => ({ canUndo: lab.session.getState().canUndo, canRedo: lab.session.getState().canRedo }),
    resolve: (definitionId) => lab.library.resolver(definitionId),
    definitions: () => definitions,
    footprint: (footprintId) => lab.library.footprints.get(footprintId),
    createId: createEdaId,
    locale: () => 'tr',
    getSelection: () => selection.current,
    setSelection: (next) => {
      selection.current = next;
      for (const listener of [...selectionListeners]) listener();
    },
    subscribeSelection: (listener) => {
      selectionListeners.add(listener);
      return () => selectionListeners.delete(listener);
    },
    notify: (notice) => notices.push(notice),
  });
  const release = service.retain();
  const project = (): EdaProject => {
    const current = service.sync();
    if (!current) throw new Error('The editors hold no project');
    return current;
  };
  return {
    service,
    module: service.module,
    notices,
    selection,
    project,
    componentId: (reference) => lab.component(reference).id,
    pinAt(pin) {
      const [reference, pinId] = pin.split('.') as [string, string];
      const componentId = lab.component(reference).id;
      for (const sheet of project().schematic.sheets) {
        const placed = indexSheet(sheet, service.module.symbols).pins.get(pinKey(componentId, pinId));
        if (placed) return { x: placed.x, y: placed.y };
      }
      throw new Error(`Pin ${pin} is not drawn`);
    },
    dispose() {
      release();
      service.dispose();
    },
  };
}
