import type { ComponentInstance, ComponentVisualState, PartControl } from '../shared/contract';
import type { ResolvedDefinition } from './resolvedDefinition';

/**
 * Parts of a model the user operates with the pointer: where a property puts the part, and
 * which value a click or a drag asks for.
 *
 * Everything here is arithmetic on the declaration of the control (`PartControl`). The engine
 * knows neither what a property means electrically nor what the simulation does with it; it
 * moves the part, and the host stores the value.
 */

export type ControlValue = string | number | boolean;

/** Drag distance in CSS pixels that takes an adjustable control through its whole range. */
export const ADJUST_FULL_RANGE_PX = 220;
/** Drag distance in CSS pixels between two positions of a selector. */
export const CYCLE_STEP_PX = 26;

const isValue = (value: unknown): value is ControlValue =>
  typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));

/** The value a control has for a component: its property, or the default of the definition. */
export function controlValue(
  control: PartControl,
  component: Pick<ComponentInstance, 'properties'>,
  definition: ResolvedDefinition | undefined,
): ControlValue | undefined {
  const own = component.properties?.[control.property];
  if (isValue(own)) {
    return own;
  }
  const fallback = definition?.definition.defaultProperties?.[control.property];
  return isValue(fallback) ? fallback : undefined;
}

/** Index of a value among the options of a control. Numbers and their text form are the same option. */
export function optionIndex(control: PartControl, value: ControlValue | undefined): number {
  const options = control.options ?? [];
  if (value === undefined) {
    return -1;
  }
  const exact = options.indexOf(value);
  if (exact >= 0) {
    return exact;
  }
  const text = String(value);
  return options.findIndex((option) => String(option) === text);
}

/** Position of the value between the two ends of the control, 0 .. 1, or null when it has none. */
export function controlFraction(control: PartControl, value: ControlValue | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  if (control.options && control.options.length > 0) {
    const index = optionIndex(control, value);
    if (index < 0) {
      return null;
    }
    return control.options.length > 1 ? index / (control.options.length - 1) : 0;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (typeof value !== 'number') {
    return null;
  }
  const { min, max } = control;
  if (min !== undefined && max !== undefined && max > min) {
    return Math.min(1, Math.max(0, (value - min) / (max - min)));
  }
  return value >= 0 && value <= 1 ? value : null;
}

/** Channel values that put the controls of a component where its properties say. */
export function controlChannels(
  component: Pick<ComponentInstance, 'properties'>,
  definition: ResolvedDefinition | undefined,
): Record<string, number> | null {
  const controls = definition?.controls;
  if (!controls || controls.length === 0) {
    return null;
  }
  let channels: Record<string, number> | null = null;
  for (const control of controls) {
    if (control.channel === undefined) {
      continue;
    }
    const fraction = controlFraction(control, controlValue(control, component, definition));
    if (fraction === null) {
      continue;
    }
    const from = control.from ?? 0;
    const to = control.to ?? 1;
    channels ??= {};
    channels[control.channel] = from + (to - from) * fraction;
  }
  return channels;
}

const COLOUR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** Colours the properties of a component give to the nodes of its `color` bindings, by channel. */
export function propertyTints(
  component: Pick<ComponentInstance, 'properties'>,
  definition: ResolvedDefinition | undefined,
): Record<string, string> | null {
  let tints: Record<string, string> | null = null;
  for (const binding of definition?.definition.visualBindings ?? []) {
    if (binding.kind !== 'color') {
      continue;
    }
    const value = component.properties?.[binding.channel];
    const standard = definition?.definition.defaultProperties?.[binding.channel];
    if (typeof value !== 'string' || !COLOUR_PATTERN.test(value)) {
      continue;
    }
    // A part in the colour its model was made for keeps the material of the model, and with it
    // its place in the shared instancing pools; only a part that was given another colour is painted.
    if (typeof standard === 'string' && standard.toLowerCase() === value.toLowerCase()) {
      continue;
    }
    tints ??= {};
    tints[binding.channel] = value.toLowerCase();
  }
  return tints;
}

/** What the properties of a component contribute to its picture: positions of controls and colours. */
export interface PropertyState {
  channels: Record<string, number> | null;
  tints: Record<string, string> | null;
}

export function propertyState(component: Pick<ComponentInstance, 'properties'>, definition: ResolvedDefinition | undefined): PropertyState | null {
  const channels = controlChannels(component, definition);
  const tints = propertyTints(component, definition);
  return channels || tints ? { channels, tints } : null;
}

export function samePropertyState(a: PropertyState | null | undefined, b: PropertyState | null | undefined): boolean {
  const same = (left: Record<string, number | string> | null, right: Record<string, number | string> | null): boolean => {
    if (left === null || right === null) {
      return left === right;
    }
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
  };
  if (!a || !b) {
    return !a && !b;
  }
  return same(a.channels, b.channels) && same(a.tints, b.tints);
}

/**
 * The state a component is drawn with: what the simulation reported, with the controls where the
 * properties put them. For the channel of a control the property wins: the user has just set it,
 * and a result of the simulation can only repeat the value it was run with - a knob must not
 * jump back while the next result is on its way. Parts the circuit moves (the horn of a servo,
 * the shaft of a motor) are no controls and follow the simulation alone.
 */
export function mergeVisualState(
  channels: Record<string, number> | null,
  simulated: ComponentVisualState | null | undefined,
  tints: Record<string, string> | null = null,
): ComponentVisualState | null {
  if (!channels && !tints) {
    return simulated ?? null;
  }
  const state: ComponentVisualState = { ...simulated };
  if (channels) {
    state.channels = { ...simulated?.channels, ...channels };
  }
  if (tints) {
    state.tints = tints;
  }
  return state;
}

/** The value a click asks for. `backwards` turns a selector the other way. */
export function clickedValue(control: PartControl, current: ControlValue | undefined, backwards = false): ControlValue | undefined {
  const options = control.options;
  switch (control.action) {
    case 'toggle':
    case 'cycle': {
      if (options && options.length > 0) {
        const index = optionIndex(control, current);
        const count = options.length;
        const next = index < 0 ? 0 : (index + (backwards ? count - 1 : 1)) % count;
        return options[next];
      }
      return current !== true;
    }
    default:
      return undefined;
  }
}

function quantise(control: PartControl, value: number): number {
  const min = control.min ?? 0;
  const max = control.max ?? 1;
  const step = control.step !== undefined && control.step > 0 ? control.step : (max - min) / 200;
  const steps = Math.round((value - min) / step);
  // Rounded to the step grid, then cleaned of the binary noise of the multiplication.
  const snapped = Number((min + steps * step).toPrecision(12));
  return Math.min(max, Math.max(min, snapped));
}

/**
 * The value a drag asks for, from the value the control had when the drag began and the distance
 * the pointer has travelled since (to the right and upwards counts as positive).
 */
export function draggedValue(control: PartControl, start: ControlValue | undefined, distancePx: number): ControlValue | undefined {
  if (control.action === 'cycle' && control.options && control.options.length > 0) {
    const count = control.options.length;
    const index = Math.max(0, optionIndex(control, start));
    const moved = Math.trunc(distancePx / CYCLE_STEP_PX);
    return control.options[Math.min(count - 1, Math.max(0, index + moved))];
  }
  if (control.action !== 'adjust') {
    return undefined;
  }
  const min = control.min ?? 0;
  const max = control.max ?? 1;
  if (!(max > min)) {
    return undefined;
  }
  const origin = typeof start === 'number' ? start : min;
  let value = origin + (distancePx / ADJUST_FULL_RANGE_PX) * (max - min);
  if (control.wrap) {
    const span = max - min;
    value = min + ((((value - min) % span) + span) % span);
  }
  return quantise(control, value);
}

function formatNumber(value: number, locale: string): string {
  const magnitude = Math.abs(value);
  const digits = magnitude >= 100 ? 0 : magnitude >= 10 ? 1 : magnitude >= 1 ? 2 : 3;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value);
}

/** Units that are written with SI prefixes ("15 pF", "4,7 kΩ"). */
const PREFIXED_UNITS = new Set(['V', 'A', 'Ω', 'F', 'H', 'Hz', 's', 'W']);
const SI_PREFIXES: ReadonlyArray<readonly [number, string]> = [
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
  [1e-3, 'm'],
  [1e-6, 'µ'],
  [1e-9, 'n'],
  [1e-12, 'p'],
];

function formatQuantity(value: number, unit: string, locale: string): string {
  if (!PREFIXED_UNITS.has(unit) || value === 0) {
    return `${formatNumber(value, locale)} ${unit}`;
  }
  const magnitude = Math.abs(value);
  const [scale, prefix] = SI_PREFIXES.find(([factor]) => magnitude >= factor * 0.9995) ?? (SI_PREFIXES[SI_PREFIXES.length - 1] as readonly [number, string]);
  // Four significant digits are more than a control can be set to by hand.
  return `${formatNumber(Number((value / scale).toPrecision(4)), locale)} ${prefix}${unit}`;
}

/** The value of a control as text: the label of the option, or the number with its unit. */
export function describeControlValue(control: PartControl, value: ControlValue | undefined, locale: string): string | null {
  if (value === undefined) {
    return null;
  }
  const index = control.options ? optionIndex(control, value) : -1;
  const label = index >= 0 ? control.optionLabels?.[index] : undefined;
  if (label !== undefined && label.length > 0) {
    return label;
  }
  if (typeof value === 'number') {
    return control.unit ? formatQuantity(value, control.unit, locale) : formatNumber(value, locale);
  }
  if (typeof value === 'boolean') {
    return null;
  }
  return control.unit ? `${value} ${control.unit}` : value;
}
