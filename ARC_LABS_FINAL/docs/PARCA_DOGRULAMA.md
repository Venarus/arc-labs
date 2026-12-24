# Parça değerlerinin üretici belgeleriyle karşılaştırılması

Devre kütüphanesinde en çok kullanılan parçalar, veri sayfalarındaki ölçme devrelerine kütüphanedeki halleriyle
yerleştirilip uygulamanın motoruyla ölçülür. Ölçülen değer belgedeki sınırların içinde ve (belge veriyorsa) tipik
değerin yakınında olmalıdır. Tablo elle yazılmaz: `tests/accuracy/datasheet.test.ts` her test turunda aynı ölçümü
yineler ve tablo güncel değilse başarısız olur.

Belgeler Aralık 2026’da üreticilerin sitelerinden (IRF9540N, A3144 ve GL5528 için dağıtıcı kopyalarından) okundu.

## Ölçülen değerler

<!-- ölçümler: tests/accuracy/datasheet.test.ts -->
| Parça | Büyüklük | Koşul | En az | Tipik | En çok | Arc Labs | Belge |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1N4148 | iletim gerilimi | I_F = 10 mA | — | — | 1 | **0,713** V | Vishay 81857 |
| 1N4007 | iletim gerilimi | I_F = 1 A | — | — | 1,1 | **0,93** V | Vishay 88503 |
| 1N5819 | iletim gerilimi | I_F = 0,1 A | — | — | 0,34 | **0,309** V | onsemi 1N5817/D |
| 1N5819 | iletim gerilimi | I_F = 1 A | — | — | 0,6 | **0,452** V | onsemi 1N5817/D |
| 1N5819 | iletim gerilimi | I_F = 3 A | — | — | 0,9 | **0,662** V | onsemi 1N5817/D |
| 1N5822 | iletim gerilimi | I_F = 3 A | — | — | 0,525 | **0,522** V | onsemi 1N5820/D |
| 1N4733A | Zener gerilimi | I_Z = 49 mA | 4,84 | 5,1 | 5,36 | **5,1** V | Vishay 85816 |
| DB107 | bir diyodun gerilimi | I_F = 1 A | — | — | 1,1 | **1** V | Diodes Inc. DS21211 |
| LED 5 mm, kırmızı | iletim gerilimi | I_F = 10 mA | — | 1,9 | 2,3 | **1,88** V | Kingbright WP7113ID |
| RGB LED 5 mm, kırmızı | iletim gerilimi | I_F = 20 mA | — | 1,9 | 2,5 | **2** V | Kingbright WP154A4SUREQBFZGC |
| RGB LED 5 mm, mavi | iletim gerilimi | I_F = 20 mA | — | 3,3 | 4 | **3,2** V | Kingbright WP154A4SUREQBFZGC |
| Yedi parçalı gösterge | bir parçanın gerilimi | I_F = 10 mA | — | 1,9 | 2,3 | **1,88** V | Kingbright SC56-11EWA |
| 2N3904 | akım kazancı h_FE | I_C = 0,1 mA, V_CE = 1 V | 40 | — | — | **150**  | onsemi 2N3904/D |
| 2N3904 | akım kazancı h_FE | I_C = 1 mA, V_CE = 1 V | 70 | — | — | **148**  | onsemi 2N3904/D |
| 2N3904 | akım kazancı h_FE | I_C = 10 mA, V_CE = 1 V | 100 | — | 300 | **132**  | onsemi 2N3904/D |
| 2N3904 | akım kazancı h_FE | I_C = 50 mA, V_CE = 1 V | 60 | — | — | **87,7**  | onsemi 2N3904/D |
| 2N3904 | akım kazancı h_FE | I_C = 100 mA, V_CE = 1 V | 30 | — | — | **61,8**  | onsemi 2N3904/D |
| 2N3904 | V_CE(sat) | I_C = 10 mA, I_B = 1 mA | — | — | 0,2 | **0,0554** V | onsemi 2N3904/D |
| 2N3904 | V_BE(sat) | I_C = 10 mA, I_B = 1 mA | 0,65 | — | 0,85 | **0,731** V | onsemi 2N3904/D |
| 2N3906 | akım kazancı h_FE | I_C = 1 mA, V_CE = 1 V | 80 | — | — | **149**  | onsemi 2N3906/D |
| 2N3906 | akım kazancı h_FE | I_C = 10 mA, V_CE = 1 V | 100 | — | 300 | **134**  | onsemi 2N3906/D |
| 2N3906 | akım kazancı h_FE | I_C = 50 mA, V_CE = 1 V | 60 | — | — | **92,7**  | onsemi 2N3906/D |
| 2N3906 | akım kazancı h_FE | I_C = 100 mA, V_CE = 1 V | 30 | — | — | **66,9**  | onsemi 2N3906/D |
| 2N3906 | V_CE(sat) | I_C = 10 mA, I_B = 1 mA | — | — | 0,25 | **0,0494** V | onsemi 2N3906/D |
| 2N5457 | I_DSS | V_DS = 15 V, V_GS = 0 | 1 | 3 | 5 | **3,45** mA | onsemi 2N5457/D |
| IRLZ44N | eşik gerilimi V_GS(th) | V_DS = V_GS, I_D ≈ 250 µA | 1 | — | 2 | **1,5** V | Infineon PD-91328 |
| IRLZ44N | kanal direnci R_DS(on) | V_GS = 10 V, I_D = 5 A | — | — | 22 | **20** mΩ | Infineon PD-91328 |
| IRLZ44N | kanal direnci R_DS(on) | V_GS = 5 V, I_D = 5 A | — | — | 25 | **22,8** mΩ | Infineon PD-91328 |
| IRLZ44N | kanal direnci R_DS(on) | V_GS = 4 V, I_D = 5 A | — | — | 35 | **24,8** mΩ | Infineon PD-91328 |
| IRF9540N | eşik gerilimi V_GS(th), büyüklüğü | V_DS = V_GS, I_D ≈ 250 µA | 2 | — | 4 | **3,01** V | International Rectifier PD-91437B |
| IRF9540N | kanal direnci R_DS(on) | V_GS = −10 V, I_D = −5 A | — | — | 117 | **107** mΩ | International Rectifier PD-91437B |
| LM358 | en yüksek çıkış: beslemeden fark | V_S = 5 V, R_L = 10 kΩ | — | 1,5 | — | **1,53** V | Texas Instruments SLOS068AB |
| LM358 | en düşük çıkış | V_S = 5 V, R_L = 10 kΩ | — | — | 20,5 | **19,4** mV | Texas Instruments SLOS068AB |
| LM393 | alçak çıkış gerilimi | I_OL = 4 mA | — | 130 | 400 | **135** mV | Texas Instruments SLCS005AH |
| NE555 | boştaki akım | V_CC = 5 V, çıkış alçak | — | 3 | 6 | **3,13** mA | Texas Instruments SLFS022K |
| NE555 | yüksek çıkış gerilimi | V_CC = 15 V, 100 mA verirken | 12,8 | 13,3 | — | **13,3** V | Texas Instruments SLFS022K |
| NE555 | yüksek çıkış gerilimi | V_CC = 5 V, 100 mA verirken | 2,75 | 3,3 | — | **3,3** V | Texas Instruments SLFS022K |
| NE555 | alçak çıkış gerilimi | V_CC = 15 V, 10 mA çekerken | — | 0,1 | 0,25 | **0,2** V | Texas Instruments SLFS022K |
| ULN2003A | V_CE(sat) | I_C = 100 mA, V_I = 5 V | — | 0,9 | 1,1 | **0,888** V | Texas Instruments SLRS027T |
| ULN2003A | V_CE(sat) | I_C = 200 mA, V_I = 5 V | — | 1 | 1,3 | **1,02** V | Texas Instruments SLRS027T |
| ULN2003A | V_CE(sat) | I_C = 350 mA, V_I = 5 V | — | 1,2 | 1,6 | **1,19** V | Texas Instruments SLRS027T |
| CD4511B | yüksek çıkış gerilimi | V_DD = 5 V, boşta | — | 4,55 | — | **4,55** V | Texas Instruments SCHS072B |
| CD4511B | yüksek çıkış gerilimi | V_DD = 5 V, 10 mA verirken | — | 4,1 | — | **4,15** V | Texas Instruments SCHS072B |
| CD4511B | yüksek çıkış gerilimi | V_DD = 5 V, 25 mA verirken | — | 3,55 | — | **3,55** V | Texas Instruments SCHS072B |
| PC817 | LED gerilimi | I_F = 20 mA | — | 1,2 | 1,4 | **1,2** V | Sharp PC817XxNSZ1B |
| PC817 | akım aktarma oranı | I_F = 5 mA, V_CE = 5 V | 50 | — | 600 | **100** % | Sharp PC817XxNSZ1B |
| BPW34 | ışık akımı | E_A = 1000 lx, V_R = 5 V | — | 75 | — | **70** µA | Vishay 81521 |
| GL5528 | direnç | 10 lx | 8 | — | 20 | **15** kΩ | GL5528 (SparkFun SEN-09088) |
| NTC 10 kΩ (B = 3977) | direnç | 25 °C | — | 10 | — | **10** kΩ | Vishay 29049 (NTCLE100E3103) |
| Röle SRD-05VDC-SL-C | bobin akımı | 5 V | 64,9 | 71,4 | 79,4 | **72** mA | Songle SRD |
| 28BYJ-48 | bir sargının akımı | 5 V, dururken | 93,4 | 100 | 108 | **100** mA | Kiatronics 28BYJ-48 |
| L7805 | çıkış gerilimi | V_I = 10 V, I_O = 500 mA | 4,8 | 5 | 5,2 | **4,99** V | STMicroelectronics L78 |
| LM317 | dayanak gerilimi | V_I − V_O ≈ 5 V, 10 mA | 1,2 | 1,25 | 1,3 | **1,25** V | Texas Instruments SLVS044 |
| LM35 | çıkış | 25 °C, V_S = 5 V | — | 250 | — | **250** mV | Texas Instruments SNIS159 |
| LM35 | çıkış | 100 °C, V_S = 5 V | — | 1000 | — | **1000** mV | Texas Instruments SNIS159 |
| TMP36 | çıkış | 25 °C, V_S = 3 V | — | 750 | — | **750** mV | Analog Devices TMP35/36/37 |
<!-- ölçümlerin sonu -->

## Bu karşılaştırmada düzeltilenler

| Parça | Önce | Şimdi | Belge |
| --- | --- | --- | --- |
| NE555 | besleme akımı yalnızca iç bölücüden geliyordu (5 V’ta 0,33 mA) | 5 V’ta ≈ 3 mA, 15 V’ta ≈ 9,4 mA; pil ömrü hesabı da değişir | TI SLFS022K |
| NE555 | yüksek çıkış 100 mA verirken beslemenin 2,4 V altındaydı | 1,7 V altında | TI SLFS022K |
| CD4511B | yüksek çıkış 400 Ω dirençliydi; gösterge soluk yanıyordu | boşta 4,55 V, 10 mA’de 4,1 V, 25 mA’de 3,55 V | TI SCHS072B |
| ULN2003A | V_CE(sat) 350 mA’de 0,84 V | ≈ 1,2 V | TI SLRS027T |
| LM393 | alçak çıkış 4 mA’de 245 mV | ≈ 130 mV | TI SLCS005AH |
| LM358 | GBW 1 MHz | 0,7 MHz | TI SLOS068AB |
| LM324 | GBW 1 MHz, SR 0,3 V/µs | 1,2 MHz, 0,5 V/µs | TI SLOS066AE |
| LM741 | en yüksek besleme ±22 V | ±18 V (satılan LM741C’nin sınırı) | TI SNOSC25D |
| 74HC14 | eşikler beslemenin %31 ve %53’ü | %36 ve %56 | TI SCLS085L |
| CD4017B, CD4026B, CD4027B, CD4511B | 5 V’ta 250 ns gecikme (aile değeri) | 325, 350, 150 ve 660 ns | TI SCHS027, SCHS031, SCHS032, SCHS072 |
| 74HC74, 74HC138, 74HC161, 74HC595 | 10 ns gecikme (aile değeri) | 20, 18, 25 ve 17 ns | TI SCLS094, SCLS107, SCLS297, SCLS041 |
| IRF9540N | R_DS(on) 117,4 mΩ (sınırın üstünde) | ≈ 107 mΩ | IR PD-91437B |
| BT136 | tutma akımı 10 mA | 5 mA | WeEn BT136-600 |

## Belgeyle karşılaştırılan, değişmeyen değerler

- 1N4007: eklem kapasitesi 4 V’ta 15 pF; 1N4148: en yüksek 100 V, 300 mA; 1N4733A: 5,1 V, 49 mA (Vishay).
- 2N3904 / 2N3906: 40 V, 200 mA, 625 mW; IRLZ44N: 55 V, 47 A; IRF9540N: −100 V, −23 A; 2N5457: 25 V.
- 74HC00, 02, 04, 08, 32, 86: 4,5 V’ta tipik gecikme 9–12 ns; modelde aile değeri 10 ns’dir. Eşikler 0,3 ve 0,7 · V_CC, en yüksek besleme 6 V.
- BT151: tetikleme akımı 2 mA, tutma akımı 7 mA, 500 V, 12 A (WeEn). BT136: tetikleme akımı 5 mA, 600 V, 4 A.
- A3144: 25 °C’ta çalışma noktası 7–35 mT, bırakma noktası 5–33 mT; modelde 12 ve 8 mT (Allegro).
- TSOP38238: 38 kHz, 2,0–5,5 V (Vishay). HC-SR501: çıkış 3,3 V.
- GL5528: karanlıkta en az 1 MΩ, γ = 0,7, 100 mW, 150 V. PC817: 80 V, 50 mA. BPW34: 60 V.
- Röle SRD-05VDC-SL-C: çekme en çok 3,75 V, bırakma en az 0,5 V. 28BYJ-48: 5,625°/64 adım.
- CR2032: yeni pilde iç direnç grafikten 10–20 Ω (modelde 15 Ω); AA alkalin: 150–300 mΩ (modelde 150 mΩ) (Energizer).

## Belgede bulunamayanlar

Aşağıdaki değerler üretici belgesiyle doğrulanamadı; modelde yaygın kullanılan değerler vardır ve parça belgesinde böyle
işaretlidir.

- 9 V alkalin pilin iç direnci (1,7 Ω): Energizer 522 belgesi direnç vermez.
- Pasif piezo buzzer’ın kapasitesi (5,5 nF): TDK PS1240 belgesi vermez; Murata PKM22EPPH4001 için 12 nF’tır.
- SG90 servonun darbe aralığı (0,5–2,4 ms): belgeler 90° için 1–2 ms verir; daha geniş aralık yaygın kopyalarda ölçülen değerdir.
- Kapasitif toprak nem algılayıcısının kuru ve ıslak gerilimleri: kopyadan kopyaya değişir.

Kütüphanedeki öteki parçalar (1500’den çok) bu ölçüden geçmedi: değerleri kendi belgelerinden ya da ailelerinin tipik
değerlerinden gelir ve “Parça bilgisi” kartında hangisi olduğu yazar.
