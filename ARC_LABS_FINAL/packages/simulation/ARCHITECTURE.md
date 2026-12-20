# Mimari (ARCHITECTURE)

`@notreda/simulation`, NOTREDA Labs'in elektriksel hesap çekirdeğidir. Three.js, Blender ve ana uygulama arayüzünden bağımsızdır;
yalnızca düz veri (JSON uyumlu proje anlık görüntüsü) tüketir ve yapılandırılmış sonuç üretir.

## 1. Tasarım ilkeleri

1. **Yetkili durum PC 1'dedir.** Motor, proje anlık görüntüsünün arındırılmış bir KOPYASI üzerinde çalışır; kendi proje durumunu
   tutmaz, girdiyi değiştirmez. Her sonuç, girdinin içerik özetini (`snapshotId`) taşır; eskimiş sonuç güncel projeye uygulanamaz.
2. **Bağlantı yalnızca açık elektriksel meta veriden türetilir** (ağlar, kablo uçları, bileşen içi bağlantı grupları). Geometri,
   koordinat ve görsel kesişim hiçbir zaman kullanılmaz.
3. **Katmanlar ayrıdır:** devre modeli kurulumu ↔ denklem derleme ↔ sayısal çözüm ↔ bileşen davranışı ↔ sonuç işleme.
4. **Başarısızlık gizlenmez.** Yakınsamayan, tekil veya sınırı aşan hesaplar açık durum (`failed` / `partial` / `cancelled`) ve
   eyleme dönük tanılama ile döner; uydurma sonuç üretilmez.
5. **Kaynak tüketimi sınırlıdır.** Bileşen, bilinmeyen, zaman adımı, duvar saati, dalga biçimi belleği, sayısal olay ve işlemci
   çevrimi sayıları için varsayılan sınırlar vardır (`DEFAULT_LIMITS`).
6. **Yerel varsayımlar yalıtılır.** Paylaşılan sözleşme tipleri `src/shared/types.ts` içinde, dış veri doğrulaması
   `src/integration` içindedir; PC 1 sözleşmesi netleştiğinde yalnızca bu katman uyarlanır.

## 2. Katmanlar ve veri akışı

```
 PC 1 proje anlık görüntüsü (JSON)
        │
        ▼
 integration/projectValidator ── doğrulama + arındırma (düz veri kopyası, __proto__ reddi, boyut sınırı)
        │
        ▼
 netlist/resolve ─ bileşen → tanım → model (ModelRegistry) → parametreler (ParamReader) → bacak eşlemesi
        │
        ▼
 connectivity/analyzer ─ union-find ile düğümler; bağımsız devreler; toprak seçimi; yapısal tanılamalar
        │
        ▼
 netlist/builder ─ her bileşen için model.buildAnalog / buildDigital → AnalogElement listesi (Circuit)
        │                     └─ sayısal bileşen varsa mixed-signal/layer köprüleri ekler
        ▼
 solver/analogSystem ─ MatrixStructure (tutamaçlı desen) + RealLinearSystem / ComplexLinearSystem
        │                     └─ math/dense (n ≤ 40) veya math/sparse (Gilbert–Peierls LU)
        ▼
 analysis/dc | ac | transient   (digital/digitalAnalysis saf sayısal devrelerde)
        │
        ▼
 analysis/results ─ düğüm gerilimleri, bacak akımları, güç, kaynak özeti, bileşen durumu + görsel çıktılar,
        │           sınır (rating) denetimleri
        ▼
 engine/engine ─ SimulationResult (kimlik, durum, snapshotId, yakınsama, başarım, tanılamalar)
        │
        ▼
 PC 1 (sonuç deposu) → PC 2 (3B görselleştirme), sanal cihaz panelleri
```

## 3. Modüller

| Klasör | Sorumluluk | Not |
|---|---|---|
| `src/shared` | Paylaşılan tipler (yerel varsayım), sayısal seçenekler, sınırlar, birim ayrıştırma/biçimlendirme, içerik özeti | SI birimleri; Türkçe gösterim (`4,7 kΩ`) duyarlılığı etkilemez |
| `src/integration` | Dış veri doğrulama (`sanitizeProject`), `ProjectBuilder` | PC 1 bağdaştırıcı katmanı |
| `src/connectivity` | Bağlantı analizi | Ağ + kablo + iç bağlantı grupları; breadboard şeritleri bildirilen gruplardır |
| `src/netlist` | Çözümleme ve `Circuit` kurulumu | Bacak adı eşlemesi (takma adlar, `pinMap`) |
| `src/models` | Model kaydı, eleman denklemleri (`elements/`), bileşen kütüphanesi (`library/`) | Her modelin açık yetenek durumu ve sınırlama listesi vardır |
| `src/solver` | MNA yapısı, Newton–Raphson, sınırlama (pnjlim / fetlim) | Elemanlar tutamaçla doğrudan damgalar |
| `src/math` | Yoğun LU, seyrek LU (en küçük derece + eşik pivotlama + yeniden ayrıştırma), karmaşık sayılar | İki bağımsız çözücü birbirini çapraz doğrular |
| `src/analysis` | DC (çalışma noktası, tarama), AC, geçici durum; sondalar; sonuç işleme | |
| `src/digital` | Olay güdümlü çekirdek (ps zaman, delta çevrimi, eylemsiz gecikme), aygıtlar, saf sayısal analiz | Belirlenimci |
| `src/mixed-signal` | Köprü elemanları, eş-simülasyon katmanı | Zamanın sahibi analog motordur |
| `src/spice` | Ayrıştırıcı, içe aktarıcı, netlist üretici, arka uç arayüzü | Netlist yalnızca veridir; komut çalıştırılmaz |
| `src/microcontrollers` | ATmega328P sarmalayıcı (avr8js), Intel HEX, AVR çevirici, kart modelleri | Aygıt yazılımı emülatörde yürür, işletim sistemi kodu olarak asla |
| `src/instruments` | Multimetre, osiloskop, mantık analizörü, fonksiyon üreteci, güç kaynağı | Değerler motor çıktısından türetilir |
| `src/diagnostics`, `src/locales` | Kararlı kodlar, Türkçe/İngilizce metinler | `docs/DIAGNOSTIC_CODES.md` |
| `src/engine` | Genel cephe: yükleme, doğrulama, netlist özeti, analiz yaşam döngüsü, sonuç erişimi, serileştirme | |
| `src/workers` | İleti protokolü, işçi tarafı işleyici, istemci (`SimulationWorkerClient`) | Tarayıcı Web Worker + Node worker_threads |
| `src/preview` | Bağımsız sınama uygulaması | Pakete (`dist/`) dahil değildir |

## 4. Bileşen modeli arayüzü

Bir simülasyon modeli (`ComponentSimulationModel`) şunları bildirir: kimlik ve takma adlar, bacaklar, parametre şeması (birim, aralık,
varsayılan), yetenek durumu, doğruluk sınıfı, sınırlama metinleri, doğrulama kaydı (referans + test dosyaları), doğrulanmış sınır
değerleri ve gerekli çevresel girişler. Davranış üç isteğe bağlı kancayla verilir:

- `internalConnections(params, state)`: kalıcı bacak kısa devre grupları (breadboard şeridi, atlama teli, kapalı anahtar değil —
  anahtarlar dirençle modellenir).
- `buildAnalog(ctx)`: `AnalogElement` nesneleri ekler. Bir eleman `setup` (matris tutamaçları), `load` (damga), isteğe bağlı
  `loadAc`, `initTransient`, `accept` / `reject`, `nextBreakpoint`, `maxTimeStep`, `checkEvent`, `dcStateUpdate`, `probe` uygular.
- `buildDigital(ctx)`: olay güdümlü aygıtlar ekler. Aynı kod saf sayısal analizde doğrudan mantık sinyallerine, karma analizde
  köprüler üzerinden analog düğümlere bağlanır.

Yeni model eklemek: `engine.registerModel(model)` (çalışma anında) veya `src/models/library` altına ekleyip `builtinModels`
listesine katmak. Karmaşık bileşenler için sahte davranış yerine `not-implemented` kaydı (bacak adları + açıklama) kullanılır.

## 5. Analiz yaşam döngüsü ve zamanlama

- `engine.start(request)` bir `SimulationHandle` döndürür: `status`, `progress`, `result` (Promise), `pause()`, `resume()`,
  `cancel()`, `setComponentState()` (çalışırken etkileşim), `onProgress()`.
- Analizler **işbirlikçi zaman dilimleriyle** yürür (`sliceMs`, varsayılan 12 ms): her dilimden sonra olay döngüsüne dönülür;
  böylece duraklatma/iptal iletileri hemen işlenir ve işçi iş parçacığı yanıt vermeye devam eder.
- Aynı motor örneğinde yeni bir proje yüklenirse çalışan analizler `cancelled` (neden: eskimiş anlık görüntü) olarak biter.
- `engine.isResultCurrent(result)` sonucu güncel anlık görüntüyle karşılaştırır.

## 6. İşçi (worker) yürütmesi

```
arayüz iş parçacığı                         işçi iş parçacığı
SimulationWorkerClient ──(postMessage)──▶ workerHost ──▶ SimulationEngine
        ▲                                        │
        └──── progress / result (Float64Array aktarımı, kopyasız) ◀──┘
```

- Protokol sürümlüdür (`WORKER_PROTOCOL_VERSION`); iletiler düz veridir.
- Dalga biçimi dizileri `Transferable` olarak aktarılır (kopyalanmaz).
- `client.terminate()` / `dispose()` çalışan işleri iptal eder ve iş parçacığını sonlandırır; bekleyen çağrılar açık hata ile reddedilir.
- Giriş noktaları: `@notreda/simulation/worker` (tarayıcı / Electron renderer), `@notreda/simulation/worker-node` (Node / Electron main).

## 7. Güvenlik sınırları

- Proje verisi: yapı doğrulaması, düz veri kopyası, tehlikeli anahtarların reddi, derinlik/boyut sınırı.
- SPICE netlist: yalnızca veri; `.control`, kabuk yönergeleri reddedilir; `.include` yalnızca çağıranın verdiği çözücüyle.
- Aygıt yazılımı: Intel HEX sağlama toplamı, adres aralığı ve boyut denetimi; kod yalnızca emüle edilen işlemcinin belleğine yazılır.
- Motor dosya sistemi, ağ veya süreç API'si kullanmaz (betikler ve testler hariç). Telemetri yoktur.

## 8. Bilinçli olarak yapılmayanlar

- Yerel (native) veya WebAssembly çözücü: ölçülen başarım (PERFORMANCE_REPORT.md) 1000 bileşenli devrelerde yeterli olduğundan,
  yeniden üretilebilir derleme ve lisans yükü getirmemek için saf TypeScript tercih edildi. ngspice (WebAssembly) yalnızca
  geliştirme sırasında bağımsız referans olarak kullanılır.
- Çok iş parçacıklı çözüm: tek analiz tek iş parçacığında çalışır; birden çok analiz birden çok işçiyle paralelleştirilebilir.
- Gürültü, harmonik denge, kutup-sıfır, Monte Carlo ve sıcaklık taraması analizleri uygulanmadı.
