/** Model sınamalarında yinelenen parçalar ve kısa okuma işlevleri. */
import type { BenchPart } from './bench.ts';
import { codes } from './harness.ts';

type Values = Record<string, string | number | boolean>;

export const dc = (pos: string, voltage: number, neg = '0'): BenchPart => ['dc-voltage-source', { pos, neg }, { voltage }];
export const r = (a: string, b: string, resistance: number): BenchPart => ['resistor', { a, b }, { resistance }];
export const c = (a: string, b: string, capacitance: number): BenchPart => ['capacitor', { a, b }, { capacitance }];
/** Düğümden toprağa sabit akım çeken yük. */
export const sink = (node: string, current: number): BenchPart => ['dc-current-source', { pos: '0', neg: node }, { current }];

/** USB'den beslenen, verilen programı çalıştıran Arduino Uno. */
export const uno = (sketch: string, nets: Record<string, string>, params: Values = {}): BenchPart => [
  'arduino-uno',
  { GND: '0', ...nets },
  { sketch, ...params },
];

/** I²C hattının iki çekme direnci ve Uno bağlantıları (A4 = SDA, A5 = SCL). */
export const I2C = { A4: 'sda', A5: 'scl' };
export const pullUps = (rail = 'vcc'): Record<string, BenchPart> => ({ RSDA: r('sda', rail, 4700), RSCL: r('scl', rail, 4700) });

interface Outcome {
  output: { snapshot?: { components: Record<string, { state?: Record<string, unknown>; visual?: unknown } | undefined> } | null | undefined };
  diagnostics: Parameters<typeof codes>[0];
}

export const stateOf = (run: Outcome, id: string): Record<string, unknown> => run.output.snapshot?.components[id]?.state ?? {};
export const visualOf = (run: Outcome, id: string): Record<string, any> =>
  (run.output.snapshot?.components[id]?.visual ?? {}) as Record<string, any>;

/** Kartın seri çıktısı, satırlara bölünmüş. */
export const serialOf = (run: Outcome, id = 'U1'): string[] =>
  String(stateOf(run, id).serialOutput ?? '')
    .split('\r\n')
    .filter((line) => line !== '');

/** Bilgi düzeyindeki notlar (bağlantı, kayıt seyreltme, çözüm yardımı) dışındaki tanılamalar. */
export const problems = (run: Outcome): string[] =>
  codes(run.diagnostics).filter((code) => !code.startsWith('CONN_') && code !== 'WAVEFORM_DECIMATED' && code !== 'NUM_CONVERGENCE_AID');
