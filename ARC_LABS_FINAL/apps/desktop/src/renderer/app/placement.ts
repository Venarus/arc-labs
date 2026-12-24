/** Puts components of the library on the bench: one at the pointer, or the parts a circuit usually starts with. */
import { createComponentInstance } from '@notreda/core/src/core/project/factory';
import type { ProjectCommand } from '@notreda/core/src/core/project/commands';
import type { ComponentDefinition, Vec3 } from '@notreda/shared';
import { dispatchSafely } from './actions';
import { requestPlacement, session, setSelection, viewportBus } from './services';
import { libraryStore } from './stores';

/**
 * Adds a library component to the project. When the 3D engine offers
 * interactive placement it takes over; otherwise the component is put on the
 * next free position of a coarse grid so it can be edited through its properties.
 */
export function addToProject(definition: ComponentDefinition): void {
  const document = session.getDocument();
  if (!document) return;
  if (requestPlacement(definition.id)) return;
  const pitch = document.settings.grid.size * 10;
  const component = createComponentInstance(document, definition, {
    position: { x: (document.components.length % 8) * pitch, y: 0, z: Math.floor(document.components.length / 8) * pitch },
    rotation: { x: 0, y: 0, z: 0 },
  });
  if (dispatchSafely(() => session.dispatch({ type: 'component/add', component, definition }))) {
    setSelection({ kind: 'component', id: component.id });
  }
}

/** What the start card of an empty bench offers, placed as the circuits of the library place it (mm). */
const STARTERS = {
  breadboard: [{ definitionId: 'breadboard-half-400', position: { x: 0, y: 0, z: 0 } }],
  arduino: [
    { definitionId: 'breadboard-half-400', position: { x: 0, y: 0, z: 0 } },
    { definitionId: 'board-arduino-uno-r3', position: { x: -96.52, y: -0.2, z: 5.08 } },
  ],
} as const satisfies Record<string, readonly { definitionId: string; position: Vec3 }[]>;
export type Starter = keyof typeof STARTERS;

/** Puts the parts of a starter on the bench in one undo step. False when the library does not have them. */
export function placeStarter(starter: Starter): boolean {
  const document = session.getDocument();
  if (!document) return false;
  const library = libraryStore.getState().byId;
  const commands: ProjectCommand[] = [];
  for (const { definitionId, position } of STARTERS[starter]) {
    const definition = library.get(definitionId);
    if (!definition) return false;
    commands.push({ type: 'component/add', component: createComponentInstance(document, definition, { position: { ...position }, rotation: { x: 0, y: 0, z: 0 } }), definition });
  }
  if (!dispatchSafely(() => session.dispatch({ type: 'batch', label: 'component/add', commands }))) return false;
  // The view shows the new parts once it has built them.
  window.setTimeout(() => viewportBus.emit({ type: 'fit' }), 350);
  return true;
}
