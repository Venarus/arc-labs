# RELEASE_NOTES — Sürüm Notları

## 0.15.0 — 26 Aralık 2026

Bu sürümün konusu **öğrenmek, denemek ve gerçeğe dönüştürmektir**. Yeniliklerin çoğu sağ üstteki **Araçlar** düğmesindedir; kullanımı
[kılavuzun 17. bölümünde](docs/KULLANIM_KILAVUZU.md#17-araçlar), sınırları [KNOWN_LIMITATIONS.md §9](KNOWN_LIMITATIONS.md#9-0150ın-araçları)’dadır.

### Şematik ve PCB sadeleşti

- **Şematik** Proteus’un düzeninde: açık renkli sayfa, solda araçlar, sayfanın küçük resmi, **Parça Seç** ve devredeki parçalar. Devre
  şemanın üzerinde canlı çalışır; butona şemada basılır, hatlar düzeylerine göre renklenir, gerilim ve akım probu konur.
- **PCB** dört adım gösterir: Parçaları diz → Yolları çiz → Denetle → 3D gör. 3D PCB’de kart katmanlarına ayrılır.

### Çalışan devre

- Kablolarda akımın yönü ve hızı, ısınan parçaların rengi, buzzer’ın gerçek sesi.
- Sınırını aşan parça **yanar**, duman çıkarır ve nedenini söyler.
- **Geri sar:** son anlara dönüp o andaki her değeri okuma.
- Protokol çözücü (I²C, SPI, UART), seri çizici.
- PWM kullanan devrelerin canlı hızı birkaç katına çıktı.

### Kod

- **Hata ayıklama:** satırda durdurma, adım adım ilerleme, değişkenler ve eğrileri.
- **Bloklarla kodlama**, **MicroPython** (ESP32, ESP8266, Pico, Pico W), **sanal WiFi** (web sayfası, HTTP, MQTT).
- Kütüphanedeki 14 Arduino devresinin programı artık düzenlenebilir.
- Programın ve değişkenlerin gerçek kartta kaplayacağı yerin tahmini.

### Öğrenme

- 226 devreyle sıralı **dersler**, **bulmacalar**, kendiliğinden puanlanan **ödev**, **arıza bulma**.
- **Devremde ne yanlış?**: sık hataları 3D’de gösterir, tek tıkla düzeltir. **Tolerans denemesi**, **pil ömrü**.
- Devre kütüphanesi ve dersler İngilizce de okunur.

### Yardımcı

- **Yazıdan devre** (internetsiz), **kod açıklayıcı**, **kendi parçanı ekle**.
- İsteğe bağlı dil modeli (kapalı gelir) ve onunla **fotoğraftan devre** denemesi.

### Sanal dünya

- **Sanal ortam:** lamba, mum, engel, el ve mıknatıs fareyle taşınır; algılayıcılar tepki verir. **Robot pisti:** çizgi izleme ve labirent.

### Gerçeğe dönüştürme

- **Karta yükle** (Arduino, MicroPython, HEX) ve **dijital ikiz**. Fiziksel kartta henüz denenmedi.
- **Montaj kılavuzu** (PDF), **alışveriş listesi**, **kutu tasarımı** (STL), **KiCad projesi**, **kısa video**, SPICE dosyası açma.

### Paylaşma

- **Bağlantıyla paylaşma**, **tarayıcı sürümü** (<https://venarus.github.io/arc-labs/>), **topluluk galerisi**, aynı ağda **birlikte çalışma**.

### Güvenilirlik

- En çok kullanılan parçaların değerleri üretici belgeleriyle karşılaştırıldı; sapanlar düzeltildi
  ([docs/PARCA_DOGRULAMA.md](docs/PARCA_DOGRULAMA.md)).
- ESP32, Pico ve Mega uygulamanın içinde baştan sona denendi.
- Kurulum programı temiz Windows makinelerinde kurulup, güncellenip kaldırılarak denendi. Dosyalar hâlâ **imzasızdır**
  ([docs/IMZALAMA.md](docs/IMZALAMA.md)).
- 3D’de sağ tık menüsü ve ilk açılışta kısa tur; Ekranlar sekmesi toparlandı.

## 0.14.0 — 24 Aralık 2026

Bu sürümün konusu **arayüzdür**: uygulama artık sade bir görünümle açılır. Hiçbir işlev kaldırılmadı; uzman denetimleri tek tıkla açılan
**Ayrıntılı** görünümdedir. Ayrıntı: [DEVELOPMENT_CHANGELOG.md](DEVELOPMENT_CHANGELOG.md), “Increment 5”.

- **Tek bir Çalıştır düğmesi**, sağ üstte ve vurgu renginde. Devre çalışırken yerini Duraklat ve Durdur alır.
- **Boş tezgâhta üç başlangıç:** Breadboard koy, Arduino ile başla, Hazır devre aç.
- **Sıradaki adım:** yeni bir devrede tezgâhın altında ne yapılacağı yazar (parça ekle, kabloyla birleştir, çalıştır); istenirse kapatılır.
- **Sık kullanılan 12 parça** kütüphanenin başında resimleriyle durur; tıklanır ya da sürüklenir.
- **Özellik kartı:** bir parçaya tıklayınca değerleri tezgâhın üzerinde küçük bir kartta görünür; teknik bilgiler “Ayrıntılar”dadır.
- **Simülasyon alanında** on bir sekme yerine en çok altı: ölçü aletleri tek menüde, analiz ayarları tek düğmenin arkasındadır.
- **Durum çubuğu** yalnızca kayıt durumunu ve sorunları söyler; sağ ucunda **Sade / Ayrıntılı** anahtarı vardır (Görünüm menüsünde ve Ayarlar’da da).
- Yazılar büyüdü, ikincil yazıların kontrastı arttı (iki görünümde de).
- Sade görünümde oluşturulan yeni proje canlı analizle çalışır; var olan projelerin ayarı değişmez.

## 0.13.0 — 24 Aralık 2026

Bu sürümde **kütüphanedeki her parça simülasyonda çalışır** ve kartlara programı uygulamanın içinde yazarsınız. 0.12.0’dan sonra
hazırlanan ve dağıtılmamış olan değişiklikler (aşağıdaki “0.13.0’a giden geliştirme”) de bu sürümle gelir.
Ayrıntı: [DEVELOPMENT_CHANGELOG.md](DEVELOPMENT_CHANGELOG.md), “Increment 4”.

### Simülasyon

- **Simüle edilmeyen parça kalmadı:** 1.793 bileşenin 1.672’sinin modeli vardır, 121’i yalnızca iletkendir (0.12.0’da 505 parça
  hesaba katılmıyordu). Yeni modeller: geliştirme kartları ve mikrodenetleyiciler, I²C / SPI / tek hat algılayıcılar, bellekler, veri
  dönüştürücüler, gerçek zaman saatleri, ekran sürücüleri, adreslenebilir LED’ler, motor ve geçit sürücüleri, anahtarlamalı
  regülatörler, pil şarj entegreleri, radyo, CAN ve kart okuyucu modülleri, laboratuvar aletleri. Model sayısı 503.
- **Arduino C++ programı yazıp çalıştırma:** 40’tan çok kart ve mikrodenetleyici; sınıflar, `String`, kesmeler, `millis()`, `tone()`,
  Wire, SPI, seri port. 100’den çok kitaplık başlığı hazırdır (Servo, LiquidCrystal, Adafruit GFX ve ekranları, NeoPixel, FastLED,
  DHT, OneWire, IRremote, RTClib, MPU6050, BMP280, MFRC522, L298N …). Uno ve Nano HEX dosyası da çalıştırır.
- **Ekranlar gerçekten yanar:** OLED, TFT, Nokia 5110, TM1637, MAX7219, 7 parçalı göstergeler, LCD 20×4, WS2812B halka ve
  matrisler; 3D modelin üzerinde, tezgâhın köşesinde ve yeni **Ekranlar** sekmesinde.
- Boşta kalan bir bacak artık bütün çalıştırmayı durdurmaz; hangi ucun boşta olduğu söylenir.

### Kullanım

- **Kod sekmesi:** renkli editör, tamamlama, satır numaralı Türkçe hata iletileri, örnekler, `.ino` açma ve kaydetme, yanında seri
  monitör ve bacak listesi. **Devreme göre kod oluştur**, karta bağlı parçaları okuyup çalışan bir ilk program yazar.
- **Kontroller sekmesi:** her buton, potansiyometre ve algılayıcı için bir kart; sıcaklık, uzaklık, ışık çalışırken sürgüyle değişir.
- **Karşılama ekranı:** örnekler resimleriyle, ilk adımlar yazıyla. İki yeni örnek: **Park Sensörü** ve **Akıllı İstasyon**.
- **Kablolar anlamına göre renklenir:** besleme kırmızı, toprak siyah, her sinyal ayrı renk. İsteyen rengi elle seçer.
- Simülasyon paneli tezgâhın yanına alınabilir; sekmeler gruplandı; komut paleti (Ctrl+K) panelleri ve araçları da bulur.
- “Buton ile LED” örneğinin direnci 470 Ω oldu: LED anma akımının altında çalışır, uyarı vermez.

### Düzeltilen hatalar (seçme)

- Tersine çevrilmiş adres bacakları (DS1621, LM75A, PCF8591, ADC0809), LCD’de dördüncü satır, LM386 kazanç ağı.
- Yüksek empedansa geçen çıkışın hattı çekmesi, akım sınırlı kaynaklarda çözücünün döngüye girmesi, akımla sürülen bobinde salınım.
- Yanlış yazılmış ya da takma adla verilmiş model bacağının sessizce boşta kalması.
- Sessizlikten sonra başlayan sesin frekansının ilk anda yanlış ölçülmesi (buzzer, multimetre).
- Komut paletinin arama yapılmadan yalnızca ilk 60 komutu göstermesi; HEX yüklendi iletisinin kaybolması.

### Sınırlar

Programlar yorumlanır (makine kodu üretilmez); WiFi ve Bluetooth benzetilmez; genişleme paketinin parça değerleri veri sayfasıyla
karşılaştırılmamıştır; kurulum dosyası imzasızdır. Tamamı: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## 0.13.0’a giden geliştirme (0.12.0 sonrası, 20 Aralık 2026)

Bu bölümdeki değişiklikler 0.13.0 ile dağıtılır.
Ayrıntı, değişen dosyalar ve test sonuçları: [DEVELOPMENT_CHANGELOG.md](DEVELOPMENT_CHANGELOG.md); denetim: [DEVELOPMENT_AUDIT.md](DEVELOPMENT_AUDIT.md).

- **Motor sürücüleri simüle edilir:** L293D (dörtlü yarım H köprü, iç kenetleme diyotlarıyla; TI SLRS008D değerleri) ve
  L298 / L298N (çift tam köprü, SENSE bacaklarıyla; ST DS0218 değerleri). Genişleme paketinin L293D ve L298N parçaları
  bu modellere bacak bacak bağlandı (bacak tabloları veri sayfasıyla karşılaştırıldı). Eski `l298n` yer tutucusu kaldırıldı.
- **Negatif düzenleyiciler simüle edilir:** sabit çıkışlı L79xx / L79Lxx (ST DS0428, DocID2511) ve ayarlı LM337 (TI SLVS047L).
- Simüle edilen bileşen 1.168 → **1.173**; simüle edilmeyen 505 → **500**. SİM süzgeci 1.288 → 1.293 bileşen.
- Kütüphane panelinde veri sayfasına dayalı modelin göstergesi “doğrulanmamış paket verisi” yerine kendi notunu taşır.
- **Bileşen geliştirme envanteri** (`npm run inventory`): 1.793 bileşenin her biri için kanıta dayalı durum, eksikler,
  kaynak belgeler ve parça incelemeleri (`inventory/`).
- **Seri Port sekmesi** (simülasyon tezgâhı): Arduino Uno / Nano’nun seri portunda gönderilenler her analizde görünür;
  canlı simülasyonda karta metin gönderilir (UTF-8, satır sonu seçimi, ↑/↓ geçmişi). Metin ve onaltılık görünüm,
  zaman damgası, kaydı dosyaya kaydetme. Yazılımın kurduğu bit hızı ve çerçeve biçimi (ör. 9615 bit/s, 8N1) kart
  yazmaçlarından okunur ve monitör hızıyla ATmega328P veri sayfasının sınırlarına göre karşılaştırılır.
- **Üç yeni örnek program:** `serial-hello` (selamlama ve sayaç), `serial-echo` (yankı, büyük harfe çevirir),
  `serial-adc` (A0 okumasını seri porta yazar). Örnek program sayısı 11 → **14**.
- **ADC daha gerçekçi:** giriş, veri sayfasındaki örnekle-tut anında örneklenir; açılıştan hemen sonra başlatılan ilk
  dönüşüm artık 0 okumaz.
- **CSV olarak kaydet:** osiloskop ekranındaki örnekler ve Grafik sekmesinde gösterilen seriler.
- **Proje karşılaştırma** (Dosya menüsü): açık projeyi kaydedilen sürümüyle ya da bir proje dosyasıyla karşılaştırır —
  değişen bileşenler ve değerler, ağ değişiklikleri, bağlantılar, ayarlar; “elektriksel devre aynı mı” yargısı ve metin
  raporu. Karşılaştırılan dosya açılmaz, açık proje değişmez.
- **Komut paleti (Ctrl+K):** o anda çalıştırılabilen bütün komutlar tek yerden aranır ve çalıştırılır — dosya, düzenleme,
  görünüm, çalışma alanları, simülasyon, dışa aktarma, yardım; projedeki parçalar referans adıyla bulunup seçilir,
  kütüphane parçaları tezgâha konur. Arama Türkçe harf ve büyük/küçük harf ayırmaz (“sematik” → Şematik), baş harfleri
  (“fk” → Farklı Kaydet) ve yazım hatalarını kabul eder; son kullanılan komutlar başta gelir. Komutlar menülerdeki
  işlemlerin aynısıdır: paletten yapılan değişiklik tek adımda geri alınır.
- **Sağ tık menüleri:** proje gezginindeki parça, ağ ve bağlantı satırlarında ve kütüphane satırlarında (klavyeden
  Shift+F10 ya da menü tuşu).
- **Çalışma alanı yerleşimleri** (Görünüm menüsü): dört hazır yerleşim (Tasarım, Simülasyon, Şematik ve PCB, Odak) ve adla
  kaydedilen en çok sekiz yerleşim; uygulama yeniden açıldığında yerindedir.
- **Şematik ve kart çizimi, SVG / PDF** (Dosya menüsü): kâğıt (A4, A3, A2, Letter, Tabloid ya da çizime göre), yön, kenar
  boşluğu, ölçek (kâğıda sığdır ya da 1:2 … 10:1), renkli ya da siyah-beyaz, antet. Kartta katman seçimi, alttan
  (aynalı) görünüm, ped numaraları, ölçek çubuğu ve Excellon dosyasıyla aynı **delik tablosu**; 1:1 çıktı kartın gerçek
  ölçüsündedir (PDF’in içinde ölçüldü). Siyah-beyaz kart çiziminde bakır bölgeler Gerber dosyasındaki gibi dolu ve
  güncel çizilir. PDF vektöreldir (yazılar seçilebilir, yazı tipleri gömülü), her şematik sayfası bir PDF sayfasıdır.
- **Simülasyon geçmişi** (alt paneldeki “Geçmiş” sekmesi): biten her analizin özeti (her ağ gerilimi ve bacak akımı için
  ilk, son, en küçük, en büyük ve ortalama değer) proje başına saklanır ve uygulama kapansa da kalır. İki çalışma
  büyüklük büyüklük karşılaştırılır (fark ve yüzde fark; devre değişmiş mi); geçmiş CSV olarak kaydedilir.
- **Proje gezgini ve gezinme:** gezginde süzgeç (parça, ağ, bağlantı) ve ok tuşlarıyla gezinme; seçimler arasında
  geri / ileri (Alt+← / Alt+→); Ctrl+F arama alanına gider.

## 0.12.0 — Devre Kütüphanesi, genişleme paketinin simülasyonu, elle çalışan parçalar (12 Aralık 2026)

Bu sürüm uygulamayı yeniden yazmaz; 0.11.1’in üzerine yerinde geliştirmedir. Proje biçimi aynıdır,
0.11.x ve öncesiyle kaydedilmiş projeler olduğu gibi açılır. Aşağıdaki her madde testle
doğrulanmıştır (`TEST_REPORT.md`, `ACCURACY_REPORT.md`, `PERFORMANCE_REPORT.md`); sayılar
`COMPONENT_SUPPORT_MATRIX.json` ve `education/library/index.json` dosyalarından gelir.

### Devre Kütüphanesi: 226 çalışan eğitim devresi

![Devre Kütüphanesi](docs/screenshots/urun-48-devre-kutuphanesi.png)

- **Karşılama ekranında**, **Dosya** menüsünde ve **Ctrl+L** ile açılır. 14 konu (temel DC, ölçme,
  LED ve anahtarlar, kondansatör ve bobin, AC ve süzgeçler, diyot, transistör, işlemsel yükselteç,
  555, güç kaynakları, sayısal elektronik, sensörler, motor ve röle, Arduino), üç düzey (Başlangıç 42,
  Orta 90, İleri 94). Arama başlıkta, özette, konuda, anahtar sözcüklerde ve malzeme listesinde
  arar; Türkçe harf ayrımı yoktur (“kondansator” = “KONDANSATÖR”).
- **Her devre çalışır hâlde açılır:** parçalar breadboard’a takılı, kablolar çekili, analiz ayarı
  seçili (107 devre canlı/etkileşimli, 64 geçici durum, 33 DC çalışma noktası, 18 AC taraması,
  4 DC taraması). Devre **kopya olarak** açılır: değiştirilir, kaydedilince kullanıcının dosyası olur.
- **Her devrenin yanında:** Türkçe açıklama, “Deneyin” adımları, malzeme listesi ve **doğrulanmış
  sonuç tablosu** — beklenen değer (el hesabı), simülasyonun verdiği değer ve hesabın formülü.
  Kütüphanedeki 993 değerin tamamı kütüphane üretilirken simülasyonla karşılaştırılır; biri
  toleransın dışına çıkarsa kütüphane üretilmez (`npm run circuits`), paketleme de durur
  (`npm run circuits:check`).
- **Şematik ve kart:** 226 devrenin her biri uygulamanın kendi yükleyicisiyle açılıp sınandı —
  şeması ağlardan temiz çizilir (eğik hat, sembol üstünden geçen hat, üst üste binen yabancı hat
  yok), önerilen ayak izleriyle karta aktarılır, otomatik yerleşim ve yönlendirmeden sonra bütün
  bağlantılar tamamdır ve kural denetimi bulgusuzdur (`tests/integration/circuit-library.test.ts`).

  ![Kütüphane devresi tezgâhta](docs/screenshots/urun-49-kutuphane-devresi-3d.png)
- **İçerik özgündür.** Devreler ders kitaplarında ve üretici uygulama notlarında yer alan klasik
  devrelerdir; metinler, değerler, yerleşimler ve hesaplar bu proje için yazılmıştır, hiçbir
  kaynaktan metin ya da şekil kopyalanmamıştır. Başvurulan açık kaynaklar ve veri sayfaları:
  `education/SOURCES.md`. Yapısı ve yeni devre ekleme: `education/README.md`.
- **Altı yeni Arduino örnek programı** (5 → 11; kaynak kodlarıyla, `examples/firmware`):
  ADC → PWM, 4 bit ikili sayıcı, yürüyen ışık, butonla servo, 440 Hz ton, trafik ışığı.

### Genişleme paketi artık simüle ediliyor: 80 → 1.168 bileşen

- Paketin 1.690 bileşeninin **1.088’i** bir **aile modeliyle** simüle edilir (önce: hiçbiri).
  58 aile: dirençler ve direnç ağları, kondansatörler, bobinler, ferrit boncuklar, termistörler,
  varistörler, sigortalar, kristaller ve osilatörler, potansiyometreler; diyotlar (doğrultucu,
  Schottky, zener, TVS, çift diyot, köprü), LED’ler; BJT (125), Darlington, MOSFET (88), JFET,
  IGBT, tristör, triyak, optokuplör; işlemsel yükselteçler (119), karşılaştırıcılar, enstrümantasyon
  yükselteçleri, 555 ailesi, doğrusal ve ayarlı regülatörler, gerilim referansları, analog
  anahtarlar; piller, DC motorlar, servolar, hoparlör ve piezo, anahtarlar ve butonlar; **264 lojik
  entegre** (74xx / CD4000: kapılar, tamponlar, flip-floplar, tutucular, sayıcılar, kaydırmalı
  kaydediciler, kod çözücüler, çoklayıcılar, toplayıcılar). 112 parça yalnızca iletkendir
  (bağlantı elemanları, delikli plaketler).
- **Her parça kendi ailesinin referans devresinde çözülüp denetlenir:** 1.088 parça, 2.122 ölçüm
  (`ACCURACY_REPORT.md`, “Genişleme paketi” bölümleri; `tests/integration/expansion-simulation-*.test.ts`).
  Bu denetim modelin ve bağlamanın (bacak eşlemesi, parametreler) doğruluğunu gösterir.
- **Değerler paketin doğrulanmamış verisidir.** Kazanç, iletim direnci, çıkış gerilimi gibi
  büyüklükler paketin verdiği tipik değerlerdir ve üretici belgeleriyle tek tek
  karşılaştırılmamıştır; uygulama bunu her parçanın ayrıntı kartında ve destek matrisinde söyler
  (`partData: unverified`). Bu parçalarla kurulan bir devrenin sonucu **o parçanın veri sayfasıyla
  karşılaştırılmadan** gerçek bir tasarımda kullanılmamalıdır.
- **Paket verisindeki bir hata düzeltildi:** üç yalıtılmış direnç dizisi ve ortak mod bobini,
  elemanlarının iki ucunu “gövde içinde bağlı” diye bildiriyordu; uygulama iki ucu tek ağ yapıyor,
  dirençten akım geçmiyor, kart yönlendiricisi iki pedden birine bağlanabiliyordu. Bu bağlantılar
  okunurken çıkarılır ve derleme çıktısında listelenir.
- **490 parça hâlâ simüle edilmez** ve tanılamada adıyla bildirilir: mikrodenetleyici kartları ve
  modülleri (92), sensör modülleri (91), bellek / arayüz / dönüştürücü entegreleri (85), özel
  analog entegreler (61), anahtarlamalı regülatörler ve sürücüler (58), çoklu kılıflar ve özel
  optokuplörler (43), seri arayüzlü ekranlar ve modüller (40), yalnızca görsel laboratuvar aleti
  modelleri (18), iki pasif parça.

### Simülasyon motoru: doğru kurulan devrenin çalışmamasına yol açan hatalar

Devre kütüphanesi yazılırken her devre el hesabıyla karşılaştırıldı; uyuşmayan her sonucun nedeni
arandı. Bulunan ve giderilen motor hataları (her birini bir test korur; çoğunda düzeltme geri
alınarak testin başarısız olduğu ayrıca doğrulandı):

- **PNP transistör ve P kanal MOSFET hiç simüle edilemiyordu.** Tanımlardaki eksi işaretli sınır
  değerleri (V_CEO = −40 V) motora olduğu gibi gidiyor, motor bütün devreyi “geçersiz proje” diye
  reddediyordu.
- **Kendi çıkışına bağlı sayısal giriş belirsizlikte kilitleniyordu:** 555 + CD4017 yürüyen ışık
  (Q5 → RESET) hiç çalışmıyor, LED’ler yarım parlaklıkta kalıyordu. “Sıfır durumdan başla”
  analizinde hiç değişmeyen girişler (VCC’ye bağlı PRE’, CLR’) çekirdeğe iletilmiyor, flip-flop
  ve sayıcı çıkışları belirsiz kalıyordu.
- **Köprü doğrultucu + süzgeç kondansatörü + yüzen AC kaynak** geçici durumda yakınsamıyordu
  (“zaman adımı çok küçük”).
- **İşlemsel yükselteç ve karşılaştırıcı modeli Newton’da yakınsamıyordu;** sensör çıkışıyla
  (LM35, TMP36) sürülen yükselteç hiç çözülemiyordu. Doyan katlara adım sınırlaması eklendi:
  21 temsilî devre önce 3 doğrudan + 16 yardımla + 2 başarısız, şimdi 21/21 doğrudan çözülür.
- **DC motor kendi katalog değerleriyle çelişiyordu** (1,5 V’ta 9.100 yerine 2.575 dev/dk).
  Sabitler üreticinin (Mabuchi FA-130RA) üç çalışma noktasından türetildi; boşta 9.100 dev/dk ve
  0,20 A, kilitli rotorda 2,20 A (±%1). Yeni parametre: **Mil yükü**.
- **Sahte akım sıçramaları:** tetiklenen tristörde 367 A, kapanan röle kontağında 240 A’lik tek
  noktalık kayıtlar ve bunlardan doğan yanlış “akım sınırı aşıldı” uyarıları; “sıfır durumdan
  başla” analizinin t = 0⁺ anındaki yanlış aşırı akım uyarısı.
- **Arduino:** ADC ölçümü besleme gerilimine oranlı değildi (ray yük altında düşünce okuma
  kayıyordu); hızlı PWM’in görev oranı bir sayım eksikti (D = (OCR + 1) / 256 olmalı).
- **Yanlış uyarılar:** reosta olarak bağlanan potansiyometrenin boş ucu, SPDT anahtarın
  kullanılmayan kontağı, multimetrenin boş girişi, osiloskobun boş kanalı “bağlanmamış bacak”;
  optokuplörün kendi piliyle beslenen tarafı “boşta düğüm”; RGB LED’in ortak ucu “aşırı akım”
  uyarısı alıyordu. Kendi kaynağı olan yalıtılmış bölüm artık bilgi notuyla bildirilir.
- Tezgâh fonksiyon üreteci AC taramasının giriş kaynağı olabiliyor; kaynak listesinde ölçü aletleri
  kaynak diye görünmüyor.

### 3D’de elle çalışan parçalar: 16 → 35 bileşen, 30 → 71 kontrol

- Genişleme paketinin **19 potansiyometre, trimpot, anahtar ve butonu** artık doğrudan 3D modelin
  üzerinde kullanılır (önce: yalnızca Özellikler panelinden): panel potansiyometreleri (RV16,
  RV24), Bourns 3296 / 3266 / 3386 / 3590S trimpotları, RM-065, MTS toggle anahtarlar, KCD4 rocker,
  2 / 6 / 8 / 10’lu DIP anahtarlar, B3F ve B3S butonlar.
- Paket her modeli tek parça teslim eder. Blender’ın resmî betik arayüzüyle hareketli parça
  (mil, vida, kol, sürgü, piston) kendi düğümüne ayrıldı, dönme noktası gerçek eksenine kondu;
  sonuç teslim edilen modelle **üçgen üçgen karşılaştırıldı** (aynı malzemeler, aynı üçgenler,
  pin çapaları değişmedi). Görünüş değişmez; yalnızca parça hareket eder.
- Hareket parametreyi, parametre simülasyonu sürer: kol çevrilince kontak değişir, mil dönünce
  direnç değişir; her değişiklik geri alınabilir bir proje komutudur.
- **Genişleme paketinin 13 LED’i ve RGB LED’i simülasyonla ışıyor** (canlanan bileşen 6 → 20):
  gövdeleri hesaplanan akımla orantılı parlar, ters bağlanan LED karanlık kalır. Modellere
  dokunulmadı: ışıyan, modelin kendi LED malzemesidir.

### PCB: kart boyutu ve otomatik yönlendirme

![Kartı Sığdır](docs/screenshots/urun-53-kart-sigdir.png)

- **Kartı Sığdır** (yeni). Kart boyutu elle yazılabiliyordu; artık tek tıkla parçalara göre
  ayarlanır: ayak izlerini, bakırı (kenar kuralıyla), delikleri ve serigrafiyi içine alan en küçük
  tam milimetrelik dikdörtgen. Hiçbir şeyi taşımaz, tek geri alma adımıdır. Otomatik yerleşimden
  sonra kart gereğinden büyükse şerit bunu önerir (“Kart 50 × 40 mm; üzerindeki parçalar için
  34 × 32 mm yeterli”). 226 kütüphane devresinde toplam kart alanı %55’e indi; sığdırılmış
  kartların tamamı yine tam yönlendirilir.
- **Otomatik yönlendirici büyük ve boş kartta var olan yolu bulamayıp “arama sınırı” diyordu.**
  Yol maliyetleri 32 bit saklanıp 64 bitle karşılaştırılıyor, aynı düğüm yuvarlama gürültüsü
  yüzünden yeniden ve yeniden genişletiliyordu. Düzeltildi; yönlendirme aynı bilgisayarda
  **1,5–4,8 kat hızlandı** (25–500 bileşenli ölçüm kartları; 500 bileşende 1,51 s → 0,46 s,
  aranan düğüm 7,0 milyon → 0,55 milyon; bağlantıların tamamı yine yönlendirilir).
- **Daha az via, hep aynı sonuç.** Eşit maliyetli yollarda, delikli pedler arasındaki bağlantılar
  yüzey montaj pedi az olan yüze konur (o yüz yüzey montaj parçalara kalır); yüzey montaj parçası
  olmayan kartta yollar üst yüzde toplanır (önce iki yüze gelişigüzel dağılıyordu: 226 kütüphane
  kartının 208’i iki yüzü kullanıyordu, şimdi 121’i; via 25 → 16). Aynı kart artık ayak izlerinin iç
  kimliklerinden bağımsız olarak her seferinde aynı şekilde yönlendirilir.
- **SIP-9 direnç ağının ayak izi** eklendi (`r_array_sip9`, Bourns 4600X ölçüleriyle; yerleşik ayak
  izi 46 → 47, doğrulanmış 41 → 42). Aktarımda bekleyen yüksek ayak izleri (Arduino Uno başlıkları,
  ESP32 soketi) artık kartın üstüne değil altına park edilir.

### Performans (aynı bilgisayarda, 0.11.1 ile art arda ölçüldü)

`PERFORMANCE_REPORT.md` §1a’da tam tablo vardır; kısaca: başlangıç süresi değişmedi (pencere hazır
287 → 289 ms), 3D kare hızları ve uygulama içindeki simülasyon süreleri aynı, otomatik yönlendirme
1,5–4,8 kat hızlı. **Bedeli:** bellek yaklaşık %3 arttı (örnek açıkken 649 → 670 MB; 1.088
simülasyon bağlaması ve devre dizini), arayüz paketi 4,12 → 4,41 MB oldu, şematik ve simülasyon
çalışma alanlarının ilk açılışı 18 ve 27 ms uzadı (nedeni belirlenemedi), simülasyon motorunun her
kuruluşu yaklaşık 0,2 ms uzadı (model kaydı 125 → 220 model), ölçüm kartının bakır dolgusu
250 → 306 ms oldu. Devre Kütüphanesi penceresi ilk kez 0,33 s’de, sonra 26 ms’de açılır; bir
devre 0,07–0,46 s’de tezgâhta hazırdır (karşılama ekranından açılan ilk devre, 3D motorun
başlatılmasıyla birlikte 0,73 s; §3b).

### Bu sürümde olmayanlar

Dürüst liste `KNOWN_LIMITATIONS.md` dosyasındadır; kısaca: devre kütüphanesi **226 devredir**
(binlerce değil) ve yalnızca Türkçedir; genişleme paketinin 490 parçası ve çekirdek kütüphanenin 15
parçası simüle edilmez; aile modelleri paketin doğrulanmamış verisini kullanır; röle ve dil
kontağının görünen hareketli parçası yoktur (gerçekte de kapalı gövdelidirler); 3D modellerin
görünüşü bu sürümde yeniden çizilmedi (19 modelin hareketli parçası ayrıldı); genişleme paketinin
motorları, servoları ve 7 parçalı göstergesi simüle edilir ama modelleri hareket etmez; “Kartı
Sığdır” yalnızca dikdörtgen kartta çalışır; otomatik yönlendirici ve otomatik yerleşim yine
sezgiseldir.

### Modül sürümleri

Modül paketlerinin sürüm numaraları bu sürümde de yükseltilmedi (`@notreda/core` 0.2.1,
`engine3d` 0.4.0, `components` 1.2.0, `simulation` 0.1.1, `pcb-schematic` 0.3.0); beşi de
değişmiştir. Nedeni `KNOWN_LIMITATIONS.md` §1’dedir. Derlemeyi uygulama sürümü (0.12.0) ve
`release/SHA256SUMS.txt` tanımlar.

### Doğrulama

Hepsi bu sürümün son kaynak koduyla, Windows 11 Pro (derleme 26300) üzerinde çalıştırıldı
(`TEST_REPORT.md`):

| Ne | Sonuç |
| --- | --- |
| Birim ve entegrasyon testleri (`npm run test:collect`) | 2.250 test geçti, 0 başarısız, 0 atlanan (146 dosya, 7 paket) |
| Uçtan uca testler, gerçek Electron uygulamasıyla (`npm run test:e2e`) | 126 test geçti, 0 başarısız, 0 atlanan (21 dosya, 390 s) |
| Analitik / bağımsız değerle karşılaştırma (`ACCURACY_REPORT.md`) | 390 karşılaştırmanın 390’ı tolerans içinde |
| Devre kütüphanesi (`npm run circuits:check`) | 226 devre, 993 değer: hepsi tolerans içinde, depodaki kütüphane yeniden üretilenle bayt bayt aynı |
| Tip denetimi (`npm run typecheck`) | temiz |
| Paket doğrulaması (`npm run verify:release`) | geçti: paketlenmiş uygulama ve arşivden açılan uygulama çalıştırıldı (4 modül etkin, 1.793 bileşen tanımı, 226 devre / 14 konu, günlükte uyarı ve hata yok); arşiv ve kurulum programı uygulamanın 4.166 dosyasını içerir |

### Dağıtım dosyaları

| Dosya | Boyut | Açıklama |
| --- | ---: | --- |
| `release/Arc-Labs-Setup-0.12.0-x64.exe` | 138,5 MB | Kurulum programı (kullanıcıya özel, kurulum klasörü seçilebilir, Türkçe/İngilizce) |
| `release/Arc-Labs-0.12.0-x64-portable.zip` | 169,9 MB | Taşınabilir arşiv |
| `release/win-unpacked/Arc Labs.exe` | | Paketlenmiş uygulama; kurulum yapmadan çalışır |
| `release/SHA256SUMS.txt` | | Özetler |

Dosyalar **imzasızdır**; Windows SmartScreen uyarı gösterebilir. Kurulum programı **çalıştırılarak
denenmedi**; içeriği açılıp doğrulanmış uygulamayla dosya dosya karşılaştırıldı.

### Yükseltme

Proje biçimi değişmedi (sözleşme 1.0.0): 0.11.x ve öncesiyle kaydedilen `.arclabs` dosyaları açılır.
Genişleme paketinden parça içeren eski bir proje açıldığında parçaların tanımı, 0.11.0’da gelen
kuralla kütüphanedeki güncel tanımla yenilenir ve parça simülasyon modelini kazanır: 0.11.1’in
tanımlarıyla denendiğinde model kazanan 1.088 parçanın 1.085’i yenilenir. İç bağlantıları bu sürümde
düzeltilen dört parça (üç direnç dizisi, ortak mod bobini) eski tanımıyla kalır ve uygulama bunu
söyler; silinip kütüphaneden yeniden eklenmeleri gerekir (`KNOWN_LIMITATIONS.md` §1). 0.12.0 ile
kaydedilen bir projenin 0.11.x’te açılması **denenmedi**.

## 0.11.1 — Kablolar birbirinin içinden geçmiyor (11 Aralık 2026)

Yalnızca 3D tezgâhtaki atlama kablolarının çizimini düzelten bir yama sürümüdür. Proje biçimi
aynıdır; 0.11.0 ve öncesiyle kaydedilmiş projeler olduğu gibi açılır, dosyaya hiçbir şey yazılmaz.

- **Hata:** aynı yöne giden iki kablo (örneğin multimetrenin COM ve VΩ girişlerinden yan yana iki
  deliğe giden uçlar) neredeyse aynı yolu izliyor, uzun bir bölümde iç içe çiziliyor ve bir kablo
  diğerinin banana fişinin içinden geçebiliyordu. Kablolar yalnızca bileşen gövdelerinden
  kaçınıyor, birbirlerini hiç hesaba katmıyordu.
- **Düzeltme:** her kablo, kendisinden önce çekilmiş kablolara ve bütün fiş gövdelerine (banana
  fiş, atlama kablosu başlığı) yer verir. Yan yana giden kablolar **yan yana** yatar, kesişen
  kablolardan sonra çekilen diğerinin **üstünden** aşar (tezgâha gömülmez, yeterince yüksekteki bir
  kablonun altından geçebilir), fişlerin **çevresinden** dolanır. Önce çekilen kablo yerinde kalır;
  kabloyu ya da rota noktasını sürüklerken sonra çekilenler canlı olarak yol verir, engel kalkınca
  kendi yollarına dönerler. Hiçbir kabloya dokunmayan kablonun çizimi bir öncekiyle birebir aynıdır
  (breadboard’da yan yana sıralardaki kablolar dahil).
- **Yalnızca çizimdir.** Kabloların yolu elektriksel bağlantıyı hiçbir zaman belirlemez: birbirine
  değen kablolar bağlanmış sayılmaz, ayrılan kablolar kopmuş sayılmaz. Testler ağların değişmediğini
  de denetler.
- **Doğrulama:** iki multimetre modeli, breadboard’un on konumu ve altı uç çifti ile 120 kablo
  çiftinin 39’u düzeltmeden önce iç içeydi (en kötü durumda tam kablo kalınlığı kadar, 1,39 mm);
  düzeltmeden sonra hiçbiri örtüşmüyor ve hiçbiri diğerinin fişine girmiyor
  (`tests/integration/wire-separation.test.ts`, `packages/engine3d/tests/wires/separation.test.ts`).
- **Bedeli:** kablo yeniden çizimi artık komşu kablolara da bakar. Ölçülen süreler
  `PERFORMANCE_REPORT.md` dosyasındadır; kalan sınırlar `KNOWN_LIMITATIONS.md` §6’dadır.

## 0.11.0 — Tezgâhta çalışan ölçü aletleri, dokunulabilen parçalar, kablo renkleri (10 Aralık 2026)

Bu sürüm uygulamayı yeniden yazmaz; var olan beş modülün üzerine yerinde geliştirmedir. Proje
biçimi aynıdır, 0.10.0 ile kaydedilmiş projeler olduğu gibi açılır. Aşağıdaki her madde testle
doğrulanmıştır (`TEST_REPORT.md`, `ACCURACY_REPORT.md`); sayılar `COMPONENT_SUPPORT_MATRIX.json`
dosyasından gelir.

### Ölçü aletleri artık tezgâhın üzerinde ve kendi ekranlarında gerçek değeri gösteriyor

![Multimetre pil gerilimini gösteriyor](docs/screenshots/urun-45-multimetre-pil-gerilimi.png)

- **Üç yeni tezgâh aleti** çekirdek kütüphaneye eklendi (100 → 103 bileşen): dijital multimetre,
  iki kanallı osiloskop ve fonksiyon üreteci. Modelleri Blender ile özgün olarak üretildi
  (`packages/components/blender/templates/instruments.py`); seçici düğme, kadranlar, düğmeler ve
  ekran ayrı parçalardır.
- **Ekranlar simülasyon sonucunu gösterir.** Multimetre okuması (DC/AC gerilim, DC/AC akım, direnç,
  süreklilik, diyot, frekans), osiloskop izi ve ölçümleri (Vpp, ortalama, frekans), fonksiyon
  üretecinin ayarı, ayarlı güç kaynağının çıkış gerilimi/akımı ve CV/CC kipi, 16×2 LCD’nin
  karakterleri 3D modelin ekranına çizilir. Değer yoksa **sayı gösterilmez**: simülasyon
  çalışmıyorsa multimetre “----” ve “SİMÜLASYON KAPALI” yazar, seçici KAPALI konumundaysa ekran
  karanlıktır.
- **Yanlış bağlantı Türkçe söylenir.** Problar bağlı değilse, kırmızı prob akım girişindeyken
  gerilim ölçülmeye çalışılırsa, akım ölçümünde prob VΩ girişinde kalmışsa, enerjili devrede direnç
  ölçülürse alet ekranında kısa bir uyarı, tanılama listesinde açıklayıcı bir cümle çıkar
  (“MM1: kırmızı prob akım (A) girişine takılı…”).
- Aletler **devrenin parçasıdır**: multimetrenin 10 MΩ giriş direnci ve 0,1 Ω şöntü, osiloskopun
  1 MΩ girişi, fonksiyon üretecinin 50 Ω çıkış direnci devreyi gerçekte olduğu gibi yükler.

### Düğmeler, anahtarlar ve kadranlar doğrudan 3D modelin üzerinde kullanılıyor

- **Seç** aracıyla bir parçanın hareketli kısmına gelindiğinde imleç değişir ve ne yapılacağı
  yazılır (“Ölçüm kipi: DC gerilim · tıklama: sonraki konum (Shift: önceki), sürükleme: çevirir”).
  Buton basılı tutulur (Shift ile bırakılırsa basılı kalır), anahtar tıklamayla değişir, kadran
  sağa/sola sürüklenerek ayarlanır, kademe düğmesi tıklamayla bir konum ilerler.
- 16 bileşenin 30 kontrolü böyle çalışır: buton, sürgülü / mafsallı / basmalı anahtar, 4’lü DIP
  anahtar, potansiyometre, trimpot, ayarlı kondansatör, döner kodlayıcı (çevirme ve basma), güç
  kaynağı (gerilim, akım sınırı, çıkış), multimetre (kip), osiloskop (zaman tabanı, iki düşey
  ölçek, tetik, çalıştır/durdur), fonksiyon üreteci (dalga biçimi, frekans kadranı, kademe, genlik,
  ofset, çıkış), Arduino Uno ve Nano’nun sıfırlama düğmesi. Her değişiklik bir proje komutudur:
  geri alınır, kaydedilir, çalışan simülasyona anında yansır. Bir kadranı çevirmek tek geri alma
  adımıdır.
- **Arduino’nun sıfırlama düğmesi gerçekten sıfırlar.** Uno ve Nano’nun kart üzerindeki düğmesi
  basılı tutulduğu sürece işlemci sıfırlamada kalır (bacaklar giriş olur, D13’teki LED söner),
  bırakılınca program ilk komutundan başlar. Canlı simülasyon bunun için yeniden başlatılmaz.
  Emülasyonu olmayan sekiz kartın düğmeleri basılamaz: arkalarında bir işlev yoktur.

  ![Arduino’nun sıfırlama düğmesi basılı: LED sönük](docs/screenshots/urun-47-arduino-sifirlama-dugmesi.png)
- Düğme ve kollar simülasyon çalışmasa da parametrenin gösterdiği konumda durur; LED merceği ve
  atlama teli parçası seçilen renge boyanır.

### Önceki sürümle kaydedilmiş projeler yeni özellikleri alıyor

Proje dosyası, kullandığı her bileşenin tanımının bir kopyasını taşır ve uygulama bu kopyayı
kütüphaneye tercih eder (dosya, kütüphane değişse de okunabilir kalsın diye). Bunun bedeli, 0.10.0
ile kaydedilmiş bir projedeki butonun 3D modelinden basılamaması, LED merceğinin renk almaması,
Arduino’nun sıfırlama düğmesinin çalışmamasıydı.

- Proje açılırken kopya, **devreyi değiştiremeyeceği durumda** kütüphanedeki güncel tanımla
  yenilenir: bacaklar ve iç bağlantılar aynıysa, kopyadaki her parametre hâlâ varsa, şematik simgesi
  ve ayak izi aynıysa. Bağlantılar, değerler, yerleşim, şematik ve kart olduğu gibi kalır; tanımın
  kazandığı parametre bileşene varsayılan değeriyle eklenir. Mesajlar paneli hangi bileşenlerin
  yenilendiğini söyler; dosya, proje kaydedilene kadar değişmez.
- Koşulu sağlamayan kopya olduğu gibi bırakılır ve nedeni söylenir. 0.11.0’da simgesi değişen yedi
  parça (JFET, tristör, triyak, PTC, adım motoru, DIP anahtar, döner kodlayıcı) böyledir.
- Dört örnek proje uygulamanın kendisiyle yeniden üretildi (`scripts/build-examples.mjs`; betik,
  PCB çalışma alanının 6 Aralık’ta değişen akışına göre güncellendi: önerilen ayak izi → karta
  aktar → otomatik yerleştir → otomatik yönlendir). 0.10.0’ın ürettiği dosyalar test verisi olarak
  saklanır: `tests/fixtures/projects-0.10.0`.

### Atlama kablosu renkleri

![Kablo rengi paleti](docs/screenshots/urun-44-kablo-rengi.png)

- Kütüphanenin **Kablolar** kategorisinde, **Kablo Çiz** aracı seçiliyken tezgâhın üstünde ve
  kablonun **Özellikler** panelinde renk paleti: siyah, kırmızı, mavi, yeşil, sarı, turuncu, beyaz,
  mor, gri, kahverengi ve **özel renk**.
- Kablo çizilmeden önce seçilen renk yeni kablonun rengidir; çizildikten sonra kablo seçilip başka
  renk verilebilir. Renk yalnızca görünüştür: bağlantı ve ağlar değişmez, simülasyona hiç ulaşmaz.
  Proje dosyasına yazılır, geri alınır ve yinelenir.

### Şematik ve eşzamanlama

- **Dokuz yeni şematik simgesi** (özgün çizim): N ve P kanal JFET, tristör, triyak, PTC termistör,
  4’lü DIP anahtar, döner kodlayıcı, multimetre, osiloskop. Çekirdek kütüphanede blok simgeyle
  çizilen parça sayısı 24’ten 14’e indi. Ölçü aletleri şemada devrenin parçası olarak görünür,
  karta aktarılmaz.
- **Şemada kurulan bağlantı tezgâhta tek tıkla kurulur.** “Şematikte var, tezgâhta eksik”
  bildirimindeki bağlantıya (ya da **Hepsini atlama teliyle kur** düğmesine) tıklanınca kablo,
  elle yapılacağı gibi çekilir: bacak breadboard’daysa aynı şeridin boş deliğine, değilse pinin
  kendisine. Kablo takılacak yer yoksa hiçbir şey çizilmez ve hangi ucun dolu olduğu söylenir —
  bağlantı başka bir yere uydurulmaz.

### PCB çalışma alanı

![PCB: bağlantısız hatlar](docs/screenshots/urun-06-pcb-yerlesim.png)

- **Bağlantısız hatlar belirgin**: kehribar rengi kesikli çizgi, iki ucunda nokta; etkin ağ seçiliyse
  o ağın hatları öne çıkar.
- Seçenek çubuğunda **Katman** seçimi (renk örneğiyle), durum çubuğunda **imleç koordinatı** ve
  **Sıradakini göster**: yönlendirilmemiş bir sonraki bağlantıyı ortaya getirir, ağını etkin yapar.
- Katman panelinde tek tıkla görünümler: **Tümü**, **Bakır** (yol çizerken), **Olağan**.
- Arayüz özgündür; hiçbir ticari EDA yazılımının simgesi, görseli ya da kodu kullanılmamıştır.

### Simülasyon

- **22 yeni bileşen modeli** (çekirdek kütüphanede simüle edilen bileşen 58 → 80): servo, adım
  motoru, HD44780 LCD, tristör, triyak, optokuplör, N/P JFET, köprü doğrultucu, direnç ağı, DIP
  anahtar, döner kodlayıcı, pasif buzzer, PTC, fotodiyot, HC-SR04, Hall, PIR, IR alıcı, toprak nemi
  sensörü, multimetre, osiloskop, fonksiyon üreteci. Her biri analitik değerlerle sınanmıştır.
- **Arada bir başlamayan simülasyonun nedenleri bulundu ve giderildi:**
  1. İşçi istemcisi, başlatma iletisi gitmeden gelen durdur/duraklat/durum isteklerini yok
     sayıyordu (kaybolan düğme basışı, “zombi” çalışma). İstekler artık sıraya alınır.
  2. Devre yüklenirken ya da yeniden başlatılırken yapılan düzenlemeler kayboluyor, eski devre
     çalışmaya devam ediyordu. Bekleyen değişiklik artık yüklemeden sonra uygulanır.
  3. Başlatma sırasında biten bir çalışma arayüzü kalıcı “çalışıyor” durumunda bırakıyor,
     simülasyon uygulama yeniden başlatılmadan başlatılamıyordu.
  4. Yanıt vermeyen simülasyon motoru için zaman aşımı yoktu; artık 20 s (yükleme) ve 4 s
     (durdurma) sonunda Türkçe bir ileti verilir ve motor yenilenir.
  5. Modelin kendi durum alanı (osiloskopta “çalışıyor”, üreteçte “dalga biçimi”, butonda
     “basılı”) aynı adlı düğme konumuyla eziliyordu.
  6. **Mikrodenetleyicili devrelerde nedensiz “zaman adımı izin verilen en küçük değerin altına
     düştü” hatası.** İşlemci 20 µs’de bir “uyanır”; bu, analog devrede hiçbir şeyi değiştirmeyen
     sayısal bir olaydır. Analog bir süreksizlik (basılan buton, bir eşik geçişi, NE555’in her
     kenarı) bu anın en küçük adımdan kısa süre öncesine düşerse olaya minik bir adım atılıyor,
     ardından gelen adım önerisi en küçük adımın altında kalıyor ve çözücü kendi önerisini
     “çökmüş adım” sayıp analizi bitiriyordu. Canlı simülasyonda en küçük adım 0,36 ns olduğu için
     olasılık olay başına 0,36 ns / 20 µs ≈ 1,8·10⁻⁵’tir:
     Arduino’nun yanında 31 kHz salınan bir NE555 ile hata 0,134 s’de, 3,3 nF ile 0,64 s’de
     çıkıyordu. Adım önerisi artık en küçük adıma yükseltilir; gerçekten yakınsamayan adım yine
     hata verir (`packages/simulation/tests/mcu/mcu.test.ts`, `tests/mixed/mixed.test.ts`).
  7. Çekirdeğin pikosaniye ızgarasına denk gelmeyen bir anda değişen sayısal durum (canlı
     simülasyonda basılan sıfırlama düğmesi), yuvarlama yüzünden analog zamanın bir pikosaniyenin
     kesri kadar sonrasına zamanlanıyordu; aynı hataya yol açıyordu. Böyle bir olay artık “şimdi”
     sayılır.
  8. Karta verilen seri veri (`serialInput`) bileşenin durumunda kalıyor ve sonraki her durum
     değişikliğinde işlemciye yeniden gönderiliyordu; artık bir kez tüketilir.
- Aynı devre art arda 50 kez, canlı simülasyon 30 kez başlat/durdur, çalışırken 40 rastgele
  düzenleme: `tests/integration/simulation-service.test.ts`.

### Performans

- Canlı simülasyonda görüntü değişmiyorsa 3D sahne **yeniden çizilmez** (önce: saniyede 9,3 kare;
  şimdi: 0). Ölçü aleti ekranları yalnızca içerik değişince boyanır (`PERFORMANCE_REPORT.md`,
  `benchmarks/results/instrument-displays.json`).

### Bu sürümde olmayanlar

Dürüst liste `KNOWN_LIMITATIONS.md` dosyasındadır; kısaca: OLED ekranın içeriği çizilmez (SSD1306
modeli yok), sekiz geliştirme kartı ve altı sayısal sensör simüle edilmez, bu sekiz kartın
düğmeleri basılamaz, röle ve dil kontağının hareketli parçası canlandırılmaz, tezgâha konabilen
bir lojik analizör yoktur (Simülasyon çalışma alanındaki sanal lojik analizör çalışır), genişleme
paketinin 1.690 bileşeni hâlâ simülasyon modelsizdir.

### Modül sürümleri

| Paket | 0.10.0 | 0.11.0 | Değişiklik |
| --- | --- | --- | --- |
| `@notreda/shared` | 1.0.0 | 1.0.0 | — (sözleşme değişmedi) |
| `@notreda/core` | 0.2.1 | 0.2.1 | Proje tanımlarının yenilenmesi, iki yeni ileti |
| `@notreda/engine3d` | 0.4.0 | 0.4.0 | 3D kontroller, ekran ve renk bağlamaları, değişmeyen görüntünün çizilmemesi |
| `@notreda/components` | 1.2.0 | 1.2.0 | Üç ölçü aleti, kontroller, 19 bileşenin model bağlaması, Uno/Nano sıfırlama parametresi |
| `@notreda/simulation` | 0.1.1 | 0.1.1 | 22 model, adım denetimi düzeltmeleri, iş parçacığı istemcisi |
| `@notreda/pcb-schematic` | 0.3.0 | 0.3.0 | Dokuz simge, PCB çalışma alanı |

Modül paketlerinin sürüm **numaraları bu sürümde yükseltilmedi**; nedeni ve sonucu
`KNOWN_LIMITATIONS.md` §1’dedir. Derlemeyi uygulama sürümü (0.11.0) tanımlar.

### Doğrulama

Hepsi bu sürümün son kaynak koduyla, Windows 10 Pro 22H2 üzerinde çalıştırıldı (`TEST_REPORT.md`):

| Ne | Sonuç |
| --- | --- |
| Birim ve entegrasyon testleri (`npm run test:collect`) | 1.907 geçti, 0 başarısız (134 dosya) |
| Uçtan uca testler, gerçek Electron uygulamasıyla (`npm run test:e2e`) | 120 geçti, 0 başarısız (20 dosya) |
| Analitik / bağımsız değerle karşılaştırma (`ACCURACY_REPORT.md`) | 200 karşılaştırmanın 200’ü tolerans içinde |
| Tip denetimi (`npm run typecheck`) | temiz |
| Paket doğrulaması (`npm run verify:release`) | paketlenmiş uygulama ve açılmış taşınabilir arşiv çalıştırıldı: dört modül etkin, 1.793 tanım, uyarısız; kurulum programının içeriği 3.925 dosyada doğrulanmış uygulamayla aynı |

### Dağıtım dosyaları

| Dosya | Boyut | Açıklama |
| --- | ---: | --- |
| `release/Arc-Labs-Setup-0.11.0-x64.exe` | 137,8 MB | Kurulum programı (kullanıcıya özel, kurulum klasörü seçilebilir, Türkçe/İngilizce) |
| `release/Arc-Labs-0.11.0-x64-portable.zip` | 169,1 MB | Taşınabilir arşiv |
| `release/win-unpacked/Arc Labs.exe` | | Paketlenmiş uygulama; kurulum yapmadan çalışır |
| `release/SHA256SUMS.txt` | | Özetler |

Dosyalar **imzasızdır**; Windows SmartScreen uyarı gösterebilir. Kurulum programı **çalıştırılarak
denenmedi** (çalıştırmak, bu bilgisayarda kurulu 0.10.0’ı değiştirirdi); içeriği açılıp doğrulanmış
uygulamayla dosya dosya karşılaştırıldı.

### Yükseltme

Proje biçimi değişmedi (sözleşme 1.0.0): 0.10.0 ile kaydedilen `.arclabs` dosyaları açılır ve
yukarıda anlatıldığı gibi güncel bileşen tanımlarını alır (0.10.0’ın ürettiği dört örnek proje bu
sürümün testlerinde açılıp çalıştırıldı). 0.11.0 ile kaydedilen bir projenin 0.10.0’da açılması
**denenmedi**; yeni ölçü aletleri o sürümün kütüphanesinde yoktur.

## Öğrenci gözüyle tarama: sıfırdan devreden üretim dosyalarına (6 Aralık 2026, 0.10.0 yerel düzeltmesi)

Uygulama bir öğrencinin kullanacağı gibi baştan sona kullanıldı: boş tezgâha kütüphaneden parçalar
kondu, kablolar çekildi, devre simüle edildi, şeması açıldı, karta aktarıldı, yönlendirildi ve
üretim dosyaları alındı. **Hazır örnek projeler kullanılmadı.** Bu sırada karşılaşılan kırktan fazla
pürüz giderildi; aşağıda konu konu sıralanmıştır. Sürüm numarası (0.10.0) ve proje biçimi aynıdır,
kaydedilmiş projeler olduğu gibi açılır.

### PCB: örnek olmayan bir devre tek tıklarla karta gidiyor

Önce: bir devre karta aktarıldığında ayak izi kararı sağ panelin en altında kalıyordu, pil gibi
karta lehimlenmeyen parçalar için ne yapılacağı söylenmiyordu, ayak izleri kartın altında
bekliyor ve tek tek sürüklenmeleri gerekiyordu; LED içeren her kartın üretim raporu da
“Engellendi” çıkıyordu.

![PCB: önce ve sonra](docs/screenshots/tarama-once-sonra-pcb.png)

- **Dört düğmelik akış.** PCB Tasarımı açıldığında bildirim şeridi sırayla şunları sunar:
  **Önerileni Ata** → **Karta Aktar** → **Otomatik Yerleştir**; ardından araç çubuğundaki
  **Otomatik Yönlendirme** ve **Tasarım Kuralı Kontrolü**, son olarak Üretim Dosyaları. Yerleşim
  ve yönlendirme tek birer geri alma adımıdır.
- **Ayak izi önerisi.** Karar bekleyen her parça için bir öneri gösterilir (“BT1 → Klemens 2'li
  (5,08 mm)”). Karta lehimlenmeyen bir parça karta bir **bağlantı elemanıyla** bağlanır: pil,
  güç kaynağı ve motor için vidalı klemens, diğerleri için pin başlığı. Sağ paneldeki rozet
  “N karar bekliyor” yazar; orada önerilen atanabilir, pin sayısı uyan başka bir bağlantı elemanı
  seçilebilir ya da parça kartın dışında bırakılabilir.
- **Otomatik Yerleştir** (yeni). Kartın dışında bekleyen ayak izlerini bağlantılarına göre karta
  dizer: 1,27 mm ızgarada, birbirinden 2,54 mm açıkta, bağlandıkları pedlerin yakınına. Kart
  dikdörtgense ve parçalar sığmıyorsa kart büyütülür, sonra parçaların çevresine kırpılır. Kilitli
  ve yolu bağlı ayak izlerine dokunmaz. Araç çubuğundaki düğme seçili ayak izleri için de çalışır.
- **Altı ayak izi daha doğrulandı (35 → 41 / 46).** Yuvarlak 5 mm ve 3 mm LED ile 0,56 inç 7
  parçalı gösterge (Kingbright veri sayfalarındaki önerilen kart düzeni), Arduino Nano ve
  ESP32-DevKitC soketleri (Arduino ve Espressif ölçü çizimleri), Arduino Uno kalkan başlıkları
  (Uno R3’ün resmî kart dosyası). LED içeren bir kartın raporu artık “Engellendi” değildir.
- **17 parça daha karta aktarılabiliyor (49 → 66 / 93).** JFET, tristör, triyak, DIP anahtar,
  BMP280, RGB LED, kızılötesi alıcı, Hall sensörü, sürgülü anahtar, LDR, NTC, PTC, fotodiyot,
  ayarlı kondansatör, aktif ve pasif buzzer, adım motoru mevcut desenlere bağlandı. Desen parçanın
  kendi kılıfı değilse kütüphanedeki ayrıntı kartı bunu ve farkı yazar (“uyumlu ayak izi (tam
  eşleşme değil) · Bacaklar 2,54 mm aralığa bükülerek takılır.”).
- **Referans yazıları serigrafinin üstüne binmiyor.** TO-92 transistörün “Q1” yazısı gövde yayının
  üstüne yazılıyordu; genişleme paketinin 160 lehim deseninde de yazı serigrafiyle (çoğunda 1
  numaralı pedin işaret noktasıyla) çakışabiliyordu. Yazı artık ayak izinin en üstteki çiziminin
  üzerine konur (ekranda, Gerber dosyasında ve 3D kartta aynı yerde).
- **3D PCB’de klemens ve pin başlığı.** Bağlantı elemanları siyah bir kutu yerine yeşil vidalı
  klemens ve pinli başlık olarak çizilir.
- **Üretim raporu**, doğrulanmamış bir desen kartı engellediğinde hangi parçanın hangi deseni
  kullandığını yazar; “Doğrulanmamış ayak izleri” başlığı iki kez çıkmaz.

![Sıfırdan kurulan transistörlü anahtarın kartı](docs/screenshots/tarama-sifirdan-3d-pcb.png)

### Şematik: okunabilir otomatik çizim

Önce: tezgâhta kurulan devrenin şeması tek sıraya dizilmiş semboller ve iç içe dolanan hatlarla
açılıyordu; yazılar okunmayacak kadar küçük kalıyordu.

![Şematik: önce ve sonra](docs/screenshots/tarama-once-sonra-sematik.png)

- Semboller kaynaktan başlayarak sütunlara dizilir (kaynak solda, yük sağda); paralel kollar alt
  alta durur, aynı ağın dalları **bağlantı noktasıyla** birleşir, hatlar sembollerin üstünden
  geçmez. Çizim açıldığında sayfaya sığdırılır.
- Parça değerleri SI ön ekiyle ve ondalık virgülle yazılır (“100 µF”, “0,55 Ah”); LED’in ışık rengi
  onaltılık kod yerine adıyla gösterilir.
- Referans ve değer yazıları pin hatlarının üstüne binmez; uyarı işareti sembolü örtmez (uyarı
  halka, hata dolu daire).
- Yeni sayfa eklendiğinde “Sayfalar” paneli açılır. Şematikten eklenen parça tezgâhta
  breadboard’un içine değil boş bir yere konur. Mevcut çizime eklenen sembol bir hattın üstüne
  konmaz. Çok büyük devrelerde (yüzlerce sembol) sayfa genişletilir.
- Bir ağ etiketine başka bir ağın adı verilirse düzenleme reddedilir ve nedeni söylenir (önceden
  etiket sessizce yanlış adı gösteriyordu).
- Aynı devre her kurulduğunda aynı şemayı verir. Çizim bir ara rastgele iç kimliklere bağlıydı:
  sekiz LED’li devre dört kurulumdan birinde ters sırada (R8 üstte) çiziliyordu.

### Kütüphane araması

- Türkçe harf ve büyük/küçük harf ayrımı yoktur: “direnc”, “kondansator”, “role”, “isik”,
  “DIRENC” aranan parçaları bulur.
- Sonuçlar ilgiye göre sıralanır: “direnç” → eksenel direnç, “led” → 5 mm LED, “555” → NE555,
  “pil” → piller, “arduino” → Arduino Uno, “transistör” → 2N3904 / 2N3906. Önceden “555” 2N5551’i,
  “pil” pil koruma entegrelerini öne getiriyordu.
- Satırlarda uzun adlar iki satıra sarar; kılıf etiketi yıldız ve artı düğmelerinin üstüne taşmaz.
  Şematikteki “Bileşen Ekle” listesi de aynı sıralamayı kullanır.
- Ayrıntı kartı, sembolü ya da ayak izi parçanın kendisine ait olmayan parçalarda farkı sözle
  yazar (çekirdek kütüphanede 22, genişleme paketinde 134 parça).

### Simülasyon tezgâhı

![Simülasyon tezgâhı: önce ve sonra](docs/screenshots/tarama-once-sonra-simulasyon.png)

- Sığmayan sekmeler kesilmez: sekme şeridinin iki yanındaki oklar (ve fare tekerleği) şeridi
  kaydırır, seçilen sekme görünür kalır.
- 3D görünüm ile tezgâh arasındaki çizgi **sürüklenen bir ayırıcıdır** (çift tıklama varsayılana
  döndürür).
- Sonuç tabloları dar tezgâhta alt alta dizilir, uzun adlar kısalır, durum sütunu sarar; yatay
  kaydırma çubuğu çıkmaz. Kenar çubuğunda etiket üstte, seçim kutusu tam genişliktedir.
- Başarısız bir çalışmanın nedeni tezgâhın içinde kırmızı şeritte yazar (“AC taraması için giriş
  kaynağı yok…”); iletiler “Simülasyon başarısız oldu: …”, “durduruldu”, “tamamlandı” der.

### 3D tezgâh ve kabuk

- **Boş tezgâh nereden başlanacağını söyler** (üç adım ve fare hareketleri); ilk parçayla kaybolur.
- **Düzenle menüsü:** Çoğalt (Ctrl+D), Saat Yönünde / Tersine Döndür (R / Shift+R), Tümünü Seç
  (Ctrl+A). Breadboard’a takılı bir parçanın kopyası aynı kartın sıradaki boş deliklerine oturur.
- **Klavye Kısayolları** penceresi Genel / 3D tezgâh / Şematik / PCB olarak gruplandı ve fare
  hareketlerini de gösterir.
- Görünüm elle çevrildiğinde “İzometrik / Üst / Ön / Sağ” düğmesinin vurgusu kalkar. Özellikler
  panelindeki uzun etiketler iki satıra sarar. Sürükleme sırasındaki konum etiketi ve PCB’deki
  ölçüler ondalık virgülle yazılır (“1,6 mm”, “0,254 mm”).

### Denenen

- **Altı devre boş projeden kurulup yalnızca otomatik adımlarla üretim dosyalarına götürüldü**
  (`tests/integration/pcb-auto-flow.test.ts`): transistörlü LED anahtarı, NE555 kararsız
  osilatör, iki transistörlü flaşör, sekiz LED, eviren yükselteç ve Arduino Uno trafik ışığı. Altısında
  da bütün bağlantılar yönlendirildi, kural denetimi tek bir bulgu vermedi, dosyalar bağımsız
  ayrıştırıcılardan geçti. Beşinin raporu “İncelenmedi”dir (engel yok); trafik ışığınınki
  “Engellendi”dir, çünkü 12 mm buzzer deseni doğrulanmamıştır.
- **Aynı akış çalışan uygulamada, fareyle** (`tests/e2e/product/16-scratch-to-board.test.mjs`):
  kütüphaneden altı parça ve breadboard, atlama kabloları, kendiliğinden çizilen şema, üç tıkla
  kart, tam yönlendirme, bulgusuz kural denetimi, engelsiz üretim dosyaları, kapat–aç.
- Simülasyon tezgâhının yerleşimi ve tezgâh ekleri de uçtan uca sınanır (`17-workbench-layout`,
  `18-bench-extras`). 11 örnek kartın tamamı otomatik yerleşimden sonra tam yönlenir.

### Sınırlar

- **Çekirdek kütüphanenin 27 parçasının kendi ayak izi yoktur** (potansiyometre, trimpot, röle,
  döner kodlayıcı, köprü doğrultucu, bobinler, yedi geliştirme kartı…). Bunlar karta bir bağlantı
  elemanıyla aktarılır; bu, parçanın kendi kılıfı değildir.
- **Beş yerleşik ayak izi doğrulanmamıştır** (`bluepill_socket`, `buzzer_12mm_p7.6`, `led_0805`,
  `radial_p5.08`, `soic16`); birini kullanan kartın raporu “Engellendi” der, dosyalar yine yazılır.
- **Otomatik Yerleştir ve otomatik şema çizimi sezgiseldir.** Yoğun devrelerde hatlar kesişebilir,
  parçaları elle düzeltmek gerekebilir. Arduino Uno kalkanında parçalar kalkanın yanına konur,
  bu yüzden kart Uno’dan büyük olur.
- Parçaya sağ tıkla açılan bağlam menüsü yoktur; işlemler Düzenle menüsünde ve kısayollardadır.
- Ayrıntılar: `KNOWN_LIMITATIONS.md` §4–§6.

## Jumper kabloları: araya giren parçalar (5 Aralık 2026, 0.10.0 yerel düzeltmesi)

Bir jumper artık yalnızca uçlarındaki parçaları değil, araya giren multimetre, motor ve diğer
bileşen gövdelerini de hesaba katar. Kablo kalınlığıyla birlikte açık bir yol seçer; bir parça
kablonun önüne getirildiğinde, döndürüldüğünde veya kaldırıldığında görünüm güncellenir. Faredeki
önizleme, yerleştirilmiş kablo ve yeniden açılan proje aynı hesabı kullanır. Elektrik pinleri,
ağlar, kaydedilmiş rota noktaları ve şematik değişmez; projeleri yeniden kablolamak gerekmez.

Gerçek 17HS19-2004S1 motor, DT830B multimetre ve breadboard ile aynı sahnenin iki çizimi:

![Jumper kablosu: önce ve sonra](docs/screenshots/jumper-multimetre-once-sonra.png)

Düzeltmeden önce örneklenen merkez çizgisi DT830B gövdesini kesiyordu. Düzeltilmiş sahnede kablo
yalıtımı ile ölçü aletinin sınır kutusu arasında **en az 1,116 mm** ölçüldü (merkez çizgisi en çok
0,15 mm adımlarla ölçüldü, yarıçap çıkarıldı); çizilen **264 üçgenden hiçbiri** kutuyu kesmedi.
Bu bir ekran geometrisi kontrolüdür, elektriksel güvenlik açıklığı veya üretim doğrulaması değildir.
Sabit bir uç başka bir parçanın içine hapsedilmişse pin taşınmaz; açık yol bulunamayan jumper turuncu
çizilir. Seç aracında kabloya işaret edildiğinde açıklama gösterilir.

## 3D görünüm: kablolar ve bileşenlerin görünüşü (5 Aralık 2026)

3D laboratuvarın çizimi yenilendi. Sürüm numarası (0.10.0), proje biçimi ve elektriksel
davranış aynıdır; değişen yalnızca çizimdir. Kaydedilmiş projeler olduğu gibi açılır ve yeni
görünümle çizilir.

- **Kablo, bağlı olduğu parçanın içinden geçmez.** Bir pile, güç kaynağına ya da bir pede
  bağlanan kablo artık gövdenin dışına açılan yönden çıkar (önceden bacağın tersine giderdi; 9 V
  pilde kablo pilin içinden geçip yan yüzünden çıkıyordu). Kablonun yolu yine de gövdeyi
  kesecekse kablo gövdenin kenarından dolaştırılır. Gevşek kablo tezgâhın içine batmaz, üstünde durur.
- **9 V pil başlığı.** 9 V pilin kutbuna kablo bağlandığında pilin üstüne çıtçıt başlığı çizilir:
  iki kapak, aralarında şerit; kablolar başlığın kablonun gittiği yöne bakan ucundan (ya da
  yanından) çıkar. Başlık yalnızca çizimdir; bağlantı yine pilin kutbunadır.
- **Banana fiş.** Laboratuvar güç kaynağının klemenslerine ve ölçü aletlerinin 4 mm yuvalarına
  bağlanan kablonun ucunda, kablonun renginde bir banana fiş durur.
- **Bileşenlerin görünüşü.** 1.790 modelin tamamı aynı dosyalardır; çizilişleri değişti. Siyah
  plastik artık kapkara bir siluet değildir, gövdenin kenarları ve yüzleri seçilir. Bacaklar,
  pinler ve metal kutular çevrelerini yansıtır; altın pinler altın görünür. LED mercekleri, cam
  gövdeler, ekranlar ve kart lakı parlaktır; cam sigortaların ve şeffaf klemenslerin içi görünür.
  Işıklandırma küçük bir fotoğraf stüdyosu gibi kuruldu (üç ışık kutusu, koyu duvarlar); gölgeler
  daha yumuşak ve nettir. Kütüphanedeki 3D önizleme de aynı ışık ve malzemelerle çizilir.
- **Yuvarlak yüzeylerdeki dikiş izleri.** 54 modelde ışığın kırıldığı çizgiler giderildi:
  LED’ler, fotodiyotlar ve kızılötesi alıcı (kubbenin silindire oturduğu çizgi, düz yüzlerden
  oluşan yaka), toroid bobinler (iki yarının birleştiği çizgi), köşeleri yuvarlak ölçü aletleri,
  kartlar ve bobinler (basamak basamak çizilen köşeler), eksenel direnç ve diyotların bantları.
  Model yüklenirken yalnızca yüzey normalleri birleştirilir; hiçbir nokta yerinden oynamaz, model
  dosyaları aynıdır. Parçaya ait kenarlar korunur: kalıplanmış entegre gövdelerinin ayırma çizgisi
  ve hareket sensörünün yüzeyli merceği olduğu gibi kalır.
- **Denenen:** 1.790 bileşenin her biri uygulamanın içinde tek tek çizdirildi: eski görünümle ve
  yeni görünümle (son derlemeyle). Yeni resimler birbirine benzeyenler gruplanarak (462 farklı
  biçim) gözden geçirildi; dikişleri giderilen modellerin değişen 47 resmi önceki hâliyle yan yana
  incelendi; eski görünümle karşılaştırma seçilmiş örneklerle yapıldı (aşağıdaki resimler aynı
  modellerin, aynı bakıştan önceki ve sonraki çizimleridir). Kablo yolu gerçek kütüphane
  modelleriyle sınanır: 9 V pil kartın çevresinde altı
  farklı yerde ve yönde, kabloların hiçbir noktası pilin gövdesinin içinde değildir
  (`tests/integration/wire-terminals.test.ts`). Dikiş izlerinin
  giderilmesi 1.790 modelin tamamında sınanır: hiçbir nokta yer değiştirmez, 1.094 entegre ve güç
  kılıfının hiçbirine dokunulmaz (`tests/integration/shading-seams.test.ts`).
- **İlk çizim sürümünün sınırı:** o sürüm yalnızca bağlı olduğu iki parçadan kaçınıyordu. Yukarıdaki
  jumper düzeltmesi bu sınırı kaldırır. Gövdenin dışına açılan
  yüzü olmayan bir kontakta (dik duran bir pilin alt kutbu gibi) kablo gövdenin içinden çıkar.
  3D PCB görünümü kendi ışıklandırmasını kullanır ve değişmedi.

![Önce ve sonra: kablolar ve 9 V pil başlığı](docs/screenshots/gorunum-once-sonra-kablo.png)

![Önce ve sonra: bileşenlerin görünüşü](docs/screenshots/gorunum-once-sonra-bilesenler.png)

![Önce ve sonra: yuvarlak yüzeylerdeki dikiş izleri](docs/screenshots/gorunum-once-sonra-dikisler.png)

## Ad değişikliği: NOTREDA Labs → Arc Labs (4 Aralık 2026)

Uygulamanın adı **Arc Labs** oldu. Sürüm numarası (0.10.0) ve işlevler aynıdır; aşağıdaki eski
sürüm notlarında ürün yeni adıyla anılır.

- **Değişen:** pencere başlığı, karşılama ekranı, menüler ve Hakkında penceresi, logo ve simge
  (devre yolundan çizilmiş “A”), kurulum programı ve kısayol adı, `Arc Labs.exe`, dağıtım dosyalarının
  adları (`Arc-Labs-Setup-…`), proje dosyalarına ve dışa aktarılan Gerber / Excellon / SPICE / rapor
  dosyalarına yazılan üretici adı, belgeler.
- **Proje dosyası uzantısı:** yeni projeler `.arclabs` uzantısıyla kaydedilir. Önceki sürümlerin
  `.notreda` dosyaları olduğu gibi açılır ve kendi adlarıyla kaydedilmeye devam eder (biçim aynıdır;
  dosyanın uzantısını elle `.arclabs` yapmak da yeterlidir). Kurulum programı iki uzantıyı da
  uygulamayla ilişkilendirir.
- **Klasör adları:** çalışma klasörü `ARC_LABS_FINAL`, kaynak modül kopyaları `ARC_LABS_PC01` … `ARC_LABS_PC05` oldu (içerikleri değişmedi).
- **Aynı kalan:** paket adları
  (`@notreda/…`), `notreda://` iç protokolü, uygulama kimliği
  (`com.notredalabs.desktop`; kimlik aynı kaldığı için yeni kurulumun eskisinin yerine geçmesi
  beklenir, ancak kurulum programı çalıştırılarak denenmedi), bileşen kütüphanesinin ve
  “NOTREDA Component” genişleme paketinin kendi dosyaları, paylaşılan sözleşmenin şema başlıkları.
- **Ayarlar taşınır:** kurulu uygulama ilk açılışta eski `NOTREDA Labs` kullanıcı klasöründeki
  ayarları, son projeler listesini ve kurtarma kopyalarını yeni `Arc Labs` klasörüne kopyalar; eski
  klasöre dokunmaz.

## Arc Labs 0.10.0 — genişleme kütüphanesi (ön sürüm)

Bileşen kütüphanesi 100 bileşenden **1.790** bileşene çıktı: “NOTREDA Component 0.1.0” paketinin
1.690 bileşeni, çekirdek kütüphaneye dokunmadan bir **genişleme paketi** olarak eklendi. Çekirdek
kütüphanenin 100 bileşeni, simülasyon modelleri ve 0.9.0’ın bütün işlevleri aynen durur.

### Bu sürümde

- **1.690 yeni bileşen, üç çalışma alanında:**
  - **3D:** 1.690 bileşenin tamamı kendi GLB modeliyle tezgâha yerleştirilir (hepsi 3D motorun
    varlık denetiminden uyarısız geçer). Breadboard’a uygun 767 parçanın tamamı deliklere oturur.
  - **Şematik:** 1.678 parça çizilir — 536’sı düzenleyicinin çizilmiş sembolüyle (direnç, diyot,
    transistör, bağlantı elemanı…), 1.142’si pin listesinden üretilen blok sembolle. Pin
    numaraları parçanın kendi numaralarıdır.
  - **PCB:** 1.678 parça karta aktarılır — 909’u yerleşik ayak izleriyle, 769’u modelin
    geometrisinden üretilen 389 lehim deseniyle. Karta lehimlenen 1.555 parçanın modeli 3D PCB
    görünümünde pedlerinin üzerinde durur.
  - 12 yardımcı parça (soğutucular, delikli plaketler, kısa devre köprüsü, kollu klemensler,
    lehim istasyonu) yalnızca 3D’dedir: sembolü ve ayak izi olmaz.
- **Kütüphane paneli binlerce bileşen için yenilendi:** kategorilerin içinde 184 alt grup, uzun
  listelerde sayfalama (“Daha fazla göster”), grup adında ve parça numarasında arama, aynı parçanın
  farklı kılıflarını ayırt eden kılıf etiketi, ayrıntı kartında “Teknik değerler” ve verisi
  doğrulanmamış parçalar için açık bir bildirim.
- **Kendiliğinden çeyrek tur:** breadboard’a bırakılan bir parça, bırakıldığı yönde deliklere
  oturmuyorsa ya da bacakları aynı şeride düşüyorsa kendiliğinden çeyrek tur döner (bir entegre
  orta oluğun iki yanına oturur). R tuşuna basıldığında yön kullanıcınındır. Dört bacaklı buton
  için artık R gerekmez.
- **Şematik ve PCB düzenleyicileri büyük katalogla çalışır:** bileşen listesi bir kerede 200 satır
  gösterir ve kalanını sayar; kural denetimi ve yönlendirme iş parçacığına yalnızca projenin
  kullandığı tanımlar gönderilir; çok sayıda parçanın karta aktarımı satır satır yerleştirilir.
- **Yardım:** “Bileşen kütüphanesi” başlığı eklendi.
- **Örnek projeler** bu sürümle yeniden oluşturuldu (devreler aynıdır).

### Bilinmesi gerekenler

- **Yeni bileşenlerin simülasyon modeli yoktur.** Devrede hesaba katılmazlar ve tanılama bunu
  adlarıyla bildirir. Simülasyon 0.9.0’daki 58 bileşenle sınırlıdır.
- **Yeni bileşenlerin bacak işlevleri ve teknik değerleri doğrulanmamıştır.** Kaynak paket 1.690
  bileşenin tamamını “inceleme bekliyor” olarak işaretler; uygulama bunu ayrıntı kartında, ŞEMA ve
  PCB göstergelerinde söyler. Gerçek bir devrede kullanmadan önce veri sayfasıyla karşılaştırın.
- **Üretilmiş lehim desenleri doğrulanmamıştır** (769 parça): böyle bir parça içeren kartın üretim
  raporu “Engellendi” durumundadır. İki desen (4 bacaklı RGB LED, 2×6 mm kristal) varsayılan
  tasarım kurallarıyla kendi pedlerinde ihlal verir (bacaklar kuralların izin verdiğinden yakındır).
- Karta lehimlenmeyen 123 parça (motor, panel ölçü aleti, kablolu modül…) kartta yalnızca kablo
  pedleri olarak yer alır.

Tam liste: `KNOWN_LIMITATIONS.md` §2.

### Modül sürümleri

| Paket | 0.9.0 | 0.10.0 | Değişiklik |
| --- | --- | --- | --- |
| `@notreda/shared` | 1.0.0 | 1.0.0 | — (sözleşme değişmedi) |
| `@notreda/core` | 0.2.0 | 0.2.1 | Kütüphane ve yardım metinleri |
| `@notreda/engine3d` | 0.3.0 | 0.4.0 | Genişleme modellerinin üst verisi; kendiliğinden çeyrek tur |
| `@notreda/components` | 1.1.0 | 1.2.0 | Genişleme paketleri, içe aktarma betiği |
| `@notreda/simulation` | 0.1.1 | 0.1.1 | — |
| `@notreda/pcb-schematic` | 0.2.0 | 0.3.0 | Büyük katalog: iş parçacığı yükü, bileşen listesi, park satırları |

### Dağıtım dosyaları

| Dosya | Boyut | Açıklama |
| --- | ---: | --- |
| `release/Arc-Labs-Setup-0.10.0-x64.exe` | 137,4 MB | Kurulum programı (kullanıcıya özel, kurulum klasörü seçilebilir, Türkçe/İngilizce) |
| `release/Arc-Labs-0.10.0-x64-portable.zip` | 168,7 MB | Taşınabilir arşiv |
| `release/SHA256SUMS.txt` | | Özetler |

Dosyalar **imzasızdır**; Windows SmartScreen uyarı gösterebilir. Paketlenmiş uygulama ve açılmış
taşınabilir arşiv çalıştırılarak doğrulandı (1.790 tanım, uyarısız); kurulum programı çalıştırılmadı.

### Yükseltme

Proje biçimi değişmedi (sözleşme 1.0.0): 0.9.0 ile kaydedilen `.notreda` dosyaları olduğu gibi
açılır (0.9.0 ile oluşturulmuş dört örnek proje bu sürümün uçtan uca testlerinde açılıp
çalıştırıldı). Genişleme paketinden parça içeren bir projenin 0.9.0’da açılması **denenmedi**;
o sürümde bu parçaların modelleri ve lehim desenleri yoktur.

## Arc Labs 0.9.0 — ilk bütünleşik sürüm (ön sürüm)

Beş bağımsız modülün tek uygulamada birleştirildiği ilk sürüm. Windows 10/11, x64.

### Bu sürümde

- **Tek uygulama, beş çalışma alanı:** 3D Tasarım, Şematik, Simülasyon, PCB Tasarımı, 3D PCB.
  Hepsi aynı projeyi, aynı bileşen ve ağ kimliklerini ve tek bir geri al/yinele geçmişini kullanır.
- **Bileşen kütüphanesi:** 100 bileşen, 100 doğrulanmış 3D model; Türkçe arama, kategoriler,
  favoriler, yetenek göstergeleri (3D / SİM / ŞEMA / PCB) ve yeteneğe göre süzme; ayrıntı
  kartında fareyle döndürülen 3D önizleme.
- **3D tezgâh:** kütüphaneden sürükle-bırak ya da tıklayarak yerleştirme, breadboard’a oturtma,
  pin yakalama, 3D kablolar, taşıma, döndürme, sökme; grafik kalitesi Düşük / Orta / Yüksek.
- **Simülasyon:** DC çalışma noktası, geçici durum, AC taraması, DC taraması, canlı simülasyon
  (çalışırken butona basma, duraklatma); 58 bileşen için model; Arduino Uno R3 ve Nano
  emülasyonu (ATmega328P), beş örnek program ve HEX dosyasından yükleme; hesaplanan gerilim ve
  akımların 3D görünümde etiket olarak gösterimi.
- **Ölçü aletleri:** multimetre, 4 kanallı osiloskop, fonksiyon üreteci, ayarlı DC güç kaynağı,
  lojik analizör. Bütün okumalar simüle edilen devreden hesaplanır.
- **SPICE:** devrenin SPICE3 netlist olarak dışa aktarımı (Dosya › Dışa Aktar).
- **Şematik:** 3D’de kurulan devrenin şeması otomatik; şemadan bileşen ve bağlantı ekleme;
  tezgâhta eksik kalanın açıkça listelenmesi.
- **PCB:** devrenin karta aktarımı (breadboard ve kablolar hariç), ayak izi atama, otomatik ve elle
  yönlendirme, bakır alanlar, ERC/DRC, 3D kart görünümü.
- **Üretim:** Gerber X2, Excellon, BOM, yerleştirme dosyası, ZIP paketi ve durum raporu.
- **Proje yönetimi:** atomik kaydetme, yedek, son projeler, otomatik kaydetme ve kurtarma,
  doğrulama, taşınabilir proje dosyası.
- **Dört örnek proje:** Buton ile LED · Gerilim Bölücü · RC Şarj Devresi · Arduino ile Yanıp Sönen LED.
- **Güvenlik:** korumalı alan, bağlam yalıtımı, katı içerik güvenliği politikası, ağ erişimi yok,
  telemetri yok.

### Modül sürümleri

| Paket | Sürüm | Özgün teslim |
| --- | --- | --- |
| `@notreda/shared` | 1.0.0 | PC 1’in sözleşmesi, ayrı paket olarak |
| `@notreda/core` | 0.2.0 | PC 1: 0.1.0 |
| `@notreda/engine3d` | 0.3.0 | PC 2: 0.2.0 |
| `@notreda/components` | 1.1.0 | PC 3: 1.0.0 |
| `@notreda/simulation` | 0.1.1 | PC 4: 0.1.0 |
| `@notreda/pcb-schematic` | 0.2.0 | PC 5: 0.1.0 |
| Paylaşılan sözleşme | 1.0.0 | değişmedi |

Çalışma zamanı: Electron 45.6.0 (Chromium 156, Node.js 24), React 19.3.1, three.js 0.187.0.

### Dağıtım dosyaları

| Dosya | Açıklama |
| --- | --- |
| `release/NOTREDA-Labs-Setup-0.9.0-x64.exe` | Kurulum programı (kullanıcıya özel, kurulum klasörü seçilebilir, Türkçe/İngilizce) |
| `release/NOTREDA-Labs-0.9.0-x64-portable.zip` | Taşınabilir arşiv |
| `release/SHA256SUMS.txt` | Özetler |

Dosyalar **imzasızdır**; Windows SmartScreen uyarı gösterebilir.

### Bilinen sınırlamalar (özet)

- Doğrulanmış LED ayak izi yok: LED içeren kartların üretim raporu “blocked” durumundadır.
- 34 bileşenin simülasyon modeli yok; mikrodenetleyici emülasyonu yalnızca Arduino Uno / Nano.
- Şematikte yapılan bağlantı için tezgâhta kablo otomatik çizilmez; “çözülmemiş” olarak listelenir.
- Arduino Uno’nun 3D modeli 3D PCB görünümünde sade gövdeyle gösterilir.
- Canlı simülasyonda mikrodenetleyicili devrelerin hızı bilgisayara bağlıdır.
- SPICE dosyası içe aktarılamaz; AC taramasında bileşen akımları kaydedilmez.
- Kurulum programı çalıştırılarak denenmedi; Windows 10 üzerinde deneme yapılmadı.

Tam liste: `KNOWN_LIMITATIONS.md`.

### Yükseltme

İlk sürümdür; önceki bir proje biçiminden geçiş gerekmez. `.notreda` dosyaları (bugünkü uzantı: `.arclabs`) sözleşme
sürümü 1.0.0 ile yazılır.
