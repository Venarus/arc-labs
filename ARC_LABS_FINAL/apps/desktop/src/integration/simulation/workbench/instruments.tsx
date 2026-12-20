import { Cpu, FileDown, FileUp, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { readSimulationExtension } from '@notreda/components';
import type { PinReference, Project } from '@notreda/shared';
import {
  ATMEGA328P_FLASH_BYTES,
  captureLogicAnalyzer,
  captureOscilloscope,
  functionGeneratorOutput,
  parseIntelHex,
  readPowerSupply,
  type MultimeterReading,
} from '@notreda/simulation';
import { Button, EmptyState, IconButton, Select, Switch } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import { logicChannelTraces, POWER_SUPPLY_ID } from '../runPlan';
import { LOGIC_CHANNEL_LIMIT, MAX_FIRMWARE_CHARACTERS, type GeneratorWaveform, type MultimeterModeSetting, type SimulationSettings } from '../settings';
import { createSignatureTracker } from '../signature';
import { scopeCsv } from '../waveformExport';
import { definitionOf, pinLabel, samePin, saveTextFile, updateSettings, useProject, useRun, useService, useSettings, useTexts, type SaveOutcome } from './environment';
import { Field, NumberField, PinPicker } from './fields';
import { LogicPlot, Plot, seriesColor, type LogicLane, type PlotSeries } from './Plot';

type Instruments = SimulationSettings['instruments'];

function updateInstrument<Key extends keyof Instruments>(key: Key, patch: Partial<Instruments[Key]>, coalesce?: string): void {
  updateSettings((settings) => ({ ...settings, instruments: { ...settings.instruments, [key]: { ...settings.instruments[key], ...patch } } }), coalesce ? `${key}:${coalesce}` : undefined);
}

/* ------------------------------------------------------------------ */
/* Multimeter                                                          */
/* ------------------------------------------------------------------ */

const MULTIMETER_MODES: readonly MultimeterModeSetting[] = ['dc-voltage', 'ac-voltage', 'dc-current', 'ac-current', 'resistance', 'continuity', 'diode'];

type Reading = Omit<MultimeterReading, 'simulation'>;
type MeasureState = { kind: 'idle' } | { kind: 'pending' } | { kind: 'reading'; reading: Reading } | { kind: 'error'; message: string };

export function MultimeterPanel() {
  const { s, format } = useTexts();
  const service = useService();
  const project = useProject();
  const settings = useSettings();
  const { mode, positive, negative } = settings.instruments.multimeter;
  const [state, setState] = useState<MeasureState>({ kind: 'idle' });
  const current = mode === 'dc-current' || mode === 'ac-current';
  const ready = project !== null && positive !== null && (current || negative !== null);

  // The reading follows the circuit: it is taken again when a value or a connection changes.
  const tracker = useRef(createSignatureTracker());
  const circuitKey = tracker.current(project);
  const sourcesKey = JSON.stringify([settings.instruments.functionGenerator, settings.instruments.powerSupply]);
  const sequence = useRef(0);
  const measure = (): void => {
    if (!ready) {
      setState({ kind: 'idle' });
      return;
    }
    const ticket = (sequence.current += 1);
    setState({ kind: 'pending' });
    service.measure(mode, positive, negative).then(
      (reading) => {
        if (sequence.current === ticket) setState({ kind: 'reading', reading });
      },
      (error: unknown) => {
        if (sequence.current === ticket) setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
      },
    );
  };
  useEffect(() => {
    const timer = setTimeout(measure, 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, positive?.componentId, positive?.pinId, negative?.componentId, negative?.pinId, circuitKey, sourcesKey, ready]);

  if (!project) return <EmptyState title={s('noProject')} />;
  const reading = state.kind === 'reading' ? state.reading : null;
  return (
    <div className="nl-sim-instrument" data-testid="sim-multimeter">
      <div className="nl-sim-instrument__settings">
        <Field label={s('mode')}>
          <Select value={mode} ariaLabel={s('mode')} testId="sim-dmm-mode" options={MULTIMETER_MODES.map((value) => ({ value, label: s(`mode.${value}`) }))} onChange={(value) => updateInstrument('multimeter', { mode: value })} />
        </Field>
        <PinPicker label={current ? s('seriesPin') : s('probePositive')} value={positive} other={negative} testId="sim-dmm-positive" onChange={(pin) => updateInstrument('multimeter', { positive: pin })} />
        {!current && <PinPicker label={s('probeNegative')} value={negative} other={positive} testId="sim-dmm-negative" onChange={(pin) => updateInstrument('multimeter', { negative: pin })} />}
        <div className="nl-sim-actions">
          <Button variant="secondary" onClick={measure} disabled={!ready || state.kind === 'pending'} data-testid="sim-dmm-measure">
            {state.kind === 'pending' ? s('measuring') : s('measure')}
          </Button>
        </div>
        <p className="nl-sim-note">{s('multimeterHint')}</p>
      </div>
      <div className="nl-sim-instrument__display">
        <div
          className="nl-sim-lcd"
          data-testid="sim-dmm-display"
          data-state={state.kind}
          data-value={reading?.value ?? ''}
          data-unit={reading?.unit ?? ''}
          data-overload={reading ? String(reading.overload) : ''}
        >
          <span className="nl-sim-lcd__mode">{s(`mode.${mode}`)}</span>
          <span className="nl-sim-lcd__value">{reading ? reading.display : state.kind === 'pending' ? '· · ·' : '—'}</span>
          <span className="nl-sim-lcd__probes">
            {pinLabel(project, positive, s('notConnected'))}
            {!current && ` → ${pinLabel(project, negative, s('notConnected'))}`}
          </span>
        </div>
        {reading && (
          <ul className="nl-sim-facts">
            {reading.continuity !== undefined && <li>{reading.continuity ? s('continuityYes') : s('continuityNo')}</li>}
            {reading.dcComponent !== undefined && (
              <li>
                {s('dcComponent')}: {format(reading.dcComponent, reading.unit)}
              </li>
            )}
            {typeof reading.frequency === 'number' && (
              <li>
                {s('frequency')}: {format(reading.frequency, 'Hz')}
              </li>
            )}
            {!reading.reliable && <li className="nl-sim-warn">{s('unreliable')}</li>}
            {reading.diagnostics.map((diagnostic, index) => (
              <li key={index} className={diagnostic.severity === 'info' ? undefined : 'nl-sim-warn'}>
                {diagnostic.message}
              </li>
            ))}
          </ul>
        )}
        {state.kind === 'error' && <p className="nl-sim-note nl-sim-warn">{state.message}</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Oscilloscope                                                        */
/* ------------------------------------------------------------------ */

export function OscilloscopePanel() {
  const { s, format, locale } = useTexts();
  const project = useProject();
  const settings = useSettings();
  const native = useRun((snapshot) => snapshot.native);
  const plan = useRun((snapshot) => snapshot.plan);
  const scope = settings.instruments.oscilloscope;
  const [saved, setSaved] = useState<SaveOutcome | null>(null);

  const capture = useMemo(() => {
    const waveforms = native?.waveforms;
    if (!waveforms || waveforms.time.length < 2 || !plan) return null;
    const channels = scope.channels.flatMap((channel, index) => {
      if (!channel.enabled || !channel.pin) return [];
      const netId = plan.circuit.netOfPin(channel.pin);
      const signalId = netId !== undefined ? plan.circuit.voltageProbes.get(netId) : undefined;
      if (signalId === undefined || !waveforms.signals.some((signal) => signal.id === signalId)) return [];
      return [{ index, signalId, coupling: channel.coupling, ...(channel.voltsPerDivision !== null ? { voltsPerDivision: channel.voltsPerDivision } : {}) }];
    });
    if (channels.length === 0) return null;
    const span = (waveforms.time[waveforms.time.length - 1] as number) - (waveforms.time[0] as number);
    const triggerChannel = channels.find((channel) => channel.index === scope.trigger.channel);
    try {
      const captured = captureOscilloscope(native, {
        channels: channels.map((channel) => ({
          signalId: channel.signalId,
          label: `CH${channel.index + 1}`,
          coupling: channel.coupling,
          ...(channel.voltsPerDivision !== undefined ? { voltsPerDivision: channel.voltsPerDivision } : {}),
        })),
        timePerDivision: scope.timePerDivision ?? span / 10,
        locale,
        ...(scope.trigger.enabled && triggerChannel ? { trigger: { source: triggerChannel.signalId, level: scope.trigger.level, edge: scope.trigger.edge, mode: 'auto' as const } } : {}),
      });
      return { captured, channels };
    } catch {
      return null;
    }
  }, [native, plan, scope, locale]);

  if (!project) return <EmptyState title={s('noProject')} />;

  const series: PlotSeries[] = [];
  if (capture) {
    capture.captured.channels.forEach((channel, position) => {
      const index = capture.channels[position]?.index ?? position;
      // Every trace is drawn in divisions of its own vertical scale.
      const divisions = Array.from(channel.values, (value) => (value - channel.offset) / channel.voltsPerDivision);
      series.push({ id: channel.signalId, label: `CH${index + 1}`, color: seriesColor(index), x: channel.time, y: divisions });
    });
  }

  return (
    <div className="nl-sim-instrument nl-sim-instrument--scope" data-testid="sim-oscilloscope">
      <div className="nl-sim-instrument__settings">
        {scope.channels.map((channel, index) => (
          <div className="nl-sim-channel" key={index} data-channel={index + 1}>
            <span className="nl-sim-channel__tag" style={{ color: seriesColor(index) }}>
              CH{index + 1}
            </span>
            <Switch
              checked={channel.enabled}
              label={s('enabled')}
              testId={`sim-scope-ch${index + 1}-enabled`}
              onChange={(enabled) => updateInstrument('oscilloscope', { channels: scope.channels.map((entry, position) => (position === index ? { ...entry, enabled } : entry)) })}
            />
            {channel.enabled && (
              <>
                <PinPicker
                  label={s('pin')}
                  value={channel.pin}
                  testId={`sim-scope-ch${index + 1}`}
                  onChange={(pin) => updateInstrument('oscilloscope', { channels: scope.channels.map((entry, position) => (position === index ? { ...entry, pin } : entry)) })}
                />
                <Field label={s('coupling')}>
                  <Select
                    value={channel.coupling}
                    ariaLabel={s('coupling')}
                    options={[
                      { value: 'dc', label: 'DC' },
                      { value: 'ac', label: 'AC' },
                    ]}
                    onChange={(coupling) => updateInstrument('oscilloscope', { channels: scope.channels.map((entry, position) => (position === index ? { ...entry, coupling } : entry)) })}
                  />
                </Field>
              </>
            )}
          </div>
        ))}
        <Field label={s('trigger')}>
          <Select
            value={scope.trigger.enabled ? `${scope.trigger.channel}:${scope.trigger.edge}` : 'off'}
            ariaLabel={s('trigger')}
            options={[
              { value: 'off', label: s('freeRun') },
              ...scope.channels.flatMap((_, index) => [
                { value: `${index}:rising`, label: `CH${index + 1} · ${s('rising')}` },
                { value: `${index}:falling`, label: `CH${index + 1} · ${s('falling')}` },
              ]),
            ]}
            onChange={(value) => {
              if (value === 'off') updateInstrument('oscilloscope', { trigger: { ...scope.trigger, enabled: false } });
              else {
                const [channel, edge] = value.split(':');
                updateInstrument('oscilloscope', { trigger: { ...scope.trigger, enabled: true, channel: Number(channel), edge: edge === 'falling' ? 'falling' : 'rising' } });
              }
            }}
          />
        </Field>
        {scope.trigger.enabled && <NumberField label={s('triggerLevel')} value={scope.trigger.level} unit="V" onCommit={(level) => updateInstrument('oscilloscope', { trigger: { ...scope.trigger, level } })} />}
        <p className="nl-sim-note">{s('scopeHint')}</p>
      </div>
      <div className="nl-sim-instrument__display">
        {capture ? (
          <>
            <div className="nl-sim-screen" data-testid="sim-scope-screen" data-channels={capture.captured.channels.length} data-triggered={String(capture.captured.triggered)}>
              <Plot
                series={series}
                xRange={[capture.captured.windowStart, capture.captured.windowEnd]}
                yRange={[-4, 4]}
                divisions={{ x: 10, y: 8 }}
                hideYLabels
                formatX={(value) => format(value, 's', 3)}
                formatY={(value) => value.toFixed(2)}
              />
            </div>
            <table className="nl-table nl-sim-table" data-testid="sim-scope-measurements">
              <thead>
                <tr>
                  <th>{s('channel')}</th>
                  <th className="nl-sim-num">{s('voltsPerDivision')}</th>
                  <th className="nl-sim-num">{s('peakToPeak')}</th>
                  <th className="nl-sim-num">{s('mean')}</th>
                  <th className="nl-sim-num">{s('rms')}</th>
                  <th className="nl-sim-num">{s('frequency')}</th>
                </tr>
              </thead>
              <tbody>
                {capture.captured.channels.map((channel, position) => {
                  const index = capture.channels[position]?.index ?? position;
                  const pin = scope.channels[index]?.pin ?? null;
                  return (
                    <tr key={channel.signalId} data-channel={index + 1} data-peak-to-peak={channel.measurements.peakToPeak} data-frequency={channel.measurements.frequency ?? ''} data-mean={channel.measurements.mean}>
                      <td>
                        <strong style={{ color: seriesColor(index) }}>CH{index + 1}</strong> <span className="nl-sim-dim">{pinLabel(project, pin, '')}</span>
                      </td>
                      <td className="nl-sim-num nl-table__mono">{format(channel.voltsPerDivision, 'V', 3)}</td>
                      <td className="nl-sim-num nl-table__mono">{format(channel.measurements.peakToPeak, 'V')}</td>
                      <td className="nl-sim-num nl-table__mono">{format(channel.measurements.mean, 'V')}</td>
                      <td className="nl-sim-num nl-table__mono">{format(channel.measurements.rms, 'V')}</td>
                      <td className="nl-sim-num nl-table__mono">{format(channel.measurements.frequency, 'Hz')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="nl-sim-note">
              {s('timePerDivision')}: {format(capture.captured.timePerDivision, 's', 3)} · {capture.captured.triggered ? s('triggered') : s('freeRun')}
            </p>
            <div className="nl-sim-export">
              <Button
                icon={<FileDown {...ICON} />}
                data-testid="sim-scope-export"
                onClick={() => {
                  // What the screen shows: the samples of the window, in volts as each channel shows them.
                  const traces = capture.captured.channels.map((channel, position) => {
                    const index = capture.channels[position]?.index ?? position;
                    const pin = pinLabel(project, scope.channels[index]?.pin ?? null, '');
                    return { label: `CH${index + 1}${pin ? ` ${pin}` : ''}`, time: channel.time, values: channel.values };
                  });
                  void saveTextFile(`${project.name} osiloskop`, 'csv', s('exportCsvLabel'), scopeCsv(traces)).then(setSaved);
                }}
              >
                {s('exportCsv')}
              </Button>
              {saved && (
                <span className="nl-sim-note" data-tone={saved.ok ? 'info' : 'error'} data-testid="sim-scope-export-message">
                  {saved.ok ? `${s('saved')}: ${saved.path}` : `${s('saveFailed')}: ${saved.message}`}
                </span>
              )}
            </div>
          </>
        ) : (
          <EmptyState title={s('scopeNoData')} text={s('scopeHint')} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Function generator                                                  */
/* ------------------------------------------------------------------ */

const WAVEFORMS: readonly GeneratorWaveform[] = ['sine', 'square', 'triangle', 'pulse', 'dc'];

export function GeneratorPanel() {
  const { s, format } = useTexts();
  const project = useProject();
  const settings = useSettings();
  const generator = settings.instruments.functionGenerator;

  const preview = useMemo<PlotSeries[]>(() => {
    const periods = 2;
    const samples = 400;
    const span = periods / generator.frequency;
    const x = new Float64Array(samples + 1);
    const y = new Float64Array(samples + 1);
    try {
      for (let index = 0; index <= samples; index += 1) {
        const time = (span * index) / samples;
        x[index] = time;
        y[index] = functionGeneratorOutput({ waveform: generator.waveform, frequency: generator.frequency, amplitude: generator.amplitude, offset: generator.offset, dutyCycle: generator.dutyCycle }, time);
      }
    } catch {
      return [];
    }
    return [{ id: 'preview', label: s('functionGenerator'), color: seriesColor(0), x, y }];
  }, [generator.waveform, generator.frequency, generator.amplitude, generator.offset, generator.dutyCycle, s]);

  if (!project) return <EmptyState title={s('noProject')} />;
  const connected = generator.positive !== null && generator.negative !== null;
  return (
    <div className="nl-sim-instrument" data-testid="sim-generator" data-enabled={String(generator.enabled)} data-connected={String(connected)}>
      <div className="nl-sim-instrument__settings">
        <Switch checked={generator.enabled} label={s('outputEnabled')} hint={connected ? s('connected') : s('notConnected')} testId="sim-fg-enabled" onChange={(enabled) => updateInstrument('functionGenerator', { enabled })} />
        <Field label={s('waveform')}>
          <Select value={generator.waveform} ariaLabel={s('waveform')} testId="sim-fg-waveform" options={WAVEFORMS.map((value) => ({ value, label: s(`waveform.${value}`) }))} onChange={(waveform) => updateInstrument('functionGenerator', { waveform })} />
        </Field>
        {generator.waveform !== 'dc' && <NumberField label={s('frequency')} value={generator.frequency} unit="Hz" positive max={1e9} testId="sim-fg-frequency" onCommit={(frequency) => updateInstrument('functionGenerator', { frequency })} />}
        {generator.waveform !== 'dc' && <NumberField label={s('amplitude')} value={generator.amplitude} unit="V" min={0} max={1e6} testId="sim-fg-amplitude" onCommit={(amplitude) => updateInstrument('functionGenerator', { amplitude })} />}
        <NumberField label={s('offset')} value={generator.offset} unit="V" min={-1e6} max={1e6} testId="sim-fg-offset" onCommit={(offset) => updateInstrument('functionGenerator', { offset })} />
        {(generator.waveform === 'square' || generator.waveform === 'pulse') && (
          <NumberField label={s('dutyCycle')} value={generator.dutyCycle} unit="" min={0.001} max={0.999} onCommit={(dutyCycle) => updateInstrument('functionGenerator', { dutyCycle })} />
        )}
        <PinPicker label={s('outputPositive')} value={generator.positive} other={generator.negative} testId="sim-fg-positive" onChange={(pin) => updateInstrument('functionGenerator', { positive: pin })} />
        <PinPicker label={s('outputNegative')} value={generator.negative} other={generator.positive} testId="sim-fg-negative" onChange={(pin) => updateInstrument('functionGenerator', { negative: pin })} />
        <p className="nl-sim-note">{s('generatorHint')}</p>
      </div>
      <div className="nl-sim-instrument__display">
        <div className="nl-sim-screen">
          <Plot series={preview} formatX={(value) => format(value, 's', 3)} formatY={(value) => format(value, 'V', 3)} testId="sim-fg-preview" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Power supply                                                        */
/* ------------------------------------------------------------------ */

export function SupplyPanel() {
  const { s, format } = useTexts();
  const project = useProject();
  const settings = useSettings();
  const native = useRun((snapshot) => snapshot.native);
  const outdated = useRun((snapshot) => snapshot.outdated);
  const supply = settings.instruments.powerSupply;
  if (!project) return <EmptyState title={s('noProject')} />;
  const connected = supply.positive !== null && supply.negative !== null;
  const reading = native && !outdated ? readPowerSupply(native, POWER_SUPPLY_ID) : null;
  return (
    <div className="nl-sim-instrument" data-testid="sim-supply" data-enabled={String(supply.enabled)} data-connected={String(connected)}>
      <div className="nl-sim-instrument__settings">
        <Switch checked={supply.enabled} label={s('outputEnabled')} hint={connected ? s('connected') : s('notConnected')} testId="sim-ps-enabled" onChange={(enabled) => updateInstrument('powerSupply', { enabled })} />
        <NumberField label={s('voltageSetting')} value={supply.voltage} unit="V" min={0} max={1e6} testId="sim-ps-voltage" onCommit={(voltage) => updateInstrument('powerSupply', { voltage })} />
        <NumberField label={s('currentLimit')} value={supply.currentLimit} unit="A" positive max={1e6} testId="sim-ps-limit" onCommit={(currentLimit) => updateInstrument('powerSupply', { currentLimit })} />
        <PinPicker label={s('outputPositive')} value={supply.positive} other={supply.negative} testId="sim-ps-positive" onChange={(pin) => updateInstrument('powerSupply', { positive: pin })} />
        <PinPicker label={s('outputNegative')} value={supply.negative} other={supply.positive} testId="sim-ps-negative" onChange={(pin) => updateInstrument('powerSupply', { negative: pin })} />
        <p className="nl-sim-note">{s('supplyHint')}</p>
      </div>
      <div className="nl-sim-instrument__display">
        <div className="nl-sim-lcd" data-testid="sim-ps-display" data-voltage={reading?.voltage ?? ''} data-current={reading?.current ?? ''} data-mode={reading?.mode ?? ''}>
          <span className="nl-sim-lcd__mode">
            {s('measuredOutput')}
            {reading ? ` · ${reading.mode}` : ''}
          </span>
          <span className="nl-sim-lcd__value">{reading ? format(reading.voltage, 'V') : '—'}</span>
          <span className="nl-sim-lcd__value nl-sim-lcd__value--second">{reading ? format(reading.current, 'A') : '—'}</span>
          <span className="nl-sim-lcd__probes">{reading ? format(reading.power, 'W') : s('noResult')}</span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Logic analyzer                                                      */
/* ------------------------------------------------------------------ */

export function LogicPanel() {
  const { s, format, locale } = useTexts();
  const project = useProject();
  const settings = useSettings();
  const native = useRun((snapshot) => snapshot.native);
  const plan = useRun((snapshot) => snapshot.plan);
  const [draft, setDraft] = useState<PinReference | null>(null);
  const channels = settings.instruments.logicAnalyzer.channels;

  const capture = useMemo(() => {
    if (!native?.waveforms || native.waveforms.digital.length === 0 || !plan) return null;
    const recorded = logicChannelTraces(native.waveforms.digital, plan.circuit, channels);
    if (recorded.length === 0) return null;
    try {
      return { captured: captureLogicAnalyzer(native, { channels: recorded.map((entry) => entry.traceId), locale }), pins: new Map(recorded.map((entry) => [entry.traceId, entry.pin])) };
    } catch {
      return null;
    }
  }, [native, plan, channels, locale]);

  if (!project) return <EmptyState title={s('noProject')} />;
  // Channels of a finished run that have no trace: their net has no pin with a logic level.
  const notRecorded = native?.waveforms && plan && capture ? channels.filter((channel) => ![...capture.pins.values()].some((pin) => samePin(pin, channel))) : [];
  const lanes: LogicLane[] = (capture?.captured.channels ?? []).map((channel, index) => ({
    id: channel.id,
    label: pinLabel(project, capture?.pins.get(channel.id) ?? null, channel.label),
    color: seriesColor(index),
    initial: channel.initial,
    times: channel.times,
    states: channel.states,
  }));

  return (
    <div className="nl-sim-instrument" data-testid="sim-logic">
      <div className="nl-sim-instrument__settings">
        <PinPicker label={s('pin')} value={draft} testId="sim-la-pin" onChange={setDraft} />
        <div className="nl-sim-actions">
          <Button
            variant="secondary"
            disabled={!draft || channels.length >= LOGIC_CHANNEL_LIMIT || channels.some((channel) => samePin(channel, draft))}
            data-testid="sim-la-add"
            onClick={() => {
              if (draft) updateInstrument('logicAnalyzer', { channels: [...channels, draft] });
            }}
          >
            {s('addChannel')}
          </Button>
        </div>
        <ul className="nl-sim-chips" data-testid="sim-la-channels">
          {channels.map((channel, index) => (
            <li key={`${channel.componentId}.${channel.pinId}`}>
              <i style={{ background: seriesColor(index) }} />
              {pinLabel(project, channel, '?')}
              <IconButton label={s('remove')} icon={<Trash2 {...ICON} />} onClick={() => updateInstrument('logicAnalyzer', { channels: channels.filter((_, position) => position !== index) })} />
            </li>
          ))}
        </ul>
        <p className="nl-sim-note">{s('logicHint')}</p>
        {notRecorded.length > 0 && (
          <p className="nl-sim-note" data-testid="sim-la-not-recorded">
            {s('logicNotRecorded')} {notRecorded.map((channel) => pinLabel(project, channel, '?')).join(', ')}
          </p>
        )}
      </div>
      <div className="nl-sim-instrument__display">
        {capture && lanes.length > 0 ? (
          <>
            <LogicPlot lanes={lanes} start={capture.captured.windowStart} end={capture.captured.windowEnd} formatX={(value) => format(value, 's', 3)} testId="sim-la-screen" />
            <table className="nl-table nl-sim-table" data-testid="sim-la-measurements">
              <thead>
                <tr>
                  <th>{s('channel')}</th>
                  <th className="nl-sim-num">{s('edges')}</th>
                  <th className="nl-sim-num">{s('frequency')}</th>
                  <th className="nl-sim-num">{s('highFraction')}</th>
                </tr>
              </thead>
              <tbody>
                {capture.captured.channels.map((channel, index) => (
                  <tr key={channel.id} data-channel={lanes[index]?.label} data-rising={channel.risingEdges} data-frequency={channel.frequency ?? ''}>
                    <td>{lanes[index]?.label}</td>
                    <td className="nl-sim-num nl-table__mono">
                      ↑{channel.risingEdges} ↓{channel.fallingEdges}
                    </td>
                    <td className="nl-sim-num nl-table__mono">{format(channel.frequency, 'Hz')}</td>
                    <td className="nl-sim-num nl-table__mono">%{Math.round(channel.highFraction * 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <EmptyState title={s('logicNoData')} text={s('logicHint')} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Microcontroller firmware                                            */
/* ------------------------------------------------------------------ */

const EMULATED_MODELS = new Set(['arduino-uno', 'arduino-nano']);

interface ExampleProgram {
  id: string;
  name: { tr: string; en: string };
  description: { tr: string; en: string };
  hex: string;
}

/** Microcontroller boards of the circuit; `emulated` when their processor runs in the simulation. */
export function boardsOf(project: Project): { id: string; reference: string; name: string; emulated: boolean }[] {
  return project.components.flatMap((component) => {
    const definition = definitionOf(component);
    if (!definition || definition.category !== 'microcontrollers') return [];
    const binding = readSimulationExtension(definition);
    return [{ id: component.id, reference: component.reference, name: definition.name.tr, emulated: binding?.kind === 'model' && EMULATED_MODELS.has(binding.modelId) }];
  });
}

/** Accepts the text only when the loader of the emulator can read it. */
function checkedFirmware(text: string): { hex: string; size: number } {
  if (text.length > MAX_FIRMWARE_CHARACTERS) throw new Error(`> ${MAX_FIRMWARE_CHARACTERS}`);
  const image = parseIntelHex(text, { flashBytes: ATMEGA328P_FLASH_BYTES });
  return { hex: text, size: image.size };
}

export function McuPanel() {
  const { s, locale } = useTexts();
  const service = useService();
  const project = useProject();
  const settings = useSettings();
  const [examples, setExamples] = useState<ExampleProgram[]>([]);
  const [message, setMessage] = useState<{ boardId: string; text: string; error: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(service.assetUrl('firmware/index.json'))
      .then((response) => (response.ok ? (response.json() as Promise<{ programs?: ExampleProgram[] }>) : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((index) => {
        if (!cancelled && Array.isArray(index.programs)) setExamples(index.programs);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [service]);

  if (!project) return <EmptyState title={s('noProject')} />;
  const boards = boardsOf(project);
  if (boards.length === 0) return <EmptyState title={s('noMcu')} text={s('mcuHint')} />;

  const store = (boardId: string, name: string, text: string): void => {
    try {
      const { hex, size } = checkedFirmware(text);
      updateSettings((current) => ({ ...current, firmware: { ...current.firmware, [boardId]: { name, hex } } }));
      setMessage({ boardId, text: `${s('firmwareLoaded')}: ${name} (${size} ${s('bytes')})`, error: false });
    } catch (error) {
      setMessage({ boardId, text: `${s('firmwareInvalid')}: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  };

  return (
    <div className="nl-sim-mcu" data-testid="sim-mcu">
      <p className="nl-sim-note">{s('mcuHint')}</p>
      {boards.map((board) => {
        const image = settings.firmware[board.id];
        return (
          <div className="nl-sim-board" key={board.id} data-board={board.reference} data-emulated={String(board.emulated)} data-firmware={image?.name ?? ''}>
            <div className="nl-sim-board__title">
              <Cpu {...ICON} />
              <strong>{board.reference}</strong>
              <span className="nl-sim-dim">{board.name}</span>
            </div>
            {board.emulated ? (
              <div className="nl-sim-board__row">
                <span className="nl-sim-board__firmware">
                  {s('firmware')}: {image ? image.name : s('noFirmware')}
                </span>
                <Select
                  value=""
                  ariaLabel={s('exampleFirmware')}
                  testId={`sim-mcu-example-${board.reference}`}
                  options={[{ value: '', label: s('chooseExample') }, ...examples.map((example) => ({ value: example.id, label: example.name[locale] }))]}
                  onChange={(exampleId) => {
                    const example = examples.find((candidate) => candidate.id === exampleId);
                    if (!example) return;
                    fetch(service.assetUrl(`firmware/${example.hex}`))
                      .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
                      .then((text) => store(board.id, example.hex, text))
                      .catch((error: unknown) => setMessage({ boardId: board.id, text: error instanceof Error ? error.message : String(error), error: true }));
                  }}
                />
                <label className="nl-button nl-button--secondary nl-sim-file">
                  <FileUp {...ICON} />
                  <span className="nl-button__label">{s('loadHex')}</span>
                  <input
                    type="file"
                    accept=".hex,.ihex,text/plain"
                    data-testid={`sim-mcu-file-${board.reference}`}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (!file) return;
                      if (file.size > MAX_FIRMWARE_CHARACTERS) {
                        setMessage({ boardId: board.id, text: s('firmwareInvalid'), error: true });
                        return;
                      }
                      void file.text().then((text) => store(board.id, file.name, text));
                    }}
                  />
                </label>
                {image && (
                  <IconButton
                    label={s('remove')}
                    icon={<Trash2 {...ICON} />}
                    onClick={() =>
                      updateSettings((current) => {
                        const { [board.id]: _removed, ...rest } = current.firmware;
                        return { ...current, firmware: rest };
                      })
                    }
                  />
                )}
              </div>
            ) : (
              <p className="nl-sim-note nl-sim-warn">{s('unsupportedBoard')}</p>
            )}
            {message?.boardId === board.id && (
              <p className={`nl-sim-note${message.error ? ' nl-sim-warn' : ''}`} data-testid="sim-mcu-message">
                {message.text}
              </p>
            )}
            {board.emulated && image && examples.some((example) => example.hex === image.name) && (
              <p className="nl-sim-note">{examples.find((example) => example.hex === image.name)?.description[locale]}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
