/**
 * Simülasyon sürerken değiştirilebilen parametreler.
 *
 * Yeni modeller bunu parametre tanımında söyler (`live(...)`, bkz. library/helpers.ts). İlk modeller bu alandan
 * önce yazıldı; onların listesi aşağıdadır. Uygulama, bir değer değişince koşuyu yeniden mi başlatacağına
 * yoksa çalışan devreye mi ileteceğine bu bilgiyle karar verir.
 */
import type { ModelRegistry } from './registry.ts';

const LIVE_EVERYWHERE: ReadonlySet<string> = new Set(['pressed', 'closed', 'position', 'enabled', 'level']);

const LIVE_BY_MODEL: Readonly<Record<string, readonly string[]>> = {
  'lab-power-supply': ['voltage', 'currentLimit'],
  'dip-switch-4': ['switch1', 'switch2', 'switch3', 'switch4'],
  'rotary-encoder': ['angle'],
  'pir-sensor': ['motionDetected'],
  'ir-receiver': ['irSignalPresent'],
  'soil-moisture-sensor': ['soilMoisture'],
  multimeter: ['mode'],
  'multimeter-handheld': ['mode'],
  // Sinyal üretecinin dalga biçimi koşu başlarken belirlenir: ayarları koşuyu yeniden başlatır.
  oscilloscope: ['timeDiv', 'voltsDiv1', 'voltsDiv2', 'triggerLevel', 'triggerSource', 'running'],
  'arduino-uno': ['resetPressed'],
  'arduino-nano': ['resetPressed'],
};

/** Parametre koşu sırasında canlı durum olarak iletilebilir mi. */
export function isLiveParameter(registry: ModelRegistry, modelId: string, parameter: string): boolean {
  const model = registry.get(modelId);
  if (model === undefined) return false;
  const spec = model.parameters.find((entry) => entry.name === parameter);
  if (spec === undefined) return false;
  return spec.live === true || LIVE_EVERYWHERE.has(spec.name) || (LIVE_BY_MODEL[model.modelId] ?? []).includes(spec.name);
}
