/**
 * Kaynak türü sanal cihazlar: fonksiyon üreteci ve laboratuvar güç kaynağı.
 *
 * Bu cihazlar devrenin parçasıdır: proje anlık görüntüsünde sırasıyla
 * `function-generator` ve `lab-power-supply` model kimlikleriyle bileşen olarak
 * yer alırlar. Buradaki yardımcılar cihaz ayarlarını model parametrelerine
 * çevirir ve cihaz göstergelerini simülasyon sonucundan okur.
 */

import { evaluateWaveform } from '../models/elements/waveform.ts';
import type { WaveformSpec } from '../models/elements/waveform.ts';
import { squareWave } from '../models/elements/waveform.ts';
import type { ComponentInstance, ParameterMap, SimulationResult } from '../shared/types.ts';

export type FunctionGeneratorWaveform = 'sine' | 'square' | 'triangle' | 'pulse' | 'dc';

export interface FunctionGeneratorSettings {
  waveform: FunctionGeneratorWaveform;
  /** Frekans (Hz). */
  frequency: number;
  /** Tepe genlik (V, yüksüz): çıkış = ofset ± genlik. */
  amplitude: number;
  /** DC ofset (V). */
  offset?: number;
  /** Görev oranı (0..1): kare ve darbe için. */
  dutyCycle?: number;
  /** Faz (derece): sinüs ve üçgen için. */
  phase?: number;
  /** Çıkış empedansı (Ω, varsayılan 50). */
  outputImpedance?: number;
  /** Kare/darbe kenar süresi (s); verilmezse periyodun binde biri. */
  edgeTime?: number;
  enabled?: boolean;
}

export class InstrumentSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InstrumentSettingsError';
  }
}

function validate(settings: FunctionGeneratorSettings): void {
  if (!(settings.frequency > 0) || !Number.isFinite(settings.frequency)) throw new InstrumentSettingsError('Fonksiyon üreteci: frekans pozitif ve sonlu olmalı.');
  if (!Number.isFinite(settings.amplitude) || settings.amplitude < 0) throw new InstrumentSettingsError('Fonksiyon üreteci: genlik negatif olmayan sonlu bir sayı olmalı.');
  const duty = settings.dutyCycle ?? 0.5;
  if (!(duty > 0 && duty < 1)) throw new InstrumentSettingsError('Fonksiyon üreteci: görev oranı 0 ile 1 arasında (hariç) olmalı.');
  if (settings.outputImpedance !== undefined && !(settings.outputImpedance >= 0)) throw new InstrumentSettingsError('Fonksiyon üreteci: çıkış empedansı negatif olamaz.');
}

/** Cihaz ayarlarını `function-generator` model parametrelerine çevirir. */
export function functionGeneratorParameters(settings: FunctionGeneratorSettings): ParameterMap {
  validate(settings);
  const offset = settings.offset ?? 0;
  const parameters: ParameterMap = {
    internalResistance: settings.outputImpedance ?? 50,
    enabled: settings.enabled ?? true,
    frequency: settings.frequency,
  };
  switch (settings.waveform) {
    case 'dc':
      Object.assign(parameters, { waveform: 'dc', voltage: offset });
      break;
    case 'sine':
    case 'triangle':
      Object.assign(parameters, { waveform: settings.waveform, amplitude: settings.amplitude, offset, phase: settings.phase ?? 0 });
      break;
    case 'square':
      Object.assign(parameters, { waveform: 'square', amplitude: settings.amplitude, offset, dutyCycle: settings.dutyCycle ?? 0.5 });
      if (settings.edgeTime !== undefined) Object.assign(parameters, { riseTime: settings.edgeTime, fallTime: settings.edgeTime });
      break;
    case 'pulse': {
      // Darbe: alçak seviye = ofset, yüksek seviye = ofset + genlik.
      const period = 1 / settings.frequency;
      const edge = settings.edgeTime ?? period * 1e-3;
      Object.assign(parameters, {
        waveform: 'pulse',
        low: offset,
        high: offset + settings.amplitude,
        period,
        riseTime: edge,
        fallTime: edge,
        width: Math.max(0, (settings.dutyCycle ?? 0.5) * period - edge),
      });
      break;
    }
  }
  return parameters;
}

/** Proje anlık görüntüsüne eklenecek fonksiyon üreteci bileşeni. */
export function createFunctionGenerator(id: string, settings: FunctionGeneratorSettings): ComponentInstance {
  return { id, definitionId: 'function-generator', reference: id, parameters: functionGeneratorParameters(settings) };
}

/** Yüksüz (açık devre) çıkış gerilimi: cihaz ekranı ve doğrulama için. */
export function functionGeneratorOutput(settings: FunctionGeneratorSettings, time: number): number {
  validate(settings);
  if (settings.enabled === false) return 0;
  const offset = settings.offset ?? 0;
  let spec: WaveformSpec;
  switch (settings.waveform) {
    case 'dc':
      spec = { type: 'dc', value: offset };
      break;
    case 'sine':
      spec = { type: 'sine', offset, amplitude: settings.amplitude, frequency: settings.frequency, phaseDeg: settings.phase ?? 0, delay: 0, damping: 0 };
      break;
    case 'triangle':
      spec = { type: 'triangle', offset, amplitude: settings.amplitude, frequency: settings.frequency, phaseDeg: settings.phase ?? 0, symmetry: 0.5, delay: 0 };
      break;
    case 'square': {
      const options: { riseTime?: number; fallTime?: number } = {};
      if (settings.edgeTime !== undefined) {
        options.riseTime = settings.edgeTime;
        options.fallTime = settings.edgeTime;
      }
      spec = squareWave(offset, settings.amplitude, settings.frequency, settings.dutyCycle ?? 0.5, options);
      break;
    }
    case 'pulse': {
      const period = 1 / settings.frequency;
      const edge = settings.edgeTime ?? period * 1e-3;
      spec = { type: 'pulse', low: offset, high: offset + settings.amplitude, delay: 0, rise: edge, fall: edge, width: Math.max(0, (settings.dutyCycle ?? 0.5) * period - edge), period };
      break;
    }
  }
  return evaluateWaveform(spec, time);
}

export interface PowerSupplySettings {
  /** Gerilim ayarı (V). */
  voltage: number;
  /** Akım sınırı (A). */
  currentLimit: number;
  /** Çıkış etkin mi. */
  enabled?: boolean;
}

/** Proje anlık görüntüsüne eklenecek laboratuvar güç kaynağı bileşeni. */
export function createPowerSupply(id: string, settings: PowerSupplySettings): ComponentInstance {
  if (!Number.isFinite(settings.voltage) || settings.voltage < 0) throw new InstrumentSettingsError('Güç kaynağı: gerilim ayarı negatif olmayan sonlu bir sayı olmalı.');
  if (!(settings.currentLimit > 0) || !Number.isFinite(settings.currentLimit)) throw new InstrumentSettingsError('Güç kaynağı: akım sınırı pozitif ve sonlu olmalı.');
  return {
    id,
    definitionId: 'lab-power-supply',
    reference: id,
    parameters: { voltage: settings.voltage, currentLimit: settings.currentLimit, enabled: settings.enabled ?? true },
  };
}

export interface PowerSupplyReading {
  /** Çıkış uçlarında ölçülen gerilim (V) ve verilen akım (A). */
  voltage: number;
  current: number;
  power: number;
  /** Çalışma kipi: sabit gerilim, sabit akım veya çıkış kapalı. */
  mode: 'CV' | 'CC' | 'OFF';
  setVoltage: number;
  currentLimit: number;
}

/** Güç kaynağı göstergesi: değerler simülasyon sonucundan okunur. */
export function readPowerSupply(result: SimulationResult, componentId: string): PowerSupplyReading | null {
  const component = result.components[componentId];
  if (component === undefined || component.modelId !== 'lab-power-supply') return null;
  const voltage = component.quantities.outputVoltage ?? Number.NaN;
  const current = component.quantities.outputCurrent ?? Number.NaN;
  const mode = component.state.mode;
  return {
    voltage,
    current,
    power: voltage * current,
    mode: mode === 'CC' || mode === 'OFF' ? mode : 'CV',
    setVoltage: component.quantities.setVoltage ?? Number.NaN,
    currentLimit: component.quantities.currentLimit ?? Number.NaN,
  };
}
