import { Flame, MoveRight, Thermometer, Volume2, VolumeX, Wrench, Zap } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import type { Engine3DViewport } from '@notreda/core/src/integration/moduleApis';
import { burnReason, effectsFor } from '../../integration/simulation/benchEffects';
import { damageStore, repair } from '../../integration/simulation/damage';
import { readSimulationSettings, SIMULATION_EXTENSION_KEY } from '../../integration/simulation/settings';
import { visualsStore } from '../../integration/simulation/visuals';
import { dispatchSafely } from '../app/actions';
import { useSession, useStore, useT } from '../app/hooks';
import { registry, resolveDefinition, session, setSelection, updateSettings } from '../app/services';
import { libraryStore, settingsStore, simulationStore } from '../app/stores';
import { Button } from '../ui/controls';
import { ICON_SMALL } from '../ui/icons';
import { useFindings } from '../tools/Advisor';
import { propHandlers, surroundingsOf, worldStore } from '../tools/world/worldLive';

/** Hands the 3D view what the running circuit does to the bench: currents, heat, burnt parts. */
export function useBenchEffects(view: Engine3DViewport | null): void {
  const { locale } = useT();
  const findings = useFindings();
  const project = useSession((state) => state.document);
  const result = useStore(simulationStore, (state) => (state.outdated ? null : (state.results[state.results.length - 1] ?? null)));
  const running = useStore(simulationStore, (state) => state.status === 'running');
  const strain = useStore(visualsStore, (state) => state.strain);
  const burnt = useStore(damageStore, (state) => state.burnt);
  const currents = useStore(settingsStore, (state) => state.settings.ui.showCurrents);
  // Arrows that end at a broken wire would give the fault of the exercise away.
  const hiddenFault = useStore(damageStore, (state) => state.exercise !== null);
  const heat = useStore(settingsStore, (state) => state.settings.ui.showHeat);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const effects = useMemo(
    () => effectsFor(project, result?.status === 'completed' ? result : null, strain, burnt, { currents: currents && !hiddenFault, heat }, running, resolveDefinition, locale),
    // `definitions` is a dependency on purpose: the strips of a breadboard are known once the library is there.
    [project, result, strain, burnt, currents, hiddenFault, heat, running, locale, definitions],
  );
  // The number of a finding stands above its part.
  const marks = useMemo(
    () =>
      findings.flatMap((finding, index) =>
        finding.componentIds.slice(0, 1).map((componentId) => ({
          componentId,
          text: `${index + 1} · ${project?.components.find((component) => component.id === componentId)?.reference ?? ''}`,
          tone: finding.severity === 'hint' ? ('info' as const) : finding.severity,
        })),
      ),
    [findings, project],
  );
  useEffect(() => {
    try {
      view?.setEffects?.(marks.length > 0 ? { ...(effects ?? {}), labels: [...(effects?.labels ?? []), ...marks] } : effects);
    } catch (error) {
      registry.reportFault('@notreda/engine3d', 'setEffects', error);
    }
  }, [view, effects, marks]);
}

/** Shows the lamp, the obstacles and the light of the room around the circuit. */
export function useSurroundings(view: Engine3DViewport | null): void {
  const extensions = useSession((state) => state.document?.extensions);
  const selected = useStore(worldStore, (state) => state.selected);
  const { props, daylight } = useMemo(() => surroundingsOf(session.getDocument(), selected), [extensions, selected]);
  useEffect(() => {
    try {
      view?.setSurroundings?.(props, daylight, props.length > 0 ? propHandlers : null);
    } catch (error) {
      registry.reportFault('@notreda/engine3d', 'setSurroundings', error);
    }
  }, [view, props, daylight]);
}

/** What the bench shows of the running circuit, as three switches at its foot. They appear with the first result. */
export function LiveLayers() {
  const { t } = useT();
  const currents = useStore(settingsStore, (state) => state.settings.ui.showCurrents);
  const heat = useStore(settingsStore, (state) => state.settings.ui.showHeat);
  const voltages = useSession((state) => readSimulationSettings(state.document).display.netVoltages);
  const sound = useStore(settingsStore, (state) => state.settings.ui.sound);
  // Only a circuit that can sound needs the switch.
  const audible = useStore(visualsStore, (state) => Object.values(state.visuals).some((visual) => visual.buzzerActive !== undefined));
  const shown = useStore(simulationStore, (state) => !state.outdated && state.results.length > 0);
  if (!shown) return null;
  const toggleVoltages = (): void => {
    const document = session.getDocument();
    if (!document) return;
    const settings = readSimulationSettings(document);
    dispatchSafely(() => session.dispatch({ type: 'extensions/set', key: SIMULATION_EXTENSION_KEY, value: { ...settings, display: { ...settings.display, netVoltages: !voltages } } }, { label: 'simulation/settings' }));
  };
  return (
    <div className="nl-livelayers" role="group" aria-label={t('viewport.layers')} data-testid="live-layers">
      <button type="button" aria-pressed={currents} data-tip={t('viewport.layerCurrentsHint')} data-testid="layer-currents" onClick={() => void updateSettings({ ui: { showCurrents: !currents } })}>
        <MoveRight {...ICON_SMALL} />
        {t('viewport.layerCurrents')}
      </button>
      <button type="button" aria-pressed={voltages} data-tip={t('viewport.layerVoltagesHint')} data-testid="layer-voltages" onClick={toggleVoltages}>
        <Zap {...ICON_SMALL} />
        {t('viewport.layerVoltages')}
      </button>
      <button type="button" aria-pressed={heat} data-tip={t('viewport.layerHeatHint')} data-testid="layer-heat" onClick={() => void updateSettings({ ui: { showHeat: !heat } })}>
        <Thermometer {...ICON_SMALL} />
        {t('viewport.layerHeat')}
      </button>
      {audible && (
        <button type="button" aria-pressed={sound} data-tip={t('viewport.layerSoundHint')} data-testid="layer-sound" onClick={() => void updateSettings({ ui: { sound: !sound } })}>
          {sound ? <Volume2 {...ICON_SMALL} /> : <VolumeX {...ICON_SMALL} />}
          {t('viewport.layerSound')}
        </button>
      )}
    </div>
  );
}

/** A part burnt: which one, why, and a new one with one click. */
export function BurntNotice() {
  const { t, language } = useT();
  const burnt = useStore(damageStore, (state) => state.burnt);
  const project = useSession((state) => state.document);
  if (!project || burnt.size === 0) return null;
  const parts = [...burnt.values()].filter((part) => project.components.some((component) => component.id === part.componentId));
  const first = parts[0];
  if (!first) return null;
  return (
    <div className="nl-burnt" role="alert" data-testid="burnt-notice" data-count={parts.length}>
      <Flame size={20} strokeWidth={1.6} />
      <p>
        {burnReason(first, project, resolveDefinition, language)}
        {parts.length > 1 && <small> {t('viewport.burntMore', { count: parts.length - 1 })}</small>}
      </p>
      <Button variant="secondary" data-testid="burnt-show" onClick={() => setSelection({ kind: 'component', id: first.componentId })}>
        {t('viewport.burntShow')}
      </Button>
      <Button variant="secondary" icon={<Wrench {...ICON_SMALL} />} data-testid="burnt-repair" onClick={() => repair()}>
        {t('viewport.burntRepair')}
      </Button>
    </div>
  );
}
