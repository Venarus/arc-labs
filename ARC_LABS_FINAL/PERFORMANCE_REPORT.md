# PERFORMANCE_REPORT — Performans Raporu

> Bu dosya `npm run reports` komutuyla (`scripts/generate-reports.mjs`) **ölçüm ve test çıktılarından otomatik üretilir**; elle düzenlemeyin.
> Sürüm: Arc Labs 0.12.0. Kaynak dosyalar: `benchmarks/results/app-benchmarks.json`, `benchmarks/results/baseline/*.json`, `benchmarks/results/instrument-displays.json`, `tests/results/live-simulation-speed.json`, `packages/simulation/reports/benchmarks.json`, `packages/pcb-schematic/benchmarks/results/engine-benchmarks.json`.

Bu rapordaki her değer **ölçülmüştür**; hedef ya da tahmin içermez. Her bölüm kendi ölçümünün yapıldığı bilgisayarı ve zamanı söyler. Ölçümü yinelemek için: `npm run bench` (son çalıştırma 5,2 dk sürdü), `node scripts/bench-instruments.mjs`, `npm run bench -w @notreda/simulation`, `npm run bench -w @notreda/pcb-schematic`.

## 1. Ölçüm koşulları

|  |  |
| --- | --- |
| Bilgisayar | Intel(R) Core(TM) 7 240H, 16 mantıksal çekirdek, 23,6 GB RAM (ölçüm başında 5,9 GB boş) |
| İşletim sistemi | Windows_NT 10.0.26300 x64 |
| 3D görünümü çizen grafik bağdaştırıcı | ANGLE (Intel, Intel(R) Graphics (0x0000A7AB) Direct3D11 vs_5_0 ps_5_0, D3D11) — uygulamanın varsayılan güç tercihiyle seçilen bağdaştırıcı |
| Ölçüm zamanı | 12.12.2026 09:26 |
| Pencere | 1440 x 900 CSS pikseli, ölçek 1; ekran dışında ve odaksız |
| Derleme | Başlangıç ölçümleri: üretim derlemesi (`apps/desktop/dist`). Sahne, simülasyon ve çalışma alanı ölçümleri: test derlemesi (`dist-e2e`, aynı kod + test kancası). Paketlenmemiş |
| Profil | Her başlatmada boş veri klasörü |
| Arka plan | Bilgisayar ölçüm sırasında olağan masaüstü kullanımındaydı (başka uygulamalar açık); değerler “sessiz makine” ölçümü değildir |

## 1a. Önceki sürümle karşılaştırma: 0.11.1 → 0.12.0

Önceki sürüm (0.11.1, `328f2cb`) **aynı bilgisayarda**, bu sürümün ölçümünden hemen önce ölçüldü (12.12.2026 09:25; bu sürüm 12.12.2026 09:26): kaynakları boş bir klasöre çıkarıldı, bağımlılıkları kilit dosyasından kuruldu, derlendi ve bu depodaki ölçüm betikleriyle çalıştırıldı. Ham veriler: `benchmarks/results/baseline/`.

Bilgisayar iki ölçüm sırasında da olağan kullanımdaydı; tek tek sürelerdeki küçük farklar ölçümün kendi oynaklığıdır. Aynı sürümün art arda başlatmaları arasında bile pencere hazır süresi 0.11.1 için 275–560 ms, 0.12.0 için 222–300 ms; şematiğin ilk açılışı 100–132 ms ve 113–139 ms arasında değişti.

### Uygulama: başlangıç, bellek, paket

| Ölçüm | 0.11.1 | 0.12.0 | Fark |
| --- | ---: | ---: | ---: |
| Pencere hazır (ms, 5 başlatmanın ortancası) | 287 | 289 | +0,7 % |
| 4/4 modül etkin (ms) | 472 | 492 | +4,2 % |
| Bileşen kütüphanesi tam (ms) | 808 | 857 | +6,1 % |
| Örnek projenin açılması (ms) | 789 | 817 | +3,5 % |
| Bellek – karşılama ekranı (MB) | 559,2 | 554,5 | −0,8 % |
| Bellek – örnek açık (MB) | 648,7 | 669,8 | +3,3 % |
| Boşta CPU – örnek açık (% tek çekirdek) | 0,1 | 0,0 | −100,0 % |
| Bellek – bütün kütüphane yüklü, aramalardan sonra (MB) | 959,3 | 980,8 | +2,2 % |
| Arayüz sürecinin JavaScript yığını (MB) | 45 | 54 | +20,0 % |
| Kütüphanede arama “a” (ms) | 177,6 | 167,0 | −6,0 % |
| Kütüphanede arama “direnç” (ms) | 16,9 | 15,3 | −9,5 % |
| Kütüphanede arama “lm358” (ms) | 12,4 | 12,5 | +0,8 % |
| Kütüphanede arama “işlemsel yükselteç” (ms) | 25,5 | 22,9 | −10,2 % |
| Kütüphanede arama “stm32” (ms) | 12,5 | 12,4 | −0,8 % |
| En büyük kategorinin açılması (ms) | 11,8 | 11,0 | −6,8 % |
| Arayüz paketi (MB) | 4,12 | 4,41 | +7,1 % |
| Başlangıçta yüklenen betikler (kB) | 551 | 557 | +1,0 % |

### Çalışma alanlarının açılması (9 ve 9 başlatmanın ortancası)

| Ölçüm | 0.11.1 | 0.12.0 | Fark |
| --- | ---: | ---: | ---: |
| Şematik – ilk açılış (ms) | 113 | 131 | +15,9 % |
| Şematik – ikinci açılış (ms) | 62 | 56 | −9,7 % |
| PCB Tasarımı – ilk açılış (ms) | 49 | 47 | −4,1 % |
| 3D PCB – ilk açılış (ms) | 348 | 313 | −10,1 % |
| Simülasyon – ilk açılış (ms) | 167 | 194 | +16,2 % |
| 3D Tasarım’a dönüş (ms) | 26 | 28 | +7,7 % |
| Bellek – beş çalışma alanı açıldıktan sonra (MB) | 776,6 | 810,4 | +4,4 % |

### 3D çalışma alanı (kalite “Orta”)

| Sahne | Bileşen | Kare/s | Kare CPU (ms) | Çizim çağrısı | Modeller yüklendi (ms) | Bellek (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Merdiven devre | 50 | 144,5 → 144,5 | 0,50 → 0,46 | 90 → 90 | 398 → 370 | 645 → 669 |
| Merdiven devre | 100 | 144,6 → 144,5 | 0,61 → 0,59 | 165 → 165 | 382 → 395 | 658 → 676 |
| Merdiven devre | 500 | 144,5 → 144,5 | 2,09 → 1,93 | 765 → 765 | 504 → 501 | 790 → 783 |
| Karışık tezgâh | 50 | 144,6 → 144,6 | 0,44 → 0,49 | 46 → 46 | 305 → 308 | 645 → 663 |
| Karışık tezgâh | 100 | 144,6 → 144,5 | 0,48 → 0,44 | 46 → 46 | 313 → 305 | 641 → 665 |
| Karışık tezgâh | 500 | 144,5 → 144,5 | 0,49 → 0,50 | 46 → 46 | 326 → 323 | 627 → 631 |
| Çekirdek kütüphane | 500 | 144,5 → 144,5 | 2,76 → 2,61 | 730 → 730 | 878 → 807 | 830 → 882 |
| Genişleme paketi | 500 | 119,3 → 115,5 | 7,52 → 7,93 | 2.075 → 2.084 | 2.274 → 1.524 | 1.172 → 1.164 |

### Uygulama içinde simülasyon (merdiven devreler)

| Bileşen | DC – duvar saati (ms) | DC – motor (ms) | Geçici 1000 adım – duvar saati (ms) | Geçici – motor (ms) | Newton yinelemesi |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 37 → 37 | 0,5 → 0,7 | 94 → 96 | 46 → 46 | 2.030 → 2.030 |
| 100 | 42 → 41 | 0,9 → 0,8 | 128 → 127 | 84 → 78 | 2.030 → 2.030 |
| 500 | 94 → 84 | 1,5 → 1,9 | 551 → 541 | 464 → 453 | 2.030 → 2.030 |

### Simülasyon motoru (her devre türünün en büyüğü)

| Devre | Bileşen | 0.11.1 (ms) | 0.12.0 (ms) | Fark | Yineleme |
| --- | ---: | ---: | ---: | ---: | ---: |
| `dc-ladder` | 1.000 | 28,0 | 27,3 | −2,6 % | 2 → 2 |
| `dc-led-bank` | 1.000 | 33,6 | 36,6 | +9,0 % | 13 → 13 |
| `tran-cascade` | 1.002 | 72,6 | 74,0 | +1,9 % | 424 → 424 |
| `ac-cascade` | 1.002 | 75,5 | 72,3 | −4,2 % | 2 → 2 |
| `digital-chain` | 1.001 | 38,2 | 48,3 | +26,4 % | 55.570 → 55.570 |
| `mcu-blink` | 4 | 80,4 | 81,2 | +1,0 % | 14.387 → 14.387 |
| `mcu-digital` | 2 | 39,9 | 31,8 | −20,2 % | 10.806 → 10.806 |

### Şematik ve PCB motoru

| Bileşen | Otomatik yönlendirme (ms) | Fark | Aranan düğüm | Yönlendirilen | Via | Yol uzunluğu (mm) | Bakır dolgusu (ms) | DRC (ms) | Dışa aktarım (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 21 → 14 | −31,4 % | 58.483 → 19.577 | 38/38 → 38/38 | 1 → 1 | 300 → 298 | 18 → 19 | 2,8 → 2,5 | 10 → 10 |
| 100 | 104 → 51 | −50,7 % | 465.576 → 97.372 | 158/158 → 158/158 | 15 → 10 | 1.302 → 1.318 | 56 → 64 | 11,7 → 12,1 | 36 → 36 |
| 250 | 763 → 159 | −79,2 % | 4.195.304 → 266.587 | 398/398 → 398/398 | 30 → 27 | 3.381 → 3.388 | 122 → 143 | 47,7 → 46,9 | 97 → 116 |
| 500 | 1.507 → 465 | −69,2 % | 6.999.972 → 553.380 | 798/798 → 798/798 | 58 → 54 | 6.811 → 6.826 | 250 → 306 | 184,8 → 155,6 | 278 → 302 |

### Tezgâh ölçü aletleri (canlı simülasyon)

| Durum | Ekran boyama / s | 3D kare / s | CPU (% tek çekirdek) | Bellek (MB) |
| --- | ---: | ---: | ---: | ---: |
| Beş ekranlı tezgâh, simülasyon yok | 0,0 → 0,0 | 0,0 → 0,0 | 0,1 → 0,1 | 724 → 730 |
| Canlı simülasyon, tetiklemeli osiloskop | 0,0 → 0,0 | 0,0 → 0,0 | 2,7 → 2,8 | 721 → 762 |
| Canlı simülasyon, serbest süpürme | 9,3 → 9,3 | 9,3 → 9,3 | 3,2 → 3,3 | 699 → 718 |
| Simülasyon durdurulduktan sonra | 0,0 → 0,0 | 0,0 → 0,0 | 0,1 → 0,1 | 637 → 635 |

### Farkların nedeni (ölçümü yapanın notları)

- **Bellek:** genişleme paketinin tanım dosyaları 10,6 MB’tan 11,6 MB’a çıktı (1.088 parçaya simülasyon bağlaması ve parametreleri eklendi); devre kütüphanesinin dizini 0,65 MB’tır. İkisi de arayüz sürecinde nesne olarak tutulur (JavaScript yığını satırı).
- **Paket:** simülasyon iş parçacığı ve SPICE dışa aktarımı 89’ar kB büyüdü (bileşen ailelerinin ve lojik ailelerinin modelleri); ikisi de ilk kullanıldığında yüklenir. Başlangıçta yüklenen betikler 6 kB büyüdü (devre kütüphanesinin menü ve karşılama ekranı girişleri, yeni metinler).
- **Şematiğin ve simülasyonun ilk açılışı:** ortancalar 18 ms ve 27 ms uzadı. İlk açılışın CPU profili iki sürümde aynı JavaScript süresini gösterdi (şematik-PCB modülünde ≈ 35 ms); farkın nedeni belirlenemedi. İkinci açılışlar değişmedi.
- **Otomatik yönlendirme:** yol maliyetleri 64 bit saklanır ve kuyrukta eskimiş girdiler atlanır; aynı düğüm yuvarlama gürültüsü yüzünden yeniden genişletilmez (“aranan düğüm” sütunu).
- **Via ve bakır dolgusu:** eşit maliyetli yollarda, delikli pedler arasındaki bağlantılar yüzey montaj pedi az olan yüze (ölçüm kartında alt yüz) konur; via sayısı azaldı. Ölçüm kartının toprak alanı alt yüzdedir: alt yüzde daha çok yol olduğu için dolgu daha uzun sürer. Dolgu algoritması değişmedi.
- **3D sahneler:** genişleme paketi sahnesindeki ek çizim çağrıları, düğme ve kolları ayrı düğüme alınan modellerdendir (sahnedeki 500 parçanın 6’sı: 10’lu DIP anahtar, iki anahtar, üç potansiyometre).
- **Simülasyon motoru:** yukarıdaki tabloda tek tek satırlardaki farklar üç çalıştırmanın ortancasındaki oynaklıktır (`digital-chain` için aynı üç çalıştırma 0.11.1’de 37–52 ms, 0.12.0’da 39–56 ms sürdü). Gerçek fark ayrı, dönüşümlü bir ölçümle ayrıldı (`scripts/bench-engine-creation.mjs`, sonuç `benchmarks/results/engine-creation.json`; sürüm başına 12 süreç, kararlı durum): motorun kurulması 0,20–0,30 ms’den 0,39–0,51 ms’ye çıktı (model kaydı 125 modelden 220 modele büyüdü); projenin yüklenmesi değişmedi (1.000 bileşende 3,27 → 3,28 ms); 1.000 bileşenli merdiven devrenin DC çözümü ortancada 6,6 → 7,2 ms, en iyi değerde 6,2 → 6,4 ms sürdü. Uygulama içindeki simülasyon süreleri (yukarıdaki tablo) bundan etkilenmedi.
- **Ölçüm zamanı ve son derleme:** uygulama ölçümleri iki sürüm için art arda, bilgisayar olağan kullanımdayken ve başka ağır bir iş çalışmıyorken yapıldı. Bundan sonra üç küçük değişiklik yapıldı: yönlendiricide eşit maliyetli yollarda yüz seçimi ve eşit uzunluktaki bağlantıların sırası (şematik-PCB motoru ölçümü bu değişiklikten sonra yinelendi), genişleme paketinin 14 LED’ine ışık bildirimi ve ana sürecin devre dizinini açılışta arka planda okuması (karşılama ekranının zaten istediği okuma). Paket boyutları ve paketlenmiş uygulamanın süreleri son derlemenindir. Son derleme öğlen yeniden ölçüldü; o sırada bilgisayarda başka ağır işler çalışıyordu (iki Blender oturumu, video). Aynı koşullarda 0.11.1’de genişleme sahnesi 40 kare/s’ye düştü, altı dakika sonra 0.12.0’da 108 kare/s ölçüldü: fark sürümden değil yükten. Bu iki ölçüm karşılaştırmada **kullanılmadı**; `benchmarks/results/under-load/` altında saklanır.

## 2. Başlangıç süresi, bellek ve boşta CPU

| Çalıştırma | Uygulama hazır (ms) | Pencere hazır (ms) | Karşılama görünür (ms) | 4/4 modül etkin (ms) | Kütüphane tam (ms) | Örnek açılışı (ms) | Bellek – karşılama (MB) | Bellek – örnek açık (MB) | CPU – boşta (%) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 119 | 289 | 494 | 1.032 | 915 | 828 | 554,5 | 669,8 | 0,0 |
| 2 | 77 | 283 | 368 | 458 | 775 | 813 | 550,4 | 659,3 | 0,0 |
| 3 | 80 | 222 | 399 | 459 | 815 | 817 | 563,7 | 672,3 | 0,1 |
| 4 | 97 | 300 | 429 | 500 | 857 | 867 | 553,8 | 669,0 | 0,1 |
| 5 | 95 | 300 | 436 | 492 | 873 | 781 | 558,0 | 670,0 | 0,0 |
| **Ortanca** | **95** | **289** | **429** | **492** | **857** | **817** | **554,5** | **669,8** | **0,0** |

- **Uygulama hazır / pencere hazır:** ana süreç, işletim sisteminin bildirdiği süreç oluşturma zamanından `app.whenReady()` ve pencerenin `ready-to-show` olayına kadar geçen süreyi kendisi ölçer. İlk çalıştırma disk önbelleği soğukken yapılır.
- **Karşılama görünür / 4 modül etkin:** test sürücüsünün başlatmasından itibaren duvar saati (sürücünün bağlanma süresi dahildir; üst sınırdır).
- **Kütüphane tam:** aynı başlangıçtan, günlükteki “bütün bileşen kütüphanesi doğrulandı” satırına kadar (1.793 tanım: çekirdek kütüphane ve arka planda okunan genişleme paketleri; her tanım ortak sözleşmeye göre denetlenir). Çekirdek kütüphane modüllerle birlikte hazırdır; genişleme paketleri arayüzü bekletmeden ardından gelir.
- **Örnek açılışı:** “Buton ile LED” örneğine tıklamadan 3D görünümün hazır olmasına kadar.
- **Bellek:** bütün uygulama süreçlerinin (4 süreç: ana, GPU, yardımcı, arayüz) çalışma kümesi toplamı. Paylaşılan sayfalar her süreçte ayrı sayıldığından gerçek fiziksel kullanım bu toplamdan düşüktür. Örnek açıkken arayüz süreci 277,6 MB, GPU süreci 223,8 MB.
- **CPU:** süreçlerin toplamı, **tek mantıksal çekirdeğin** yüzdesi olarak, girdi olmadan 3 saniye boyunca. 3D görünüm yalnızca değişiklik olduğunda çizer; boşta çizim yapılmaz.

Paketlenmiş yürütülebilir dosya (`release/win-unpacked`, gizli pencere, 12.12.2026 11:57): uygulama hazır 146 ms, pencere hazır 443 ms; dört modül 2,2 s, komut satırından verilen örneğin 3D sahnesi 5,2 s içinde günlükte bildirildi (günlük 0,5 s aralıkla yoklanır; gizli pencerede zamanlayıcılar yavaşlatılır).

## 3. Paket boyutu ve tembel yükleme

Arayüz paketi 4,41 MB (yazı tipleri dahil, kaynak haritaları hariç), ana süreç 195 kB, önyükleme betiği 5 kB.
Başlangıçta yüklenen betikler 557 kB (1 dosya); kalan 21 betik (3.702 kB) ilgili modül ya da pencere ilk kullanıldığında yüklenir:

| Betik | Boyut (kB) | Başlangıçta |
| --- | ---: | --- |
| `GLTFLoader.js` | 641 | hayır |
| `index.js` | 557 | evet |
| `instrument.worker.js` | 538 | hayır |
| `simulation.worker.js` | 534 | hayır |
| `pcb-schematic.adapter.js` | 526 | hayır |
| `spiceExport.js` | 380 | hayır |
| `engine.worker.js` | 380 | hayır |
| `engine-C3mPcBXY.js` | 250 | hayır |
| `surface.js` | 141 | hayır |
| `Workbench.js` | 70 | hayır |
| `intelHex.js` | 66 | hayır |
| `simulation.adapter.js` | 45 | hayır |
| `engine3d.adapter.js` | 39 | hayır |
| `viewer3d.js` | 35 | hayır |

Bileşen kütüphanesinin varlıkları belleğe topluca yüklenmez: başlangıçta bileşen tanımları (ad, pinler, ölçüler; model içermez) okunur. Bir bileşenin GLB modeli ilk yerleştirildiğinde, küçük resmi ise satırı panelde görünür olduğunda yüklenir ve önbelleğe alınır (aşağıdaki “model” sütunları). Genişleme paketlerinin tanımları derleme sırasında hazırlanmış parçalar hâlinde, arka planda okunur.

## 3a. Bileşen kütüphanesi: bütün tanımlar yüklüyken

Kütüphane 1.793 tanım içerir (reddedilen: 0; genişleme paketleri: `notreda.component-0.1.0` 1.690; paketlerin getirdiği lehim deseni: 389). Ölçümler boş bir projede, 3D görünüm hazırken yapılmıştır.

| Ölçüm | Değer |
| --- | ---: |
| Arama “a” (1756 bileşen; çizilen satır: 641) | 167,0 ms |
| Arama “direnç” (38 bileşen; çizilen satır: 38) | 15,3 ms |
| Arama “lm358” (4 bileşen; çizilen satır: 4) | 12,5 ms |
| Arama “işlemsel yükselteç” (122 bileşen; çizilen satır: 60) | 22,9 ms |
| Arama “stm32” (6 bileşen; çizilen satır: 6) | 12,4 ms |
| En büyük kategorinin açılması (“Entegre Devreler”, 48 grup) | 11,0 ms |
| Şematik çalışma alanının ilk açılışı (bütün kütüphane düzenleyicilere sunulur) | 234 ms |
| Bellek – bütün süreçler (çalışma kümesi toplamı) | 980,8 MB |
| Bellek – arayüz süreci | 570,0 MB |
| Arayüz sürecinin JavaScript yığını | 54 MB |

- **Arama:** arama kutusundaki girdi olayından iki animasyon karesi sonrasına kadar: bütün tanımların süzülmesi ve her kategorinin ilk sayfasının (60 satır) çizilmesi; 5 ölçümün ortancası. Uzun sonuç listeleri sayfa sayfa gösterilir.
- **Kategori:** “Entegre Devreler” başlığına tıklamadan iki animasyon karesi sonrasına kadar; genişleme paketinin parçaları gruplar hâlinde listelenir, bir grubun satırları grup açıldığında çizilir.
- **Şematik:** sekmeye tıklamadan düzenleyicinin görünmesine kadar; modül kodunun yüklenmesini ve kütüphanedeki her parçanın düzenleyicilere kaydedilmesini içerir (bileşen listesi: “1774 sembol. Seçin, sonra şemaya tıklayın.”).
- **Bellek** yukarıdaki aramalardan ve kategori açılışlarından sonra okunur: tanımlar bellekte nesne olarak tutulur, aramalarda çizilen satırların görünen küçük resimleri yüklenmiştir; hiçbir 3D model yüklü değildir. Panel kullanılmadan önceki değer bölüm 5’teki “boş proje” belleğidir.

## 3b. Devre kütüphanesi

Kütüphane 226 devre ve 14 konu içerir. Diskte 3,26 MB yer tutar: dizin (başlıklar, açıklamalar, doğrulanmış sonuçlar) 631 kB, devrelerin ortak bileşen tanımları 646 kB, 226 proje dosyası 2.064 kB (en büyüğü 30,2 kB). Başlangıçta yalnızca dizin okunur; bir devrenin projesi ve ortak tanımlar o devre açıldığında okunur.

| Ölçüm | Değer |
| --- | ---: |
| Karşılama ekranında devre sayısının yazılması (başlatmadan; karşılama ekranı 373 ms’de göründü) | 378 ms |
| Devre Kütüphanesi penceresinin ilk açılışı (pencerenin kodu yüklenir, bütün devreler listelenir) | 330,4 ms |
| Pencerenin sonraki açılışları (4 açılışın ortancası) | 25,6 ms |
| Arama “555” (11 devre) | 12,1 ms |
| Arama “a” (226 devre) | 14,0 ms |
| Arama “kondansatör” (56 devre) | 8,2 ms |
| Arama “işlemsel yükselteç” (22 devre) | 9,6 ms |
| Arama “arduino” (14 devre) | 12,6 ms |
| Listeden bir devrenin seçilmesi (açıklama, sonuç tablosu ve malzeme listesi gösterilir) | 12,7 ms |
| Bellek – pencere açıkken, bütün süreçler | 753,3 MB |
| Bellek – aşağıdaki yedi devre açılıp simüle edildikten sonra | 979,4 MB |

Bir devrenin açılması (“Aç” düğmesinden; en az, ortanca ve en çok parçalı devreler):

| Devre | Parça | Proje dosyası (kB) | Proje açık (ms) | Tezgâh hazır (ms) | Not |
| --- | ---: | ---: | ---: | ---: | --- |
| Arduino: Zamanlayıcı ile Ton Üretme | 3 | 4,5 | 517 | 733 | karşılama ekranından: 3D motorun başlatılması dahil |
| Seri RLC: Sönümlü Salınım | 6 | 6,3 | 56 | 66 | çalışma alanından |
| LED’li Seviye Göstergesi | 17 | 21,1 | 107 | 456 | çalışma alanından |

Açılan devrenin kendi analiziyle çalıştırılması (kendiliğinden biten her analiz türünün en çok parçalı devresi; üç çalıştırma):

| Devre | Analiz | Parça | İlk çalıştırma (ms) | Duvar saati (ms) | Motor (ms) | Newton yinelemesi | Durum |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Fark Yükselteci | DC çalışma noktası | 10 | 63 | 30,5 | 0,40 | 7 | tamamlandı |
| Optokuplörün Akım Aktarım Oranı (CTR) | DC taraması | 6 | 31 | 33,5 | 1,80 | 433 | tamamlandı |
| Tek Beslemeli AC Yükselteç | AC taraması | 10 | 31 | 30,0 | 0,60 | 8 | tamamlandı |
| Göstergeli Onluk Sayıcı (CD4026) | Geçici durum | 14 | 104 | 90,5 | 56,70 | 3.681 | tamamlandı |

- **Arama:** arama kutusundaki girdi olayından iki animasyon karesi sonrasına kadar (başlık, özet, konu adı, anahtar sözcükler ve malzeme listesinde; Türkçe harfler katlanır); 5 ölçümün ortancası. Liste sayfalanmaz: eşleşen bütün devreler çizilir.
- **Proje açık:** “Aç” düğmesine tıklamadan, doğrulanmış projenin (şema denetimi, bütünlük denetimi) açık belge olmasına kadar. **Tezgâh hazır:** aynı tıklamadan, bütün parçaların 3D modelleriyle gösterilmesine kadar.
- **Duvar saati:** çalıştır düğmesinden sonucun arayüze ulaşmasına kadar (ilk çalıştırma dışındaki iki çalıştırmanın ortancası); **motor:** motorun kendi ölçtüğü çözüm süresi. İlk devrenin ilk çalıştırması simülasyon iş parçacığının başlatılmasını içerir.
- Konsol hatası: 0.

## 4. Çalışma alanlarının açılması

Örnek: Buton ile LED (5 bileşen, 4 ayak izi, yönlendirilmiş kart). Sekmeye tıklamadan düzenleyicinin görünmesine kadar, 9 çalıştırmanın ortancası:

| Çalışma alanı | İlk açılış (ms) | Not |
| --- | ---: | --- |
| Şematik | 131 | ikinci açılış 56 ms |
| PCB Tasarımı | 47 | şematik-PCB modülü zaten yüklü |
| 3D PCB | 313 | üç GLB modelinin yüklenmesi dahil |
| Simülasyon | 194 | çalışma tezgâhı |
| 3D Tasarım’a dönüş | 28 |  |

Beş çalışma alanı da açıldıktan sonra bellek (çalışma kümesi toplamı): 810,4 MB.

## 5. 3D çalışma alanı: 50, 100 ve 500 bileşen

Sahneler çekirdeğin komutlarıyla (tek geri alınabilir adım) ve gerçek kütüphane tanımlarıyla kurulur:

- **Merdiven devre:** 9 V pil, 100 Ω seri / 10 kΩ şönt dirençli merdiven, her dördüncü şönt kolda LED; bütün bağlantılar atlama kablosu. Simülasyonu da ölçülür (bölüm 6).
- **Karışık tezgâh:** on farklı parça (direnç, LED, iki kondansatör, diyot, transistör, NE555, 74HC00, buton, potansiyometre), kablosuz.
- **Çekirdek kütüphane:** çekirdek kütüphanenin 100 tanımının her biri beşer kez.
- **Genişleme paketi:** genişleme paketinin listesinden eşit aralıklarla alınmış 500 farklı parça, birer kez: örnek sayısı kadar farklı model (her model ayrı yüklenir ve ayrı çizilir).

| Sahne | Bileşen | Kablo | Farklı model | Komut (ms) | Modeller yüklendi (ms) | Üçgen | Çizim çağrısı | Kare/s | Kare/s (en az–en çok) | Kare CPU (ms) | GPU (%) | Bellek (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Merdiven devre (kablolu) | 50 | 74 | 3 | 8 | 370 | 41.730 | 90 | 145 | 145–145 | 0,46 | 48 | 669 |
| Merdiven devre (kablolu) | 100 | 149 | 3 | 13 | 395 | 84.542 | 165 | 145 | 145–145 | 0,59 | 53 | 676 |
| Merdiven devre (kablolu) | 500 | 749 | 3 | 155 | 501 | 430.094 | 765 | 145 | 145–145 | 1,93 | 64 | 783 |
| Karışık tezgâh (10 model) | 50 | 0 | 10 | 7 | 308 | 21.010 | 46 | 145 | 145–145 | 0,49 | 53 | 663 |
| Karışık tezgâh (10 model) | 100 | 0 | 10 | 8 | 305 | 42.020 | 46 | 145 | 145–145 | 0,44 | 59 | 665 |
| Karışık tezgâh (10 model) | 500 | 0 | 10 | 13 | 323 | 210.100 | 46 | 145 | 144–145 | 0,50 | 70 | 631 |
| Çekirdek kütüphane (100 model × 5) | 500 | 0 | 103 | 33 | 807 | 607.304 | 730 | 145 | 144–145 | 2,61 | 74 | 882 |
| Genişleme paketi (500 farklı model) | 500 | 0 | 500 | 95 | 1.524 | 233.087 | 2.084 | 116 | 113–119 | 7,93 | 70 | 1.164 |

Görünüm 872 × 771 piksel, piksel oranı 1,00, kalite “Orta”.

- **Komut:** bileşenleri ve bağlantıları ekleyen tek komut yığınının çekirdekte uygulanma süresi (doğrulama ve ağ hesabı dahil).
- **Modeller yüklendi:** komuttan, bütün bileşenlerin modelleriyle gösterilmesine kadar. Yalnızca sahnede kullanılan modeller yüklenir.
- **Kare/s:** kamera sağ fare tuşuyla 4 saniye döndürülürken motorun çizdiği kare sayısı / süre. Dönüş art arda üç kez ölçülür; tabloda kare hızı ortanca olan dönüşün değerleri ve üç dönüşün en düşük–en yüksek kare hızı yer alır (bilgisayar ölçüm sırasında başka işlerle de meşguldür; aralık bunun etkisini gösterir). Çizim isteğe bağlıdır; değer ekranın yenileme hızıyla sınırlıdır ve girdi olmadığında 0’dır (ölçülen: girdi olmadan 2 saniyede 0 kare).
- **Kare CPU:** motorun kare başına CPU süresi (sahne hazırlığı ve çizim çağrıları), dönüş sırasındaki örneklerin ortancası. Donanımdan bağımsız karşılaştırma için kare/s’den daha anlamlıdır.
- **GPU:** uygulamanın GPU sürecinin, kullandığı bağdaştırıcının 3D motorlarındaki ortalama kullanımı (Windows “GPU Engine” sayaçları, dönüş sırasında saniyede bir örnek).
- **Bellek:** sahne yüklendikten sonra bütün süreçlerin çalışma kümesi toplamı; boş proje ile 688 MB.
- Aynı modelin örnekleri GPU örneklemesiyle (instancing) çizilir: karışık tezgâhta çizim çağrısı sayısı bileşen sayısıyla artmaz. Kablolar ayrı ağlardır; merdiven devrede çizim çağrılarını kablolar belirler.

### Grafik kalitesi (Karışık tezgâh (10 model), 500 bileşen)

| Kalite | Kare/s | Kare aralığı (ms) | Kare CPU (ms) | Çizim çağrısı | GPU (%) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Düşük | 145 | 6,93 | 0,43 | 46 | 66 |
| Orta | 145 | 6,93 | 0,50 | 46 | 70 |
| Yüksek | 145 | 6,93 | 0,45 | 46 | 60 |

Bu bilgisayarda üç kalite düzeyi de ekran yenileme hızına ulaşır; fark GPU yükünde görülür. Kalite düzeyi kenar yumuşatmayı, çözünürlük ölçeğini ve piksel oranı sınırını, gölgeleri ve gölge haritası boyutunu, kablo ağlarının ayrıntısını, ayrıntı düzeyi (LOD) uzaklıklarını ve doku boyutu sınırını değiştirir (`packages/engine3d/src/rendering/quality.ts`); proje verisini ve elektriksel bağlantıyı etkilemez.

## 6. Simülasyon süreleri (uygulama içinde, iş parçacığında)

Merdiven devrelerin uygulamadaki simülasyonu. “Duvar saati” çalıştır düğmesine basmaktan sonucun arayüze ulaşmasına kadar geçen süredir (istek oluşturma, çeviri, iş parçacığı iletişimi, sonuç doğrulaması dahil); “motor” yalnızca motorun kendi ölçtüğü çözüm süresidir.

| Bileşen | Ağ | DC ilk çalıştırma (ms) | DC duvar saati (ms) | DC motor (ms) | Geçici 1000 adım – duvar saati (ms) | Geçici – motor (ms) | Newton yinelemesi |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 26 | 77 | 37 | 0,7 | 96 | 46 | 2.030 |
| 100 | 51 | 80 | 41 | 0,8 | 127 | 78 | 2.030 |
| 500 | 251 | 130 | 84 | 1,9 | 541 | 453 | 2.030 |

- İlk çalıştırma iş parçacığının başlatılmasını ve motorun yüklenmesini içerir.
- Geçici durum isteği: 10 ms, 10 µs adım. Seri kaydeden analizlerde en çok 64 ağ gerilimi ve 64 bileşen akımı kaydedilir (osiloskop kanalları önceliklidir); uygulama kaydedilmeyen ağ sayısını bildirir.
- Simülasyon arayüzü kilitlemez: iş parçacığında çalışır ve “Durdur” ile iptal edilebilir.

## 7. Simülasyon motoru ölçek ölçümleri (`@notreda/simulation`)

Motorun kendi ölçüm betiği (`npm run bench -w @notreda/simulation`), her (devre, boyut) çifti ayrı Node sürecinde, 3 çalıştırma. Ortam: Intel(R) Core(TM) 7 240H, Node v24.16.0. Hata sütunu, betiğin bağımsız referansına göre en büyük hatadır.

| Devre | Bileşen | Bilinmeyen | Süre – ortanca (ms) | Tepe bellek (MB) | Hata | Durum |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| DC, doğrusal direnç merdiveni | 10 | 6 | 2,1 | 77 | 5,4·10^-16 | tamamlandı |
| DC, doğrusal direnç merdiveni | 50 | 26 | 3,3 | 78 | 2,9·10^-14 | tamamlandı |
| DC, doğrusal direnç merdiveni | 100 | 51 | 4,4 | 81 | 7,6·10^-14 | tamamlandı |
| DC, doğrusal direnç merdiveni | 500 | 251 | 14,1 | 89 | 4,2·10^-13 | tamamlandı |
| DC, doğrusal direnç merdiveni | 1.000 | 501 | 27,3 | 109 | 8,4·10^-13 | tamamlandı |
| DC, LED bankası (doğrusal olmayan) | 10 | 10 | 2,7 | 76 | 2,3·10^-14 | tamamlandı |
| DC, LED bankası (doğrusal olmayan) | 50 | 50 | 4,9 | 82 | 1,5·10^-13 | tamamlandı |
| DC, LED bankası (doğrusal olmayan) | 100 | 100 | 6,9 | 80 | 3,1·10^-13 | tamamlandı |
| DC, LED bankası (doğrusal olmayan) | 500 | 500 | 21,8 | 99 | 1,1·10^-12 | tamamlandı |
| DC, LED bankası (doğrusal olmayan) | 1.000 | 1.000 | 36,6 | 111 | 4,7·10^-12 | tamamlandı |
| Geçici durum, RC kaskad | 12 | 11 | 7,4 | 84 | 1,7·10^-5 | tamamlandı |
| Geçici durum, RC kaskad | 51 | 50 | 15,1 | 87 | 1,7·10^-5 | tamamlandı |
| Geçici durum, RC kaskad | 102 | 101 | 23,1 | 88 | 1,7·10^-5 | tamamlandı |
| Geçici durum, RC kaskad | 501 | 500 | 44,0 | 109 | 1,7·10^-5 | tamamlandı |
| Geçici durum, RC kaskad | 1.002 | 1.001 | 74,0 | 112 | 1,7·10^-5 | tamamlandı |
| AC taraması, RC kaskad | 12 | 11 | 6,3 | 83 | 5,6·10^-16 | tamamlandı |
| AC taraması, RC kaskad | 51 | 50 | 13,7 | 86 | 7,7·10^-16 | tamamlandı |
| AC taraması, RC kaskad | 102 | 101 | 16,4 | 87 | 7,7·10^-16 | tamamlandı |
| AC taraması, RC kaskad | 501 | 500 | 45,0 | 108 | 7,7·10^-16 | tamamlandı |
| AC taraması, RC kaskad | 1.002 | 1.001 | 72,3 | 114 | 7,7·10^-16 | tamamlandı |
| Sayısal, evirici zinciri | 11 | 32 | 2,9 | 77 | 3,4·10^-21 | tamamlandı |
| Sayısal, evirici zinciri | 51 | 152 | 8,2 | 81 | 3,4·10^-21 | tamamlandı |
| Sayısal, evirici zinciri | 101 | 302 | 8,0 | 83 | 3,4·10^-21 | tamamlandı |
| Sayısal, evirici zinciri | 501 | 1.502 | 23,7 | 104 | 3,4·10^-21 | tamamlandı |
| Sayısal, evirici zinciri | 1.001 | 3.002 | 48,3 | 119 | 3,4·10^-21 | tamamlandı |
| Mikrodenetleyici + analog (blink) | 4 | 28 | 81,2 | 89 | 4,4·10^-18 | tamamlandı |
| Mikrodenetleyici, sayısal | 2 | 28 | 31,8 | 85 | 1,6·10^-17 | tamamlandı |

Ayrıntılar: `packages/simulation/PERFORMANCE_REPORT.md`.

## 8. Şematik ve PCB motoru ölçek ölçümleri (`@notreda/pcb-schematic`)

Modülün kendi ölçüm betiği (`npm run bench -w @notreda/pcb-schematic`), Node.js, tek iş parçacığı (12.12.2026 09:53). Tasarım: beş bileşenli LED sürücü katlarından oluşan ızgara, iki bakır katman. Değerler örneklerin ortancasıdır.

| Bileşen | Ağ | Ped | ERC (ms) | Otomatik yönlendirme (ms) | Yönlendirilen | Bakır alan dolgusu (ms) | DRC (ms) | Üretim dışa aktarımı (ms) | Düzenleme gecikmesi (ms) | Yığın (MB) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 17 | 55 | 0,7 | 14 | 38/38 | 19 | 2,5 | 10 | 0,77 | 18,4 |
| 100 | 62 | 220 | 3,4 | 51 | 158/158 | 64 | 12,1 | 36 | 1,63 | 23,3 |
| 250 | 152 | 550 | 13,9 | 159 | 398/398 | 143 | 46,9 | 116 | 4,66 | 30,4 |
| 500 | 302 | 1.100 | 37,4 | 465 | 798/798 | 306 | 155,6 | 302 | 11,69 | 42,9 |

Uygulamada yönlendirme, bakır dolgusu ve DRC modülün iş parçacığında çalışır ve iptal edilebilir. Otomatik yönlendiricinin her kartı tamamlaması garanti değildir; “yönlendirilen” sütunu ölçülen tamamlanma oranıdır.

## 9. Tezgâh ölçü aletleri: ekranların boyanması ve canlı simülasyon

Çalışan uygulamada ölçüldü (`node scripts/bench-instruments.mjs`, 12.12.2026 09:21; Intel(R) Core(TM) 7 240H, 16 mantıksal çekirdek, 23,6 GB RAM; Windows_NT 10.0.26300). Tezgâh: 1 fonksiyon üreteci, 1 osiloskop, 2 multimetre, 1 ayarlı güç kaynağı, 1 direnç, 7 atlama kablosu. Pencere 1440 × 900, ekran dışında ve odaksız; test derlemesi, paketlenmemiş.

| Durum | Çizilen ekran | Ekran boyama / s | 3D kare / s | Çizim çağrısı | Devre zamanı / gerçek zaman | CPU (% tek çekirdek) | Bellek (MB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Boş tezgâh, simülasyon yok | 0/0 | 0,0 | 0,0 | 1 | — | 0,0 | 697 |
| Beş ekranlı tezgâh, simülasyon yok | 5/5 | 0,0 | 0,0 | 84 | — | 0,1 | 730 |
| Canlı simülasyon, osiloskop tetiklemeli (görüntü değişmiyor) | 5/5 | 0,0 | 0,0 | 84 | 1,00 | 2,8 | 762 |
| Canlı simülasyon, osiloskop serbest süpürmede (görüntü değişiyor) | 5/5 | 9,3 | 9,3 | 84 | 1,00 | 3,3 | 718 |
| Canlı simülasyon, osiloskop durdurulmuş | 5/5 | 0,0 | 0,0 | 84 | 1,00 | 3,7 | 627 |
| Simülasyon durdurulduktan sonra | 5/5 | 0,0 | 0,0 | 84 | 0,00 | 0,1 | 635 |

- **Ekran boyama:** bir ölçü aleti ekranının içeriği yalnızca gösterdiği değer değiştiğinde yeniden boyanır. Tetiklemeli osiloskop durağan bir işarette aynı izi verir: boyama da 3D kare de 0’dır; canlı simülasyon sürerken sahne yeniden çizilmez.
- **Serbest süpürme:** iz her süpürmede kaydığı için ekran ve sahne simülasyonun bildirdiği her yeni durumda (saniyede yaklaşık 10) bir kez çizilir.
- **CPU:** bütün uygulama süreçlerinin toplamı, tek mantıksal çekirdeğin yüzdesi olarak; simülasyon iş parçacığı dahildir.
- Ölçüm sırasında aletlerin gösterdiği değerler: osiloskop 3,9998 V tepeden tepeye, 1.000,2 Hz; multimetre 1,4121 V (AC), ikinci multimetre 54,52 mA (DC).

## 10. Canlı simülasyon hızı

Canlı (etkileşimli) kipte simülasyon gerçek zamanı izler (hız çarpanı 1). Hızlı çözülen devreler gerçek zamanın önüne geçmez; motorun yetişemediği devreler gerçek zamanın gerisinde kalır ve arayüz geçen devre zamanını gösterir.
Hız sınırı kaldırıldığında ulaşılan en yüksek hız `tests/integration/live-simulation.test.ts` içinde her çalıştırmada ölçülür ve kaydedilir. Son ölçüm (20.12.2026 15:24; 12th Gen Intel(R) Core(TM) i5-12400F (12 mantıksal çekirdek)): Arduino Uno (ATmega328P, 16 MHz, blink-1hz) + 220 Ω + LED devresinde 2,09 s devre zamanı 1,87 s’de çözüldü, yani gerçek zamanın **1,12 katı**. Ölçüm, öteki entegrasyon testleri koşut süreçlerde çalışırken alınır: sakin bir bilgisayar için alt sınırdır. Daha yavaş bilgisayarlarda mikrodenetleyicili devreler gerçek zamandan yavaş çalışır.

## 11. Uygulanan performans önlemleri

| Önlem | Nerede | Kanıt |
| --- | --- | --- |
| Tembel yükleme | Modül adaptörleri, pencereler ve iş parçacıkları ayrı betikler; ilk kullanımda yüklenir | bölüm 3, bölüm 4 |
| Varlık önbelleği, isteğe bağlı model yükleme | `@notreda/engine3d` AssetManager; kütüphane küçük resimleri | bölüm 5 (yalnızca kullanılan modeller) |
| GPU örneklemesi, paylaşılan geometri ve malzeme | `@notreda/engine3d` örnekleme havuzları | bölüm 5 (çizim çağrıları) |
| İsteğe bağlı çizim | Sahne değişmedikçe kare çizilmez | boşta 0 kare, boşta CPU ≈ %0 |
| Canlı simülasyonda değişmeyen görüntünün çizilmemesi | Simülasyonun bildirdiği durum görüntüyü değiştirmiyorsa sahne yeniden çizilmez (`@notreda/engine3d` görsel imza) | bölüm 9 (tetiklemeli osiloskopta 0 kare/s) |
| Ölçü aleti ekranlarının yalnız içerik değişince boyanması | Ekran dokusu, gösterilen değerin imzası değiştiğinde boyanır | bölüm 9 |
| İş parçacığında simülasyon | `@notreda/simulation` worker; iptal edilebilir, eskimiş sonuç uygulanmaz | bölüm 6; `tests/e2e/product/07` |
| İş parçacığında yönlendirme / DRC / dolgu | `@notreda/pcb-schematic` worker | bölüm 8 |
| Yönlendiricide her düğümün bir kez genişletilmesi | Yol maliyetleri 64 bit; kuyrukta eskimiş girdiler atlanır (`autorouting/autorouter.ts`) | bölüm 1a, bölüm 8 |
| Devre kütüphanesinin isteğe bağlı okunması | Başlangıçta yalnızca dizin; proje ve ortak tanımlar devre açılınca (`circuitLibraryStore.ts`) | bölüm 3b |
| İş parçacığında proje doğrulaması | `validation.worker.ts` | `tests/e2e/shell/02` |
| Kalite ayarları (Düşük / Orta / Yüksek) | Ayarlar › Performans | bölüm 5; `tests/e2e/product/06` |
| GPU kaynaklarının bırakılması | Görünüm kapatılırken geometri, malzeme ve dokular serbest bırakılır | `@notreda/engine3d` paket testleri |

## 12. Ölçülmeyenler

- Farklı donanımlar: bütün değerler tek bir bilgisayardan alınmıştır. Tümleşik grafik birimi kullanılmıştır; harici GPU ile ölçüm yapılmamıştır (Ayarlar › Performans › GPU tercihi ile seçilebilir).
- Görünür pencerede ölçüm: pencereler ekran dışındadır. İşletim sisteminin pencere birleştiricisinin etkisi ölçülmemiştir.
- 500’den fazla bileşen içeren projeler ve çok saatlik çalışma (bellek sızıntısı) ölçülmemiştir.
- Kurulmuş (installer ile) uygulamanın başlangıç süresi ölçülmemiştir; paketlenmiş yürütülebilir dosya `release/win-unpacked` içinden ölçülmüştür.
