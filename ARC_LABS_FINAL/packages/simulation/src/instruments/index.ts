/**
 * Sanal laboratuvar cihazlarının ölçüm ve hesaplama katmanı. Görsel temsil ana
 * uygulamaya ve 3B motora aittir; buradaki tüm çıktılar gerçek simülasyon
 * sonuçlarından veya açıkça yapılandırılmış kaynaklardan türetilir.
 * Ayrıntı: INSTRUMENT_GUIDE.md
 */

export { levelCrossings, measureWaveform, resample, valueAt } from './measurements.ts';
export type { WaveformMeasurements } from './measurements.ts';
export { measureWithMultimeter } from './multimeter.ts';
export type { InstrumentRunOptions, MultimeterConfig, MultimeterMode, MultimeterReading } from './multimeter.ts';
export { autoScale, captureOscilloscope } from './oscilloscope.ts';
export type { OscilloscopeCapture, OscilloscopeChannel, OscilloscopeChannelCapture, OscilloscopeConfig, OscilloscopeTrigger } from './oscilloscope.ts';
export { captureLogicAnalyzer, logicLevelAt } from './logicAnalyzer.ts';
export type { LogicAnalyzerCapture, LogicAnalyzerConfig, LogicChannelCapture, LogicTriggerCondition } from './logicAnalyzer.ts';
export {
  InstrumentSettingsError,
  createFunctionGenerator,
  createPowerSupply,
  functionGeneratorOutput,
  functionGeneratorParameters,
  readPowerSupply,
} from './sources.ts';
export type { FunctionGeneratorSettings, FunctionGeneratorWaveform, PowerSupplyReading, PowerSupplySettings } from './sources.ts';
