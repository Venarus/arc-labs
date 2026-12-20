# FINAL_COMPLETION_REPORT — Sonuç Raporu

Arc Labs 0.10.0 · bütünleşik ürün · 6 Aralık 2026

> **Bu belge 0.10.0’ın (beş modülün birleştirilmesinin) sonuç raporudur ve o günkü sayıları taşır.**
> Sonraki sürümlerde değişenler: [RELEASE_NOTES.md](RELEASE_NOTES.md). 0.12.0’daki sistem geneli
> iyileştirmenin sonuç raporu (güncel sayılar, düzeltilen hatalar, ölçümler, kalan sınırlar):
> [SISTEM_IYILESTIRME_RAPORU.md](SISTEM_IYILESTIRME_RAPORU.md). Güncel sınırlar her zaman
> [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) dosyasındadır.

Bu rapordaki her sayı bir test ya da ölçüm çıktısından alınmıştır; kaynak dosyası yanında
belirtilmiştir. Ayrıntılar: [TEST_REPORT.md](TEST_REPORT.md), [ACCURACY_REPORT.md](ACCURACY_REPORT.md),
[PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) (üçü de çıktılardan otomatik üretilir).

## 1. Sonuç

Beş bağımsız modül (`ARC_LABS_PC01` … `PC05`) tek bir masaüstü uygulamasında birleştirildi:
**Arc Labs**. Uygulama derleniyor, başlıyor, paketleniyor; bir devre 3D tezgâhta kurulup
simüle ediliyor, şeması ve kartı aynı projeden çıkıyor, üretim dosyaları yazılıyor, proje
kaydedilip yeniden açılıyor. Bu iş akışının tamamı çalışan uygulamada, gerçek fare ve klavyeyle,
otomatik olarak sınandı.

| | |
| --- | --- |
| Bileşen kütüphanesi | **1.790 bileşen:** çekirdek kütüphane (100) + “NOTREDA Component 0.1.0” genişleme paketi (1.690, sürüm 0.10.0 ile eklendi; §3a) |
| Otomatik testler | **1.868 geçti, 0 başarısız, 0 atlanan** (141 dosya): 1.756 birim / entegrasyon / doğruluk + 112 uçtan uca |
| Sayısal doğruluk | 171 karşılaştırmanın 171’i toleransın içinde |
| Paketler | Kurulum programı ve taşınabilir arşiv üretildi; paketlenmiş uygulama çalıştırılarak doğrulandı |
| Durum | **Ön sürüm (0.10.0).** Temel iş akışı doğrulanmıştır; genel yayından önce yapılması gerekenler §14’te |

![3D tasarım çalışma alanı](docs/screenshots/urun-02-3d-tasarim.png)

## 2. Beş modülün entegrasyon durumu

| Modül | Ürün içindeki yeri | Durum |
| --- | --- | --- |
| PC 1 — çekirdek uygulama | `apps/desktop` (kabuk), `packages/core`, `packages/shared` (sözleşme) | Bütünleşik. Kabuk ürünün tek uygulamasıdır; proje durumu ve elektriksel bağlantının tek sahibi çekirdektir |
| PC 2 — 3D motoru | `packages/engine3d` 0.4.0 | Bütünleşik. Kamera, yerleştirme (tıklama ve sürükle-bırak, kendiliğinden çeyrek tur), breadboard, pin yakalama, kablolar, simülasyon sonucunun gösterimi |
| PC 3 — bileşen kütüphanesi | `packages/components` 1.2.0, `assets/` | Bütünleşik. 100 bileşenin tamamı kütüphanede; hiçbiri atılmadı. Modüller arası bağlama tablosu eklendi. 0.10.0: genişleme paketleri (1.690 bileşen) |
| PC 4 — simülasyon motoru | `packages/simulation` 0.1.1 | Bütünleşik. İş parçacığında çalışır; beş analiz, beş ölçü aleti, AVR emülasyonu, SPICE dışa aktarma |
| PC 5 — şematik ve PCB | `packages/pcb-schematic` 0.3.0 | Bütünleşik. Şematik, PCB, 3D PCB, ERC/DRC, yönlendirme, üretim dışa aktarımı; devreyi çekirdekten alır |

Modüllerin önizleme uygulamaları üretim derlemesine alınmadı (paketlerinde geliştirme aracı olarak
durur). Modül kaynaklarında yapılan her değişiklik [INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) §3’te,
genişleme kütüphanesi için yapılanlar §7’de dosya dosya listelenmiştir.

## 3. Sayılar

Kaynak: [COMPONENT_SUPPORT_MATRIX.json](COMPONENT_SUPPORT_MATRIX.json) (bağlama tablosundan ve
modüllerin kütüphanelerinden üretilir).

| Büyüklük | Değer |
| --- | --- |
| Kullanılabilir elektronik bileşen | **1.790** (14 kategori): çekirdek kütüphane 100 + genişleme paketi 1.690 |
| Doğrulanmış 3D model | **1.790**: çekirdek kütüphanenin 100 modeli (ölçüler ve pin konumları denetlenmiş GLB) + genişleme paketinin 1.690 modeli (geometri ve pin çapaları üst veriyle tutarlı, 0,02 mm içinde; hepsi 3D motorun varlık denetiminden uyarısız geçer). Genişleme modellerinde “doğrulanmış” yalnızca bu tutarlılıktır: ölçüleri üretici belgeleriyle karşılaştırılmamıştır ve uygulama bunu söyler |
| Simülasyonu desteklenen bileşen | **58** model (hepsi çekirdek kütüphanede): 57 doğrulanmış (14 tam, 43 basitleştirilmiş) + 1 deneysel (LM386). Ayrıca 16 bileşen yalnızca iletkendir (8 çekirdek: breadboard, kablolar; 8 genişleme: delikli plaketler, köprü, klemensler); 1.716 bileşenin modeli yoktur (34 çekirdek + 1.682 genişleme) |
| Şematik sembolü | **1.771 bileşen şemada çizilir.** Çekirdek: 72 bağlı sembol (21 veri sayfasına göre doğrulanmış, 35 genel, 16 doğrulanmamış) + 21 blok sembol. Genişleme: 536 parça genel sembolle + 1.142 parça pinlerinden üretilen blok sembolle. 19 prototipleme / yardımcı parça (7 + 12) şemada yer almaz |
| PCB ayak izi | **1.744 bileşen bağlı.** Çekirdek 66: 47 doğrulanmış, 17 uyumlu, 2 doğrulanmamış. Genişleme 1.678: 739 doğrulanmış yerleşik ayak izi, 64 doğrulanmamış yerleşik ayak izi, 106 kablo pedi sırası (uyumlu), 769 modelden üretilmiş lehim deseni (doğrulanmamış). Toplam **786 doğrulanmış**; 46 bileşenin ayak izi yok (çekirdekte 27 parça ve 7 prototipleme parçası, genişlemede 12 yardımcı parça) |
| Modüllerin kendi kütüphaneleri | 113 simülasyon modeli (79 hazır), 111 sembol, 46 ayak izi (41 doğrulanmış); genişleme paketinin getirdiği 389 üretilmiş lehim deseni |
| Simülasyon türleri | DC çalışma noktası, geçici durum, AC frekans taraması, DC taraması, canlı (etkileşimli); analog, sayısal ve karışık işaretli |
| Mikrodenetleyiciler | Arduino Uno R3 ve Arduino Nano (ATmega328P, derlenmiş Intel HEX; beş örnek program). Diğer sekiz kartın işlemcisi benzetilmez |
| Ölçü aletleri | Multimetre, 4 kanallı osiloskop, fonksiyon üreteci, ayarlı DC güç kaynağı, lojik analizör (16 kanal) |
| Üretim dışa aktarma biçimleri | Gerber X2, Excellon / XNC, malzeme listesi (CSV), yerleştirme dosyası (CSV), ZIP paketi + rapor |
| Diğer dışa aktarma | Proje verisi (JSON), bağlantı listesi (JSON), malzeme listesi (CSV), SPICE netlist (.cir) |

## 3a. Sürüm 0.10.0: genişleme kütüphanesi

“NOTREDA Component 0.1.0” paketi (`notreda-labs-yeni-bilesenler-0.1.0-20261203.zip`, 1.690
bileşen: GLB model, görüntü ve üst veri) çekirdek kütüphaneye dokunmadan bir **genişleme paketi**
olarak eklendi. Paket `packages/components/scripts/import_expansion.py` ile içe aktarılır
(bildirim dosyasındaki 5.236 dosyanın özeti denetlenir), derleme sırasında her tanım ortak
sözleşmeye göre doğrulanır ve uygulama paketi arka planda yükler. Kurallar:
`packages/components/EXPANSION_PACKAGES.md`; yapılan iş ve giderilen sorunlar:
[INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) §7.

| Çalışma alanı | Kaç bileşen | Nasıl | Doğrulama |
| --- | ---: | --- | --- |
| 3D Tasarım | **1.690** | Paketin kendi GLB modeli; pin çapaları modelden okunur. Breadboard’a uygun 767 parça deliklere oturur (448’i kendiliğinden çeyrek turla) | `int/expansion-3d`: 1.690 model motorun varlık denetiminden uyarısız geçer (801.190 üçgen); 767/767 parça, her bacağı ayrı şeritte oturur. `e2e/13` |
| Şematik | **1.678** | 536 parça düzenleyicinin genel sembolüyle (29 sembol), 1.142 parça pin listesinden üretilen blok sembolle; pin numaraları parçanınkidir | `int/expansion-eda`: her parça çizilir, her pinin sembolde karşılığı vardır. `e2e/13` |
| PCB Tasarımı | **1.678** | 909 parça yerleşik ayak iziyle (modelin pedleri ayak iziyle ≤ 0,13 mm çakışır), 769 parça modelin geometrisinden üretilen 389 lehim deseniyle | `int/expansion-eda`: her pin numarasının pedi vardır; 389 desen düzenleyicinin doğrulayıcısından ve kural denetiminden geçirilir; her parça karta aktarılır. `e2e/13`: aktarma, otomatik yönlendirme, DRC, üretim dosyaları |
| 3D PCB | 1.555 | Karta lehimlenen her parçanın modeli pedlerinin üzerine konur | `int/expansion-eda`: 1.555/1.555, en büyük pin–ped sapması 0,275 mm. `e2e/13` |
| Simülasyon | 0 | Paket simülasyon modeli getirmez; parçalar hesaba katılmaz ve tanılamada bildirilir | `e2e/13` |

Üç çalışma alanının dışında kalanlar ve nedenleri:

- **12 yardımcı parça yalnızca 3D’dedir** (üç soğutucu, lehim istasyonu, dört delikli plaket, kısa
  devre köprüsü, üç kollu klemens): elektriksel bir parça olmadıkları için sembolleri ve ayak
  izleri yoktur; iletken olan sekizi simülasyonda bağlantı kurar.
- **123 parça karta lehimlenmez** (piller, motorlar, fanlar, ölçü aletleri, kablolu modüller):
  kartta uç başına bir kablo pediyle temsil edilir, modeli karta konmaz.

Dürüstlük kayıtları (uygulamada ve belgelerde aynı biçimde söylenir):

- Kaynak paket 1.690 bileşenin **tamamının** teknik verisini “inceleme bekliyor” olarak işaretler.
  İçe aktarma hiçbir elektriksel değer uydurmaz ve bu işareti kaldırmaz; her parçanın ayrıntı
  kartında bildirim vardır.
- Üretilmiş 389 lehim deseni **doğrulanmamıştır**; böyle bir parça içeren kartın üretim raporu
  “Engellendi” durumundadır. İkisi (4 bacaklı RGB LED, 2×6 mm kristal) varsayılan kurallarla ihlal verir.
- Breadboard’a uygun olmayan delikli parçalar (ör. 1,27 mm aralıklı 70 TO-92 parça) deliklere oturmaz.

| | |
| --- | --- |
| ![Genişleme parçaları tezgâhta](docs/screenshots/urun-18-genisleme-3d.png) 3D: genişleme paketinin parçaları breadboard’da | ![Şematik](docs/screenshots/urun-19-genisleme-sematik.png) Şematik: parçanın kendi pin numaralarıyla |
| ![PCB](docs/screenshots/urun-20-genisleme-pcb.png) PCB: yerleşik ve üretilmiş lehim desenleri, yönlendirilmiş | ![3D PCB](docs/screenshots/urun-21-genisleme-pcb-3d.png) 3D PCB: modeller pedlerinin üzerinde |

## 4. Gerçekleşen özellikler ve doğrulama durumları

Özellik bazında tam liste ve kanıtlar: [FEATURE_SUPPORT_MATRIX.md](FEATURE_SUPPORT_MATRIX.md).
“Uçtan uca” = çalışan uygulamada arayüz üzerinden otomatik test.

| Yetenek | Durum |
| --- | --- |
| Proje yönetimi: yeni, aç, kaydet (atomik, yedekli), son projeler, otomatik kaydetme, kurtarma, doğrulama, içe/dışa aktarma | Uçtan uca doğrulandı |
| 3D tezgâh: kütüphaneden sürükle-bırak ve tıklayarak yerleştirme, breadboard’a oturtma, pin yakalama, kablo çizme / silme, taşıma, döndürme, sökme, çoğaltma (kopya boş deliklere oturur), Düzenle menüsü, geri al | Uçtan uca doğrulandı |
| 3D görünüm (5 Aralık 2026): kablo bağlı olduğu parçanın içinden geçmez; 9 V pil başlığı ve banana fiş; malzemesine göre çizilen bileşenler, stüdyo ışığı, yuvarlak yüzeylerde dikişsiz gölgelendirme | Kablo yolu ve pil başlığı uçtan uca doğrulandı (`14`); kablo yolu ve dikişler gerçek modellerle entegrasyon katmanında (`wire-terminals`; `shading-seams`: 1.790 modelin tamamı). Görünüşün kendisi resimlerle gözden geçirildi (1.790 bileşenin her biri çizdirildi; 462 farklı biçim hâlinde incelendi); otomatik bir ölçütü yoktur |
| Kütüphane: 1.790 bileşen; arama (Türkçe harf ayırmadan, ilgiye göre sıralı), kategoriler ve alt gruplar, sayfalama, süzgeçler, favoriler, yetenek göstergeleri, döndürülebilir 3D önizleme, sembol / ayak izi farkının notu, doğrulanmamış veri bildirimi | Uçtan uca doğrulandı; arama sıralaması bütün kütüphaneyle (`library-search`) |
| **Sıfırdan kurulan devre → üretim dosyaları (6 Aralık 2026):** boş tezgâhta kütüphane parçalarıyla kurulan devre; kendiliğinden çizilen şema; önerilen ayak izi, karta aktarma, otomatik yerleşim, otomatik yönlendirme, DRC, üretim dosyaları | Uçtan uca doğrulandı (`16`, fareyle); altı farklı devre entegrasyon katmanında (`pcb-auto-flow`): altısı da tam yönlendi, DRC bulgusuz. Yerleşim ve şema çizimi sezgiseldir |
| Genişleme paketinin parçaları: 3D yerleştirme, kablolama, şematik, karta aktarma, yönlendirme, DRC, 3D PCB, üretim dosyaları, kaydet – yeniden aç | Uçtan uca doğrulandı (`13`); 1.690 bileşenin tamamı entegrasyon katmanında tek tek. **Simülasyon yok; teknik veriler doğrulanmamış** |
| DC çalışma noktası, geçici durum, AC taraması, DC taraması, canlı simülasyon | Uçtan uca doğrulandı; değerler bağımsız hesapla karşılaştırıldı |
| Karışık işaretli simülasyon (Arduino + analog devre) | Uçtan uca doğrulandı |
| Sayısal lojik (74HC serisi, CD4017, 74HC595) | Entegrasyon katmanında doğrulandı (74HC00 doğruluk tablosu); diğer entegreler modülün kendi testleriyle |
| Mikrodenetleyici: Arduino Uno / Nano | Uçtan uca doğrulandı (zamanlama program çevrimleriyle karşılaştırıldı) |
| Beş ölçü aleti | Uçtan uca doğrulandı |
| Simülasyon sonucunun 3D’de gösterimi: LED parlaklığı ve rengi, gerilim ve akım etiketleri | Uçtan uca doğrulandı. Motor mili, röle, ekran: modülün testleriyle |
| Simülasyon tezgâhının yerleşimi: sekme okları, sürüklenen ayırıcı, dar tezgâhta tablolar, başarısız çalışmanın nedeni | Uçtan uca doğrulandı (`17`) |
| SPICE | Dışa aktarma uçtan uca doğrulandı; dosya ngspice 45 ile çözülüp karşılaştırıldı. **İçe aktarma yok** |
| Şematik: otomatik çizim (kaynaktan başlayan sütunlar, bağlantı noktaları, gövdelerden kaçınan hatlar), bileşen ve bağlantı ekleme, değer düzenleme, ERC, netlist | Uçtan uca doğrulandı; çizim kuralları 6–401 sembollü devrelerle entegrasyon katmanında (`schematic-auto-draw`). Ağ etiketleri, notlar, çok sayfa: entegrasyon katmanında |
| 3D ↔ şematik eşzamanlaması; çözülmemiş bağlantının bildirimi; fiziksel bağlantının korunması | Uçtan uca doğrulandı |
| PCB: karta aktarma, ayak izi önerisi ve atama, **otomatik yerleşim**, **otomatik yönlendirme**, DRC | Uçtan uca doğrulandı. Yönlendiricinin her kartı tamamlaması garanti değildir (ölçek ölçümünde 500 bileşenli kartta 798/798) |
| PCB: elle yol, via, bakır alan, kart dış hattı, 4 katman | Modülün kendi testleriyle; bütünleşik uygulamada arayüzden sınanmadı |
| 3D PCB | Uçtan uca doğrulandı (çekirdek kütüphanede 66 bağlı modelin 65’i pedlerine hizalı, Arduino Uno sade gövdeyle; genişleme paketinde karta lehimlenen 1.555 parçanın tamamı). Bağlantı elemanları vidalı klemens ve pin başlığı olarak çizilir |
| **Üretim dosyaları** | Uçtan uca üretildi ve diskten okunarak denetlendi; bağımsız ayrıştırıcılarla (`gerber-parser`, `pcb-stackup`) doğrulandı. **Bir üreticiyle doğrulanmadı.** Doğrulanmamış ayak izi olan kartın raporu “engellendi” durumundadır |

## 5. Kabul ölçütleri

| Ölçüt (görev tanımı §22) | Sonuç | Kanıt |
| --- | --- | --- |
| Tek bir bütünleşik uygulama başlıyor | ✔ | `06`; paketlenmiş uygulama `verify:release` |
| Üretim derlemesi başarılı | ✔ | `npm run build`, `npm run dist` |
| Varsayılan arayüz Türkçe | ✔ | `06`, `shell/01` |
| Gerçek bileşen kütüphanesi kullanılabiliyor | ✔ | `06`: 1.790 tanım, 0 reddedilen |
| Gerçek bileşenler 3D alana yerleştiriliyor | ✔ | `07`, `10`, `13` |
| Fiziksel pinler 3D kablolarla bağlanıyor | ✔ | `07`, `08` |
| Elektriksel bağlantı doğru saklanıyor | ✔ | `07` (ağlar), `reference-circuit`, kaydet – kapat – yeniden aç |
| Temel devreler doğrulanmış simülasyon sonucu veriyor | ✔ | `ACCURACY_REPORT.md`; `07`, `09`, `11`, `12` |
| Şematik işlemleri aynı proje durumunu kullanıyor | ✔ | `07`, `08`; `schematic-from-3d`, `schematic-to-3d` |
| PCB işlemleri aynı bileşen ve ağları kullanıyor | ✔ | `07`; `pcb-workflow` |
| Projeler kaydedilip yeniden açılıyor | ✔ | `07` (uygulama kapatılıp açılır), `shell/02`, `shell/03` |
| Kritik otomatik testler geçiyor | ✔ | 1.868 / 1.868 |
| Çalışma zamanı hataları ve entegrasyon sorunları giderildi | ✔ | [INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) §4 (34 madde); uçtan uca testler hata iletisi ve konsol hatası olmadığını da denetler |
| Eksik ve tamamlanmamış özellikler dürüstçe belgelendi | ✔ | [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md), [FEATURE_SUPPORT_MATRIX.md](FEATURE_SUPPORT_MATRIX.md) |

Görev tanımının §16’daki 19 adımlı referans iş akışı tek bir uçtan uca testtir
(`tests/e2e/product/07-reference-workflow.test.mjs`); hiçbir adımı atlanmamış ya da taklit
edilmemiştir.

## 6. Test sonuçları

Kaynak: `tests/results/unit-integration-summary.json`, `tests/e2e/results/e2e-summary.json`.

| Test grubu | Dosya | Test | Geçen | Başarısız |
| --- | ---: | ---: | ---: | ---: |
| `@notreda/core` (PC 1) | 7 | 113 | 113 | 0 |
| `@notreda/engine3d` (PC 2) | 36 | 474 | 474 | 0 |
| `@notreda/components` (PC 3) | 8 | 54 | 54 | 0 |
| `@notreda/simulation` (PC 4) | 21 | 576 | 576 | 0 |
| `@notreda/pcb-schematic` (PC 5) | 19 | 312 | 312 | 0 |
| `@notreda/desktop` (kabuk) | 4 | 45 | 45 | 0 |
| Modüller arası (`tests/unit`, `integration`, `accuracy`) | 28 | 182 | 182 | 0 |
| Uçtan uca (gerçek uygulama) | 18 | 112 | 112 | 0 |
| **Toplam** | **141** | **1.868** | **1.868** | **0** |

Jumper düzeltmesi ayrıca 10 motor birim testi ve 1 gerçek uygulama testiyle korunur. Motor–DT830B–breadboard sahnesinde kalıcı çizimin 264 üçgeninin hiçbiri ölçü aletini kesmedi; fare önizlemesi de kesişimsizdi. Kaynak ve görüntü: [INTEGRATION_REPORT.md §9](INTEGRATION_REPORT.md#9-jumper--ara-gövde-çakışması), [önce/sonra](docs/screenshots/jumper-multimetre-once-sonra.png).

Öğrenci taraması (5–6 Aralık 2026) 61 test ekledi: şematik / PCB modülünde 23 (otomatik yerleşim,
ayak izi önerisi, sayı yazımı, referans yazısının yeri, 3D gövdeler, doğrulanan desenlerin
ölçüleri), modüller arasında 23 (altı devrenin sıfırdan üretim dosyalarına gitmesi, otomatik şema
çizimi, kütüphane araması), 3D motorunda 1 ve uçtan uca 14 (`16-scratch-to-board`,
`17-workbench-layout`, `18-bench-extras`). İki test aynı devrenin her kurulduğunda **aynı şemayı ve
aynı kartı** verdiğini denetler: şema çizimi bir ara rastgele ağ kimliklerine bağlıydı ve aynı devre
dört kurulumdan birinde ters sırada çiziliyordu; bu, son doğrulama sırasında yakalanıp giderildi.

Modüller arası ve uçtan uca testlerde sahte nesne kullanılmaz; uçtan uca testlerde yalnızca
işletim sisteminin dosya aç/kaydet pencereleri sabit yanıtla değiştirilir. Atlanan test yoktur.

Sürüm 0.10.0 ile eklenen 55 testin 29’u genişleme paketinin 1.690 bileşenini tek tek denetler
(`tests/integration/expansion-library`, `expansion-eda`, `expansion-3d`), 9’u uçtan uca testtir
(`13-expansion-parts` 8 test, `06` içinde 1 test), kalanı paketlerin kendi testleridir
(yerleştirme, genişleme paketi yükleyicisi, iş parçacığı yükü, park satırları). Var olan iki uçtan
uca test yeni davranışa göre güncellendi: buton artık R’ye basılmadan orta oluğa oturur (`07`),
şemadaki bileşen listesi 1.771 parçayı 200’lük sayfayla sunar (`08`).

## 7. Sayısal doğruluk

Kaynak: `tests/accuracy/results/*.json`. Beklenen değerler motordan bağımsız hesaplanır
(kapalı biçimli formül, Shockley denkleminin ayrı çözümü, doğruluk tablosu, program çevrimi sayımı).

| Grup | Karşılaştırma | En büyük hata |
| --- | ---: | --- |
| Doğrusal devreler (gerilim bölücü, seri/paralel, RC şarj) | 22 | göreli 1,6·10⁻⁶ (RC eğrisi); DC değerlerde 10⁻¹⁵ düzeyi |
| Diyot, LED, transistörlü anahtar | 23 | diyot/LED: göreli 4·10⁻¹¹; transistör, el hesabına göre %0,5 |
| Sayısal lojik ve Arduino (zamanlama, PWM, ADC, giriş) | 14 | frekans ve görev oranı: göreli 3·10⁻⁶ |
| Ölçü aletleri (multimetre, fonksiyon üreteci, DC kaynak) | 17 | göreli 3,8·10⁻⁵ |
| DC taraması ve lojik analizör | 25 | 10⁻¹³ V |
| 3D modellerin ayak izine hizalanması (çekirdek kütüphane) | 66 | pin–ped sapması en çok 0,29 mm (65 model hizalı) |
| Genişleme paketi: modellerin ayak izine hizalanması | 2 | karta lehimlenen 1.555 parçanın 1.555’i hizalı; en büyük sapma 0,275 mm |
| Genişleme paketi: 3D motorda modeller ve breadboard | 2 | 1.690 modelin 1.690’ı uyarısız; breadboard’a uygun 767 parçanın 767’si oturur |

Çalışan uygulamada: referans devrede LED akımı beklenen değerden en çok ‰1 sapar (uygulama
27 °C’de 21,051 mA; 25 °C için beklenen 21,063 mA; aynı devre 25 °C’de 2·10⁻¹³ içinde aynıdır);
gerilim bölücü 10⁻⁶ içinde; RC eğrisi 0,02 V içinde; Arduino programının 999,375 Hz’lik kare
dalgası osiloskopta ‰5 içinde; AC taramasının bulduğu köşe frekansı %1 içinde. Dışa aktarılan SPICE
dosyasını **ngspice 45** çözdüğünde düğüm gerilimleri uygulamanınkilerle göreli 10⁻⁶ içinde aynıdır.

## 8. Performans

Kaynak: `benchmarks/results/app-benchmarks.json`. Ölçüm bilgisayarı: Intel Core 7 240H
(16 mantıksal çekirdek), 23,6 GB RAM, Windows 11, tümleşik Intel grafik birimi. Pencereler ekran
dışında; bilgisayar ölçüm sırasında olağan kullanımdaydı.

| Ölçüm | Değer |
| --- | --- |
| Başlangıç (5 başlatmanın ortancası) | pencere hazır 297 ms; karşılama ekranı 0,44 s; dört modül etkin 0,51 s; kütüphanenin tamamı (1.790 tanım, hepsi sözleşmeye göre denetlenmiş) 0,84 s |
| Paketlenmiş uygulama | pencere hazır 302 ms (6 Aralık paket doğrulamasının başlatması, tek ölçüm) |
| Bellek (4 sürecin çalışma kümesi toplamı) | karşılama 554 MB; örnek proje açık 650 MB; beş çalışma alanı açıldıktan sonra 761 MB |
| Boşta CPU | tek çekirdeğin %0,1’i; girdi yokken kare çizilmez |
| Çalışma alanının ilk açılışı | Şematik 125 ms, PCB 56 ms, 3D PCB 383 ms, Simülasyon 166 ms |
| Kütüphane paneli, 1.790 bileşen | arama 13–24 ms (“direnç”, “lm358”, “işlemsel yükselteç”, “stm32”); en geniş arama (“a”: 1.753 sonuç, 638 satır) 170 ms; en büyük kategorinin açılması 12 ms; şematik düzenleyicinin 1.771 parçayla ilk açılışı 165 ms |
| 3D, 500 bileşen + 749 kablo | 339 bin üçgen, 765 çizim çağrısı, 144 kare/s, kare başına 3,3 ms CPU, 760 MB |
| 3D, 500 bileşen (10 model, GPU örneklemesi) | 46 çizim çağrısı, 144 kare/s, kare başına 0,9 ms CPU |
| 3D, çekirdek kütüphane × 5 (500 bileşen, 100 model) | 636 bin üçgen, 143 kare/s, 819 MB |
| 3D, genişleme paketinden 500 **farklı** parça | 233 bin üçgen, 2.075 çizim çağrısı, 102 kare/s (üç dönüşte 102–106), kare başına 8,7 ms CPU, 1.140 MB |
| Simülasyon, 500 bileşen | DC: düğmeden sonuca 91 ms (motor 2,7 ms); geçici durum 1000 adım: 552 ms |
| PCB, 500 bileşen (modülün ölçümü) | otomatik yönlendirme 3,9 s (798/798), DRC 0,55 s |
| Arayüz paketi | 3,83 MB; başlangıçta 519 kB yüklenir, 20 betik ilk kullanımda |

Değerler 6 Aralık 2026’da, son derlemeyle (öğrenci taramasının değişiklikleri dahil: ilgiye göre
sıralayan arama, yeni otomatik şema çizimi) yeniden ölçülmüştür; PCB satırı modülün kendi, daha
önceki ölçümüdür. Kare/s değeri ekranın yenileme hızıyla sınırlıdır; her dönüş art arda üç kez
ölçülür ve ortancası verilir. Başka donanımda, harici GPU ile ve 500’den fazla bileşenle ölçüm
yapılmamıştır. Ölçümler olağan kullanımdaki bir bilgisayarda alındığından çalıştırmadan
çalıştırmaya değişir (5 Aralık’taki ölçümde en ağır sahne 83, bu ölçümde 102 kare/s çıktı; kare
başına CPU süresi 10,8 ve 8,7 ms): donanımdan bağımsız karşılaştırma için kare başına CPU süresine
bakılmalıdır ([KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) §7). 0.9.0’a göre: 18 kat büyüyen
kütüphane örnek proje açıkken belleği 553 MB’den 650 MB’ye çıkarmıştır; başlangıç süreleri uzamadı,
çünkü genişleme paketi arayüzü bekletmeden arka planda okunur.

## 9. Giderilen entegrasyon sorunları

34 madde [INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) §4’te, her biri doğrulayan testiyle
listelenmiştir. En önemlileri:

- Aynı parça dört modülde dört ayrı kimlik ve pin adıyla tanımlıydı → tek bağlama tablosu; projede yalnızca kütüphane kimlikleri.
- 3D motoru kütüphanenin GLB kuralını (pin çapaları, örneklemeli delikler, malzeme bağlamaları) okuyamıyordu.
- Simülasyon motorunun proje, istek ve sonuç biçimi sözleşmeden farklıydı → iki yönlü, doğrulanan çeviri katmanı.
- **Canlı simülasyon varsayılan ayarlarla hemen başarısız oluyordu**; motor gerçek zamanı tutmuyordu (3,6 kat hızlı).
- **“DC tarama” seçildiğinde tarama yerine çalışma noktası hesaplanıyordu**; başarılı AC taraması iki sahte hata listeliyordu.
- Lojik analizör hiç veri göstermiyordu.
- Şemada pilin “değeri” iç direnci olarak yazılıyordu (malzeme listesinde de).
- Şematik düzenleyici kendi demo kataloğunu sunuyordu; 21 parçanın sembolü yoktu.
- Devrenin iki sahibi olma riski → düzenleyiciler denetimli kipte, tek geri alma geçmişi.
- Şemadan, tezgâhta fiziksel olarak kurulu bağlantı silinebiliyordu.
- 3D PCB’de modellerin başlangıç noktası ayak iziyle uyuşmuyordu.
- Bileşen kütüphaneden 3D alana sürüklenemiyordu; kütüphanede 3D önizleme yoktu; SPICE üreteci uygulamadan kullanılamıyordu.
- Paketleme çalışma alanı kökünü bilmiyordu; lisans bildirimi pakete giren kitaplıkların bir kısmını içermiyordu.

Sürüm 0.10.0’da genişleme kütüphanesi eklenirken bulunan 17 sorun (G1 – G17) aynı raporun §7.4’ündedir.
En önemlileri:

- 3D motoru paketin GLB üst verisini tanımıyordu; breadboard’a bırakılan entegreler orta oluğun iki
  yanına değil bir şeridin üzerine oturuyordu → üçüncü varlık kuralı; kendiliğinden çeyrek tur.
- Paketteki kılıfların çoğu için ayak izi yoktu → modelin geometrisinden üretilen, “doğrulanmadı”
  işaretli 389 lehim deseni; parçanın kendi pin numaralarıyla sembol ve ped eşlemesi.
- Düzenleyiciler büyük katalog için hazır değildi: kayıtlı bütün tanımlar her kural denetiminde iş
  parçacığına kopyalanıyor, bileşen listesi 1.771 satırı birden çiziyor, çok sayıda parçanın karta
  aktarımı belgenin koordinat sınırını aşıyordu.
- Yetenek göstergeleri “var ama verisi doğrulanmadı” durumunu söyleyemiyordu.

5–6 Aralık 2026’da uygulama bir öğrencinin kullanacağı gibi, örnek projeler olmadan baştan sona
kullanıldı; bulunan 20 sorun grubu (T1 – T20) aynı raporun §10’undadır. En önemlileri:

- Sıfırdan kurulan bir devrenin karta gitmesi elle çok adım istiyordu: ayak izi kararı sağ panelin
  dibindeydi, kart dışı parça için öneri yoktu, ayak izleri tek tek sürükleniyordu → öneri, tek
  tıkla atama, **Otomatik Yerleştir**.
- LED içeren her kartın üretim raporu “Engellendi” idi → altı desen üretici çizimleriyle doğrulandı
  (35 → 41 / 46); 17 parça daha karta aktarılabiliyor (49 → 66 / 93).
- Otomatik şema çizimi okunmuyordu (tek sıra, dolanan hatlar) → sütun yerleşimi, bağlantı noktaları.
- Kütüphane araması “direnc” yazınca bir şey bulmuyor, “555” yazınca 2N5551’i öne getiriyordu.
- Simülasyon tezgâhında sekmeler ve tablolar kesiliyordu; başarısız çalışmanın nedeni tezgâhta yazmıyordu.

## 10. Kalan sınırlamalar

Tam liste: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md). Kullanıcıyı en çok etkileyenler:

- **Genişleme paketinin 1.690 bileşeninin teknik verisi doğrulanmamıştır** (kaynak paket hepsini “inceleme bekliyor” olarak işaretler) ve **simülasyon modelleri yoktur**: 3D’de, şemada ve kartta kullanılabilirler, hesaba katılmazlar.
- **769 genişleme parçası modelden üretilmiş, doğrulanmamış lehim deseni kullanır;** böyle bir kartın üretim raporu “engellendi” durumundadır. İki desen varsayılan tasarım kurallarıyla ihlal verir.
- Genişleme paketinde parçaya özel çizilmiş sembol yoktur (536 genel sembol, 1.142 blok sembol); 123 parça karta lehimlenmez (kablo pedleri); breadboard’a 767 parça oturur, 1,27 mm aralıklı TO-92’ler oturmaz.
- **Yerleşik 46 ayak izinin beşi doğrulanmamıştır** (`bluepill_socket`, `buzzer_12mm_p7.6`, `led_0805`, `radial_p5.08`, `soic16`): birini kullanan kartın üretim raporu “engellendi” durumundadır (dosyalar yine de yazılır). LED, 7 parçalı gösterge ve Uno / Nano / ESP32 desenleri 5 Aralık 2026’da doğrulandı.
- **Çekirdek kütüphanenin 34 bileşeninin simülasyon modeli yok** (sayısal sensörler, ekranlar, servo ve adım motoru, JFET, tristör, triyak, optokuplör, köprü doğrultucu, sekiz geliştirme kartı…); 43 model basitleştirilmiştir.
- Mikrodenetleyici emülasyonu yalnızca Arduino Uno / Nano; derleyici yok (HEX dosyası yüklenir).
- **Çekirdek kütüphanenin 27 parçasının kendi ayak izi yok** (potansiyometre, trimpot, röle, döner kodlayıcı, köprü doğrultucu, bobinler, yedi geliştirme kartı…): karta bir bağlantı elemanıyla (klemens, pin başlığı) aktarılırlar. Arduino Uno’nun 3D modeli kartta hizalanamıyor.
- **Otomatik yerleşim ve otomatik şema çizimi sezgiseldir:** yoğun devrelerde hatlar kesişebilir, parçaları elle düzeltmek gerekebilir; Arduino Uno kalkanında parçalar kalkanın yanına konur.
- Şematikte yapılan bağlantı için tezgâhta kablo otomatik çizilmez (“çözülmemiş” olarak listelenir).
- Jumper, bağlı olduğu ve aradaki parçaların gövde kutularını dolaşır. Çakışan sabit uçlarda açık yol garanti edilmez; çözülemeyen esnek rota turuncu gösterilir. Kablolar birbirinden kaçmaz. Bileşenlerin görünüşü malzeme adından türetilir; modellere ayrıntı eklenmez.
- SPICE dosyası içe aktarılamaz; AC taramasında bileşen akımları kaydedilmez.
- Canlı simülasyonun hızı bilgisayara bağlıdır (Arduino devresi bu bilgisayarda gerçek zamanın 0,8–1,6 katı).
- PCB’de elle yönlendirme, bakır alan ve 4 katman bütünleşik uygulamada arayüzden sınanmadı.
- Üretim dosyaları bir üreticiyle doğrulanmadı.

## 11. Güvenlik ve lisans

**Güvenlik** ([SECURITY_REPORT.md](SECURITY_REPORT.md); 9 uçtan uca testle doğrulanır): arayüz süreci
korumalı alanda (sandbox), bağlam yalıtımı açık, arayüzde Node.js erişimi yok; katı içerik
güvenliği politikası; IPC girdileri doğrulanır, dosya yolları arayüzden alınmaz; uygulama
protokolü yalnızca uygulamanın kendi dosyalarını sunar; **ağ isteği yapılmaz**, telemetri yok;
pencere açma ve dışarıya gezinme engellenir; içe alınan projeler şema ve bütünlük doğrulamasından
geçer, proje içeriği kod olarak çalıştırılmaz; paketlenmiş yürütülebilir dosyada Electron
sigortaları (Node seçenekleri, `--inspect`, ASAR dışı yükleme) kapalıdır.

**Lisans** ([LICENSE_NOTICES.md](LICENSE_NOTICES.md); kurulu 394 paketten üretilir):

- Uygulamayla dağıtılan üçüncü taraf yazılımlar: Electron, React, three.js, avr8js, fflate,
  lucide (MIT / ISC), clipper-lib (Boost 1.0), Inter ve JetBrains Mono (OFL 1.1). GPL/LGPL/AGPL
  lisanslı hiçbir bileşen dağıtılmaz; bildirimler pakete eklenir ve Yardım › Lisans Bildirimleri’nde gösterilir.
- ngspice yalnızca geliştirme testlerinde kullanılır, dağıtılmaz.
- 3D modeller, semboller ve ayak izleri modüllerin kendi betikleriyle üretilmiş özgün varlıklardır.
- Genişleme paketi: modeller paketin kendi parametrik Blender şablonlarının çıktısıdır (üçüncü taraf
  model, doku ya da CAD verisi yoktur; paketin bildirimleri
  `packages/components/expansions/notreda-component-0.1.0/LICENSE_NOTICES.md` ve `LEGAL_COMPLIANCE.md`).
  Paketin GPL-3.0-or-later lisanslı üretim betikleri çalışma alanına alınmadı ve dağıtılmaz.
  Üretici adları ve parça numaraları yalnızca tanımlama amacıyla kullanılır.
- **Sahibin kararına bırakılanlar:** ürünün lisansı seçilmedi (`UNLICENSED`); Arduino kart
  ölçülerinin CC BY-SA 4.0 lisanslı kart dosyalarından *ölçü referansı* olarak okunmuş olması
  hukuki değerlendirmeye sunulmuştur; kurulum dosyası **imzalanmamıştır**.
- Çevrimiçi güvenlik taraması (`npm audit`) çalıştırılmadı.

## 12. Derleme ve çalıştırma

Gereksinim: Windows 10/11 x64, Node.js ≥ 22.18 (24.16 ile denendi), npm ≥ 10.

```powershell
cd ARC_LABS_FINAL
npm ci                 # bağımlılıklar
npm run build          # paketler + varlıklar + uygulama
npm start              # uygulamayı başlatır

npm run verify         # derleme + tip denetimi + bütün testler (uçtan uca dahil, ≈ 6 dk)
npm run dist           # release/ altında kurulum programı ve taşınabilir arşiv
npm run verify:release # dağıtım dosyalarını doğrular
```

Yeni bir bileşen paketi eklemek: `python packages\components\scripts\import_expansion.py --package <paket.zip>`,
ardından `npm run build` (ayrıntı: `packages/components/EXPANSION_PACKAGES.md`).

Kurulu ürün için Node.js ya da başka bir araç gerekmez. Kullanım:
[docs/KULLANIM_KILAVUZU.md](docs/KULLANIM_KILAVUZU.md); geliştirme:
[docs/GELISTIRICI_KILAVUZU.md](docs/GELISTIRICI_KILAVUZU.md).

## 13. Dağıtım dosyaları

Klasör: `ARC_LABS_FINAL/release/` (kaynak: `release/release-verification.json`).

| Dosya | Boyut | SHA-256 |
| --- | ---: | --- |
| `release/Arc-Labs-Setup-0.10.0-x64.exe` — kurulum programı | 137,4 MiB | `1aac7615f9825555a2e3755608888fa2d8b8e0ae0685b81a641e964a88805786` |
| `release/Arc-Labs-0.10.0-x64-portable.zip` — taşınabilir sürüm | 168,7 MiB | `87b3df99f53dd5f346e75b46fbfda330f9673c01bd59fdef9178cd36df55edd2` |
| `release/win-unpacked/Arc Labs.exe` — paketlenmiş uygulama (kurmadan çalışır) | — | — |

Doğrulama (`npm run verify:release`, tümü geçti): paketlenmiş uygulama ve açılmış taşınabilir arşiv
başlatıldı; uygulamanın kendi günlüğünden paketlenmiş olduğu, dört modülün etkinleştiği,
kütüphanenin 1.790 tanım yüklediği (100 çekirdek, 1.690 genişleme; reddedilen yok), örnek projenin
modelleriyle çizildiği ve hiçbir uyarı ya da hata yazılmadığı okundu; kurulum programının içerdiği
3.907 dosya doğrulanan uygulamayla karşılaştırıldı. **Kurulum programı çalıştırılmadı** (bu
bilgisayarın kullanıcı profilini değiştirirdi) ve **imzalı değildir**. Önceki sürümün dosyaları
(`NOTREDA-Labs-Setup-0.9.0-x64.exe`, `NOTREDA-Labs-0.9.0-x64-portable.zip`) klasörde durmaktadır.

## 14. Sürüme hazır olma değerlendirmesi

**Ön sürüm olarak hazır:** deneme, eğitim ve iç kullanım için dağıtılabilir. Uygulama kararlı
biçimde derleniyor ve paketleniyor; temel iş akışı ve doğrulanmış özellikler otomatik testlerle
korunuyor; eksikler uygulamanın içinde ve belgelerde açıkça söyleniyor.

**Genel yayın (1.0) için hazır değil.** Önce yapılması gerekenler:

1. Kurulum programının temiz bir Windows 10 ve Windows 11 bilgisayarında çalıştırılarak denenmesi (kurulum, kısayollar, `.arclabs` ilişkilendirmesi, kaldırma).
2. Kod imzalama sertifikası ve imzalı kurulum dosyası.
3. Ürün lisansının seçilmesi; Arduino kart ölçüleri için hukuki değerlendirme.
4. Doğrulanmamış beş yerleşik ayak izinin (`bluepill_socket`, `buzzer_12mm_p7.6`, `led_0805`, `radial_p5.08`, `soic16`) üretici çizimleriyle doğrulanması; üretim dosyalarının bir PCB üreticisiyle denenmesi.
5. Genişleme paketinin teknik verilerinin (bacak işlevleri, anma değerleri) ve üretilmiş 389 lehim deseninin üretici belgeleriyle karşılaştırılması; o zamana kadar bu parçalar uygulamada “doğrulanmadı” olarak gösterilmeye devam eder.
6. Farklı donanımlarda (düşük donanım, harici GPU) performans denemesi; `npm audit`.
7. İsteğe bağlı: modeli olmayan bileşenler için simülasyon modelleri, çekirdek kütüphanenin 27 parçasının kendi ayak izleri (potansiyometre, röle, trimpot…), SPICE içe aktarma.

## 15. Ekran görüntüleri

Hepsi çalışan uygulamadan, uçtan uca testler sırasında alınmıştır (`docs/screenshots`: ürünün 52
görüntüsü, `docs/screenshots/kabuk` altında kabuğun 20 görüntüsü). Genişleme paketinin görüntüleri §3a’dadır.
3D görünümün önceki ve yeni çizimini yan yana gösteren üç resim (`docs/screenshots/gorunum-once-sonra-*.png`)
test dışıdır: çalışan uygulamadan bir betikle alınan resimlerden birleştirilmiştir.

![Önce ve sonra: kablolar ve 9 V pil başlığı](docs/screenshots/gorunum-once-sonra-kablo.png)

Öğrenci taramasının önce / sonra resimleri (`docs/screenshots/tarama-once-sonra-*.png`) de aynı
biçimde, çalışan uygulamadan alınan oturum resimlerinden birleştirilmiştir.

![Önce ve sonra: sıfırdan kurulan devrenin kartı](docs/screenshots/tarama-once-sonra-pcb.png)

![Önce ve sonra: otomatik şema çizimi](docs/screenshots/tarama-once-sonra-sematik.png)

| | |
| --- | --- |
| ![Simülasyon](docs/screenshots/urun-03-simulasyon-led-yaniyor.png) Simülasyon: LED hesaplanan akımla yanıyor | ![Şematik](docs/screenshots/urun-05-sematik.png) Şematik |
| ![PCB](docs/screenshots/urun-07-pcb-yonlendirilmis.png) PCB: yönlendirilmiş kart | ![3D PCB](docs/screenshots/urun-09-pcb-3d.png) 3D PCB |
| ![Osiloskop](docs/screenshots/urun-16-osiloskop-arduino.png) Arduino programı ve osiloskop | ![Üretim](docs/screenshots/urun-10-uretim-dosyalari.png) Üretim dosyaları ve rapor |
| ![AC taraması](docs/screenshots/urun-27-ac-taramasi.png) AC taraması | ![Kütüphane](docs/screenshots/urun-13-kutuphane-ayrinti.png) Kütüphane: 3D önizleme |
| ![Gruplar](docs/screenshots/urun-15-genisleme-gruplari.png) Kütüphane: genişleme paketinin grupları | ![Ayrıntı](docs/screenshots/urun-16-genisleme-ayrinti.png) Genişleme parçası: teknik değerler ve doğrulanmamış veri bildirimi |

## 16. Özgün klasörler ve depo

- `ARC_LABS_PC01` … `PC05` **değiştirilmedi:** ilk entegrasyonda işe başlamadan önce alınan
  SHA-256 dökümündeki 1.823 dosyanın tamamı iş bittiğinde aynı özetle yerindeydi; 0.10.0 çalışmasının
  sonunda da `git status` bu beş klasörde hiçbir değişiklik göstermez.
- Bütün çalışma `ARC_LABS_FINAL` içindedir. 0.9.0 klasörünü depo sahibi kendisi işlemiştir
  (`abc7152`). 0.10.0 (genişleme kütüphanesi, Arc Labs adı, klasör adları) depo sahibinin isteğiyle
  5 Aralık 2026’da işlenip `https://github.com/Vladislaus35/Arc-Labs` deposuna gönderildi (`147de69`).
  Aynı günün 3D görünüm değişiklikleri (kablo başlıkları, bileşenlerin görünüşü ve jumperların aradaki gövdeleri dolaşması) ve
  5–6 Aralık’taki öğrenci taramasının düzeltmeleri (otomatik şema çizimi, PCB akışı, kütüphane araması,
  simülasyon tezgâhı; [INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) §10) çalışma ağacındadır;
  işlenmedi ve gönderilmedi. Genişleme paketinin kaynak arşivi
  (`notreda-labs-yeni-bilesenler-0.1.0-20261203.zip`) yalnızca okunmuştur ve depoda izlenmez.
- Depo sahibinin istediği bu gönderim dışında hiçbir şey yayımlanmadı ve başka bir dış hizmete
  yüklenmedi; sisteme yazılım kurulmadı, para harcanmadı.

## 17. Belgeler

| Belge | Konu |
| --- | --- |
| [README.md](README.md) | Genel bakış, komutlar |
| [docs/KULLANIM_KILAVUZU.md](docs/KULLANIM_KILAVUZU.md) · [docs/GELISTIRICI_KILAVUZU.md](docs/GELISTIRICI_KILAVUZU.md) | Kullanıcı ve geliştirici kılavuzları |
| [ARCHITECTURE.md](ARCHITECTURE.md) · [SHARED_CONTRACT.md](SHARED_CONTRACT.md) | Mimari, veri sözleşmesi |
| [COMPATIBILITY_MATRIX.md](COMPATIBILITY_MATRIX.md) · [INTEGRATION_REPORT.md](INTEGRATION_REPORT.md) | Modüllerin denetimi, entegrasyonda yapılanlar |
| [packages/components/EXPANSION_PACKAGES.md](packages/components/EXPANSION_PACKAGES.md) | Genişleme paketleri: içe aktarma kuralları, paketin sayıları |
| [FEATURE_SUPPORT_MATRIX.md](FEATURE_SUPPORT_MATRIX.md) · [COMPONENT_SUPPORT_MATRIX.json](COMPONENT_SUPPORT_MATRIX.json) | Özellik ve bileşen bazında destek |
| [TEST_REPORT.md](TEST_REPORT.md) · [ACCURACY_REPORT.md](ACCURACY_REPORT.md) · [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) | Ölçülen sonuçlar |
| [SECURITY_REPORT.md](SECURITY_REPORT.md) · [LICENSE_NOTICES.md](LICENSE_NOTICES.md) | Güvenlik, lisanslar |
| [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) · [RELEASE_NOTES.md](RELEASE_NOTES.md) | Sınırlamalar, sürüm notları |
