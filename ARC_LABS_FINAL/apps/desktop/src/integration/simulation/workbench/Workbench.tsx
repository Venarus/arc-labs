import {
  Activity,
  AudioWaveform,
  BatteryCharging,
  Binary,
  ChartSpline,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CodeXml,
  Gauge,
  Settings2,
  Info,
  MonitorSmartphone,
  PanelBottom,
  PanelRight,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
  SquareTerminal,
  Table2,
  TriangleAlert,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { readSimulationExtension } from '@notreda/components';
import type { MountedView } from '@notreda/core/src/integration/moduleApis';
import type { Project, SimulationAnalysisType } from '@notreda/shared';
import { actions } from '../../../renderer/app/actions';
import { useSimpleView, useStore } from '../../../renderer/app/hooks';
import { session } from '../../../renderer/app/services';
import { simulationStore, uiStore, type SimulationPanel } from '../../../renderer/app/stores';
import { openContextMenu } from '../../../renderer/ui/ContextMenu';
import { Button, EmptyState, IconButton, Select, Switch } from '../../../renderer/ui/controls';
import { ErrorBoundary } from '../../../renderer/ui/ErrorBoundary';
import { ICON } from '../../../renderer/ui/icons';
import { AC_INPUT_MODELS, DC_SWEEP_MODELS } from '../circuitTranslator';
import { FUNCTION_GENERATOR_ID, POWER_SUPPLY_ID } from '../runPlan';
import type { SimulationService } from '../service';
import type { AnalysisSettings, SimulationSettings } from '../settings';
import { boardsOf, memoriesOf } from './boards';
import { CodePanel } from './code';
import { ControlsPanel } from './controls';
import { definitionOf, ServiceContext, updateSettings, useProject, useRun, useSettings, useTexts } from './environment';
import { Field, NumberField, PinPicker } from './fields';
import { GeneratorPanel, LogicPanel, MultimeterPanel, OscilloscopePanel, SupplyPanel } from './instruments';
import { PlotPanel, ResultsPanel } from './panels';
import { ScreensPanel } from './screens';
import { SerialPanel } from './serial';
import type { StringKey } from './strings';
import './workbench.css';

const ANALYSES: readonly SimulationAnalysisType[] = ['dc-operating-point', 'transient', 'ac-sweep', 'dc-sweep', 'interactive'];

/**
 * The panels in the order they are used: write the program, operate the circuit, look at what came out,
 * then measure with the instruments. A new panel is one more line here, its id in `SIMULATION_PANELS`
 * (stores.ts), its label in strings.ts and its name for the command palette in `commands.panels`.
 */
const TAB_GROUPS: readonly (readonly { id: SimulationPanel; icon: ReactNode; panel: () => ReactNode }[])[] = [
  [
    { id: 'mcu', icon: <CodeXml {...ICON} />, panel: () => <CodePanel /> },
    { id: 'serial', icon: <SquareTerminal {...ICON} />, panel: () => <SerialPanel /> },
    { id: 'controls', icon: <SlidersHorizontal {...ICON} />, panel: () => <ControlsPanel /> },
    { id: 'screens', icon: <MonitorSmartphone {...ICON} />, panel: () => <ScreensPanel /> },
  ],
  [
    { id: 'results', icon: <Table2 {...ICON} />, panel: () => <ResultsPanel /> },
    { id: 'plot', icon: <ChartSpline {...ICON} />, panel: () => <PlotPanel /> },
  ],
  [
    { id: 'multimeter', icon: <Gauge {...ICON} />, panel: () => <MultimeterPanel /> },
    { id: 'oscilloscope', icon: <Activity {...ICON} />, panel: () => <OscilloscopePanel /> },
    { id: 'generator', icon: <AudioWaveform {...ICON} />, panel: () => <GeneratorPanel /> },
    { id: 'supply', icon: <BatteryCharging {...ICON} />, panel: () => <SupplyPanel /> },
    { id: 'logic', icon: <Binary {...ICON} />, panel: () => <LogicPanel /> },
  ],
];
const TABS = TAB_GROUPS.flat();
/** The instruments: tabs of their own in the detailed view, one menu in the simple view. */
const INSTRUMENTS = TAB_GROUPS[2] ?? [];

function updateAnalysis<Key extends keyof AnalysisSettings>(key: Key, patch: Partial<AnalysisSettings[Key]>): void {
  updateSettings((settings) => ({ ...settings, analysis: { ...settings.analysis, [key]: { ...settings.analysis[key], ...patch } } }), `analysis:${key}:${Object.keys(patch).join(',')}`);
}

/**
 * Sources of the circuit: what a DC sweep can step (batteries and laboratory supplies - the parts
 * with a voltage setting). With `independentOnly`, those an AC sweep can use as its reference
 * input: batteries and the bench function generator; the laboratory supply limits its current
 * and is not one. A multimeter or an oscilloscope is an instrument, but no source.
 */
function sourcesOf(project: Project, independentOnly = false): { value: string; label: string }[] {
  const models = independentOnly ? AC_INPUT_MODELS : DC_SWEEP_MODELS;
  return project.components.flatMap((component) => {
    const definition = definitionOf(component);
    const binding = definition ? readSimulationExtension(definition) : null;
    if (!definition || binding?.kind !== 'model' || !models.has(binding.modelId)) return [];
    return [{ value: component.id, label: `${component.reference} — ${definition.name.tr}` }];
  });
}

function AnalysisParameters({ type, settings, project }: { type: SimulationAnalysisType; settings: SimulationSettings; project: Project }) {
  const { s } = useTexts();
  const analysis = settings.analysis;
  const instruments = [
    { value: FUNCTION_GENERATOR_ID, label: s('functionGenerator') },
    { value: POWER_SUPPLY_ID, label: s('powerSupply') },
  ];
  switch (type) {
    case 'dc-operating-point':
      return null;
    case 'transient':
      return (
        <>
          <NumberField label={s('stopTime')} value={analysis.transient.stopTime} unit="s" positive max={1e6} testId="sim-transient-stop" onCommit={(stopTime) => updateAnalysis('transient', { stopTime })} />
          <NumberField label={s('timeStep')} value={analysis.transient.timeStep} unit="s" positive max={1e6} testId="sim-transient-step" onCommit={(timeStep) => updateAnalysis('transient', { timeStep })} />
          <Field label={s('startCondition')}>
            <Select
              value={analysis.transient.start}
              ariaLabel={s('startCondition')}
              testId="sim-transient-start"
              options={[
                { value: 'operating-point', label: s('startOperatingPoint') },
                { value: 'zero-state', label: s('startZeroState') },
              ]}
              onChange={(start) => updateAnalysis('transient', { start })}
            />
          </Field>
        </>
      );
    case 'ac-sweep': {
      const inputs = sourcesOf(project, true);
      // A stored choice that is no longer a source of the circuit falls back to the function generator.
      const input = inputs.some((option) => option.value === analysis.ac.inputComponentId) ? (analysis.ac.inputComponentId ?? '') : '';
      return (
        <>
          <NumberField label={s('startFrequency')} value={analysis.ac.startFrequency} unit="Hz" positive max={1e12} testId="sim-ac-start" onCommit={(startFrequency) => updateAnalysis('ac', { startFrequency })} />
          <NumberField label={s('stopFrequency')} value={analysis.ac.stopFrequency} unit="Hz" positive max={1e12} testId="sim-ac-stop" onCommit={(stopFrequency) => updateAnalysis('ac', { stopFrequency })} />
          <NumberField label={s('pointsPerDecade')} value={analysis.ac.pointsPerDecade} unit="" min={1} max={1000} onCommit={(pointsPerDecade) => updateAnalysis('ac', { pointsPerDecade: Math.round(pointsPerDecade) })} />
          <Field label={s('acInput')}>
            <Select
              value={input}
              ariaLabel={s('acInput')}
              testId="sim-ac-input"
              options={[{ value: '', label: s('functionGenerator') }, ...inputs]}
              onChange={(value) => updateAnalysis('ac', { inputComponentId: value || null })}
            />
          </Field>
          <PinPicker label={s('acOutput')} value={analysis.ac.output} testId="sim-ac-output" onChange={(output) => updateAnalysis('ac', { output })} />
        </>
      );
    }
    case 'dc-sweep':
      return (
        <>
          <Field label={s('sweepSource')}>
            <Select
              value={analysis.dcSweep.sourceComponentId ?? ''}
              ariaLabel={s('sweepSource')}
              testId="sim-sweep-source"
              options={[{ value: '', label: s('none') }, ...sourcesOf(project), ...instruments]}
              onChange={(value) => updateAnalysis('dcSweep', { sourceComponentId: value || null })}
            />
          </Field>
          <NumberField label={s('sweepStart')} value={analysis.dcSweep.start} unit="V" min={-1e9} max={1e9} testId="sim-sweep-start" onCommit={(start) => updateAnalysis('dcSweep', { start })} />
          <NumberField label={s('sweepStop')} value={analysis.dcSweep.stop} unit="V" min={-1e9} max={1e9} testId="sim-sweep-stop" onCommit={(stop) => updateAnalysis('dcSweep', { stop })} />
          <NumberField label={s('sweepStep')} value={analysis.dcSweep.step} unit="V" positive max={1e9} testId="sim-sweep-step" onCommit={(step) => updateAnalysis('dcSweep', { step })} />
        </>
      );
    case 'interactive':
      return (
        <>
          <NumberField label={s('timeStep')} value={analysis.interactive.timeStep} unit="s" min={1e-9} max={1} onCommit={(timeStep) => updateAnalysis('interactive', { timeStep })} />
          <NumberField label={s('speed')} value={analysis.interactive.realTimeFactor} unit="×" min={1e-6} max={1000} onCommit={(realTimeFactor) => updateAnalysis('interactive', { realTimeFactor })} />
        </>
      );
  }
}

/** The bar above the panels: run and stop, the analysis with its settings, and what the 3D view shows. */
function RunBar({ project }: { project: Project }) {
  const { s, format } = useTexts();
  const settings = useSettings();
  const hostStatus = useStore(simulationStore, (state) => state.status);
  const status = useRun((snapshot) => snapshot.status);
  const fraction = useRun((snapshot) => snapshot.fraction);
  const simulatedTime = useRun((snapshot) => snapshot.simulatedTime);
  const layout = useStore(uiStore, (state) => state.simulationLayout);
  const type = project.settings.simulation.analysis;
  const running = hostStatus === 'running';
  const paused = hostStatus === 'paused';
  const sweepIncomplete = type === 'dc-sweep' && settings.analysis.dcSweep.sourceComponentId === null;
  // The simple view starts a circuit with the one button of the toolbar; how it is computed is asked only on request.
  const simple = useSimpleView();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const showsAnalysis = !simple || settingsOpen || sweepIncomplete;

  return (
    <aside className="nl-sim-sidebar" data-testid="sim-sidebar" data-status={status} data-analysis={type} data-view={simple ? 'simple' : 'full'}>
      {!simple && (
      <div className="nl-sim-run" role="group" aria-label={s('playGroup')}>
        <Button variant="primary" icon={<Play {...ICON} />} onClick={actions.startSimulation} disabled={running || sweepIncomplete || hostStatus === 'unavailable'} data-testid="sim-run">
          {paused ? s('resume') : s('run')}
        </Button>
        <Button variant="secondary" icon={<Pause {...ICON} />} onClick={actions.pauseSimulation} disabled={!running} data-testid="sim-pause" tip={s('pause')} />
        <Button variant="secondary" icon={<Square {...ICON} />} onClick={actions.stopSimulation} disabled={!running && !paused} data-testid="sim-stop" tip={s('stop')} />
      </div>
      )}
      {showsAnalysis && (
      <div className="nl-sim-analysis">
        <Field label={s('analysisType')}>
          <span className="nl-sim-analysis__type">
            <Select
              value={type}
              ariaLabel={s('analysisType')}
              testId="sim-analysis-type"
              disabled={running || paused}
              options={ANALYSES.map((value) => ({ value, label: s(`analysis.${value}`) }))}
              onChange={(analysis) => session.dispatch({ type: 'project/update-settings', simulation: { analysis } })}
            />
            <span className="nl-sim-info" data-tip={s(`hint.${type}`)} role="img" aria-label={s(`hint.${type}`)}>
              <Info {...ICON} />
            </span>
          </span>
        </Field>
        <AnalysisParameters type={type} settings={settings} project={project} />
      </div>
      )}
      <div className="nl-sim-status" data-testid="sim-status" data-status={status}>
        <span className="nl-badge" data-status={status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : status === 'stopped' ? 'cancelled' : undefined}>
          {s(`status.${status}` as StringKey)}
        </span>
        {simulatedTime !== null && simulatedTime > 0 && (
          <span className="nl-sim-status__time">
            t = {format(simulatedTime, 's', 4)}
          </span>
        )}
      </div>
      {(status === 'running' || status === 'paused') && (
        <div className={`nl-sim-progress${fraction === null ? ' is-indeterminate' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}>
          <i style={fraction === null ? undefined : { width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }} />
        </div>
      )}

      <div className="nl-sim-display">
        <span data-tip={`${s('showNetVoltages')}. ${s('labelsHint')}`}>
          <Switch
            checked={settings.display.netVoltages}
            label={s('voltagesShort')}
            testId="sim-show-voltages"
            onChange={(netVoltages) => updateSettings((current) => ({ ...current, display: { ...current.display, netVoltages } }))}
          />
        </span>
        <span data-tip={`${s('showPinCurrents')}. ${s('labelsHint')}`}>
          <Switch
            checked={settings.display.pinCurrents}
            label={s('currentsShort')}
            testId="sim-show-currents"
            onChange={(pinCurrents) => updateSettings((current) => ({ ...current, display: { ...current.display, pinCurrents } }))}
          />
        </span>
        {simple && (
          <button type="button" className="nl-sim-more" aria-expanded={showsAnalysis} data-tip={s(`hint.${type}`)} data-testid="sim-analysis-toggle" onClick={() => setSettingsOpen(!settingsOpen)}>
            <Settings2 {...ICON} />
            {s('analysis')}: {s(`analysis.${type}`)}
            <ChevronDown {...ICON} />
          </button>
        )}
        <IconButton
          label={s(layout === 'side' ? 'layoutBottom' : 'layoutSide')}
          icon={layout === 'side' ? <PanelBottom {...ICON} /> : <PanelRight {...ICON} />}
          data-testid="sim-layout"
          data-layout={layout}
          onClick={() => uiStore.setState({ simulationLayout: layout === 'side' ? 'bottom' : 'side' })}
        />
      </div>
    </aside>
  );
}

/**
 * The tabs of the workbench, in groups. With both side panels of the application open they do not all fit
 * on an ordinary screen: the strip scrolls, and while tabs are hidden on a side an arrow says so and brings them in.
 */
function TabStrip({ tab, programmable, onSelect }: { tab: SimulationPanel; programmable: boolean; onSelect(id: SimulationPanel): void }) {
  const { s } = useTexts();
  const simple = useSimpleView();
  // The simple view: no code without a board, the serial port stays inside the code panel, and the
  // instruments share one menu. A panel that is shown always has its tab.
  const groups = simple
    ? TAB_GROUPS.slice(0, 2).map((group) => group.filter(({ id }) => id === tab || (id !== 'serial' && (id !== 'mcu' || programmable))))
    : TAB_GROUPS;
  const instrument = INSTRUMENTS.find(({ id }) => id === tab);
  const strip = useRef<HTMLDivElement | null>(null);
  const [hidden, setHidden] = useState({ overflowing: false, before: false, after: false });
  const measure = useCallback(() => {
    const element = strip.current;
    if (!element) return;
    const next = {
      overflowing: element.scrollWidth > element.clientWidth + 1,
      before: element.scrollLeft > 1,
      after: element.scrollLeft + element.clientWidth < element.scrollWidth - 1,
    };
    setHidden((current) => (current.overflowing === next.overflowing && current.before === next.before && current.after === next.after ? current : next));
  }, []);
  useEffect(() => {
    const element = strip.current;
    if (!element) return undefined;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);
  // The selected tab is in view: one that was chosen on an earlier visit, or with the keyboard,
  // may lie outside the strip. Scrolling by hand afterwards does not pull it back: both arrows
  // keep their place while the strip overflows, so the width of the strip does not change with it.
  useEffect(() => {
    const element = strip.current;
    const selected = element?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (element && selected) {
      const left = selected.offsetLeft - element.offsetLeft;
      if (left < element.scrollLeft) element.scrollLeft = Math.max(0, left - 24);
      else if (left + selected.offsetWidth > element.scrollLeft + element.clientWidth) element.scrollLeft = left + selected.offsetWidth - element.clientWidth + 24;
    }
    measure();
  }, [tab, measure, hidden.overflowing]);
  const scroll = (direction: -1 | 1): void => {
    const element = strip.current;
    if (!element) return;
    element.scrollLeft += direction * Math.max(120, element.clientWidth * 0.6);
    measure();
  };
  return (
    <div className="nl-sim-tabstrip" data-overflowing={hidden.overflowing}>
      {hidden.overflowing && (
        <button type="button" className="nl-sim-tabstrip__more" aria-label={s('tabsPrevious')} title={s('tabsPrevious')} disabled={!hidden.before} data-testid="sim-tabs-previous" onClick={() => scroll(-1)}>
          <ChevronLeft {...ICON} />
        </button>
      )}
      <div
        className="nl-sim-tabs"
        role="tablist"
        aria-label={s('tabsLabel')}
        ref={strip}
        onScroll={measure}
        onWheel={(event) => {
          // A mouse wheel has no sideways axis: over the strip it moves the tabs.
          if (strip.current && event.deltaY !== 0 && event.deltaX === 0) strip.current.scrollLeft += event.deltaY;
        }}
      >
        {groups.map((group, index) => (
          <div key={index} className="nl-sim-tabs__group" role="presentation">
            {group.map(({ id, icon }) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} data-testid={`sim-tab-${id}`} onClick={() => onSelect(id)}>
                {icon}
                {s(`tab.${id}`)}
              </button>
            ))}
          </div>
        ))}
        {simple && (
          <div className="nl-sim-tabs__group" role="presentation">
            <button
              type="button"
              role="tab"
              aria-selected={instrument !== undefined}
              aria-haspopup="menu"
              className={instrument ? 'is-active' : ''}
              data-testid="sim-tab-instruments"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                openContextMenu(
                  box.left,
                  box.bottom + 2,
                  s('instruments'),
                  INSTRUMENTS.map(({ id }) => ({ id: `instrument-${id}`, label: s(`tab.${id}`), run: () => onSelect(id) })),
                );
              }}
            >
              {instrument?.icon ?? <Gauge {...ICON} />}
              {instrument ? s(`tab.${instrument.id}`) : s('instruments')}
              <ChevronDown {...ICON} />
            </button>
          </div>
        )}
      </div>
      {hidden.overflowing && (
        <button type="button" className="nl-sim-tabstrip__more" aria-label={s('tabsNext')} title={s('tabsNext')} disabled={!hidden.after} data-testid="sim-tabs-next" onClick={() => scroll(1)}>
          <ChevronRight {...ICON} />
        </button>
      )}
    </div>
  );
}

/** Why the last run failed: its first error, in words, where the user is looking. */
function FailureBanner() {
  const { s } = useTexts();
  const status = useRun((snapshot) => snapshot.status);
  const result = useRun((snapshot) => snapshot.result);
  if (status !== 'failed' || !result) return null;
  const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
  const first = errors[0];
  if (!first) return null;
  return (
    <div className="nl-sim-banner" data-tone="error" role="alert" data-testid="sim-failed" data-code={first.code}>
      <CircleAlert {...ICON} />
      <span>
        <strong>{s('failedBanner')}</strong> {first.message}
        {errors.length > 1 ? ` ${s('failedMore').replace('{count}', String(errors.length - 1))}` : ''}
      </span>
    </div>
  );
}

export function Workbench() {
  const { s } = useTexts();
  const project = useProject();
  const outdated = useRun((snapshot) => snapshot.outdated);
  // The chosen panel stays while the user visits another workspace. Until one is chosen the circuit decides: with a board its program comes first.
  const chosen = useStore(uiStore, (state) => state.simulationPanel);
  const [first] = useState<SimulationPanel>(() => (project && boardsOf(project).length > 0 ? 'mcu' : 'results'));
  const tab = chosen ?? first;
  if (!project) {
    return (
      <div className="nl-sim-workbench" data-testid="sim-workbench">
        <EmptyState title={s('noProject')} />
      </div>
    );
  }
  return (
    <div className="nl-sim-workbench" data-testid="sim-workbench" data-tab={tab}>
      <RunBar project={project} />
      <div className="nl-sim-main">
        <TabStrip tab={tab} programmable={boardsOf(project).length + memoriesOf(project).length > 0} onSelect={(simulationPanel) => uiStore.setState({ simulationPanel })} />
        <FailureBanner />
        {outdated && (
          <div className="nl-sim-banner" role="status" data-testid="sim-outdated">
            <TriangleAlert {...ICON} />
            {s('outdated')}
          </div>
        )}
        <div className="nl-sim-panel" role="tabpanel">
          <ErrorBoundary key={tab} fallback={(error) => <EmptyState title={error.message} />}>
            {TABS.find((entry) => entry.id === tab)?.panel()}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}

/** Mounts the simulation workspace into a container of the host. */
export function mountWorkbench(container: HTMLElement, service: SimulationService): MountedView {
  const root = createRoot(container);
  root.render(
    <ServiceContext.Provider value={service}>
      <Workbench />
    </ServiceContext.Provider>,
  );
  return {
    dispose: () => root.unmount(),
  };
}
