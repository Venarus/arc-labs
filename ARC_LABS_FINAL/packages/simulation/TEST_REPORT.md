# Test Raporu (TEST_REPORT)

Bu dosya `npm run reports` tarafından GERÇEK test çıktısından (`reports/test-results.json`, vitest JSON raporu) üretilir.

## Sonuç

- Test dosyası: **68**
- Test: **1437** — geçen **1424**, kalan **0**, atlanan 13
- Genel durum: **BAŞARILI**
- Bağımsız referansa karşı kaydedilen sayısal ölçüm: 844 (ayrıntı: ACCURACY_REPORT.md)
- Koşu zamanı: 2026-12-24T07:41:46.220Z

## Ortam

- İşlemci: 12th Gen Intel(R) Core(TM) i5-12400F (12 mantıksal çekirdek); bellek 15,82 GB
- İşletim sistemi: Windows_NT 10.0.26300 (x64)
- Node.js v26.13.0; vitest 5.1.2; TypeScript 7.0.2
- Komut: `npm test` (vitest run; test ortamı: node; eşzamanlı çalışan sayısı 3)

## Dosya bazında sonuçlar

| Test dosyası | Test | Geçen | Kalan | Atlanan | Süre (ms) |
|---|---:|---:|---:|---:|---:|
| `tests/ac/ac.test.ts` | 17 | 17 | 0 | 0 | 179 |
| `tests/connectivity/connectivity.test.ts` | 37 | 37 | 0 | 0 | 257 |
| `tests/dc/linear.test.ts` | 28 | 28 | 0 | 0 | 235 |
| `tests/dc/nonlinear.test.ts` | 39 | 39 | 0 | 0 | 237 |
| `tests/dc/pseudo-transient.test.ts` | 2 | 2 | 0 | 0 | 5 |
| `tests/digital/gates.test.ts` | 51 | 51 | 0 | 0 | 184 |
| `tests/digital/logic-family.test.ts` | 69 | 69 | 0 | 0 | 698 |
| `tests/digital/sequential.test.ts` | 17 | 17 | 0 | 0 | 122 |
| `tests/engine/api.test.ts` | 39 | 39 | 0 | 0 | 1692 |
| `tests/engine/contracts.test.ts` | 23 | 23 | 0 | 0 | 299 |
| `tests/engine/loose-nodes.test.ts` | 14 | 14 | 0 | 0 | 149 |
| `tests/engine/worker.test.ts` | 8 | 8 | 0 | 0 | 4741 |
| `tests/examples/examples.test.ts` | 21 | 21 | 0 | 0 | 476 |
| `tests/instruments/instruments.test.ts` | 24 | 24 | 0 | 0 | 261 |
| `tests/instruments/signal-window.test.ts` | 2 | 2 | 0 | 0 | 9 |
| `tests/math/linear-algebra.test.ts` | 18 | 18 | 0 | 0 | 107 |
| `tests/mcu/adc-timing.test.ts` | 2 | 2 | 0 | 0 | 13 |
| `tests/mcu/graphics-libraries.test.ts` | 11 | 11 | 0 | 0 | 1619 |
| `tests/mcu/libraries.test.ts` | 12 | 12 | 0 | 0 | 4364 |
| `tests/mcu/mcu.test.ts` | 111 | 111 | 0 | 0 | 4637 |
| `tests/mcu/serial.test.ts` | 8 | 8 | 0 | 0 | 137 |
| `tests/mcu/user-button.test.ts` | 4 | 4 | 0 | 0 | 241 |
| `tests/mixed/mixed.test.ts` | 23 | 23 | 0 | 0 | 341 |
| `tests/mixed/released-output.test.ts` | 1 | 1 | 0 | 0 | 80 |
| `tests/models/analog-specials.test.ts` | 19 | 19 | 0 | 0 | 1289 |
| `tests/models/audio.test.ts` | 9 | 9 | 0 | 0 | 435 |
| `tests/models/bench-instruments.test.ts` | 21 | 21 | 0 | 0 | 948 |
| `tests/models/bus-sensors.test.ts` | 21 | 21 | 0 | 0 | 4693 |
| `tests/models/chargers.test.ts` | 9 | 9 | 0 | 0 | 232 |
| `tests/models/clocks.test.ts` | 10 | 10 | 0 | 0 | 3663 |
| `tests/models/converters.test.ts` | 14 | 14 | 0 | 0 | 961 |
| `tests/models/discretes.test.ts` | 15 | 15 | 0 | 0 | 177 |
| `tests/models/display-drivers.test.ts` | 10 | 10 | 0 | 0 | 9537 |
| `tests/models/drivers.test.ts` | 18 | 18 | 0 | 0 | 256 |
| `tests/models/extended.test.ts` | 44 | 44 | 0 | 0 | 767 |
| `tests/models/families.test.ts` | 34 | 34 | 0 | 0 | 347 |
| `tests/models/gate-drivers.test.ts` | 9 | 9 | 0 | 0 | 355 |
| `tests/models/graphic-displays.test.ts` | 23 | 23 | 0 | 0 | 7745 |
| `tests/models/ics.test.ts` | 18 | 18 | 0 | 0 | 220 |
| `tests/models/lab-instruments.test.ts` | 23 | 23 | 0 | 0 | 81 |
| `tests/models/links.test.ts` | 24 | 24 | 0 | 0 | 11013 |
| `tests/models/memories.test.ts` | 16 | 16 | 0 | 0 | 3579 |
| `tests/models/modules.test.ts` | 30 | 30 | 0 | 0 | 221 |
| `tests/models/motor-drivers.test.ts` | 13 | 13 | 0 | 0 | 1148 |
| `tests/models/negative-regulators.test.ts` | 6 | 6 | 0 | 0 | 97 |
| `tests/models/opto.test.ts` | 11 | 11 | 0 | 0 | 137 |
| `tests/models/outputs.test.ts` | 31 | 31 | 0 | 0 | 508 |
| `tests/models/peripherals.test.ts` | 6 | 6 | 0 | 0 | 798 |
| `tests/models/port-expanders.test.ts` | 7 | 7 | 0 | 0 | 1700 |
| `tests/models/power-converters.test.ts` | 9 | 9 | 0 | 0 | 10982 |
| `tests/models/pwm-controllers.test.ts` | 9 | 9 | 0 | 0 | 14257 |
| `tests/models/remote-codecs.test.ts` | 13 | 13 | 0 | 0 | 789 |
| `tests/models/sensors.test.ts` | 17 | 17 | 0 | 0 | 190 |
| `tests/models/serial-modules.test.ts` | 14 | 14 | 0 | 0 | 1836 |
| `tests/models/single-wire.test.ts` | 9 | 9 | 0 | 0 | 428 |
| `tests/models/timers-and-pots.test.ts` | 17 | 17 | 0 | 0 | 2234 |
| `tests/models/variants.test.ts` | 13 | 13 | 0 | 0 | 894 |
| `tests/models/wireless.test.ts` | 10 | 10 | 0 | 0 | 17564 |
| `tests/shared/units.test.ts` | 35 | 35 | 0 | 0 | 8 |
| `tests/sketch/boards.test.ts` | 19 | 19 | 0 | 0 | 528 |
| `tests/sketch/editor.test.ts` | 4 | 4 | 0 | 0 | 93 |
| `tests/sketch/every-board.test.ts` | 132 | 119 | 0 | 13 | 3083 |
| `tests/sketch/language.test.ts` | 25 | 25 | 0 | 0 | 173 |
| `tests/sketch/module-libraries.test.ts` | 27 | 27 | 0 | 0 | 23719 |
| `tests/spice/ngspice-reference.test.ts` | 11 | 11 | 0 | 0 | 14085 |
| `tests/spice/spice.test.ts` | 24 | 24 | 0 | 0 | 189 |
| `tests/transient/ringing.test.ts` | 1 | 1 | 0 | 0 | 28 |
| `tests/transient/transient.test.ts` | 26 | 26 | 0 | 0 | 281 |

## Görev tanımındaki doğrulama başlıklarının karşılığı

| Doğrulama başlığı | Test dosyaları | Geçen / toplam |
|---|---|---:|
| Matris işlemleri ve matris çözümü (pivotlama, tekillik algılama) | `tests/math/linear-algebra.test.ts` | 18 / 18 |
| Devre bağlantısı, netlist üretimi, boşta düğümler, geçersiz kimlikler | `tests/connectivity/connectivity.test.ts` | 37 / 37 |
| Kirchhoff akım yasası artıkları, gerilim yasası tutarlılığı, DC gerilim/akım, güç dengesi | `tests/dc/linear.test.ts` | 28 / 28 |
| Doğrusal olmayan aygıt hesapları (diyot, LED, zener, BJT, MOSFET) | `tests/dc/nonlinear.test.ts` | 39 / 39 |
| AC karmaşık sayı hesapları ve frekans yanıtı | `tests/ac/ac.test.ts` | 17 / 17 |
| RC / RL / RLC geçici durum yanıtı, doğrultma, anahtarlama | `tests/transient/transient.test.ts` | 26 / 26 |
| Sayısal doğruluk tabloları ve zamanlama | `tests/digital/gates.test.ts`, `tests/digital/sequential.test.ts` | 68 / 68 |
| Karma sinyal eşzamanlaması | `tests/mixed/mixed.test.ts` | 23 / 23 |
| Mikrodenetleyici aygıt yazılımı yürütme | `tests/mcu/mcu.test.ts` | 111 / 111 |
| Sanal multimetre, osiloskop, fonksiyon üreteci, güç kaynağı, mantık analizörü | `tests/instruments/instruments.test.ts` | 24 / 24 |
| Bileşen modelleri (tümdevreler, sensörler, çıkış bileşenleri) | `tests/models/ics.test.ts`, `tests/models/sensors.test.ts`, `tests/models/outputs.test.ts` | 66 / 66 |
| SPICE ayrıştırma, içe aktarma, netlist üretimi, güvenlik | `tests/spice/spice.test.ts` | 24 / 24 |
| Bağımsız benzeticiyle (ngspice) karşılaştırma | `tests/spice/ngspice-reference.test.ts` | 11 / 11 |
| Genel API: geçersiz girdi, tekil devre, yakınsama hatası, iptal, duraklatma, eskimiş sonuç | `tests/engine/api.test.ts` | 39 / 39 |
| İşçi iş parçacığı yürütmesi ve temizliği | `tests/engine/worker.test.ts` | 8 / 8 |
| JSON şemaları ve bellek sınırları | `tests/engine/contracts.test.ts` | 23 / 23 |
| Birimler ve Türkçe biçimlendirme, seçenek doğrulama | `tests/shared/units.test.ts` | 35 / 35 |
| 19 zorunlu örnek devre | `tests/examples/examples.test.ts` | 21 / 21 |

Tabloda yer almayan test dosyaları: `tests/dc/pseudo-transient.test.ts`, `tests/digital/logic-family.test.ts`, `tests/engine/loose-nodes.test.ts`, `tests/instruments/signal-window.test.ts`, `tests/mcu/adc-timing.test.ts`, `tests/mcu/graphics-libraries.test.ts`, `tests/mcu/libraries.test.ts`, `tests/mcu/serial.test.ts`, `tests/mcu/user-button.test.ts`, `tests/mixed/released-output.test.ts`, `tests/models/analog-specials.test.ts`, `tests/models/audio.test.ts`, `tests/models/bench-instruments.test.ts`, `tests/models/bus-sensors.test.ts`, `tests/models/chargers.test.ts`, `tests/models/clocks.test.ts`, `tests/models/converters.test.ts`, `tests/models/discretes.test.ts`, `tests/models/display-drivers.test.ts`, `tests/models/drivers.test.ts`, `tests/models/extended.test.ts`, `tests/models/families.test.ts`, `tests/models/gate-drivers.test.ts`, `tests/models/graphic-displays.test.ts`, `tests/models/lab-instruments.test.ts`, `tests/models/links.test.ts`, `tests/models/memories.test.ts`, `tests/models/modules.test.ts`, `tests/models/motor-drivers.test.ts`, `tests/models/negative-regulators.test.ts`, `tests/models/opto.test.ts`, `tests/models/peripherals.test.ts`, `tests/models/port-expanders.test.ts`, `tests/models/power-converters.test.ts`, `tests/models/pwm-controllers.test.ts`, `tests/models/remote-codecs.test.ts`, `tests/models/serial-modules.test.ts`, `tests/models/single-wire.test.ts`, `tests/models/timers-and-pots.test.ts`, `tests/models/variants.test.ts`, `tests/models/wireless.test.ts`, `tests/sketch/boards.test.ts`, `tests/sketch/editor.test.ts`, `tests/sketch/every-board.test.ts`, `tests/sketch/language.test.ts`, `tests/sketch/module-libraries.test.ts`, `tests/transient/ringing.test.ts`.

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
