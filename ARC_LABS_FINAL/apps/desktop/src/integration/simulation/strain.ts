/**
 * How hard the parts of a running circuit work: the power they turn into heat, an estimate of their
 * temperature, and how far they are beyond what they may carry.
 *
 * Power and currents come from the engine, the limits from the data of the part. The temperature is an
 * estimate for display: still air of 25 °C, heat leaving over the surface of the body and over the leads.
 */
import type { ComponentDefinition } from '@notreda/shared';
import type { ComponentResult } from '@notreda/simulation';
import type { TranslatedComponent } from './circuitTranslator';

export const AMBIENT_CELSIUS = 25;
/** Convection and radiation of a small body in still air (W/m²K). */
const SURFACE_COEFFICIENT = 20;
/** Heat a lead carries away into the board (W/K). */
const LEAD_CONDUCTANCE = 0.0012;
/** More leads than this do not carry more: they share the same copper. */
const COUNTED_LEADS = 16;

export type LimitKind = 'current' | 'voltage' | 'power';

export interface Strain {
  /** Dissipated power (W); sources that deliver count as zero. */
  power: number;
  /** Estimated temperature of the body in the steady state (°C). */
  temperature: number;
  /** The limit that is used most, as a share of what is allowed (1 = at the limit); null without a known limit. */
  load: { kind: LimitKind; value: number; limit: number; ratio: number } | null;
  /** How much more than its limit the part stands: contacts get worn long before they melt. */
  toughness: number;
}

/** Parts whose limit is about wear, not about destruction: contacts, coils, plugs, motors. */
const TOUGH = /switch|button|relay|connector|jumper|header|terminal|motor|reed/i;

export function thermalConductance(dimensions: ComponentDefinition['dimensions'], leads: number): number {
  const [w, h, d] = [dimensions.width / 1000, dimensions.height / 1000, dimensions.depth / 1000];
  const surface = 2 * (w * h + w * d + h * d);
  return SURFACE_COEFFICIENT * surface + LEAD_CONDUCTANCE * Math.min(COUNTED_LEADS, Math.max(1, leads));
}

const limitOf = (ratings: Readonly<Record<string, unknown>>, name: string): number | null => {
  const value = ratings[name];
  return typeof value === 'number' && Number.isFinite(value) && value !== 0 ? Math.abs(value) : null;
};

export function strainOf(component: TranslatedComponent, result: Pick<ComponentResult, 'power' | 'pinCurrents' | 'pinVoltages'>): Strain | null {
  const { definition, binding } = component;
  if (!definition) return null;
  const power = Number.isFinite(result.power) ? Math.max(0, result.power) : 0;
  const temperature = AMBIENT_CELSIUS + power / thermalConductance(definition.dimensions, definition.pins.length);
  const ratings = (binding?.ratings ?? {}) as Readonly<Record<string, unknown>>;
  let load: Strain['load'] = null;
  const consider = (kind: LimitKind, value: number, limit: number | null): void => {
    if (limit === null || !Number.isFinite(value)) return;
    const ratio = value / limit;
    if (!load || ratio > load.ratio) load = { kind, value, limit, ratio };
  };
  const voltages = Object.values(result.pinVoltages);
  consider('current', Math.max(0, ...Object.values(result.pinCurrents).map(Math.abs)), limitOf(ratings, 'maxCurrent'));
  consider('power', power, limitOf(ratings, 'maxPower'));
  if (voltages.length >= 2) consider('voltage', Math.max(...voltages) - Math.min(...voltages), limitOf(ratings, 'maxVoltage') ?? limitOf(ratings, 'maxSupplyVoltage'));
  return { power, temperature, load, toughness: binding && TOUGH.test(binding.modelId) ? 6 : 1 };
}

/**
 * Damage per second at a load, 1 = destroyed. A part survives small overloads for long and large ones not
 * at all: nothing happens below one and a half times its limit, at three times it lasts about a second, at
 * ten times no time that could be seen. A rule of thumb for teaching, not a model of failure.
 */
export function damageRate(ratio: number, kind: LimitKind): number {
  // Insulation and junctions break through at once; heat needs time.
  if (kind === 'voltage') return ratio > 1.4 ? 20 : 0;
  return ratio <= 1.5 ? 0 : (ratio - 1) ** 2 / 3;
}
