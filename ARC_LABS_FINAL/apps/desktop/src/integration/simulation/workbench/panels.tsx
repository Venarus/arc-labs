import { CircleAlert, FileDown, Info, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { readLibraryExtension, readSimulationExtension } from '@notreda/components';
import type { ComponentInstance, ParameterDefinition, ParameterValue, Project, SimulationResult } from '@notreda/shared';
import { session, setSelection } from '../../../renderer/app/services';
import { Button, EmptyState, Select, Switch } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import type { RunSnapshot } from '../service';
import { csvTable, type CsvColumn } from '../waveformExport';
import { definitionOf, saveTextFile, useProject, useRun, useTexts, type SaveOutcome, type Texts } from './environment';
import { Plot, seriesColor, type PlotSeries } from './Plot';

const lastOf = (values: readonly number[]): number | undefined => values[values.length - 1];

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

function stateText(quantities: Record<string, number | string | boolean> | undefined, texts: Texts): string {
  if (!quantities) return '';
  const parts: string[] = [];
  if (typeof quantities.brightness === 'number') {
    parts.push(`${quantities.brightness > 0.005 ? texts.s('lit') : texts.s('dark')} · ${texts.s('brightness')} %${Math.round(quantities.brightness * 100)}`);
  }
  if (typeof quantities.energized === 'boolean') parts.push(quantities.energized ? texts.s('energized') : texts.s('released'));
  if (typeof quantities.closed === 'boolean') parts.push(quantities.closed ? texts.s('closed') : texts.s('open'));
  if (typeof quantities.motorSpeed === 'number') parts.push(`${texts.s('motorSpeed')} ${texts.format((quantities.motorSpeed * 60) / (2 * Math.PI), 'dev/dk', 3)}`);
  if (typeof quantities.mode === 'string') parts.push(quantities.mode);
  return parts.join(' · ');
}

function DiagnosticList({ result }: { result: SimulationResult }) {
  const { s } = useTexts();
  if (result.diagnostics.length === 0) return <p className="nl-sim-note">{s('noDiagnostics')}</p>;
  return (
    <ul className="nl-sim-diagnostics" data-testid="sim-diagnostics">
      {result.diagnostics.slice(0, 200).map((diagnostic, index) => (
        <li
          key={`${diagnostic.code}-${index}`}
          data-severity={diagnostic.severity}
          data-code={diagnostic.code}
          onClick={() => {
            if (diagnostic.componentId) setSelection({ kind: 'component', id: diagnostic.componentId });
            else if (diagnostic.netId) setSelection({ kind: 'net', id: diagnostic.netId });
          }}
        >
          {diagnostic.severity === 'error' ? <CircleAlert {...ICON} /> : diagnostic.severity === 'warning' ? <TriangleAlert {...ICON} /> : <Info {...ICON} />}
          <span>{diagnostic.message}</span>
          <code>{diagnostic.code}</code>
        </li>
      ))}
    </ul>
  );
}

export function ResultsPanel() {
  const texts = useTexts();
  const { s, format } = texts;
  const project = useProject();
  const result = useRun((snapshot) => snapshot.result);
  const plan = useRun((snapshot) => snapshot.plan);

  if (!project) return <EmptyState title={s('noProject')} />;
  if (project.components.length === 0) return <EmptyState title={s('emptyCircuit')} />;
  if (!result) return <EmptyState title={s('noResult')} />;

  const voltages = new Map(result.netVoltages.map((entry) => [entry.netId, entry.values]));
  const states = new Map((result.componentStates ?? []).map((entry) => [entry.componentId, entry.quantities]));
  const currents = new Map<string, { pinId: string; values: readonly number[] }[]>();
  for (const entry of result.pinCurrents) {
    const list = currents.get(entry.pin.componentId);
    if (list) list.push({ pinId: entry.pin.pinId, values: entry.values });
    else currents.set(entry.pin.componentId, [{ pinId: entry.pin.pinId, values: entry.values }]);
  }
  const series = result.sweep !== undefined && result.sweep.values.length > 1;

  return (
    <div className="nl-sim-results" data-testid="sim-results" data-status={result.status}>
      {series && <p className="nl-sim-note">{s('seriesHint')}</p>}
      <div className="nl-sim-results__tables">
        <section>
          <h4>{s('nets')}</h4>
          <table className="nl-table nl-sim-table" data-testid="sim-net-table">
            <thead>
              <tr>
                <th>{s('net')}</th>
                <th className="nl-sim-num">{s('voltage')}</th>
              </tr>
            </thead>
            <tbody>
              {project.nets.map((net) => {
                const value = lastOf(voltages.get(net.id) ?? []);
                return (
                  <tr key={net.id} data-net={net.name} data-voltage={value ?? ''} onClick={() => setSelection({ kind: 'net', id: net.id })}>
                    <td>{net.name}</td>
                    <td className="nl-sim-num nl-table__mono">{format(value, 'V')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section>
          <h4>{s('components')}</h4>
          <table className="nl-table nl-sim-table" data-testid="sim-component-table">
            <thead>
              <tr>
                <th>{s('component')}</th>
                <th>{s('role')}</th>
                <th className="nl-sim-num">{s('current')}</th>
                <th className="nl-sim-num">{s('power')}</th>
                <th>{s('state')}</th>
              </tr>
            </thead>
            <tbody>
              {project.components.map((component) => {
                const role = plan?.circuit.components.get(component.id)?.role ?? 'unsupported';
                const quantities = states.get(component.id);
                const first = currents.get(component.id)?.[0];
                const current = first ? lastOf(first.values) : undefined;
                const power = typeof quantities?.power === 'number' ? quantities.power : undefined;
                return (
                  <tr
                    key={component.id}
                    data-reference={component.reference}
                    data-role={role}
                    data-current={current ?? ''}
                    data-brightness={typeof quantities?.brightness === 'number' ? quantities.brightness : ''}
                    onClick={() => setSelection({ kind: 'component', id: component.id })}
                  >
                    <td className="nl-sim-name" data-tip={definitionOf(component)?.name.tr ?? component.definitionId}>
                      <strong>{component.reference}</strong> <span className="nl-sim-dim">{definitionOf(component)?.name.tr ?? component.definitionId}</span>
                    </td>
                    <td className={role === 'unsupported' ? 'nl-sim-warn' : 'nl-sim-dim'}>{s(`role.${role}`)}</td>
                    <td className="nl-sim-num nl-table__mono">{first ? `${first.pinId}: ${format(current, 'A')}` : '—'}</td>
                    <td className="nl-sim-num nl-table__mono">{role === 'model' ? format(power, 'W') : '—'}</td>
                    <td>{stateText(quantities, texts)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>
      <h4>{s('diagnostics')}</h4>
      <DiagnosticList result={result} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Plot                                                                */
/* ------------------------------------------------------------------ */

interface SignalOption {
  id: string;
  label: string;
  unit: 'V' | 'A';
  values: ArrayLike<number>;
  /** Phase in degrees (AC analysis only). */
  phase?: ArrayLike<number>;
  magnitudeDb?: ArrayLike<number>;
}

function signalOptions(snapshot: Pick<RunSnapshot, 'result' | 'native' | 'plan'>, project: Project): SignalOption[] {
  const { result, native, plan } = snapshot;
  if (!result?.sweep || result.sweep.values.length < 2) return [];
  const options: SignalOption[] = [];
  const response = native?.frequencyResponse;
  const responseSignals = new Map((response?.signals ?? []).map((signal) => [signal.id, signal]));
  for (const entry of result.netVoltages) {
    const net = project.nets.find((candidate) => candidate.id === entry.netId);
    const option: SignalOption = { id: `v:${entry.netId}`, label: `V(${net?.name ?? entry.netId})`, unit: 'V', values: entry.values };
    const probe = plan?.circuit.voltageProbes.get(entry.netId);
    const phasor = probe !== undefined ? responseSignals.get(probe) : undefined;
    if (phasor) {
      option.phase = phasor.phaseDeg;
      option.magnitudeDb = phasor.magnitudeDb;
    }
    options.push(option);
  }
  for (const entry of result.pinCurrents) {
    const component = project.components.find((candidate) => candidate.id === entry.pin.componentId);
    options.push({ id: `i:${entry.pin.componentId}:${entry.pin.pinId}`, label: `I(${component?.reference ?? '?'}.${entry.pin.pinId})`, unit: 'A', values: entry.values });
  }
  return options;
}

export function PlotPanel() {
  const { s, format } = useTexts();
  const project = useProject();
  const result = useRun((snapshot) => snapshot.result);
  const native = useRun((snapshot) => snapshot.native);
  const plan = useRun((snapshot) => snapshot.plan);
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const [saved, setSaved] = useState<SaveOutcome | null>(null);

  const options = useMemo(() => (project ? signalOptions({ result, native, plan }, project) : []), [project, result, native, plan]);
  const sweep = result?.sweep;
  if (!project || !sweep || options.length === 0) return <EmptyState title={s('noSeries')} />;

  const frequency = sweep.quantity === 'frequency';
  const transfer = frequency ? native?.frequencyResponse?.transfer : undefined;
  // Default: the transfer function of an AC sweep, otherwise the first voltages that actually move.
  const defaults = new Set(
    options
      .filter((option) => option.unit === 'V')
      .filter((option) => {
        let min = Infinity;
        let max = -Infinity;
        for (let index = 0; index < option.values.length; index += 1) {
          const value = option.values[index] as number;
          if (value < min) min = value;
          if (value > max) max = value;
        }
        return max - min > 1e-9 || Math.abs(max) > 1e-9;
      })
      .slice(0, 4)
      .map((option) => option.id),
  );
  const active = chosen ?? defaults;
  const shown = options.filter((option) => active.has(option.id));
  const units = new Set(shown.map((option) => option.unit));
  const unit = units.size === 1 ? ([...units][0] as string) : '';
  const xUnit = sweep.quantity === 'time' ? 's' : frequency ? 'Hz' : sweep.unit;
  const formatX = (value: number): string => format(value, xUnit, 3);

  const toggle = (id: string): void => {
    const next = new Set(active);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };

  let plots;
  if (frequency) {
    const magnitude: PlotSeries[] = [];
    const phase: PlotSeries[] = [];
    if (transfer) {
      magnitude.push({ id: 'transfer', label: 'H(f)', color: seriesColor(0), x: sweep.values, y: transfer.magnitudeDb });
      phase.push({ id: 'transfer', label: 'H(f)', color: seriesColor(0), x: sweep.values, y: transfer.phaseDeg });
    }
    shown.forEach((option) => {
      const color = seriesColor(options.indexOf(option) + 1);
      if (option.magnitudeDb) magnitude.push({ id: option.id, label: option.label, color, x: sweep.values, y: option.magnitudeDb });
      if (option.phase) phase.push({ id: option.id, label: option.label, color, x: sweep.values, y: option.phase });
    });
    plots = (
      <div className="nl-sim-plots nl-sim-plots--two">
        <div className="nl-sim-plots__cell">
          <span className="nl-sim-plots__title">{s('magnitude')}</span>
          <Plot series={magnitude} xScale="log" formatX={formatX} formatY={(value) => `${value.toFixed(1)} dB`} testId="sim-plot-magnitude" />
        </div>
        <div className="nl-sim-plots__cell">
          <span className="nl-sim-plots__title">{s('phase')}</span>
          <Plot series={phase} xScale="log" formatX={formatX} formatY={(value) => `${value.toFixed(0)}°`} testId="sim-plot-phase" />
        </div>
      </div>
    );
  } else {
    const series: PlotSeries[] = shown.map((option) => ({ id: option.id, label: option.label, color: seriesColor(options.indexOf(option)), x: sweep.values, y: option.values }));
    plots = (
      <div className="nl-sim-plots">
        <div className="nl-sim-plots__cell">
          <Plot series={series} formatX={formatX} formatY={(value) => format(value, unit, 3)} testId="sim-plot" />
        </div>
      </div>
    );
  }

  /** The plotted data as CSV: the sweep variable and every series that is shown. */
  const exportCsv = (): void => {
    const columns: CsvColumn[] = [{ header: `${sweep.quantity} (${xUnit})`, values: sweep.values }];
    if (frequency) {
      if (transfer) columns.push({ header: '|H| (dB)', values: transfer.magnitudeDb }, { header: 'arg H (deg)', values: transfer.phaseDeg });
      for (const option of shown) {
        if (option.magnitudeDb) columns.push({ header: `${option.label} (dB)`, values: option.magnitudeDb });
        if (option.phase) columns.push({ header: `${option.label} (deg)`, values: option.phase });
      }
    } else {
      for (const option of shown) columns.push({ header: `${option.label} (${option.unit})`, values: option.values });
    }
    void saveTextFile(`${project.name} ${sweep.quantity}`, 'csv', s('exportCsvLabel'), csvTable(columns)).then(setSaved);
  };

  const response = native?.frequencyResponse;
  return (
    <div className="nl-sim-plotpanel" data-testid="sim-plot-panel" data-quantity={sweep.quantity} data-points={sweep.values.length}>
      <div className="nl-sim-signals" role="group" aria-label={s('signals')}>
        {frequency && transfer && (
          <span className="nl-sim-signal is-active">
            <i style={{ background: seriesColor(0) }} />
            {s('transfer')}
          </span>
        )}
        {options.map((option, index) => (
          <button key={option.id} type="button" className={`nl-sim-signal${active.has(option.id) ? ' is-active' : ''}`} aria-pressed={active.has(option.id)} data-signal={option.label} onClick={() => toggle(option.id)}>
            <i style={{ background: seriesColor(frequency ? index + 1 : index) }} />
            {option.label}
          </button>
        ))}
      </div>
      {plots}
      <div className="nl-sim-export">
        <Button icon={<FileDown {...ICON} />} data-testid="sim-plot-export" disabled={shown.length === 0 && !transfer} onClick={exportCsv}>
          {s('exportCsv')}
        </Button>
        {saved && (
          <span className="nl-sim-note" data-tone={saved.ok ? 'info' : 'error'} data-testid="sim-plot-export-message">
            {saved.ok ? `${s('saved')}: ${saved.path}` : `${s('saveFailed')}: ${saved.message}`}
          </span>
        )}
      </div>
      {frequency && response && (response.cutoffFrequencies?.length || response.resonance) ? (
        <p className="nl-sim-note" data-testid="sim-ac-summary">
          {response.cutoffFrequencies && response.cutoffFrequencies.length > 0 && (
            <span data-cutoff={response.cutoffFrequencies[0]}>
              {s('cutoff')}: {response.cutoffFrequencies.map((value) => format(value, 'Hz')).join(', ')}
            </span>
          )}
          {response.resonance && (
            <span>
              {' · '}
              {s('resonance')}: {format(response.resonance.frequency, 'Hz')}
            </span>
          )}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

interface ControlEntry {
  component: ComponentInstance;
  parameter: ParameterDefinition;
  value: ParameterValue;
}

/** Parameters a user changes while experimenting: moving parts and the surroundings of sensors. */
function interactiveParameters(project: Project): ControlEntry[] {
  const entries: ControlEntry[] = [];
  for (const component of project.components) {
    const definition = definitionOf(component);
    if (!definition) continue;
    const simulation = readSimulationExtension(definition);
    if (simulation?.kind !== 'model') continue;
    const library = readLibraryExtension(definition);
    const ids = new Set<string>([...(library?.movableParts ?? []).map((part) => part.parameter), ...Object.keys(simulation.environment ?? {})]);
    for (const parameter of definition.parameters) {
      if (!ids.has(parameter.id)) continue;
      entries.push({ component, parameter, value: component.parameters[parameter.id] ?? parameter.default });
    }
  }
  return entries;
}

function setParameter(entry: ControlEntry, value: ParameterValue, coalesce: boolean): void {
  try {
    session.dispatch(
      { type: 'component/set-parameter', componentId: entry.component.id, parameterId: entry.parameter.id, value },
      coalesce ? { coalesceKey: `simulation-control:${entry.component.id}:${entry.parameter.id}` } : {},
    );
  } catch {
    // An out-of-range value is refused by the project; the control keeps showing the stored value.
  }
}

export function ControlsPanel() {
  const { s, format } = useTexts();
  const project = useProject();
  const entries = useMemo(() => (project ? interactiveParameters(project) : []), [project]);
  if (!project) return <EmptyState title={s('noProject')} />;
  if (entries.length === 0) return <EmptyState title={s('noControls')} text={s('controlsHint')} />;

  return (
    <div className="nl-sim-controls" data-testid="sim-controls">
      <p className="nl-sim-note">{s('controlsHint')}</p>
      <div className="nl-sim-controls__grid">
        {entries.map((entry) => {
          const { component, parameter, value } = entry;
          const key = `${component.id}:${parameter.id}`;
          const title = `${component.reference} · ${parameter.name.tr}`;
          if (parameter.kind === 'boolean') {
            return (
              <div className="nl-sim-control" key={key} data-control={`${component.reference}.${parameter.id}`}>
                <Switch checked={value === true} label={title} onChange={(checked) => setParameter(entry, checked, false)} testId={`sim-control-${component.reference}-${parameter.id}`} />
              </div>
            );
          }
          if (parameter.kind === 'enum') {
            return (
              <div className="nl-sim-control" key={key} data-control={`${component.reference}.${parameter.id}`}>
                <span className="nl-sim-control__title">{title}</span>
                <Select
                  value={String(value)}
                  ariaLabel={title}
                  options={(parameter.options ?? []).map((option) => ({ value: String(option.value), label: option.label?.tr ?? String(option.value) }))}
                  onChange={(next) => {
                    const option = (parameter.options ?? []).find((candidate) => String(candidate.value) === next);
                    if (option) setParameter(entry, option.value, false);
                  }}
                />
              </div>
            );
          }
          if ((parameter.kind === 'number' || parameter.kind === 'integer') && typeof value === 'number' && parameter.min !== undefined && parameter.max !== undefined) {
            const span = parameter.max - parameter.min;
            return (
              <div className="nl-sim-control" key={key} data-control={`${component.reference}.${parameter.id}`}>
                <span className="nl-sim-control__title">
                  {title}
                  <em>{format(value, parameter.unit ?? '', 4)}</em>
                </span>
                <input
                  type="range"
                  aria-label={title}
                  min={parameter.min}
                  max={parameter.max}
                  step={parameter.kind === 'integer' ? 1 : span / 200}
                  value={value}
                  data-testid={`sim-control-${component.reference}-${parameter.id}`}
                  onChange={(event) => setParameter(entry, Number(event.target.value), true)}
                />
              </div>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}
