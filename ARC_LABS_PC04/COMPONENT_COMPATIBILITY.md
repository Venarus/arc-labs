# Bileşen Uyumluluğu (COMPONENT_COMPATIBILITY)

Bu dosya `npm run catalog` (scripts/generate-catalog.ts) tarafından MODEL KAYDINDAN üretilir; makinece okunabilir karşılığı
`SIMULATION_MODEL_CATALOG.json` dosyasıdır (şema: `contracts/component-model.schema.json`). Yetenek durumları çalışan koddaki
kayıtlardır; elle yazılmış iddia içermez.

## Yetenek sınıfları

| Sınıf | Anlamı |
|---|---|
| `validated-full` — Tam uygulanmış ve doğrulanmış | Modelin denklemleri ideal elemanı tam olarak temsil eder ve bağımsız referansla sınanmıştır. |
| `validated-simplified` — Basitleştirilmiş ve doğrulanmış | Belgelenmiş basitleştirmeler içeren model; modellenen davranış bağımsız referansla sınanmıştır. ÜRETİCİ DÜZEYİNDE DOĞRULUK İDDİA EDİLMEZ. |
| `experimental` — Deneysel | Çalışır, ancak doğrulaması sınırlıdır; sonuçlar yalnızca nitel değerlendirme içindir. Kullanıldığında `MODEL_EXPERIMENTAL` uyarısı verilir. |
| `not-implemented` — Uygulanmadı | Yalnızca kayıt arayüzü vardır (bacak adları kabul edilir); bileşen açık devre sayılır ve `MODEL_NOT_IMPLEMENTED` tanılaması verilir. Sahte davranış üretilmez. |
| `unsupported` — Desteklenmiyor | Kayıtta hiç bulunmayan tanım kimlikleri: `MODEL_UNSUPPORTED` ("Bu bileşen henüz simülasyonu desteklemiyor"). |

## Özet

- Kayıtlı model: **113**
- Tam uygulanmış ve doğrulanmış: **20**
- Basitleştirilmiş ve doğrulanmış: **58**
- Deneysel: **1**
- Uygulanmadı (yalnızca kayıt arayüzü): **34**

PC 3 bileşen kütüphanesindeki 100 bileşen türünün TAMAMI simülasyona hazır DEĞİLDİR. Bir bileşen tanımı, `simulation.modelId`
alanıyla (veya tanım kimliği / takma adıyla) aşağıdaki modellerden birine eşlenirse simüle edilir; aksi halde açıkça bildirilir.

## Görev tanımındaki öncelikli bileşenler

### Temel bileşenler

| Bileşen | Model kimliği | Durum | Doğruluk sınıfı |
|---|---|---|---|
| Dirençler | `resistor` | Tam uygulanmış ve doğrulanmış | ideal |
| Kondansatörler | `capacitor` | Tam uygulanmış ve doğrulanmış | ideal |
| Bobinler | `inductor` | Tam uygulanmış ve doğrulanmış | ideal |
| Potansiyometreler | `potentiometer` | Basitleştirilmiş ve doğrulanmış | ideal |
| Piller | `battery` | Tam uygulanmış ve doğrulanmış | ideal |
| DC gerilim kaynakları | `dc-voltage-source` | Tam uygulanmış ve doğrulanmış | ideal |
| DC gerilim kaynakları | `voltage-source` | Tam uygulanmış ve doğrulanmış | ideal |
| DC gerilim kaynakları | `ac-voltage-source` | Tam uygulanmış ve doğrulanmış | ideal |
| Akım kaynakları | `dc-current-source` | Tam uygulanmış ve doğrulanmış | ideal |
| Akım kaynakları | `current-source` | Tam uygulanmış ve doğrulanmış | ideal |
| Butonlar | `push-button` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Butonlar | `push-button-4pin` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Mekanik anahtarlar | `switch-spst` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Mekanik anahtarlar | `switch-spdt` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Breadboardlar | `breadboard-830` | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı |
| Breadboardlar | `breadboard-400` | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı |
| Breadboardlar | `breadboard-170` | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı |
| Atlama telleri | `jumper-wire` | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı |

### Yarı iletkenler

| Bileşen | Model kimliği | Durum | Doğruluk sınıfı |
|---|---|---|---|
| Doğrultucu diyotlar | `diode-rectifier` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| Küçük sinyal diyotları | `diode-small-signal` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| Schottky diyotlar | `diode-schottky` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| Zener diyotlar | `diode-zener` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| LED'ler | `led` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| RGB LED'ler | `rgb-led` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| NPN transistörler | `bjt-npn` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| PNP transistörler | `bjt-pnp` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| N kanal MOSFET'ler | `mosfet-n` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| P kanal MOSFET'ler | `mosfet-p` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |

### Tümdevreler

| Bileşen | Model kimliği | Durum | Doğruluk sınıfı |
|---|---|---|---|
| NE555 | `ne555` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| LM358 | `lm358` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| LM324 | `lm324` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| LM393 | `lm393` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| LM741 | `lm741` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| 74HC00 / 04 / 08 / 32 / 86 | `74hc00` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| 74HC00 / 04 / 08 / 32 / 86 | `74hc04` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| 74HC00 / 04 / 08 / 32 / 86 | `74hc08` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| 74HC00 / 04 / 08 / 32 / 86 | `74hc32` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| 74HC00 / 04 / 08 / 32 / 86 | `74hc86` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| 74HC74 | `74hc74` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| 74HC595 | `74hc595` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| CD4017 | `cd4017` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| LM386 | `lm386` | Deneysel | davranışsal |
| ULN2003A | `uln2003a` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |

### Sensörler ve çıkış bileşenleri

| Bileşen | Model kimliği | Durum | Doğruluk sınıfı |
|---|---|---|---|
| Foto dirençler | `photoresistor` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Termistörler | `thermistor` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Sıcaklık sensörleri | `lm35` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| Sıcaklık sensörleri | `tmp36` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| DC motorlar | `dc-motor` | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli |
| Buzzerlar | `buzzer` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Röleler | `relay` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |
| Yedi parçalı göstergeler | `seven-segment` | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli |

### Mikrodenetleyici kartları ve cihazlar

| Bileşen | Model kimliği | Durum | Doğruluk sınıfı |
|---|---|---|---|
| Arduino Uno R3 / Nano (ATmega328P) | `arduino-uno` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| Arduino Uno R3 / Nano (ATmega328P) | `arduino-nano` | Basitleştirilmiş ve doğrulanmış | davranışsal |
| Fonksiyon üreteci, laboratuvar güç kaynağı | `function-generator` | Tam uygulanmış ve doğrulanmış | ideal |
| Fonksiyon üreteci, laboratuvar güç kaynağı | `lab-power-supply` | Basitleştirilmiş ve doğrulanmış | ideal |

## 3B görselleştirme çıktıları ve türetimleri

Bileşen sonuçlarındaki `visual` alanı PC 2 (Three.js motoru) içindir. Değerler basitleştirilmiş modellerden türetilir;
fiziksel (fotometrik, akustik, mekanik) doğruluk iddiası taşımaz.

| Alan | Türetim |
|---|---|
| `ledIntensity` (0..1) | clamp(I_F / I_anma, 0, 1); I_anma = `forwardCurrent` parametresi (varsayılan 20 mA). Işık akısının akımla doğrusal değiştiği varsayılır. |
| `rgb` {r, g, b} (0..1) | Her kanal için clamp(I_kanal / I_anma, 0, 1). Renk karışımı ve algısal düzeltme uygulanmaz. |
| `motorSpeed` (rad/s), `motorDirection` | Motor modelinin mekanik durum değişkeni ω; yön = işaret(ω) (|ω| < 10⁻³ rad/s ise 0). |
| `relayEnergized`, `switchClosed` | Rölenin ayrık durumu: bobin gerilimi çekme eşiğini aşınca true, bırakma eşiğinin altına inince false (histerezis). |
| `switchClosed` (anahtar, buton) | Bileşenin etkileşimli durumu (`closed`, `pressed`, `position`). |
| `segments` {a..g, dp} (0..1) | Her parça için clamp(I_parça / I_anma, 0, 1); `state.character` 0,1 eşiğiyle çözülen karakterdir. |
| `digitalLevels` | Sayısal bacakların son mantık seviyeleri (L / H / X / Z). |
| `buzzerActive`, `buzzerFrequency` | Uç gerilimi en düşük çalışma geriliminin üzerindeyse etkin; frekans model parametresidir (ses sentezi yapılmaz). |

## Sınır değerleri (ratings)

Motor sınır değeri UYDURMAZ. Aşım uyarıları (`ELEC_OVERCURRENT`, `ELEC_OVERVOLTAGE`, `ELEC_OVERPOWER`, `ELEC_REVERSE_POLARITY`)
yalnızca (a) bileşen tanımının `ratings` alanında veya örnek parametrelerinde (`maxCurrent`, `maxVoltage`, `maxPower`,
`maxReverseVoltage`) açıkça verilen ya da (b) aşağıdaki tabloda kaynağı belirtilen değerlere göre üretilir.
Simülasyon, fiziksel bir devrenin güvenliğini garanti etmez.

| Model | Sınırlar | Kaynak |
|---|---|---|
| `lm741` | maxSupplyVoltage = 44, minSupplyVoltage = 20 | Texas Instruments LM741 veri sayfası (SNOSC25): mutlak en yüksek besleme ±22 V (toplam 44 V), en düşük ±10 V |
| `lm358` | maxSupplyVoltage = 32, minSupplyVoltage = 3 | Texas Instruments LM358 veri sayfası (SLOS068): mutlak en yüksek besleme 32 V, önerilen 3–30 V |
| `lm324` | maxSupplyVoltage = 32, minSupplyVoltage = 3 | Texas Instruments LM324 veri sayfası (SLOS066): mutlak en yüksek besleme 32 V, önerilen 3–30 V |
| `lm393` | maxSupplyVoltage = 36, minSupplyVoltage = 2 | Texas Instruments LM393 veri sayfası: mutlak en yüksek besleme 36 V, önerilen 2–30 V |
| `lm386` | maxSupplyVoltage = 15, minSupplyVoltage = 4 | Texas Instruments LM386 veri sayfası (SNAS545): LM386N-1/-3 mutlak en yüksek besleme 15 V, çalışma 4–12 V |
| `ne555` | maxSupplyVoltage = 16, minSupplyVoltage = 4.5 | Texas Instruments NE555 veri sayfası: önerilen çalışma beslemesi 4,5–16 V |
| `uln2003a` | maxVoltage = 50 | Texas Instruments ULN2003A veri sayfası: en yüksek toplayıcı–yayıcı gerilimi 50 V, kanal başına en yüksek toplayıcı akımı 500 mA |

## Tüm modeller

| Model kimliği | Ad | Alan | Durum | Doğruluk sınıfı | DC | AC | Geçici | Sayısal | Doğrulama testleri |
|---|---|---|---|---|:-:|:-:|:-:|:-:|---|
| `ground` | Toprak | connectivity | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı | ✓ | ✓ | ✓ | ✓ | `tests/connectivity/connectivity.test.ts` |
| `junction` | Bağlantı düğümü | connectivity | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı | ✓ | ✓ | ✓ | ✓ | `tests/connectivity/connectivity.test.ts` |
| `jumper-wire` | Atlama teli | connectivity | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı | ✓ | ✓ | ✓ | ✓ | `tests/connectivity/connectivity.test.ts` |
| `breadboard-830` | Breadboard (830 delik) | connectivity | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı | ✓ | ✓ | ✓ | ✓ | `tests/connectivity/connectivity.test.ts` |
| `breadboard-400` | Breadboard (400 delik) | connectivity | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı | ✓ | ✓ | ✓ | ✓ | `tests/connectivity/connectivity.test.ts` |
| `breadboard-170` | Breadboard (170 delik) | connectivity | Tam uygulanmış ve doğrulanmış | yalnızca bağlantı | ✓ | ✓ | ✓ | ✓ | `tests/connectivity/connectivity.test.ts` |
| `resistor` | Direnç | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `capacitor` | Kondansatör | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/transient/transient.test.ts`, `tests/ac/ac.test.ts` |
| `inductor` | Bobin | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/transient/transient.test.ts`, `tests/ac/ac.test.ts` |
| `potentiometer` | Potansiyometre | analog | Basitleştirilmiş ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `battery` | Pil | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/ac/ac.test.ts`, `tests/transient/transient.test.ts` |
| `dc-voltage-source` | DC gerilim kaynağı | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/ac/ac.test.ts`, `tests/transient/transient.test.ts` |
| `voltage-source` | Gerilim kaynağı (dalga biçimli) | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/ac/ac.test.ts`, `tests/transient/transient.test.ts` |
| `ac-voltage-source` | AC gerilim kaynağı | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/ac/ac.test.ts`, `tests/transient/transient.test.ts` |
| `function-generator` | Fonksiyon üreteci | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/ac/ac.test.ts`, `tests/transient/transient.test.ts` |
| `dc-current-source` | DC akım kaynağı | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `current-source` | Akım kaynağı (dalga biçimli) | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `vcvs` | Gerilim kontrollü gerilim kaynağı | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `vccs` | Gerilim kontrollü akım kaynağı | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `cccs` | Akım kontrollü akım kaynağı | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `ccvs` | Akım kontrollü gerilim kaynağı | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts` |
| `switch-spst` | Anahtar (SPST) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/transient/transient.test.ts` |
| `push-button` | Buton (anlık) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/transient/transient.test.ts` |
| `push-button-4pin` | Dokunmatik buton (4 bacaklı) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/transient/transient.test.ts` |
| `switch-spdt` | Anahtar (SPDT) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/dc/linear.test.ts`, `tests/transient/transient.test.ts` |
| `diode` | Diyot | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts`, `tests/transient/transient.test.ts` |
| `diode-rectifier` | Doğrultucu diyot | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts`, `tests/transient/transient.test.ts` |
| `diode-small-signal` | Küçük sinyal diyodu | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts`, `tests/transient/transient.test.ts` |
| `diode-schottky` | Schottky diyot | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts`, `tests/transient/transient.test.ts` |
| `diode-zener` | Zener diyot | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts` |
| `led` | LED | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts` |
| `rgb-led` | RGB LED | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts` |
| `bjt-npn` | NPN transistör | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts` |
| `bjt-pnp` | PNP transistör | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts` |
| `mosfet-n` | N kanal MOSFET | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts` |
| `mosfet-p` | P kanal MOSFET | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/dc/nonlinear.test.ts`, `tests/spice/ngspice-reference.test.ts` |
| `opamp` | İşlemsel yükselteç (genel) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts`, `tests/ac/ac.test.ts` |
| `lm741` | LM741 işlemsel yükselteç | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `lm358` | LM358 çift işlemsel yükselteç | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `lm324` | LM324 dörtlü işlemsel yükselteç | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `lm393` | LM393 çift karşılaştırıcı | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `lm386` | LM386 ses güç yükselteci | analog | Deneysel | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `ne555` | NE555 zamanlayıcı | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `photoresistor` | Fotodirenç (LDR) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `thermistor` | NTC termistör | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `lm35` | LM35 sıcaklık sensörü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `tmp36` | TMP36 sıcaklık sensörü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `dc-motor` | DC motor (fırçalı) | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `buzzer` | Buzzer (aktif) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `relay` | Röle (SPDT) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `seven-segment` | Yedi parçalı gösterge | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `uln2003a` | ULN2003A Darlington dizisi | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `lab-power-supply` | Laboratuvar güç kaynağı (CV/CC) | instrument | Basitleştirilmiş ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/instruments/instruments.test.ts` |
| `74hc00` | 74HC00 dörtlü NAND | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts`, `tests/mixed/mixed.test.ts` |
| `74hc04` | 74HC04 altılı evirici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts`, `tests/mixed/mixed.test.ts` |
| `74hc08` | 74HC08 dörtlü AND | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts`, `tests/mixed/mixed.test.ts` |
| `74hc32` | 74HC32 dörtlü OR | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts`, `tests/mixed/mixed.test.ts` |
| `74hc86` | 74HC86 dörtlü XOR | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts`, `tests/mixed/mixed.test.ts` |
| `74hc74` | 74HC74 çift D flip-flop | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/sequential.test.ts`, `tests/mixed/mixed.test.ts` |
| `74hc595` | 74HC595 kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/sequential.test.ts` |
| `cd4017` | CD4017 onlu sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/sequential.test.ts` |
| `logic-and` | VE kapısı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-or` | VEYA kapısı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-not` | DEĞİL kapısı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-nand` | VE DEĞİL kapısı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-nor` | VEYA DEĞİL kapısı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-xor` | ÖZEL VEYA kapısı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-xnor` | ÖZEL VEYA DEĞİL kapısı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-buffer` | Tampon | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `d-flip-flop` | D flip-flop | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/sequential.test.ts` |
| `jk-flip-flop` | JK flip-flop | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/sequential.test.ts` |
| `binary-counter-4bit` | 4 bit ikili sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/sequential.test.ts` |
| `clock-source` | Saat kaynağı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/sequential.test.ts` |
| `logic-input` | Mantık girişi / sayısal anahtar | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-pull-up` | Çekme direnci (yukarı, sayısal) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-pull-down` | Çekme direnci (aşağı, sayısal) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `logic-probe` | Mantık sondası | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/gates.test.ts` |
| `arduino-uno` | Arduino Uno R3 | microcontroller | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/mcu/mcu.test.ts` |
| `arduino-nano` | Arduino Nano (Classic) | microcontroller | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/mcu/mcu.test.ts` |
| `arduino-mega-2560` | Arduino Mega 2560 | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `arduino-leonardo` | Arduino Leonardo | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `arduino-micro` | Arduino Micro | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `esp32` | ESP32 | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `esp8266` | ESP8266 | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `stm32` | STM32 | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `raspberry-pi-pico` | Raspberry Pi Pico | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `raspberry-pi-pico-w` | Raspberry Pi Pico W | microcontroller | Uygulanmadı | — | — | — | — | — | — |
| `servo-motor` | Servo motor | none | Uygulanmadı | — | — | — | — | — | — |
| `stepper-motor` | Adım motoru | none | Uygulanmadı | — | — | — | — | — | — |
| `lcd-1602` | LCD 16×2 | none | Uygulanmadı | — | — | — | — | — | — |
| `oled-ssd1306` | OLED ekran (SSD1306) | none | Uygulanmadı | — | — | — | — | — | — |
| `ultrasonic-hc-sr04` | Ultrasonik mesafe sensörü | none | Uygulanmadı | — | — | — | — | — | — |
| `dht11` | DHT11/DHT22 | none | Uygulanmadı | — | — | — | — | — | — |
| `pir-sensor` | PIR hareket sensörü | none | Uygulanmadı | — | — | — | — | — | — |
| `hall-sensor` | Hall etkisi sensörü | none | Uygulanmadı | — | — | — | — | — | — |
| `ir-receiver` | Kızılötesi alıcı | none | Uygulanmadı | — | — | — | — | — | — |
| `phototransistor` | Fototransistör | none | Uygulanmadı | — | — | — | — | — | — |
| `microphone` | Mikrofon | none | Uygulanmadı | — | — | — | — | — | — |
| `speaker` | Hoparlör | none | Uygulanmadı | — | — | — | — | — | — |
| `buzzer-passive` | Buzzer (pasif) | none | Uygulanmadı | — | — | — | — | — | — |
| `voltage-regulator-7805` | 7805 gerilim düzenleyici | none | Uygulanmadı | — | — | — | — | — | — |
| `lm317` | LM317 ayarlı düzenleyici | none | Uygulanmadı | — | — | — | — | — | — |
| `ams1117` | AMS1117 LDO | none | Uygulanmadı | — | — | — | — | — | — |
| `optocoupler` | Optokuplör | none | Uygulanmadı | — | — | — | — | — | — |
| `triac` | Triyak | none | Uygulanmadı | — | — | — | — | — | — |
| `scr` | Tristör (SCR) | none | Uygulanmadı | — | — | — | — | — | — |
| `crystal` | Kristal | none | Uygulanmadı | — | — | — | — | — | — |
| `transformer` | Transformatör | none | Uygulanmadı | — | — | — | — | — | — |
| `fuse` | Sigorta | none | Uygulanmadı | — | — | — | — | — | — |
| `neopixel` | Adreslenebilir LED (WS2812) | none | Uygulanmadı | — | — | — | — | — | — |
| `l298n` | Motor sürücü (L298N/L293D) | none | Uygulanmadı | — | — | — | — | — | — |
| `rtc-ds3231` | Gerçek zaman saati | none | Uygulanmadı | — | — | — | — | — | — |
| `eeprom-24c02` | I²C EEPROM | none | Uygulanmadı | — | — | — | — | — | — |

## Model sınırlamaları

Her uygulanmış modelin belgelenmiş sınırlamaları (uygulanmamış kayıtlar hariç):

### `ground` — Toprak

Takma adlar: `gnd`, `toprak`

Doğrulama: Bağlantı analizi birim testleri


### `junction` — Bağlantı düğümü

Takma adlar: `node`, `dugum`

Doğrulama: Bağlantı analizi birim testleri

- Yalnızca açıkça bağlanan kablolar birleşir; görsel kesişim bağlantı oluşturmaz.

### `jumper-wire` — Atlama teli

Takma adlar: `jumper`, `wire-jumper`, `atlama-teli`

Doğrulama: Bağlantı analizi birim testleri

- İdeal iletken: tel direnci, endüktansı ve akım taşıma sınırı modellenmez.

### `breadboard-830` — Breadboard (830 delik)

Takma adlar: `breadboard`, `breadboard-full`

Doğrulama: Breadboard şerit/ray bağlantı testleri

- Bağlantı yalnızca bildirilen iç bağlantı gruplarından türetilir; komşu delikler otomatik bağlı sayılmaz.
- Temas direnci ve şeritler arası parazit kapasite modellenmez.
- Bacak adlandırması (a1..j63, tp/tn/bp/bn ray delikleri) yerel varsayımdır; bileşen kütüphanesi tanımındaki internalConnections alanı verilirse o esas alınır.

### `breadboard-400` — Breadboard (400 delik)

Takma adlar: `breadboard-half`

Doğrulama: Breadboard şerit/ray bağlantı testleri

- Bağlantı yalnızca bildirilen iç bağlantı gruplarından türetilir; komşu delikler otomatik bağlı sayılmaz.
- Temas direnci ve şeritler arası parazit kapasite modellenmez.
- Bacak adlandırması (a1..j63, tp/tn/bp/bn ray delikleri) yerel varsayımdır; bileşen kütüphanesi tanımındaki internalConnections alanı verilirse o esas alınır.

### `breadboard-170` — Breadboard (170 delik)

Takma adlar: `breadboard-mini`

Doğrulama: Breadboard şerit/ray bağlantı testleri

- Bağlantı yalnızca bildirilen iç bağlantı gruplarından türetilir; komşu delikler otomatik bağlı sayılmaz.
- Temas direnci ve şeritler arası parazit kapasite modellenmez.
- Bacak adlandırması (a1..j63, tp/tn/bp/bn ray delikleri) yerel varsayımdır; bileşen kütüphanesi tanımındaki internalConnections alanı verilirse o esas alınır.

### `resistor` — Direnç

Takma adlar: `res`, `direnc`

Doğrulama: Ohm yasası ve Kirchhoff yasalarıyla analitik çözümler

- İdeal doğrusal direnç: tolerans, sıcaklık katsayısı, parazit endüktans/kapasite ve gürültü modellenmez.

### `capacitor` — Kondansatör

Takma adlar: `cap`, `kondansator`, `capacitor-ceramic`, `capacitor-electrolytic`

Doğrulama: RC yüklenme/boşalma analitik çözümleri ve AC empedansı

- İdeal kapasite (+ isteğe bağlı ESR): sızıntı akımı, dielektrik soğurma, gerilime bağlı kapasite modellenmez.
- Ters kutuplanan elektrolitik kondansatörün fiziksel hasarı modellenmez; yalnızca uyarı verilir.

### `inductor` — Bobin

Takma adlar: `ind`, `bobin`

Doğrulama: RL basamak yanıtı, RLC rezonansı analitik çözümleri

- Doğrusal endüktans (+ isteğe bağlı sargı direnci): çekirdek doyması, histerezis, sargılar arası kapasite ve karşılıklı endüktans (transformatör) modellenmez.

### `potentiometer` — Potansiyometre

Takma adlar: `pot`, `trimpot`, `potansiyometre`

Doğrulama: Gerilim bölücü analitik çözümü (konum taraması)

- Yalnızca doğrusal (B) eğri desteklenir; logaritmik eğri, kol temas direnci ve mekanik oynaklık modellenmez.

### `battery` — Pil

Takma adlar: `battery-9v`, `battery-aa`, `battery-aaa`, `battery-coin`, `pil`

Doğrulama: DC, AC ve geçici durum analitik çözümleri

- İdeal gerilim kaynağı (+ isteğe bağlı sabit iç direnç): akım sınırı, yük regülasyonu ve gürültü modellenmez.
- Pil kimyası modellenmez: deşarj eğrisi, kapasite (mAh), sıcaklık ve yaşlanma etkileri yoktur. İç direnç kullanıcı tarafından verilmezse 0 Ω (ideal) alınır.

### `dc-voltage-source` — DC gerilim kaynağı

Takma adlar: `vdc`, `dc-source`, `dc-supply`

Doğrulama: DC, AC ve geçici durum analitik çözümleri

- İdeal gerilim kaynağı (+ isteğe bağlı sabit iç direnç): akım sınırı, yük regülasyonu ve gürültü modellenmez.

### `voltage-source` — Gerilim kaynağı (dalga biçimli)

Takma adlar: `vsource`, `signal-source`

Doğrulama: DC, AC ve geçici durum analitik çözümleri

- İdeal gerilim kaynağı (+ isteğe bağlı sabit iç direnç): akım sınırı, yük regülasyonu ve gürültü modellenmez.

### `ac-voltage-source` — AC gerilim kaynağı

Takma adlar: `vac`, `ac-source`

Doğrulama: DC, AC ve geçici durum analitik çözümleri

- İdeal gerilim kaynağı (+ isteğe bağlı sabit iç direnç): akım sınırı, yük regülasyonu ve gürültü modellenmez.

### `function-generator` — Fonksiyon üreteci

Takma adlar: `signal-generator`, `fonksiyon-ureteci`

Doğrulama: DC, AC ve geçici durum analitik çözümleri

- İdeal gerilim kaynağı (+ isteğe bağlı sabit iç direnç): akım sınırı, yük regülasyonu ve gürültü modellenmez.
- Çıkış empedansı sabit bir seri dirençtir (varsayılan 50 Ω); genlik, yüksüz (açık devre) tepe değeridir. Frekans kararlılığı, bozulma ve bant genişliği sınırı modellenmez.

### `dc-current-source` — DC akım kaynağı

Takma adlar: `idc`, `current-source-dc`

Doğrulama: Akım kaynağı içeren devrelerin analitik çözümleri

- İdeal akım kaynağı: uyum gerilimi (compliance) sınırı ve çıkış empedansı modellenmez.

### `current-source` — Akım kaynağı (dalga biçimli)

Takma adlar: `isource`

Doğrulama: Akım kaynağı içeren devrelerin analitik çözümleri

- İdeal akım kaynağı: uyum gerilimi (compliance) sınırı ve çıkış empedansı modellenmez.

### `vcvs` — Gerilim kontrollü gerilim kaynağı

Doğrulama: Bağımlı kaynaklı devrelerin analitik çözümleri

- İdeal doğrusal bağımlı kaynak: bant genişliği ve çıkış sınırı yoktur.

### `vccs` — Gerilim kontrollü akım kaynağı

Doğrulama: Bağımlı kaynaklı devrelerin analitik çözümleri

- İdeal doğrusal bağımlı kaynak: bant genişliği ve çıkış sınırı yoktur.

### `cccs` — Akım kontrollü akım kaynağı

Doğrulama: Bağımlı kaynaklı devrelerin analitik çözümleri

- İdeal doğrusal bağımlı kaynak: bant genişliği ve çıkış sınırı yoktur.

### `ccvs` — Akım kontrollü gerilim kaynağı

Doğrulama: Bağımlı kaynaklı devrelerin analitik çözümleri

- İdeal doğrusal bağımlı kaynak: bant genişliği ve çıkış sınırı yoktur.

### `switch-spst` — Anahtar (SPST)

Takma adlar: `switch`, `slide-switch-spst`, `toggle-switch`, `anahtar`

Doğrulama: Anahtarlı devrelerin DC ve geçici durum analitik çözümleri

- Kontak, iki durumlu sabit dirençle modellenir (varsayılan 10 mΩ kapalı, 1 GΩ açık; yapılandırılabilir).
- Kontak sıçraması (bounce), ark ve mekanik gecikme modellenmez.

### `push-button` — Buton (anlık)

Takma adlar: `button`, `tactile-button-2pin`, `buton`

Doğrulama: Anahtarlı devrelerin DC ve geçici durum analitik çözümleri

- Kontak, iki durumlu sabit dirençle modellenir (varsayılan 10 mΩ kapalı, 1 GΩ açık; yapılandırılabilir).
- Kontak sıçraması (bounce), ark ve mekanik gecikme modellenmez.

### `push-button-4pin` — Dokunmatik buton (4 bacaklı)

Takma adlar: `tactile-button`, `tact-switch`, `tactile-switch-6mm`

Doğrulama: Anahtarlı devrelerin DC ve geçici durum analitik çözümleri

- Kontak, iki durumlu sabit dirençle modellenir (varsayılan 10 mΩ kapalı, 1 GΩ açık; yapılandırılabilir).
- Kontak sıçraması (bounce), ark ve mekanik gecikme modellenmez.
- a1–a2 ve b1–b2 bacak çiftleri bileşen içinde kalıcı olarak bağlıdır.

### `switch-spdt` — Anahtar (SPDT)

Takma adlar: `slide-switch`, `slide-switch-spdt`, `toggle-switch-spdt`

Doğrulama: Anahtarlı devrelerin DC ve geçici durum analitik çözümleri

- Kontak, iki durumlu sabit dirençle modellenir (varsayılan 10 mΩ kapalı, 1 GΩ açık; yapılandırılabilir).
- Kontak sıçraması (bounce), ark ve mekanik gecikme modellenmez.

### `diode` — Diyot

Takma adlar: `diode-generic`

Doğrulama: Shockley denkleminin kapalı biçimli (Lambert W) çözümü ve ngspice 45.2 karşılaştırması

- Shockley denklemi + seri direnç + eklem/difüzyon yükü + üstel ters kırılma. Yüksek enjeksiyon, tünelleme ve yeniden birleşme akımları modellenmez.
- Sıcaklık yalnızca ısıl gerilim ve doyma akımı ölçeklemesiyle hesaba katılır; kendi kendine ısınma yoktur.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `diode-rectifier` — Doğrultucu diyot

Takma adlar: `1n4001`, `1n4004`, `1n4007`, `rectifier-diode`

Doğrulama: Shockley denkleminin kapalı biçimli (Lambert W) çözümü ve ngspice 45.2 karşılaştırması

- Shockley denklemi + seri direnç + eklem/difüzyon yükü + üstel ters kırılma. Yüksek enjeksiyon, tünelleme ve yeniden birleşme akımları modellenmez.
- Sıcaklık yalnızca ısıl gerilim ve doyma akımı ölçeklemesiyle hesaba katılır; kendi kendine ısınma yoktur.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `diode-small-signal` — Küçük sinyal diyodu

Takma adlar: `1n4148`, `1n914`, `signal-diode`

Doğrulama: Shockley denkleminin kapalı biçimli (Lambert W) çözümü ve ngspice 45.2 karşılaştırması

- Shockley denklemi + seri direnç + eklem/difüzyon yükü + üstel ters kırılma. Yüksek enjeksiyon, tünelleme ve yeniden birleşme akımları modellenmez.
- Sıcaklık yalnızca ısıl gerilim ve doyma akımı ölçeklemesiyle hesaba katılır; kendi kendine ısınma yoktur.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `diode-schottky` — Schottky diyot

Takma adlar: `1n5817`, `1n5819`, `schottky-diode`, `schottky`

Doğrulama: Shockley denkleminin kapalı biçimli (Lambert W) çözümü ve ngspice 45.2 karşılaştırması

- Shockley denklemi + seri direnç + eklem/difüzyon yükü + üstel ters kırılma. Yüksek enjeksiyon, tünelleme ve yeniden birleşme akımları modellenmez.
- Sıcaklık yalnızca ısıl gerilim ve doyma akımı ölçeklemesiyle hesaba katılır; kendi kendine ısınma yoktur.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.
- Schottky ters sızıntı akımının gerilime ve sıcaklığa güçlü bağımlılığı modellenmez.

### `diode-zener` — Zener diyot

Takma adlar: `zener`, `zener-diode`, `bzx55`, `1n4733`, `1n4733a`

Doğrulama: Test akımında V = −Vz koşulu, dinamik empedans eğimi ve ngspice karşılaştırması

- Kırılma bölgesi tek üstel terimle modellenir: I = −Izt·exp(−(V + Vz)/(Nbv·Vt)). Dinamik empedans verilirse Nbv = Zzt·Izt/Vt alınır; yalnızca test akımı çevresinde geçerlidir.
- Zener geriliminin sıcaklık katsayısı ve gürültüsü modellenmez.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `led` — LED

Takma adlar: `led-5mm`, `led-3mm`, `led-red`, `led-green`, `led-blue`, `led-yellow`, `led-white`

Doğrulama: Anma noktasında V = Vf koşulu ve seri dirençli devrenin Lambert W analitik çözümü

- LED, anma noktasından (Vf, If) türetilen doyma akımlı Shockley diyodu + seri dirençle modellenir.
- Normalize parlaklık = clamp(I_F / I_anma, 0, 1): ışık akısının akımla doğrusal değiştiği varsayılır; renk kayması, verim düşüşü ve ısıl etkiler modellenmez.
- Renk tablosundaki ileri gerilimler tipik nominal değerlerdir; belirli bir parçayı temsil etmez.
- Ters kırılma modellenmez; ters gerilim sınırı yalnızca "maxReverseVoltage" verilirse denetlenir.

### `rgb-led` — RGB LED

Takma adlar: `led-rgb`, `rgb-led-common-cathode`, `rgb-led-common-anode`

Doğrulama: Kanal başına anma noktası ve ortak anot/katot bağlantı testleri

- LED, anma noktasından (Vf, If) türetilen doyma akımlı Shockley diyodu + seri dirençle modellenir.
- Normalize parlaklık = clamp(I_F / I_anma, 0, 1): ışık akısının akımla doğrusal değiştiği varsayılır; renk kayması, verim düşüşü ve ısıl etkiler modellenmez.
- Renk tablosundaki ileri gerilimler tipik nominal değerlerdir; belirli bir parçayı temsil etmez.
- Ters kırılma modellenmez; ters gerilim sınırı yalnızca "maxReverseVoltage" verilirse denetlenir.
- Renk çıktısı kanal başına normalize akımdır (r, g, b); insan gözü duyarlılığı ve renk karışımı fiziği modellenmez.

### `bjt-npn` — NPN transistör

Takma adlar: `npn`, `transistor-npn`, `2n2222`, `2n3904`, `bc547`, `bc337`, `bd139`

Doğrulama: Ebers–Moll analitik çözümleri (aktif bölge, doyma) ve ngspice 45.2 karşılaştırması

- Gummel–Poon taşıma modeli alt kümesi: Early etkisi, yüksek enjeksiyon, sızıntı akımları, eklem ve difüzyon yükleri. Yarı-doyma, fazlalık faz, altlık eklemi, kırılma (BVceo) ve kendi kendine ısınma modellenmez.
- Bacak sırası (C, B, E) modelin kendi adlandırmasıdır; fiziksel kılıf bacak sırası bileşen tanımından gelir.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `bjt-pnp` — PNP transistör

Takma adlar: `pnp`, `transistor-pnp`, `2n3906`, `2n2907`, `bc557`, `bc327`

Doğrulama: Ebers–Moll analitik çözümleri (aktif bölge, doyma) ve ngspice 45.2 karşılaştırması

- Gummel–Poon taşıma modeli alt kümesi: Early etkisi, yüksek enjeksiyon, sızıntı akımları, eklem ve difüzyon yükleri. Yarı-doyma, fazlalık faz, altlık eklemi, kırılma (BVceo) ve kendi kendine ısınma modellenmez.
- Bacak sırası (C, B, E) modelin kendi adlandırmasıdır; fiziksel kılıf bacak sırası bileşen tanımından gelir.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `mosfet-n` — N kanal MOSFET

Takma adlar: `nmos`, `mosfet-n-channel`, `2n7000`, `bs170`, `irlz44n`, `irf540n`, `irfz44n`

Doğrulama: Kesim/doğrusal/doyma bölgesi analitik çözümleri ve ngspice 45.2 (LEVEL=1) karşılaştırması

- Shichman–Hodges (SPICE Level 1) modeli, gövde kaynağa bağlı. Eşik altı iletim, gövde etkisi, hareketlilik azalması, hız doyması ve sıcaklık bağımlılığı modellenmez.
- Kapı kapasiteleri sabit değerlidir (gerilime bağlı Miller kapasitesi yok); anahtarlama süreleri yaklaşık olur.
- Güç MOSFET ön ayarlarında RDS(on) büyük ölçüde sabit seri dirençle temsil edilir.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `mosfet-p` — P kanal MOSFET

Takma adlar: `pmos`, `mosfet-p-channel`, `bs250`, `irf9540n`

Doğrulama: Kesim/doğrusal/doyma bölgesi analitik çözümleri ve ngspice 45.2 (LEVEL=1) karşılaştırması

- Shichman–Hodges (SPICE Level 1) modeli, gövde kaynağa bağlı. Eşik altı iletim, gövde etkisi, hareketlilik azalması, hız doyması ve sıcaklık bağımlılığı modellenmez.
- Kapı kapasiteleri sabit değerlidir (gerilime bağlı Miller kapasitesi yok); anahtarlama süreleri yaklaşık olur.
- Güç MOSFET ön ayarlarında RDS(on) büyük ölçüde sabit seri dirençle temsil edilir.
- Ön ayar parametreleri veri sayfası tipik değerlerine uydurulmuş eğitim amaçlı yaklaşımlardır; üretici doğrulamalı model değildir.

### `opamp` — İşlemsel yükselteç (genel)

Takma adlar: `op-amp`, `opamp-generic`, `operational-amplifier`

Doğrulama: Evirmeyen / eviren yükselteç, gerilim izleyici, bütünleyici ve bant genişliği analitik çözümleri

- Davranışsal makro model: tek baskın kutup (GBW), dönüş hızı sınırı, raylara yumuşak çıkış kıskacı, çıkış direnci ve akım sınırı. Besleme akımı çıkış akımıyla tutarlıdır (kaynak akımı V+, yutak akımı V− bacağından).
- Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, ikinci kutup / faz payı, CMRR/PSRR, gürültü, giriş kapasitesi, sıcaklık kayması. Giriş ofseti ve kutuplama akımı yalnızca parametre verilirse uygulanır.
- Tam simetrik iki kararlı devrelerde (ör. ofsetsiz Schmitt tetikleyici) DC çözümü kararsız orta noktayı bulabilir.
- Genel model varsayılanları: A₀ = 10⁵, GBW = 1 MHz, dönüş hızı sınırsız, çıkış raydan raya. Besleme bacakları bağlanmazsa ideal iç raylar (varsayılan ±15 V) kullanılır; bu durumda besleme akımı devrede görünmez.

### `lm741` — LM741 işlemsel yükselteç

Takma adlar: `ua741`, `lm741cn`, `741`

Doğrulama: Kapalı çevrim kazanç, bant genişliği, dönüş hızı ve doyma analitik çözümleri

- Davranışsal makro model: tek baskın kutup (GBW), dönüş hızı sınırı, raylara yumuşak çıkış kıskacı, çıkış direnci ve akım sınırı. Besleme akımı çıkış akımıyla tutarlıdır (kaynak akımı V+, yutak akımı V− bacağından).
- Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, ikinci kutup / faz payı, CMRR/PSRR, gürültü, giriş kapasitesi, sıcaklık kayması. Giriş ofseti ve kutuplama akımı yalnızca parametre verilirse uygulanır.
- Tam simetrik iki kararlı devrelerde (ör. ofsetsiz Schmitt tetikleyici) DC çözümü kararsız orta noktayı bulabilir.
- LM741 ön ayarı (tipik): A₀ = 200 V/mV, GBW ≈ 1 MHz, SR = 0,5 V/µs, çıkış salınımı her raydan ≈ 1 V içeride, kısa devre akımı ≈ 25 mA. Ofset sıfırlama bacakları (1, 5) modellenmez.

### `lm358` — LM358 çift işlemsel yükselteç

Takma adlar: `lm358n`, `lm358p`, `lm2904`

Doğrulama: Kapalı çevrim kazanç, bant genişliği, dönüş hızı ve doyma analitik çözümleri

- Davranışsal makro model: tek baskın kutup (GBW), dönüş hızı sınırı, raylara yumuşak çıkış kıskacı, çıkış direnci ve akım sınırı. Besleme akımı çıkış akımıyla tutarlıdır (kaynak akımı V+, yutak akımı V− bacağından).
- Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, ikinci kutup / faz payı, CMRR/PSRR, gürültü, giriş kapasitesi, sıcaklık kayması. Giriş ofseti ve kutuplama akımı yalnızca parametre verilirse uygulanır.
- Tam simetrik iki kararlı devrelerde (ör. ofsetsiz Schmitt tetikleyici) DC çözümü kararsız orta noktayı bulabilir.
- LM358 ön ayarı (tipik): A₀ = 100 dB, GBW ≈ 1 MHz, SR ≈ 0,3 V/µs, çıkış V− + 20 mV ile V+ − 1,5 V arasında, kaynak/yutak sınırı 40/20 mA. Tek beslemede çıkışın toprağa kadar inebilmesi modellenir.

### `lm324` — LM324 dörtlü işlemsel yükselteç

Takma adlar: `lm324n`, `lm2902`

Doğrulama: Kapalı çevrim kazanç, bant genişliği, dönüş hızı ve doyma analitik çözümleri

- Davranışsal makro model: tek baskın kutup (GBW), dönüş hızı sınırı, raylara yumuşak çıkış kıskacı, çıkış direnci ve akım sınırı. Besleme akımı çıkış akımıyla tutarlıdır (kaynak akımı V+, yutak akımı V− bacağından).
- Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, ikinci kutup / faz payı, CMRR/PSRR, gürültü, giriş kapasitesi, sıcaklık kayması. Giriş ofseti ve kutuplama akımı yalnızca parametre verilirse uygulanır.
- Tam simetrik iki kararlı devrelerde (ör. ofsetsiz Schmitt tetikleyici) DC çözümü kararsız orta noktayı bulabilir.
- LM324 ön ayarı LM358 ile aynı yükselteç hücresini kullanır (dört yükselteç, ortak besleme).

### `lm393` — LM393 çift karşılaştırıcı

Takma adlar: `lm393n`, `lm393p`, `lm2903`

Doğrulama: Eşik karşılaştırma, açık toplayıcı seviye ve Schmitt tetikleyici eşikleri analitik çözümleri

- Davranışsal karşılaştırıcı modeli: yüksek kazançlı giriş katı + tek kutuplu iç düğüm + açık toplayıcı çıkış transistörü (V− bacağına). Çıkış yüksek seviyesi yalnızca dış çekme direnciyle oluşur.
- Modellenmeyenler: ortak mod giriş aralığı, giriş kutuplama akımı (parametre verilmezse), histerezis (yoktur), çıkış transistörü kırılması.
- LM393 ön ayarı (tipik): açık toplayıcı çıkış (dış çekme direnci GEREKİR), doyma ≈ 250 mV @ 4 mA (60 Ω), yutak sınırı ≈ 16 mA, kazanç 200 V/mV. Yanıt süresi tek kutuplu iç düğümle yaklaşık olarak modellenir.

### `lm386` — LM386 ses güç yükselteci

Takma adlar: `lm386n`, `lm386n-1`, `lm386n-3`

Doğrulama: Yalnızca işlevsel denetim: DC çıkış V_s/2 ve küçük sinyal kazancı (veri sayfası doğrulaması değil)

- DENEYSEL davranışsal model: V_çıkış = V_s/2 + kazanç·(V₊ − V₋), tek kutup, raylara kıskaç. Veri sayfası eğrileriyle doğrulanmamıştır.
- Kazanç (1, 8) ve BYPASS (7) bacakları elektriksel olarak modellenmez; kazanç "gain" parametresiyle verilir.
- Bozulma, çıkış gücü sınırı, ısıl koruma ve durgun akım modellenmez.

### `ne555` — NE555 zamanlayıcı

Takma adlar: `555`, `lm555`, `ne555p`, `ne555n`, `timer-555`

Doğrulama: Kararsız (f = 1,44/((RA + 2·RB)·C)) ve tek atımlı (t = 1,1·R·C) analitik çözümleri

- Davranışsal model: ideal (gecikmesiz, ofsetsiz) eşik (2/3·VCC) ve tetik (1/3·VCC) karşılaştırıcıları, SR tutucu (tetik baskın), RESET, 5 kΩ–5 kΩ–5 kΩ bölücü (CTRL bacağı dışarıdan sürülebilir), doğrusal çıkış katı ve dirençli boşaltma transistörü. Eşik geçiş anları zaman adımı içinde konumlanır.
- Modellenmeyenler: karşılaştırıcı giriş akımları ve yayılma gecikmesi, çıkış katının akıma bağlı düşümü, besleme geçiş akımı darbeleri, sıcaklık kayması. Varsayılanlar çift kutuplu NE555 için tipik büyüklüklerdir.
- Kararsız (astable) bağlantıda kararlı DC çalışma noktası yoktur; bu durum uyarı olarak bildirilir.

### `photoresistor` — Fotodirenç (LDR)

Takma adlar: `ldr`, `photocell`, `gl5528`, `light-dependent-resistor`

Doğrulama: Güç yasası direnç değeri ve gerilim bölücü çıkışının analitik karşılaştırması

Gerekli çevresel girişler: `illuminanceLux` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Statik güç yasası modeli R = R₁₀·(10/E)^γ. Tepki süresi (ışık geçmişi), spektral duyarlılık ve sıcaklık bağımlılığı modellenmez.
- Aydınlık şiddeti (lüks) çevresel giriş olarak verilmelidir; verilmezse simülasyon hata döndürür.

### `thermistor` — NTC termistör

Takma adlar: `ntc`, `thermistor-ntc`, `ntc-10k`

Doğrulama: β denklemi direnç değerleri ve gerilim bölücü çıkışının analitik karşılaştırması

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- β modeli (tek parametreli): geniş sıcaklık aralığında Steinhart–Hart modeline göre hata artar.
- Kendi kendine ısınma ve ısıl zaman sabiti modellenmez: bileşen sıcaklığı çevresel giriştir (bileşene özel "temperatureC", yoksa ortam sıcaklığı).

### `lm35` — LM35 sıcaklık sensörü

Takma adlar: `lm35dz`, `lm35-temperature-sensor`

Doğrulama: Aktarım işlevi, besleme sınırı ve yük altında çıkış gerilimi analitik karşılaştırması

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- İdeal doğrusal aktarım işlevi V = ofset + ölçek·T; doğruluk hatası, doğrusal olmama, kendi kendine ısınma ve ısıl zaman sabiti modellenmez.
- Çıkış 0 V ile (besleme − boşluk) arasına sınırlanır; negatif sıcaklık için gereken negatif çıkış üretilemez. Çıkışın akım yutma kapasitesi sınırı modellenmez.
- LM35: 10 mV/°C, 0 °C'de 0 V; besleme 4 V ve üzeri (veri sayfası tipik değerleri).

### `tmp36` — TMP36 sıcaklık sensörü

Takma adlar: `tmp36gz`, `tmp36-temperature-sensor`

Doğrulama: Aktarım işlevi, besleme sınırı ve yük altında çıkış gerilimi analitik karşılaştırması

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- İdeal doğrusal aktarım işlevi V = ofset + ölçek·T; doğruluk hatası, doğrusal olmama, kendi kendine ısınma ve ısıl zaman sabiti modellenmez.
- Çıkış 0 V ile (besleme − boşluk) arasına sınırlanır; negatif sıcaklık için gereken negatif çıkış üretilemez. Çıkışın akım yutma kapasitesi sınırı modellenmez.
- TMP36: 10 mV/°C, 0 °C'de 500 mV (25 °C'de 750 mV); besleme 2,7 V ve üzeri (veri sayfası tipik değerleri).

### `dc-motor` — DC motor (fırçalı)

Takma adlar: `motor-dc`, `motor`, `hobby-motor`

Doğrulama: Kararlı durum hızı/akımı ve ikinci derece basamak yanıtının kapalı biçimli çözümü

- Doğrusal armatür modeli (R, L, zıt EMK) + tek eylemsizlikli mekanik denklem. Fırça gerilim düşümü, komütasyon dalgalanması, manyetik doyma ve sıcaklık etkileri modellenmez.
- Sabit yük torku T·tanh(ω / 1 rad/s) biçiminde yumuşatılmıştır (durma sürtünmesi ayrıca modellenmez).
- Varsayılan parametreler küçük bir hobi motoru mertebesindedir; belirli bir motoru temsil etmez.

### `buzzer` — Buzzer (aktif)

Takma adlar: `buzzer-active`, `active-buzzer`

Doğrulama: Anma akımı ve ses eşiği durum testleri

- Elektriksel olarak sabit direnç (R = V_anma / I_anma); iç osilatör akım dalgalanması ve piezo kapasitesi modellenmez.
- Ses durumu yalnızca bir eşik karşılaştırmasıdır (artı uç gerilimi ≥ en düşük gerilim); ses düzeyi hesaplanmaz.
- Pasif (dış işaretle sürülen) buzzer bu modelin kapsamında değildir.

### `relay` — Röle (SPDT)

Takma adlar: `relay-spdt`, `relay-5v`, `srd-05vdc`

Doğrulama: Çekme/bırakma eşikleri, kontak konumları ve bobin akımı zaman sabiti (L/R) analitik çözümleri

- Bobin seri R–L; kontak, bobin akımı eşiklerine (çekme/bırakma gerilimi ÷ bobin direnci) göre histerezisli ideal anahtardır. Kontak sıçraması, ark ve mekanik dinamik modellenmez.
- Varsayılanlar 5 V bobinli genel bir röle mertebesindedir (bobin endüktansı tipik olarak veri sayfalarında verilmez; varsayılan değer örnek amaçlıdır).

### `seven-segment` — Yedi parçalı gösterge

Takma adlar: `7-segment`, `seven-segment-display`, `seven-segment-common-cathode`, `seven-segment-common-anode`

Doğrulama: Parça akımları (Lambert W analitik çözümü), ortak anot/katot ve karakter çözme testleri

- Her parça bağımsız bir LED'dir (LED modeliyle aynı varsayımlar: parlaklık = clamp(I / I_anma, 0, 1)).
- Gösterilen karakter, parlaklığı %10'un üzerindeki parçaların deseninden çözülür; yalnızca 0–9, A–F ve "-" tanınır.
- Bacak numaraları yaygın 10 bacaklı tek haneli kılıf dizilimine göredir; farklı kılıflar için bileşen tanımının bacak eşlemesi kullanılmalıdır.

### `uln2003a` — ULN2003A Darlington dizisi

Takma adlar: `uln2003`, `uln2003an`, `uln2003apg`

Doğrulama: Giriş akımı, Darlington doyma gerilimi aralığı ve endüktif yükte serbest geçiş diyodu testleri

- Her kanal veri sayfası eşdeğer şemasındaki yapıyla kurulur: 2,7 kΩ giriş direnci, 7,2 kΩ ve 3 kΩ taban–yayıcı dirençleri, iki NPN transistör (Darlington) ve çıkıştan COM bacağına serbest geçiş diyodu.
- Transistörler genel Gummel–Poon parametreleriyle modellenir (üretici modeli değildir): doyma gerilimi ve akım kazancı yaklaşık değerlerdir; anahtarlama süreleri, kanal arası etkileşim ve ısıl sınırlar modellenmez.
- Yalnızca bağlı kanallar kurulur.

### `lab-power-supply` — Laboratuvar güç kaynağı (CV/CC)

Takma adlar: `power-supply`, `bench-power-supply`, `dc-power-supply`

Doğrulama: CV ve CC bölgeleri, geçiş noktası ve çıkış kapalı durumunun analitik çözümleri

- İdeal sabit gerilim / sabit akım karakteristiği (tamamlayıcılık koşulu). Çıkış kapasitesi, geçiş yanıtı, regülasyon hatası ve dalgalanma modellenmez.
- Sabit gerilim kipinde kaynak akım da yutabilir (ideal kaynak); gerçek tek çeyrekli kaynaklar akım yutmaz.

### `74hc00` — 74HC00 dörtlü NAND

Takma adlar: `74hc00n`, `sn74hc00`, `7400`

Doğrulama: Eksiksiz doğruluk tablosu (X/Z dahil), yayılma gecikmesi ve karma sinyal seviye testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74hc04` — 74HC04 altılı evirici

Takma adlar: `74hc04n`, `sn74hc04`, `7404`

Doğrulama: Eksiksiz doğruluk tablosu ve yayılma gecikmesi testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74hc08` — 74HC08 dörtlü AND

Takma adlar: `74hc08n`, `sn74hc08`, `7408`

Doğrulama: Eksiksiz doğruluk tablosu (X/Z dahil), yayılma gecikmesi ve karma sinyal seviye testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74hc32` — 74HC32 dörtlü OR

Takma adlar: `74hc32n`, `sn74hc32`, `7432`

Doğrulama: Eksiksiz doğruluk tablosu (X/Z dahil), yayılma gecikmesi ve karma sinyal seviye testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74hc86` — 74HC86 dörtlü XOR

Takma adlar: `74hc86n`, `sn74hc86`, `7486`

Doğrulama: Eksiksiz doğruluk tablosu (X/Z dahil), yayılma gecikmesi ve karma sinyal seviye testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74hc74` — 74HC74 çift D flip-flop

Takma adlar: `74hc74n`, `sn74hc74`, `7474`

Doğrulama: 74HC74 işlev tablosu (eşzamansız kur/sil dahil) ve saat→çıkış gecikmesi testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- PRE ve CLR birlikte bırakıldığında durum belirsiz (X) olur. Yarı kararlılık (metastability) modellenmez; kurulum/tutma ihlalleri yalnızca uyarı olarak bildirilir.

### `74hc595` — 74HC595 kaydırmalı kaydedici

Takma adlar: `74hc595n`, `sn74hc595`, `595`

Doğrulama: Seri yükleme, tutucu, sıfırlama, çıkış etkinleştirme ve seri çıkış işlev testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- SRCLK ve RCLK aynı anda yükselirse tutucu, kaydırma sonrası içeriği alır (gerçek aygıtta bir saat önceki içerik alınır); iki saati birbirine bağlayan devrelerde çıkış bir saat erken görünür.

### `cd4017` — CD4017 onlu sayıcı

Takma adlar: `cd4017b`, `cd4017be`, `4017`, `hef4017`

Doğrulama: Sayma dizisi, sıfırlama, saat engelleme ve elde çıkışı işlev testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- CLK girişinin Schmitt tetikleyici histerezisi ayrıca modellenmez (karma analizde 0,3/0,7·VDD eşikleri kullanılır).

### `logic-and` — VE kapısı

Takma adlar: `gate-and`, `and-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-or` — VEYA kapısı

Takma adlar: `gate-or`, `or-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-not` — DEĞİL kapısı

Takma adlar: `gate-not`, `not-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-nand` — VE DEĞİL kapısı

Takma adlar: `gate-nand`, `nand-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-nor` — VEYA DEĞİL kapısı

Takma adlar: `gate-nor`, `nor-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-xor` — ÖZEL VEYA kapısı

Takma adlar: `gate-xor`, `xor-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-xnor` — ÖZEL VEYA DEĞİL kapısı

Takma adlar: `gate-xnor`, `xnor-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-buffer` — Tampon

Takma adlar: `gate-buffer`, `buffer-gate`

Doğrulama: Eksiksiz dört değerli doğruluk tablosu testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `d-flip-flop` — D flip-flop

Takma adlar: `dff`, `flip-flop-d`

Doğrulama: D flip-flop işlev tablosu ve zamanlama testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.
- pre ve clr etkin-düşüktür; bağlanmazlarsa pasif sayılırlar.

### `jk-flip-flop` — JK flip-flop

Takma adlar: `jkff`, `flip-flop-jk`

Doğrulama: JK flip-flop işlev tablosu (tut, kur, sil, değiştir) testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `binary-counter-4bit` — 4 bit ikili sayıcı

Takma adlar: `counter-4bit`, `binary-counter`

Doğrulama: Sayma dizisi, taşma, sıfırlama ve izin girişi testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.
- rst etkin-yüksek ve eşzamansızdır; rst ve en bağlanmazsa sırasıyla pasif ve etkin sayılır.

### `clock-source` — Saat kaynağı

Takma adlar: `digital-clock`, `logic-clock`

Doğrulama: Periyot, görev oranı ve başlangıç gecikmesi zamanlama testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.
- İdeal saat: seğirme (jitter) ve frekans kayması yoktur; periyot 1 ps çözünürlüğe yuvarlanır.

### `logic-input` — Mantık girişi / sayısal anahtar

Takma adlar: `logic-switch`, `digital-switch`, `logic-source`

Doğrulama: Seviye sürme ve zamanlanmış durum değişikliği testleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları bağlanmazsa çıkış seviyeleri üretilemez.

### `logic-pull-up` — Çekme direnci (yukarı, sayısal)

Doğrulama: Zayıf/güçlü sürücü çözümleme testleri

- Yalnızca saf sayısal analiz içindir: zayıf sürücü olarak modellenir. Karma sinyal analizinde gerçek bir direnç bileşeni kullanılmalıdır.

### `logic-pull-down` — Çekme direnci (aşağı, sayısal)

Doğrulama: Zayıf/güçlü sürücü çözümleme testleri

- Yalnızca saf sayısal analiz içindir: zayıf sürücü olarak modellenir. Karma sinyal analizinde gerçek bir direnç bileşeni kullanılmalıdır.

### `logic-probe` — Mantık sondası

Takma adlar: `digital-probe`, `logic-indicator`

Doğrulama: Mantık seviyesi okuma testleri

- Devreyi yüklemeyen ideal gözlem noktasıdır.

### `arduino-uno` — Arduino Uno R3

Takma adlar: `arduino-uno-r3`, `uno`, `uno-r3`

Doğrulama: Özgün AVR aygıt yazılımlarının yürütülmesi: çevrim-kesin G/Ç zamanlaması, Timer0 PWM, USART, ADC, INT0 kesmesi

- ATmega328P çekirdeği ve çevre birimleri avr8js ile emüle edilir: AVR komut kümesi, kesmeler, G/Ç (D0–D13, A0–A5), zamanlayıcı 0/1/2 (PWM), USART0 (bayt düzeyinde) ve ADC. EEPROM, SPI, I²C, gözetim zamanlayıcısı, uyku kipleri ve önyükleyici emüle EDİLMEZ.
- USART bayt düzeyindedir: gönderilen baytlar bileşen durumunda (serialOutput) raporlanır; D1 (TX) bacağında bit düzeyinde dalga biçimi üretilmez. Alınan baytlar "serialInput" durum alanıyla verilir.
- Giriş bacakları ve ADC, eşzamanlama aralığında (varsayılan 20 µs) örneklenir; çıkış kenarları çevrim hassasiyetindedir.
- Kart üzeri bileşenler (LED, kristal, USB–seri dönüştürücü, gerilim düzenleyiciler) modellenmez: USB beslemede 5V ve 3V3 bacakları ideal kaynak + küçük seri dirençtir; VIN girişi kullanılmaz.
- G/Ç elektriksel modeli basitleştirilmiştir (sabit çıkış direnci, ideal eşikler); koruma diyotları ve bacak başına akım sınırı (40 mA) modellenmez.

### `arduino-nano` — Arduino Nano (Classic)

Takma adlar: `arduino-nano-classic`, `nano`, `arduino-nano-v3`

Doğrulama: Özgün AVR aygıt yazılımlarının yürütülmesi: çevrim-kesin G/Ç zamanlaması, Timer0 PWM, USART, ADC, INT0 kesmesi

- ATmega328P çekirdeği ve çevre birimleri avr8js ile emüle edilir: AVR komut kümesi, kesmeler, G/Ç (D0–D13, A0–A5), zamanlayıcı 0/1/2 (PWM), USART0 (bayt düzeyinde) ve ADC. EEPROM, SPI, I²C, gözetim zamanlayıcısı, uyku kipleri ve önyükleyici emüle EDİLMEZ.
- USART bayt düzeyindedir: gönderilen baytlar bileşen durumunda (serialOutput) raporlanır; D1 (TX) bacağında bit düzeyinde dalga biçimi üretilmez. Alınan baytlar "serialInput" durum alanıyla verilir.
- Giriş bacakları ve ADC, eşzamanlama aralığında (varsayılan 20 µs) örneklenir; çıkış kenarları çevrim hassasiyetindedir.
- Kart üzeri bileşenler (LED, kristal, USB–seri dönüştürücü, gerilim düzenleyiciler) modellenmez: USB beslemede 5V ve 3V3 bacakları ideal kaynak + küçük seri dirençtir; VIN girişi kullanılmaz.
- G/Ç elektriksel modeli basitleştirilmiştir (sabit çıkış direnci, ideal eşikler); koruma diyotları ve bacak başına akım sınırı (40 mA) modellenmez.

