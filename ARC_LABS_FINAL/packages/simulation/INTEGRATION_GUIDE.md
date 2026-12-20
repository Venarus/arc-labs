# Entegrasyon Kılavuzu (INTEGRATION_GUIDE)

Bu belge PC 1 (`@notreda/core`, ana uygulama) ve PC 2 (`@notreda/engine3d`, Three.js) geliştiricileri içindir. Buradaki örnekler
bu depodaki testlerde çalışan çağrılardır; **diğer modüllerle birlikte denenmemiştir** (bkz. SHARED_CONTRACT.md).

## 1. Paketi bağlama

```jsonc
// PC 1 package.json (monorepo / yerel yol örneği)
{ "dependencies": { "@notreda/simulation": "file:../ARC_LABS_PC04" } }
```

```powershell
cd ARC_LABS_PC04
npm ci
npm run build:lib     # dist/ üretir (ESM + .d.ts)
```

Paket ESM'dir (`"type": "module"`). Dışa aktarımlar: `.` (motor), `./worker` (tarayıcı işçisi), `./worker-node` (Node işçisi),
`./contracts/*` (JSON şemaları). Çalışma zamanı bağımlılığı yalnızca `avr8js`'tir; tüketici tarafında paketleyici (Vite) bunu çözer.

## 2. PC 1: önerilen akış (Electron renderer, Web Worker)

```ts
import { SimulationWorkerClient, fromWebWorker, SCHEMA_VERSION } from '@notreda/simulation';
import type { Project, SimulationRequest, SimulationResult } from '@notreda/simulation';

// 1) İşçiyi oluştur (uygulama ömrü boyunca bir kez). İşçinin sahibi PC 1'dir.
const worker = new Worker(new URL('@notreda/simulation/worker', import.meta.url), { type: 'module' });
const simulation = new SimulationWorkerClient(fromWebWorker(worker), { locale: 'tr' });
await simulation.ready;

// 2) Yetkili proje durumunun ANLIK GÖRÜNTÜSÜNÜ yükle (motor kopyasını alır, durumu değiştirmez).
async function simulate(snapshot: Project, request: SimulationRequest): Promise<SimulationResult | null> {
  const loaded = await simulation.loadProject(snapshot);
  if (!loaded.ok) {
    showDiagnostics(loaded.diagnostics);            // Türkçe iletiler: diagnostic.message
    return null;
  }
  // 3) Başlat; ilerlemeyi dinle; kullanıcı durdurabilsin.
  const handle = simulation.start(request);
  const unsubscribe = handle.onProgress((p) => progressBar.set(p.fraction, p.simulationTime));
  stopButton.onclick = () => handle.cancel();
  pauseButton.onclick = () => (handle.status === 'paused' ? handle.resume() : handle.pause());

  const result = await handle.result;               // asla reddetmez: failed / cancelled / partial da sonuç nesnesidir
  unsubscribe();

  // 4) Eskimiş sonucu uygulama: proje bu arada değiştiyse sonuç atılır.
  if (result.snapshotId !== loaded.snapshotId || store.currentRevision() !== result.projectRevision) return null;
  return result;
}

// 5) Örnek istekler
const dc: SimulationRequest = { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } };
const transient: SimulationRequest = {
  schemaVersion: SCHEMA_VERSION,
  analysis: { type: 'transient', stopTime: 20e-3, maxPoints: 4000 },
  probes: [
    { kind: 'node-voltage', nodeId: 'out', id: 'vout' },
    { kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' },
  ],
  environment: { ambientTemperatureC: 25, components: { LDR1: { illuminanceLux: 300 } } },
};

// 6) Çalışan simülasyonda etkileşim (butona basma, potansiyometre çevirme)
handle.setComponentState('SW1', { pressed: true });
handle.setComponentState('RV1', { position: 0.25 });

// 7) Kapatma
await simulation.terminate();                        // çalışan işleri iptal eder, iş parçacığını sonlandırır
```

Notlar:

- Sonuçtaki dalga biçimi dizileri `Float64Array` olarak **kopyasız aktarılır**. Kalıcı saklama için `serializeResult(result)`
  (JSON; `contracts/simulation-result.schema.json`) kullanın; geri yükleme `deserializeResult`.
- Aynı işçide yeni bir proje yüklenirse çalışan analiz `cancelled` olur (`STALE_SNAPSHOT`). Birden çok devreyi aynı anda simüle
  etmek için birden çok işçi oluşturun.
- Electron ana sürecinde veya Node araçlarında: `new Worker(new URL('@notreda/simulation/worker-node', import.meta.url))` +
  `fromNodeWorker(worker)` (`node:worker_threads`).
- İşçi kullanmadan (küçük devreler, testler): `createSimulationEngine()`; analizler yine zaman dilimli yürür, ancak hesap ana iş
  parçacığındadır.
- Sürekli çalışan (etkileşimli) simülasyon: büyük `stopTime`, `storage: 'ring'`, `maxPoints` ve isteğe bağlı `realTimeFactor: 1`
  (simülasyon zamanı gerçek zamana kilitlenir); kullanıcı durdurana kadar `handle.cancel()` çağrılmaz. Bellek kullanımı sabittir.

### Proje doğrulama ve netlist görüntüleme

```ts
const validation = await simulation.validateProject(snapshot);   // çözüm yapmadan bağlantı + model denetimi
// validation.diagnostics: CONN_NO_GROUND, CONN_INVALID_PIN, CONN_FLOATING_NODE, MODEL_UNSUPPORTED …
const netlist = await simulation.buildNetlist();                  // düğümler (bacak listeleriyle) ve ilkel elemanlar
```

Her tanılama `componentIds`, `pins` ve `netIds` taşır; PC 1 bunlarla ilgili nesneleri vurgulayabilir. `messageKey` + `params`
ile kendi çeviri sistemini de kullanabilir.

### Bileşen kütüphanesi (PC 3) bağlantısı

```ts
// Tanımı simülasyon modeline bağlama (bacak adları farklıysa pinMap ile)
const definition = {
  id: 'pc3-led-5mm-red',
  name: 'LED 5 mm kırmızı',
  pins: [{ id: 'A' }, { id: 'K' }],
  simulation: { modelId: 'led', parameters: { color: 'red' }, pinMap: { anode: 'A', cathode: 'K' } },
  ratings: { maxCurrent: 0.03, source: 'bileşen kütüphanesi' },
};
await simulation.registerDefinitions([definition]);   // veya project.definitions içinde gönderin
```

Model kimlikleri, bacak adları, parametreler ve yetenek durumları: `SIMULATION_MODEL_CATALOG.json`.
Kayıtta bulunmayan tanımlar açık devre sayılır ve `MODEL_UNSUPPORTED` uyarısı üretir (`unsupportedComponentPolicy: 'error'` ile
hata yapılabilir).

## 3. PC 2: sonuçları 3B sahneye bağlama

PC 2 simülasyon paketini doğrudan çağırmaz; PC 1'in ilettiği `SimulationResult` nesnesini okur. Tüm anahtarlar kararlı bileşen ve
bacak kimlikleridir.

```ts
import { getComponentResult, getDigitalTrace, getPinVoltage, sampleWaveform } from '@notreda/simulation';
import type { SimulationResult } from '@notreda/simulation';

function applyToScene(result: SimulationResult, scene: SceneApi): void {
  for (const [componentId, component] of Object.entries(result.components)) {
    const object = scene.objectOf(componentId);                 // PC 2: bileşen kimliği → 3B nesne
    if (object === undefined) continue;
    const visual = component.visual;
    if (visual?.ledIntensity !== undefined) object.setEmissive(visual.ledIntensity);        // 0..1
    if (visual?.rgb !== undefined) object.setColor(visual.rgb.r, visual.rgb.g, visual.rgb.b);
    if (visual?.motorSpeed !== undefined) object.setAngularSpeed(visual.motorSpeed);         // rad/s, işaret = yön
    if (visual?.relayEnergized !== undefined) object.setRelay(visual.relayEnergized);
    if (visual?.switchClosed !== undefined) object.setSwitch(visual.switchClosed);
    if (visual?.segments !== undefined) object.setSegments(visual.segments);                 // { a..g, dp }: 0..1
    if (visual?.digitalLevels !== undefined) object.setPinLevels(visual.digitalLevels);      // 'L' | 'H' | 'X' | 'Z'
    object.setTooltip({
      power: component.power,                    // W
      currents: component.pinCurrents,           // A, bacaktan içeri
      voltages: component.pinVoltages,           // V, toprağa göre
    });
  }
  for (const diagnostic of result.diagnostics) {
    if (diagnostic.severity === 'info') continue;
    for (const componentId of diagnostic.componentIds) scene.objectOf(componentId)?.setWarning(diagnostic.severity, diagnostic.message);
  }
}

// Geçici durum sonucunu canlandırma: t anındaki değerler
function ledCurrentAt(result: SimulationResult, t: number): number {
  const wave = result.waveforms?.signals.find((signal) => signal.id === 'iled');
  return wave === undefined ? 0 : sampleWaveform(result.waveforms!.time, wave.values, t);
}
```

- `components[id].visual` yalnızca **son simülasyon anını** (DC'de çalışma noktasını) gösterir. Zaman içinde canlandırma için ilgili
  büyüklük sonda olarak istenmeli (`probes`) ve dalga biçiminden örneklenmelidir.
- Görsel değerlerin türetimi `COMPONENT_COMPATIBILITY.md` içindedir; basitleştirilmiş modellerden gelir ve fiziksel doğruluk
  iddiası taşımaz (ör. LED parlaklığı = akım / anma akımı).
- Elektriksel durum ile grafik gösterim ayrıdır: motor renk, ışıma eğrisi veya dönme açısı üretmez.

## 4. Sanal cihazlar

Cihaz panelleri PC 1/PC 2'ye aittir; ölçüm hesapları bu paketten gelir (`INSTRUMENT_GUIDE.md`):

```ts
import { measureWithMultimeter, captureOscilloscope } from '@notreda/simulation';
const reading = await measureWithMultimeter(snapshot, {
  mode: 'dc-voltage', positive: { componentId: 'R2', pinId: 'a' }, negative: { componentId: 'R2', pinId: 'b' },
});
display.textContent = reading.display;                 // ör. "3,267 V"
const scope = captureOscilloscope(transientResult, {
  channels: [{ signalId: 'vout' }], timePerDivision: 1e-3, trigger: { source: 'vout', level: 1, edge: 'rising' },
});
```

`measureWithMultimeter` kendi içinde bir motor çalıştırır; büyük devrelerde bir işçi içinde çağrılması önerilir.

## 5. Entegrasyon gereksinimleri ve açık konular

1. PC 1 proje belgesi → bu modülün `Project` biçimi: alan adları farklıysa `src/integration` altına bir dönüştürücü eklenmelidir
   (SHARED_CONTRACT.md §6).
2. PC 3 bileşen tanımları `simulation.modelId` (ve gerekirse `pinMap`) vermelidir; aksi halde tanım kimliği model kaydında aranır.
3. Sınır (rating) uyarıları için tanımlar doğrulanmış `ratings` değerlerini taşımalıdır.
4. Sensör bileşenleri için çevresel girişler (`environment`) kullanıcı arayüzünden gelmelidir; motor değer uydurmaz
   (`ENV_INPUT_MISSING`).
5. Arduino aygıt yazılımı: derlenmiş Intel HEX metni bileşen parametresi (`firmware`) olarak verilir; derleme araç zinciri bu
   modülün parçası değildir (MICROCONTROLLER_SUPPORT.md).
6. Electron paketlemesinde işçi dosyasının (`dist/workers/simulation.worker.js`) uygulama paketine dahil edildiği doğrulanmalıdır.

## Entegrasyon notları (NOTREDA Labs 0.9.0, paket sürümü 0.1.1)

Modül artık gerçek uygulamada kullanılıyor (`apps/desktop/src/adapters/simulation.adapter.ts`,
`apps/desktop/src/integration/simulation/`). Entegrasyon sırasında ortaya çıkan iki nokta:

1. **Sürekli (canlı) çalışmada sınırlar.** Varsayılan `limits` değerleri toplu analizler içindir:
   `maxTimeSteps` (5 000 000) uzun bir `stopTime` ile başlangıç denetiminde aşılır;
   `maxDigitalEvents` (5 000 000) bir mikrodenetleyici kartının 20 µs’lik eşzamanlama
   uyandırmalarıyla yaklaşık 100 s devre zamanında, `maxMcuCycles` (2·10⁹) 16 MHz’te 125 s’de dolar.
   Canlı çalıştıran konak bu üç sınırı ve `maxWallTimeMs` değerini isteğin `limits` alanında
   yükseltmelidir. Uygulama bunu `circuitTranslator.ts` içinde yapar; canlı pencere 1 saatlik
   devre zamanıdır (`LIVE_RUN_SECONDS`): motor en küçük adımı ve olay arama toleransını
   `stopTime` değerinden türettiği için pencere bilinçli olarak kısa tutulmuştur.
2. **Gerçek zaman eşlemesi düzeltildi (0.1.1).** `realTimeFactor` ile çalışan bir simülasyon,
   her 12 ms’lik dilimde hesabı duvar saatinin dilim sonundaki karşılığında durdurur. Önceki
   sürümde dilim sonuna kadar hesap sürdüğü ve bekleme en çok 50 ms olduğu için hızlı çözülen
   devreler gerçek zamanın birkaç katı hızla ilerliyordu (ölçülen: doğrusal bölücü 3,6 kat).
   Sınama: `tests/engine/api.test.ts` — “kaba adımlı uzun (canlı) çalışmada da simülasyon zamanı
   duvar saatini izler”.

Canlı çalışmada kartın `syncInterval` parametresi konak tarafından zaman adımına eşitlenebilir
(uygulama: 20 µs – 1 ms arasında); çıkış kenarlarının zamanı bundan etkilenmez, yalnızca
girişlerin örneklenme gecikmesi değişir.
