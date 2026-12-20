# @notreda/simulation — NOTREDA Labs elektronik devre simülasyon motoru (PC 4/5)

NOTREDA Labs masaüstü uygulamasının elektriksel hesap çekirdeği: gerçek sayısal yöntemlerle (Değiştirilmiş Düğüm Analizi,
Newton–Raphson, seyrek/yoğun LU, yamuk/geri Euler tümlevi, olay güdümlü mantık çekirdeği) çalışan, Three.js / Blender / ana
uygulamadan **bağımsız** bir TypeScript paketi. Önceden tanımlı canlandırma, sabit kodlanmış ölçüm veya uydurma sonuç içermez.

- Paket adı: `@notreda/simulation` · sürüm `0.1.0` · şema sürümü `1.0.0`
- Dil: TypeScript (strict) · derleme: Vite + npm · arayüz dili: Türkçe (varsayılan), İngilizce tanılama metinleri mevcut
- Çalışma zamanı bağımlılığı: yalnızca `avr8js` (MIT, ATmega328P çekirdeği). Yerel (native) bağımlılık yok.
- Lisans: **seçilmedi** (`"license": "UNLICENSED"`, `"private": true`) — NOTREDA Labs lisans kararı yetkiliye aittir.

## Neler var

| Alan | Durum |
|---|---|
| Elektriksel bağlantı analizi ve netlist üretimi | uygulandı, sınandı |
| MNA çözücü (yoğun + seyrek LU, pivotlama, tekillik algılama, artık denetimi) | uygulandı, sınandı |
| DC çalışma noktası, DC taraması | uygulandı, sınandı |
| AC küçük sinyal analizi (Bode, rezonans, kesim frekansı) | uygulandı, sınandı |
| Geçici durum analizi (uyarlamalı adım, olay konumlama, duraklat/sürdür/iptal) | uygulandı, sınandı |
| Doğrusal olmayan modeller (diyot, LED, zener, BJT, MOSFET, işlemsel yükselteç) | uygulandı, sınandı (basitleştirilmiş modeller) |
| Sayısal mantık (4 değerli, olay güdümlü, yayılım gecikmeli) | uygulandı, sınandı |
| Karma sinyal (analog ↔ sayısal köprüler) | uygulandı, sınandı (sınırlamalar belgeli) |
| SPICE katmanı (ayrıştırma, içe aktarma, netlist üretme, ngspice karşılaştırması) | alt küme uygulandı, sınandı |
| Mikrodenetleyici emülasyonu (Arduino Uno R3 / Nano — ATmega328P) | uygulandı, sınandı; diğer kartlar **uygulanmadı** |
| Sanal cihazlar (multimetre, osiloskop, fonksiyon üreteci, güç kaynağı, mantık analizörü) | uygulandı, sınandı |
| Tanılama (63 kararlı kod, Türkçe iletiler) | uygulandı |
| İşçi (worker) yürütmesi — tarayıcı ve Node | uygulandı, sınandı |
| Bağımsız Türkçe sınama uygulaması (React + Vite) | uygulandı, gerçek tarayıcıda sınandı |

Güncel sayılar (model sayıları, test sonuçları, ölçülen doğruluk ve başarım) üretilen raporlardadır:
`COMPLETION_REPORT.md`, `TEST_REPORT.md`, `ACCURACY_REPORT.md`, `PERFORMANCE_REPORT.md`.

## Gereksinimler

- Windows 10/11 x64 (Linux/macOS üzerinde de çalışması beklenir; **yalnızca Windows 10 üzerinde sınandı**)
- Node.js `^22.18.0` veya `>=24` (TypeScript dosyalarını doğrudan çalıştırma özelliği betikler için gereklidir; Node 24.x ile sınandı)
- Sistem düzeyinde kurulum, yerel derleyici veya ekran kartı gerekmez. Normal kullanımda internet erişimi gerekmez.

## Kurulum ve komutlar

```powershell
npm ci                 # bağımlılıkları package-lock.json'a göre kurar
npm run typecheck      # TypeScript strict denetimi
npm test               # otomatik testler (vitest) → reports/test-results.json, reports/accuracy/*.json
npm run build          # kitaplık (dist/) + sınama uygulaması (dist-preview/)
npm run smoke          # dist/ paketinin tüketici gözüyle duman testi
npm run verify         # typecheck + test + build + smoke
npm run dev            # sınama uygulaması (http://127.0.0.1:5173)
npm run examples       # 19 örnek devreyi çalıştırır → examples/circuits/*.json, examples/README.md
npm run bench          # başarım ölçümleri → PERFORMANCE_REPORT.md, reports/benchmarks.json
npm run e2e            # gerçek tarayıcı senaryoları + ekran görüntüleri (önce build:preview)
npm run reports        # ACCURACY_REPORT.md, TEST_REPORT.md, docs/DIAGNOSTIC_CODES.md
npm run catalog        # SIMULATION_MODEL_CATALOG.json, COMPONENT_COMPATIBILITY.md
npm run firmware       # özgün AVR örnek yazılımlarını derler → examples/firmware/*.hex
```

## En kısa kullanım

```ts
import { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine, getNodeVoltage } from '@notreda/simulation';

const project = new ProjectBuilder('bolucu', 'Gerilim bölücü')
  .add('V1', 'dc-voltage-source', { voltage: 10 })
  .add('R1', 'resistor', { resistance: 6800 })
  .add('R2', 'resistor', { resistance: 3300 })
  .connect('in', ['V1.pos', 'R1.a'])
  .connect('out', ['R1.b', 'R2.a'])
  .ground(['V1.neg', 'R2.b'])
  .build();

const engine = createSimulationEngine();
const loaded = engine.loadProject(project);           // doğrular; yetkili durumu DEĞİŞTİRMEZ
if (!loaded.ok) console.error(loaded.diagnostics);
const result = await engine.run({ schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } });
console.log(result.status, getNodeVoltage(result, 'out'));   // 'completed' 3.2673…
engine.dispose();
```

Arayüz iş parçacığını bloklamamak için `SimulationWorkerClient` kullanın (INTEGRATION_GUIDE.md).

## Klasör yapısı

```
src/engine            genel motor cephesi, sonuç erişimi, serileştirme
src/connectivity      elektriksel bağlantı analizi (ağlar, kablolar, iç bağlantı grupları)
src/netlist           bileşen çözümleme ve netlist (Circuit) kurulumu
src/solver            MNA matris yapısı, Newton–Raphson, sınırlama
src/math              yoğun/seyrek LU, karmaşık sayılar
src/analysis/dc|ac|transient   analizler
src/models            model kaydı, eleman denklemleri, bileşen kütüphanesi
src/digital           olay güdümlü mantık çekirdeği ve aygıtlar
src/mixed-signal      analog ↔ sayısal köprüler ve eşzamanlama
src/spice             SPICE ayrıştırıcı, içe aktarıcı, üretici, arka uç arayüzü
src/microcontrollers  ATmega328P emülasyonu (avr8js), Intel HEX, AVR çevirici
src/instruments       sanal laboratuvar cihazları
src/diagnostics       tanılama kodları ve toplayıcı
src/workers           işçi protokolü, istemci ve giriş noktaları
src/integration       proje doğrulama/arındırma, ProjectBuilder (PC 1 bağdaştırıcı katmanı)
src/shared            paylaşılan tipler (yerel varsayım), seçenekler, birimler
src/locales           Türkçe / İngilizce tanılama metinleri
src/preview           bağımsız sınama uygulaması (pakete dahil değildir)
contracts             JSON şemaları (istek, sonuç, bileşen modeli, tanılama, proje)
examples              19 örnek devre, özgün aygıt yazılımları, üretilen kayıtlar
tests                 otomatik testler
benchmarks            başarım ölçüm betiği
scripts               üretim ve doğrulama betikleri
docs                  tanılama kodları, ekran görüntüleri
reports               test, doğruluk, başarım ve tarayıcı senaryosu ham çıktıları
```

## Belgeler

| Belge | İçerik |
|---|---|
| `ARCHITECTURE.md` | Katmanlar, veri akışı, tasarım kararları |
| `SHARED_CONTRACT.md` | Paylaşılan veri sözleşmesi varsayımları ve çözülmemiş uyumluluk konuları |
| `API_REFERENCE.md` | Genel API, istek/sonuç alanları, sınırlar |
| `INTEGRATION_GUIDE.md` | PC 1 (çekirdek) ve PC 2 (3B motor) için örnek çağrılar |
| `NUMERICAL_METHODS.md` | Formülasyon, çözücüler, yakınsama, zaman tümlevi |
| `COMPONENT_COMPATIBILITY.md`, `SIMULATION_MODEL_CATALOG.json` | Model listesi, yetenek durumları, sınırlamalar |
| `SPICE_COMPATIBILITY.md` | Desteklenen / desteklenmeyen SPICE sözdizimi, güvenlik |
| `MICROCONTROLLER_SUPPORT.md` | Kartlar, çevre birimleri, aygıt yazılımı yükleme |
| `INSTRUMENT_GUIDE.md` | Sanal cihazların kullanımı ve ölçüm modelleri |
| `LICENSE_NOTICES.md` | Bağımlılık lisansları ve yükümlülükler |
| `ACCURACY_REPORT.md`, `TEST_REPORT.md`, `PERFORMANCE_REPORT.md` | Üretilen ölçüm raporları |
| `COMPLETION_REPORT.md` | Teslim raporu: uygulananlar, eksikler, bilinen sınırlamalar |
| `docs/DIAGNOSTIC_CODES.md` | Tanılama kodları ve Türkçe iletiler |
| `examples/README.md` | Örnek devreler: beklenen ve ölçülen değerler |

## Önemli uyarılar

- Simülasyon sonuçları, fiziksel bir devrenin güvenliğini **garanti etmez**. Modellerin çoğu basitleştirilmiş eğitim/davranış modelidir;
  üretici düzeyinde doğruluk iddia edilmez.
- Paylaşılan veri sözleşmesi PC 1 tarafından bağımsız geliştirildiği için buradaki tipler **yerel varsayımdır**; diğer modüllerle
  uyumluluk **doğrulanmamıştır** (SHARED_CONTRACT.md).
