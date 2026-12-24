# Örnek devreler

Bu dosya `npm run examples` (scripts/run-examples.ts) tarafından üretilir. Tablodaki "ölçülen" değerler motorun gerçek
çıktısıdır; "beklenen" değerler analitik formüllerden veya motordan bağımsız skaler kök bulmadan gelir.

- Devre tanımları ve beklenen değerler: `examples/catalog.ts`
- Örnek başına tam kayıt (devre, bağlantı, parametreler, istek, beklenen, ölçülen, sınırlamalar): `examples/circuits/<kimlik>.json`
- Özgün AVR aygıt yazılımları: `examples/firmware/sources.ts` (derlenmiş HEX: `examples/firmware/*.hex`)
- Otomatik doğrulama: `tests/examples/examples.test.ts`

| # | Örnek | Analiz | Denetim | Durum |
|---|---|---|---|---|
| 1 | [Temel direnç devresi](circuits/basic-resistor.json) | DC | 4/4 | doğrulandı |
| 2 | [Seri direnç devresi](circuits/series-resistors.json) | DC | 4/4 | doğrulandı |
| 3 | [Paralel direnç devresi](circuits/parallel-resistors.json) | DC | 4/4 | doğrulandı |
| 4 | [Gerilim bölücü](circuits/voltage-divider.json) | DC | 2/2 | doğrulandı |
| 5 | [LED ve seri direnç](circuits/led-resistor.json) | DC | 3/3 | doğrulandı |
| 6 | [Butonlu LED devresi](circuits/pushbutton-led.json) | Geçici durum | 3/3 | doğrulandı |
| 7 | [RC yükleme devresi](circuits/rc-charging.json) | Geçici durum | 4/4 | doğrulandı |
| 8 | [RC alçak geçiren süzgeç](circuits/rc-lowpass.json) | AC (küçük sinyal) | 4/4 | doğrulandı |
| 9 | [RL devresi (basamak yanıtı)](circuits/rl-circuit.json) | Geçici durum | 3/3 | doğrulandı |
| 10 | [Seri RLC rezonans devresi](circuits/rlc-resonance.json) | AC (küçük sinyal) | 5/5 | doğrulandı |
| 11 | [Diyot doğrultucu (yarım dalga)](circuits/diode-rectifier.json) | Geçici durum | 3/3 | doğrulandı |
| 12 | [Transistörlü anahtar (NPN)](circuits/transistor-switch.json) | DC | 4/4 | doğrulandı |
| 13 | [MOSFET anahtar (N kanal)](circuits/mosfet-switch.json) | DC | 3/3 | doğrulandı |
| 14 | [İşlemsel yükselteç (eviren yükselteç)](circuits/opamp-inverting.json) | DC | 3/3 | doğrulandı |
| 15 | [Sayısal VE kapısı (74HC08)](circuits/digital-and.json) | Sayısal | 6/6 | doğrulandı |
| 16 | [Sayısal flip-flop (74HC74 ikiye bölücü)](circuits/digital-flip-flop.json) | Sayısal | 3/3 | doğrulandı |
| 17 | [PWM sinyali ve RC süzgeç](circuits/pwm-signal.json) | Geçici durum | 5/5 | doğrulandı |
| 18 | [NE555 osilatör (kararsız çalışma)](circuits/ne555-astable.json) | Karma sinyal | 4/4 | doğrulandı |
| 19 | [Arduino Uno LED aygıt yazılımı](circuits/arduino-uno-led.json) | Karma sinyal | 4/4 | doğrulandı |

## Temel direnç devresi

9 V pil ve 1 kΩ direnç. Ohm yasası: I = V/R, P = V²/R.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Direnç akımı | 9 mA | 9 mA | 1.93e-16 (göreli) | 1e-9 | I = V/R |
| Direnç gerilimi | 9 V | 9 V | 0.00e+0 (göreli) | 1e-9 | Kirchhoff gerilim yasası |
| Dirençte harcanan güç | 81 mW | 81 mW | 1.71e-16 (göreli) | 1e-9 | P = V²/R |
| Kaynağın verdiği toplam güç | 81 mW | 81 mW | 1.71e-16 (göreli) | 1e-9 | güç dengesi |

Sınırlamalar:
- İdeal pil (iç direnç 0) ve ideal direnç; sıcaklık katsayısı ve tolerans modellenmez.

## Seri direnç devresi

12 V kaynak ve seri 1 kΩ + 2 kΩ + 3 kΩ. Eşdeğer direnç R1 + R2 + R3.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Devre akımı | 2 mA | 2 mA | 0.00e+0 (göreli) | 1e-9 | I = V/(R1+R2+R3) |
| n2 düğüm gerilimi | 10 V | 10 V | 0.00e+0 (göreli) | 1e-9 | V·(R2+R3)/(R1+R2+R3) |
| n3 düğüm gerilimi | 6 V | 6 V | 0.00e+0 (göreli) | 1e-9 | V·R3/(R1+R2+R3) |
| Kaynağın gördüğü eşdeğer direnç | 6 kΩ | 6 kΩ | 0.00e+0 (göreli) | 1e-9 | R1 + R2 + R3 |

Sınırlamalar:
- İdeal kaynak ve dirençler.

## Paralel direnç devresi

6 V kaynak ve paralel 100 Ω, 200 Ω, 300 Ω. 1/Reş = 1/R1 + 1/R2 + 1/R3.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Toplam kaynak akımı | 110 mA | 110 mA | 0.00e+0 (göreli) | 1e-9 | I = V/Reş |
| R2 kol akımı | 30 mA | 30 mA | 0.00e+0 (göreli) | 1e-9 | I2 = V/R2 |
| Eşdeğer direnç | 54,5455 Ω | 54,5455 Ω | 0.00e+0 (göreli) | 1e-9 | 1/(1/R1 + 1/R2 + 1/R3) |
| Kirchhoff akım yasası artığı (I − I1 − I2 − I3) | 0 A | 0,00346945 fA | 3.47e-18 (mutlak) | 1e-12 | ΣI = 0 |

Sınırlamalar:
- İdeal kaynak ve dirençler.

## Gerilim bölücü

10 V kaynak, R1 = 6,8 kΩ, R2 = 3,3 kΩ. Vçıkış = V·R2/(R1+R2).

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Çıkış gerilimi | 3,26733 V | 3,26733 V | 1.36e-16 (göreli) | 1e-9 | V·R2/(R1+R2) |
| Bölücü akımı | 990,099 µA | 990,099 µA | 2.19e-16 (göreli) | 1e-9 | V/(R1+R2) |

Sınırlamalar:
- Yüksüz bölücü; çıkışa bağlanan yük (ör. multimetre giriş direnci) sonucu değiştirir.

## LED ve seri direnç

5 V kaynak, 220 Ω seri direnç ve kırmızı LED (Vf = 2,0 V @ 20 mA).

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| LED akımı | 13,941 mA | 13,941 mA | 2.05e-12 (göreli) | 1e-6 | V = I·(R+rs) + n·Vt·ln(1 + I/Is) denkleminin ikiye bölme çözümü |
| LED ileri gerilimi | 1,93298 V | 1,93298 V | 3.26e-12 (göreli) | 1e-6 | Vf = V − I·R |
| Normalize parlaklık | 0,697049 | 0,697049 | 2.05e-12 (göreli) | 1e-6 | clamp(I/I_anma, 0, 1) |

Sınırlamalar:
- LED, anma noktasından türetilen Shockley diyodu + seri dirençtir (basitleştirilmiş eğitim modeli); belirli bir üretici parçasını temsil etmez.
- Parlaklık, akımla doğrusal varsayılır; fiziksel ışık akısı doğruluğu iddia edilmez.

## Butonlu LED devresi

5 V kaynak, buton, 330 Ω ve kırmızı LED. Butona 1 ms anında basılır, 3 ms anında bırakılır.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Butona basılmadan önce LED akımı (0,5 ms) | 0 A | 3,95323 nA | 3.95e-9 (mutlak) | 1e-7 | açık anahtar (1 GΩ) |
| Buton basılıyken LED akımı (2 ms) | 9,46261 mA | 9,46261 mA | 3.01e-12 (göreli) | 1e-5 | Shockley denkleminin ikiye bölme çözümü (R = 330 Ω + 0,01 Ω kontak) |
| Buton bırakıldıktan sonra LED akımı (3,8 ms) | 0 A | 3,95323 nA | 3.95e-9 (mutlak) | 1e-7 | açık anahtar (1 GΩ) |

Sınırlamalar:
- Buton, durum bağımlı dirençtir (kapalı 10 mΩ, açık 1 GΩ); kontak sıçraması modellenmez.

## RC yükleme devresi

5 V basamak, R = 10 kΩ, C = 100 nF (τ = 1 ms). Kondansatör başlangıçta boş.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Bir zaman sabiti sonunda kondansatör gerilimi (τ = 1 ms) | 3,1606 V | 3,16061 V | 1.05e-6 (göreli) | 1e-4 | V·(1 − e⁻¹) ≈ %63,2 |
| t = τ anında son değere oran | 0,632121 | 0,632121 | 1.05e-6 (göreli) | 1e-4 | 1 − e⁻¹ = 0,6321 |
| t = 3τ anında gerilim | 4,75106 V | 4,75107 V | 3.13e-7 (göreli) | 1e-4 | V·(1 − e⁻³) |
| t = 5τ anında gerilim | 4,96631 V | 4,96631 V | 6.88e-8 (göreli) | 1e-4 | V·(1 − e⁻⁵) |

Sınırlamalar:
- İdeal kondansatör (ESR = 0, kaçak yok). Zaman adımı uyarlamalıdır; sonuç zaman tümlevleme hatası içerir (ölçülen hata raporlanır).

## RC alçak geçiren süzgeç

R = 1,6 kΩ, C = 100 nF. Kesim frekansı fc = 1/(2πRC) ≈ 994,7 Hz. Küçük sinyal AC analizi (Bode verisi).

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| fc frekansında kazanç | 0,707107 | 0,707107 | 1.57e-16 (göreli) | 1e-9 | \|H(fc)\| = 1/√2 |
| fc frekansında faz | -45 ° | -45 ° | 1.58e-16 (göreli) | 1e-9 | −arctan(f/fc) |
| 10·fc frekansında kazanç | 0,0995037 | 0,0995037 | 1.39e-16 (göreli) | 1e-9 | 1/√(1 + (f/fc)²) |
| Motorun bulduğu −3 dB kesim frekansı | 994,718 Hz | 994,718 Hz | 1.14e-16 (göreli) | 1e-3 | fc = 1/(2πRC) |

Sınırlamalar:
- AC analizi küçük sinyal (doğrusallaştırılmış) analizdir; büyük sinyal bozulmasını göstermez.

## RL devresi (basamak yanıtı)

5 V basamak, R = 100 Ω, L = 10 mH (τ = L/R = 100 µs). Bobin akımı başlangıçta sıfır.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| t = τ anında bobin akımı | 31,606 mA | 31,6061 mA | 1.05e-6 (göreli) | 1e-4 | (V/R)·(1 − e⁻¹) |
| t = 5τ anında bobin akımı | 49,6631 mA | 49,6631 mA | 6.88e-8 (göreli) | 1e-4 | (V/R)·(1 − e⁻⁵) |
| t = τ anında bobin gerilimi | 1,8394 V | 1,83939 V | 1.80e-6 (göreli) | 1e-4 | V·e⁻¹ |

Sınırlamalar:
- İdeal bobin (seri direnç 0, doyma yok).

## Seri RLC rezonans devresi

R = 50 Ω, L = 10 mH, C = 100 nF; çıkış direnç üzerinden. f0 = 1/(2π√(LC)) ≈ 5033 Hz, Q = (1/R)·√(L/C) ≈ 6,32.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Rezonansta kazanç | 1 | 1 | 2.22e-16 (göreli) | 1e-9 | \|H(f0)\| = 1 (XL = XC) |
| Rezonansta faz | 0 ° | 79,5442 f° | 7.95e-14 (mutlak) | 1e-6 | faz(f0) = 0 |
| Motorun bulduğu rezonans frekansı | 5,03292 kHz | 5,03292 kHz | 6.89e-10 (göreli) | 1e-6 | f0 = 1/(2π√(LC)) |
| Kalite faktörü | 6,32456 | 6,32456 | 2.15e-10 (göreli) | 5e-3 | Q = (1/R)·√(L/C) |
| −3 dB bant genişliği | 795,775 Hz | 795,775 Hz | 4.74e-10 (göreli) | 5e-3 | BW = R/(2πL) |

Sınırlamalar:
- İdeal L ve C (kayıpsız). Bant genişliği, frekans ızgarası noktaları arasında ara değerleme ile bulunur.

## Diyot doğrultucu (yarım dalga)

10 V tepe, 50 Hz sinüs kaynağı, 1N4007 diyot ve 1 kΩ yük. Çıkış yalnızca pozitif alternansta iletir.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Çıkış tepe gerilimi | 9,38233 V | 9,38233 V | 1.62e-7 (göreli) | 5e-4 | tepe anında Shockley denkleminin ikiye bölme çözümü (Vp = 10 V) |
| Negatif alternansta çıkış (t = 15 ms) | 0 V | -30,5127 µV | 3.05e-5 (mutlak) | 1e-3 | ters kutuplu diyot: \|V\| ≤ Is·RL |
| Çıkış frekansı | 50 Hz | 50 Hz | 4.25e-8 (göreli) | 1e-3 | yarım dalga doğrultma: f_çıkış = f_giriş |

Sınırlamalar:
- 1N4007 parametreleri tipik eğitim değerleridir; üretici onaylı SPICE modeli değildir.
- Süzgeç kondansatörü yoktur; dalgacık gerilimi bu örneğin kapsamı dışındadır.

## Transistörlü anahtar (NPN)

2N2222 NPN transistör, RC = 1 kΩ (5 V), RB = 10 kΩ. Giriş gerilimi 0–5 V taranır: kesim → doyum.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Kesimde kolektör gerilimi (Vin = 0) | 5 V | 5 V | 1.00e-9 (göreli) | 1e-6 | IC ≈ 0 → VC = VCC |
| Doyumda kolektör gerilimi (Vin = 5 V) | 100 mV | 43,5951 mV | 5.64e-2 (mutlak) | 1e-1 | el hesabı: VCE(sat) ≈ 0,05–0,2 V |
| Doyumda kolektör akımı | 4,9 mA | 4,9564 mA | 1.15e-2 (göreli) | 3e-2 | el hesabı: (VCC − VCE(sat))/RC ≈ 4,9 mA |
| Doyumda baz akımı | 430 µA | 429,89 µA | 2.57e-4 (göreli) | 6e-2 | el hesabı: (Vin − 0,7 V)/RB ≈ 0,43 mA |

Sınırlamalar:
- Transistör Gummel–Poon (taşıma) modelidir; 2N2222 parametreleri tipik eğitim değerleridir, üretici onaylı değildir.
- Beklenen değerler ders kitabı el hesabıdır (VBE ≈ 0,7 V, VCE(sat) ≈ 0,1 V); bu nedenle toleranslar geniştir. Modelin sayısal doğruluğu ngspice karşılaştırmasıyla ayrıca sınanır (ACCURACY_REPORT.md).

## MOSFET anahtar (N kanal)

2N7000, 12 V besleme, 240 Ω yük. Kapı gerilimi 0–5 V taranır: VGS < Vto iken kesim, 5 V iken doğrusal (triyot) bölge.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Kesimde savak gerilimi (VGS = 0) | 12 V | 12 V | 4.82e-10 (göreli) | 1e-6 | ID ≈ 0 → VD = VDD |
| İletimde savak akımı (VGS = 5 V) | 49,3537 mA | 49,3537 mA | 9.80e-14 (göreli) | 1e-6 | seviye 1 triyot denklemi + yük doğrusu, ikiye bölme çözümü |
| İletimde savak gerilimi (VGS = 5 V) | 155,124 mV | 155,124 mV | 7.48e-12 (göreli) | 1e-5 | VDS(iç) + ID·rd |

Sınırlamalar:
- MOSFET, SPICE seviye 1 (Shichman–Hodges) modelidir; eşik altı iletim, hareketlilik azalması ve ısıl etkiler modellenmez.
- 2N7000 parametreleri tipik eğitim değerleridir; üretici onaylı değildir.

## İşlemsel yükselteç (eviren yükselteç)

LM741, ±12 V besleme, Rgiriş = 1 kΩ, Rgeri = 10 kΩ: kazanç −10. Giriş 0,5 V → çıkış −5 V.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Çıkış gerilimi | -5 V | -4,99972 V | 5.54e-5 (göreli) | 5e-4 | Vçıkış = −(Rgeri/Rgiriş)·Vgiriş (ideal işlemsel yükselteç) |
| Eviren giriş (sanal toprak) | 0 V | 25,1861 µV | 2.52e-5 (mutlak) | 1e-3 | V(−) ≈ V(+) = 0 |
| Giriş direncinden geçen akım | 500 µA | 499,975 µA | 5.04e-5 (göreli) | 5e-4 | Vgiriş/Rgiriş |

Sınırlamalar:
- İşlemsel yükselteç davranışsal makro modeldir (sonlu kazanç, tek kutup, çıkış sınırlama); ideal formülden sapma ≈ (1 + Rgeri/Rgiriş)/A mertebesindedir.
- Giriş kaydırma gerilimi varsayılan olarak 0 alınır; LM741 üretici modeli değildir.

## Sayısal VE kapısı (74HC08)

74HC08 kapısının iki girişi tüm birleşimleri (00, 10, 11, 01) sırayla alır. Y = A·B; yayılım gecikmesi 8 ns.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| A=0, B=0 → Y (50 ns) | L | L | 0.00e+0 (mutlak) | 0e+0 | doğruluk tablosu |
| A=1, B=0 → Y (150 ns) | L | L | 0.00e+0 (mutlak) | 0e+0 | doğruluk tablosu |
| A=1, B=1 → Y (250 ns) | H | H | 0.00e+0 (mutlak) | 0e+0 | doğruluk tablosu |
| A=0, B=1 → Y (350 ns) | L | L | 0.00e+0 (mutlak) | 0e+0 | doğruluk tablosu |
| Çıkış yükselen kenarı | 208 ns | 208 ns | 0.00e+0 (mutlak) | 1e-15 | B kenarı (200 ns) + yayılım gecikmesi (8 ns) |
| Çıkış düşen kenarı | 308 ns | 308 ns | 0.00e+0 (mutlak) | 1e-15 | A kenarı (300 ns) + yayılım gecikmesi (8 ns) |

Sınırlamalar:
- Olay güdümlü mantık modeli: tek yayılım gecikmesi (tPLH = tPHL), besleme ve sıcaklık bağımlılığı yok. Gecikme değeri örnek parametresidir, veri sayfası garantisi değildir.

## Sayısal flip-flop (74HC74 ikiye bölücü)

74HC74 D flip-flop, Q̄ çıkışı D girişine bağlı: her yükselen saat kenarında Q terslenir (1 MHz → 500 kHz).

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Q çıkış periyodu | 2 µs | 2 µs | 0.00e+0 (göreli) | 1e-12 | 2 × saat periyodu |
| Q görev oranı | 0,5 | 0,5 | 2.22e-16 (göreli) | 1e-12 | ikiye bölücü: %50 |
| Saat kenarından Q değişimine gecikme | 15 ns | 15 ns | 6.95e-23 (mutlak) | 1e-15 | yayılım gecikmesi parametresi (15 ns) |

Sınırlamalar:
- Kurulum/tutma süresi ihlalleri yalnızca ilgili parametreler verilirse denetlenir; yarı kararlılık (metastability) modellenmez.

## PWM sinyali ve RC süzgeç

0–5 V, 1 kHz, %25 görev oranlı PWM kaynağı; R = 1 kΩ, C = 1 µF süzgeç (τ = T). Ortalama = D·V; dalgacık kararlı durum formülüyle karşılaştırılır.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| PWM frekansı | 1 kHz | 1 kHz | 0.00e+0 (göreli) | 1e-4 | kaynak ayarı |
| PWM görev oranı | 0,25 | 0,25 | 6.66e-16 (göreli) | 2e-3 | kaynak ayarı (%50 geçiş noktaları) |
| Süzgeç çıkışı ortalaması (kararlı durum) | 1,25 V | 1,25 V | 4.47e-8 (göreli) | 2e-3 | ortalama = D·V |
| Süzgeç çıkışı en büyük değeri | 1,74966 V | 1,74904 V | 3.53e-4 (göreli) | 2e-3 | V·(1 − e^(−DT/τ))/(1 − e^(−T/τ)) |
| Süzgeç çıkışı en küçük değeri | 826,481 mV | 826,829 mV | 4.21e-4 (göreli) | 2e-3 | Vmaks·e^(−(1−D)T/τ) |

Sınırlamalar:
- Kaynağın yükselme/düşme süresi periyodun binde biridir (1 µs); ideal PWM formülüne göre küçük sapma oluşturur.

## NE555 osilatör (kararsız çalışma)

NE555, R1 = 10 kΩ, R2 = 100 kΩ, C = 10 nF, 5 V. f = 1/(ln2·(R1 + 2·R2)·C) ≈ 687 Hz, görev oranı (R1+R2)/(R1+2·R2) ≈ %52,4.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| Salınım frekansı | 686,998 Hz | 686,185 Hz | 1.18e-3 (göreli) | 5e-3 | f = 1/(ln2·(R1 + 2·R2)·C) |
| Görev oranı | 0,52381 | 0,523295 | 9.83e-4 (göreli) | 5e-3 | (R1 + R2)/(R1 + 2·R2) |
| Kondansatör üst eşiği | 3,33333 V | 3,33333 V | 2.75e-10 (göreli) | 5e-3 | 2/3·VCC |
| Kondansatör alt eşiği | 1,66667 V | 1,6665 V | 9.79e-5 (göreli) | 5e-3 | 1/3·VCC |

Sınırlamalar:
- NE555 davranışsal modeldir (iç bölücü, iki karşılaştırıcı, SR tutucu, boşaltma anahtarı); iç transistör düzeyi modellenmez.
- Boşaltma anahtarı 10 Ω iletim dirençli modellenir: boşalma sırasında DIS düğümü 0 V yerine VCC·Rd/(R1 + Rd) olur. Bu nedenle R1 küçüldükçe ideal formülden sapma büyür (R1 = 1 kΩ için periyot ≈ %1 uzar; bu örnekte ≈ %0,1).

## Arduino Uno LED aygıt yazılımı

Arduino Uno R3 (ATmega328P emülasyonu) özgün yanıp sönme aygıt yazılımını yürütür: D13 → 220 Ω → kırmızı LED. Tersleme aralığı komut çevrim sayılarından hesaplanır: (4·2000 + 5) çevrim × 62,5 ns = 500,3125 µs.

| Büyüklük | Beklenen | Ölçülen | Hata | Tolerans | Kaynak |
|---|---|---|---|---|---|
| D13 tersleme aralığı (aygıt yazılımı zamanlaması) | 500,313 µs | 500,313 µs | 0.00e+0 (mutlak) | 1e-12 | (4·DELAY + 5) çevrim × 62,5 ns (komut çevrim sayıları) |
| Yanıp sönme frekansı | 999,375 Hz | 999,375 Hz | 2.28e-16 (göreli) | 1e-9 | 1/(2 × tersleme aralığı) |
| LED akımı (D13 yüksek) | 12,5744 mA | 12,5744 mA | 1.47e-11 (göreli) | 1e-4 | Shockley denkleminin ikiye bölme çözümü (5 V, 245,2 Ω) |
| LED akımı (D13 alçak) | 0 A | 6,25071e-23 A | 6.25e-23 (mutlak) | 1e-6 | çıkış 0 V |

Sınırlamalar:
- Aygıt yazılımı gerçek AVR makine kodudur ve avr8js çekirdeğinde yürütülür; simülasyon süresini kısa tutmak için yanıp sönme hızlıdır (≈ 1 kHz).
- Kart üzeri LED (L), USB–seri dönüştürücü ve gerilim düzenleyiciler modellenmez; G/Ç bacağı sabit 25 Ω çıkış dirençli ideal sürücüdür.
- Giriş bacakları 20 µs eşzamanlama aralığıyla örneklenir (bu örnekte giriş kullanılmaz).
