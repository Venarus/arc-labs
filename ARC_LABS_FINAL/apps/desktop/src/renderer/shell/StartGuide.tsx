import { BookOpen, CircuitBoard, Cpu, Play, Spline, X } from 'lucide-react';
import { actions } from '../app/actions';
import { useSession, useSimpleView, useStore, useT } from '../app/hooks';
import { nextStep, type NextStep } from '../app/nextStep';
import { placeStarter } from '../app/placement';
import { updateSettings } from '../app/services';
import { libraryStore, settingsStore, simulationStore, uiStore } from '../app/stores';
import { Button, IconButton } from '../ui/controls';
import { ICON, ICON_SMALL } from '../ui/icons';

/** The step a new circuit waits for; null in the detailed view, once the circuit ran, and when the hints are switched off. */
export function useNextStep(): NextStep | null {
  const simple = useSimpleView();
  const hints = useStore(settingsStore, (state) => state.settings.ui.hints);
  const everRan = useStore(simulationStore, (state) => state.results.length > 0 || state.status === 'running' || state.status === 'paused');
  const step = useSession((state) => nextStep(state.document, everRan));
  return simple && hints ? step : null;
}

/** An empty bench of the simple view: three ways to begin, each one click. */
export function StartCard() {
  const { t } = useT();
  const available = useStore(libraryStore, (state) => state.available);
  return (
    <div className="nl-startcard" data-testid="bench-empty-hint" role="note">
      <strong>{t('viewport.startTitle')}</strong>
      <p>{t('viewport.startText')}</p>
      <div className="nl-startcard__choices">
        <button type="button" disabled={!available} data-testid="start-breadboard" onClick={() => placeStarter('breadboard')}>
          <CircuitBoard size={22} strokeWidth={1.5} />
          <b>{t('viewport.startBreadboard')}</b>
          <small>{t('viewport.startBreadboardHint')}</small>
        </button>
        <button type="button" disabled={!available} data-testid="start-arduino" onClick={() => placeStarter('arduino')}>
          <Cpu size={22} strokeWidth={1.5} />
          <b>{t('viewport.startArduino')}</b>
          <small>{t('viewport.startArduinoHint')}</small>
        </button>
        <button type="button" data-testid="start-example" onClick={actions.circuitLibrary}>
          <BookOpen size={22} strokeWidth={1.5} />
          <b>{t('viewport.startExample')}</b>
          <small>{t('viewport.startExampleHint')}</small>
        </button>
      </div>
      <p className="nl-startcard__mouse">{t('viewport.startMouse')}</p>
    </div>
  );
}

/** One line at the foot of the bench that says what comes next, with the button that does it. */
export function NextStepHint() {
  const { t } = useT();
  const step = useNextStep();
  const drawing = useStore(uiStore, (state) => state.tool === 'wire');
  if (step === null || step === 'start') return null;
  return (
    <div className="nl-nextstep" data-testid="next-step" data-step={step} role="status">
      <span>{t(step === 'parts' ? 'viewport.nextParts' : step === 'run' ? 'viewport.nextRun' : drawing ? 'viewport.nextWireDrawing' : 'viewport.nextWire')}</span>
      {step === 'wire' && !drawing && (
        <Button variant="secondary" icon={<Spline {...ICON_SMALL} />} data-testid="next-step-wire" onClick={() => uiStore.setState({ tool: 'wire' })}>
          {t('viewport.toolWire')}
        </Button>
      )}
      {step === 'run' && (
        <Button variant="secondary" icon={<Play {...ICON_SMALL} />} data-testid="next-step-run" onClick={actions.startSimulation}>
          {t('toolbar.start')}
        </Button>
      )}
      <IconButton label={t('viewport.nextDismiss')} icon={<X {...ICON} />} data-testid="next-step-dismiss" onClick={() => void updateSettings({ ui: { hints: false } })} />
    </div>
  );
}
