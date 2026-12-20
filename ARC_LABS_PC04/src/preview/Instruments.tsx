/**
 * Sanal laboratuvar cihazı panelleri: sayısal multimetre ve osiloskop.
 * Gösterilen tüm değerler simülasyon motorundan gelir (`measureWithMultimeter`,
 * `captureOscilloscope`); hiçbir ölçüm değeri uydurulmaz.
 */

import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { captureOscilloscope, formatEngineering, formatPercent, measureWithMultimeter, parseEngineeringValue } from '../index.ts';
import type { MultimeterMode, MultimeterReading, PinReference, Project, SimulationResult } from '../index.ts';
import { LinePlot } from './Plot.tsx';
import type { Series } from './Plot.tsx';

const MODES: [MultimeterMode, string][] = [
  ['dc-voltage', 'DC gerilim (V⎓)'],
  ['ac-voltage', 'AC gerilim (V~)'],
  ['dc-current', 'DC akım (A⎓)'],
  ['ac-current', 'AC akım (A~)'],
  ['resistance', 'Direnç (Ω)'],
  ['continuity', 'Süreklilik'],
  ['diode', 'Diyot testi'],
];

function pinKey(pin: PinReference): string {
  return `${pin.componentId}.${pin.pinId}`;
}

function parsePin(key: string): PinReference {
  const separator = key.lastIndexOf('.');
  return { componentId: key.slice(0, separator), pinId: key.slice(separator + 1) };
}

export function MultimeterPanel({ project }: { project: Project }): ReactElement {
  const pins = useMemo(() => {
    const keys = new Set<string>();
    for (const net of project.nets) for (const pin of net.pins) keys.add(pinKey(pin));
    for (const wire of project.wires) {
      keys.add(pinKey(wire.from));
      keys.add(pinKey(wire.to));
    }
    return Array.from(keys);
  }, [project]);
  const [mode, setMode] = useState<MultimeterMode>('dc-voltage');
  const [positive, setPositive] = useState('');
  const [negative, setNegative] = useState('');
  const [reading, setReading] = useState<MultimeterReading | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCurrent = mode === 'dc-current' || mode === 'ac-current';
  const first = positive !== '' && pins.includes(positive) ? positive : (pins[0] ?? '');
  const second = negative !== '' && pins.includes(negative) ? negative : (pins[pins.length - 1] ?? '');

  const measure = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const config = isCurrent ? { mode, seriesPin: parsePin(first) } : { mode, positive: parsePin(first), negative: parsePin(second) };
      setReading(await measureWithMultimeter(project, config));
    } catch (cause) {
      setReading(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h3>Sanal multimetre</h3>
      <div className="form-row">
        <label>
          Kip
          <select value={mode} onChange={(event) => setMode(event.target.value as MultimeterMode)}>
            {MODES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {isCurrent ? 'Seri bağlanan bacak' : 'Kırmızı prob (+)'}
          <select value={first} onChange={(event) => setPositive(event.target.value)}>
            {pins.map((pin) => (
              <option key={pin}>{pin}</option>
            ))}
          </select>
        </label>
        {!isCurrent && (
          <label>
            Siyah prob (−)
            <select value={second} onChange={(event) => setNegative(event.target.value)}>
              {pins.map((pin) => (
                <option key={pin}>{pin}</option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={() => void measure()} disabled={busy || pins.length === 0}>
          {busy ? 'Ölçülüyor…' : 'Ölç'}
        </button>
      </div>
      <div className="meter-display" data-testid="multimeter-display">
        {reading === null ? '— — —' : reading.display}
      </div>
      {reading !== null && (
        <p className="note">
          {reading.overload ? 'Aşırı yük (OL). ' : ''}
          {reading.reliable ? 'Ölçüm, cihaz giriş empedansının devreyi yüklemesi dahil edilerek hesaplandı.' : 'Bu okuma güvenilir değil; tanılamalara bakın.'}
        </p>
      )}
      {error !== null && <p className="diag error">{error}</p>}
      {reading?.diagnostics.map((entry) => (
        <p key={entry.id} className={`diag ${entry.severity}`}>
          <b>{entry.code}</b> {entry.message}
        </p>
      ))}
    </section>
  );
}

const TIME_DIVISIONS = [1e-6, 2e-6, 5e-6, 10e-6, 20e-6, 50e-6, 100e-6, 200e-6, 500e-6, 1e-3, 2e-3, 5e-3, 10e-3, 20e-3, 50e-3, 100e-3];

export function OscilloscopePanel({ result }: { result: SimulationResult }): ReactElement | null {
  const signals = result.waveforms?.signals ?? [];
  const voltageSignals = signals.filter((signal) => signal.quantity === 'voltage');
  const available = voltageSignals.length > 0 ? voltageSignals : signals;
  const duration = result.waveforms !== undefined && result.waveforms.time.length > 1 ? (result.waveforms.time[result.waveforms.time.length - 1] as number) - (result.waveforms.time[0] as number) : 0;
  const defaultDivision = TIME_DIVISIONS.find((value) => value * 10 >= duration / 4) ?? 100e-3;
  const [channelA, setChannelA] = useState('');
  const [channelB, setChannelB] = useState('');
  const [timeDivision, setTimeDivision] = useState(0);
  const [edge, setEdge] = useState<'rising' | 'falling'>('rising');
  const [level, setLevel] = useState('');
  if (available.length === 0 || duration <= 0) return null;
  const a = available.some((signal) => signal.id === channelA) ? channelA : (available[0]?.id ?? '');
  const b = channelB === '-' ? '' : available.some((signal) => signal.id === channelB) ? channelB : (available[1]?.id ?? '');
  const division = timeDivision > 0 ? timeDivision : defaultDivision;
  const source = available.find((signal) => signal.id === a);
  let middle = 0;
  if (source !== undefined) {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const value of source.values) {
      if (value < low) low = value;
      if (value > high) high = value;
    }
    middle = (low + high) / 2;
  }
  let triggerLevel = middle;
  try {
    if (level.trim() !== '') triggerLevel = parseEngineeringValue(level);
  } catch {
    triggerLevel = middle;
  }
  const channels = [a, b].filter((id) => id !== '').map((signalId) => ({ signalId }));
  const capture = captureOscilloscope(result, {
    channels,
    timePerDivision: division,
    trigger: { source: a, level: triggerLevel, edge, mode: 'auto' },
    samples: 1000,
  });
  const series: Series[] = capture.channels.map((channel) => ({ id: channel.signalId, label: `${channel.label} (${formatEngineering(channel.voltsPerDivision, channel.unit, { digits: 3 })}/böl)`, x: channel.time, y: channel.values }));
  return (
    <section className="panel">
      <h3>Sanal osiloskop</h3>
      <div className="form-row">
        <label>
          Kanal A
          <select value={a} onChange={(event) => setChannelA(event.target.value)}>
            {available.map((signal) => (
              <option key={signal.id} value={signal.id}>
                {signal.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kanal B
          <select value={b === '' ? '-' : b} onChange={(event) => setChannelB(event.target.value)}>
            <option value="-">kapalı</option>
            {available.map((signal) => (
              <option key={signal.id} value={signal.id}>
                {signal.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Zaman / bölme
          <select value={division} onChange={(event) => setTimeDivision(Number(event.target.value))}>
            {TIME_DIVISIONS.map((value) => (
              <option key={value} value={value}>
                {formatEngineering(value, 's', { digits: 3 })}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tetikleme kenarı
          <select value={edge} onChange={(event) => setEdge(event.target.value as 'rising' | 'falling')}>
            <option value="rising">yükselen ↑</option>
            <option value="falling">düşen ↓</option>
          </select>
        </label>
        <label>
          Tetikleme seviyesi (V)
          <input value={level} placeholder={formatEngineering(middle, 'V', { digits: 3 })} onChange={(event) => setLevel(event.target.value)} />
        </label>
      </div>
      <p className="note">
        {capture.triggered ? `Tetiklendi: t = ${formatEngineering(capture.triggerTime ?? 0, 's', { digits: 4 })}` : 'Tetikleme koşulu bulunamadı (otomatik kip: serbest çalışma).'} · Pencere{' '}
        {formatEngineering(capture.windowStart, 's', { digits: 4 })} … {formatEngineering(capture.windowEnd, 's', { digits: 4 })} · Örnekleme aralığı{' '}
        {formatEngineering(capture.sampleInterval, 's', { digits: 3 })}
      </p>
      <LinePlot series={series} xUnit="s" yUnit="V" divisions={{ x: 10, y: 8 }} height={280} />
      <table>
        <thead>
          <tr>
            <th>Kanal</th>
            <th>Tepe (maks)</th>
            <th>En küçük</th>
            <th>Tepeden tepeye</th>
            <th>Ortalama</th>
            <th>RMS</th>
            <th>Frekans</th>
            <th>Görev oranı</th>
          </tr>
        </thead>
        <tbody>
          {capture.channels.map((channel) => (
            <tr key={channel.signalId}>
              <td>{channel.label}</td>
              <td>{formatEngineering(channel.measurements.maximum, channel.unit, { digits: 4 })}</td>
              <td>{formatEngineering(channel.measurements.minimum, channel.unit, { digits: 4 })}</td>
              <td>{formatEngineering(channel.measurements.peakToPeak, channel.unit, { digits: 4 })}</td>
              <td>{formatEngineering(channel.measurements.mean, channel.unit, { digits: 4 })}</td>
              <td>{formatEngineering(channel.measurements.rms, channel.unit, { digits: 4 })}</td>
              <td>{channel.measurements.frequency === null ? '—' : formatEngineering(channel.measurements.frequency, 'Hz', { digits: 4 })}</td>
              <td>{channel.measurements.dutyCycle === null ? '—' : formatPercent(channel.measurements.dutyCycle)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {capture.diagnostics.map((entry) => (
        <p key={entry.id} className={`diag ${entry.severity}`}>
          <b>{entry.code}</b> {entry.message}
        </p>
      ))}
    </section>
  );
}
