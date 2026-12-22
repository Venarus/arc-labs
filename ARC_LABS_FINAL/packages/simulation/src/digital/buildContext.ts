import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { ParamReader } from '../models/types.ts';
import type { ParameterMap } from '../shared/types.ts';
import type { DigitalDevice, DigitalKernel } from './kernel.ts';
import type { AnalogPort, AnalogPortOptions, ResistancePort, ResistancePortOptions } from './ports.ts';

export type StateChangeHandler = (state: ParameterMap, kernel: DigitalKernel, timePs: number) => void;

/**
 * Sayısal model kurulum bağlamı. Aynı model kodu hem saf sayısal analizde
 * (bacaklar ağ sinyallerine bağlanır) hem karma sinyal analizinde (bacaklar
 * eşik algılayıcı / çıkış sürücü köprüleriyle analog düğümlere bağlanır) çalışır.
 */
export interface DigitalBuildContext {
  readonly componentId: string;
  readonly definitionId: string;
  readonly params: ParamReader;
  readonly state: ParameterMap;
  readonly kernel: DigitalKernel;
  readonly diagnostics: DiagnosticCollector;
  /** true: karma sinyal analizi (analog düğümler mevcut). */
  readonly mixed: boolean;
  /** Giriş bacağının sinyali. */
  input(pin: string): number;
  /** Çıkış bacağı için sürücü tutamacı. */
  output(pin: string, options?: { drive?: 'push-pull' | 'open-drain' | 'tri-state'; strength?: 'strong' | 'weak' }): number;
  /** Çift yönlü bacak: giriş sinyali + üç durumlu sürücü. */
  bidirectional(pin: string): { signal: number; driver: number };
  /** Bacak devrede başka bir şeye bağlı mı. */
  isConnected(pin: string): boolean;
  /**
   * Bacağın analog gerilimini (V, bileşenin toprak bacağına göre) okuyan işlev.
   * Saf sayısal analizde gerilim yoktur: mantık seviyesinden türetilir (H → besleme, L → 0, diğer → NaN).
   */
  analogInput(pin: string): () => number;
  /** Bacakta denetimli gerilim çıkışı (DAC, analog sensör çıkışı). Başlangıçta uç açıktır. */
  analogOutput(pin: string, options?: AnalogPortOptions): AnalogPort;
  /**
   * İki bacak arasında denetimli direnç (sayısal potansiyometre, analog anahtar). Başlangıçta
   * açıktır. Saf sayısal analizde direnç yoktur: çağrı etkisizdir.
   */
  link(pinA: string, pinB: string, options?: ResistancePortOptions): ResistancePort;
  /** Bacağın bağlı olduğu ağın kimliği (aynı ağdaki bacaklar aynı sayıyı verir); bağlı değilse -1. */
  net(pin: string): number;
  /** Bileşenin besleme gerilimi (V). Saf sayısal analizde anma değeri döner. */
  supplyVoltage(): number;
  /** Bileşen besleniyor mu (besleme en düşük çalışma geriliminin üstünde mi). */
  powered(): boolean;
  /** Aygıt kimliği üretir: `<bileşen>` veya `<bileşen>:<sonek>`. */
  elementId(suffix?: string): string;
  add(device: DigitalDevice): void;
  /** Etkileşimli / zamanlanmış durum değişikliklerini işleyen işlev kaydeder. */
  onStateChange(handler: StateChangeHandler): void;
}
