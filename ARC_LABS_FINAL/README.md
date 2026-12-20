# Arc Labs

Çevrimdışı çalışan, Türkçe arayüzlü elektronik mühendisliği masaüstü uygulaması: gerçekçi
bileşenlerle **3D breadboard tezgâhı**, eşzamanlı **şematik**, gerçek **devre simülasyonu** ve
sanal ölçü aletleri, **PCB tasarımı**, **3D PCB** görünümü ve **üretim dosyaları** — tek projede,
tek uygulamada.

Bu klasör, beş bağımsız modülün (`ARC_LABS_PC01` … `PC05`) birleştirildiği bütünleşik
üründür. Sürüm **0.12.0** (ön sürüm; bkz. [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)). Bu sürümde
**226 çalışan eğitim devresinden oluşan Devre Kütüphanesi** geldi, genişleme paketinin 1.088 parçası
simüle edilir oldu (simüle edilen bileşen 80 → 1.168), 19 potansiyometre / anahtar / buton daha
doğrudan 3D model üzerinde kullanılıyor ve kart boyutu tek tıkla parçalara göre ayarlanıyor
([RELEASE_NOTES.md](RELEASE_NOTES.md)). Kütüphane **1.793** bileşendir.

![3D tasarım çalışma alanı](docs/screenshots/urun-02-3d-tasarim.png)

| | |
| --- | --- |
| ![Simülasyon](docs/screenshots/urun-03-simulasyon-led-yaniyor.png) | ![Şematik](docs/screenshots/urun-05-sematik.png) |
| ![PCB](docs/screenshots/urun-07-pcb-yonlendirilmis.png) | ![3D PCB](docs/screenshots/urun-09-pcb-3d.png) |

Bütün görüntüler çalışan uygulamadan, uçtan uca testler sırasında alınmıştır (`docs/screenshots`).

## Neler yapılabilir

1. **Devre Kütüphanesi**nden (karşılama ekranı, Dosya menüsü ya da Ctrl+L) hazır bir devre açın:
   14 konuda 226 devre, her biri breadboard’da kurulu, açıklamalı ve el hesabıyla doğrulanmış
   sonuç tablosuyla. Devre kopya olarak açılır; üzerinde özgürce değişiklik yapılır.
2. Proje oluşturun; kütüphanedeki 1.793 bileşenden istediklerinizi 3D tezgâha sürükleyip bırakın
   (çekirdek kütüphanenin 103 bileşeni ve genişleme paketinin 1.690 bileşeni; hangisinin simülasyonda,
   şemada ve kartta kullanılabildiğini satırlardaki 3D / SİM / ŞEMA / PCB göstergeleri söyler:
   1.168 bileşen simüle edilir, 120’si yalnızca iletkendir, 505’i simüle edilmez).
3. Bileşenleri breadboard’a oturtun; pinleri ve delikleri 3D kablolarla bağlayın. Kablo rengini
   **Kablo Çiz** aracının paletinden seçin; sonradan kabloyu seçip değiştirin.
4. Devreyi çalıştırın: DC, zaman, AC ve tarama analizleri, canlı simülasyon; Arduino Uno / Nano için
   program yükleme. LED’ler hesaplanan akımla yanar, motor milleri hesaplanan hızla döner.
   **Multimetre, osiloskop, fonksiyon üreteci ve ayarlı güç kaynağı tezgâha konur**, kablolarla
   bağlanır ve kendi ekranlarında gerçek simülasyon değerini gösterir; butona basmak, anahtarı
   çevirmek, potansiyometreyi ya da ölçü aletinin kadranını ayarlamak için 3D modelin üzerindeki
   parçaya tıklayın ya da sürükleyin. Simülasyon çalışma alanında ayrıca sanal aletler ve lojik
   analizör vardır.
5. **Şematik** çalışma alanında aynı devrenin kendiliğinden çizilen şemasını görün ve düzenleyin.
6. **PCB Tasarımı**nda devreyi birkaç tıkla karta götürün: önerilen ayak izlerini atayın, parçaları
   karta aktarın, **Otomatik Yerleştir**, **Kartı Sığdır** ve **Otomatik Yönlendirme** ile kartı
   kurun, kural denetimi yapın (parçaları elle yerleştirip yolları elle çizmek, kart boyutunu elle
   yazmak da mümkündür).
7. **3D PCB**’de kartı inceleyin; Gerber, Excellon, BOM ve yerleştirme dosyalarını, devrenin
   SPICE netlistini dışa aktarın.
8. Projeyi `.arclabs` dosyası olarak kaydedin; başka bilgisayarda açın.

Kullanım: [docs/KULLANIM_KILAVUZU.md](docs/KULLANIM_KILAVUZU.md).

## Kurulu ürün

`npm run dist` komutunun ürettiği dosyalar `release/` klasöründedir:

| Dosya | İçerik |
| --- | --- |
| [`release/Arc-Labs-Setup-0.12.0-x64.exe`](release/Arc-Labs-Setup-0.12.0-x64.exe) | Windows kurulum programı (kullanıcıya özel kurulum, yönetici hakkı gerektirmez; **imzasız**) |
| [`release/Arc-Labs-0.12.0-x64-portable.zip`](release/Arc-Labs-0.12.0-x64-portable.zip) | Taşınabilir sürüm: bir klasöre açıp `Arc Labs.exe` çalıştırılır |
| `release/win-unpacked/Arc Labs.exe` | Paketlenmiş uygulama (kurmadan çalışır) |
| [`release/SHA256SUMS.txt`](release/SHA256SUMS.txt) | Dağıtılan iki dosyanın özetleri |

Kurulu uygulama Node.js, Blender ya da başka bir geliştirme aracı gerektirmez ve internete bağlanmaz.

## Kaynaktan derleme

Gereksinimler: Windows 10/11 x64, Node.js ≥ 22.18 (24.x ile denenmiştir), npm ≥ 10.

```powershell
npm ci                 # bağımlılıklar (tek kilit dosyası, bütün çalışma alanı)
npm run build          # paketler + destek matrisi + genişleme paketleri + varlıklar + uygulama
npm run circuits       # devre kütüphanesini tariflerden yeniden kurar ve doğrular (≈ 40 s); ardından npm run build
npm start              # derlenmiş uygulamayı başlatır
npm run dev            # geliştirme kipi (arayüz değişiklikleri anında yansır)
```

Windows’ta çift tıklanabilir kısayollar: `scripts\baslat.cmd`, `scripts\gelistirme.cmd`, `scripts\dogrula.cmd`.

### Doğrulama

```powershell
npm run typecheck      # bütün çalışma alanları + tests/
npm run test           # paket testleri + modüller arası testler
npm run test:e2e       # gerçek uygulamayla uçtan uca testler (≈ 7 dk, pencereler ekran dışında)
npm run circuits:check # depodaki devre kütüphanesi tariflerden üretilenle aynı mı, 993 değer tolerans içinde mi
npm run verify         # hepsi birden
```

### Paketleme ve raporlar

```powershell
npm run dist           # release/ altında kurulum programı ve taşınabilir arşiv (devre kütüphanesini de denetler)
npm run verify:release # paketleri kurmadan doğrular (uygulamayı kendi günlüğünden denetler)
npm run bench          # performans ölçümleri → benchmarks/results/
npm run test:collect   # test sonuçlarını tests/results/ altına yazar
npm run reports        # TEST_REPORT.md, ACCURACY_REPORT.md, PERFORMANCE_REPORT.md
npm run licenses       # LICENSE_NOTICES.md ve pakete giren üçüncü taraf bildirimleri
```

### Bileşen paketi eklemek

```powershell
# Bir “NOTREDA Component” paketini (klasör ya da .zip) genişleme paketine dönüştürür (≈ 40 s; Python 3.9+)
python packages\components\scripts\import_expansion.py --package <paket.zip>
npm run build          # tanımları doğrular, uygulamanın okuyacağı biçime çevirir, varlıkları toplar
npm run test           # tests/integration/expansion-*.test.ts yeni paketi de denetler
```

Kurallar ve paketin yapısı: [packages/components/EXPANSION_PACKAGES.md](packages/components/EXPANSION_PACKAGES.md).

## Klasör yapısı

| Yol | İçerik |
| --- | --- |
| `apps/desktop` | Electron uygulaması: kabuk, adaptörler, entegrasyon katmanı |
| `packages/shared` | `@notreda/shared` — veri sözleşmesi (tipler, JSON şemaları) |
| `packages/core` | `@notreda/core` — proje durumu, komutlar, bağlantı modeli, doğrulama, modül kaydı |
| `packages/engine3d` | `@notreda/engine3d` — 3D motoru |
| `packages/components` | `@notreda/components` — bileşen kütüphanesi (kaynak varlıklar ve bağlama tablosu); `expansions/` altında genişleme paketleri |
| `packages/simulation` | `@notreda/simulation` — simülasyon motoru |
| `packages/pcb-schematic` | `@notreda/pcb-schematic` — şematik ve PCB |
| `assets/` | Çalışma zamanı varlıkları: `models`, `thumbnails`, `metadata`, `symbols`, `footprints`, `breadboards`, `catalog`, `firmware`, `expansions` (paketlerden `npm run assets:sync` ile toplanır; 3.911 dosya, 83,7 MB) |
| `education/` | Devre Kütüphanesi: tarifler (`src/catalog`), kurucu ve doğrulayıcı (`src`), üretilmiş kütüphane (`library`: 226 devre), kaynak ve özgünlük kaydı (`SOURCES.md`) |
| `examples/` | Dört örnek proje ve 11 örnek aygıt yazılımı (AVR çevirici kaynağı + HEX) |
| `tests/` | `unit`, `integration`, `accuracy`, `e2e` |
| `benchmarks/` | Ölçüm sonuçları |
| `scripts/` | Derleme, test, ölçüm, paketleme ve rapor betikleri |
| `docs/` | Kullanım ve geliştirici kılavuzları, ekran görüntüleri |
| `release/` | Paketleme çıktıları (üretilir) |

## Belgeler

| Belge | Konu |
| --- | --- |
| [FINAL_COMPLETION_REPORT.md](FINAL_COMPLETION_REPORT.md) | Sonuç raporu: durum, sayılar, hazır olma değerlendirmesi |
| [INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) | Entegrasyonda ne yapıldı, hangi sorunlar giderildi |
| [COMPATIBILITY_MATRIX.md](COMPATIBILITY_MATRIX.md) | Beş modülün denetimi ve uyumsuzlukların çözümü |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Mimari |
| [SHARED_CONTRACT.md](SHARED_CONTRACT.md) | Paylaşılan veri sözleşmesi |
| [FEATURE_SUPPORT_MATRIX.md](FEATURE_SUPPORT_MATRIX.md) | Özellik bazında doğrulama durumu |
| [COMPONENT_SUPPORT_MATRIX.json](COMPONENT_SUPPORT_MATRIX.json) | Bileşen bazında 3D / simülasyon / şematik / PCB desteği |
| [TEST_REPORT.md](TEST_REPORT.md) · [ACCURACY_REPORT.md](ACCURACY_REPORT.md) · [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) | Ölçülen sonuçlar (otomatik üretilir) |
| [SECURITY_REPORT.md](SECURITY_REPORT.md) · [LICENSE_NOTICES.md](LICENSE_NOTICES.md) | Güvenlik, gizlilik, lisanslar |
| [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) · [RELEASE_NOTES.md](RELEASE_NOTES.md) | Sınırlamalar, sürüm notları |
| [SISTEM_IYILESTIRME_RAPORU.md](SISTEM_IYILESTIRME_RAPORU.md) | 0.12.0: sistem geneli iyileştirmenin sonuç raporu (denetim, düzeltmeler, ölçümler, kalan sınırlar) |
| [DEVELOPMENT_AUDIT.md](DEVELOPMENT_AUDIT.md) · [DEVELOPMENT_CHANGELOG.md](DEVELOPMENT_CHANGELOG.md) | 0.12.0 sonrası mühendislik geliştirme programı: denetim, plan ve yayımlanmamış değişiklikler |
| [inventory/](inventory/README.md) | 1.793 bileşenin geliştirme envanteri (`npm run inventory`): kanıta dayalı durum, eksikler, kaynak belgeler, parça incelemeleri |
| [education/README.md](education/README.md) · [education/SOURCES.md](education/SOURCES.md) | Devre Kütüphanesi: yapı, yeni devre ekleme, doğrulama; kaynaklar ve özgünlük |
| [docs/KULLANIM_KILAVUZU.md](docs/KULLANIM_KILAVUZU.md) · [docs/GELISTIRICI_KILAVUZU.md](docs/GELISTIRICI_KILAVUZU.md) | Kullanıcı ve geliştirici kılavuzları |

## Lisans

Ürün için bir lisans **seçilmemiştir** (`UNLICENSED`); karar proje sahibinindir. Dağıtılan üçüncü
taraf bileşenlerin lisansları: [LICENSE_NOTICES.md](LICENSE_NOTICES.md).

Simülasyon sonuçları ve tasarım kuralı denetimleri fiziksel bir devrenin elektriksel güvenliği
ya da bir kartın üretilebilirliği için garanti değildir.
