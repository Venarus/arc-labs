# API Başvurusu (API_REFERENCE)

Genel giriş noktası: `@notreda/simulation` (`src/index.ts` → `dist/index.js`). Aşağıda yer almayan iç modüller genel API değildir.
Tüm tipler `src/shared/types.ts` içindedir ve paketten dışa aktarılır. Birimler SI'dır.

## 1. Motor

```ts
import { createSimulationEngine } from '@notreda/simulation';
const engine = createSimulationEngine(options?: SimulationEngineOptions);
```

| `SimulationEngineOptions` | Varsayılan | Açıklama |
|---|---|---|
| `locale` | `'tr'` | Tanılama iletilerinin dili (`'tr'` \| `'en'`) |
| `registry` | yerleşik modeller | Özel `ModelRegistry` |
| `definitions` | — | Bileşen kütüphanesi tanımları (PC 3) |
| `numerical` | `DEFAULT_NUMERICAL_OPTIONS` | Varsayılan sayısal seçenekler |
| `limits` | `DEFAULT_LIMITS` | Varsayılan kaynak sınırları |
| `sliceMs` | 12 | İşbirlikçi zaman dilimi (ms) |
| `resultHistory` | 16 | Saklanan son sonuç sayısı |
| `clock` | `performance.now` | Test için saat enjeksiyonu |

| Yöntem | Dönüş | Açıklama |
|---|---|---|
| `registerModel(model, { replace? })` | `void` | Yeni bileşen modeli kaydeder (`ModelRegistrationError`) |
| `registerDefinitions(definitions)` | `void` | Bileşen tanımlarını doğrulayıp ekler |
| `loadProject(snapshot)` | `LoadResult { ok, projectId, projectRevision, snapshotId, diagnostics }` | Doğrular, arındırır, kopyasını saklar. Çalışan analizleri iptal eder (eskimiş). |
| `validateProject(snapshot?)` | `ValidationResult { ok, diagnostics, activeComponents, nodeCount, circuitCount }` | Bağlantı ve model denetimleri (çözüm yapmadan) |
| `buildNetlist()` | `NetlistSummary { ok, nodes, elements, unknowns, diagnostics }` | Düğümler (bacak listeleriyle) ve ilkel elemanlar |
| `setComponentState(componentId, state)` | `boolean` | Yüklü kopyada etkileşimli durumu günceller |
| `start(request)` | `SimulationHandle` | Analizi başlatır |
| `run(request)` | `Promise<SimulationResult>` | Başlatır ve sonucu bekler |
| `runDc(extra?)` | `Promise<SimulationResult>` | DC çalışma noktası kısayolu |
| `pause(id)` / `resume(id)` / `cancel(id)` | `boolean` | Kimlikle denetim |
| `reset()` | `void` | Çalışan işleri iptal eder, sonuç geçmişini temizler; yüklü proje korunur |
| `getResult(id)` | `SimulationResult \| undefined` | Geçmişten sonuç |
| `isResultCurrent(result)` | `boolean` | Sonuç yüklü anlık görüntüye mi ait |
| `activeSimulations`, `isDisposed` | sayı / boolean | Durum |
| `dispose()` | `void` | Kaynakları bırakır; sonraki çağrılar `EngineDisposedError` fırlatır |

`SimulationHandle`: `id`, `status` (`pending | running | paused | completed | failed | cancelled`), `progress`, `result` (asla
reddetmez; hata ve iptalde de sonuç nesnesi döner), `pause()`, `resume()`, `cancel()`, `setComponentState(componentId, state)`,
`onProgress(listener)`.

`SimulationProgress`: `{ simulationId, analysis, fraction (0..1), simulationTime, status }`.

## 2. İstek (`SimulationRequest`)

```ts
{
  schemaVersion: '1.0.0',
  requestId?: string,
  analysis: AnalysisSpec,
  options?: Partial<NumericalOptions>,
  limits?: Partial<SimulationLimits>,
  environment?: { ambientTemperatureC?, components?: { [bileşenKimliği]: { temperatureC?, illuminanceLux?, distanceM?, magneticFieldT? } } },
  probes?: ProbeRequest[],
  progressIntervalMs?: number   // varsayılan 100
}
```

| `analysis.type` | Alanlar |
|---|---|
| `'dc'` | — |
| `'dc-sweep'` | `sourceComponentId, start, stop, points` |
| `'ac'` | `sweep: 'linear' \| 'decade' \| 'octave', startFrequency, stopFrequency, points, inputSourceComponentId?, output?: { pin, reference? }` |
| `'transient'` (`'mixed'` eşanlamlı) | `stopTime, timeStep?, maxStep?, minStep?, recordStart?, adaptive?, method?: 'trapezoidal' \| 'backward-euler', startMode?: 'auto' \| 'operating-point' \| 'initial-conditions', events?, maxPoints?, storage?: 'decimate' \| 'ring', realTimeFactor?` |
| `'digital'` | `stopTime, events?, maxPoints?` |

- `events`: `{ time, componentId, state }` — zamanlanmış etkileşim (butona basma, mantık girişi değiştirme, `serialInput` …).
- Sayısal bileşen içeren devrelerde geçici durum analizi karma sinyal olarak yürür ve sonuçta `analysis: 'mixed'` raporlanır.
- AC analizi küçük sinyal (doğrusallaştırılmış) analizdir; kaynakların `acMagnitude` / `acPhase` parametreleri uyarımı belirler.

Sondalar (`ProbeRequest`):

| `kind` | Alanlar | Varsayılan kimlik |
|---|---|---|
| `'node-voltage'` | `nodeId` | `v(<düğüm>)` |
| `'pin-voltage'` | `pin, reference?` | `v(<bileşen>.<bacak>)` |
| `'component-current'` | `componentId, pinId?` | `i(<bileşen>[.<bacak>])` |
| `'component-power'` | `componentId` | `p(<bileşen>)` |
| `'digital-pin'` | `pin` | `d(<bileşen>.<bacak>)` |

Sonda verilmezse tüm düğüm gerilimleri ve kaynak akımları kaydedilir. Çözümlenemeyen sonda analizi durdurmaz
(`PROBE_UNRESOLVED` uyarısı); sınır aşılırsa `PROBE_LIMIT_REACHED`.

## 3. Sonuç (`SimulationResult`)

| Alan | Açıklama |
|---|---|
| `schemaVersion`, `simulationId`, `requestId?` | Kimlikler |
| `analysis` | `dc \| dc-sweep \| ac \| transient \| digital \| mixed` |
| `projectId`, `projectRevision`, `snapshotId` | Girdi anlık görüntüsü; eskimiş sonuç koruması |
| `status` | `completed` · `failed` (sonuç yok/güvenilmez) · `cancelled` · `partial` (sınır aşıldı; o ana kadarki veri geçerli) |
| `simulationTime` | Ulaşılan simülasyon zamanı (s); DC/AC için 0 |
| `nodeVoltages` | Düğüm kimliği → V (toprağa göre). Geçici durumda son an. |
| `branchCurrents` | Dal kimliği → A |
| `components[id]` | `{ modelId, pinVoltages, pinCurrents (bacaktan İÇERİ), power, quantities, state, visual? }` |
| `sources[]` | `{ componentId, voltage, current, powerDelivered, equivalentResistance }` |
| `totalPowerDissipated`, `totalPowerDelivered` | W |
| `digitalNodeLevels?` | Düğüm → `L \| H \| X \| Z` (sayısal analiz) |
| `waveforms?` | `{ time: Float64Array, signals: Waveform[], digital: DigitalTrace[], decimated, storedEvery }` |
| `frequencyResponse?` | `{ frequencies, signals: FrequencySignal[], transfer?, resonance?, cutoffFrequencies? }` |
| `sweep?` | `{ sourceComponentId, values, signals }` |
| `diagnostics[]` | `Diagnostic` (bkz. §5) |
| `convergence` | `{ converged, iterations, residualNorm, maxDelta, method, solver, unknowns, acceptedSteps?, rejectedSteps?, minStepUsed?, maxStepUsed?, factorizations? }` |
| `performance` | `{ buildMs, solveMs, totalMs, unknowns, nonzeros, elementCount, nodeCount }` |
| `executionDurationMs`, `startedAt`, `finishedAt` | Yürütme süresi ve ISO 8601 zaman damgaları |

Düğüm kimlikleri: bildirilen ağın kimliği; ağsız (yalnızca kabloyla veya hiç bağlanmamış) bacaklar için `node:<bileşen>.<bacak>`.

Erişim yardımcıları: `getNodeVoltage`, `getPinVoltage`, `getVoltageBetween`, `getPinCurrent`, `getBranchCurrent`,
`getComponentResult`, `getWaveform`, `getDigitalTrace`, `getFrequencySignal`, `getDiagnostics(result, { code?, severity?, … })`,
`hasErrors`, `sampleWaveform(time, values, t)`.

Serileştirme: `serializeResult(result)` / `resultToJson(result)` (tipli diziler → düz dizi; sonlu olmayan sayılar → `null`),
`deserializeResult(plain)`, `collectTransferables(result)`. JSON biçimi: `contracts/simulation-result.schema.json`.

## 4. Sınırlar (`SimulationLimits`, `DEFAULT_LIMITS`)

| Sınır | Varsayılan | Aşılınca |
|---|---:|---|
| `maxComponents` | 20 000 | yükleme/derleme reddedilir (`LIMIT_EXCEEDED`) |
| `maxUnknowns` | 60 000 | analiz başlatılmaz |
| `maxTimeSteps` | 5 000 000 | `partial` + `LIMIT_EXCEEDED` |
| `maxWallTimeMs` | 600 000 | `partial` + `LIMIT_EXCEEDED` |
| `maxWaveformPoints` | 20 000 | kayıt seyreltilir (`WAVEFORM_DECIMATED`) |
| `maxWaveformBytes` | 64 MiB | nokta kapasitesi sinyal sayısına göre düşürülür |
| `maxWaveformSignals` | 256 | fazla sondalar kaydedilmez (`PROBE_LIMIT_REACHED`) |
| `maxFrequencyPoints`, `maxSweepPoints` | 100 000 | istek reddedilir |
| `maxDigitalEvents` | 5 000 000 | `DIG_EVENT_LIMIT` |
| `maxDeltaCycles` | 1 000 | `DIG_UNSTABLE_LOOP` |
| `maxMcuCycles` | 2 000 000 000 | işlemci durur, `MCU_CYCLE_LIMIT` uyarısı |
| `maxFirmwareBytes` | 256 KiB | `MCU_FIRMWARE_INVALID` |
| `maxNetlistBytes` | 2 MiB | SPICE içe aktarma reddedilir |
| `maxDiagnostics` | 500 | fazlası kırpılır |

## 5. Tanılama (`Diagnostic`)

```ts
{ id, code, severity: 'error' | 'warning' | 'info', kind: 'simulation-error' | 'electrical-warning' | 'information',
  category, message, messageKey, params, componentIds, pins, netIds, time?, hint? }
```

- `code` kararlıdır; tam liste ve Türkçe iletiler: `docs/DIAGNOSTIC_CODES.md`. Şema: `contracts/diagnostic.schema.json`.
- **Simülasyon hatası** (`error`) ile **elektriksel uyarı** (`warning`) ayrıdır: uyarıda devre çözülmüştür.
- Örnek iletiler: "Devrede toprak bağlantısı bulunamadı.", "Geçersiz bağlantı noktası", "Kısa devre algılandı", "Simülasyon
  yakınsamadı", "Bu bileşen henüz simülasyonu desteklemiyor", "Bileşenin modellenen akım sınırı aşıldı".
- Aşım uyarıları yalnızca doğrulanmış veya açıkça yapılandırılmış sınırlara göre üretilir; motor sınır uydurmaz.

## 6. İşçi istemcisi

```ts
import { SimulationWorkerClient, fromWebWorker, fromNodeWorker } from '@notreda/simulation';
const client = new SimulationWorkerClient(fromWebWorker(worker), { locale: 'tr' });
await client.ready;
```

`loadProject`, `registerDefinitions`, `validateProject`, `buildNetlist`, `ping`, `start` (→ `RemoteSimulationHandle`: `key`,
`status`, `progress`, `result`, `pause`, `resume`, `cancel`, `setComponentState`, `onProgress`), `run`, `setComponentState`,
`reset`, `dispose`, `terminate`. Hatalar `WorkerClientError` olarak gelir. Özel modeller (işlev içerdiğinden) işçiye ileti ile
gönderilemez; işçi giriş dosyasında kaydedilmelidir.

## 7. Sanal cihazlar

`measureWithMultimeter(project, config, options?)`, `captureOscilloscope(result, config)`, `captureLogicAnalyzer(result, config)`,
`createFunctionGenerator(id, settings)`, `functionGeneratorOutput(settings, t)`, `createPowerSupply(id, settings)`,
`readPowerSupply(result, id)`, `measureWaveform(time, values, from?, to?)`, `levelCrossings(...)`, `resample(...)`, `autoScale(...)`.
Ayrıntı: `INSTRUMENT_GUIDE.md`.

## 8. SPICE

`importSpiceNetlist(text, options?)` → `{ ok, project, requests, netlist, diagnostics }`; `runSpiceNetlist(text, options?)`;
`generateSpiceNetlist(compiled, options?)`; `createNgspiceBackend()` (isteğe bağlı, geliştirme). Ayrıntı: `SPICE_COMPATIBILITY.md`.

## 9. Mikrodenetleyici

`parseIntelHex(text, { flashBytes, maxTextBytes? })`, `toIntelHex(bytes)`, `assembleAvr(source)`, `Atmega328p`, `AvrBoardDevice`,
kart modelleri `arduino-uno`, `arduino-nano`. Ayrıntı: `MICROCONTROLLER_SUPPORT.md`.

## 10. Yardımcılar

- `ProjectBuilder`: `add(id, definitionId, parameters?, state?)`, `connect(netId, pins[], { name?, role? })`, `wire(from, to, id?, netId?)`,
  `ground(pins[], groundId?, netId?)`, `define(definition)`, `withSettings(settings)`, `withRevision(revision)`, `build()`.
- `sanitizeProject(snapshot, { maxComponents })`, `sanitizeDefinitions(definitions)` → doğrulanmış düz kopya (`ProjectValidationError`).
- Birimler: `parseEngineeringValue('4.7k')`, `formatEngineering(0.0047, 'A')` → `4,7 mA`, `formatPercent(0.125)` → `%12,5`.
- Model kaydı: `createDefaultRegistry()`, `builtinModels`, `builtinDefinition(model)`, `CAPABILITY_LABELS_TR`.
- Özel model yazarları için eleman sınıfları ve arayüzleri: `Resistor`, `Capacitor`, `Inductor`, `VoltageSource`, `Diode`, `Bjt`,
  `Mosfet`, `AnalogElement`, `LoadContext` …
