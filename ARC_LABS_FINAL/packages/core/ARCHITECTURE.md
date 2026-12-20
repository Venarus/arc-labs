# ARCHITECTURE — NOTREDA Labs çekirdek uygulaması

Sözleşme sürümü 1.0.0 · Uygulama sürümü 0.1.0 · Electron 45 · React 19 · TypeScript 7 (strict) · Vite 8

## 1. Genel bakış

```
┌──────────────────────────── Electron ana süreci (src/main) ────────────────────────────┐
│ main.ts        önyükleme, tek örnek kilidi, pencere, çökme/kapanış yönetimi             │
│ security.ts    CSP, gezinme/pencere/izin engelleri, çevrimdışı ağ koruması, IPC kimliği  │
│ protocol.ts    notreda://app/  (dosya sistemi yerine denetimli uygulama protokolü)       │
│ ipc.ts         doğrulanan, Result döndüren IPC işleyicileri                              │
│ services/      atomicFile · projectFileService · recentProjects · recoveryStore ·        │
│                settingsStore · sampleStore · logger · safePath · documentHandles         │
└──────────────▲──────────────────────────────────────────────────────────────────────────┘
               │ yalnızca tipli köprü: window.notreda (src/preload, contextBridge)
┌──────────────┴─────────────── Arayüz süreci (src/renderer, korumalı alan) ──────────────┐
│ shell/     TitleBar · Toolbar · LeftPanel · Viewport3D · PropertiesPanel · BottomPanel   │
│ dialogs/   Ayarlar, Yardım, Modül Yöneticisi, Kurtarma, hata/onay pencereleri (lazy)     │
│ app/       services (bileşim kökü) · stores · projectController · simulationController   │
│ workers/   validation.worker (şema + bütünlük doğrulaması, arayüz iş parçacığı dışında)  │
└──────────────▲───────────────────────────────▲──────────────────────────────────────────┘
               │                               │ ModuleContext / NotredaModule
┌──────────────┴──────────────┐   ┌────────────┴─────────────────────────────────────────┐
│ src/core (çerçevesiz mantık) │   │ src/integration                                      │
│ sözleşme doğrulama           │   │ moduleRegistry: kayıt, yetenek, yaşam döngüsü, yalıtım│
│ bağlantı modeli (Net/Wire)   │   │ moduleApis: PC 2–5 için beklenen arayüzler            │
│ komutlar + geri al/yinele    │   │ adapters/: derleme zamanında keşfedilen adaptörler    │
│ serileştirme + geçiş (migr.) │   └──────────────────────────────────────────────────────┘
│ içe/dışa aktarma, SI, i18n   │
└──────────────────────────────┘
        src/shared: sözleşme tipleri + JSON şemaları, IPC tipleri, ayarlar, hata kodları
```

Bağımlılık yönü tek yönlüdür: `shared ← core ← integration ← renderer`, `shared/core ← main`.
`core` ne Electron'a ne React'e ne de DOM'a bağımlıdır; bu yüzden Node ortamında birim
testleriyle sınanır ve aynı kod ana süreçte, arayüzde ve web worker içinde çalışır.

## 2. Süreçler ve güven sınırları

| Süreç | Güven düzeyi | Yetkiler |
| --- | --- | --- |
| Ana süreç | Güvenilir | Dosya sistemi, yerel pencereler, ayarlar, günlük |
| Preload | Güvenilir, çok küçük | Yalnızca `ipcRenderer.invoke/send` sarmalayıcıları |
| Arayüz (renderer) | **Güvenilmez kabul edilir** | Node.js yok; yalnızca `window.notreda` |
| Modüller (PC 2–5) | Arayüz sürecinde, yalıtılmış çağrılar | `ModuleContext` üzerinden ne verildiyse |

Arayüz dosya yolu **göndermez**. Açma/kaydetme yolları yerel pencerelerde kullanıcı tarafından
seçilir; ana süreç her dosya için opak bir tutamaç (`handle`) üretir ve arayüz sonraki
kayıtlarda yalnızca bu tutamacı verir (`documentHandles.ts`). Son projeler listesi ana
süreçte tutulur; arayüz bir yol değil, liste kimliği gönderir.

## 3. Veri modeli ve tek yetkili bağlantı modeli

- Proje belgesi (`Project`) değişmezdir (immutable). Her değişiklik bir **komut**tur
  (`src/core/project/commands.ts`); komutlar saf işlevlerdir ve yeni bir belge döndürür.
- Elektriksel bağlantı yalnızca `PinReference { componentId, pinId }` ile ifade edilir.
  Görsel koordinatlar bağlantıyı asla belirlemez.
- `Wire` iki pin arasındaki tek bir bağlantıdır (`jumper`, `contact`, `logical`).
  `Net`, bağlantı grafiğinin bağlı bileşenidir. `connectivity.ts` bu değişmezi korur:
  bağlama ağları birleştirir, bağlantı silme ağı böler, yalnız kalan pinler ağdan çıkar.
- Bileşen tanımlarındaki `internalConnections` (ör. breadboard şeritleri) ağ hesabına
  katılır; böylece aynı şeride takılan iki bacak, aralarında kablo olmadan aynı ağdadır.
- 3D editör, şematik, PCB ve simülasyon aynı `nets`/`wires` listesini okur ve yalnızca
  komut göndererek değiştirir. Ayrıntı: [SHARED_CONTRACT.md](SHARED_CONTRACT.md).

### Geri al / yinele

`ProjectSession` belge anlık görüntülerini saklar. Belgeler yapısal paylaşım kullandığı için
bir adımın maliyeti yalnızca değişen dallardır. Özellikler:

- sınırlı derinlik (ayar: 10–1000, varsayılan 200),
- `coalesceKey` ile hızlı ardışık düzenlemelerin (sürükleme) tek adıma birleşmesi,
- "kaydedilmiş belge" başvurusu sayesinde geri alarak kayıtlı duruma dönülünce
  "değişiklik yok" durumunun doğru hesaplanması,
- geçersiz komutlarda belge ve geçmişin hiç değişmemesi.

## 4. Proje dosyaları

| Konu | Uygulama |
| --- | --- |
| Biçim | `.notreda`, UTF-8 (BOM yok), JSON, sabit anahtar sırası, LF, 2 boşluk girinti |
| Sürümleme | `schemaVersion` (semver). Daha yeni sürümler reddedilir; eski sürümler `ProjectMigration` zinciriyle yükseltilir |
| Atomik kayıt | geçici dosya → `fsync` → geri okuyup SHA-256 karşılaştırma → isteğe bağlı `.bak` → `rename`. Herhangi bir adım başarısız olursa asıl dosya değişmez, geçici dosya silinir |
| Doğrulama | Yazmadan önce ve okuduktan sonra: JSON Schema + bütünlük denetimi. Geçersiz belge **asla yazılmaz** |
| Bozuk dosyalar | Ayrıştırma hatası, şema ihlali, desteklenmeyen sürüm, yinelenen kimlik → açılmaz, dosyaya dokunulmaz, Türkçe açıklama + teknik ayrıntı gösterilir |
| Onarılabilir sorunlar | Sarkan başvurular vb. → dosya açılır, sorunlar "Hatalar/Uyarılar" sekmesinde listelenir |
| Otomatik kaydetme | Yapılandırılabilir aralık (≥ 10 s). Varsayılan olarak yalnızca uygulama veri klasörüne **kurtarma kopyası** yazar; kullanıcı dosyasına dokunmaz. İsteğe bağlı olarak kayıtlı dosyayı da günceller |
| Kurtarma | Temiz olmayan kapanıştan sonra açılışta kurtarma penceresi. Kopya, başarılı kayıt veya "Sil" ile kaldırılır |
| Taşınabilirlik | Belgede mutlak yol, kullanıcı adı veya makine bilgisi yoktur; varlık yolları görelidir; kullanılan tanımların anlık görüntüsü belgeye gömülür |

## 5. Arayüz durumu

Küçük, bağımlılıksız bir gözlemlenebilir depo (`core/store/createStore.ts`) ve
`useSyncExternalStore` tabanlı `useStore(store, selector)` kancası kullanılır. Depolar konu
başına ayrılmıştır (`uiStore`, `fileStore`, `diagnosticsStore`, `settingsStore`,
`libraryStore`, `simulationStore`, `metricsStore`, `catalogStore`); bir bileşen yalnızca
seçtiği dilim değiştiğinde yeniden çizilir.

## 6. Modül entegrasyonu

`ModuleRegistry` dört modülün durumunu yönetir:
`not-registered → registered → activating → active | failed`, ayrıca `incompatible` ve
`deactivated`. Kayıt sırasında manifest biçimi, sözleşme uyumluluğu (aynı MAJOR, modülün
MINOR'ı çekirdeğinkinden büyük değil) ve yetenek sahipliği denetlenir. Etkinleştirme zaman
aşımına tabidir ve dönen API, bildirilen yeteneklerin gerektirdiği işlevleri içermelidir.

Hata yalıtımı katmanları:

1. `registry.call / callAsync`: modül koduna yapılan her çağrı `try/catch` içindedir; hata
   sayılır, günlüğe ve tanılama paneline yazılır, kabuk çalışmaya devam eder.
2. Modülün abone işlevleri (`ModuleContext.*.subscribe`) korumalı sarmalayıcıyla çağrılır.
3. Modül görünümleri React `ErrorBoundary` içinde, ana konteynerden ayrı bir DOM düğümüne
   takılır; görünüm bırakıldığında `dispose()` çağrılır.
4. Modülden gelen veri sözleşmeye karşı doğrulanır (bileşen tanımları, simülasyon sonuçları).

Çekirdek hiçbir modül paketini doğrudan içe aktarmaz. Tek sınır
`src/integration/adapters/*.adapter.ts` dosyalarıdır; `import.meta.glob` ile derleme
zamanında keşfedilir ve tembel yüklenir. Ayrıntı: [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md).

### 3D çalışma alanı sınırı

`Viewport3D` konteyneri, araç çubuklarını ve kamera denetimlerini sağlar; sahnenin kendisini
`@notreda/engine3d` çizer. Motor yokken `ReferenceGrid` gösterilir: 2D tuval üzerinde
ortografik bir teknik ızgara, eksenler, ölçek çubuğu ve bileşen **konum işaretleri**. Bu bir
3D motoru değildir (model, ışık, yerleştirme, kablolama yoktur) ve yalnızca gerektiğinde
çizer; sürekli bir çizim döngüsü yoktur.

## 7. Yerelleştirme

`src/locales/tr.ts` biçim kaynağıdır; `en.ts` aynı şekle tip düzeyinde uymak zorundadır.
Anahtarlar derleme zamanında denetlenir (`t('menu.file')`). Türkçe varsayılandır; dil
ayarlardan anında değiştirilebilir. Ana süreç yerel pencere başlıklarında aynı katalogları
kullanır. Sayı/tarih biçimleri `Intl` ile yerel ayara göre üretilir (`4,7 kΩ`).

## 8. Hata yönetimi ve günlükleme

- Süreç sınırlarını istisnalar değil `Result<T>` geçer: `{ ok: true, value } | { ok: false, error: { code, message, details } }`.
- Hata kodları (`AppErrorCode`) arayüzde Türkçe iletilere eşlenir; teknik ayrıntı açılır bölümde durur.
- Ana süreç: `uncaughtException`, `unhandledRejection`, `render-process-gone`, `child-process-gone` günlüğe yazılır.
- Arayüz: `window.onerror`, `unhandledrejection` ve bölge bazlı `ErrorBoundary` → tanılama paneli + günlük.
- Günlük: `<uygulama verisi>\logs\notreda.log`, 2 MB'ta döner, 4 eski dosya tutulur; ev dizini `~` ile maskelenir. Günlükler yalnızca yereldir.

## 9. Performans yaklaşımı

- Başlangıçta yalnızca kabuk yüklenir; pencereler (`React.lazy`) ve modüller tembel yüklenir.
- Doğrulama gibi pahalı işler web worker'da yapılır; worker 30 s boşta kalınca sonlandırılır.
- Arka plan işleri yalnızca gerektiğinde çalışır: otomatik kaydetme belge kirli değilse hiçbir şey yazmaz; ölçüm yoklaması pencere gizliyken durur.
- Donanım hızlandırma ayarlanabilir; 3D motoruna `powerPreference` ve `maxPixelRatio` iletilir.
- Durum çubuğundaki bellek/CPU değerleri işletim sisteminden ölçülür; FPS yalnızca bir modül bildirirse gösterilir.

Ölçülen değerler: [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

## 10. Derleme ve paketleme

| Hedef | Yapılandırma | Çıktı |
| --- | --- | --- |
| Arayüz | `vite.renderer.config.ts` | `dist/renderer` |
| Ana süreç | `vite.main.config.ts` (CommonJS) | `dist/main/main.cjs` |
| Preload | `vite.preload.config.ts` (CommonJS, korumalı alan uyumlu) | `dist/preload/preload.cjs` |
| Genel API | `vite.lib.config.ts` + `tsconfig.lib.json` | `dist/lib/notreda-core.js` + `.d.ts` |
| Test derlemesi | `NOTREDA_E2E=1` | `dist-e2e/` (yalnızca burada test kancası bulunur) |
| Paket | `electron-builder.yml` | `release/win-unpacked`, NSIS kurulum dosyası |

Çalışma zamanı bağımlılıklarının tümü Vite tarafından pakete derlenir; kurulum paketine
`node_modules` girmez. Paketlenen yürütülebilir dosyada Electron sigortaları (fuses)
sıkılaştırılır: `runAsNode` kapalı, `NODE_OPTIONS` ve `--inspect` devre dışı, yalnızca ASAR'dan
yükleme, ASAR bütünlük doğrulaması açık.

Paketleme, npm'in kurduğu Electron çalışma zamanını kullanır (`electronDist`); bu yüzden Electron
yeniden indirilmez. Yerel çalışma zamanı olduğu gibi kopyalandığından `scripts/after-pack.cjs`
kancası Electron'un örnek uygulamasını (`default_app.asar`) paketten çıkarır.
`scripts/check-release-unlocked.mjs`, önceki paket kullanımdayken paketlemeyi hiçbir şey silmeden
durdurur.

Uygulama verilerinin konumu `src/main/appPaths.ts` içinde tek yerde belirlenir: geliştirmede proje
klasörü, `NOTREDA_USER_DATA_DIR` verilmişse o klasör, kurulu üründe standart profil klasörü.
Standart klasör yalnızca gerçekten kullanılacaksa sorulur, çünkü Electron onu sorulduğu anda oluşturur.

## 11. Test stratejisi

| Katman | Araç | Kapsam |
| --- | --- | --- |
| Birim/bütünleşim | Vitest (Node) | Sözleşme, doğrulayıcı (Ajv ile fark testi), bağlantı modeli (rastgele işlem dizileri dahil), komutlar, geçmiş, serileştirme, geçiş, dosya servisleri, ayarlar, günlük, yol güvenliği, kayıt defteri, i18n |
| Uçtan uca | `node:test` + playwright-core, gerçek Electron | Başlangıç, Türkçe arayüz, gezinme, paneller, proje yaşam döngüsü, bozuk dosyalar, otomatik kaydetme/kurtarma (süreç öldürülerek), modül kaydı (test ikizleriyle), güvenlik, yerleşim |

Uçtan uca testler pencereyi ekran dışında ve odak almadan açar. Ayrıntı ve gerçek sonuçlar:
[TEST_REPORT.md](TEST_REPORT.md).

## 12. Önemli tasarım kararları

| Karar | Gerekçe |
| --- | --- |
| Özel JSON Schema doğrulayıcı (Ajv yalnızca testte) | Arayüzde `unsafe-eval` gerektirmez; ana süreç, arayüz ve worker'da aynı kod. Ajv ile fark testi standart uyumunu kanıtlar |
| Şemalar TypeScript sabiti, JSON dosyaları üretilir | Tek kaynak; uygulama, testler ve `contracts/` asla ayrışmaz |
| Her bağlantı bir `Wire` kaydı | Ağların bağlantı grafiğinden türetilebilmesi; silmede doğru bölünme |
| Tanım anlık görüntülerinin projeye gömülmesi | Dosya, kütüphane sürümü farklı bilgisayarda da okunur ve doğrulanır |
| `file://` yerine `notreda://` protokolü | Yol denetimi, CSP başlığı, dosya sistemi kökenine ayrıcalık verilmemesi |
| Otomatik kaydetmenin varsayılanı kurtarma kopyası | Kullanıcının dosyası yalnızca açık "Kaydet" ile değişir |
| Adaptör dosyaları | Modüller eklenirken çekirdek kodu değişmez; arayüz uyuşmazlıkları tek yerde çözülür |
| `three` sürümünün çekirdekte sabitlenmesi | Modüllerin tek bir Three.js kopyasını paylaşması (peer bağımlılık) |
