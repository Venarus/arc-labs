# SISTEM_IYILESTIRME_RAPORU — Sistem Geneli İşlevsellik, Kalite ve Güvenilirlik İyileştirmesi

Arc Labs 0.11.1 → 0.12.0 · 12 Aralık 2026

Bu rapor, “sistem geneli işlevsellik, kalite ve güvenilirlik iyileştirmesi” görevinde yapılanları,
ölçülenleri ve **yapılamayanları** anlatır. Buradaki her sayı bir test ya da ölçüm çıktısından
alınmıştır; kaynağı yanında yazar. Otomatik üretilen raporlar: [TEST_REPORT.md](TEST_REPORT.md),
[ACCURACY_REPORT.md](ACCURACY_REPORT.md), [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md). Sürüm
notları: [RELEASE_NOTES.md](RELEASE_NOTES.md); kalan sınırların tam listesi:
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

Çalışma yerinde yapıldı: uygulama yeniden yazılmadı, 0.11.1’in üzerine geliştirildi. Başlamadan önce
geri dönüş noktası olarak `yedek-0.11.1-sistem-iyilestirme-oncesi` etiketi kondu.

## 1. Kısa sonuç

| İstenen | Yapılan | Kalan |
| --- | --- | --- |
| Her bileşenin kendi işlevini yerine getirmesi; simülasyon kapsamı | Simüle edilen bileşen **80 → 1.168** (kütüphanenin %4,5’inden %65’ine); ayrıca 120 bileşen iletken | **505 bileşen simüle edilmiyor** (mikrodenetleyici kartları, sensör modülleri, seri arayüzlü ekranlar, anahtarlamalı regülatörler …). Aile modelleri paketin **doğrulanmamış** verisini kullanır |
| Doğru kurulan devrenin çalışmaması | **23 hata** bulundu ve giderildi (§4): 18’i simülasyon motorunda ve çeviri katmanında, 1’i bileşen kütüphanesinde, 4’ü PCB’de. Davranışı değiştiren her düzeltmeyi bir test korur | Başka parçalarda benzer veri hatası olup olmadığı tek tek denetlenmedi |
| 3D’de doğrudan etkileşim | Elle çalıştırılan bileşen **16 → 35**, kontrol **30 → 71**; simülasyonla canlanan bileşen **6 → 20** | 1.738 bileşen durağan; genişleme paketinin motorları, servoları, 7 parçalı göstergesi hareket etmiyor / ışımıyor |
| 3D model kalitesi (Blender) | 19 modelde hareketli parça kendi düğümüne ayrıldı (geometri üçgen üçgen aynı) | **Modellerin görünüşü yeniden çizilmedi.** 1.793 modelin tek tek görsel denetimi ve yeniden modellenmesi yapılmadı |
| Yüzlerce, tercihen binlerce eğitim devresi | **226 özgün devre**, 14 konu, 993 değeri el hesabıyla doğrulanmış | Binlerce değil; metinler yalnızca Türkçe |
| Çalışma alanları eşzamanlaması | 226 devrenin tamamında şema çizimi, karta aktarım, yönlendirme ve kural denetimi sınandı; bulunan hatalar giderildi | Otomatik şema çizimi ve yerleşim sezgisel olmayı sürdürüyor |
| PCB’ye aktarım, kart boyutu | **Kartı Sığdır** (otomatik kart boyutu), yönlendirici düzeltmeleri (1,5–4,8 kat hızlı, daha az via, belirlenimci), SIP-9 ayak izi | Proteus/ARES düzeyinde kapsamlı bir araç seti eklenmedi; yönlendirici bir ızgara aramasıdır |
| Kullanım kolaylığı | Devre Kütüphanesi (karşılama ekranı, Ctrl+L), kart boyutu önerisi, yanlış uyarıların kaldırılması | Arayüzün genel yeniden tasarımı yapılmadı; 0.11.0’da gelen kablo rengi paleti ve 3D kontroller korundu |
| Ölçü aletleri | Dört tezgâh aleti korundu; boş giriş / boş kanal uyarıları düzeltildi, fonksiyon üreteci AC taramasının girişi olabiliyor | Paketteki 18 laboratuvar aleti modeli yalnızca görsel |
| Performansın korunması | Aynı bilgisayarda 0.11.1 ile art arda ölçüldü (§13): başlangıç, kare hızları ve simülasyon süreleri aynı, yönlendirme 1,5–4,8 kat hızlı | Bellek ≈ %3 arttı; arayüz paketi %7 büyüdü; şematik ve simülasyon çalışma alanlarının ilk açılışı 18 ve 27 ms uzadı |
| Doğrulama | **2.376 otomatik test geçti, 0 başarısız** (0.11.1’de 2.038) | Gerçek donanımda ölçüm yapılmadı; kurulum programı çalıştırılarak denenmedi |

## 2. Korunan işlevler

- **Proje biçimi aynıdır** (sözleşme 1.0.0). 0.10.0’ın ürettiği dört proje dosyası bu sürümde açılıp
  çalıştırılır (`tests/integration/old-projects.test.ts`, e2e/20).
- **0.11.1’in 2.038 testinin tamamı bu sürümde de çalışır ve geçer.** Hiçbir test silinmedi ya da
  atlanmadı. Beklentisi değişen testler yalnızca sayının bilinçli değiştiği yerlerdir: simüle edilen
  parça sayısı (80 → 1.168; SİM süzgeci 1.288), ayak izi sayısı (1.744 → 1.745; yerleşik 46 → 47),
  önyükleme köprüsündeki yeni `circuits` ad alanı.
- Beş çalışma alanı, dört örnek proje, tezgâh ölçü aletleri, 3D kontroller, kablo renkleri, kabloların
  birbirine yol vermesi, üretim dosyaları, proje kaydetme ve kurtarma: hepsinin uçtan uca testleri
  (e2e/05–20, kabuk/01–04) geçer.
- **Bağımlılıklar değişmedi:** yeni paket eklenmedi, hiçbir sürüm değiştirilmedi (`package-lock.json`
  yalnızca uygulama sürüm numarasında farklı).
- Modül sınırları korundu: beş modül paketi birbirini içe aktarmaz; aile modelleri bileşen paketinde,
  davranış modelleri simülasyon paketinde, kart boyutu şematik-PCB paketinde, devre kütüphanesi kendi
  klasöründedir (`education/`).
- `ARC_LABS_PC01` … `PC05` özgün klasörlerine dokunulmadı.

## 3. Eklenen işlevler

### 3.1 Devre Kütüphanesi

Karşılama ekranından, Dosya menüsünden ve Ctrl+L ile açılan, 14 konuda 226 devrelik bir kütüphane
(§9). Her devre breadboard’da kurulu ve analiz ayarı seçili açılır; yanında Türkçe açıklaması,
“Deneyin” adımları, malzeme listesi ve el hesabıyla doğrulanmış sonuç tablosu vardır. Devre kopya
olarak açılır. Arama Türkçe harf ayırmaz; konu ve düzey süzgeçleri vardır.

![Devre Kütüphanesi](docs/screenshots/urun-48-devre-kutuphanesi.png)

### 3.2 Genişleme paketinin simülasyonu (aile modelleri)

Paketin 1.690 bileşeninin 1.088’i, türünden ve bacak adlarından tanınarak motorun genel modellerinden
birine bağlanır (58 aile; §6). 264 lojik entegre için 74xx / CD4000 işlev tablolarından davranış
modelleri yazıldı (`packages/simulation/src/models/library/logic-family.ts`). Her bağlama kütüphane
kurulurken modelin kendisiyle denetlenir; tanınmayan parça modelsiz kalır ve adıyla bildirilir.

### 3.3 3D’de doğrudan kullanılan ve canlanan parçalar

- Genişleme paketinin 19 potansiyometre, trimpot, anahtar ve butonu 3D modelin üzerinden kullanılır
  (41 kontrol; §8).
- Genişleme paketinin 13 LED’i ve RGB LED’i hesaplanan akımla orantılı ışır.

### 3.4 Kartı Sığdır

PCB çalışma alanında kart boyutu tek tıkla içeriğine göre ayarlanır; otomatik yerleşimden sonra kart
gereğinden büyükse uygulama bunu önerir (§11).

![Kartı Sığdır](docs/screenshots/urun-53-kart-sigdir.png)

### 3.5 Diğer

- Altı yeni Arduino örnek programı (5 → 11), kaynak kodlarıyla.
- DC motorda **Mil yükü** parametresi (yük altında ve kilitli rotorda akım deneyleri).
- Kendi kaynağı olan yalıtılmış devre bölümleri için “yalıtılmış devre” bilgi notu.
- Geliştirici araçları: devre kütüphanesi üreticisi ve doğrulayıcısı (`npm run circuits`,
  `circuits:check`), çalışma alanları taraması (`education/src/survey.ts`), aile devresi koşucusu,
  performans raporunda önceki sürümle aynı bilgisayarda karşılaştırma ve devre kütüphanesi ölçümleri.

## 4. Düzeltilen hatalar

Davranışı değiştiren her düzeltmeyi en az bir test korur. 23 maddenin 14’ünde (1–10, 12, 20, 22, 23)
düzeltme geri alınarak ya da eski değer ölçülerek testin başarısız olduğu ayrıca doğrulanmıştır. 18. madde
yalnızca bir metin düzeltmesidir (davranışın testi zaten vardı); 21. madde eksik bir ayak izinin
eklenmesidir.

**Simülasyon motoru ve çeviri katmanı**

1. **PNP transistör ve P kanal MOSFET hiç simüle edilemiyordu.** Tanımlardaki eksi işaretli sınır değerleri (V_CEO = −40 V, I_D = −23 A) motora olduğu gibi gidiyor, motor bütün devreyi “geçersiz proje” diye reddediyordu.
2. **Kendi çıkışına bağlı sayısal giriş belirsizlikte (X) kilitleniyordu:** 555 + CD4017 yürüyen ışık (Q5 → RESET) hiç çalışmıyor, LED’ler yarım parlaklıkta kalıyordu.
3. **“Sıfır durumdan başla” analizinde hiç değişmeyen sayısal girişler** (VCC / GND’ye bağlı PRE’, CLR’, EN) çekirdeğe iletilmiyor, flip-flop ve sayıcı çıkışları belirsiz kalıyordu.
4. **Köprü doğrultucu + süzgeç kondansatörü + yüzen AC kaynak** geçici durumda yakınsamıyordu (“zaman adımı çok küçük”).
5. **İşlemsel yükselteç ve karşılaştırıcı modeli Newton’da yakınsamıyordu;** sensör çıkışıyla (LM35, TMP36) sürülen yükselteç hiç çözülemiyordu. 21 temsilî devre: önce 3 doğrudan + 16 yardımla + 2 başarısız → şimdi 21 / 21 doğrudan, 5–11 yineleme.
6. **DC motor kendi katalog değerleriyle çelişiyordu:** 1,5 V’ta 9.100 yerine 2.575 dev/dk, boşta akım 8 kat düşük. Sabitler üreticinin üç çalışma noktasından türetildi (boşta, yük altında, kilitli rotorda ±%2).
7. **Ayrık durum değiştiren elemanlar sahte akım örnekleri kaydediyordu:** tetiklenen tristörde 367 A, kapanan röle kontağında 240 A’lik tek noktalık sıçramalar ve bunlardan doğan yanlış “akım sınırı aşıldı” uyarıları (tristör, triyak, röle, 555, sensör çıkışı, analog anahtar, sigorta).
8. **“Sıfır durumdan başla” analizinin t = 0⁺ anı** yanlış aşırı akım uyarısı üretiyordu (boş eklem sığaları o an kısa devre gibi görünür).
9. **Arduino ADC ölçümü besleme gerilimine oranlı değildi:** 5 V rayı yük altında düşünce okuma kayıyordu (tam ortadaki potansiyometre 512 yerine 509–511).
10. **Arduino hızlı PWM görev oranı bir sayım eksikti** (D = OCR / 256; olması gereken (OCR + 1) / 256; OCR = 0’da hiç darbe üretilmiyordu).
11. **Galvanik olarak yalıtılmış bölümler** (optokuplörün pille beslenen girişi, ayrı kaynaklı röle kontak devresi) “boşta düğüm” uyarısı alıyor, gerilimleri milivolt düzeyinde gürültüyle gösteriliyordu.
12. **Olağan kullanımda boş bırakılan uçlar** (reostanın boş ucu, SPDT anahtarın kullanılmayan kontağı, multimetrenin boş girişi, osiloskobun boş kanalı) “bağlanmamış bacak” uyarısı veriyordu.
13. **“Bağlantı yok” (NC) bacakları** açık bırakılınca “bağlanmamış bacak” bildiriliyordu (bir CD4011 devresinde 51 yanlış bildirim).
14. **Breadboard şeridinde tek başına duran bacak** “boşta düğüm” uyarısı veriyordu.
15. **RGB LED ve 7 parçalı göstergenin ortak ucu** toplam akım yüzünden yanlış “aşırı akım” uyarısı alıyordu.
16. **Tezgâhtaki fonksiyon üreteci** AC taramasının giriş kaynağı olamıyordu.
17. **Simülasyon tezgâhının kaynak listesi** multimetreyi ve osiloskobu kaynak diye gösteriyordu.
18. **74HC595 modelinin açıklaması** davranışının tersini söylüyordu (çıkış bir saat erken); metin veri sayfasındaki davranışa göre düzeltildi.

**Bileşen kütüphanesi**

19. **Dört genişleme parçasında eleman uçları kısa devre sayılıyordu** (üç yalıtılmış direnç dizisi, ortak mod bobini): paket, elemanın iki ucunu “gövde içinde bağlı” diye bildiriyordu; dirençten akım geçmiyor, kart yönlendiricisi iki pedden birine bağlanabiliyordu.

**PCB**

20. **Otomatik yönlendirici büyük ve boş kartta var olan yolu bulamayıp “arama sınırına ulaşıldı” diyordu** (80 × 75 mm kartta 5 bağlantıdan biri; 37 bağlantıdan biri). Yol maliyetleri 32 bit saklanıp 64 bitle karşılaştırılıyor, aynı düğüm yuvarlama gürültüsüyle yeniden ve yeniden genişletiliyordu.
21. **SIP-9 direnç ağının ayak izi yoktu:** karta aktarımda karar isteniyor, öneri de çıkmıyordu.
22. **Aktarımda bekleyen yüksek ayak izleri kartın üstüne park ediliyordu** (Arduino Uno başlıkları, ESP32 soketi): 53 mm’lik ayak izi kartın alt yarısını örtüyor, bir sıra pedi kartın içinde kalıyordu.
23. **Aynı kart, ayak izlerinin rastgele iç kimliklerine göre farklı yönlendirilebiliyordu:** eşit uzunluktaki bağlantıların sırası kimliğe bakıyordu.

**Bu çalışmanın kendi yol açtığı ve yayından önce ölçümle yakalanıp giderilen bir gerileme.**
Yönlendiricideki ilk düzeltmede eşit maliyetli yollar için “üst yüz önce” kuralı açık hâle
getirilmişti. Aynı bilgisayardaki önce/sonra ölçümü, yüzey montaj ve delikli parçaların karışık olduğu
ölçüm kartında via sayısının 0.11.1’e göre **iki katına çıktığını** gösterdi (500 bileşende 58 → 108).
Üç seçenek ölçüldü ve kural değiştirildi (§11); sonuç 0.11.1’den de iyi (58 → 54).

## 5. Denetlenen bileşenler: 1.793

Kütüphanenin tamamı (çekirdek 103 + genişleme paketi 1.690) otomatik denetimlerden geçer; her
bileşenin dört çalışma alanındaki durumu `COMPONENT_SUPPORT_MATRIX.json` dosyasındadır (1.793 satır).

| Denetim | Kapsam | Kanıt |
| --- | --- | --- |
| 3D model yüklenir, pin çapaları tanımla tutarlıdır | 1.793 model (genişleme paketinin 1.690 modeli motorun varlık denetiminden uyarısız geçer) | `tests/integration/expansion-3d`, paket/components `assets`, `expansion` |
| Yuvarlak yüzeylerde gölgelendirme dikişleri | 1.793 model | `tests/integration/shading-seams` |
| Breadboard’a oturma | 767 genişleme parçası (hepsi 3D motorda sınanır) | `tests/integration/expansion-3d` |
| Simülasyon bağlaması motorun kabul ettiği biçimdedir | Bağlı her çekirdek bileşen (80 + 8 iletken) | `tests/integration/simulation-bindings` |
| Aile modeli: her model bacağı parçanın bir bacağına, her parametre modelin aralığına | 1.088 parça | `tests/integration/expansion-simulation`, paket/components `families` |
| Aile modeli: parça kendi ailesinin referans devresinde çözülür, sonuç bağımsız beklentiyle karşılaştırılır | 1.088 parça, 2.122 ölçüm | `tests/integration/expansion-simulation-passive / -semiconductor / -analog / -logic`; `ACCURACY_REPORT.md` |
| İletken parçalar akımı geçirir; modelsiz parçalar açık kalır ve adıyla bildirilir | 112 + 490 parça | `tests/integration/expansion-simulation` |
| Şematik: her parçanın çizilebilir sembolü ve her bacağın sembolde karşılığı | 1.774 parça (96 + 1.678) | `tests/integration/eda-library`, `expansion-eda` |
| PCB: her bacak numarasının pedi; üretilmiş 389 desen doğrulayıcıdan ve kural denetiminden geçer | 1.745 parça | `tests/integration/eda-library`, `expansion-eda` |
| 3D model – ayak izi hizası | Çekirdek 67 ayak izi (66’sı hizalı), genişleme 1.555 lehimlenen parça | `tests/accuracy/model-placement`; `expansion-eda` |
| Elle çalıştırılan parçalar: düğüm erişilebilir, parametresiyle hareket eder | 35 bileşen, 71 kontrol | `tests/integration/interactive-parts` |
| Işıyan parçalar: gövde simülasyonun parlaklığıyla ışır | Genişleme paketinin 14 parçası; çekirdek LED | `tests/integration/interactive-parts`, `expansion-simulation`, `wire-colors` |

**Bu denetimin sınırı:** “denetlendi” otomatik tutarlılık ve davranış sınamalarıdır. 1.793 modelin
görünüşü tek tek gözle incelenmedi; genişleme paketinin teknik verileri (bacak işlevleri, anma
değerleri, ölçüler) üretici belgeleriyle karşılaştırılmadı — paket bunları “inceleme bekliyor” diye
işaretler ve uygulama her parçada bunu söyler.

## 6. Simülasyon kapsamı: önce ve sonra

Kaynak: `COMPONENT_SUPPORT_MATRIX.json` (0.11.1’deki ve bugünkü hâli).

| | 0.11.1 | 0.12.0 |
| --- | ---: | ---: |
| Simülasyon modeli olan bileşen | 80 | **1.168** |
| … doğrulanmış tam model | 15 | 147 |
| … doğrulanmış basitleştirilmiş model | 64 | 1.020 |
| … deneysel | 1 | 1 |
| Yalnızca iletken (breadboard, kablo, bağlantı elemanı) | 16 | 120 |
| Simüle edilmeyen | 1.697 | **505** |
| Motorun model kataloğundaki model | 125 | 220 |

Aileler (parça sayısı): BJT 125, işlemsel yükselteç 119, MOSFET 88, lojik kapı 72, kondansatör 55,
sayıcı 44, diyot 38, flip-flop 34, tampon 31, doğrusal regülatör 31, bobin 30, kaydırmalı kaydedici 25,
direnç 23, Darlington 20, Schottky 19, kod çözücü 17, çoklayıcı 17, analog anahtar 17, DC motor 16,
sigorta 15, triyak 15, LED 13, pil 13, enstrümantasyon yükselteci 12, 555 ailesi 12, zener 11 ve
diğerleri (toplam 58 aile, 1.088 parça).

**“Doğrulanmış” burada ne demek?** Modelin kendisi analitik değerlerle sınanmıştır ve parça, ailesinin
referans devresinde kendi bacak eşlemesi ve parametreleriyle çözülüp bağımsız bir beklentiyle
karşılaştırılmıştır. Parçaya verilen **değerlerin** (kazanç, iletim direnci, çıkış gerilimi …)
üretici belgesiyle karşılaştırıldığı anlamına gelmez; destek matrisi bunu `partData: "unverified"`
ile, uygulama ayrıntı kartındaki notla söyler.

Simüle edilmeyen 505 bileşen: çekirdek kütüphanede 15 (sekiz geliştirme kartı, altı sayısal veri
yollu sensör / ekran, ortak mod bobini); genişleme paketinde 490 — mikrodenetleyici kartları ve
modülleri 92, sensör modülleri 91, bellek / arayüz / dönüştürücü entegreleri 85, özel analog
entegreler 61, anahtarlamalı regülatörler ve sürücüler 58, çoklu kılıflar ve özel optokuplörler 43,
seri arayüzlü ekranlar ve modüller 40, yalnızca görsel laboratuvar aleti modelleri 18, iki pasif.
Bunlar “açık devre gibi sessizce” değil, **adlarıyla bildirilerek** hesap dışı bırakılır.

## 7. İyileştirilen 3D modeller

- **19 model** (genişleme paketi): mil, vida, kol, sürgü ya da piston Blender 5.3’ün resmî Python
  arayüzüyle kendi düğümüne ayrıldı, dönme noktası gerçek eksenine kondu
  (`packages/components/blender/scripts/split_expansion_controls.py`). Sonuç, teslim edilen modelle
  üçgen üçgen karşılaştırılarak pakete alındı (`packages/components/scripts/apply_expansion_controls.py`:
  aynı malzemeler, aynı
  üçgenler — köşe konumu 0,1 µm, normal 10⁻³ içinde —, pin çapaları değişmemiş; teslim edilen ve
  ayrılmış dosyaların SHA-256 özetleri `PACKAGE.json` içinde). Görünüş değişmedi; parça hareket eder.
- **14 model** (genişleme paketinin LED’leri): modele dokunulmadan, LED malzemesi ışık veren malzeme
  olarak bildirildi.
- **Yapılmayan:** modellerin görsel kalitesinin yükseltilmesi (yeniden modelleme, ayrıntı ekleme,
  doku). 1.793 modelin bu gözle taranması ve yenilenmesi bu çalışmanın kapsamına sığmadı; hangi
  modellerin yalın kaldığı `KNOWN_LIMITATIONS.md` §6’da örnekleriyle yazılıdır. Röleye, gerçekte
  kapalı gövdeli olduğu için, uydurma bir hareketli gösterge eklenmedi.

## 8. Doğrulanan etkileşimli bileşenler

| | 0.11.1 | 0.12.0 |
| --- | ---: | ---: |
| 3D modeli üzerinden elle çalıştırılan bileşen | 16 | **35** |
| Kontrol (düğme, kol, sürgü, kadran, mil) | 30 | **71** |
| Simülasyonla canlanan (ışıyan / dönen) bileşen | 6 | **20** |
| Ekranına simülasyon sonucu çizilen alet | 5 | 5 |

- Çekirdek kütüphane (16 / 30): buton, sürgülü / toggle / rocker anahtar, DIP anahtar, potansiyometre,
  trimpot, ayarlı kondansatör, döner kodlayıcı, güç kaynağı, multimetre, osiloskop, fonksiyon üreteci,
  Arduino Uno ve Nano’nun sıfırlama düğmesi.
- Genişleme paketi (19 / 41): RV16, RV24 panel potansiyometreleri; Bourns 3266W, 3296W/X/Y, 3386P,
  3590S ve RM-065 trimpotları; MTS-103 / 202 / 203 toggle anahtarları; KCD4-201 rocker anahtarı; 2, 6,
  8 ve 10’lu DIP anahtarlar; B3F-4055 ve B3S-1000 butonları.
- Her kontrol için sınanan: düğüm modelde var ve işaretçiyle erişilebilir; parametresiyle hareket eder;
  hareket açısı / yolu ve yönü beklendiği gibidir (`tests/integration/interactive-parts.test.ts`).
  Hareket aralıkları paketin ya da veri sayfasının verdiği değerlerdir; üçü (RM-065 270°, rocker 10°,
  B3S 0,25 mm) tipik değerdir ve parçanın notunda öyle yazar.
- Genişleme parçaları arayüzden, fareyle uçtan uca **denenmedi**; çekirdek kontroller e2e/19 ve
  e2e/20’de çalışan uygulamada sınanır.

## 9. Eklenen ve doğrulanan eğitim devreleri

**226 devre, 14 konu, 993 doğrulanmış değer** (`education/library/index.json`).

| Konu | Devre | Konu | Devre |
| --- | ---: | --- | ---: |
| Temel DC Devreleri | 21 | İşlemsel Yükselteçler | 18 |
| Ölçme ve Laboratuvar Aletleri | 13 | 555 Zamanlayıcı ve Osilatörler | 9 |
| LED, Buton ve Anahtarlar | 16 | Güç Kaynakları ve Regülasyon | 10 |
| Kondansatör, Bobin ve Zaman Sabitleri | 10 | Sayısal Elektronik | 25 |
| AC Devreler ve Süzgeçler | 14 | Sensör Devreleri | 13 |
| Diyot Uygulamaları | 19 | Motor, Röle ve Güç Elemanları | 20 |
| Transistörlü Devreler | 24 | Arduino Uygulamaları | 14 |

Düzey: Başlangıç 42, Orta 90, İleri 94. Açıldığı analiz: canlı 107, geçici durum 64, DC çalışma
noktası 33, AC taraması 18, DC taraması 4. Devreler kütüphanenin 83 bileşenini kullanır (70 çekirdek,
13 genişleme).

**Nasıl doğrulanır?** Bir devre elle yazılmış bir tariftir. Üretici (`npm run circuits`) tarifi
uygulamanın kendi koduyla projeye çevirir, breadboard yerleşiminin tarifteki ağları kurduğunu
denetler, devreyi açıldığı analizle simüle eder ve tarifteki her **el hesabı** değerini sonuçla
karşılaştırır; biri tolerans dışındaysa kütüphane yazılmaz. Durum tutan devrelerde (röle mühürleme,
tristör) zamanlanmış etkileşim uygulanır (“20 ms’de butona basılır”). Beklenen değer simülasyondan
kopyalanmaz; uyuşmazlık ya tarifteki ya da motordaki bir hatadır — §4’teki motor hatalarının çoğu
böyle bulundu. Bağımsız hesapla uyum: diyot devrelerinde 10⁻⁶ … 10⁻¹¹, transistör kutuplama
devrelerinde 10⁻⁴ … 10⁻⁶ bağıl hata; AC süzgeçlerde fazör hesabıyla ızgara noktasında makine
hassasiyeti.

Ayrıca 226 devrenin her biri uygulamanın yükleyicisiyle açılıp çalışma alanlarından geçirilir
(`tests/integration/circuit-library.test.ts`): şeması temiz çizilir, karta aktarılır, tam yönlenir,
kural denetimi bulgusuzdur; depodaki kütüphane tariflerden üretilenle bayt bayt aynıdır. Çalışan
uygulamada dört analiz türünden birer devre fareyle açılıp çalıştırılır (e2e/21).

**Kaynaklar ve özgünlük.** Devrelerin topolojileri elektronik öğretiminin ortak yapılarıdır; metinler,
değerler, yerleşimler ve hesaplar bu proje için yazılmıştır. Millî Eğitim Bakanlığı’nın mesleki
eğitim çerçeve programlarının ve iki açık ders kitabının yalnızca **konu başlıklarına** kapsam
denetimi için bakıldı; hiçbirinden metin, şekil, şema ya da soru alınmadı. Parça değerlerinin
dayandığı üretici belgeleri tek tek listelidir: [education/SOURCES.md](education/SOURCES.md).

**Hedefe göre durum:** istenen “yüzlerce, tercihen binlerce” devreydi; ulaşılan 226’dır. Yalnızca
değeri değiştirilmiş kopyalar sayılmadı ve otomatik çoğaltma yapılmadı.

## 10. Çalışma alanı eşzamanlaması

- **Tarama:** 226 devrenin her biri için “tezgâh → şema → kart” zinciri uygulamanın kendi kodlarıyla
  yürütüldü. Şema çizimi denetimleri (eğik hat yok, sembol üstünden hat yok, farklı ağların hatları
  üst üste değil, çizim tam olarak projenin ağlarını kuruyor) 226 devrede temiz.
- **Paket verisi düzeltmesi:** dört genişleme parçasında (üç yalıtılmış direnç dizisi, ortak mod
  bobini) elemanın iki ucu tek ağ sayılıyordu; şemada, simülasyonda ve kartta aynı yanlış ağ
  kullanılıyordu. Düzeltme tanım okunurken uygulanır, böylece üç çalışma alanı aynı doğru ağı görür.
- **Bir parçanın kendi içinde birleştirdiği bacaklar** (Arduino’da IOREF–5V) devre kurulurken ağ
  karşılaştırmasında tek düğüm sayılır.
- **Eski projeler:** 0.11.1’in tanımlarıyla kaydedilmiş bir projede, simülasyon modeli kazanan 1.088
  genişleme parçasının 1.085’i açılışta güncel tanımını alır (bağlantılar, yerleşim, şema ve kart
  değişmeden); iç bağlantıları düzeltilen dört parça eski tanımıyla kalır ve bu söylenir.
- **Aynı kart, aynı yönlendirme:** otomatik yönlendirme artık ayak izlerinin rastgele iç kimliklerine
  bağlı değildir; aynı devrenin iki aktarımı aynı kartı verir (taramanın iki koşusu arasında 226
  devrenin 11’i farklı çıkıyordu, şimdi hiçbiri).

## 11. PCB iyileştirmeleri

- **Kartı Sığdır** (`packages/pcb-schematic/src/pcb/fitBoard.ts`): dikdörtgen kartı, ayak izlerini
  (yerleşim alanı + 1,27 mm), bakırı (kenar kuralı), delikleri, kesikleri ve serigrafiyi içine alan en
  küçük tam milimetrelik dikdörtgene ayarlar; hiçbir şeyi taşımaz, tek geri alma adımıdır. Araç
  çubuğunda düğme, otomatik yerleşimden sonra öneri, özellikler panelinde ipucu. Ölçüm (226 kütüphane
  devresi): toplam kart alanı 525.750 → 291.594 mm² (%55,5); sığdırılmış 226 kartın tamamı tam
  yönlenir ve kural denetiminden bulgusuz geçer.
- **Otomatik yönlendirici:** (a) büyük ve boş kartta var olan yolu bulamayıp “arama sınırı” diyordu
  (yol maliyetleri 32 bit saklanıp 64 bitle karşılaştırılıyordu); (b) eşit maliyetli yollarda yüz
  seçimi artık açık bir kuraldır: delikli pedler arası bağlantı yüzey montaj pedi az olan yüze, yüzey
  montaj parçası yoksa üst yüze; (c) eşit uzunluktaki bağlantıların sırası kart üzerindeki konuma
  göredir. Ölçüm (aynı bilgisayar, `PERFORMANCE_REPORT.md` §1a):

  | Ölçüm kartı | Yönlendirme süresi | Aranan düğüm | Via | Tamamlanan |
  | --- | ---: | ---: | ---: | ---: |
  | 25 bileşen | 21 → 14 ms (1,5 kat) | 58.483 → 19.577 | 1 → 1 | 38/38 → 38/38 |
  | 100 bileşen | 104 → 51 ms (2,0 kat) | 465.576 → 97.372 | 15 → 10 | 158/158 → 158/158 |
  | 250 bileşen | 763 → 159 ms (4,8 kat) | 4.195.304 → 266.587 | 30 → 27 | 398/398 → 398/398 |
  | 500 bileşen | 1.507 → 465 ms (3,2 kat) | 6.999.972 → 553.380 | 58 → 54 | 798/798 → 798/798 |

  Kütüphane kartlarında (226 devre): iki yüzü kullanan kart 208 → 121, via 25 → 16 (0.11.1’in
  tercihsiz davranışına göre); hepsi tam yönlenir.
- **SIP-9 direnç ağı ayak izi** (`r_array_sip9`): ölçüler Bourns 4600X veri sayfasından; delik ve ped
  çapı veri sayfasında verilmediği için kuralla türetildi ve desenin notunda yazar. Yerleşik ayak izi
  46 → 47; ayak izi olan bileşen 1.744 → 1.745.
- **Park yeri:** aktarımda bekleyen yüksek ayak izleri (Arduino Uno başlıkları, ESP32 soketi) kartın
  üstüne park ediliyor, bir sıra pedi kartın içinde kalıyordu; artık kartın altına konur.

## 12. Gerçek test sonuçları

Hepsi bu sürümün son kaynak koduyla, bu bilgisayarda çalıştırıldı (12 Aralık 2026).

| Test grubu | Dosya | Test | Geçen | Başarısız | Atlanan |
| --- | ---: | ---: | ---: | ---: | ---: |
| `@notreda/core` | 8 | 123 | 123 | 0 | 0 |
| `@notreda/engine3d` | 38 | 500 | 500 | 0 | 0 |
| `@notreda/components` | 9 | 74 | 74 | 0 | 0 |
| `@notreda/simulation` | 25 | 786 | 786 | 0 | 0 |
| `@notreda/pcb-schematic` | 20 | 324 | 324 | 0 | 0 |
| `@notreda/desktop` | 4 | 45 | 45 | 0 | 0 |
| Modüller arası testler (`tests/`) | 42 | 398 | 398 | 0 | 0 |
| Uçtan uca testler: gerçek Electron uygulaması (`tests/e2e`, 390 s) | 21 | 126 | 126 | 0 | 0 |
| **Toplam** | **167** | **2.376** | **2.376** | **0** | **0** |

| Başka denetimler | Sonuç |
| --- | --- |
| Tip denetimi (`npm run typecheck`: bütün çalışma alanları, `tests/`, `education/`) | temiz |
| Sayısal doğruluk (`ACCURACY_REPORT.md`) | 390 karşılaştırmanın 390’ı tolerans içinde |
| Devre kütüphanesi (`npm run circuits:check`) | 226 devre, 993 değer tolerans içinde; depodaki kütüphane yeniden üretilenle aynı |
| Genişleme modelleri (`apply_expansion_controls.py --check`) | güncel: 19 model, 41 kontrol (teslim edilen modelle üçgen üçgen karşılaştırma pakete alınırken yapıldı; özetler `PACKAGE.json` içinde) |
| Paket doğrulaması (`npm run verify:release`) | geçti: paketlenmiş uygulama ve arşivden açılan uygulama çalıştırıldı (4 modül etkin, 1.793 bileşen tanımı, 226 devre / 14 konu, günlükte uyarı ve hata yok); arşiv ve kurulum programı uygulamanın 4.166 dosyasını içerir |

0.11.1’e göre: birim ve entegrasyon testleri 1.918 → 2.250, uçtan uca testler 120 → 126, toplam
2.038 → 2.376 (+338). Yeni test dosyaları: devre kütüphanesi (entegrasyon ve uçtan uca),
genişleme simülasyonu (beş dosya), aile kuralları (bileşen paketi), aile modelleri ve lojik aile
modelleri (simülasyon paketi), kart sığdırma — 10 birim / entegrasyon ve 1 uçtan uca dosya; var olan
dosyalara eklenenler: motor düzeltmelerinin testleri, yönlendirici, park yeri, genişleme kontrolleri
ve ışıkları, güvenlik (devre kimliği doğrulaması).

**Sınanmayanlar:** gerçek donanımda ölçüm; kurulum programının çalıştırılması (içeriği doğrulanmış
uygulamayla dosya dosya karşılaştırıldı); Windows 10 (bu sürüm yalnızca Windows 11 derleme 26300’de
çalıştırıldı); genişleme parçalarının 3D kontrollerinin fareyle uçtan uca kullanımı; düşük donanımlı
bilgisayar.

## 13. Performans ölçümleri

Önceki sürüm (0.11.1) **aynı bilgisayarda**, bu sürümün ölçümünden hemen önce, aynı betiklerle ölçüldü
(Intel Core 7 240H, 16 mantıksal çekirdek, 23,6 GB RAM, Windows 11; ekran dışı pencereler; bilgisayar
olağan kullanımdaydı). Tam tablolar: [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) §1a; ham veriler
`benchmarks/results/baseline/`.

| Ölçüm | 0.11.1 | 0.12.0 |
| --- | ---: | ---: |
| Pencere hazır (ms; 5 başlatmanın ortancası) | 287 | 289 |
| Dört modül etkin (ms) | 472 | 492 |
| Bileşen kütüphanesi tam, 1.793 tanım (ms) | 808 | 857 |
| Örnek projenin açılması (ms) | 789 | 817 |
| Bellek – örnek proje açık (MB) | 648,7 | 669,8 |
| Bellek – bütün kütüphane yüklü, aramalardan sonra (MB) | 959,3 | 980,8 |
| Bellek – beş çalışma alanı açıldıktan sonra (MB) | 776,6 | 810,4 |
| Arayüz paketi (MB) | 4,12 | 4,41 |
| Şematik – ilk / ikinci açılış (ms; 9 başlatmanın ortancası) | 113 / 62 | 131 / 56 |
| PCB Tasarımı / 3D PCB / Simülasyon – ilk açılış (ms) | 49 / 348 / 167 | 47 / 313 / 194 |
| 3D kare hızı – 50…500 bileşenli yedi sahne (kare/s; ekran 144 Hz) | 144,5–144,6 | 144,5–144,6 |
| 3D kare hızı – 500 farklı genişleme parçası (kare/s) | 119,3 | 115,5 |
| Kütüphanede en geniş arama “a” (ms) | 177,6 | 167,0 |
| Uygulamada DC çözümü, 500 bileşen (ms, duvar saati) | 94 | 84 |
| Uygulamada geçici analiz, 1.000 adım, 500 bileşen (ms) | 551 | 541 |
| Simülasyon motorunun kurulması (ms; dönüşümlü ayrı ölçüm) | 0,20–0,30 | 0,39–0,51 |
| Otomatik yönlendirme – 25 / 100 / 250 / 500 bileşen (ms) | 21 / 104 / 763 / 1.507 | 14 / 51 / 159 / 465 |
| Via – 25 / 100 / 250 / 500 bileşen | 1 / 15 / 30 / 58 | 1 / 10 / 27 / 54 |
| Bakır dolgusu – 500 bileşen (ms) | 250 | 306 |
| Tezgâh ölçü aletleri, canlı simülasyon – CPU (% tek çekirdek) | 3,2 | 3,3 |

Okuma: başlangıç süresi, 3D kare hızları ve uygulama içindeki simülasyon süreleri ölçüm oynaklığı
içinde aynıdır; otomatik yönlendirme 1,5–4,8 kat hızlanmıştır. **Bedeli:** bellek yaklaşık
%3 artmıştır (1.088 simülasyon bağlaması ve devre dizini bellekte tutulur); arayüz paketi
4,12 MB’tan 4,41 MB’a çıkmıştır; şematik ve simülasyon çalışma alanlarının ilk açılışı
18 ve 27 ms uzamıştır (nedeni belirlenememiştir: CPU profili JavaScript süresinde fark
göstermedi); simülasyon motorunun her kuruluşu yaklaşık 0,2 ms uzamıştır (model kaydı 125 modelden
220 modele büyüdü; çözüm süreleri değişmedi); ölçüm kartının alt yüzündeki bakır dolgusu, alt yüzde
daha çok yol olduğu için daha uzun sürer. Yeni ölçülenler: Devre Kütüphanesi penceresi ilk kez
0,33 s’de, sonra 26 ms’de açılır; aramalar 8–14 ms; bir devre
0,07–0,46 s’de tezgâhta hazırdır (ilk devre, 3D motorun başlatılmasıyla 0,73 s).

**Ölçüm koşulu.** Karşılaştırmada iki sürümün 12 Aralık sabahı art arda, bilgisayar olağan kullanımdayken
ve başka ağır bir iş çalışmıyorken alınan ölçümleri kullanıldı. Bu ölçümden sonra üç küçük değişiklik yapıldı: yönlendiricide eşit maliyetli
yollarda yüz seçimi ve eşit uzunluktaki bağlantıların sırası (şematik-PCB motoru ölçümü bu değişiklikten
sonra yinelendi; yukarıdaki yönlendirme satırları son yönlendiricinindir), genişleme paketinin 14
LED’ine ışık bildirimi ve ana sürecin devre dizinini açılışta arka planda okuması. Paket boyutları ve
paketlenmiş uygulamanın süreleri son derlemenindir. Son derleme öğlen yeniden ölçüldü; o sırada
bilgisayarda başka ağır işler çalışıyordu (aynı koşulda 0.11.1’in genişleme sahnesi 40 kare/s’ye düştü,
altı dakika sonra 0.12.0’da 108 kare/s ölçüldü). Bu iki ölçüm karşılaştırmada **kullanılmadı**;
`benchmarks/results/under-load/` altında saklanır. Simülasyon motorunun kuruluş süresi ayrı, iki sürümün
dönüşümlü çalıştırıldığı bir ölçümle belirlendi (`scripts/bench-engine-creation.mjs`,
`benchmarks/results/engine-creation.json`); bu ölçüm bilgisayar meşgulken yapıldı, dönüşümlü olması
yükün iki sürümü eşit etkilemesi içindir.

## 14. Kalan sınırlar

Tam liste [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) dosyasındadır. En önemlileri:

1. **505 bileşen simüle edilmiyor**; bunlardan birini içeren devrenin sonucu eksiktir (uygulama söyler).
2. **Aile modellerinin değerleri doğrulanmamış paket verisidir**; belirli bir parçanın veri
   sayfasındaki davranışı değil, türünün genel davranışını verir.
3. **3D modellerin görünüşü iyileştirilmedi.** 1.738 bileşen durağandır; genişleme paketinin
   motorları, servoları ve 7 parçalı göstergesi simüle edilir ama hareket etmez / ışımaz.
4. **Devre kütüphanesi 226 devredir**, yalnızca Türkçedir, gerçek donanımda kurulup ölçülmemiştir.
5. **Mikrodenetleyici emülasyonu yalnızca ATmega328P** (Uno, Nano); derleyici yoktur.
6. **Otomatik yerleşim, şema çizimi ve yönlendirme sezgiseldir**; “Kartı Sığdır” yalnızca dikdörtgen
   kartta çalışır. Üretim dosyaları bir üreticiye gönderilerek doğrulanmamıştır.
7. Motor modelinin sınırları: sınır denetimi anlık değere bakar; seri kayıtlarda parça başına tek
   akım; transistörün beyz–emiter ters kırılması yok; motorun ataleti ve endüktansı tahmin.
8. **Genişleme paketinin teknik verileri** (1.690 bileşen) üretici belgeleriyle karşılaştırılmamıştır.
9. Ölçümler tek bir (güçlü) bilgisayardandır; düşük donanımda bu sürüm ölçülmedi.
10. Modül paketlerinin sürüm numaraları yükseltilmedi; kurulum dosyası imzasız; ürün lisansı seçilmedi.

## 15. Güvenlik ve lisans uyumu

- **Yeni bağımlılık yok.** Çalışma zamanı bağımlılıkları 0.11.1 ile aynıdır; `npm audit`
  (12 Aralık 2026): 12 bulgu (11 orta, 1 yüksek), hepsi paketleme aracının (electron-builder) geçişli
  bağımlılıklarında; dağıtılan uygulamanın içinde değil.
- **Telemetri, izleme, ağ erişimi yok.** Uygulama çalışırken hiçbir ağ bağlantısı kurmaz; bu sürüm
  bunu değiştirmedi (e2e/05 her çalıştırmada sınar).
- **Yeni IPC yüzeyi:** devre kütüphanesi salt okunurdur; arayüz devreyi yol ile değil kimlikle ister,
  kimlik ana süreçte doğrulanır, açılan devre her proje dosyasıyla aynı doğrulamadan geçer
  (`SECURITY_REPORT.md` §2; e2e/05’e beş yeni denetim eklendi).
- **İçerik özgünlüğü:** devre kütüphanesinin metinleri, değerleri ve hesapları bu proje için yazıldı;
  korunan hiçbir ders kitabından, öğretim modülünden ya da siteden içerik alınmadı
  (`education/SOURCES.md`). Aile modelleri motorun kendi genel modelleridir; hiçbir üreticinin SPICE
  modeli kullanılmadı ya da dağıtılmadı. Lojik işlev tabloları parça numaralarının yayımlanmış,
  genel kabul görmüş işlevleridir.
- **Üretici verileri:** DC motor sabitleri ve SIP-9 ölçüleri için üreticilerin kamuya açık
  sayfalarından yalnızca sayısal değerler okundu; belgeler, eğriler, çizimler dağıtılmıyor.
- **Blender** yalnızca resmî Python arayüzüyle, boş bir karalama dosyasında kullanıldı; kullanıcının
  dosyalarına dokunulmadı. Blender dağıtılmaz ve çalışma zamanında gerekmez.
- **Ücretli hizmet, bulut kaynağı, satın alma yok.** Bütün derleme, test ve ölçümler bu bilgisayarda
  yapıldı.
- **Depo güncellemesi (13 Aralık 2026):** proje sahibinin onayı `Vladislaus35/Arc-Labs` deposunun
  `main` dalındaki kaynakları, belgeleri ve 0.12.0 paketlerini kapsıyor. Bu işlem bir genel dağıtım
  lisansı ya da dijital imza sağlamaz.
- Değişmeyenler: ürün lisansı seçilmedi (`UNLICENSED`); kurulum dosyası imzasız; lisans bildirimleri
  yeniden üretildi (`LICENSE_NOTICES.md`: devre kütüphanesi, aile modelleri, ayrılan modeller eklendi).

## 16. Dağıtım dosyaları

| Dosya | Boyut | SHA-256 |
| --- | ---: | --- |
| `release/Arc-Labs-Setup-0.12.0-x64.exe` | 138,5 MB (145.207.230 bayt) | `405a8179aed61f92ee66d848627b58f083d27978f7ec9a3cb4eb00c5addbba27` |
| `release/Arc-Labs-0.12.0-x64-portable.zip` | 169,9 MB (178.189.234 bayt) | `cf8f9591b8ee3709384bb48d79f715371718b142951b7666c1ed6bd12b6bdfc0` |

Özetler `release/SHA256SUMS.txt` dosyasında da yazılıdır. Dosyalar **imzasızdır** (Windows SmartScreen
uyarı gösterebilir); kurulum programı çalıştırılarak denenmedi, içeriği doğrulanmış uygulamayla dosya
dosya karşılaştırıldı (`release/release-verification.json`).

## 17. Depo ve sonraki adımlar

1. **Sürüm 0.12.0.** Önceki sürümün paketleri korunur. Windows kurulum dosyası ve taşınabilir
   arşiv `release/` altında Git LFS ile, SHA-256 özetleri normal Git dosyası olarak izlenir.
2. **Sıradaki işler için öneri** (öncelik sırasıyla): simüle edilmeyen 490 genişleme parçasından en
   çok kullanılanlar (motor sürücüleri L293D / L298N, çift transistör / MOSFET kılıfları, negatif
   regülatörler, 4 haneli göstergeler, adım motorları); genişleme motorlarının ve servolarının
   millerinin ayrılması; modellerin görsel yenilenmesi; devre kütüphanesinin büyütülmesi; genişleme
   paketi verilerinin veri sayfalarıyla doğrulanması.
