# Arc Labs

Çevrimdışı çalışan, Türkçe ve İngilizce arayüzlü elektronik mühendisliği masaüstü uygulaması: gerçekçi
bileşenlerle **3D breadboard tezgâhı**, eşzamanlı **şematik**, gerçek **devre simülasyonu** ve
sanal ölçü aletleri, **PCB tasarımı**, **3D PCB** görünümü ve **üretim dosyaları** — tek projede,
tek uygulamada.

Bu klasör, beş bağımsız modülün (`ARC_LABS_PC01` … `PC05`) birleştirildiği bütünleşik
üründür. Sürüm **0.15.0** (ön sürüm; bkz. [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)). Kütüphanedeki
**1.793 bileşenin hepsi simülasyonda çalışır**, kartlara **Arduino C++, MicroPython ya da bloklarla program uygulamanın içinde
yazılır** ve ekranlar, göstergeler, LED’ler çalışan devrede yanar. Bu sürümle dersler, hata ayıklama, sanal ortam, gerçek karta yükleme,
paylaşma ve daha fazlası **Araçlar** düğmesinde toplandı ([RELEASE_NOTES.md](RELEASE_NOTES.md)).

**Kurmadan deneyin:** <https://venarus.github.io/arc-labs/>

Geliştirmeyi devralıyorsanız: **[docs/DEVIR_NOTLARI.md](docs/DEVIR_NOTLARI.md)**.

![Sade görünüm: boş tezgâhta üç başlangıç ve sık kullanılan parçalar](docs/screenshots/urun-80-sade-bos-tezgah.png)

| | |
| --- | --- |
| ![Karşılama ekranı](docs/screenshots/urun-20-karsilama-ornekler.png) | ![Ekranlar sekmesi](docs/screenshots/urun-71-akilli-istasyon.png) |
| ![Akıllı istasyon örneği: kod, seri port ve canlı ekranlar](docs/screenshots/urun-72-kod-sekmesi.png) | ![Sade görünümde simülasyon](docs/screenshots/urun-83-sade-simulasyon.png) |
| ![Sade görünümde çalışan şema](docs/screenshots/urun-85-sade-sematik.png) | ![Araçlar](docs/screenshots/urun-87-araclar.png) |
| ![Robot pisti](docs/screenshots/urun-90-robot-pisti.png) | ![3D PCB](docs/screenshots/urun-09-pcb-3d.png) |

Bütün görüntüler çalışan uygulamadan, uçtan uca testler sırasında alınmıştır (`docs/screenshots`).

## Neler yapılabilir

1. **Devre Kütüphanesi**nden (karşılama ekranı, Dosya menüsü ya da Ctrl+L) hazır bir devre açın:
   14 konuda 226 devre, her biri breadboard’da kurulu, açıklamalı ve el hesabıyla doğrulanmış
   sonuç tablosuyla. Devre kopya olarak açılır; üzerinde özgürce değişiklik yapılır.
2. Proje oluşturun; kütüphanedeki 1.793 bileşenden istediklerinizi 3D tezgâha sürükleyip bırakın
   (çekirdek kütüphanenin 103 bileşeni ve genişleme paketinin 1.690 bileşeni; hangisinin simülasyonda,
   şemada ve kartta kullanılabildiğini satırlardaki 3D / SİM / ŞEMA / PCB göstergeleri söyler:
   1.672 bileşenin simülasyon modeli vardır, 121’i yalnızca iletkendir).
3. Bileşenleri breadboard’a oturtun; pinleri ve delikleri 3D kablolarla bağlayın. Kablolar kendiliğinden
   renklenir (besleme kırmızı, toprak siyah, her sinyal ayrı renk); rengi paletten de seçebilirsiniz.
4. Devreyi çalıştırın: DC, zaman, AC ve tarama analizleri, canlı simülasyon. Arduino, ESP32, Pico, STM32 … kartlarına
   **Kod** sekmesinde program yazın ya da devreden oluşturtun; sıcaklığı, uzaklığı, butonları **Kontroller**den değiştirin. LED’ler hesaplanan akımla yanar, motor milleri hesaplanan hızla döner.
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
8. **Araçlar**dan dersleri izleyin, devrenizde neyin yanlış olduğunu sorun, montaj kılavuzunu ve kutusunu alın, programı gerçek karta
   yükleyin ya da devreyi bağlantıyla paylaşın.
9. Projeyi `.arclabs` dosyası olarak kaydedin; başka bilgisayarda açın.

Kullanım: [docs/KULLANIM_KILAVUZU.md](docs/KULLANIM_KILAVUZU.md).

## Kurulu ürün

Hazır dosyalar GitHub’daki [Releases](https://github.com/Venarus/arc-labs/releases) sayfasındadır. `npm run dist` aynı dosyaları
`release/` klasöründe üretir (klasör depoda yer almaz):

| Dosya | İçerik |
| --- | --- |
| `Arc-Labs-Setup-0.15.0-x64.exe` | Windows kurulum programı (kullanıcıya özel kurulum, yönetici hakkı gerektirmez; **imzasız**) |
| `Arc-Labs-0.15.0-x64-portable.zip` | Taşınabilir sürüm: bir klasöre açıp `Arc Labs.exe` çalıştırılır |
| `SHA256SUMS.txt` | Dağıtılan iki dosyanın özetleri |

Kurulu uygulama Node.js, Blender ya da başka bir geliştirme aracı gerektirmez. Kendiliğinden internete bağlanmaz; ağı yalnızca siz
istediğinizde kullanan işler [SECURITY_REPORT.md §4](SECURITY_REPORT.md#4-gizlilik)’te listelenir.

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
npm run test:e2e       # gerçek uygulamayla uçtan uca testler (≈ 15–20 dk, pencereler ekran dışında)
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
| `examples/` | Altı örnek proje, Arduino programları (`sketches`), karşılama ekranı resimleri (`previews`) ve 14 örnek aygıt yazılımı (AVR çevirici kaynağı + HEX) |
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
| [DEVELOPMENT_AUDIT.md](DEVELOPMENT_AUDIT.md) · [DEVELOPMENT_CHANGELOG.md](DEVELOPMENT_CHANGELOG.md) | 0.12.0 sonrası mühendislik geliştirme programı: denetim, plan ve sürüm sürüm değişiklikler |
| [inventory/](inventory/README.md) | 1.793 bileşenin geliştirme envanteri (`npm run inventory`): kanıta dayalı durum, eksikler, kaynak belgeler, parça incelemeleri |
| [education/README.md](education/README.md) · [education/SOURCES.md](education/SOURCES.md) | Devre Kütüphanesi: yapı, yeni devre ekleme, doğrulama; kaynaklar ve özgünlük |
| [docs/DEVIR_NOTLARI.md](docs/DEVIR_NOTLARI.md) | Geliştirmeyi devralan için: on dakikada kurulum, kod nerede, sıradaki işler |
| [docs/KULLANIM_KILAVUZU.md](docs/KULLANIM_KILAVUZU.md) · [docs/GELISTIRICI_KILAVUZU.md](docs/GELISTIRICI_KILAVUZU.md) | Kullanıcı ve geliştirici kılavuzları |

## Lisans

Ürün için bir lisans **seçilmemiştir** (`UNLICENSED`); karar proje sahibinindir. Dağıtılan üçüncü
taraf bileşenlerin lisansları: [LICENSE_NOTICES.md](LICENSE_NOTICES.md).

Simülasyon sonuçları ve tasarım kuralı denetimleri fiziksel bir devrenin elektriksel güvenliği
ya da bir kartın üretilebilirliği için garanti değildir.
