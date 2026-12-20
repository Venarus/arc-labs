/**
 * Sanal sayısal multimetre.
 *
 * Ölçüm, cihazın eşdeğer devresi proje anlık görüntüsünün BİR KOPYASINA
 * eklenerek ve motor gerçekten çalıştırılarak yapılır; böylece cihazın yükleme
 * etkisi (giriş direnci, şönt gerilim düşümü) sonuçta yer alır:
 *   - gerilim: problar arasına giriş direnci (varsayılan 10 MΩ),
 *   - akım: seçilen bacağın bağlantısı açılır ve araya şönt direnci girer,
 *   - direnç / süreklilik / diyot: açık devre gerilimi V_oc ve seri direnci
 *     R_s olan test kaynağı; R = V_ölçülen / I_test.
 * Direnç ölçümünden önce devre cihaz bağlı DEĞİLKEN çözülür: devre enerjiliyse
 * (problar arasında gerilim veya akım veren bir kaynak varsa) ölçüm güvenilmez
 * olarak işaretlenir ve uyarı verilir.
 *
 * Yetkili proje durumuna dokunulmaz; eklenen bileşenlerin kimlikleri `__dmm_` ile başlar.
 */

import { DiagnosticCollector } from '../diagnostics/collector.ts';
import { SimulationEngine } from '../engine/engine.ts';
import type { SimulationEngineOptions } from '../engine/engine.ts';
import type { Locale } from '../locales/index.ts';
import { SCHEMA_VERSION } from '../shared/types.ts';
import type { ComponentInstance, Diagnostic, EnvironmentInputs, PinReference, Project, SimulationResult } from '../shared/types.ts';
import { formatEngineering } from '../shared/units.ts';
import { measureWaveform } from './measurements.ts';

export type MultimeterMode = 'dc-voltage' | 'ac-voltage' | 'dc-current' | 'ac-current' | 'resistance' | 'continuity' | 'diode';

export interface MultimeterConfig {
  mode: MultimeterMode;
  /** Gerilim, direnç, süreklilik ve diyot kiplerinde kırmızı (+) ve siyah (COM) prob. */
  positive?: PinReference;
  negative?: PinReference;
  /**
   * Akım kiplerinde: bağlantısı açılıp araya cihazın girdiği bacak (projede kullanılan
   * bacak kimliğiyle). Pozitif okuma, akımın ağdan bu bacağa doğru aktığını gösterir.
   */
  seriesPin?: PinReference;
  /** Gerilim kipi giriş direnci (Ω, varsayılan 10 MΩ). */
  inputResistance?: number;
  /** Akım kipi şönt direnci (Ω, varsayılan 0,1 Ω). */
  shuntResistance?: number;
  /** Direnç/diyot test kaynağı açık devre gerilimi (V, varsayılan 3 V). */
  openCircuitVoltage?: number;
  /** Test kaynağı kısa devre akımı (A): direnç 0,1 mA, diyot/süreklilik 1 mA varsayılan. */
  testCurrent?: number;
  /** Süreklilik eşiği (Ω, varsayılan 50). */
  continuityThreshold?: number;
  /** Tam ölçek değeri; aşılırsa "OL" (verilmezse otomatik aralık varsayılır). */
  range?: number;
  /** AC kipleri: ölçüm penceresi (geçici durum analizi). */
  window?: { duration: number; settle?: number; maxStep?: number };
}

export interface MultimeterReading {
  mode: MultimeterMode;
  /** Okunan değer; aşırı yük / açık devre durumunda null. */
  value: number | null;
  unit: 'V' | 'A' | 'Ω';
  /** Türkçe biçimlendirilmiş gösterge metni (ör. "4,76 V", "OL"). */
  display: string;
  overload: boolean;
  /** false: ölçüm koşulları güvenilir sonuç vermiyor (ör. enerjili devrede direnç). */
  reliable: boolean;
  /** Süreklilik kipinde: eşik altında mı (sesli uyarı). */
  continuity?: boolean;
  /** AC kiplerinde DC bileşen ve ölçülen frekans. */
  dcComponent?: number;
  frequency?: number | null;
  diagnostics: Diagnostic[];
  /** Ölçümü üreten simülasyon sonucu (cihaz bağlıyken). */
  simulation: SimulationResult | null;
}

export interface InstrumentRunOptions {
  engine?: SimulationEngineOptions;
  environment?: EnvironmentInputs;
  locale?: Locale;
}

const SHUNT_ID = '__dmm_shunt';
const INPUT_ID = '__dmm_input';
const SOURCE_ID = '__dmm_source';

function cloneProject(project: Project): Project {
  return JSON.parse(JSON.stringify(project)) as Project;
}

function samePin(a: PinReference, b: PinReference): boolean {
  return a.componentId === b.componentId && a.pinId.toLowerCase() === b.pinId.toLowerCase();
}

function addComponent(project: Project, instance: ComponentInstance): void {
  project.components.push(instance);
}

function addWire(project: Project, id: string, from: PinReference, to: PinReference): void {
  project.wires.push({ id, from, to });
}

/** Bacak gerilimini sonuçtan okur (bacak kimliği büyük/küçük harfe duyarsız). */
function pinVoltage(result: SimulationResult, pin: PinReference): number | undefined {
  const voltages = result.components[pin.componentId]?.pinVoltages;
  if (voltages === undefined) return undefined;
  if (voltages[pin.pinId] !== undefined) return voltages[pin.pinId];
  const key = Object.keys(voltages).find((name) => name.toLowerCase() === pin.pinId.toLowerCase());
  return key === undefined ? undefined : voltages[key];
}

async function run(project: Project, request: Parameters<SimulationEngine['run']>[0], options: InstrumentRunOptions): Promise<SimulationResult> {
  const engine = new SimulationEngine({ ...(options.engine ?? {}), ...(options.locale !== undefined ? { locale: options.locale } : {}) });
  try {
    engine.loadProject(project);
    return await engine.run(request);
  } finally {
    engine.dispose();
  }
}

export async function measureWithMultimeter(project: Project, config: MultimeterConfig, options: InstrumentRunOptions = {}): Promise<MultimeterReading> {
  const diagnostics = new DiagnosticCollector(options.locale ?? 'tr');
  const unit: MultimeterReading['unit'] = config.mode.endsWith('voltage') || config.mode === 'diode' ? 'V' : config.mode.endsWith('current') ? 'A' : 'Ω';
  const failure = (detail: string, simulation: SimulationResult | null = null): MultimeterReading => {
    diagnostics.add('INSTR_INVALID_CONFIGURATION', { params: { detail } });
    return { mode: config.mode, value: null, unit, display: '—', overload: false, reliable: false, diagnostics: diagnostics.list(), simulation };
  };
  const finish = (value: number | null, simulation: SimulationResult, extra: Partial<MultimeterReading> = {}): MultimeterReading => {
    let overload = extra.overload ?? value === null;
    if (value !== null && config.range !== undefined && Math.abs(value) > config.range) {
      overload = true;
      diagnostics.add('INSTR_OVERLOAD', { params: { detail: `${formatEngineering(value, unit)} > ${formatEngineering(config.range, unit)}` } });
    }
    return {
      mode: config.mode,
      unit,
      reliable: true,
      ...extra,
      value: overload ? null : value,
      display: overload || value === null ? 'OL' : formatEngineering(value, unit),
      overload,
      diagnostics: diagnostics.list(),
      simulation,
    };
  };
  const base: Pick<Parameters<SimulationEngine['run']>[0], 'schemaVersion' | 'environment'> = { schemaVersion: SCHEMA_VERSION };
  if (options.environment !== undefined) base.environment = options.environment;
  const simulationFailed = (result: SimulationResult): MultimeterReading =>
    failure(`ölçüm için simülasyon başarısız: ${result.diagnostics.filter((entry) => entry.severity === 'error').map((entry) => entry.message).join(' | ') || result.status}`, result);
  const ac = config.mode === 'ac-voltage' || config.mode === 'ac-current';
  if (ac && !(config.window !== undefined && config.window.duration > 0)) return failure('AC ölçümü için ölçüm penceresi (window.duration > 0) gerekli.');
  const transient = (probe: NonNullable<Parameters<SimulationEngine['run']>[0]['probes']>[number]) => {
    const window = config.window as NonNullable<MultimeterConfig['window']>;
    const settle = window.settle ?? 0;
    const analysis: Parameters<SimulationEngine['run']>[0]['analysis'] = { type: 'transient', stopTime: settle + window.duration };
    // Örnekler arası doğrusal ara değerleme hatasını sınırlamak için pencere en az 2000 adıma bölünür.
    analysis.maxStep = window.maxStep ?? window.duration / 2000;
    return { request: { ...base, analysis, probes: [probe] }, settle };
  };

  /* ----------------------------- Gerilim ----------------------------- */
  if (config.mode === 'dc-voltage' || config.mode === 'ac-voltage') {
    if (config.positive === undefined || config.negative === undefined) return failure('gerilim ölçümü için iki prob (positive, negative) gerekli.');
    const inputResistance = config.inputResistance ?? 10e6;
    if (!(inputResistance > 0)) return failure('giriş direnci pozitif olmalı.');
    const loaded = cloneProject(project);
    addComponent(loaded, { id: INPUT_ID, definitionId: 'resistor', parameters: { resistance: inputResistance } });
    addWire(loaded, '__dmm_w1', { componentId: INPUT_ID, pinId: 'a' }, config.positive);
    addWire(loaded, '__dmm_w2', { componentId: INPUT_ID, pinId: 'b' }, config.negative);
    if (config.mode === 'dc-voltage') {
      const result = await run(loaded, { ...base, analysis: { type: 'dc' } }, options);
      if (result.status !== 'completed') return simulationFailed(result);
      const high = pinVoltage(result, config.positive);
      const low = pinVoltage(result, config.negative);
      if (high === undefined || low === undefined) return failure('prob noktası bulunamadı (bileşen / bacak kimliğini denetleyin).', result);
      return finish(high - low, result);
    }
    const { request, settle } = transient({ kind: 'pin-voltage', id: 'dmm', pin: config.positive, reference: config.negative });
    const result = await run(loaded, request, options);
    const signal = result.waveforms?.signals.find((entry) => entry.id === 'dmm');
    if (result.status !== 'completed' || signal === undefined || result.waveforms === undefined) return simulationFailed(result);
    const measured = measureWaveform(result.waveforms.time, signal.values, settle);
    return finish(measured.acRms, result, { dcComponent: measured.mean, frequency: measured.frequency });
  }

  /* ------------------------------ Akım ------------------------------ */
  if (config.mode === 'dc-current' || config.mode === 'ac-current') {
    const target = config.seriesPin;
    if (target === undefined) return failure('akım ölçümü için araya girilecek bacak (seriesPin) gerekli.');
    const shunt = config.shuntResistance ?? 0.1;
    if (!(shunt > 0)) return failure('şönt direnci pozitif olmalı.');
    const loaded = cloneProject(project);
    const meterSide: PinReference = { componentId: SHUNT_ID, pinId: 'a' };
    let rewired = 0;
    for (const net of loaded.nets) {
      net.pins = net.pins.map((pin) => {
        if (!samePin(pin, target)) return pin;
        rewired++;
        return { ...meterSide };
      });
    }
    for (const wire of loaded.wires) {
      if (samePin(wire.from, target)) {
        wire.from = { ...meterSide };
        rewired++;
      }
      if (samePin(wire.to, target)) {
        wire.to = { ...meterSide };
        rewired++;
      }
    }
    if (rewired === 0) return failure(`"${target.componentId}.${target.pinId}" bacağı hiçbir ağa veya kabloya bağlı değil; akım ölçülemez.`);
    addComponent(loaded, { id: SHUNT_ID, definitionId: 'resistor', parameters: { resistance: shunt } });
    addWire(loaded, '__dmm_w1', { componentId: SHUNT_ID, pinId: 'b' }, { ...target });
    if (config.mode === 'dc-current') {
      const result = await run(loaded, { ...base, analysis: { type: 'dc' } }, options);
      if (result.status !== 'completed') return simulationFailed(result);
      const current = result.components[SHUNT_ID]?.pinCurrents.a;
      if (current === undefined) return failure('şönt akımı okunamadı.', result);
      return finish(current, result);
    }
    const { request, settle } = transient({ kind: 'component-current', id: 'dmm', componentId: SHUNT_ID, pinId: 'a' });
    const result = await run(loaded, request, options);
    const signal = result.waveforms?.signals.find((entry) => entry.id === 'dmm');
    if (result.status !== 'completed' || signal === undefined || result.waveforms === undefined) return simulationFailed(result);
    const measured = measureWaveform(result.waveforms.time, signal.values, settle);
    return finish(measured.acRms, result, { dcComponent: measured.mean, frequency: measured.frequency });
  }

  /* ------------------- Direnç / süreklilik / diyot ------------------- */
  if (config.positive === undefined || config.negative === undefined) return failure('ölçüm için iki prob (positive, negative) gerekli.');
  const openCircuit = config.openCircuitVoltage ?? 3;
  const testCurrent = config.testCurrent ?? (config.mode === 'resistance' ? 1e-4 : 1e-3);
  if (!(openCircuit > 0) || !(testCurrent > 0)) return failure('test kaynağı gerilimi ve akımı pozitif olmalı.');
  const seriesResistance = openCircuit / testCurrent;

  // 1) Cihaz bağlı değilken: devre enerjili mi?
  const idle = await run(cloneProject(project), { ...base, analysis: { type: 'dc' } }, options);
  let energized = false;
  if (idle.status === 'completed') {
    const high = pinVoltage(idle, config.positive);
    const low = pinVoltage(idle, config.negative);
    if (high === undefined || low === undefined) return failure('prob noktası bulunamadı (bileşen / bacak kimliğini denetleyin).', idle);
    energized = Math.abs(high - low) > 1e-6 || idle.sources.some((source) => Math.abs(source.current) > 1e-9);
  }
  // 2) Test kaynağı bağlıyken ölçüm
  const loaded = cloneProject(project);
  addComponent(loaded, { id: SOURCE_ID, definitionId: 'dc-voltage-source', parameters: { voltage: openCircuit, internalResistance: seriesResistance } });
  addWire(loaded, '__dmm_w1', { componentId: SOURCE_ID, pinId: 'pos' }, config.positive);
  addWire(loaded, '__dmm_w2', { componentId: SOURCE_ID, pinId: 'neg' }, config.negative);
  const result = await run(loaded, { ...base, analysis: { type: 'dc' } }, options);
  if (result.status !== 'completed') return simulationFailed(result);
  const high = pinVoltage(result, config.positive);
  const low = pinVoltage(result, config.negative);
  if (high === undefined || low === undefined) return failure('prob noktası bulunamadı (bileşen / bacak kimliğini denetleyin).', result);
  const voltage = high - low;
  const current = (openCircuit - voltage) / seriesResistance;
  if (energized) diagnostics.add('INSTR_RESISTANCE_ENERGIZED', {});

  if (config.mode === 'diode') {
    // Açık devre gerilimine yakın okuma: iletim yok (ters yön veya açık devre).
    const open = voltage > openCircuit * 0.95;
    return finish(open ? null : voltage, result, { overload: open, reliable: !energized });
  }
  const open = !(current > testCurrent * 1e-6);
  const resistance = open ? null : voltage / current;
  const extra: Partial<MultimeterReading> = { overload: open, reliable: !energized };
  if (config.mode === 'continuity') extra.continuity = resistance !== null && resistance >= 0 && resistance < (config.continuityThreshold ?? 50);
  return finish(resistance, result, extra);
}
