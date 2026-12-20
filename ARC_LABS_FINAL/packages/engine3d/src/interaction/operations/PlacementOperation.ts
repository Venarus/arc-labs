import { Matrix4, Ray, Vector3 } from 'three';
import type { ResolvedDefinition } from '../../components/resolvedDefinition';
import { nextDesignator } from '../../integration/projectDocument';
import type { GhostVisual } from '../../rendering/GhostVisual';
import type { Marker } from '../../rendering/MarkerLayer';
import type { ComponentInstance } from '../../shared/contract';
import { isEngineError } from '../../shared/errors';
import { decomposeTransform } from '../../shared/math';
import type { PlacementMember, PlacementResult } from '../placementResolver';
import type { KeyInfo, Operation, OperationHost, PointerInfo } from '../types';

const VIRTUAL_ID = '\u0000placement';
const UP = new Vector3(0, 1, 0);
const MAX_HEIGHT_REFINEMENTS = 2;
const HEIGHT_TOLERANCE_MM = 0.01;

/**
 * Placing a new component ("Bileşen Ekle").
 *
 * A translucent preview follows the pointer and shows where the component would end up:
 * seated in sockets (with markers on the target connection points), resting on the bench, or
 * blocked by a collision (red). A click places it; Escape or a secondary click cancels.
 * The origin of the preview stays under the pointer at the height at which the component
 * comes to rest, so pointing at a breadboard hole in a perspective view targets that hole.
 * Holding Shift while clicking keeps the tool active for placing several copies.
 *
 * Until the user turns the preview (R), it also turns by a quarter turn on its own where that is
 * the only way to seat the component without joining its pins through the host: an IC is put
 * across the centre channel of a breadboard, whichever way its model and the board lie.
 */
export class PlacementOperation implements Operation {
  readonly kind = 'placement' as const;
  readonly modal = true;
  finished = false;
  private ghost: GhostVisual | null = null;
  private result: PlacementResult | null = null;
  private rotation = 0;
  /** The user has not chosen a heading: the preview may turn by a quarter turn to seat cleanly. */
  private turnFreely = true;
  /** Height of the horizontal plane on which the pointer is tracked (origin height of the preview). */
  private planeHeight = 0;
  private lastPointer: PointerInfo | null = null;
  private readonly ray = new Ray();
  private readonly hit = new Vector3();
  private readonly member: PlacementMember;

  constructor(
    private readonly host: OperationHost,
    private readonly definition: ResolvedDefinition,
  ) {
    this.member = { id: VIRTUAL_ID, definition, startMatrix: new Matrix4(), isRoot: true };
    const scene = host.ctx.scene;
    this.ghost = scene.createGhost(definition.id);
    if (!this.ghost) {
      scene
        .preloadAsset(definition)
        .then(() => {
          if (this.finished) {
            return;
          }
          this.ghost = scene.createGhost(definition.id);
          if (this.lastPointer) {
            this.pointerMove(this.lastPointer);
          } else {
            this.ghost?.setVisible(false);
          }
          host.ctx.requestRender();
        })
        .catch((error: unknown) => {
          if (this.finished) {
            return;
          }
          if (isEngineError(error)) {
            host.ctx.notify('error', `error.${error.code}`, error.params, error.code);
          }
          this.cancel();
        });
    } else {
      this.ghost.setVisible(false);
    }
    host.ctx.setCursor('copy');
  }

  get definitionId(): string {
    return this.definition.id;
  }

  /** Turns the preview by a multiple of the definition's rotation step. */
  rotateBy(degrees: number): void {
    // The user turns what the preview shows: a quarter turn it made on its own becomes the heading.
    const shown = this.rotation + (this.result?.quarterTurns ?? 0) * 90;
    this.rotation = (shown + degrees) % 360;
    this.turnFreely = false;
    this.member.startMatrix.makeRotationY((this.rotation * Math.PI) / 180);
    if (this.lastPointer) {
      this.pointerMove(this.lastPointer);
    }
  }

  pointerMove(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    this.lastPointer = pointer;
    const ctx = this.host.ctx;
    ctx.picker.rayFromNdc(pointer.ndcX, pointer.ndcY, this.ray);
    // The resting height depends on what is under the pointer (bench or a host), and what is
    // under the pointer depends on the height: a few passes settle this.
    for (let pass = 0; pass <= MAX_HEIGHT_REFINEMENTS; pass += 1) {
      if (!ctx.picker.pickHorizontalPlane(this.ray, this.planeHeight, this.hit)) {
        if (this.planeHeight === 0) {
          return;
        }
        this.planeHeight = 0;
        continue;
      }
      this.resolveAt(this.hit.x, this.hit.z, pointer.altKey);
      const matrix = this.result?.matrices.get(VIRTUAL_ID);
      const height = matrix ? (matrix.elements[13] as number) : 0;
      if (Math.abs(height - this.planeHeight) < HEIGHT_TOLERANCE_MM) {
        break;
      }
      this.planeHeight = height;
    }
  }

  /**
   * Places the component at a world position without pointer input.
   * Returns the new instance ID or null when the placement is not possible.
   */
  placeAtWorld(x: number, z: number, rotationDegrees: number | 'auto'): string | null {
    if (this.finished) {
      return null;
    }
    // A heading the caller names is taken as it is; 'auto' leaves the choice to the resolver.
    this.turnFreely = rotationDegrees === 'auto';
    this.rotation = rotationDegrees === 'auto' ? 0 : rotationDegrees % 360;
    this.member.startMatrix.makeRotationY((this.rotation * Math.PI) / 180);
    this.resolveAt(x, z, false);
    return this.commit(false);
  }

  private resolveAt(x: number, z: number, free: boolean): void {
    const ctx = this.host.ctx;
    this.result = ctx.resolver.resolve({
      members: [this.member],
      primaryId: VIRTUAL_ID,
      desired: new Matrix4().makeTranslation(x, 0, z),
      snapPins: ctx.settings.pinSnap && !free,
      alignToHost: true,
      quarterTurns: this.turnFreely,
      gridStep: ctx.settings.gridSnap && !free ? ctx.settings.gridSize : null,
      settle: true,
    });
    const matrix = this.result.matrices.get(VIRTUAL_ID);
    if (this.ghost && matrix) {
      this.ghost.setVisible(true);
      this.ghost.setMatrix(matrix);
      this.ghost.setValid(this.result.valid);
    }
    const markers: Marker[] = [];
    for (const contact of this.result.contacts) {
      const position = ctx.poses.pinWorldPosition(contact.target);
      if (position) {
        markers.push({ position, normal: UP, tone: 'ok', shape: 'ring', radiusPx: 7, minRadius: 1.25 });
      }
    }
    this.host.setMarkers('snap', markers);
    ctx.requestRender();
  }

  pointerDown(pointer: PointerInfo): void {
    if (this.finished || pointer.button !== 0) {
      return;
    }
    this.pointerMove(pointer);
    this.commit(pointer.shiftKey);
  }

  pointerUp(_pointer: PointerInfo): void {
    // Placement happens on pointer down; nothing to do here.
  }

  /** Places the component at the previewed position. Returns the new instance ID or null. */
  commit(keepPlacing = false): string | null {
    const ctx = this.host.ctx;
    const result = this.result;
    if (this.finished || !result) {
      return null;
    }
    if (!result.valid) {
      if (result.problem) {
        const params: Record<string, string | number> = { ...result.problem.params };
        const definition = this.definition.definition;
        params.componentId = definition.names?.[ctx.i18n.locale] ?? definition.name;
        const other = params.otherId;
        if (typeof other === 'string') {
          params.otherId = ctx.getIndex().components.get(other)?.name ?? other;
        }
        ctx.notify('warning', `error.${result.problem.code}`, params, result.problem.code);
      }
      return null;
    }
    const matrix = result.matrices.get(VIRTUAL_ID);
    if (!matrix) {
      return null;
    }
    const definition = this.definition.definition;
    const id = ctx.idFactory('cmp');
    const component: ComponentInstance = {
      id,
      definitionId: definition.id,
      name: nextDesignator(ctx.getProject(), definition.designatorPrefix ?? 'X'),
      transform: decomposeTransform(matrix),
    };
    if (definition.defaultProperties) {
      component.properties = { ...definition.defaultProperties };
    }
    if (result.contacts.length > 0) {
      component.contacts = result.contacts.map((contact) => ({ pinId: contact.pin.pinId, target: contact.target }));
    }
    const applied = ctx.emitBatch('addComponent', [{ type: 'component.add', component }]);
    if (!applied) {
      return null;
    }
    if (keepPlacing) {
      this.result = null;
      if (this.lastPointer) {
        this.pointerMove(this.lastPointer);
      }
    } else {
      this.host.setSelection({ components: [id], wires: [] });
      this.cancel();
    }
    return id;
  }

  keyDown(key: KeyInfo): boolean {
    if (key.key === 'Escape') {
      this.cancel();
      return true;
    }
    if (key.key === 'r' || key.key === 'R') {
      // Same direction as rotating a placed component: R is clockwise seen from above.
      const step = this.definition.definition.placement.rotationStep ?? 90;
      this.rotateBy(key.shiftKey ? step : -step);
      return true;
    }
    return false;
  }

  contextClick(): boolean {
    this.cancel();
    return true;
  }

  /** Hides the preview while the pointer is outside the viewport. */
  hide(): void {
    this.ghost?.setVisible(false);
    this.host.setMarkers('snap', []);
    this.host.ctx.requestRender();
  }

  cancel(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.ghost?.dispose();
    this.ghost = null;
    this.host.setMarkers('snap', []);
    this.host.ctx.setCursor('');
    this.host.ctx.requestRender();
  }
}
