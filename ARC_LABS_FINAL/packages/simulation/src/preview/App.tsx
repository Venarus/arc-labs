/**
 * NOTREDA Labs — @notreda/simulation bağımsız sınama uygulaması (Türkçe).
 *
 * Amaç: simülasyon motorunu diğer dört modül olmadan sınamak. Hesaplamalar bir
 * Web Worker içinde yürür (arayüz iş parçacığı bloklanmaz); gösterilen tüm
 * sayılar motorun gerçek çıktısıdır.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { EXAMPLES } from '../../examples/catalog.ts';
import type { ExampleDefinition } from '../../examples/catalog.ts';
import { evaluateChecks } from '../../examples/runner.ts';
import {
  CAPABILITY_LABELS_TR,
  SCHEMA_VERSION,
  SimulationWorkerClient,
  createDefaultRegistry,
  formatEngineering,
  fromWebWorker,
  importSpiceNetlist,
  parseEngineeringValue,
} from '../index.ts';
import type { AnalysisSpec, Diagnostic, Project, RemoteSimulationHandle, SimulationProgress, SimulationRequest, SimulationResult } from '../index.ts';
import { MultimeterPanel, OscilloscopePanel } from './Instruments.tsx';
import { DigitalPlot, LinePlot } from './Plot.tsx';
import type { Series } from './Plot.tsx';

type AnalysisKind = 'dc' | 'dc-sweep' | 'ac' | 'transient' | 'digital';

const ANALYSIS_LABELS: Record<string, string> = {
  dc: 'DC çalışma noktası',
  'dc-sweep': 'DC taraması',
  ac: 'AC frekans analizi (küçük sinyal)',
  transient: 'Geçici durum (zaman alanı)',
  digital: 'Sayısal (olay güdümlü)',
  mixed: 'Karma sinyal (analog + sayısal)',
};

const STATUS_LABELS: Record<string, string> = {
  completed: 'Tamamlandı',
  failed: 'Başarısız',
  cancelled: 'İptal edildi',
  partial: 'Kısmi sonuç',
};

const CATEGORY_LABELS: Record<ExampleDefinition['category'], string> = { dc: 'DC', ac: 'AC', transient: 'Geçici', digital: 'Sayısal', mixed: 'Karma' };

const SAMPLE_NETLIST = `* NOTREDA Labs ornek netlist: RC alcak geciren suzgec
V1 in 0 PULSE(0 5 0 1u 1u 0.5m 1m)
R1 in out 1k
C1 out 0 100n
.tran 5u 3m
.end
`;

interface FieldSpec {
  key: string;
  label: string;
  kind: 'number' | 'select';
  options?: [string, string][];
  optional?: boolean;
  /** Bu değer seçiliyken alan isteğe yazılmaz (motor varsayılanı). */
  omitWhen?: string;
}

const FIELDS: Record<AnalysisKind, FieldSpec[]> = {
  dc: [],
  'dc-sweep': [
    { key: 'sourceComponentId', label: 'Taranan kaynak', kind: 'select' },
    { key: 'start', label: 'Başlangıç', kind: 'number' },
    { key: 'stop', label: 'Bitiş', kind: 'number' },
    { key: 'points', label: 'Nokta sayısı', kind: 'number' },
  ],
  ac: [
    {
      key: 'sweep',
      label: 'Tarama',
      kind: 'select',
      options: [
        ['decade', 'logaritmik (dekat)'],
        ['octave', 'logaritmik (oktav)'],
        ['linear', 'doğrusal'],
      ],
    },
    { key: 'startFrequency', label: 'Başlangıç frekansı (Hz)', kind: 'number' },
    { key: 'stopFrequency', label: 'Bitiş frekansı (Hz)', kind: 'number' },
    { key: 'points', label: 'Nokta (dekat/oktav başına veya toplam)', kind: 'number' },
  ],
  transient: [
    { key: 'stopTime', label: 'Süre (s)', kind: 'number' },
    { key: 'maxStep', label: 'En büyük adım (s)', kind: 'number', optional: true },
    {
      key: 'startMode',
      label: 'Başlangıç',
      kind: 'select',
      omitWhen: 'auto',
      options: [
        ['auto', 'otomatik'],
        ['operating-point', 'DC çalışma noktası'],
        ['initial-conditions', 'başlangıç koşulları'],
      ],
    },
  ],
  digital: [{ key: 'stopTime', label: 'Süre (s)', kind: 'number' }],
};

const DEFAULTS: Record<AnalysisKind, Record<string, string>> = {
  dc: {},
  'dc-sweep': { start: '0', stop: '5', points: '51' },
  ac: { sweep: 'decade', startFrequency: '10', stopFrequency: '100k', points: '20' },
  transient: { stopTime: '10m', maxStep: '', startMode: 'auto' },
  digital: { stopTime: '10u' },
};

function kindOf(analysis: AnalysisSpec): AnalysisKind {
  return analysis.type === 'mixed' ? 'transient' : analysis.type;
}

function formOf(analysis: AnalysisSpec): Record<string, string> {
  const kind = kindOf(analysis);
  const values: Record<string, string> = { ...DEFAULTS[kind] };
  const record = analysis as unknown as Record<string, unknown>;
  for (const field of FIELDS[kind]) {
    const value = record[field.key];
    if (typeof value === 'number') values[field.key] = String(value);
    else if (typeof value === 'string') values[field.key] = value;
  }
  return values;
}

/** Form değerlerinden analiz isteği kurar; tür değişmediyse örneğin olayları ve sondaları korunur. */
function buildRequest(base: SimulationRequest, kind: AnalysisKind, form: Record<string, string>): SimulationRequest {
  const sameKind = kindOf(base.analysis) === kind;
  const analysis: Record<string, unknown> = sameKind ? { ...base.analysis } : { type: kind };
  for (const field of FIELDS[kind]) {
    const text = (form[field.key] ?? '').trim();
    if (field.omitWhen !== undefined && text === field.omitWhen) {
      delete analysis[field.key];
      continue;
    }
    if (text === '') {
      if (field.optional === true) delete analysis[field.key];
      else throw new Error(`"${field.label}" alanı boş bırakılamaz.`);
      continue;
    }
    analysis[field.key] = field.kind === 'number' ? parseEngineeringValue(text) : text;
  }
  const request: SimulationRequest = { schemaVersion: SCHEMA_VERSION, analysis: analysis as unknown as AnalysisSpec };
  if (sameKind && base.probes !== undefined) request.probes = base.probes;
  return request;
}

function DiagnosticList({ diagnostics }: { diagnostics: Diagnostic[] }): ReactElement {
  if (diagnostics.length === 0) return <p className="note">Tanılama yok.</p>;
  const order = { error: 0, warning: 1, info: 2 } as const;
  const sorted = [...diagnostics].sort((first, second) => order[first.severity] - order[second.severity]);
  return (
    <ul className="diagnostics">
      {sorted.map((entry) => (
        <li key={entry.id} className={`diag ${entry.severity}`}>
          <b>{entry.severity === 'error' ? 'HATA' : entry.severity === 'warning' ? 'UYARI' : 'BİLGİ'}</b> <code>{entry.code}</code> {entry.message}
          {entry.hint !== undefined && <span className="hint"> — {entry.hint}</span>}
          {entry.componentIds.length > 0 && <span className="refs"> [{entry.componentIds.join(', ')}]</span>}
        </li>
      ))}
    </ul>
  );
}

function fmt(value: number | null | undefined, unit: string): string {
  // Birimsiz oranlar (kazanç, görev oranı), açı ve dB değerleri SI öneki almaz.
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : formatEngineering(value, unit, { digits: 5, noPrefix: unit === '' || unit === '°' || unit === 'dB' });
}

function ResultView({ result, example, wallMs }: { result: SimulationResult; example: ExampleDefinition | null; wallMs: number }): ReactElement {
  const registry = useMemo(() => createDefaultRegistry(), []);
  const waveforms = result.waveforms;
  const groups = new Map<string, Series[]>();
  if (waveforms !== undefined) {
    for (const signal of waveforms.signals) {
      const list = groups.get(signal.unit) ?? [];
      if (list.length < 8) list.push({ id: signal.id, label: signal.label, x: waveforms.time, y: signal.values });
      groups.set(signal.unit, list);
    }
  }
  const response = result.frequencyResponse;
  const frequencySignals = response === undefined ? [] : response.transfer !== undefined ? [response.transfer] : response.signals.slice(0, 6);
  const checks = example === null ? [] : evaluateChecks(example, result);
  // Bağlanmamış bacakların örtük tek bacaklı düğümleri ("node:…") tabloda gösterilmez.
  const allNodes = Object.entries(result.nodeVoltages);
  const nodes = allNodes.filter(([id]) => !id.startsWith('node:'));
  const hiddenNodes = allNodes.length - nodes.length;
  const components = Object.values(result.components);
  return (
    <>
      <section className="panel">
        <h3>Sonuç özeti</h3>
        <div className="summary">
          <span className={`badge ${result.status}`} data-testid="result-status">
            {STATUS_LABELS[result.status] ?? result.status}
          </span>
          <span>{ANALYSIS_LABELS[result.analysis] ?? result.analysis}</span>
          <span>Simülasyon zamanı: {fmt(result.simulationTime, 's')}</span>
          <span>Kaynakların verdiği güç: {fmt(result.totalPowerDelivered, 'W')}</span>
          <span>Harcanan güç: {fmt(result.totalPowerDissipated, 'W')}</span>
        </div>
      </section>

      {checks.length > 0 && (
        <section className="panel">
          <h3>Doğrulama: beklenen (analitik / bağımsız referans) ↔ ölçülen</h3>
          <table>
            <thead>
              <tr>
                <th>Büyüklük</th>
                <th>Beklenen</th>
                <th>Ölçülen</th>
                <th>Hata</th>
                <th>Tolerans</th>
                <th>Durum</th>
              </tr>
            </thead>
            <tbody>
              {checks.map((check) => (
                <tr key={check.name}>
                  <td title={check.source}>{check.name}</td>
                  <td>{check.unit === 'mantık' ? check.expected : fmt(check.expected, check.unit)}</td>
                  <td>{check.unit === 'mantık' ? check.actual : fmt(check.actual, check.unit)}</td>
                  <td>{(check.toleranceKind === 'absolute' ? check.absoluteError : check.relativeError).toExponential(2)}</td>
                  <td>
                    {check.tolerance.toExponential(0)} ({check.toleranceKind === 'absolute' ? 'mutlak' : 'göreli'})
                  </td>
                  <td className={check.passed ? 'ok' : 'bad'}>{check.passed ? 'geçti' : 'KALDI'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {Array.from(groups.entries()).map(([unit, series]) => (
        <section className="panel" key={unit}>
          <h3>Dalga biçimleri ({unit === 'V' ? 'gerilim' : unit === 'A' ? 'akım' : unit === 'W' ? 'güç' : unit})</h3>
          <LinePlot series={series} xUnit="s" yUnit={unit} />
          {waveforms?.decimated === true && <p className="note">Bellek sınırı nedeniyle kayıt seyreltildi (her {waveforms.storedEvery} adımdan biri saklandı).</p>}
        </section>
      ))}

      {waveforms !== undefined && waveforms.digital.length > 0 && (
        <section className="panel">
          <DigitalPlot traces={waveforms.digital.slice(0, 16)} stopTime={result.simulationTime} />
        </section>
      )}

      {response !== undefined && frequencySignals.length > 0 && (
        <section className="panel">
          <h3>Bode diyagramı</h3>
          <LinePlot title="Genlik" logX xUnit="Hz" yUnit="dB" series={frequencySignals.map((signal) => ({ id: signal.id, label: signal.label, x: response.frequencies, y: signal.magnitudeDb }))} />
          <LinePlot title="Faz" logX xUnit="Hz" yUnit="°" height={200} series={frequencySignals.map((signal) => ({ id: signal.id, label: signal.label, x: response.frequencies, y: signal.phaseDeg }))} />
          {response.resonance !== undefined && (
            <p className="note">
              Rezonans: {fmt(response.resonance.frequency, 'Hz')} · Q = {response.resonance.qualityFactor?.toFixed(4) ?? '—'} · bant genişliği {fmt(response.resonance.bandwidth, 'Hz')}
            </p>
          )}
          {response.cutoffFrequencies !== undefined && response.cutoffFrequencies.length > 0 && (
            <p className="note">−3 dB kesim frekansları: {response.cutoffFrequencies.map((value) => fmt(value, 'Hz')).join(', ')}</p>
          )}
        </section>
      )}

      {result.sweep !== undefined && (
        <section className="panel">
          <h3>DC taraması ({result.sweep.sourceComponentId})</h3>
          {Array.from(new Set(result.sweep.signals.map((signal) => signal.unit))).map((unit) => (
            <LinePlot
              key={unit}
              xUnit="V"
              yUnit={unit}
              height={210}
              series={(result.sweep?.signals ?? []).filter((signal) => signal.unit === unit).map((signal) => ({ id: signal.id, label: signal.label, x: result.sweep?.values ?? [], y: signal.values }))}
            />
          ))}
        </section>
      )}

      {result.waveforms !== undefined && <OscilloscopePanel result={result} />}

      <div className="columns">
        {nodes.length > 0 && (
          <section className="panel">
            <h3>Düğüm gerilimleri{result.analysis === 'dc' ? '' : result.analysis === 'ac' || result.analysis === 'dc-sweep' ? ' (DC çalışma noktası)' : ' (son an)'}</h3>
            <table>
              <thead>
                <tr>
                  <th>Düğüm</th>
                  <th>Gerilim</th>
                  {result.digitalNodeLevels !== undefined && <th>Mantık</th>}
                </tr>
              </thead>
              <tbody>
                {nodes.map(([id, value]) => (
                  <tr key={id}>
                    <td>{id}</td>
                    <td>{fmt(value, 'V')}</td>
                    {result.digitalNodeLevels !== undefined && <td>{result.digitalNodeLevels[id] ?? '—'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {hiddenNodes > 0 && <p className="note">{hiddenNodes} bağlanmamış bacak düğümü gizlendi.</p>}
          </section>
        )}
        {nodes.length === 0 && result.digitalNodeLevels !== undefined && (
          <section className="panel">
            <h3>Düğüm mantık seviyeleri (son an)</h3>
            <table>
              <tbody>
                {Object.entries(result.digitalNodeLevels).map(([id, level]) => (
                  <tr key={id}>
                    <td>{id}</td>
                    <td>{level}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <section className="panel">
          <h3>Bileşenler: akım, güç ve durum</h3>
          <table>
            <thead>
              <tr>
                <th>Bileşen</th>
                <th>Model</th>
                <th>Bacak akımları (içeri)</th>
                <th>Güç</th>
                <th>Durum / görsel çıktı</th>
              </tr>
            </thead>
            <tbody>
              {components.map((component) => {
                const model = component.modelId === null ? undefined : registry.get(component.modelId);
                const flagged = model !== undefined && model.capability !== 'validated-full' && model.capability !== 'validated-simplified';
                const state = { ...component.state, ...(component.visual ?? {}) } as Record<string, unknown>;
                return (
                  <tr key={component.componentId}>
                    <td>{component.componentId}</td>
                    <td>
                      {component.modelId ?? '—'}
                      {flagged && <span className="badge experimental">{CAPABILITY_LABELS_TR[model.capability]}</span>}
                    </td>
                    <td>
                      {Object.entries(component.pinCurrents)
                        .slice(0, 4)
                        .map(([pin, value]) => `${pin}: ${fmt(value, 'A')}`)
                        .join(' · ')}
                    </td>
                    <td>{fmt(component.power, 'W')}</td>
                    <td className="state">
                      {Object.entries(state)
                        .slice(0, 6)
                        .map(([key, value]) => `${key}=${typeof value === 'number' ? Number(value.toPrecision(4)) : typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
                        .join(' ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>

      <section className="panel">
        <h3>Elektriksel tanılama</h3>
        <DiagnosticList diagnostics={result.diagnostics} />
      </section>

      <section className="panel">
        <h3>Başarım ve yakınsama</h3>
        <div className="metrics" data-testid="performance">
          <span>Kurulum: {result.performance.buildMs.toFixed(2)} ms</span>
          <span>Çözüm: {result.performance.solveMs.toFixed(2)} ms</span>
          <span>Motor toplam: {result.performance.totalMs.toFixed(2)} ms</span>
          <span>İşçi gidiş-dönüş: {wallMs.toFixed(1)} ms</span>
          <span>Bilinmeyen: {result.performance.unknowns}</span>
          <span>Sıfır olmayan: {result.performance.nonzeros}</span>
          <span>Eleman: {result.performance.elementCount}</span>
          <span>Çözücü: {result.convergence.solver === 'dense' ? 'yoğun LU' : result.convergence.solver === 'sparse' ? 'seyrek LU' : '—'}</span>
          <span>Yöntem: {result.convergence.method}</span>
          <span>Newton yinelemesi: {result.convergence.iterations}</span>
          <span>Yakınsadı: {result.convergence.converged ? 'evet' : 'hayır'}</span>
          <span>Artık: {result.convergence.residualNorm.toExponential(2)}</span>
          {result.convergence.acceptedSteps !== undefined && (
            <span>
              Zaman adımı: {result.convergence.acceptedSteps} kabul / {result.convergence.rejectedSteps ?? 0} ret
            </span>
          )}
        </div>
      </section>
    </>
  );
}

export function App(): ReactElement {
  const query = useMemo(() => new URLSearchParams(window.location.search), []);
  const initial = EXAMPLES.find((entry) => entry.id === query.get('ornek')) ?? (EXAMPLES[0] as ExampleDefinition);
  const [example, setExample] = useState<ExampleDefinition | null>(initial);
  const [project, setProject] = useState<Project>(initial.project);
  const [baseRequest, setBaseRequest] = useState<SimulationRequest>(initial.request);
  const [kind, setKind] = useState<AnalysisKind>(kindOf(initial.request.analysis));
  const [form, setForm] = useState<Record<string, string>>(formOf(initial.request.analysis));
  const [netlist, setNetlist] = useState(SAMPLE_NETLIST);
  const [importDiagnostics, setImportDiagnostics] = useState<Diagnostic[]>([]);
  const [status, setStatus] = useState<'idle' | 'running' | 'paused'>('idle');
  const [progress, setProgress] = useState<SimulationProgress | null>(null);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [resultExample, setResultExample] = useState<ExampleDefinition | null>(null);
  const [wallMs, setWallMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const clientRef = useRef<SimulationWorkerClient | null>(null);
  const handleRef = useRef<RemoteSimulationHandle | null>(null);
  const registry = useMemo(() => createDefaultRegistry(), []);
  const counts = useMemo(() => registry.countByCapability(), [registry]);

  useEffect(() => {
    const worker = new Worker(new URL('../workers/simulation.worker.ts', import.meta.url), { type: 'module' });
    const client = new SimulationWorkerClient(fromWebWorker(worker));
    clientRef.current = client;
    return () => {
      clientRef.current = null;
      void client.terminate();
    };
  }, []);

  const select = (next: ExampleDefinition): void => {
    setExample(next);
    setProject(next.project);
    setBaseRequest(next.request);
    setKind(kindOf(next.request.analysis));
    setForm(formOf(next.request.analysis));
    setImportDiagnostics([]);
    setResult(null);
    setError(null);
  };

  const importNetlist = (): void => {
    const imported = importSpiceNetlist(netlist);
    setImportDiagnostics(imported.diagnostics);
    if (!imported.ok || imported.project === null) return;
    const first: SimulationRequest = imported.requests[0] ?? { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } };
    setExample(null);
    setProject(imported.project);
    setBaseRequest(first);
    setKind(kindOf(first.analysis));
    setForm(formOf(first.analysis));
    setResult(null);
    setError(null);
  };

  const start = async (): Promise<void> => {
    const client = clientRef.current;
    if (client === null || status !== 'idle') return;
    setError(null);
    let request: SimulationRequest;
    try {
      request = buildRequest(baseRequest, kind, form);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    setStatus('running');
    setProgress(null);
    const started = performance.now();
    try {
      await client.ready;
      const loaded = await client.loadProject(project);
      if (!loaded.ok) {
        setImportDiagnostics(loaded.diagnostics);
        setError('Proje yüklenemedi; tanılamalara bakın.');
        return;
      }
      const handle = client.start(request);
      handleRef.current = handle;
      handle.onProgress(setProgress);
      const finished = await handle.result;
      setWallMs(performance.now() - started);
      setResult(finished);
      // Örnek denetimleri yalnızca istek değiştirilmediyse anlamlıdır.
      setResultExample(example !== null && JSON.stringify(request) === JSON.stringify(example.request) ? example : null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      handleRef.current = null;
      setStatus('idle');
    }
  };

  // ?otomatik=1: sayfa açılınca seçili örneği çalıştırır (otomatik ekran görüntüsü için).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (query.get('otomatik') === '1' && !autoStarted.current) {
      autoStarted.current = true;
      void start();
    }
  });

  const sources = project.components.filter((component) => registry.get(component.definitionId)?.sourceTerminals !== undefined).map((component) => component.id);
  const fields = FIELDS[kind];
  return (
    <div className="app">
      <header>
        <h1>
          NOTREDA <span>Labs</span>
        </h1>
        <p>Simülasyon motoru sınama uygulaması · @notreda/simulation · şema {SCHEMA_VERSION}</p>
        <p className="catalog">
          Model kaydı: {counts['validated-full']} tam doğrulanmış · {counts['validated-simplified']} basitleştirilmiş doğrulanmış ·{' '}
          <span className="warn">{counts.experimental} deneysel</span> · <span className="muted">{counts['not-implemented']} uygulanmadı</span>
        </p>
      </header>
      <aside>
        <h2>Örnek devreler</h2>
        <ul className="examples">
          {EXAMPLES.map((entry) => (
            <li key={entry.id}>
              <button type="button" className={example?.id === entry.id ? 'active' : ''} onClick={() => select(entry)}>
                <span className="tag">{CATEGORY_LABELS[entry.category]}</span>
                {entry.title}
              </button>
            </li>
          ))}
        </ul>
        <h2>SPICE netlist içe aktar</h2>
        <textarea value={netlist} onChange={(event) => setNetlist(event.target.value)} spellCheck={false} rows={8} />
        <button type="button" onClick={importNetlist}>
          Netlist içe aktar
        </button>
        <p className="note">Desteklenen alt küme: R, C, L, V, I, D, Q, M (seviye 1), E, G, F, H, X; .model, .subckt, .op, .dc, .ac, .tran. Komut çalıştıran yönergeler (.control, .shell …) reddedilir.</p>
        {importDiagnostics.length > 0 && <DiagnosticList diagnostics={importDiagnostics} />}
      </aside>
      <main>
        <section className="panel">
          <h2 data-testid="circuit-title">{example?.title ?? project.name}</h2>
          <p>{example?.description ?? 'İçe aktarılan SPICE netlist devresi.'}</p>
          <p className="note">
            {project.components.length} bileşen · {project.nets.length} ağ · {project.wires.length} kablo
          </p>
          {example !== null && (
            <ul className="limitations">
              {example.limitations.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <h3>Simülasyon yapılandırması</h3>
          <div className="form-row">
            <label>
              Analiz türü
              <select
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as AnalysisKind;
                  setKind(next);
                  setForm(kindOf(baseRequest.analysis) === next ? formOf(baseRequest.analysis) : { ...DEFAULTS[next], sourceComponentId: sources[0] ?? '' });
                }}
              >
                {(['dc', 'dc-sweep', 'ac', 'transient', 'digital'] as const).map((value) => (
                  <option key={value} value={value}>
                    {ANALYSIS_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            {fields.map((field) => (
              <label key={field.key}>
                {field.label}
                {field.kind === 'select' ? (
                  <select value={form[field.key] ?? ''} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })}>
                    {(field.options ?? sources.map((id): [string, string] => [id, id])).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input value={form[field.key] ?? ''} placeholder={field.optional === true ? 'otomatik' : ''} onChange={(event) => setForm({ ...form, [field.key]: event.target.value })} />
                )}
              </label>
            ))}
          </div>
          <div className="controls">
            <button type="button" className="primary" onClick={() => void start()} disabled={status !== 'idle'} data-testid="start">
              ▶ Başlat
            </button>
            <button
              type="button"
              disabled={status === 'idle'}
              onClick={() => {
                if (status === 'running') {
                  handleRef.current?.pause();
                  setStatus('paused');
                } else {
                  handleRef.current?.resume();
                  setStatus('running');
                }
              }}
            >
              {status === 'paused' ? '⏵ Sürdür' : '⏸ Duraklat'}
            </button>
            <button type="button" className="danger" disabled={status === 'idle'} onClick={() => handleRef.current?.cancel()}>
              ■ Durdur
            </button>
            {status !== 'idle' && (
              <span className="progress">
                <progress value={progress?.fraction ?? 0} max={1} /> %{Math.round((progress?.fraction ?? 0) * 100)} · t = {fmt(progress?.simulationTime ?? 0, 's')}
              </span>
            )}
          </div>
          <p className="note">Sayılar mühendislik önekiyle yazılabilir (ör. 10m, 4.7k, 100n). Hesaplama Web Worker içinde yürür; arayüz yanıt vermeye devam eder.</p>
          {error !== null && <p className="diag error">{error}</p>}
        </section>

        {result !== null && <ResultView result={result} example={resultExample} wallMs={wallMs} />}
        <MultimeterPanel project={project} />
      </main>
      <footer>
        Bu uygulama yalnızca simülasyon motorunu sınamak içindir; NOTREDA Labs ana arayüzü değildir. Simülasyon sonuçları fiziksel bir devrenin güvenliğini garanti etmez. Deneysel ve uygulanmamış modeller açıkça etiketlenir.
      </footer>
    </div>
  );
}
