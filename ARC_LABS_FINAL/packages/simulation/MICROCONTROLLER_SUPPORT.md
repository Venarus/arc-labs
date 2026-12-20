# Mikrodenetleyici Desteği (MICROCONTROLLER_SUPPORT)

## 1. Özet

| Kart | İşlemci | Durum |
|---|---|---|
| Arduino Uno R3 (`arduino-uno`) | ATmega328P | **Uygulandı ve sınandı** (basitleştirilmiş kart modeli) |
| Arduino Nano Classic (`arduino-nano`) | ATmega328P | **Uygulandı ve sınandı** (aynı çekirdek) |
| Arduino Mega 2560 (`arduino-mega-2560`) | ATmega2560 | Uygulanmadı (yalnızca kayıt arayüzü) |
| Arduino Leonardo / Micro | ATmega32U4 | Uygulanmadı |
| ESP32, ESP8266 | Xtensa / RISC-V | Uygulanmadı |
| STM32 | ARM Cortex-M | Uygulanmadı |
| Raspberry Pi Pico / Pico W | RP2040 | Uygulanmadı |

Uygulanmamış kartlar model kaydında `not-implemented` olarak durur: bacak adları kabul edilir, bileşen açık devre sayılır ve
`MODEL_NOT_IMPLEMENTED` tanılaması verilir. **Sahte davranış (ör. sabit kodlanmış LED yanıp sönmesi) üretilmez.**

## 2. Emülasyon kitaplığı değerlendirmesi

| Aday | Lisans | Değerlendirme | Karar |
|---|---|---|---|
| `avr8js` 0.21.1 (Wokwi) | MIT | Saf TypeScript/JavaScript; AVR 8 bit çekirdeği, kesmeler, G/Ç kapıları, zamanlayıcılar, USART, ADC; yerel bağımlılık yok; tarayıcı ve Node'da çalışır | **Seçildi** (tek çalışma zamanı bağımlılığı) |
| `simavr` | GPL-3.0 | C kitaplığı; yerel derleme gerekir; GPL yükümlülükleri NOTREDA Labs lisans kararını kısıtlar | Kullanılmadı |
| Sıfırdan AVR çekirdeği yazmak | — | Olgun, MIT lisanslı bir çekirdek varken gereksiz risk | Kullanılmadı |
| ARM / Xtensa / RP2040 emülatörleri | çeşitli | Bu oturumda değerlendirme ve doğrulama için kapsam dışı bırakıldı; lisansları ve doğrulukları **doğrulanmadı** | Uygulanmadı |

`avr8js` bu modül tarafından sarmalanır (`src/microcontrollers/atmega328p.ts`); kaynak kodu kopyalanmamıştır, npm bağımlılığı
olarak kullanılır.

## 3. Uygulananlar

| Özellik | Durum | Doğrulama (tests/mcu/mcu.test.ts) |
|---|---|---|
| Intel HEX aygıt yazılımı yükleme | ✓ kayıt türleri 00, 01, 02, 04 (03/05 yok sayılır); sağlama toplamı, adres aralığı, boyut denetimi | gidiş-dönüş, bozuk girdiler |
| Program belleği (32 KiB flash), RAM (2 KiB; RAMEND = 0x08FF) | ✓ | sıfırlama testleri |
| İşlemci yürütme (AVR komut kümesi, avr8js) | ✓ gerçek makine kodu yürütülür | çevrim-kesin G/Ç zamanlaması |
| GPIO: D0–D13 (PD0–PD7, PB0–PB5), A0–A5 (PC0–PC5) | ✓ çıkış (itme-çekme), giriş, iç çekme dirençli giriş | giriş/çıkış testleri |
| Zamanlayıcı 0 / 1 / 2 | ✓ (avr8js) | Timer0 hızlı PWM (periyot ve görev oranı), Timer1 CTC tersleme frekansı |
| PWM | ✓ zamanlayıcı çıkış karşılaştırma bacakları | 62,5 kHz, %25 ve %75 |
| ADC (A0–A5) | ✓ karma analizde bacağın analog gerilimi örneklenir; giriş, veri sayfasındaki örnekle-tut anında (ilk dönüşümde başlangıçtan 13,5, sonrakilerde 1,5 ADC saati sonra) okunur | eşik karşılaştırma yazılımı, `tests/mcu/adc-timing.test.ts` |
| USART0 | ✓ **bayt düzeyinde**: gönderilen son 4096 bayt bileşen durumunda (`serialOutput`, halka tampon), gönderilenlerin toplamı `serialBytes`; yazılımın kurduğu hat ayarı `serialBaud`, `serialFormat`, `serialMode`, `serialReceiver`; alınan baytlar `serialInput` durum alanıyla (en çok 4096 bayt kuyrukta bekler, `serialPending`, `serialInputDropped`) | gönderme ve yankı testleri, `tests/mcu/serial.test.ts` |
| Dış kesme INT0 | ✓ | kenar → tepki gecikmesi |
| Sıfırlama (RESET bacağı, etkin alçak) | ✓ işlemci ve çevre birimleri açılış durumuna döner; bacaklar yüksek empedans | sıfırlama testi |
| Saat frekansı | ✓ `clockFrequency` parametresi (varsayılan 16 MHz) | 8 MHz testi |
| Kaynak sınırı | ✓ `maxMcuCycles` (varsayılan 2·10⁹), `maxFirmwareBytes`; duraklatma / iptal analiz düzeyinde | çevrim sınırı testi |

Zamanlayıcı 2, zamanlayıcı kesmeleri, PCINT ve INT1 avr8js tarafından sağlanır ancak bu depoda **ayrıca sınanmamıştır**.

## 4. Uygulanmayanlar / sınırlamalar

- **EEPROM, SPI, I²C (TWI), gözetim zamanlayıcısı (watchdog) sıfırlaması, uyku kipleri, analog karşılaştırıcı, sigortalar ve
  önyükleyici** emüle edilmez.
- **USART bit düzeyinde değildir:** D1 (TX) bacağında seri dalga biçimi üretilmez; D0 (RX) bacağındaki gerilim okunmaz.
  Bayt süresi yazılımın kurduğu bit hızından hesaplanır (avr8js). Gönderme tamponu tek katlıdır: UDRE0 bayrağı bayt süresi
  dolunca kurulur, bu yüzden sürekli yazan bir program gerçek aygıttan (çift tamponlu) birkaç çevrim/bayt daha yavaş gönderir.
  Seri iletişim bileşen durumu üzerinden yapılır.
- **Giriş gecikmesi:** bacak girişleri ve ADC, eşzamanlama aralığında (`syncInterval`, varsayılan 20 µs) örneklenir; bir giriş
  değişikliği en fazla bu kadar geç görülür. Çıkış kenarları işlemci çevrimine tam oturur. Aralık küçültülürse gecikme azalır,
  başarım düşer.
- **Elektriksel model basittir:** her G/Ç bacağı sabit çıkış dirençli (varsayılan 25 Ω) ideal sürücü, iç çekme direnci 35 kΩ,
  giriş eşikleri `0,3·V_CC` / `0,6·V_CC` (histerezisli ideal karşılaştırma). Koruma diyotları, bacak başına 40 mA akım sınırı ve
  toplam akım sınırı modellenmez; aşırı akım uyarısı yalnızca açık sınır (rating) verilirse üretilir.
- **Kart üzeri bileşenler** (L LED'i, kristal, USB–seri dönüştürücü, gerilim düzenleyiciler, otomatik sıfırlama devresi)
  modellenmez. USB beslemede `5V` ve `3V3` bacakları ideal kaynak + küçük seri dirençtir (0,2 Ω / 1 Ω); `VIN` girişi kullanılmaz.
- **DC ve AC analizinde** işlemci yürütülmez: bacaklar sıfırlama durumundadır (yüksek empedans). Aygıt yazılımı davranışı için
  geçici durum (karma) veya sayısal analiz kullanılır.
- **Program sayacı** gerçek aygıttaki gibi 14 bittir; bellek dışına atlama alt 14 bite sarılır. Geçersiz işlem kodları avr8js'te
  işlemsiz (NOP) gibi ilerler.
- **Başarım:** ölçülen emülasyon hızı PERFORMANCE_REPORT.md içindedir; karma analizde 16 MHz gerçek zamanın altındadır.

## 5. Aygıt yazılımı yükleme

Aygıt yazılımı, kart bileşeninin `firmware` parametresine **Intel HEX metni** olarak verilir:

```ts
import { ProjectBuilder } from '@notreda/simulation';
const project = new ProjectBuilder('uno')
  .add('U1', 'arduino-uno', { firmware: hexText })       // Arduino IDE / avr-gcc çıktısı (.hex) veya yerleşik çeviricinin çıktısı
  .add('R1', 'resistor', { resistance: 220 })
  .add('D1', 'led', { color: 'red' })
  .connect('d13', ['U1.D13', 'R1.a'])
  .connect('anode', ['R1.b', 'D1.anode'])
  .ground(['U1.GND', 'D1.cathode'])
  .build();
```

- `firmware` verilmezse işlemci çalıştırılmaz ve `MCU_FIRMWARE_MISSING` uyarısı verilir (bacaklar yüksek empedans).
- Bozuk HEX (sağlama toplamı, adres taşması, eksik dosya sonu kaydı, aşırı boyut) → `MCU_FIRMWARE_INVALID` hatası.
- Aygıt yazılımı **işletim sistemi kodu olarak asla çalıştırılmaz**; yalnızca emüle edilen işlemcinin program belleğine yazılan veridir.
- Diğer parametreler: `clockFrequency`, `syncInterval`, `usbPowered`, `outputResistance`, `pullUpResistance`, `transitionTime`,
  `vilRatio`, `vihRatio`, `minSupply`, `nominalSupply`.
- Bacak adları: `D0`–`D13` (takma adlar `0`–`13`, `RX`, `TX`), `A0`–`A5` (`D14`–`D19`), `5V`, `3V3`, `GND`, `GND2`, `GND3`,
  `VIN`, `RESET`, `AREF`, `IOREF`.
- Bileşen durumu (sonuçta `components[id].state`): `running`, `cycles`, `programCounter`, `serialOutput`, `serialBytes`,
  `serialPending`, `inReset`, `powered`; seri port açıkken `serialBaud`, `serialFormat`, `serialMode`, `serialReceiver`;
  kuyruk taştıysa `serialInputDropped`; görsel çıktı: `visual.digitalLevels`.

### Derleme araç zinciri

Bu makinede `avr-gcc` / Arduino çekirdeği kurulu değildir ve sistem düzeyinde kurulum yapılmamıştır. Bu nedenle:

- **Önceden derlenmiş HEX dosyalarının içe aktarımı desteklenir** (Arduino IDE: "Derlenmiş ikiliyi dışa aktar").
- Arduino çekirdeğiyle derlenmiş çizimler (`digitalWrite`, `delay`, `millis`, `Serial`, `analogRead` …) yalnızca yukarıdaki emüle
  edilen çevre birimlerini kullandığı ölçüde çalışması beklenir; **bu depoda böyle bir ikiliyle sınama yapılmamıştır.**
- Sınama ve örnekler için depoya küçük bir **AVR çevirici** eklenmiştir (`assembleAvr`, `src/microcontrollers/avrAssembler.ts`).
  Desteklenen komutlar: `nop ldi mov add adc sub sbc and or eor cp cpc cpi subi sbci andi ori inc dec com neg lsr asr ror swap lsl
  rol clr tst ser push pop in out sbi cbi sbic sbis sbrc sbrs rjmp rcall jmp call ret reti breq brne brcs brcc brlo brsh brmi brpl
  brge brlt sei cli lds sts adiw sbiw sleep wdr ld st lpm`; yönergeler `.org .equ .db`. Kodlamalar AVR Instruction Set Manual'daki
  işlem kodlarıyla ve emülatörde yürütülerek sınanmıştır. Makro, bağlayıcı ve C derleyicisi **değildir**.

## 6. Özgün örnek aygıt yazılımları

Kaynak: `examples/firmware/sources.ts`; derlenmiş HEX ve çevirici kaynakları: `examples/firmware/*.hex`, `*.asm` (`npm run firmware`).
Üçüncü taraf aygıt yazılımı içermez.

| Dosya | İşlev | Sınanan özellik |
|---|---|---|
| `blink` | D13'ü yazılım gecikmesiyle tersler | çevrim-kesin G/Ç: tersleme aralığı = (4·DELAY + 5) çevrim |
| `pwm-timer0` | D6'da 62,5 kHz hızlı PWM | Timer0, görev oranı (OCR0A + 1)/256 |
| `timer1-toggle` | D9'u Timer1 CTC ile tersler | f = f_clk / (2·N·(1 + OCR1A)) |
| `uart-hello` | 9600 baud ile "NOTREDA" gönderir | USART gönderme |
| `uart-echo` | Alınan baytı 1 artırıp geri gönderir | USART alma + gönderme |
| `adc-threshold` | A0 ≥ 2,5 V ise D13 yüksek | ADC + analog devre |
| `int0-toggle` | D2 yükselen kenarında D13'ü tersler | dış kesme |
| `input-pullup` | D4 (iç çekme dirençli) seviyesini D13'e kopyalar | sayısal giriş, çekme direnci |

## 7. Elektriksel bağlantı sistemiyle bütünleşme

- Kart, paylaşılan bağlantı sisteminde sıradan bir bileşendir: bacaklar ağlara/kablolara bileşen kimliği + bacak kimliğiyle bağlanır.
- **Saf sayısal analizde** bacaklar doğrudan mantık sinyalleridir (L / H / Z; iç çekme direnci zayıf sürücüdür).
- **Karma sinyal analizinde** her bağlı bacak bir köprü elemanıyla analog düğüme bağlanır: çıkışlar besleme rayına referanslı
  Thévenin sürücü, girişler eşik algılayıcı, A0–A5 ayrıca ADC için analog gerilim okur. LED akımı, RC yükleri vb. analog çözücüde
  gerçekten çözülür.
- İşlemci, çekirdek zamanının en fazla bir eşzamanlama aralığı önünde yürütülür; çıkış değişiklikleri işlemci çevrim sayacından
  hesaplanan kesin zamanlarda olay olarak zamanlanır.

## 8. Yeni kart ekleme

`ComponentSimulationModel` + `buildDigital` içinde bir `DigitalDevice` (bkz. `AvrBoardDevice`). ATmega2560 / ATmega32U4 için
avr8js'in ilgili çevre birimi yapılandırmaları ve bacak eşlemeleri eklenip **doğrulanmalıdır**; doğrulanmadan `validated` olarak
işaretlenmemelidir.
