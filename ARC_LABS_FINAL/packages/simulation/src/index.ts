/**
 * @notreda/simulation — NOTREDA Labs elektronik devre simülasyon motoru.
 *
 * Genel giriş noktası. Belgeler: API_REFERENCE.md, INTEGRATION_GUIDE.md.
 * Bu paket Three.js, Blender veya ana uygulama arayüzüne bağımlı DEĞİLDİR.
 */

/* Paylaşılan sözleşme (yerel varsayım; SHARED_CONTRACT.md) */
export { SCHEMA_VERSION } from './shared/types.ts';
export type * from './shared/types.ts';
export { DEFAULT_LIMITS, DEFAULT_NUMERICAL_OPTIONS, OptionError, resolveLimits, resolveNumericalOptions } from './shared/options.ts';
export { formatEngineering, formatPercent, parseEngineeringValue, parseSpiceNumber, UNIT_SYMBOLS } from './shared/units.ts';
export { contentHash, stableStringify } from './shared/hash.ts';
export { thermalVoltage, LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN, LOGIC_SYMBOLS } from './shared/constants.ts';

/* Motor */
export { SimulationEngine, createSimulationEngine, EngineDisposedError } from './engine/engine.ts';
export type {
  LoadResult,
  NetlistElement,
  NetlistNode,
  NetlistSummary,
  SimulationEngineOptions,
  SimulationHandle,
  SimulationStatus,
  ValidationResult,
} from './engine/engine.ts';
export {
  getBranchCurrent,
  getComponentResult,
  getDiagnostics,
  getDigitalTrace,
  getFrequencySignal,
  getNodeVoltage,
  getPinCurrent,
  getPinVoltage,
  getVoltageBetween,
  getWaveform,
  hasErrors,
  sampleWaveform,
} from './engine/resultAccess.ts';
export { collectTransferables, deserializeResult, resultToJson, serializeResult } from './engine/serialization.ts';

/* İşçi iş parçacığı istemcisi (hesaplamayı arayüz iş parçacığının dışına taşır) */
export { SimulationWorkerClient, WorkerClientError, fromNodeWorker, fromWebWorker } from './workers/workerClient.ts';
export type { RemoteSimulationHandle, WorkerLike } from './workers/workerClient.ts';
export { createWorkerHost } from './workers/workerHost.ts';
export type { WorkerHost, WorkerHostPort } from './workers/workerHost.ts';
export { WORKER_PROTOCOL_VERSION } from './workers/protocol.ts';
export type { WorkerInitOptions, WorkerRequest, WorkerResponse } from './workers/protocol.ts';

/* Model kaydı */
export {
  CAPABILITY_LABELS_TR,
  ModelRegistrationError,
  ModelRegistry,
  ParameterError,
  builtinDefinition,
  builtinModels,
  createDefaultRegistry,
  resolveModelPin,
} from './models/index.ts';
export { isLiveParameter } from './models/live.ts';
export type {
  AnalogBuildContext,
  ComponentSimulationModel,
  ComponentStateContext,
  ComponentStateOutput,
  LogicFamily,
  ModelCapability,
  ModelDomain,
  ModelFidelity,
  ModelPinSpec,
  ModelRating,
  ParamReader,
  ParameterSpec,
  ValidationRecord,
} from './models/index.ts';

/* Tanılama ve yerelleştirme */
export { DIAGNOSTIC_CODES } from './diagnostics/codes.ts';
export type { DiagnosticCode } from './diagnostics/codes.ts';
export { DiagnosticCollector } from './diagnostics/collector.ts';
export { DEFAULT_LOCALE, diagnosticText } from './locales/index.ts';
export type { Locale } from './locales/index.ts';

/* Sanal laboratuvar cihazları */
export * from './instruments/index.ts';

/* Karma sinyal ve sayısal çekirdek (ileri düzey kullanım) */
export { MixedSignalLayer, compileMixedProject } from './mixed-signal/index.ts';
export { DigitalKernel } from './digital/kernel.ts';
export type { DigitalDevice } from './digital/kernel.ts';
export type { DigitalBuildContext } from './digital/buildContext.ts';

/* SPICE bütünleştirme */
export * from './spice/index.ts';

/* Mikrodenetleyici emülasyonu */
export * from './microcontrollers/index.ts';

/* Arduino programı (kod düzenleyici için) */
export { checkBoardSketch, sketchBoardInfo, sketchMemory } from './sketch/editor.ts';
export type { MemoryUse, SketchMemory } from './sketch/memory.ts';
export { decodeI2c, decodeSpi, decodeUart, guessBaud } from './instruments/protocols.ts';
export type { FrameKind, LineTrace, ProtocolFrame, ProtocolTransfer, SpiLines, UartOptions } from './instruments/protocols.ts';
export type { DebugAction, DebugReport, DebugRequest, DebugValue } from './sketch/debugger.ts';
export { isPython } from './python/index.ts';
export type { Airwaves, NetworkEvent, NetworkLine, NetworkReport, WebReply, WebRequest } from './sketch/network.ts';
export type { SketchBoardInfo, SketchPin, SketchProblem } from './sketch/editor.ts';

/* Entegrasyon yardımcıları */
export { ProjectBuilder, parsePinShorthand } from './integration/projectBuilder.ts';
export { ProjectValidationError, sanitizeDefinitions, sanitizeProject } from './integration/projectValidator.ts';

/* Özel model yazarları için çözücü arayüzleri */
export type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ElementProbe,
  EventContext,
  LoadContext,
  SetupContext,
  TransientInitContext,
} from './solver/circuit.ts';
export { Capacitor, IdealShort, Inductor, Resistor, StateResistor } from './models/elements/passive.ts';
export { Cccs, Ccvs, CurrentSource, Vccs, Vcvs, VoltageSource } from './models/elements/sources.ts';
export { Diode } from './models/elements/diode.ts';
export { Bjt } from './models/elements/bjt.ts';
export { Mosfet } from './models/elements/mosfet.ts';
export { evaluateWaveform, normalizeWaveform, squareWave } from './models/elements/waveform.ts';
export type { WaveformSpec } from './models/elements/waveform.ts';

/* Karmaşık sayı yardımcıları (Bode verisi işleme) */
export { cabs, carg, cadd, cdiv, cmul, complex, csub, magnitudeToDb, unwrapPhaseDeg } from './math/complex.ts';
export type { Complex } from './math/complex.ts';
