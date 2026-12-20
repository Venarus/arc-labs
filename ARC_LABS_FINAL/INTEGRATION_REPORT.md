# INTEGRATION_REPORT — Entegrasyon Raporu

Beş bağımsız modülün (`ARC_LABS_PC01` … `PC05`) tek bir üründe, `ARC_LABS_FINAL` içinde
nasıl birleştirildiğinin kaydı. Denetim bulguları `COMPATIBILITY_MATRIX.md`, mimari
`ARCHITECTURE.md`, ölçülen sonuçlar `TEST_REPORT.md`, `ACCURACY_REPORT.md` ve
`PERFORMANCE_REPORT.md` dosyalarındadır.

§1 – §6 ilk entegrasyonu (sürüm 0.9.0, 100 bileşenlik çekirdek kütüphane) anlatır. Sürüm 0.10.0’da
kütüphaneye bir genişleme paketiyle 1.690 bileşen eklenmesi **§7**’dedir. 3D görünümde kabloların ve
bileşenlerin çiziminin yenilenmesi (5 Aralık 2026) **§8**’dedir.

## 1. Sonuç

| Modül | Bütünleşik üründeki yeri | Durum |
| --- | --- | --- |
| PC 1 — çekirdek ve kabuk | `packages/shared`, `packages/core`, `apps/desktop` | Uygulamanın kabuğu ve tek yetkili proje durumu |
| PC 2 — 3D motoru | `packages/engine3d` + `adapters/engine3d.adapter.ts` | 3D Tasarım çalışma alanı; gerçek kütüphane modelleriyle |
| PC 3 — bileşen kütüphanesi | `packages/components` + `integration/components` | 100 bileşenin 100’ü kütüphane panelinde; dört çalışma alanına bağlandı |
| PC 4 — simülasyon | `packages/simulation` + `integration/simulation` | Simülasyon çalışma alanı, ölçü aletleri, 3D’de sonuç gösterimi |
| PC 5 — şematik ve PCB | `packages/pcb-schematic` + `integration/eda` | Şematik, PCB Tasarımı ve 3D PCB çalışma alanları, üretim dışa aktarımı |

Tek bir uygulama başlar; dört modül etkinleşir; referans iş akışının 19 adımı gerçek
uygulamada, gerçek fare ve klavyeyle uçtan uca geçer (`tests/e2e/product/07`).

## 2. Yapılan iş, sırasıyla

1. **Denetim.** Beş modül ayrı ayrı kuruldu, derlendi ve test edildi; kaynak kodları, genel
   arayüzleri, belgeleri ve varlıkları incelendi (`COMPATIBILITY_MATRIX.md`). Özgün klasörlerin
   1823 dosyasının SHA-256 özeti alındı; çalışma sonunda yeniden karşılaştırıldı.
2. **Çalışma alanı.** npm çalışma alanı kuruldu; sözleşme `@notreda/shared` paketine ayrıldı; iki
   sürüm farkı giderildi; tek kilit dosyası üretildi.
3. **Bağlama tablosu.** Kütüphanenin 100 bileşeni, simülasyon modelleri, semboller ve ayak
   izleriyle tek tek eşlendi (`packages/components/src/bindings/componentBindings.ts`).
   `COMPONENT_SUPPORT_MATRIX.json` bu tablodan ve modüllerin kendi kayıtlarından üretilir.
4. **Adaptörler.** Dört adaptör ve arkalarındaki entegrasyon katmanı yazıldı
   (`apps/desktop/src/adapters`, `apps/desktop/src/integration`: ≈ 7 700 satır TypeScript).
5. **Arayüz.** Beş çalışma alanı, kütüphane paneli (yetenek göstergeleri, süzgeç, ayrıntı kartı ve
   3D önizleme, sürükle-bırak), simülasyon çalışma tezgâhı, aktarım ve çözülmemiş bağlantı
   bildirimleri, grafik kalitesi ayarı.
6. **Testler.** Modüller arası birim/entegrasyon/doğruluk testleri ve gerçek uygulamayı süren
   uçtan uca testler yazıldı (`tests/`: ≈ 7 500 satır); modüllerin kendi testleri aynen korunup
   çalıştırıldı. Arayüzde olup yalnızca alt katmanda sınanmış yollar son turda uçtan uca
   sınandı; bu tur §4’teki 25–34 numaralı sorunları ortaya çıkardı.
7. **Örnekler.** Dört örnek proje uygulamanın kendisiyle oluşturuldu
   (`scripts/build-examples.mjs`); her açılışta hesaplanan değerler kuramla karşılaştırılır.
8. **Paketleme.** electron-builder yapılandırması çalışma alanına uyarlandı; kurulum programı,
   taşınabilir arşiv ve doğrulama betikleri üretildi.
9. **Ölçüm ve raporlar.** Performans ve doğruluk ölçüldü; raporlar ölçüm çıktılarından üretilir.

## 3. Modül kaynaklarında yapılan değişiklikler

İlke: çalışan sistemler yeniden yazılmadı. Özgün klasörlere dokunulmadı; aşağıdaki değişiklikler
`ARC_LABS_FINAL/packages` altındaki kopyalardadır. Sayılar, özgün dosyayla satır farkıdır
(satır sonu farkları hariç).

### PC 1 → `packages/shared`, `packages/core`, `apps/desktop`

- Sözleşme (`src/shared/contract`) ayrı pakete taşındı; çekirdek ve kabuk onu paket olarak kullanır.
- Kabuk `apps/desktop` oldu. Eklenenler: yetenek göstergeli kütüphane paneli, düzenleyici çalışma
  alanlarında yan panellerin katlanması, grafik kalitesi ayarı, modül yüzeylerinin (shadow DOM)
  klavye kısayollarıyla birlikte çalışması, 3D görünümde çözülmemiş bağlantı bildirimi,
  doğrulamaya ERC/DRC bulgularının eklenmesi, başlangıç günlüğünde modül ve sahne özeti,
  kütüphane satırının 3D görünüme sürüklenip bırakılması (`moduleApis.ts`: görünümün isteğe bağlı
  `beginDragPlacement` / `endDragPlacement` yöntemleri).
- Paketleme betikleri çalışma alanı köküne uyarlandı (`electron-builder.yml`,
  `check-release-unlocked.mjs`); lisans bildirimi üreticisi köke taşınıp genişletildi.
- İki modelsiz örnek proje üründen çıkarıldı (kabuk testlerinin sabit verisi oldu).

### PC 2 → `packages/engine3d` (0.2.0 → 0.3.0)

| Dosya | Değişiklik | Neden |
| --- | --- | --- |
| `src/assets/AssetManager.ts` | +84 −9 | Bileşen kütüphanesinin GLB kuralı: kök düğümde metadata, adlandırılmış pin çapaları, GPU örneklemeli delikler, malzeme bağlamaları |
| `src/integration/core/createCoreModule.ts`, `hostTypes.ts`, `CoreBridge.ts` | +46 −4 | Görünüme `quality` seçeneği ve `setQuality()`; kütüphaneden sürükle-bırak: motorun var olan dış sürükleme desteği (`beginExternalDrag`) çekirdek görünümüne açıldı (bkz. §4, madde 32) |
| `src/integration/core/contract/types.ts`, `version.ts` | +2 −2 | Gömülü sözleşme kopyası `@notreda/shared` ile eşitlendi |
| `src/rendering/OverlayLayer.ts`, `src/integration/simulation.ts`, `src/engine/Engine3D.ts` | +53 −10 | 3D görünümdeki ölçüm etiketleri arayüz dilinin sayı biçimiyle yazılır (“21,1 mA”) ve birbirini örtmez: örtüşecek etiket, görünüm yakınlaşana kadar çizilmez |
| `src/camera/CameraController.ts` | +8 −1 | Görünüm geçişi sürerken yakınlaştırma geçişi yarıda kesmez; geçişin varacağı görünüme uygulanır (bkz. §4, madde 30) |
| `tests/rendering/overlayLayer.test.ts` (yeni), `tests/camera/camera.test.ts`, `tests/engine/simulation.test.ts`, `tests/core/coreEditing.test.ts` | +58, yeni dosya | Bu değişikliklerin testleri |
| `tests/core/*`, `integration-kit/*`, `vite.corehost.config.ts` | yollar | Çekirdek artık kardeş paket; testler ürünün dört örnek projesini de yükler |
| `package.json`, `src/shared/version.ts` | sürüm, iki geliştirme bağımlılığı | |

### PC 3 → `packages/components` (1.0.0 → 1.1.0)

| Dosya | Değişiklik | Neden |
| --- | --- | --- |
| `src/bindings/componentBindings.ts`, `types.ts` | yeni | Modüller arası bağlama tablosu (100 bileşen) |
| `src/integration/contract.ts` | yeni | Tanımın sözleşme biçimine çevrilmesi ve modül uzantılarının yazılması |
| `src/index.ts` | +20 | Yeni dışa aktarımlar, `LIBRARY_VERSION` |
| `tests/library.version.test.ts` | yeni | Sürüm sabitinin `package.json` ile eşleşmesi |

Modeller, küçük resimler, metadata ve Blender betikleri **değiştirilmedi**.

### PC 4 → `packages/simulation` (0.1.0 → 0.1.1)

| Dosya | Değişiklik | Neden |
| --- | --- | --- |
| `src/engine/engine.ts` | +6 −3 | Gerçek zaman eşlemesi hatası (bkz. §4, madde 9) |
| `tests/engine/api.test.ts` | +32 | Bu hatanın testi |

### PC 5 → `packages/pcb-schematic` (0.1.0 → 0.2.0)

| Dosya | Değişiklik | Neden |
| --- | --- | --- |
| `src/integration/module.ts` | +10 −1 | `ModuleOptions.symbols`: düzenleyici konağın kendi kataloğunu sunar |
| `src/viewer3d/buildPcbScene.ts`, `Pcb3DView.ts`, `Pcb3DViewer.tsx`, `index.ts`, `src/ui/workspaces/Viewer3DWorkspace.tsx`, `src/integration/mount.tsx`, `src/react.ts` | +46 −17 | `resolveModelUrl` bir `ModelPlacement` döndürebilir: kütüphane modelleri ayak izine hizalanır |
| Kayıtlı örnek çıktılar ve kataloglar | yalnızca sürüm dizgisi | 0.2.0 ile yeniden üretildi (109 dosya; üreteç deterministiktir) |

## 4. Giderilen entegrasyon sorunları

| # | Sorun | Çözüm | Doğrulama |
| --- | --- | --- | --- |
| 1 | Aktarım sırasında satır sonları değişmiş; bayt karşılaştıran testler başarısız | Çalışma alanı dosyaları olduğu gibi saklar (`.gitattributes`) | Paket testlerinin tamamı geçer |
| 2 | Aynı parça dört modülde dört ayrı kimlik ve pin adıyla | Bağlama tablosu; projede yalnızca kütüphane kimlikleri | `simulation-bindings`, `eda-library` testleri |
| 3 | 3D motoru kütüphanenin GLB kuralını okuyamıyordu (pin çapaları, metadata, örneklemeli delikler) | Varlık hattı iki kuralı da okur | 100 model yüklenir; paketlenmiş uygulamada günlükten doğrulanır |
| 4 | Kütüphanede LED merceği ayrı düğüm değil, malzeme: parlaklık bağlanamıyordu | `material:<ad>` bağlama hedefi | `07`: LED hesaplanan akımla yanar |
| 5 | Simülasyon motorunun proje, istek ve sonuç biçimi sözleşmeden farklı | İki yönlü çevirici; sonuç şemaya karşı doğrulanır | `reference-circuit`, doğruluk testleri |
| 6 | Breadboard şeritlerinin ağlara dönüşmesi | Tanımlardaki iç bağlantılar çekirdeğin ağ hesabına girer; breadboard motor için yalnızca iletkendir | `reference-circuit`, `robustness` (iki breadboard, orta oluk) |
| 7 | Devre değişince eski simülasyon sonucu ekranda kalıyordu | Sonuç, hesaplandığı devrenin imzasıyla saklanır; değişince “güncel değil” | `07`, `simulation-settings` |
| 8 | **Canlı simülasyon varsayılan ayarlarla hemen başarısız oluyordu** (motorun toplu analiz sınırları: adım, olay ve işlemci çevrimi sayısı) | Canlı çalıştırmada sınırlar kaldırılır; pencere 1 saat; kartın giriş örnekleme aralığı zaman adımına eşitlenir | `live-simulation`, `09` (Arduino) |
| 9 | **Motor gerçek zamanı tutmuyordu:** hızlı çözülen devreler gerçek zamanın birkaç katı hızla ilerliyordu (ölçülen 3,6 kat) | Motorun dilim döngüsü düzeltildi (PC 4 kaynağında) | `packages/simulation/tests/engine/api.test.ts` |
| 10 | Şematik düzenleyici kendi demo kataloğunu sunuyordu | `ModuleOptions.symbols`; yalnızca kütüphanenin 93 çizilebilir parçası sunulur | `eda-library`, `schematic-to-3d` |
| 11 | Sembolü olmayan 21 parça şemada kullanılamıyordu | Pinlerinden blok sembol üretilir | `eda-library` |
| 12 | İki sahipli devre riski (düzenleyicinin kendi belgesi) | Denetimli kip: izdüşüm + komut çevirisi; tek geri alma geçmişi | `schematic-from-3d`, `schematic-to-3d`, `robustness` (geri al) |
| 13 | Şemadan, tezgâhta fiziksel olarak kurulu bağlantı silinebiliyordu | Düzenleme gerekçesiyle reddedilir | `schematic-to-3d`, `08` |
| 14 | Şemada çizilen bağlantının 3D karşılığı yok | `logical` bağlantı + “çözülmemiş” listesi; hiçbir şey otomatik uydurulmaz | `unresolved`, `08` |
| 15 | Şemada çizilen hattın kaydı, ağın rastgele bir pinine yazılıyordu (proje kimliklerine göre değişiyordu) | Bağlantı, hattın çizildiği pinler arasında kaydedilir | `schematic-to-3d` |
| 16 | Modül yüzeyleri (shadow DOM) içinde kabuk kısayolları düzenleyicinin tuşlarıyla çakışıyordu | Tuş olaylarının kaynağına göre yönlendirme | `07` (şemada geri al), `06` |
| 17 | Karta aktarımda breadboard ve kablolar | Prototipleme parçaları aktarılmaz; ayak izi olmayan parça için karar istenir; bekleyen ayak izleri üst üste konmaz | `pcb-workflow`, `07` |
| 18 | 3D PCB’de kütüphane modellerinin başlangıç noktası ayak iziyle uyuşmuyordu | Pin–ped hizalaması; hizalanamayan model yerine sade gövde | `model-placement` (o gün 48/49; bugün 65/66) |
| 19 | Bozuk bir modül belgesi projenin açılmasını engelliyordu | Belge ayrı tutulur, çizim devreden yeniden kurulur, kullanıcıya bildirilir | `robustness` (bozuk dosyalar) |
| 20 | Uygulamanın doğrulaması modülün kural denetimlerini içermiyordu | ERC/DRC bulguları Türkçe olarak doğrulama sonucuna eklenir | `07` |
| 21 | Grafik kalitesi ayarı motora ulaşmıyordu | `setQuality()` | `06` |
| 22 | Örnek projeler modelsiz, elle yazılmış dosyalardı | Dört örnek uygulamayla oluşturuldu; çekirdek ve motor testleri bunları da doğrular | `09`, `contract.schemas`, `coreIntegration` |
| 23 | Paketleme çalışma alanı kökünü bilmiyordu; lisans bildirimi yalnızca kabuğun bağımlılıklarını içeriyordu | Yapılandırma uyarlandı; bildirim gerçek paket içeriğinden üretilir (clipper-lib, fflate, avr8js, three eklendi) | `verify:release` |
| 24 | Ekran ölçeği %125 iken test pencereleri boyutlandırılamıyordu | Test pencereleri ölçek 1 ile açılır | Uçtan uca testlerin tamamı |
| 25 | **Arayüzde “DC tarama” seçilip çalıştırıldığında tarama yerine DC çalışma noktası hesaplanıyordu.** Kabuk, devrenin kaynaklarını bilmediği için tarama isteğini tanımlayamıyor ve çalışma noktası istiyordu; simülasyon katmanı da bu isteği olduğu gibi çalıştırıyordu | Projede seçili analiz esas alınır: tarama, simülasyon ayarlarındaki kaynak ve aralıkla kurulur. Kaynak seçilmemişse ya da devrede değilse başka bir analiz çalıştırılmaz; istek gerekçesiyle reddedilir | `sweep-requests`; `09` (örnek “Gerilim Bölücü”: tarama eğrisi bölücü oranını izler) |
| 26 | **Başarıyla biten AC taraması iki hata listeliyordu.** Her bileşen için akım sondası isteniyordu; motor küçük sinyal çözümünde yalnızca dal akımı taşıyan elemanların akımını verebildiği için diğerlerini “geçersiz istek” olarak bildiriyordu | AC taramasında yalnızca düğüm gerilimleri ve aktarım işlevi istenir | `sweep-requests`; `11` ve `09` (tarama sonrası hata listesi boş) |
| 27 | Girişi olmayan AC taramasında kullanıcıya motorun istek alanlarının adları (`acMagnitude`, `inputSourceComponentId`) gösteriliyordu; akım sınırlı laboratuvar kaynağı giriş olarak seçilebiliyor, seçilince analiz başarısız oluyordu | Çalışma tezgâhının diliyle yazılmış gerekçe (“Fonksiyon Üreteci sekmesinde…”) ve motora gönderilmeyen istek; giriş listesinde yalnızca piller ve fonksiyon üreteci | `sweep-requests`; `11` |
| 28 | Şemada, ağ listesinde ve malzeme listesinde pilin “değeri” iç direnci (“1,7 Ω”), butonun değeri kontak direnci (“100 mΩ”), motorun değeri sargı direnciydi: değer olarak birimi Ω/F/H olan ilk parametre alınıyordu | Değer, parçanın kategorisine göre seçilir: direnç, kapasite, endüktans, termistör/LDR anma direnci, pil ve kaynak gerilimi; diğer parçalar parça numarasını gösterir | `eda-library`; `07` (ağ listesi: R1 “330 Ω”, BT1 “9 V”, SW1 “B3F-1000”) |
| 29 | Analiz sütununda yer daraldığında, denetimi ikinci satırda olan alanın etiketi (“Çıkış düğümü”) denetimin altında kalıyordu | Sütunun satırları sıkıştırılmaz; sütun kayar | `urun-27-ac-taramasi.png` |
| 30 | 3D görünümde ölçüm etiketleri İngilizce sayı biçimiyle (“21.1 mA”) yazılıyor ve küçük devrelerde üst üste biniyordu; “Üst” görünümüne geçiş sürerken yakınlaştırmak kamerayı iki görünümün arasında bırakıyordu | Etiketler arayüz dilinin biçimiyle yazılır ve birbirini örtmez; yakınlaştırma, geçişin varacağı görünüme uygulanır (PC 2 kaynağında) | `12`; `packages/engine3d` (`overlayLayer`, `camera`) |
| 31 | Bir ucu başka hiçbir şeye bağlı olmayan pine takılan sanal kaynağın ağı iletilerde iç kimlikle anılıyordu (“DC güç kaynağı_neg”) | Ağ, aletin adıyla adlandırılır (“DC güç kaynağı (−)”) | `sweep-requests` |
| 32 | Bileşen kütüphaneden 3D alana **sürüklenemiyordu**: yalnızca “Projeye ekle” düğmesi + tıklama vardı. 3D motoru dışarıdan sürüklemeyi destekliyordu, ancak bu destek çekirdeğe sunulan görünümde yoktu | Kütüphane satırı sürüklenebilir; sürükleme görünümün üzerindeyken önizleme imleci izler, bırakılınca bileşen oraya (deliklere oturarak) yerleşir; görünümün dışında biten sürükleme hiçbir şey eklemez | `10` (dirençin breadboard deliklerine bırakılması); `packages/engine3d` `coreEditing` |
| 33 | Kütüphanede 3D önizleme yoktu; ayrıntı kartı modelin hazır görüntüsünü gösteriyordu | Kart, kütüphanenin GLB modelini çizer; model fareyle döndürülür ve yakınlaştırılır. Görünüm yalnızca değişiklikte çizer, kart kapanınca WebGL bağlamını bırakır; model gösterilemezse hazır görüntüye döner | `06` |
| 34 | Motorun SPICE netlist üreteci uygulamadan kullanılamıyordu (yalnızca paket düzeyindeydi) | Simülasyon modülü, kabuğun dışa aktarma kaydına “SPICE netlist (.cir)” biçimini ekler: devre, uygulamanın çeviri katmanından geçirilip motorda derlenir ve motorun üreteciyle yazılır; eleman ve düğüm adları projenin referansları ve ağ adlarıdır. Üreteç ilk kullanımda yüklenir (çekirdekte dışa aktarma işlevi artık söz/promise döndürebilir) | `07`; `spice-export` (geri okuma) |

## 5. Bilinçli tasarım kararları

- **Elektriksel doğruluk, görsel eşzamanlamadan önce gelir.** Şematikte yapılan bir bağlantı
  için tezgâhta kablo uydurulmaz; eksik olan açıkça listelenir.
- **Üretim çıktısı “hazır” diye etiketlenmez.** Doğrulanmamış bir ayak izi kullanılan kartın
  dışa aktarım raporu `blocked` durumundadır ve nedenini söyler; dosyalar yine de yazılır.
- **3D görünüm değer üretmez.** LED parlaklığı, renk, mil dönüşü yalnızca simülasyon sonucundan gelir.
- **Yetenek yoksa söylenir.** Simülasyon modeli, sembolü ya da ayak izi olmayan bileşen kütüphanede
  öyle gösterilir; desteklenmeyen bileşen simülasyonda açık devre sayılır ve tanılamada adıyla geçer.
- **Sözleşme değiştirilmedi.** Bütün modül verisi `extensions` alanında taşınır.

## 6. Yapılmayanlar

- Yeni bileşen üretilmedi; kütüphane PC 3’ün teslim ettiği 100 bileşendir (0.9.0; sonrası için §7).
- Ürün lisansı seçilmedi; kurulum dosyası imzalanmadı; entegrasyon çalışması sırasında hiçbir şey
  yayımlanmadı ya da yüklenmedi.
- Kurulum programı bu bilgisayarda çalıştırılmadı (içeriği açılarak doğrulandı).
- Entegrasyon çalışması sırasında git deposuna hiçbir şey işlenmedi. Sonradan, depo sahibinin
  isteğiyle, 5 Aralık 2026’da çalışma `147de69` olarak işlenip
  `https://github.com/Vladislaus35/Arc-Labs` deposuna gönderildi.

Kalan sınırlamalar: `KNOWN_LIMITATIONS.md`.

## 7. Sürüm 0.10.0: genişleme kütüphanesi

§1 – §6 ilk entegrasyonun (0.9.0) kaydıdır ve olduğu gibi bırakılmıştır; “kütüphane 100
bileşendir” gibi cümleler o sürüm için doğrudur. Bu bölüm, kütüphaneye 1.690 bileşen eklenmesi
için yapılan işi kaydeder.

### 7.1 Sonuç

“NOTREDA Component 0.1.0” paketi (`notreda-labs-yeni-bilesenler-0.1.0-20261203.zip`; 1.690
bileşen, her biri için GLB model, görüntü ve üst veri) ürüne bir **genişleme paketi** olarak
eklendi. Kütüphane 1.790 bileşendir. Yeni bileşenlerin 1.690’ı 3D’de, 1.678’i şematikte ve
PCB’de kullanılır; 12 yardımcı parça yalnızca 3D’dedir. Simülasyon modeli yoktur. Sayılar ve
doğrulama: `FINAL_COMPLETION_REPORT.md` §3a; kurallar: `packages/components/EXPANSION_PACKAGES.md`.

### 7.2 Yapılan iş, sırasıyla

1. **Paketin denetimi.** Arşiv salt okunur açıldı; bildirim dosyasındaki 5.236 dosyanın boyutu ve
   SHA-256 özeti doğrulandı. Paketin biçimi çekirdek kütüphaneninkinden farklıdır (kendi kategori
   adları, kendi üst veri şeması, GLB’de başka adlarla üst veri) ve teknik verilerin tamamı
   “inceleme bekliyor” olarak işaretlidir; simülasyon modeli, sembol ve ayak izi içermez.
2. **İçe aktarma betiği** (`packages/components/scripts/import_expansion.py`, 2.010 satır;
   tablolar `expansion_tables.py`). Paketi kütüphanenin kendi biçimine çevirir: tanımlar, hafif
   katalog, modeller (bayt düzeyinde aynı), 256 piksel WebP görüntüler (260 MB → 14,7 MB), sembol
   ve ayak izi bağlamaları, üretilmiş lehim desenleri, içe aktarmanın kaydı (`PACKAGE.json`).
   Sonuç yinelenebilir: aynı paket iki kez içe aktarıldığında zaman damgası dışında bayt bayt aynıdır.
3. **Sembol ve ayak izi kararı.** Bacakları kendini tanıtan parçalar (kutupları belli iki uçlular,
   E/B/C ya da G/D/S uçlu transistörler, tek sıra bağlantı elemanları…) düzenleyicinin çizilmiş
   sembolüne, diğerleri pin listesinden üretilen blok sembole bağlandı. Ayak izi için önce
   yerleşik ayak izleri denendi (aynı kılıf, aynı ped numaraları, pedler ≤ 0,13 mm çakışmalı,
   bacak deliğe sığmalı, gövde avluya sığmalı); uymayanlar için desen modelin kendisinden üretildi.
4. **Derleme adımı** (`scripts/build-expansions.mjs`, `npm run expansions`). Her tanım
   `toContractDefinition` ile ortak sözleşmeye çevrilir, şemaya göre doğrulanır, adı geçen
   dosyaların varlığı ve ayak izinin her pin numarası için pedi olduğu denetlenir; tek bir hata
   derlemeyi durdurur. Çıktı 120’şer tanımlık 15 parça dosyadır (9,1 MB).
5. **Uygulama.** Kütüphane iki aşamada yüklenir: çekirdek kütüphane modüllerle birlikte, genişleme
   paketi arka planda. Kütüphane paneli gruplara, sayfalamaya ve doğrulanmamış veri bildirimine
   kavuştu; şematik ve PCB düzenleyicilerine 1.771 parça sunulur, lehim desenleri kullanıldıkça
   kaydedilir.
6. **Modüllerde gereken değişiklikler** (§7.3) ve ortaya çıkan sorunların giderilmesi (§7.4).
7. **Testler.** 1.690 bileşenin her biri entegrasyon katmanında denetlenir; temsilî bir devre
   çalışan uygulamada uçtan uca kurulur (`13-expansion-parts`). Var olan testler yeni davranışa
   göre güncellendi, örnek projeler bu sürümle yeniden oluşturuldu.
8. **Ölçüm, belgeler, paketleme.** Ölçümler 1.790 bileşenle yinelendi; kurulum programı ve
   taşınabilir arşiv yeniden üretilip doğrulandı.

### 7.3 Değişen ve eklenen dosyalar

Satır sayıları `git diff --numstat` çıktısıdır (0.9.0’ın işlendiği `abc7152` ile karşılaştırma).

| Yer | Dosya | Değişiklik | Neden |
| --- | --- | --- | --- |
| `packages/components` (1.1.0 → 1.2.0) | `scripts/import_expansion.py`, `scripts/expansion_tables.py` | yeni (2.010 + 536 satır) | İçe aktarma |
| | `expansions/notreda-component-0.1.0/` | yeni (5.076 dosya) | İçe aktarılmış paket: 1.690 tanım, model ve görüntü; `catalog.json`, `bindings.json`, `footprints.json`, `PACKAGE.json`, paketin lisans bildirimleri |
| | `src/expansions/index.ts`, `src/node.ts` | yeni (106 satır); +47 −1 | Paketin belgelerini okuyan işlevler; `loadExpansionPackages` |
| | `src/shared/types.ts`, `src/bindings/types.ts`, `src/validation/index.ts` | +58 −3; +19; +10 −4 | Tanımda sınıflandırma ve grup; bağlamada parçanın kendi pin numaraları (`numbering`), karta lehimlenmeyen parçalar, kablo pedleri |
| | `src/integration/contract.ts`, `src/index.ts`, `src/locales/index.ts`, `src/viewer/App.tsx` | +59 −6; +12 −3; +2; +1 | Sözleşme tanımına grup, teknik değerler ve paketin lehim deseni yolu; dışa açılan adlar |
| | `tests/expansion.test.ts`, `EXPANSION_PACKAGES.md` | yeni | Testler (8), belge |
| `packages/engine3d` (0.3.0 → 0.4.0) | `src/assets/AssetManager.ts` | +21 −1 | Genişleme modellerinin üst verisi (`notreda_component_id`, `notreda_generator`, `notreda_units`, `notreda_up_axis`); yukarı ekseni +Y olmayan model bildirilir |
| | `src/interaction/placementResolver.ts`, `operations/PlacementOperation.ts`, `InteractionController.ts`, `src/engine/Engine3D.ts` | +106 −4; +15 −3; +1 −1; +6 −1 | Kendiliğinden çeyrek tur (`quarterTurns`, `joinedPins`); `placeComponent(…, 'auto')` |
| | `tests/interaction/placement.test.ts` | +114 | 5 test |
| `packages/pcb-schematic` (0.2.0 → 0.3.0) | `src/workers/protocol.ts`, `client.ts`, `src/integration/module.ts` | +38; +7 −1; +25 −7 | İş parçacığına yalnızca görevin projesinin kullandığı kayıtlar gönderilir (`scopeLibraryPayload`) |
| | `src/symbols/registry.ts`, `src/ui/panels/SymbolLibraryPanel.tsx`, `src/locales/*.ui.ts` | +24; +18 −4; +1, +1 | Sonradan kaydedilen parçalar listede görünür (`revision`, `subscribe`); liste bir kerede 200 satır |
| | `src/pcb/sync.ts` | +61 −9 | Karta aktarılan ayak izleri satır satır bırakılır |
| | `tests/libraryPayload.test.ts`, `tests/syncParking.test.ts` | yeni | 4 test |
| | Kayıtlı örnek çıktılar ve kataloglar | yalnızca sürüm dizgisi | 0.3.0 ile yeniden üretildi |
| `packages/core` (0.2.0 → 0.2.1) | `src/locales/tr.ts`, `en.ts` | +10, +10 | Kütüphane ve yardım metinleri |
| `apps/desktop` (0.9.0 → 0.10.0) | `src/integration/components/expansions.ts` | yeni (148 satır) | Genişleme paketlerinin yükleyicisi; dizin dosyasındaki her yol denetlenir |
| | `src/adapters/components.adapter.ts`, `src/renderer/app/services.ts`, `src/integration/components/libraryCatalog.ts` | +81 −14; +52 −12; +19 −3 | İki aşamalı yükleme; tanımların parça parça doğrulanması; paketlerin ve lehim desenlerinin kataloğu |
| | `src/renderer/shell/LeftPanel.tsx`, `src/styles/panels.css`, `src/integration/components/capabilities.ts` | +183 −28; +59; +17 −6 | Gruplar, sayfalama, kılıf etiketi, teknik değerler, doğrulanmamış veri bildirimi ve göstergeleri |
| | `src/integration/eda/library.ts`, `service.ts`, `modelPlacement.ts`, `surface.tsx`, `src/adapters/pcb-schematic.adapter.ts` | +147 −19; +39 −2; +13 −2; +3 −1; +2 | Parçanın kendi pin numaralarıyla sembol ve ayak izi; kılıf görünümlü blok sembol; lehim desenlerinin kullanıldıkça kaydı; karta lehimlenmeyen parçaların modeli karta konmaz |
| | `src/renderer/dialogs/HelpDialog.tsx`, `src/renderer/app/e2eHook.ts` | +1; +11 −1 | Yardım başlığı; test kancası |
| `scripts/` | `build-expansions.mjs` | yeni (216 satır) | §7.2, madde 4 |
| | `sync-assets.mjs`, `generate-support-matrix.mjs`, `generate-license-notices.mjs`, `verify-package.mjs` | +29; +46 −9; +27 −2; +24 −10 | Genişleme paketlerinin varlıkları, destek matrisi (1.790 satır), lisans satırları, paket doğrulamasında beklenen tanım sayısı |
| | `run-benchmarks.mjs`, `generate-reports.mjs`, `build-examples.mjs` | +152 −11; +63 −11; +4 −1 | Kütüphane ve genişleme sahnesi ölçümleri; raporların yeni bölümleri; buton artık R’siz yerleşir |
| `tests/` | `integration/expansion-library.test.ts`, `expansion-eda.test.ts`, `expansion-3d.test.ts`; `e2e/product/13-expansion-parts.test.mjs` | yeni (218, 587, 194, 370 satır) | 29 + 8 test |
| | `support/library.ts`, `lab.ts`, `eda.ts`; `e2e/harness.mjs`; `e2e/product/06`, `07`, `08`, `09`, `10` | güncellendi | Bütün kütüphaneyle çalışan test tezgâhı; yeni davranışa göre güncellenen beklentiler |
| `examples/` | dört örnek proje, `docs/screenshots/ornek-*.png` | yeniden oluşturuldu | Uygulamanın bu sürümüyle; devreler aynı (butonun iki kontağı yer değiştirdi) |

`packages/shared` (sözleşme) ve `packages/simulation` kaynakları değişmedi.

### 7.4 Bulunan ve giderilen sorunlar

| # | Sorun | Çözüm | Doğrulama |
| --- | --- | --- | --- |
| G1 | 3D motoru paketin GLB üst verisini tanımıyordu: her model “üst veri yok” uyarısıyla yüklenirdi | Varlık hattı üçüncü kuralı da okur; birim ve yukarı ekseni denetlenir | `expansion-3d`: 1.690 model uyarısız |
| G2 | Paketin DIP entegrelerinde sıralar önden arkaya uzanır: breadboard’a bırakılan entegre orta oluğun iki yanına değil bir şeridin üzerine oturuyor, bacakları birbirine bağlanıyordu | Yerleştirme aracı, kullanıcı yön seçmediyse çeyrek turları da dener ve bacakları birleştirmeyen oturuşu seçer; istenen yön her eşitlikte kazanır | `placement.test.ts` (5); `expansion-3d`: 767 parçanın 448’i çeyrek turla, hiçbiri birleşik bacakla değil; `13`, `07` |
| G3 | “Breadboard’a uygun” bilgisi yalnızca bacak aralığından çıkarılamaz: 2×N pin başlığı ızgaraya uyar ama iki sırasını kısa devre eder | İçe aktarma, breadboard’un şerit modelini kullanır (iki yön, 0,3 mm tolerans) | `expansion-3d`: uygun denen 767 parçanın 767’si oturur |
| G4 | Düzenleyicinin tek bir genel transistör sembolü, emetörü 1 numaralı bacakta olan parçaya da 3 numaralı bacakta olan parçaya da hizmet etmeliydi; çekirdek kütüphanedeki sabit pin eşlemesi buna yetmez | Bağlama “parçanın kendi numaraları”nı kullanır: sembol pinleri ve ayak izi pedleri parçanın pin numarasını taşır | `expansion-eda`: 1.678 parçanın her pin numarasının pedi vardır; `13` |
| G5 | Paketteki kılıfların çoğu için düzenleyicide ayak izi yoktu | Desen modelin kendisinden üretilir (ped konumu = pin konumu; delik ve ped ölçüsü modelde ölçülen bacak kesitinden); “doğrulanmadı” olarak işaretlenir | `expansion-eda`: 389 desen düzenleyicinin doğrulayıcısından geçer; kural denetiminde yalnızca ikisi ihlal verir (belgelendi) |
| G6 | Üretilen pedler komşularına fazla yaklaşıyordu (ince aralıklı kılıflar, USB-C’de delikli ve yüzey pedleri yan yana) | Pedler varsayılan açıklığı (0,2 mm) korur; karma teknolojili desenlerde delikli pedler dar tutulur. Bunun için ped uzantıları kısaltılan 4 desen ve açıklığı korunamayan 1 desen `PACKAGE.json` içinde uyarıyla listelenir | `expansion-eda`; `PACKAGE.json` |
| G7 | Karta lehimlenmeyen parçalar (pil, motor, ölçü aleti) için “ayak izi” anlamsızdır; modelleri kartın üzerine konursa yanlış bir kart görüntüsü çıkar | Uç başına bir kablo pedi; model karta konmaz; karma parçalarda kablo pedleri hizalama hesabına katılmaz | `expansion-eda`: 1.555 lehimlenen parçanın tamamı pedlerinde |
| G8 | Kayıtlı bütün tanımlar her kural denetiminde iş parçacığına kopyalanıyordu: 1.771 tanımla görev başına megabaytlar | Görevin projesinin kullandığı tanımlar, semboller ve ayak izleri gönderilir | `libraryPayload.test.ts` |
| G9 | Şematik düzenleyicinin bileşen listesi sonradan kaydedilen parçaları göstermiyordu ve 1.771 satırı bir kerede çiziyordu | Kütüphane değişikliğini bildirir; liste 200 satır gösterir ve kalanını sayar | `08` |
| G10 | Çok sayıda parça karta aktarıldığında ayak izleri tek bir satıra diziliyor, satır belgenin koordinat sınırını (2 m) aşıyor ve kart doğrulamadan geçmiyordu | Satırlar kart genişliğinde (en az 300 mm) kırılır | `syncParking.test.ts`; `expansion-eda` (her parça aktarılır) |
| G11 | Bütün lehim desenleri düzenleyiciye baştan kaydedilseydi, her parça için yüzlerce “alternatif ayak izi” önerilirdi | Desen, onu kullanan parça projeye girdiğinde kaydedilir; bulunamayan ya da doğrulamadan geçmeyen desen parçadan alınır ve bildirilir | `expansion-eda`; `13` |
| G12 | 1.790 tanımın açılışta tek seferde doğrulanması ilk görüntüyü geciktirirdi | Çekirdek kütüphane önce, genişleme paketi arka planda; doğrulama zaman dilimlerine bölünür | Ölçüm: modüller 0,63 s, kütüphanenin tamamı 1,04 s (`PERFORMANCE_REPORT.md` §2) |
| G13 | Kütüphane paneli bir kategorinin bütün parçalarını tek liste olarak çiziyordu (genişleme paketiyle en büyük kategori 716 parça); aynı parçanın iki kılıfı ayırt edilemiyordu | 184 alt grup, 60’lık sayfalar, kılıf etiketi; arama grup adına ve parça numarasına da bakar | `06`; ölçüm: `PERFORMANCE_REPORT.md` §3a |
| G14 | Yetenek göstergeleri “sembolü var ama bacak işlevleri doğrulanmadı” durumunu söyleyemiyordu; 3D göstergesinin “ölçüler denetlendi” açıklaması, ölçüleri üretici belgesiyle karşılaştırılmamış parçalarda yanlış anlaşılmaya açıktı | ŞEMA ve PCB göstergeleri bu durumda “kısmi” düzeyde ve açıklamalıdır; 3D açıklaması modelin üst verisiyle tutarlı olduğunu, ölçülerin üretici belgesiyle doğrulanmadığını söyler; ayrıntı kartında bildirim | `06`; `expansion-library` |
| G15 | Paketin görüntüleri 260 MB’ti (1.690 PNG) | 256 piksel WebP: 14,7 MB; modellere dokunulmadı | `PACKAGE.json` |
| G16 | Genel parçaların parça numarası yoktu; şemada değer olarak boş metin yazılırdı | Adın başındaki tip adı parça numarası olur (`CD4011B`, `74HC00`; üç yüzden fazla parça) | `expansion-eda` (değer metni) |
| G17 | Kendiliğinden çeyrek tur, butonu R ile döndüren var olan testi ve örnek proje betiğini geçersiz kıldı (önizleme zaten dönmüşken R onu yeniden çevirir) | Test ve betik kullanıcının artık yaptığı gibi R’siz yerleştirir; örnekler yeniden oluşturuldu | `07`, `09`, `10` |

### 7.5 Bilinçli kararlar

- **Hiçbir elektriksel değer uydurulmadı ve hiçbir doğrulama işareti yükseltilmedi.** Paket
  verilerini “inceleme bekliyor” diye teslim etti; ürün onları öyle gösterir.
- **Simülasyon modeli üretilmedi.** 1.690 parça için model yazmak, doğrulanmamış veriden davranış
  uydurmak olurdu; parçalar simülasyonda açıkça “model yok” olarak bildirilir.
- **Üretilmiş lehim deseni “üretime hazır” sayılmaz.** Üretim raporu bu parçalarla “engellendi” der.
- **Çekirdek kütüphaneye dokunulmadı.** 100 bileşenin kaynak dosyaları (tanımlar, modeller,
  bağlama tablosu) değişmedi; yeniden oluşturulan örnek projelere gömülü yedi tanım 0.9.0 ile
  oluşturulmuş örneklerdekilerle karşılaştırıldı ve aynıdır.
- **Paket olduğu gibi alındı.** Modeller bayt düzeyinde aynıdır; paketin kaynak betikleri
  (GPL-3.0-or-later) çalışma alanına alınmadı ve dağıtılmaz.

### 7.6 Yapılmayanlar

- Paketin teknik verileri üretici belgeleriyle karşılaştırılmadı; lehim desenleri bir üretici
  çizimiyle doğrulanmadı.
- Simülasyon modeli, parçaya özel sembol ve breadboard için bacak bükme (TO-92) eklenmedi.
- Kurulum programı çalıştırılmadı. (Depoya işleme ve gönderme: §6.)

## 8. 3D görünüm: kablolar ve bileşenlerin görünüşü (5 Aralık 2026)

Sürüm numarası (0.10.0), proje biçimi, sözleşme ve elektriksel davranış aynıdır; değişen yalnızca 3D
Tasarım çalışma alanının çizimidir. Kullanıcıya görünen sonuç `RELEASE_NOTES.md` başındadır.

### 8.1 Sorun ve yapılan iş

1. **Kablo, bağlı olduğu parçanın içinden geçiyordu.** Motor, kelepçeli bir kablo ucunu pinin
   tanımdaki yönünün tersine çıkarıyordu; bu yön kontağın nasıl monte edildiğidir, hangi yönün boş
   olduğu değil. 9 V pilin kutupları yukarı bakar: kablo ters yöne, pilin içine doğru çıkıp yan
   yüzünden görünüyordu.
   Artık uç, gövdeden en kısa yoldan çıkan yöne açılır; yol yine de gövdeyi kesecekse kablo gövdenin
   kenarından bir kılavuz noktasıyla dolaştırılır ve tezgâhın altına inmez.
2. **Kontağın türü modelden okunur.** Kütüphane modellerinin pin çapası düğümleri kontağın türünü
   taşır (`nl_connector`, genişleme paketinde `notreda_kind`). Motor bunu okur ve kablonun ucuna uygun
   başlığı çizer: 9 V pilde çıtçıt başlığı, 4 mm klemens ve yuvalarda banana fiş. Başlıklar çizimdir;
   proje verisinde ve bağlantıda karşılıkları yoktur. Bilgi modelden geldiği için eski projelerde de çalışır.
3. **Malzemeler.** Modeller düz renkli glTF malzemeleri taşır. Motor, iki kütüphanenin tutarlı
   malzeme adlarına bakarak her birine temsil ettiği şeyin görünüşünü verir (metaller yansıtır, siyah
   plastik kapkara değildir, mercek ve cam parlaktır, cam sigorta saydamdır).
4. **Işık.** Hazır oda ortamı yerine elle kurulmuş küçük bir stüdyo (üç ışık kutusu) yansıma ve
   dolgu ışığı verir; gölgeler yumuşatıldı. Kütüphanedeki 3D önizleme aynı ışığı ve malzemeleri kullanır.
5. **Yuvarlak yüzeylerdeki dikişler.** 54 modelde yuvarlak bir yüzey parçalardan kurulmuş ya da yüz
   yüz gölgelendirilmişti (LED kubbesi ile silindiri, toroidin iki yarısı, basamaklı köşeler). Model
   yüklenirken bu dikişlerde yüzey normalleri birleştirilir; noktalar yerinde kalır. Tek sığ komşusu
   olan düz yüzler (entegre gövdelerinin ayırma çizgisi) ve yüzeyli mercek olduğu gibi bırakılır.
6. **Ölçüm.** Performans ölçümleri yeni çizimle yinelendi; kare hızı değişmedi. Ölçüm betiği bundan
   böyle her dönüşü üç kez ölçüp ortancasını verir (`KNOWN_LIMITATIONS.md` §7).

### 8.2 Değişen ve eklenen dosyalar

Satır sayıları `git diff --numstat` çıktısıdır (`147de69` ile karşılaştırma); yeni dosyalarda toplam satır.

| Yer | Dosya | Değişiklik | Neden |
| --- | --- | --- | --- |
| PC 2 | `packages/engine3d/src/wires/wireExit.ts` | yeni, 273 satır | Kelepçeli ucun çıkış yönü, gövdeyi kesen yolun saptanması, kenardan dolaştıran kılavuz noktası |
| PC 2 | `packages/engine3d/src/wires/WireSceneManager.ts` | +477 −18 | Çıkış yönünün ve kılavuz noktalarının uygulanması; pil başlığı ve banana fiş (örneklemeli çizim); kablonun tezgâha batmaması |
| PC 2 | `packages/engine3d/src/wires/wirePath.ts`, `wireStyle.ts` | +58 −11, +37 −0 | Rota noktası sayılmayan kılavuz noktaları; başlık ve fiş ölçüleri, kontak türünden başlık seçimi |
| PC 2 | `packages/engine3d/src/assets/materialRefinement.ts` | yeni, 182 satır | Malzeme adından görünüş |
| PC 2 | `packages/engine3d/src/assets/shadingRefinement.ts` | yeni, 418 satır | Yuvarlak yüzeylerdeki dikişlerde normallerin birleştirilmesi |
| PC 2 | `packages/engine3d/src/assets/AssetManager.ts`, `MaterialLibrary.ts` | +73 −3, +24 −2 | Kontak türünün çapa düğümünden okunması; malzeme ve geometri adımlarının çağrılması (`refineMaterial`, `refineGeometry` seçenekleri); kaplamalı malzemelerin paylaşılması |
| PC 2 | `packages/engine3d/src/rendering/StudioEnvironment.ts`, `LabEnvironment.ts` | yeni 98 satır, +34 −8 | Stüdyo ortamı; ışık değerleri (`STUDIO_LIGHTING`) |
| PC 2 | `packages/engine3d/src/engine/SceneController.ts`, `src/index.ts` | +11 −1, +6 −0 | Model yüklenince ilgili kabloların yeniden kurulması; dışa aktarımlar |
| PC 2 | `packages/engine3d/tests/wires/wire.test.ts`, `tests/assets/materialRefinement.test.ts`, `tests/assets/shadingRefinement.test.ts` | +318 −3, yeni 149 ve 320 satır | 31 yeni birim testi (motor: 432 → 463) |
| Uygulama | `apps/desktop/src/renderer/shell/ModelPreview.tsx` | +25 −8 | Kütüphane önizlemesi tezgâhla aynı ışık, malzeme ve gölgelendirmeyle |
| Uygulama | `apps/desktop/src/renderer/app/e2eProbe.ts` | +2 −0 | Test derlemesinde motora erişim (kablo yolunun ölçülmesi için); ürün derlemesinde yoktur |
| Testler | `tests/integration/wire-terminals.test.ts`, `tests/integration/shading-seams.test.ts` | yeni, 182 ve 174 satır | Gerçek modellerle: kablo hiçbir konumda pilin, güç kaynağının, ölçü aletinin içinden geçmez; dikişler 1.790 modelin tamamında |
| Testler | `tests/e2e/product/14-wire-terminals.test.mjs`, `10-bench-editing.test.mjs` | yeni 123 satır, +12 −1 | Çalışan uygulamada pil başlığı ve kablo yolu; kablo seçme testi çizilen kablonun ortasına tıklar |
| Betikler | `scripts/run-benchmarks.mjs`, `scripts/generate-reports.mjs` | +20 −2, +4 −3 | Kare hızı: üç dönüşün ortancası ve aralığı |

Model dosyaları (GLB), tanımlar, sözleşme, çekirdek, simülasyon ve şematik / PCB modülleri değişmedi.

### 8.3 Doğrulama

- Otomatik testler: 1.796 / 1.796 (130 dosya); bu çalışmayla 38 test eklendi (31 birim, 6 entegrasyon, 1 uçtan uca).
- 1.790 bileşenin her biri uygulamanın içinde, önceki ve yeni çizimle ayrı ayrı çizdirildi. Yeni
  resimler birbirine benzeyenler gruplanarak (462 farklı biçim) gözden geçirildi; son derlemenin
  resimlerinin 1.743’ü gözden geçirilenlerle piksel piksel aynıdır, dikişleri giderilen modellere ait
  47’si önceki hâliyle yan yana incelendi. Eski çizimle karşılaştırma seçilmiş örneklerle yapıldı
  (`docs/screenshots/gorunum-once-sonra-*.png` bunlardan derlenmiştir).
- Kurulum programı ve taşınabilir arşiv yeniden üretildi, paketlenmiş uygulama çalıştırılarak doğrulandı.

### 8.4 Yapılmayanlar

- Modellere ayrıntı eklenmedi; görünüş malzeme adından ve ışıktan gelir. Yalın modeller yalın kalır.
- Bu ilk adımda bağlı olmayan parçalardan kaçınma yoktu; aşağıdaki §9 ile eklendi.
- 3D PCB görünümüne dokunulmadı.
- Değişiklikler git deposuna işlenmedi.

## 9. Jumper – ara gövde çakışması

- **Hata:** bağlı olmadığı multimetre esnek kabloyu kesiyordu; o parça taşınınca kablo kirli
  sayılmadığından görünüm de düzelmiyordu. Eski uygulamada aynı motor ve ölçü aletiyle yeniden üretildi.
- **Düzeltme:** `packages/engine3d/src/wires/wireObstacles.ts` ve `WireSceneManager`, döndürülmüş
  gövde kutularına karşı bütün çizgi parçalarını yalıtım yarıçapıyla sınar. Yalnızca engellenen
  aralık değiştirilir. Kılavuz noktaları görseldir; çekirdek ağına hiçbir komut gönderilmez.
  Bir parça üstünde kalan serbest uç veya elle konulan nokta yüzeyde durur. Sabit elektrik uçları
  yerinde kalır. Dönüş, sürükleme önizlemesi, geri alma ve sahneden çıkarma aynı yolu günceller.
- **Doğrulama:** `packages/engine3d/tests/wires/obstacles.test.ts` ince gövdeler, yalıtım çapı,
  ardışık ve döndürülmüş engeller, üç kalite kademesi, serbest uç, rota tutamakları ve kapalı
  kontağı sınar. `tests/e2e/product/15-wire-obstacles.test.mjs` gerçek motor, DT830B ve
  breadboard ile önce temel yolu ölçer; ölçü aletini araya koyar, döndürür, uzaklaştırır,
  fareyle ikinci kabloyu çizer ve aleti kaldırır. Önizleme ve kalıcı yalıtım üçgenlerini ayrıca sınar.
- **Sınır:** gövde zarfı kullanılır, ayrıntılı ağ üçgenlerine karşı mekanik çözüm yapılmaz;
  esnek kablolar birbirinden kaçmaz. Baskı devre bakır yönlendirmesi değişmedi.

## 10. Öğrenci gözüyle tarama (5–6 Aralık 2026)

Uygulama, hazır örnek projeler kullanılmadan, bir öğrencinin yapacağı gibi baştan sona kullanıldı:
boş tezgâh → parçalar → kablolar → simülasyon → şema → kart → üretim dosyaları. Her adımın ekran
görüntüsü alınıp gözden geçirildi; bulunan sorunlar tek tek giderildi ve çoğu için test yazıldı.
Sürüm numarası (0.10.0), proje biçimi ve sözleşme aynıdır. Kullanıcıya görünen sonuç
`RELEASE_NOTES.md` başındadır; sınırlar `KNOWN_LIMITATIONS.md` §4–§6.

### 10.1 Bulunan ve giderilen sorunlar

| # | Sorun | Çözüm | Doğrulama |
| --- | --- | --- | --- |
| T1 | Kütüphane araması Türkçe harfe duyarlıydı (“direnc” sonuç vermiyordu) ve alfabetik sıralıyordu (“555” → 2N5551, “pil” → pil koruma entegreleri) | Harf katlama ve ilgi puanı: adın tam sözcüğü, başı, parça numarası, etiketler; gündelik parça öne | `tests/unit/library-search` (bütün kütüphaneyle); `06` |
| T2 | Kütüphane satırlarında adlar ~16 karakterde kesiliyor, kılıf etiketi düğmelerin üstüne taşıyordu; şematikteki bileşen listesi alfabetikti | Satır yerleşimi; şematik listesi en iyi eşleşmeyi ve gündelik parçayı öne alır | paket/pcb-schematic (`libraries`); satır yerleşimi ekran görüntüleriyle gözden geçirildi |
| T3 | Otomatik şema çizimi tek sıra semboller ve iç içe dolanan hatlardı; açıldığında okunmuyordu | Yeni yerleşim: kaynaktan başlayan sütunlar, paralel kollar, bağlantı noktaları, gövdelerden kaçınan ızgara yönlendirmesi; büyük devrelerde sıra paketleme ve sayfa genişletme | `tests/integration/schematic-auto-draw` (6–401 sembol); `16` |
| T4 | Büyük devrede (≈300+ sembol) çizim belgenin koordinat sınırını aşıyor, şematik açılmıyordu | Sayfa genişletilir, hatlar sınırın içinde tutulur | aynı test (401 sembol) |
| T5 | Mevcut çizime eklenen sembol bir hattın üstüne konabiliyordu; referans ve değer yazıları dikey pin hatlarının üstüne biniyordu; uyarı işareti sembolü örtüyordu | Hatlar da dolu sayılır; yazılar yana alınır; uyarı halka, hata dolu daire | `schematic-auto-draw` (mevcut çizime ekleme); yazılar ve işaretler ekran görüntüleriyle gözden geçirildi |
| T6 | Parametreler SI ön eksiz ve noktalıydı (“0.0001 F”, “2.5 mm”, “Alan 2000.0 mm²”); LED rengi onaltılık koddu | `ui/format.ts`: ondalık virgül, SI ön eki, renk adı; ad içindeki sayılar da | paket/pcb-schematic (`format`); `07` |
| T7 | Başka ağın adını taşıyan etiket sessizce yanlış adı gösteriyordu | Düzenleme reddedilir (`NET_NAME_TAKEN`), ileti gösterilir | `tests/integration/schematic-labels` |
| T8 | Şematikten eklenen parça tezgâhta breadboard’un içine konuyordu; yeni sayfa eklenince “Sayfalar” paneli kapalı kalıyordu | Boş bir yere konur; panel açılır | Öğrenci oturumunun ekran görüntüleriyle (otomatik testi yok) |
| T9 | Ayak izi kararı sağ panelin en altındaydı; kart dışı parça için ne seçileceği söylenmiyordu, liste bütün ayak izlerini sunuyordu | Öneri (`recommended`): kaynak / motor → vidalı klemens, diğerleri → pin başlığı; bildirimde “Önerileni Ata”; rozet “N karar bekliyor”; listede yalnızca bağlantı elemanları | paket/pcb-schematic (`syncDecisions`); `07`, `16` |
| T10 | Aktarılan ayak izleri kartın altında bekliyordu; her biri elle sürüklenmeliydi | “Otomatik Yerleştir” (`pcb/autoPlace.ts`): bağlantı sırasıyla açgözlü yerleşim, 1,27 mm ızgara, 2,54 mm aralık; dikdörtgen kart 5 mm adımlarla büyür ve kırpılır; kilitli / yolu bağlı ayak izleri yerinde kalır | paket/pcb-schematic (`autoPlace`, 7 test: 11 örnek kart dahil); `tests/integration/pcb-auto-flow` (altı devre); `16` |
| T11 | LED içeren her kartın üretim raporu “Engellendi” idi: LED desenleri doğrulanmamıştı | Altı desen üretici çizimleriyle karşılaştırılıp doğrulandı (35 → 41 / 46): `led_5mm`, `led_3mm`, `seven_segment_0.56`, `arduino_uno_shield`, `arduino_nano_socket`, `esp32_devkitc_socket`; ölçüler düzeltildi | paket/pcb-schematic (`libraries`, referans ölçü dosyası `tests/fixtures/package-reference.json`) |
| T12 | Çekirdek kütüphanenin 44 parçası karta aktarılamıyordu | 17 parça mevcut desenlere bağlandı (49 → 66 / 93); farklar bağlamada yazılı | `tests/unit/capabilities`; `tests/accuracy/model-placement` (66 bağlı, 65 hizalı) |
| T13 | Üretim raporunda “Doğrulanmamış ayak izleri” iki kez çıkıyor, hangi parçanın engellediği yazmıyordu | Tek başlık; desen ve parça adıyla | paket/pcb-schematic (`export`) |
| T14 | 3D PCB’de klemens ve pin başlığı dev siyah kutulardı | `terminal_block` ve `header` gövde biçimleri | paket/pcb-schematic (`viewer3d`) |
| T15 | Referans yazısı (“Q1”) TO-92 serigrafisinin yayına biniyordu; üretilmiş 160 desende serigrafiyle çakışabiliyordu | Yazı, ayak izinin en üstteki çiziminin (avlu ya da serigrafi) üzerine konur | paket/pcb-schematic (`pcb`: 46 desen); `tests/integration/expansion-eda` (389 desen) |
| T16 | Simülasyon tezgâhında sığmayan sekmeler kesiliyor, sonuç tabloları yatay kaydırma çubuğu çıkarıyor, analiz seçim kutusu etiketinin yanında sıkışıyordu; 3D görünüm ile tezgâh arasındaki oran sabitti | Sekme şeridi okları; sürüklenen ayırıcı; dar tezgâhta alt alta tablolar; etiket üstte | `17` |
| T17 | Başarısız bir çalışmanın nedeni yalnızca alt paneldeydi; ileti “Simülasyon başarısız” demekle yetiniyordu | Neden tezgâhta kırmızı şeritte; iletiler nedeniyle | `17` |
| T18 | Boş tezgâh hiçbir şey söylemiyordu; Düzenle menüsünde çoğaltma ve döndürme yoktu; çoğaltılan parça breadboard’un yanına serbest düşüyordu; kısayol listesi tek ve eksikti | Başlangıç notu; Düzenle menüsü; kopya sıradaki boş deliklere oturur; gruplu kısayol listesi | `18`; paket/engine3d (`engine`) |
| T19 | Elle çevrilen görünümde “İzometrik” düğmesi seçili kalıyordu; özellik etiketleri kesiliyordu; sürükleme etiketi noktalıydı | Vurgu kalkar; etiketler iki satıra sarar; ondalık virgül | `18` (görünüm vurgusu); diğerleri ekran görüntüleriyle gözden geçirildi |
| T20 | Uyumlu bir desene bağlı parçada farkın ne olduğu yalnızca `COMPONENT_SUPPORT_MATRIX.json` içindeydi | Ayrıntı kartı bağlamanın notunu yazar | `06` |
| T21 | Otomatik şema çizimi rastgele kimliklere bağlıydı: eşit boyuttaki ağların çizim sırası ağ kimliğine, bir ağın pinlerinin sırası bileşen kimliğine göreydi. Aynı devre (sekiz LED) dört kurulumdan birinde ters sırada çiziliyordu; son doğrulamada bir test bu yüzden bir kez başarısız oldu | Çizim, ağları ve pinleri projedeki sıralarıyla okur (`reconcile.ts`: `drawingNets`, `routingOrder`) | `schematic-auto-draw` (aynı devre sekiz kez kurulur, çizimler aynı); `pcb-auto-flow` (altı devrenin kartı beş kurulumda aynı) |

Test kısaltmaları: iki haneli sayılar `tests/e2e/product/NN-*.test.mjs` dosyalarıdır.

### 10.2 Değişen ve eklenen dosyalar (başlıcaları)

| Yer | Dosya | Değişiklik | Neden |
| --- | --- | --- | --- |
| PC 5 | `packages/pcb-schematic/src/pcb/autoPlace.ts` | yeni, 642 satır | Otomatik yerleşim (T10) |
| PC 5 | `packages/pcb-schematic/src/pcb/sync.ts`, `src/ui/panels/SyncPanel.tsx`, `src/ui/workspaces/PcbWorkspace.tsx` | değişti | Ayak izi önerisi, karar paneli, araç çubuğu düğmesi (T9, T10) |
| PC 5 | `packages/pcb-schematic/src/pcb/silk.ts` | değişti | Referans yazısının yeri (T15) |
| PC 5 | `packages/pcb-schematic/src/ui/format.ts` | yeni, 58 satır | Sayı ve değer yazımı (T6) |
| PC 5 | `packages/pcb-schematic/src/footprints/library.ts`, `builders.ts`, `types.ts`; `contracts/footprint.schema.json` | değişti | Doğrulanan altı desen, yeni gövde biçimleri (T11, T14) |
| PC 5 | `packages/pcb-schematic/src/viewer3d/buildPcbScene.ts` | değişti | Klemens ve pin başlığı gövdeleri (T14) |
| PC 5 | `packages/pcb-schematic/examples/*/manufacturing/*` | yeniden üretildi | 11 örneğin serigrafi dosyaları (referans yazısının yeri) ve raporları |
| PC 3 | `packages/components/src/bindings/componentBindings.ts` | +81 satır | 17 yeni ayak izi bağlaması (T12) |
| PC 2 | `packages/engine3d/src/interaction/InteractionController.ts` | değişti | Kopyanın boş deliklere oturması, adımla döndürme (T18) |
| Uygulama | `apps/desktop/src/integration/eda/autoDraw.ts` | yeni, 895 satır | Otomatik şema çizimi (T3–T5) |
| Uygulama | `apps/desktop/src/integration/eda/reconcile.ts`, `surface.tsx` | değişti | Çizimin uygulanması; karar / aktarma / yerleşim bildirimleri (T3, T9, T10) |
| Uygulama | `apps/desktop/src/integration/components/librarySearch.ts`; `renderer/shell/LeftPanel.tsx` | yeni 117 satır; değişti | Arama (T1, T2), bağlama notları (T20) |
| Uygulama | `apps/desktop/src/integration/simulation/workbench/Workbench.tsx`, `workbench.css`; `renderer/shell/Workspace.tsx` | değişti | Sekme şeridi, tablolar, ayırıcı, başarısızlık şeridi (T16, T17) |
| Uygulama | `apps/desktop/src/renderer/dialogs/HelpDialog.tsx`, `app/actions.ts`, `shell/TitleBar.tsx`, `shell/Viewport3D.tsx` | değişti | Kısayol listesi, Düzenle menüsü, boş tezgâh notu (T18, T19) |
| Testler | `tests/integration/pcb-auto-flow.test.ts`, `schematic-auto-draw.test.ts`; `tests/unit/library-search.test.ts` | yeni, 266, 371 ve 91 satır | T10, T3, T1 |
| Testler | `tests/e2e/product/16-scratch-to-board`, `17-workbench-layout`, `18-bench-extras` | yeni, 234, 138 ve 139 satır | Boş tezgâhtan karta; tezgâh yerleşimi; tezgâh ekleri |
| Testler | `packages/pcb-schematic/tests/autoPlace.test.ts`, `syncDecisions.test.ts`, `format.test.ts` | yeni, 250, 65 ve 63 satır | T10, T9, T6 |

Çekirdek (`packages/core`) yalnızca yerel metinlerde, simülasyon motoru hiç değişmedi; model
dosyaları (GLB) ve proje sözleşmesi aynıdır.

### 10.3 Doğrulama

- Altı devre (transistörlü anahtar, NE555, iki transistörlü flaşör, sekiz LED, eviren yükselteç,
  Arduino Uno trafik ışığı) boş projeden kurulup yalnızca otomatik adımlarla götürüldü: altısı da
  tam yönlendi, kural denetimi bulgu vermedi, üretim dosyaları bağımsız ayrıştırıcılardan geçti.
  Beşinin raporu “İncelenmedi”, trafik ışığınınki (doğrulanmamış 12 mm buzzer deseni) “Engellendi”dir.
- Aynı akış çalışan uygulamada fareyle yinelendi (`16-scratch-to-board`) ve ayrıca beş devre için
  elle izlenen oturumlarla ekran görüntüleri alınarak gözden geçirildi.
- Otomatik testler: 1.868 / 1.868 (141 dosya); bu çalışmayla 61 test eklendi (şematik / PCB modülünde 23,
  modüller arasında 23, 3D motorunda 1, uçtan uca 14). Ayrıntı ve dağıtım dosyalarının özetleri: `TEST_REPORT.md`.
- Kurulum programı ve taşınabilir arşiv yeniden üretildi; paketlenmiş uygulama ve açılmış arşiv
  çalıştırılarak doğrulandı (`npm run verify:release`).

### 10.4 Yapılmayanlar

- Çekirdek kütüphanenin 27 parçasına (potansiyometre, trimpot, röle, kodlayıcı, köprü doğrultucu,
  bobinler, yedi geliştirme kartı…) kendi ayak izleri çizilmedi; bunlar bağlantı elemanıyla aktarılır.
- Beş yerleşik desen (`bluepill_socket`, `buzzer_12mm_p7.6`, `led_0805`, `radial_p5.08`, `soic16`)
  doğrulanmadı.
- Otomatik yerleşim ve otomatik şema çizimi sezgiseldir; en iyi sonucu aramaz.
- Sağ tık bağlam menüsü eklenmedi (sağ tuş görünümü döndürür).
- Değişiklikler git deposuna işlenmedi ve gönderilmedi.
