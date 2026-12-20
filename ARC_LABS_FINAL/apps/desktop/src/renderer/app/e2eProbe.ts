/**
 * Probes into the mounted 3D view for the end-to-end tests (test builds only).
 *
 * The tests place components and draw wires with the real mouse. To aim the pointer at a pin
 * or at a position on the bench they need to know where that point is on the screen; the
 * engine's own projection answers that. Nothing here changes the scene or the project.
 *
 * Installed by the adapter of the 3D engine through `onViewportCreated`, and only when the
 * build is a test build: in the product build the call site is removed at compile time.
 */
import type { Engine3D } from '@notreda/engine3d';
import { Vector3 } from 'three';

interface PagePoint {
  x: number;
  y: number;
  visible: boolean;
}

export function installEngineProbe(engine: Engine3D): void {
  const container = (): DOMRect | null => document.querySelector('[data-testid="viewport"] .nl-viewport__engine')?.getBoundingClientRect() ?? null;
  const toPage = (position: { x: number; y: number; z: number }): PagePoint | null => {
    const rect = container();
    if (!rect) return null;
    const screen = engine.worldToViewport(position);
    return { x: rect.left + screen.x, y: rect.top + screen.y, visible: screen.visible };
  };
  const probe = {
    /** Page position of a pin of a placed component (millimetres in, CSS pixels out). */
    pinPage(componentId: string, pinId: string): PagePoint | null {
      const position = engine.getPinWorldPosition({ componentId, pinId });
      return position ? toPage(position) : null;
    },
    /** Page position of a point of the bench (world coordinates in millimetres). */
    worldPage: (position: { x: number; y: number; z: number }): PagePoint | null => toPage(position),
    /** Page position of the middle of a movable part of a component (a knob, a button cap), where it is right now. */
    partPage(componentId: string, node: string): PagePoint | null {
      const { scene } = engine.debug;
      const bounds = scene.getVisual(componentId)?.getNodeBounds(node);
      const pose = scene.poses.get(componentId);
      if (!bounds || !pose) return null;
      const centre = bounds.applyMatrix4(pose.matrix).getCenter(new Vector3());
      return toPage({ x: centre.x, y: centre.y, z: centre.z });
    },
    /** How a movable part or a screen of a component is drawn right now. */
    partState: (componentId: string, node: string) => engine.debug.scene.getVisual(componentId)?.inspectDynamicNode(node) ?? null,
    /** Text next to the pointer, as the user reads it. */
    hoverLabel: () => engine.getHoverLabel()?.text ?? null,
    state: () => ({
      tool: engine.getTool(),
      placing: engine.interaction.getPlacementDefinitionId(),
      operation: engine.interaction.getOperationKind(),
      cameraAnimating: engine.camera.isAnimating,
      suspended: engine.isRenderingSuspended(),
    }),
    stats: () => engine.getStats(),
    /** The engine itself, for tests that look at the scene (camera, wire geometry, pictures). */
    engine: () => engine,
  };
  Object.defineProperty(window, '__NOTREDA_ENGINE_PROBE__', { configurable: true, enumerable: false, writable: false, value: Object.freeze(probe) });
}
