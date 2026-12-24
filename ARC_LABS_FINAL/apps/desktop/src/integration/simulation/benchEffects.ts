/** The effects of a running circuit on the bench: which arrows, colours and burnt parts the 3D view shows, and why a part burnt. */
import type { BenchEffects } from '@notreda/core/src/integration/moduleApis';
import { benchCurrents } from '@notreda/core/src/core/simulation/benchCurrents';
import type { ComponentDefinition, Project, SimulationResult } from '@notreda/shared';
import { readSimulationExtension } from '@notreda/components';
import { formatEngineering } from '@notreda/simulation';
import type { BurntPart } from './damage';
import type { Strain } from './strain';

export interface EffectChoice {
  currents: boolean;
  heat: boolean;
}

/** From this temperature on a part gets a label with it: warm to the touch. */
const LABEL_FROM_CELSIUS = 45;
/** The warmest parts are labelled, not all of them. */
const LABEL_LIMIT = 8;

export function effectsFor(
  project: Project | null,
  result: SimulationResult | null,
  strain: Readonly<Record<string, Strain>>,
  burnt: ReadonlyMap<string, BurntPart>,
  choice: EffectChoice,
  moving: boolean,
  resolve: (definitionId: string) => ComponentDefinition | undefined,
  locale: string,
): BenchEffects | null {
  if (!project || (!result && burnt.size === 0)) return null;
  const effects: BenchEffects = { moving };
  const labels: { componentId: string; text: string; tone: 'info' | 'warning' | 'error' }[] = [];
  if (burnt.size > 0) {
    effects.burnt = new Set(burnt.keys());
    for (const id of burnt.keys()) labels.push({ componentId: id, text: locale.startsWith('en') ? 'burnt' : 'yandı', tone: 'error' });
  }
  if (choice.currents && result) effects.wireCurrents = benchCurrents(project, result, resolve);
  if (choice.heat) {
    const temperatures = new Map(Object.entries(strain).filter(([id]) => !burnt.has(id)).map(([id, entry]) => [id, entry.temperature]));
    effects.temperatures = temperatures;
    const warm = [...temperatures].filter(([, temperature]) => temperature >= LABEL_FROM_CELSIUS).sort((a, b) => b[1] - a[1]);
    for (const [id, temperature] of warm.slice(0, LABEL_LIMIT)) labels.push({ componentId: id, text: `≈ ${Math.round(temperature)} °C`, tone: temperature >= 85 ? 'error' : 'warning' });
  }
  if (labels.length > 0) effects.labels = labels;
  return effects;
}

const UNITS = { current: 'A', voltage: 'V', power: 'W' } as const;

/** Resistance of the E12 series that is at least the wanted one. */
export function nextE12(ohms: number): number {
  if (!(ohms > 0)) return 1;
  const decade = 10 ** Math.floor(Math.log10(ohms));
  const value = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2, 10].find((step) => step * decade >= ohms * 0.999) ?? 10;
  return Math.round(value * decade * 100) / 100;
}

/** Why a part burnt and what helps, in one or two sentences. */
export function burnReason(part: BurntPart, project: Project, resolve: (definitionId: string) => ComponentDefinition | undefined, locale: 'tr' | 'en'): string {
  const component = project.components.find((entry) => entry.id === part.componentId);
  const definition = component ? resolve(component.definitionId) : undefined;
  const reference = component?.reference ?? '?';
  const unit = UNITS[part.kind];
  const carried = formatEngineering(part.value, unit, { locale, digits: 3 });
  const allowed = formatEngineering(part.limit, unit, { locale, digits: 3 });
  const model = definition ? readSimulationExtension(definition) : null;
  const light = model?.kind === 'model' && /led/i.test(model.modelId);
  if (locale === 'en') {
    const what = part.kind === 'current' ? `${carried} flowed through it` : part.kind === 'voltage' ? `${carried} lay across it` : `it had to give off ${carried}`;
    const help = light ? 'Put a resistor in series with the LED (330 Ω is a good start at 5 V, 470 Ω at 9 V).' : part.kind === 'power' ? 'Use a part for more power, or a larger resistance.' : part.kind === 'current' ? 'Limit the current with a resistor, or use a stronger part.' : 'Use a lower voltage, or a part that stands more.';
    return `${reference} burnt: ${what}, it may take ${allowed}. ${help}`;
  }
  const what = part.kind === 'current' ? `içinden ${carried} geçti` : part.kind === 'voltage' ? `uçlarına ${carried} geldi` : `${carried} güç harcadı`;
  const help = light ? 'LED’e seri bir direnç bağlayın (5 V’ta 330 Ω, 9 V’ta 470 Ω iyi bir başlangıçtır).' : part.kind === 'power' ? 'Daha yüksek güçlü bir parça ya da daha büyük bir direnç kullanın.' : part.kind === 'current' ? 'Akımı bir dirençle sınırlayın ya da daha güçlü bir parça kullanın.' : 'Daha düşük bir gerilim ya da buna dayanan bir parça kullanın.';
  return `${reference} yandı: ${what}, en çok ${allowed} kaldırır. ${help}`;
}
