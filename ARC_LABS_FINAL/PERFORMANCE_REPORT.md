# PERFORMANCE_REPORT — Performans Raporu

> Bu dosya `npm run reports` komutuyla (`scripts/generate-reports.mjs`) **ölçüm ve test çıktılarından otomatik üretilir**; elle düzenlemeyin.
> Sürüm: Arc Labs 0.13.0. Kaynak dosyalar: `benchmarks/results/app-benchmarks.json`, `benchmarks/results/baseline/*.json`, `benchmarks/results/instrument-displays.json`, `tests/results/live-simulation-speed.json`, `packages/simulation/reports/benchmarks.json`, `packages/pcb-schematic/benchmarks/results/engine-benchmarks.json`.

Bu rapordaki her değer **ölçülmüştür**; hedef ya da tahmin içermez. Her bölüm kendi ölçümünün yapıldığı bilgisayarı ve zamanı söyler. Ölçümü yinelemek için: `npm run bench` (son çalıştırma 6,9 dk sürdü), `node scripts/bench-instruments.mjs`, `npm run bench -w @notreda/simulation`, `npm run bench -w @notreda/pcb-schematic`.

## 1. Ölçüm koşulları

|  |  |
| --- | --- |
| Bilgisayar | 12th Gen Intel(R) Core(TM) i5-12400F, 12 mantıksal çekirdek, 15,8 GB RAM (ölçüm başında 2,6 GB boş) |
| İşletim sistemi | Windows_NT 10.0.26300 x64 |
| 3D görünümü çizen grafik bağdaştırıcı | ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER (0x000021C4) Direct3D11 vs_5_0 ps_5_0, D3D11) — uygulamanın varsayılan güç tercihiyle seçilen bağdaştırıcı |
| Ölçülen sürüm | 0.13.0 |
| Ölçüm zamanı | 24.12.2026 11:23 |
| Pencere | 1440 x 900 CSS pikseli, ölçek 1; ekran dışında ve odaksız |
| Derleme | Başlangıç ölçümleri: üretim derlemesi (`apps/desktop/dist`). Sahne, simülasyon ve çalışma alanı ölçümleri: test derlemesi (`dist-e2e`, aynı kod + test kancası). Paketlenmemiş |
| Profil | Her başlatmada boş veri klasörü |
| Arka plan | Bilgisayar ölçüm sırasında olağan masaüstü kullanımındaydı (başka uygulamalar açık); değerler “sessiz makine” ölçümü değildir |

## 1a. Önceki sürümle karşılaştırma: 0.11.1 → 0.13.0

Önceki sürümün kayıtlı ölçümleri başka bir bilgisayardandır (Intel(R) Core(TM) 7 240H, 23,6 GB RAM); iki sürüm bu sayılardan **karşılaştırılamaz**.

## 2. Başlangıç süresi, bellek ve boşta CPU

| Çalıştırma | Uygulama hazır (ms) | Pencere hazır (ms) | Karşılama görünür (ms) | 4/4 modül etkin (ms) | Kütüphane tam (ms) | Örnek açılışı (ms) | Bellek – karşılama (MB) | Bellek – örnek açık (MB) | CPU – boşta (%) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 151 | 609 | 713 | 1.048 | 1.360 | 1.076 | 566,8 | 575,4 | 0,1 |
| 2 | 191 | 646 | 752 | 877 | 1.314 | 1.044 | 558,1 | 580,2 | 0,1 |
| 3 | 121 | 507 | 591 | 771 | 1.120 | 959 | 551,1 | 581,1 | 0,1 |
| 4 | 119 | 538 | 653 | 758 | 1.201 | 1.066 | 554,9 | 576,8 | 0,1 |
| 5 | 137 | 575 | 675 | 872 | 1.232 | 1.405 | 552,9 | 575,9 | 0,1 |
| **Ortanca** | **137** | **575** | **675** | **872** | **1.232** | **1.066** | **554,9** | **576,8** | **0,1** |

- **Uygulama hazır / pencere hazır:** ana süreç, işletim sisteminin bildirdiği süreç oluşturma zamanından `app.whenReady()` ve pencerenin `ready-to-show` olayına kadar geçen süreyi kendisi ölçer. İlk çalıştırma disk önbelleği soğukken yapılır.
- **Karşılama görünür / 4 modül etkin:** test sürücüsünün başlatmasından itibaren duvar saati (sürücünün bağlanma süresi dahildir; üst sınırdır).
- **Kütüphane tam:** aynı başlangıçtan, günlükteki “bütün bileşen kütüphanesi doğrulandı” satırına kadar (1.793 tanım: çekirdek kütüphane ve arka planda okunan genişleme paketleri; her tanım ortak sözleşmeye göre denetlenir). Çekirdek kütüphane modüllerle birlikte hazırdır; genişleme paketleri arayüzü bekletmeden ardından gelir.
- **Örnek açılışı:** “Buton ile LED” örneğine tıklamadan 3D görünümün hazır olmasına kadar.
- **Bellek:** bütün uygulama süreçlerinin (4 süreç: ana, GPU, yardımcı, arayüz) çalışma kümesi toplamı. Paylaşılan sayfalar her süreçte ayrı sayıldığından gerçek fiziksel kullanım bu toplamdan düşüktür. Örnek açıkken arayüz süreci 285,9 MB, GPU süreci 117,5 MB.
- **CPU:** süreçlerin toplamı, **tek mantıksal çekirdeğin** yüzdesi olarak, girdi olmadan 3 saniye boyunca. 3D görünüm yalnızca değişiklik olduğunda çizer; boşta çizim yapılmaz.

## 3. Paket boyutu ve tembel yükleme

Arayüz paketi 7,51 MB (yazı tipleri dahil, kaynak haritaları hariç), ana süreç 242 kB, önyükleme betiği 5 kB.
Başlangıçta yüklenen betikler 649 kB (1 dosya); kalan 25 betik (6.445 kB) ilgili modül ya da pencere ilk kullanıldığında yüklenir:

| Betik | Boyut (kB) | Başlangıçta |
| --- | ---: | --- |
| `instrument.worker.js` | 1.394 | hayır |
| `simulation.worker.js` | 1.390 | hayır |
| `simulation.adapter.js` | 1.270 | hayır |
| `index.js` | 649 | evet |
| `GLTFLoader.js` | 641 | hayır |
| `pcb-schematic.adapter.js` | 570 | hayır |
| `engine.worker.js` | 383 | hayır |
| `engine-Cti_aboU.js` | 253 | hayır |
| `Workbench.js` | 190 | hayır |
| `surface.js` | 126 | hayır |
| `spiceExport.js` | 55 | hayır |
| `engine3d.adapter.js` | 39 | hayır |
| `viewer3d.js` | 35 | hayır |
| `collector.js` | 24 | hayır |

Bileşen kütüphanesinin varlıkları belleğe topluca yüklenmez: başlangıçta bileşen tanımları (ad, pinler, ölçüler; model içermez) okunur. Bir bileşenin GLB modeli ilk yerleştirildiğinde, küçük resmi ise satırı panelde görünür olduğunda yüklenir ve önbelleğe alınır (aşağıdaki “model” sütunları). Genişleme paketlerinin tanımları derleme sırasında hazırlanmış parçalar hâlinde, arka planda okunur.

## 3a. Bileşen kütüphanesi: bütün tanımlar yüklüyken

Kütüphane 1.793 tanım içerir (reddedilen: 0; genişleme paketleri: `notreda.component-0.1.0` 1.690; paketlerin getirdiği lehim deseni: 389). Ölçümler boş bir projede, 3D görünüm hazırken yapılmıştır.

| Ölçüm | Değer |
| --- | ---: |
| Arama “a” (1756 bileşen; çizilen satır: 641) | 280,7 ms |
| Arama “direnç” (38 bileşen; çizilen satır: 38) | 21,0 ms |
| Arama “lm358” (4 bileşen; çizilen satır: 4) | 12,2 ms |
| Arama “işlemsel yükselteç” (122 bileşen; çizilen satır: 60) | 37,0 ms |
| Arama “stm32” (6 bileşen; çizilen satır: 6) | 11,5 ms |
| En büyük kategorinin açılması (“Entegre Devreler”, 48 grup) | 13,8 ms |
| Şematik çalışma alanının ilk açılışı (bütün kütüphane düzenleyicilere sunulur) | 171 ms |
| Bellek – bütün süreçler (çalışma kümesi toplamı) | 857,4 MB |
| Bellek – arayüz süreci | 553,6 MB |
| Arayüz sürecinin JavaScript yığını | 85 MB |

- **Arama:** arama kutusundaki girdi olayından iki animasyon karesi sonrasına kadar: bütün tanımların süzülmesi ve her kategorinin ilk sayfasının (60 satır) çizilmesi; 5 ölçümün ortancası. Uzun sonuç listeleri sayfa sayfa gösterilir.
- **Kategori:** “Entegre Devreler” başlığına tıklamadan iki animasyon karesi sonrasına kadar; genişleme paketinin parçaları gruplar hâlinde listelenir, bir grubun satırları grup açıldığında çizilir.
- **Şematik:** sekmeye tıklamadan düzenleyicinin görünmesine kadar; modül kodunun yüklenmesini ve kütüphanedeki her parçanın düzenleyicilere kaydedilmesini içerir (bileşen listesi: “1774 sembol. Seçin, sonra şemaya tıklayın.”).
- **Bellek** yukarıdaki aramalardan ve kategori açılışlarından sonra okunur: tanımlar bellekte nesne olarak tutulur, aramalarda çizilen satırların görünen küçük resimleri yüklenmiştir; hiçbir 3D model yüklü değildir. Panel kullanılmadan önceki değer bölüm 5’teki “boş proje” belleğidir.

## 3b. Devre kütüphanesi

Kütüphane 226 devre ve 14 konu içerir. Diskte 3,28 MB yer tutar: dizin (başlıklar, açıklamalar, doğrulanmış sonuçlar) 631 kB, devrelerin ortak bileşen tanımları 646 kB, 226 proje dosyası 2.085 kB (en büyüğü 30,3 kB). Başlangıçta yalnızca dizin okunur; bir devrenin projesi ve ortak tanımlar o devre açıldığında okunur.

| Ölçüm | Değer |
| --- | ---: |
| Karşılama ekranında devre sayısının yazılması (başlatmadan; karşılama ekranı 629 ms’de göründü) | 637 ms |
| Devre Kütüphanesi penceresinin ilk açılışı (pencerenin kodu yüklenir, bütün devreler listelenir) | 370,0 ms |
| Pencerenin sonraki açılışları (4 açılışın ortancası) | 33,8 ms |
| Arama “555” (11 devre) | 9,9 ms |
| Arama “a” (226 devre) | 23,9 ms |
| Arama “kondansatör” (56 devre) | 10,8 ms |
| Arama “işlemsel yükselteç” (22 devre) | 12,0 ms |
| Arama “arduino” (14 devre) | 11,9 ms |
| Listeden bir devrenin seçilmesi (açıklama, sonuç tablosu ve malzeme listesi gösterilir) | 12,3 ms |
| Bellek – pencere açıkken, bütün süreçler | 755,6 MB |
| Bellek – aşağıdaki yedi devre açılıp simüle edildikten sonra | 867,5 MB |

Bir devrenin açılması (“Aç” düğmesinden; en az, ortanca ve en çok parçalı devreler):

| Devre | Parça | Proje dosyası (kB) | Proje açık (ms) | Tezgâh hazır (ms) | Not |
| --- | ---: | ---: | ---: | ---: | --- |
| Arduino: Zamanlayıcı ile Ton Üretme | 3 | 4,6 | 745 | 1.046 | karşılama ekranından: 3D motorun başlatılması dahil |
| Seri RLC: Sönümlü Salınım | 6 | 6,4 | 53 | 75 | çalışma alanından |
| LED’li Seviye Göstergesi | 17 | 21,2 | 92 | 578 | çalışma alanından |

Açılan devrenin kendi analiziyle çalıştırılması (kendiliğinden biten her analiz türünün en çok parçalı devresi; üç çalıştırma):

| Devre | Analiz | Parça | İlk çalıştırma (ms) | Duvar saati (ms) | Motor (ms) | Newton yinelemesi | Durum |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Fark Yükselteci | DC çalışma noktası | 10 | 151 | 38,5 | 0,70 | 7 | tamamlandı |
| Optokuplörün Akım Aktarım Oranı (CTR) | DC taraması | 6 | 39 | 35,0 | 2,75 | 433 | tamamlandı |
| Tek Beslemeli AC Yükselteç | AC taraması | 10 | 40 | 35,0 | 1,00 | 8 | tamamlandı |
| Göstergeli Onluk Sayıcı (CD4026) | Geçici durum | 14 | 217 | 152,0 | 105,25 | 3.681 | tamamlandı |

- **Arama:** arama kutusundaki girdi olayından iki animasyon karesi sonrasına kadar (başlık, özet, konu adı, anahtar sözcükler ve malzeme listesinde; Türkçe harfler katlanır); 5 ölçümün ortancası. Liste sayfalanmaz: eşleşen bütün devreler çizilir.
- **Proje açık:** “Aç” düğmesine tıklamadan, doğrulanmış projenin (şema denetimi, bütünlük denetimi) açık belge olmasına kadar. **Tezgâh hazır:** aynı tıklamadan, bütün parçaların 3D modelleriyle gösterilmesine kadar.
- **Duvar saati:** çalıştır düğmesinden sonucun arayüze ulaşmasına kadar (ilk çalıştırma dışındaki iki çalıştırmanın ortancası); **motor:** motorun kendi ölçtüğü çözüm süresi. İlk devrenin ilk çalıştırması simülasyon iş parçacığının başlatılmasını içerir.
- Konsol hatası: 0.

## 4. Çalışma alanlarının açılması

Örnek: Buton ile LED (5 bileşen, 4 ayak izi, yönlendirilmiş kart). Sekmeye tıklamadan düzenleyicinin görünmesine kadar, 9 çalıştırmanın ortancası:

| Çalışma alanı | İlk açılış (ms) | Not |
| --- | ---: | --- |
| Şematik | 159 | ikinci açılış 68 ms |
| PCB Tasarımı | 63 | şematik-PCB modülü zaten yüklü |
| 3D PCB | 450 | üç GLB modelinin yüklenmesi dahil |
| Simülasyon | 293 | çalışma tezgâhı |
| 3D Tasarım’a dönüş | 38 |  |

Beş çalışma alanı da açıldıktan sonra bellek (çalışma kümesi toplamı): 627,0 MB.

## 5. 3D çalışma alanı: 50, 100 ve 500 bileşen

Sahneler çekirdeğin komutlarıyla (tek geri alınabilir adım) ve gerçek kütüphane tanımlarıyla kurulur:

- **Merdiven devre:** 9 V pil, 100 Ω seri / 10 kΩ şönt dirençli merdiven, her dördüncü şönt kolda LED; bütün bağlantılar atlama kablosu. Simülasyonu da ölçülür (bölüm 6).
- **Karışık tezgâh:** on farklı parça (direnç, LED, iki kondansatör, diyot, transistör, NE555, 74HC00, buton, potansiyometre), kablosuz.
- **Çekirdek kütüphane:** çekirdek kütüphanenin 100 tanımının her biri beşer kez.
- **Genişleme paketi:** genişleme paketinin listesinden eşit aralıklarla alınmış 500 farklı parça, birer kez: örnek sayısı kadar farklı model (her model ayrı yüklenir ve ayrı çizilir).

| Sahne | Bileşen | Kablo | Farklı model | Komut (ms) | Modeller yüklendi (ms) | Üçgen | Çizim çağrısı | Kare/s | Kare/s (en az–en çok) | Kare CPU (ms) | GPU (%) | Bellek (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Merdiven devre (kablolu) | 50 | 74 | 3 | 12 | 580 | 41.730 | 90 | 144 | 144–144 | 1,05 | 6 | 621 |
| Merdiven devre (kablolu) | 100 | 149 | 3 | 24 | 560 | 84.542 | 165 | 143 | 143–144 | 1,19 | 2 | 611 |
| Merdiven devre (kablolu) | 500 | 749 | 3 | 192 | 607 | 430.094 | 765 | 144 | 143–144 | 2,75 | 6 | 712 |
| Karışık tezgâh (10 model) | 50 | 0 | 10 | 10 | 400 | 21.010 | 46 | 144 | 126–144 | 0,87 | 6 | 612 |
| Karışık tezgâh (10 model) | 100 | 0 | 10 | 17 | 601 | 42.020 | 46 | 139 | 136–142 | 1,09 | 3 | 521 |
| Karışık tezgâh (10 model) | 500 | 0 | 10 | 22 | 409 | 210.100 | 46 | 144 | 143–144 | 0,83 | 7 | 532 |
| Çekirdek kütüphane (100 model × 5) | 500 | 0 | 103 | 51 | 977 | 607.304 | 730 | 142 | 141–143 | 4,67 | 7 | 742 |
| Genişleme paketi (500 farklı model) | 500 | 0 | 500 | 221 | 1.245 | 233.087 | 2.084 | 78 | 67–88 | 11,75 | 2 | 881 |

Görünüm 872 × 771 piksel, piksel oranı 1,00, kalite “Orta”.

- **Komut:** bileşenleri ve bağlantıları ekleyen tek komut yığınının çekirdekte uygulanma süresi (doğrulama ve ağ hesabı dahil).
- **Modeller yüklendi:** komuttan, bütün bileşenlerin modelleriyle gösterilmesine kadar. Yalnızca sahnede kullanılan modeller yüklenir.
- **Kare/s:** kamera sağ fare tuşuyla 4 saniye döndürülürken motorun çizdiği kare sayısı / süre. Dönüş art arda üç kez ölçülür; tabloda kare hızı ortanca olan dönüşün değerleri ve üç dönüşün en düşük–en yüksek kare hızı yer alır (bilgisayar ölçüm sırasında başka işlerle de meşguldür; aralık bunun etkisini gösterir). Çizim isteğe bağlıdır; değer ekranın yenileme hızıyla sınırlıdır ve girdi olmadığında 0’dır (ölçülen: girdi olmadan 2 saniyede 0 kare).
- **Kare CPU:** motorun kare başına CPU süresi (sahne hazırlığı ve çizim çağrıları), dönüş sırasındaki örneklerin ortancası. Donanımdan bağımsız karşılaştırma için kare/s’den daha anlamlıdır.
- **GPU:** uygulamanın GPU sürecinin, kullandığı bağdaştırıcının 3D motorlarındaki ortalama kullanımı (Windows “GPU Engine” sayaçları, dönüş sırasında saniyede bir örnek).
- **Bellek:** sahne yüklendikten sonra bütün süreçlerin çalışma kümesi toplamı; boş proje ile 604 MB.
- Aynı modelin örnekleri GPU örneklemesiyle (instancing) çizilir: karışık tezgâhta çizim çağrısı sayısı bileşen sayısıyla artmaz. Kablolar ayrı ağlardır; merdiven devrede çizim çağrılarını kablolar belirler.

### Grafik kalitesi (Karışık tezgâh (10 model), 500 bileşen)

| Kalite | Kare/s | Kare aralığı (ms) | Kare CPU (ms) | Çizim çağrısı | GPU (%) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Düşük | 144 | 6,94 | 0,90 | 46 | 4 |
| Orta | 144 | 6,94 | 0,83 | 46 | 7 |
| Yüksek | 144 | 6,95 | 0,67 | 46 | 7 |

Bu bilgisayarda üç kalite düzeyi de ekran yenileme hızına ulaşır; fark GPU yükünde görülür. Kalite düzeyi kenar yumuşatmayı, çözünürlük ölçeğini ve piksel oranı sınırını, gölgeleri ve gölge haritası boyutunu, kablo ağlarının ayrıntısını, ayrıntı düzeyi (LOD) uzaklıklarını ve doku boyutu sınırını değiştirir (`packages/engine3d/src/rendering/quality.ts`); proje verisini ve elektriksel bağlantıyı etkilemez.

## 6. Simülasyon süreleri (uygulama içinde, iş parçacığında)

Merdiven devrelerin uygulamadaki simülasyonu. “Duvar saati” çalıştır düğmesine basmaktan sonucun arayüze ulaşmasına kadar geçen süredir (istek oluşturma, çeviri, iş parçacığı iletişimi, sonuç doğrulaması dahil); “motor” yalnızca motorun kendi ölçtüğü çözüm süresidir.

| Bileşen | Ağ | DC ilk çalıştırma (ms) | DC duvar saati (ms) | DC motor (ms) | Geçici 1000 adım – duvar saati (ms) | Geçici – motor (ms) | Newton yinelemesi |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 26 | 234 | 48 | 1,4 | 102 | 55 | 2.030 |
| 100 | 51 | 161 | 51 | 1,0 | 158 | 99 | 2.030 |
| 500 | 251 | 265 | 132 | 3,6 | 683 | 579 | 2.030 |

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
Hız sınırı kaldırıldığında ulaşılan en yüksek hız `tests/integration/live-simulation.test.ts` içinde her çalıştırmada ölçülür ve kaydedilir. Son ölçüm (24.12.2026 11:11; 12th Gen Intel(R) Core(TM) i5-12400F (12 mantıksal çekirdek)): Arduino Uno (ATmega328P, 16 MHz, blink-1hz) + 220 Ω + LED devresinde 2,03 s devre zamanı 1,96 s’de çözüldü, yani gerçek zamanın **1,04 katı**. Ölçüm, öteki entegrasyon testleri koşut süreçlerde çalışırken alınır: sakin bir bilgisayar için alt sınırdır. Daha yavaş bilgisayarlarda mikrodenetleyicili devreler gerçek zamandan yavaş çalışır.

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
