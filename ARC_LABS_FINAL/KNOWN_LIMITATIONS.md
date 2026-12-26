# KNOWN_LIMITATIONS — Bilinen Sınırlamalar

Bütünleşik ürünün (Arc Labs 0.15.0) bilinen eksikleri ve sınırları. Buradaki her madde
bilinçli olarak belgelenmiştir; hiçbiri gizlenmemiş ya da sahte bir işlevle örtülmemiştir.
Özelliklerin doğrulama durumu: `FEATURE_SUPPORT_MATRIX.md`.

## 1. Sürüm ve dağıtım

- **Sürüm 0.15.0 bir ön sürümdür.** Temel iş akışı uçtan uca doğrulanmıştır; aşağıdaki sınırlar
  nedeniyle ürün “1.0” olarak adlandırılmamıştır.
- **Kurulum dosyası imzasızdır.** Kod imzalama sertifikası yoktur; Windows SmartScreen uyarı gösterir. İmza
  zinciri geçici bir deneme sertifikasıyla çalıştırılmıştır; seçenekler ve adımlar: `docs/IMZALAMA.md`.
- **Kurulum programı temiz sunucu Windows’larında denendi** (Windows Server 2025 ve 2022, GitHub Actions,
  `scripts/verify-installer.mjs`): sorusuz kurulum, kısayol, `.arclabs` ilişkilendirmesi, eski sürümün üzerine
  güncelleme ve kaldırma. Windows 10 ve 11’in masaüstü sürümlerinde ve kurulum sihirbazının sayfalarıyla denenmedi.
- **Ürün lisansı seçilmemiştir** (`UNLICENSED`); karar proje sahibinindir.
- **Modül paketlerinin sürüm numaraları 0.11.0’dan beri yükseltilmedi.** Uygulama 0.15.0’dır; Modül
  Yöneticisi’nde görünen modül numaraları (`@notreda/core` 0.2.1, `engine3d` 0.4.0, `components`
  1.2.0, `simulation` 0.1.1, `pcb-schematic` 0.3.0) 0.10.0 ile aynıdır, oysa beşi de değişmiştir.
  Numara, şematik/PCB modülünün yüzden fazla kayıtlı örnek çıktısına ve üretim dosyalarının
  başlığına yazılır; hepsinin yeniden üretilmesi gerektiği için dokunulmadı. Bir
  derlemeyi uygulama sürümü ve `release/SHA256SUMS.txt` tanımlar.
- Yalnızca Windows x64 için paketlenmiştir. 0.15.0’ın bütün testleri (birim, entegrasyon, uçtan uca)
  **Windows 11 Pro** üzerinde çalıştırılmıştır; 0.15.0 Windows 10 üzerinde **denenmemiştir**
  (0.11.x Windows 10 Pro 22H2’de denenmişti).
- **Sade görünüm** için gerçek kullanıcılarla bir kullanılabilirlik denemesi yapılmadı; seçimler ekran incelemesine ve testlere
  dayanır. Şematik’in sade görünümü Proteus’un düzeninden esinlenir; Proteus dosyaları açılmaz.
- **Önceki sürümle kaydedilmiş projeler.** Proje dosyası, kullandığı her bileşenin tanımının bir
  kopyasını taşır ve uygulama bu kopyayı kütüphaneye tercih eder. 0.11.0 bir projeyi açarken kopyayı
  kütüphanedeki güncel tanımla yeniler — yalnızca devreyi değiştiremeyeceği durumda: bacaklar ve iç
  bağlantılar aynıysa, kopyadaki her parametre hâlâ varsa, şematik simgesi ve ayak izi aynıysa
  (`tests/integration/old-projects.test.ts`, e2e/20). Yenilenen bileşenler Mesajlar panelinde
  söylenir; dosya, proje kaydedilene kadar değişmez. **Simgesi 0.11.0’da değişen yedi parça**
  (JFET, tristör, triyak, PTC termistör, adım motoru, DIP anahtar, döner kodlayıcı) eski projelerde
  eski tanımıyla kalır: yeni simülasyon modelini ve 3D kontrolünü kullanmak için parça silinip
  kütüphaneden yeniden eklenmelidir (uygulama bunu da söyler). Proje açıldıktan sonra düzenleme
  yapılmışsa ve kütüphane o sırada hâlâ yükleniyorsa yenileme bir sonraki açılışa kalır.
  **0.12.0’da simülasyon modeli kazanan genişleme parçaları** aynı kuralla yenilenir: 0.11.1’in
  tanımlarıyla kaydedilmiş 1.088 parçanın 1.085’i açılışta güncel tanımını alır ve simüle edilir.
  İç bağlantıları bu sürümde düzeltilen dört parça (üç yalıtılmış direnç dizisi ve ortak mod bobini,
  §2) eski tanımıyla kalır; silinip yeniden eklenmeleri gerekir.

## 2. Bileşen kütüphanesi

Kütüphane 1.793 bileşendir: çekirdek kütüphanenin 103 bileşeni ve “NOTREDA Component 0.1.0”
genişleme paketinin 1.690 bileşeni (`packages/components/EXPANSION_PACKAGES.md`). Çekirdek
kütüphaneye 0.11.0’da üç tezgâh ölçü aleti eklendi (multimetre, osiloskop, fonksiyon üreteci); aşağıdaki
maddelerin çoğu **genişleme paketinin bileşenleri** içindir. Sayıların kaynağı: `COMPONENT_SUPPORT_MATRIX.json`,
`packages/components/expansions/notreda-component-0.1.0/PACKAGE.json` ve `tests/integration/expansion-*.test.ts`.

- **En çok kullanılan parçaların değerleri veri sayfasıyla karşılaştırıldı** (0.15.0): karşılaştırılan değerler, düzeltilenler ve
  belgede bulunamayanlar `docs/PARCA_DOGRULAMA.md` tablosundadır ve `tests/accuracy/datasheet.test.ts` ile ölçülür. Aşağıdaki
  madde bunların dışındaki parçalar içindir.
- **Genişleme paketinin geri kalanında teknik veriler doğrulanmamıştır.** Kaynak paket 1.690 bileşenin tamamının bacak adlarını,
  anma değerlerini ve ölçülerini “inceleme bekliyor” (`pending_review`) olarak işaretler; veriler
  yapay zekâ desteğiyle derlenmiş, üretici belgeleriyle tek tek karşılaştırılmamıştır. İçe aktarma
  bu işareti kaldırmaz: uygulama her parçanın ayrıntı kartında bir bildirim gösterir, ŞEMA ve PCB
  göstergeleri turuncudur (“var ama doğrulanmamış”), 3D göstergesinin açıklaması ölçülerin üretici
  belgesiyle doğrulanmadığını söyler. **Bu parçalar gerçek bir devrede ya da kart siparişinde
  kullanılmadan önce veri sayfasıyla karşılaştırılmalıdır.** Denetlenen yalnızca geometridir:
  1.690 modelin pin çapaları üst verideki konumlarla 0,02 mm içinde aynıdır.
- **Simülasyon aile modelleriyle yapılır; parça değerleri doğrulanmamıştır.** Paket simülasyon
  modeli getirmez. Paketin 1.577 parçası, türüne göre motorun modellerinden birine bağlıdır (433 farklı
  model; 0.12.0’da 1.088 parça ve 58 aileydi: direnç, kondansatör, bobin, diyot türleri, LED, BJT, MOSFET, JFET, IGBT, tristör, triyak,
  optokuplör, işlemsel yükselteç, karşılaştırıcı, 555, doğrusal regülatör, gerilim referansı, analog
  anahtar, pil, DC motor, servo, anahtar, buton, 264 lojik entegre …). Bunun anlamı ve sınırı:
  - Model **ailenin** modelidir, parçanın değil: bir işlemsel yükselteç, kazanç-bant genişliği,
    dönüş hızı ve çıkış salınımıyla tanımlanan genel makro modelle; bir MOSFET eşik gerilimi ve
    iletim direnciyle; bir lojik entegre işlev tablosu, ailesinin (HC, HCT, LS, CD4000) eşikleri,
    tek bir yayılma gecikmesi ve çıkış direnciyle benzetilir. Parçaya özgü ikinci derece etkiler
    (gürültü, sıcaklık kayması, giriş kutuplama akımı ayrıntıları, gecikmenin yüke bağlılığı,
    kurulum / tutma süreleri, yarı kararlılık …) yoktur.
  - Modele verilen **değerler paketin doğrulanmamış verisidir** (çoğu “tipik” değer; BJT’de paketin
    verdiği en küçük hFE). Üretici belgeleriyle tek tek karşılaştırılmamıştır; ayrıntı kartı ve destek
    matrisi (`partData: unverified`) bunu söyler. Doğrulanan, modelin ve bağlamanın (bacak eşlemesi,
    parametreler) tutarlılığıdır: 0.12.0’daki 1.088 parçanın her biri ailesinin referans devresinde çözülür
    (2.122 ölçüm, `ACCURACY_REPORT.md`); 0.13.0’da eklenen 489 parçanın modelleri kendi model testleriyle,
    bağlamaları `packages/components/tests/devices.test.ts` ve `tests/integration` altındaki testlerle denetlenir.
  - **Beş parça veri sayfasına dayalı, parçaya özgü modelle simüle edilir** (`DEVELOPMENT_CHANGELOG.md`): L293D (TI SLRS008D), L298N (ST DS0218),
    L79xx (ST DS0428), L79Lxx (ST DocID2511) ve LM337 (TI SLVS047L). Modelin değerleri bu belgelerden
    alınmıştır (paketin verisinden değil); L293D, L298N ve LM337’nin bacak işlevleri belgenin bacak
    tablosuyla karşılaştırılmıştır, L79xx / L79Lxx’in bacak numaraları karşılaştırılamamıştır (belgedeki
    bacak çizimi resimdir; model bacakları işlev adlarıyla eşlenir). Ölçüleri ve sembolleri doğrulanmamıştır.
    Sınırları modellerin `limitations` alanındadır (`packages/simulation/SIMULATION_MODEL_CATALOG.json`):
    ör. L293D’nin doyma gerilimi veri sayfasının tek test noktasından (0,6 A) türetilir, yayılım gecikmeleri
    ve ısıl koruma modellenmez; L298’de kenetleme diyodu yoktur (dış diyot gerekir).
  - **Modeli olmayan parça kalmadı, ama modellerin derinliği aynı değildir.** 0.12.0’da simüle edilmeyen
    505 parça (mikrodenetleyici kartları, sensör modülleri, bellekler, veri dönüştürücüler, sürücüler,
    anahtarlamalı regülatörler, ekranlar, adreslenebilir LED’ler …) 0.13.0’da bir modele bağlandı. Bunlar
    **işlevsel modellerdir**: besleme, bacak düzeyleri, veri yolu protokolü (I²C, SPI, tek hat, paralel) ve
    ölçülen büyüklük çalışır; yonganın iç yazılımı, analog ön ucunun ayrıntıları, gürültüsü, ısınma süresi
    ve zamanlama toleransları modellenmez. Anahtarlamalı regülatörler ortalama değer modelidir (anahtarlama
    dalgalılığı görünmez). Her modelin sınırı `packages/simulation/SIMULATION_MODEL_CATALOG.json` içindeki
    `limitations` alanında ve parçanın ayrıntı kartında yazar.
  - 113 parça yalnızca iletkendir (bağlantı elemanları, delikli plaketler, kısa devre köprüsü, kollu
    klemensler, lehim istasyonu).
  - Paketteki laboratuvar aletleri (el multimetreleri, dört kanallı osiloskoplar, iki kanallı sinyal
    üreteçleri, panel ölçü aletleri, lojik analizör) devrede ölçer ve üretir; ölçtükleri değerler **Sonuçlar**
    sekmesinde görünür. Modellerinin **ekranındaki yazı modelin parçasıdır ve değişmez**; değeri kendi
    ekranında gösteren aletler çekirdek kütüphanenin “Ölçüm Cihazları” kategorisindeki dört alettir (§3a).
- **Paketin dört tanımı okunurken düzeltilir** (`packages/components/src/expansions/corrections.ts`):
  üç yalıtılmış direnç dizisi (4×0402, 4×0603, DIP-16) ve ortak mod bobini, elemanlarının iki ucunu
  “gövde içinde bağlı” diye bildirir; olduğu gibi alınsa her direnç kısa devre sayılırdı. Bu
  bağlantılar tanımdan çıkarılır ve derleme çıktısında listelenir; paketin dosyaları değiştirilmez.
  Başka parçalarda benzer bir veri hatası olup olmadığı **tek tek denetlenmemiştir**.
- **Şematik sembolleri geneldir.** 1.678 parçanın 536’sı düzenleyicinin 29 genel sembolünden
  biriyle (direnç, diyot, BJT, MOSFET, tek sıra bağlantı elemanı…), 1.142’si pin listesinden
  üretilen dikdörtgen blok sembolle çizilir; parçaya özel çizilmiş sembol yoktur (işlemsel
  yükselteç üçgeni, lojik kapı biçimi gibi). Pin numaraları parçanın kendi numaralarıdır.
- **Lehim desenlerinin çoğu doğrulanmamıştır.** 1.678 parçanın 739’u doğrulanmış yerleşik ayak
  izine, 64’ü doğrulanmamış yerleşik ayak izine oturur (modelin pedleri ayak izinin pedleriyle
  0,13 mm içinde çakışır). 769 parça, modelin pin konumlarından ve bacak kesitlerinden **üretilen**
  389 lehim desenini kullanır; bunların hiçbiri bir üretici çizimiyle karşılaştırılmamıştır ve
  böyle bir parça içeren kartın üretim raporu “Engellendi” durumundadır (dosyalar yine de yazılır).
  - İki üretilmiş desen varsayılan tasarım kurallarıyla kendi pedlerinde ihlal verir, çünkü
    parçanın bacakları kuralların izin verdiğinden yakındır: 4 bacaklı 5 mm RGB LED (bacak aralığı
    1,27 mm; delikler arası uzaklık ve halka genişliği) ve 2×6 mm silindirik kristal (bacak aralığı
    0,7 mm; ayrıca açıklık). Bu parçalar kullanılırken kartın kural değerleri gevşetilmeli ya da
    bacaklar açılarak başka bir desen kullanılmalıdır.
  - Beş desende içe aktarma uyarısı vardır (USB-C yuvası, SOD-523, iki QFN-48: komşu pedler
    yaklaşmasın diye ped uzantıları kısaltıldı; 2×6 mm kristal: pedler 0,2 mm’den yakın).
  - Yarık (oval) delik üretilmez: yassı kesitli bacak, köşegenini alan yuvarlak delik alır.
- **Karta lehimlenmeyen 123 parça** (piller ve pil yuvaları, motorlar, fanlar, ölçü aletleri,
  kablolu sensör modülleri…) kartta yalnızca uç başına bir kablo pedi olarak yer alır (106’sı yerleşik pin başlığı
  deseniyle, 17’si üretilmiş ped sırasıyla); modelleri 3D PCB görünümünde karta konmaz. 11 karma
  parçada lehimlenen uçların yanında kablo pedleri de bulunur.
- **12 yardımcı parça yalnızca 3D’dedir:** üç soğutucu, lehim istasyonu, dört delikli plaket,
  kısa devre köprüsü (jumper) ve üç kollu klemens şemada ve kartta yer almaz.
- **Breadboard’a her delikli parça oturmaz.** 767 parça (712 delikli parça, 55 modül) oturur ve
  bunun tamamı 3D motorda sınanmıştır. Bacak aralığı 2,54 mm ızgaraya uymayan parçalar (ör. 1,27 mm
  aralıklı TO-92 transistörler, bacakları bükülmeden) ve iki sırası aynı şeride düşen 2×N pin
  başlıkları oturmaz; tezgâha serbest konur ve bacaklarına atlama kablosu bağlanır. Yüzey montaj
  parçalar (555) breadboard’da kullanılamaz.
- Kütüphane panelinde çok geniş aramalar (tek harf “a”: 1.756 sonuç, 641 satır çizilir) ölçüm
  bilgisayarında yaklaşık 0,17 s sürer; ölçülen diğer aramalar 12–23 ms’dir (`PERFORMANCE_REPORT.md` §3a).
  Daha büyük kataloglarla (on binlerce bileşen) ölçüm yapılmamıştır.
- Kütüphanedeki 3D önizleme modeli varsayılan görünümüyle gösterir; LED rengi gibi parametreler
  önizlemeye uygulanmaz (çekirdek kütüphanenin parçalarında tezgâhta uygulanır).
- Genişleme paketinin küçük resimleri 256 piksel WebP’ye küçültülmüştür; modeller değiştirilmemiştir.

## 2a. Devre Kütüphanesi

Kaynak: `education/library/index.json`, `education/README.md`, `education/SOURCES.md`,
`tests/integration/circuit-library.test.ts`, `tests/e2e/product/21-circuit-library.test.mjs`.

- **Kütüphane 226 devredir, binlerce değil.** Her devre elle yazılmış bir tariftir: parçalar,
  breadboard yerleşimi, bağlantılar, Türkçe açıklama ve el hesabıyla bulunan beklenen değerler.
  Yalnızca değeri değiştirilmiş kopyalar ayrı devre sayılmamıştır. Sayıyı artırmak yeni tarif yazmayı
  gerektirir (`education/README.md`); otomatik çoğaltma yapılmamıştır.
- **İngilizce metinler çeviridir** (0.15.0): başlık, açıklama, “Deneyin” adımları, sonuçlar ve formüller. Açılan devrenin
  içindeki Arduino programlarının açıklama satırları Türkçe kalır; çevirileri ana dili İngilizce olan biri gözden geçirmedi.
- **Doğrulanan, kütüphanedeki değerlerdir.** 993 beklenen değer kütüphane üretilirken ve testlerde
  simülasyonla karşılaştırılır (devrenin açıldığı analizle, açıldığı parametrelerle). Kullanıcı bir
  değeri değiştirdiğinde tablodaki “beklenen” sütunu yeniden hesaplanmaz: tablo, devrenin teslim
  edildiği hâlini anlatır.
- **Beklenen değerler parçaların modelleriyle hesaplanır** (pilin iç direnci, LED’in ileri gerilimi,
  transistörün kazancı). Gerçek parçaların toleransı yoktur: gerçek bir breadboard’da ölçülen değer
  tablodakinden parça toleransı kadar sapar. Devreler gerçek donanımda **kurulup ölçülmemiştir**.
- **Kart, otomatik adımların sonucudur.** Her devre karta aktarılabilir ve tam yönlendirilir; pil,
  motor ve ölçü aleti gibi karta lehimlenmeyen parçalar bağlantı elemanıyla temsil edilir (§5).
  Ölçü aletleri (multimetre, osiloskop, fonksiyon üreteci) karta aktarılmaz. Kartlar üretim için
  gözden geçirilmiş tasarımlar değildir.
- Kütüphane hiçbir kurumun öğretim programının resmî karşılığı değildir ve herhangi bir kurum
  tarafından onaylanmamıştır; kapsam için bakılan kaynaklar `education/SOURCES.md` dosyasındadır.
- Kütüphane uygulamayla birlikte gelir ve salt okunurdur; kullanıcıların devreleri için topluluk galerisi vardır (§9).

## 3. Simülasyon

- **Seri port bayt düzeyindedir:** Seri Port sekmesi kartın gönderdiği baytları gösterir;
  D1 (TX) bacağında bit düzeyinde dalga biçimi yoktur, monitör hızı ile yazılımın hızı uyuşmasa da baytlar doğru
  aktarılır — uyumsuzluk yalnızca bir uyarıyla bildirilir (gerçek kartta karakterler bozulurdu). Kart en son 4096 baytı
  tutar: iki durum raporu arasında bundan fazla bayt gönderilirse aradakiler “kaçırılan” olarak sayılır, uydurulmaz.
  Kayıt, kart başına ve çalışma başına 64 KB ile sınırlıdır (eski çıktı kısaltılır). Zaman damgası, baytları taşıyan
  raporun benzetim zamanıdır (rapor aralığı çözünürlüğünde). Karta yalnızca canlı (etkileşimli) simülasyonda veri
  gönderilebilir. avr8js’in gönderme tamponu tek katlıdır: sürekli yazan bir program gerçek aygıttan bayt başına
  birkaç çevrim yavaş gönderir.
- **Proje karşılaştırması kaydedilmiş belgeleri karşılaştırır:** şematik ve kart için yalnızca öğe sayıları
  ve “başka değişiklik var” bilgisi verilir (tek tek iz ve sembol konumları listelenmez). Farklı iki proje referans adı
  ve parça türüyle eşleştirilir; adı değiştirilmiş bir parça bu durumda “çıkarıldı + eklendi” görünür. Breadboard’a
  takılan bacakların temas noktaları da ağ üyesi olduğundan ağ farklarında listelenir.
- **Simülasyon geçmişi özet tutar, dalga biçimi tutmaz:** her çalışma için her ağ geriliminin ve bacak
  akımının ilk, son, en küçük, en büyük ve ortalama değeri ile nokta sayısı saklanır; geçmişteki bir çalışmanın grafiği
  yeniden çizilemez. Karşılaştırma **son değerleri** yan yana koyar (zaman analizinde son andaki, taramada son
  noktadaki değer); tepe değerlerini ve süreleri karşılaştırmaz. Proje başına son 50 çalışma, çalışma başına ada göre
  sıralı ilk 96 büyüklük tutulur (daha büyük devrede kalanı kaydedilmez). Geçmiş proje dosyasında değil kullanıcı
  profilindedir ve proje kimliğine bağlıdır: proje başka bilgisayara taşınınca geçmiş gelmez; bir proje dosyasının
  kopyaları aynı kimliği taşıdığından aynı geçmişi paylaşır. “Sürüm” sütunu oturum içi belge sürümüdür ve proje her
  açıldığında yeniden başlar; iki çalışmanın aynı devreye ait olup olmadığını devrenin parmak izi söyler (parçalar,
  değerleri ve bağlantılar; yerleşim ve adlar girmez — butonun basılı olması ya da potansiyometrenin konumu da bir
  değerdir, değişince “devre değişmiş” görünür). Canlı (etkileşimli) simülasyonun geçmişe yazılması aynı kod yolundan
  geçer, ancak arayüzden uçtan uca sınanmadı.

- **Kod sekmesindeki Arduino programı yorumlanır, derlenmez.** Uygulamanın kendi Arduino C++ yorumlayıcısı
  programı çalıştırır; makine kodu üretilmez. Gerçek karta yüklerken program Arduino’nun kendi derleyicisiyle derlenir (§9). `delay()`, `millis()`, PWM,
  kesme ve veri yolu zamanları doğrudur; komutların süresi işlemci ailesinin ortalamasıdır, bu yüzden çevrim
  sayan kod (elle yazılmış bit zamanlaması) gerçek karttakinden farklı süre tutabilir. Program belleği ve SRAM
  için editörün altındaki gösterge bir **tahmindir** (derleyici çalıştırılmaz); sınırı aşan program yine de benzetilir.
  - Desteklenmeyen dil özellikleri satır numarasıyla bildirilir: şablon **tanımı**, `std::`, `ISR(...)`
    vektörleri, gömülü assembler, `goto`, `try/catch`, bit alanları, dış değişken yakalayan lambda, çoklu kalıtım,
    donanım yazmaçlarının çoğu.
  - Hazır kitaplıklar uygulamanın içindedir (Wire, SPI, Servo, LiquidCrystal, Adafruit GFX / SSD1306 / NeoPixel,
    DHT, OneWire, FastLED, IRremote, RTClib, MFRC522 … 100’den çok başlık; `#include <` yazınca listelenir). İnternetten
    ya da diskten kitaplık yüklenemez. Bulunmayanlar için ileti, varsa aynı işi gören kitaplığı söyler. Kitaplıkların
    kendileri değil, aynı arayüzü sunan yeniden yazımlarıdır: az kullanılan bazı işlevleri eksik olabilir. SD kart,
    LoRa, RCSwitch, U8g2, TFT_eSPI ve MD_Parola yoktur.
  - **WiFi yalnızca sanal ağda çalışır** (ESP32, ESP8266, Pico W): kartın web sayfası uygulamanın içinde açılır, HTTP istekleri
  yerleşik birkaç siteden ya da sizin yazdığınız yanıtlardan karşılanır, MQTT aracısı uygulamanın içindedir. Gerçek ağa hiçbir
  istek çıkmaz; WebSocket, HTTPS sertifika denetimi, UDP ve sayfaların internetten yüklediği betikler desteklenmez.
- **Bluetooth, FreeRTOS görevleri ve dosya sistemi yoktur.** Bunları kullanan programın ilgili bölümü çıkarılmalıdır.
- **MicroPython** ESP32, ESP8266, Pico ve Pico W'de uygulamanın kendi Python yorumlayıcısıyla çalışır; `async`/`await`, `_thread`,
  `rp2` (PIO), dosya sistemi, `eval`/`exec` ve tür parametreleri yoktur. Komut süresi yaklaşıktır (komut başına 60 saat çevrimi).
  `framebuf` harfleri 8×8 kareye oturtulmuş 5×7 yazı tipiyle çizilir. Kesme ve zamanlayıcı işlevlerindeki beklemeler ana
  programı durdurmadan yalnız o işlevin zamanını ilerletir. Kullanıcının kartına kopyaladığı kendi modülleri içe aktarılamaz;
  hazır gelenler `Bacaklar` sekmesinde listelenir.
  - SPI ekran kitaplıkları veriyi ekrana doğrudan iletir: süre hesaplanır ama SCK / MOSI hattında dalga biçimi görünmez.
  - Çalışan bir programı değiştirmek onu yeniden başlatmaz; **Karta yükle** gerekir. Karta hem HEX hem program
    verilmişse HEX çalışır.
- **Kartların destek düzeyi.** Arduino Uno ve Nano gerçek ATmega328P emülasyonuyla HEX dosyası çalıştırır; Mega,
  Leonardo, Micro, ESP32, ESP8266, STM32, Raspberry Pi Pico ve tek yonga mikrodenetleyiciler yalnızca Kod sekmesindeki
  programla çalışır, **derlenmiş dosya yüklenemez**. Raspberry Pi’de program GPIO’ları BCM numarasıyla sürer (Linux ya da
  Python benzetimi yoktur). 8085, Z80, 65C02, 8051 ve PIC’lerde de program Arduino C++ olarak yazılır; bu, gerçek
  aygıtın programlanma biçimi değil öğretim amaçlı bir kolaylıktır. Bacaklar sabit çıkış direnciyle modellenir; bacak
  başına akım sınırı ve koruma diyotları yoktur.
- **503 modelin 480’i “basitleştirilmiş”tir:** parçanın temel davranışını verir, veri sayfasındaki bütün
  etkileri içermez; her modelin sınırları `packages/simulation/SIMULATION_MODEL_CATALOG.json`
  dosyasında yazılıdır (ör. servo: yük torku yok; tristör/triyak: dv/dt ile tetikleme yok; HC-SR04:
  yankı süresi ortam parametresinden).
- **Hiçbir yere bağlı olmayan bacak çalıştırmayı durdurmaz.** Boşta kalan besleme ya da giriş ucu çok büyük bir
  dirençle toprağa bağlanır ve “uca bağlı düğümün toprağa yolu yok” notuyla adıyla bildirilir; o bacaktaki gerilim
  bir ölçüm değil, bu varsayımın sonucudur.
- **Canlı simülasyon hızı bilgisayara bağlıdır.** Bir Arduino devresi ölçüm bilgisayarlarında gerçek
  zamanın yaklaşık 0,8–1,6 katı hızla çözülebilmiştir; daha yavaş bilgisayarlarda devre zamanı
  gerçek zamanın gerisinde kalır (arayüz geçen devre zamanını gösterir). Yüksek frekanslı PWM gibi
  çok sayıda kenar üreten programlar canlı kipte gerçek zamandan yavaş çalışır.
- Canlı simülasyon bir seferde **1 saatlik devre zamanını** kapsar; sonra kendiliğinden tamamlanır
  ve yeniden başlatılabilir.
- Seri kaydeden analizlerde (geçici durum, taramalar) en çok **64 ağ gerilimi ve 64 bileşen akımı**
  kaydedilir; osiloskop kanalları önceliklidir ve kaydedilmeyen ağ sayısı bildirilir. Bu
  analizlerde bir parçanın **yalnızca ilk bacağının akımı** kaydedilir: iki uçlu parçalarda bu
  parçanın akımıdır, transistörde ise kolektör ve emiter akımları eğri olarak ayrı ayrı okunamaz
  (DC çalışma noktası sonucunda bütün bacak akımları vardır).
- **Sınır denetimi anlık değere bakar.** Akım, gerilim ve güç sınırları kaydedilen her noktada anlık
  değerle karşılaştırılır; ısıl zaman sabiti ve darbe dayanımı modellenmez. Ortalaması sınırın altında
  kalan kısa bir darbe de uyarı üretir. “Sıfır durumdan başla” analizinin ilk anı (t = 0) denetlenmez:
  kaynaklar o anda sıfır sürede yerine gelir ve boş sığalar kısa devre gibi görünür.
- **Kutuplu kondansatör** 0,5 V’u aşan ters gerilimde uyarı verir (hasar modellenmez). Klasik iki
  transistörlü kararsız multivibratörde elektrolitik kondansatör yaklaşık 0,65 V ters gerilim görür;
  kütüphanedeki devre bu yüzden film kondansatörle kuruludur.
- **Transistörün beyz–emiter ters kırılması modellenmez** (gerçekte yaklaşık 5–7 V). Besleme gerilimi
  bunu aşan multivibratörlerde gerçek devre simülasyondan farklı davranır; kütüphanedeki devre 5 V
  ile kuruludur.
- **DC motor:** tork sabiti, sürtünme torku ve sargı direnci üreticinin üç çalışma noktasından
  türetilmiştir (Mabuchi FA-130RA; boşta, en yüksek verimde ve kilitli rotorda ±%2 içinde).
  **Rotor ataleti ve sargı endüktansı tahmindir** (veri sayfasında yoktur): kalkış süresi ve akım
  dalgalılığı gerçek motordan farklı olabilir. Kilitli rotor tam durmuş sayılmaz, çok yavaş döner
  ve “kilitli” olarak bildirilir.
- **Adım motoru** ilk enerjilendiğinde bulunduğu konumda kilitlenir (ilk hizalanma sıçraması
  modellenmez); yük torku, rezonans ve zıt EMK yoktur.
- **Yalıtılmış bölümler.** Toprağa iletken yolu olmayan ama kendi kaynağı olan bir bölüm (optokuplörün
  pille beslenen giriş tarafı, ayrı kaynaklı röle kontak devresi) kendi kaynağının eksi ucuna göre
  çözülür ve bilgi notuyla bildirilir; iki bölüm arasındaki gerilim farkı tanımsızdır (her bölümün
  gerilimleri kendi referansına göredir).
  Kaynağı olmayan boşta düğümler yine uyarıdır.
- Lojik analizör yalnızca üzerinde sayısal bir uç (lojik entegre ya da mikrodenetleyici pini)
  bulunan ağları kaydeder; diğer kanallar “kaydedilmedi” olarak listelenir.
- Devrede toprak sembolü yoksa gerilimler otomatik seçilen bir düğüme göre verilir; bu, bilgi notu
  olarak gösterilir. Proje sıcaklığı varsayılan olarak 300,15 K’dir (model parametreleri 25 °C anma).
  Uçtan uca testlerdeki beklenen değerler 25 °C içindir; örnek projeler 27 °C’de çözüldüğünden LED
  akımı beklenenden %0,06 düşüktür (testler %0,1 tolerans tanır; 25 °C’de fark 10⁻¹² düzeyindedir).
  LED modelinin sıcaklık davranışı basitleştirilmiştir: doyma akımı silisyumun bant aralığıyla
  ölçeklenir, gerçek LED’lerin sıcaklık katsayısını (yaklaşık −2 mV/K) vermez.
- **AC taraması** düğüm gerilimlerini ve aktarım işlevini (kazanç, faz, −3 dB frekansı) verir;
  bileşen akımları kaydedilmez. Giriş kaynağı fonksiyon üreteci ya da devredeki bir pildir;
  akım sınırlı laboratuvar güç kaynağı AC girişi olamaz. **DC taraması** tek bir kaynağın
  gerilimini tarar (pil, laboratuvar kaynağı ya da bağlı bir sanal kaynak).
- **SPICE:** devre, Dosya › Dışa Aktar › “SPICE netlist (.cir)” ile SPICE3 netlist olarak yazılır
  (motorun çözdüğü ilkel elemanlar ve model parametreleri). SPICE karşılığı olmayan davranışsal
  modeller (işlemsel yükselteç makrosu, NE555, lojik entegreler, mikrodenetleyici kartları, sanal
  laboratuvar kaynağı…) dosyaya yazılmaz; hangilerinin yazılmadığı dosyada ve tanılama panelinde
  bildirilir. Canlı analiz `.op` olarak yazılır. **SPICE dosyası içe aktarılır** (0.15.0): direnç, kondansatör, bobin, gerilim
  kaynağı, diyot, BJT ve MOSFET en yakın kütüphane parçasına çevrilir (model kartının değerleri değil, parçanınki kullanılır); alt
  devreler açılır; davranışsal kaynaklar, iletim hatları ve bağımlı kaynaklar kurulmaz, adıyla bildirilir. Dışa aktarılan dosya yalnızca ngspice 45 (WebAssembly
  derlemesi, geliştirme bağımlılığı) ile ve referans devre için denenmiştir; LTspice gibi başka
  programlarda denenmemiştir.
- Şematik çalışma alanındaki Netlist bölümünün “SPICE metni (deneysel)” biçimi okunabilir bir
  dökümdür (bileşenler yorum satırıdır); bir SPICE simülatörünün girdisi değildir.
- Doğruluk, `ACCURACY_REPORT.md` içindeki devre sınıfları için ölçülmüştür. **Simülasyon sonuçları
  fiziksel devrenin elektriksel güvenliği için garanti değildir.**

## 3a. Tezgâhtaki ölçü aletleri ve dokunulabilen parçalar

Kaynak: `COMPONENT_SUPPORT_MATRIX.json` (`interaction` alanı), `tests/integration/interactive-parts.test.ts`,
`tests/integration/bench-circuits.test.ts`, `tests/e2e/product/19-interactive-instruments.test.mjs`.

- **3D’de elle kullanılabilen parçalar 42 bileşenle sınırlıdır** (82 kontrol). Çekirdek kütüphaneden: buton, üç
  anahtar türü, DIP anahtar, potansiyometre, trimpot, ayarlı kondansatör, döner kodlayıcı, güç kaynağı, multimetre,
  osiloskop, fonksiyon üreteci ve on geliştirme kartının düğmeleri. Genişleme paketinden 19: iki panel
  potansiyometresi, yedi trimpot, üç toggle anahtar, rocker anahtar, dört DIP anahtar, iki buton. Bütün parçaların
  çalışırken değiştirilebilen değerleri (sıcaklık, uzaklık, ışık, basılı / açık …) ayrıca **Kontroller** sekmesindedir.
  33 bileşenin ekranı ya da LED’leri 3D modelin üzerinde canlı ışır.
  altısı (LED, RGB LED, 7 parçalı gösterge, DC motor, servo, adım motoru) ve genişleme paketinin 13
  LED’i ile RGB LED’i (0.12.0: gövdeleri hesaplanan akımla orantılı ışır). Kalan 1.699 bileşen
  durağan modeldir. Genişleme paketinin simüle edilen **16 DC motoru, 6 servosu ve hoparlörleri durağandır**: paket modelleri tek parçadır (milin kendi
  düğümü yoktur), durumları **Ekranlar** ve **Sonuçlar** sekmelerinde görünür. LED gövdesinin ışık rengi modelin malzeme adından gelir (kırmızı, beyaz); bu LED’lerin
  renk parametresi yoktur.
- **Genişleme parçalarının hareket aralıkları.** Panel potansiyometreleri 300° (paket verisi),
  çok turlu trimpotlar 10 / 12 / 25 tur, Bourns 3386 310° (veri sayfası), toggle kolları modelin
  kendi yatıklığı kadar (18°) döner. RM-065 için 270°, rocker için 10°, B3S butonu için 0,25 mm
  **tipik değerlerdir** (parçanın notunda yazar); üretici belgesiyle doğrulanmamıştır. Hareket
  yalnızca görünüştür: elektriksel davranışı parametre belirler.
- **Sıfırlama düğmesi** basılı tutulduğu sürece işlemciyi sıfırlamada tutar, bırakılınca program baştan başlar.
  Düğme işlemciyi doğrudan tutar: RESET başlık pinine bağlı dış devre düğmeye basıldığını görmez (düğmenin hattı
  toprağa çekmesi ve karttaki 10 kΩ çekme direnci modellenmez). BOOT düğmeleri açılış kipini değiştirmez, yalnızca
  bağlı oldukları GPIO’yu çeker.
  **Röle ve dil kontağının** görünen hareketli parçası yoktur: röle kapalı (opak) gövdelidir, gerçekte
  de armatürü dışarıdan görülmez. Durumları (“Enerjili / Bırakılmış”) sonuçlarda ve simülasyon
  panelinde görünür; modele gerçekte olmayan bir gösterge eklenmedi.
- **Ekranlar, denetleyicilerinin belleğinde ne varsa onu gösterir** (OLED, TFT, Nokia 5110, TM1637, MAX7219, WS2812B,
  7 parçalı göstergeler, karakter LCD’ler): programın göndermediği bir görüntü çizilmez. SSD1306’nın donanımsal
  kaydırma komutları kabul edilir ama görüntü kaymaz. LCD karakterleri HD44780 modelinden gelir, ancak nokta matrisi
  olarak değil düz yazı tipiyle çizilir (programın tanımladığı sekiz özel karakter nokta nokta çizilir); A00 ROM’unun
  Japonca karakterleri “▒” olarak gösterilir. TM1637 dört haneli göstergenin iki noktası paketin 3D modelinde üçüncü
  hanenin içinde kalır (modelin hatası).
- **Multimetre** otomatik kademelidir (dört basamak); kademe seçimi, sayım hatası ve doğruluk sınıfı
  modellenmez, sigorta atmaz (aşırı akım yalnızca uyarıdır), kapasite / sıcaklık / transistör kipleri
  yoktur. DC çalışma noktası analizinde AC ve frekans okuması 0’dır (bunlar zaman analizinde ve
  canlı simülasyonda ölçülür). **Osiloskop** süpürme başına 120 nokta ve 8 bit düşey çözünürlükle
  çizer; tetik kaynağı 1. kanaldır, yükselen kenardır; XY kipi, imleçler ve AC kuplaj yoktur.
  **Fonksiyon üreteci** sinüs, kare (%50) ve üçgen üretir; görev oranı ve süpürme ayarı yoktur.
- **Problar ayrı nesne değildir**: ölçü aletinin girişine atlama kablosu bağlanır.
- **Tezgâha konabilen bir lojik analizör yoktur.** Simülasyon çalışma alanındaki sanal lojik
  analizör paneli çalışır (kanalları proje pinlerinden seçilir).
- 3D’de bir kontrolü kullanmak için **Seç** aracı etkin olmalıdır; **Taşı** ve **Döndür** araçlarında
  aynı tıklama parçayı taşır. Ctrl basılıyken tıklama her zaman seçimdir. Tekerlekle ayar yoktur
  (tekerlek yakınlaştırır). Dokunmatik ekran hareketleri denenmemiştir.
- Atlama **kablolarının** rengi serbesttir (10 standart + özel renk); kütüphanedeki atlama teli
  **parçalarının** (jumper-wire-mm/mf/ff) rengi yalnızca kendi on seçeneğinden biri olabilir ve
  yerleştirilmeden önce değil, yerleştirildikten sonra Özellikler panelinden değiştirilir.

## 4. Şematik ve 3D eşzamanlaması

- Şematikte yapılan bağlantı için tezgâhta kablo **kendiliğinden çizilmez**; bağlantı “çözülmemiş”
  olarak listelenir. Kullanıcı bildirimdeki bağlantıya tıklayarak kabloyu çektirebilir (bacak
  breadboard’daysa aynı şeridin boş deliğine; yer yoksa çizilmez ve nedeni söylenir) ya da kendisi
  çeker. Simülasyon ve kart bu bağlantıyı her durumda kullanır.
- Şematikte eklenen bileşen tezgâhın kenarına bırakılır ve taşınana kadar “yerleştirilmeyi
  bekliyor” olarak işaretlenir.
- Tezgâhta fiziksel olarak kurulu bir bağlantı şematikten kaldırılamaz (düzenleme reddedilir);
  önce 3D çalışma alanında kablo sökülmeli ya da parça çıkarılmalıdır.
- 3D’de kurulan devrenin şema çizimi otomatik oluşturulur; çizim ancak kullanıcı şemayı
  düzenlediğinde projeye kalıcı olarak yazılır (yalnızca değer değiştirmek çizimi kalıcılaştırmaz).
- **Otomatik çizim bir yerleşim sezgiselidir, şema tasarımcısı değildir.** Semboller kaynaktan
  başlayarak sütunlara dizilir, hatlar 2,5 mm ızgarada gövdelerden kaçınarak ve yabancı hatları
  yalnızca dik keserek çekilir; aynı ağın dalları bağlantı noktasıyla birleşir. 80’den fazla sembol
  içeren devrelerde sütun yerleşimi yerine sıra paketleme kullanılır ve sayfa genişletilir. Yoğun
  devrelerde hatlar yine de kesişebilir; yolu bulunamayan bir bağlantı gövdelerin çevresinden dolaşan
  yedek bir hatla çizilir. Okunaklı bir şema için sembolleri taşımak kullanıcıya kalır. Sınanan:
  6, 17, 79, 151 ve 401 sembollü devreler (`tests/integration/schematic-auto-draw.test.ts`).
- Bir ağ etiketine, başka bir ağın taşıdığı ad verilemez (düzenleme reddedilir): iki ağı adla
  birleştirmek için hatla bağlamak gerekir.
- Breadboard’lar, atlama kabloları ve pin başlığı prototipleme parçalarıdır: şemada ve kartta yer almazlar.
- Çekirdek kütüphanenin 14 parçasının özel sembolü yoktur (sekiz geliştirme kartı, direnç ağı, ortak
  mod bobini, BMP280, IR alıcı, Hall sensörü, toprak nemi sensörü, pil yuvası… ); pinlerinden üretilen dikdörtgen blok
  sembolle çizilirler. Bağlı 82 sembolün 21’i veri sayfasına göre doğrulanmış, 44’ü genel, 17’si
  doğrulanmamıştır. Genişleme paketinin sembolleri için §2.
- Şematik düzenleyicinin “Bileşen Ekle” listesi bir kerede 200 satır gösterir (1.774 parça
  sunulur); kalanına arama ya da kategori seçimiyle ulaşılır.

## 5. PCB ve üretim

- **Yerleşik 47 ayak izinin 42’si doğrulanmıştır**; kalan beşi doğrulanmamıştır: `bluepill_socket`
  (resmî çizimi olmayan kart), `buzzer_12mm_p7.6` (veri sayfası pin çapını vermez), `led_0805`,
  `radial_p5.08` (genel iki bacaklı desen) ve `soic16`. Bunlardan birini kullanan kartın üretim raporu
  “Engellendi” durumundadır ve hangi parçanın hangi deseni kullandığını söyler; dosyalar yine de
  yazılır. 5 Aralık 2026’da doğrulananlar: yuvarlak 5 mm ve 3 mm LED ile 0,56 inç 7 parçalı gösterge
  (Kingbright veri sayfalarının “Recommended PCB Layout” çizimleri), Arduino Nano ve ESP32-DevKitC
  soketleri (Arduino ve Espressif ölçü çizimleri), Arduino Uno kalkan başlıkları (Uno R3’ün resmî
  kart dosyasındaki 32 başlık deliği ve 4 montaj deliği). ESP32 soketi yalnızca Espressif’in kendi
  kartına uyar (sıra aralığı 25,40 mm); 22,86 mm aralıklı kartlar oturmaz. 0.12.0’da eklenen SIP-9
  direnç ağı deseni (`r_array_sip9`) Bourns 4600X veri sayfasının ölçülerine dayanır (2,54 mm adım,
  uç kesiti, gövde); veri sayfası lehim deseni vermediği için **delik (0,9 mm) ve ped (1,6 mm)
  çapları kuralla türetilmiştir** (en büyük uç köşegeni + 0,2 mm) ve desenin notunda böyle yazar.
- **Çekirdek kütüphanenin 96 parçasının 67’sinin ayak izi vardır**: 48’i doğrulanmış desenle tam
  eşleşir, 19’u kısıtlıdır (uyumlu bir desen, doğrulanmamış bir desen ya da kart dışı parçanın kablo
  pedleri). **29 parçanın ayak izi yoktur:** potansiyometre (PTV09A), trimpot (3362P), röle (SRD),
  döner kodlayıcı (EC11), köprü doğrultucu (DB107), eksenel ve SMD bobin, ortak mod bobini, TVS diyot,
  reed anahtar, yedi geliştirme kartı (Mega 2560, Leonardo, Micro, NodeMCU, Nucleo F401RE, Pico,
  Pico W), toprak nemi sensörü, DC motor, toggle ve rocker anahtar, piller, pil yuvası, laboratuvar
  güç kaynağı ve üç tezgâh ölçü aleti. Bu parçalar karta aktarılırken karar ister; uygulama bir bağlantı
  elemanı önerir (kaynak ve motorlar için vidalı klemens, diğerleri için pin başlığı) ve öneri tek
  tıkla atanır. Karta lehimlenen bir parçanın (ör. potansiyometre) pin başlığıyla temsil edilmesi
  parçanın kendi kılıfı değildir: kart üzerinde parçanın gövdesi için yer ayrılmaz.
  Genişleme paketinin lehim desenleri için §2.
- **“Otomatik Yerleştir” bir yardımcıdır, yerleşim tasarımcısı değildir.** Kartın dışında bekleyen
  (ya da seçili) ayak izlerini bağlantı sırasına göre, bağlandıkları pedlere yakın ve birbirinden
  2,54 mm açıkta, 1,27 mm ızgaraya dizer; karttaki parçalara ve yollara dokunmaz, yolları bağlı ya da
  kilitli ayak izlerini yerinde bırakır. Kart yalnızca **dikdörtgense** ve parçalar sığmıyorsa sağa
  ve aşağı doğru 5 mm’lik adımlarla büyütülür (en çok 500 mm); dikdörtgen olmayan kartta sığmayan
  parçalar dışarıda bekler. Sonuç her zaman kural denetiminden geçmek zorunda değildir ve en kısa
  yolları vermez; yoğun kartlarda parçaları elle düzeltmek gerekir. Klemensin kablo girişinin kart
  kenarına bakması ya da ısınan parçaların ayrılması gibi tasarım kuralları gözetilmez. Arduino Uno
  kalkanında parçalar kalkanın dış hattının **yanına** konur (kalkan alanı tek bir yerleşim alanı
  sayılır), bu yüzden kart Uno’dan büyük olur. Sınanan: altı devre ve 11 örnek kartın tamamı
  otomatik yerleşimden sonra tam yönlenir ve kural denetiminden bulgusuz geçer
  (`tests/integration/pcb-auto-flow.test.ts`, `packages/pcb-schematic/tests/autoPlace.test.ts`).
- Çok sayıda parça bir kerede karta aktarıldığında ayak izleri kart dış hattının altına, kart
  genişliğinde (en az 300 mm) satırlar hâlinde bırakılır; art arda yapılan büyük aktarımların
  satırları üst üste gelebilir.
- 9 V pil gibi kart üstü olmayan parçalar kartta bağlantı elemanıyla temsil edilir; 3D PCB
  görünümünde pil modeli değil klemens ya da pin başlığı çizilir (bunlar yordamsal yer tutuculardır).
- **Arduino Uno’nun 3D modeli kalkan ayak izinin üzerine konmaz:** A4, A5 ve GND uçları kartta iki
  yerde bulunduğundan model–ped eşleştirmesi sınırın üzerinde sapma verir; 3D PCB görünümünde yalnızca
  başlık delikleri ve sade bir gövde görünür. Çekirdek kütüphanenin diğer 66 bağlı modelinde pin–ped
  sapması en çok 0,29 mm’dir; genişleme paketinin karta lehimlenen 1.555 parçasının tamamı
  pedlerinin üzerindedir (en büyük sapma 0,275 mm).
- **Otomatik yönlendirici bir ızgara aramasıdır, kart tasarımcısı değildir.** Her kartı tamamlaması
  garanti değildir; tamamlanmayan bağlantılar sayılır ve gösterilir. Bağlantılar kısadan uzuna, birer
  birer yönlendirilir; önce çekilen yol sonrakinin önünü kapatabilir (yırtıp yeniden yönlendirme
  yoktur; ikinci geçişte başarısız bağlantılar öne alınır). Yol genişliği bütün ağlarda aynıdır
  (kuralların varsayılanı):
  güç yolları kendiliğinden kalınlaştırılmaz, diferansiyel çift, uzunluk eşleme ve 45° dışında köşe
  biçimi yoktur. Eşit maliyetli yollarda delikli pedler arası bağlantı yüzey montaj pedi az olan yüze
  konur; yüzey montaj parçası olmayan kartta üst yüze. **Tek yüzlü kart** isteniyorsa kartın katman
  yapısı tek katmana alınmalıdır (hiçbir şey seçili değilken sağ panelde Kart › Bakır katman yapısı);
  iki katmanlı kartta yönlendirici kendiliğinden tek yüzde kalmaz (226 kütüphane kartının 121’i iki
  yüzü kullanır, 10’unda via vardır). Sınanan: 226 kütüphane devresi, 11 örnek kart ve
  500 bileşene kadar ölçüm kartları tam yönlenir (`tests/integration/circuit-library.test.ts`,
  `PERFORMANCE_REPORT.md`).
- **“Kartı Sığdır” yalnızca dikdörtgen kartta çalışır.** Kartı, üzerindeki ayak izlerini, bakırı,
  delikleri ve serigrafiyi içine alan en küçük tam milimetrelik dikdörtgene ayarlar; hiçbir şeyi
  taşımaz ve parçaları sıkıştırmaz (yerleşim seyrekse kart da büyük kalır). Çokgen sınıra dokunmaz,
  kartın dışında bekleyen ayak izlerini saymaz ve bildirir. Kart küçülünce **bakır alan dolguları
  eskir** ve yeniden doldurulmalıdır (uygulama bunu işaretler). Montaj deliği, kenar payı ya da kutu
  ölçüsü gibi mekanik gereksinimleri bilmez: kart boyutu Özellikler panelinden elle de yazılabilir.
- Üretim dosyaları bağımsız ayrıştırıcılarla (`gerber-parser`, `pcb-stackup`) doğrulanmıştır;
  **bir üreticiye gönderilerek doğrulanmamıştır.** Kural denetimleri kartın üretilebileceğinin
  ya da elektriksel olarak güvenli olduğunun garantisi değildir.
- Elle yol çizme, via, bakır alan, kart dış hattı düzenleme ve 4 katmanlı kartlar modülün kendi
  testleriyle doğrulanmıştır; bütünleşik uygulamada arayüz üzerinden uçtan uca testleri yoktur.

## 5a. Çizim dışa aktarımı, SVG / PDF

- **Çizim, düzenleyicinin gösterdiğini kâğıda koyar; bir teknik resim standardına uygunluk iddiası yoktur.** Çerçeve
  ve antet sabittir (proje adı, çizim adı, ayrıntı satırı, ölçek, kâğıt, tarih, sayfa); çizen / onaylayan / revizyon
  alanı, şirket logosu ve bölge işaretleri yoktur. Çizgi kalınlıkları düzenleyicininkilerdir.
- **Bir SVG dosyası tek sayfadır.** Birden çok şematik sayfası tek dosyada yalnızca PDF olarak alınır.
- **PDF kâğıdı tam noktaya yuvarlanır.** PDF’i uygulamanın tarayıcı motoru yazar ve kâğıt ölçüsünü tam noktaya
  (1/72 inç) yuvarlar: kâğıt, seçilen ölçüden en çok yarım nokta (0,18 mm) farklı olabilir (A4 için 297,01 × 209,89 mm).
  **Çizim bununla ölçeklenmez**: uçtan uca testlerde dosyanın içinde ölçülen kart sınırı, çerçeve ve ölçek çubuğu
  0,02 mm içinde doğrudur. Kâğıda dökülen ölçü ise yazıcıya bağlıdır: yazdırırken “sayfaya sığdır” kapalı (%100)
  olmalı, 1:1 baskı ölçek çubuğundan cetvelle denetlenmelidir. Bir yazıcıda basılarak doğrulama yapılmamıştır.
- **Yazı tipi SVG’ye gömülmez.** SVG, yazıları metin olarak ve yazı tipi adıyla taşır (Segoe UI, yoksa Arial /
  Helvetica); başka bir bilgisayarda ya da programda yazılar başka bir yazı tipiyle çizilebilir ve genişlikleri
  değişebilir. PDF’te kullanılan harfler dosyaya gömülüdür. Serigrafi yazıları her iki biçimde de çizgidir.
- **Siyah-beyaz çizim bir üretim filmi değildir.** Siyah-beyaz seçildiğinde sayfada yalnızca siyah ve beyaz vardır;
  bakır bölgelerin dolgusu Gerber dosyasındaki çokgenlerin aynısıdır ve çizimden önce gerekiyorsa yeniden hesaplanır
  (proje değişmez, çizim bunu bildirir). Ancak seçilen bütün katmanlar aynı siyahla üst üste çizilir (film için tek
  bakır katmanı seçilmelidir), delikli pedlerin ortasına matkap deliği beyaz olarak çizilir, lehim maskesi katmanı
  açıklıkları siyah gösterir (negatif film değildir) ve kenar payı / hizalama işareti eklenmez. Üretici için doğru
  çıktı Gerber paketidir (§5).
- **Renkli çizimde bakır bölgeler ve maske / pasta açıklıkları yarı saydamdır** (altındaki katman okunabilsin diye;
  bölgenin kullanıcının çizdiği sınırı kesikli çizgidir). Üst üste gelen katmanların renkleri bu yüzden karışır.
- **Çizim seçenekleri projeyle kaydedilmez**; pencere son dışa aktarmanın seçimlerini yalnızca uygulama kapanana
  kadar hatırlar. Kâğıt ölçüleri A4, A3, A2, Letter, Tabloid ve “çizime göre”dir (en küçük sayfa 60 × 40 mm + kenar
  boşlukları); özel ölçü yazılamaz. Ölçek seçenekleri sabittir (sığdır, 1:2, 1:1, 2:1, 5:1, 10:1).
- 3D görünümlerin (tezgâh, 3D PCB) ve simülasyon grafiklerinin çizim olarak dışa aktarımı yoktur.

## 6. 3D çalışma alanı

- Motor, başka bir parçayla çakışan yerleşimi kabul etmez; parça en yakın serbest konuma kayar.
- Yerleştirilen bir parça, bırakıldığı yönde deliklere oturmuyorsa ya da bacakları aynı şeride
  düşüyorsa kendiliğinden çeyrek tur döner (dört bacaklı buton ve entegreler orta oluğun iki
  yanına oturur). Bu yalnızca **yeni yerleştirilen** parça içindir ve kullanıcı R’ye basana kadar
  geçerlidir; tezgâhta duran bir parça taşınırken kendiliğinden dönmez.
- Motor mili, röle ve ekran gibi görsel bağlamalar modülün testleriyle doğrulanmıştır; bütünleşik
  uygulamada uçtan uca LED parlaklığı ve rengi ile ağ gerilimi / pin akımı etiketleri sınanmıştır.
- Ölçüm ve uyarı etiketleri birbirini örtmez: uzaktan bakıldığında bir kısmı çizilmez, görünüm
  yakınlaştıkça görünür. Simülasyon çalışma alanında gerilim etiketleri önce yerleştirilir; akım
  etiketlerinin hepsini görmek için 3D görünümü yakınlaştırmak ya da ayırıcıyı sürükleyip
  büyütmek gerekir.
- **Çoğalt (Ctrl+D):** breadboard’a takılı bir parçanın kopyası aynı kartın sıradaki boş deliklerine
  oturur (2,54 mm adımlarla, önce X sonra Z boyunca aranır). Kart 90°’nin katı olmayan bir açıyla
  duruyorsa ya da boş delik kalmamışsa kopya, eskisi gibi, parçanın yanına serbest konur.
- 3D Tasarım’da kısa sağ tık menü açar, sağ tuşla sürüklemek görünümü döndürür; 3D PCB görüntüleyicisinde görünüm sol
  tuşla döner. Her iki alanda da ipucu satırı bunu yazar.
- Bir LED’in iki bacağı aynı breadboard şeridine takılabilir (gerçek kartta olduğu gibi); uygulama
  bunu engellemez ve ayrıca uyarmaz, simülasyon LED’in yanmadığını gösterir.
- **Jumper rotası gövde hacimlerine göre çizilir; kablo fiziği değildir.** Çarpışma için modele ait
  döndürülmüş gövde kutuları (yoksa parça sınırları) kullanılır. Bu nedenle jumper girintili bir
  gövdeden gerekenden geniş geçebilir. Sabit fiş başka bir
  parçayla fiziksel olarak örtüşüyorsa fiş taşınmaz; esnek bölüm için de açık yol bulunamazsa
  kablo turuncu çizilir ve Seç aracında üzerine gelince uyarı görünür. Parçaları ayırın veya bir
  rota noktası ekleyin. Kendi gövdesine gömülü kontakta yalnızca ilk çıkış / son giriş bölümü
  muaf tutulur. Kablo yarıçapı ve görsel boşluk **elektriksel güvenlik mesafesi değildir**.
- **Kablolar birbirine yol verir (0.11.1); bu da kablo fiziği değildir.** Sonra çekilen kablo önce
  çekilene ve bütün fişlere yer verir: yanına yatar, üstünden aşar ya da fişin çevresinden dolanır.
  Sınırları: (a) kablonun fişten çıktığı ilk ~5 mm sabittir; aynı bacağa ya da birbirine değen
  kontaklara takılan kablolar bu bölümde yine üst üste görünebilir. (b) Çok sayıda kablo aynı dar
  yerden geçiyorsa (sık bir demet) birkaç geçişten sonra küçük örtüşmeler kalabilir; kablolar
  yığılmaz, ağırlıkla sarkmaz. (c) Yol verirken kablo bir bileşen gövdesine yaklaşabilir; gövde
  kaçınması bu son adımdan önce yapılır. (d) Öncelik çekilme sırasıdır, kullanıcı değiştiremez; bir
  kabloyu elle yönlendirmek için rota noktası eklenir. (e) Çıtçıt başlık ve krokodil/klips uçları
  engel sayılmaz. (f) Çizilmekte olan (taslak) kablo herkese yol verir, kimse ona yol vermez.
  Kabloların birbirine değmesi ya da ayrılması **elektriksel bağlantıyı değiştirmez**.
- **Pil başlığı ve banana fiş yalnızca çizimdir.** Modelin kontak düğümü “9 V çıtçıt” ya da
  “4 mm klemens / yuva” diyorsa kablo ucunda bunlar çizilir; ayrı bir bileşen değildirler, şematikte
  ve malzeme listesinde yer almazlar. Kütüphanedeki “9 V pil başlığı” bileşeni (`ntc.con.9v-battery-snap`)
  ayrı bir parçadır ve pile takılmaz.
- **Bileşenlerin görünüşü malzeme adından türetilir.** Modeller düz renkli malzemeler taşır; motor
  malzemenin adına bakarak (metal, siyah plastik, mercek, cam…) parlaklık, yansıma ve saydamlık
  verir. Kütüphanelerin kullandığı adlar tanınır; tanınmayan bir ad, değerlerine göre
  değerlendirilir. Yüzey dokusu, yazı kabartması ya da kenar yuvarlaması eklenmez: model ne kadar
  ayrıntılıysa o kadar ayrıntılı görünür (genişleme paketindeki mikrofon kapsülü ve ultrasonik
  dönüştürücü gibi birkaç parça hâlâ yalın silindirlerdir).
- **Yuvarlak yüzeylerdeki dikişler yalnızca gölgelendirmede giderilir.** Motor, yuvarlak bir
  yüzeyin parçaları arasındaki sığ açılı (32°’ye kadar) dikişlerde yüzey normallerini birleştirir;
  modelin noktalarına dokunmaz. Bu yüzden parçanın dış çizgisi değişmez: 16 kenarla çizilmiş bir
  silindirin kenarı yakından bakıldığında yine çokgendir. Daha keskin açıyla çizilmiş yuvarlaklar
  (sekiz kenarlı bir gövde, iki basamaklı bir köşe) ve tek bir sığ kenarı olan düz yüzler olduğu
  gibi kalır.
- 3D PCB görünümü kendi ışıklandırmasını kullanır; 3D tasarım alanındaki yeni görünüm oraya uygulanmadı.

## 6a. Komut paleti, sağ tık menüleri ve yerleşimler

- **Palet uygulama kabuğunun komutlarını içerir.** Şematik ve PCB düzenleyicilerinin kendi araçları (hat çizme, yol
  çizme, sembol yerleştirme, otomatik yönlendirme, bölge doldurma) ile simülasyon tezgâhının sekmeleri ve alet
  ayarları henüz komut değildir; bunlar düzenleyicinin kendi araç çubuğundan kullanılır. Palet bu çalışma alanlarını
  açar, projeyi doğrular ve dışa aktarımları başlatır.
- **Kısayollar değiştirilemez**; palet her komutun yanında sabit kısayolunu gösterir. Son kullanılan 12 komut tutulur.
- **Arama komut adlarında yazım hatasını yalnızca tek bir sözcüğün içinde bağışlar**; eş anlamlılar elle yazılmış
  anahtar sözcüklerle sınırlıdır. Kütüphane parçaları yalnızca arama yazıldığında ve 3D tezgâh görünürken (3D Tasarım
  ya da Simülasyon çalışma alanında) sunulur; şematik ve PCB çalışma alanlarında paletten parça eklenemez.
- **Sağ tık menüsü** 3D tezgâhta, proje gezgininde ve kütüphane listesinde vardır; PCB düzenleyicisinde yoktur.
- **Yerleşim, panellerin durumudur**: hangi çalışma alanı, hangi panellerin açık olduğu ve genişlikleri. Paneller
  yerinden koparılamaz, başka kenara taşınamaz, ikinci pencereye alınamaz. En çok sekiz yerleşim kaydedilir (dokuzuncu
  en eskisinin yerini alır); yerleşimler projeyle değil kullanıcı ayarlarıyla saklanır.
- **Seçimler arasında geri / ileri** (Alt+← / Alt+→) son 50 seçimi tutar ve yalnızca seçimi değiştirir; görünümü
  seçilen parçaya çevirmez. Proje kapatılınca iz silinir.

## 7. Performans ölçümleri

- Bütün ölçümler tek bir bilgisayarda (Intel Core 7 240H, 16 mantıksal çekirdek, 23,6 GB RAM,
  Windows 11), ekran dışı pencerelerde yapılmıştır (`PERFORMANCE_REPORT.md`). **Düşük donanımlı
  bilgisayarlarda bu sürüm ölçülmemiştir:** 0.11.0’ın raporundaki daha küçük bilgisayarın
  (Intel Core i5-12400, tümleşik grafik, 7,3 GB RAM) ölçümleri 0.12.0 için yinelenmemiştir.
- 500’den fazla bileşenli projeler ve uzun süreli çalışma (saatler) ölçülmemiştir.
- **0.11.1 ile karşılaştırma aynı bilgisayarda, art arda yapılmıştır** (`PERFORMANCE_REPORT.md` §1a;
  ham veriler `benchmarks/results/baseline/`). Başlangıç süresi, 3D kare hızları ve simülasyon
  süreleri ölçüm oynaklığı içinde aynıdır; otomatik yönlendirme hızlanmıştır. Bedeli ölçülmüştür ve
  gizlenmemiştir: bellek yaklaşık %3 artmıştır (genişleme parçalarının simülasyon bağlamaları ve
  devre kütüphanesinin dizini bellekte tutulur), arayüz paketi %7 büyümüştür, şematik ve simülasyon
  çalışma alanlarının **ilk** açılışı 18 ve 27 ms uzamıştır (nedeni belirlenememiştir; CPU profili
  JavaScript süresinde fark göstermez), simülasyon motorunun her kuruluşu yaklaşık 0,2 ms daha uzun
  sürer (model kaydı 125 modelden 220 modele büyümüştür), ölçüm kartının alt yüzündeki bakır dolgusu
  daha çok yolun çevresinden dolaştığı için daha uzun sürer (500 bileşende 250 → 306 ms).
- Kare hızı ekranın yenileme hızıyla sınırlıdır (ölçüm bilgisayarında 144 Hz): 500 bileşene kadar
  ölçülen sahneler bu hıza ulaşır. Hepsi farklı 500 genişleme parçası içeren sahne 115,5 kare/s
  ile çizilir (2.084 çizim çağrısı, kare başına 7,9 ms CPU, 1,16 GB bellek): her
  farklı model ayrı çizilir, aynı modelin kopyaları ise tek çağrıda. Bütün kütüphane yüklüyken boş
  projede bellek 0,69 GB, kütüphane panelinde aramalar yapıldıktan sonra (görünen küçük
  resimler yüklü) 0,98 GB’dir.
- Devre Kütüphanesi listesi sayfalanmaz: 226 devrenin tamamı çizilir (pencerenin ilk açılışı
  0,33 s, sonrakiler 26 ms). Binlerce devrelik bir kütüphane için liste
  sanallaştırılmalıdır; bu ölçülmemiştir.
- Kare hızı ve süre ölçümleri bilgisayar başka işlerle de kullanılırken yapılır ve bundan etkilenir
  (ölçüm sırasında başka uygulamalar açıktı). Dönüşler art arda üç kez, çalışma alanı açılışları
  dokuz kez, başlangıç beş kez ölçülür; rapora ortancaları yazılır.

## 8. Geliştirme ortamı notları

- Modüllerin kendi uçtan uca testlerinden biri (PC 5, piksel karşılaştırması) %125 ekran ölçeğinde
  başarısızdır; bütünleşik ürünün uçtan uca testleri pencereleri ölçek 1 ile açtığı için etkilenmez.
- Modüllerin önizleme uygulamaları (PC 2, PC 4, PC 5) paketlerinde geliştirme aracı olarak durur;
  bütünleşik çalışma alanında ayrıca derlenip sınanmamıştır.
- **Bağımlılık güvenlik taraması** (`npm audit`, 12 Aralık 2026’da yinelendi; 478 paket): 12 bulgu (11 orta, 1 yüksek).
  Hepsi paketleme aracı `electron-builder` 26.18.0’ın geçişli bağımlılıklarındadır (`tar`, `glob`,
  `minimatch`; `@electron/asar`, `app-builder-lib` üzerinden). **Dağıtılan uygulamaya girmezler**:
  pakete `node_modules` konmaz, uygulama yalnızca kendi derlenmiş kodunu taşır; uygulamanın çalışma
  zamanı bağımlılıklarında (React, three.js, yazı tipleri, simgeler) bulgu yoktur. Bulgular arşiv
  açma ve dosya deseni eşleme hatalarıdır ve yalnızca paketleme sırasında, electron-builder’ın
  kendi indirdiği (SHA-512 ile doğruladığı) araç arşivleri için çalışır. `npm audit`’in önerdiği
  “düzeltme” electron-builder’ı 25.1.0’a **düşürmektir**; uygulanmadı. electron-builder bu
  bağımlılıkları güncellediğinde sürüm yükseltilmelidir.

## 9. 0.15.0’ın araçları

**Yardımcı**

- **Yazıdan devre** uygulamanın içindeki kurallarla çalışır: ölçülebilenler ışık, sıcaklık, nem, mesafe, hareket, toprak nemi, gaz, ses,
  alev, su, buton ve ayar düğmesi; yapılabilenler LED, LED şeridi, buzzer, servo, motor, röle ve ekrana yazmaktır. Tanımadığı bir isteği uydurmaz, söyler. Daha serbest istekler için dil modeli gerekir.
- **Dil modeli kapalı gelir** ve uygulamayla birlikte dağıtılmaz. Yanıtı kütüphane ve derleyiciyle denetlenir; bu, devrenin istediğiniz
  işi doğru yaptığını kanıtlamaz. **Gerçek bir dil modeli hizmetiyle denenmedi**: bağlantı, testlerde taklit bir sunucuyla sınandı.
- **Fotoğraftan devre bir denemedir.** Başarısı kullanılan modele bağlıdır, gerçek fotoğraflarla ölçülmemiştir.
- **Kendi parçanız** kurallarla tarif edilen davranıştır: iletişim protokolü (I²C, SPI) ve zamanlama yazılamaz; gövdesi ayrıntılı
  bir model değil, ölçülerinizdeki bir kutudur; lehim deseni ölçülerinizden üretilir ve doğrulanmış sayılmaz.

**Canlı görünüm**

- **Isı ve yanma tahmindir:** 25 °C durgun havada, gövde yüzeyinden ve bacaklardan ısı kaybıyla hesaplanır; soğutucu, hava akımı ve
  komşu parçanın ısısı hesaba katılmaz. Yanan parça projeye yazılmaz; devre yeniden başlatılınca parçalar yenidir.
- **Geri sarma** gösterilmiş anları tutar, simülasyonu geriye doğru yeniden hesaplamaz. Uzun çalışmada eski anlar silinir.
- **Bellek göstergesi, pil ömrü ve tolerans denemesi** tahmindir; pil ömrü oda sıcaklığında tipik boşalma eğrisiyle hesaplanır.

**Sanal dünya**

- Sanal ortam ve robot pisti **öğretici modellerdir**: ışık uzaklığın karesiyle azalır, sıcaklık basit bir yayılmayla hesaplanır;
  gölge, yansıma ve hava akımı yoktur. Aracın kütlesi ve yerin kayması modellenmez.

**Gerçek karta yükleme ve dijital ikiz**

- **Fiziksel bir kartta denenmedi.** Derleme gerçek `arduino-cli` ile, protokoller taklit bir kartla sınandı. İlk denemenizi
  önemsiz bir kartla yapın.
- Arduino programı için Arduino IDE (ya da `arduino-cli`) kurulu olmalıdır. Uygulamanın içindeki kitaplıklar benzetim içindir;
  gerçek kart için aynı adlı Arduino kitaplığı gerekir ve adı tam eşleşmeyen işlevler derlenmeyebilir.
- Dijital ikiz bacak düzeylerini izler: ekranların içeriği, I²C ve SPI trafiği yansıtılmaz. Hızlı değişen bacaklar örneklenir.

**Üretim**

- Montaj kılavuzu yalnızca breadboard üzerindeki devreler için ayrıntılıdır. Alışveriş listesindeki **fiyatları siz yazarsınız**;
  uygulama mağazalardan fiyat çekmez.
- Kutu, kartın ve üzerindeki parçaların ölçülerinden üretilir; **basılıp denenmedi**. Vida dişi ve geçme tırnak yoktur.
- KiCad projesi sekiz devrede KiCad 10’un kendi komut satırı aracıyla açılıp parça ve ağ olarak karşılaştırıldı; semboller ve ayak izleri projeyle birlikte gelen kendi kitaplığındadır.

**Paylaşma**

- **Bağlantı devrenin tamamını taşır**: açan herkes devreyi ve programı görür, geri alınamaz. Büyük projelerin bağlantısı bazı
  mesajlaşma uygulamalarının sınırını aşar; o zaman dosya gönderin.
- **Topluluk galerisi** projenin GitHub sayfasındaki konulardır: göndermek GitHub hesabı ister, listeye girmesi depo sahibinin
  onayına bağlıdır. Galeri boş başlar.
- **Birlikte çalışma** yalnızca aynı yerel ağdadır (TCP 47610; Windows güvenlik duvarı ilk seferde sorar). Simülasyonu herkes
  kendi bilgisayarında çalıştırır. Aynı değeri aynı anda değiştirirseniz sonuncusu geçerlidir. Oturum bitince herkeste birer kopya
  kalır. İki ayrı bilgisayarla denenmedi; aynı bilgisayarda iki pencereyle sınandı.
- **Tarayıcı sürümünde** Arduino derleme, dil modeli, fotoğraftan devre, birlikte çalışma ve kartın sanal web sayfası yoktur.
  Chrome’da denendi; Firefox ve Safari’de denenmedi. İlk açılışta yaklaşık 100 MB’lık dosyanın gerekli kısımları indirilir.
