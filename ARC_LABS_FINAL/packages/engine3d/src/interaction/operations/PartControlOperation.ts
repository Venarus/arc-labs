import type { Vector3 } from 'three';
import { clickedValue, controlValue, describeControlValue, draggedValue } from '../../components/partControls';
import type { ControlValue } from '../../components/partControls';
import type { ControlHit } from '../../engine/SceneController';
import type { MessageKey } from '../../locales/I18n';
import type { PartControl } from '../../shared/contract';
import { DRAG_THRESHOLD_PX } from '../types';
import type { InteractionContext, Operation, OperationHost, PointerInfo } from '../types';

/** The control of a node that a drag operates: a knob, a wiper, a selector. */
export function dragControlOf(controls: readonly PartControl[]): PartControl | null {
  return controls.find((control) => control.action === 'adjust') ?? controls.find((control) => control.action === 'cycle') ?? null;
}

/** The control of a node that a click operates: a button, a switch, or the next position of a selector. */
export function clickControlOf(controls: readonly PartControl[]): PartControl | null {
  return (
    controls.find((control) => control.action === 'momentary') ??
    controls.find((control) => control.action === 'toggle') ??
    controls.find((control) => control.action === 'cycle') ??
    null
  );
}

const HINT_KEYS: Readonly<Record<PartControl['action'], MessageKey>> = {
  momentary: 'hover.controlMomentary',
  toggle: 'hover.controlToggle',
  cycle: 'hover.controlCycle',
  adjust: 'hover.controlAdjust',
};

/** "Zaman tabanı: 2 ms/böl" - name and value of a control, with a hint how to operate it when asked for. */
export function controlText(ctx: InteractionContext, control: PartControl, value: ControlValue | undefined, withHint: boolean): string {
  const described =
    typeof value === 'boolean' ? ctx.i18n.t(value ? 'control.on' : 'control.off') : describeControlValue(control, value, ctx.i18n.locale);
  const label = control.label ?? control.property;
  const params = { label, value: described === null || control.action === 'momentary' ? '' : `: ${described}` };
  return ctx.i18n.t(withHint ? HINT_KEYS[control.action] : 'hover.controlValue', params);
}

/**
 * Operating a part of a component with the pointer: holding a button, flipping a switch, turning
 * a knob. The operation never moves the part itself. It asks the host to set the property the
 * part stands for; the part follows the project like everything else in the scene.
 *
 * A node with two controls (a shaft that is turned and pushed) is turned by a drag and pushed by
 * a click; there the push latches, because a drag must not push.
 */
export class PartControlOperation implements Operation {
  readonly kind = 'control' as const;
  readonly modal = false;
  finished = false;
  /** True once the pointer has moved far enough to count as a drag. */
  started = false;
  private readonly componentId: string;
  private readonly dragControl: PartControl | null;
  private readonly clickControl: PartControl | null;
  private readonly startValue: ControlValue | undefined;
  private readonly labelPosition: Vector3;
  /** The button is held down by this operation and has to be let go when it ends. */
  private holding = false;
  private lastValue: ControlValue | undefined;

  constructor(
    private readonly host: OperationHost,
    hit: ControlHit,
    private readonly startPointer: PointerInfo,
  ) {
    this.componentId = hit.componentId;
    this.dragControl = dragControlOf(hit.controls);
    this.clickControl = clickControlOf(hit.controls);
    this.labelPosition = hit.point.clone();
    this.startValue = this.dragControl ? this.read(this.dragControl) : undefined;
    this.lastValue = this.startValue;
    const click = this.clickControl;
    if (click && click.action === 'momentary' && !this.dragControl) {
      // A plain push button: down while the pointer is down.
      this.holding = this.commit(click, true);
    }
    host.ctx.setCursor(this.dragControl ? 'grabbing' : 'pointer');
  }

  private read(control: PartControl): ControlValue | undefined {
    const ctx = this.host.ctx;
    const component = ctx.getIndex().components.get(this.componentId);
    if (!component) {
      return undefined;
    }
    return controlValue(control, component, ctx.registry.get(component.definitionId));
  }

  private commit(control: PartControl, value: ControlValue): boolean {
    const ctx = this.host.ctx;
    if (!ctx.getIndex().components.has(this.componentId)) {
      return false;
    }
    ctx.emitBatch(
      'operateControl',
      [{ type: 'component.update', componentId: this.componentId, patch: { properties: { [control.property]: value } } }],
      { coalesceKey: `control:${this.componentId}:${control.property}` },
    );
    ctx.setHoverLabel({ text: controlText(ctx, control, value, false), position: this.labelPosition, tone: 'info' });
    return true;
  }

  pointerMove(pointer: PointerInfo): void {
    const control = this.dragControl;
    if (this.finished || !control) {
      return;
    }
    const dx = pointer.x - this.startPointer.x;
    const dy = pointer.y - this.startPointer.y;
    if (!this.started) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
        return;
      }
      this.started = true;
    }
    // To the right and upwards increases the value, as with a slider.
    const value = draggedValue(control, this.startValue, dx - dy);
    if (value !== undefined && value !== this.lastValue) {
      this.lastValue = value;
      this.commit(control, value);
    }
  }

  pointerUp(pointer: PointerInfo): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    const click = this.clickControl;
    if (this.holding && click) {
      this.holding = false;
      if (!pointer.shiftKey) {
        this.commit(click, false);
      }
    } else if (!this.started && click) {
      const current = this.read(click);
      // A push on a shaft that is also turned latches: the click presses it, the next one lets go.
      const value = click.action === 'momentary' ? current !== true : clickedValue(click, current, pointer.shiftKey);
      if (value !== undefined) {
        this.commit(click, value);
      }
    }
    this.host.ctx.setCursor('');
  }

  cancel(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    if (this.holding && this.clickControl) {
      this.holding = false;
      this.commit(this.clickControl, false);
    }
    this.host.ctx.setHoverLabel(null);
    this.host.ctx.setCursor('');
  }
}
