/**
 * What the panels of the simulation workspace share: the simulation service of the adapter,
 * the project of the host and the settings the workspace stores in it.
 */
import { createContext, useContext, useMemo } from 'react';
import type { ComponentDefinition, ComponentInstance, PinReference, Project } from '@notreda/shared';
import { formatEngineering, parseEngineeringValue } from '@notreda/simulation';
import { useSession, useStore, useT } from '../../../renderer/app/hooks';
import { bridge, resolveDefinition, session } from '../../../renderer/app/services';
import type { RunSnapshot, SimulationService } from '../service';
import { readSimulationSettings, SIMULATION_EXTENSION_KEY, type SimulationSettings } from '../settings';
import { fileStem } from '../waveformExport';
import { STRINGS, type StringKey } from './strings';

export const ServiceContext = createContext<SimulationService | null>(null);

export function useService(): SimulationService {
  const service = useContext(ServiceContext);
  if (!service) throw new Error('The simulation service is not available');
  return service;
}

export function useRun<Selected>(selector: (snapshot: RunSnapshot) => Selected): Selected {
  return useStore(useService().store, selector);
}

export interface Texts {
  s(key: StringKey): string;
  locale: 'tr' | 'en';
  /** A value with its SI prefix and unit, e.g. "4,7 mA". */
  format(value: number | undefined | null, unit: string, digits?: number): string;
}

export function useTexts(): Texts {
  const { language } = useT();
  return useMemo(() => {
    const locale = language === 'en' ? 'en' : 'tr';
    return {
      locale,
      s: (key) => STRINGS[locale][key],
      format: (value, unit, digits = 4) => (typeof value === 'number' ? formatEngineering(value, unit, { locale, digits }) : '—'),
    };
  }, [language]);
}

/** Parses "4.7k", "100n", "2,2M", "10 ms"; NaN when the text is not a number. */
export const parseValue = (text: string): number => parseEngineeringValue(text);

/** Outcome of saving a file of the workspace; null when the user closed the save dialog. */
export type SaveOutcome = { ok: true; path: string } | { ok: false; message: string };

/**
 * Saves text through the save dialog of the application (the main process writes the file
 * atomically; the interface never sees a path before the user chose it).
 */
export async function saveTextFile(name: string, extension: string, formatLabel: string, content: string): Promise<SaveOutcome | null> {
  const result = await bridge.project.exportFile({ suggestedName: fileStem(name, 'arc-labs'), extension, formatLabel, content });
  if (!result.ok) return { ok: false, message: result.error.message };
  return result.value ? { ok: true, path: result.value.filePath } : null;
}

export function useProject(): Project | null {
  return useSession((state) => state.document);
}

export function useSettings(): SimulationSettings {
  return readSimulationSettings(useProject());
}

/**
 * Stores changed settings in the project (one undo step per edit; quick successive edits of
 * the same field are merged).
 */
export function updateSettings(change: (settings: SimulationSettings) => SimulationSettings, coalesceKey?: string): void {
  const document = session.getDocument();
  if (!document) return;
  const current = readSimulationSettings(document);
  const next = change(current);
  if (next === current) return;
  session.dispatch({ type: 'extensions/set', key: SIMULATION_EXTENSION_KEY, value: next }, { label: 'simulation/settings', ...(coalesceKey ? { coalesceKey: `simulation:${coalesceKey}` } : {}) });
}

export const samePin = (a: PinReference | null, b: PinReference | null): boolean => a?.componentId === b?.componentId && a?.pinId === b?.pinId;

export function definitionOf(component: ComponentInstance): ComponentDefinition | undefined {
  return resolveDefinition(component.definitionId);
}

/** "R1.2" for a pin, or the fallback when the pin is not set or its component is gone. */
export function pinLabel(project: Project | null, pin: PinReference | null, fallback: string): string {
  if (!pin) return fallback;
  const component = project?.components.find((candidate) => candidate.id === pin.componentId);
  return component ? `${component.reference}.${pin.pinId}` : fallback;
}
