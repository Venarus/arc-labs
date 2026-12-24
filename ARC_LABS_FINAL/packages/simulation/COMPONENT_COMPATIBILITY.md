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

- Kayıtlı model: **504**
- Tam uygulanmış ve doğrulanmış: **23**
- Basitleştirilmiş ve doğrulanmış: **481**
- Deneysel: **0**
- Uygulanmadı (yalnızca kayıt arayüzü): **0**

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
| LM386 | `lm386` | Basitleştirilmiş ve doğrulanmış | davranışsal |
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
| `lm741` | maxSupplyVoltage = 36, minSupplyVoltage = 20 | Texas Instruments LM741 veri sayfası (SNOSC25D): LM741C için mutlak en yüksek besleme ±18 V (toplam 36 V; LM741 ve LM741A ±22 V), önerilen en düşük ±10 V |
| `lm358` | maxSupplyVoltage = 32, minSupplyVoltage = 3 | Texas Instruments LM358 veri sayfası (SLOS068): mutlak en yüksek besleme 32 V, önerilen 3–30 V |
| `lm324` | maxSupplyVoltage = 32, minSupplyVoltage = 3 | Texas Instruments LM324 veri sayfası (SLOS066): mutlak en yüksek besleme 32 V, önerilen 3–30 V |
| `lm393` | maxSupplyVoltage = 36, minSupplyVoltage = 2 | Texas Instruments LM393 veri sayfası: mutlak en yüksek besleme 36 V, önerilen 2–30 V |
| `comparator` | maxSupplyVoltage = 36, minSupplyVoltage = 2 | Genel karşılaştırıcı: LM393 hücresiyle aynı tipik değerler; sınırlar parçanın veri sayfasından verilmelidir |
| `lm339` | maxSupplyVoltage = 36, minSupplyVoltage = 2 | Texas Instruments LM339 veri sayfası: mutlak en yüksek besleme 36 V, önerilen 2–30 V |
| `ne555` | maxSupplyVoltage = 16, minSupplyVoltage = 4.5 | Texas Instruments NE555 veri sayfası: önerilen çalışma beslemesi 4,5–16 V |
| `ne556` | maxSupplyVoltage = 16, minSupplyVoltage = 4.5 | Texas Instruments NE555 veri sayfası: önerilen çalışma beslemesi 4,5–16 V |
| `uln2003a` | maxVoltage = 50 | Texas Instruments ULN2003A veri sayfası: en yüksek toplayıcı–yayıcı gerilimi 50 V, kanal başına en yüksek toplayıcı akımı 500 mA |
| `uln2803a` | maxVoltage = 50 | Texas Instruments ULN2003A veri sayfası: en yüksek toplayıcı–yayıcı gerilimi 50 V, kanal başına en yüksek toplayıcı akımı 500 mA |
| `l293d` | maxCurrent = 0.6, maxVoltage = 36 | TI SLRS008D §6.1: sürekli çıkış akımı ±600 mA (L293D), VCC1 ve VCC2 en çok 36 V, giriş gerilimi en çok 7 V |
| `l298` | maxCurrent = 2, maxVoltage = 46 | ST DS0218 Rev 5: DC çıkış akımı kanal başına 2 A (Tablo 1); V_S çalışma koşulu en çok 46 V (Tablo 4); V_SS en çok 7 V; algılama gerilimi −1 … 2,3 V |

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
| `mosfet-dual` | İkili MOSFET | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `bjt-dual` | İkili bipolar transistör | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `trigger-diac` | Tetikleme diyağı (DIAC) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `esd-array` | ESD koruma dizisi (yönlendirme diyotlu) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `led-bicolor` | İki renkli LED (3 bacaklı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `rgb-led-discrete` | RGB LED (6 bacaklı, bağımsız çipler) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `led-bar-10` | 10'lu LED çubuk gösterge | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `led-matrix-8x8` | 8×8 LED matris | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `seven-segment-4` | 4 haneli 7 segment gösterge (taramalı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `keypad-matrix` | Tuş takımı (4×4 / 4×3 matris) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `joystick` | Analog joystick modülü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `encoder-module` | Döner kodlayıcı modülü (KY-040) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `touch-switch` | Dokunmatik anahtar modülü (TTP223) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/discretes.test.ts` |
| `relay-module` | Röle modülü (optokuplörlü, 1–8 kanal) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `microphone` | Elektret mikrofon | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `stepper-bipolar` | Adım motoru (çift kutuplu, 2 fazlı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `transformer` | Transformatör | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `common-mode-choke` | Ortak mod bobini | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/discretes.test.ts` |
| `optocoupler-base` | Optokuplör (fotodiyot + transistör, taban ucu dışarıda) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `optocoupler-base-dual` | İkili optokuplör (fotodiyot + transistör) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `optocoupler-multi` | Çok kanallı optokuplör (1–4 kanal) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `optocoupler-ac` | AC girişli optokuplör (ters paralel iki LED) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `opto-gate` | Lojik çıkışlı optokuplör (açık kollektör) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `opto-gate-dual` | İkili lojik çıkışlı optokuplör | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `gate-driver-opto` | Yalıtımlı kapı sürücüsü (MOSFET/IGBT) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `opto-triac` | Triyak çıkışlı optokuplör | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `solid-state-relay` | Katı hal rölesi (DC giriş, AC çıkış) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `phototransistor` | Fototransistör | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/opto.test.ts` |
| `opamp` | İşlemsel yükselteç (genel) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts`, `tests/ac/ac.test.ts` |
| `lm741` | LM741 işlemsel yükselteç | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `lm358` | LM358 çift işlemsel yükselteç | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `lm324` | LM324 dörtlü işlemsel yükselteç | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `lm393` | LM393 çift karşılaştırıcı | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `comparator` | Karşılaştırıcı (tek, açık toplayıcı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts`, `tests/models/families.test.ts` |
| `lm339` | LM339 dörtlü karşılaştırıcı | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts`, `tests/models/families.test.ts` |
| `ne555` | NE555 zamanlayıcı | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts` |
| `ne556` | NE556 çift zamanlayıcı | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/ics.test.ts`, `tests/models/families.test.ts` |
| `instrumentation-amplifier` | Enstrümantasyon yükselteci (üç yükselteçli) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `shunt-reference` | Ayarlı şönt referans (TL431) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `hall-current-sensor` | Hall etkili akım sensörü (ACS712) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `current-shunt-amplifier` | Akım çıkışlı şönt yükselteci (INA169) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `analog-multiplier` | Analog çarpıcı (AD633) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `ota` | İşlemsel geçiş iletkenliği yükselteci (CA3080) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `ota-dual` | İkili OTA, doğrusallaştırma diyotlu ve tamponlu (LM13700) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `balanced-modulator` | Dengeli modülatör/demodülatör (MC1496) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `lm311` | Karşılaştırıcı, ayrık çıkış transistörlü (LM311) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `voltage-to-frequency` | Gerilim–frekans çevirici (LM331) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `led-bar-driver` | Nokta/çubuk LED sürücü (LM3914/15/16) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `tone-decoder` | Ton çözücü (LM567) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `icl8038` | Hassas dalga şekli üreteci (ICL8038) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `xr2206` | Monolitik işlev üreteci (XR2206) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `echo-processor` | Sayısal yankı yongası (PT2399) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/analog-specials.test.ts` |
| `lm386` | LM386 ses güç yükselteci | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/audio.test.ts` |
| `power-opamp` | Güç işlemsel yükselteci (LM1875, TDA2030, TDA2050) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/audio.test.ts` |
| `tda2003` | Araç radyosu ses yükselteci (TDA2003) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/audio.test.ts` |
| `tba820m` | Küçük ses güç yükselteci (TBA820M) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/audio.test.ts` |
| `tda2822m` | İki kanallı düşük gerilimli ses yükselteci (TDA2822M) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/audio.test.ts` |
| `tda7294` | 100 W ses yükselteci, susturma ve bekleme girişli (TDA7294) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/audio.test.ts` |
| `pam8403` | Süzgeçsiz D sınıfı stereo yükselteç (PAM8403) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/audio.test.ts` |
| `mcp3002` | 2 kanallı 10 bit SPI ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp3004` | 4 kanallı 10 bit SPI ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp3008` | 8 kanallı 10 bit SPI ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp3202` | 2 kanallı 12 bit SPI ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp3204` | 4 kanallı 12 bit SPI ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp3208` | 8 kanallı 12 bit SPI ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp3201` | Tek kanallı 12 bit SPI ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `adc0832` | İki kanallı 8 bit seri ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `tlc549` | Tek kanallı 8 bit seri ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `adc0804` | 8 bit paralel ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `adc0809` | 8 kanallı 8 bit paralel ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `ads1115` | 4 kanallı 16 bit I²C ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `ads1015` | 4 kanallı 12 bit I²C ADC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `pcf8591` | 4 kanallı 8 bit I²C ADC ve DAC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp4725` | 12 bit I²C DAC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp4921` | Tek çıkışlı 12 bit SPI DAC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp4922` | Çift çıkışlı 12 bit SPI DAC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `mcp4822` | Çift çıkışlı 12 bit SPI DAC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `tlc5615` | 10 bit seri DAC | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `dac0808` | 8 bit akım çıkışlı DAC | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/converters.test.ts` |
| `hx711` | 24 bit yük hücresi yükselteci | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `hx711-module` | HX711 yük hücresi modülü | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `ina219` | INA219 I²C akım ve güç ölçer | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `ina226` | INA226 I²C akım ve güç ölçer | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `ina219-module` | INA219 I²C akım ve güç ölçer modülü | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/converters.test.ts` |
| `photoresistor` | Fotodirenç (LDR) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `thermistor` | NTC termistör | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `lm35` | LM35 sıcaklık sensörü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `tmp36` | TMP36 sıcaklık sensörü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/sensors.test.ts` |
| `dc-motor` | DC motor (fırçalı) | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `buzzer` | Buzzer (aktif) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `relay` | Röle (SPDT) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `seven-segment` | Yedi parçalı gösterge | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `uln2003a` | ULN2003A Darlington dizisi | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `uln2803a` | ULN2803A Darlington dizisi (8 kanal) | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/outputs.test.ts` |
| `lab-power-supply` | Laboratuvar güç kaynağı (CV/CC) | instrument | Basitleştirilmiş ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/instruments/instruments.test.ts` |
| `bridge-rectifier` | Köprü doğrultucu | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `resistor-network-bussed` | Direnç ağı (ortak uçlu, 8 dirençli) | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `dip-switch-4` | DIP anahtar (4'lü) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `rotary-encoder` | Döner kodlayıcı (artımlı, butonlu) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `buzzer-passive` | Buzzer (pasif, piezo) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `thermistor-ptc` | PTC termistör | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `photodiode` | Fotodiyot | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `optocoupler` | Optokuplör (fototransistör çıkışlı) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `jfet-n` | JFET (N kanal) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `jfet-p` | JFET (P kanal) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `scr` | Tristör (SCR) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `triac` | Triyak | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `servo-motor` | Servo motor (konum denetimli) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `stepper-motor` | Adım motoru (tek kutuplu, 4 fazlı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `lcd-1602` | Karakter LCD 16×2 (HD44780) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/extended.test.ts` |
| `ultrasonic-hc-sr04` | Ultrasonik mesafe sensörü (tetik/yankı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `hall-sensor` | Hall etkili anahtar (açık kollektör) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `pir-sensor` | PIR hareket sensörü modülü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `ir-receiver` | Kızılötesi alıcı (kip çözücülü) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `soil-moisture-sensor` | Toprak nemi sensörü (analog çıkışlı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/extended.test.ts` |
| `multimeter` | Dijital multimetre | instrument | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/bench-instruments.test.ts` |
| `oscilloscope` | Osiloskop (2 kanal) | instrument | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/bench-instruments.test.ts` |
| `bench-function-generator` | Fonksiyon üreteci (tezgâh tipi) | instrument | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/bench-instruments.test.ts` |
| `light-comparator-module` | Işık sensörü modülü (LDR + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `line-sensor-module` | Çizgi izleme modülü (TCRT5000 + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `gas-sensor-module` | Gaz sensörü modülü (MQ serisi + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `flame-sensor-module` | Alev sensörü modülü (IR alıcı + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `thermistor-module` | Sıcaklık modülü (NTC + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `touch-module` | Metal dokunma modülü (KY-036) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `hall-comparator-module` | Doğrusal Hall modülü (49E + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `sound-module` | Ses sensörü modülü (mikrofon + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `soil-comparator-module` | Toprak nemi modülü (çatal prob + LM393) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `light-divider` | Işık sensörü kartı (LDR bölücü) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `thermistor-divider` | Sıcaklık kartı (NTC bölücü) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `linear-hall-sensor` | Doğrusal Hall algılayıcısı | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `water-level-sensor` | Su seviyesi sensörü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `ir-distance-sensor` | Kızılötesi uzaklık sensörü (10–80 cm) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `obstacle-sensor-module` | Engel algılama modülü (kızılötesi) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `hall-switch-module` | Hall anahtarı kartı (KY-003) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `hall-latch` | Kilitli Hall algılayıcısı (US1881) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `analog-accelerometer` | Üç eksenli analog ivmeölçer (ADXL335) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `force-resistor` | Kuvvete duyarlı direnç (FSR) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `load-cell` | Yük hücresi (tam köprü) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `zener-thermometer` | Zener türü sıcaklık algılayıcısı (LM335) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/modules.test.ts` |
| `microwave-motion-sensor` | Mikrodalga hareket algılayıcısı (RCWL-0516) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/modules.test.ts` |
| `dht11` | Nem ve sıcaklık algılayıcısı (DHT11) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/single-wire.test.ts` |
| `dht22` | Nem ve sıcaklık algılayıcısı (DHT22) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/single-wire.test.ts` |
| `ds18b20` | 1-Wire sıcaklık algılayıcısı (DS18B20) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/single-wire.test.ts` |
| `ir-remote-receiver` | Kızılötesi kumanda alıcısı (38 kHz) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/single-wire.test.ts` |
| `ds1621` | Sayısal termometre ve termostat (DS1621) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `lm75a` | Sayısal sıcaklık algılayıcısı (LM75A) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `mlx90614` | Temassız kızılötesi termometre (MLX90614) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `max6675` | K tipi termoçift çevirici (MAX6675) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `max31855` | K tipi termoçift çevirici (MAX31855) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `aht10` | Nem ve sıcaklık algılayıcısı (AHT10) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `htu21d` | Nem ve sıcaklık algılayıcısı (HTU21D) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `bmp280` | Basınç ve sıcaklık algılayıcısı (BMP280) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `bme280` | Nem, basınç ve sıcaklık algılayıcısı (BME280) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `bmp180` | Basınç ve sıcaklık algılayıcısı (BMP180) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `bme680` | Gaz, nem, basınç ve sıcaklık algılayıcısı (BME680) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `mpu6050` | 6 eksenli ivme ve dönü algılayıcısı (MPU-6050) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `mpu9250` | 9 eksenli ivme, dönü ve manyetik alan algılayıcısı (MPU-9250) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `adxl345` | 3 eksenli ivmeölçer (ADXL345) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `hmc5883l` | 3 eksenli manyetik alan algılayıcısı (HMC5883L) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `bh1750` | Ortam ışığı algılayıcısı (BH1750) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `tcs34725` | Renk algılayıcısı (TCS34725) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `vl53l0x` | Lazerli uzaklık algılayıcısı (VL53L0X) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `vl53l1x` | Lazerli uzaklık algılayıcısı (VL53L1X) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `max30102` | Nabız ve kan oksijeni algılayıcısı (MAX30102) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `ccs811` | Hava kalitesi algılayıcısı (CCS811) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/bus-sensors.test.ts` |
| `hc-05` | Bluetooth seri modülü (HC-05) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/serial-modules.test.ts` |
| `hc-06` | Bluetooth seri modülü (HC-06) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/serial-modules.test.ts` |
| `ftdi-basic` | USB - seri dönüştürücü (FT232RL kartı) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/serial-modules.test.ts` |
| `xbee` | XBee radyo modülü (S2C) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/serial-modules.test.ts` |
| `sim800l` | GSM/GPRS modülü (SIM800L) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/serial-modules.test.ts` |
| `neo-6m` | GPS modülü (NEO-6M) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/serial-modules.test.ts` |
| `dfplayer-mini` | MP3 çalar modülü (DFPlayer Mini) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/serial-modules.test.ts` |
| `rfm95w` | LoRa radyo modülü (RFM95W / SX1276) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/wireless.test.ts` |
| `rf-transmitter-433` | 433 MHz verici modülü (FS1000A) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/wireless.test.ts` |
| `rf-receiver-433` | 433 MHz alıcı modülü (XY-MK-5V) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/wireless.test.ts` |
| `rc522` | RFID kart okuyucu (RC522) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/wireless.test.ts` |
| `microsd-module` | microSD kart modülü | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/wireless.test.ts` |
| `max98357a` | I²S girişli D sınıfı yükselteç (MAX98357A) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/wireless.test.ts` |
| `ad9833` | Programlanabilir sinyal üreteci (AD9833) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/wireless.test.ts` |
| `logic-level-converter` | Çift yönlü seviye çevirici (4 kanal, BSS138) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/wireless.test.ts` |
| `txs0108e` | Çift yönlü seviye çevirici (TXS0108E) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/wireless.test.ts` |
| `linear-regulator` | Doğrusal gerilim düzenleyici (sabit çıkışlı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `adjustable-regulator` | Doğrusal gerilim düzenleyici (ayarlı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `negative-linear-regulator` | Negatif doğrusal gerilim düzenleyici (sabit çıkışlı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/negative-regulators.test.ts` |
| `negative-adjustable-regulator` | Negatif doğrusal gerilim düzenleyici (ayarlı) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/negative-regulators.test.ts` |
| `fuse` | Sigorta (eriyen telli) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `fuse-resettable` | Kendini onaran sigorta (PPTC) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `darlington-npn` | Darlington transistör (NPN) | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `darlington-pnp` | Darlington transistör (PNP) | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `igbt` | IGBT (N kanal) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `clamp-bidirectional` | Çift yönlü gerilim kırpıcı (TVS / varistör) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `crystal` | Kuvars kristali / rezonatör | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `speaker` | Hoparlör | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `analog-switch-quad` | Dörtlü iki yönlü analog anahtar (CD4066 / CD4016) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `analog-mux-8` | 8 kanallı analog çoklayıcı (CD4051) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `analog-mux-dual-4` | Çift 4 kanallı analog çoklayıcı (CD4052) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `analog-mux-triple-2` | Üçlü 2 kanallı analog çoklayıcı (CD4053) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `dip-switch-12` | DIP anahtar (en çok 12 konum) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `switch-dpdt` | Anahtar (DPDT) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `switch-dpst` | Anahtar (DPST) | analog | Basitleştirilmiş ve doğrulanmış | basitleştirilmiş eğitim modeli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `diode-dual` | Çift diyot (aynı kılıfta iki diyot) | analog | Basitleştirilmiş ve doğrulanmış | fiziksel parametreli | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `resistor-network-sip` | Direnç ağı (ortak uçlu, en çok 13 dirençli) | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `resistor-network-isolated` | Direnç dizisi (yalıtılmış, en çok 8 dirençli) | analog | Tam uygulanmış ve doğrulanmış | ideal | ✓ | ✓ | ✓ | — | `tests/models/families.test.ts` |
| `l293d` | L293D dörtlü yarım H köprü sürücüsü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/drivers.test.ts` |
| `l298` | L298 çift tam köprü sürücüsü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/drivers.test.ts` |
| `drv8833` | Çift H köprüsü (DRV8833) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `tb6612fng` | Çift motor sürücü (TB6612FNG) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `l9110s` | H köprüsü (L9110S) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `l9110s-module` | Çift motor sürücü modülü (L9110S) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `l298n-module` | Çift motor sürücü modülü (L298N) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `a4988` | Adım motoru sürücüsü (A4988) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `drv8825` | Adım motoru sürücüsü (DRV8825) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `irf520-module` | MOSFET anahtar modülü (IRF520) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/motor-drivers.test.ts` |
| `ir2101` | Üst/alt kapı sürücüsü (IR2101) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/gate-drivers.test.ts` |
| `ir2104` | Yarım köprü sürücüsü (IR2104) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/gate-drivers.test.ts` |
| `ir2110` | Üst/alt kapı sürücüsü (IR2110) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/gate-drivers.test.ts` |
| `ir2184` | Yarım köprü sürücüsü (IR2184) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/gate-drivers.test.ts` |
| `ir2153` | Osilatörlü yarım köprü sürücüsü (IR2153) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/gate-drivers.test.ts` |
| `tc4420` | Kapı sürücüsü (TC4420, 6 A) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/gate-drivers.test.ts` |
| `tc4427` | Kapı sürücüsü (TC4427, 2 × 1,5 A) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/gate-drivers.test.ts` |
| `dc-dc-module` | Ayarlı DC-DC dönüştürücü modülü | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/power-converters.test.ts` |
| `buck-regulator` | Düşürücü anahtarlamalı düzenleyici | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/power-converters.test.ts` |
| `boost-regulator` | Yükseltici anahtarlamalı düzenleyici | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/power-converters.test.ts` |
| `icl7660` | Yük pompalı gerilim çevirici (ICL7660) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/power-converters.test.ts` |
| `hlk-pm01` | Yalıtımlı AC-DC modülü (HLK-PM01) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/power-converters.test.ts` |
| `tl494` | PWM denetleyicisi (TL494) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/pwm-controllers.test.ts` |
| `sg3525a` | PWM denetleyicisi (SG3525A) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/pwm-controllers.test.ts` |
| `uc3842` | Akım denetimli PWM denetleyicisi (UC3842) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/pwm-controllers.test.ts` |
| `mc34063a` | Anahtarlamalı düzenleyici denetleyicisi (MC34063A) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/pwm-controllers.test.ts` |
| `viper22a` | Yüksek gerilimli anahtarlamalı düzenleyici (VIPer22A) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/pwm-controllers.test.ts` |
| `ltc4054` | Li-ion şarj denetleyicisi (LTC4054) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/chargers.test.ts` |
| `mcp73831` | Li-ion şarj denetleyicisi (MCP73831) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/chargers.test.ts` |
| `tp4056` | Li-ion şarj denetleyicisi (TP4056) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/chargers.test.ts` |
| `tp4056-module` | Korumalı Li-ion şarj modülü (TP4056 + DW01A) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/chargers.test.ts` |
| `dw01a` | Tek hücreli Li-ion koruma tümdevresi (DW01A) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/chargers.test.ts` |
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
| `logic-gate-array` | Kapı dizisi tümdevresi (74xx / CD4000 kapıları) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4013` | CD4013 çift D flip-flop (etkin-yüksek kur/sil) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x107` | 74x107 çift JK flip-flop (düşen kenar, silmeli) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x109` | 74x109 çift J-K̄ flip-flop (yükselen kenar, kur/sil) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x112` | 74x112 çift JK flip-flop (düşen kenar, kur/sil) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4027` | CD4027 çift JK flip-flop (etkin-yüksek kur/sil) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x174` | 74x174 altılı D flip-flop (ortak saat ve silme) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x175` | 74x175 dörtlü D flip-flop (tümleyen çıkışlı) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x273` | 74x273 sekizli D flip-flop (silmeli) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x374` | 74x374 / 74x574 sekizli D flip-flop (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x377` | 74x377 sekizli D flip-flop (saat etkinleştirmeli) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x373` | 74x373 / 74x573 sekizli saydam tutucu (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x259` | 74x259 adreslenebilir 8 bit tutucu | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4043` | CD4043 dörtlü R/S tutucu (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x173` | 74x173 4 bit D yazmacı (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x161` | 74x161 4 bit eşzamanlı ikili sayıcı (eşzamansız silme) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x163` | 74x163 4 bit eşzamanlı ikili sayıcı (eşzamanlı silme) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x191` | 74x191 4 bit yukarı/aşağı ikili sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x193` | 74x193 4 bit yukarı/aşağı sayıcı (çift saatli) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x390` | 74x390 çift onlu dalgalı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x393` | 74x393 çift 4 bit ikili dalgalı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x90` | 74x90 onlu sayıcı (2'ye ve 5'e bölücü) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x93` | 74x93 4 bit ikili sayıcı (2'ye ve 8'e bölücü) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4022` | CD4022 8 çıkışlı sayıcı / bölücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4020` | CD4020 14 katlı ikili dalgalı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4040` | CD4040 12 katlı ikili dalgalı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4024` | CD4024 7 katlı ikili dalgalı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4060` | CD4060 14 katlı ikili sayıcı ve osilatör | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4026` | CD4026 yedi parçalı çıkışlı onlu sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4033` | CD4033 yedi parçalı çıkışlı onlu sayıcı (sıfır karartmalı) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4029` | CD4029 ön ayarlı yukarı/aşağı sayıcı (ikili ya da onlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4510` | CD4510 ön ayarlı BCD yukarı/aşağı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4516` | CD4516 ön ayarlı ikili yukarı/aşağı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4518` | CD4518 çift onlu (BCD) yukarı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4520` | CD4520 çift ikili yukarı sayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x164` | 74x164 8 bit seri giriş / paralel çıkış kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x165` | 74x165 8 bit paralel giriş / seri çıkış kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x166` | 74x166 8 bit paralel yüklemeli kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x194` | 74x194 4 bit çift yönlü evrensel kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x195` | 74x195 4 bit paralel erişimli kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4094` | CD4094 8 katlı kaydır-ve-sakla yazmacı (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x594` | 74x594 8 bit kaydırmalı kaydedici (çıkış yazmaçlı) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x597` | 74x597 8 bit kaydırmalı kaydedici (giriş tutuculu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4015` | CD4015 çift 4 katlı kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4021` | CD4021 8 katlı paralel giriş / seri çıkış kaydırmalı kaydedici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x138` | 74x138 3'ten 8'e kod çözücü / seçici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x139` | 74x139 çift 2'den 4'e kod çözücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x154` | 74x154 4'ten 16'ya kod çözücü / seçici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4028` | CD4028 BCD'den onluya kod çözücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4514` | CD4514 4 bit tutuculu 4'ten 16'ya kod çözücü (etkin-yüksek) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4511` | CD4511 BCD'den yedi parçalıya tutucu / kod çözücü / sürücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x47` | 74x47 BCD'den yedi parçalıya kod çözücü / sürücü (açık toplayıcı) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x151` | 74x151 8 girişli veri seçici / çoklayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x251` | 74x251 8 girişli çoklayıcı (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x153` | 74x153 çift 4 girişli veri seçici / çoklayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x253` | 74x253 çift 4 girişli çoklayıcı (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x157` | 74x157 dörtlü 2 girişli veri seçici | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x158` | 74x158 dörtlü 2 girişli veri seçici (tümleyen çıkışlı) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x257` | 74x257 dörtlü 2 girişli çoklayıcı (üç durumlu) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x147` | 74x147 10'dan 4'e öncelikli kodlayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x148` | 74x148 8'den 3'e öncelikli kodlayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x283` | 74x283 4 bit ikili tam toplayıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x85` | 74x85 4 bit büyüklük karşılaştırıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x688` | 74x688 8 bit eşitlik karşılaştırıcı | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x125` | 74x125 dörtlü üç durumlu tampon (etkin-düşük) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x126` | 74x126 dörtlü üç durumlu tampon (etkin-yüksek) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x240` | 74x240 sekizli evirici tampon / hat sürücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x241` | 74x241 sekizli tampon (tümleyen etkinleştirmeli) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x244` | 74x244 sekizli tampon / hat sürücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x365` | 74x365 altılı tampon (ortak etkinleştirme) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x367` | 74x367 altılı tampon (4 + 2 bit etkinleştirme) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x540` | 74x540 sekizli evirici tampon (düz geçişli) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x541` | 74x541 sekizli tampon (düz geçişli) | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `74x245` | 74x245 sekizli çift yönlü veri yolu alıcı-vericisi | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4049` | CD4049 altılı evirici tampon / seviye dönüştürücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `cd4050` | CD4050 altılı tampon / seviye dönüştürücü | digital | Basitleştirilmiş ve doğrulanmış | davranışsal | — | — | — | ✓ | `tests/digital/logic-family.test.ts` |
| `eeprom-24c02` | I²C EEPROM (AT24C02C, 256 bayt) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eeprom-24c32` | I²C EEPROM (AT24C32, 4096 bayt) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eeprom-24lc256` | I²C EEPROM (24LC256, 32768 bayt) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eeprom-25lc256` | SPI EEPROM (25LC256, 32 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `sram-23lc1024` | SPI SRAM (23LC1024, 128 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `flash-w25q16` | SPI flaş bellek (W25Q16JV, 2 MB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `flash-w25q64` | SPI flaş bellek (W25Q64JV, 8 MB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eeprom-93lc46b` | Microwire EEPROM (93LC46B, 64 × 16 bit) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `sram-6116` | SRAM (6116, 2 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `sram-6264` | SRAM (6264, 8 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `sram-62256` | SRAM (62256, 32 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eeprom-28c64` | Paralel EEPROM (AT28C64B, 8 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eeprom-28c256` | Paralel EEPROM (AT28C256, 32 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eprom-27c64` | EPROM (27C64, 8 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eprom-27c256` | EPROM (27C256, 32 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `eprom-27c512` | EPROM (27C512, 64 KB) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/memories.test.ts` |
| `ds1307` | Gerçek zamanlı saat (DS1307) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/clocks.test.ts` |
| `ds1307-module` | Gerçek zamanlı saat modülü (DS1307 + AT24C32) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/clocks.test.ts` |
| `ds3231` | Sıcaklık denkleştirmeli gerçek zamanlı saat (DS3231) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/clocks.test.ts` |
| `ds3231-module` | Gerçek zamanlı saat modülü (DS3231 + AT24C32) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/clocks.test.ts` |
| `pcf8563` | Gerçek zamanlı saat (PCF8563) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/clocks.test.ts` |
| `ds1302` | Üç telli gerçek zamanlı saat (DS1302) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/clocks.test.ts` |
| `ds1302-module` | Gerçek zamanlı saat modülü (DS1302) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/clocks.test.ts` |
| `max232` | RS-232 düzey dönüştürücü (MAX232) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `max3232` | RS-232 düzey dönüştürücü (MAX3232) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `max485` | RS-485 alıcı-verici (MAX485) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `sn75176b` | RS-485 alıcı-verici (SN75176B) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `max3485` | RS-485 alıcı-verici (MAX3485) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `sp3485` | RS-485 alıcı-verici (SP3485) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `max485-module` | RS-485 modülü (MAX485) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `mcp2551` | CAN alıcı-verici (MCP2551) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `tja1050` | CAN alıcı-verici (TJA1050) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `sn65hvd230` | CAN alıcı-verici (SN65HVD230) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/links.test.ts` |
| `mcp2515` | CAN denetleyicisi (MCP2515) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/links.test.ts` |
| `mcp2515-can-module` | CAN modülü (MCP2515 + TJA1050) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/links.test.ts` |
| `ch340c` | USB - seri dönüştürücü (CH340C) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/links.test.ts` |
| `ch340g` | USB - seri dönüştürücü (CH340G) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/links.test.ts` |
| `ft232rl` | USB - seri dönüştürücü (FT232RL) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/links.test.ts` |
| `74hc123` | İkili yeniden tetiklenebilir tek atım (74HC123) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/timers-and-pots.test.ts` |
| `74ls123` | İkili yeniden tetiklenebilir tek atım (74LS123) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/timers-and-pots.test.ts` |
| `cd14538b` | İkili hassas tek atım (CD14538B) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/timers-and-pots.test.ts` |
| `cd4046b` | Faz kilitlemeli döngü (CD4046B) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/timers-and-pots.test.ts` |
| `cd4047b` | Kararsız / tek atımlı multivibratör (CD4047B) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/timers-and-pots.test.ts` |
| `cd4541b` | Programlanabilir zamanlayıcı (CD4541B) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/timers-and-pots.test.ts` |
| `mcp41010` | SPI sayısal potansiyometre (MCP41010, 10 kΩ, 256 basamak) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/timers-and-pots.test.ts` |
| `x9c103` | Yukarı/aşağı sayısal potansiyometre (X9C103, 10 kΩ, 100 basamak) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/timers-and-pots.test.ts` |
| `txb0104` | Yönü kendi bulan 4 kanallı seviye çevirici (TXB0104) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/timers-and-pots.test.ts` |
| `pcf8574` | I²C 8 bit giriş/çıkış genişletici (PCF8574) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `pcf8574a` | I²C 8 bit giriş/çıkış genişletici (PCF8574A) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `pcf8575` | I²C 16 bit giriş/çıkış genişletici (PCF8575) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `mcp23008` | I²C 8 bit giriş/çıkış genişletici (MCP23008) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `mcp23017` | I²C 16 bit giriş/çıkış genişletici (MCP23017) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `mcp23s17` | SPI 16 bit giriş/çıkış genişletici (MCP23S17) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `pca9685` | 16 kanallı I²C PWM sürücü (PCA9685) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `pca9685-module` | 16 kanallı servo sürücü kartı (PCA9685) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/port-expanders.test.ts` |
| `82c55a` | Programlanabilir çevre birimi arayüzü (82C55A) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/peripherals.test.ts` |
| `82c54` | Programlanabilir sayıcı / zamanlayıcı (82C54) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/peripherals.test.ts` |
| `ht12e` | Uzaktan kumanda kodlayıcı (HT12E) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/remote-codecs.test.ts` |
| `ht12d` | Uzaktan kumanda kod çözücü (HT12D) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/remote-codecs.test.ts` |
| `pt2262` | Uzaktan kumanda kodlayıcı (PT2262) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/remote-codecs.test.ts` |
| `pt2272-m4` | Uzaktan kumanda kod çözücü, anlık çıkışlı (PT2272-M4) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/remote-codecs.test.ts` |
| `mt8870` | Telefon tuş tonu çözücü (DTMF, MT8870) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/remote-codecs.test.ts` |
| `max7219` | 8 haneli LED gösterge sürücüsü (MAX7219) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/display-drivers.test.ts` |
| `max7219-digit-module` | 8 haneli 7 segment gösterge modülü (MAX7219) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/display-drivers.test.ts` |
| `max7219-matrix-module` | 8×8 LED matris modülü (MAX7219) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/display-drivers.test.ts` |
| `tm1637` | 6 haneli LED sürücü ve tuş tarayıcı (TM1637) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/display-drivers.test.ts` |
| `tm1637-module` | 4 haneli gösterge modülü (TM1637) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/display-drivers.test.ts` |
| `ws2811` | Adreslenebilir üç kanallı LED sürücü (WS2811) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/display-drivers.test.ts` |
| `ws2812b` | Adreslenebilir RGB LED (WS2812B / SK6812) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/display-drivers.test.ts` |
| `oled-ssd1306` | OLED ekran modülü 128×64 (SSD1306, I²C) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `oled-ssd1306-128x32` | OLED ekran modülü 128×32 (SSD1306, I²C) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `oled-sh1106` | OLED ekran modülü 128×64 (SH1106, I²C) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `oled-ssd1306-spi` | OLED ekran modülü 128×64 (SSD1306, SPI) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `tft-st7735-80x160` | Renkli TFT modülü 80×160 (ST7735, SPI) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `tft-st7735-128x160` | Renkli TFT modülü 128×160 (ST7735, SPI) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `tft-st7789-240x240` | Renkli TFT modülü 240×240 (ST7789, SPI) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `tft-ili9341` | Dokunmatik TFT modülü 240×320 (ILI9341, SPI) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `tft-ili9488` | Dokunmatik TFT modülü 320×480 (ILI9488, SPI) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `lcd-pcd8544` | Nokia 5110 grafik LCD modülü 84×48 (PCD8544) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `lcd-i2c-backpack` | I²C karakter LCD sırt kartı (PCF8574) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/graphic-displays.test.ts` |
| `multimeter-handheld` | El tipi multimetre (dört yuvalı) | instrument | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/lab-instruments.test.ts` |
| `oscilloscope-4-channel` | Osiloskop (2–4 kanal) | instrument | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/lab-instruments.test.ts` |
| `function-generator-2-channel` | Fonksiyon üreteci (iki kanal) | instrument | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/lab-instruments.test.ts` |
| `panel-meter` | İbreli panel ölçer (DC) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/lab-instruments.test.ts` |
| `panel-voltmeter` | Dijital panel voltmetre (3 telli) | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/lab-instruments.test.ts` |
| `logic-analyzer` | Mantık çözümleyici (8 kanal) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/models/lab-instruments.test.ts` |
| `usb-programmer` | USB programlayıcı kart | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/lab-instruments.test.ts` |
| `arduino-uno` | Arduino Uno R3 | microcontroller | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/mcu/mcu.test.ts`, `tests/sketch/boards.test.ts` |
| `arduino-nano` | Arduino Nano (Classic) | microcontroller | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/mcu/mcu.test.ts`, `tests/sketch/boards.test.ts` |
| `arduino-pro-mini` | Arduino Pro Mini (5 V, 16 MHz) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `arduino-mega-2560` | Arduino Mega 2560 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `arduino-leonardo` | Arduino Leonardo | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `arduino-micro` | Arduino Micro | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `pro-micro` | SparkFun Pro Micro (ATmega32U4) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `arduino-due` | Arduino Due (SAM3X8E) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `arduino-nano-every` | Arduino Nano Every (ATmega4809) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `arduino-nano-33` | Arduino Nano 33 ailesi (3,3 V) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `xiao-samd21` | Seeed XIAO SAMD21 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `xiao-rp2040` | Seeed XIAO RP2040 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `xiao-esp32c3` | Seeed XIAO ESP32-C3 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `esp32` | ESP32 geliştirme kartı | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `esp8266` | ESP8266 (NodeMCU, D1 mini) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `esp-12f` | ESP-12F (ESP8266 modülü) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `raspberry-pi-pico` | Raspberry Pi Pico (RP2040 / RP2350) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `raspberry-pi-pico-w` | Raspberry Pi Pico W | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-rp2040` | RP2040 (QFN-56) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `stm32-blue-pill` | STM32F103C8T6 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-stm32f4` | STM32F401 / F411 (48 bacak) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `stm32-black-pill` | STM32F411 Black Pill | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `stm32-nucleo-f401re` | STM32 Nucleo-F401RE | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-stm32f030` | STM32F030F4P6 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `raspberry-pi` | Raspberry Pi (40 uçlu başlık) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-atmega328` | ATmega48/88/168/328 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-atmega8` | ATmega8A | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-atmega32u4` | ATmega32U4 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-atmega1284` | ATmega644P / ATmega1284P | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-atmega32` | ATmega16A / ATmega32A | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-attiny85` | ATtiny25/45/85 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-attiny13` | ATtiny13A | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-attiny84` | ATtiny24/44/84 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-attiny2313` | ATtiny2313A | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-8051` | AT89C51 / AT89S52 (8051) | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-at89c2051` | AT89C2051 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-pic12` | PIC12F629 / 675 / 683 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-pic16f628` | PIC16F628A / PIC16F84A | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-pic16f690` | PIC16F690 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-pic-28` | PIC16F876A / 886, PIC18F2550 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-pic-40` | PIC16F877A / 887, PIC18F452 / 4520 / 4550 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-msp430g2` | MSP430G2452 / G2553 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-8085` | Intel 8085 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-z80` | Zilog Z80 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `mcu-65c02` | WDC 65C02 | mixed | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | ✓ | `tests/sketch/boards.test.ts` |
| `own-part` | Kullanıcının tanımladığı parça | analog | Basitleştirilmiş ve doğrulanmış | davranışsal | ✓ | ✓ | ✓ | — | `tests/models/own-part.test.ts` |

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

### `mosfet-dual` — İkili MOSFET

Takma adlar: `dual-mosfet`

Doğrulama: İletim direnci, gövde diyodu ve N/P kanal kutbu

- Her kanal bağımsız bir seviye 1 MOSFET ve gövde diyodudur; iletim direnci anma değerini |V_GS| = 10 V'ta tutturur, düşük kapı gerilimlerinde yaklaşıktır.
- Kapı kapasiteleri ve ısınma modellenmez: anahtarlama anlıktır.

### `bjt-dual` — İkili bipolar transistör

Takma adlar: `dual-transistor`

Doğrulama: Kollektör akımı h_FE·I_B ve NPN/PNP kutbu

- İki transistör birbirinden bağımsız Gummel–Poon (basitleştirilmiş) eklemleridir; eşleşme hatası ve ısıl bağ modellenmez.

### `trigger-diac` — Tetikleme diyağı (DIAC)

Takma adlar: `db3`, `db4`

Doğrulama: Kırılma gerilimi, geri düşme ve tutma akımı (gevşemeli osilatör)

- Simetrik iki durumlu anahtar: |V| kırılma gerilimini aşınca gerilim sabit bir miktar düşer, akım tutma akımının altına inince açılır. Asimetri ve sıcaklık etkisi modellenmez.

### `esd-array` — ESD koruma dizisi (yönlendirme diyotlu)

Takma adlar: `usblc6-2`, `srv05-4`, `tvs-array`

Doğrulama: Pozitif ve negatif darbede kenetleme gerilimi

- Her hat toprağa ve besleme rayına birer diyotla bağlıdır; ray bir zenerle kenetlenir. Hat kapasitesi (birkaç pF) ve darbe enerjisi sınırı modellenmez.

### `led-bicolor` — İki renkli LED (3 bacaklı)

Doğrulama: Her rengin akımı ve karışık renk

- LED'ler anma noktası verilen eklemlerdir; parlaklık = I / I_anma (0–1), taramalı kullanımda son 15 ms'nin ortalamasıdır.

### `rgb-led-discrete` — RGB LED (6 bacaklı, bağımsız çipler)

Takma adlar: `led-5050`, `rgb-led-6pin`

Doğrulama: Her çipin akımı ve bağımsızlığı

- LED'ler anma noktası verilen eklemlerdir; parlaklık = I / I_anma (0–1), taramalı kullanımda son 15 ms'nin ortalamasıdır.

### `led-bar-10` — 10'lu LED çubuk gösterge

Takma adlar: `led-bargraph`, `dc-10ewa`

Doğrulama: Segment akımları ve yanan segment sayısı

- LED'ler anma noktası verilen eklemlerdir; parlaklık = I / I_anma (0–1), taramalı kullanımda son 15 ms'nin ortalamasıdır.

### `led-matrix-8x8` — 8×8 LED matris

Takma adlar: `1588bs`, `1088as`, `led-matrix`

Doğrulama: Satır/sütun seçimi ve taramada ortalama parlaklık

- LED'ler anma noktası verilen eklemlerdir; parlaklık = I / I_anma (0–1), taramalı kullanımda son 15 ms'nin ortalamasıdır.
- Matris satır/sütun taramasıyla sürülmelidir; tarama frekansı düşükse gerçekte olduğu gibi titrer.

### `seven-segment-4` — 4 haneli 7 segment gösterge (taramalı)

Takma adlar: `3461as`, `3461bs`, `5461as`, `5461bs`, `seven-segment-4-digit`

Doğrulama: Hane seçimi, segment akımları ve taramada gösterilen sayı

- LED'ler anma noktası verilen eklemlerdir; parlaklık = I / I_anma (0–1), taramalı kullanımda son 15 ms'nin ortalamasıdır.
- Bütün hanelerin segmentleri paraleldir: farklı rakamlar için haneler sırayla taranmalıdır.

### `keypad-matrix` — Tuş takımı (4×4 / 4×3 matris)

Takma adlar: `keypad`, `keypad-4x4`, `keypad-4x3`

Doğrulama: Basılan tuşun yalnızca kendi satır ve sütununu birleştirmesi

- Aynı anda tek tuş basılabilir; kontak sıçraması modellenmez.

### `joystick` — Analog joystick modülü

Takma adlar: `ky-023`, `analog-joystick`

Doğrulama: Eksen gerilimi V_CC·(1 + konum)/2 ve buton

- İki doğrusal potansiyometre ve toprağa kapanan bir butondur; SW ucunda çekme direnci yoktur (mikrodenetleyicide INPUT_PULLUP kullanılmalıdır).

### `encoder-module` — Döner kodlayıcı modülü (KY-040)

Takma adlar: `ky-040-module`

Doğrulama: Bir çevrimde CLK/DT dizisi ve buton

- A ve B kontakları çeyrek çevrim kaymış ideal anahtarlardır; kontak sıçraması modellenmez.
- Modülün SW hattında çekme direnci yoktur (INPUT_PULLUP gerekir).

### `touch-switch` — Dokunmatik anahtar modülü (TTP223)

Takma adlar: `ttp223`

Doğrulama: Doğrudan ve kilitli kipte çıkış seviyesi

- Dokunma, kullanıcının verdiği açık/kapalı bir giriştir; kapasite ölçümü ve kendiliğinden kalibrasyon modellenmez.

### `relay-module` — Röle modülü (optokuplörlü, 1–8 kanal)

Takma adlar: `relay-module-1`, `relay-module-2`, `relay-module-4`, `relay-module-8`

Doğrulama: Giriş akımı, çekme/bırakma süreleri ve kontak konumu

- Giriş; 1 kΩ direnç, optokuplör LED'i ve gösterge LED'inin serisidir. Transistör ve serbest geçiş diyodu bobini JD-VCC'den sürer.
- Kontaklar SPDT'dir; ark, sıçrama ve kontak akım sınırı modellenmez.

### `microphone` — Elektret mikrofon

Takma adlar: `electret-microphone`, `cma-4544pf-w`

Doğrulama: Durgun akım ve ses genliği (dB SPL → A)

- Ses, seçilen frekansta saf bir tondur: i = I₀ + S·p·√2·sin(2πft). Frekans tepkisi, gürültü ve yönlülük modellenmez.
- JFET, V_DS yaklaşık 1 V'un altındayken akım kaynağı olmaktan çıkar.

### `stepper-bipolar` — Adım motoru (çift kutuplu, 2 fazlı)

Takma adlar: `nema17`, `nema23`, `17hs4401`

Doğrulama: Tam adım dizisinde açı = adım × 1,8° ve bobin akımı V/R

- İki faz bağımsız R–L sargısıdır; zıt EMK ve karşılıklı endüktans modellenmez.
- Rotor, iki faz akımının vektörünün açısına en kısa yoldan ve hız sınırıyla döner: mikro adım çalışır, yük torku ve rezonans yoktur.

### `transformer` — Transformatör

Takma adlar: `mains-transformer`, `signal-transformer`

Doğrulama: Boşta ve yükte gerilim oranı, orta uç simetrisi

- Çekirdek doğrusaldır: doyma, histerezis ve demir kaybı modellenmez. DC'de sargılar yalnızca dirençtir.
- Orta uç (ct) sekonderi iki eşit yarıya böler; bağlanmazsa sekonder tek sargıdır.

### `common-mode-choke` — Ortak mod bobini

Takma adlar: `cm-choke`

Doğrulama: Fark mod akımında kaçak, ortak modda tam endüktans

- Çekirdek doğrusaldır: doyma, histerezis ve demir kaybı modellenmez. DC'de sargılar yalnızca dirençtir.

### `optocoupler-base` — Optokuplör (fotodiyot + transistör, taban ucu dışarıda)

Takma adlar: `6n136`, `6n135`, `6n138`, `6n139`

Doğrulama: Doğrusal bölgede I_C = CTR·I_F, doymada V_OL ve çıkışın gecikmesi

- Çıkış transistörü, tabanına CTR/β ile orantılı fotoakım verilen NPN eklemidir: doğrusal bölgede I_C = CTR·I_F, yük sınırladığında doyar.
- CTR sabittir (LED akımına ve sıcaklığa bağlı değişmez); tepki süresi tek bir zaman sabitidir.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.

### `optocoupler-base-dual` — İkili optokuplör (fotodiyot + transistör)

Takma adlar: `hcpl-2531`, `hcpl-2530`

Doğrulama: Her kanalda I_C = CTR·I_F ve kanalların bağımsızlığı

- Çıkış transistörü, tabanına CTR/β ile orantılı fotoakım verilen NPN eklemidir: doğrusal bölgede I_C = CTR·I_F, yük sınırladığında doyar.
- CTR sabittir (LED akımına ve sıcaklığa bağlı değişmez); tepki süresi tek bir zaman sabitidir.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.

### `optocoupler-multi` — Çok kanallı optokuplör (1–4 kanal)

Takma adlar: `pc827`, `pc837`, `pc847`, `tlp521-2`, `tlp521-4`, `ltv-847`

Doğrulama: Kanal başına I_C = CTR·I_F ve kanalların bağımsızlığı

- Çıkış, tabanına CTR/β ile orantılı fotoakım verilen NPN transistördür: doğrusal bölgede I_C = CTR·I_F, yük sınırladığında doyar.
- CTR sabittir; anahtarlama süreleri modellenmez.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.
- Anot ya da katodu bağlanmamış kanal kurulmaz.

### `optocoupler-ac` — AC girişli optokuplör (ters paralel iki LED)

Takma adlar: `h11aa1`, `pc814`

Doğrulama: İki kutupta da I_C = CTR·|I_F|

- Çıkış, tabanına CTR/β ile orantılı fotoakım verilen NPN transistördür: doğrusal bölgede I_C = CTR·I_F, yük sınırladığında doyar.
- CTR sabittir; anahtarlama süreleri modellenmez.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.

### `opto-gate` — Lojik çıkışlı optokuplör (açık kollektör)

Takma adlar: `6n137`, `h11l1`, `hcpl-2601`

Doğrulama: LED eşik akımı, izin girişi, V_OL ve yayılma gecikmesi

- Çıkış açık kollektördür: besleme gerilimine bir çekme direnci gerekir. LED akımı eşiği aşınca çıkış toprağa çekilir (6N137 gibi evirici).
- Eşik akımı sabittir; çıkış geçişi doğrusal bir rampadır ve yükselme/düşme sürelerindeki asimetri modellenmez.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.

### `opto-gate-dual` — İkili lojik çıkışlı optokuplör

Takma adlar: `hcpl-2630`, `hcpl-2631`

Doğrulama: Kanal başına LED eşik akımı ve kanalların bağımsızlığı

- Çıkış açık kollektördür: besleme gerilimine bir çekme direnci gerekir. LED akımı eşiği aşınca çıkış toprağa çekilir (6N137 gibi evirici).
- Eşik akımı sabittir; çıkış geçişi doğrusal bir rampadır ve yükselme/düşme sürelerindeki asimetri modellenmez.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.

### `gate-driver-opto` — Yalıtımlı kapı sürücüsü (MOSFET/IGBT)

Takma adlar: `tlp250`, `hcpl-3120`, `a3120`

Doğrulama: LED ile çıkış seviyesi, düşük gerilim kilidi ve gecikme

- Çıkış, iç dirençli ve akım sınırlı iki yönlü bir sürücüdür; yüksek seviye beslemeden sabit bir düşümle ayrılır. Tepe akımı süreyle azalmaz.
- LED eşiği ve gecikme sabittir; ısınma modellenmez.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.

### `opto-triac` — Triyak çıkışlı optokuplör

Takma adlar: `moc3021`, `moc3041`, `moc3061`, `moc3063`

Doğrulama: Tetikleme akımı, sıfır geçiş koşulu ve akım sıfırında sönme

- Ana uçlar arası, eşik gerilimi ve seri direnci olan çift yönlü anahtardır. LED sönünce akım tutma akımının altına inene kadar iletim sürer.
- dv/dt ile kendiliğinden tetiklenme, kırılma gerilimi ve ısınma modellenmez.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.

### `solid-state-relay` — Katı hal rölesi (DC giriş, AC çıkış)

Takma adlar: `ssr`, `ssr-25da`, `ssr-40da`

Doğrulama: Giriş eşiği, sıfır geçişte açılma ve yük akımı

- Ana uçlar arası, eşik gerilimi ve seri direnci olan çift yönlü anahtardır. LED sönünce akım tutma akımının altına inene kadar iletim sürer.
- dv/dt ile kendiliğinden tetiklenme, kırılma gerilimi ve ısınma modellenmez.
- Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.
- Giriş, akım sınırlı bir LED devresidir. DC yükte röle bir kez iletime geçtikten sonra akım kesilmeden açılmaz (gerçek triyaklı röle gibi).

### `phototransistor` — Fototransistör

Takma adlar: `pt334`, `bpw85`, `tept5600`

Doğrulama: Etkin bölgede I_C = S·E ve yük direnciyle doyma

Gerekli çevresel girişler: `illuminanceLux` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Kollektör akımı aydınlıkla doğrusaldır ve V_CE küçükken doyar: I_C = (S·E + I_karanlık)·tanh(V_CE/V_sat). Spektral duyarlılık, açı ve tepki süresi modellenmez.
- Aydınlık şiddeti (lüks) çevresel giriştir. Ters gerilimde akım yok sayılır.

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
- LM358 ön ayarı (TI SLOS068, tipik): A₀ = 100 dB, GBW = 0,7 MHz, SR = 0,3 V/µs, çıkış V− + 20 mV ile V+ − 1,5 V arasında, kaynak/yutak sınırı 40/20 mA. Tek beslemede çıkışın toprağa kadar inebilmesi modellenir.

### `lm324` — LM324 dörtlü işlemsel yükselteç

Takma adlar: `lm324n`, `lm2902`

Doğrulama: Kapalı çevrim kazanç, bant genişliği, dönüş hızı ve doyma analitik çözümleri

- Davranışsal makro model: tek baskın kutup (GBW), dönüş hızı sınırı, raylara yumuşak çıkış kıskacı, çıkış direnci ve akım sınırı. Besleme akımı çıkış akımıyla tutarlıdır (kaynak akımı V+, yutak akımı V− bacağından).
- Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, ikinci kutup / faz payı, CMRR/PSRR, gürültü, giriş kapasitesi, sıcaklık kayması. Giriş ofseti ve kutuplama akımı yalnızca parametre verilirse uygulanır.
- Tam simetrik iki kararlı devrelerde (ör. ofsetsiz Schmitt tetikleyici) DC çözümü kararsız orta noktayı bulabilir.
- LM324 ön ayarı (TI SLOS066, tipik): GBW = 1,2 MHz, SR = 0,5 V/µs; kazanç ve çıkış sınırları LM358 hücresiyle aynıdır (dört yükselteç, ortak besleme).

### `lm393` — LM393 çift karşılaştırıcı

Takma adlar: `lm393n`, `lm393p`, `lm2903`

Doğrulama: Eşik karşılaştırma, açık toplayıcı seviye ve Schmitt tetikleyici eşikleri analitik çözümleri

- Davranışsal karşılaştırıcı modeli: yüksek kazançlı giriş katı + tek kutuplu iç düğüm + açık toplayıcı çıkış transistörü (V− bacağına). Çıkış yüksek seviyesi yalnızca dış çekme direnciyle oluşur.
- Modellenmeyenler: ortak mod giriş aralığı, giriş kutuplama akımı (parametre verilmezse), histerezis (yoktur), çıkış transistörü kırılması.
- LM393 ön ayarı (tipik): açık toplayıcı çıkış (dış çekme direnci GEREKİR), doyma ≈ 130 mV @ 4 mA (33 Ω; TI SLCS005), yutak sınırı ≈ 16 mA, kazanç 200 V/mV. Yanıt süresi tek kutuplu iç düğümle yaklaşık olarak modellenir.

### `comparator` — Karşılaştırıcı (tek, açık toplayıcı)

Takma adlar: `comparator-open-collector`

Doğrulama: Eşik karşılaştırma, açık toplayıcı seviye ve Schmitt tetikleyici eşikleri analitik çözümleri

- Davranışsal karşılaştırıcı modeli: yüksek kazançlı giriş katı + tek kutuplu iç düğüm + açık toplayıcı çıkış transistörü (V− bacağına). Çıkış yüksek seviyesi yalnızca dış çekme direnciyle oluşur.
- Modellenmeyenler: ortak mod giriş aralığı, giriş kutuplama akımı (parametre verilmezse), histerezis (yoktur), çıkış transistörü kırılması.
- LM393 ön ayarı (tipik): açık toplayıcı çıkış (dış çekme direnci GEREKİR), doyma ≈ 130 mV @ 4 mA (33 Ω; TI SLCS005), yutak sınırı ≈ 16 mA, kazanç 200 V/mV. Yanıt süresi tek kutuplu iç düğümle yaklaşık olarak modellenir.

### `lm339` — LM339 dörtlü karşılaştırıcı

Takma adlar: `lm339n`, `lm2901`, `lm239`

Doğrulama: Eşik karşılaştırma, açık toplayıcı seviye ve Schmitt tetikleyici eşikleri analitik çözümleri

- Davranışsal karşılaştırıcı modeli: yüksek kazançlı giriş katı + tek kutuplu iç düğüm + açık toplayıcı çıkış transistörü (V− bacağına). Çıkış yüksek seviyesi yalnızca dış çekme direnciyle oluşur.
- Modellenmeyenler: ortak mod giriş aralığı, giriş kutuplama akımı (parametre verilmezse), histerezis (yoktur), çıkış transistörü kırılması.
- LM393 ön ayarı (tipik): açık toplayıcı çıkış (dış çekme direnci GEREKİR), doyma ≈ 130 mV @ 4 mA (33 Ω; TI SLCS005), yutak sınırı ≈ 16 mA, kazanç 200 V/mV. Yanıt süresi tek kutuplu iç düğümle yaklaşık olarak modellenir.

### `ne555` — NE555 zamanlayıcı

Takma adlar: `555`, `lm555`, `ne555p`, `ne555n`, `timer-555`

Doğrulama: Kararsız (f = 1,44/((RA + 2·RB)·C)) ve tek atımlı (t = 1,1·R·C) analitik çözümleri

- Davranışsal model: ideal (gecikmesiz, ofsetsiz) eşik (2/3·VCC) ve tetik (1/3·VCC) karşılaştırıcıları, SR tutucu (tetik baskın), RESET, 5 kΩ–5 kΩ–5 kΩ bölücü (CTRL bacağı dışarıdan sürülebilir), doğrusal çıkış katı ve dirençli boşaltma transistörü. Eşik geçiş anları zaman adımı içinde konumlanır.
- Modellenmeyenler: karşılaştırıcı giriş akımları ve yayılma gecikmesi, çıkış katının akıma bağlı düşümü, besleme geçiş akımı darbeleri, sıcaklık kayması. Varsayılanlar çift kutuplu NE555 için tipik büyüklüklerdir (TI SLFS022).
- Kararsız (astable) bağlantıda kararlı DC çalışma noktası yoktur; bu durum uyarı olarak bildirilir.

### `ne556` — NE556 çift zamanlayıcı

Takma adlar: `556`, `lm556`, `ne556n`, `timer-556`

Doğrulama: İki hücrenin bağımsız kararsız çalışması: f = 1,44/((RA + 2·RB)·C) her hücre için ayrı ayrı

- Davranışsal model: ideal (gecikmesiz, ofsetsiz) eşik (2/3·VCC) ve tetik (1/3·VCC) karşılaştırıcıları, SR tutucu (tetik baskın), RESET, 5 kΩ–5 kΩ–5 kΩ bölücü (CTRL bacağı dışarıdan sürülebilir), doğrusal çıkış katı ve dirençli boşaltma transistörü. Eşik geçiş anları zaman adımı içinde konumlanır.
- Modellenmeyenler: karşılaştırıcı giriş akımları ve yayılma gecikmesi, çıkış katının akıma bağlı düşümü, besleme geçiş akımı darbeleri, sıcaklık kayması. Varsayılanlar çift kutuplu NE555 için tipik büyüklüklerdir (TI SLFS022).
- Kararsız (astable) bağlantıda kararlı DC çalışma noktası yoktur; bu durum uyarı olarak bildirilir.
- İki bağımsız 555 hücresi ortak beslemeyi paylaşır; hücreler arası etkileşim yoktur.

### `instrumentation-amplifier` — Enstrümantasyon yükselteci (üç yükselteçli)

Takma adlar: `ina`, `in-amp`, `ad620`, `ina128`

Doğrulama: Kazanç bağıntısı G = G_fark·(1 + 2·R_f/R_G), ortak kip bastırma ve REF kaydırması analitik çözümleri

- Davranışsal makro model: tek baskın kutup (GBW), dönüş hızı sınırı, raylara yumuşak çıkış kıskacı, çıkış direnci ve akım sınırı. Besleme akımı çıkış akımıyla tutarlıdır (kaynak akımı V+, yutak akımı V− bacağından).
- Modellenmeyenler: ortak mod giriş aralığı ve faz terslenmesi, ikinci kutup / faz payı, CMRR/PSRR, gürültü, giriş kapasitesi, sıcaklık kayması. Giriş ofseti ve kutuplama akımı yalnızca parametre verilirse uygulanır.
- Tam simetrik iki kararlı devrelerde (ör. ofsetsiz Schmitt tetikleyici) DC çözümü kararsız orta noktayı bulabilir.
- Üç özdeş işlemsel yükselteç ve ideal (tam eşlenmiş) dirençler: ortak kip bastırma oranı sonsuzdur. Giriş ortak kip aralığı, kazanca bağlı bant genişliği ve RG bacaklarındaki koruma devreleri üreticinin verdiği gibi modellenmez.
- REF bacağı çıkışın başvuru düzeyidir ve bağlanmalıdır; bağlanmazsa çıkış tanımsızdır.

### `shunt-reference` — Ayarlı şönt referans (TL431)

Takma adlar: `tl431`, `tl432`

Doğrulama: TI SLVS543: V_KA = V_ref(1 + R1/R2) + I_ref·R1, I_ref = 2 µA, dinamik iç direnç 0,2 Ω

- Referansın sıcaklık kayması ve gürültüsü yoktur; dinamik iç direnç 0,2 Ω sabittir.
- Kapasitif yükte kararsızlık (veri sayfasındaki kararlılık bölgeleri) benzetilmez.

### `hall-current-sensor` — Hall etkili akım sensörü (ACS712)

Takma adlar: `acs712`

Doğrulama: Allegro ACS712 veri sayfası: V_IOUT = V_CC/2 + S·I_P, R_F(INT) = 1,7 kΩ, iletken direnci 1,2 mΩ

- Çıkış gürültüsü, manyetik histerezis ve sıfır kayması benzetilmez.
- Bant genişliği FILTER ucundaki dahili 1,7 kΩ ve kondansatörle belirlenir (boşta 80 kHz).

### `current-shunt-amplifier` — Akım çıkışlı şönt yükselteci (INA169)

Takma adlar: `ina169`, `ina139`

Doğrulama: TI SBOS181: V_O = I_S·R_S·R_L·1000 µA/V; çıkış üst sınırı V+ − 0,7 V ve V_IN− − 0,6 V

- Yalnızca VIN+ > VIN− yönündeki akım ölçülür.
- Ortak mod hatası ve ofset gerilimi yoktur.

### `analog-multiplier` — Analog çarpıcı (AD633)

Takma adlar: `ad633`

Doğrulama: Analog Devices AD633: W = (X1 − X2)(Y1 − Y2)/10 V + Z, giriş direnci 10 MΩ, çıkış 30 mA kısa devre

- Doğrusallık hatası, ofset ve gürültü yoktur.
- Çıkış raylara 2 V yaklaşana kadar doğrusaldır.

### `ota` — İşlemsel geçiş iletkenliği yükselteci (CA3080)

Takma adlar: `ca3080`

Doğrulama: CA3080: g_m = I_ABC / 2V_T = 19,2·I_ABC (25 °C), en büyük çıkış akımı I_ABC

- Giriş kutuplama akımı, ofset ve gürültü yoktur; eğim ortam sıcaklığından bağımsızdır (V_T = 25,85 mV).
- Kutuplama girişi sabit gerilim düşümlü bir diyottur; akım dış dirençle sınırlanmalıdır.

### `ota-dual` — İkili OTA, doğrusallaştırma diyotlu ve tamponlu (LM13700)

Takma adlar: `lm13700`, `ne5517`

Doğrulama: TI SNOSBW2: g_m = 19,2·I_ABC, kutuplama girişi iki diyot (≈1,3 V), Darlington tampon çıkışı

- Giriş kutuplama akımı, ofset ve gürültü yoktur; eğim ortam sıcaklığından bağımsızdır (V_T = 25,85 mV).
- Kutuplama girişi sabit gerilim düşümlü bir diyottur; akım dış dirençle sınırlanmalıdır.

### `balanced-modulator` — Dengeli modülatör/demodülatör (MC1496)

Takma adlar: `mc1496`, `lm1496`

Doğrulama: ON Semiconductor MC1496 iç şeması (Gilbert hücresi); küçük işaret kazancı R_L/(R_E + 2r_e)

- Transistörler eşleniktir; taşıyıcı sızıntısı yalnızca dış kutuplama dengesizliğinden doğar.
- Transistör kapasiteleri (300 MHz bant genişliği) benzetilmez.

### `lm311` — Karşılaştırıcı, ayrık çıkış transistörlü (LM311)

Takma adlar: `lm211`, `lm111`

Doğrulama: TI SLCS007: IN+ < IN− iken çıkış transistörü iletir, yanıt 200 ns, STROBE ucundan akım çekilince çıkış kesilir

- Giriş ofseti ve kutuplama akımı yoktur; denge ucu ofset ayarı yapmaz.
- Çıkış transistörünün akım sınırı benzetilmez.

### `voltage-to-frequency` — Gerilim–frekans çevirici (LM331)

Takma adlar: `lm331`

Doğrulama: TI SNOSBI2: f = (V_IN/2,09)·(R_S/R_L)·1/(R_t·C_t), tek atım süresi 1,1·R_t·C_t, V_REF = 1,90 V

- Karşılaştırıcı gecikmesi 200 ns sabittir; doğrusallık hatası benzetilmez.

### `led-bar-driver` — Nokta/çubuk LED sürücü (LM3914/15/16)

Takma adlar: `lm3914`, `lm3915`, `lm3916`

Doğrulama: TI SNVS761/SNVS762: V_REF = 1,25 V, LED akımı = 10 × REF_OUT akımı, eşikler k/10 (LM3914) ve 3 dB (LM3915)

- Karşılaştırıcı ofsetleri yoktur; komşu kademeler arası geçiş 2 mV genişliktedir.
- Birden çok yonganın nokta kipinde zincirlenmesi (pin 9–11 bağlantısı) desteklenmez; çubuk kipinde zincir çalışır.

### `tone-decoder` — Ton çözücü (LM567)

Takma adlar: `lm567`, `ne567`

Doğrulama: TI SNOSBQ4: f0 = 1/(1,1·R1·C1), en büyük bant genişliği %14, algılama eşiği ≈ 20 mV_rms

- Kilitlenme aralığı döngünün kendisinden çıkar; veri sayfasındaki bant genişliği eğrisine yaklaşıktır.
- Harmonik ve alt harmonik kilitlenmeleri yalnızca kare dalga çarpımıyla oluştuğu ölçüde görülür.

### `icl8038` — Hassas dalga şekli üreteci (ICL8038)

Doğrulama: Renesas FN2864: t1 = R_A·C/0,66, t2 = R_A·R_B·C/(0,66(2R_A − R_B)), eşikler 1/3–2/3 V_S, sinüs genliği 0,22·V_S(pp)

- Sinüs biçimlendirici idealdir; SINE_ADJ uçları bozulmayı değiştirmez.
- Kare dalga çıkışı açık kollektördür: dış yukarı çekme direnci gerekir.

### `xr2206` — Monolitik işlev üreteci (XR2206)

Doğrulama: Exar XR2206: f = 1/(R·C), MO genliği 60 mV/kΩ (sinüs) ve 160 mV/kΩ (üçgen), FSK girişi 1 V/2 V eşikli

- Simetri uçları (SYMA1/2) dalga şeklini değiştirmez.
- Sinüs biçimi WAVEA1–WAVEA2 arasına yaklaşık 1 kΩ altı bir direnç bağlanınca seçilir; bozulma ayarı benzetilmez.

### `echo-processor` — Sayısal yankı yongası (PT2399)

Takma adlar: `pt2399`

Doğrulama: Princeton PT2399 gecikme tablosu: t_d ≈ 11,46·R6[kΩ] + 29,7 ms (R6 = 27,6 kΩ → 342 ms), REF = V_CC/2

- Delta modülatörünün saat gürültüsü yerine 10 bitlik nicemleme uygulanır; CLK_O durağandır.
- OP1/OP2 uçlarındaki dış kondansatörler yüktür, integratör zaman sabitini değiştirmez.

### `lm386` — LM386 ses güç yükselteci

Takma adlar: `lm386n`, `lm386n-1`, `lm386n-3`, `lm386m`

Doğrulama: TI SNAS545 iç şeması: kazanç 30 kΩ/(150 Ω + 1,35 kΩ) = 20; 1–8 arası kondansatörle 200, seri 1,2 kΩ ile 39 (veri sayfası 50 diye anar)

- Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.
- Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.
- Kazanç, veri sayfasındaki iç ağdan (150 Ω, 1,35 kΩ, 15 kΩ) ve 1–8 bacakları arasındaki dış ağdan hesaplanır; giriş transistörlerinin iç direnci ihmal edilir.

### `power-opamp` — Güç işlemsel yükselteci (LM1875, TDA2030, TDA2050)

Takma adlar: `lm1875`, `tda2030`, `tda2050`

Doğrulama: TI SNAS524 (LM1875), ST TDA2030/TDA2050: açık çevrim 90/80 dB, kapalı çevrim kazancı 1 + R1/R2

- Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.
- Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.

### `tda2003` — Araç radyosu ses yükselteci (TDA2003)

Doğrulama: ST TDA2003: durgun çıkış V_S/2, giriş direnci 70 kΩ, kapalı çevrim kazancı (R1 + R2)/R2, 3,5 A tepe akımı

- Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.
- Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.

### `tba820m` — Küçük ses güç yükselteci (TBA820M)

Doğrulama: ST TBA820M: kapalı çevrim kazancı 1 + 6 kΩ/R_f, giriş direnci 5 MΩ, durgun akım 4 mA

- Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.
- Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.
- BOOTSTRAP, FREQ_COMP ve RIPPLE_REJ uçları elektriksel olarak yüksek dirençlidir; bant genişliği sabittir.

### `tda2822m` — İki kanallı düşük gerilimli ses yükselteci (TDA2822M)

Doğrulama: ST TDA2822M: kapalı çevrim kazancı 39 dB, durgun çıkış ≈ V_CC/2, giriş direnci 100 kΩ, tepe akımı 1 A

- Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.
- Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.

### `tda7294` — 100 W ses yükselteci, susturma ve bekleme girişli (TDA7294)

Doğrulama: ST TDA7294: açık çevrim 80 dB, V_STBY ve V_MUTE < 1,5 V kapalı / > 3,5 V açık, giriş direnci 100 kΩ, tepe akımı 10 A

- Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.
- Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.
- Susturma ve bekleme geçişleri 1,5 V eşikte, 1 ms içinde olur; ara (kısmi susturma) bölgesi benzetilmez.

### `pam8403` — Süzgeçsiz D sınıfı stereo yükselteç (PAM8403)

Takma adlar: `class-d-stereo`

Doğrulama: Diodes Inc. PAM8403: kazanç 24 dB, köprü (BTL) çıkış, R_DS(on) 0,18 Ω, MUTE/SHDN alçakken susar

- Harmonik bozulma, gürültü, ısıl kapanma ve soğutucu hesabı benzetilmez.
- Çıkış, belgelenen en büyük salınım ve akım sınırında kırpılır.
- Çıkış anahtarlama dalgası (260 kHz PWM) yerine ortalama değer benzetilir; elektromanyetik girişim ve anahtarlama kaybı yoktur.

### `mcp3002` — 2 kanallı 10 bit SPI ADC

Doğrulama: Bilinen gerilimlerde kod: tek uçlu ve fark girişleri, Arduino programıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Örnek, ayar bitlerinin sonuncusunda alınır; en yüksek saat hızı denetlenmez.

### `mcp3004` — 4 kanallı 10 bit SPI ADC

Doğrulama: Bilinen gerilimlerde kod: tek uçlu ve fark girişleri, Arduino programıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Örnek, ayar bitlerinin sonuncusunda alınır; en yüksek saat hızı denetlenmez.

### `mcp3008` — 8 kanallı 10 bit SPI ADC

Doğrulama: Bilinen gerilimlerde kod: tek uçlu ve fark girişleri, Arduino programıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Örnek, ayar bitlerinin sonuncusunda alınır; en yüksek saat hızı denetlenmez.

### `mcp3202` — 2 kanallı 12 bit SPI ADC

Doğrulama: Bilinen gerilimlerde kod: tek uçlu ve fark girişleri, Arduino programıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Örnek, ayar bitlerinin sonuncusunda alınır; en yüksek saat hızı denetlenmez.

### `mcp3204` — 4 kanallı 12 bit SPI ADC

Doğrulama: Bilinen gerilimlerde kod: tek uçlu ve fark girişleri, Arduino programıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Örnek, ayar bitlerinin sonuncusunda alınır; en yüksek saat hızı denetlenmez.

### `mcp3208` — 8 kanallı 12 bit SPI ADC

Doğrulama: Bilinen gerilimlerde kod: tek uçlu ve fark girişleri, Arduino programıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Örnek, ayar bitlerinin sonuncusunda alınır; en yüksek saat hızı denetlenmez.

### `mcp3201` — Tek kanallı 12 bit SPI ADC

Doğrulama: Fark girişinin kodu ve ters sıralı ikinci kopya

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.

### `adc0832` — İki kanallı 8 bit seri ADC

Doğrulama: İki kanalın kodu ve ters sıralı ikinci kopya

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.

### `tlc549` — Tek kanallı 8 bit seri ADC

Takma adlar: `tlc548`

Doğrulama: İkinci okumada giriş geriliminin kodu

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Okunan bayt bir önceki dönüşümün sonucudur (gerçek yongadaki gibi); açılıştan sonraki ilk okuma 0 verir.

### `adc0804` — 8 bit paralel ADC

Takma adlar: `adc0803`, `adc0801`

Doğrulama: Tek dönüşüm ve kendi kendine çalışan bağlantıda kod

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- CLK IN / CLK R uçlarındaki RC salıngacı çözülmez: dönüşüm süresi parametreden gelir.
- Açılışta ~INTR düşük başlar; ~WR–~INTR bağlantısıyla kendi kendine çalışan devre dışarıdan tetik istemeden döner.

### `adc0809` — 8 kanallı 8 bit paralel ADC

Takma adlar: `adc0808`

Doğrulama: Adresle seçilen kanalın kodu, EOC süresi

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Dönüşüm, START düştükten sonraki 64 saat darbesinde biter; örnek o anda alınır.

### `ads1115` — 4 kanallı 16 bit I²C ADC

Doğrulama: Tek uçlu ve fark ölçümünde kod, Adafruit_ADS1X15 kitaplığıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Adres ADDR ucuyla seçilir (GND 0x48, VDD 0x49, SDA 0x4A, SCL 0x4B); açık bırakılırsa 0x48.

### `ads1015` — 4 kanallı 12 bit I²C ADC

Doğrulama: Tek uçlu ve fark ölçümünde kod, Adafruit_ADS1X15 kitaplığıyla okuma

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Adres ADDR ucuyla seçilir (GND 0x48, VDD 0x49, SDA 0x4A, SCL 0x4B); açık bırakılırsa 0x48.

### `pcf8591` — 4 kanallı 8 bit I²C ADC ve DAC

Doğrulama: Kanal kodları, kendiliğinden artan kanal ve AOUT gerilimi

- Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.
- Okunan ilk bayt bir önceki dönüşümün sonucudur (açılışta 0x80), gerçek yongadaki gibi.

### `mcp4725` — 12 bit I²C DAC

Doğrulama: Hızlı ve olağan yazmada çıkış gerilimi

- Çıkış 1 Ω dirençli ideal bir kaynaktır; yerleşme süresi 6 µs yerine anlıktır.
- EEPROM yazma süresi (25 ms) beklenmez.

### `mcp4921` — Tek çıkışlı 12 bit SPI DAC

Doğrulama: Kod, kazanç ve LDAC davranışına göre çıkış gerilimi

- Çıkış 1 Ω dirençli ideal bir kaynaktır, beslemeyle sınırlıdır; yerleşme süresi modellenmez.

### `mcp4922` — Çift çıkışlı 12 bit SPI DAC

Doğrulama: Kod, kazanç ve LDAC davranışına göre çıkış gerilimi

- Çıkış 1 Ω dirençli ideal bir kaynaktır, beslemeyle sınırlıdır; yerleşme süresi modellenmez.

### `mcp4822` — Çift çıkışlı 12 bit SPI DAC

Doğrulama: Kod, kazanç ve LDAC davranışına göre çıkış gerilimi

- Çıkış 1 Ω dirençli ideal bir kaynaktır, beslemeyle sınırlıdır; yerleşme süresi modellenmez.

### `tlc5615` — 10 bit seri DAC

Doğrulama: V_OUT = 2·V_REF·kod/1024

- Çıkış 1 Ω dirençli ideal bir kaynaktır, beslemeyle sınırlıdır; yerleşme süresi modellenmez.

### `dac0808` — 8 bit akım çıkışlı DAC

Takma adlar: `dac0800`, `mc1408`

Doğrulama: Kod ve referans akımına göre çıkış akımı

- Çıkış akımı I_REF·kod/256 olarak V_EE'ye çekilir; yerleşme süresi ve doğrusallık hatası modellenmez.

### `hx711` — 24 bit yük hücresi yükselteci

Doğrulama: Bilinen köprü geriliminde 24 bit değer, HX711 kitaplığıyla okuma

- Gürültü, sıfır kayması ve sıcaklık sürüklenmesi modellenmez; ilk dönüşümler gerçek yongadaki gibi yerleşme beklemez.
- Dönüşüm hızı RATE ucuyla 10 ya da 80 örnek/s seçilir.
- Dahili AVDD regülatörü (VSUP, BASE, VFB) çalıştırılmaz: AVDD ucuna besleme verilmelidir.

### `hx711-module` — HX711 yük hücresi modülü

Doğrulama: Yük hücresiyle birlikte 24 bit değer, HX711 kitaplığıyla okuma

- Gürültü, sıfır kayması ve sıcaklık sürüklenmesi modellenmez; ilk dönüşümler gerçek yongadaki gibi yerleşme beklemez.
- Dönüşüm hızı RATE ucuyla 10 ya da 80 örnek/s seçilir.
- Modülün RATE ucu kart üzerinde GND'dedir: 10 örnek/s.

### `ina219` — INA219 I²C akım ve güç ölçer

Doğrulama: Bilinen ölçü direnci geriliminde akım, gerilim ve güç yazmaçları

- Ölçüm, yazmaç okunduğu anda alınır; ortalama alma ve dönüşüm süresi modellenmez.
- Kazanç ve bara aralığı yazmaçları ölçüm sınırını belirler; eşik uyarısı (ALERT) üretilmez.

### `ina226` — INA226 I²C akım ve güç ölçer

Doğrulama: Bilinen ölçü direnci geriliminde akım, gerilim ve güç yazmaçları

- Ölçüm, yazmaç okunduğu anda alınır; ortalama alma ve dönüşüm süresi modellenmez.
- Kazanç ve bara aralığı yazmaçları ölçüm sınırını belirler; eşik uyarısı (ALERT) üretilmez.

### `ina219-module` — INA219 I²C akım ve güç ölçer modülü

Doğrulama: Bilinen ölçü direnci geriliminde akım, gerilim ve güç yazmaçları

- Ölçüm, yazmaç okunduğu anda alınır; ortalama alma ve dönüşüm süresi modellenmez.
- Kazanç ve bara aralığı yazmaçları ölçüm sınırını belirler; eşik uyarısı (ALERT) üretilmez.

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

Doğrulama: Kararlı durum hızı/akımı, sabit yük torku ve kilitli rotor, ikinci derece basamak yanıtının kapalı biçimli çözümü

- Doğrusal armatür modeli (R, L, zıt EMK) + tek eylemsizlikli mekanik denklem. Fırça gerilim düşümü, komütasyon dalgalanması, manyetik doyma ve sıcaklık etkileri modellenmez.
- Sabit yük ve sürtünme torku (T_yük + T_s)·tanh(ω / 1 rad/s) biçiminde yumuşatılmıştır: kilitli (yükü torkundan büyük) motor tam durmaz, birkaç rad/s'nin altında kalır; bu bölge "kilitli rotor" olarak bildirilir ve hız 0 gösterilir. Durma sürtünmesi ayrıca modellenmez.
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

### `uln2803a` — ULN2803A Darlington dizisi (8 kanal)

Takma adlar: `uln2803`, `uln2803an`, `uln2803apg`

Doğrulama: Giriş akımı, Darlington doyma gerilimi aralığı ve endüktif yükte serbest geçiş diyodu testleri

- Her kanal veri sayfası eşdeğer şemasındaki yapıyla kurulur: 2,7 kΩ giriş direnci, 7,2 kΩ ve 3 kΩ taban–yayıcı dirençleri, iki NPN transistör (Darlington) ve çıkıştan COM bacağına serbest geçiş diyodu.
- Transistörler genel Gummel–Poon parametreleriyle modellenir (üretici modeli değildir): doyma gerilimi ve akım kazancı yaklaşık değerlerdir; anahtarlama süreleri, kanal arası etkileşim ve ısıl sınırlar modellenmez.
- Yalnızca bağlı kanallar kurulur.

### `lab-power-supply` — Laboratuvar güç kaynağı (CV/CC)

Takma adlar: `power-supply`, `bench-power-supply`, `dc-power-supply`

Doğrulama: CV ve CC bölgeleri, geçiş noktası ve çıkış kapalı durumunun analitik çözümleri

- İdeal sabit gerilim / sabit akım karakteristiği (tamamlayıcılık koşulu). Çıkış kapasitesi, geçiş yanıtı, regülasyon hatası ve dalgalanma modellenmez.
- Sabit gerilim kipinde kaynak akım da yutabilir (ideal kaynak); gerçek tek çeyrekli kaynaklar akım yutmaz.

### `bridge-rectifier` — Köprü doğrultucu

Takma adlar: `db107`, `diode-bridge`, `rectifier-bridge`

Doğrulama: İki diyot düşümlü DC çıkış geriliminin diyot denkleminin sayısal çözümüyle karşılaştırması; tam dalga doğrultma

- Dört özdeş Shockley diyotu (seri dirençli, sabit değerli eklem kapasiteli). Ters kırılma ve ters toparlanma modellenmez.
- Diyot parametreleri (Vf, If) noktasından türetilir; belirli bir üreticinin eğrisi değildir. Eklem kapasitesi 1 A’lik köprüler için tipik bir büyüklüktür (25 pF): süzgeç kondansatörlü devrede dört diyot birden tıkadığında alternatif akım tarafının gerilimini bu kapasiteler belirler.

### `resistor-network-bussed` — Direnç ağı (ortak uçlu, 8 dirençli)

Takma adlar: `resistor-network`, `sip9-bussed`, `resistor-array-bussed`

Doğrulama: Ortak uçlu gerilim bölücü ve paralel eşdeğer direncin analitik çözümü

- Sekiz özdeş ideal direnç; tolerans, sıcaklık katsayısı ve dirençler arası eşleşme modellenmez.

### `dip-switch-4` — DIP anahtar (4'lü)

Takma adlar: `dip-switch`, `switch-dip-4`

Doğrulama: Her kontağın açık/kapalı durumunda bölücü geriliminin analitik çözümü

- Dört bağımsız SPST kontak: iki durumlu sabit direnç. Kontak sıçraması modellenmez.

### `rotary-encoder` — Döner kodlayıcı (artımlı, butonlu)

Takma adlar: `encoder`, `ec11`, `ky-040`

Doğrulama: Bir çevrim boyunca A/B kontak dizisinin (karesel Gray kodu) ve buton kontağının doğrulanması

- A ve B kontakları mil açısına göre çeyrek çevrim kaymış iki ideal anahtardır (karesel kodlama); dinlenme konumlarında iki kontak da açıktır. Kontak sıçraması ve mekanik tork modellenmez.
- Açı, bileşenin etkileşimli durumudur: mil 3D görünümde ya da parametre panelinden çevrilir.

### `buzzer-passive` — Buzzer (pasif, piezo)

Takma adlar: `passive-buzzer`, `piezo`, `piezo-buzzer`

Doğrulama: Kare dalga sürüşünde ölçülen frekans ve kapasitif yük akımının analitik karşılaştırması

- Elektriksel eşdeğer: seri direnç + kapasite (paralel kaçak dirençli). Mekanik rezonans dalı (RLC) ve ses basıncı modellenmez; DC gerilimle ses çıkmaz.
- Ses frekansı, uçlardaki gerilimin yükselen geçişlerinden ölçülür (son 50 ms'lik pencere); 20 Hz – 20 kHz dışındaki ya da en küçük tepe-tepe gerilimin altındaki işaret "ses yok" sayılır.

### `thermistor-ptc` — PTC termistör

Takma adlar: `ptc`, `posistor`

Doğrulama: Geçiş sıcaklığının altında ve üstünde direnç değerinin kapalı biçimli ifadeyle karşılaştırması

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- İki bölgeli model: geçiş sıcaklığının altında sabit R₂₅ (gerçek seramik PTC'de hafif negatif eğim vardır), üzerinde %/K eğimli üstel artış. Kendi kendine ısınma ve ısıl zaman sabiti modellenmez: sıcaklık çevresel giriştir.

### `photodiode` — Fotodiyot

Takma adlar: `bpw34`, `pin-photodiode`

Doğrulama: Ters kutuplamada ışık akımı ve açık devre geriliminin (n·V_T·ln(I_ph/I_s + 1)) analitik karşılaştırması

Gerekli çevresel girişler: `illuminanceLux` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Işık akımı aydınlıkla doğrusaldır (I = duyarlılık · E) ve eklem diyotuna paralel bir akım kaynağıdır. Spektral duyarlılık, eklem kapasitesi ve tepki süresi modellenmez.
- Aydınlık şiddeti (lüks) çevresel giriş olarak verilmelidir.

### `optocoupler` — Optokuplör (fototransistör çıkışlı)

Takma adlar: `pc817`, `4n35`, `opto-isolator`

Doğrulama: Doğrusal bölgede I_C = CTR·I_F ve doymada V_CE(sat) davranışının analitik karşılaştırması

- Giriş: seri dirençli LED eklemi. Çıkış: tabanı LED akımıyla orantılı (CTR / β) bir akımla sürülen NPN transistör; doğrusal bölgede I_C = CTR·I_F, yük sınırladığında transistör doyar.
- CTR'nin LED akımına ve sıcaklığa bağlılığı, anahtarlama süreleri ve giriş–çıkış kapasitesi modellenmez. Giriş ile çıkış arasında elektriksel yol yoktur (yalıtım).

### `jfet-n` — JFET (N kanal)

Takma adlar: `2n5457`, `njf`, `jfet`

Doğrulama: Doyma bölgesinde karesel yasa ve kendinden kutuplamalı çalışma noktasının analitik çözümü

- Shichman–Hodges karesel modeli: I_D = I_DSS·(1 − V_GS/V_P)²·(1 + λ·V_DS); kapı eklemleri ideal diyottur. Eklem kapasiteleri, sıcaklık bağımlılığı ve kırılma modellenmez.

### `jfet-p` — JFET (P kanal)

Takma adlar: `2n5460`, `pjf`

Doğrulama: Doyma bölgesinde karesel yasa ve kendinden kutuplamalı çalışma noktasının analitik çözümü

- Shichman–Hodges karesel modeli: I_D = I_DSS·(1 − V_GS/V_P)²·(1 + λ·V_DS); kapı eklemleri ideal diyottur. Eklem kapasiteleri, sıcaklık bağımlılığı ve kırılma modellenmez.

### `scr` — Tristör (SCR)

Takma adlar: `thyristor`, `bt151`

Doğrulama: Tetikleme, kilitlenme, tutma akımının altında sönme ve AC yük faz denetimi durum testleri

- Parçalı doğrusal kilitlenen anahtar: kapı akımı I_GT'yi aştığında ve ana uçlar ileri kutupluyken iletime geçer (V_T0 eşiği + eğim direnci), ana akım tutma akımının altına inince söner. Kapı–katot yolu seri dirençli diyot eklemidir.
- dv/dt ile kendiliğinden tetikleme, kırılma gerilimi (V_DRM), açılma/kapanma süreleri ve ters toparlanma modellenmez.

### `triac` — Triyak

Takma adlar: `bt136`

Doğrulama: Tetikleme, kilitlenme, tutma akımının altında sönme ve AC yük faz denetimi durum testleri

- Parçalı doğrusal kilitlenen anahtar: kapı akımı I_GT'yi aştığında ve ana uçlar ileri kutupluyken iletime geçer (V_T0 eşiği + eğim direnci), ana akım tutma akımının altına inince söner. Kapı–MT1 yolu seri dirençli diyot eklemidir.
- dv/dt ile kendiliğinden tetikleme, kırılma gerilimi (V_DRM), açılma/kapanma süreleri ve tetikleme çeyreklerine göre duyarlılık farkı modellenmez.

### `servo-motor` — Servo motor (konum denetimli)

Takma adlar: `servo`, `sg90`, `micro-servo`

Doğrulama: Darbe genişliği → açı eşlemesi, dönüş hızı ve besleme akımının analitik karşılaştırması

- Davranış modeli: işaret darbesinin genişliği ölçülür, [pulseMin, pulseMax] aralığı [angleMin, angleMax] açısına doğrusal eşlenir ve kol, besleme gerilimiyle orantılı sabit hızla hedefe döner. Yük torku, dişli boşluğu, aşma (overshoot) ve denetim döngüsü dinamiği modellenmez.
- Besleme akımı iki düzeylidir (boşta / hareket halinde, gerilimle orantılı iletkenlik); zorlanma (stall) akımı yoktur.
- Açı yalnızca geçici durum (zaman) ve canlı simülasyonda değişir; DC çalışma noktasında başlangıç açısı gösterilir.

### `stepper-motor` — Adım motoru (tek kutuplu, 4 fazlı)

Takma adlar: `stepper-unipolar`, `28byj-48`, `stepper`

Doğrulama: Tam ve yarım adım dizilerinde mil açısının adım sayısıyla, bobin akımının V/R ile karşılaştırması

- Dört faz bobini ortak uca bağlı seri R–L'dir; fazlar arası karşılıklı endüktans ve zıt EMK modellenmez.
- Rotor, faz akımlarının vektör toplamının elektriksel açısına en kısa yoldan döner (hız sınırlı). Yük torku, rezonans ve mikro adım doğruluğu modellenmez; alan 180° elektriksel açıdan fazla sıçrarsa adım kaçar.
- Fazlar elektriksel sırayla a, b, c, d'dir (28BYJ-48: mavi, pembe, sarı, turuncu). Açı yalnızca geçici durum ve canlı simülasyonda değişir.

### `lcd-1602` — Karakter LCD 16×2 (HD44780)

Takma adlar: `lcd-16x2`, `hd44780`, `character-lcd`

Doğrulama: 4 bit ve 8 bit başlatma dizileri, DDRAM adresleme, ekran kaydırma, özel karakter ve meşgul süresi işlev testleri

- HD44780 denetleyicisi davranışsal olarak modellenir: 8 ve 4 bit yazma arayüzü, komut kümesi, DDRAM/CGRAM, ekran kaydırma ve komut yürütme süreleri (meşgulken gelen yazma yok sayılır). Okuma işlemleri (meşgul bayrağı) yoktur: R/W ucu toprağa bağlı olmalıdır; bağlı değilse iç çekme nedeniyle yüksek okunur ve yazmalar kabul edilmez.
- Kontrast, VDD − V0 geriliminin eşiklerle doğrusal karşılaştırmasıdır; V0 bağlı değilse karakterler görünmez. Arka ışık seri dirençli tek LED'dir. LCD sıvı kristalinin tepki süresi ve görüş açısı modellenmez.
- Karakter ROM'unun yalnızca ASCII bölümü (0x20–0x7D) okunur metne çevrilir; diğer kodlar ve özel karakterler durum alanında kod olarak verilir.

### `ultrasonic-hc-sr04` — Ultrasonik mesafe sensörü (tetik/yankı)

Takma adlar: `hc-sr04`, `ultrasonic-sensor`

Doğrulama: Yankı darbesi genişliğinin 2·d/c ile, zaman aşımının parametreyle karşılaştırması

Gerekli çevresel girişler: `distanceM` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Davranış modeli: geçerli bir tetik darbesinden sonra yankı ucu 2·d/c süresince yükselir. Ses dalgasının yayılımı, hedefin açısı ve yüzeyi, sıcaklığın ses hızına etkisi ve ölçüm gürültüsü modellenmez.
- Mesafe çevresel giriştir (metre); ölçüm aralığının dışındaki mesafede yankı ucu zaman aşımı süresince yüksek kalır.

### `hall-sensor` — Hall etkili anahtar (açık kollektör)

Takma adlar: `a3144`, `hall-switch`

Doğrulama: Çalışma/bırakma noktaları arasındaki histerezis ve çekme dirençli çıkış geriliminin analitik karşılaştırması

Gerekli çevresel girişler: `magneticFieldT` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Tek kutuplu Hall anahtarı: alan B_OP'yi aşınca açık kollektör çıkış toprağa çeker, B_RP'nin altına inince bırakır (histerezis). Çıkış için dışarıdan çekme direnci gerekir. Tepki süresi ve sıcaklık kayması modellenmez.
- Manyetik akı yoğunluğu (tesla) çevresel giriştir.

### `pir-sensor` — PIR hareket sensörü modülü

Takma adlar: `hc-sr501`, `pir`

Doğrulama: Hareket durumuna göre çıkış seviyesinin ve yük altındaki gerilimin analitik karşılaştırması

- Davranış modeli: "hareket algılandı" durumu çıkışı 3,3 V'a, aksi durum 0 V'a sürer. Piroelektrik algılayıcı, Fresnel merceği, tutma süresi ve yeniden tetikleme ayarı modellenmez; hareket, bileşenin etkileşimli durumudur.

### `ir-receiver` — Kızılötesi alıcı (kip çözücülü)

Takma adlar: `tsop38238`, `vs1838b`, `ir-demodulator`

Doğrulama: Boşta ve etkin durumda çıkış geriliminin (iç çekme / çıkış direnci bölücüsü) analitik karşılaştırması

- Davranış modeli: taşıyıcı alınırken çıkış alçağa çekilir (etkin alçak), aksi halde iç çekme direnciyle beslemede kalır. Taşıyıcı frekansı süzgeci, otomatik kazanç denetimi ve kod çözme zamanlaması modellenmez; "işaret var" bilgisi bileşenin etkileşimli durumudur.

### `soil-moisture-sensor` — Toprak nemi sensörü (analog çıkışlı)

Takma adlar: `soil-moisture`, `capacitive-soil-sensor`

Doğrulama: Nem değerine göre çıkış geriliminin doğrusal ara değerle karşılaştırması

- Çıkış gerilimi nemle doğrusal değişir (kuru ve ıslak uç değerleri arasında). Gerçek kapasitif sensörün doğrusal olmayan eğrisi, toprak türü ve sıcaklık etkisi modellenmez; nem, bileşenin etkileşimli durumudur.

### `multimeter` — Dijital multimetre

Takma adlar: `dmm`, `digital-multimeter`, `bench-multimeter`

Doğrulama: Pil gerilimi, seri akım, direnç, diyot ileri gerilimi, etkin değer ve frekans okumalarının analitik karşılaştırması

- Alet devrenin bir parçasıdır: gerilim kiplerinde VΩ–COM arasında 10 MΩ, A–COM arasında her kipte 0,1 Ω şönt vardır; direnç, süreklilik ve diyot kiplerinde VΩ–COM arasına sınama kaynağı bağlanır (0,5 V / 1 kΩ ve 2,8 V / 2,2 kΩ).
- Ortalama, gerçek etkin değer ve frekans, geçici durum analizinde bir ölçüm penceresi (varsayılan 0,2 s) üzerinden hesaplanır; pencere dolana kadar o ana kadarki değer gösterilir. DC çalışma noktasında AC ve frekans okuması 0'dır.
- Otomatik kademe varsayılır (kademe hatası, sayım çözünürlüğü, doğruluk sınıfı yoktur). Sigorta atması modellenmez: aşırı akım yalnızca uyarı olarak bildirilir. Kapasite, sıcaklık ve transistör sınama kipleri yoktur.

### `oscilloscope` — Osiloskop (2 kanal)

Takma adlar: `scope`, `bench-oscilloscope`, `dso`

Doğrulama: Sinüs ve kare dalgada tepe-tepe, etkin değer, frekans ölçümleri ve ekran izinin analitik karşılaştırması

- Her kanal toprağa göre 1 MΩ giriş direncidir (giriş kapasitesi ve prob zayıflatması modellenmez); iki kanalın toprağı ortaktır.
- Yakalama: yükselen kenar tetiği, süpürme başına 120 nokta (10 bölme), kabul edilen zaman adımları arasında doğrusal ara değerleme. Tetik gelmezse serbest süpürme yapılır. Ön tetik belleği, tek atış kipi ve bant genişliği sınırı yoktur.
- İz yalnızca geçici durum ve canlı simülasyonda oluşur; DC çalışma noktasında kanalın seviyesinde düz çizgi gösterilir.

### `bench-function-generator` — Fonksiyon üreteci (tezgâh tipi)

Takma adlar: `function-generator-bench`, `fg-bench`

Doğrulama: Sinüs, kare ve üçgen dalganın tepe, etkin değer ve frekansının; 50 Ω yük bölücüsünün analitik karşılaştırması

- İdeal dalga biçimi kaynağı + sabit çıkış direnci (50 Ω): genlik yüksüz tepe değeridir, yük altında bölünür. Bozulma, frekans kararlılığı, bant genişliği ve çıkış akımı sınırı modellenmez.
- AC (frekans) taramasında giriş kaynağı olarak seçilebilir: tarama, dalga biçimi ve genlik ayarından bağımsız olarak birim genlikli küçük sinyalle yapılır; çıkış direnci (50 Ω) hesaba katılır.
- Frekans = kadran × kademe. Çıkış kapalıyken uçlar yüksek dirençle ayrılır. Dalga biçimi, frekans, genlik ya da ofset çalışırken değiştirilirse canlı simülasyon yeni değerlerle yeniden başlatılır.

### `light-comparator-module` — Işık sensörü modülü (LDR + LM393)

Takma adlar: `ldr-module`

Doğrulama: Bölücü gerilimi ve eşikte DO

Gerekli çevresel girişler: `illuminanceLux` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- Aydınlıkta AO düşer; ışık eşiği aşınca DO alçalır. AO'nun iç direnci 100 lx'teki değerinde sabit alınır.

### `line-sensor-module` — Çizgi izleme modülü (TCRT5000 + LM393)

Takma adlar: `tcrt5000-module`

Doğrulama: Beyaz ve siyah yüzeyde AO ile DO

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- Yansıtan yüzeyde AO düşer ve DO alçalır; siyah çizgide ikisi de yükselir. Uzaklığın etkisi yansıtma yüzdesinin içindedir.

### `gas-sensor-module` — Gaz sensörü modülü (MQ serisi + LM393)

Takma adlar: `mq-module`

Doğrulama: Veri sayfası eğrisinden hesaplanan bölücü gerilimi

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- Derişim arttıkça sensör direnci düşer, AO yükselir; eşik aşılınca DO alçalır. Eğri: ppm = a·(Rs/R0)^b (veri sayfası eğrisinin üs yasası uyarlaması).
- Isınma süresi, nem ve sıcaklık etkisi ile öteki gazlara duyarlılık modellenmez. R0 kalibre edilmemiş tipik bir değerdir.

### `flame-sensor-module` — Alev sensörü modülü (IR alıcı + LM393)

Takma adlar: `ky-026`

Doğrulama: Alev yokken ve varken AO ile DO

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- KY kartlarında işaret terstir: ölçülen değer büyüdükçe AO gerilimi düşer; eşik aşılınca DO yükselir.
- Alevin uzaklığı ve açısı ayrıca hesaplanmaz; etki yüzde olarak verilir.

### `thermistor-module` — Sıcaklık modülü (NTC + LM393)

Takma adlar: `ky-028`

Doğrulama: B denklemiyle hesaplanan bölücü gerilimi

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- KY kartlarında işaret terstir: ölçülen değer büyüdükçe AO gerilimi düşer; eşik aşılınca DO yükselir.
- AO'nun iç direnci 25 °C'deki değerinde sabit alınır; termistörün kendi ısınması yoktur.

### `touch-module` — Metal dokunma modülü (KY-036)

Takma adlar: `ky-036`

Doğrulama: Dokunulmazken ve dokunulurken AO ile DO

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- KY kartlarında işaret terstir: ölçülen değer büyüdükçe AO gerilimi düşer; eşik aşılınca DO yükselir.
- Gerçek kartta dokunma şebeke uğultusunu büyütür ve AO titreşir; model sabit bir seviye verir.

### `hall-comparator-module` — Doğrusal Hall modülü (49E + LM393)

Takma adlar: `ky-024`

Doğrulama: Alan sıfırken ve eşik aşılırken AO ile DO

Gerekli çevresel girişler: `magneticFieldT` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- KY kartlarında işaret terstir: ölçülen değer büyüdükçe AO gerilimi düşer; eşik aşılınca DO yükselir.
- Çıkış, artı kutupta (pozitif alan) düşer; ±%34 beslemede doyar.

### `sound-module` — Ses sensörü modülü (mikrofon + LM393)

Takma adlar: `ky-037`, `ky-038`

Doğrulama: Eşiğin altında ve üstünde ses düzeyi

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- KY kartlarında işaret terstir: ölçülen değer büyüdükçe AO gerilimi düşer; eşik aşılınca DO yükselir.
- Ses saf bir tondur; frekans tepkisi ve gürültü modellenmez. DO, sesin eşiği geçen her yarım dalgasında yükselir.

### `soil-comparator-module` — Toprak nemi modülü (çatal prob + LM393)

Takma adlar: `yl-38`, `fc-28`

Doğrulama: Kuru ve ıslak toprakta AO ile DO

- DO, LM393'ün 10 kΩ ile beslemeye çekilen açık kollektör çıkışıdır; eşik potansiyometresinin orta ucu beslemenin yüzdesi olarak verilir.
- Çatal, 10 kΩ ile beslemeye çekilen bir dirençtir: ıslandıkça AO düşer, eşiğin altında DO alçalır. Direnç nemle üstel değişir; elektroliz ve toprak türü modellenmez.

### `light-divider` — Işık sensörü kartı (LDR bölücü)

Takma adlar: `ky-018`

Doğrulama: Bölücü geriliminin LDR eğrisiyle karşılaştırması

Gerekli çevresel girişler: `illuminanceLux` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- LDR çıkış ile toprak arasındadır: aydınlıkta çıkış düşer. LDR'nin yavaş tepkisi modellenmez.

### `thermistor-divider` — Sıcaklık kartı (NTC bölücü)

Takma adlar: `ky-013`

Doğrulama: Bölücü geriliminin B denklemiyle karşılaştırması

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- NTC çıkış ile toprak arasındadır: ısındıkça çıkış düşer. Bazı kopyalarda + ve − yazıları terstir. Kendi ısınması modellenmez.

### `linear-hall-sensor` — Doğrusal Hall algılayıcısı

Takma adlar: `a1302`, `ss49e`, `ss495a`

Doğrulama: V = V_CC/2 + S·B

Gerekli çevresel girişler: `magneticFieldT` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Çıkış beslemeyle orantılıdır: alan sıfırken V_CC/2, artı kutupta yükselir. Sıcaklık kayması ve gürültü modellenmez.

### `water-level-sensor` — Su seviyesi sensörü

Doğrulama: Kuru ve dolu durumda çıkış gerilimi

- Eğri tipiktir ve başta diktir (ilk milimetreler çıkışın çoğunu oluşturur). Suyun iletkenliği gerçek değeri belirler; kartınızda ölçerek kalibre edin.

### `ir-distance-sensor` — Kızılötesi uzaklık sensörü (10–80 cm)

Takma adlar: `gp2y0a21yk0f`, `gp2y0a21`

Doğrulama: Veri sayfası eğrisinde 10, 20 ve 80 cm

Gerekli çevresel girişler: `distanceM` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Çıkış veri sayfasındaki 10–80 cm eğrisinin üs yasası uyarlamasıdır: d[cm] = 27,728·V^−1,2045. 7 cm'den yakında çıkış gerçekte olduğu gibi yeniden düşer (yaklaşık).
- 38 ms'lik ölçüm aralığı ve yüzeyin yansıtması modellenmez.

### `obstacle-sensor-module` — Engel algılama modülü (kızılötesi)

Takma adlar: `fc-51`

Doğrulama: Engel yakındayken ve uzaktayken çıkış

Gerekli çevresel girişler: `distanceM` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Engel ayarlanan uzaklıktan yakındaysa çıkış alçalır. Yüzeyin rengi ve ortam ışığı modellenmez.

### `hall-switch-module` — Hall anahtarı kartı (KY-003)

Takma adlar: `ky-003`

Doğrulama: Çalışma ve bırakma noktalarında çıkış

Gerekli çevresel girişler: `magneticFieldT` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Karttaki LED ve 680 Ω direnç çıkışı beslemeye çeker: algılama yokken çıkış, LED gerilimi kadar beslemenin altındadır.
- Akı yoğunluğu (tesla) çevresel giriştir; sıcaklık kayması modellenmez.

### `hall-latch` — Kilitli Hall algılayıcısı (US1881)

Takma adlar: `us1881`

Doğrulama: Çalışma ve bırakma noktalarında çıkış

Gerekli çevresel girişler: `magneticFieldT` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Kilitli anahtar: artı alan (güney kutbu) iletime geçirir, eksi alan bırakır; aradaki alanda durumunu korur. Çıkış için çekme direnci gerekir.
- Akı yoğunluğu (tesla) çevresel giriştir; sıcaklık kayması modellenmez.

### `analog-accelerometer` — Üç eksenli analog ivmeölçer (ADXL335)

Takma adlar: `adxl335`, `gy-61`

Doğrulama: V = 1,65 V + 0,3 V/g · a

- Karttaki 3,3 V regülatör nedeniyle çıkışlar 1,65 V çevresindedir: V = 1,65 + S·a. Bant genişliği kondansatörleri ve gürültü modellenmez.

### `force-resistor` — Kuvvete duyarlı direnç (FSR)

Takma adlar: `fsr402`, `fsr`

Doğrulama: Bilinen kuvvette direnç

- İletkenlik kuvvetle doğrusaldır: 12,5 N'a kadar 80 µS/N, üstünde 30 µS/N; 0,2 N'un altında açık devre (10 MΩ). Örnekler arası fark (±%25) ve histerezis modellenmez.

### `load-cell` — Yük hücresi (tam köprü)

Takma adlar: `yzc-131`

Doğrulama: V_çıkış = V_uyarma · S · yük/anma yükü

- Köprü tam dengelidir (sıfır kayması yok), doğrusaldır ve anma yükünün %150'sinde sınırlanır. Sünme ve sıcaklık kayması modellenmez.

### `zener-thermometer` — Zener türü sıcaklık algılayıcısı (LM335)

Takma adlar: `lm335`, `lm235`, `lm135`

Doğrulama: V = 10 mV/K · T(K)

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Uç gerilimi 10 mV/K · T(K) değerindedir; kutuplama akımı (0,4–5 mA) dışarıdan bir dirençle verilmelidir. ADJ ile ayar modellenmez.

### `microwave-motion-sensor` — Mikrodalga hareket algılayıcısı (RCWL-0516)

Takma adlar: `rcwl-0516`

Doğrulama: Hareketle yükselen 3,3 V çıkış ve tutma süresi

- Hareket, kullanıcının verdiği açık/kapalı bir giriştir. CDS ucu 0,7 V'un altına çekilirse algılama durur.
- 3V3 ucu 100 mA'e kadar kullanılabilen regülatör çıkışıdır; akım sınırı modellenmez.

### `dht11` — Nem ve sıcaklık algılayıcısı (DHT11)

Doğrulama: Veri sayfasındaki 40 bitlik çerçeve, sağlama ve zamanlama

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Başlatma darbesi en az 18 ms olmalıdır; örnekleme süresinden sık sorulursa önceki ölçüm yinelenir.
- Ölçüm 0…50 °C ve %20…90 aralığıyla sınırlanır, tam sayıya yuvarlanır; doğruluk hatası ve ısınma süresi modellenmez.

### `dht22` — Nem ve sıcaklık algılayıcısı (DHT22)

Takma adlar: `am2302`

Doğrulama: Veri sayfasındaki 40 bitlik çerçeve, sağlama ve zamanlama

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Başlatma darbesi en az 0.8 ms olmalıdır; örnekleme süresinden sık sorulursa önceki ölçüm yinelenir.
- Ölçüm -40…80 °C ve %0…100 aralığıyla sınırlanır; doğruluk hatası ve ısınma süresi modellenmez.

### `ds18b20` — 1-Wire sıcaklık algılayıcısı (DS18B20)

Takma adlar: `dallas-temperature`

Doğrulama: ROM ve not defteri CRC'leri, 85 °C açılış değeri, dönüşüm sonucu

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Parazit (iki telli) besleme modellenmez: VDD bağlı olmalıdır.
- Ölçüm hatası modellenmez; seri numarası bileşenin projedeki kimliğinden türetilir. Dönüşüm süresi veri sayfasındaki en uzun süredir (12 bitte 750 ms).

### `ir-remote-receiver` — Kızılötesi kumanda alıcısı (38 kHz)

Takma adlar: `tsop4838`, `ky-022`

Doğrulama: NEC çerçevesi: 9 ms + 4,5 ms başlık, 32 bit, yineleme kodu

- Sinyal, benzetimdeki 21 tuşlu NEC kumandasından gelir: çözülmüş çerçeve doğrudan çıkışa verilir. Devredeki bir kızılötesi LED'in ışığı algılanmaz.
- Tuş basılı kaldıkça 108 ms'de bir yineleme kodu gönderilir.

### `ds1621` — Sayısal termometre ve termostat (DS1621)

Doğrulama: Okunan sıcaklık, TH/TL ile TOUT histerezisi

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Yüksek çözünürlük sayaçları (A8h, A9h) 0,5 °C'lik değere göre üretilir.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `lm75a` — Sayısal sıcaklık algılayıcısı (LM75A)

Takma adlar: `lm75`

Doğrulama: 0,125 °C adım, OS eşiği ve histerezisi

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- OS çıkışı karşılaştırıcı kipinde çalışır; kesme kipi ve arıza kuyruğu modellenmez.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `mlx90614` — Temassız kızılötesi termometre (MLX90614)

Doğrulama: 0,02 K adım ve SMBus PEC baytı

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- PWM çıkış kipi, uyku kipi ve yayınımla (emissivity) düzeltme modellenmez.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `max6675` — K tipi termoçift çevirici (MAX6675)

Doğrulama: 16 bitlik çerçevede 0,25 °C adım

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- T+ ve T- bağlıysa gerilim 41,276 µV/°C doğrusal eğimle çevrilir; bağlı değilse uç sıcaklığı parametreden okunur.
- Açık termoçift biti üretilmez.

### `max31855` — K tipi termoçift çevirici (MAX31855)

Doğrulama: 32 bitlik çerçevede 0,25 °C adım

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- T+ ve T- bağlıysa gerilim 41,276 µV/°C doğrusal eğimle çevrilir; bağlı değilse uç sıcaklığı parametreden okunur.
- Arıza bitleri (kısa devre, açık uç) üretilmez.

### `aht10` — Nem ve sıcaklık algılayıcısı (AHT10)

Takma adlar: `aht20`

Doğrulama: 20 bitlik nem ve sıcaklık sözcükleri, 75 ms dönüşüm

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- AHT20'nin sağlama baytı (7. bayt) da gönderilir; AHT10 kitaplıkları onu okumaz.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `htu21d` — Nem ve sıcaklık algılayıcısı (HTU21D)

Takma adlar: `si7021`, `sht21`

Doğrulama: Veri sayfası dönüşüm formülleri ve CRC-8

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Bekletmeli okumada (E3h, E5h) saat hattı tutulmaz; sonuç hemen verilir. Beklemesiz okumada dönüşüm bitene kadar adres onaylanmaz.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `bmp280` — Basınç ve sıcaklık algılayıcısı (BMP280)

Doğrulama: Veri sayfası kalibrasyonu ve sıkıştırma formülleriyle sıcaklık, basınç ve nem

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Yalnızca I²C arabirimi modellenir; CSB alçaksa yonga yanıt vermez. SDO alçakken adres 0x76, yüksekken 0x77'dir.
- IIR süzgeci uygulanmaz.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `bme280` — Nem, basınç ve sıcaklık algılayıcısı (BME280)

Doğrulama: Veri sayfası kalibrasyonu ve sıkıştırma formülleriyle sıcaklık, basınç ve nem

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Yalnızca I²C arabirimi modellenir; CSB alçaksa yonga yanıt vermez. SDO alçakken adres 0x76, yüksekken 0x77'dir.
- IIR süzgeci uygulanmaz.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `bmp180` — Basınç ve sıcaklık algılayıcısı (BMP180)

Takma adlar: `bmp085`

Doğrulama: Veri sayfasındaki örnek kalibrasyonla sıcaklık ve basınç

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `bme680` — Gaz, nem, basınç ve sıcaklık algılayıcısı (BME680)

Takma adlar: `bme688`, `cjmcu-680`

Doğrulama: Bosch sürücüsünün formülleriyle sıcaklık, basınç, nem ve gaz direnci

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Isıtıcı sıcaklığı direnci değiştirmez; hava kalitesi dizini (BSEC) hesaplanmaz. SPI arabirimi modellenmez.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `mpu6050` — 6 eksenli ivme ve dönü algılayıcısı (MPU-6050)

Takma adlar: `mpu-6050`, `gy-521`

Doğrulama: Uyku biti, ölçek seçimi ve işaretli 16 bitlik ölçümler

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Hareket işlemcisi (DMP), öz sınama ve sayısal alçak geçiren süzgecin gecikmesi modellenmez. FIFO, etkinleştirilen algılayıcılarla dolmaz.
- Yardımcı I²C hattı (XDA, XCL) modellenmez.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `mpu9250` — 9 eksenli ivme, dönü ve manyetik alan algılayıcısı (MPU-9250)

Takma adlar: `mpu-9250`, `gy-9250`

Doğrulama: Uyku biti, ölçek seçimi ve işaretli 16 bitlik ölçümler

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Hareket işlemcisi (DMP), öz sınama ve sayısal alçak geçiren süzgecin gecikmesi modellenmez. FIFO, etkinleştirilen algılayıcılarla dolmaz.
- Manyetometreye (AK8963, 0x0C) köprü kipiyle ulaşılır; yonganın kendi I²C ana birimi ve SPI arabirimi modellenmez.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `adxl345` — 3 eksenli ivmeölçer (ADXL345)

Takma adlar: `gy-291`

Doğrulama: Ölçüm biti, ±2…±16 g ölçekleri ve küçük uçlu sözcükler

- Dokunma, serbest düşme ve hareketsizlik algılama ile FIFO modellenmez; kesme uçlarına yalnızca "veri hazır" yönlendirilir. SPI arabirimi modellenmez.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `hmc5883l` — 3 eksenli manyetik alan algılayıcısı (HMC5883L)

Takma adlar: `gy-271`

Doğrulama: Kazanç seçimi, X-Z-Y kayıt sırası ve "H43" kimliği

- Kart üzerinde QMC5883L bulunan sürümler farklı adres ve kayıt kullanır; bu model gerçek HMC5883L'dir (0x1E).
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `bh1750` — Ortam ışığı algılayıcısı (BH1750)

Takma adlar: `gy-302`

Doğrulama: lüks = okunan / 1,2 ve ölçüm süresi ayarı

Gerekli çevresel girişler: `illuminanceLux` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `tcs34725` — Renk algılayıcısı (TCS34725)

Doğrulama: Kimlik, kazanç ve toplama süresiyle ölçeklenen sayımlar

Gerekli çevresel girişler: `illuminanceLux` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Sayımlar aydınlanma ve yansıtmayla doğrusaldır: 1000 lx, %100 yansıtma, 1× kazanç ve 100 ms'de her kanal 2000 sayar. Beyaz LED açıkken (LED ucu yüksek) yüzeye 1000 lx eklenir.
- Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.

### `vl53l0x` — Lazerli uzaklık algılayıcısı (VL53L0X)

Doğrulama: Başlat, hazır bitini bekle, milimetre oku

Gerekli çevresel girişler: `distanceM` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Ölçüm başlatma, hazır biti ve uzaklık kayıtları modellenir; üretici sürücüsünün kalibrasyon ve ayar kayıtları yalnızca yazıldığı gibi geri okunur. Menzil 2 m'dir.
- Yansıtma oranı, ortam ışığı ve ölçüm sapması modellenmez.

### `vl53l1x` — Lazerli uzaklık algılayıcısı (VL53L1X)

Doğrulama: Başlat, hazır bitini bekle, milimetre oku

Gerekli çevresel girişler: `distanceM` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Ölçüm başlatma, hazır biti ve uzaklık kayıtları modellenir; üretici sürücüsünün kalibrasyon ve ayar kayıtları yalnızca yazıldığı gibi geri okunur. Menzil 4 m'dir.
- Yansıtma oranı, ortam ışığı ve ölçüm sapması modellenmez.

### `max30102` — Nabız ve kan oksijeni algılayıcısı (MAX30102)

Takma adlar: `max30105`, `max30100`

Doğrulama: FIFO işaretçileri, 18 bitlik örnekler, nabız periyodu

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Nabız dalgası sabit biçimlidir (keskin sistol tepesi ve çentik); doygunluk R = (110 − SpO₂)/25 bağıntısıyla kırmızı ve kızılötesi genliklerine dağıtılır. Tıbbi doğruluk taşımaz.
- Kesme ucu yalnızca "yeni örnek" (PPG_RDY) ve "FIFO neredeyse dolu" bayraklarını izler.

### `ccs811` — Hava kalitesi algılayıcısı (CCS811)

Takma adlar: `cjmcu-811`

Doğrulama: Uygulama kipine geçiş, veri hazır biti, eCO₂ ve TVOC sözcükleri

- Isınma süresi (20 dakika) ve taban çizgisi öğrenmesi modellenmez; ENV_DATA düzeltmesi uygulanmaz.
- WAKE ucu alçak olmadan yonga adresini onaylamaz.

### `hc-05` — Bluetooth seri modülü (HC-05)

Takma adlar: `bluetooth-hc05`

Doğrulama: Veri sayfasındaki AT komut yanıtları ve saydam veri aktarımı

- Radyo bağlantısı kurulmaz: karşı uç, uygulamadaki seri konsoldur. `linked` kapalıyken veri taşınmaz.
- AT kipi, açılışta EN/KEY yüksekse 38400 bit/s ile açılır; ad, parola, UART, rol ve sürüm komutları desteklenir. Ana (master) kipte tarama yapılmaz.

### `hc-06` — Bluetooth seri modülü (HC-06)

Takma adlar: `bluetooth-hc06`

Doğrulama: Veri sayfasındaki AT komut yanıtları ve saydam veri aktarımı

- Radyo bağlantısı kurulmaz: karşı uç, uygulamadaki seri konsoldur. `linked` kapalıyken veri taşınmaz.
- AT komutları yalnızca bağlantı yokken (`linked` kapalı) ve satır sonu olmadan alınır; komut 0,5 s sessizlikten sonra işlenir.

### `ftdi-basic` — USB - seri dönüştürücü (FT232RL kartı)

Doğrulama: 8N1 çerçeve zamanlaması ve iki yönlü bayt aktarımı

- USB sürücüsü ve numaralandırma modellenmez: bilgisayar tarafı, uygulamadaki seri konsoldur; hız ayarı `baudRate` ile seçilir.
- Akış denetimi girişleri okunmaz; DTR ve RTS terminal açıkmış gibi alçaktadır.

### `xbee` — XBee radyo modülü (S2C)

Takma adlar: `xbee-s2c`, `zigbee-module`

Doğrulama: İki modül arasında saydam aktarım, komut kipi yanıtları

- Saydam (transparent) kip modellenir: aynı PAN kimliğindeki bütün modüller veriyi alır; menzil, çakışma ve API kipi yoktur.
- Uygulamadaki seri konsol, ağdaki uzak bir modül gibi davranır. Analog ve sayısal örnekleme uçları kullanılmaz.

### `sim800l` — GSM/GPRS modülü (SIM800L)

Doğrulama: SIM800 AT komut kılavuzundaki yanıt biçimleri

- Şebeke yoktur: gönderilen SMS'ler ve aramalar seri konsolda görünür; konsola yazılan metin +905550000000 numarasından gelen SMS sayılır.
- SMS, arama, sinyal, şebeke kaydı ve kimlik komutları desteklenir; GPRS/HTTP komutları ERROR döner. Hız otomatik algılanmaz (`baudRate`).
- Verici sırasındaki 2 A'lik akım darbeleri modellenmez; gerçek devrede besleme buna göre seçilmelidir.

### `neo-6m` — GPS modülü (NEO-6M)

Takma adlar: `gps-module`

Doğrulama: NMEA 0183 cümle biçimi ve sağlaması

- Her saniye RMC, VTG, GGA, GSA ve GLL cümleleri gönderilir; UBX komutları ve ayar kaydı yoktur, soğuk başlatma süresi beklenmez.
- Saat, simülasyonun başında 1 Ocak 2025 12:00:00 UTC'dir.

### `dfplayer-mini` — MP3 çalar modülü (DFPlayer Mini)

Takma adlar: `mp3-player`

Doğrulama: Veri sayfasındaki 10 baytlık çerçeve, sağlama, BUSY ucu ve yanıtlar

- SD kart ve MP3 içeriği yoktur: çalan parça hoparlörde numarasına bağlı bir sinüs tonudur (1. parça 440 Hz, her parça bir tam ses yukarı).
- Yaygın komutlar (çal, durdur, sonraki, klasör, ses, tekrar, sorgular) desteklenir; ADKEY uçları ve USB okunmaz.

### `rfm95w` — LoRa radyo modülü (RFM95W / SX1276)

Takma adlar: `lora-sx1276`, `sx1276`, `ra-02`

Doğrulama: SX1276 yazmaç haritası ve havada kalma süresi bağıntısı

- LoRa kipi modellenir (yazmaçlar, FIFO, havada kalma süresi, TxDone/RxDone/CadDone); FSK/OOK kipi yoktur.
- Aynı frekans, yayılma katsayısı, bant genişliği ve eşleme sözcüğündeki modüller her paketi alır; menzil ve çakışma hesaplanmaz.

### `rf-transmitter-433` — 433 MHz verici modülü (FS1000A)

Takma adlar: `fs1000a`

Doğrulama: Verici ucundaki darbelerin alıcı çıkışında yinelenmesi

- Taşıyıcı dalga üretilmez: DATA ucu yüksekken verici açık sayılır. Aynı projedeki bütün 433 MHz alıcılar duyar.

### `rf-receiver-433` — 433 MHz alıcı modülü (XY-MK-5V)

Takma adlar: `xy-mk-5v`

Doğrulama: Verici ucundaki darbelerin alıcı çıkışında yinelenmesi

- Sinyal yokken gerçek alıcının çıkışındaki gürültü darbeleri üretilmez; çıkış alçak kalır.

### `rc522` — RFID kart okuyucu (RC522)

Takma adlar: `mfrc522`, `rfid-rc522`

Doğrulama: MFRC522 yazmaçları, ISO/IEC 14443-A seçim dizisi ve CRC_A

- Kart, 4 bayt kimlikli bir MIFARE Classic 1K'dır; anahtarları fabrika değeridir (FF FF FF FF FF FF) ve içeriği çalışma boyunca saklanır.
- Birden çok kart, kimlik çakışması ve 7 baytlık kimlikler modellenmez; SPI dışındaki arayüzler yoktur.

### `microsd-module` — microSD kart modülü

Takma adlar: `sd-card-module`

Doğrulama: SD Physical Layer Simplified Specification, SPI kipi komut ve yanıtları

- SPI blok düzeyi modellenir (CMD0, 8, 9, 10, 12, 13, 16, 17, 18, 24, 58, ACMD41); kart biçimlendirilmemiştir, dosya sistemi (SD.h) yoktur.
- Kart içeriği çalışma boyunca saklanır, sonraki çalışmada boş başlar.

### `max98357a` — I²S girişli D sınıfı yükselteç (MAX98357A)

Takma adlar: `i2s-amplifier`

Doğrulama: Veri sayfasındaki kazanç tablosu (9 dB boşta, 12 dB GND, 6 dB VDD) ve I²S bit düzeni

- Anahtarlamalı çıkış yerine ortalama çıkış gerilimi üretilir; örnekleme hızında basamaklı dalga elde edilir.
- Sol sözcük (LRC alçak) çalınır; SD ucu 0,16 V altında kapatır, 0,77–1,4 V arasında sağ kanal, boştayken iki kanalın ortalaması seçilir.

### `ad9833` — Programlanabilir sinyal üreteci (AD9833)

Takma adlar: `ad9833-module`

Doğrulama: \( f = M\,f_{MCLK}/2^{28} \) ve veri sayfasındaki çıkış düzeyleri

- Çıkış ideal bir sinüs, üçgen ya da kare dalgadır; 10 bit DAC basamakları ve saat sızıntısı modellenmez.
- Sinüs ve üçgen 38 mV – 638 mV arasındadır (200 Ω çıkış direnci), kare dalga beslemeye kadar çıkar.

### `logic-level-converter` — Çift yönlü seviye çevirici (4 kanal, BSS138)

Takma adlar: `bss138-level-shifter`

Doğrulama: İki yönde 3,3 V ↔ 5 V çevirme ve I²C aktarımı

- LV gerilimi HV'den yüksek olamaz. Kenar hızını hattın sığası ve 10 kΩ çekme direnci belirler; yaklaşık 400 kHz üstünde bozulur.

### `txs0108e` — Çift yönlü seviye çevirici (TXS0108E)

Takma adlar: `txs0108`

Doğrulama: İki yönde çevirme ve OE ile ayırma

- VCCA, VCCB'den yüksek olamaz. Kenar hızlandırıcı (one-shot) devreleri modellenmez; yükselen kenarı 10 kΩ çekme direnci ve hat sığası belirler.
- OE alçakken geçiş transistörleri ve çekme dirençleri kapanır.

### `linear-regulator` — Doğrusal gerilim düzenleyici (sabit çıkışlı)

Takma adlar: `voltage-regulator`, `voltage-regulator-7805`, `lm7805`, `7805`, `l7805`, `ldo`, `ams1117`, `ams1117-3.3`

Doğrulama: Düzenleme bölgesi, düşüm bölgesi (V_giriş − düşüm) ve giriş akımı = yük akımı + durgun akım analitik çözümleri

- Davranışsal model: V_çıkış = min(V_ayar, V_giriş − düşüm gerilimi), küçük bir çıkış direnciyle. Çıkış akımı giriş bacağından çekilir; durgun akım toprak (ya da ayar) bacağından akar.
- Modellenmeyenler: akım sınırı ve ısıl koruma (yalnızca verilen akım sınırı aşıldığında uyarı üretilir), hat ve yük düzenlemesinin frekansa bağımlılığı, gürültü, başlangıç davranışı, kararlılık için gereken kondansatörler.

### `adjustable-regulator` — Doğrusal gerilim düzenleyici (ayarlı)

Takma adlar: `lm317`, `lm317t`, `lm1117-adj`

Doğrulama: Bölücüyle ayarlanan çıkış gerilimi V_ref·(1 + R2/R1) + I_ayar·R2 ve düşüm bölgesi analitik çözümleri

- Davranışsal model: V_çıkış = min(V_ayar, V_giriş − düşüm gerilimi), küçük bir çıkış direnciyle. Çıkış akımı giriş bacağından çekilir; durgun akım toprak (ya da ayar) bacağından akar.
- Modellenmeyenler: akım sınırı ve ısıl koruma (yalnızca verilen akım sınırı aşıldığında uyarı üretilir), hat ve yük düzenlemesinin frekansa bağımlılığı, gürültü, başlangıç davranışı, kararlılık için gereken kondansatörler.
- Çıkış gerilimi dış bölücüyle belirlenir: V_çıkış = V_ref·(1 + R2/R1) + I_ayar·R2. En küçük yük akımı koşulu modellenmez.

### `negative-linear-regulator` — Negatif doğrusal gerilim düzenleyici (sabit çıkışlı)

Takma adlar: `l79xx`, `l7905`, `lm7905`, `mc7905`, `7905`, `l79l05`, `79l05`

Doğrulama: Düzenleme bölgesi (−|V_ayar| bölücüsü), düşüm bölgesi (V_giriş + düşüm), giriş akımı = yük akımı + durgun akım ve pozitif modelle ayna simetrisi analitik çözümleri

- Davranışsal model, pozitif düzenleyici modelinin aynası: V_çıkış = V_toprak − min(|V_ayar|, V_toprak − V_giriş − düşüm), küçük bir çıkış direnciyle. Yük akımı negatif giriş bacağına akar; durgun akım toprak (ya da ayar) bacağından girer.
- Modellenmeyenler: akım sınırı, kısa devre ve ısıl koruma (yalnızca verilen akım sınırı aşıldığında uyarı üretilir), hat düzenlemesi ve frekansa bağımlılığı, gürültü, başlangıç davranışı, kararlılık için gereken giriş/çıkış kondansatörleri.
- Çıkış direnci veri sayfasının yük düzenlemesi ÜST SINIRINDAN türetilmiştir (tipik değer verilmez): gerçek parça genellikle daha iyi düzenler.

### `negative-adjustable-regulator` — Negatif doğrusal gerilim düzenleyici (ayarlı)

Takma adlar: `lm337`, `lm337t`, `lm237`, `lm337-adj`

Doğrulama: Bölücüyle ayarlanan çıkış −V_ref·(1 + R2/R1) − I_ayar·R2 ve düşüm bölgesi analitik çözümleri

- Davranışsal model, pozitif düzenleyici modelinin aynası: V_çıkış = V_toprak − min(|V_ayar|, V_toprak − V_giriş − düşüm), küçük bir çıkış direnciyle. Yük akımı negatif giriş bacağına akar; durgun akım toprak (ya da ayar) bacağından girer.
- Modellenmeyenler: akım sınırı, kısa devre ve ısıl koruma (yalnızca verilen akım sınırı aşıldığında uyarı üretilir), hat düzenlemesi ve frekansa bağımlılığı, gürültü, başlangıç davranışı, kararlılık için gereken giriş/çıkış kondansatörleri.
- Çıkış direnci veri sayfasının yük düzenlemesi ÜST SINIRINDAN türetilmiştir (tipik değer verilmez): gerçek parça genellikle daha iyi düzenler.
- Çıkış gerilimi dış bölücüyle belirlenir: V_çıkış = −V_ref·(1 + R2/R1) − I_ayar·R2 (TI LM337 bağıntısı). Düzenleme için gereken en küçük yük akımı (tipik 2,5 mA) modellenmez.

### `fuse` — Sigorta (eriyen telli)

Takma adlar: `fuse-glass`, `fuse-fast`, `cartridge-fuse`

Doğrulama: Anma akımının altında iletim (gerilim bölücü), sürekli aşırı akımda açma ve I²t erime süresinin analitik çözümü

- Basitleştirilmiş I²t modeli: sigorta anma akımını süresiz taşır; fazla ısı ∫(i² − I_n²)dt erime değerine ulaşınca açar. DC çalışma noktasında (sürekli durum) akım blowFactor·I_n değerini aşıyorsa atmış sayılır.
- Gerçek sigortanın zaman–akım eğrisi (yavaş/hızlı tip), ark gerilimi, sıcaklığa bağlı direnç ve kesme kapasitesi modellenmez. Atan sigorta bu çalıştırma boyunca atmış kalır.

### `fuse-resettable` — Kendini onaran sigorta (PPTC)

Takma adlar: `polyfuse`, `ptc-fuse`, `pptc`

Doğrulama: Anma akımının altında iletim (gerilim bölücü), sürekli aşırı akımda açma ve I²t erime süresinin analitik çözümü

- Basitleştirilmiş model: tutma akımının altında düşük direnç; fazla ısı birikince yüksek dirence geçer, akım düşüp soğuyunca (zaman analizinde) yeniden iletir. DC çalışma noktasında açmış durum kalıcıdır.
- Gerçek PPTC elemanın sıcaklığa bağlı direnç eğrisi, açma süresinin ortam sıcaklığına bağımlılığı ve açtıktan sonraki direnç artışı modellenmez.

### `darlington-npn` — Darlington transistör (NPN)

Takma adlar: `tip120`, `bd679`, `npn-darlington`

Doğrulama: Toplam akım kazancı β₁·β₂ + β₁ + β₂ ve iki eklem düşümlü taban–yayıcı geriliminin Shockley çözümü

- İki özdeş Gummel–Poon transistörün Darlington bağlantısı: toplam kazanç ≈ β₁·β₂ + β₁ + β₂, taban–yayıcı gerilimi iki eklem düşümü, doyma gerilimi bir eklem düşümünden büyük.
- Transistörler genel parametrelerle modellenir (üretici modeli değildir); anahtarlama süreleri, iç serbest geçiş diyodu ve ısıl sınırlar modellenmez.

### `darlington-pnp` — Darlington transistör (PNP)

Takma adlar: `tip125`, `bd680`, `pnp-darlington`

Doğrulama: Toplam akım kazancı β₁·β₂ + β₁ + β₂ ve iki eklem düşümlü taban–yayıcı geriliminin Shockley çözümü

- İki özdeş Gummel–Poon transistörün Darlington bağlantısı: toplam kazanç ≈ β₁·β₂ + β₁ + β₂, taban–yayıcı gerilimi iki eklem düşümü, doyma gerilimi bir eklem düşümünden büyük.
- Transistörler genel parametrelerle modellenir (üretici modeli değildir); anahtarlama süreleri, iç serbest geçiş diyodu ve ısıl sınırlar modellenmez.

### `igbt` — IGBT (N kanal)

Takma adlar: `igbt-n`

Doğrulama: Anma noktasında doyma gerilimi ve eşik altında kesim analitik çözümleri

- MOSFET kapılı bir kanal ile seri bir eklem düşümü: kapı yalıtılmıştır, iletimde V_CE = eklem düşümü + kanal düşümü. Anma noktasında (I_C, V_GE) doyma gerilimi verilen değere eşittir.
- Kuyruk akımı, anahtarlama kayıpları, kilitlenme (latch-up), ters iletim (gövde diyodu yoktur) ve ısıl davranış modellenmez.

### `clamp-bidirectional` — Çift yönlü gerilim kırpıcı (TVS / varistör)

Takma adlar: `tvs-bidirectional`, `varistor`, `mov`, `diac`

Doğrulama: Kırılmanın altında açık devre, üstünde iki yönde simetrik kırpma geriliminin analitik sınırları

- Sırt sırta bağlı iki diyot: her yönde bir diyot ileri, diğeri ters kırılmada iletir; kırpma gerilimi ≈ kırılma gerilimi + bir ileri düşüm. Kırılmanın altında yalnızca kaçak akım akar.
- Darbe gücü, enerji soğurma sınırı, eklem kapasitesi ve (varistörde) üstel V–I eğrisinin ayrıntısı modellenmez.

### `crystal` — Kuvars kristali / rezonatör

Takma adlar: `crystal-16mhz`, `quartz-crystal`, `xtal`, `resonator`

Doğrulama: Seri rezonansta empedans = R₁ ve paralel rezonans frekansı f_s·√(1 + C₁/C₀) (AC taraması)

- Butterworth–Van Dyke eşdeğer devresi: seri R₁–L₁–C₁ kolu ve paralel C₀. L₁, seri rezonans frekansından hesaplanır.
- Yüksek Q nedeniyle zaman analizinde salınımın kurulması çok sayıda periyot ve periyodun küçük bir kesri kadar adım ister; osilatör devrelerinin başlaması bu yüzden pratikte izlenemeyebilir. Frekans taramasında (AC) rezonans doğru görünür. Harmonik (overtone) kipler, sürüş seviyesi ve yaşlanma modellenmez.

### `speaker` — Hoparlör

Takma adlar: `loudspeaker`, `speaker-8ohm`

Doğrulama: DC direnç ve R–L zaman sabiti L/R analitik çözümleri

- Ses bobininin elektriksel modeli: seri direnç ve endüktans. Verilen güç P = I²·R olarak raporlanır.
- Mekanik rezonans, hareket empedansı ve ses basıncı modellenmez; sesin frekansı uç geriliminin yükselen geçişlerinden ölçülür.

### `analog-switch-quad` — Dörtlü iki yönlü analog anahtar (CD4066 / CD4016)

Takma adlar: `cd4066`, `cd4016`, `74hc4066`, `4066`, `4016`

Doğrulama: İletimde R_on ile gerilim bölücü, kesimde açık devre; dört anahtarın bağımsızlığı

- Her anahtar iki yönlü bir dirençtir: iletimde R_on, kesimde kaçak direnci. Denetim girişleri besleme aralığının %30 / %70 eşikleriyle (histerezisli) okunur; anahtar durumu çözümden sonra güncellenir (zaman analizinde bir adım gecikmeli).
- R_on'un sinyal gerilimine ve beslemeye bağımlılığı, anahtarlama süreleri, yük enjeksiyonu, kanal kapasiteleri ve sinyalin besleme aralığı dışına çıkması (koruma diyotları) modellenmez. Beslenmeyen tümdevrede tüm anahtarlar açıktır; boşta bırakılan denetim girişi büyük bir dirençle toprağa çekilmiş sayılır.

### `analog-mux-8` — 8 kanallı analog çoklayıcı (CD4051)

Takma adlar: `cd4051`, `74hc4051`, `4051`

Doğrulama: Sekiz adresin her birinde yalnızca seçilen kanalın iletimi; engelleme girişi

- Her anahtar iki yönlü bir dirençtir: iletimde R_on, kesimde kaçak direnci. Denetim girişleri besleme aralığının %30 / %70 eşikleriyle (histerezisli) okunur; anahtar durumu çözümden sonra güncellenir (zaman analizinde bir adım gecikmeli).
- R_on'un sinyal gerilimine ve beslemeye bağımlılığı, anahtarlama süreleri, yük enjeksiyonu, kanal kapasiteleri ve sinyalin besleme aralığı dışına çıkması (koruma diyotları) modellenmez. Beslenmeyen tümdevrede tüm anahtarlar açıktır; boşta bırakılan denetim girişi büyük bir dirençle toprağa çekilmiş sayılır.

### `analog-mux-dual-4` — Çift 4 kanallı analog çoklayıcı (CD4052)

Takma adlar: `cd4052`, `74hc4052`, `4052`

Doğrulama: Dört adresin her birinde iki bölümde seçilen kanalın iletimi; engelleme girişi

- Her anahtar iki yönlü bir dirençtir: iletimde R_on, kesimde kaçak direnci. Denetim girişleri besleme aralığının %30 / %70 eşikleriyle (histerezisli) okunur; anahtar durumu çözümden sonra güncellenir (zaman analizinde bir adım gecikmeli).
- R_on'un sinyal gerilimine ve beslemeye bağımlılığı, anahtarlama süreleri, yük enjeksiyonu, kanal kapasiteleri ve sinyalin besleme aralığı dışına çıkması (koruma diyotları) modellenmez. Beslenmeyen tümdevrede tüm anahtarlar açıktır; boşta bırakılan denetim girişi büyük bir dirençle toprağa çekilmiş sayılır.

### `analog-mux-triple-2` — Üçlü 2 kanallı analog çoklayıcı (CD4053)

Takma adlar: `cd4053`, `74hc4053`, `4053`

Doğrulama: Her bölümde seçme girişine göre iki kanaldan birinin iletimi; engelleme girişi

- Her anahtar iki yönlü bir dirençtir: iletimde R_on, kesimde kaçak direnci. Denetim girişleri besleme aralığının %30 / %70 eşikleriyle (histerezisli) okunur; anahtar durumu çözümden sonra güncellenir (zaman analizinde bir adım gecikmeli).
- R_on'un sinyal gerilimine ve beslemeye bağımlılığı, anahtarlama süreleri, yük enjeksiyonu, kanal kapasiteleri ve sinyalin besleme aralığı dışına çıkması (koruma diyotları) modellenmez. Beslenmeyen tümdevrede tüm anahtarlar açıktır; boşta bırakılan denetim girişi büyük bir dirençle toprağa çekilmiş sayılır.

### `dip-switch-12` — DIP anahtar (en çok 12 konum)

Takma adlar: `dip-switch-n`, `dip-switch-8`, `dip-switch-10`

Doğrulama: Her kontağın açık/kapalı durumunda bölücü geriliminin analitik çözümü ve kontakların bağımsızlığı

- Her kontak iki durumlu sabit dirençtir (varsayılan 10 mΩ kapalı, 1 GΩ açık). Kontak sıçraması, ark ve mekanik gecikme modellenmez.

### `switch-dpdt` — Anahtar (DPDT)

Takma adlar: `toggle-switch-dpdt`, `slide-switch-dpdt`

Doğrulama: İki konumda her kutbun ortak ucunun doğru tarafa bağlandığının bölücü çözümü

- Her kontak iki durumlu sabit dirençtir (varsayılan 10 mΩ kapalı, 1 GΩ açık). Kontak sıçraması, ark ve mekanik gecikme modellenmez.

### `switch-dpst` — Anahtar (DPST)

Takma adlar: `rocker-switch-dpst`

Doğrulama: Açık ve kapalı durumda iki kutbun bölücü çözümü

- Her kontak iki durumlu sabit dirençtir (varsayılan 10 mΩ kapalı, 1 GΩ açık). Kontak sıçraması, ark ve mekanik gecikme modellenmez.

### `diode-dual` — Çift diyot (aynı kılıfta iki diyot)

Takma adlar: `dual-diode`, `bat54`, `bav99`

Doğrulama: Anma noktasında ileri gerilim, ters yönde kesim ve iki diyodun bağımsızlığı

- İki özdeş Shockley eklemi; doyma akımı anma noktasından (V_F, I_F) türetilir. Ters kırılma, eklem kapasitesi ve ters toparlanma modellenmez; iki diyot arasında ısıl etkileşim yoktur.

### `resistor-network-sip` — Direnç ağı (ortak uçlu, en çok 13 dirençli)

Takma adlar: `sip-resistor-network`, `resistor-network-13`

Doğrulama: Ortak uçlu gerilim bölücü ve paralel eşdeğer direncin analitik çözümü

- Özdeş ideal dirençler; tolerans, sıcaklık katsayısı ve dirençler arası eşleşme modellenmez.

### `resistor-network-isolated` — Direnç dizisi (yalıtılmış, en çok 8 dirençli)

Takma adlar: `resistor-array`, `resistor-array-isolated`

Doğrulama: Her direncin bağımsız gerilim bölücü çözümü

- Özdeş ideal dirençler; tolerans, sıcaklık katsayısı ve dirençler arası eşleşme modellenmez.

### `l293d` — L293D dörtlü yarım H köprü sürücüsü

Takma adlar: `l293dne`, `l293dn`, `l293d-dip16`

Doğrulama: İşlev tablosu, test akımında V_OH / V_OL, kenetleme diyodu (endüktif yük), durgun besleme akımları ve tam köprüyle DC motor yön değiştirme analitik/bağımsız çözümleri

- İşlev tablosu (TI SLRS008D §8.4): EN = H iken Y = A; EN = L iken çıkış kapalıdır (yüksek empedans). Eşik, garanti edilen V_IL ≤ 1,5 V / V_IH ≥ 2,3 V aralığının ortasında (1,9 V) tek bir değerdir; gerçek eşik bu aralıkta herhangi bir yerdedir ve histerezis yoktur.
- Çıkış katı tek yönlüdür: kaynak katı akım çekemez, batan katı akım veremez. Doyma gerilimi test akımında (0,6 A) veri sayfasının tipik değerine (1,4 V / 1,2 V) eşittir; veri sayfası tek nokta verdiği için akımla değişimi 0,05 Ω’luk seri dirençle temsil edilir (modelleme seçimi). Dirsek 5 mV ile yumuşatılmıştır: çok hafif yükte çıkış birkaç on mV yükselir.
- Kenetleme diyotları (Y → VCC2, GND → Y) ideal (n = 1) diyot olarak, veri sayfasının tek noktasına (0,6 A’de 1,3 V) uydurulmuştur; düşük akımda gerçek diyottan daha yüksek ileri gerilim verir.
- Besleme akımları veri sayfasının "bütün çıkışlar yüksek / alçak / kapalı" tipik değerlerinin kanal başına dörtte biridir; karışık durumlarda toplanır. Giriş akımları (µA mertebesi) modellenmez.
- Modellenmeyenler: yayılım gecikmesi (t_PLH = 800 ns, t_PHL = 400 ns; yalnızca 300 ns geçiş süresi), ısıl koruma ve ısınma, tepe akımı süresi, VCC1 < 4,5 V altındaki davranış (çıkışlar kapalı sayılır ve uyarı verilir). Bağlı olmayan A / EN girişi alçak sayılır ve uyarı verilir.
- Dört toprak bacağı (4, 5, 12, 13) kılıfın içinde aynı düğümdür: bağlı olanlar model içinde birleştirilir. Kartta hepsinin toprağa bağlanması gerekir (ısı yayma).

### `l298` — L298 çift tam köprü sürücüsü

Takma adlar: `l298n`, `l298hn`, `l298p`

Doğrulama: İşlev tablosu, 1 A ve 2 A’de V_CEsat(H)/V_CEsat(L), algılama direncinde yük akımı, durgun besleme akımları ve tam köprüyle DC motor yön değiştirme analitik/bağımsız çözümleri

- İşlev (ST DS0218 §5.1.1): EN = H iken her çıkış kendi IN girişini izler; EN = L iken köprü kapalıdır. Eşik, V_iL ≤ 1,5 V / V_iH ≥ 2,3 V aralığının ortasında (1,9 V) tek bir değerdir; histerezis yoktur.
- Doyma gerilimleri veri sayfasının 1 A ve 2 A’deki tipik değerlerinden geçen doğrulardır: V_CEsat(H) = 0,70 V + 0,65 Ω·I, V_CEsat(L) = 0,70 V + 0,50 Ω·I. 1 A’in altı bu doğrunun uzatılmasıdır (veri sayfasının eğrisiyle karşılaştırılmadı).
- Alt transistörlerin emiterleri SENSE A / SENSE B bacaklarına bağlıdır: yük akımı bu bacaklardan akar. SENSE bacağı toprağa ya da bir algılama direncine bağlanmalıdır.
- L298’de kenetleme diyodu YOKTUR: endüktif yük için dışarıdan hızlı diyotlar gerekir (veri sayfası §5.3). Model diyot eklemez.
- Kapalı durumdaki durgun akımlar için veri sayfası yalnızca en büyük değer verir (I_S ≤ 4 mA, I_SS ≤ 6 mA); model bu sınırları kullanır.
- Modellenmeyenler: anahtarlama gecikmeleri (yalnızca 0,7 µs geçiş süresi), ısıl koruma ve ısınma, tepe akımı süresi, VSS < 4,5 V altındaki davranış (çıkışlar kapalı sayılır). Bağlı olmayan IN / EN girişi alçak sayılır ve uyarı verilir.

### `drv8833` — Çift H köprüsü (DRV8833)

Doğrulama: TI SLVSAR1 doğruluk tablosu: 00 boşta, 10 ileri, 01 geri, 11 fren; R_DS(on) = 360 mΩ (üst + alt)

- Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.
- AISEN/BISEN direnciyle akım sınırlama (PWM kıyma) modellenmez; direnç seri direnç olarak hesaba girer.

### `tb6612fng` — Çift motor sürücü (TB6612FNG)

Takma adlar: `tb6612`

Doğrulama: Toshiba TB6612FNG doğruluk tablosu (CW, CCW, kısa fren, durma, bekleme); V_IH = 0,7·V_CC, V_IL = 0,3·V_CC

- Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.

### `l9110s` — H köprüsü (L9110S)

Doğrulama: L9110S doğruluk tablosu; 750 mA yükte toplam gerilim düşümü yaklaşık 1,2 V

- Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.
- İki giriş aynı seviyedeyken iki çıkış da GND'ye çekilir (fren). Üreticilerin veri sayfaları 11 durumunda ayrışır.

### `l9110s-module` — Çift motor sürücü modülü (L9110S)

Doğrulama: L9110S doğruluk tablosu; 750 mA yükte toplam gerilim düşümü yaklaşık 1,2 V

- Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.
- İki giriş aynı seviyedeyken iki çıkış da GND'ye çekilir (fren). Üreticilerin veri sayfaları 11 durumunda ayrışır.

### `l298n-module` — Çift motor sürücü modülü (L298N)

Doğrulama: ST L298 veri sayfası: 1 A'de V_CEsat(üst) = 1,35 V, V_CEsat(alt) = 1,2 V; ENABLE alçakken çıkışlar boşta

- Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.
- ENA/ENB bağlanmamışsa üzerlerindeki köprü takılı sayılır (kanal hep açık). 78M05 köprüsü takılıdır: +12V beslenince +5V ucu 5 V verir.
- Çıkış katının doyma gerilimi sabit gerilim + dirençtir (1 A'de toplam yaklaşık 2,5 V).

### `a4988` — Adım motoru sürücüsü (A4988)

Takma adlar: `a4988-module`

Doğrulama: Allegro A4988 Tablo 1–2: MS1–MS3 ile 1, 1/2, 1/4, 1/8, 1/16 adım; HOME 45° (%70,71); STEP yükselen kenarı, DIR yönü

- Akım kıyma (PWM) dalgası gösterilmez: faz akımı ortalama değeriyle sürülür, beslemeden güç dengesine göre akım çekilir.
- Akım azalırken hızlı sönüm uygulanır; yavaş/karma sönüm ayarı ve onun atladığı küçük mikro adımlar modellenmez.
- Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.

### `drv8825` — Adım motoru sürücüsü (DRV8825)

Takma adlar: `drv8825-module`

Doğrulama: TI SLVSA73 Tablo 1–2: MODE0–2 ile 1 … 1/32 adım; HOME 45° (%71); RESET ve SLEEP toprağa çekili

- Akım kıyma (PWM) dalgası gösterilmez: faz akımı ortalama değeriyle sürülür, beslemeden güç dengesine göre akım çekilir.
- Akım azalırken hızlı sönüm uygulanır; yavaş/karma sönüm ayarı ve onun atladığı küçük mikro adımlar modellenmez.
- Aşırı akım ve aşırı sıcaklık koruması devreye girmez; sınır aşımı yalnızca parça sınırı olarak bildirilir.

### `irf520-module` — MOSFET anahtar modülü (IRF520)

Doğrulama: VIN = V+; V− ucunu SIG toprağa bağlar; 5 V kapı geriliminde akım sınırı

- IRF520 mantık seviyeli değildir: 5 V kapı geriliminde yaklaşık 2,5 A'de doyuma girer, 3,3 V ile neredeyse açılmaz.
- Modülün VCC ucu kart üzerinde bir yere bağlı değildir.

### `ir2101` — Üst/alt kapı sürücüsü (IR2101)

Doğrulama: IR2101: HIN → HO, LIN → LO; t_on = 160 ns, t_off = 150 ns; 210 mA / 360 mA

- Çıkış katı sabit dirençle modellenir; tepe akımı 15 V beslemede veri sayfası değerine denk gelir.
- VS ucunun eksi gerilime ve dV/dt'ye dayanımı denetlenmez.

### `ir2104` — Yarım köprü sürücüsü (IR2104)

Doğrulama: IR2104: IN yüksek → HO, alçak → LO; t_on = 680 ns, t_off = 150 ns → 520 ns ölü zaman

- Çıkış katı sabit dirençle modellenir; tepe akımı 15 V beslemede veri sayfası değerine denk gelir.
- VS ucunun eksi gerilime ve dV/dt'ye dayanımı denetlenmez.

### `ir2110` — Üst/alt kapı sürücüsü (IR2110)

Doğrulama: IR2110: HIN → HO, LIN → LO, SD ikisini kapatır; t_on = 120 ns, t_off = 94 ns; 2 A; giriş eşiği V_DD ile ölçeklenir

- Çıkış katı sabit dirençle modellenir; tepe akımı 15 V beslemede veri sayfası değerine denk gelir.
- VS ucunun eksi gerilime ve dV/dt'ye dayanımı denetlenmez.

### `ir2184` — Yarım köprü sürücüsü (IR2184)

Doğrulama: IR2184: IN yüksek → HO, alçak → LO; t_on = 680 ns, t_off = 270 ns → 400 ns ölü zaman; 1,9 A / 2,3 A

- Çıkış katı sabit dirençle modellenir; tepe akımı 15 V beslemede veri sayfası değerine denk gelir.
- VS ucunun eksi gerilime ve dV/dt'ye dayanımı denetlenmez.

### `ir2153` — Osilatörlü yarım köprü sürücüsü (IR2153)

Takma adlar: `ir2153d`, `ir2151`

Doğrulama: IR2153: f = 1/(1,4·(R_T + 75 Ω)·C_T), 1,2 µs ölü zaman, 15,6 V dahili kenetleme, kilit 9/8 V

- Çıkış katı sabit dirençle modellenir; tepe akımı 15 V beslemede veri sayfası değerine denk gelir.
- VS ucunun eksi gerilime ve dV/dt'ye dayanımı denetlenmez.
- DC çözümünde osilatör durur (iki çıkış da kapalı).

### `tc4420` — Kapı sürücüsü (TC4420, 6 A)

Takma adlar: `mic4420`

Doğrulama: Microchip TC4420: evirmeyen sürücü, V_IH = 2,4 V, V_IL = 0,8 V, 55 ns gecikme, 2,1/1,5 Ω çıkış

- Çıkış katı sabit dirençle modellenir; tepe akımı 18 V beslemede veri sayfası değerine denk gelir.

### `tc4427` — Kapı sürücüsü (TC4427, 2 × 1,5 A)

Takma adlar: `mic4427`

Doğrulama: Microchip TC4427: iki evirmeyen sürücü, V_IH = 2,4 V, V_IL = 0,8 V, 30 ns gecikme, 7 Ω çıkış

- Çıkış katı sabit dirençle modellenir; tepe akımı 18 V beslemede veri sayfası değerine denk gelir.

### `dc-dc-module` — Ayarlı DC-DC dönüştürücü modülü

Doğrulama: Güç dengesi: V_IN·I_IN = V_OUT·I_OUT/η + V_IN·I_Q; akım sınırında çıkış gerilimi düşer

- Anahtarlama dalgası (ripple) gösterilmez: modül verim ve akım sınırıyla güç dengesine göre çalışır.
- Verim yükten bağımsız tek bir değerdir. Trimpotun ayarı modülün üretebildiği aralığa kırpılır.

### `buck-regulator` — Düşürücü anahtarlamalı düzenleyici

Doğrulama: V_OUT = V_REF·(1 + R1/R2); ΔI_L = (V_IN − V_OUT)·D/(L·f_SW)

- Ortalama kipte SW ucunda kare dalga görülmez ve serbest geçiş diyodunun akımı GND ucundan alınır; dalgacık için conversion = switching seçin.
- COMP, SS ve FREQ uçlarındaki elemanlar döngüyü, kalkış süresini ve frekansı değiştirmez; bunlar parametrelerden ayarlanır.
- Isıl kapanma ve kısa devrede frekans düşürme modellenmez.

### `boost-regulator` — Yükseltici anahtarlamalı düzenleyici

Doğrulama: V_OUT = V_REF·(1 + R1/R2); D = 1 − V_IN/(V_OUT + V_D)

- DC çözümünde anahtar kapalıdır: çıkış V_IN eksi diyot düşümü görünür. Yükseltilmiş çıkış zaman analizinde oluşur.
- Her anahtarlama periyodu çözüldüğü için uzun ve canlı çalıştırmalar yavaştır.
- COMP, SS ve FREQ uçlarındaki elemanlar döngüyü, kalkış süresini ve frekansı değiştirmez; bunlar parametrelerden ayarlanır.

### `icl7660` — Yük pompalı gerilim çevirici (ICL7660)

Takma adlar: `max1044`, `tc7660`

Doğrulama: V_OUT = −V+ (yüksüz); R_OUT ≈ 1/(f·C) + 8·R_SW = 20 Ω + 35 Ω = 55 Ω (10 µF, 5 kHz)

- OSC ucuna bağlanan kondansatör frekansı değiştirmez; pumpFrequency parametresi kullanılır. LV ucu yalnızca temsil edilir.
- DC çözümünde çıkış −V+ gerilimi, 55 Ω iç dirençle gösterilir; dalgacık zaman analizinde oluşur.

### `hlk-pm01` — Yalıtımlı AC-DC modülü (HLK-PM01)

Takma adlar: `ac-dc-module`

Doğrulama: V_DC ≈ √2·V_AC − 2·V_D; P_IN = P_OUT/η; birincil ve ikincil arasında iletken yol yoktur

- Anahtarlama dalgası gösterilmez. Doğrultucu ve depo kondansatörü gerçek yolundan, dönüştürücü katı güç dengesiyle çözülür.
- DC çözümünde şebeke sıfır sayıldığı için çıkış 0 V'tur; çıkış zaman analizinde ilk yarı periyotta kurulur.
- Simülasyon yalnızca eğitim amaçlıdır: şebeke gerilimi öldürücüdür.

### `tl494` — PWM denetleyicisi (TL494)

Takma adlar: `ka7500`, `tl494cn`

Doğrulama: TI SLVS074: f = 1,1/(R_T·C_T) (tek uçlu), itme-çekmede yarısı; ölü zaman ofseti 0,12 V, FEEDBACK 0,7 – 3,5 V aralığında %max – 0

- DC çözümünde osilatör durur ve çıkışlar kapalı görünür; çalışma zaman analizinde izlenir.
- Hata yükselteçlerinin çıkışı FEEDBACK ucuna diyotla bağlıdır; uç en çok 0,7 mA çeker.

### `sg3525a` — PWM denetleyicisi (SG3525A)

Takma adlar: `sg3525`, `uc3525a`

Doğrulama: onsemi SG3525A: f_osc = 1/(C_T·(0,7·R_T + 3·R_D)); çıkışlar f_osc/2'de sırayla iletir; referans 5,1 V

- DC çözümünde osilatör durur ve çıkışlar kapalı görünür; çalışma zaman analizinde izlenir.
- SYNC girişi modellenmez; birden çok denetleyici birbirine kilitlenemez.

### `uc3842` — Akım denetimli PWM denetleyicisi (UC3842)

Takma adlar: `uc384x`, `ka3842`

Doğrulama: TI SLUS223: f ≈ 1,72/(R_T·C_T); I_SENSE sınırı (V_COMP − 1,4 V)/3, en çok 1 V; kilit 16/10 V

- DC çözümünde osilatör durur ve çıkışlar kapalı görünür; çalışma zaman analizinde izlenir.
- Görev oranı sınırı UC3842/43 içindir (yaklaşık %100); UC3844/45'in yarıya bölen devresi yoktur.

### `mc34063a` — Anahtarlamalı düzenleyici denetleyicisi (MC34063A)

Takma adlar: `mc34063`, `mc33063a`

Doğrulama: onsemi MC34063A: C_T = 4·10⁻⁵·t_on; C_T 0,75 – 1,25 V arasında 35 µA ile dolar, 220 µA ile boşalır; V_REF = 1,25 V; I_pk = 0,33 V/R_SC

- DC çözümünde osilatör durur ve çıkışlar kapalı görünür; çalışma zaman analizinde izlenir.

### `viper22a` — Yüksek gerilimli anahtarlamalı düzenleyici (VIPer22A)

Takma adlar: `viper22`

Doğrulama: ST VIPer22A: 60 kHz, I_D(lim) = 0,7 A, I_D = G_ID·(1,25 mA − I_FB), VDD başlama 14,5 V, durma 8 V

- DC çözümünde osilatör durur ve çıkışlar kapalı görünür; çalışma zaman analizinde izlenir.
- Isıl kapanma ve VDD aşırı gerilim koruması (42 V) modellenmez.

### `ltc4054` — Li-ion şarj denetleyicisi (LTC4054)

Takma adlar: `tp4054`, `ltc4054-4.2`

Doğrulama: LTC4054: I_CHG = 1000 V/R_PROG, V_FLOAT = 4,2 V; 2,9 V altında ön şarj (%10); sonlandırma C/10; yeniden şarj 4,05 V

- Şarj sonlandırması zaman analizinde çalışır; DC çözümü sabit akım / sabit gerilim bölgesindeki denge noktasını verir.
- Isıl akım azaltma ve şarj zamanlayıcısı modellenmez.

### `mcp73831` — Li-ion şarj denetleyicisi (MCP73831)

Takma adlar: `mcp73831t`

Doğrulama: MCP73831-2: I_REG = 1000 V/R_PROG, V_REG = 4,2 V; STAT şarjda alçak, bitince yüksek, beslemesizken yüksek empedans

- Şarj sonlandırması zaman analizinde çalışır; DC çözümü sabit akım / sabit gerilim bölgesindeki denge noktasını verir.
- Isıl akım azaltma ve şarj zamanlayıcısı modellenmez.

### `tp4056` — Li-ion şarj denetleyicisi (TP4056)

Doğrulama: TP4056: I_BAT = 1200 V/R_PROG (1,2 kΩ → 1 A), 4,2 V; TEMP penceresi V_CC'nin %45 – %80'i; TEMP = GND denetimi kapatır

- Şarj sonlandırması zaman analizinde çalışır; DC çözümü sabit akım / sabit gerilim bölgesindeki denge noktasını verir.
- Isıl akım azaltma ve şarj zamanlayıcısı modellenmez.

### `tp4056-module` — Korumalı Li-ion şarj modülü (TP4056 + DW01A)

Takma adlar: `tp4056-charger-module`

Doğrulama: Kırmızı LED şarjda, mavi LED dolunca yanar; koruma 2,4 V altında B− ucunu OUT− ucundan ayırır, 3,0 V'ta (şarjla) geri bağlar

- Şarj sonlandırması zaman analizinde çalışır; DC çözümü sabit akım / sabit gerilim bölgesindeki denge noktasını verir.
- Isıl akım azaltma ve şarj zamanlayıcısı modellenmez.
- Aşırı akımda (3 A) çıkış 10 ms sonra kesilir ve yük kalkınca geri gelir. Aşırı şarj koruması devreye girmez: şarj zaten 4,2 V'ta durur.

### `dw01a` — Tek hücreli Li-ion koruma tümdevresi (DW01A)

Takma adlar: `dw01`

Doğrulama: DW01A: V_OCP 4,30 V (geri dönüş 4,10 V), V_ODP 2,40 V (geri dönüş 3,0 V), V_OI1 = 150 mV / 10 ms, kısa devre 1,35 V

- Gecikmeler tek değerlidir (gerçekte aşırı şarj için 80 ms, boşalma için 40 ms). Uyku kipindeki akım farkı modellenmez.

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
- SRCLK ve RCLK aynı hatta bağlanırsa tutucu, kaydırmalı yazmacın kenardan önceki içeriğini alır: çıkışlar veri sayfasındaki gibi bir saat geriden gelir. Kaydırma saati ile tutucu saati arasındaki kurulum süresi denetlenmez.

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

### `logic-gate-array` — Kapı dizisi tümdevresi (74xx / CD4000 kapıları)

Takma adlar: `gate-array`

Doğrulama: Sekiz kapı işlevinin eksiksiz doğruluk tabloları (2, 3, 4 ve 8 girişli), açık akaç çıkış ve bölüm bağımsızlığı

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Schmitt tetikleyicili türlerde histerezis giriş eşikleriyle (vilRatio = V_T−/VCC, vihRatio = V_T+/VCC) verilir; eşikler arasında giriş son kesin seviyesini korur. Açık akaç çıkış yüksek seviyeyi sürmez: dışarıdan çekme direnci gerekir.

### `cd4013` — CD4013 çift D flip-flop (etkin-yüksek kur/sil)

Takma adlar: `4013`, `cd4013b`, `hef4013`

Doğrulama: CD4013B işlev tablosu: saatli yükleme, eşzamansız kur/sil, SET = RESET = H durumu

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- SET ve RESET birlikte etkinken Q ve Q̄ ikisi de yüksektir; birlikte bırakıldıklarında durum belirsizdir (X).

### `74x107` — 74x107 çift JK flip-flop (düşen kenar, silmeli)

Takma adlar: `74107`, `74hc107`, `74ls107`

Doğrulama: 74HC107 işlev tablosu: tut, kur, sil, değiştir (düşen kenar) ve eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x109` — 74x109 çift J-K̄ flip-flop (yükselen kenar, kur/sil)

Takma adlar: `74109`, `74hc109`, `74ls109`

Doğrulama: 74HC109 işlev tablosu: J = K̄ bağlanınca D flip-flop; tut, kur, sil, değiştir

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x112` — 74x112 çift JK flip-flop (düşen kenar, kur/sil)

Takma adlar: `74112`, `74hc112`, `74ls112`

Doğrulama: 74HC112 işlev tablosu (düşen kenar tetikleme, eşzamansız kur/sil)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4027` — CD4027 çift JK flip-flop (etkin-yüksek kur/sil)

Takma adlar: `4027`, `cd4027b`, `hef4027`

Doğrulama: CD4027B işlev tablosu (yükselen kenar, etkin-yüksek kur/sil)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x174` — 74x174 altılı D flip-flop (ortak saat ve silme)

Takma adlar: `74174`, `74hc174`, `74ls174`

Doğrulama: 74HC174 işlev tablosu: yükselen kenarda yükleme, eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x175` — 74x175 dörtlü D flip-flop (tümleyen çıkışlı)

Takma adlar: `74175`, `74hc175`, `74ls175`

Doğrulama: 74HC175 işlev tablosu: yükselen kenarda yükleme, eşzamansız silme, Q ve Q̄

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x273` — 74x273 sekizli D flip-flop (silmeli)

Takma adlar: `74273`, `74hc273`, `74hct273`, `74ls273`

Doğrulama: 74HC273 işlev tablosu: yükselen kenarda yükleme, eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x374` — 74x374 / 74x574 sekizli D flip-flop (üç durumlu)

Takma adlar: `74374`, `74hc374`, `74hct374`, `74ls374`, `74x574`, `74hc574`, `74hct574`

Doğrulama: 74HC374 işlev tablosu: yükselen kenarda yükleme, ~OE yüksekken yüksek empedans (içerik korunur)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x377` — 74x377 sekizli D flip-flop (saat etkinleştirmeli)

Takma adlar: `74377`, `74hc377`

Doğrulama: 74HC377 işlev tablosu: ~G alçakken yükselen kenarda yükleme, yüksekken tutma

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x373` — 74x373 / 74x573 sekizli saydam tutucu (üç durumlu)

Takma adlar: `74373`, `74hc373`, `74hct373`, `74ls373`, `74x573`, `74hc573`, `74hct573`

Doğrulama: 74HC373 işlev tablosu: LE yüksekken saydam, alçakken tutma; ~OE yüksekken yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x259` — 74x259 adreslenebilir 8 bit tutucu

Takma adlar: `74259`, `74hc259`

Doğrulama: 74HC259 işlev tablosu: adreslenebilir tutucu, bellek, 8 hatlı seçici ve silme kipleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4043` — CD4043 dörtlü R/S tutucu (üç durumlu)

Takma adlar: `4043`, `cd4043b`

Doğrulama: CD4043B işlev tablosu: kur, sil, tut; S = R = 1 iken Q = 1; ENABLE alçakken yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x173` — 74x173 4 bit D yazmacı (üç durumlu)

Takma adlar: `74173`, `74hc173`

Doğrulama: 74HC173 işlev tablosu: veri etkinleştirme (~G1, ~G2), çıkış etkinleştirme (~M, ~N), eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x161` — 74x161 4 bit eşzamanlı ikili sayıcı (eşzamansız silme)

Takma adlar: `74161`, `74hc161`, `74ls161`

Doğrulama: 74x161 işlev tablosu: sayma, eşzamanlı yükleme, eşzamansız silme, ENP/ENT ile durdurma ve RCO = ENT·QA·QB·QC·QD

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x163` — 74x163 4 bit eşzamanlı ikili sayıcı (eşzamanlı silme)

Takma adlar: `74163`, `74hc163`, `74ls163`

Doğrulama: 74x163 işlev tablosu: sayma, eşzamanlı yükleme, eşzamanlı silme, ENP/ENT ile durdurma ve RCO = ENT·QA·QB·QC·QD

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x191` — 74x191 4 bit yukarı/aşağı ikili sayıcı

Takma adlar: `74191`, `74hc191`, `74ls191`

Doğrulama: 74HC191 işlev tablosu: yukarı/aşağı sayma, eşzamansız yükleme, MAX/MIN ve ~RCO

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x193` — 74x193 4 bit yukarı/aşağı sayıcı (çift saatli)

Takma adlar: `74193`, `74hc193`, `74ls193`

Doğrulama: 74HC193 işlev tablosu: UP / DOWN saatleriyle sayma, eşzamansız yükleme ve silme, ~CO ve ~BO

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x390` — 74x390 çift onlu dalgalı sayıcı

Takma adlar: `74390`, `74hc390`, `74ls390`

Doğrulama: 74HC390 işlev tablosu: ÷2 ve ÷5 bölümleri, eşzamansız silme, BCD sayma

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Her yarıda ÷2 ve ÷5 bölümleri bağımsızdır: BCD sayma için QA çıkışı CKB girişine bağlanır.

### `74x393` — 74x393 çift 4 bit ikili dalgalı sayıcı

Takma adlar: `74393`, `74hc393`, `74ls393`

Doğrulama: 74HC393 işlev tablosu: düşen kenarda 4 bit sayma, eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x90` — 74x90 onlu sayıcı (2'ye ve 5'e bölücü)

Takma adlar: `7490`, `74ls90`

Doğrulama: 74LS90 işlev tablosu: ÷2 ve ÷5 bölümleri, BCD sayma (QA → CKB), R0 ile sıfırlama, R9 ile 9'a kurma

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- İki bölüm bağımsızdır: tam sayıcı için QA çıkışı dışarıdan CKB girişine bağlanır.

### `74x93` — 74x93 4 bit ikili sayıcı (2'ye ve 8'e bölücü)

Takma adlar: `7493`, `74ls93`

Doğrulama: 74LS93 işlev tablosu: ÷2 ve ÷8 bölümleri, 4 bit sayma (QA → CKB), R0 ile sıfırlama

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- İki bölüm bağımsızdır: tam sayıcı için QA çıkışı dışarıdan CKB girişine bağlanır.

### `cd4022` — CD4022 8 çıkışlı sayıcı / bölücü

Takma adlar: `4022`, `cd4022b`

Doğrulama: CD4022 işlev tablosu: sayma dizisi, saat engelleme, sıfırlama, elde çıkışı (ilk yarıda yüksek)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4020` — CD4020 14 katlı ikili dalgalı sayıcı

Takma adlar: `4020`, `cd4020b`, `74hc4020`

Doğrulama: CD4020 işlev tablosu: düşen kenarda sayma, eşzamansız sıfırlama, kat çıkışlarının bölme oranları (2ⁿ)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4040` — CD4040 12 katlı ikili dalgalı sayıcı

Takma adlar: `4040`, `cd4040b`, `74hc4040`

Doğrulama: CD4040 işlev tablosu: düşen kenarda sayma, eşzamansız sıfırlama, kat çıkışlarının bölme oranları (2ⁿ)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4024` — CD4024 7 katlı ikili dalgalı sayıcı

Takma adlar: `4024`, `cd4024b`

Doğrulama: CD4024 işlev tablosu: düşen kenarda sayma, eşzamansız sıfırlama, kat çıkışlarının bölme oranları (2ⁿ)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4060` — CD4060 14 katlı ikili sayıcı ve osilatör

Takma adlar: `4060`, `cd4060b`, `74hc4060`

Doğrulama: CD4060 işlev tablosu: düşen kenarda sayma, eşzamansız sıfırlama, kat çıkışlarının bölme oranları (2ⁿ)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Osilatör bacakları iki evirici olarak modellenir (RTC = RS̄, CTC = RS); dış R–C ile salınım karma sinyal analizinde bu eviricilerin eşikleriyle oluşur.

### `cd4026` — CD4026 yedi parçalı çıkışlı onlu sayıcı

Takma adlar: `4026`, `cd4026b`

Doğrulama: CD4026 işlev tablosu: 0–9 sayma, yedi parçalı kodlar, elde çıkışı (0–4 yüksek), görüntü etkinleştirme / sıfır karartma

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Rakam biçimi: 6 ve 9 kuyrukludur (a ve d parçaları yanar).

### `cd4033` — CD4033 yedi parçalı çıkışlı onlu sayıcı (sıfır karartmalı)

Takma adlar: `4033`, `cd4033b`

Doğrulama: CD4033 işlev tablosu: 0–9 sayma, yedi parçalı kodlar, elde çıkışı (0–4 yüksek), görüntü etkinleştirme / sıfır karartma

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Rakam biçimi: 6 ve 9 kuyrukludur (a ve d parçaları yanar).

### `cd4029` — CD4029 ön ayarlı yukarı/aşağı sayıcı (ikili ya da onlu)

Takma adlar: `4029`, `cd4029b`

Doğrulama: CD4029 işlev tablosu: yukarı/aşağı sayma, eşzamansız ön ayar, elde girişi ve elde çıkışı

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Onlu kipte geçersiz BCD durumlarından (10–15) çıkış dizisi gerçek tümdevredekiyle aynı olmayabilir.

### `cd4510` — CD4510 ön ayarlı BCD yukarı/aşağı sayıcı

Takma adlar: `4510`, `cd4510b`

Doğrulama: CD4510 işlev tablosu: yukarı/aşağı sayma, eşzamansız ön ayar ve sıfırlama, elde girişi ve elde çıkışı

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Onlu kipte geçersiz BCD durumlarından (10–15) çıkış dizisi gerçek tümdevredekiyle aynı olmayabilir.

### `cd4516` — CD4516 ön ayarlı ikili yukarı/aşağı sayıcı

Takma adlar: `4516`, `cd4516b`

Doğrulama: CD4516 işlev tablosu: yukarı/aşağı sayma, eşzamansız ön ayar ve sıfırlama, elde girişi ve elde çıkışı

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Onlu kipte geçersiz BCD durumlarından (10–15) çıkış dizisi gerçek tümdevredekiyle aynı olmayabilir.

### `cd4518` — CD4518 çift onlu (BCD) yukarı sayıcı

Takma adlar: `4518`, `cd4518b`

Doğrulama: CD4518 işlev tablosu: CLOCK yükselen kenarı (ENABLE yüksek) ya da ENABLE düşen kenarı (CLOCK alçak) ile sayma, eşzamansız sıfırlama

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4520` — CD4520 çift ikili yukarı sayıcı

Takma adlar: `4520`, `cd4520b`

Doğrulama: CD4520 işlev tablosu: CLOCK yükselen kenarı (ENABLE yüksek) ya da ENABLE düşen kenarı (CLOCK alçak) ile sayma, eşzamansız sıfırlama

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x164` — 74x164 8 bit seri giriş / paralel çıkış kaydırmalı kaydedici

Takma adlar: `74164`, `74hc164`, `74ls164`

Doğrulama: 74HC164 işlev tablosu: seri giriş A·B, yükselen kenarda kaydırma, eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x165` — 74x165 8 bit paralel giriş / seri çıkış kaydırmalı kaydedici

Takma adlar: `74165`, `74hc165`, `74ls165`

Doğrulama: 74HC165 işlev tablosu: eşzamansız paralel yükleme, saat engelleme, seri kaydırma (A → H → QH)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x166` — 74x166 8 bit paralel yüklemeli kaydırmalı kaydedici

Takma adlar: `74166`, `74hc166`

Doğrulama: 74HC166 işlev tablosu: eşzamanlı paralel yükleme, seri kaydırma, saat engelleme, eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x194` — 74x194 4 bit çift yönlü evrensel kaydırmalı kaydedici

Takma adlar: `74194`, `74hc194`, `74ls194`

Doğrulama: 74HC194 işlev tablosu: tut, sağa kaydır, sola kaydır, paralel yükle; eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x195` — 74x195 4 bit paralel erişimli kaydırmalı kaydedici

Takma adlar: `74195`, `74hc195`

Doğrulama: 74HC195 işlev tablosu: eşzamanlı yükleme, J-K̄ seri girişli kaydırma, eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4094` — CD4094 8 katlı kaydır-ve-sakla yazmacı (üç durumlu)

Takma adlar: `4094`, `cd4094b`, `74hc4094`

Doğrulama: CD4094B işlev tablosu: yükselen kenarda kaydırma, STROBE yüksekken saklama, OE ile üç durum, QS ve düşen kenarda Q′S

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x594` — 74x594 8 bit kaydırmalı kaydedici (çıkış yazmaçlı)

Takma adlar: `74594`, `74hc594`

Doğrulama: 74HC594 işlev tablosu: seri kaydırma, çıkış yazmacına aktarma, iki ayrı eşzamansız silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x597` — 74x597 8 bit kaydırmalı kaydedici (giriş tutuculu)

Takma adlar: `74597`, `74hc597`

Doğrulama: 74HC597 işlev tablosu: RCLK ile giriş tutucuya alma, ~SRLOAD ile kaydırma yazmacına aktarma, seri kaydırma, silme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- ~SRCLR ve ~SRLOAD birlikte alçakken kaydırma yazmacının içeriği belirsiz (X) sayılır.

### `cd4015` — CD4015 çift 4 katlı kaydırmalı kaydedici

Takma adlar: `4015`, `cd4015b`

Doğrulama: CD4015B işlev tablosu: yükselen kenarda kaydırma, eşzamansız sıfırlama, iki bağımsız yarı

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4021` — CD4021 8 katlı paralel giriş / seri çıkış kaydırmalı kaydedici

Takma adlar: `4021`, `cd4021b`

Doğrulama: CD4021B işlev tablosu: eşzamansız paralel yükleme (P/S̄ yüksek), yükselen kenarda seri kaydırma, Q6–Q8

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `74x138` — 74x138 3'ten 8'e kod çözücü / seçici

Takma adlar: `74138`, `74hc138`, `74hct138`, `74ls138`

Doğrulama: 74HC138 doğruluk tablosu: sekiz adres ve üç etkinleştirme girişinin tüm birleşimleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x139` — 74x139 çift 2'den 4'e kod çözücü

Takma adlar: `74139`, `74hc139`, `74hct139`, `74ls139`

Doğrulama: 74HC139 doğruluk tablosu (iki bağımsız yarı)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x154` — 74x154 4'ten 16'ya kod çözücü / seçici

Takma adlar: `74154`, `74hc154`

Doğrulama: 74HC154 doğruluk tablosu: on altı adres, iki etkinleştirme girişi

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `cd4028` — CD4028 BCD'den onluya kod çözücü

Takma adlar: `4028`, `cd4028b`

Doğrulama: CD4028B doğruluk tablosu: 0–9 seçimi, 10–15 için tüm çıkışlar alçak

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `cd4514` — CD4514 4 bit tutuculu 4'ten 16'ya kod çözücü (etkin-yüksek)

Takma adlar: `4514`, `cd4514b`

Doğrulama: CD4514B işlev tablosu: STROBE yüksekken saydam tutucu, INHIBIT yüksekken tüm çıkışlar alçak

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.

### `cd4511` — CD4511 BCD'den yedi parçalıya tutucu / kod çözücü / sürücü

Takma adlar: `4511`, `cd4511b`, `74hc4511`

Doğrulama: CD4511B doğruluk tablosu: 0–9 kodları (6 ve 9 kuyruksuz), 10–15 boş, lamba sınaması, karartma, tutucu

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Kenar yalnızca kesin L → H (ya da H → L) geçişinde algılanır; belirsiz (X) bir saat kenarı durumu değiştirmez. Kurulum/tutma süreleri ve yarı kararlılık modellenmez.
- Çıkışlar ortak katotlu gösterge için etkin-yüksektir; çıkış akım sınırı modellenmez (seri direnç gerekir).

### `74x47` — 74x47 BCD'den yedi parçalıya kod çözücü / sürücü (açık toplayıcı)

Takma adlar: `7447`, `74ls47`, `74ls247`

Doğrulama: 74LS47 doğruluk tablosu: 0–15 kodları, lamba sınaması, karartma girişi, sıfır karartma (~RBI)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Çıkışlar etkin-düşük açık toplayıcıdır (ortak anotlu gösterge için). ~BI/RBO bacağı yalnızca karartma GİRİŞİ olarak modellenir; sıfır karartma zincirinin çıkışı (RBO) üretilmez.

### `74x151` — 74x151 8 girişli veri seçici / çoklayıcı

Takma adlar: `74151`, `74hc151`, `74ls151`

Doğrulama: 74x151 doğruluk tablosu: sekiz veri girişinin seçimi, tümleyen çıkış, etkinleştirme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x251` — 74x251 8 girişli çoklayıcı (üç durumlu)

Takma adlar: `74251`, `74hc251`

Doğrulama: 74x251 doğruluk tablosu: sekiz veri girişinin seçimi, tümleyen çıkış, etkinleştirme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x153` — 74x153 çift 4 girişli veri seçici / çoklayıcı

Takma adlar: `74153`, `74hc153`, `74ls153`

Doğrulama: 74x153 doğruluk tablosu: ortak seçme girişli iki 4 girişli seçici

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x253` — 74x253 çift 4 girişli çoklayıcı (üç durumlu)

Takma adlar: `74253`, `74hc253`

Doğrulama: 74x253 doğruluk tablosu: ortak seçme girişli iki 4 girişli seçici

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x157` — 74x157 dörtlü 2 girişli veri seçici

Takma adlar: `74157`, `74hc157`, `74ls157`

Doğrulama: 74x157 doğruluk tablosu: S ile A/B seçimi, etkinleştirme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x158` — 74x158 dörtlü 2 girişli veri seçici (tümleyen çıkışlı)

Takma adlar: `74158`, `74hc158`

Doğrulama: 74x158 doğruluk tablosu: S ile A/B seçimi, etkinleştirme, tümleyen çıkış

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x257` — 74x257 dörtlü 2 girişli çoklayıcı (üç durumlu)

Takma adlar: `74257`, `74hc257`

Doğrulama: 74x257 doğruluk tablosu: S ile A/B seçimi, etkinleştirme

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x147` — 74x147 10'dan 4'e öncelikli kodlayıcı

Takma adlar: `74147`, `74hc147`

Doğrulama: 74HC147 doğruluk tablosu: dokuz girişin önceliği, etkin-düşük BCD çıkış

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x148` — 74x148 8'den 3'e öncelikli kodlayıcı

Takma adlar: `74148`, `74hc148`

Doğrulama: 74HC148 doğruluk tablosu: sekiz girişin önceliği, ~GS ve ~EO basamaklama çıkışları

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x283` — 74x283 4 bit ikili tam toplayıcı

Takma adlar: `74283`, `74hc283`, `74ls283`

Doğrulama: 74HC283: Σ = A + B + C0 (tüm 512 giriş birleşimi)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x85` — 74x85 4 bit büyüklük karşılaştırıcı

Takma adlar: `7485`, `74hc85`, `74ls85`

Doğrulama: 74HC85 doğruluk tablosu: büyüklük karşılaştırma ve eşitlikte basamaklama girişleri

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x688` — 74x688 8 bit eşitlik karşılaştırıcı

Takma adlar: `74688`, `74hc688`

Doğrulama: 74HC688 doğruluk tablosu: P = Q ve ~G alçakken çıkış alçak

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x125` — 74x125 dörtlü üç durumlu tampon (etkin-düşük)

Takma adlar: `74125`, `74hc125`, `74hct125`, `74ls125`

Doğrulama: 74x125 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x126` — 74x126 dörtlü üç durumlu tampon (etkin-yüksek)

Takma adlar: `74126`, `74hc126`, `74ls126`

Doğrulama: 74x126 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x240` — 74x240 sekizli evirici tampon / hat sürücü

Takma adlar: `74240`, `74hc240`, `74ls240`

Doğrulama: 74x240 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x241` — 74x241 sekizli tampon (tümleyen etkinleştirmeli)

Takma adlar: `74241`, `74hc241`

Doğrulama: 74x241 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x244` — 74x244 sekizli tampon / hat sürücü

Takma adlar: `74244`, `74hc244`, `74hct244`, `74ls244`

Doğrulama: 74x244 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x365` — 74x365 altılı tampon (ortak etkinleştirme)

Takma adlar: `74365`, `74hc365`

Doğrulama: 74x365 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x367` — 74x367 altılı tampon (4 + 2 bit etkinleştirme)

Takma adlar: `74367`, `74hc367`

Doğrulama: 74x367 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x540` — 74x540 sekizli evirici tampon (düz geçişli)

Takma adlar: `74540`, `74hc540`

Doğrulama: 74x540 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x541` — 74x541 sekizli tampon (düz geçişli)

Takma adlar: `74541`, `74hc541`, `74hct541`

Doğrulama: 74x541 doğruluk tablosu: veri aktarımı ve etkinleştirme girişleriyle yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `74x245` — 74x245 sekizli çift yönlü veri yolu alıcı-vericisi

Takma adlar: `74245`, `74hc245`, `74hct245`, `74ls245`

Doğrulama: 74HC245 işlev tablosu: DIR ile yön seçimi, ~OE yüksekken iki taraf da yüksek empedans

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).

### `cd4049` — CD4049 altılı evirici tampon / seviye dönüştürücü

Takma adlar: `4049`, `cd4049ub`

Doğrulama: CD4049 doğruluk tablosu: altı bağımsız evirici (A → G ... F → L)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Girişlerin besleme geriliminin üstüne çıkabilmesi (seviye düşürme) modellenmez: eşikler besleme gerilimine göredir.

### `cd4050` — CD4050 altılı tampon / seviye dönüştürücü

Takma adlar: `4050`, `cd4050b`

Doğrulama: CD4050 doğruluk tablosu: altı bağımsız tampon (A → G ... F → L)

- Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve sıcaklığa bağımlılığı modellenmez.
- Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.
- Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).
- Girişlerin besleme geriliminin üstüne çıkabilmesi (seviye düşürme) modellenmez: eşikler besleme gerilimine göredir.

### `eeprom-24c02` — I²C EEPROM (AT24C02C, 256 bayt)

Takma adlar: `at24c02`, `at24c02c`, `24lc02b`

Doğrulama: Bayt ve sayfa yazma, sayfa sonunda başa sarma, yazma sırasında adresin onaylanmaması, WP ile koruma ve A0–A2 adresleri veri sayfasıyla karşılaştırıldı.

- Yazma ömrü ve veri saklama süresi modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.
- Hat hızı sınırı denetlenmez; besleme akımı sabittir.

### `eeprom-24c32` — I²C EEPROM (AT24C32, 4096 bayt)

Takma adlar: `at24c32`

Doğrulama: Bayt ve sayfa yazma, sayfa sonunda başa sarma, yazma sırasında adresin onaylanmaması, WP ile koruma ve A0–A2 adresleri veri sayfasıyla karşılaştırıldı.

- Yazma ömrü ve veri saklama süresi modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.
- Hat hızı sınırı denetlenmez; besleme akımı sabittir.

### `eeprom-24lc256` — I²C EEPROM (24LC256, 32768 bayt)

Takma adlar: `24lc256`, `at24c256`

Doğrulama: Bayt ve sayfa yazma, sayfa sonunda başa sarma, yazma sırasında adresin onaylanmaması, WP ile koruma ve A0–A2 adresleri veri sayfasıyla karşılaştırıldı.

- Yazma ömrü ve veri saklama süresi modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.
- Hat hızı sınırı denetlenmez; besleme akımı sabittir.

### `eeprom-25lc256` — SPI EEPROM (25LC256, 32 KB)

Takma adlar: `25lc256`, `25aa256`

Doğrulama: WREN/WRITE/READ/RDSR/WRSR komutları, 64 baytlık sayfa sınırı, 5 ms yazma süresi, blok koruma bitleri, WP ve HOLD uçları denendi.

- Yazma ömrü modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.
- Saat hızı sınırı denetlenmez; besleme akımı sabittir.

### `sram-23lc1024` — SPI SRAM (23LC1024, 128 KB)

Takma adlar: `23lc1024`

Doğrulama: Bayt, sayfa ve ardışık kiplerde yazma/okuma ile kip kaydı (RDMR/WRMR) denendi.

- İkili (SDI) ve dörtlü (SQI) veri yolu kipleri uygulanmadı.
- Açılıştaki içerik tanımsızdır; model yinelenebilir ama rastgele görünen değerlerle başlar.

### `flash-w25q16` — SPI flaş bellek (W25Q16JV, 2 MB)

Takma adlar: `w25q16jv`, `w25q16`

Doğrulama: JEDEC kimliği, silmeden yazmanın yalnızca bitleri 0 yapması, 256 baytlık sayfa sınırı, 4/32/64 KB ve tüm yonga silme, meşgul bayrağı ve güç tasarrufu komutları denendi.

- İkili ve dörtlü (dual/quad) okuma komutları, SFDP tablosu ve güvenlik kayıtları uygulanmadı.
- Koruma bitlerinden yalnızca BP0–BP2 (üst bölge) değerlendirilir; TB, SEC ve tek tek blok kilitleri yok sayılır.
- İçerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.

### `flash-w25q64` — SPI flaş bellek (W25Q64JV, 8 MB)

Takma adlar: `w25q64jv`, `w25q64`

Doğrulama: JEDEC kimliği, silmeden yazmanın yalnızca bitleri 0 yapması, 256 baytlık sayfa sınırı, 4/32/64 KB ve tüm yonga silme, meşgul bayrağı ve güç tasarrufu komutları denendi.

- İkili ve dörtlü (dual/quad) okuma komutları, SFDP tablosu ve güvenlik kayıtları uygulanmadı.
- Koruma bitlerinden yalnızca BP0–BP2 (üst bölge) değerlendirilir; TB, SEC ve tek tek blok kilitleri yok sayılır.
- İçerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.

### `eeprom-93lc46b` — Microwire EEPROM (93LC46B, 64 × 16 bit)

Takma adlar: `93lc46b`, `93c46`

Doğrulama: EWEN/EWDS kilidi, WRITE, READ (öndeki sıfır biti ve ardışık okuma), ERASE, ERAL, WRAL komutları ve DO hazır bilgisi denendi.

- Yazma ömrü modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.
- Düzen 16 bittir (B türü); sözcüğün ilk baytı üst bayttır.

### `sram-6116` — SRAM (6116, 2 KB)

Takma adlar: `6116`

Doğrulama: Adres boyunca yazılan değerlerin geri okunması, OE/WE/CE ile veri yolunun bırakılması ve erişim süresi denendi.

- Açılıştaki içerik tanımsızdır; model yinelenebilir ama rastgele görünen değerlerle başlar.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `sram-6264` — SRAM (6264, 8 KB)

Takma adlar: `6264`

Doğrulama: Adres boyunca yazılan değerlerin geri okunması, OE/WE/CE ile veri yolunun bırakılması ve erişim süresi denendi.

- Açılıştaki içerik tanımsızdır; model yinelenebilir ama rastgele görünen değerlerle başlar.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `sram-62256` — SRAM (62256, 32 KB)

Takma adlar: `62256`

Doğrulama: Adres boyunca yazılan değerlerin geri okunması, OE/WE/CE ile veri yolunun bırakılması ve erişim süresi denendi.

- Açılıştaki içerik tanımsızdır; model yinelenebilir ama rastgele görünen değerlerle başlar.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `eeprom-28c64` — Paralel EEPROM (AT28C64B, 8 KB)

Takma adlar: `at28c64b`

Doğrulama: Bayt ve sayfa yazma, yazma sırasında I/O7 tümleyeni ve I/O6 değişimi, yazılım veri koruması ve erişim süresi denendi.

- Yazma ömrü modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `eeprom-28c256` — Paralel EEPROM (AT28C256, 32 KB)

Takma adlar: `at28c256`

Doğrulama: Bayt ve sayfa yazma, yazma sırasında I/O7 tümleyeni ve I/O6 değişimi, yazılım veri koruması ve erişim süresi denendi.

- Yazma ömrü modellenmez; içerik simülasyon yeniden başlatıldığında başlangıç durumuna döner.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `eprom-27c64` — EPROM (27C64, 8 KB)

Takma adlar: `27c64`

Doğrulama: Verilen içeriğin adreslerden okunması, CE/OE ile veri yolunun bırakılması ve erişim süresi denendi.

- Morötesi silme ve yüksek gerilimle programlama modellenmez; içerik "contents" ayarıyla verilir.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `eprom-27c256` — EPROM (27C256, 32 KB)

Takma adlar: `27c256`

Doğrulama: Verilen içeriğin adreslerden okunması, CE/OE ile veri yolunun bırakılması ve erişim süresi denendi.

- Morötesi silme ve yüksek gerilimle programlama modellenmez; içerik "contents" ayarıyla verilir.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `eprom-27c512` — EPROM (27C512, 64 KB)

Takma adlar: `27c512`

Doğrulama: Verilen içeriğin adreslerden okunması, CE/OE ile veri yolunun bırakılması ve erişim süresi denendi.

- Morötesi silme ve yüksek gerilimle programlama modellenmez; içerik "contents" ayarıyla verilir.
- Bütün okuma yolları için tek bir erişim süresi kullanılır.

### `ds1307` — Gerçek zamanlı saat (DS1307)

Doğrulama: CH biti, BCD takvim, 12/24 saat, SQW frekansları ve 56 baytlık RAM; Arduino Wire ile denendi.

- Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.
- X1–X2 arasına kristal bağlanmazsa osilatör çalışmaz ve saat ilerlemez.

### `ds1307-module` — Gerçek zamanlı saat modülü (DS1307 + AT24C32)

Takma adlar: `ds1307-rtc-module`, `tiny-rtc`

Doğrulama: CH biti, BCD takvim, 12/24 saat, SQW frekansları ve 56 baytlık RAM; Arduino Wire ile denendi.

- Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.
- Modüldeki AT24C32 EEPROM’u da yanıt verir; pilin boşalması modellenmez.
- DS ucu (boş DS18B20 yuvası) yalnızca iki soketi birbirine bağlar.

### `ds3231` — Sıcaklık denkleştirmeli gerçek zamanlı saat (DS3231)

Takma adlar: `rtc-ds3231`

Doğrulama: OSF biti, iki alarm, INT/SQW çıkışı, sıcaklık yazmaçları (0,25 °C) ve takvim; Arduino Wire ile denendi.

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.
- Yaşlanma yazmacı saklanır ama frekansı değiştirmez; RST ucu ve düğme sıfırlaması modellenmez.

### `ds3231-module` — Gerçek zamanlı saat modülü (DS3231 + AT24C32)

Takma adlar: `ds3231-rtc-module`, `zs-042`

Doğrulama: OSF biti, iki alarm, INT/SQW çıkışı, sıcaklık yazmaçları (0,25 °C) ve takvim; Arduino Wire ile denendi.

Gerekli çevresel girişler: `temperatureC` (verilmezse `ENV_INPUT_MISSING`; değer uydurulmaz)

- Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.
- Modüldeki AT24C32 EEPROM’u da yanıt verir; pilin boşalması modellenmez.
- Yaşlanma yazmacı saklanır ama frekansı değiştirmez; RST ucu ve düğme sıfırlaması modellenmez.

### `pcf8563` — Gerçek zamanlı saat (PCF8563)

Takma adlar: `bm8563`

Doğrulama: VL biti, BCD takvim, alarm, geri sayaç ve CLKOUT frekansları; Arduino Wire ile denendi.

- Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.
- OSCI–OSCO arasına kristal bağlanmazsa osilatör çalışmaz ve saat ilerlemez.
- Yedek pil girişi yoktur; besleme kesilince saat sıfırlanır.

### `ds1302` — Üç telli gerçek zamanlı saat (DS1302)

Doğrulama: Komut baytı, tekli ve blok aktarım, CH ve WP bitleri, 31 baytlık RAM; shiftOut/shiftIn ile denendi.

- Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.
- X1–X2 arasına kristal bağlanmazsa saat ilerlemez. Haberleşme için VCC2 beslenmelidir; VCC1 yalnız yedektir.
- Yavaş şarj (trickle) yazmacı saklanır, akım akıtmaz.

### `ds1302-module` — Gerçek zamanlı saat modülü (DS1302)

Takma adlar: `ds1302-rtc-module`

Doğrulama: Komut baytı, tekli ve blok aktarım, CH ve WP bitleri, 31 baytlık RAM; shiftOut/shiftIn ile denendi.

- Takvim benzetim zamanıyla ilerler; bilgisayarın saati okunmaz ve kristal hatası (ppm) modellenmez.

### `max232` — RS-232 düzey dönüştürücü (MAX232)

Takma adlar: `max232n`, `rs232-transceiver`

Doğrulama: Veri sayfasındaki sürücü çıkış gerilimi, alıcı eşikleri ve 5 kΩ giriş direnci

- Şarj pompası ortalama değeriyle modellenir: C1 ve C2 bağlıysa çalışır, anahtarlama dalgalanması ve kondansatör değerinin etkisi yoktur.
- Sürücü çıkışı 3 kΩ yükte yaklaşık ±7 V; kısa devre koruması yalnızca iç dirençle temsil edilir.

### `max3232` — RS-232 düzey dönüştürücü (MAX3232)

Takma adlar: `max3232n`

Doğrulama: Veri sayfasındaki sürücü çıkış gerilimi, alıcı eşikleri ve 5 kΩ giriş direnci

- Şarj pompası ortalama değeriyle modellenir: C1 ve C2 bağlıysa çalışır, anahtarlama dalgalanması ve kondansatör değerinin etkisi yoktur.
- Sürücü çıkışı 3 kΩ yükte yaklaşık ±5,3 V; kısa devre koruması yalnızca iç dirençle temsil edilir.

### `max485` — RS-485 alıcı-verici (MAX485)

Takma adlar: `rs485-transceiver`, `max485e`

Doğrulama: 54 Ω yükte fark gerilimi, alıcı eşikleri ve üç durumlu çıkış (veri sayfası)

- Hat gecikmesi ve yansıma modellenmez; sonlandırma direnci yalnızca gerilim bölücü olarak etki eder.
- Alıcı eşiği −90 mV / −20 mV aralığındadır; açık hat bu nedenle yüksek (boşta) okunur. Isıl kapanma yoktur.

### `sn75176b` — RS-485 alıcı-verici (SN75176B)

Takma adlar: `sn75176`

Doğrulama: 54 Ω yükte fark gerilimi, alıcı eşikleri ve üç durumlu çıkış (veri sayfası)

- Hat gecikmesi ve yansıma modellenmez; sonlandırma direnci yalnızca gerilim bölücü olarak etki eder.
- Alıcı eşiği −90 mV / −20 mV aralığındadır; açık hat bu nedenle yüksek (boşta) okunur. Isıl kapanma yoktur.

### `max3485` — RS-485 alıcı-verici (MAX3485)

Doğrulama: 54 Ω yükte fark gerilimi, alıcı eşikleri ve üç durumlu çıkış (veri sayfası)

- Hat gecikmesi ve yansıma modellenmez; sonlandırma direnci yalnızca gerilim bölücü olarak etki eder.
- Alıcı eşiği −90 mV / −20 mV aralığındadır; açık hat bu nedenle yüksek (boşta) okunur. Isıl kapanma yoktur.

### `sp3485` — RS-485 alıcı-verici (SP3485)

Doğrulama: 54 Ω yükte fark gerilimi, alıcı eşikleri ve üç durumlu çıkış (veri sayfası)

- Hat gecikmesi ve yansıma modellenmez; sonlandırma direnci yalnızca gerilim bölücü olarak etki eder.
- Alıcı eşiği −90 mV / −20 mV aralığındadır; açık hat bu nedenle yüksek (boşta) okunur. Isıl kapanma yoktur.

### `max485-module` — RS-485 modülü (MAX485)

Takma adlar: `rs485-module`

Doğrulama: 54 Ω yükte fark gerilimi, alıcı eşikleri ve üç durumlu çıkış (veri sayfası)

- Hat gecikmesi ve yansıma modellenmez; sonlandırma direnci yalnızca gerilim bölücü olarak etki eder.
- Alıcı eşiği −90 mV / −20 mV aralığındadır; açık hat bu nedenle yüksek (boşta) okunur. Isıl kapanma yoktur.

### `mcp2551` — CAN alıcı-verici (MCP2551)

Takma adlar: `can-transceiver`

Doğrulama: 60 Ω yükte baskın ve çekinik hat gerilimleri, alıcı eşikleri (veri sayfası)

- RS bacağı boşta ya da VDD'de iken yonga beklemededir (sürücü kapalı); hızlı kip için GND'ye bağlanır.
- TXD'nin uzun süre baskın kalmasında hattı bırakan zamanlayıcı ve eğim (slope) denetimi modellenmez.

### `tja1050` — CAN alıcı-verici (TJA1050)

Doğrulama: 60 Ω yükte baskın ve çekinik hat gerilimleri, alıcı eşikleri (veri sayfası)

- S bacağı yüksekken sessiz kip: hat sürülmez, alıcı çalışmaya devam eder.
- TXD'nin uzun süre baskın kalmasında hattı bırakan zamanlayıcı ve eğim (slope) denetimi modellenmez.

### `sn65hvd230` — CAN alıcı-verici (SN65HVD230)

Takma adlar: `vp230`

Doğrulama: 60 Ω yükte baskın ve çekinik hat gerilimleri, alıcı eşikleri (veri sayfası)

- RS bacağı boşta ya da VCC'de iken yonga beklemededir (sürücü kapalı); hızlı kip için GND'ye bağlanır.
- TXD'nin uzun süre baskın kalmasında hattı bırakan zamanlayıcı ve eğim (slope) denetimi modellenmez.

### `mcp2515` — CAN denetleyicisi (MCP2515)

Takma adlar: `can-controller`

Doğrulama: Yazmaç haritası, SPI komutları ve bit zamanlaması (veri sayfası DS21801)

- CAN çerçeveleri bit bit gönderilir: bit doldurma, CRC, tahkim, onay, hata çerçevesi ve hata sayaçları gerçek kurallarla çalışır.
- Kristal hatası yoktur; bu nedenle bit içinde yeniden eşitleme (SJW) ve üçlü örnekleme etkisizdir. CLKOUT saat çıkışı üretilmez.
- OSC1/OSC2 uçlarına kristal bağlı değilse denetleyici SPI'dan yanıt verir ama hatta katılmaz.

### `mcp2515-can-module` — CAN modülü (MCP2515 + TJA1050)

Takma adlar: `can-module`

Doğrulama: İki düğüm arasında standart ve genişletilmiş çerçeve aktarımı, tahkim ve onay hatası

- CAN çerçeveleri bit bit gönderilir: bit doldurma, CRC, tahkim, onay, hata çerçevesi ve hata sayaçları gerçek kurallarla çalışır.
- Kristal hatası yoktur; bu nedenle bit içinde yeniden eşitleme (SJW) ve üçlü örnekleme etkisizdir. CLKOUT saat çıkışı üretilmez.
- Karttaki RESET, RXnBF ve TXnRTS uçları dışarı çıkarılmamıştır. Çoğu kartta 8 MHz kristal bulunur; başka değer `crystalFrequency` ile seçilir.

### `ch340c` — USB - seri dönüştürücü (CH340C)

Doğrulama: 8N1 çerçeve zamanlaması ve iki yönlü bayt aktarımı

- USB sürücüsü ve numaralandırma modellenmez: bilgisayar tarafı, uygulamadaki seri konsoldur; hız ayarı `baudRate` ile seçilir.
- Akış denetimi girişleri okunmaz; DTR ve RTS terminal açıkmış gibi alçaktadır.
- Yonga USB hattından beslenir: devrede VCC'ye 5 V (ya da 3,3 V) verilmelidir. R232 bacağının ters çevirme işlevi yoktur.

### `ch340g` — USB - seri dönüştürücü (CH340G)

Takma adlar: `ch340`

Doğrulama: 8N1 çerçeve zamanlaması ve iki yönlü bayt aktarımı

- USB sürücüsü ve numaralandırma modellenmez: bilgisayar tarafı, uygulamadaki seri konsoldur; hız ayarı `baudRate` ile seçilir.
- Akış denetimi girişleri okunmaz; DTR ve RTS terminal açıkmış gibi alçaktadır.
- Yonga USB hattından beslenir: devrede VCC'ye 5 V (ya da 3,3 V) verilmelidir. R232 bacağının ters çevirme işlevi yoktur.
- XI/XO uçlarına 12 MHz kristal bağlı değilse yonga çalışmaz.

### `ft232rl` — USB - seri dönüştürücü (FT232RL)

Takma adlar: `ft232`

Doğrulama: 8N1 çerçeve zamanlaması ve iki yönlü bayt aktarımı

- USB sürücüsü ve numaralandırma modellenmez: bilgisayar tarafı, uygulamadaki seri konsoldur; hız ayarı `baudRate` ile seçilir.
- Akış denetimi girişleri okunmaz; DTR ve RTS terminal açıkmış gibi alçaktadır.
- Yonga USB hattından beslenir: devrede VCC'ye 5 V, VCCIO'ya mantık düzeyi (5 V ya da 3V3OUT) verilmelidir.
- CBUS uçları fabrika ayarındadır: CBUS0 TX LED, CBUS1 RX LED, CBUS2 TXDEN, CBUS3 PWREN#, CBUS4 SLEEP#. EEPROM ayarları ve bit-bang kipi yoktur.

### `74hc123` — İkili yeniden tetiklenebilir tek atım (74HC123)

Takma adlar: `74hc123a`, `cd74hc123`

Doğrulama: Nexperia 74HC123: K = 0,45 (V_CC = 5 V, C_EXT ≥ 10 nF); yeniden tetikleme, ~CLR ile kesme ve ~CLR yükselen kenarıyla tetikleme

- Süre bağıntısı C_EXT ≥ 10 nF içindir; küçük kondansatörlerde gerçek parçada K büyür.
- Büyük kondansatörün boşalma süresi (30 Ω·C·3) darbeye eklenir.

### `74ls123` — İkili yeniden tetiklenebilir tek atım (74LS123)

Takma adlar: `sn74ls123`, `dm74ls123`

Doğrulama: Fairchild DM74LS123: K ≈ 0,37 (C_EXT > 1000 pF); yeniden tetikleme, ~CLR ile kesme ve ~CLR yükselen kenarıyla tetikleme

- Süre bağıntısı C_EXT ≥ 10 nF içindir; küçük kondansatörlerde gerçek parçada K büyür.
- Büyük kondansatörün boşalma süresi (30 Ω·C·3) darbeye eklenir.

### `cd14538b` — İkili hassas tek atım (CD14538B)

Takma adlar: `cd14538`, `cd4538`, `mc14538`

Doğrulama: TI SCHS093: T = R_X·C_X; +TR yükselen ve −TR düşen kenarla tetikleme, ~RESET ile kesme

- Kondansatörün boşalma süresi (60 Ω·C·3) darbeye eklenir.

### `cd4046b` — Faz kilitlemeli döngü (CD4046B)

Takma adlar: `cd4046`, `4046`, `hef4046`

Doğrulama: TI SCHS043: f_min = 1/[R2·(C1 + 32 pF)], f_max = f_min + 1/[R1·(C1 + 32 pF)]; PC1 XOR, PC2 faz-frekans algılayıcı

- VCO frekansı veri sayfası bağıntısını tam doğrusal izler; gerçek parçada VCO_IN ≈ 1 V altında durur ve uçlarda eğrilir.
- C1A/C1B uçlarındaki dalga ±V_DD/4 arasındadır; gerçek parçada −0,7 V … V_DD/2’dir (frekans aynıdır).
- DC çözümünde osilatör durur.

### `cd4047b` — Kararsız / tek atımlı multivibratör (CD4047B)

Takma adlar: `cd4047`, `4047`, `hef4047`

Doğrulama: TI SCHS044: OSC periyodu 2,2·R·C, Q periyodu 4,4·R·C, tek atım 2,48·R·C

- RETRIGGER girişi süreyi bir osilatör periyodu (2,2·R·C) uzatır.
- DC çözümünde osilatör durur.

### `cd4541b` — Programlanabilir zamanlayıcı (CD4541B)

Takma adlar: `cd4541`, `4541`, `mc14541`

Doğrulama: TI SCHS085: f = 1/(2,3·R_TC·C_TC); A/B = 00 → 2^13, 01 → 2^10, 10 → 2^8, 11 → 2^16; tek çevrimde yarım periyot sonra çıkış döner

- Osilatör periyodu 2,3·R_TC·C_TC’dir; R_S yalnızca giriş akımını sınırlar.
- Sayaç kalkışta her zaman sıfırlanır; AR ucu yalnızca belgelidir.
- 65536’ya bölmede binlerce osilatör çevrimi çözülür; uzun süreler yavaş ilerler.

### `mcp41010` — SPI sayısal potansiyometre (MCP41010, 10 kΩ, 256 basamak)

Doğrulama: Microchip DS11195: R_WB = R_AB·D/256 + R_W; 16 bitlik çerçeve, C1C0 = 01 yaz, 10 kapat; açılışta D = 0x80

- Direnç uçları besleme rayları arasında kalmalıdır (gerçek parçada koruma diyotları iletir).

### `x9c103` — Yukarı/aşağı sayısal potansiyometre (X9C103, 10 kΩ, 100 basamak)

Takma adlar: `x9c103s`, `x9c103p`

Doğrulama: Renesas FN8222: INC düşen kenarında bir basamak, 99 direnç dilimi, R_W = 40 Ω; uçlarda durur

- CS yükselirken INC yüksekse konum kalıcı belleğe yazılır; bellek yalnızca çalışma süresince saklanır.

### `txb0104` — Yönü kendi bulan 4 kanallı seviye çevirici (TXB0104)

Takma adlar: `txb0104pwr`

Doğrulama: TI SCES650: iki yönlü çeviri, 4 kΩ tutma direnci, OE düşükken bütün uçlar yüksek empedans

- Her iki uç da 4 kΩ ile tutulur; 50 kΩ’dan küçük çekme dirençleriyle ya da açık kollektörlü (I²C) hatlarla kullanılmaz.
- Kenar hızlandırıcısı 15 ns süren 50 Ω’luk sürücüdür.

### `pcf8574` — I²C 8 bit giriş/çıkış genişletici (PCF8574)

Takma adlar: `pcf8574t`

Doğrulama: Yazılan düzeyler, 1 yazılmış bacaktan giriş okuma, adres bacakları ve kesme ucu denendi.

- Yüksek düzey yalnızca zayıf akım kaynağıyla (dirençle) tutulur; yükselen kenardaki kısa süreli güçlü çekme modellenmez.
- Kesme ucu, giriş değiştikten 4 µs sonra çekilir; okuma ya da yazma sırasındaki kaybolan kesme koşulları modellenmez.

### `pcf8574a` — I²C 8 bit giriş/çıkış genişletici (PCF8574A)

Takma adlar: `pcf8574at`

Doğrulama: Yazılan düzeyler, 1 yazılmış bacaktan giriş okuma, adres bacakları ve kesme ucu denendi.

- Yüksek düzey yalnızca zayıf akım kaynağıyla (dirençle) tutulur; yükselen kenardaki kısa süreli güçlü çekme modellenmez.
- Kesme ucu, giriş değiştikten 4 µs sonra çekilir; okuma ya da yazma sırasındaki kaybolan kesme koşulları modellenmez.

### `pcf8575` — I²C 16 bit giriş/çıkış genişletici (PCF8575)

Doğrulama: İki kapının sırayla yazılması ve okunması, adres bacakları ve kesme ucu denendi.

- Yüksek düzey yalnızca zayıf akım kaynağıyla (dirençle) tutulur; yükselen kenardaki kısa süreli güçlü çekme modellenmez.
- Kesme ucu, giriş değiştikten 4 µs sonra çekilir; okuma ya da yazma sırasındaki kaybolan kesme koşulları modellenmez.

### `mcp23008` — I²C 8 bit giriş/çıkış genişletici (MCP23008)

Doğrulama: Yön, çekme direnci, ters çevirme, çıkış ve kesme yazmaçları ile adres bacakları denendi.

- Giriş örneklemesi anlıktır; INT ve veri çıkışının süreleri veri sayfasındaki 0,6–1 µs yerine yayılım gecikmesiyle verilir.

### `mcp23017` — I²C 16 bit giriş/çıkış genişletici (MCP23017)

Doğrulama: Yön, çekme direnci, ters çevirme, çıkış ve kesme yazmaçları ile adres bacakları denendi.

- Giriş örneklemesi anlıktır; INT ve veri çıkışının süreleri veri sayfasındaki 0,6–1 µs yerine yayılım gecikmesiyle verilir.

### `mcp23s17` — SPI 16 bit giriş/çıkış genişletici (MCP23S17)

Doğrulama: Yön, çekme direnci, ters çevirme, çıkış ve kesme yazmaçları ile adres bacakları denendi.

- Giriş örneklemesi anlıktır; INT ve veri çıkışının süreleri veri sayfasındaki 0,6–1 µs yerine yayılım gecikmesiyle verilir.

### `pca9685` — 16 kanallı I²C PWM sürücü (PCA9685)

Doğrulama: Ön bölücü frekansı, kanal görev oranları, tümünü ayarlama, sürekli açık/kapalı bitleri, OE ve açık kollektör kipi denendi.

- Yeni görev oranı bir sonraki PWM çevriminin başında uygulanır; kapatma ve sürekli açık bitleri hemen etkilidir.
- Yazılım sıfırlaması (genel çağrı adresi 0x00, 0x06) ve harici saat girişi (EXTCLK) desteklenmez.

### `pca9685-module` — 16 kanallı servo sürücü kartı (PCA9685)

Takma adlar: `pca9685-servo-driver-board`

Doğrulama: Servo darbe genişliği ve adres köprüsü denendi.

- Yeni görev oranı bir sonraki PWM çevriminin başında uygulanır; kapatma ve sürekli açık bitleri hemen etkilidir.
- Yazılım sıfırlaması (genel çağrı adresi 0x00, 0x06) ve harici saat girişi (EXTCLK) desteklenmez.
- Çıkışlardaki 220 Ω dirençler modele katılıdır; V+ klemensinin ters bağlanma koruması modellenmez.

### `82c55a` — Programlanabilir çevre birimi arayüzü (82C55A)

Takma adlar: `8255`, `8255a`, `82c55`, `i8255`

Doğrulama: Intel 82C55A: kontrol sözcüğü, kip 0/1/2, bit kur/sıfırla, OBF/ACK/STB/IBF/INTR el sıkışması, durum okuma

- Kapı bacaklarındaki tutma (bus-hold) devresi zayıf bir çekme direnci olarak modellenir.
- Zamanlama tek bir yayılma gecikmesiyle verilir; kurulum ve tutma süreleri denetlenmez.

### `82c54` — Programlanabilir sayıcı / zamanlayıcı (82C54)

Takma adlar: `8254`, `8253`, `i8254`

Doğrulama: Intel 82C54: kip 0–5 dalga biçimleri (N, N+1 saat), tek sayılarda kip 3 bakışımsızlığı, BCD, sayıcı kilitleme ve geri okuma

- Zamanlama tek bir yayılma gecikmesiyle verilir; kurulum ve tutma süreleri denetlenmez.
- Her saat kenarı çözülür: MHz mertebesindeki saatlerle uzun süreler yavaş ilerler.

### `ht12e` — Uzaktan kumanda kodlayıcı (HT12E)

Doğrulama: Holtek HT12E: sözcük = 12 bitlik düşük pilot + 1/3 bit eşzamanlama + 12 bit; bit 3 osilatör periyodu (0 = 1 düşük 2 yüksek, 1 = 2 düşük 1 yüksek); en az 4 sözcük

- Osilatör frekansı 3·10⁹/R alınır; besleme gerilimiyle küçük kayması modellenmez.
- Osilatörün dalga biçimi OSC bacaklarında görünmez.

### `ht12d` — Uzaktan kumanda kod çözücü (HT12D)

Doğrulama: Holtek HT12D: adresi tutan art arda 3 sözcükten sonra veri çıkışları güncellenir ve VT yükselir; fOSCD ≈ 50·fOSCE

- Kodlayıcının osilatörü bu entegreninkinin ellide birinden ±%40’tan fazla ayrılırsa sözcükler çözülmez; gerçek tolerans veri sayfasında verilmez.
- Osilatörün dalga biçimi OSC bacaklarında görünmez.

### `pt2262` — Uzaktan kumanda kodlayıcı (PT2262)

Takma adlar: `sc2262`

Doğrulama: Princeton PT2262: 0 = kısa kısa, 1 = uzun uzun, boşta = kısa uzun; eşzamanlama 4α yüksek 124α düşük; TE düşükken 4 sözcük

- Darbe birimi α = R/5,36·10¹⁰ s alınır (4,7 MΩ ile 88 µs, yani 350 µs’lik kısa darbe); besleme gerilimiyle kayması modellenmez.
- Osilatörün dalga biçimi OSC bacaklarında görünmez.

### `pt2272-m4` — Uzaktan kumanda kod çözücü, anlık çıkışlı (PT2272-M4)

Takma adlar: `pt2272`, `sc2272`, `sc2272-m4`

Doğrulama: Princeton PT2272: adresi tutan art arda 2 sözcükten sonra VT ve veri çıkışları; M4: sinyal kesilince çıkışlar sıfırlanır

- Kod çözücünün osilatörü kodlayıcınınkinin 2,5 – 8 katı arasında değilse sözcükler çözülmez (veri sayfasının koşulu).
- Veri hanesinde boşta (F) 0 sayılır.
- Osilatörün dalga biçimi OSC bacaklarında görünmez.

### `mt8870` — Telefon tuş tonu çözücü (DTMF, MT8870)

Takma adlar: `mt8870d`, `cm8870`, `ht9170`

Doğrulama: Zarlink MT8870D: ton çifti → Q4…Q1; ESt → R·C yönlendirmesi → StD; eşik 0,46·VDD; GT kapasitörü üç durumlu sürer

- 3,579545 MHz kristalin iki OSC bacağına bağlı olması aranır; salınımı çözülmez.
- Frekans sapması için veri sayfasının kabul (±%1,5) ve ret (±%3,5) sınırları ayrıca denetlenmez: en yakın ton seçilir.
- Sinyal 8 kHz ile örneklenir; 125 µs’den kısa ayrıntılar görülmez.

### `max7219` — 8 haneli LED gösterge sürücüsü (MAX7219)

Takma adlar: `max7221`

Doğrulama: R_SET tablosu, Code B çözümü, tarama sınırı, parlaklık oranı ve DOUT zinciri denendi.

- DIN’den gelen bitler LOAD yükselişinde yazmaca geçer; MAX7221’in CS seçimi ve eğim denetimi modellenmez.
- Parlaklık (1/32 … 31/32 PWM) ortalama akım olarak uygulanır; 1/32’lik dilimler tek tek üretilmez.
- Tepe segment akımı ISET direncinden \( 40\,\text{mA}\,(11{,}8\,\text{k}\Omega / R_{SET})^{0{,}8} \) ile bulunur (veri sayfası tablosuna ±%5).
- Tarama hızı parametredir (varsayılan 100 Hz); akım ortalamaları bundan etkilenmez.

### `max7219-digit-module` — 8 haneli 7 segment gösterge modülü (MAX7219)

Takma adlar: `max7219-8-digit-display`

Doğrulama: LedControl ile sayı ve karakter yazma, zincirleme iki modül denendi.

- DIN’den gelen bitler LOAD yükselişinde yazmaca geçer; MAX7221’in CS seçimi ve eğim denetimi modellenmez.
- Parlaklık (1/32 … 31/32 PWM) ortalama akım olarak uygulanır; 1/32’lik dilimler tek tek üretilmez.
- Tarama tek tek üretilmez: görüntü yazmaçlardan, besleme akımı yanan LED sayısından hesaplanır.

### `max7219-matrix-module` — 8×8 LED matris modülü (MAX7219)

Takma adlar: `max7219-dot-matrix-module`

Doğrulama: Satır/sütun yerleşimi ve parlaklık LedControl ile denendi.

- DIN’den gelen bitler LOAD yükselişinde yazmaca geçer; MAX7221’in CS seçimi ve eğim denetimi modellenmez.
- Parlaklık (1/32 … 31/32 PWM) ortalama akım olarak uygulanır; 1/32’lik dilimler tek tek üretilmez.
- Tarama tek tek üretilmez: görüntü yazmaçlardan, besleme akımı yanan LED sayısından hesaplanır.

### `tm1637` — 6 haneli LED sürücü ve tuş tarayıcı (TM1637)

Doğrulama: Başla/bitir koşulları, onay biti, otomatik adres, parlaklık ve tuş kodları (0xF7 …) denendi.

- Ortak anotlu göstergeler içindir: GRID uçları VDD’ye bağlar, SEG uçları 30 mA’e kadar toprağa çeker (veri sayfası orta değeri).
- Parlaklık (1/16 … 14/16) ortalama segment akımı olarak uygulanır.
- Tuşlar yalnız K1/K2 bağlıysa taranır; aynı anda basılan iki tuştan biri okunur.

### `tm1637-module` — 4 haneli gösterge modülü (TM1637)

Takma adlar: `tm1637-4-digit-display`

Doğrulama: TM1637Display kütüphanesiyle sayı, iki nokta ve parlaklık denendi.

- Tarama tek tek üretilmez: görüntü yazmaçlardan, besleme akımı yanan LED sayısından hesaplanır.
- İkinci hanenin nokta biti (bit 7) saat göstergesindeki iki noktayı yakar.

### `ws2811` — Adreslenebilir üç kanallı LED sürücü (WS2811)

Doğrulama: Çıkış akımları ve zincirde ikinci yongaya aktarılan bitler denendi.

- Her çıkış, 256 kademeli PWM’in ortalaması olan 0–18,5 mA akım çeker; 400 Hz’lik PWM dalgası üretilmez.
- Hızlı ve yavaş kip (SET) aynı eşikle çözülür: 0,56 µs’den uzun darbe 1’dir.

### `ws2812b` — Adreslenebilir RGB LED (WS2812B / SK6812)

Takma adlar: `ws2812`, `neopixel`, `sk6812`, `ws2812b-strip`

Doğrulama: Bit zamanlaması, zincirleme, çekilen akım ve 50 µs sıfırlama aralığı denendi.

- Renk kanalları ortalama akımla modellenir: \( I = N_{LED}\,(0{,}6\,\text{mA}) + \sum I_{kanal}\,d/255 \); PWM dalgası üretilmez.
- Veri sırası yeşil–kırmızı–mavidir. 3,3 V’luk kartla 5 V beslemede çalışır (V_IH = 2,7 V), eski WS2812 sürümleri 3,5 V ister.
- SK6812’nin dört kanallı (RGBW) türü modellenmez.

### `oled-ssd1306` — OLED ekran modülü 128×64 (SSD1306, I²C)

Takma adlar: `oled`, `oled-128x64`

Doğrulama: Adresleme kipleri, yön ve ters görüntü komutları, doldurma pompası, COM yerleşimi ve besleme akımı denendi.

- Donanımsal kaydırma komutları kabul edilir ama görüntü kaydırılmaz.
- Enerji verildiğinde belleğin rastgele içeriği yerine boş görüntü varsayılır.

### `oled-ssd1306-128x32` — OLED ekran modülü 128×32 (SSD1306, I²C)

Takma adlar: `oled-128x32`, `oled-0_91-i2c`

Doğrulama: Adresleme kipleri, yön ve ters görüntü komutları, doldurma pompası, COM yerleşimi ve besleme akımı denendi.

- Donanımsal kaydırma komutları kabul edilir ama görüntü kaydırılmaz.
- Enerji verildiğinde belleğin rastgele içeriği yerine boş görüntü varsayılır.

### `oled-sh1106` — OLED ekran modülü 128×64 (SH1106, I²C)

Takma adlar: `oled-1_3-i2c`

Doğrulama: Adresleme kipleri, yön ve ters görüntü komutları, doldurma pompası, COM yerleşimi ve besleme akımı denendi.

- Donanımsal kaydırma komutları kabul edilir ama görüntü kaydırılmaz.
- Enerji verildiğinde belleğin rastgele içeriği yerine boş görüntü varsayılır.

### `oled-ssd1306-spi` — OLED ekran modülü 128×64 (SSD1306, SPI)

Takma adlar: `oled-spi`

Doğrulama: SPI ile komut ve veri, sıfırlama ucu ve görüntü denendi.

- Donanımsal kaydırma komutları kabul edilir ama görüntü kaydırılmaz.
- Enerji verildiğinde belleğin rastgele içeriği yerine boş görüntü varsayılır.

### `tft-st7735-80x160` — Renkli TFT modülü 80×160 (ST7735, SPI)

Takma adlar: `tft-0_96-st7735`

Doğrulama: Pencere, yön, renk sırası, renk derinliği, ters renk, kaydırma, sıfırlama ve arka aydınlatma denendi.

- Cam, belleğin 26. sütunundan ve 1. satırından başlar (Adafruit INITR_MINI160x80_PLUGIN yerleşimi).
- Görüntü belleğinin geri okunması (RAMRD) ve gama ayarları modellenmez.
- Girişler 3,3 V içindir: 5 V çıkışlı kartla sürerken gerçek devrede seviye çevirici gerekir, model bunu denetlemez.

### `tft-st7735-128x160` — Renkli TFT modülü 128×160 (ST7735, SPI)

Takma adlar: `tft-1_8-st7735`

Doğrulama: Pencere, yön, renk sırası, renk derinliği, ters renk, kaydırma, sıfırlama ve arka aydınlatma denendi.

- Yerleşim ve renk sırası siyah etiketli panelinkidir (Adafruit INITR_BLACKTAB); yeşil etiketliler 2 sütun, 1 satır kayıktır.
- Görüntü belleğinin geri okunması (RAMRD) ve gama ayarları modellenmez.
- Girişler 3,3 V içindir: 5 V çıkışlı kartla sürerken gerçek devrede seviye çevirici gerekir, model bunu denetlemez.

### `tft-st7789-240x240` — Renkli TFT modülü 240×240 (ST7789, SPI)

Takma adlar: `tft-1_3-st7789`

Doğrulama: Pencere, yön, renk sırası, renk derinliği, ters renk, kaydırma, sıfırlama ve arka aydınlatma denendi.

- Seçim ucu olmayan gerçek modüller SPI kip 2 ya da 3 ister; model kip 0 ile de çalışır.
- Görüntü belleğinin geri okunması (RAMRD) ve gama ayarları modellenmez.
- Girişler 3,3 V içindir: 5 V çıkışlı kartla sürerken gerçek devrede seviye çevirici gerekir, model bunu denetlemez.

### `tft-ili9341` — Dokunmatik TFT modülü 240×320 (ILI9341, SPI)

Takma adlar: `tft-2_4-ili9341`, `tft-2_8-ili9341`

Doğrulama: Pencere, yön, renk sırası, renk derinliği, ters renk, kaydırma, sıfırlama ve arka aydınlatma denendi.

- Dokunmatik ham değerleri 200…3800 aralığındadır (soldan sağa, yukarıdan aşağı); gerçek modüller tek tek ayarlanmalıdır.
- Görüntü belleğinin geri okunması (RAMRD) ve gama ayarları modellenmez.
- Girişler 3,3 V içindir: 5 V çıkışlı kartla sürerken gerçek devrede seviye çevirici gerekir, model bunu denetlemez.

### `tft-ili9488` — Dokunmatik TFT modülü 320×480 (ILI9488, SPI)

Takma adlar: `tft-3_5-ili9488`

Doğrulama: Pencere, yön, renk sırası, renk derinliği, ters renk, kaydırma, sıfırlama ve arka aydınlatma denendi.

- Dokunmatik ham değerleri 200…3800 aralığındadır (soldan sağa, yukarıdan aşağı); gerçek modüller tek tek ayarlanmalıdır.
- Seri hattan 18 bit (piksel başına 3 bayt) ya da 3 bit renk kabul eder; 16 bit renk gerçek entegrede de çalışmaz.
- Görüntü belleğinin geri okunması (RAMRD) ve gama ayarları modellenmez.
- Girişler 3,3 V içindir: 5 V çıkışlı kartla sürerken gerçek devrede seviye çevirici gerekir, model bunu denetlemez.

### `lcd-pcd8544` — Nokia 5110 grafik LCD modülü 84×48 (PCD8544)

Takma adlar: `nokia-5110-lcd`, `pcd8544`

Doğrulama: Yatay ve dikey adresleme, karşıtlık, ters görüntü ve kapalı kip denendi.

- Karşıtlık, V_LCD = 3,06 V + 0,06 V · V_OP bağıntısıyla hesaplanır; sıcaklık katsayısı ve eğim oranı (bias) etkisizdir.
- Arka ışık ucu LED anodu sayılır (3,3 V verilince yanar); bazı kartlarda uç ters çalışır.

### `lcd-i2c-backpack` — I²C karakter LCD sırt kartı (PCF8574)

Takma adlar: `pcf8574-lcd-backpack`

Doğrulama: LCD2004 ile metin yazma, meşgul bayrağı okuma, arka ışık ve karşıtlık denendi.

- Yarı çift yönlü çıkışların yükselen kenardaki kısa süreli güçlü çekmesi modellenmez.
- D0–D3 kartta bağlı değildir; LCD 4 bit kipinde sürülür.

### `multimeter-handheld` — El tipi multimetre (dört yuvalı)

Takma adlar: `multimeter-4-jack`

Doğrulama: Gerilim, akım ve direnç okumaları; mA ve A yuvalarının şönt düşümü

- Alet devrenin bir parçasıdır: gerilim kiplerinde VΩ–COM arasında 10 MΩ, A–COM arasında her kipte 0,1 Ω şönt vardır; direnç, süreklilik ve diyot kiplerinde VΩ–COM arasına sınama kaynağı bağlanır (0,5 V / 1 kΩ ve 2,8 V / 2,2 kΩ).
- Ortalama, gerçek etkin değer ve frekans, geçici durum analizinde bir ölçüm penceresi (varsayılan 0,2 s) üzerinden hesaplanır; pencere dolana kadar o ana kadarki değer gösterilir. DC çalışma noktasında AC ve frekans okuması 0'dır.
- Otomatik kademe varsayılır (kademe hatası, sayım çözünürlüğü, doğruluk sınıfı yoktur). Sigorta atması modellenmez: aşırı akım yalnızca uyarı olarak bildirilir. Kapasite, sıcaklık ve transistör sınama kipleri yoktur.
- mA yuvasına kablo takılıysa akım oradan (1 Ω şönt, 0,4 A sigorta) ölçülür; A yuvası bu sırada yalnızca 0,1 Ω'luk bir şönttür.

### `oscilloscope-4-channel` — Osiloskop (2–4 kanal)

Takma adlar: `scope-4-channel`

Doğrulama: Dört kanalda tepe-tepe, etkin değer ve frekans; ortak tetikle hizalı izler

- Her kanal toprağa göre 1 MΩ giriş direncidir (giriş kapasitesi ve prob zayıflatması modellenmez); iki kanalın toprağı ortaktır.
- Yakalama: yükselen kenar tetiği, süpürme başına 120 nokta (10 bölme), kabul edilen zaman adımları arasında doğrusal ara değerleme. Tetik gelmezse serbest süpürme yapılır. Ön tetik belleği, tek atış kipi ve bant genişliği sınırı yoktur.
- İz yalnızca geçici durum ve canlı simülasyonda oluşur; DC çalışma noktasında kanalın seviyesinde düz çizgi gösterilir.
- Bütün kanallar aynı tetikle süpürülür. Dış tetik (EXT) girişi yalnızca 1 MΩ'luk bir yüktür, tetik kaynağı olarak seçilemez.
- Toprak ucu olmayan alette ölçüm devrenin toprağına göredir.

### `function-generator-2-channel` — Fonksiyon üreteci (iki kanal)

Takma adlar: `dds-generator-2-channel`

Doğrulama: Her kanalda tepe, etkin değer, frekans, görev oranı ve 50 Ω yük bölücüsü

- İdeal dalga biçimi kaynağı ve 50 Ω çıkış direnci: genlik yüksüz tepe değeridir, yük altında bölünür. Bozulma, örnekleme basamakları ve bant genişliği modellenmez.
- Kanalların toprağı ortaktır ve devrenin toprağına bağlıdır. Kipleme, süpürme ve keyfî dalga biçimi yoktur; dış giriş (EXT) yalnızca yüktür.
- AC (frekans) taramasında giriş kaynağı olarak tek kanallı üreteç ya da AC gerilim kaynağı kullanılır.
- Ayarlar çalışırken değiştirilirse canlı simülasyon yeni değerlerle yeniden başlar.

### `panel-meter` — İbreli panel ölçer (DC)

Doğrulama: Voltmetrenin çektiği akım, ampermetrenin gerilim düşümü ve ibre konumu

- Bobin, tam skala akımından (voltmetre) ya da 75 mV'luk şöntten (ampermetre) hesaplanan bir dirençtir. İbre birinci dereceden gecikmeyle yerine oturur; salınım ve skala hatası (% 2,5 sınıfı) yoktur.
- İbre ters akımda sola, tam skalanın üstünde sağa dayanır.

### `panel-voltmeter` — Dijital panel voltmetre (3 telli)

Doğrulama: Ondalık basamak geçişleri, besleme alt sınırı, aralık aşımı ve giriş direnci

- Üç haneli gösterge 10 V altında iki, 100 V altında bir ondalık basamak verir. Ölçüm 0,3 s'de bir yenilenir; doğruluk sınıfı ve ayar trimpotu yoktur.

### `logic-analyzer` — Mantık çözümleyici (8 kanal)

Takma adlar: `logic-analyzer-8`

Doğrulama: Kare dalgaların frekansı, geçiş sayısı, kanal seviyeleri ve ekran izi

- Geçiş anları örnekleme dönemine (24 MHz'te 41,7 ns) yuvarlanır; kanal başına son 1024 geçiş saklanır. Eşik 0,8 V / 1,5 V'tur.
- Protokol çözme bilgisayardaki programın işidir ve yoktur. CLK girişi örneklemede kullanılmaz.
- Yakalama 1. kanalın yükselen kenarına hizalanır; kenar yoksa son ekran genişliği gösterilir.

### `usb-programmer` — USB programlayıcı kart

Doğrulama: Besleme uçlarının gerilimi ve akım sınırı, veri uçlarının yüksek direnci

- Kartın devreye etkisi beslemesidir: USB'den 5 V (0,5 A) ve düzenleyiciden 3,3 V (0,2 A). Programlama sinyalleri üretilmez, veri uçları yüksek dirençlidir.
- Denetleyicinin programı benzetimde "Kod" sekmesinden verilir; programlayıcıya gerek yoktur.

### `arduino-uno` — Arduino Uno R3

Takma adlar: `arduino-uno-r3`, `uno`, `uno-r3`

Doğrulama: Özgün AVR aygıt yazılımlarının ve defterlerin yürütülmesi: G/Ç zamanlaması, PWM, USART, ADC, kesme

- HEX çalıştırırken ATmega328P çekirdeği ve çevre birimleri avr8js ile emüle edilir: AVR komut kümesi, kesmeler, G/Ç (D0–D13, A0–A5), zamanlayıcı 0/1/2 (PWM), USART0 (bayt düzeyinde) ve ADC. EEPROM, SPI, I²C, gözetim zamanlayıcısı, uyku kipleri ve önyükleyici emüle EDİLMEZ; bunları kullanan programları defter olarak çalıştırın.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.
- USART bayt düzeyindedir: gönderilen son 4096 bayt bileşen durumunda (serialOutput), gönderilen baytların toplamı serialBytes ile raporlanır; D1 (TX) bacağında bit düzeyinde dalga biçimi üretilmez. Bayt süresi yazılımın kurduğu bit hızından hesaplanır. Alınan baytlar "serialInput" durum alanıyla verilir (en çok 4096 bayt kuyrukta bekler).
- Giriş bacakları ve ADC, eşzamanlama aralığında (varsayılan 20 µs) örneklenir; çıkış kenarları çevrim hassasiyetindedir.
- Kart üzeri bileşenler (LED, kristal, USB–seri dönüştürücü, gerilim düzenleyiciler) modellenmez: USB beslemede 5V ve 3V3 bacakları ideal kaynak + küçük seri dirençtir. USB kapalıyken VIN ucundan 1 V düşümlü düzenleyici beslenir.
- G/Ç elektriksel modeli basitleştirilmiştir (sabit çıkış direnci, ideal eşikler); koruma diyotları ve bacak başına akım sınırı (40 mA) modellenmez.
- Kart üzerindeki sıfırlama düğmesi işlemciyi doğrudan sıfırlamada tutar; RESET başlık bacağına bağlı dış devre düğmeye basıldığını görmez (düğmenin hattı toprağa çekmesi ve karttaki 10 kΩ çekme direnci modellenmez).

### `arduino-nano` — Arduino Nano (Classic)

Takma adlar: `arduino-nano-classic`, `nano`, `arduino-nano-v3`

Doğrulama: Özgün AVR aygıt yazılımlarının ve defterlerin yürütülmesi: G/Ç zamanlaması, PWM, USART, ADC, kesme

- HEX çalıştırırken ATmega328P çekirdeği ve çevre birimleri avr8js ile emüle edilir: AVR komut kümesi, kesmeler, G/Ç (D0–D13, A0–A5), zamanlayıcı 0/1/2 (PWM), USART0 (bayt düzeyinde) ve ADC. EEPROM, SPI, I²C, gözetim zamanlayıcısı, uyku kipleri ve önyükleyici emüle EDİLMEZ; bunları kullanan programları defter olarak çalıştırın.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.
- USART bayt düzeyindedir: gönderilen son 4096 bayt bileşen durumunda (serialOutput), gönderilen baytların toplamı serialBytes ile raporlanır; D1 (TX) bacağında bit düzeyinde dalga biçimi üretilmez. Bayt süresi yazılımın kurduğu bit hızından hesaplanır. Alınan baytlar "serialInput" durum alanıyla verilir (en çok 4096 bayt kuyrukta bekler).
- Giriş bacakları ve ADC, eşzamanlama aralığında (varsayılan 20 µs) örneklenir; çıkış kenarları çevrim hassasiyetindedir.
- Kart üzeri bileşenler (LED, kristal, USB–seri dönüştürücü, gerilim düzenleyiciler) modellenmez: USB beslemede 5V ve 3V3 bacakları ideal kaynak + küçük seri dirençtir. USB kapalıyken VIN ucundan 1 V düşümlü düzenleyici beslenir.
- G/Ç elektriksel modeli basitleştirilmiştir (sabit çıkış direnci, ideal eşikler); koruma diyotları ve bacak başına akım sınırı (40 mA) modellenmez.
- Kart üzerindeki sıfırlama düğmesi işlemciyi doğrudan sıfırlamada tutar; RESET başlık bacağına bağlı dış devre düğmeye basıldığını görmez (düğmenin hattı toprağa çekmesi ve karttaki 10 kΩ çekme direnci modellenmez).

### `arduino-pro-mini` — Arduino Pro Mini (5 V, 16 MHz)

Takma adlar: `pro-mini`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- USB girişi yoktur; "USB'den besleniyor" ayarı programlama kablosunun 5 V vermesi demektir.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `arduino-mega-2560` — Arduino Mega 2560

Takma adlar: `arduino-mega`, `mega2560`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `arduino-leonardo` — Arduino Leonardo

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `arduino-micro` — Arduino Micro

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `pro-micro` — SparkFun Pro Micro (ATmega32U4)

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `arduino-due` — Arduino Due (SAM3X8E)

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- SPI hattı yalnızca ICSP başlığındadır (kütüphane parçasında bu başlık yoktur).
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `arduino-nano-every` — Arduino Nano Every (ATmega4809)

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `arduino-nano-33` — Arduino Nano 33 ailesi (3,3 V)

Takma adlar: `arduino-nano-33-iot`, `arduino-nano-33-ble`, `arduino-nano-rp2040-connect`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Wi-Fi, Bluetooth ve kart üzerindeki algılayıcılar benzetilmez.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `xiao-samd21` — Seeed XIAO SAMD21

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `xiao-rp2040` — Seeed XIAO RP2040

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `xiao-esp32c3` — Seeed XIAO ESP32-C3

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Kartta programın kullanabileceği bir LED yoktur (LED_BUILTIN tanımsızdır). Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz); Bluetooth benzetilmez.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `esp32` — ESP32 geliştirme kartı

Takma adlar: `esp32-devkit`, `esp32-devkit-v1`, `esp32-wroom`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- GPIO6–GPIO11 modülün flash belleğine bağlıdır ve kullanılamaz. Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz); Bluetooth, dokunmatik uçlar ve FreeRTOS görevleri benzetilmez.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `esp8266` — ESP8266 (NodeMCU, D1 mini)

Takma adlar: `nodemcu`, `esp8266-nodemcu`, `wemos-d1-mini`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz). A0 girişi kartlarda 0–3,3 V aralığındadır.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `esp-12f` — ESP-12F (ESP8266 modülü)

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Modülün ADC girişi 0–1 V aralığındadır. EN ucu yüksek olmadan modül çalışmaz. Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz).
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `raspberry-pi-pico` — Raspberry Pi Pico (RP2040 / RP2350)

Takma adlar: `pico`, `raspberry-pi-pico-2`, `rp2040`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- MicroPython, PIO, ikinci çekirdek ve USB aygıt işlevleri benzetilmez; program Arduino diliyle yazılır.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `raspberry-pi-pico-w` — Raspberry Pi Pico W

Takma adlar: `pico-w`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Wi-Fi sanal ağda çalışır (gerçek ağa çıkmaz); Bluetooth benzetilmez; kart LED'i (LED_BUILTIN) kablosuz yongaya bağlıdır ve yalnızca durum olarak gösterilir.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-rp2040` — RP2040 (QFN-56)

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Çekirdek düzenleyicisi, flash belleği ve kristal bağlantıları denetlenmez; program doğrudan yongaya yüklenmiş sayılır.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `stm32-blue-pill` — STM32F103C8T6

Takma adlar: `stm32`, `stm32f103`, `mcu-stm32f103`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-stm32f4` — STM32F401 / F411 (48 bacak)

Takma adlar: `mcu-stm32f401`, `mcu-stm32f411`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `stm32-black-pill` — STM32F411 Black Pill

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `stm32-nucleo-f401re` — STM32 Nucleo-F401RE

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-stm32f030` — STM32F030F4P6

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `raspberry-pi` — Raspberry Pi (40 uçlu başlık)

Takma adlar: `raspberry-pi-3`, `raspberry-pi-4`, `raspberry-pi-zero-2-w`, `raspberry-pi-zero-w`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Linux ve Python çalıştırılmaz: GPIO bacakları, BCM numarasıyla, Arduino diliyle yazılmış programla sürülür. Analog giriş yoktur.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-atmega328` — ATmega48/88/168/328

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları Arduino Uno ile aynıdır: PD0–PD7 = 0–7, PB0–PB5 = 8–13, PC0–PC5 = A0–A5, PB6/PB7 = 20/21.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-atmega8` — ATmega8A

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları Arduino Uno ile aynıdır; donanım PWM çıkışları 9, 10 ve 11 numaralardadır.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-atmega32u4` — ATmega32U4

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları Arduino Leonardo ile aynıdır. USB aygıt işlevleri (klavye, fare) benzetilmez; Serial, USB seri bağlantı noktasıdır.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-atmega1284` — ATmega644P / ATmega1284P

Takma adlar: `mcu-atmega644`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları: PB0–PB7 = 0–7, PD0–PD7 = 8–15, PC0–PC7 = 16–23, PA0–PA7 = 24–31 (A0–A7).
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-atmega32` — ATmega16A / ATmega32A

Takma adlar: `mcu-atmega16`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları: PB0–PB7 = 0–7, PD0–PD7 = 8–15, PC0–PC7 = 16–23, PA0–PA7 = 24–31 (A0–A7).
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-attiny85` — ATtiny25/45/85

Takma adlar: `mcu-attiny25`, `mcu-attiny45`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları: PB0–PB4 = 0–4; A1 = PB2, A2 = PB4, A3 = PB3. Serial yazılımla üretilir (RX = PB1, TX = PB0).
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-attiny13` — ATtiny13A

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları: PB0–PB4 = 0–4; A1 = PB2, A2 = PB4, A3 = PB3. Seri kapısı ve I²C birimi yoktur.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-attiny84` — ATtiny24/44/84

Takma adlar: `mcu-attiny24`, `mcu-attiny44`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları: PA0–PA7 = 0–7 (A0–A7), PB2 = 8, PB1 = 9, PB0 = 10.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-attiny2313` — ATtiny2313A

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Bacak numaraları: PD0 = 0, PD1 = 1, PD2–PD6 = 4–8, PB0–PB7 = 9–16. ADC yoktur.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-8051` — AT89C51 / AT89S52 (8051)

Takma adlar: `mcu-at89c51`, `mcu-at89s52`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla sürülür. Bacak adları P1_0 biçimindedir (P0 = 0–7, P1 = 8–15, P2 = 16–23, P3 = 24–31). Açılışta kapı çıkışları yüksek empedanstadır.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-at89c2051` — AT89C2051

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, P1_0 / P3_0 adlarıyla sürülür.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-pic12` — PIC12F629 / 675 / 683

Takma adlar: `mcu-pic12f675`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, GP0–GP5 adlarıyla sürülür.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-pic16f628` — PIC16F628A / PIC16F84A

Takma adlar: `mcu-pic16f84`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, RA0–RA7, RB0–RB7 adlarıyla sürülür.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-pic16f690` — PIC16F690

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, RA0–RA5, RB4–RB7, RC0–RC7 adlarıyla sürülür.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-pic-28` — PIC16F876A / 886, PIC18F2550

Takma adlar: `mcu-pic16f876`, `mcu-pic16f886`, `mcu-pic18f2550`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, RA0–RA7, RB0–RB7, RC0–RC7 adlarıyla sürülür.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-pic-40` — PIC16F877A / 887, PIC18F452 / 4520 / 4550

Takma adlar: `mcu-pic16f877`, `mcu-pic16f887`, `mcu-pic18f4550`, `mcu-pic18f452`

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu (HEX) çalıştırılmaz: bacaklar Arduino diliyle yazılmış programla, RA0–RE2 adlarıyla sürülür.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-msp430g2` — MSP430G2452 / G2553

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu çalıştırılmaz; program Energia (Arduino) diliyle, P1_0 biçimindeki bacak adlarıyla yazılır.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-8085` — Intel 8085

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu çalıştırılmaz: işlemcinin yerine bacaklar Arduino diliyle yazılmış sürücü programla (AD0–AD7, ADR8–ADR15, ALE, RD, WR) sürülür; bellek ve çevre birimi devreleri böyle denenir. Komut çevrimi zamanlaması üretilmez.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-z80` — Zilog Z80

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu çalıştırılmaz: işlemcinin yerine bacaklar Arduino diliyle yazılmış sürücü programla (ADR0–ADR15, D0–D7, MREQ, RD, WR) sürülür; bellek ve çevre birimi devreleri böyle denenir. Komut çevrimi zamanlaması üretilmez.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `mcu-65c02` — WDC 65C02

Doğrulama: Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması

- Makine kodu çalıştırılmaz: işlemcinin yerine bacaklar Arduino diliyle yazılmış sürücü programla (ADR0–ADR15, D0–D7, RWB, PHI2) sürülür; bellek ve çevre birimi devreleri böyle denenir. Komut çevrimi zamanlaması üretilmez.
- Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.
- Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının çoğu) satır numarasıyla bildirilir. Wi-Fi yalnız ESP32, ESP8266 ve Pico W'de ve sanal ağda çalışır; Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.
- Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.

### `own-part` — Kullanıcının tanımladığı parça

Doğrulama: Her kural türünün ucundaki gerilim ve akım, elle hesapla

- Davranış kullanıcının seçtiği kurallardan oluşur; gerçek bir parçanın veri sayfasıyla karşılaştırılmamıştır.
- Mantık girişlerinin eşiği beslemenin yarısıdır; çıkış direnci 50 Ω alınır. Gecikme, sıcaklık ve sınır değerler modellenmez.

