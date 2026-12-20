# Eğitim devre kütüphanesi — kaynaklar, özgünlük ve lisans durumu

Bu belge, `education/` klasöründeki devre kütüphanesinin içeriğinin nereden geldiğini ve nelerin
**kullanılmadığını** kayıt altına alır. Son güncelleme: 2026-12-12 (226 devre).

## 1. Özgünlük

- Kütüphanedeki **her devre tarifi** (`education/src/catalog/*.ts`), **her Türkçe metin** (başlık, özet,
  açıklama, "deneyin" önerileri, formül açıklamaları) ve **her sayısal örnek** (parça değerleri, beklenen
  sonuçlar) bu proje için yazılmıştır.
- Hiçbir ders kitabından, MEB modülünden, üniversite ders notundan, üretici uygulama notundan ya da internet
  sitesinden **metin, şekil, devre şeması, tablo ya da soru kopyalanmamış, çevrilmemiş, uyarlanmamıştır**.
- Devrelerin topolojileri (gerilim bölücü, köprü doğrultucu, ortak emiterli yükselteç, eviren yükselteç, 555
  kararsız çalışma, Schmitt tetikleyici, H köprüsü …) elektronik öğretiminin onlarca yıldır ortak malı olan
  temel yapılardır; kullanılan bağıntılar (Ohm ve Kirchhoff kanunları, τ = R·C, f = 1/(2π√(LC)),
  A = −R_f/R_g …) temel fizik ve devre kuramıdır. Bunlar telif konusu değildir; anlatımları ve örnekleri burada
  yeniden, kendi sözcüklerimizle ve kendi değerlerimizle yazılmıştır.
- Beklenen değerler el hesabıdır; benzetim çıktısından kopyalanmamıştır (bkz. `README.md`, "Bir devre nasıl
  doğrulanır").
- Arduino devrelerinin çalıştırdığı 11 örnek program (`examples/firmware`, `scripts/build-example-firmware.mjs`)
  bu proje için yazılmış özgün AVR makine kodudur; Arduino çekirdek kitaplığı ya da başka bir üçüncü taraf kodu
  içermez.

## 2. Konu kapsamı için bakılan kamuya açık kaynaklar

Hangi konuların bir elektronik eğitiminde yer aldığına karar verirken aşağıdaki kaynakların **konu ve ders
başlıklarına** bakılmıştır. Bu kaynaklardan içerik alınmamıştır; bu nedenle lisans koşullarını doğuracak bir
kullanım (kopyalama, uyarlama, yeniden dağıtım) yoktur.

| Kaynak | Ne için bakıldı | Lisans / durum |
| --- | --- | --- |
| T.C. Millî Eğitim Bakanlığı, Mesleki ve Teknik Eğitim Genel Müdürlüğü — çerçeve öğretim programları portalı, Elektrik-Elektronik Teknolojisi alanı (<https://meslek.meb.gov.tr/cerceve>) | Mesleki ve teknik ortaöğretimde işlenen ders ve konu başlıkları (temel elektrik-elektronik, ölçme, analog ve sayısal elektronik, mikrodenetleyici uygulamaları) | Kamuya açık resmî yayın. Yalnız konu başlıkları göz önüne alındı; program metni, modül içeriği, şekil ya da soru kullanılmadı. |
| Tony R. Kuphaldt, *Lessons In Electric Circuits* (<https://www.ibiblio.org/kuphaldt/electricCircuits/>) | Açık bir ders kitabının konu sıralaması (DC, AC, yarı iletkenler, sayısal) | Design Science License. İçerik alınmadı. |
| OpenStax, *University Physics Volume 2* (<https://openstax.org/details/books/university-physics-volume-2>) | Devre konularının (direnç, kondansatör, RC, RL, RLC) kapsamı | CC BY 4.0. İçerik alınmadı. |

Bu liste bir "kaynakça" değil, kapsam denetiminin kaydıdır. Kütüphane bu kurumların herhangi biri tarafından
onaylanmamıştır ve herhangi bir öğretim programının resmî karşılığı olduğu iddia edilmez.

## 3. Parça verileri

Devrelerin sayısal sonuçları, bileşen kütüphanesindeki parçaların özelliklerine dayanır (LED ileri gerilimi,
transistör kazancı, pilin iç direnci, motorun tork sabiti …). Bu değerler bileşen tanımlarından gelir; her
tanımın dayandığı üretici belgeleri tanım dosyasının `references` alanında yazılıdır
(`assets/metadata/<kimlik>.json`). Üretici belgelerinden yalnız **teknik değerler** (ölçüler, sınır değerleri,
karakteristikler) okunmuştur; belgelerin kendisi, çizimleri ya da metinleri dağıtılmaz (`redistributed: false`).

Kütüphanedeki devrelerin kullandığı 70 çekirdek parça ve dayandıkları belgeler (2026-12-12 anlık görüntüsü):

| Parça | Ad | Dayandığı belgeler |
| --- | --- | --- |
| `battery-9v` | 9 V Pil (6LR61) | IEC 60086-2 primary batteries - physical and electrical specifications (6LR61); [Energizer 522 (9 V, ANSI 1604A / IEC 6LR61) product datasheet](https://data.energizer.com/pdfs/522.pdf) |
| `battery-aa` | AA Pil (LR6, 1,5 V) | IEC 60086-2 primary batteries - physical and electrical specifications (LR6) |
| `battery-coin-cr2032` | Düğme Pil (CR2032, 3 V) | IEC 60086-2 primary batteries - physical and electrical specifications (CR2032) |
| `board-arduino-nano` | Arduino Nano (Klasik) | [Arduino Nano pinout (Pinout-NANO_latest.pdf, 30/06/2021)](https://content.arduino.cc/assets/Pinout-NANO_latest.pdf); [Arduino Nano product reference manual (A000005)](https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf); [Arduino Nano board file NanoV3.3.brd (A000005 CAD files)](https://docs.arduino.cc/hardware/nano/) |
| `board-arduino-uno-r3` | Arduino Uno R3 | [Arduino UNO Rev3 pinout (Pinout-UNOrev3_latest.pdf, 13/10/2021)](https://content.arduino.cc/assets/Pinout-UNOrev3_latest.pdf); [Arduino UNO R3 full pinout (A000066)](https://content.arduino.cc/assets/A000066-full-pinout.pdf); [Arduino UNO Rev3 board file UNO-TH_Rev3e.brd (A000066 CAD files)](https://docs.arduino.cc/hardware/uno-rev3/) |
| `breadboard-full-830` | Tam Boy Breadboard (830 Nokta) | [BB830 830 tie-point solderless plug-in BreadBoard, product datasheet Rev 7 (legend and internal connection drawings) (BusBoard Prototype Systems)](https://www.busboard.com/documents/datasheets/BPS-DAT-(BB830)-Datasheet.pdf); [BB400M modular solderless plug-in BreadBoard, product datasheet Rev 1 (measurement drawing) (BusBoard Prototype Systems)](https://www.busboard.com/documents/datasheets/BPS-DAT-(BB400M)-Datasheet.pdf) |
| `breadboard-half-400` | Yarım Boy Breadboard (400 Nokta) | [BB400M modular solderless plug-in BreadBoard, product datasheet Rev 1 (measurements and internal connection drawings) (BusBoard Prototype Systems)](https://www.busboard.com/documents/datasheets/BPS-DAT-(BB400M)-Datasheet.pdf) |
| `bridge-rectifier-db107` | Köprü Doğrultucu (DB107) | [DB101 - DB107 1.0A glass passivated bridge rectifier (DS21211 Rev. 5-3) (Diodes Incorporated)](https://www.diodes.com/assets/Datasheets/products_inactive_data/ds21211_R5.pdf) |
| `button-tactile-6mm` | Anlık Basmalı Buton (6 × 6 mm) | [B3F tactile switch data sheet: dimensions, terminal arrangement / internal connections (B3F-1000) (Omron)](https://omronfs.omron.com/en_US/ecb/products/pdf/en-b3f.pdf) |
| `buzzer-active` | Aktif Buzzer (5 V) | TMB12A05 active magnetic buzzer specification (generic) |
| `buzzer-piezo-passive` | Pasif Piezo Buzzer | [PKM13EPYH4000-A0 piezoelectric sounder data sheet (Murata)](https://www.murata.com) |
| `capacitor-ceramic-disc` | Seramik Disk Kondansatör | Ceramic disc capacitor - generic outline |
| `capacitor-electrolytic-radial` | Radyal Elektrolitik Kondansatör | Radial aluminium electrolytic capacitor - standard 6.3 x 11 mm case (generic) |
| `capacitor-film-box` | Film Kondansatör (Kutu Tip) | [WIMA MKS 2 metallized polyester capacitors, PCM 5 mm](https://www.wima.de) |
| `diode-rectifier-1n4007` | Doğrultucu Diyot (1N4007) | [1N4001 - 1N4007 axial lead standard recovery rectifiers (onsemi)](https://www.onsemi.com/pdf/datasheet/1n4001-d.pdf) |
| `diode-schottky-1n5819` | Schottky Diyot (1N5819) | [1N5817, 1N5818, 1N5819 axial lead Schottky rectifiers (onsemi)](https://www.onsemi.com/pdf/datasheet/1n5817-d.pdf) |
| `diode-signal-1n4148` | Küçük Sinyal Diyodu (1N4148) | [1N4148 small signal fast switching diode (Vishay)](https://www.vishay.com/docs/81857/1n4148.pdf) |
| `diode-zener-1n4733a` | Zener Diyot (1N4733A, 5,1 V) | [1N4728A to 1N4764A Zener diodes (Vishay)](https://www.vishay.com) |
| `display-7segment-056` | Yedi Parçalı Gösterge (0,56", Ortak Katot) | [SC56-11EWA 14.22 mm (0.56 inch) single digit numeric display (spec DSAP6671, V.1A, 03/04/2019) (Kingbright)](https://www.kingbrightusa.com/images/catalog/SPEC/SC56-11EWA.pdf) |
| `ic-74hc00-dip14` | 74HC00 Dörtlü VE DEĞİL (NAND) Kapısı | [SNx4HC00 Quadruple 2-Input NAND Gates (SCLS181) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/sn74hc00.pdf) |
| `ic-74hc04-dip14` | 74HC04 Altılı DEĞİL (Evirici) Kapısı | [SNx4HC04 Hex Inverters (SCLS078) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/sn74hc04.pdf) |
| `ic-74hc08-dip14` | 74HC08 Dörtlü VE (AND) Kapısı | [SNx4HC08 Quadruple 2-Input AND Gates (SCLS081) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/sn74hc08.pdf) |
| `ic-74hc32-dip14` | 74HC32 Dörtlü VEYA (OR) Kapısı | [SNx4HC32 Quadruple 2-Input OR Gates (SCLS200) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/sn74hc32.pdf) |
| `ic-74hc595-dip16` | 74HC595 Kaydırmalı Kaydedici | [SNx4HC595 8-Bit Shift Registers With 3-State Output Registers (SCLS041) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/sn74hc595.pdf) |
| `ic-74hc74-dip14` | 74HC74 Çift D Tipi Flip-Flop | [SNx4HC74 Dual D-Type Positive-Edge-Triggered Flip-Flops (SCLS094) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/sn74hc74.pdf) |
| `ic-74hc86-dip14` | 74HC86 Dörtlü ÖZEL VEYA (XOR) Kapısı | [SNx4HC86 Quadruple 2-Input XOR Gates (SCLS100) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/sn74hc86.pdf) |
| `ic-cd4017-dip16` | CD4017 Onlu Sayıcı | [CD4017B, CD4022B CMOS Counter/Dividers (SCHS027) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/cd4017b.pdf) |
| `ic-lm324-dip14` | LM324 Dörtlü İşlemsel Yükselteç | [LM324 Quadruple Operational Amplifiers (SLOS066) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/lm324.pdf) |
| `ic-lm358-dip8` | LM358 Çift İşlemsel Yükselteç | [LM358 Industry-Standard Dual Operational Amplifiers (SLOS068) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/lm358.pdf) |
| `ic-lm393-dip8` | LM393 Çift Karşılaştırıcı | [LM393 Dual Differential Comparators (SLCS005) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/lm393.pdf) |
| `ic-lm741-dip8` | LM741 İşlemsel Yükselteç | [LM741 Operational Amplifier (SNOSC25) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/lm741.pdf) |
| `ic-ne555-dip8` | NE555 Zamanlayıcı | [xx555 Precision Timers (SLFS022) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/ne555.pdf) |
| `ic-uln2003a-dip16` | ULN2003A Darlington Transistör Dizisi | [ULN2003A High-Voltage, High-Current Darlington Transistor Arrays (SLRS027) (Texas Instruments)](https://www.ti.com/lit/ds/symlink/uln2003a.pdf) |
| `inductor-axial` | Eksenel Bobin | Axial leaded RF choke - generic outline |
| `instrument-function-generator` | Fonksiyon Üreteci | Bench function generator - generic class (dimensions nominal); 4 mm laboratory sockets and plugs (banana) - common laboratory practice (generic) |
| `instrument-multimeter` | Dijital Multimetre (El Tipi) | Hand-held digital multimeter - generic 3 1/2 digit class (dimensions nominal); 4 mm laboratory sockets and plugs (banana) - common laboratory practice (generic) |
| `instrument-oscilloscope` | Dijital Osiloskop (2 Kanal) | Two-channel bench digital oscilloscope - generic class (dimensions nominal); 4 mm laboratory sockets and plugs (banana) - common laboratory practice (generic) |
| `jfet-n-2n5457` | N-Kanal JFET (2N5457) | [2N5457, 2N5458 JFETs, general purpose N-channel depletion (2N5457/D, Rev. 6) - TO-92 case 29 style 5 (onsemi)](https://www.onsemi.com/pdf/datasheet/2n5457-d.pdf) |
| `led-5mm` | Standart LED (5 mm) | T-1 3/4 (5 mm) LED lamp - standard industry outline (generic) |
| `led-rgb-5mm` | RGB LED (5 mm, Ortak Katot) | [YSL-R596CR3G4B5C-C10 red/green/blue triple colour LED (China Young Sun LED Technology)](https://www.sparkfun.com/datasheets/Components/YSL-R596CR3G4B5C-C10.pdf) |
| `mosfet-n-irlz44n` | N-Kanal MOSFET (IRLZ44N) | [IRLZ44N datasheet (Infineon (International Rectifier))](https://www.infineon.com) |
| `mosfet-p-irf9540n` | P-Kanal MOSFET (IRF9540N) | [IRF9540N datasheet (Infineon (International Rectifier))](https://www.infineon.com) |
| `motor-dc-130` | DC Motor (130 Tipi) | [FA-130RA-2270 product data (carbon-brush motor) (Mabuchi Motor)](https://product.mabuchi-motor.com/detail.html?id=9) |
| `motor-servo-sg90` | Servo Motor (SG90 Mikro) | SG90 9 g micro servo data sheet (Tower Pro) |
| `motor-stepper-28byj48` | Adım Motoru (28BYJ-48, 5 V) | [28BYJ-48 - 5V stepper motor data sheet (Kiatronics)](https://components101.com/sites/default/files/component_datasheet/28byj48-step-motor-datasheet.pdf) |
| `optocoupler-pc817` | Optokuplör (PC817) | [PC817XxNSZ1B series photocoupler (sheet OP18002EN, 15 Jan 2018): internal connection diagram, outline (Sharp)](https://global.sharp/products/device/lineup/data/pdf/datasheet/pc817xnnsz_e.pdf) |
| `photodiode-bpw34` | Fotodiyot (BPW34) | [BPW34, BPW34S silicon PIN photodiode (doc. 81521, Rev. 2.1) (Vishay)](https://www.vishay.com/docs/81521/bpw34.pdf) |
| `photoresistor-gl5528` | Fotodirenç (LDR, GL5528) | GL55 series CdS photoresistor datasheet (generic) |
| `potentiometer-rotary-9mm` | Döner Potansiyometre (9 mm, Milli) | [PTV09 series - 9 mm potentiometer (Bourns)](https://bourns.com/docs/product-datasheets/PTV09.pdf) |
| `power-supply-lab` | Ayarlı Laboratuvar DC Güç Kaynağı | Bench DC power supply - generic single-channel 30 V / 5 A class; 4 mm binding posts on 19 mm (0.75 inch) centres - industry practice (generic) |
| `relay-spdt-5v` | SPDT Elektromanyetik Röle (5 V) | [SRD (T73) series subminiature high power relay (Songle Relay)](https://www.songlerelay.com/upload/8670/srd-t73-relay-290486.pdf) |
| `resistor-axial` | Eksenel Direnç (THT, 1/4 W) | [CFR / MFR series axial leaded film resistors (Yageo)](https://www.yageo.com) |
| `resistor-network-sip9` | Direnç Ağı (SIP-9, Ortak Uçlu) | [4600X series thick film conformal SIPs (101 bussed circuit, package dimensions) (Bourns)](https://www.bourns.com/docs/Product-Datasheets/4600x.pdf) |
| `scr-bt151` | Tristör (SCR, BT151-500R) | [BT151-500R datasheet (WeEn Semiconductors (NXP))](https://www.ween-semi.com) |
| `sensor-hall-a3144` | Hall Etkili Sensör (A3144) | [A3141, A3142, A3143, A3144 sensitive Hall-effect switches (data sheet 27621.6B): pinning, package UA (Allegro MicroSystems)](https://www.allegromicro.com/-/media/files/datasheets/a3141-2-3-4-datasheet.pdf) |
| `sensor-ir-receiver-tsop38238` | Kızılötesi Alıcı (TSOP38238) | [TSOP382.., TSOP384.. IR receiver modules for remote control systems (doc. 82491, Rev. 2.1) (Vishay)](https://www.vishay.com/docs/82491/tsop382.pdf) |
| `sensor-lm35` | LM35 Sıcaklık Sensörü | [LM35 precision centigrade temperature sensors (SNIS159H): pin configuration and functions, LP package (Texas Instruments)](https://www.ti.com/lit/ds/symlink/lm35.pdf) |
| `sensor-pir-hc-sr501` | PIR Hareket Sensörü Modülü (HC-SR501) | HC-SR501 PIR motion detector module description (generic module vendor); [HC-SR501 PIR motion sensor on Arduino (module description) (Pollin Electronic)](https://www.pollin.de/productdownloads/D810590D.PDF); [The complete guide to the HC-SR501 PIR motion sensor (Studiopieters)](https://www.studiopieters.nl/the-complete-guide-to-the-hc-sr501-pir-motion-sensor/) |
| `sensor-soil-moisture-capacitive` | Toprak Nem Sensörü Modülü (Kapasitif v1.2) | [Capacitive Soil Moisture Sensor SKU SEN0193 wiki (DFRobot)](https://wiki.dfrobot.com) |
| `sensor-tmp36` | TMP36 Sıcaklık Sensörü | [TMP35/TMP36/TMP37 low voltage temperature sensors (Rev. F), figure 4: T-3 (TO-92) pin configuration (Analog Devices)](https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf) |
| `switch-dip-4` | DIP Anahtar (4'lü) | 4-position DIP switch, 2.54 mm pitch - generic outline |
| `switch-reed` | Reed Anahtar (Manyetik) | Glass reed switch, 14 mm - generic outline |
| `switch-rocker-spst` | SPST Işıksız Rocker Anahtar | KCD1-101 rocker switch specification (generic) |
| `switch-slide-spdt` | Sürgülü Anahtar (SPDT) | SS12D00 slide switch specification (generic) |
| `switch-toggle-spdt` | SPDT Mandallı Anahtar (Toggle) | MTS-102 miniature toggle switch specification (generic) |
| `thermistor-ntc-10k` | NTC Termistör (10 kΩ) | [NTCLE100E3 NTC thermistors, radial leaded, standard precision (Vishay)](https://www.vishay.com) |
| `thermistor-ptc` | PTC Termistör | Ceramic disc PTC thermistor - generic outline |
| `transistor-npn-2n3904` | NPN Transistör (2N3904) | [2N3903, 2N3904 general purpose transistors, NPN silicon (2N3903/D, Rev. 9) - TO-92 case 29 style 1 (onsemi)](https://www.onsemi.com/pdf/datasheet/2n3903-d.pdf) |
| `transistor-pnp-2n3906` | PNP Transistör (2N3906) | [2N3906 general purpose transistors, PNP silicon (2N3906/D, Rev. 4) - TO-92 case 29 style 1 (onsemi)](https://www.onsemi.com/pdf/datasheet/2n3906-d.pdf) |
| `triac-bt136` | Triyak (BT136-600E) | [BT136-600E datasheet (WeEn Semiconductors (NXP))](https://www.ween-semi.com) |

Genişleme paketinden kullanılan 13 parça (`notreda.component-0.1.0`; teknik durumu paket genelinde
"inceleme bekliyor", bacak eşlemeleri "doğrulama gerektirir" olarak işaretlidir — bkz. `KNOWN_LIMITATIONS.md`):

| Parça | Ad |
| --- | --- |
| `ntc.dig.74hc02.dip-14` | 74HC02 dörtlü 2 girişli NOR kapısı |
| `ntc.dig.74hc138.dip-16` | 74HC138 3'ten 8'e kod çözücü / çoğullama çözücü |
| `ntc.dig.74hc14.dip-14` | 74HC14 altılı Schmitt tetikleyicili evirici |
| `ntc.dig.74hc161.dip-16` | 74HC161 4 bit eşzamanlı ikili sayıcı, eşzamansız silmeli |
| `ntc.dig.74hc283.dip-16` | 74HC283 4 bit ikili tam toplayıcı, hızlı eldeli |
| `ntc.dig.cd4026b.dip-16` | CD4026B onluk sayıcı, 7 parçalı gösterge çıkışlı |
| `ntc.dig.cd4027b.dip-16` | CD4027B ikili JK ana-uydu flip-flop |
| `ntc.dig.cd4511b.dip-16` | CD4511B BCD'den 7 parçaya mandal / kod çözücü / sürücü |
| `ntc.dsc.1n582x.do-201ad` | 1N5820–1N5822 Schottky doğrultucu diyot serisi (3 A) |
| `ntc.pas.fuse-5x20-pigtail` | 5 × 20 mm bacaklı (pigtail) tüp sigorta |
| `ntc.pas.r-mo-2w` | Metal oksit film direnç, 2 W, eksenel |
| `ntc.pwr.l78xx.to-220` | L78xx serisi pozitif sabit gerilim regülatörü (1,5 A) |
| `ntc.pwr.lm317.to-220` | LM317 ayarlanabilir pozitif gerilim regülatörü (1,5 A) |

Tariflerde ayrıca şu değerler doğrudan üretici verisinden alınmıştır:

- **Mabuchi FA-130RA-2270** (DC motor): boşta 9100 dev/dk – 0,20 A, en yüksek verimde 6990 dev/dk – 0,66 A – 0,59 mN·m,
  kilitli rotor 2,20 A – 2,55 mN·m (1,5 V). Kaynak: <https://product.mabuchi-motor.com/detail.html?id=9>.
  Rotor eylemsizliği ve sargı endüktansı üretici verisinde yoktur; kullanılan değerler tahmindir
  (`KNOWN_LIMITATIONS.md`).
- **Bourns 4600X** (SIP direnç ağı) kılıf ölçüleri: <https://www.bourns.com/docs/product-datasheets/4600x.pdf>
  (PCB ayak izi `r_array_sip9`).

## 4. Kullanılmayanlar

- Telifli ders kitabı, soru bankası, laboratuvar föyü ya da bunların taranmış / yeniden çizilmiş hâli yoktur.
- Başka bir benzetim ya da EDA yazılımının örnek devresi, proje dosyası, sembolü, ayak izi ya da modeli yoktur.
- Üreticilerin SPICE modelleri (çoğunun yeniden dağıtımı kısıtlıdır) kullanılmamış ve dağıtılmamıştır; benzetim
  modelleri `@notreda/simulation` paketinin kendi davranışsal modelleridir.
- İnternetten indirilmiş görsel, 3B model ya da ses yoktur.

## 5. Lisans

Kütüphanenin kendisi (tarifler, metinler, üretilen proje dosyaları) Arc Labs kaynak ağacının parçasıdır ve onunla
aynı lisans durumundadır: **ürün için henüz bir lisans seçilmemiştir** (bkz. kök `LICENSE_NOTICES.md`). Lisans
kararı proje sahibine aittir; bu belge bir lisans beyanı değildir.
