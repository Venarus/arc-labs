# Teslim Raporu (COMPLETION_REPORT) — NOTREDA Labs PC 4/5, `@notreda/simulation`

Bu rapor, modülün gerçek durumunu anlatır. Sayısal değerlerin tamamı bu depodaki betiklerle bu makinede üretilmiştir
(`TEST_REPORT.md`, `ACCURACY_REPORT.md`, `PERFORMANCE_REPORT.md`, `examples/README.md`); elle yazılmış sonuç yoktur.

## 1. Özet

| Başlık | Durum |
|---|---|
| Bağımsız derlenebilirlik / sınanabilirlik | ✓ `npm ci && npm run verify` (tip denetimi + testler + derleme + duman testi) başarıyla tamamlandı |
| Otomatik testler | **575 / 575 geçti** (21 test dosyası) |
| Bağımsız referansa karşı sayısal ölçüm | **489 ölçüm, tamamı tolerans içinde** |
| Örnek devreler | **19 / 19 doğrulandı** (71 denetim) |
| Gerçek tarayıcı senaryoları (sınama uygulaması, Chrome 158 başsız) | **8 / 8 geçti**; gerçek ekran görüntüleri `docs/screenshots/` |
| Başarım ölçümü | 27 koşu (10–1000 bileşen), tamamı `completed` |
| Diğer dört modülle bütünleştirme | **YAPILMADI / DOĞRULANMADI** (modüller erişilebilir değil) |
| PC 1'e aktarım için hazırlık | Hazır; aşağıdaki açık konularla (bölüm 14–15) |

Kod hacmi: `src/` 92 dosya ≈ 26 200 satır (bunun ≈ 1 600 satırı sınama uygulaması), `tests/` 25 dosya ≈ 9 600 satır, `examples/`,
`benchmarks/`, `scripts/` ≈ 2 700 satır TypeScript.

## 2. Uygulanan özellikler

| Görev bölümü | Uygulanan |
|---|---|
| §6 Bağlantı motoru | Ağ + kablo + bileşen içi bağlantı grupları üzerinde birleşim kümesi; toprak referansı; birden çok bağımsız devre; açık bağlantı noktası (`junction`); breadboard şeritleri ve güç rayları (830 / 400 / 170 delik); atlama teli; anahtar denetimli bağlantılar. Algılananlar: bağlı olmayan bileşen, boşta düğüm, eksik toprak, geçersiz bacak, kopuk kablo, yinelenen kimlik, tutarsız ağ, desteklenmeyen bileşen, çakışan ideal gerilim kaynakları, geçersiz parametre. Geometri hiçbir zaman kullanılmaz. |
| §7 Çözücü | MNA; yoğun LU ve seyrek LU (en küçük derece + eşik pivotlama + yeniden ayrıştırma); tekillik algılama; Newton–Raphson (artık + değişim + sınırlama ölçütleri); yapılandırılabilir toleranslar; açık başarısızlık durumu. |
| §8 DC | Çalışma noktası (Newton → gmin adımlama → kaynak adımlama), DC taraması; düğüm gerilimleri, bacak akımları, güç, kaynak akımı, toplam güç, eşdeğer direnç. |
| §9 AC | Karmaşık MNA; doğrusal/onluk/oktav tarama; aktarım işlevi; Bode verisi; −3 dB kesim; rezonans (tepe/çentik, bant genişliği, Q); doğrusal olmayan aygıtların çalışma noktasında doğrusallaştırılması. |
| §10 Geçici durum | Yamuk / geri Euler; uyarlamalı adım (LTE); kırılma noktaları; ayrık olay konumlama; başlangıç koşulları; DC, sinüs, darbe/kare, üçgen, PWL kaynaklar; duraklat / sürdür / iptal; sınırlı bellekli kayıt (seyreltme veya halka). |
| §11 Doğrusal olmayan modeller | Diyot (doğrultucu, küçük sinyal, Schottky ön ayarları), zener, LED, RGB LED, BJT (NPN/PNP, Gummel–Poon), MOSFET (N/P, düzey 1), işlemsel yükselteç makro modeli; sınırlama, taşma koruması, parametre doğrulama, yineleme sınırı, açık yakınsama hatası. |
| §12 Sayısal mantık | 4 değerli olay güdümlü çekirdek; AND/OR/NOT/NAND/NOR/XOR/XNOR/tampon; D ve JK flip-flop; sayıcı; kaydırmalı kaydedici (74HC595); CD4017; saat kaynağı; mantık girişi; yayılım gecikmesi; çıkış çakışması, kararsız döngü ve olay sınırı algılama. |
| §13 Karma sinyal | Eşik algılayıcı giriş köprüsü (histerezisli), Thévenin çıkış köprüsü (çıkış direnci, geçiş süresi, üç durumlu, açık toplayıcı), besleme izleme, zaman eşzamanlaması, DC yerleşmesi. |
| §14 Bileşen kaydı | 113 kayıt; açık yetenek durumu; uygulanmamış bileşenler için kayıt arayüzü (sahte davranış yok); sensörler için açık çevresel girişler. |
| §15 SPICE | Ayrıştırıcı, içe aktarıcı (R C L V I D Q M E G F H X, `.model`, `.subckt`, `.param`, `.op/.dc/.ac/.tran`), netlist üretici, arka uç arayüzü, ngspice (WebAssembly) ile karşılaştırma testleri; komut yönergelerinin reddi; dosya erişimi yalnızca geri çağrıyla. |
| §16 Mikrodenetleyici | Arduino Uno R3 / Nano (ATmega328P, avr8js): Intel HEX yükleme, flash/RAM, işlemci yürütme, GPIO, zamanlayıcılar, PWM, ADC, USART (bayt düzeyi), INT0, sıfırlama, saat frekansı, çevrim sınırı; yerleşik AVR çevirici ve 8 özgün örnek yazılım. |
| §17 Sanal cihazlar | Multimetre (DC/AC gerilim ve akım, direnç, süreklilik, diyot; yükleme etkisi; enerjili devrede direnç uyarısı), osiloskop (çok kanal, zaman tabanı, tetikleme, imleçler, otomatik ölçümler), fonksiyon üreteci, CV/CC güç kaynağı, mantık analizörü. |
| §18 3B çıktıları | LED parlaklığı, RGB, motor hızı/yönü, röle, anahtar, yedi parçalı gösterge, sayısal seviyeler, bileşen gerilimi/akımı/gücü, uyarılar; türetimler belgeli. |
| §19 Tanılama | 63 kararlı kod; Türkçe (varsayılan) ve İngilizce metinler; etkilenen bileşen/bacak/ağ kimlikleri; simülasyon hatası ↔ elektriksel uyarı ayrımı; yalnızca doğrulanmış veya yapılandırılmış sınırlar. |
| §20 Genel API | Bölüm 20'deki tüm işlemler (`API_REFERENCE.md`); eskimiş sonuç koruması (`snapshotId`). |
| §21 Başarım | Seyrek yapılar, matris deseninin yeniden kullanımı, tipli diziler, sınırlı kayıt, yapılandırılabilir sınırlar, işçi yürütmesi, hızlı iptal; ölçümler `PERFORMANCE_REPORT.md`. |
| §22 Sınama uygulaması | React + Vite, tamamen Türkçe, mat siyah/kömür; örnek seçimi, SPICE içe aktarma, analiz yapılandırması, başlat/duraklat/durdur, tablolar, dalga biçimi/Bode/sayısal çizimler, multimetre, osiloskop, tanılama, başarım; hesap Web Worker içinde. |
| §23 Örnekler | 19 zorunlu örneğin tamamı; her biri devre, bağlantı, parametreler, bağımsız beklenen değerler, ölçülen sonuçlar, doğrulama durumu ve sınırlamalarla (`examples/`). |
| §25 Yapı | İstenen klasörler ve dosyalar; JSON şemaları (`contracts/`). |

## 3. Tamamlanmayan / uygulanmayan özellikler

- **Mikrodenetleyiciler:** Arduino Mega 2560, Leonardo, Micro, ESP32, ESP8266, STM32, Raspberry Pi Pico / Pico W **uygulanmadı**
  (yalnızca kayıt arayüzü). ATmega328P'de EEPROM, SPI, I²C, gözetim zamanlayıcısı, uyku kipleri, analog karşılaştırıcı ve
  önyükleyici emüle edilmez; USART bit düzeyinde değildir.
- **Bileşen modelleri:** 34 kayıt `not-implemented` durumundadır: yukarıdaki 8 mikrodenetleyici kartı ve 26 bileşen türü (LCD/OLED
  ekranlar, servo ve adım motorları, ultrasonik/PIR/Hall/IR sensörleri, DHT11, fototransistör, mikrofon, hoparlör, pasif buzzer,
  7805/LM317/AMS1117 düzenleyiciler, optokuplör, triyak, tristör, kristal, transformatör, sigorta, NeoPixel, L298N, DS3231, 24C02).
  LM386 modeli **deneyseldir**.
  PC 3'ün 100 bileşenlik kütüphanesi görülmediğinden kapsam bu kütüphaneye göre ÖLÇÜLMEMİŞTİR.
- **Analizler:** gürültü, kutup-sıfır, duyarlılık, bozulma, Monte Carlo, sıcaklık taraması, parametre taraması yok.
- **SPICE:** yalnızca belgelenmiş alt küme (ifadeli `.param`, davranışsal kaynaklar, iletim hatları, karşılıklı endüktans, JFET,
  MOSFET düzey ≥ 2 ve `.ic/.nodeset/.step` desteklenmez).
- **Karma sinyal:** X seviyesi analog sınırdan yayılmaz; girişlerin akımı/kapasitesi yoktur; karmaşık karma sinyal tümdevreleri
  (ADC/DAC, PLL) doğrulanmadı.
- **Üretici onaylı model yok:** tüm yarı iletken ve tümdevre modelleri basitleştirilmiş/davranışsal modellerdir.
- **Yapılmayan doğrulamalar:** fiziksel donanım karşılaştırması; Electron içinde çalıştırma; avr-gcc/Arduino çekirdeğiyle derlenmiş
  yazılımlar; kod kapsamı ölçümü; Windows 11, Linux, macOS üzerinde çalıştırma.

## 4. Desteklenen analiz türleri

`dc` (çalışma noktası), `dc-sweep`, `ac` (küçük sinyal), `transient` (büyük sinyal zaman alanı), `digital` (olay güdümlü),
`mixed` (sayısal bileşen içeren devrelerde geçici durum analizinin raporlanan türü).

## 5. Model sayıları

| | Sayı |
|---|---:|
| Kayıtlı model (toplam) | **113** |
| Uygulanmış model (davranışı olan) | **79** |
| — tam uygulanmış ve doğrulanmış | 20 |
| — basitleştirilmiş ve doğrulanmış | 58 |
| — deneysel | 1 (`lm386`) |
| **Doğrulanmış model** (otomatik testi olan) | **78** |
| Uygulanmadı (yalnızca kayıt arayüzü) | 34 |

Liste, sınırlamalar ve test eşlemesi: `COMPONENT_COMPATIBILITY.md`, `SIMULATION_MODEL_CATALOG.json`. Görev tanımındaki öncelikli
bileşenlerin (bölüm 14) tamamı kayıtlıdır; LM386 dışında hepsi doğrulanmış durumdadır.

## 6. Desteklenen mikrodenetleyiciler ve çevre birimleri

- **Kartlar:** Arduino Uno R3, Arduino Nano (Classic) — ATmega328P (avr8js 0.21.1 çekirdeği).
- **Sınanan çevre birimleri:** GPIO (çıkış, giriş, iç çekme dirençli giriş), Timer0 hızlı PWM, Timer1 CTC, USART0 gönderme/alma
  (bayt düzeyi), ADC, INT0 dış kesmesi, RESET, yapılandırılabilir saat frekansı, çevrim sınırı.
- **avr8js'ten gelen ancak burada ayrıca sınanmayan:** Timer2, zamanlayıcı kesmeleri, INT1, PCINT.
- Ayrıntı: `MICROCONTROLLER_SUPPORT.md`.

## 7. Ölçülen sayısal doğruluk

Kaynak: `ACCURACY_REPORT.md` (489 ölçüm). Alan bazında en büyük hata:

| Alan | Ölçüm | En büyük göreli hata | Not |
|---|---:|---:|---|
| Doğrusal cebir | 22 | 2,9·10⁻¹⁶ | makine duyarlığı |
| DC — doğrusal | 73 | 1,5·10⁻¹⁵ | analitik çözümler, KCL artığı, güç dengesi |
| DC — doğrusal olmayan | 79 | 3,3·10⁻⁷ | Lambert W / ikiye bölme referansları |
| AC | 39 | 7,9·10⁻⁷ | analitik aktarım işlevleri; faz için en büyük mutlak hata 0,046° (−270° asimptotu) |
| Geçici durum | 31 | 8,4·10⁻⁴ | RLC sönümlü salınım periyodu; RC %63,2 noktası ≈ 10⁻⁶ (örnek devre) |
| Sayısal zamanlama | 12 | 0 (mutlak ≤ 2,2·10⁻¹⁶) | pikosaniye tam sayı zaman |
| Karma sinyal | 21 | 2,0·10⁻⁴ | saat sürümlü RC |
| Tümdevre modelleri | 22 | 8,6·10⁻³ | NE555 ders kitabı formülü (fark: boşaltma anahtarı direnci, belgeli) |
| Sensörler | 17 | 6,4·10⁻¹⁴ | |
| Çıkış bileşenleri | 17 | 5,6·10⁻⁴ | röle bobin akımı |
| Sanal cihazlar | 30 | 1,3·10⁻⁴ | osiloskop RMS |
| SPICE | 14 | 5,8·10⁻⁴ | `.tran` RC |
| **ngspice 45.2 karşılaştırması** | 27 | 3,3·10⁻⁷ | DC; fark fiziksel sabit sürümlerinden |
| Mikrodenetleyici | 14 | 1,7·10⁻¹¹ | G/Ç kenar zamanları çevrim-kesin (hata 0) |
| Örnek devreler | 71 | 1,2·10⁻² | en büyük değer transistör anahtarın **el hesabı** karşılaştırmasıdır (tolerans %3) |

Bu değerler modellerin kendi denklemlerine ve bağımsız referanslara göre sayısal doğruluktur; gerçek parçalara uygunluk
(model doğruluğu) ayrı bir konudur ve basitleştirilmiş modeller için **iddia edilmez**.

## 8. Test sonuçları

- `npm run typecheck`: hatasız (TypeScript 7.0.2, strict).
- `npm test`: **21 dosya, 575 test, 575 geçti, 0 kaldı, 0 atlandı** (`TEST_REPORT.md`, `reports/test-results.json`).
- `npm run examples`: 19 / 19 doğrulandı.
- `npm run build`: kitaplık (`dist/`, ESM + `.d.ts`) ve sınama uygulaması (`dist-preview/`) üretildi.
- `npm run smoke`: derlenmiş paket tüketici gözüyle çalıştı (doğrudan motor + `worker_threads` işçisi).
- `npm run e2e`: 8 / 8 gerçek tarayıcı senaryosu (Chrome 158, başsız; Web Worker içinde simülasyon; sayfa hatası 0).
- Derlenmiş bildirimler (`dist/*.d.ts`) ayrı bir tüketici projesinde `skipLibCheck: false` ile tip denetiminden geçti
  (`moduleResolution: bundler`).

Geliştirme sırasında testlerin ortaya çıkardığı ve **düzeltilen** kusurlar arasında şunlar vardır: bilinmeyen sonda türünde
işlenmemiş istisna; işçi istemcisinin DOM `Worker` tipiyle uyumsuz arayüzü; model kataloğunda var olmayan test dosyasına başvuru;
bağlanmamış bacak başına ayrı tanılama (çok bacaklı kartlarda gürültü); bellek içermeyen devrelerde mantık geçişlerinin adım
fırtınasına yol açması; geçici durumda her adımda gereksiz sınır denetimi (1000 bileşende ≈ 5 kat yavaşlama).

## 9. Ölçülen başarım

Kaynak: `PERFORMANCE_REPORT.md` (Intel Core i5-12400, 7,33 GB RAM, Windows 10, Node 24.23.0; her koşu ayrı süreç, 5 tekrarın medyanı;
makine ölçüm sırasında başka uygulamalarca da kullanılıyordu).

| Devre (≈ 1000 bileşen) | Bilinmeyen | Medyan süre | Tepe RAM (Node dahil) | Sayısal hata |
|---|---:|---:|---:|---:|
| Doğrusal DC — direnç merdiveni | 501 | 43 ms | 100 MB | 8,4·10⁻¹³ |
| Doğrusal olmayan DC — 500 LED kolu | 1000 | 50 ms | 118 MB | 4,7·10⁻¹² |
| Geçici durum — RC kaskadı, 211 adım | 1001 | 118 ms (≈ 1 800 adım/s) | 137 MB | 1,7·10⁻⁵ |
| AC — 101 frekans noktası | 1001 | 112 ms | 139 MB | 7,7·10⁻¹⁶ |
| Sayısal — 1000 evirici, ≈ 61 000 olay | — | 77 ms | 127 MB | 0 |
| Karma — Arduino Uno + LED, 50 ms | 28 | 142 ms (≈ 5,6 M çevrim/s; gerçek zamanın 0,35 katı) | 82 MB | 0 |
| Saf sayısal — Arduino Uno, 200 ms | — | 48 ms (≈ 66 M çevrim/s; gerçek zamanın 4,2 katı) | 72 MB | 0 |

Node çalışma zamanının boş taban belleği ≈ 65 MB'tır. 10 / 50 / 100 / 500 bileşenli ölçümler raporun tam tablosundadır.
1000 bileşenin üzerindeki devreler ölçülmemiştir.

## 10. Bilinen sınırlamalar

1. Paylaşılan sözleşme yerel varsayımdır; PC 1 şemasıyla alan düzeyinde uyum **doğrulanmamıştır** (`SHARED_CONTRACT.md`).
2. Modeller basitleştirilmiştir: sıcaklık bağımlılığı yalnızca diyot/BJT doyma akımında ve sensörlerde; parazitik etkiler, gürültü,
   tolerans dağılımı, yaşlanma yok. Üretici düzeyinde doğruluk iddia edilmez.
3. İşlemsel yükselteç makro modeli: ortak mod aralığı, ikinci kutup, PSRR/CMRR yok; simetrik iki kararlı devrelerde DC çözümü
   kararsız orta noktayı bulabilir (geçici durum analizi gerçek davranışı gösterir).
4. NE555 boşaltma anahtarı 10 Ω dirençle modellenir; küçük R1 değerlerinde ideal formülden sapma büyür (R1 = 1 kΩ için ≈ %1).
5. Karma sinyal: giriş eşikleri ideal; X analog tarafa orta ray olarak yansır; mikrodenetleyici girişleri 20 µs eşzamanlama
   aralığıyla örneklenir.
6. DC / AC analizinde mikrodenetleyici yürütülmez (bacaklar sıfırlama durumunda).
7. Sayısal analizde analog bileşenler (çekme direnci, raya bağlı anahtar ve kaynak dışında) yok sayılır ve bildirilir.
8. Sınır (rating) uyarıları yalnızca doğrulanmış veya açıkça verilmiş değerlerle üretilir; CD4017, LM35, TMP36 için doğrulanmış
   sınır değeri eklenmemiştir. Simülasyon, fiziksel devrenin güvenliğini garanti etmez.
9. Multimetre her ölçümde motoru yeniden çalıştırır (büyük devrelerde işçi içinde çağrılmalıdır).
10. Karma analizde ATmega328P emülasyonu gerçek zamanın altındadır (ölçülen ≈ 0,35×).
11. Sınama uygulaması bir geliştirme aracıdır; devre düzenleme, 3B görünüm veya şema çizimi içermez.

## 11. Bağımlılık sürümleri (`package-lock.json`, lockfileVersion 3)

| Tür | Paket | Sürüm | Lisans |
|---|---|---|---|
| Çalışma zamanı | avr8js | 0.21.1 | MIT |
| Geliştirme | typescript | 7.0.2 | Apache-2.0 |
| Geliştirme | vite | 8.4.1 | MIT |
| Geliştirme | @vitejs/plugin-react | 6.3.0 | MIT |
| Geliştirme | vitest | 5.1.2 | MIT |
| Geliştirme | react, react-dom | 19.3.1 | MIT |
| Geliştirme | @types/node / @types/react / @types/react-dom | 24.19.4 / 19.3.3 / 19.3.0 | MIT |
| Geliştirme | ajv | 8.20.0 | MIT |
| Geliştirme | eecircuit-engine (ngspice 45.2 WASM) | 1.9.0 | MIT |

Geliştirme ortamı: Node.js 24.23.0, npm (Node ile gelen). Three.js, Blender ve Electron bu modülün bağımlılığı değildir.

## 12. Lisans yükümlülükleri

- NOTREDA Labs için lisans **seçilmedi** (`UNLICENSED`, `private`).
- Dağıtımda `avr8js` MIT bildirimi eklenmelidir. Sınama uygulaması dağıtılırsa React (MIT) bildirimi de gerekir.
- ngspice yalnızca geliştirme sırasında referans olarak kullanılır; ürünle dağıtılmaz. Dağıtılmak istenirse lisansı ayrıca
  incelenmelidir (yapılmadı).
- Üretici SPICE modeli, üçüncü taraf aygıt yazılımı veya kopyalanmış benzetici kodu içermez. Ayrıntı: `LICENSE_NOTICES.md`.

## 13. Derleme ve çalıştırma

```powershell
cd NOTREDA_LABS_PC04
npm ci
npm run verify        # typecheck + test + build + smoke
npm run dev           # sınama uygulaması: http://127.0.0.1:5173
```

Diğer komutlar: `README.md`. Node.js `^22.18.0` veya `>=24` gerekir (betikler TypeScript dosyalarını doğrudan çalıştırır).
`node_modules/`, `dist/` ve `dist-preview/` teslimata dahil değildir; `npm ci` ve `npm run build` ile yeniden üretilir.

## 14. Entegrasyon gereksinimleri

1. PC 1, proje anlık görüntüsünü `Project` biçiminde (veya bir dönüştürücüyle) vermelidir; her bağlantı bileşen kimliği + bacak
   kimliği taşımalıdır.
2. PC 3 bileşen tanımları `simulation.modelId` (gerekirse `pinMap`, `parameters`, `ratings`) içermelidir; model kimlikleri
   `SIMULATION_MODEL_CATALOG.json` içindedir.
3. Hesap, PC 1'in oluşturduğu bir işçide (`@notreda/simulation/worker`) yürütülmelidir; sonuç uygulanmadan önce `snapshotId` /
   revizyon karşılaştırılmalıdır.
4. PC 2, `SimulationResult.components[id].visual` ve dalga biçimlerini bileşen kimliğiyle 3B nesnelere bağlar.
5. Sensör girişleri (`environment`) ve etkileşimli durumlar (`state`) arayüzden gelmelidir.
6. Arduino aygıt yazılımı Intel HEX metni olarak verilmelidir (derleme araç zinciri bu modülde yoktur).

Örnek çağrılar: `INTEGRATION_GUIDE.md`.

## 15. Çözülmemiş paylaşılan sözleşme varsayımları

`SHARED_CONTRACT.md` §6'daki 12 madde: proje alan adları; parametre ve durum alanlarının yeri; revizyon türü; ağ–kablo ilişkisi;
breadboard delik kimlikleri; tanım ↔ model kimliği eşlemesi; sınır değerlerinin kaynağı; çevresel girişler; sonuç saklama biçimi;
işçi yaşam döngüsünün sahibi; yerelleştirme anahtarları. Tümü `src/integration` ve `src/shared/types.ts` arkasında yalıtılmıştır.

## 16. PC 1'e aktarım için hazırlık

- Modül bağımsız olarak derlenir ve sınanır; diğer dört modüle bağımlı değildir.
- Teslim klasörü: `NOTREDA_LABS_PC04/` (yollar göreli ve taşınabilirdir; makineye özgü yapılandırma içermez).
- **Yapılmayan:** diğer modüllerle bütünleştirme ve uyumluluk doğrulaması — bu, PC 1'deki son entegrasyonun işidir.

## 17. Geliştirme ortamı notları

- Geliştirme, Windows 10 x64 (Intel Core i5-12400, 7,33 GB RAM, tümleşik grafik) bir okul laboratuvarı bilgisayarında yapıldı.
- **Sistem düzeyinde kurulum yapılmadı ve işletim sistemi ayarı değiştirilmedi.** Node.js taşınabilir (zip) dağıtımından, proje
  klasörünün dışındaki bir araç klasöründe kullanıldı; teslimatın parçası değildir.
- Makinede sistem sürücüsünü koruyan bir yazılım (yeniden başlatmada C: sürücüsünü geri alan) bulunduğundan çalışma kopyası
  ikinci bir sürücüde tutuldu ve teslim klasörüne doğrulamalı kopyalama ile eşitlendi. Bu, kaynak kodu etkilemez.
- Bulut donanımı, ücretli API veya dış maliyet kullanılmadı; telemetri ve kimlik bilgisi yoktur.
