# ACCURACY_REPORT — Sayısal Doğruluk Raporu

> Bu dosya `npm run reports` komutuyla (`scripts/generate-reports.mjs`) **ölçüm ve test çıktılarından otomatik üretilir**; elle düzenlemeyin.
> Sürüm: Arc Labs 0.15.0. Kaynak dosyalar: `tests/accuracy/results/*.json`.

## 1. Yöntem

- Her devre **gerçek bileşen kütüphanesi tanımlarıyla**, çekirdeğin komutlarıyla kurulur (breadboard şeritleri ve temaslar dahil), uygulamanın kendi çevirici katmanından geçirilir ve gerçek simülasyon motoruyla çözülür.
- Beklenen değer motordan **bağımsız** bir yoldan hesaplanır: kapalı biçimli formül (Ohm/Kirchhoff, RC üstel eğrisi, birinci derece süzgeç), Shockley denkleminin ikiye bölme yöntemiyle çözümü, parçanın doğruluk tablosu ya da programın işlemci çevrimi sayımı.
- Her satır testin gerçekten ölçtüğü değerdir; tolerans, testin o büyüklük için **zorunlu kıldığı** sınırdır (aşılırsa test başarısız olur). “Mutlak” işaretli satırlarda hata ve tolerans birim cinsindendir, diğerlerinde görelidir.
- Pil modeli iç dirençlidir (9 V pil: 1,7 Ω); beklenen değerler bunu içerir. Sıcaklık: 25 °C (model parametrelerinin anma sıcaklığı).
- Bu rapor **entegre ürünün** doğruluğunu gösterir. Simülasyon motorunun kendi doğrulaması (ngspice karşılaştırmaları dahil 1.503 test) `packages/simulation` altındadır.
- **Genişleme paketi aileleri:** paketin simülasyon modeli bağlanan her parçası (aile modeli), ailesinin referans devresine kendi tanımı, bacak eşlemesi ve parametreleriyle konur ve aynı yoldan çözülür. Tabloda her aile ve büyüklük için **hatası en büyük parça** yazılır; “Parça” ve “Karşılaştırma” sütunları o satırın kaç parçayı ve kaç ölçümü temsil ettiğini gösterir. Bu doğrulama modelin ve bağlamanın (bacak, parametre) doğruluğunu gösterir; parçaya verilen **değerlerin** (kazanç, iletim direnci, çıkış gerilimi …) üretici belgeleriyle karşılaştırıldığını göstermez (paket verisi doğrulanmamıştır).

## 2. Özet

| Grup | Karşılaştırma | Tolerans içinde | En büyük göreli hata | En büyük mutlak hata | Kayıt zamanı |
| --- | ---: | ---: | ---: | ---: | --- |
| Tezgah devreleri: ölçü aletleri, etkileşimli parçalar ve temel devreler | 34 | 34 | 0,0059 | 0,095 ° | 26.12.2026 14:55 |
| Önceki sürümle kaydedilmiş projeler: tanımlar yenilendikten sonra devre | 1 | 1 | 6,1·10^-4 | — | 26.12.2026 14:55 |
| Serial example programs on the emulated Arduino Uno R3 | 2 | 2 | 0 | 0 LSB | 26.12.2026 14:55 |
| Doğrusal devreler: gerilim bölücü, seri/paralel dirençler, RC şarj | 22 | 22 | 1,6·10^-6 | 1,1·10^-18 A; 4,5·10^-11 V | 26.12.2026 14:55 |
| Doğrusal olmayan DC devreler: diyot, LED, transistörlü anahtar | 23 | 23 | 0,0052 | 1,4·10^-6 A | 26.12.2026 14:55 |
| Sayısal lojik ve mikrodenetleyici emülasyonu | 14 | 14 | 3,1·10^-6 | 0,32 V | 26.12.2026 14:55 |
| Sanal ölçü aletleri: multimetre, fonksiyon üreteci, ayarlı DC kaynak | 17 | 17 | 3,8·10^-5 | 4,5·10^-15 dB; 1,8·10^-15 ° | 26.12.2026 14:55 |
| DC taraması ve lojik analizör | 25 | 25 | 1,1·10^-16 | 1,6·10^-13 V; 0 count | 26.12.2026 14:55 |
| Genişleme paketi – simülasyon: pasif parçaların aile devreleri (bütün parçalar) | 19 | 19 | 4,8·10^-6 | 0 V | 26.12.2026 14:55 |
| Genişleme paketi – simülasyon: yarı iletkenlerin aile devreleri (bütün parçalar) | 36 | 36 | 0,0014 | 2,5·10^-11 A | 26.12.2026 14:55 |
| Genişleme paketi – simülasyon: analog tümdevrelerin ve elektromekanik parçaların aile devreleri (bütün parçalar) | 76 | 76 | 0,002 | 1,0·10^-10 V; 0,095 ° | 26.12.2026 14:55 |
| Genişleme paketi – simülasyon: lojik tümdevrelerin aile devreleri (bütün parçalar) | 79 | 79 | — | 0 çıkış | 26.12.2026 14:55 |
| PCB üzerinde 3D modeller: model pinleri ile ayak izi pedlerinin çakışması (çekirdek kütüphane) | 67 | 67 | — | 0,29 mm; 1 count | 26.12.2026 14:55 |
| Genişleme paketi – PCB üzerinde 3D modeller: model pinleri ile pedlerin çakışması | 2 | 2 | — | 0,27 mm; 0 count | 26.12.2026 14:55 |
| Genişleme paketi – 3D çalışma alanı: modellerin motorun varlık denetiminden geçmesi, breadboard’a oturma | 2 | 2 | — | 0 count | 26.12.2026 14:55 |

Toplam 419 karşılaştırmanın 419 tanesi toleransın içindedir.

Genişleme paketi ailelerinde tablo satırları ailelerin en kötü parçalarıdır: bu 210 satır, **1.105 parçanın** kendi aile devresinde yapılan **2.193 ölçümünü** temsil eder (bir parça birden çok büyüklükte ölçülür).

## 3. Tezgah devreleri: ölçü aletleri, etkileşimli parçalar ve temel devreler

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Pil + multimetre (DC V) | Okunan gerilim | 9 V | 9 V | 0 | 1,0·10^-9 | E·Rm/(Rm+Ri) |
| Pil + 1 kΩ + multimetre (DC A, seri) | Okunan akım | 0,00898383 A | 0,00898383 A | 1,9·10^-16 | 1,0·10^-9 | E/(Ri+R+Rşönt) |
| Multimetre (Ω) + 4,7 kΩ | Okunan direnç | 4.700 Ω | 4.700 Ω | 3,9·10^-12 | 1,0·10^-6 | R |
| Multimetre (süreklilik) + basılı buton | Okunan direnç | 0,1 Ω | 0,1 Ω | 1,4·10^-16 | 1,0·10^-6 | kontak direnci |
| Pil + multimetre (yanlış: prob A girişinde) | Kısa devre akımı | 5 A | 5 A | 0 | 1,0·10^-9 | E/(Ri+Rşönt) |
| Pil + 330 Ω + LED (iki breadboard) | LED akımı | 0,0210695 A | 0,0210567 A | 6,1·10^-4 | 0,001 | Shockley + KVL (ikiye bölme) |
| Pil + 330 Ω + LED (iki breadboard) | Direnç gerilimi | 6,95295 V | 6,94871 V | 6,1·10^-4 | 0,001 | I·R |
| Pil + buton + 470 Ω + LED | LED akımı (basılı) | 0,014954 A | 0,0149452 A | 5,9·10^-4 | 0,001 | Shockley + KVL (ikiye bölme) |
| Yedi parçalı gösterge "7" | Parça akımı (R1) | 0,0208622 A | 0,0208495 A | 6,1·10^-4 | 0,001 | Shockley + KVL, üç eş kol |
| Yedi parçalı gösterge "7" | Parça akımı (R2) | 0,0208622 A | 0,0208495 A | 6,1·10^-4 | 0,001 | Shockley + KVL, üç eş kol |
| Yedi parçalı gösterge "7" | Parça akımı (R3) | 0,0208622 A | 0,0208495 A | 6,1·10^-4 | 0,001 | Shockley + KVL, üç eş kol |
| Potansiyometre bölücü (konum 0.25) | Kol gerilimi | 2,2492 V | 2,2492 V | 0 | 1,0·10^-8 | E·(xR∥Rm)/((xR∥Rm)+(1−x)R+Ri) |
| Potansiyometre bölücü (konum 0.5) | Kol gerilimi | 4,49811 V | 4,49811 V | 3,9·10^-16 | 1,0·10^-8 | E·(xR∥Rm)/((xR∥Rm)+(1−x)R+Ri) |
| Potansiyometre bölücü (konum 0.9) | Kol gerilimi | 8,09789 V | 8,09789 V | 0 | 1,0·10^-8 | E·(xR∥Rm)/((xR∥Rm)+(1−x)R+Ri) |
| DC motor (FA-130RA-2270), 1,5 V boşta | Devir | 9.100 dev/dk | 9.100,29 dev/dk | 3,2·10^-5 | 0,01 | Mabuchi veri sayfası: 9100 dev/dk |
| DC motor (FA-130RA-2270), 1,5 V boşta | Akım | 0,2 A | 0,2 A | 1,8·10^-15 | 0,01 | Mabuchi veri sayfası: 0,20 A |
| DC motor (FA-130RA-2270), 1,5 V, 0,59 mN·m yük | Devir | 6.990 dev/dk | 7.000,9 dev/dk | 0,0016 | 0,015 | Mabuchi veri sayfası: 6990 dev/dk |
| DC motor (FA-130RA-2270), 1,5 V, 0,59 mN·m yük | Akım | 0,66 A | 0,662745 A | 0,0042 | 0,015 | Mabuchi veri sayfası: 0,66 A |
| DC motor (FA-130RA-2270), 1,5 V, 0,59 mN·m yük | Mil gücü | 0,43 W | 0,432548 W | 0,0059 | 0,02 | Mabuchi veri sayfası: 0,43 W |
| DC motor (FA-130RA-2270), 1,5 V, kilitli rotor | Akım | 2,2 A | 2,20314 A | 0,0014 | 0,01 | Mabuchi veri sayfası: 2,20 A |
| 2×AA + DC motor | Açısal hız | 1.959,06 rad/s | 1.959,06 rad/s | 0 | 1,0·10^-6 | (E − I₀·(Ri+R))/k_e |
| 2×AA + DC motor | Motor akımı | 0,2 A | 0,2 A | 6,9·10^-16 | 1,0·10^-6 | I₀ = T_s/k_t |
| Servo + 400 Hz kare dalga | Kol açısı | -18,9474 ° | -18,8528 ° | 0,095 ° (mutlak) | 0,5 ° | −90 + (t_darbe − 0,5 ms)/(1,9 ms)·180 |
| RC şarj (10 kΩ, 100 µF) | Kondansatör gerilimi, t = 0.25 s | 1,99153 V | 1,99153 V | 1,8·10^-6 | 0,002 | E·(1 − e^(−t/τ)), τ = (Ri+R+ESR)·C |
| RC şarj (10 kΩ, 100 µF) | Kondansatör gerilimi, t = 0.5 s | 3,5415 V | 3,5415 V | 1,6·10^-6 | 0,002 | E·(1 − e^(−t/τ)), τ = (Ri+R+ESR)·C |
| RC şarj (10 kΩ, 100 µF) | Kondansatör gerilimi, t = 1 s | 5,68889 V | 5,68889 V | 1,2·10^-6 | 0,002 | E·(1 − e^(−t/τ)), τ = (Ri+R+ESR)·C |
| RC şarj (10 kΩ, 100 µF) | Kondansatör gerilimi, t = 2 s | 7,78164 V | 7,78165 V | 6,5·10^-7 | 0,002 | E·(1 − e^(−t/τ)), τ = (Ri+R+ESR)·C |
| RC şarj (10 kΩ, 100 µF) | Kondansatör gerilimi, t = 3 s | 8,55164 V | 8,55165 V | 3,3·10^-7 | 0,002 | E·(1 − e^(−t/τ)), τ = (Ri+R+ESR)·C |
| Fonksiyon üreteci (1 kHz sinüs) + osiloskop | Tepe-tepe gerilim | 1,9999 V | 1,99987 V | 1,4·10^-5 | 0,005 | 2·A·Rg/(Rg+Rç) |
| Fonksiyon üreteci (1 kHz sinüs) + osiloskop | Frekans | 1.000 Hz | 999,976 Hz | 2,4·10^-5 | 0,005 | kadran × kademe |
| Güç kaynağı 12 V + 100 Ω (CV) | Çıkış akımı | 0,12 A | 0,12 A | 0 | 1,0·10^-9 | V/R |
| Güç kaynağı 12 V + 100 Ω (CC, 50 mA) | Çıkış gerilimi | 5 V | 5 V | 0 | 1,0·10^-6 | I_sınır·R |
| LM358 evirmeyen yükselteç (kazanç 2) | Çıkış gerilimi | 2 V | 2,00005 V | 2,5·10^-5 | 0,005 | V_giriş·(1 + R3/R4) |
| 74HC08 VE kapısı (A = B = 1) | Çıkış gerilimi | 5 V | 4,97512 V | 0,005 | 0,05 | lojik 1 ≈ VCC |

## 4. Önceki sürümle kaydedilmiş projeler: tanımlar yenilendikten sonra devre

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Sürüm 0.10.0 dosyası "Buton ile LED", tanımlar yenilendikten sonra | LED akımı (buton basılı) | 0,0210634 A | 0,0210505 A | 6,1·10^-4 | 0,001 | diyot denklemi + seri direnç (9 V; 1,7 Ω + 0,1 Ω + 330 Ω), ikiye bölme ile çözüm |

## 5. Serial example programs on the emulated Arduino Uno R3

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Arduino Uno R3, program serial-hello | bit rate the firmware configured | 9.615,38 bit/s | 9.615,38 bit/s | 0 | 1,0·10^-9 | 16 MHz / (16 · (UBRR0 + 1)), UBRR0 = 103 |
| Arduino Uno R3, program serial-adc, 10 kΩ / 4.7 kΩ divider from 5V | ADC code written to the serial port | 327 LSB | 327 LSB | 0 LSB (mutlak) | 0 LSB | floor(1024 · 4.7 / 14.7) = 327 (datasheet: ADC = V_in · 1024 / V_ref) |

## 6. Doğrusal devreler: gerilim bölücü, seri/paralel dirençler, RC şarj

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Voltage divider 10 kΩ / 4.7 kΩ on 9 V | output voltage | 2,87722 V | 2,87722 V | 0 | 1,0·10^-6 | V·R2/(Ri+R1+R2) |
| Voltage divider 10 kΩ / 4.7 kΩ on 9 V | loop current | 6,12174·10^-4 A | 6,12174·10^-4 A | 0 | 1,0·10^-6 | V/(Ri+R1+R2) |
| Voltage divider 10 kΩ / 4.7 kΩ on 9 V | battery terminal voltage | 8,99896 V | 8,99896 V | 0 | 1,0·10^-6 | V−I·Ri |
| Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ) | tap voltage | 5,11694 V | 5,11694 V | 0 | 1,0·10^-6 | V·Rp/(Ri+R1+Rp) |
| Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ) | current in R2 | 0,00232588 A | 0,00232588 A | 0 | 1,0·10^-6 | Vtap/R2 |
| Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ) | current in R3 | 0,00155059 A | 0,00155059 A | 0 | 1,0·10^-6 | Vtap/R3 |
| Loaded divider 1 kΩ / (2.2 kΩ ∥ 3.3 kΩ) | KCL residual at the tap | 0 A | -1,08420·10^-18 A | 1,1·10^-18 A (mutlak) | 1,0·10^-9 A | I1−I2−I3 = 0 |
| Series 220 Ω + 470 Ω + 1 kΩ on 9 V | current | 0,00532009 A | 0,00532009 A | 1,3·10^-15 | 1,0·10^-6 | V/(Ri+ΣR) |
| Series 220 Ω + 470 Ω + 1 kΩ on 9 V | voltage across R1 | 1,17042 V | 1,17042 V | 1,3·10^-15 | 1,0·10^-6 | I·R |
| Series 220 Ω + 470 Ω + 1 kΩ on 9 V | voltage across R2 | 2,50044 V | 2,50044 V | 1,8·10^-16 | 1,0·10^-6 | I·R |
| Series 220 Ω + 470 Ω + 1 kΩ on 9 V | voltage across R3 | 5,32009 V | 5,32009 V | 1,7·10^-16 | 1,0·10^-6 | I·R |
| Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V | voltage across the branches | 8,92162 V | 8,92162 V | 0 | 1,0·10^-6 | V·Rp/(Ri+Rp) |
| Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V | current in R1 | 0,0270352 A | 0,0270352 A | 0 | 1,0·10^-6 | Vp/R |
| Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V | current in R2 | 0,01312 A | 0,01312 A | 0 | 1,0·10^-6 | Vp/R |
| Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V | current in R3 | 0,00594775 A | 0,00594775 A | 0 | 1,0·10^-6 | Vp/R |
| Parallel 330 Ω ∥ 680 Ω ∥ 1.5 kΩ on 9 V | battery current | 0,046103 A | 0,046103 A | 0 | 1,0·10^-6 | V/(Ri+Rp) |
| RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s) | capacitor voltage at t = 0.5·τ | 3,54182 V | 3,54183 V | 1,6·10^-6 | 0,002 | V·(1−e^(−t/τ)) |
| RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s) | capacitor voltage at t = 1·τ | 5,68945 V | 5,68946 V | 1,2·10^-6 | 0,002 | V·(1−e^(−t/τ)) |
| RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s) | capacitor voltage at t = 2·τ | 7,78212 V | 7,78212 V | 6,5·10^-7 | 0,002 | V·(1−e^(−t/τ)) |
| RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s) | capacitor voltage at t = 3·τ | 8,55197 V | 8,55197 V | 3,3·10^-7 | 0,002 | V·(1−e^(−t/τ)) |
| RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s) | capacitor voltage at t = 5·τ | 8,93936 V | 8,93936 V | 7,1·10^-8 | 0,002 | V·(1−e^(−t/τ)) |
| RC charging, 10 kΩ and 100 µF on 9 V (τ = 1.00017 s) | capacitor voltage at t = 0 | 0 V | 4,50000·10^-11 V | 4,5·10^-11 V (mutlak) | 0,001 V | discharged |

## 7. Doğrusal olmayan DC devreler: diyot, LED, transistörlü anahtar

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 1N4148 in series with 470 Ω on 9 V | forward current | 0,0175033 A | 0,0175033 A | 1,2·10^-12 | 1,0·10^-4 | Shockley equation with rs, bisection |
| 1N4148 in series with 470 Ω on 9 V | forward voltage | 0,743678 V | 0,743678 V | 1,4·10^-11 | 1,0·10^-4 | n·Vt·ln(I/Is+1)+I·rs |
| 1N4148 in series with 1000 Ω on 9 V | forward current | 0,00828333 A | 0,00828333 A | 9,6·10^-13 | 1,0·10^-4 | Shockley equation with rs, bisection |
| 1N4148 in series with 1000 Ω on 9 V | forward voltage | 0,702586 V | 0,702586 V | 1,1·10^-11 | 1,0·10^-4 | n·Vt·ln(I/Is+1)+I·rs |
| 1N4148 in series with 10000 Ω on 9 V | forward current | 8,40918·10^-4 A | 8,40918·10^-4 A | 2,8·10^-12 | 1,0·10^-4 | Shockley equation with rs, bisection |
| 1N4148 in series with 10000 Ω on 9 V | forward voltage | 0,589393 V | 0,589393 V | 3,9·10^-11 | 1,0·10^-4 | n·Vt·ln(I/Is+1)+I·rs |
| 1N4148 reverse biased with 9 V | reverse current | 3,50000·10^-9 A | 3,50900·10^-9 A | 9,0·10^-12 A (mutlak) | 2,0·10^-8 A | ≈ Is (3.5 nA) |
| 1N4148 reverse biased with 9 V | voltage across the diode | 9 V | 9 V | 3,9·10^-7 | 1,0·10^-4 | ≈ source voltage |
| Red LED in series with 220 Ω on 9 V | LED current | 0,0310725 A | 0,0310725 A | 3,7·10^-13 | 1,0·10^-4 | Shockley equation through (2.0 V, 20 mA) |
| Red LED in series with 220 Ω on 9 V | brightness shown in 3D (I / 20 mA, at most 1) | 1  | 1  | 0 | 0,001 | min(1, I/20 mA) |
| Red LED in series with 330 Ω on 9 V | LED current | 0,0210695 A | 0,0210695 A | 1,9·10^-13 | 1,0·10^-4 | Shockley equation through (2.0 V, 20 mA) |
| Red LED in series with 330 Ω on 9 V | brightness shown in 3D (I / 20 mA, at most 1) | 1  | 1  | 0 | 0,001 | min(1, I/20 mA) |
| Red LED in series with 1000 Ω on 9 V | LED current | 0,00714361 A | 0,00714361 A | 1,9·10^-12 | 1,0·10^-4 | Shockley equation through (2.0 V, 20 mA) |
| Red LED in series with 1000 Ω on 9 V | brightness shown in 3D (I / 20 mA, at most 1) | 0,35718  | 0,35718  | 1,9·10^-12 | 0,001 | min(1, I/20 mA) |
| Red LED in series with 4700 Ω on 9 V | LED current | 0,00154818 A | 0,00154818 A | 7,9·10^-12 | 1,0·10^-4 | Shockley equation through (2.0 V, 20 mA) |
| Red LED in series with 4700 Ω on 9 V | brightness shown in 3D (I / 20 mA, at most 1) | 0,0774091  | 0,0774091  | 7,9·10^-12 | 0,001 | min(1, I/20 mA) |
| 2N3904 switch, button released | collector current (off state) | 0 A | 1,38661·10^-6 A | 1,4·10^-6 A (mutlak) | 5,0·10^-6 A | cut-off: below 5 µA |
| 2N3904 switch, button released | collector voltage | 9 V | 8,99861 V | 1,5·10^-4 | 0,001 | ≈ supply voltage |
| 2N3904 switch, button released | leakage current gain Ic/Ib | 162,765  | 162,916  | 9,3·10^-4 | 0,02 | βF·(1+Vcb/VAF) |
| 2N3904 switch, RB = 10 kΩ, RC = 1 kΩ on 9 V | base current | 8,30000·10^-4 A | 8,25645·10^-4 A | 0,0052 | 0,03 | (9 V − 0.7 V)/10 kΩ, hand estimate |
| 2N3904 switch, RB = 10 kΩ, RC = 1 kΩ on 9 V | collector current | 0,0089 A | 0,00892785 A | 0,0031 | 0,03 | (9 V − 0.1 V)/1 kΩ, hand estimate |
| 2N3904 switch, RB = 10 kΩ, RC = 1 kΩ on 9 V | KCL residual at the transistor | 0 A | -3,46945·10^-17 A | 3,5·10^-17 A (mutlak) | 1,0·10^-9 A | Ib+Ic+Ie = 0 |
| 2N3904 switch, RB = 10 kΩ, RC = 1 kΩ on 9 V | collector current from the load line | 0,00892785 A | 0,00892785 A | 0 | 1,0·10^-6 | (Vsupply − Vce)/RC with the simulated voltages |

## 8. Sayısal lojik ve mikrodenetleyici emülasyonu

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 74HC00 at 5 V, output loaded with 10 kΩ | output for A=0, B=0 | 5 V | 4,97512 V | 0,025 V (mutlak) | 0,1 V | truth table: HIGH ≈ VCC |
| 74HC00 at 5 V, output loaded with 10 kΩ | output for A=0, B=1 | 5 V | 4,97512 V | 0,025 V (mutlak) | 0,1 V | truth table: HIGH ≈ VCC |
| 74HC00 at 5 V, output loaded with 10 kΩ | output for A=1, B=0 | 5 V | 4,97512 V | 0,025 V (mutlak) | 0,1 V | truth table: HIGH ≈ VCC |
| 74HC00 at 5 V, output loaded with 10 kΩ | output for A=1, B=1 | 0 V | 0 V | 0 V (mutlak) | 0,1 V | truth table: LOW ≈ 0 V |
| Arduino Uno R3, program blink-fast | mean interval between edges of D13 | 5,00312·10^-4 s | 5,00312·10^-4 s | 3,0·10^-8 | 0,002 | 8005 cycles / 16 MHz (counted from the program) |
| Arduino Uno R3, program blink-fast | HIGH level of D13 driving an LED through 220 Ω | 5 V | 4,68354 V | 0,32 V (mutlak) | 0,5 V | ≈ 5 V minus the drop in the output driver |
| Arduino Uno R3, program pwm-d6 | PWM frequency on D6 | 62.500 Hz | 62.500 Hz | 0 | 0,002 | 16 MHz / 256 (Timer0, no prescaler) |
| Arduino Uno R3, program pwm-d6 | duty cycle on D6 | 0,25  | 0,249999  | 3,1·10^-6 | 0,02 | (OCR0A + 1) / 256 = 64/256 |
| Arduino Uno R3, program adc-threshold | D13 for A0 = 3.00 V | 4,9998 V | 4,98733 V | 0,012 V (mutlak) | 0,2 V | ADCH ≥ 128 → D13 HIGH |
| Arduino Uno R3, program adc-threshold | D13 for A0 = 2.00 V | 0 V | 6,23429·10^-11 V | 6,2·10^-11 V (mutlak) | 0,2 V | ADCH < 128 → D13 LOW |
| Arduino Uno R3, program button-led | D13 with the button released | 5 V | 4,98743 V | 0,013 V (mutlak) | 0,2 V | pull-up holds D4 HIGH → D13 HIGH |
| Arduino Uno R3, program button-led | level on D4 with the button released | 5 V | 4,99973 V | 2,7·10^-4 V (mutlak) | 0,2 V | ≈ 5 V through the internal pull-up |
| Arduino Uno R3, program button-led | D13 with the button pressed | 0 V | 6,23438·10^-11 V | 6,2·10^-11 V (mutlak) | 0,2 V | D4 pulled to GND → D13 LOW |
| Arduino Uno R3, program button-led | level on D4 with the button pressed | 0 V | 1,42856·10^-5 V | 1,4·10^-5 V (mutlak) | 0,2 V | ≈ 0 V |

## 9. Sanal ölçü aletleri: multimetre, fonksiyon üreteci, ayarlı DC kaynak

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Divider 100 kΩ / 220 kΩ on 9 V, multimeter across R2 | DC voltage reading | 6,14522 V | 6,14522 V | 0 | 1,0·10^-6 | V·(R2∥10 MΩ)/(Ri+R1+R2∥10 MΩ) |
| Series 150 Ω + 330 Ω on 9 V, multimeter in series | DC current reading (magnitude) | 0,01868 A | 0,01868 A | 1,1·10^-12 | 1,0·10^-6 | V/(Ri+R1+R2+0.1 Ω) |
| Unpowered 4.7 kΩ resistor | resistance reading | 4.700 Ω | 4.700 Ω | 7,7·10^-16 | 1,0·10^-6 | R |
| Unpowered 4.7 kΩ + 10 kΩ in series | resistance reading | 14.700 Ω | 14.700 Ω | 3,7·10^-16 | 1,0·10^-6 | R1+R2 |
| RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω) | gain near 0.1·fc | -0,0476189 dB | -0,0476189 dB | 4,5·10^-15 dB (mutlak) | 0,001 dB | −10·log10(1+(f/fc)²), fc = 1/(2π·(R+50 Ω)·C) |
| RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω) | phase near 0.1·fc | -5,99409 ° | -5,99409 ° | 1,8·10^-15 ° (mutlak) | 0,01 ° | −atan(f/fc) |
| RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω) | gain near 1·fc | -3,22736 dB | -3,22736 dB | 4,4·10^-16 dB (mutlak) | 0,001 dB | −10·log10(1+(f/fc)²), fc = 1/(2π·(R+50 Ω)·C) |
| RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω) | phase near 1·fc | -46,3972 ° | -46,3972 ° | 0 ° (mutlak) | 0,01 ° | −atan(f/fc) |
| RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω) | gain near 10·fc | -20,463 dB | -20,463 dB | 3,6·10^-15 dB (mutlak) | 0,001 dB | −10·log10(1+(f/fc)²), fc = 1/(2π·(R+50 Ω)·C) |
| RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω) | phase near 10·fc | -84,5597 ° | -84,5597 ° | 0 ° (mutlak) | 0,01 ° | −atan(f/fc) |
| RC low-pass 1 kΩ / 159.15 nF driven by the function generator (50 Ω) | corner frequency found by the sweep | 952,381 Hz | 952,381 Hz | 1,0·10^-11 | 0,005 | 1/(2π·(R+50 Ω)·C) |
| RC low-pass at 1 kHz, sine of 2 V unloaded amplitude from the 50 Ω generator | amplitude at the generator terminals | 1,95064 V | 1,95059 V | 2,8·10^-5 | 0,002 | A·\|R+Zc\|/\|50 Ω+R+Zc\| |
| RC low-pass at 1 kHz, sine of 2 V unloaded amplitude from the 50 Ω generator | amplitude across the capacitor | 1,37931 V | 1,37926 V | 3,8·10^-5 | 0,002 | A·\|Zc\|/\|50 Ω+R+Zc\| |
| Virtual DC supply 5 V on 470 Ω | voltage across the load | 5 V | 5 V | 0 | 1,0·10^-6 | set voltage |
| Virtual DC supply 5 V on 470 Ω | load current | 0,0106383 A | 0,0106383 A | 0 | 1,0·10^-6 | V/R |
| Virtual DC supply 5 V, limit 100 mA, on 10 Ω | load current | 0,1 A | 0,1 A | 0 | 0,01 | current limit |
| Virtual DC supply 5 V, limit 100 mA, on 10 Ω | voltage across the load | 1 V | 1 V | 0 | 0,01 | Ilimit·R |

## 10. DC taraması ve lojik analizör

| Devre | Büyüklük | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 0 | 0 V | 0 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 0 V | 0 V | 0 V | 0 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 1 | 1 V | 1 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 1 V | 0,319728 V | 0,319728 V | 0 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 2 | 2 V | 2 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 2 V | 0,639456 V | 0,639456 V | 0 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 3 | 3 V | 3 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 3 V | 0,959184 V | 0,959184 V | 1,1·10^-16 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 4 | 4 V | 4 V | 1,6·10^-13 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 4 V | 1,27891 V | 1,27891 V | 5,0·10^-14 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 5 | 5 V | 5 V | 4,4·10^-15 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 5 V | 1,59864 V | 1,59864 V | 1,3·10^-15 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 6 | 6 V | 6 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 6 V | 1,91837 V | 1,91837 V | 2,2·10^-16 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 7 | 7 V | 7 V | 1,8·10^-15 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 7 V | 2,2381 V | 2,2381 V | 0 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 8 | 8 V | 8 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 8 V | 2,55782 V | 2,55782 V | 0 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 9 | 9 V | 9 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 9 V | 2,87755 V | 2,87755 V | 4,4·10^-16 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | supply voltage at step 10 | 10 V | 10 V | 0 V (mutlak) | 1,0·10^-9 V | swept value |
| Divider 10 kΩ / 4.7 kΩ on the swept laboratory supply | tap voltage at 10 V | 3,19728 V | 3,19728 V | 0 V (mutlak) | 1,0·10^-9 V | V·R2/(R1+R2) |
| Arduino Uno R3, program blink-fast, logic analyzer on D13 | frequency | 999,375 Hz | 999,375 Hz | 1,1·10^-16 | 0,001 | 16 MHz / (2·8005 cycles) |
| Arduino Uno R3, program blink-fast, logic analyzer on D13 | falling edges in 10 ms | 10 count | 10 count | 0 count (mutlak) | 1 count | 10 ms · 999.4 Hz |
| Arduino Uno R3, program blink-fast, logic analyzer on D13 | rising edges in 10 ms | 10 count | 10 count | 0 count (mutlak) | 1 count | 10 ms · 999.4 Hz |

## 11. Genişleme paketi – simülasyon: pasif parçaların aile devreleri (bütün parçalar)

Bu grupta 178 parça kendi aile devresinde çözülmüştür. Her satır, o aile devresinde o büyüklük için **hatası en büyük** parçadır.

| Aile devresi | Parça | Ölçüm | Büyüklük (en kötü parça) | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| Direnç: 1 kΩ ile gerilim bölücü | 1 | 1 | Köprü üzerindeki gerilim (en büyük hata: ntc.pas.r-0r-jumper) | 5,00000·10^-6 V | 5,00000·10^-6 V | 0 V (mutlak) | 1,0·10^-9 V | V·R/(R + 1 kΩ) |
| Direnç: 1 kΩ ile gerilim bölücü | 22 | 22 | Direnç üzerindeki gerilim (en büyük hata: ntc.pas.r-cement-10w) | 4,54545 V | 4,54545 V | 0 | 1,0·10^-6 | V·R/(R + 1 kΩ) |
| Kondansatör: seri dirençle şarj (boş başlangıç) | 55 | 55 | Uç gerilimi, t = 1·τ (en büyük hata: ntc.pas.c-edlc-2v7-10f) | 3,16101 V | 3,16102 V | 4,8·10^-6 | 0,002 | V·(1 − R/(R+ESR)·e^(−t/τ)), τ = (R+ESR)·C |
| Kondansatör: seri dirençle şarj (boş başlangıç) | 55 | 55 | Uç gerilimi, t = 2·τ (en büyük hata: ntc.pas.c-elko-10x12_5) | 4,32347 V | 4,32348 V | 2,6·10^-6 | 0,002 | V·(1 − R/(R+ESR)·e^(−t/τ)), τ = (R+ESR)·C |
| Bobin: seri dirençle akımın yükselişi (akımsız başlangıç) | 34 | 34 | Akım, t = 1·τ (en büyük hata: ntc.pas.fb-chip-0402) | 0,031547 A | 0,0315471 A | 4,8·10^-6 | 0,002 | V/(R+R_sargı)·(1 − e^(−t/τ)), τ = L/(R+R_sargı) |
| Bobin: seri dirençle akımın yükselişi (akımsız başlangıç) | 34 | 34 | Akım, t = 2·τ (en büyük hata: ntc.pas.fb-chip-0402) | 0,0431484 A | 0,0431485 A | 2,6·10^-6 | 0,002 | V/(R+R_sargı)·(1 − e^(−t/τ)), τ = L/(R+R_sargı) |
| Potansiyometre: 100 kΩ yüklü bölücü | 9 | 9 | Orta uç gerilimi, konum 0.25 (en büyük hata: ntc.pas.3266w) | 3,68098 V | 3,68098 V | 1,2·10^-16 | 1,0·10^-6 | V·(R_alt‖R_yük)/(R_üst + R_alt‖R_yük) |
| Potansiyometre: 100 kΩ yüklü bölücü | 9 | 9 | Orta uç gerilimi, konum 0.75 (en büyük hata: ntc.pas.3266w) | 1,22699 V | 1,22699 V | 0 | 1,0·10^-6 | V·(R_alt‖R_yük)/(R_üst + R_alt‖R_yük) |
| NTC termistör: 1 kΩ ile bölücü, 25 °C ve 60 °C | 4 | 4 | Termistör gerilimi, 25 °C (en büyük hata: ntc.pas.ntc-mf72-d11) | 0,0248756 V | 0,0248756 V | 1,4·10^-16 | 1,0·10^-6 | R = R₂₅·e^(β·(1/T − 1/T₀)); V·R/(R + 1 kΩ) |
| NTC termistör: 1 kΩ ile bölücü, 25 °C ve 60 °C | 4 | 4 | Termistör gerilimi, 60 °C (en büyük hata: ntc.pas.ntc-mf72-d11) | 0,0062077 V | 0,0062077 V | 0 | 1,0·10^-6 | R = R₂₅·e^(β·(1/T − 1/T₀)); V·R/(R + 1 kΩ) |
| Sigorta: anma akımının yarısında iletim, sürekli aşırı akımda açma | 15 | 15 | Sağlam sigortanın gerilim düşümü (en büyük hata: ntc.pas.ptc-rxef110) | 0,049505 V | 0,049505 V | 2,8·10^-16 | 1,0·10^-6 | V·R_soğuk/(R + R_soğuk), R_soğuk = 0,1 V / I_anma |
| Sigorta: anma akımının yarısında iletim, sürekli aşırı akımda açma | 15 | 15 | Açmış sigortanın üzerindeki gerilim (en büyük hata: ntc.pas.fuse-blade-ato) | 5 V | 5 V | 1,8·10^-16 | 1,0·10^-6 | V·R_açık/(R + R_açık) |
| Ortak uçlu direnç ağı: bütün dirençler paralel, 1 kΩ ile bölücü | 4 | 4 | Ağın üzerindeki gerilim (en büyük hata: ntc.pas.r-sip-10-bussed) | 2,63158 V | 2,63158 V | 1,7·10^-16 | 1,0·10^-6 | V·(R/n)/(R/n + 1 kΩ) |
| Ayrık dirençli ağ: bütün dirençler seri, 1 kΩ ile bölücü | 3 | 16 | Her direncin üzerindeki gerilim (en büyük hata: ntc.pas.r-dip-16-isolated.dip-16) | 0,617284 V | 0,617284 V | 9,0·10^-16 | 1,0·10^-6 | V·R/(n·R + 1 kΩ) |
| Kristal / rezonatör: 1 kΩ arkasında AC taraması | 14 | 14 | Kristal üzerindeki genlik (rezonansın yüzde biri) (en büyük hata: ntc.pas.xtal-hc49s) | 0,999987 V/V | 0,999987 V/V | 3,4·10^-15 | 0,001 | \|Z/(R + Z)\|; Z = (R₁ + jωL₁ + 1/(jωC₁)) ‖ 1/(jωC₀) |
| Kristal / rezonatör: 1 kΩ arkasında AC taraması | 14 | 14 | Kristal üzerindeki genlik (seri rezonans) (en büyük hata: ntc.pas.res-zta) | 0,00792295 V/V | 0,00792295 V/V | 1,6·10^-13 | 0,001 | \|Z/(R + Z)\|; Z = (R₁ + jωL₁ + 1/(jωC₁)) ‖ 1/(jωC₀) |
| Pil: 1 kΩ yük | 13 | 13 | Uç gerilimi (en büyük hata: ntc.pwr.bat-14500) | 3,7 V | 3,7 V | 0 | 1,0·10^-6 | E·R/(R + R_iç) |
| Hoparlör: 100 Ω ile bölücü (ses bobininin DC direnci) | 3 | 3 | Hoparlör gerilimi (en büyük hata: ntc.dmr.speaker-28mm-8r-1w) | 0,37037 V | 0,37037 V | 0 | 1,0·10^-6 | V·R_bobin/(R_bobin + 100 Ω) |
| Piezo eleman: 1 MΩ arkasında DC (yalnızca kaçak direnç iletir) | 1 | 1 | Eleman gerilimi (en büyük hata: ntc.dmr.piezo-disc-27mm) | 4,54545 V | 4,54545 V | 1,8·10^-13 | 1,0·10^-6 | V·R_kaçak/(R_kaçak + 1 MΩ) |

## 12. Genişleme paketi – simülasyon: yarı iletkenlerin aile devreleri (bütün parçalar)

Bu grupta 398 parça kendi aile devresinde çözülmüştür. Her satır, o aile devresinde o büyüklük için **hatası en büyük** parçadır.

| Aile devresi | Parça | Ölçüm | Büyüklük (en kötü parça) | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| Diyot: 5 V ve 1 kΩ ile ileri ve ters kutuplama | 57 | 57 | İleri gerilim (en büyük hata: ntc.dsc.b58xxw.sod-123) | 0,218428 V | 0,218428 V | 1,1·10^-11 | 0,001 | Shockley denkleminin ikiye bölmeyle çözümü: V = I·(R + rs) + n·Vt·ln(I/Is + 1) |
| Diyot: 5 V ve 1 kΩ ile ileri ve ters kutuplama | 57 | 57 | Ters akım (en büyük hata: ntc.dsc.1n4148w.sod-123) | 3,50000·10^-9 A | 3,50500·10^-9 A | 0,0014 | 0,01 | doyma akımı Is |
| Zener / TVS diyot: test akımında ters kırılma, ileri yönde diyot | 20 | 20 | Kırılma gerilimi (varsayılan değer) (en büyük hata: ntc.dsc.1n52xxb.do-35) | 5,1 V | 5,1 V | 5,1·10^-12 | 0,001 | test akımında V = Vz; R = (V − Vz)/Izt |
| Zener / TVS diyot: test akımında ters kırılma, ileri yönde diyot | 20 | 20 | Kırılma gerilimi (9,1 V seçildi) (en büyük hata: ntc.ana.lm336-2_5.to-92) | 9,1 V | 9,1 V | 1,1·10^-11 | 0,001 | test akımında V = Vz; R = (V − Vz)/Izt |
| Zener / TVS diyot: test akımında ters kırılma, ileri yönde diyot | 20 | 20 | İleri gerilim (en büyük hata: ntc.ana.lm336-2_5.to-92) | 0,688298 V | 0,688298 V | 1,1·10^-11 | 0,001 | Shockley denkleminin ikiye bölmeyle çözümü |
| LED: anma akımı için hesaplanan seri dirençle | 14 | 14 | İleri gerilim (en büyük hata: ntc.dsc.led-0402) | 2 V | 2 V | 2,2·10^-12 | 0,001 | anma noktası: I_F akımında V_F; R = (V − V_F)/I_F |
| LED: anma akımı için hesaplanan seri dirençle | 14 | 14 | Ters akım (en büyük hata: ntc.dsc.tsal6200) | 0 A | 6,75165·10^-12 A | 6,8·10^-12 A (mutlak) | 1,0·10^-7 A | ters kutuplamada akım yok |
| RGB LED: her renk kendi seri direnciyle | 1 | 1 | İleri gerilim (kırmızı) (en büyük hata: ntc.dsc.led-5mm-rgb-ca) | 2 V | 2 V | 2,2·10^-12 | 0,001 | anma noktası: I_F akımında V_F |
| RGB LED: her renk kendi seri direnciyle | 1 | 1 | İleri gerilim (yeşil) (en büyük hata: ntc.dsc.led-5mm-rgb-ca) | 3,1 V | 3,1 V | 2,3·10^-12 | 0,001 | anma noktası: I_F akımında V_F |
| RGB LED: her renk kendi seri direnciyle | 1 | 1 | İleri gerilim (mavi) (en büyük hata: ntc.dsc.led-5mm-rgb-ca) | 3,2 V | 3,2 V | 2,5·10^-12 | 0,001 | anma noktası: I_F akımında V_F |
| Çift diyot: her diyot ayrı ayrı anma akımında | 9 | 18 | İleri gerilim (en büyük hata: ntc.dsc.bav70.sot-23) | 0,72 V | 0,72 V | 4,6·10^-12 | 0,001 | anma noktası: I_F akımında V_F; diğer diyot akımsız |
| Köprü doğrultucu: 12 V girişin iki yönünde 1 kΩ yük | 7 | 14 | Çıkış gerilimi (en büyük hata: ntc.dsc.gbj25xx) | 10,5238 V | 10,5238 V | 2,5·10^-9 | 0,001 | iki diyot düşümü: V = I·R + 2·(n·Vt·ln(I/Is + 1) + I·rs), ikiye bölmeyle |
| Çift yönlü kırpıcı (TVS / varistör): iki yönde test akımında | 5 | 10 | Kırpma gerilimi (test akımında) (en büyük hata: ntc.dsc.pesd5v0s1ba.sod-323) | 6,40125 V | 6,40125 V | 3,3·10^-11 | 0,001 | V_kırılma + Vt·ln(I/Is + 1) + I·R_seri |
| Çift yönlü kırpıcı (TVS / varistör): iki yönde test akımında | 4 | 4 | Kırılmanın altında akım (25 V) (en büyük hata: ntc.pas.mov-07d) | 0 A | 2,48124·10^-11 A | 2,5·10^-11 A (mutlak) | 1,0·10^-7 A | kırılma geriliminin altında akım yok |
| NPN transistör: ortak emetör, taban direnciyle | 70 | 70 | Akım kazancı I_C/I_B (en büyük hata: ntc.dsc.mje13007.to-220) | 5  | 5  | 4,6·10^-7 | 0,001 | etkin bölgede I_C = β·I_B (β: paketin verdiği hFE) |
| NPN transistör: ortak emetör, taban direnciyle | 70 | 70 | Kesimde toplayıcı akımı (en büyük hata: ntc.dsc.2n1711.to-39) | 0 A | 5,02000·10^-12 A | 5,0·10^-12 A (mutlak) | 1,0·10^-7 A | V_BE = 0 iken akım yok |
| PNP transistör: ortak emetör, taban direnciyle | 55 | 55 | Akım kazancı I_C/I_B (en büyük hata: ntc.dsc.mjd32c.dpak) | 10  | 10  | 4,2·10^-7 | 0,001 | etkin bölgede I_C = β·I_B (β: paketin verdiği hFE) |
| PNP transistör: ortak emetör, taban direnciyle | 55 | 55 | Kesimde toplayıcı akımı (en büyük hata: ntc.dsc.bc640.to-92) | 0 A | 5,02000·10^-12 A | 5,0·10^-12 A (mutlak) | 1,0·10^-7 A | V_BE = 0 iken akım yok |
| Darlington transistör (NPN): ortak emetör, taban direnciyle | 11 | 11 | Toplayıcı akımı (en büyük hata: ntc.dsc.bd679.to-126) | 7,88990·10^-4 A | 7,88993·10^-4 A | 3,5·10^-6 | 0,002 | I_C = β·I_B·(1 + V_CB1/V_A) + β·(I_B + I_C1)·(1 + V_CB2/V_A), β = √(hFE + 1) − 1 |
| Darlington transistör (PNP): ortak emetör, taban direnciyle | 9 | 9 | Toplayıcı akımı (en büyük hata: ntc.dsc.bd680.to-126) | 7,88990·10^-4 A | 7,88993·10^-4 A | 3,5·10^-6 | 0,002 | I_C = β·I_B·(1 + V_CB1/V_A) + β·(I_B + I_C1)·(1 + V_CB2/V_A), β = √(hFE + 1) − 1 |
| MOSFET (N kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim | 70 | 70 | Savak akımı (iletimde) (en büyük hata: ntc.dsc.2n7002.sot-23) | 0,00992521 A | 0,00992521 A | 1,2·10^-13 | 1,0·10^-4 | Shichman–Hodges: I = β·(V_ov·V_DS − V_DS²/2), yük doğrusuyla kapalı çözüm |
| MOSFET (N kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim | 70 | 70 | İletim direnci V_DS/I_D (en büyük hata: ntc.dsc.irf7413.soic-8) | 0,011 Ω | 0,011 Ω | 1,4·10^-9 | 0,002 | 1/(β·(V_ov − V_DS/2)) |
| MOSFET (N kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim | 70 | 70 | Kesimde savak akımı (en büyük hata: ntc.dsc.2n7000.to-92) | 0 A | 2,00100·10^-11 A | 2,0·10^-11 A (mutlak) | 1,0·10^-7 A | V_GS = 0 iken akım yok |
| MOSFET (P kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim | 24 | 24 | Savak akımı (iletimde) (en büyük hata: ntc.dsc.bss84.sot-23) | 0,00990038 A | 0,00990038 A | 4,7·10^-13 | 1,0·10^-4 | Shichman–Hodges: I = β·(V_ov·V_DS − V_DS²/2), yük doğrusuyla kapalı çözüm |
| MOSFET (P kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim | 24 | 24 | İletim direnci V_DS/I_D (en büyük hata: ntc.dsc.irf4905.to-220) | 0,0200003 Ω | 0,0200003 Ω | 1,4·10^-9 | 0,002 | 1/(β·(V_ov − V_DS/2)) |
| MOSFET (P kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim | 24 | 24 | Kesimde savak akımı (en büyük hata: ntc.dsc.ao3401a.sot-23) | 0 A | 2,00100·10^-11 A | 2,0·10^-11 A (mutlak) | 1,0·10^-7 A | V_GS = 0 iken akım yok |
| JFET (N kanal): V_GS = 0 iken doyma akımı | 10 | 10 | Savak akımı (en büyük hata: ntc.dsc.j201.to-92) | 2,39952·10^-4 A | 2,39952·10^-4 A | 1,7·10^-7 | 1,0·10^-4 | I_D = I_DSS·(1 + λ·V_DS), yük doğrusuyla kapalı çözüm |
| IGBT: anma kapı geriliminde iletim, V_GE = 0 iken kesim | 7 | 7 | Toplayıcı akımı (iletimde) (en büyük hata: ntc.dsc.fgh40n60sfd.to-247) | 0,960971 A | 0,960971 A | 1,7·10^-13 | 0,001 | V = I·R + V_eklem(I) + V_kanal(I), ikiye bölmeyle |
| IGBT: anma kapı geriliminde iletim, V_GE = 0 iken kesim | 7 | 7 | Kesimde toplayıcı akımı (en büyük hata: ntc.dsc.hgtg20n60a4d.to-247) | 0 A | 1,50003·10^-11 A | 1,5·10^-11 A (mutlak) | 1,0·10^-7 A | V_GE = 0 iken akım yok |
| Tristör (SCR): kapı akımıyla iletim, kapısız kesim | 9 | 9 | İletim gerilimi (en büyük hata: ntc.dsc.2n506x.to-92) | 1,0033 V | 1,0033 V | 0 | 0,001 | V_T0 + I·r_T |
| Tristör (SCR): kapı akımıyla iletim, kapısız kesim | 9 | 9 | Kesimde akım (en büyük hata: ntc.dsc.2n506x.to-92) | 1,20000·10^-7 A | 1,20000·10^-7 A | 6,0·10^-18 A (mutlak) | 1,0·10^-7 A | V/(R + R_kesim) |
| Triyak: kapı akımıyla iki yönde iletim, kapısız kesim | 15 | 15 | İletim gerilimi (en büyük hata: ntc.dsc.bt134-600e.to-126) | 1,0033 V | 1,0033 V | 0 | 0,001 | V_T0 + I·r_T |
| Triyak: kapı akımıyla iki yönde iletim, kapısız kesim | 15 | 15 | İletim gerilimi (ters yön) (en büyük hata: ntc.dsc.bta06-600b.to-220) | 1,0033 V | 1,0033 V | 2,4·10^-15 | 0,001 | V_T0 + I·r_T |
| Triyak: kapı akımıyla iki yönde iletim, kapısız kesim | 15 | 15 | Kesimde akım (en büyük hata: ntc.dsc.bt134-600e.to-126) | 1,20000·10^-7 A | 1,20000·10^-7 A | 6,0·10^-18 A (mutlak) | 1,0·10^-7 A | V/(R + R_kesim) |
| Optokuplör: LED akımından toplayıcı akımına | 5 | 5 | Toplayıcı akımı (en büyük hata: ntc.dsc.4n25.dip-6) | 0,00102622 A | 0,00102492 A | 0,0013 | 0,005 | doğrusal bölgede I_C = CTR·I_F |
| Optokuplör: LED akımından toplayıcı akımına | 5 | 5 | Giriş LED gerilimi (en büyük hata: ntc.dsc.4n33.dip-6) | 1,10036 V | 1,10036 V | 1,1·10^-11 | 0,001 | n·Vt·ln(I/Is + 1) + I·rs |

## 13. Genişleme paketi – simülasyon: analog tümdevrelerin ve elektromekanik parçaların aile devreleri (bütün parçalar)

Bu grupta 265 parça kendi aile devresinde çözülmüştür. Her satır, o aile devresinde o büyüklük için **hatası en büyük** parçadır.

| Aile devresi | Parça | Ölçüm | Büyüklük (en kötü parça) | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| İşlemsel yükselteç (tek): tek beslemede evirmeyen yükselteç | 35 | 35 | Çıkış gerilimi (kazanç 2) (en büyük hata: ntc.ana.op27.dip-8) | 3 V | 3,00006 V | 2,0·10^-5 | 5,0·10^-4 | V_giriş·(1 + R_f/R_g) |
| İşlemsel yükselteç (çift): tek beslemede evirmeyen yükselteç | 53 | 53 | Çıkış gerilimi (kazanç 2) (en büyük hata: ntc.ana.njm4558.dip-8) | 3 V | 3,00006 V | 2,0·10^-5 | 5,0·10^-4 | V_giriş·(1 + R_f/R_g) |
| İşlemsel yükselteç (çift): tek beslemede evirmeyen yükselteç | 53 | 53 | Çıkış gerilimi (kazanç 3) (en büyük hata: ntc.ana.njm4558.dip-8) | 4,5 V | 4,50004 V | 9,9·10^-6 | 5,0·10^-4 | V_giriş·(1 + R_f/R_g) |
| İşlemsel yükselteç (dörtlü): tek beslemede evirmeyen yükselteç | 31 | 31 | Çıkış gerilimi (kazanç 2) (en büyük hata: ntc.ana.lm2902.dip-14) | 3 V | 3,00006 V | 2,0·10^-5 | 5,0·10^-4 | V_giriş·(1 + R_f/R_g) |
| İşlemsel yükselteç (dörtlü): tek beslemede evirmeyen yükselteç | 31 | 31 | Çıkış gerilimi (kazanç 3) (en büyük hata: ntc.ana.lm2902.dip-14) | 4,5 V | 4,50004 V | 9,9·10^-6 | 5,0·10^-4 | V_giriş·(1 + R_f/R_g) |
| İşlemsel yükselteç (dörtlü): tek beslemede evirmeyen yükselteç | 31 | 31 | Çıkış gerilimi (kazanç 4) (en büyük hata: ntc.ana.lm348.dip-14) | 6 V | 6 V | 1,0·10^-7 | 5,0·10^-4 | V_giriş·(1 + R_f/R_g) |
| İşlemsel yükselteç (dörtlü): tek beslemede evirmeyen yükselteç | 31 | 31 | Çıkış gerilimi (kazanç 5) (en büyük hata: ntc.ana.lm2902.dip-14) | 7,5 V | 7,49992 V | 1,0·10^-5 | 5,0·10^-4 | V_giriş·(1 + R_f/R_g) |
| Karşılaştırıcı (tek): açık toplayıcı çıkış, 10 kΩ çekme direnci | 1 | 1 | Çıkış yüksek (transistör kesimde) (en büyük hata: ntc.ana.lmv331.sot-23-5) | 5 V | 5 V | 1,4·10^-8 | 1,0·10^-4 | V+ (çekme direncinden akım akmaz) |
| Karşılaştırıcı (tek): açık toplayıcı çıkış, 10 kΩ çekme direnci | 1 | 1 | Çıkış alçak (transistör doymada) (en büyük hata: ntc.ana.lmv331.sot-23-5) | 0,0164457 V | 0,016451 V | 3,2·10^-4 | 0,02 | V+·R_doyma/(R_çekme + R_doyma), R_doyma = 33 Ω |
| Karşılaştırıcı (çift): açık toplayıcı çıkış, 10 kΩ çekme direnci | 5 | 10 | Çıkış yüksek (transistör kesimde) (en büyük hata: ntc.ana.lm2903.dip-8) | 5 V | 5 V | 1,4·10^-8 | 1,0·10^-4 | V+ (çekme direncinden akım akmaz) |
| Karşılaştırıcı (çift): açık toplayıcı çıkış, 10 kΩ çekme direnci | 5 | 10 | Çıkış alçak (transistör doymada) (en büyük hata: ntc.ana.lm2903.dip-8) | 0,0164457 V | 0,016451 V | 3,2·10^-4 | 0,02 | V+·R_doyma/(R_çekme + R_doyma), R_doyma = 33 Ω |
| Karşılaştırıcı (dörtlü): açık toplayıcı çıkış, 10 kΩ çekme direnci | 4 | 16 | Çıkış yüksek (transistör kesimde) (en büyük hata: ntc.ana.lm2901.dip-14) | 5 V | 5 V | 1,4·10^-8 | 1,0·10^-4 | V+ (çekme direncinden akım akmaz) |
| Karşılaştırıcı (dörtlü): açık toplayıcı çıkış, 10 kΩ çekme direnci | 4 | 16 | Çıkış alçak (transistör doymada) (en büyük hata: ntc.ana.lm2901.dip-14) | 0,0164457 V | 0,016451 V | 3,2·10^-4 | 0,02 | V+·R_doyma/(R_çekme + R_doyma), R_doyma = 33 Ω |
| 555 zamanlayıcı: kararsız (astable) çalışma | 9 | 9 | Periyot (en büyük hata: ntc.ana.icm7555.dip-8) | 1,47150·10^-4 s | 1,47303·10^-4 s | 0,001 | 0,01 | ln2·(R_A + R_B)·C + (R_B + R_A‖R_d)·C·ln((2V/3 − V_d)/(V/3 − V_d)) |
| 555 zamanlayıcı: kararsız (astable) çalışma | 9 | 9 | Yüksek süre (en büyük hata: ntc.ana.lm555.dip-8) | 7,62462·10^-5 s | 7,63959·10^-5 s | 0,002 | 0,02 | ln2·(R_A + R_B)·C |
| 556 çift zamanlayıcı: iki kararsız devre | 3 | 3 | Periyot (zamanlayıcı 1) (en büyük hata: ntc.ana.lm556.dip-14) | 1,47150·10^-4 s | 1,47301·10^-4 s | 0,001 | 0,01 | ln2·(R_A + R_B)·C + (R_B + R_A‖R_d)·C·ln((2V/3 − V_d)/(V/3 − V_d)) |
| 556 çift zamanlayıcı: iki kararsız devre | 3 | 3 | Yüksek süre (zamanlayıcı 1) (en büyük hata: ntc.ana.lm556.dip-14) | 7,62462·10^-5 s | 7,63952·10^-5 s | 0,002 | 0,02 | ln2·(R_A + R_B)·C |
| 556 çift zamanlayıcı: iki kararsız devre | 3 | 3 | Periyot (zamanlayıcı 2) (en büyük hata: ntc.ana.lm556.dip-14) | 3,23730·10^-4 s | 3,23882·10^-4 s | 4,7·10^-4 | 0,01 | ln2·(R_A + R_B)·C + (R_B + R_A‖R_d)·C·ln((2V/3 − V_d)/(V/3 − V_d)) |
| 556 çift zamanlayıcı: iki kararsız devre | 3 | 3 | Yüksek süre (zamanlayıcı 2) (en büyük hata: ntc.ana.lm556.dip-14) | 1,67742·10^-4 s | 1,67891·10^-4 s | 8,9·10^-4 | 0,02 | ln2·(R_A + R_B)·C |
| Enstrümantasyon yükselteci: 0,3 V fark gerilimi, kazanç R_G ile yaklaşık 10 | 12 | 12 | Çıkış gerilimi (en büyük hata: ntc.ana.ad620.dip-8) | 3 V | 2,99998 V | 8,1·10^-6 | 0,001 | V_ref + G_fark·(1 + 2·R_f/R_G)·(V+ − V−) |
| Doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük | 36 | 36 | Çıkış gerilimi (düzenleme) (en büyük hata: ntc.ana.ref02.dip-8) | 4,99975 V | 4,99975 V | 1,8·10^-16 | 1,0·10^-4 | min(V_ayar, V_giriş − V_düşüm)·R_yük/(R_yük + R_çıkış) |
| Doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük | 36 | 36 | Çıkış gerilimi (düşüm bölgesi) (en büyük hata: ntc.pwr.l78lxx.soic-8) | 4,14917 V | 4,14917 V | 4,3·10^-16 | 1,0·10^-4 | min(V_ayar, V_giriş − V_düşüm)·R_yük/(R_yük + R_çıkış) |
| Ayarlı düzenleyici: 240 Ω / 720 Ω bölücü | 10 | 10 | Çıkış gerilimi (en büyük hata: ntc.pwr.lm1084.to-220) | 5,03558 V | 5,03558 V | 1,0·10^-9 | 1,0·10^-4 | V_ref·(1 + R2/R1) + I_ayar·R2 |
| Negatif doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük (GND kaynağın + ucunda) | 2 | 2 | Çıkış gerilimi (düzenleme) (en büyük hata: ntc.pwr.l79lxx.to-92) | -4,99695 V | -4,99695 V | 1,8·10^-16 | 1,0·10^-4 | −min(\|V_ayar\|, \|V_giriş\| − V_düşüm)·R_yük/(R_yük + R_çıkış) |
| Negatif doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük (GND kaynağın + ucunda) | 2 | 2 | Çıkış gerilimi (düşüm bölgesi) (en büyük hata: ntc.pwr.l79xx.to-220) | -4,29971 V | -4,29971 V | 2,1·10^-16 | 1,0·10^-4 | −min(\|V_ayar\|, \|V_giriş\| − V_düşüm)·R_yük/(R_yük + R_çıkış) |
| Negatif ayarlı düzenleyici: 120 Ω / 360 Ω bölücü (toprak kaynağın + ucunda) | 1 | 1 | Çıkış gerilimi (en büyük hata: ntc.pwr.lm337.to-220) | -5,02198 V | -5,02198 V | 6,7·10^-10 | 1,0·10^-4 | −V_ref·(1 + R2/R1) − I_ayar·R2 |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out1 yüksek (kaynak) (en büyük hata: ntc.pwr.l293d.dip-16) | 3,61194 V | 3,61208 V | 3,8·10^-5 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out2 alçak (batan) (en büyük hata: ntc.pwr.l293d.dip-16) | 1,18905 V | 1,18894 V | 9,4·10^-5 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out3 yüksek (kaynak) (en büyük hata: ntc.pwr.l293d.dip-16) | 3,61194 V | 3,61208 V | 3,8·10^-5 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out4 alçak (batan) (en büyük hata: ntc.pwr.l293d.dip-16) | 1,18905 V | 1,18894 V | 9,4·10^-5 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out1 alçak (batan) (en büyük hata: ntc.pwr.l293d.dip-16) | 1,18905 V | 1,18894 V | 9,4·10^-5 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out2 yüksek (kaynak) (en büyük hata: ntc.pwr.l293d.dip-16) | 3,61194 V | 3,61208 V | 3,8·10^-5 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out3 alçak (batan) (en büyük hata: ntc.pwr.l293d.dip-16) | 1,18905 V | 1,18894 V | 9,4·10^-5 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out4 yüksek (kaynak) (en büyük hata: ntc.pwr.l293d.dip-16) | 3,61194 V | 3,61208 V | 3,8·10^-5 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out1 kapalı (EN = L) (en büyük hata: ntc.pwr.l293d.dip-16) | 0 V | 5,00000·10^-11 V | 5,0·10^-11 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out2 kapalı (EN = L) (en büyük hata: ntc.pwr.l293d.dip-16) | 5 V | 5 V | 1,0·10^-10 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out3 kapalı (EN = L) (en büyük hata: ntc.pwr.l293d.dip-16) | 0 V | 5,00000·10^-11 V | 5,0·10^-11 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2) | 2 | 2 | out4 kapalı (EN = L) (en büyük hata: ntc.pwr.l293d.dip-16) | 5 V | 5 V | 1,0·10^-10 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out1 yüksek (kaynak) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 4,03756 V | 4,03756 V | 6,1·10^-13 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out2 alçak (batan) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 0,904762 V | 0,904762 V | 4,8·10^-13 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out3 yüksek (kaynak) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 4,03756 V | 4,03756 V | 6,1·10^-13 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out4 alçak (batan) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 0,904762 V | 0,904762 V | 4,8·10^-13 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out1 alçak (batan) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 0,904762 V | 0,904762 V | 4,8·10^-13 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out2 yüksek (kaynak) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 4,03756 V | 4,03756 V | 6,1·10^-13 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out3 alçak (batan) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 0,904762 V | 0,904762 V | 4,8·10^-13 | 0,001 | V_S − (V_S − V0_L)·R/(R + R_L) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out4 yüksek (kaynak) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 4,03756 V | 4,03756 V | 6,1·10^-13 | 0,001 | (V_S − V0_H)·R/(R + R_H) |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out1 kapalı (EN = L) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 0 V | 0 V | 0 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out2 kapalı (EN = L) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 5 V | 5 V | 5,0·10^-11 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out3 kapalı (EN = L) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 0 V | 0 V | 0 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta | 1 | 1 | out4 kapalı (EN = L) (en büyük hata: ntc.pwr.l298n.multiwatt-15) | 5 V | 5 V | 5,0·10^-11 V (mutlak) | 1,0·10^-4 V | Yük akımı yok: çıkış yükün öbür ucunda |
| Darlington dizisi (7 kanal): 5 V lojik girişle 1 kΩ yük | 2 | 11 | Kesimdeki kanalın çıkışı (en büyük hata: ntc.pwr.uln2003a.soic-16) | 5 V | 5 V | 2,0·10^-9 | 1,0·10^-5 | yük direncinden akım akmaz: V+ |
| Darlington dizisi (8 kanal): 5 V lojik girişle 1 kΩ yük | 2 | 16 | Kesimdeki kanalın çıkışı (en büyük hata: ntc.pwr.uln2803a.dip-18) | 5 V | 5 V | 2,0·10^-9 | 1,0·10^-5 | yük direncinden akım akmaz: V+ |
| Analog anahtar (dörtlü): 10 kΩ yük, anahtarlar sırayla açık/kapalı | 5 | 20 | Yük gerilimi (anahtar kapalı) (en büyük hata: ntc.dig.74hc4066.dip-14) | 4,96524 V | 4,96524 V | 1,8·10^-16 | 1,0·10^-4 | V·R_yük/(R_yük + R_anahtar) |
| Analog anahtar (dörtlü): 10 kΩ yük, anahtarlar sırayla açık/kapalı | 5 | 20 | Yük gerilimi (anahtar açık) (en büyük hata: ntc.dig.74hc4066.dip-14) | 5,00000·10^-6 V | 5,00000·10^-6 V | 0 V (mutlak) | 1,0·10^-5 V | V·R_yük/(R_yük + R_anahtar) |
| Analog çoklayıcı (8 kanal): seçilen kanal 10 kΩ yüke bağlanır | 4 | 8 | Ortak uç gerilimi (seçili kanal) (en büyük hata: ntc.dig.cd4051b.dip-16) | 4,86855 V | 4,86855 V | 1,8·10^-16 | 1,0·10^-4 | V·R_alt/(R_kapalı + R_alt) |
| Analog çoklayıcı (8 kanal): seçilen kanal 10 kΩ yüke bağlanır | 4 | 4 | Ortak uç gerilimi (engelleme girişi etkin) (en büyük hata: ntc.dig.74hc4051.dip-16) | 4,99996·10^-6 V | 4,99996·10^-6 V | 0 V (mutlak) | 1,0·10^-5 V | bütün kanallar açık: V·R_alt/(R_açık + R_alt) |
| Analog çoklayıcı (çift 4 kanal): seçilen kanal 10 kΩ yüke bağlanır | 4 | 16 | Ortak uç gerilimi (seçili kanal) (en büyük hata: ntc.dig.74hc4052.dip-16) | 4,96524 V | 4,96524 V | 1,8·10^-16 | 1,0·10^-4 | V·R_alt/(R_kapalı + R_alt) |
| Analog çoklayıcı (çift 4 kanal): seçilen kanal 10 kΩ yüke bağlanır | 4 | 8 | Ortak uç gerilimi (engelleme girişi etkin) (en büyük hata: ntc.dig.74hc4052.dip-16) | 4,99998·10^-6 V | 4,99998·10^-6 V | 0 V (mutlak) | 1,0·10^-5 V | bütün kanallar açık: V·R_alt/(R_açık + R_alt) |
| Analog çoklayıcı (üçlü 2 kanal): seçilen kanal 10 kΩ yüke bağlanır | 4 | 24 | Ortak uç gerilimi (seçili kanal) (en büyük hata: ntc.dig.74hc4053.dip-16) | 4,96524 V | 4,96524 V | 0 | 1,0·10^-4 | V·R_alt/(R_kapalı + R_alt) |
| Analog çoklayıcı (üçlü 2 kanal): seçilen kanal 10 kΩ yüke bağlanır | 4 | 12 | Ortak uç gerilimi (engelleme girişi etkin) (en büyük hata: ntc.dig.74hc4053.dip-16) | 4,99999·10^-6 V | 4,99999·10^-6 V | 8,5·10^-22 V (mutlak) | 1,0·10^-5 V | bütün kanallar açık: V·R_alt/(R_açık + R_alt) |
| DC motor / fan: 6 V, 1 Ω seri dirençle kararlı durum | 16 | 16 | Akım (en büyük hata: ntc.dmr.25ga-370) | 0,0902256 A | 0,0902256 A | 6,6·10^-15 | 1,0·10^-6 | (V − k_e·ω)/(R_seri + R) |
| DC motor / fan: 6 V, 1 Ω seri dirençle kararlı durum | 16 | 16 | Açısal hız (en büyük hata: ntc.dmr.25ga-370) | 992,481 rad/s | 992,481 rad/s | 3,4·10^-16 | 1,0·10^-6 | (k_t·V/R − T_s)/(k_t·k_e/R + B) |
| Servo motor: 400 Hz kare dalga (1,25 ms darbe) | 6 | 6 | Kol açısı (en büyük hata: ntc.dmr.ds3218) | -18,9474 ° | -18,8528 ° | 0,095 ° (mutlak) | 0,5 ° | açı_min + (t_darbe − t_min)/(t_max − t_min)·(açı_max − açı_min) |
| Osilatör modülü: 5 V beslemede çıkış frekansı | 6 | 6 | Periyot (varsayılan frekans) (en büyük hata: ntc.pas.osc-dip14) | 1,00000·10^-6 s | 1,00000·10^-6 s | 0 | 0,002 | 1/f |
| Osilatör modülü: 5 V beslemede çıkış frekansı | 6 | 6 | Periyot (50 kHz seçildi) (en büyük hata: ntc.pas.osc-dip14) | 2,00000·10^-5 s | 2,00000·10^-5 s | 1,7·10^-16 | 0,002 | 1/f |
| Buton (4 bacaklı): 1 kΩ seri dirençle, bırakılmış ve basılı | 2 | 2 | Kontak gerilimi (bırakılmış) (en büyük hata: ntc.dmr.b3f-4055) | 5 V | 5 V | 1,8·10^-16 | 1,0·10^-6 | V·R_kontak/(R_kontak + 1 kΩ), ikinci bacak çiftinden |
| Buton (4 bacaklı): 1 kΩ seri dirençle, bırakılmış ve basılı | 2 | 2 | Kontak gerilimi (basılı) (en büyük hata: ntc.dmr.b3f-4055) | 4,99995·10^-5 V | 4,99995·10^-5 V | 1,4·10^-16 | 1,0·10^-6 | V·R_kontak/(R_kontak + 1 kΩ), ikinci bacak çiftinden |
| Anahtar (SPDT): iki konumda farklı yük | 1 | 1 | Ortak uç gerilimi (konum a) (en büyük hata: ntc.dmr.mts-103) | 2,50001 V | 2,50001 V | 9,5·10^-12 | 1,0·10^-6 | V·R_alt/(1 kΩ + R_alt); R_alt: kapalı kontağın yükü ‖ açık kontak |
| Anahtar (SPDT): iki konumda farklı yük | 1 | 1 | Ortak uç gerilimi (konum b) (en büyük hata: ntc.dmr.mts-103) | 3,83721 V | 3,83721 V | 1,3·10^-11 | 1,0·10^-6 | V·R_alt/(1 kΩ + R_alt); R_alt: kapalı kontağın yükü ‖ açık kontak |
| Anahtar (DPDT): iki konumda farklı yük | 2 | 4 | Ortak uç gerilimi (konum a) (en büyük hata: ntc.dmr.mts-202) | 2,50001 V | 2,50001 V | 9,5·10^-12 | 1,0·10^-6 | V·R_alt/(1 kΩ + R_alt); R_alt: kapalı kontağın yükü ‖ açık kontak |
| Anahtar (DPDT): iki konumda farklı yük | 2 | 4 | Ortak uç gerilimi (konum b) (en büyük hata: ntc.dmr.mts-202) | 3,83721 V | 3,83721 V | 1,3·10^-11 | 1,0·10^-6 | V·R_alt/(1 kΩ + R_alt); R_alt: kapalı kontağın yükü ‖ açık kontak |
| Anahtar (DPST): iki kutup birlikte açılır ve kapanır | 1 | 2 | Kontak gerilimi (açık) (en büyük hata: ntc.dmr.kcd4-201) | 5 V | 5 V | 1,8·10^-16 | 1,0·10^-6 | V·R_kontak/(R_kontak + 1 kΩ) |
| Anahtar (DPST): iki kutup birlikte açılır ve kapanır | 1 | 2 | Kontak gerilimi (kapalı) (en büyük hata: ntc.dmr.kcd4-201) | 4,99995·10^-5 V | 4,99995·10^-5 V | 1,4·10^-16 | 1,0·10^-6 | V·R_kontak/(R_kontak + 1 kΩ) |
| DIP anahtar: her anahtar ikili ağırlıklı bir direnci kısa devre eder | 4 | 4 | Zincir gerilimi (tek numaralı anahtarlar kapalı) (en büyük hata: ntc.dmr.dip-switch-10) | 4,92774 V | 4,92774 V | 3,7·10^-11 | 1,0·10^-6 | V·ΣR/(ΣR + 1 kΩ); kapalı anahtar direncini kısa devre eder |
| DIP anahtar: her anahtar ikili ağırlıklı bir direnci kısa devre eder | 4 | 4 | Zincir gerilimi (çift numaralı anahtarlar kapalı) (en büyük hata: ntc.dmr.dip-switch-10) | 4,85755 V | 4,85755 V | 1,7·10^-11 | 1,0·10^-6 | V·ΣR/(ΣR + 1 kΩ); kapalı anahtar direncini kısa devre eder |
| Yedi parçalı gösterge: her parça anma akımı için hesaplanan dirençle | 1 | 8 | Parça ileri gerilimi (en büyük hata: ntc.dmr.5161bs) | 1,8 V | 1,8 V | 2,2·10^-12 | 0,001 | anma noktası: I_F akımında V_F (ikinci ortak uçtan ölçülür) |

## 14. Genişleme paketi – simülasyon: lojik tümdevrelerin aile devreleri (bütün parçalar)

Bu grupta 264 parça kendi aile devresinde çözülmüştür. Her satır, o aile devresinde o büyüklük için **hatası en büyük** parçadır.

| Aile devresi | Parça | Ölçüm | Büyüklük (en kötü parça) | Bağımsız beklenti | Simülasyon | Hata | Tolerans | Beklentinin kaynağı |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| Kapı tümdevresi: her kapı doğruluk tablosunun bütün satırlarıyla | 72 | 72 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc00.soic-14) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift D flip-flop (74x74) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc74.soic-14) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift JK flip-flop (74x107) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc107.dip-14) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift J-K̅ flip-flop (74x109) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc109.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift JK flip-flop (74x112) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc112.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift D flip-flop (CD4013) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4013b.dip-14) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift JK flip-flop (CD4027) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4027b.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Altılı D flip-flop (74x174) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc174.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü D flip-flop (74x175) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc175.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli D flip-flop (74x273) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc273.dip-20) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli D flip-flop, üç durumlu (74x374) | 7 | 7 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc374.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli D flip-flop, izinli (74x377) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc377.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli saydam tutucu (74x373) | 7 | 7 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc373.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Adreslenebilir tutucu (74x259) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc259.dip-16) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü R/S tutucu (CD4043) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4043b.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü D yazmaç, üç durumlu (74x173) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc173.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit ikili sayıcı, asenkron silmeli (74x161) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc161.dip-16) | 10 çıkış | 10 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit ikili sayıcı, senkron silmeli (74x163) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc163.dip-16) | 10 çıkış | 10 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit yukarı/aşağı sayıcı (74x191) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc191.dip-16) | 10 çıkış | 10 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit yukarı/aşağı sayıcı, çift saatli (74x193) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc193.dip-16) | 10 çıkış | 10 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift onluk sayıcı (74x390) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc390.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift 4 bit ikili sayıcı (74x393) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc393.dip-14) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Onluk sayıcı (74x90) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74ls90.dip-14) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit ikili sayıcı (74x93) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74ls93.dip-14) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli Johnson sayıcı (CD4022) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4022b.dip-16) | 18 çıkış | 18 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Onluk Johnson sayıcı (CD4017) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc4017.dip-16) | 22 çıkış | 22 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 14 katlı ikili sayıcı (CD4020) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc4020.dip-16) | 24 çıkış | 24 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 12 katlı ikili sayıcı (CD4040) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc4040.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 7 katlı ikili sayıcı (CD4024) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4024b.dip-14) | 7 çıkış | 7 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 14 katlı sayıcı ve osilatör (CD4060) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc4060.dip-16) | 20 çıkış | 20 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Onluk sayıcı, yedi parça çıkışlı (CD4026) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4026b.dip-16) | 28 çıkış | 28 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Onluk sayıcı, yedi parça çıkışlı (CD4033) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4033b.dip-16) | 15 çıkış | 15 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Ön ayarlı yukarı/aşağı sayıcı (CD4029) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4029b.dip-16) | 9 çıkış | 9 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| BCD yukarı/aşağı sayıcı (CD4510) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4510b.dip-16) | 9 çıkış | 9 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| İkili yukarı/aşağı sayıcı (CD4516) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4516b.dip-16) | 9 çıkış | 9 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift BCD sayıcı (CD4518) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4518b.dip-16) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift ikili sayıcı (CD4520) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4520b.dip-16) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit kaydırmalı yazmaç, paralel çıkışlı (74x164) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc164.dip-14) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit kaydırmalı yazmaç, paralel girişli (74x165) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc165.dip-16) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit kaydırmalı yazmaç, senkron yüklemeli (74x166) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc166.dip-16) | 2 çıkış | 2 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit çift yönlü kaydırmalı yazmaç (74x194) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc194.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit kaydırmalı yazmaç (74x195) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc195.dip-16) | 10 çıkış | 10 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit kaydırmalı yazmaç ve tutucu (CD4094) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc4094.dip-16) | 18 çıkış | 18 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit kaydırmalı yazmaç ve çıkış yazmacı (74x594) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc594.dip-16) | 9 çıkış | 9 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit kaydırmalı yazmaç ve çıkış yazmacı (74x595) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc595.soic-16) | 17 çıkış | 17 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit giriş yazmaçlı kaydırmalı yazmaç (74x597) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc597.dip-16) | 1 çıkış | 1 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift 4 bit kaydırmalı yazmaç (CD4015) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4015b.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit kaydırmalı yazmaç, paralel girişli (CD4021) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4021b.dip-16) | 6 çıkış | 6 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 3→8 kod çözücü (74x138) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc138.dip-16) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift 2→4 kod çözücü (74x139) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc139.dip-16) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4→16 kod çözücü (74x154) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc154.dip-24w) | 32 çıkış | 32 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| BCD→onluk kod çözücü (CD4028) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4028b.dip-16) | 20 çıkış | 20 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4→16 tutuculu kod çözücü (CD4514) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4514b.dip-24w) | 32 çıkış | 32 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| BCD→yedi parça tutucu/sürücü (CD4511) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc4511.dip-16) | 28 çıkış | 28 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| BCD→yedi parça sürücü, açık toplayıcı (74x47) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74ls47.dip-16) | 14 çıkış | 14 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8→1 çoklayıcı (74x151) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc151.dip-16) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8→1 çoklayıcı, üç durumlu (74x251) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc251.dip-16) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift 4→1 çoklayıcı (74x153) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc153.dip-16) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Çift 4→1 çoklayıcı, üç durumlu (74x253) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc253.dip-16) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü 2→1 çoklayıcı (74x157) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc157.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü 2→1 çoklayıcı, evirici (74x158) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc158.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü 2→1 çoklayıcı, üç durumlu (74x257) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc257.dip-16) | 8 çıkış | 8 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 10→4 öncelikli kodlayıcı (74x147) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc147.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8→3 öncelikli kodlayıcı (74x148) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc148.dip-16) | 15 çıkış | 15 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit tam toplayıcı (74x283) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc283.dip-16) | 10 çıkış | 10 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 4 bit büyüklük karşılaştırıcı (74x85) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc85.dip-16) | 9 çıkış | 9 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| 8 bit eşitlik karşılaştırıcı (74x688) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc688.dip-20) | 3 çıkış | 3 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü üç durumlu tampon, alçak izinli (74x125) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc125.dip-14) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Dörtlü üç durumlu tampon, yüksek izinli (74x126) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc126.dip-14) | 4 çıkış | 4 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli evirici tampon (74x240) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc240.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli tampon, karşıt izinli (74x241) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc241.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli tampon (74x244) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc244.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Altılı tampon (74x365) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc365.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Altılı tampon, 4 + 2 (74x367) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc367.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli evirici tampon (74x540) | 2 | 2 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc540.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli tampon (74x541) | 3 | 3 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc541.dip-20) | 16 çıkış | 16 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Sekizli çift yönlü alıcı-verici (74x245) | 4 | 4 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.74hc245.dip-20) | 24 çıkış | 24 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Altılı evirici tampon (CD4049) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4049ub.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |
| Altılı tampon (CD4050) | 1 | 1 | İşlev tablosuyla eşleşen çıkış (en büyük hata: ntc.dig.cd4050b.dip-16) | 12 çıkış | 12 çıkış | 0 çıkış (mutlak) | 0 çıkış | veri sayfası işlev tablosu (bacak adlarıyla) |

## 15. PCB üzerinde 3D modeller: model pinleri ile ayak izi pedlerinin çakışması (çekirdek kütüphane)

Kütüphanedeki her bileşenin GLB modeli, bağlı olduğu ayak izinin üzerine uygulamanın yerleştirme hesabıyla konur; ölçülen, model pinleri ile pedler arasındaki RMS uzaklıktır (mm). 66 bileşen ölçülmüştür.

| Bileşen → ayak izi | RMS uzaklık (mm) | Sınır (mm) |
| --- | ---: | ---: |
| button-tactile-6mm on tact_6x6 (2 pads) | 0,290 | 0,8 |
| capacitor-mlcc-0805 on chip_0805 (2 pads) | 0,225 | 0,8 |
| resistor-smd-0805 on chip_0805 (2 pads) | 0,150 | 0,8 |
| capacitor-film-box on c_disc_p5.08 (2 pads) | 0,040 | 0,8 |
| capacitor-variable-trimmer on c_disc_p5.08 (2 pads) | 0,040 | 0,8 |
| inductor-radial on radial_p5.08 (2 pads) | 0,040 | 0,8 |
| buzzer-piezo-passive on c_disc_p5.08 (2 pads) | 0,040 | 0,8 |
| capacitor-tantalum-radial on cp_radial_d6.3_p2.5 (2 pads) | 0,020 | 0,8 |
| motor-servo-sg90 on pinheader_1x03 (3 pads) | 0,000 | 0,8 |
| resistor-axial on r_axial_p10.16 (2 pads) | 0,000 | 0,8 |
| resistor-network-sip9 on r_array_sip9 (9 pads) | 0,000 | 0,8 |
| capacitor-ceramic-disc on c_disc_p5.08 (2 pads) | 0,000 | 0,8 |
| capacitor-electrolytic-radial on cp_radial_d6.3_p2.5 (2 pads) | 0,000 | 0,8 |
| diode-rectifier-1n4007 on d_do41_p10.16 (2 pads) | 0,000 | 0,8 |
| diode-signal-1n4148 on d_do35_p7.62 (2 pads) | 0,000 | 0,8 |
| diode-schottky-1n5819 on d_do41_p10.16 (2 pads) | 0,000 | 0,8 |
| diode-zener-1n4733a on d_do41_p10.16 (2 pads) | 0,000 | 0,8 |
| photodiode-bpw34 on c_disc_p5.08 (2 pads) | 0,000 | 0,8 |
| transistor-npn-2n3904 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| transistor-pnp-2n3906 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| mosfet-n-irlz44n on to220_vertical (3 pads) | 0,000 | 0,8 |
| mosfet-p-irf9540n on to220_vertical (3 pads) | 0,000 | 0,8 |
| jfet-n-2n5457 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| scr-bt151 on to220_vertical (3 pads) | 0,000 | 0,8 |
| triac-bt136 on to220_vertical (3 pads) | 0,000 | 0,8 |
| optocoupler-pc817 on dip4 (4 pads) | 0,000 | 0,8 |
| ic-ne555-dip8 on dip8 (8 pads) | 0,000 | 0,8 |
| ic-lm358-dip8 on dip8 (8 pads) | 0,000 | 0,8 |
| ic-lm324-dip14 on dip14 (14 pads) | 0,000 | 0,8 |
| ic-lm393-dip8 on dip8 (8 pads) | 0,000 | 0,8 |
| ic-lm741-dip8 on dip8 (7 pads) | 0,000 | 0,8 |
| ic-74hc00-dip14 on dip14 (14 pads) | 0,000 | 0,8 |
| ic-74hc04-dip14 on dip14 (14 pads) | 0,000 | 0,8 |
| ic-74hc08-dip14 on dip14 (14 pads) | 0,000 | 0,8 |
| ic-74hc32-dip14 on dip14 (14 pads) | 0,000 | 0,8 |
| ic-74hc86-dip14 on dip14 (14 pads) | 0,000 | 0,8 |
| ic-74hc74-dip14 on dip14 (14 pads) | 0,000 | 0,8 |
| ic-74hc595-dip16 on dip16 (16 pads) | 0,000 | 0,8 |
| ic-cd4017-dip16 on dip16 (16 pads) | 0,000 | 0,8 |
| ic-lm386-dip8 on dip8 (8 pads) | 0,000 | 0,8 |
| ic-uln2003a-dip16 on dip16 (16 pads) | 0,000 | 0,8 |
| board-arduino-nano on arduino_nano_socket (28 pads) | 0,000 | 0,8 |
| board-esp32-devkitc on esp32_devkitc_socket (36 pads) | 0,000 | 0,8 |
| photoresistor-gl5528 on c_disc_p2.54 (2 pads) | 0,000 | 0,8 |
| thermistor-ntc-10k on c_disc_p2.54 (2 pads) | 0,000 | 0,8 |
| thermistor-ptc on c_disc_p5.08 (2 pads) | 0,000 | 0,8 |
| sensor-tmp36 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| sensor-lm35 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| sensor-dht11 on pinheader_1x04 (3 pads) | 0,000 | 0,8 |
| sensor-dht22 on pinheader_1x04 (3 pads) | 0,000 | 0,8 |
| sensor-ds18b20 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| sensor-hc-sr04 on pinheader_1x04 (4 pads) | 0,000 | 0,8 |
| sensor-pir-hc-sr501 on pinheader_1x03 (3 pads) | 0,000 | 0,8 |
| sensor-bmp280-breakout on pinheader_1x06 (6 pads) | 0,000 | 0,8 |
| sensor-mpu6050-breakout on pinheader_1x08 (8 pads) | 0,000 | 0,8 |
| sensor-ir-receiver-tsop38238 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| sensor-hall-a3144 on to92_wide_p2.54 (3 pads) | 0,000 | 0,8 |
| led-5mm on led_5mm (2 pads) | 0,000 | 0,8 |
| led-rgb-5mm on pinheader_1x04 (4 pads) | 0,000 | 0,8 |
| display-7segment-056 on seven_segment_0.56 (10 pads) | 0,000 | 0,8 |
| display-lcd-1602 on pinheader_1x16 (16 pads) | 0,000 | 0,8 |
| display-oled-ssd1306 on pinheader_1x04 (4 pads) | 0,000 | 0,8 |
| motor-stepper-28byj48 on pinheader_1x05 (5 pads) | 0,000 | 0,8 |
| buzzer-active on buzzer_12mm_p7.6 (2 pads) | 0,000 | 0,8 |
| switch-slide-spdt on pinheader_1x03 (3 pads) | 0,000 | 0,8 |
| switch-dip-4 on dip8 (8 pads) | 0,000 | 0,8 |

**Kütüphanenin bütünü:** ayak izi bağlı 67 bileşenin 66 tanesinde model pinleri pedlerin üzerindedir.

Hizalanamayan: `board-arduino-uno-r3` (ayak izi `arduino_uno_shield`).

Pinleri pedlerle hizalanamayan modeller 3D PCB görünümünde model yerine sade bir gövdeyle gösterilir (bkz. `KNOWN_LIMITATIONS.md`).

## 16. Genişleme paketi – PCB üzerinde 3D modeller: model pinleri ile pedlerin çakışması

Genişleme paketinin karta lehimlenen her parçasının GLB modeli, bağlı olduğu ayak izinin üzerine uygulamanın yerleştirme hesabıyla konur (kablo pedleri hesaba katılmaz). Karta dışarıdan kabloyla bağlanan parçalar (motor, pil, ölçü aleti) kartta yalnızca ped sırası olarak gösterilir.

| Kapsam | Ölçüm | Beklenen | Ölçülen | İzin verilen sapma | Dayanak |
| --- | --- | ---: | ---: | ---: | --- |
| Expansion package notreda.component-0.1.0 | largest RMS distance between model pins and pads of a model shown on the board | 0 mm | 0,275 mm | 0,4 mm | pins on pads: 0 mm |
| Expansion package notreda.component-0.1.0 | board-mounted parts whose model sits on the footprint | 1.555 count | 1.555 count | 12 count | board-mounted parts: 1555 |

## 17. Genişleme paketi – 3D çalışma alanı: modellerin motorun varlık denetiminden geçmesi, breadboard’a oturma

Genişleme paketinin her bileşeni gerçek 3D motorla (ekransız) denetlenir: tanımı motorun kabul ettiği biçime dönüşmeli, GLB modeli motorun varlık hattından (üst veri, birim, ölçü, pin çapaları) uyarısız geçmeli; kütüphanenin “breadboard’a uygun” dediği her parça, yerleştirme aracının yaptığı gibi çekirdek kütüphanenin breadboard’una oturtulur ve hiçbir iki bacağının aynı şeride düşmediği doğrulanır.

| Kapsam | Ölçüm | Beklenen | Ölçülen | İzin verilen sapma | Dayanak |
| --- | --- | ---: | ---: | ---: | --- |
| Expansion package notreda.component-0.1.0 | models the engine loads without a warning | 1.690 count | 1.690 count | 0 count | components: 1690 |
| Breadboard breadboard-full-830 | breadboard-compatible expansion parts seated with every pin in a strip of its own | 767 count | 767 count | 0 count | breadboard-compatible parts: 767 |

## 18. Uçtan uca doğrulanan değerler

Aşağıdaki karşılaştırmalar çalışan uygulamada (arayüz, iş parçacığı, sonuç tabloları dahil) yapılır; sınırlar testlerin zorunlu kıldığı toleranslardır. Son iki satır uygulamanın dışa aktardığı SPICE dosyasının bağımsız çözümüdür.

| Devre (test) | Büyüklük | Bağımsız beklenti | Zorunlu tolerans |
| --- | --- | --- | --- |
| Referans devre: 9 V pil, buton, 330 Ω, kırmızı LED (`07`) | LED akımı | Shockley denklemi + seri dirençler, 25 °C: 21,063 mA (uygulama 27 °C’de 21,051 mA hesaplar; bkz. Sınırlar) | göreli 1·10^-3 |
| aynı | Direnç üzerindeki gerilim (multimetre) | I·R | göreli 2·10^-3 |
| aynı | Pil uç gerilimi | 9 V − I·1,7 Ω | göreli 1·10^-4 |
| Örnek “Gerilim Bölücü” (`09`) | Orta uç gerilimi | 9 V·R2/(R1+R2+Ri) = 2,8772 V | göreli 1·10^-6 |
| aynı | Multimetre okuması (10 MΩ giriş) | yüklü bölücü formülü | göreli 1·10^-4 |
| aynı | DC taraması, pil 0–9 V, 10 adım: orta uç gerilimi | V·R2/(R1+R2+Ri), her adımda | mutlak 1·10^-9 V |
| aynı | Pil girişli AC taraması: orta uçtaki kazanç | R2/(R1+R2+Ri), bütün frekanslarda | mutlak 1·10^-9 |
| Örnek “RC Şarj Devresi” (`09`) | Kondansatör gerilimi, 0–5 s eğrisi | 9 V·(1 − e^(−t/τ)), τ = (R+Ri)·C | en çok 0,02 V sapma |
| Örnek “Arduino ile Yanıp Sönen LED” (`09`, canlı) | LED’in yanık/sönük olduğu zaman aralıkları | program: 7 995 170 çevrimde bir terslenir (0,4997 s) | ±20 ms pencere |
| Arduino Uno, `blink-fast` (`08`; dosyadan yüklenen program `12`) | Osiloskop frekansı | 16 MHz / (2·8005) = 999,375 Hz | göreli 5·10^-3 |
| RC alçak geçiren 1 kΩ / 1 µF, fonksiyon üreteci (`11`) | AC taramasının bulduğu −3 dB frekansı | 1/(2π·(R+50 Ω)·C) = 151,58 Hz | göreli 1·10^-2 |
| aynı | Osiloskop: köşe frekansında tepe-tepe gerilim | 2·A/√2 | göreli 5·10^-2 |
| Örnek “Buton ile LED” (`12`, canlı) | Çalışırken butona basılınca LED akımı | Shockley denklemi + seri dirençler, 25 °C | göreli 1·10^-3 |
| aynı (`12`) | Multimetre: R1 üzerindeki gerilim | I·R | göreli 1·10^-3 |
| Referans devre, dışa aktarılan SPICE netlist (`tests/integration/spice-export.test.ts`) | Düğüm gerilimleri, 27 °C | ngspice 45 (WebAssembly) aynı dosyayı çözer | göreli 1·10^-6 |
| aynı | Düğüm gerilimleri | netlist motorun SPICE içe aktarıcısıyla geri okunup çözülür | mutlak 1·10^-9 V |

## 19. Sınırlar

- Doğruluk yalnızca yukarıdaki devre sınıfları için ölçülmüştür. “Basitleştirilmiş” işaretli modeller (bkz. `COMPONENT_SUPPORT_MATRIX.json`) parçanın veri sayfasındaki bütün etkileri içermez.
- Transistör karşılaştırmaları el hesabı kestirimlerine göredir (tolerans %0,5–%10); diyot ve LED karşılaştırmaları aynı model denklemine göre yapıldığından motorun sayısal çözümünü doğrular, parçanın gerçek dünyadaki toleransını değil.
- **Sıcaklık.** Yukarıdaki bölümlerdeki devreler 25 °C’de (model parametrelerinin anma sıcaklığı) çözülür. Uçtan uca testlerde beklenen değerler de 25 °C içindir; yeni projeler ve örnekler ise uygulamanın varsayılan ortam sıcaklığı olan 27 °C’de (300,15 K) çözülür. Bu yüzden LED’li devrelerde uygulamanın akımı beklentiden %0,06 düşüktür (21,051 mA / 21,063 mA) ve bu karşılaştırmaların toleransı %0,1’dir. Aynı devre uygulamanın çeviri katmanıyla 25 °C’de çözüldüğünde fark 2·10^-13’tür.
- Simülasyon sonuçları ve tasarım kuralı denetimleri fiziksel devrenin elektriksel güvenliği için bir **garanti değildir**.
