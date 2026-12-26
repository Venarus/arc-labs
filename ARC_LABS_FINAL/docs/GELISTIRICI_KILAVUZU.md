# Arc Labs — Geliştirici Kılavuzu

Bütünleşik çalışma alanının (`ARC_LABS_FINAL`) nasıl derlendiğini, sınandığını,
paketlendiğini ve nasıl genişletileceğini anlatır. Mimari: [ARCHITECTURE.md](../ARCHITECTURE.md);
veri sözleşmesi: [SHARED_CONTRACT.md](../SHARED_CONTRACT.md); entegrasyonda yapılanlar:
[INTEGRATION_REPORT.md](../INTEGRATION_REPORT.md).

## 1. Gereksinimler ve ilk kurulum

- Windows 10/11 x64 (0.10.0’a kadar ve 0.12.0 çalışması Windows 11 üzerinde, 0.11.x çalışması Windows 10 22H2 üzerinde yapılmıştır).
- Node.js ≥ 22.18 (24.16 ile denenmiştir), npm ≥ 10.
- Blender, Python ya da başka bir araç **gerekmez**: bileşen modelleri ve devre kütüphanesi depoda hazır gelir.
  (Yalnızca yeni bir genişleme paketi içe aktarılırken Python, bir modelin hareketli parçası ayrılırken Blender kullanılır; §6.)

```powershell
npm ci            # tek kilit dosyası; bütün çalışma alanları tek node_modules ağacını paylaşır
npm run build     # paketler -> destek matrisi -> örnek programlar -> varlıklar -> uygulama
npm start         # derlenmiş uygulamayı başlatır
```

`npm run dev` geliştirme kipidir (arayüz değişiklikleri anında yansır; ana süreç değişince
yeniden başlar). Çift tıklanabilir kısayollar: `scripts\baslat.cmd`, `scripts\gelistirme.cmd`,
`scripts\dogrula.cmd`.

## 2. Çalışma alanı

npm workspaces; paket kimlikleri korunmuştur.

| Yol | Paket | Kaynak | İçerik |
| --- | --- | --- | --- |
| `packages/shared` | `@notreda/shared` 1.0.0 | PC 1 | Veri sözleşmesi: TypeScript tipleri, JSON şemaları, `SCHEMA_VERSION` |
| `packages/core` | `@notreda/core` 0.2.1 | PC 1 | Proje durumu, komutlar ve geri alma, bağlantı modeli, doğrulama, kayıt biçimi, modül kaydı, Türkçe/İngilizce metinler |
| `packages/engine3d` | `@notreda/engine3d` 0.4.0 | PC 2 | Three.js motoru: sahne, kamera, yerleştirme, breadboard, kablolar; çekirdek köprüsü (`src/integration/core`) |
| `packages/components` | `@notreda/components` 1.2.0 | PC 3 | Çekirdek kütüphane (103 bileşen): GLB, küçük resim, metadata; modüller arası bağlama tablosu (`src/bindings`). Genişleme paketleri (`expansions/`, 1.690 bileşen) ve içe aktarma betiği (`scripts/import_expansion.py`) |
| `packages/simulation` | `@notreda/simulation` 0.1.1 | PC 4 | Devre çözücü, modeller, AVR emülasyonu, ölçü aletleri, SPICE alt kümesi, iş parçacığı istemcisi |
| `packages/pcb-schematic` | `@notreda/pcb-schematic` 0.3.0 | PC 5 | Şematik ve PCB düzenleyicileri, ERC/DRC, yönlendirici, 3D kart, üretim dışa aktarımı |
| `apps/desktop` | `@notreda/desktop` 0.15.0 | PC 1 kabuğu + entegrasyon | Electron uygulaması: ana süreç, önyükleme, arayüz kabuğu, adaptörler, entegrasyon katmanı |

Diğer klasörler:

| Yol | İçerik |
| --- | --- |
| `assets/` | Çalışma zamanı varlıkları (`models`, `thumbnails`, `metadata`, `symbols`, `footprints`, `breadboards`, `catalog`, `firmware`, `expansions`). **Üretilir:** `npm run assets:sync` paketlerden toplar, `npm run expansions` genişleme paketlerinin tanımlarını yazar; elle düzenlenmez |
| `examples/` | Altı örnek proje, `index.json`, `sketches/` (örneklerin Arduino programları), `previews/` (karşılama ekranındaki resimler), `firmware/` (14 örnek AVR programı: kaynak, HEX, dizin) |
| `education/` | Devre Kütüphanesi: `src/catalog` (konu başına bir dosya, devre tarifleri), `src/builder` (tariften proje kurar), `src/check` (el hesabıyla karşılaştırır), `src/generate.ts` (`npm run circuits`), `src/survey.ts` (çalışma alanları taraması), `library/` (üretilmiş 226 devre: `index.json`, `definitions.json`, `projects/`), `README.md`, `SOURCES.md` |
| `tests/` | Modüller arası testler: `unit`, `integration`, `accuracy`, `e2e`; ortak yardımcılar `support` |
| `benchmarks/results/` | Uygulama ölçümlerinin çıktısı; `baseline/` önceki sürümün aynı bilgisayardaki ölçümleri (`baseline.json` nasıl alındığını yazar) |
| `scripts/` | Derleme, test, ölçüm, paketleme ve rapor betikleri |
| `docs/` | Kılavuzlar ve ekran görüntüleri (`docs/screenshots`: uçtan uca testlerin aldığı görüntüler) |
| `release/` | Paketleme çıktıları (üretilir) |

Bağımlılık yönü tek yönlüdür: `shared` ← `core` ← modül paketleri ← `apps/desktop`. Modül paketleri
birbirini içe aktarmaz; aralarındaki her şey uygulamanın entegrasyon katmanından geçer.

## 3. Uygulamanın yapısı (`apps/desktop/src`)

| Klasör | İçerik |
| --- | --- |
| `main/` | Electron ana süreci: pencere, güvenlik (sandbox, CSP, protokol), doğrulanmış IPC, dosya işlemleri (atomik kayıt, yedek, kurtarma), ayarlar, günlük |
| `preload/` | `contextBridge` ile sunulan dar API |
| `renderer/app/` | Uygulama durumu ve denetleyiciler: proje, simülasyon, servisler, depolar |
| `renderer/shell/` | Kabuk: başlık çubuğu ve menüler, araç çubuğu, sol/sağ/alt paneller, 3D görünüm kabı, karşılama ekranı, kütüphanedeki 3D önizleme (`ModelPreview.tsx`) |
| `renderer/dialogs/` | Ayarlar, yardım, modül yöneticisi, hakkında |
| `renderer/tools/` | Araçlar düğmesinin arkasındaki her şey: liste `registry.tsx`, kartlar alt klasörlerde (bkz. “Araç eklemek”) |
| `web/` | Tarayıcı sürümünün köprüsü: aynı arayüz, Electron’un yerini tarayıcının dosya ve depolama işlevleri alır |
| `adapters/` | Modül başına bir dosya (`*.adapter.ts`): **tek kayıt sınırı** |
| `integration/` | Modüller arası çeviri katmanı (aşağıda) |
| `styles/` | Tasarım belirteçleri ve kabuk stilleri |

### Adaptörler

Bir adaptör varsayılan dışa aktarım olarak bir `NotredaModule` verir: `manifest` (kimlik, sürüm,
sözleşme sürümü, yetenekler) ve `activate(context)` (modülün uygulamaya sunduğu API’yi döndürür).
Adaptörler derleme sırasında keşfedilir ve ayrı betikler olarak tembel yüklenir; başarısız ya da
uyumsuz bir modül yalıtılır ve uygulamanın geri kalanı çalışmaya devam eder
(`packages/core/src/integration/moduleRegistry.ts`).

| Adaptör | Sunduğu | Entegrasyon katmanı |
| --- | --- | --- |
| `components.adapter.ts` | Katalog, tanımlar (sözleşme biçiminde), varlık URL’leri | `integration/components` (dönüştürme, yetenek göstergeleri) |
| `engine3d.adapter.ts` | 3D görünüm: `createViewport`, yerleştirme, sürükle-bırak, simülasyon sonucunun gösterimi | Motorun kendi çekirdek köprüsü (`@notreda/engine3d/core`) |
| `simulation.adapter.ts` | `start(request, observer)`, çalışma tezgâhı, SPICE dışa aktarma biçimi | `integration/simulation` |
| `pcb-schematic.adapter.ts` | Şematik, PCB ve 3D PCB yüzeyleri, kural denetimi, üretim dışa aktarma biçimleri | `integration/eda` |

### `integration/simulation`

| Dosya | Görev |
| --- | --- |
| `circuitTranslator.ts` | Sözleşmedeki devre → motorun projesi ve isteği: pin eşlemesi, parametreler, breadboard’ın iletken olarak çözülmesi, sanal kaynaklar, sondalar; çalıştırılamayan istek için gerekçe notları (`isBlocked`) |
| `runPlan.ts` | Kabuğun isteği + projedeki simülasyon ayarları → çalıştırma planı; canlı kipte değer güncellemeleri; lojik analizör izleri |
| `resultTranslator.ts` | Motorun sonucu → sözleşmedeki `SimulationResult`; tanılama iletilerinin proje adlarıyla yazılması |
| `service.ts` | İş parçacığı istemcisi, çalıştırma yaşam döngüsü (başlat, duraklat, durdur, canlı yeniden başlatma), sonucun devre imzasıyla eşlenmesi, multimetre |
| `settings.ts`, `signature.ts`, `transforms.ts` | Projede saklanan ayarlar (`extensions['@notreda/simulation']`), devre imzaları, değer dönüşümleri |
| `spiceExport.ts` | Devrenin SPICE3 netlist olarak yazılması (motorun üreteciyle); ilk kullanımda yüklenir |
| `workbench/` | Simülasyon çalışma alanının arayüzü: `Workbench.tsx` (çalıştırma çubuğu, sekmeler), `code.tsx` + `CodeEditor.tsx` (Kod sekmesi), `controls.tsx` (kontrol kartları), `screens.tsx` (Ekranlar), sonuçlar, grafik, ölçü aletleri. Metinler `strings.ts` |
| `workbench/starter.ts`, `circuitSketch.ts` | “Devreme göre kod oluştur”: kurallar (saf, sınanabilir) ve devreden karta bağlı parçaların okunması |
| `workbench/sketches.ts` | Kod sekmesindeki örnek programlar; bacaklar kartın profilinden seçilir |
| `visuals.ts`, `screens/` | Çalışan devrede görünen her şey: `pictures.ts` (ne gösteriliyor), `painter.ts` (panel çizimi), `face.ts` (3D modeldeki yüz), `Screens.tsx` (tezgâhın köşesindeki küçük ekranlar) |
| `programmable.ts` | Programlanabilen parçalar (kart, bellek) ve model kaydı |

### `integration/eda`

| Dosya | Görev |
| --- | --- |
| `library.ts` | Kütüphane tanımlarının düzenleyicilere kaydı: semboller (bağlı ya da üretilen blok), ayak izleri, değer yazımı |
| `projection.ts` | Çekirdek projesi → düzenleyicilerin projesi (izdüşüm; kimlikler aynı kalır) |
| `commands.ts` | Düzenleyicide yapılan düzenleme → çekirdek komutları; fiziksel bağlantının şemadan silinmesinin reddi |
| `reconcile.ts` | 3D’de değişen devrenin çizime yansıtılması (eklenen/çıkan sembol ve hatlar) |
| `unresolved.ts` | Şemada olup tezgâhta kurulmamış bağlantılar ve yerleştirilmeyi bekleyen bileşenler |
| `modelPlacement.ts` | 3D PCB’de kütüphane modelinin ayak izine hizalanması |
| `service.ts`, `surface.tsx` | Düzenleyici örneğinin yaşam döngüsü ve çalışma alanı yüzeyleri (shadow DOM) |

**Temel kural:** devrenin tek sahibi çekirdektir (`packages/core`). Her düzenleyici çekirdeğin
belgesinden okur ve değişikliğini doğrulanmış bir komutla (`session.dispatch`) yazar; elektriksel
bağlantı hiçbir yerde koordinatlardan çıkarılmaz. Modüle özgü veri `extensions` alanında taşınır.

## 4. Komutlar

| Komut | İşlev |
| --- | --- |
| `npm run build` | `build:packages` → `matrix` → `expansions` → `firmware` → `assets:sync` → `build:app` |
| `npm run build:packages` | Paketleri bağımlılık sırasıyla derler (`scripts/build-packages.mjs`) |
| `npm run matrix` | `COMPONENT_SUPPORT_MATRIX.json` (bağlama tablosu, genişleme paketlerinin bağlamaları ve modül kütüphanelerinden üretilir; 1.793 satır) |
| `npm run expansions` | Genişleme paketlerinin tanımlarını sözleşme biçimine çevirip doğrular ve `assets/expansions` altına yazar (`scripts/build-expansions.mjs`); `expansions:check` yalnızca denetler |
| `npm run firmware` | Örnek AVR programlarını (`examples/firmware`) üretir; `firmware:check` yalnızca denetler |
| `npm run circuits` | Devre kütüphanesini tariflerden kurar: her devre uygulamanın kendi koduyla (çekirdek komutları, çevirici, motor) kurulur, simüle edilir ve el hesabıyla karşılaştırılır; biri tolerans dışındaysa kütüphane yazılmaz (≈ 40 s). Ardından `npm run assets:sync` (ya da `npm run build`). `circuits:check` depodaki kütüphanenin yeniden üretilenle bayt bayt aynı olduğunu denetler; `pack` ve `dist` bunu çalıştırır |
| `npm run assets:sync` | Paketlerdeki varlıkları `assets/` altına toplar; `assets:check` farkı bildirir |
| `npm run typecheck` | Bütün çalışma alanları + `tests/` |
| `npm run test` | Paket testleri + modüller arası testler |
| `npm run build:web` | Tarayıcı sürümü → `apps/desktop/dist-web` (GitHub Pages bunu yayımlar) |
| `npm run verify:kicad` | Örnek devreleri KiCad projesi olarak yazar ve kurulu KiCad’in kendi aracıyla denetler |
| `npm run test:e2e` | Uçtan uca testler (uygulamayı üç kez derler: ürün, test ve tarayıcı derlemesi) |
| `npm run verify` | `build` + `typecheck` + `test` + `test:e2e` |
| `npm run test:collect` | Birim/entegrasyon sonuçlarını `tests/results/unit-integration-summary.json` dosyasına toplar |
| `npm run bench` | Uygulama ölçümleri → `benchmarks/results/app-benchmarks.json` (≈ 6 dk; bölümler ayrı da çalıştırılabilir: `node scripts/run-benchmarks.mjs startup`; `startup`, `library`, `workspaces`, `circuits`, `scenes`, `simulation`). Ölçü aleti ekranları: `node scripts/bench-instruments.mjs` |
| `npm run licenses` | `LICENSE_NOTICES.md` ve pakete giren `THIRD_PARTY_NOTICES.txt` |
| `npm run pack` / `npm run dist` | `release/win-unpacked` / kurulum programı + taşınabilir arşiv |
| `npm run verify:package`, `verify:release` | Paketlenmiş uygulamayı ve dağıtım dosyalarını doğrular |
| `npm run reports` | `TEST_REPORT.md`, `ACCURACY_REPORT.md`, `PERFORMANCE_REPORT.md` (ölçüm ve test çıktılarından) |

Tek bir paketle çalışmak: `npm run test -w @notreda/simulation`, `npm run typecheck -w @notreda/desktop`.

## 5. Testler

| Katman | Yer | Araç | Ne sınar |
| --- | --- | --- | --- |
| Paket testleri | `packages/*/tests`, `apps/desktop/tests` | vitest | Her modülün kendi testleri, entegrasyon çalışma alanında aynen çalışır |
| Modüller arası | `tests/unit`, `tests/integration`, `tests/accuracy` | vitest (`tests/vitest.config.ts`) | Gerçek kütüphane + çekirdek komutları + uygulamanın çeviri katmanı + gerçek motorlar. Sahte nesne yoktur |
| Uçtan uca | `tests/e2e/product`, `tests/e2e/shell` | `node:test` + Playwright (Electron) | Çalışan uygulama: gerçek fare ve klavye, gerçek dosyalar |

```powershell
npx vitest run --config tests/vitest.config.ts tests/integration/sweep-requests.test.ts   # tek dosya
node scripts/run-e2e.mjs product/07            # yolu bu metni içeren uçtan uca dosyalar
node scripts/run-e2e.mjs --no-build shell      # var olan derlemelerle
```

**Yardımcılar (`tests/support`).** `library.ts` kütüphaneyi uygulamanın gördüğü biçimde yükler
(`loadLibrary()` çekirdek kütüphane, `loadFullLibrary()` genişleme paketleriyle birlikte).
`lab.ts` bir “tezgâh” sunar: `Lab.create()` (`{ expansions: true }` ile bütün kütüphane), `add()`, `wire()`, `plug()` çekirdek komutlarıyla
devre kurar; `simulate(lab, analysis)` devreyi çevirici → motor → sonuç çevirici yolundan
geçirir ve sonucu sözleşme şemasına karşı doğrular. `eda.ts` şematik/PCB düzenleyicisini
uygulamanın kendi servisiyle açar. `circuitSurvey.ts` bir kütüphane devresini uygulamanın
yükleyicisiyle açıp şemasını, kartını, yönlendirmesini ve kural denetimini yoklar (`drawing.ts`
çizim denetimleri); `family-runner.ts` ve `family-circuits/` genişleme paketinin her parçasını
ailesinin referans devresinde çözer. `analytic.ts` motordan bağımsız beklenen değerleri hesaplar
(Shockley çözümü, RC eğrisi). `record.ts` doğruluk karşılaştırmalarını
`tests/accuracy/results/*.json` dosyalarına yazar; `ACCURACY_REPORT.md` bunlardan üretilir.

**Uçtan uca testler.** `tests/e2e/harness.mjs` uygulamayı boş bir kullanıcı profiliyle, ekran
dışında ve odak almayan bir pencerede başlatır (çalışan bilgisayarı rahatsız etmez; ekran ölçeği
1’e sabitlenir). Test derlemesi (`apps/desktop/dist-e2e`) ürün koduyla aynıdır ve yalnızca okuma
amaçlı kancalar ekler: `window.__NOTREDA_TEST_HOOK__` (proje ve depolar),
`__NOTREDA_ENGINE_PROBE__` (3D’de pinlerin ekran konumu), `__NOTREDA_EDA_PROBE__` (şema/kart).
Testler bunları fareyi nişanlamak ve sonucu karşılaştırmak için kullanır; işlemleri arayüzden
yapar. `tests/e2e/product/05` ürün derlemesinde bu kancaların **bulunmadığını** doğrular.
`harness.screenshot()` görüntüleri `docs/screenshots` altına yazar: belgelerdeki görüntüler
böyle üretilir.

Yeni bir özellik eklerken: önce `tests/integration` altında gerçek modüllerle bir test, arayüzü
varsa `tests/e2e/product` altında bir adım; `FEATURE_SUPPORT_MATRIX.md` içindeki durumu ancak
test geçtikten sonra ✅ yapın.

## 6. Bileşen eklemek ve bağlamak

Kütüphanenin tek kaynağı `packages/components`’tir.

1. **Varlıklar.** Bileşenin GLB modeli, küçük resmi ve metadata dosyası PC 3’ün üretim hattıyla
   (`packages/components` içindeki Blender betikleri; ayrıntı o paketin belgelerinde) üretilir ve
   paketin katalog doğrulamasından geçer (`npm run test -w @notreda/components`).
2. **Bağlama.** `packages/components/src/bindings/componentBindings.ts` içine bir giriş eklenir.
   Bileşenin pin kimlikleri bütün uygulamanın yetkili pin kimlikleridir; diğer modüllerin adları
   bu tablodan eşlenir:

   ```ts
   'resistor-axial': {
     role: 'part',                         // 'prototyping': breadboard, kablo (şemaya ve karta girmez)
     simulation: {
       kind: 'model',                      // ya da 'connectivity' (yalnızca iletken); alan yoksa: model yok
       modelId: 'resistor',                // @notreda/simulation model kaydındaki kimlik
       pinMap: { a: '1', b: '2' },         // model pini -> kütüphane pini
       parameters: { resistance: 'resistance' },
     },
     schematic: { symbolId: 'resistor', pinMap: { '1': '1', '2': '2' } },
     pcb: { footprintId: 'r_axial_p10.16', match: 'exact' },   // 'compatible': farkı belirtilerek
   },
   ```

   Bir modül için girişi olmayan bileşen o modülde desteklenmez ve uygulama bunu söyler
   (kütüphanedeki göstergeler, simülasyon tanılaması, karta aktarımda karar isteği).
3. **Doğrulama.** `tests/integration/simulation-bindings.test.ts` ve `eda-library.test.ts` her
   girişi modellerin, sembollerin ve ayak izlerinin gerçek kayıtlarına karşı denetler: var
   olmayan model, eşlenmemiş pin ya da pedi olmayan pin testi düşürür.
4. **Yeniden üretim.** `npm run build` destek matrisini ve `assets/` klasörünü günceller;
   yetenek göstergeleri matristen üretilir.

Şematikte yazılan “değer” (`integration/eda/library.ts`, `VALUE_PARAMETERS`) kategoriye göre
seçilir: direnç, kapasite, endüktans, termistör/LDR anma direnci, pil ve kaynak gerilimi; diğer
parçalar parça numarasını gösterir.

### Genişleme paketi eklemek

Çok sayıda bileşen tek tek bağlama tablosuna yazılmaz; bir **genişleme paketi** olarak içe
aktarılır. Kütüphanedeki 1.690 bileşenlik paket böyle eklenmiştir. Kurallar, paketin yapısı ve
sayıları: `packages/components/EXPANSION_PACKAGES.md`.

```powershell
# 1. İçe aktarma (Python 3.9+; Pillow varsa görüntüler küçültülür). Kaynak paket yalnızca okunur.
python packages\components\scripts\import_expansion.py --package <paket klasörü ya da .zip>
#    -> packages/components/expansions/<ad>/  (catalog.json, metadata/, models/, thumbnails/,
#       bindings.json, footprints.json, PACKAGE.json)
# 2. Derleme: destek matrisi, tanımların sözleşme biçimi (assets/expansions), varlıklar, uygulama
npm run build
# 3. Denetim
npm run test             # tests/integration/expansion-*.test.ts paketin her bileşenini sınar
npm run expansions:check # assets/expansions güncel mi
```

- **Kimlikler** bütün paketlerde tektir; çakışan kimlik derlemeyi durdurur.
- **Bağlama** paketin `bindings.json` dosyasındadır ve `numbering: 'part'` kullanır: sembol pinleri
  ve ayak izi pedleri parçanın kendi pin numaralarını taşır (`integration/eda/library.ts`). Bağlı
  sembolü olmayan parça, pin listesinden üretilen blok sembolle çizilir.
- **Lehim desenleri.** Yerleşik bir ayak izine uymayan kılıf için desen modelden üretilir ve
  `footprints.json` içinde `verification.status = "unverified"` ile gelir. Uygulama deseni, onu
  kullanan parça projeye girdiğinde düzenleyiciye kaydeder (`EdaLibrary.register(def, 'used')`).
- **Doğrulama işaretleri** içe aktarmada yükseltilmez: kaynak paket teknik veriyi “inceleme
  bekliyor” diye işaretliyorsa uygulama parçayı öyle gösterir (`capabilities.ts`,
  `pinDataUnverified`).
- **Simülasyon: aile modelleri.** Paket simülasyon modeli getirmez; bağlama, paket okunurken
  parçanın ailesinden türetilir (`packages/components/src/expansions/families.ts`). Bir **kural**
  parçayı grubundan ve bacak adlarından tanır, motorun bir modelini, bacak eşlemesini ve değerleri
  döndürür. Türetilen her bağlama kütüphane kurulurken modelin kendisiyle denetlenir (her bacak,
  her parametre, her değerin aralığı); yanlış kural `FamilyRuleError` ile derlemeyi durdurur. Kuralın
  tanımadığı parça **modelsiz kalır** — tele ya da açık devreye çevrilmez. Yeni bir aile eklerken:
  kuralı yazın, ailenin referans devresini `tests/support/family-circuits/` altına ekleyin
  (`expansion-simulation.test.ts` her bağlı ailenin bir devresi olmasını zorunlu tutar), ardından
  `npm run build` ve `npm run test`.
- **Paket verisi düzeltmeleri** (`expansions/corrections.ts`) paketin dosyalarını değiştirmeden,
  okunurken uygulanır ve derleme çıktısında listelenir (bugün: eleman uçlarını “iç bağlantı” diye
  bildiren dört parça).
- **3D’de kullanılan parçalar.** Paket modelleri tek parçadır. Bir potansiyometrenin mili ya da bir
  anahtarın kolu, Blender 5.3 ile kendi düğümüne ayrılır
  (`blender/scripts/split_expansion_controls.py`: parça başına hangi yüzlerin ayrılacağı ve dönme
  noktası tarif edilir) ve sonuç `scripts/apply_expansion_controls.py` ile teslim edilen modelle
  üçgen üçgen karşılaştırılarak pakete konur (`--check` depodaki durumu denetler). Ayrıntı:
  `EXPANSION_PACKAGES.md`, “Operable parts”.
- **Işık.** LED ailesindeki bir parçanın modelinde tek bir `led_*` malzemesi varsa o malzeme ışık
  veren malzeme olarak bildirilir (`lightEmitters`); motor onu simülasyonun parlaklığıyla ışıtır.
- **Beklentiler.** `tests/integration/expansion-*.test.ts` ve `tests/e2e/product/06`, `13` içindeki
  sayılar (1.793 tanım, 1.678 parça, 389 desen, 767 breadboard parçası…) kurulu paket içindir;
  paket değişince ya da yenisi eklenince bu beklentiler bilinçli olarak güncellenir.
- **Yükleme.** Çekirdek kütüphane modüllerle birlikte, genişleme paketleri arka planda yüklenir
  (`adapters/components.adapter.ts`, `integration/components/expansions.ts`). Kütüphane 1.793
  bileşenle ölçülmüştür (`PERFORMANCE_REPORT.md` §2, §3a, §5); on binlerce bileşenle ölçülmemiştir.

### Simülasyon modeli eklemek

Modeller `packages/simulation/src/models/library/` altındadır; dosya adı konuyu söyler (`busSensors.ts`, `converters.ts`,
`memories.ts` …). Yonga düzeyindeki parçalar `chip({ … })` ile yazılır. En kısa tam örnekler: `busSensors.ts` içinde
`lm75a` ve `bh1750` (I²C algılayıcı), `portExpanders.ts` içinde `pcf8574`.

| Alan | Anlamı |
| --- | --- |
| `id`, `aliases`, `tr`, `en`, `category` | Kimlik ve adlar |
| `pins` | `'vcc=vdd\|vin:p gnd:g scl:c sda:c addr:i-'`: ad, takma adlar ve tür (besleme, toprak, açık kolektör, giriş; `+` / `-` boşken çekilen yön) |
| `supply` | En düşük gerilim, anma gerilimi, çektiği akım |
| `environment`, `params` | Ortam girdileri (`temperatureC`, `illuminanceLux`, `distanceM`) ve değiştirilebilen değerler |
| `program(io)` | Davranış: `io.number(ad)`, `io.high(bacak)`, `io.timePs`; veri yolları `digital/protocols/` altındaki hazır işlevlerle (`serveI2c`, `serveOneWire` …) |
| `limits`, `check`, `tests` | Modelin sınırları (kullanıcıya gösterilir), neyin sınandığı, test dosyası |

Sonra: `models/index.ts` içindeki listeye ekleyin, `packages/simulation/tests` altına **veri sayfasındaki sayıyla** karşılaştıran bir
test yazın, `npm run build` ile kataloğu yenileyin. Ekranı olan bir model `visual()` içinde `{ screen: … }` döndürür
(`library/screens.ts`; örnek: `graphicDisplays.ts`); uygulama onu kendiliğinden üç yerde gösterir.

### Genişleme parçasını bir modele bağlamak

Paketteki tek tek parçalar `packages/components/src/expansions/devices/` tablolarındadır (bir satır = bir parça ya da parça
ailesi):

```ts
{ match: /^lm75a$/, family: 'temperature-sensor', model: 'lm75a', inputs: { temperature: 25 } },
```

`match` parçanın kimliğinin son bölümüne bakar; bacaklar adlarından eşlenir, tutmayan ad için `pins: { model: 'paketteki ad' }`
yazılır. `inputs` Kontroller sekmesindeki kart olur (`inputs.ts` adını, birimini ve aralığını verir). Ekranı 3D modelde ışıyacak
parçanın yüzü `faces.ts` içindedir. Yanlış bacak ya da değer `npm run build` sırasında hata verir.

### Kart ya da mikrodenetleyici eklemek

`packages/simulation/src/sketch/profiles.ts` içine bir profil ekleyin: bacak numaraları ve adları, analog / PWM / kesme
yetenekleri, I²C, SPI, seri port bacakları, LED, işlemci hızı. Kod sekmesi, örnekler, tamamlama, bacak listesi ve “Devreme göre kod
oluştur” profilden beslenir; arayüzde değişiklik gerekmez. `sketch-examples.test.ts` ve `starter-sketch.test.ts` yeni kartı
kendiliğinden sınar.

### Arduino kitaplığı eklemek

`packages/simulation/src/sketch/libraries/` altında bir `SketchLibrary` yazın ve `index.ts` listesine ekleyin. `source` Arduino
C++’tır ve kartın üzerinde çalışacakmış gibi yazılır; I²C yongaları için `notreda_registers.h` içindeki `__I2cDevice` tabanı
hazır okuma / yazma işlevleri verir (örnek: `measurement.ts` içinde `BH1750`).

```ts
const LAMP: SketchLibrary = {
  headers: ['Lamp.h'],
  source: `
class Lamp {
public:
  int pin;
  Lamp(int number) { pin = number; }
  void begin() { pinMode(pin, OUTPUT); }
  void on() { digitalWrite(pin, HIGH); }
};
`,
  natives: {},
};
```

`natives`, C++ ile yazılamayan ya da yavaş kalan işlevler içindir (`'Sınıf::işlev'`). Testi kitaplığın **kendi örneğindeki
kullanımla** ve yonganın gerçek modeline karşı yazın (`tests/sketch/module-libraries.test.ts`). Karşılığı olmayan yaygın kitaplıklar
için öneri tablosu: `sketch/compile.ts`, `INSTEAD`.

### “Devreme göre kod oluştur”a parça öğretmek

`workbench/starter.ts` içindeki `RULES` tablosuna modelin kimliğiyle bir kural ekleyin (`analog(...)`, `detector(...)`, `lamp(...)`,
`motorDriver(...)` hazır kalıplardır). `starter-sketch.test.ts` kuralı bütün kartlarda ve iki dilde derler.

### Örnek proje eklemek

`scripts/build-examples.mjs` içindeki `EXAMPLES` dizisine bir giriş ekleyin: `build(page)` devreyi gerçek arayüzle kurar
(`put`, `wireUp`, `setParameter`, `program`), `show(page)` resim çekilmeden önce simülasyonu başlatır.

```powershell
npm run build                              # uygulama ve varlıklar
npm run build:e2e -w @notreda/desktop      # betiğin kullandığı sınama derlemesi
node scripts/build-examples.mjs <kimlik>   # examples/<kimlik>.arclabs, previews/<kimlik>.jpg, docs/screenshots/ornek-<kimlik>.png
npm run assets:sync
```

### Araç eklemek

1. Hesabı arayüzsüz bir dosyaya yazın (`apps/desktop/src/integration/...`): testler onu doğrudan çağırır.
2. Kartı `renderer/tools/<grup>/` altında `BenchCard` ile yazın. Metinler `useTexts` ile Türkçesi ve İngilizcesi yan yana durur.
3. `renderer/tools/registry.tsx` içine bir satır ekleyin. Araç o anda düğmede, Araçlar menüsünde ve komut paletinde görünür.
   `anytime`: açık proje istemez. `desktopOnly`: tarayıcı sürümünde gösterilmez.
4. `tests/e2e/product` altında aracı kullanan bir test yazın (`toolbar-tools` → `tool-entry-<id>` → `card-<id>`).

Ağa çıkan bir iş arayüzden yapılamaz (`main/security.ts` keser): ana süreçte kendi hizmeti olmalı, yalnızca kullanıcı
tıklayınca çalışmalı ve `SECURITY_REPORT.md` §4’teki tabloya yazılmalıdır.

### Devre kütüphanesine devre eklemek

Her devrenin İngilizcesi `education/translations/en.json` içindedir; eksik ya da sayıları farklı bir metin
`tests/integration/circuit-translations.test.ts` ile yakalanır.

Bir devre, `education/src/catalog/<konu>.ts` içinde bir **tariftir**: parçalar (kütüphane kimliği,
referans, parametreler), breadboard’daki yerleri, bağlantılar, Türkçe metinler ve **el hesabıyla
bulunan beklenen değerler** (formülüyle ve toleransıyla). `npm run circuits` tarifi uygulamanın
kendi koduyla projeye çevirir, yerleşimin tarifteki ağları kurduğunu denetler, devreyi açıldığı
analizle simüle eder ve her beklenen değeri sonuçla karşılaştırır; uyuşmayan devre kütüphaneye
girmez. Beklenen değer simülasyon çıktısından kopyalanmaz: uyuşmazlık ya tarifteki bir hatayı ya da
motordaki bir hatayı gösterir (0.12.0’daki motor düzeltmelerinin çoğu böyle bulundu). Ayrıntılı
anlatım, alan adları ve denetim kuralları: `education/README.md`; içeriğin özgünlüğü ve kaynak
kaydı: `education/SOURCES.md`.

```powershell
npm run circuits                                           # kur, doğrula, education/library altına yaz
npm run assets:sync                                        # uygulamanın kopyası (apps/desktop/assets/circuits)
node scripts/run-ts-module.mjs education/src/survey.ts     # her devre: şema çizimi, kart, yönlendirme, DRC
npx vitest run --config tests/vitest.config.ts tests/integration/circuit-library.test.ts
```

## 7. Modül API’sini genişletmek

- Modüllerin uygulamaya sunduğu arayüzler `packages/core/src/integration/moduleApis.ts`
  içindedir. Yeni yöntemler **isteğe bağlı** eklenir (`beginDragPlacement?`), böylece eski bir
  modül ya da test ikizi çalışmaya devam eder; kabuk yöntemi kullanmadan önce varlığını denetler.
- Bir modül yeni bir dışa aktarma biçimi için kabuğa dokunmaz:
  `context.exchange.registerExporter({ id, label, extension, export })` çağrısı biçimi
  Dosya › Dışa Aktar menüsüne ekler (`export` söz/promise döndürebilir; örnek:
  `simulation.adapter.ts` içindeki SPICE biçimi).
- Sözleşme (`packages/shared`) değişirse `SCHEMA_VERSION` ve geçiş (migration) kuralları
  `SHARED_CONTRACT.md` §5 ve §9’a göre güncellenir; kayıtlı projelerin açılabildiği
  `packages/core/tests/unit/serialization.test.ts` ile sınanır.

## 8. Paketleme ve sürüm doğrulaması

```powershell
npm run dist             # build + circuits:check + licenses + electron-builder -> release/
npm run verify:release   # release/ altındaki dosyaları doğrular
```

- Yapılandırma: `apps/desktop/electron-builder.yml` (çıktı `release/`, hedefler NSIS kurulum
  programı ve ZIP; diller `tr`, `en-US`; varlıklar `resources/module-assets`). Electron
  çalışma zamanı `node_modules` içinden alınır (paketleme çevrimdışı çalışır); `after-pack.cjs`
  Electron’un örnek uygulamasını paketten çıkarır. Electron sigortaları (`electronFuses`):
  `runAsNode`, `NODE_OPTIONS` ve `--inspect` kapalı, yalnızca ASAR içinden yükleme ve ASAR
  bütünlük doğrulaması açık.
- `verify:package` paketlenmiş uygulamayı gizli bir pencerede, boş bir profille ve bir örnek
  projeyle başlatır ve **uygulamanın kendi günlüğünden** doğrular: paketlenmiş mi, dört modül
  etkin mi, kütüphane beklenen sayıda tanım yükledi mi (çekirdek katalog + genişleme paketleri:
  1.793), sahne modelleriyle çizildi mi, devre kütüphanesi depodakiyle aynı sayıda devreyle okundu mu
  (226 devre, 14 konu; ana süreç bunu açılışta günlüğe yazar), uyarı ya da hata var mı.
- `verify:release` bunu `win-unpacked` ve açılmış taşınabilir arşiv için yapar; kurulum
  programının içeriğini açıp doğrulanmış uygulamayla dosya dosya karşılaştırır; `SHA256SUMS.txt`
  yazar. Kurulum programı **çalıştırılmaz** (kullanıcının profilini değiştirirdi).
- Yayımlanan kurulum programı GitHub’ın temiz Windows makinelerinde gerçekten kurulur, güncellenir ve kaldırılır:
  `.github/workflows/kurulum.yml`, `scripts/verify-installer.mjs`.
- İmza ortam değişkenleriyle verilir (`WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`); sertifika depoya konmaz. Seçenekler ve
  adımlar: [IMZALAMA.md](IMZALAMA.md).
- **İlk paketlemede araç indirme.** electron-builder, NSIS ve 7-Zip araçlarını ilk kullanımda kendi
  GitHub sürümlerinden indirir (`%LOCALAPPDATA%\electron-builder\Cache`; sonraki paketlemeler
  çevrimdışı çalışır) ve her arşivin SHA-512 özetini kendisi doğrular. TLS trafiğini denetleyen bir
  ağda (kurum ya da okul ağı, bazı güvenlik yazılımları) Node kendi sertifika deposuyla bu bağlantıyı
  reddeder (`self-signed certificate in certificate chain`). Çözüm, sertifika doğrulamasını
  **kapatmak değil**, Node’a Windows’un güven deposunu kullandırmaktır:
  `$env:NODE_OPTIONS = '--use-system-ca'; npm run dist`. 0.11.0 paketi böyle üretilmiştir.
- Örnek projeler (`examples/*.arclabs`) kütüphanedeki bir tanım değiştiğinde yeniden üretilir:
  `node scripts/build-examples.mjs` (uygulamanın test derlemesini kullanır; önce `npm run build` ve
  `npm run build:e2e -w @notreda/desktop`). Eskimiş bir örnek `tests/integration/old-projects.test.ts`
  tarafından yakalanır.

Sürüm numaraları: uygulama `apps/desktop/package.json` ve kök `package.json`; modüller kendi
`package.json` dosyalarında. Modül sürümü, kaynak kodundaki sabitle bir testte karşılaştırılır
(örnek: `packages/components/tests/library.version.test.ts`).

## 9. Raporlar

`TEST_REPORT.md`, `ACCURACY_REPORT.md` ve `PERFORMANCE_REPORT.md` elle yazılmaz;
`scripts/generate-reports.mjs` bunları şu dosyalardan üretir:

| Girdi | Üreten |
| --- | --- |
| `tests/results/unit-integration-summary.json` | `npm run test:collect` |
| `tests/e2e/results/e2e-summary.json`, `e2e-results.xml` | `npm run test:e2e` |
| `tests/accuracy/results/*.json` | Doğruluk testleri (her çalıştırmada) |
| `benchmarks/results/app-benchmarks.json` | `npm run bench` |
| `benchmarks/results/baseline/*.json` | Önceki sürümün **aynı bilgisayarda** alınmış ölçümleri (elle: sürümün kaynakları boş bir klasöre çıkarılır, kurulur, derlenir ve aynı betiklerle ölçülür; `baseline.json` yöntemi ve notları taşır). Rapor, bilgisayar aynıysa iki sürümü yan yana yazar (§1a) |
| `benchmarks/results/instrument-displays.json` | `node scripts/bench-instruments.mjs` |
| `benchmarks/results/engine-creation.json` | `node scripts/bench-engine-creation.mjs --baseline <önceki sürümün klasörü>`: simülasyon motorunun kuruluş, proje yükleme ve DC çözüm süreleri; iki sürüm dönüşümlü ölçülür. Rapora doğrudan girmez; sonucu `baseline.json` notlarında anlatılır |
| `tests/results/live-simulation-speed.json` | `tests/integration/live-simulation.test.ts` (her çalıştırmada) |
| `packages/simulation/reports/benchmarks.json`, `packages/pcb-schematic/benchmarks/results/engine-benchmarks.json` | Modüllerin kendi ölçüm betikleri |
| `release/release-verification.json` | `npm run verify:release` |

Bir sürüm için sıra: `circuits:check` → `build` → `typecheck` → `test:collect` → `test:e2e` → `dist` →
`verify:release` → `bench` (ve `node scripts/bench-instruments.mjs`, modüllerin kendi ölçümleri) → `reports`.
`test:collect` paket testlerini yeniden çalıştırır; ardından yalnızca tek bir test dosyası
çalıştırmak `packages/simulation/reports/test-results.json` dosyasını o dosyanın sonucuyla ezer.

## 10. Kurallar

- **Özgün klasörlere dokunulmaz.** `ARC_LABS_PC01` … `PC05` kurtarma kopyalarıdır; bütün
  değişiklikler `ARC_LABS_FINAL` içindedir. Modül kaynaklarında yapılan her değişiklik
  `INTEGRATION_REPORT.md` §3’te dosya dosya listelenir.
- **Uydurma yok.** Arayüzde gösterilen her gerilim, akım, parlaklık ve okuma motordan gelir;
  raporlardaki her sayı bir ölçüm ya da test çıktısıdır. Sınanmamış bir özellik “doğrulandı”
  olarak işaretlenmez.
- **Türkçe arayüz.** Kullanıcıya görünen her metin Türkçe yazılır ve İngilizce karşılığı eklenir
  (`packages/core/src/locales`, modüllerin kendi `locales` klasörleri,
  `integration/simulation/workbench/strings.ts`). Kaynak kodu ve yorumlar İngilizcedir (PC 4
  kaynağı Türkçe yorumludur).
- **Güvenlik sınırı.** Arayüz süreci sandbox içindedir ve Node erişimi yoktur; dosya ve sistem
  işlemleri yalnızca ana süreçteki doğrulanmış IPC işleyicilerinden geçer; yollar arayüzden
  alınmaz. Uygulama ağ isteği yapmaz. Bu sınırı `tests/e2e/product/05` korur; yeni bir IPC
  kanalı eklerken girdisini doğrulayın ve bu teste bir denetim ekleyin.
- **Satır sonları.** Çalışma alanı dosyaları olduğu gibi saklar (`.gitattributes`); bayt
  karşılaştıran testler bu yüzden satır sonu dönüşümü olmadan çalışır.

## 11. Bilinen geliştirme notları

- PC 5’in kendi uçtan uca testlerinden biri (piksel karşılaştırması) %125 ekran ölçeğinde
  başarısızdır; bütünleşik ürünün testleri pencereleri ölçek 1 ile açar ve etkilenmez.
- Modüllerin önizleme uygulamaları (PC 2, PC 4, PC 5) paketlerinde durur, üretim derlemesine
  girmez ve bütünleşik çalışma alanında ayrıca sınanmamıştır.
- `npm audit` ağ gerektirir; son kez 12 Aralık 2026’da çalıştırılmıştır (sonucu ve değerlendirmesi:
  `KNOWN_LIMITATIONS.md` §8). Bağımlılık lisansları `npm run licenses` ile kurulu paketlerden okunur.
- Devre kütüphanesi (`education/library`) üretilmiş bir çıktıdır ama depoda tutulur: uygulama onu
  olduğu gibi paketler ve `circuits:check` tariflerle uyumunu denetler. Simülasyon motorunda,
  bileşen tanımlarında ya da sürüm numarasında yapılan bir değişiklikten sonra `npm run circuits`
  yeniden çalıştırılmalıdır.

## 12. Topluluk galerisi ve tarayıcı sürümü

- **Galeri** deponun konularıdır (*Issues*). Uygulama `galeri` etiketli açık konuları okur; gönderi formu
  `.github/ISSUE_TEMPLATE/devre.yml` konuyu `galeri-onerisi` etiketiyle açar. Onaylamak: bağlantıdaki devreyi açıp bakın, metnini okuyun,
  `galeri` etiketini verin. Listeden çıkarmak: etiketi kaldırın ya da konuyu kapatın.
- **Tarayıcı sürümü** `main` dalında sürüm numarası değişince `.github/workflows/pages.yml` ile yayımlanır; *Actions › Tarayıcı sürümü ›
  Run workflow* ile elle de başlatılır. Kapatmak: *Settings › Pages*.
- Paylaşım bağlantılarının adresi `core/project/shareCode.ts` içindedir. Depo başka bir hesaba taşınırsa bu adres, galerinin deposu
  (`integration/gallery/gallery.ts`) ve gönderi formu değiştirilmelidir. Biçim sürüm numarası taşır; eski bağlantılar açılmaya devam etmelidir.
