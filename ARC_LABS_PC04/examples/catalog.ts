/**
 * NOTREDA Labs örnek devreleri (19 zorunlu örnek).
 *
 * Her örnek: devre tanımı (bileşenler + elektriksel bağlantı + parametreler),
 * analiz isteği, bağımsız beklenen değerler (analitik formül veya bağımsız
 * skaler kök bulma), sınırlamalar. "Gerçek sonuçlar" bu dosyada YAZILI DEĞİLDİR:
 * `scripts/run-examples.ts` motoru çalıştırır ve ölçülen değerleri
 * `examples/circuits/<kimlik>.json` dosyalarına yazar.
 *
 * Beklenen değerler motorun MNA çözücüsünü kullanmaz; doğrusal olmayan
 * referanslar tek bilinmeyenli denklemin ikiye bölme yöntemiyle çözümüdür.
 */

import {
  ProjectBuilder,
  SCHEMA_VERSION,
  getComponentResult,
  getDigitalTrace,
  getNodeVoltage,
  getPinCurrent,
  getWaveform,
  measureWaveform,
  sampleWaveform,
  thermalVoltage,
} from '../src/index.ts';
import type { Project, SimulationRequest, SimulationResult } from '../src/index.ts';
import { blinkSource, buildHex } from './firmware/sources.ts';

export interface ExampleCheck {
  name: string;
  unit: string;
  /** Bağımsız beklenen değer. */
  expected: number;
  /** Beklenen değerin kaynağı (formül / yöntem). */
  source: string;
  tolerance: number;
  toleranceKind: 'relative' | 'absolute';
  /** Motor sonucundan ölçülen değeri okur. */
  measure(result: SimulationResult): number;
}

export interface ExampleDefinition {
  id: string;
  title: string;
  description: string;
  category: 'dc' | 'ac' | 'transient' | 'digital' | 'mixed';
  project: Project;
  request: SimulationRequest;
  checks: ExampleCheck[];
  limitations: string[];
}

const NaNValue = Number.NaN;
const VT = thermalVoltage(25);

function request(analysis: SimulationRequest['analysis'], probes?: SimulationRequest['probes']): SimulationRequest {
  const result: SimulationRequest = { schemaVersion: SCHEMA_VERSION, analysis };
  if (probes !== undefined) result.probes = probes;
  return result;
}

function relative(name: string, unit: string, expected: number, source: string, tolerance: number, measure: ExampleCheck['measure']): ExampleCheck {
  return { name, unit, expected, source, tolerance, toleranceKind: 'relative', measure };
}

function absolute(name: string, unit: string, expected: number, source: string, tolerance: number, measure: ExampleCheck['measure']): ExampleCheck {
  return { name, unit, expected, source, tolerance, toleranceKind: 'absolute', measure };
}

const nodeV = (id: string) => (result: SimulationResult): number => getNodeVoltage(result, id) ?? NaNValue;
const pinI = (componentId: string, pinId: string) => (result: SimulationResult): number => getPinCurrent(result, { componentId, pinId }) ?? NaNValue;
const power = (componentId: string) => (result: SimulationResult): number => getComponentResult(result, componentId)?.power ?? NaNValue;

/** Dalga biçiminin t anındaki değeri (doğrusal ara değerleme). */
const waveAt = (id: string, time: number) => (result: SimulationResult): number => {
  const wave = getWaveform(result, id);
  return wave === undefined ? NaNValue : sampleWaveform(wave.time, wave.signal.values, time);
};

type WaveStat = 'minimum' | 'maximum' | 'mean' | 'frequency' | 'dutyCycle' | 'peakToPeak';
const waveStat = (id: string, stat: WaveStat, from: number, to: number) => (result: SimulationResult): number => {
  const wave = getWaveform(result, id);
  if (wave === undefined) return NaNValue;
  return measureWaveform(wave.time, wave.signal.values, from, to)[stat] ?? NaNValue;
};

/** Sayısal izde `level` seviyesine geçiş zamanları (t = 0 başlangıç değeri hariç). */
function digitalEdges(result: SimulationResult, traceId: string, level: 0 | 1): number[] {
  const trace = getDigitalTrace(result, traceId);
  if (trace === undefined) return [];
  const edges: number[] = [];
  for (let i = 1; i < trace.times.length; i++) {
    if (trace.states[i] === level) edges.push(trace.times[i] as number);
  }
  return edges;
}

/** Sayısal izin t anındaki seviyesi (0=L, 1=H, 2=X, 3=Z). */
const digitalAt = (traceId: string, time: number) => (result: SimulationResult): number => {
  const trace = getDigitalTrace(result, traceId);
  if (trace === undefined) return NaNValue;
  let level = NaNValue;
  for (let i = 0; i < trace.times.length && (trace.times[i] as number) <= time + 1e-15; i++) level = trace.states[i] as number;
  return level;
};

/** f(x) = 0 denkleminin [low, high] aralığında ikiye bölme çözümü (f artan). */
function bisect(f: (x: number) => number, low: number, high: number): number {
  let a = low;
  let b = high;
  for (let i = 0; i < 200; i++) {
    const middle = 0.5 * (a + b);
    if (f(middle) > 0) b = middle;
    else a = middle;
  }
  return 0.5 * (a + b);
}

/** Seri kaynak–direnç–diyot devresinin akımı: V = I·(R + rs) + n·Vt·ln(1 + I/Is). */
function seriesDiodeCurrent(voltage: number, resistance: number, is: number, n: number, rs: number): number {
  return bisect((current) => current * (resistance + rs) + n * VT * Math.log1p(current / is) - voltage, 0, voltage / resistance);
}

/** LED doyma akımı: anma noktası (Vf, If) koşulundan. */
function ledSaturationCurrent(vf: number, iforward: number, n: number, rs: number): number {
  return iforward / Math.expm1((vf - iforward * rs) / (n * VT));
}

/* Kırmızı LED nominal parametreleri (model kataloğundaki renk tablosu): Vf = 2,0 V @ 20 mA, n = 2, rs = 8 Ω. */
const RED = { vf: 2.0, iforward: 0.02, n: 2.0, rs: 8 };
const RED_IS = ledSaturationCurrent(RED.vf, RED.iforward, RED.n, RED.rs);

/* ------------------------------------------------------------------ */
/* 1–4: doğrusal DC                                                     */
/* ------------------------------------------------------------------ */

const basicResistor: ExampleDefinition = {
  id: 'basic-resistor',
  title: 'Temel direnç devresi',
  description: '9 V pil ve 1 kΩ direnç. Ohm yasası: I = V/R, P = V²/R.',
  category: 'dc',
  project: new ProjectBuilder('ex-basic-resistor', 'Temel direnç devresi')
    .add('BT1', 'battery', { voltage: 9 })
    .add('R1', 'resistor', { resistance: 1000 })
    .connect('vcc', ['BT1.pos', 'R1.a'])
    .ground(['BT1.neg', 'R1.b'])
    .build(),
  request: request({ type: 'dc' }),
  checks: [
    relative('Direnç akımı', 'A', 9 / 1000, 'I = V/R', 1e-9, pinI('R1', 'a')),
    relative('Direnç gerilimi', 'V', 9, 'Kirchhoff gerilim yasası', 1e-9, nodeV('vcc')),
    relative('Dirençte harcanan güç', 'W', 81 / 1000, 'P = V²/R', 1e-9, power('R1')),
    relative('Kaynağın verdiği toplam güç', 'W', 81 / 1000, 'güç dengesi', 1e-9, (result) => result.totalPowerDelivered),
  ],
  limitations: ['İdeal pil (iç direnç 0) ve ideal direnç; sıcaklık katsayısı ve tolerans modellenmez.'],
};

const seriesResistors: ExampleDefinition = {
  id: 'series-resistors',
  title: 'Seri direnç devresi',
  description: '12 V kaynak ve seri 1 kΩ + 2 kΩ + 3 kΩ. Eşdeğer direnç R1 + R2 + R3.',
  category: 'dc',
  project: new ProjectBuilder('ex-series-resistors', 'Seri direnç devresi')
    .add('V1', 'dc-voltage-source', { voltage: 12 })
    .add('R1', 'resistor', { resistance: 1000 })
    .add('R2', 'resistor', { resistance: 2000 })
    .add('R3', 'resistor', { resistance: 3000 })
    .connect('n1', ['V1.pos', 'R1.a'])
    .connect('n2', ['R1.b', 'R2.a'])
    .connect('n3', ['R2.b', 'R3.a'])
    .ground(['V1.neg', 'R3.b'])
    .build(),
  request: request({ type: 'dc' }),
  checks: [
    relative('Devre akımı', 'A', 12 / 6000, 'I = V/(R1+R2+R3)', 1e-9, pinI('R1', 'a')),
    relative('n2 düğüm gerilimi', 'V', 10, 'V·(R2+R3)/(R1+R2+R3)', 1e-9, nodeV('n2')),
    relative('n3 düğüm gerilimi', 'V', 6, 'V·R3/(R1+R2+R3)', 1e-9, nodeV('n3')),
    relative('Kaynağın gördüğü eşdeğer direnç', 'Ω', 6000, 'R1 + R2 + R3', 1e-9, (result) => result.sources[0]?.equivalentResistance ?? NaNValue),
  ],
  limitations: ['İdeal kaynak ve dirençler.'],
};

const parallelEquivalent = 1 / (1 / 100 + 1 / 200 + 1 / 300);
const parallelResistors: ExampleDefinition = {
  id: 'parallel-resistors',
  title: 'Paralel direnç devresi',
  description: '6 V kaynak ve paralel 100 Ω, 200 Ω, 300 Ω. 1/Reş = 1/R1 + 1/R2 + 1/R3.',
  category: 'dc',
  project: new ProjectBuilder('ex-parallel-resistors', 'Paralel direnç devresi')
    .add('V1', 'dc-voltage-source', { voltage: 6 })
    .add('R1', 'resistor', { resistance: 100 })
    .add('R2', 'resistor', { resistance: 200 })
    .add('R3', 'resistor', { resistance: 300 })
    .connect('vcc', ['V1.pos', 'R1.a', 'R2.a', 'R3.a'])
    .ground(['V1.neg', 'R1.b', 'R2.b', 'R3.b'])
    .build(),
  request: request({ type: 'dc' }),
  checks: [
    relative('Toplam kaynak akımı', 'A', 6 / parallelEquivalent, 'I = V/Reş', 1e-9, (result) => result.sources[0]?.current ?? NaNValue),
    relative('R2 kol akımı', 'A', 6 / 200, 'I2 = V/R2', 1e-9, pinI('R2', 'a')),
    relative('Eşdeğer direnç', 'Ω', parallelEquivalent, '1/(1/R1 + 1/R2 + 1/R3)', 1e-9, (result) => result.sources[0]?.equivalentResistance ?? NaNValue),
    absolute('Kirchhoff akım yasası artığı (I − I1 − I2 − I3)', 'A', 0, 'ΣI = 0', 1e-12, (result) =>
      (result.sources[0]?.current ?? NaNValue) - pinI('R1', 'a')(result) - pinI('R2', 'a')(result) - pinI('R3', 'a')(result),
    ),
  ],
  limitations: ['İdeal kaynak ve dirençler.'],
};

const voltageDivider: ExampleDefinition = {
  id: 'voltage-divider',
  title: 'Gerilim bölücü',
  description: '10 V kaynak, R1 = 6,8 kΩ, R2 = 3,3 kΩ. Vçıkış = V·R2/(R1+R2).',
  category: 'dc',
  project: new ProjectBuilder('ex-voltage-divider', 'Gerilim bölücü')
    .add('V1', 'dc-voltage-source', { voltage: 10 })
    .add('R1', 'resistor', { resistance: 6800 })
    .add('R2', 'resistor', { resistance: 3300 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'R2.a'])
    .ground(['V1.neg', 'R2.b'])
    .build(),
  request: request({ type: 'dc' }),
  checks: [
    relative('Çıkış gerilimi', 'V', (10 * 3300) / 10100, 'V·R2/(R1+R2)', 1e-9, nodeV('out')),
    relative('Bölücü akımı', 'A', 10 / 10100, 'V/(R1+R2)', 1e-9, pinI('R1', 'a')),
  ],
  limitations: ['Yüksüz bölücü; çıkışa bağlanan yük (ör. multimetre giriş direnci) sonucu değiştirir.'],
};

/* ------------------------------------------------------------------ */
/* 5–6: LED devreleri                                                   */
/* ------------------------------------------------------------------ */

const ledCurrent = seriesDiodeCurrent(5, 220, RED_IS, RED.n, RED.rs);
const ledResistor: ExampleDefinition = {
  id: 'led-resistor',
  title: 'LED ve seri direnç',
  description: '5 V kaynak, 220 Ω seri direnç ve kırmızı LED (Vf = 2,0 V @ 20 mA).',
  category: 'dc',
  project: new ProjectBuilder('ex-led-resistor', 'LED ve seri direnç')
    .add('V1', 'dc-voltage-source', { voltage: 5 })
    .add('R1', 'resistor', { resistance: 220 })
    .add('D1', 'led', { color: 'red' })
    .connect('vcc', ['V1.pos', 'R1.a'])
    .connect('anode', ['R1.b', 'D1.anode'])
    .ground(['V1.neg', 'D1.cathode'])
    .build(),
  request: request({ type: 'dc' }),
  checks: [
    relative('LED akımı', 'A', ledCurrent, 'V = I·(R+rs) + n·Vt·ln(1 + I/Is) denkleminin ikiye bölme çözümü', 1e-6, pinI('D1', 'anode')),
    relative('LED ileri gerilimi', 'V', 5 - ledCurrent * 220, 'Vf = V − I·R', 1e-6, nodeV('anode')),
    relative('Normalize parlaklık', '', Math.min(1, ledCurrent / 0.02), 'clamp(I/I_anma, 0, 1)', 1e-6, (result) => getComponentResult(result, 'D1')?.visual?.ledIntensity ?? NaNValue),
  ],
  limitations: [
    'LED, anma noktasından türetilen Shockley diyodu + seri dirençtir (basitleştirilmiş eğitim modeli); belirli bir üretici parçasını temsil etmez.',
    'Parlaklık, akımla doğrusal varsayılır; fiziksel ışık akısı doğruluğu iddia edilmez.',
  ],
};

const buttonLedCurrent = seriesDiodeCurrent(5, 330 + 0.01, RED_IS, RED.n, RED.rs);
const pushButtonLed: ExampleDefinition = {
  id: 'pushbutton-led',
  title: 'Butonlu LED devresi',
  description: '5 V kaynak, buton, 330 Ω ve kırmızı LED. Butona 1 ms anında basılır, 3 ms anında bırakılır.',
  category: 'transient',
  project: new ProjectBuilder('ex-pushbutton-led', 'Butonlu LED devresi')
    .add('V1', 'dc-voltage-source', { voltage: 5 })
    .add('SW1', 'push-button', { pressed: false })
    .add('R1', 'resistor', { resistance: 330 })
    .add('D1', 'led', { color: 'red' })
    .connect('vcc', ['V1.pos', 'SW1.a'])
    .connect('sw', ['SW1.b', 'R1.a'])
    .connect('anode', ['R1.b', 'D1.anode'])
    .ground(['V1.neg', 'D1.cathode'])
    .build(),
  request: request(
    {
      type: 'transient',
      stopTime: 4e-3,
      maxStep: 20e-6,
      events: [
        { time: 1e-3, componentId: 'SW1', state: { pressed: true } },
        { time: 3e-3, componentId: 'SW1', state: { pressed: false } },
      ],
    },
    [{ kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' }],
  ),
  checks: [
    absolute('Butona basılmadan önce LED akımı (0,5 ms)', 'A', 0, 'açık anahtar (1 GΩ)', 1e-7, waveAt('iled', 0.5e-3)),
    relative('Buton basılıyken LED akımı (2 ms)', 'A', buttonLedCurrent, 'Shockley denkleminin ikiye bölme çözümü (R = 330 Ω + 0,01 Ω kontak)', 1e-5, waveAt('iled', 2e-3)),
    absolute('Buton bırakıldıktan sonra LED akımı (3,8 ms)', 'A', 0, 'açık anahtar (1 GΩ)', 1e-7, waveAt('iled', 3.8e-3)),
  ],
  limitations: ['Buton, durum bağımlı dirençtir (kapalı 10 mΩ, açık 1 GΩ); kontak sıçraması modellenmez.'],
};

/* ------------------------------------------------------------------ */
/* 7–10: RC / RL / RLC                                                  */
/* ------------------------------------------------------------------ */

const rcCharging: ExampleDefinition = {
  id: 'rc-charging',
  title: 'RC yükleme devresi',
  description: '5 V basamak, R = 10 kΩ, C = 100 nF (τ = 1 ms). Kondansatör başlangıçta boş.',
  category: 'transient',
  project: new ProjectBuilder('ex-rc-charging', 'RC yükleme devresi')
    .add('V1', 'dc-voltage-source', { voltage: 5 })
    .add('R1', 'resistor', { resistance: 10e3 })
    .add('C1', 'capacitor', { capacitance: 100e-9, initialVoltage: 0 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'C1.pos'])
    .ground(['V1.neg', 'C1.neg'])
    .build(),
  request: request({ type: 'transient', stopTime: 6e-3, maxStep: 5e-6, startMode: 'initial-conditions' }, [{ kind: 'node-voltage', nodeId: 'out', id: 'vc' }]),
  checks: [
    relative('Bir zaman sabiti sonunda kondansatör gerilimi (τ = 1 ms)', 'V', 5 * (1 - Math.exp(-1)), 'V·(1 − e⁻¹) ≈ %63,2', 1e-4, waveAt('vc', 1e-3)),
    relative('t = τ anında son değere oran', '', 1 - Math.exp(-1), '1 − e⁻¹ = 0,6321', 1e-4, (result) => waveAt('vc', 1e-3)(result) / 5),
    relative('t = 3τ anında gerilim', 'V', 5 * (1 - Math.exp(-3)), 'V·(1 − e⁻³)', 1e-4, waveAt('vc', 3e-3)),
    relative('t = 5τ anında gerilim', 'V', 5 * (1 - Math.exp(-5)), 'V·(1 − e⁻⁵)', 1e-4, waveAt('vc', 5e-3)),
  ],
  limitations: ['İdeal kondansatör (ESR = 0, kaçak yok). Zaman adımı uyarlamalıdır; sonuç zaman tümlevleme hatası içerir (ölçülen hata raporlanır).'],
};

const cutoff = 1 / (2 * Math.PI * 1600 * 100e-9);
const frequencyValue = (signal: 'magnitude' | 'phaseDeg', index: number) => (result: SimulationResult): number =>
  result.frequencyResponse?.transfer?.[signal][index] ?? NaNValue;

const rcLowPass: ExampleDefinition = {
  id: 'rc-lowpass',
  title: 'RC alçak geçiren süzgeç',
  description: 'R = 1,6 kΩ, C = 100 nF. Kesim frekansı fc = 1/(2πRC) ≈ 994,7 Hz. Küçük sinyal AC analizi (Bode verisi).',
  category: 'ac',
  project: new ProjectBuilder('ex-rc-lowpass', 'RC alçak geçiren süzgeç')
    .add('V1', 'ac-voltage-source', { amplitude: 1, frequency: 1000, acMagnitude: 1 })
    .add('R1', 'resistor', { resistance: 1600 })
    .add('C1', 'capacitor', { capacitance: 100e-9 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'C1.pos'])
    .ground(['V1.neg', 'C1.neg'])
    .build(),
  // Izgara fc/100'den başlar: 40. nokta tam fc, 60. nokta tam 10·fc olur.
  request: request({
    type: 'ac',
    sweep: 'decade',
    startFrequency: cutoff / 100,
    stopFrequency: cutoff * 100,
    points: 20,
    inputSourceComponentId: 'V1',
    output: { pin: { componentId: 'C1', pinId: 'pos' } },
  }),
  checks: [
    relative('fc frekansında kazanç', '', Math.SQRT1_2, '|H(fc)| = 1/√2', 1e-9, frequencyValue('magnitude', 40)),
    relative('fc frekansında faz', '°', -45, '−arctan(f/fc)', 1e-9, frequencyValue('phaseDeg', 40)),
    relative('10·fc frekansında kazanç', '', 1 / Math.sqrt(101), '1/√(1 + (f/fc)²)', 1e-9, frequencyValue('magnitude', 60)),
    relative('Motorun bulduğu −3 dB kesim frekansı', 'Hz', cutoff, 'fc = 1/(2πRC)', 1e-3, (result) => result.frequencyResponse?.cutoffFrequencies?.[0] ?? NaNValue),
  ],
  limitations: ['AC analizi küçük sinyal (doğrusallaştırılmış) analizdir; büyük sinyal bozulmasını göstermez.'],
};

const rlCircuit: ExampleDefinition = {
  id: 'rl-circuit',
  title: 'RL devresi (basamak yanıtı)',
  description: '5 V basamak, R = 100 Ω, L = 10 mH (τ = L/R = 100 µs). Bobin akımı başlangıçta sıfır.',
  category: 'transient',
  project: new ProjectBuilder('ex-rl-circuit', 'RL devresi')
    .add('V1', 'dc-voltage-source', { voltage: 5 })
    .add('R1', 'resistor', { resistance: 100 })
    .add('L1', 'inductor', { inductance: 10e-3, initialCurrent: 0 })
    .connect('in', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'L1.a'])
    .ground(['V1.neg', 'L1.b'])
    .build(),
  request: request({ type: 'transient', stopTime: 600e-6, maxStep: 0.5e-6, startMode: 'initial-conditions' }, [
    { kind: 'component-current', componentId: 'L1', pinId: 'a', id: 'il' },
    { kind: 'node-voltage', nodeId: 'out', id: 'vl' },
  ]),
  checks: [
    relative('t = τ anında bobin akımı', 'A', 0.05 * (1 - Math.exp(-1)), '(V/R)·(1 − e⁻¹)', 1e-4, waveAt('il', 100e-6)),
    relative('t = 5τ anında bobin akımı', 'A', 0.05 * (1 - Math.exp(-5)), '(V/R)·(1 − e⁻⁵)', 1e-4, waveAt('il', 500e-6)),
    relative('t = τ anında bobin gerilimi', 'V', 5 * Math.exp(-1), 'V·e⁻¹', 1e-4, waveAt('vl', 100e-6)),
  ],
  limitations: ['İdeal bobin (seri direnç 0, doyma yok).'],
};

const resonance = 1 / (2 * Math.PI * Math.sqrt(10e-3 * 100e-9));
const qualityFactor = Math.sqrt(10e-3 / 100e-9) / 50;
const rlcResonance: ExampleDefinition = {
  id: 'rlc-resonance',
  title: 'Seri RLC rezonans devresi',
  description: 'R = 50 Ω, L = 10 mH, C = 100 nF; çıkış direnç üzerinden. f0 = 1/(2π√(LC)) ≈ 5033 Hz, Q = (1/R)·√(L/C) ≈ 6,32.',
  category: 'ac',
  project: new ProjectBuilder('ex-rlc-resonance', 'Seri RLC rezonans devresi')
    .add('V1', 'ac-voltage-source', { amplitude: 1, frequency: 5000, acMagnitude: 1 })
    .add('L1', 'inductor', { inductance: 10e-3 })
    .add('C1', 'capacitor', { capacitance: 100e-9 })
    .add('R1', 'resistor', { resistance: 50 })
    .connect('in', ['V1.pos', 'L1.a'])
    .connect('lc', ['L1.b', 'C1.pos'])
    .connect('out', ['C1.neg', 'R1.a'])
    .ground(['V1.neg', 'R1.b'])
    .build(),
  // Izgara f0/10'dan başlar: 100. nokta tam f0 olur.
  request: request({
    type: 'ac',
    sweep: 'decade',
    startFrequency: resonance / 10,
    stopFrequency: resonance * 10,
    points: 100,
    inputSourceComponentId: 'V1',
    output: { pin: { componentId: 'R1', pinId: 'a' } },
  }),
  checks: [
    relative('Rezonansta kazanç', '', 1, '|H(f0)| = 1 (XL = XC)', 1e-9, frequencyValue('magnitude', 100)),
    absolute('Rezonansta faz', '°', 0, 'faz(f0) = 0', 1e-6, frequencyValue('phaseDeg', 100)),
    relative('Motorun bulduğu rezonans frekansı', 'Hz', resonance, 'f0 = 1/(2π√(LC))', 1e-6, (result) => result.frequencyResponse?.resonance?.frequency ?? NaNValue),
    relative('Kalite faktörü', '', qualityFactor, 'Q = (1/R)·√(L/C)', 5e-3, (result) => result.frequencyResponse?.resonance?.qualityFactor ?? NaNValue),
    relative('−3 dB bant genişliği', 'Hz', 50 / (2 * Math.PI * 10e-3), 'BW = R/(2πL)', 5e-3, (result) => result.frequencyResponse?.resonance?.bandwidth ?? NaNValue),
  ],
  limitations: ['İdeal L ve C (kayıpsız). Bant genişliği, frekans ızgarası noktaları arasında ara değerleme ile bulunur.'],
};

/* ------------------------------------------------------------------ */
/* 11–14: yarı iletkenler ve işlemsel yükselteç                         */
/* ------------------------------------------------------------------ */

/* 1N4007 ön ayarı (model kataloğu): Is = 30,5 nA, n = 1,9, rs = 85 mΩ. */
const rectifierPeakCurrent = seriesDiodeCurrent(10, 1000, 3.05e-8, 1.9, 0.085);
const diodeRectifier: ExampleDefinition = {
  id: 'diode-rectifier',
  title: 'Diyot doğrultucu (yarım dalga)',
  description: '10 V tepe, 50 Hz sinüs kaynağı, 1N4007 diyot ve 1 kΩ yük. Çıkış yalnızca pozitif alternansta iletir.',
  category: 'transient',
  project: new ProjectBuilder('ex-diode-rectifier', 'Diyot doğrultucu')
    .add('V1', 'ac-voltage-source', { amplitude: 10, frequency: 50 })
    .add('D1', 'diode-rectifier', { preset: '1n4007' })
    .add('RL', 'resistor', { resistance: 1000 })
    .connect('in', ['V1.pos', 'D1.anode'])
    .connect('out', ['D1.cathode', 'RL.a'])
    .ground(['V1.neg', 'RL.b'])
    .build(),
  request: request({ type: 'transient', stopTime: 40e-3, maxStep: 20e-6 }, [
    { kind: 'node-voltage', nodeId: 'out', id: 'vout' },
    { kind: 'node-voltage', nodeId: 'in', id: 'vin' },
  ]),
  checks: [
    relative('Çıkış tepe gerilimi', 'V', rectifierPeakCurrent * 1000, 'tepe anında Shockley denkleminin ikiye bölme çözümü (Vp = 10 V)', 5e-4, waveStat('vout', 'maximum', 0, 40e-3)),
    absolute('Negatif alternansta çıkış (t = 15 ms)', 'V', 0, 'ters kutuplu diyot: |V| ≤ Is·RL', 1e-3, waveAt('vout', 15e-3)),
    relative('Çıkış frekansı', 'Hz', 50, 'yarım dalga doğrultma: f_çıkış = f_giriş', 1e-3, waveStat('vout', 'frequency', 0, 40e-3)),
  ],
  limitations: [
    '1N4007 parametreleri tipik eğitim değerleridir; üretici onaylı SPICE modeli değildir.',
    'Süzgeç kondansatörü yoktur; dalgacık gerilimi bu örneğin kapsamı dışındadır.',
  ],
};

const transistorSwitch: ExampleDefinition = {
  id: 'transistor-switch',
  title: 'Transistörlü anahtar (NPN)',
  description: '2N2222 NPN transistör, RC = 1 kΩ (5 V), RB = 10 kΩ. Giriş gerilimi 0–5 V taranır: kesim → doyum.',
  category: 'dc',
  project: new ProjectBuilder('ex-transistor-switch', 'Transistörlü anahtar')
    .add('VCC', 'dc-voltage-source', { voltage: 5 })
    .add('VIN', 'dc-voltage-source', { voltage: 5 })
    .add('RB', 'resistor', { resistance: 10e3 })
    .add('RC', 'resistor', { resistance: 1000 })
    .add('Q1', 'bjt-npn', { preset: '2n2222' })
    .connect('vcc', ['VCC.pos', 'RC.a'])
    .connect('vin', ['VIN.pos', 'RB.a'])
    .connect('base', ['RB.b', 'Q1.base'])
    .connect('collector', ['RC.b', 'Q1.collector'])
    .ground(['VCC.neg', 'VIN.neg', 'Q1.emitter'])
    .build(),
  request: request({ type: 'dc-sweep', sourceComponentId: 'VIN', start: 0, stop: 5, points: 51 }, [
    { kind: 'node-voltage', nodeId: 'collector', id: 'vc' },
    { kind: 'component-current', componentId: 'RC', pinId: 'a', id: 'ic' },
    { kind: 'component-current', componentId: 'RB', pinId: 'a', id: 'ib' },
  ]),
  checks: [
    relative('Kesimde kolektör gerilimi (Vin = 0)', 'V', 5, 'IC ≈ 0 → VC = VCC', 1e-6, (result) => result.sweep?.signals.find((signal) => signal.id === 'vc')?.values[0] ?? NaNValue),
    absolute('Doyumda kolektör gerilimi (Vin = 5 V)', 'V', 0.1, 'el hesabı: VCE(sat) ≈ 0,05–0,2 V', 0.1, (result) => result.sweep?.signals.find((signal) => signal.id === 'vc')?.values[50] ?? NaNValue),
    relative('Doyumda kolektör akımı', 'A', 4.9e-3, 'el hesabı: (VCC − VCE(sat))/RC ≈ 4,9 mA', 0.03, (result) => result.sweep?.signals.find((signal) => signal.id === 'ic')?.values[50] ?? NaNValue),
    relative('Doyumda baz akımı', 'A', 0.43e-3, 'el hesabı: (Vin − 0,7 V)/RB ≈ 0,43 mA', 0.06, (result) => result.sweep?.signals.find((signal) => signal.id === 'ib')?.values[50] ?? NaNValue),
  ],
  limitations: [
    'Transistör Gummel–Poon (taşıma) modelidir; 2N2222 parametreleri tipik eğitim değerleridir, üretici onaylı değildir.',
    'Beklenen değerler ders kitabı el hesabıdır (VBE ≈ 0,7 V, VCE(sat) ≈ 0,1 V); bu nedenle toleranslar geniştir. Modelin sayısal doğruluğu ngspice karşılaştırmasıyla ayrıca sınanır (ACCURACY_REPORT.md).',
  ],
};

/* 2N7000 ön ayarı: Vto = 2,1 V, Kp = 0,12 A/V², λ = 0,01 1/V, rd = 0,2 Ω (SPICE seviye 1). */
const mosfetVds = bisect((vds) => 0.12 * ((5 - 2.1) * vds - (vds * vds) / 2) * (1 + 0.01 * vds) - (12 - vds) / (240 + 0.2), 0, 2.9);
const mosfetCurrent = (12 - mosfetVds) / (240 + 0.2);
const mosfetSwitch: ExampleDefinition = {
  id: 'mosfet-switch',
  title: 'MOSFET anahtar (N kanal)',
  description: '2N7000, 12 V besleme, 240 Ω yük. Kapı gerilimi 0–5 V taranır: VGS < Vto iken kesim, 5 V iken doğrusal (triyot) bölge.',
  category: 'dc',
  project: new ProjectBuilder('ex-mosfet-switch', 'MOSFET anahtar')
    .add('VDD', 'dc-voltage-source', { voltage: 12 })
    .add('VG', 'dc-voltage-source', { voltage: 5 })
    .add('RL', 'resistor', { resistance: 240 })
    .add('M1', 'mosfet-n', { preset: '2n7000' })
    .connect('vdd', ['VDD.pos', 'RL.a'])
    .connect('gate', ['VG.pos', 'M1.gate'])
    .connect('drain', ['RL.b', 'M1.drain'])
    .ground(['VDD.neg', 'VG.neg', 'M1.source'])
    .build(),
  request: request({ type: 'dc-sweep', sourceComponentId: 'VG', start: 0, stop: 5, points: 51 }, [
    { kind: 'node-voltage', nodeId: 'drain', id: 'vd' },
    { kind: 'component-current', componentId: 'RL', pinId: 'a', id: 'id' },
  ]),
  checks: [
    relative('Kesimde savak gerilimi (VGS = 0)', 'V', 12, 'ID ≈ 0 → VD = VDD', 1e-6, (result) => result.sweep?.signals.find((signal) => signal.id === 'vd')?.values[0] ?? NaNValue),
    relative('İletimde savak akımı (VGS = 5 V)', 'A', mosfetCurrent, 'seviye 1 triyot denklemi + yük doğrusu, ikiye bölme çözümü', 1e-6, (result) => result.sweep?.signals.find((signal) => signal.id === 'id')?.values[50] ?? NaNValue),
    relative('İletimde savak gerilimi (VGS = 5 V)', 'V', mosfetVds + mosfetCurrent * 0.2, 'VDS(iç) + ID·rd', 1e-5, (result) => result.sweep?.signals.find((signal) => signal.id === 'vd')?.values[50] ?? NaNValue),
  ],
  limitations: [
    'MOSFET, SPICE seviye 1 (Shichman–Hodges) modelidir; eşik altı iletim, hareketlilik azalması ve ısıl etkiler modellenmez.',
    '2N7000 parametreleri tipik eğitim değerleridir; üretici onaylı değildir.',
  ],
};

const opAmpCircuit: ExampleDefinition = {
  id: 'opamp-inverting',
  title: 'İşlemsel yükselteç (eviren yükselteç)',
  description: 'LM741, ±12 V besleme, Rgiriş = 1 kΩ, Rgeri = 10 kΩ: kazanç −10. Giriş 0,5 V → çıkış −5 V.',
  category: 'dc',
  project: new ProjectBuilder('ex-opamp-inverting', 'Eviren yükselteç')
    .add('VP', 'dc-voltage-source', { voltage: 12 })
    .add('VN', 'dc-voltage-source', { voltage: 12 })
    .add('VIN', 'dc-voltage-source', { voltage: 0.5 })
    .add('RIN', 'resistor', { resistance: 1000 })
    .add('RF', 'resistor', { resistance: 10e3 })
    .add('U1', 'lm741')
    .connect('vp', ['VP.pos', 'U1.v+'])
    .connect('vn', ['VN.neg', 'U1.v-'])
    .connect('in', ['VIN.pos', 'RIN.a'])
    .connect('inv', ['RIN.b', 'RF.a', 'U1.in1-'])
    .connect('out', ['RF.b', 'U1.out1'])
    .ground(['VP.neg', 'VN.pos', 'VIN.neg', 'U1.in1+'])
    .build(),
  request: request({ type: 'dc' }),
  checks: [
    relative('Çıkış gerilimi', 'V', -5, 'Vçıkış = −(Rgeri/Rgiriş)·Vgiriş (ideal işlemsel yükselteç)', 5e-4, nodeV('out')),
    absolute('Eviren giriş (sanal toprak)', 'V', 0, 'V(−) ≈ V(+) = 0', 1e-3, nodeV('inv')),
    relative('Giriş direncinden geçen akım', 'A', 0.5e-3, 'Vgiriş/Rgiriş', 5e-4, pinI('RIN', 'a')),
  ],
  limitations: [
    'İşlemsel yükselteç davranışsal makro modeldir (sonlu kazanç, tek kutup, çıkış sınırlama); ideal formülden sapma ≈ (1 + Rgeri/Rgiriş)/A mertebesindedir.',
    'Giriş kaydırma gerilimi varsayılan olarak 0 alınır; LM741 üretici modeli değildir.',
  ],
};

/* ------------------------------------------------------------------ */
/* 15–16: sayısal mantık                                                */
/* ------------------------------------------------------------------ */

const ns = (value: number): number => Math.round(value * 1000) / 1e12;
const AND_DELAY = 8e-9;
const digitalAnd: ExampleDefinition = {
  id: 'digital-and',
  title: 'Sayısal VE kapısı (74HC08)',
  description: '74HC08 kapısının iki girişi tüm birleşimleri (00, 10, 11, 01) sırayla alır. Y = A·B; yayılım gecikmesi 8 ns.',
  category: 'digital',
  project: new ProjectBuilder('ex-digital-and', 'Sayısal VE kapısı')
    .add('A', 'logic-input', { level: 'L' })
    .add('B', 'logic-input', { level: 'L' })
    .add('U1', '74hc08', { propagationDelay: AND_DELAY })
    .connect('a', ['A.out', 'U1.1A'])
    .connect('b', ['B.out', 'U1.1B'])
    .connect('y', ['U1.1Y'])
    .build(),
  request: request({
    type: 'digital',
    stopTime: ns(500),
    events: [
      { time: ns(100), componentId: 'A', state: { level: 'H' } },
      { time: ns(200), componentId: 'B', state: { level: 'H' } },
      { time: ns(300), componentId: 'A', state: { level: 'L' } },
      { time: ns(400), componentId: 'B', state: { level: 'L' } },
    ],
  }),
  checks: [
    absolute('A=0, B=0 → Y (50 ns)', 'mantık', 0, 'doğruluk tablosu', 0, digitalAt('d(y)', ns(50))),
    absolute('A=1, B=0 → Y (150 ns)', 'mantık', 0, 'doğruluk tablosu', 0, digitalAt('d(y)', ns(150))),
    absolute('A=1, B=1 → Y (250 ns)', 'mantık', 1, 'doğruluk tablosu', 0, digitalAt('d(y)', ns(250))),
    absolute('A=0, B=1 → Y (350 ns)', 'mantık', 0, 'doğruluk tablosu', 0, digitalAt('d(y)', ns(350))),
    absolute('Çıkış yükselen kenarı', 's', ns(208), 'B kenarı (200 ns) + yayılım gecikmesi (8 ns)', 1e-15, (result) => digitalEdges(result, 'd(y)', 1)[0] ?? NaNValue),
    absolute('Çıkış düşen kenarı', 's', ns(308), 'A kenarı (300 ns) + yayılım gecikmesi (8 ns)', 1e-15, (result) => digitalEdges(result, 'd(y)', 0)[0] ?? NaNValue),
  ],
  limitations: ['Olay güdümlü mantık modeli: tek yayılım gecikmesi (tPLH = tPHL), besleme ve sıcaklık bağımlılığı yok. Gecikme değeri örnek parametresidir, veri sayfası garantisi değildir.'],
};

const FF_DELAY = 15e-9;
const digitalFlipFlop: ExampleDefinition = {
  id: 'digital-flip-flop',
  title: 'Sayısal flip-flop (74HC74 ikiye bölücü)',
  description: '74HC74 D flip-flop, Q̄ çıkışı D girişine bağlı: her yükselen saat kenarında Q terslenir (1 MHz → 500 kHz).',
  category: 'digital',
  project: new ProjectBuilder('ex-digital-flip-flop', 'Sayısal flip-flop')
    .add('CLK', 'clock-source', { frequency: 1e6 })
    .add('HI', 'logic-input', { level: 'H' })
    .add('U1', '74hc74', { propagationDelay: FF_DELAY })
    .connect('clk', ['CLK.out', 'U1.1CLK'])
    .connect('hi', ['HI.out', 'U1.1PRE', 'U1.1CLR'])
    .connect('qn', ['U1.1Qn', 'U1.1D'])
    .connect('q', ['U1.1Q'])
    .build(),
  request: request({ type: 'digital', stopTime: 10e-6 }),
  checks: [
    relative('Q çıkış periyodu', 's', 2e-6, '2 × saat periyodu', 1e-12, (result) => {
      const edges = digitalEdges(result, 'd(q)', 1);
      return (edges[2] ?? NaNValue) - (edges[1] ?? NaNValue);
    }),
    relative('Q görev oranı', '', 0.5, 'ikiye bölücü: %50', 1e-12, (result) => {
      const rising = digitalEdges(result, 'd(q)', 1);
      const falling = digitalEdges(result, 'd(q)', 0).filter((time) => time > (rising[1] ?? 0));
      return ((falling[0] ?? NaNValue) - (rising[1] ?? NaNValue)) / ((rising[2] ?? NaNValue) - (rising[1] ?? NaNValue));
    }),
    absolute('Saat kenarından Q değişimine gecikme', 's', FF_DELAY, 'yayılım gecikmesi parametresi (15 ns)', 1e-15, (result) => {
      const clock = digitalEdges(result, 'd(clk)', 1);
      const q = digitalEdges(result, 'd(q)', 1);
      const first = q[0] ?? NaNValue;
      const before = clock.filter((time) => time <= first);
      return first - (before[before.length - 1] ?? NaNValue);
    }),
  ],
  limitations: ['Kurulum/tutma süresi ihlalleri yalnızca ilgili parametreler verilirse denetlenir; yarı kararlılık (metastability) modellenmez.'],
};

/* ------------------------------------------------------------------ */
/* 17–19: PWM, NE555, Arduino                                           */
/* ------------------------------------------------------------------ */

const PWM = { high: 5, duty: 0.25, period: 1e-3, tau: 1e-3 };
const pwmMaximum = (PWM.high * (1 - Math.exp((-PWM.duty * PWM.period) / PWM.tau))) / (1 - Math.exp(-PWM.period / PWM.tau));
const pwmMinimum = pwmMaximum * Math.exp((-(1 - PWM.duty) * PWM.period) / PWM.tau);
const pwmSignal: ExampleDefinition = {
  id: 'pwm-signal',
  title: 'PWM sinyali ve RC süzgeç',
  description: '0–5 V, 1 kHz, %25 görev oranlı PWM kaynağı; R = 1 kΩ, C = 1 µF süzgeç (τ = T). Ortalama = D·V; dalgacık kararlı durum formülüyle karşılaştırılır.',
  category: 'transient',
  project: new ProjectBuilder('ex-pwm-signal', 'PWM sinyali')
    .add('V1', 'voltage-source', { waveform: 'square', offset: 2.5, amplitude: 2.5, frequency: 1000, dutyCycle: 0.25 })
    .add('R1', 'resistor', { resistance: 1000 })
    .add('C1', 'capacitor', { capacitance: 1e-6, initialVoltage: 0 })
    .connect('pwm', ['V1.pos', 'R1.a'])
    .connect('out', ['R1.b', 'C1.pos'])
    .ground(['V1.neg', 'C1.neg'])
    .build(),
  request: request({ type: 'transient', stopTime: 20e-3, maxStep: 5e-6, startMode: 'initial-conditions' }, [
    { kind: 'node-voltage', nodeId: 'pwm', id: 'vpwm' },
    { kind: 'node-voltage', nodeId: 'out', id: 'vout' },
  ]),
  checks: [
    relative('PWM frekansı', 'Hz', 1000, 'kaynak ayarı', 1e-4, waveStat('vpwm', 'frequency', 2e-3, 20e-3)),
    relative('PWM görev oranı', '', 0.25, 'kaynak ayarı (%50 geçiş noktaları)', 2e-3, waveStat('vpwm', 'dutyCycle', 2e-3, 20e-3)),
    relative('Süzgeç çıkışı ortalaması (kararlı durum)', 'V', PWM.duty * PWM.high, 'ortalama = D·V', 2e-3, waveStat('vout', 'mean', 15e-3, 20e-3)),
    relative('Süzgeç çıkışı en büyük değeri', 'V', pwmMaximum, 'V·(1 − e^(−DT/τ))/(1 − e^(−T/τ))', 2e-3, waveStat('vout', 'maximum', 15e-3, 20e-3)),
    relative('Süzgeç çıkışı en küçük değeri', 'V', pwmMinimum, 'Vmaks·e^(−(1−D)T/τ)', 2e-3, waveStat('vout', 'minimum', 15e-3, 20e-3)),
  ],
  limitations: ['Kaynağın yükselme/düşme süresi periyodun binde biridir (1 µs); ideal PWM formülüne göre küçük sapma oluşturur.'],
};

const NE555 = { r1: 10e3, r2: 100e3, c: 10e-9 };
const ne555Frequency = 1 / (Math.LN2 * (NE555.r1 + 2 * NE555.r2) * NE555.c);
const ne555Oscillator: ExampleDefinition = {
  id: 'ne555-astable',
  title: 'NE555 osilatör (kararsız çalışma)',
  description: 'NE555, R1 = 10 kΩ, R2 = 100 kΩ, C = 10 nF, 5 V. f = 1/(ln2·(R1 + 2·R2)·C) ≈ 687 Hz, görev oranı (R1+R2)/(R1+2·R2) ≈ %52,4.',
  category: 'mixed',
  project: new ProjectBuilder('ex-ne555-astable', 'NE555 osilatör')
    .add('V1', 'dc-voltage-source', { voltage: 5 })
    .add('R1', 'resistor', { resistance: NE555.r1 })
    .add('R2', 'resistor', { resistance: NE555.r2 })
    .add('C1', 'capacitor', { capacitance: NE555.c, initialVoltage: 0 })
    .add('RL', 'resistor', { resistance: 10e3 })
    .add('U1', 'ne555')
    .connect('vcc', ['V1.pos', 'R1.a', 'U1.vcc', 'U1.reset'])
    .connect('dis', ['R1.b', 'R2.a', 'U1.dis'])
    .connect('cap', ['R2.b', 'C1.pos', 'U1.thr', 'U1.trig'])
    .connect('out', ['U1.out', 'RL.a'])
    .ground(['V1.neg', 'C1.neg', 'RL.b', 'U1.gnd'])
    .build(),
  request: request({ type: 'transient', stopTime: 12e-3, maxStep: 5e-6, startMode: 'initial-conditions' }, [
    { kind: 'node-voltage', nodeId: 'out', id: 'vout' },
    { kind: 'node-voltage', nodeId: 'cap', id: 'vcap' },
  ]),
  checks: [
    relative('Salınım frekansı', 'Hz', ne555Frequency, 'f = 1/(ln2·(R1 + 2·R2)·C)', 5e-3, waveStat('vout', 'frequency', 3e-3, 12e-3)),
    relative('Görev oranı', '', (NE555.r1 + NE555.r2) / (NE555.r1 + 2 * NE555.r2), '(R1 + R2)/(R1 + 2·R2)', 5e-3, waveStat('vout', 'dutyCycle', 3e-3, 12e-3)),
    relative('Kondansatör üst eşiği', 'V', (2 / 3) * 5, '2/3·VCC', 5e-3, waveStat('vcap', 'maximum', 3e-3, 12e-3)),
    relative('Kondansatör alt eşiği', 'V', (1 / 3) * 5, '1/3·VCC', 5e-3, waveStat('vcap', 'minimum', 3e-3, 12e-3)),
  ],
  limitations: [
    'NE555 davranışsal modeldir (iç bölücü, iki karşılaştırıcı, SR tutucu, boşaltma anahtarı); iç transistör düzeyi modellenmez.',
    'Boşaltma anahtarı 10 Ω iletim dirençli modellenir: boşalma sırasında DIS düğümü 0 V yerine VCC·Rd/(R1 + Rd) olur. ' +
      'Bu nedenle R1 küçüldükçe ideal formülden sapma büyür (R1 = 1 kΩ için periyot ≈ %1 uzar; bu örnekte ≈ %0,1).',
  ],
};

const UNO_DELAY = 2000;
const unoEdgeInterval = (4 * UNO_DELAY + 5) * 62.5e-9;
/* D13 yüksekken: 5 V − (0,2 Ω besleme + 25 Ω bacak çıkış direnci + 220 Ω) − LED. */
const unoLedCurrent = seriesDiodeCurrent(5, 220 + 25 + 0.2, RED_IS, RED.n, RED.rs);
const arduinoUnoLed: ExampleDefinition = {
  id: 'arduino-uno-led',
  title: 'Arduino Uno LED aygıt yazılımı',
  description:
    'Arduino Uno R3 (ATmega328P emülasyonu) özgün yanıp sönme aygıt yazılımını yürütür: D13 → 220 Ω → kırmızı LED. ' +
    'Tersleme aralığı komut çevrim sayılarından hesaplanır: (4·2000 + 5) çevrim × 62,5 ns = 500,3125 µs.',
  category: 'mixed',
  project: new ProjectBuilder('ex-arduino-uno-led', 'Arduino Uno LED aygıt yazılımı')
    .add('U1', 'arduino-uno', { firmware: buildHex(blinkSource(UNO_DELAY)) })
    .add('R1', 'resistor', { resistance: 220 })
    .add('D1', 'led', { color: 'red' })
    .connect('d13', ['U1.D13', 'R1.a'])
    .connect('anode', ['R1.b', 'D1.anode'])
    .ground(['U1.GND', 'D1.cathode'])
    .build(),
  request: request({ type: 'transient', stopTime: 3e-3 }, [
    { kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' },
    { kind: 'node-voltage', nodeId: 'd13', id: 'vd13' },
  ]),
  checks: [
    absolute('D13 tersleme aralığı (aygıt yazılımı zamanlaması)', 's', unoEdgeInterval, '(4·DELAY + 5) çevrim × 62,5 ns (komut çevrim sayıları)', 1e-12, (result) => {
      const rising = digitalEdges(result, 'd(U1.D13)', 1);
      const falling = digitalEdges(result, 'd(U1.D13)', 0).filter((time) => time > (rising[0] ?? 0));
      return (falling[0] ?? NaNValue) - (rising[0] ?? NaNValue);
    }),
    relative('Yanıp sönme frekansı', 'Hz', 1 / (2 * unoEdgeInterval), '1/(2 × tersleme aralığı)', 1e-9, (result) => {
      const rising = digitalEdges(result, 'd(U1.D13)', 1);
      return 1 / ((rising[2] ?? NaNValue) - (rising[1] ?? NaNValue));
    }),
    relative('LED akımı (D13 yüksek)', 'A', unoLedCurrent, 'Shockley denkleminin ikiye bölme çözümü (5 V, 245,2 Ω)', 1e-4, waveAt('iled', 0.5 * unoEdgeInterval)),
    absolute('LED akımı (D13 alçak)', 'A', 0, 'çıkış 0 V', 1e-6, waveAt('iled', 1.5 * unoEdgeInterval)),
  ],
  limitations: [
    'Aygıt yazılımı gerçek AVR makine kodudur ve avr8js çekirdeğinde yürütülür; simülasyon süresini kısa tutmak için yanıp sönme hızlıdır (≈ 1 kHz).',
    'Kart üzeri LED (L), USB–seri dönüştürücü ve gerilim düzenleyiciler modellenmez; G/Ç bacağı sabit 25 Ω çıkış dirençli ideal sürücüdür.',
    'Giriş bacakları 20 µs eşzamanlama aralığıyla örneklenir (bu örnekte giriş kullanılmaz).',
  ],
};

export const EXAMPLES: readonly ExampleDefinition[] = [
  basicResistor,
  seriesResistors,
  parallelResistors,
  voltageDivider,
  ledResistor,
  pushButtonLed,
  rcCharging,
  rcLowPass,
  rlCircuit,
  rlcResonance,
  diodeRectifier,
  transistorSwitch,
  mosfetSwitch,
  opAmpCircuit,
  digitalAnd,
  digitalFlipFlop,
  pwmSignal,
  ne555Oscillator,
  arduinoUnoLed,
];

export function findExample(id: string): ExampleDefinition | undefined {
  return EXAMPLES.find((example) => example.id === id);
}
