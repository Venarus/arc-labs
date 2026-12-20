# Test Raporu (TEST_REPORT)

Bu dosya `npm run reports` tarafından GERÇEK test çıktısından (`reports/test-results.json`, vitest JSON raporu) üretilir.

## Sonuç

- Test dosyası: **21**
- Test: **575** — geçen **575**, kalan **0**, atlanan 0
- Genel durum: **BAŞARILI**
- Bağımsız referansa karşı kaydedilen sayısal ölçüm: 489 (ayrıntı: ACCURACY_REPORT.md)
- Koşu zamanı: 2026-12-02T11:56:55.581Z

## Ortam

- İşlemci: 12th Gen Intel(R) Core(TM) i5-12400 (12 mantıksal çekirdek); bellek 7,33 GB
- İşletim sistemi: Windows_NT 10.0.19045 (x64)
- Node.js v24.23.0; vitest 5.1.2; TypeScript 7.0.2
- Komut: `npm test` (vitest run; test ortamı: node; eşzamanlı çalışan sayısı 3)

## Dosya bazında sonuçlar

| Test dosyası | Test | Geçen | Kalan | Atlanan | Süre (ms) |
|---|---:|---:|---:|---:|---:|
| `tests/ac/ac.test.ts` | 17 | 17 | 0 | 0 | 362 |
| `tests/connectivity/connectivity.test.ts` | 26 | 26 | 0 | 0 | 118 |
| `tests/dc/linear.test.ts` | 28 | 28 | 0 | 0 | 414 |
| `tests/dc/nonlinear.test.ts` | 39 | 39 | 0 | 0 | 492 |
| `tests/digital/gates.test.ts` | 51 | 51 | 0 | 0 | 302 |
| `tests/digital/sequential.test.ts` | 16 | 16 | 0 | 0 | 114 |
| `tests/engine/api.test.ts` | 38 | 38 | 0 | 0 | 829 |
| `tests/engine/contracts.test.ts` | 23 | 23 | 0 | 0 | 280 |
| `tests/engine/worker.test.ts` | 7 | 7 | 0 | 0 | 2073 |
| `tests/examples/examples.test.ts` | 21 | 21 | 0 | 0 | 387 |
| `tests/instruments/instruments.test.ts` | 24 | 24 | 0 | 0 | 240 |
| `tests/math/linear-algebra.test.ts` | 18 | 18 | 0 | 0 | 114 |
| `tests/mcu/mcu.test.ts` | 102 | 102 | 0 | 0 | 299 |
| `tests/mixed/mixed.test.ts` | 18 | 18 | 0 | 0 | 239 |
| `tests/models/ics.test.ts` | 15 | 15 | 0 | 0 | 171 |
| `tests/models/outputs.test.ts` | 21 | 21 | 0 | 0 | 351 |
| `tests/models/sensors.test.ts` | 17 | 17 | 0 | 0 | 128 |
| `tests/shared/units.test.ts` | 35 | 35 | 0 | 0 | 6 |
| `tests/spice/ngspice-reference.test.ts` | 11 | 11 | 0 | 0 | 8744 |
| `tests/spice/spice.test.ts` | 24 | 24 | 0 | 0 | 89 |
| `tests/transient/transient.test.ts` | 24 | 24 | 0 | 0 | 318 |

## Görev tanımındaki doğrulama başlıklarının karşılığı

| Doğrulama başlığı | Test dosyaları | Geçen / toplam |
|---|---|---:|
| Matris işlemleri ve matris çözümü (pivotlama, tekillik algılama) | `tests/math/linear-algebra.test.ts` | 18 / 18 |
| Devre bağlantısı, netlist üretimi, boşta düğümler, geçersiz kimlikler | `tests/connectivity/connectivity.test.ts` | 26 / 26 |
| Kirchhoff akım yasası artıkları, gerilim yasası tutarlılığı, DC gerilim/akım, güç dengesi | `tests/dc/linear.test.ts` | 28 / 28 |
| Doğrusal olmayan aygıt hesapları (diyot, LED, zener, BJT, MOSFET) | `tests/dc/nonlinear.test.ts` | 39 / 39 |
| AC karmaşık sayı hesapları ve frekans yanıtı | `tests/ac/ac.test.ts` | 17 / 17 |
| RC / RL / RLC geçici durum yanıtı, doğrultma, anahtarlama | `tests/transient/transient.test.ts` | 24 / 24 |
| Sayısal doğruluk tabloları ve zamanlama | `tests/digital/gates.test.ts`, `tests/digital/sequential.test.ts` | 67 / 67 |
| Karma sinyal eşzamanlaması | `tests/mixed/mixed.test.ts` | 18 / 18 |
| Mikrodenetleyici aygıt yazılımı yürütme | `tests/mcu/mcu.test.ts` | 102 / 102 |
| Sanal multimetre, osiloskop, fonksiyon üreteci, güç kaynağı, mantık analizörü | `tests/instruments/instruments.test.ts` | 24 / 24 |
| Bileşen modelleri (tümdevreler, sensörler, çıkış bileşenleri) | `tests/models/ics.test.ts`, `tests/models/sensors.test.ts`, `tests/models/outputs.test.ts` | 53 / 53 |
| SPICE ayrıştırma, içe aktarma, netlist üretimi, güvenlik | `tests/spice/spice.test.ts` | 24 / 24 |
| Bağımsız benzeticiyle (ngspice) karşılaştırma | `tests/spice/ngspice-reference.test.ts` | 11 / 11 |
| Genel API: geçersiz girdi, tekil devre, yakınsama hatası, iptal, duraklatma, eskimiş sonuç | `tests/engine/api.test.ts` | 38 / 38 |
| İşçi iş parçacığı yürütmesi ve temizliği | `tests/engine/worker.test.ts` | 7 / 7 |
| JSON şemaları ve bellek sınırları | `tests/engine/contracts.test.ts` | 23 / 23 |
| Birimler ve Türkçe biçimlendirme, seçenek doğrulama | `tests/shared/units.test.ts` | 35 / 35 |
| 19 zorunlu örnek devre | `tests/examples/examples.test.ts` | 21 / 21 |

## Başarısız testler

Yok.

## Sınama uygulaması: gerçek tarayıcı senaryoları

`npm run e2e` (scripts/capture-screenshots.ts): Chrome/158.0.8127.38 başsız kipte, Chrome DevTools Protocol ile sürüldü. Her senaryoda örnek seçilir, simülasyon
Web Worker içinde çalışır, sonuç beklenir ve ekran görüntüsü alınır. Ekran görüntüleri gerçektir (docs/screenshots/).

Sonuç: **8 / 8** senaryo geçti.

| Senaryo | Devre | Durum | Doğrulama denetimi | Grafik | Multimetre | Sayfa hatası | Ekran görüntüsü |
|---|---|---|---:|---:|---|---:|---|
| onizleme-dc-led | LED ve seri direnç | geçti (Tamamlandı) | 3 / 3 | 0 | 5 V | 0 | `docs/screenshots/onizleme-dc-led.png` |
| onizleme-rc-yukleme | RC yükleme devresi | geçti (Tamamlandı) | 4 / 4 | 2 | 5 V | 0 | `docs/screenshots/onizleme-rc-yukleme.png` |
| onizleme-rlc-bode | Seri RLC rezonans devresi | geçti (Tamamlandı) | 5 / 5 | 2 | — — — | 0 | `docs/screenshots/onizleme-rlc-bode.png` |
| onizleme-dc-tarama | Transistörlü anahtar (NPN) | geçti (Tamamlandı) | 4 / 4 | 2 | — — — | 0 | `docs/screenshots/onizleme-dc-tarama.png` |
| onizleme-sayisal | Sayısal flip-flop (74HC74 ikiye bölücü) | geçti (Tamamlandı) | 3 / 3 | 1 | — — — | 0 | `docs/screenshots/onizleme-sayisal.png` |
| onizleme-ne555 | NE555 osilatör (kararsız çalışma) | geçti (Tamamlandı) | 4 / 4 | 2 | — — — | 0 | `docs/screenshots/onizleme-ne555.png` |
| onizleme-arduino-uno | Arduino Uno LED aygıt yazılımı | geçti (Tamamlandı) | 4 / 4 | 4 | — — — | 0 | `docs/screenshots/onizleme-arduino-uno.png` |
| onizleme-spice-netlist | * NOTREDA Labs ornek netlist: RC alcak geciren suzgec | geçti (Tamamlandı) | 0 / 0 | 3 | — — — | 0 | `docs/screenshots/onizleme-spice-netlist.png` |

## Çalıştırılamayan / kapsam dışı doğrulamalar

- **Fiziksel donanım karşılaştırması yapılmadı.** Ölçüm cihazı ve gerçek devre yoktur; doğruluk yalnızca analitik çözümlere ve ngspice karşılaştırmasına dayanır.
- **Electron içinde test yapılmadı.** Electron bu modülün bağımlılığı değildir; paket Node.js (worker_threads) ve tarayıcı (Web Worker, Chrome) ortamlarında sınandı.
- **PC 1, 2, 3, 5 modülleriyle bütünleştirme testi yapılmadı.** Bu modüller erişilebilir değildir; paylaşılan sözleşme yerel varsayımdır (SHARED_CONTRACT.md).
- **avr-gcc / Arduino çekirdeği ile derlenmiş aygıt yazılımları sınanmadı.** Bu makinede derleme araç zinciri kurulu değildir ve sistem düzeyinde kurulum yapılmamıştır; emülasyon, depodaki özgün AVR çevirici kaynaklarıyla sınandı (MICROCONTROLLER_SUPPORT.md).
- **ngspice karşılaştırması** vitest alt süreçlerinde WebAssembly modülü yüklenemediği için ayrı bir Node sürecinde çalıştırılır (`tests/helpers/ngspice-runner.ts`); testler bu süreci başlatır ve sonuçlarını doğrular (yukarıdaki tabloya dahildir).
- **Kod kapsamı (coverage) ölçülmedi.** Kapsam aracı bağımlılıklara eklenmemiştir.
