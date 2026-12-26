# FEATURE_SUPPORT_MATRIX — Özellik Destek Matrisi

Bütünleşik üründe her özelliğin gerçek durumu. Bir özellik yalnızca **test edildiyse**
“doğrulandı” sayılır; kanıt sütunu testin yerini gösterir. Bileşen başına destek
`COMPONENT_SUPPORT_MATRIX.json` dosyasındadır (uygulamada kütüphane panelindeki göstergeler aynı
dosyadan üretilir).

| İşaret | Anlamı |
| --- | --- |
| ✅ | Çalışan uygulamada, uçtan uca otomatik testle doğrulandı |
| ☑ | Modüller arası testlerle (gerçek kütüphane + çekirdek + motor) ya da modülün kendi testleriyle doğrulandı; uygulamanın arayüzünde vardır, ancak arayüz üzerinden uçtan uca testi yoktur |
| ◐ | Kısmen var; sınırı açıklamada |
| ⚗ | Deneysel |
| ✖ | Yok |

Test kısaltmaları: `e2e/NN` = `tests/e2e/product/NN-*.test.mjs`, `kabuk/NN` = `tests/e2e/shell/NN-*.test.mjs`,
`int/…` = `tests/integration/…`, `doğr/…` = `tests/accuracy/…`, `paket/…` = ilgili paketin kendi testleri.

## 1. Proje yönetimi

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Yeni Proje | ✅ | e2e/07, kabuk/01 |
| Proje Aç, Kaydet, Farklı Kaydet (atomik, `.bak` yedeği) | ✅ | kabuk/02, e2e/07 |
| Son Projeler | ✅ | kabuk/02 |
| Otomatik kaydetme ve kurtarma anlık görüntüsü | ✅ | kabuk/03 |
| Beklenmedik kapanıştan sonra proje kurtarma | ✅ | kabuk/03 |
| Geri al / yinele (bütün çalışma alanlarında tek geçmiş) | ✅ | e2e/07, e2e/10, int/robustness |
| Proje doğrulama (şema + bütünlük, iş parçacığında; ERC/DRC bulgularıyla) | ✅ | e2e/07, kabuk/02 |
| Taşınabilir proje (tanımlar dosyaya gömülü, göreli yollar) | ✅ | e2e/09 (örnekler), paket/engine3d `coreIntegration`, int/robustness |
| Bozuk ya da yeni sürümlü dosyanın reddi, sorunların Türkçe listesi | ✅ | kabuk/02, int/robustness |
| İçe / dışa aktarma: proje kopyası (JSON), bağlantı listesi (JSON), malzeme listesi (CSV) | ✅ | kabuk/02 |
| Komut satırından / dosya ilişkilendirmesiyle açma, tek örnek | ✅ | kabuk/02; paketlenmiş uygulamada `verify:package` |
| Örnek projeler (4) | ✅ | e2e/09: her örneğin hesaplanan değerleri kuramla karşılaştırılır |
| Proje karşılaştırma (Dosya › Kaydedilen Sürümle Karşılaştır / Proje Dosyasıyla Karşılaştır): eklenen, çıkarılan ve değişen bileşenler (değer, parça, yer), ağ değişiklikleri (pin kümeleriyle; ad değişikliği elektriksel fark sayılmaz), fiziksel bağlantılar, ayarlar, modül verileri, şematik/kart sayıları; metin raporu. Karşılaştırılan dosya açılmaz | ✅ | e2e/23; int/project-compare; paket/core `compare` |

## 1a. Devre Kütüphanesi

Kaynak: `education/library/index.json` (226 devre, 14 konu), `education/README.md`.

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Kütüphane penceresi: karşılama ekranı, Dosya menüsü, Ctrl+L; konu ve düzey süzgeci, arama (Türkçe harf ayrımı yok, başlıktaki eşleşme öne gelir) | ✅ | e2e/21 |
| Devrenin ayrıntısı: açıklama, “Deneyin” adımları, malzeme listesi, doğrulanmış sonuç tablosu (beklenen değer, simülasyon, formül; tolerans ipucu olarak) | ✅ | e2e/21 |
| Devrenin kopya olarak açılması (kaydedilmemiş yeni proje; kaydedilmemiş çalışma sorulmadan atılmaz) | ✅ | e2e/21; int/circuit-library (uygulamanın yükleyicisiyle, proje doğrulamasından geçerek) |
| Açılan devre tezgâhta: her parça modeliyle, bacaklar projenin söylediği deliklerde | ✅ | e2e/21 (DC, geçici durum, AC, canlı devreler) |
| Açılan devrenin simülasyonu belgelenen değeri verir | ✅ | e2e/21 (dört analiz türü); **226 devrenin 993 değeri** kütüphane üretilirken (`npm run circuits`) ve int/circuit-library içinde el hesabıyla karşılaştırılır |
| Etkileşimli devreler (107): buton, anahtar, potansiyometre tezgâhta kullanılır; canlı simülasyon | ✅ / ☑ | e2e/21 (bir devre uçtan uca); diğerleri kütüphane doğrulamasında zamanlanmış etkileşimle (“20 ms’de butona basılır”) |
| Her devrenin şeması ağlardan temiz çizilir (eğik hat, sembol üstünden hat, üst üste binen yabancı hat yok) | ☑ | int/circuit-library (226 devre) |
| Her devre karta aktarılır, otomatik yerleşir, kart sığdırılır, tam yönlenir, kural denetimi bulgusuz | ☑ | int/circuit-library (226 devre; sığdırılmış kartlarla da); e2e/21 (bir devre arayüzden) |
| Depodaki kütüphane tariflerden üretilenle bayt bayt aynı; uygulamaya kopyası aynı | ☑ | int/circuit-library; `npm run circuits:check` (paketlemeden önce çalışır) |
| Binlerce devre | ✖ | Kütüphane 226 özgün devredir; değer değiştirilmiş kopyalar sayılmamıştır |
| İngilizce metinler, sonuçlar ve formüller (226 devre) | ✅ | e2e/21; int/circuit-translations. Programların açıklama satırları Türkçedir |

## 2. 3D Tasarım çalışma alanı

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Kamera: döndürme, kaydırma, yakınlaştırma, hazır görünümler, sığdırma; elle çevrilen görünümde hazır görünüm düğmesinin vurgusu kalkar | ✅ | e2e/07, e2e/10, e2e/18; ölçüm betiği (sağ tuşla döndürme) |
| Kütüphaneden gerçek bileşen yerleştirme: “Projeye ekle” + tıklama (hayalet önizleme, R ile döndürme) | ✅ | e2e/07, e2e/08, e2e/11; R ile döndürme e2e/13 |
| Kendiliğinden çeyrek tur: bırakıldığı yönde oturmayan ya da bacakları aynı şeride düşen parça döner (buton, entegre orta oluğun iki yanına oturur) | ✅ | e2e/07 (buton), e2e/13 (DIP entegre); paket/engine3d (`placement`); int/expansion-3d: 767 parçanın 448’i çeyrek turla oturur. Yalnızca yeni yerleştirilen parça için |
| Kütüphaneden 3D alana sürükle-bırak (önizleme sürüklemeyi izler, bırakılan yere oturur) | ✅ | e2e/10; paket/engine3d (`coreEditing`) |
| Breadboard’a oturtma, pin yakalama, şerit bağlantıları | ✅ | e2e/07 (ağlar), int/reference-circuit |
| Seçim (tıklama, özellikler paneli) | ✅ | e2e/07, e2e/10 |
| Taşıma (fareyle), ızgaraya yakalama | ✅ | e2e/10 |
| Döndürme (R tuşu) | ✅ | e2e/10 |
| Parçayı breadboard’dan sökme (temaslar kalkar, ağlar güncellenir) | ✅ | e2e/10 |
| Kablo çizme (pinler ve breadboard delikleri arasında) | ✅ | e2e/07, e2e/08 |
| Kablonun uçlarını izlemesi (bileşen taşınınca) | ✅ | e2e/10: kablo pin başvurusuyla saklanır, koordinatla değil |
| Kablo seçme ve silme | ✅ | e2e/10 |
| Kablo yolunu tutamaklarla düzenleme, kablo rengi | ☑ | paket/engine3d |
| Kablo bağlı olduğu parçanın kenarından çıkar; 9 V pil taşınınca da kutupları izler | ✅ | e2e/14, int/wire-terminals (gerçek modeller, altı konum) |
| Jumper araya giren gövdeleri yalıtım çapıyla birlikte dolaşır; taşıma, döndürme, kaldırma ve fare önizlemesi | ✅ | e2e/15: gerçek 17HS19-2004S1 + DT830B + breadboard, çizilen üçgenler, pinler ve ağlar; engine3d/tests/wires/obstacles: 10 sınama. Örtüşen sabit uçlar için açık rota garantisi yok. |
| Kablo ucunda 9 V pil başlığı ve banana fiş (kontağın türü modelden okunur; yalnızca çizim) | ✅ | e2e/14 (pil başlığı); int/wire-terminals (pil başlığı, banana fiş) |
| Bileşenlerin malzemesine göre çizimi (metal, siyah plastik, mercek, cam…), stüdyo ışığı | ☑ | paket/engine3d (`materialRefinement`); görünüşün kendisi resimlerle gözden geçirildi, otomatik ölçütü yoktur |
| Yuvarlak yüzeylerde dikişsiz gölgelendirme (yalnızca yüzey normalleri; noktalar yerinde) | ☑ | paket/engine3d (`shadingRefinement`); int/shading-seams (1.793 modelin tamamı, 54’ünde dikiş giderilir) |
| Çarpışma denetimi (üst üste yerleştirme reddedilir) | ☑ | paket/engine3d (`collision`) |
| Ok tuşlarıyla kaydırma (ızgara adımı), çoğaltma (Ctrl+D) | ✅ | e2e/10 |
| Düzenle menüsü: Çoğalt, Saat Yönünde / Tersine Döndür, Tümünü Seç; breadboard’a takılı parçanın kopyası sıradaki boş deliklere oturur | ✅ | e2e/18; paket/engine3d (`engine`) |
| Boş tezgâhta başlangıç notu (üç adım, fare hareketleri); ilk parçayla kaybolur | ✅ | e2e/18 |
| Çoklu seçim (dikdörtgen) | ☑ | paket/engine3d |
| Birden çok breadboard | ☑ | int/robustness |
| Sahnenin dosyadan geri yüklenmesi | ✅ | e2e/07 (kapat – yeniden aç), e2e/09 |
| Simülasyon sonucunun gösterimi: LED parlaklığı ve rengi | ✅ | e2e/07, e2e/09. Genişleme paketinin 13 LED’i ve RGB LED’i de gövdesinden ışır: int/interactive-parts (her modelde ışıyan malzeme), int/expansion-simulation (parlaklık = akım / 20 mA) |
| Simülasyon sonucunun gösterimi: ağ gerilimi ve pin akımı etiketleri (Türkçe sayı biçimi, birbirini örtmeyen etiketler) | ✅ | e2e/12; paket/engine3d (`overlayLayer`) |
| Simülasyon sonucunun gösterimi: motor mili, röle, ekran | ☑ | paket/engine3d (görsel bağlamalar); bileşen başına model: `COMPONENT_SUPPORT_MATRIX.json` |
| Grafik kalitesi: Düşük / Orta / Yüksek | ✅ | e2e/06; `PERFORMANCE_REPORT.md` |
| Çözülmemiş bağlantı ve yerleştirilmeyi bekleyen bileşen bildirimi | ✅ | e2e/08 |

## 3. Bileşen kütüphanesi

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| 1.793 bileşen: çekirdek kütüphane (103) + “NOTREDA Component 0.1.0” genişleme paketi (1.690); hepsinin GLB modeli ve küçük resmi var | ✅ | e2e/06 (1.793 tanım, reddedilen yok); paket/components (`assets`, `expansion`); int/expansion-library, int/expansion-3d (1.690 model motorun varlık denetiminden uyarısız geçer) |
| Genişleme paketleri: çekirdeğe dokunmadan eklenen bileşen paketleri (içe aktarma betiği, derleme adımı, arka planda yükleme) | ✅ | `packages/components/EXPANSION_PACKAGES.md`; int/expansion-library; paketlenmiş uygulamada `verify:release` (1.793 tanım, uyarısız) |
| Kategori içinde alt gruplar (184), uzun listelerde sayfalama, kılıf etiketi | ✅ | e2e/06 |
| Genişleme parçalarında teknik değerler ve “veriler doğrulanmadı” bildirimi | ✅ | e2e/06. Kaynak paket 1.690 bileşenin tamamını `pending_review` olarak işaretler |
| Kategoriler, arama, sonuç sayısı. Arama Türkçe harf ve büyük/küçük harf ayırmaz (“direnc” = “direnç”), sonuçlar ilgiye göre sıralanır (“555” → NE555) | ✅ | e2e/06; `tests/unit/library-search` (bütün kütüphaneyle) |
| Yeteneğe göre süzme (3D / SİM / ŞEMA / PCB) | ✅ | e2e/06 |
| Favoriler (ayarlarda saklanır) | ✅ | e2e/06 |
| Ayrıntı kartı: açıklama, elektriksel parametreler, yetenekler sözle; sembolü ya da ayak izi parçanın kendisine ait değilse fark yazılır (çekirdekte 22, genişleme paketinde 134 parça) | ✅ | e2e/06 |
| 3D önizleme: ayrıntı kartında bileşenin GLB modeli fareyle döndürülür (sürükle), yakınlaştırılır (tekerlek), çift tıklamayla ilk görünüme döner | ✅ | e2e/06. Model gösterilemezse (WebGL yok, dosya okunamadı) önceden işlenmiş görüntü gösterilir; LED rengi gibi parametreler önizlemeye uygulanmaz |
| Yetenek göstergeleri (bileşen başına dört gösterge, düzey bilgisiyle) | ✅ | e2e/06, `tests/unit/capabilities` |
| Binlerce bileşene ölçeklenme (katalog tembel yüklenir, modeller isteğe bağlı) | ✅ / ◐ | 1.793 bileşenle ölçüldü (`PERFORMANCE_REPORT.md` §2, §3a, §5): kütüphanenin tamamı proje açıldıktan sonra arka planda hazır olur, arama 12–23 ms (tek harfli en geniş arama ≈ 0,17 s). On binlerce bileşenle ölçülmedi |

## 3a. Tezgâhta etkileşim: ölçü aletleri, kontroller, kablo renkleri

Bileşen başına ayrıntı: `COMPONENT_SUPPORT_MATRIX.json` → `interaction` (kontroller, ekran, ışıklar, hareketli parçalar, işletilemeyen parçalar).

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Tezgâha konan multimetre: DC/AC gerilim, DC/AC akım, direnç, süreklilik, diyot, frekans; okuma modelin ekranında | ✅ | e2e/19 (pil → 9,000 V; seçici tıklamayla döner); int/bench-circuits (analitik karşılaştırma); paket/simulation `bench-instruments` |
| Yanlış bağlanan ya da yanlış kipteki ölçü aleti için Türkçe uyarı (ekranda ve tanılamada) | ☑ | int/bench-circuits (bağlı olmayan prob, akım girişinde prob, boş akım girişi) |
| Tezgâha konan osiloskop: iki kanal, zaman tabanı, düşey ölçek, tetik, çalıştır/durdur; iz ve ölçümler modelin ekranında | ☑ | int/bench-circuits (1 kHz sinüs: Vpp, frekans, iz biçimi); ölçüm betiği `scripts/bench-instruments.mjs` çalışan uygulamada |
| Tezgâha konan fonksiyon üreteci: sinüs / kare / üçgen, kadran × kademe, genlik, ofset, çıkış | ☑ | int/bench-circuits; paket/simulation `bench-instruments` |
| Ayarlı güç kaynağı ekranı: çıkış gerilimi, akımı, CV / CC / kapalı | ☑ | int/bench-circuits |
| 16×2 LCD: HD44780 denetleyicisinin karakterleri, özel karakterler, imleç, kontrast ve arka ışık | ◐ | int/bench-circuits (içerik ve çizim); paket/simulation `extended` (denetleyici). Bir Arduino programıyla uçtan uca denenmedi; karakterler düz yazı tipiyle çizilir |
| Ekranlar 3D modelin üzerinde, tezgâhın köşesinde ve **Ekranlar** sekmesinde: OLED (SSD1306, SH1106), TFT (ST7735, ST7789, ILI9341, ILI9488), Nokia 5110, TM1637, MAX7219, 7 parçalı göstergeler, LCD 20×4, WS2812B halka / çubuk / matris — 33 bileşen; ışıklar, motorlar, röleler ve sesler durumlarıyla | ✅ / ☑ | e2e/28 (OLED, LED halkası, dört haneli gösterge çalışan devrede); birim/screens (her görüntü türü, lambaların yeri); paket/engine3d `controls`, `pictureProjection`; int/bench-circuits. Görüntü denetleyicinin belleğinden gelir; TFT’ler arayüzden uçtan uca denenmedi |
| 3D model üzerindeki kontrolleri kullanma: buton (basılı tut), anahtarlar, DIP anahtar, potansiyometre, trimpot, ayarlı kondansatör, kodlayıcı, alet kadranları, geliştirme kartlarının düğmeleri — **42 bileşen, 82 kontrol** | ✅ / ☑ | e2e/19 (multimetre seçicisi, buton), e2e/20 (sıfırlama düğmesi); int/interactive-parts (her kontrol gerçek modelde erişilebilir ve parametresiyle hareket eder; genişleme parçalarında hareket açıları ve yönleri); paket/engine3d `controls`; paket/components `expansion` (düğüm–tanım tutarlılığı). Genişleme parçaları arayüzden uçtan uca denenmedi |
| Genişleme paketinin modellerinde hareketli parçanın ayrı düğümü (Blender ile ayrıldı; geometri teslim edilenle üçgen üçgen aynı) | ☑ | `packages/components/scripts/apply_expansion_controls.py --check` (19 model); paket/components `expansion` |
| Kontrol konumlarının parametreden gösterilmesi (simülasyon çalışmasa da) | ☑ | int/interactive-parts; paket/engine3d `controls` |
| Arduino Uno ve Nano’nun sıfırlama düğmesi: basılı tutulduğu sürece işlemci sıfırlamada kalır, bırakılınca program baştan başlar; canlı simülasyon yeniden başlatılmaz | ✅ | e2e/20 (çalışan uygulamada: LED bir periyottan uzun süre sönük kalır, bırakılınca program ilk komuttan başlar); int/live-simulation; paket/simulation `mcu` (çevrim kesinliğinde). RESET başlık pinine bağlı dış devre düğmeyi görmez |
| Diğer geliştirme kartlarının düğmeleri (reset, kullanıcı / BOOT) | ☑ | int/interactive-parts; sıfırlama programı baştan başlatır, kullanıcı ve BOOT düğmesi bağlı olduğu GPIO’yu çeker (açılış kipi değişmez). Arayüzden uçtan uca yalnızca Uno denendi (e2e/20) |
| Önceki sürümle kaydedilmiş proje: bileşen tanımları, devreyi değiştiremeyeceği durumda kütüphanedeki güncel tanımla yenilenir (aynı bacaklar, iç bağlantılar, parametreler, simge ve ayak izi); kullanıcıya Türkçe bildirilir | ✅ | e2e/20 (0.10.0 dosyası komut satırından ve Dosya › Aç ile); int/old-projects (dört 0.10.0 dosyası: bağlantılar, yerleşim, kart aynı; devre aynı sonucu verir); paket/core `definitions.refresh`. Simgesi değişen yedi parça eski tanımıyla kalır (`KNOWN_LIMITATIONS.md` §1) |
| Kablo rengi: **otomatik** (besleme kırmızı, toprak siyah, her sinyal ayrı renk; aynı hat aynı renk) ya da palet (10 standart + özel) — katalogda, kablo aracında ve özellik panelinde; geri al / yinele; proje dosyası | ✅ | e2e/19; int/wire-colors (otomatik kural gerçek parçalarla; bağlantı korunur, simülasyon rengi görmez) |
| LED merceği ve atlama teli parçasının seçilen renge boyanması | ☑ | int/wire-colors (gerçek modellerle) |
| Şemadaki bağlantıyı tezgâhta tek tıkla atlama teliyle kurma (breadboard’da şeridin boş deliğine; yer yoksa uyarı) | ✅ | e2e/19; int/bench-connections |
| Tezgâha konabilen lojik analizör | ✖ | Yalnızca Simülasyon çalışma alanındaki sanal lojik analizör paneli (§4) |
| Canlı simülasyonda değişmeyen görüntünün yeniden çizilmemesi; ekranların yalnız içerik değişince boyanması | ☑ | paket/engine3d `simulation`; ölçüm: `benchmarks/results/instrument-displays.json` |

## 4. Elektriksel simülasyon

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| DC çalışma noktası | ✅ | e2e/07, e2e/09, e2e/11; doğr/passive, doğr/semiconductor |
| Geçici durum (zaman) analizi | ✅ | e2e/08, e2e/09, e2e/11; doğr/passive (RC) |
| AC frekans taraması (kazanç ve faz, köşe frekansı); giriş: fonksiyon üreteci ya da devredeki bir pil | ✅ | e2e/11 (üreteç), e2e/09 (pil); doğr/instruments; int/sweep-requests. Düğüm gerilimleri ve aktarım işlevi kaydedilir, bileşen akımları kaydedilmez |
| DC taraması (pil, laboratuvar kaynağı ya da sanal kaynak) | ✅ | e2e/09 (örnek “Gerilim Bölücü”); doğr/sweeps; int/sweep-requests |
| Canlı (etkileşimli) simülasyon, gerçek zamanı izler | ✅ | e2e/09 (Arduino); int/live-simulation; paket/simulation (`api`) |
| Karma sinyalde adım denetimi: sayısal bir olayın (ör. işlemcinin 20 µs’de bir uyanması) en küçük adımdan kısa süre öncesine düşen analog süreksizlik analizi durdurmaz | ✅ | paket/simulation `mcu` (Arduino + 31 kHz NE555: düzeltmeden önce t = 0,134 s’de “zaman adımı çok küçük” hatası; anahtar, uyanmadan 1 ps ve 40 ps önce), `mixed` (pikosaniye ızgarası dışında değişen sayısal durum) |
| Çalışırken değer değiştirme (buton, potansiyometre, sensör girdileri); duraklat / sürdür / durdur | ✅ / ☑ | Buton, duraklatma ve sürdürme e2e/12; int/live-simulation; potansiyometre ve sensör girdileri aynı yoldan geçer, ayrıca uçtan uca sınanmadı |
| Analog parçalar: direnç, kondansatör, bobin, pil, potansiyometre, diyotlar (doğrultucu, sinyal, Schottky, zener, TVS), LED ve RGB LED, BJT, MOSFET, op-amp, karşılaştırıcı, NE555, röle, anahtarlar, DC motor, LDR, NTC, TMP36, LM35 | ✅ / ☑ | Çekirdek kütüphanede 79 doğrulanmış model (15 tam, 64 basitleştirilmiş) ve 1 deneysel model; bu satırdaki analog parçalar bunların bir bölümüdür. Entegre üründe doğrulanan devreler: `ACCURACY_REPORT.md`; model başına durum: `COMPONENT_SUPPORT_MATRIX.json` |
| 0.11.0 ile modeli eklenen 22 bileşen: direnç ağı, fotodiyot, köprü doğrultucu, JFET, tristör, triyak, optokuplör, PTC termistör, DIP anahtar, döner kodlayıcı, pasif buzzer, servo, adım motoru, 16×2 LCD (HD44780), HC-SR04, PIR, kızılötesi alıcı, Hall sensörü, toprak nem sensörü; tezgâh multimetresi, osiloskopu ve fonksiyon üreteci | ☑ | paket/simulation (`extended`, `bench-instruments`: analitik karşılaştırma); int/bench-circuits (servo, 7 parçalı gösterge, LCD, multimetre, osiloskop). Sensör modülleri davranış modelidir: ortam girdisi (mesafe, hareket, alan, nem) parametreyle verilir |
| Sayısal lojik (74HC serisi, CD4017, 74HC595); 0.12.0: 74xx / CD4000 lojik ailesi modelleri (kapı dizileri, tamponlar, flip-floplar, tutucular, sayıcılar, kaydırmalı kaydediciler, kod çözücüler, çoklayıcılar, toplayıcılar) | ☑ | doğr/digital-mcu (74HC00 doğruluk tablosu); paket/simulation (`logic-family`: işlev tabloları); int/expansion-simulation-logic (264 parça, her biri ailesinin devresinde) |
| Kendi çıkışına bağlı sayısal giriş (555 + CD4017 yürüyen ışık), “sıfır durumdan başla” analizinde sabit girişler | ☑ | paket/simulation `mixed` (düzeltmesiz belirsizlikte kilitleniyordu) |
| PNP transistör, P kanal MOSFET (eksi işaretli sınır değerleri) | ☑ | int/simulation-bindings (bağlı her bileşen motorun kabul ettiği biçimde iletilir) |
| Galvanik olarak yalıtılmış bölümler (optokuplör, röle kontak devresi): kendi kaynağına göre çözülür, bilgi notuyla bildirilir | ☑ | paket/simulation `connectivity` |
| Olağan kullanımda boş bırakılan uçlar (reosta, SPDT’nin boş kontağı, multimetrenin boş girişi, osiloskobun boş kanalı) uyarı üretmez | ☑ | paket/simulation `connectivity` |
| DC motor: üretici çalışma noktaları (boşta, yük altında, kilitli rotor), mil yükü parametresi | ☑ | int/bench-circuits (Mabuchi FA-130RA: ±%2); paket/simulation `outputs` |
| Karışık işaretli (analog + sayısal + mikrodenetleyici) | ✅ | e2e/08, e2e/09 |
| Derlenmiş program (HEX) ile işlemci emülasyonu: Arduino Uno R3, Arduino Nano (ATmega328P) | ✅ | e2e/08, e2e/09; doğr/digital-mcu (zamanlama, PWM, ADC, giriş) |
| **Kod sekmesi:** Arduino C++ programı yazma ve çalıştırma — 40’tan çok kart ve mikrodenetleyici (Uno, Nano, Mega, Leonardo, Micro, ESP32, ESP8266, STM32, Pico, ATtiny, PIC, 8051 …); satır numaralı Türkçe hata iletileri, tamamlama, örnekler, `.ino` açma / kaydetme | ✅ / ☑ | e2e/28 (yazma, hata, düzeltme, çalıştırma); paket/simulation `sketch` (dil, zamanlama, kesme, seri port, veri yolları); birim/sketch-examples (her örnek her kartta derlenir). Yorumlanır, makine kodu üretilmez; Uno dışındaki kartlar arayüzden uçtan uca denenmedi |
| Arduino kitaplıkları (100’den çok başlık: Wire, SPI, Servo, LCD, Adafruit GFX ve ekran sürücüleri, NeoPixel, FastLED, DHT, OneWire, IRremote, RTClib, MPU6050, BMP280, MFRC522, L298N …) | ☑ | paket/simulation `sketch/*-libraries`: her kitaplık, yongasının modeline karşı kendi örneğindeki kullanımla. Aynı arayüzün yeniden yazımıdır; kapsam `KNOWN_LIMITATIONS.md` §3 |
| **Devreme göre kod oluştur:** karta bağlı parçaları okuyup çalışan bir ilk program yazar (79 parça modeli) | ✅ / ☑ | e2e/28; birim/starter-sketch (her parça, her kart, iki dil derlenir) |
| Kontroller sekmesi: her buton, anahtar, potansiyometre ve algılayıcı için kart; ortam değerleri çalışırken sürgüyle değişir | ✅ | e2e/12, e2e/28; birim/slider-scale |
| Aygıt yazılımı yükleme: Intel HEX dosyası ya da hazır örnek programlar (14) | ✅ | Örnek program seçimi e2e/08, e2e/22; dosyadan yükleme ve geçersiz dosyanın reddi e2e/12; kütüphanedeki 14 Arduino devresi düzenlenebilir Arduino koduyla çalışır (int/circuit-library); üç seri port programı doğr/serial-mcu ve int/serial-monitor ile sınanır |
| Seri port (USART0) sekmesi: kartın yazdıkları her analizde (son 4096 bayt kart tamponunda, çalışma başına 64 KB kayıt), canlı simülasyonda gönderme (UTF-8, satır sonu seçimi, geçmiş), metin / onaltılık görünüm, zaman damgası, yazılımın kurduğu bit hızı ve çerçeve biçimi, monitör hızıyla uyum denetimi (ATmega328P veri sayfası sınırları), kayıt dosyası | ✅ | e2e/22; int/serial-monitor; birim/serial-log; paket/simulation `serial` |
| ADC girişinin veri sayfasındaki örnekle-tut anında örneklenmesi (ilk dönüşüm 13,5, sonrakiler 1,5 ADC saati) | ☑ | paket/simulation `adc-timing`; doğr/serial-mcu (ilk okuma 327 / 1023) |
| Arduino ADC ölçümünün besleme gerilimine oranlı olması; hızlı PWM görev oranı D = (OCR + 1) / 256 | ☑ | paket/simulation `mcu` |
| Makine kodu üreten C / Arduino derleyicisi | ✖ | Kod sekmesindeki program yorumlanır, HEX dosyası üretilmez; derlenmiş HEX yüklenebilir |
| SPICE netlist dışa aktarma (Dosya › Dışa Aktar › SPICE netlist): devrenin motorda çözülen hâli, `.model` kartları ve seçili analiz yönergesiyle | ✅ | e2e/07 (dosya diskten okunur); int/spice-export: netlist motorun SPICE içe aktarıcısıyla geri okunur (çözüm projeninkiyle 10⁻⁹ içinde aynı) ve **ngspice 45** ile çözülür (düğüm gerilimleri projeninkiyle göreli 10⁻⁶ içinde aynı); üreteç ayrıca paket/simulation içinde ngspice ile karşılaştırılmıştır (27 karşılaştırma). SPICE karşılığı olmayan davranışsal modeller (işlemsel yükselteç makrosu, 555, mikrodenetleyici…) dosyaya yazılmaz ve adlarıyla bildirilir |
| SPICE netlist içe aktarma | ✖ / ◐ | Motorun SPICE3 alt kümesi içe aktarıcısı paket düzeyinde vardır (paket/simulation), uygulamanın arayüzüne bağlı değildir: SPICE dosyası proje olarak açılamaz. ngspice çalışma zamanında kullanılmaz ve dağıtılmaz |
| Şematikteki Netlist bölümünün “SPICE metni” biçimi | ⚗ | Şematik modülünün okunabilir dökümü (bileşenler yorum satırıdır); simülatör girdisi değildir. SPICE dosyası için yukarıdaki dışa aktarma kullanılır |
| Türkçe tanılama: bağlanmamış uç, kısa devre, toprak yok, yakınsama, desteklenmeyen bileşen, sınır aşımı; çalıştırılamayan tarama için gerekçe (giriş ya da taranan kaynak yok) | ✅ / ☑ | e2e/07 (tanılama listesi), e2e/11 (girişsiz AC taraması); int/robustness, int/sweep-requests |
| İptal edilebilirlik, arayüzün kilitlenmemesi (iş parçacığı) | ✅ | e2e/09 (durdur); paket/simulation |
| Eskimiş sonucun uygulanmaması | ✅ | e2e/07 |
| Simülasyon geçmişi (alt panelde “Geçmiş” sekmesi): biten her analizin özeti (ağ gerilimleri ve bacak akımları için ilk, son, en küçük, en büyük, ortalama değer; analiz, durum, devrenin parmak izi) proje başına kullanıcı profilinde saklanır ve yeniden başlatmadan sonra yerindedir; iki çalışmanın karşılaştırılması (fark, yüzde fark, devre değişmiş mi), CSV olarak kaydetme, temizleme | ✅ | e2e/26 (iki çalışma, karşılaştırma, CSV dosyası diskten okunur, yeniden başlatma; yüzlerce noktalı zaman analizi birkaç kB özet olarak); int/simulation-history (gerçek çözümler, ana sürecin deposu); paket/core `simulation.history`. Dalga biçimi saklanmaz; proje başına 50 çalışma |
| LM386 ses yükselteci modeli (kazanç ağı 1–8 bacaklarındaki dış devreye göre) | ☑ | paket/simulation `analog` |
| Çekirdek kütüphanenin 0.12.0’da modeli olmayan 15 bileşeni (DHT11, DHT22, DS18B20, BMP280, MPU6050, SSD1306, ortak mod bobini, sekiz geliştirme kartı) | ☑ | Hepsinin modeli vardır; paket/simulation `models`, `sketch` |
| Genişleme paketinin bileşenleri: **1.577’si türünün modeliyle simüle edilir** (433 model), 113’ü yalnızca iletken | ☑ / ◐ | int/expansion-simulation (bağlamalar: her model bacağı parçanın bir bacağına, her parametre modelin aralığında; her parça tek başına çözülür); 0.12.0’daki 1.088 parça ailesinin referans devresinde ölçülür (2.122 ölçüm, `ACCURACY_REPORT.md`); paket/components `families`, `devices`. **Parça değerleri paketin doğrulanmamış verisidir**; arayüzden uçtan uca yalnızca örnek parçalar denendi (e2e/13, e2e/28) |
| Boşta kalan bacakların çalıştırmayı durdurmaması: ucu adıyla bildirir, kalan devre çözülür | ☑ | paket/simulation `loose-nodes`; int/expansion-simulation (1.793 bileşenin her biri tek başına) |
| Paket verisindeki hatalı iç bağlantıların düzeltilmesi (yalıtılmış direnç dizileri, ortak mod bobini: elemanın iki ucu tek ağ sayılmaz) | ☑ | paket/components `families`; int/expansion-simulation |

## 5. Sanal ölçü aletleri

| Alet | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Multimetre (DC/AC gerilim ve akım, direnç, süreklilik, diyot; 10 MΩ giriş, 0,1 Ω şönt) | ✅ | e2e/07, e2e/09 (DC gerilim); doğr/instruments (gerilim, akım, direnç) |
| Osiloskop (4 kanal; tepe-tepe, ortalama, RMS, frekans) | ✅ | e2e/08, e2e/09, e2e/11 |
| Fonksiyon üreteci (sinüs, kare, üçgen, darbe, DC; 50 Ω çıkış) | ✅ | e2e/11; doğr/instruments |
| Ayarlı DC güç kaynağı (akım sınırı, CV/CC) | ✅ | e2e/11; doğr/instruments (akım sınırı) |
| Lojik analizör (16 kanala kadar; kenar sayısı, frekans, yüksekte kalma) | ✅ | e2e/08; doğr/sweeps |
| Osiloskop ekranındaki örnekleri ve Grafik sekmesinde gösterilen serileri CSV olarak kaydetme (RFC 4180, SI temel birimleri, sayılar tam) | ✅ | e2e/22 (dosya diskten okunup periyot programla karşılaştırılır); birim/waveform-export |
| Probların bağlanması: bileşen + pin seçimi ya da 3D seçimden | ✅ | Listeden seçim e2e/07–11; “seçimden al” e2e/12 |
| Simülasyon tezgâhının yerleşimi: sığmayan sekmeler için oklar, 3D görünümle tezgâh arasında sürüklenen ayırıcı, dar tezgâhta alt alta sonuç tabloları, başarısız çalışmanın nedeni tezgâhta | ✅ | e2e/17 |

Bütün okumalar simüle edilen devre durumundan hesaplanır; alet ayarları ve problar projeyle kaydedilir.

## 6. Şematik

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| 3D’de kurulan devrenin şeması (aynı bileşen, pin ve ağ kimlikleri) | ✅ | e2e/07; int/schematic-from-3d |
| Otomatik şema çizimi: kaynaktan başlayan sütun yerleşimi, bağlantı noktaları, gövdelerden kaçınan hatlar, sayfaya sığdırma | ✅ / ◐ | e2e/16 (altı sembol, her ağ çizili); int/schematic-auto-draw (6–401 sembol). Sezgiseldir: yoğun devrelerde hatlar kesişebilir |
| Semboller, çekirdek kütüphane: 82 bağlı sembol + 14 üretilen blok sembol | ✅ | int/eda-library |
| Semboller, genişleme paketi: 536 parça düzenleyicinin genel sembolüyle, 1.142 parça üretilen blok sembolle; pin numaraları parçanın kendi numaraları | ✅ / ◐ | int/expansion-eda (1.678 parçanın her biri çizilir, her pinin sembolde karşılığı vardır); e2e/13. Parçaya özel çizilmiş sembol yoktur; bacak işlevleri doğrulanmamıştır |
| Şemadaki bileşen listesi büyük katalogla: 1.774 parça sunulur, bir kerede 200 satır gösterilir | ✅ | e2e/08; paket/pcb-schematic |
| Şemadan bileşen ekleme (tezgâhta “yerleştirilmeyi bekliyor”) | ✅ | e2e/08; int/schematic-to-3d |
| Hat çizme (mantıksal bağlantı; tezgâhta “çözülmemiş”) | ✅ | e2e/08; int/schematic-to-3d |
| Fiziksel bağlantının şemadan silinmesinin reddi | ✅ | e2e/08 |
| Değer / referans düzenleme, tek geçmişte geri alma | ✅ | e2e/07 |
| Toprak ve besleme sembolleri (referans düğümü) | ☑ | int/schematic-to-3d |
| Ağ etiketleri (ağ adı, aynı adla bağlama, sayfalar arası genel etiket), metin notu, çok sayfa; başka bir ağın adını taşıyan etiket reddedilir | ☑ | int/schematic-labels (uygulamanın çeviri katmanıyla); paket/pcb-schematic |
| Açık bağlantı noktaları (junction), bağlantısız pin işareti | ☑ | paket/pcb-schematic |
| Elektriksel kural denetimi (ERC) | ✅ | e2e/07 (tasarım denetimi); int/schematic-from-3d |
| Bağlantı listesi (netlist): şematikteki Netlist bölümü (JSON; dosyaya kaydetme) ve Dosya › Dışa Aktar | ✅ | e2e/07 (dosya projeyle pin pin karşılaştırılır); çekirdek dışa aktarımı kabuk/02 |
| Parça değerlerinin yazımı (direnç, kapasite, endüktans, pil gerilimi; diğerlerinde parça numarası); SI ön ekleri ve ondalık virgül (“100 µF”, “0,55 Ah”), LED renginin adı | ✅ | e2e/07 (ağ listesi); int/eda-library; paket/pcb-schematic (`format`) |
| 3D’de yapılan değişikliğin şemaya yansıması | ☑ | int/schematic-from-3d |
| Şematiği çizim olarak dışa aktarma, SVG / PDF (Dosya menüsü, komut paleti): her sayfa bir çizim sayfası; kâğıt (A4, A3, A2, Letter, Tabloid, çizime göre), yön, kenar boşluğu, ölçek, renkli / siyah-beyaz, çerçeve ve antet; önizleme. PDF vektöreldir, yazılar metindir, yazı tipleri gömülüdür | ✅ | e2e/25 (SVG diskten okunur, XML olarak ayrıştırılır ve yeniden çizilir; PDF diskten okunur: sayfa, kâğıt, gömülü yazı tipleri, metin, resim yok); int/drawing-export (üç kütüphane devresi, 0.10.0 ile kaydedilmiş dört proje; proje değişmez); paket/pcb-schematic `drawing` (her hat bacaktan bacağa, bildirilen ölçek ve konumda). Bir SVG tek sayfadır; PDF kâğıdı tam noktaya yuvarlanır (en çok 0,18 mm) |

## 7. PCB tasarımı

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Devrenin karta aktarımı (breadboard ve kablolar hariç; eksik ayak izi için karar) | ✅ | e2e/07; int/pcb-workflow |
| Ayak izi önerisi: karta lehimlenmeyen parçaya bağlantı elemanı (kaynak ve motor → vidalı klemens, diğerleri → pin başlığı); bildirimden tek tıkla “Önerileni Ata” | ✅ | e2e/07, e2e/16; paket/pcb-schematic (`syncDecisions`); int/pcb-auto-flow |
| Otomatik Yerleştir: kart dışında bekleyen ayak izlerini bağlantılarına göre karta dizer; dikdörtgen kart gerekirse büyür | ✅ / ◐ | e2e/16; int/pcb-auto-flow (altı devre); paket/pcb-schematic (`autoPlace`: 11 örnek kart, kilitli ve yolu bağlı ayak izleri, dikdörtgen olmayan kart). Sezgiseldir; yoğun kartta elle düzeltme gerekir |
| Sıfırdan kurulan devre yalnızca otomatik adımlarla üretim dosyalarına ulaşır (öneri → aktarma → yerleşim → yönlendirme → DRC → dosyalar) | ✅ | e2e/16 (arayüzden, fareyle); int/pcb-auto-flow: altı devrenin altısı tam yönlenir, DRC bulgusuz |
| Ayak izi atama | ✅ | e2e/07 |
| Ayak izi yerleştirme (sürükleme), döndürme, yüz değiştirme | ✅ / ☑ | Sürükleme e2e/07; döndürme ve yüz değiştirme paket/pcb-schematic |
| Otomatik yönlendirme (iş parçacığında, iptal edilebilir) | ✅ | e2e/07; ölçek: `PERFORMANCE_REPORT.md`. 0.12.0: büyük ve boş kartta var olan yol bulunur (önce “arama sınırı”), delikli pedler arası bağlantı yüzey montaj pedi az olan yüze konur, aynı kart ayak izi kimliklerinden bağımsız hep aynı yönlendirilir (paket/pcb-schematic `routing-zones-sync`); 226 kütüphane kartı tam yönlenir (int/circuit-library) |
| Kartı Sığdır: dikdörtgen kartı içeriğini alan en küçük boyuta ayarlar (tek geri alma adımı, hiçbir şey taşınmaz); otomatik yerleşimden sonra öneri | ✅ | e2e/16 (öneri → tek tık → geri al → araç çubuğu); paket/pcb-schematic (`fitBoard`, `ui`); int/pcb-auto-flow, int/circuit-library (sığdırılmış 226 kart tam yönlenir). Çokgen sınırda çalışmaz |
| Kart boyutunu elle yazma (genişlik, yükseklik), kalınlık, bakır katman yapısı | ☑ | paket/pcb-schematic (`ui`, `pcb`) |
| Elle yol çizme, via, yol genişliği | ☑ | paket/pcb-schematic |
| Bakır alanlar (zone) ve dolgu | ☑ | paket/pcb-schematic |
| Kart dış hattı, kesikler, delikler, serigrafi yazısı, ölçüm | ☑ | paket/pcb-schematic |
| Bakır katmanlar: 1, 2, 4 | ☑ | paket/pcb-schematic (örnekler: iki ve dört katmanlı kartlar) |
| Tasarım kuralı denetimi (DRC) | ✅ | e2e/07, e2e/09 |
| Devre değişince mevcut bakırın korunması ve işaretlenmesi | ☑ | int/pcb-workflow |
| Doğrulanmış ayak izleri, çekirdek kütüphane | ◐ | 96 parçanın 67’si bağlı: 48 doğrulanmış, 17 uyumlu, 2 doğrulanmamış (`tests/unit/capabilities`). **29 parçanın kendi ayak izi yoktur** (üçü tezgâh ölçü aletidir); karta bir bağlantı elemanıyla aktarılırlar. Yerleşik 47 desenin 42’si üretici belgesiyle doğrulanmıştır (paket/pcb-schematic `libraries`); 0.12.0’da SIP-9 direnç ağı deseni eklendi |
| Referans yazısı serigrafinin üstüne yazılmaz (ayak izinin en üst çiziminin üzerine konur) | ☑ | paket/pcb-schematic (`pcb`: 47 yerleşik desen); int/expansion-eda (389 üretilmiş desen) |
| Ayak izleri, genişleme paketi: 1.678 parça — 909’u yerleşik ayak iziyle (739 doğrulanmış, 64 doğrulanmamış, 106 kablo pedi sırası), 769’u modelden üretilen 389 lehim deseniyle | ✅ / ◐ | int/expansion-eda (her parçanın her pin numarasının pedi vardır; 389 desenin her biri düzenleyicinin doğrulayıcısından ve kural denetiminden geçirilir; her parça karta aktarılır); e2e/13 (aktarma, yönlendirme, DRC). **Üretilmiş desenler doğrulanmamıştır**; ikisi varsayılan kurallarla ihlal verir |
| Karta lehimlenmeyen parçalar (123): uç başına bir kablo pedi | ✅ | int/expansion-eda |
| Çok sayıda parçanın karta aktarımı (park satırları, belge koordinat sınırının içinde); yüksek ayak izleri kartın üstüne değil altına park edilir | ☑ | paket/pcb-schematic (`syncParking`); int/expansion-eda. Art arda büyük aktarımlar üst üste gelebilir |

## 8. 3D PCB

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Yönlendirilmiş kartın 3D görünümü | ✅ | e2e/07 |
| Kütüphane modellerinin pedlere hizalı yerleşimi | ✅ / ◐ | e2e/07; doğr/model-placement: çekirdek kütüphanede 67 ayak izinden 66’sı hizalı. Hizalanamayan model (Arduino Uno) yerine sade gövde gösterilir |
| Bağlantı elemanlarının gövdeleri: vidalı klemens (vidalar, kablo girişleri) ve pin başlığı (şerit, pinler) | ☑ | paket/pcb-schematic (`viewer3d`); görünüş resimlerle gözden geçirildi |
| Genişleme paketinin modelleri kartta | ✅ | e2e/13; int/expansion-eda: karta lehimlenen 1.555 parçanın tamamı pedlerinin üzerinde (en büyük sapma 0,275 mm). Karta lehimlenmeyen 123 parçanın modeli karta konmaz |

## 9. Üretim dışa aktarımı

| Biçim | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Gerber X2 (bakır, maske, serigrafi, kart kenarı) | ✅ | e2e/07 (başlıklar diskten okunur); int/pcb-workflow (bağımsız ayrıştırıcılar: `gerber-parser`, `pcb-stackup`) |
| Excellon delik dosyası | ✅ | e2e/07 (delik sayısı); int/pcb-workflow |
| Malzeme listesi (BOM, CSV) | ✅ | e2e/07; int/pcb-workflow |
| Yerleştirme dosyası (pick-and-place, CSV) | ✅ | e2e/07; int/pcb-workflow |
| Üretim ZIP paketi + rapor | ✅ | e2e/07 |
| Kart çizimi, SVG / PDF (belgeleme ve 1:1 baskı için; üretici dosyası değildir): katman seçimi (her katman ayrı SVG grubunda), alttan aynalı görünüm, ped numaraları, ölçek çubuğu, Excellon dosyasıyla aynı delik tablosu; siyah-beyazda bakır bölgeler Gerber dosyasındaki çokgenlerle dolu çizilir ve dolgu güncel değilse çizim için yeniden hesaplanır | ✅ | e2e/25 (1:1 PDF’in **içinde** ölçülen kart sınırı, çerçeve ve ölçek çubuğu 0,02 mm içinde; delik tablosu; kart ölçüsünde sayfaya alt bakır baskısı); int/drawing-export (delik tablosu = Excellon; baskıdaki bölge halkaları = Gerber bölgeleri; proje değişmez); paket/pcb-schematic `drawing` (dolgu çokgenleri nokta nokta; eski dolgu çizilmez). Bir yazıcıda basılarak ölçülmedi |
| “Üretime hazır” etiketi | ◐ | Doğrulanmamış bir desen ya da DRC hatası varsa rapor `blocked` (“Engellendi”) olur ve hangi parçanın hangi deseni kullandığını yazar; engel yoksa `not_reviewed` (“İncelenmedi”) kalır, kullanıcı raporu ve dosyaları incelediğini işaretlerse `reviewed_by_user` olur. Uygulama hiçbir kartı kendiliğinden “üretime hazır” diye etiketlemez. Bir üreticiye gönderilerek doğrulama yapılmamıştır |

## 10. Uygulama kabuğu

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Türkçe arayüz (varsayılan), İngilizce seçeneği | ✅ | e2e/06, kabuk/01 |
| Beş çalışma alanı, Ctrl+1…5 | ✅ | e2e/06 |
| Komut paleti (Ctrl+K, Ctrl+Shift+P, Görünüm menüsü): o anda çalıştırılabilen komutlar; Türkçe harf ve büyük/küçük harf ayırmayan, baş harfleri ve yazım hatasını kabul eden arama; son kullanılanlar başta; klavyeyle gezinme. Komutlar menülerdeki işlemlerin aynısıdır (paletten silme tek proje komutudur ve geri alınır); projedeki parçalar referansla bulunur, kütüphane parçaları tezgâha konur | ✅ | e2e/24 (yedi test: arama, klavye, seçim, silme ve geri alma, analiz türü, projesiz durumda yalnızca dosya komutları, yeniden başlatmadan sonra son komutlar); birim/command-catalogue. Düzenleyicilerin kendi araçları ve tezgâh sekmeleri komut değildir (`KNOWN_LIMITATIONS.md` §6a) |
| Sağ tık menüleri: proje gezgininde parça, ağ ve bağlantı satırları (klavyeden menü tuşu / Shift+F10 ile de); kütüphane satırları (tezgâha koy, sık kullanılan) | ✅ | e2e/24 (gezgin: fareyle ve Shift+F10 ile), e2e/27 (kütüphane: fareyle) |
| Çalışma alanı yerleşimleri: dört hazır yerleşim, adla kaydedilen en çok sekiz yerleşim (çalışma alanı, açık paneller, genişlikler); ayarlarda saklanır | ✅ | e2e/24 (hazır yerleşim, kaydetme, uygulama, yeniden başlatma); paket/core `settings.workspace` (eski ayar dosyası değişmeden okunur; bozuk kayıtlar atılır) |
| Proje gezgininde süzgeç ve ok tuşlarıyla gezinme; seçimler arasında geri / ileri (Alt+← / Alt+→); Ctrl+F ile arama alanı | ✅ | e2e/27; birim/selection-trail |
| Katlanabilir paneller, tam ekran çalışma alanı, 1024×640’tan büyük pencereler | ✅ | kabuk/01, e2e/05 |
| Modül yöneticisi (gerçek sürümler), hakkında, yardım, kısayollar (Genel / 3D tezgâh / Şematik / PCB grupları, fare hareketleri), lisans bildirimleri | ✅ | e2e/06, e2e/18, kabuk/01 |
| Tanılama paneli ve yerel günlük | ✅ | kabuk/01, e2e/05 |
| Güvenlik sıkılaştırması (bkz. `SECURITY_REPORT.md`) | ✅ | e2e/05 |
| Windows kurulum programı ve taşınabilir arşiv | ◐ | Üretildi ve içerikleri doğrulandı (`verify:release`: paketlenmiş uygulama ve açılmış arşiv çalıştırıldı, 1.793 tanım); kurulum programı çalıştırılarak denenmedi; imzasız |
| Otomatik güncelleme, telemetri | ✖ | Bilinçli olarak yok |

## 11. Araçlar (0.15.0)

Sınırlar: `KNOWN_LIMITATIONS.md` §9.

| Özellik | Durum | Kanıt / açıklama |
| --- | --- | --- |
| Sade şematik: parça seçici, parça listesi, küçük resim, şemada canlı çalışma, problar | ✅ | e2e/30 |
| Sade PCB: dört adım; 3D PCB’de katmanlara ayırma | ✅ | e2e/30 |
| Akım okları, ısı renkleri, yanan parça ve nedeni | ✅ | e2e/30; sıcaklık bir tahmindir (`tests/unit/strain`) |
| Geri sarma, hata ayıklama, seri çizici | ✅ | e2e/31 |
| Protokol çözücü (I²C, SPI, UART), bellek göstergesi | ☑ | paket/simulation `instruments/protocols`, `tests/unit/live-tools`; bellek göstergesi tahmindir |
| Dersler, bulmacalar, ödev | ✅ | e2e/31 |
| Devremde ne yanlış? | ✅ | e2e/30; int/advisor |
| Tolerans denemesi, pil ömrü, arıza bulma | ✅ | e2e/32; int/circuit-trials |
| Montaj kılavuzu (PDF), alışveriş listesi, kutu (STL), KiCad projesi, SPICE içe aktarma | ✅ | e2e/32; KiCad çıktısı ayrıca KiCad 10 ile (`npm run verify:kicad`). Kutu basılmadı |
| Sanal ortam, robot pisti, kısa video | ✅ | e2e/33 |
| Buzzer ve hoparlör sesi | ☑ | `tests/unit/sound` |
| ESP32, Pico ve Mega uygulamada baştan sona | ✅ | e2e/34 |
| İlk açılış turu, 3D’de sağ tık menüsü | ✅ | e2e/35 |
| Sanal WiFi: web sayfası, HTTP, MQTT | ✅ | e2e/36; gerçek ağa çıkmaz |
| Bloklarla kodlama | ✅ | e2e/37; her blok her kartta derlenir |
| MicroPython (ESP32, ESP8266, Pico, Pico W) | ✅ | e2e/38 |
| Yazıdan devre, kod açıklayıcı | ✅ | e2e/39 |
| Dil modeli, fotoğraftan devre | ⚗ | e2e/39 taklit bir sunucuyla; gerçek bir hizmetle ve gerçek fotoğraflarla ölçülmedi |
| Gerçek karta yükleme, seri monitör, dijital ikiz | ⚗ | e2e/40 taklit bir kartla; derleme gerçek `arduino-cli` ile. Fiziksel kartta denenmedi |
| Kendi parçanı ekle | ✅ | e2e/41 |
| Bağlantıyla paylaşma, topluluk galerisi, birlikte çalışma | ✅ | e2e/42; birlikte çalışma aynı bilgisayarda iki pencereyle |
| Tarayıcı sürümü | ✅ | e2e/43; Chrome’da elle de denendi |
| Kurulum, güncelleme, kaldırma | ✅ | `kurulum.yml` (Windows Server 2025 ve 2022) |
| Kod imzası | ✖ | Sertifika yok; zincir hazır (`docs/IMZALAMA.md`) |
