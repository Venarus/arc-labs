# COMPLETION_REPORT — NOTREDA Labs PC 1/5: Çekirdek Uygulama

Tarih: 02.12.2026 · Modül: `@notreda/core` 0.1.0 · Sözleşme sürümü: 1.0.0 · Klasör: `NOTREDA_LABS_PC01`

## 1. Durum özeti

Çekirdek uygulama, diğer dört modül olmadan **derlenir, paketlenir ve çalışır**. Bu oturumda
gerçekten çalıştırılan denetimlerin sonucu:

| | |
| --- | --- |
| TypeScript `strict` tip denetimi | 0 hata |
| Birim / bütünleşim testleri | 150 / 150 geçti |
| Uçtan uca testler (gerçek Electron uygulaması) | 44 / 44 geçti |
| Şema doğrulayıcı fark testi | 9.390 mutantta Ajv ile 0 uyuşmazlık |
| Paketleme | `release\win-unpacked\NOTREDA Labs.exe` ve NSIS kurulum dosyası üretildi; paketlenmiş uygulama açıldı |

Bu bilgisayarda **yoktur ve taklit edilmemiştir**: 3D motoru (PC 2), bileşen kütüphanesi (PC 3),
simülasyon motoru (PC 4), şematik/PCB düzenleyicileri (PC 5). Bu modüllere bağlı her işlev
arayüzde açıkça "kullanılamıyor / yüklü değil" olarak gösterilir. Nihai entegrasyon, görev
tanımı gereği, o klasörler teslim edilene kadar **yapılmamıştır**.

Ayrıntılı kanıtlar: [TEST_REPORT.md](TEST_REPORT.md) · ölçümler: [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

## 2. Tamamlanan özellikler

### 2.1 Masaüstü uygulaması ve arayüz

| Gereksinim | Durum | Not |
| --- | --- | --- |
| Electron + React + TypeScript (`strict`) + Vite + npm | ✔ | Electron 45.6.0, React 19.3.1, TypeScript 7.0.2, Vite 8.4.1 |
| Türkçe varsayılan arayüz | ✔ | Türkçe ve İngilizce kataloglar; dil ayarlardan anında değişir; eksik anahtar derleme hatasıdır |
| Karşılama ekranı | ✔ | Yeni Proje, Proje Aç, Son Projeler, Örnek Devreler, Ayarlar, Yardım, modül durumu |
| Üst gezinme çubuğu | ✔ | Dosya, Düzenle, Görünüm, Araçlar, Yardım (özel başlık çubuğuna gömülü, klavyeyle gezilebilir menüler) |
| Çalışma alanı sekmeleri | ✔ | 3D Tasarım, Şematik, Simülasyon, PCB Tasarımı, 3D PCB (`Ctrl+1…5`) |
| Kaydet / Geri Al / Yinele / Başlat / Duraklat / Durdur | ✔ | Simülasyon denetimleri, `simulation.run` yeteneği etkin olana kadar devre dışıdır ve nedenini söyler |
| Sol bileşen paneli | ✔ | İstenen 14 kategori, arama, favoriler, küçük resim/açıklama desteği; ayrıca "Proje" sekmesinde bileşen/ağ/bağlantı ağacı. Kütüphane modülü yokken liste **boştur** ve bunu açıklar |
| Merkez 3D çalışma alanı kabı | ✔ | Teknik ızgara, görünüm yönleri (İzometrik/Üst/Ön/Sağ), yakınlaştır/uzaklaştır/sığdır, seçim ve taşıma/döndürme/kablo/kaydırma/yörünge araç düğmeleri, ızgara anahtarı, tam ekran kipi. Motor yokken 2D referans ızgarası ve bileşen konum işaretleri gösterilir |
| Sağ özellikler paneli | ✔ | Seçime duyarlı: proje, bileşen (ad, tür, elektriksel parametreler, konum, dönüş, pinler, bağlantılar), bağlantı, ağ. Daraltılabilir |
| Alt tanılama paneli | ✔ | Mesajlar, Hatalar, Uyarılar, Simülasyon Sonuçları; varsayılan olarak kapalı |
| Durum çubuğu | ✔ | Proje adı, kayıt durumu, etkin çalışma alanı, modül sayısı (`n/4`), simülasyon durumu, işletim sisteminden ölçülen bellek/CPU. FPS yalnızca bir motor bildirirse görünür |
| Ayarlar | ✔ | Dil, otomatik kaydetme (aç/kapa, aralık, proje dosyasını güncelle), `.bak` yedeği, geri alma sınırı, ızgara, performans göstergesi, donanım hızlandırma, GPU tercihi, varsayılanlara sıfırlama |
| Yardım | ✔ | Yardım içeriği, klavye kısayolları, Modül Yöneticisi, lisans bildirimleri, Hakkında (gerçek sürüm bilgileriyle) |
| Görsel kimlik | ✔ | Mat siyah/kömür yüzeyler, gümüş-beyaz tipografi, ince nötr kenarlıklar, tek ve ölçülü bir bakır vurgu tonu; özgün logo ve kategori piktogramları. Dekoratif degrade, neon, uzay arka planı, büyük kart yok |
| Duyarlı masaüstü yerleşimi | ✔ | En küçük pencere 1024 × 640; dar pencerede özellikler paneli çekilir, araç çubuğu etiketleri simgeye iner |

### 2.2 Proje yönetimi

| Gereksinim | Durum | Not |
| --- | --- | --- |
| Yeni proje, proje açma, Kaydet, Farklı Kaydet | ✔ | `.notreda` uzantısı; UTF-8 JSON, sabit anahtar sırası |
| Son projeler | ✔ | Ana süreçte tutulur; kaybolan dosyalar işaretlenir |
| Atomik kayıt | ✔ | Geçici dosya → `fsync` → geri okuyup SHA-256 karşılaştırma → isteğe bağlı `.bak` → `rename`. Başarısızlıkta asıl dosya değişmez |
| Otomatik kaydetme (yapılandırılabilir) | ✔ | 10–3600 s. Varsayılan: yalnızca kurtarma kopyası; isteğe bağlı olarak proje dosyasını da günceller |
| Otomatik kurtarma | ✔ | Temiz olmayan kapanıştan sonra açılışta önerilir; süreç öldürülerek sınandı |
| Geri al / yinele | ✔ | Komut tabanlı, sınırlı derinlik (10–1000), ardışık düzenlemelerin birleşmesi, doğru "kaydedilmemiş" durumu |
| Proje doğrulama | ✔ | JSON Schema + 28 bütünlük kuralı (sarkan başvuru, yinelenen kimlik, ağ/bağlantı tutarlılığı, parametre geçerliliği…); arayüzde web worker'da çalışır |
| Sürümlü serileştirme | ✔ | `schemaVersion` + geçiş (migration) kayıt defteri; daha yeni sürümler reddedilir |
| İçe / dışa aktarma altyapısı | ✔ | Kayıt defteri + üç yerleşik biçim: NOTREDA JSON (içe/dışa), nötr netlist JSON, malzeme listesi CSV. Modüller biçim ekleyebilir |
| Bozuk dosyaların güvenli ele alınması | ✔ | Dosyaya dokunulmaz, açık proje korunur, Türkçe açıklama + hata kodu + teknik ayrıntı |
| Taşınabilirlik | ✔ | Belgede mutlak yol/kullanıcı/makine bilgisi yok; kullanılan bileşen tanımları belgeye gömülür |
| Dosya ilişkilendirmesi ve tek örnek | ✔ (kısmen sınandı) | Komut satırından ve ikinci örnekten dosya açma sınandı; Gezgin ilişkilendirmesi kurulum gerektirir, sınanmadı |

### 2.3 Paylaşılan veri sözleşmesi

- 12 varlığın tamamı TypeScript arayüzü **ve** JSON Schema (draft 2020-12) olarak tanımlıdır:
  `Project`, `ComponentDefinition`, `ComponentInstance`, `PinDefinition`, `PinReference`, `Net`,
  `Wire`, `Transform3D`, `SimulationRequest`, `SimulationResult`, `SchematicDocument`, `PcbDocument`.
- Tek kaynak `src/shared/contract/`; `contracts/` klasörü bundan üretilir ve eşitliği testle korunur.
- Tek yetkili bağlantı modeli: her bağlantı `{ componentId, pinId }` çiftleriyle ifade edilir;
  ağlar bağlantı grafiğinin bağlı bileşenleridir. Koordinatlardan bağlantı türetilmez.
- Birim ve eksen kuralları (sağ el, +Y yukarı, mm, derece, SI, GLB metre → mm) belgelenmiş ve
  şemada kısıtlanmıştır. Ayrıntı: [SHARED_CONTRACT.md](SHARED_CONTRACT.md).

### 2.4 Modül entegrasyon altyapısı

- Dört modül için tipli arayüzler (`src/integration/moduleApis.ts`) ve 19 yetenek tanımı.
- Kayıt defteri: manifest ve sözleşme uyumluluğu denetimi, yaşam döngüsü
  (`kayıtlı → etkinleşiyor → etkin | başarısız | uyumsuz | devre dışı`), 15 s etkinleştirme zaman
  aşımı, yeteneklerin gerektirdiği API işlevlerinin denetimi.
- Hata yalıtımı: modüle yapılan her çağrı korumalıdır; modül görünümleri ayrı `ErrorBoundary`
  içindedir; modülden gelen veriler sözleşmeye karşı doğrulanır.
- Adaptör sınırı: `src/integration/adapters/<modül>.adapter.ts` dosyası eklemek yeterlidir;
  derleme zamanında keşfedilir, tembel yüklenir. Çekirdek hiçbir modül paketini içe aktarmaz.
- Arayüz, yetenek bildirildiği anda kendiliğinden açılır (kütüphane listesi, simülasyon
  düğmeleri, çalışma alanı görünümleri, durum çubuğu); bu davranış test ikizleriyle sınanmıştır.
- Ayrıntı ve beklenen dışa aktarımlar: [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md).

### 2.5 Güvenlik, gizlilik, hata yönetimi

- `contextIsolation`, `sandbox`, `nodeIntegration: false`; tek ve dar bir köprü (`window.notreda`).
- 29 IPC kanalının tümü (23 istek, 6 bildirim) gönderici ve yük doğrulaması yapar; arayüz dosya
  yolu gönderemez (opak tutamaçlar).
- Katı CSP, özel `notreda://` protokolü (yol kaçışı engelli), gezinme/yeni pencere/izin engeli,
  uygulama dışına giden **her** ağ isteğinin iptali.
- Telemetri, otomatik güncelleme, çökme raporu gönderimi yok; normal kullanım internet gerektirmez.
- Uygulama yalnızca kendi veri klasörüne yazar; veri klasörü yönlendirildiğinde standart profil
  klasörü oluşturulmaz.
- Yapılandırılmış hata kodları, bölge bazlı `ErrorBoundary`, dönen yerel günlük dosyası (ev dizini maskelenir).
- Paketlenmiş yürütülebilir dosyada Electron sigortaları sıkılaştırılmıştır.
- Ayrıntı: [docs/SECURITY.md](docs/SECURITY.md).

### 2.6 Paketleme altyapısı

- `npm run pack` → `release\win-unpacked`; `npm run dist` → kullanıcı başına NSIS kurulum dosyası (x64).
- Paket yalnızca Vite çıktısını içerir (`app.asar` ≈ 841,8 KB); `node_modules` ve kaynak haritası girmez.
- Electron çalışma zamanı yeniden indirilmez; npm'in kurduğu kopya paketlenir (`electronDist`).
  NSIS araçları ilk `npm run dist` sırasında bir kez indirilir; sonraki paketlemeler ağ gerektirmez
  (son iki paketleme günlüğünde indirme yoktur).
- `afterPack` kancası Electron'un örnek uygulamasını paketten çıkarır.
- Paketleme öncesi kilit denetimi: önceki paket kullanımdaysa hiçbir şey silinmeden durur.

## 3. Tamamlanmayan veya kapsam dışında kalan işler

| Konu | Durum | Açıklama |
| --- | --- | --- |
| 3D motoru, bileşen kütüphanesi, simülasyon, şematik/PCB | Yok (başka bilgisayarların işi) | Sahte uygulama yazılmadı. İlgili alanlar "kullanılamıyor" bildirimi gösterir |
| Nihai entegrasyon | Yapılmadı (talimat gereği) | PC 2–5 klasörleri geldiğinde [§10](#10-gereken-entegrasyon-adımları) izlenecek |
| Arayüzden bileşen ekleme | Kütüphane modülüne bağlı | Kütüphane boş olduğu için yeni projeye bileşen eklenemez; ekleme komutu ve düğmesi hazırdır ve test ikiziyle sınanmıştır |
| Arayüzden kablo çekme / bağlantı kurma | 3D motoruna ve şematik düzenleyiciye bağlı | Bağlantı komutları (`connectivity/*`) çekirdekte vardır ve sınanmıştır; çekirdek arayüzü yalnızca bağlantı **silmeyi** sunar |
| Tasarım kuralı denetimi (`pcb.drc`) | Arayüze bağlanmadı | API tanımlı (`runDesignRuleCheck`); çağrı ve sonuç gösterimi entegrasyonda eklenecek |
| Bozuk projeleri otomatik onarma | Yok | Sorunlar listelenir; düzeltme kullanıcıya/modüllere bırakılmıştır |
| Çoklu seçim | Yok | Seçim tek nesnedir (bileşen, bağlantı veya ağ) |
| Kod imzalama | Yok | Sertifika yok; kurulum dosyası ve `.exe` imzasızdır |
| ESLint / kod kapsamı ölçümü | Yok | Statik denetim TypeScript `strict` ile sınırlıdır |

## 4. Bilinen sınırlamalar

1. **Modülsüz kullanım dardır.** Bugünkü hâliyle kullanıcı proje oluşturur/açar/kaydeder, örnek
   devreleri açar, ad/parametre/konum/dönüş düzenler, bileşen ve bağlantı siler, geri alır,
   doğrular, içe/dışa aktarır. Bileşen ekleme ve kablolama modüllerle gelecektir.
2. **Örnek devreler yalnızca veridir.** İki örneğin her birinde üç bileşen, üç ağ, üç bağlantı ve
   üç gömülü tanım vardır (toplam dört farklı `sample.*` tanımı). Bu tanımlar sözleşmeyi göstermek
   için yazılmış yer tutuculardır; 3D modeli, sembolü veya simülasyon modeli yoktur ve PC 3
   kütüphanesinin yerine geçmez.
3. **Referans ızgarası bir 3D motoru değildir.** 2D tuvalde ortografik ızgara, eksenler, ölçek
   çubuğu ve konum işaretleri çizer.
4. **Sözleşme tek taraflı yazıldı.** Diğer dört geliştiriciyle iletişim olmadığından alan adları
   veya yapılar onların varsayımlarından farklı olabilir. Farklar adaptör dosyalarında
   dönüştürülmek üzere tasarlanmıştır; yapısal bir uyuşmazlık sözleşmenin 1.1.0'a yükseltilmesini
   gerektirebilir.
5. **Daha yeni şema sürümleri reddedilir.** Bilinmeyen alanları koruyarak "hoşgörülü" açma yoktur.
6. **Modüller arayüz sürecinde çalışır.** Hatalar yalıtılır, ancak süreç düzeyinde korumalı alan
   yoktur; modüller güvenilen proje bileşenleri olarak kabul edilir.
7. **Modül görünümleri çalışma alanı değişince kapatılır** (`dispose()`), geri dönülünce yeniden
   oluşturulur; arka planda canlı tutma (keep-alive) yoktur.
8. **Liste sanallaştırması yok.** Kütüphane paneli aynı anda en çok 400 satır çizer; daha fazlası
   için arama/filtre gerekir. Simülasyon sonuçlarında ilk 24 ağ, ağ özelliklerinde ilk 200 pin gösterilir.
9. **Izgara görünürlüğü uygulama ayarıdır**; proje dosyasındaki `settings.grid.visible` alanı
   modüller için saklanır ama çekirdek arayüzü onu değil uygulama ayarını kullanır.
10. **İmzasız ikililer.** Windows SmartScreen kurulumda uyarı gösterebilir.
11. **Sınanmayanlar:** kurulum dosyasının çalıştırılması, işletim sistemi düzeyinde tam ekran,
    yerel dosya pencereleri, Windows 11, farklı ekran ölçekleri, gerçek modüller. Tam liste:
    [TEST_REPORT.md §8](TEST_REPORT.md#8-çalıştırılmayan-sınamalar-ve-nedenleri).
12. **`release\win-unpacked\resources\default_app.asar`.** Bu 110 KB'lık Electron örnek dosyası
    paketleme kancasıyla artık kaldırılıyor ve kurulum dosyasında **yoktur**; ancak bu oturumda
    klasördeki kopya başka bir program tarafından açık tutulduğu için silinemedi. Zararsızdır
    (uygulama yalnızca `app.asar` yükler) ve bir sonraki `npm run pack` / `npm run dist` ile kaybolur.

## 5. Oluşturulan dosyalar

Kaynak teslimatı **209 dosyadır** (üretilen/indirilen `node_modules/`, `dist/`, `dist-e2e/`,
`release/`, `.tools/`, `.userdata/` hariç). Uygulama kaynağı 95 dosyada 15.762 satır,
test kodu 17 dosyada 3.598 satırdır.

| Klasör | Dosya | Satır | İçerik |
| --- | --- | --- | --- |
| `(kök)` | 25 | 7.685 | Paket bildirimi, kilit dosyası, TypeScript/Vite/Vitest/electron-builder yapılandırmaları, yedi teslim belgesi |
| `src/main` | 15 | 1.880 | Electron ana süreci: önyükleme, pencere, güvenlik, protokol, IPC, dosya servisleri |
| `src/preload` | 1 | 72 | `contextBridge` köprüsü (`window.notreda`) |
| `src/renderer` | 37 | 5.371 | React arayüzü: kabuk, paneller, pencereler, denetimler, uygulama denetleyicileri, web worker |
| `src/core` | 15 | 2.340 | Çerçeveden bağımsız mantık: doğrulama, bağlantı modeli, komutlar, geçmiş, serileştirme, aktarım, SI, i18n, depo |
| `src/shared` | 7 | 1.615 | Veri sözleşmesi (tipler + şemalar), IPC tipleri, ayarlar, hata kodları |
| `src/integration` | 8 | 866 | Modül arayüzleri, yetenekler, kayıt defteri, yükleyici, adaptör sınırı ve şablonu |
| `src/locales` | 3 | 1.172 | Türkçe (varsayılan) ve İngilizce kataloglar |
| `src/styles` | 10 | 2.470 | Tasarım belirteçleri ve stil dosyaları |
| `src` | 1 | 29 | `src/index.ts` — `@notreda/core` genel giriş noktası |
| `assets/icons` | 3 | 6 | Özgün uygulama simgesi ve logo |
| `assets/samples` | 3 | 1.010 | İki örnek devre (yalnızca veri) ve dizin dosyası |
| `assets/licenses` | 1 | 371 | Dağıtılan bileşenlerin lisans metinleri (üretilir) |
| `contracts` | 1 | 41 | Sözleşme klasörü açıklaması |
| `contracts/schemas` | 13 | 5.661 | 12 varlık şeması + paket şeması (üretilir) |
| `contracts/typescript` | 2 | 561 | Sözleşme tiplerinin bağımsız kopyası (üretilir) |
| `contracts/examples` | 4 | 909 | Dört geçerli örnek belge |
| `module-assets` | 1 | 12 | Modül varlıkları için kök (entegrasyonda doldurulur) |
| `tests/unit` | 11 | 1.972 | Vitest birim/bütünleşim testleri ve yardımcıları |
| `tests/e2e` | 6 | 1.626 | Gerçek Electron üzerinde uçtan uca testler ve test düzeneği |
| `tests/results` | 5 | 223 | Son koşuların ham sonuçları |
| `docs` | 2 | 183 | Güvenlik ve performans belgeleri |
| `docs/screenshots` | 22 | — | Çalışan uygulamadan alınmış ekran görüntüleri |
| `scripts` | 13 | 619 | Derleme, geliştirme, test, sözleşme, lisans, ölçüm ve paketleme betikleri |
| **Toplam** | **209** | **36.694** | |

İstenen klasörlerin tümü vardır: `src/main`, `src/preload`, `src/renderer`, `src/core`, `src/shared`,
`src/integration`, `src/locales`, `src/styles`, `assets`, `contracts`, `tests`, `docs`, `scripts`.
İstenen kök dosyaların tümü vardır: `package.json`, `package-lock.json`, `README.md`,
`ARCHITECTURE.md`, `SHARED_CONTRACT.md`, `INTEGRATION_GUIDE.md`, `LICENSE_NOTICES.md`,
`TEST_REPORT.md`, `COMPLETION_REPORT.md`.

Üretilen çıktılar (kaynak teslimatının parçası değil, bu bilgisayarda hazır):

| Çıktı | Açıklama |
| --- | --- |
| `release\NOTREDA-Labs-Setup-0.1.0-x64.exe` | NSIS kurulum dosyası, 116,0 MB, imzasız, **çalıştırılmadı** |
| `release\win-unpacked\NOTREDA Labs.exe` | Paketlenmiş uygulama (kurulum gerektirmez), klasör 358,0 MB |
| `dist\` | Üretim derlemesi (ana süreç, preload, arayüz) ve `dist\lib` genel API paketi |
| `dist-e2e\` | Test kancalı derleme (yalnızca uçtan uca testler için) |

<details><summary>Tam dosya listesi (209 dosya)</summary>

```text
(kök)
  .editorconfig
  .gitignore
  .npmrc
  ARCHITECTURE.md
  COMPLETION_REPORT.md
  INTEGRATION_GUIDE.md
  LICENSE_NOTICES.md
  README.md
  SHARED_CONTRACT.md
  TEST_REPORT.md

assets/icons/
  icon.ico
  icon.png
  logo.svg

assets/licenses/
  THIRD_PARTY_NOTICES.txt

assets/samples/
  index.json
  led-resistor.notreda
  rc-lowpass.notreda

contracts/
  README.md

contracts/examples/
  component-definition.example.json
  project.example.json
  simulation-request.example.json
  simulation-result.example.json

contracts/schemas/
  component-definition.schema.json
  component-instance.schema.json
  net.schema.json
  notreda-contract.bundle.schema.json
  pcb-document.schema.json
  pin-definition.schema.json
  pin-reference.schema.json
  project.schema.json
  schematic-document.schema.json
  simulation-request.schema.json
  simulation-result.schema.json
  transform3d.schema.json
  wire.schema.json

contracts/typescript/
  types.ts
  version.ts

docs/
  PERFORMANCE.md
  SECURITY.md

docs/screenshots/
  00-canli-onizleme.png
  01-karsilama-ekrani.png
  02-yeni-proje-penceresi.png
  03-calisma-alani-bos-proje.png
  04-dosya-menusu.png
  05-sematik-modul-yok.png
  06-tanilama-paneli-acik.png
  07-tam-ekran-calisma-alani.png
  08-ayarlar.png
  09-modul-yoneticisi.png
  10-ornek-devre-bilesen-ozellikleri.png
  11-karsilama-son-projeler.png
  12-bozuk-dosya-hata-penceresi.png
  13-otomatik-kurtarma.png
  14-test-ikizleri-kayitli-modul-yoneticisi.png
  15-test-ikizi-motor-baglandi.png
  16-yerlesim-en-kucuk-pencere.png
  17-yerlesim-1366x768.png
  18-yerlesim-1600x900.png
  19-yerlesim-1920x1040.png
  20-urun-derlemesi.png
  21-canli-onizleme-son-paket.png
(kök)
  electron-builder.yml

module-assets/
  README.md
(kök)
  package-lock.json
  package.json

scripts/
  after-pack.cjs
  baslat.cmd
  build.mjs
  check-release-unlocked.mjs
  dev.mjs
  dogrula.cmd
  gelistirme.cmd
  generate-contracts.mjs
  generate-license-notices.mjs
  measure-performance.mjs
  run-e2e.mjs
  start.mjs
  with-node.cmd

src/core/i18n/
  i18n.ts

src/core/
  ids.ts

src/core/project/
  commands.ts
  connectivity.ts
  definitions.ts
  exchange.ts
  factory.ts
  projectSession.ts
  serialization.ts

src/core/
  semver.ts

src/core/simulation/
  buildRequest.ts

src/core/store/
  createStore.ts

src/core/units/
  si.ts

src/core/validation/
  jsonSchemaValidator.ts
  projectValidator.ts

src/
  index.ts

src/integration/adapters/
  README.md
  adapter.template.txt
  index.ts

src/integration/
  capabilities.ts
  moduleApis.ts
  moduleLoader.ts
  moduleRegistry.ts
  moduleTypes.ts

src/locales/
  en.ts
  index.ts
  tr.ts

src/main/
  appPaths.ts
  ipc.ts
  main.ts
  protocol.ts
  security.ts

src/main/services/
  atomicFile.ts
  documentHandles.ts
  logger.ts
  projectFileService.ts
  recentProjects.ts
  recoveryStore.ts
  safePath.ts
  sampleStore.ts
  settingsStore.ts

src/main/
  window.ts

src/preload/
  preload.ts

src/renderer/app/
  actions.ts
  bootstrap.ts
  e2eHook.ts
  hooks.ts
  projectController.ts
  services.ts
  simulationController.ts
  stores.ts

src/renderer/dialogs/
  AboutDialog.tsx
  DialogHost.tsx
  HelpDialog.tsx
  ModuleManagerDialog.tsx
  SettingsDialog.tsx

src/renderer/
  env.d.ts
  index.html
  main.tsx

src/renderer/shell/
  App.tsx
  BottomPanel.tsx
  LeftPanel.tsx
  ModuleSurface.tsx
  PropertiesPanel.tsx
  ReferenceGrid.tsx
  StatusBar.tsx
  TitleBar.tsx
  Toolbar.tsx
  Viewport3D.tsx
  WelcomeScreen.tsx
  Workspace.tsx
  useMountedView.ts

src/renderer/ui/
  Dialog.tsx
  ErrorBoundary.tsx
  Menu.tsx
  Tooltip.tsx
  controls.tsx
  icons.tsx

src/renderer/workers/
  validation.worker.ts
  validationClient.ts

src/shared/contract/
  index.ts
  schemas.ts
  types.ts
  version.ts

src/shared/
  ipc.ts
  result.ts
  settings.ts

src/styles/
  base.css
  controls.css
  dialogs.css
  fonts.css
  index.css
  panels.css
  shell.css
  tokens.css
  viewport.css
  welcome.css

tests/e2e/
  01-startup-navigation.test.mjs
  02-project-lifecycle.test.mjs
  03-autosave-recovery.test.mjs
  04-module-integration.test.mjs
  05-security-layout.test.mjs
  harness.mjs

tests/results/
  contract-mutation-statistics.json
  e2e-output.txt
  e2e-results.xml
  performance.json
  unit-results.json

tests/unit/
  appPaths.test.ts
  commands.session.test.ts
  connectivity.test.ts
  contract.schemas.test.ts
  helpers.ts
  main.services.test.ts
  moduleRegistry.test.ts
  public-api.test.ts
  security.settings.test.ts
  serialization.test.ts
  units.i18n.test.ts
(kök)
  tsconfig.base.json
  tsconfig.json
  tsconfig.lib.json
  tsconfig.node.json
  tsconfig.test.json
  tsconfig.web.json
  vite.lib.config.ts
  vite.main.config.ts
  vite.preload.config.ts
  vite.renderer.config.ts
  vite.shared.ts
  vitest.config.ts
```

</details>

## 6. Gerçek test sonuçları

| Denetim | Sonuç |
| --- | --- |
| `npm run typecheck` | 0 hata (ana süreç, arayüz, testler) |
| `npm run contracts:check` | 15 sözleşme dosyası kaynakla aynı |
| `npm test` | 150 / 150 geçti (10 dosya) |
| Fark testi | 9.390 mutant · 7.798 ikisi de reddetti · 1.592 ikisi de kabul etti · 0 uyuşmazlık |
| `npm run test:e2e` | 44 / 44 geçti (5 dosya, 37,1 s) |
| Paketleme (electron-builder, NSIS x64) | Başarılı (40 s); `app.asar` içeriği sınanan `dist/` ile bayt bayt aynı |
| Paketlenmiş uygulama | Üç kez açıldı: canlı önizleme (bir önceki paket), son paket görüntülenmeyen bir masaüstünde ve son paket kullanıcının ekranında (ekran görüntüleri `00` ve `21`). Her üçünde günlükte `packaged=true`, *Window ready*, *Renderer ready*; son paket ekranda 246 ms'de hazır |
| `scripts\baslat.cmd`, `npm run dev`, `scripts\dogrula.cmd` | Çalıştırıldı; uygulama açıldı, HMR güncellemeleri görüldü, tam doğrulama çıkış kodu 0 |

Ölçülen başarım (5 çalıştırmanın ortancası, üretim derlemesi): pencere hazır
254 ms, karşılama ekranı 357 ms; bellek 355,8 MB (karşılama) /
385,9 MB (çalışma alanı), dört sürecin çalışma kümesi toplamı; boşta CPU tek çekirdeğin
%0,17 / %0,35'i. Koşullar ve ham veriler: [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

Sınama sırasında bulunan altı hata düzeltilmiştir ([TEST_REPORT.md §7](TEST_REPORT.md#7-sınama-sırasında-bulunan-ve-düzeltilen-hatalar)).

## 7. Bağımlılık sürümleri

Tüm sürümler tam sürüm olarak sabitlenmiştir (`.npmrc`: `save-exact=true`) ve `package-lock.json`
(lockfile v3) ile kilitlidir. 02.12.2026 tarihinde npm kayıt defteriyle karşılaştırıldı: 17 doğrudan
bağımlılığın 15'i kayıt defterindeki `latest` sürümdür ve lisans bildirimleri kurulu paketlerle
aynıdır. İki bilinçli istisna: `@types/node` 24.x (Electron 45'in içindeki Node.js 24 ile eşleşmesi
için; `latest` 26.x) ve `@vitejs/plugin-react` 6.3.0 (6.3.1 düzeltme sürümü yayımlanmış; yükseltme
zorunlu değil).

| Paket | Sürüm | Lisans | Tür | Kullanım |
| --- | --- | --- | --- | --- |
| `@fontsource-variable/inter` | 5.3.0 | OFL-1.1 | çalışma zamanı | Arayüz yazı tipi (yerel, ağdan indirilmez) |
| `@fontsource-variable/jetbrains-mono` | 5.3.0 | OFL-1.1 | çalışma zamanı | Sayısal/teknik değerler için eş aralıklı yazı tipi |
| `lucide-react` | 1.86.0 | ISC | çalışma zamanı | Arayüz simgeleri (yalnızca kullanılanlar pakete girer) |
| `react` | 19.3.1 | MIT | çalışma zamanı | Arayüz kitaplığı (pakete derlenir) |
| `react-dom` | 19.3.1 | MIT | çalışma zamanı | Arayüz kitaplığı (pakete derlenir) |
| `three` | 0.187.0 | MIT | çalışma zamanı | Sözleşmenin ortak 3D sürümü; çekirdek içe aktarmaz, pakete girmez |
| `@types/node` | 24.19.4 | MIT | geliştirme | Tip tanımları |
| `@types/react` | 19.3.3 | MIT | geliştirme | Tip tanımları |
| `@types/react-dom` | 19.3.0 | MIT | geliştirme | Tip tanımları |
| `@vitejs/plugin-react` | 6.3.0 | MIT | geliştirme | Vite için React eklentisi |
| `ajv` | 8.20.0 | MIT | geliştirme | Yalnızca testte: şema doğrulayıcının standart karşılaştırması |
| `electron` | 45.6.0 | MIT | geliştirme | Masaüstü çalışma zamanı (uygulamayla dağıtılır) |
| `electron-builder` | 26.18.0 | MIT | geliştirme | Paketleme ve NSIS kurulum dosyası |
| `playwright-core` | 1.65.2 | Apache-2.0 | geliştirme | Uçtan uca testlerde Electron sürücüsü (tarayıcı indirmez) |
| `typescript` | 7.0.2 | Apache-2.0 | geliştirme | Derleyici / tip denetimi (`strict`) |
| `vite` | 8.4.1 | MIT | geliştirme | Derleme sistemi |
| `vitest` | 5.1.2 | MIT | geliştirme | Birim test çalıştırıcısı |

Çalışma zamanı ortamı: Electron 45.6.0 → Chromium 156.0.8078.114, Node.js 24.23.0 (uygulama
günlüğünden). Geliştirme ortamı: Node.js 24.23.0, npm 11.21.3. `package.json` en az Node.js
22.12 ister. Dolaylı bağımlılıklarla birlikte 329 paket kuruludur; pakete yalnızca `react`,
`react-dom`, `scheduler` 0.28.0, `lucide-react` ve iki yazı tipi girer.

## 8. Lisans uyumu

- Kurulu 329 paketin lisansları taranmıştır: MIT 248, ISC 36, Apache-2.0 11, BSD-3-Clause 10,
  BlueOak-1.0.0 9, BSD-2-Clause 5 ve birkaç izin verici lisans. **GPL/AGPL yoktur.**
- İzin verici olmayan tek tanımlayıcı MPL-2.0'dır (`lightningcss`, iki paket); yalnızca derleme
  aracıdır, dağıtılmaz.
- Dağıtılan bileşenlerin tam lisans metinleri `assets/licenses/THIRD_PARTY_NOTICES.txt`
  dosyasındadır; kurulum paketine girer ve uygulamada **Yardım ▸ Lisans Bildirimleri** altında
  gösterilir. Electron ve Chromium lisans dosyaları yürütülebilir dosyanın yanındadır.
- Yazı tipleri (Inter, JetBrains Mono) SIL OFL 1.1 ile, değiştirilmeden ve lisans metinleriyle dağıtılır.
- Logo, simge ve kategori piktogramları bu proje için özgün üretilmiştir. Başka bir yazılımın
  arayüzü, kaynak kodu veya korunan varlığı kopyalanmamıştır.
- Projenin kendi lisansı belirlenmemiştir (`"license": "UNLICENSED"`, `"private": true`); dağıtım
  lisansına proje sahibi karar verecektir.
- Bildirimler `npm run licenses` ile kurulu paketlerden yeniden üretilir: [LICENSE_NOTICES.md](LICENSE_NOTICES.md).

## 9. Derleme ve çalıştırma

Gereksinim: Windows 10/11 x64, Node.js ≥ 22.12. Bu bilgisayarda sistem genelinde Node.js yoktu;
kurulum yapılmadan resmi taşınabilir Node.js 24.23.0 paketi `.tools\node` klasörüne çıkarıldı
(SHA-256 doğrulandı). `scripts\*.cmd` dosyaları önce sistemdeki Node.js'i, yoksa bu kopyayı kullanır.

| Amaç | Komut |
| --- | --- |
| Uygulamayı başlatmak | `scripts\baslat.cmd` (veya `npm start`) |
| Canlı önizleme: kod değişince arayüz anında güncellenir | `scripts\gelistirme.cmd` (veya `npm run dev`) |
| Paketlenmiş uygulamayı açmak | `release\win-unpacked\NOTREDA Labs.exe` |
| Tüm denetimler | `scripts\dogrula.cmd` (veya `npm run verify`) |
| Bağımlılıkları sıfırdan kurmak | `npm ci` |
| Üretim derlemesi | `npm run build` → `dist/` |
| Genel API paketi | `npm run build:lib` → `dist/lib/notreda-core.js` + tip bildirimleri |
| Sözleşme dosyalarını üretmek | `npm run contracts:generate` |
| Paketlemek | `npm run pack` (klasör) · `npm run dist` (kurulum dosyası) |

Notlar:

- **TLS denetimi yapan güvenlik yazılımı:** bu bilgisayarda `npm install` sırasında Electron
  ikilisinin indirilmesi sertifika hatası verdi. Çözüm doğrulamayı kapatmak değil, Windows
  sertifika deposunu kullanmaktır: `set NODE_OPTIONS=--use-system-ca`. Aynı ayar, NSIS araçlarını
  bir kez indiren ilk `npm run dist` için de gerekebilir.
- **Paketlemeden önce** `release\win-unpacked` içinden çalışan uygulamayı kapatın; kilit denetimi
  aksi hâlde paketlemeyi başlatmaz.
- **Uygulama verileri:** geliştirme çalıştırmaları `<proje>\.userdata\dev`, kurulu ürün
  `%APPDATA%\NOTREDA Labs`, taşınabilir kullanım `NOTREDA_USER_DATA_DIR` ile verilen klasör.
- `node_modules/`, `dist/`, `dist-e2e/`, `release/`, `.tools/`, `.userdata/` üretilen veya
  indirilen içeriktir; kaynak teslimatı bunlar olmadan da eksiksizdir (`npm ci` + `npm run build`).

## 10. Gereken entegrasyon adımları

PC 2–5 klasörleri bu bilgisayara geldiğinde (ayrıntı: [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md)):

1. **Sözleşmeyi karşılaştırın.** Her modülün veri tiplerini `contracts/` ile karşılaştırın; farkları
   listeleyin. Küçük farklar adaptörde dönüştürülür; yapısal farklar için sözleşme sürümü yükseltilir
   ve `ProjectMigration` yazılır.
2. **Paketleri bağlayın.** Modülleri `file:` bağımlılığı veya npm workspaces ile ekleyin. `react`,
   `react-dom`, `three` modüllerde `peerDependencies` olmalı; çekirdek `three@0.187.0` sürümünü sabitler.
3. **Dört adaptörü yazın.** `src/integration/adapters/adapter.template.txt` dosyasını
   `components.adapter.ts`, `engine3d.adapter.ts`, `simulation.adapter.ts`, `pcb-schematic.adapter.ts`
   adlarıyla kopyalayıp modülün gerçek dışa aktarımlarını beklenen arayüze eşleyin.
4. **Varlıkları yerleştirin.** PC 3'ün GLB modelleri ve küçük resimleri `module-assets/` altına,
   tanımlardaki göreli yollarla eşleşecek biçimde.
5. **Çekirdekte kalan bağlantıları ekleyin.** `pcb.drc` çağrısı ve sonuçlarının tanılama paneline
   yazılması; gerekiyorsa modüllerin istediği yeni IPC işlevleri (dosya erişimi gibi).
6. **Testleri güncelleyin.** Uçtan uca testlerde "modül yok" beklentileri (`Modüller 0/4`) gerçek
   duruma göre değiştirilir; gerçek modüllerle bütünleşim testleri eklenir.
7. **Doğrulayın ve paketleyin.** `npm run verify`, ardından `npm run dist`. Modüllerin lisansları
   için `npm run licenses` yeniden çalıştırılır.

Önerilen sıra: bileşen kütüphanesi → 3D motoru → simülasyon → şematik/PCB (yükleme sırası da budur;
bir adaptörün hatası diğerlerini engellemez).

## 11. Diğer dört modülü almaya hazırlık

| Ölçüt | Durum |
| --- | --- |
| Çekirdek, modüller olmadan derlenir ve çalışır | ✔ sınandı |
| Modül paketi içe aktaran tek yer adaptör dosyasıdır | ✔ |
| Sonradan kaydedilen modül arayüzü kendiliğinden açar | ✔ test ikizleriyle sınandı (kütüphane, motor, simülasyon, şematik/PCB) |
| Uyumsuz veya hatalı modül kabuğu düşürmez | ✔ sınandı (uyumsuz sözleşme, `activate()` hatası, zaman aşımı, eksik API, çalışma zamanı hatası) |
| Modülden gelen veri sözleşmeye karşı doğrulanır | ✔ sınandı (bileşen tanımları, simülasyon sonuçları) |
| Sözleşme makinece okunur biçimde yayımlandı | ✔ `contracts/` (12 şema + paket şeması + örnekler + TypeScript) |
| Beklenen dışa aktarımlar belgelendi | ✔ `INTEGRATION_GUIDE.md`, `src/integration/moduleApis.ts` |
| Gerçek modüllerle denendi | ✘ modüller henüz yok |
| Sözleşmenin diğer geliştiricilerle uyumu | ✘ doğrulanamadı (iletişim yok); adaptör katmanı bu riski karşılamak için var |

**Sonuç:** çekirdek, dört modülü almaya altyapı olarak hazırdır; asıl bilinmeyen, bağımsız
geliştirilen modüllerin bu sözleşmeye ne kadar yakın olduğudur. Bu, klasörler geldiğinde ilk
adım olarak ölçülmelidir.

## 12. Bu bilgisayarda yapılan değişiklikler

- Sistem düzeyinde yazılım kurulmadı; kayıt defteri, `PATH` veya işletim sistemi ayarı değiştirilmedi.
- Tüm teslimat `C:\Users\127\Desktop\NOTREDA_LABS_PC01` içindedir. Taşınabilir Node.js bu klasörün
  `.tools\node` alt klasöründedir.
- Kurulum dosyası **çalıştırılmadı**. Canlı önizleme, verilerini `NOTREDA_LABS_PC01\.userdata\preview`
  klasöründe tutan paketlenmiş uygulamayla gösterildi.
- Proje klasörü dışında kalanlar yalnızca kullanılan araçların kendi önbellekleridir; silinebilirler,
  silinirlerse bir sonraki kurulum/paketleme yeniden indirir:

  | Konum | Boyut | İçerik |
  | --- | --- | --- |
  | `%LOCALAPPDATA%\npm-cache` | ≈ 239 MB | npm paket önbelleği ve npm günlükleri |
  | `%LOCALAPPDATA%\electron\Cache` | ≈ 151 MB | `npm install` sırasında indirilen Electron arşivi |
  | `%LOCALAPPDATA%\electron-builder\Cache` | ≈ 15 MB | NSIS ve 7-Zip paketleme araçları |

- Testler işletim sisteminin geçici klasöründe `notreda-*` adlı klasörler açıp siler; yarıda kesilen
  eski koşulardan kalan dört klasör temizlendi.
- Geliştirme sırasında uygulamanın önceki bir sürümü `%APPDATA%\NOTREDA Labs` adında **boş** bir klasör
  oluşturmuştu. Neden düzeltildi (bkz. TEST_REPORT §7), klasör silindi ve son doğrulamadan sonra
  yeniden oluşmadığı denetlendi.
- Uygulama hiçbir ağ bağlantısı kurmaz. Geliştirme sırasında yalnızca npm kayıt defterinden ve resmi
  Node.js / Electron / electron-builder kaynaklarından indirme yapıldı. Ücretli hizmet veya bulut
  kaynağı kullanılmadı.
