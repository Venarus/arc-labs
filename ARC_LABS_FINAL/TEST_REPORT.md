# TEST_REPORT — Test Raporu

> Bu dosya `npm run reports` komutuyla (`scripts/generate-reports.mjs`) **ölçüm ve test çıktılarından otomatik üretilir**; elle düzenlemeyin.
> Sürüm: Arc Labs 0.15.0. Kaynak dosyalar: `tests/results/unit-integration-summary.json`, `tests/e2e/results/e2e-summary.json`, `tests/e2e/results/e2e-results.xml`, `release/release-verification.json`.

## 1. Özet

| Test grubu | Kaynak | Dosya | Test | Geçen | Başarısız | Atlanan | Süre |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `@notreda/core` | PC 1 | 12 | 151 | 151 | 0 | 0 | 8,0 s |
| `@notreda/engine3d` | PC 2 | 41 | 514 | 514 | 0 | 0 | 10,2 s |
| `@notreda/components` | PC 3 | 10 | 87 | 87 | 0 | 0 | 10,3 s |
| `@notreda/simulation` | PC 4 | 76 | 1.516 | 1.503 | 0 | 13 | 67,8 s |
| `@notreda/pcb-schematic` | PC 5 | 22 | 353 | 353 | 0 | 0 | 20,8 s |
| `@notreda/desktop` | PC 1 (shell) + integration | 21 | 280 | 280 | 0 | 0 | 32,2 s |
| `tests/ (cross-module)` | integration | 69 | 658 | 657 | 1 | 0 | 75,5 s |
| Uçtan uca (gerçek uygulama) | entegrasyon | 43 | 224 | 224 | 0 | 0 | 919,3 s |
| **Toplam** |  | **294** | **3.783** | **3.769** | **1** | **13** |  |

- Birim/entegrasyon/doğruluk testleri: 26.12.2026 14:56 (Node v26.13.0, vitest).
- Uçtan uca testler: 26.12.2026 14:52; çıkış kodu 0.
- **1 test başarısızdır** (aşağıda); 13 test koşulmamıştır: sınadığı özellik o kartta yoktur (analog girişi ya da PWM çıkışı olmayan mikrodenetleyiciler, `packages/simulation/tests/sketch/every-board.test.ts`) ya da karşılaştırma programı kurulu değildir.

### Başarısız testler

- `tests/ (cross-module)` — tests/integration/robot-track.test.ts: robot track the line follower drives a lap: program, driver, motors, wheels and sensors in one loop

## 2. Testler nasıl çalışır

| Katman | Ne sınanır | Sahte (mock) kullanımı |
| --- | --- | --- |
| Paket testleri (`packages/*`, `apps/desktop`) | Her modülün kendi birim ve bileşen testleri; modül geliştiricilerinin yazdığı testler entegrasyon çalışma alanında aynen çalıştırılır | Modüllerin kendi test ikizleri (yalnızca kendi sınırlarında) |
| Modüller arası testler (`tests/unit`, `tests/integration`, `tests/accuracy`) | Gerçek bileşen kütüphanesi + çekirdek komutları + uygulamanın kendi çevirici katmanı + gerçek simülasyon motoru / şematik-PCB motoru | **Yok.** Tek fark: motor, iş parçacığı (worker) yerine test sürecinde çağrılır |
| Uçtan uca (`tests/e2e`) | Gerçek Electron uygulaması; bileşenler kütüphane panelinden alınır, fareyle yerleştirilir, kablolar kablo aracıyla çizilir, değerler özellikler paneline yazılır | **Yok** (yalnızca yerel dosya aç/kaydet pencereleri sabit yanıtla değiştirilir). `tests/e2e/shell` altındaki kabuk testleri bilinçli olarak modülsüz başlatılır ve modül sözleşmesini test ikizleriyle sınar |

Uçtan uca testler ekran dışı, odak almayan pencerelerde ve her test dosyası için boş bir kullanıcı profiliyle çalışır; kullanıcının kendi profiline dokunulmaz.

## 3. Modüller arası testler (`tests/`)

### `tests/accuracy/datasheet.test.ts` — 57/57

- ✔ parts of the library in the test circuits of their data sheets 1N4148: iletim gerilimi, I_F = 10 mA
- ✔ parts of the library in the test circuits of their data sheets 1N4007: iletim gerilimi, I_F = 1 A
- ✔ parts of the library in the test circuits of their data sheets 1N5819: iletim gerilimi, I_F = 0,1 A
- ✔ parts of the library in the test circuits of their data sheets 1N5819: iletim gerilimi, I_F = 1 A
- ✔ parts of the library in the test circuits of their data sheets 1N5819: iletim gerilimi, I_F = 3 A
- ✔ parts of the library in the test circuits of their data sheets 1N5822: iletim gerilimi, I_F = 3 A
- ✔ parts of the library in the test circuits of their data sheets 1N4733A: Zener gerilimi, I_Z = 49 mA
- ✔ parts of the library in the test circuits of their data sheets DB107: bir diyodun gerilimi, I_F = 1 A
- ✔ parts of the library in the test circuits of their data sheets LED 5 mm, kırmızı: iletim gerilimi, I_F = 10 mA
- ✔ parts of the library in the test circuits of their data sheets RGB LED 5 mm, kırmızı: iletim gerilimi, I_F = 20 mA
- ✔ parts of the library in the test circuits of their data sheets RGB LED 5 mm, mavi: iletim gerilimi, I_F = 20 mA
- ✔ parts of the library in the test circuits of their data sheets Yedi parçalı gösterge: bir parçanın gerilimi, I_F = 10 mA
- ✔ parts of the library in the test circuits of their data sheets 2N3904: akım kazancı h_FE, I_C = 0,1 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3904: akım kazancı h_FE, I_C = 1 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3904: akım kazancı h_FE, I_C = 10 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3904: akım kazancı h_FE, I_C = 50 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3904: akım kazancı h_FE, I_C = 100 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3904: V_CE(sat), I_C = 10 mA, I_B = 1 mA
- ✔ parts of the library in the test circuits of their data sheets 2N3904: V_BE(sat), I_C = 10 mA, I_B = 1 mA
- ✔ parts of the library in the test circuits of their data sheets 2N3906: akım kazancı h_FE, I_C = 1 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3906: akım kazancı h_FE, I_C = 10 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3906: akım kazancı h_FE, I_C = 50 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3906: akım kazancı h_FE, I_C = 100 mA, V_CE = 1 V
- ✔ parts of the library in the test circuits of their data sheets 2N3906: V_CE(sat), I_C = 10 mA, I_B = 1 mA
- ✔ parts of the library in the test circuits of their data sheets 2N5457: I_DSS, V_DS = 15 V, V_GS = 0
- ✔ parts of the library in the test circuits of their data sheets IRLZ44N: eşik gerilimi V_GS(th), V_DS = V_GS, I_D ≈ 250 µA
- ✔ parts of the library in the test circuits of their data sheets IRLZ44N: kanal direnci R_DS(on), V_GS = 10 V, I_D = 5 A
- ✔ parts of the library in the test circuits of their data sheets IRLZ44N: kanal direnci R_DS(on), V_GS = 5 V, I_D = 5 A
- ✔ parts of the library in the test circuits of their data sheets IRLZ44N: kanal direnci R_DS(on), V_GS = 4 V, I_D = 5 A
- ✔ parts of the library in the test circuits of their data sheets IRF9540N: eşik gerilimi V_GS(th), büyüklüğü, V_DS = V_GS, I_D ≈ 250 µA
- ✔ parts of the library in the test circuits of their data sheets IRF9540N: kanal direnci R_DS(on), V_GS = −10 V, I_D = −5 A
- ✔ parts of the library in the test circuits of their data sheets LM358: en yüksek çıkış: beslemeden fark, V_S = 5 V, R_L = 10 kΩ
- ✔ parts of the library in the test circuits of their data sheets LM358: en düşük çıkış, V_S = 5 V, R_L = 10 kΩ
- ✔ parts of the library in the test circuits of their data sheets LM393: alçak çıkış gerilimi, I_OL = 4 mA
- ✔ parts of the library in the test circuits of their data sheets NE555: boştaki akım, V_CC = 5 V, çıkış alçak
- ✔ parts of the library in the test circuits of their data sheets NE555: yüksek çıkış gerilimi, V_CC = 15 V, 100 mA verirken
- ✔ parts of the library in the test circuits of their data sheets NE555: yüksek çıkış gerilimi, V_CC = 5 V, 100 mA verirken
- ✔ parts of the library in the test circuits of their data sheets NE555: alçak çıkış gerilimi, V_CC = 15 V, 10 mA çekerken
- ✔ parts of the library in the test circuits of their data sheets ULN2003A: V_CE(sat), I_C = 100 mA, V_I = 5 V
- ✔ parts of the library in the test circuits of their data sheets ULN2003A: V_CE(sat), I_C = 200 mA, V_I = 5 V
- ✔ parts of the library in the test circuits of their data sheets ULN2003A: V_CE(sat), I_C = 350 mA, V_I = 5 V
- ✔ parts of the library in the test circuits of their data sheets CD4511B: yüksek çıkış gerilimi, V_DD = 5 V, boşta
- ✔ parts of the library in the test circuits of their data sheets CD4511B: yüksek çıkış gerilimi, V_DD = 5 V, 10 mA verirken
- ✔ parts of the library in the test circuits of their data sheets CD4511B: yüksek çıkış gerilimi, V_DD = 5 V, 25 mA verirken
- ✔ parts of the library in the test circuits of their data sheets PC817: LED gerilimi, I_F = 20 mA
- ✔ parts of the library in the test circuits of their data sheets PC817: akım aktarma oranı, I_F = 5 mA, V_CE = 5 V
- ✔ parts of the library in the test circuits of their data sheets BPW34: ışık akımı, E_A = 1000 lx, V_R = 5 V
- ✔ parts of the library in the test circuits of their data sheets GL5528: direnç, 10 lx
- ✔ parts of the library in the test circuits of their data sheets NTC 10 kΩ (B = 3977): direnç, 25 °C
- ✔ parts of the library in the test circuits of their data sheets Röle SRD-05VDC-SL-C: bobin akımı, 5 V
- ✔ parts of the library in the test circuits of their data sheets 28BYJ-48: bir sargının akımı, 5 V, dururken
- ✔ parts of the library in the test circuits of their data sheets L7805: çıkış gerilimi, V_I = 10 V, I_O = 500 mA
- ✔ parts of the library in the test circuits of their data sheets LM317: dayanak gerilimi, V_I − V_O ≈ 5 V, 10 mA
- ✔ parts of the library in the test circuits of their data sheets LM35: çıkış, 25 °C, V_S = 5 V
- ✔ parts of the library in the test circuits of their data sheets LM35: çıkış, 100 °C, V_S = 5 V
- ✔ parts of the library in the test circuits of their data sheets TMP36: çıkış, 25 °C, V_S = 3 V
- ✔ the table of the documentation shows what was measured

### `tests/accuracy/digital-mcu.test.ts` — 10/10

- ✔ 74HC00 NAND gate drives HIGH for A=0, B=0
- ✔ 74HC00 NAND gate drives HIGH for A=0, B=1
- ✔ 74HC00 NAND gate drives HIGH for A=1, B=0
- ✔ 74HC00 NAND gate drives LOW for A=1, B=1
- ✔ Arduino Uno R3 running the example programs toggles D13 every 8005 CPU cycles (blink-fast)
- ✔ Arduino Uno R3 running the example programs generates 62.5 kHz PWM with 25 % duty on D6 (pwm-d6)
- ✔ Arduino Uno R3 running the example programs compares A0 with 2.5 V: potentiometer at 40 % (adc-threshold)
- ✔ Arduino Uno R3 running the example programs compares A0 with 2.5 V: potentiometer at 60 % (adc-threshold)
- ✔ Arduino Uno R3 running the example programs reads D4 with the internal pull-up: button released (button-led)
- ✔ Arduino Uno R3 running the example programs reads D4 with the internal pull-up: button pressed (button-led)

### `tests/accuracy/instruments.test.ts` — 8/8

- ✔ multimeter reads a DC voltage and loads the circuit with its 10 MΩ input
- ✔ multimeter reads a DC current through its 0.1 Ω shunt
- ✔ multimeter reads the resistance of a part that is not powered
- ✔ multimeter marks a resistance reading on a powered circuit as unreliable
- ✔ function generator and oscilloscope signal shows the first-order response of an RC low-pass, including the generator impedance (AC sweep)
- ✔ function generator and oscilloscope signal shows the attenuated sine on the output in the time domain (transient)
- ✔ adjustable DC supply delivers the set voltage and the current the load takes
- ✔ adjustable DC supply limits the current when the load would take more

### `tests/accuracy/model-placement.test.ts` — 1/1

- ✔ placement of the library models on their footprints puts the pins of every aligned model onto the pads of its footprint

### `tests/accuracy/passive.test.ts` — 5/5

- ✔ voltage divider divides the battery voltage in the ratio of the resistors
- ✔ voltage divider follows the load when a third resistor is connected to the tap
- ✔ series and parallel resistors adds resistances in series
- ✔ series and parallel resistors shares the current between parallel branches
- ✔ RC charging follows V·(1 − e^(−t/RC)) from the discharged state

### `tests/accuracy/semiconductor.test.ts` — 10/10

- ✔ silicon diode (1N4148) conducts the Shockley current through 470 Ω
- ✔ silicon diode (1N4148) conducts the Shockley current through 1000 Ω
- ✔ silicon diode (1N4148) conducts the Shockley current through 10000 Ω
- ✔ silicon diode (1N4148) blocks in reverse direction
- ✔ red LED (5 mm) glows with the computed current behind 220 Ω
- ✔ red LED (5 mm) glows with the computed current behind 330 Ω
- ✔ red LED (5 mm) glows with the computed current behind 1000 Ω
- ✔ red LED (5 mm) glows with the computed current behind 4700 Ω
- ✔ transistor switch (2N3904) is off while the base is not driven
- ✔ transistor switch (2N3904) saturates when the base is driven through 10 kΩ

### `tests/accuracy/serial-mcu.test.ts` — 2/2

- ✔ serial example programs serial-hello: greeting in UTF-8, then a counter line about every 0.11 s at 9615 bit/s
- ✔ serial example programs serial-adc: writes the 10-bit reading of a 10 kΩ / 4.7 kΩ divider on A0

### `tests/accuracy/sweeps.test.ts` — 2/2

- ✔ DC sweep sweeps the laboratory supply and gives the divider voltage for every step
- ✔ logic analyzer records the square wave an Arduino program puts on D13

### `tests/integration/advisor.test.ts` — 8/8

- ✔ circuits that are right the example projects have no error
- ✔ circuits that are right no circuit of the library is accused of an error it does not have
- ✔ mistakes of beginners finds a reversed LED and turns it round in one step
- ✔ mistakes of beginners finds an LED without a resistor and puts one into the wire
- ✔ mistakes of beginners finds a short circuit, a bridged part, an open lead and a missing source
- ✔ mistakes of beginners finds a module without supply and names the pin to connect
- ✔ mistakes of beginners speaks both languages and points out program pins without a part
- ✔ mistakes of beginners leaves the resistor nets of a working circuit alone

### `tests/integration/assembly-guide.test.ts` — 6/6

- ✔ assembly guide knows the colours of resistors and wires
- ✔ assembly guide says where every leg goes and which way round
- ✔ assembly guide holds every part and every wire of every circuit once
- ✔ assembly guide makes pages the printer accepts
- ✔ assembly guide lists every material, also when the first page is full
- ✔ assembly guide breaks lines at words

### `tests/integration/assistant-model.test.ts` — 8/8

- ✔ the kit names only parts that exist and are simulated
- ✔ the kit is told to the model with pins and values
- ✔ the answer of a model is found between words and code fences
- ✔ the answer of a model becomes a circuit that can be built
- ✔ the answer of a model is refused with a reason for every fault
- ✔ the answer of a model may say that it cannot
- ✔ a question is sent back once with what was wrong
- ✔ a question is given up after the second wrong answer

### `tests/integration/bench-circuits.test.ts` — 22/22

- ✔ battery and multimeter shows the battery voltage when the probes are across the terminals
- ✔ battery and multimeter shows a negative reading with the probes reversed and nothing at all when switched off
- ✔ battery and multimeter shows dashes instead of a number while no simulation result exists
- ✔ battery and multimeter measures the current of a series circuit through the current jack
- ✔ battery and multimeter measures a resistor, beeps on a closed contact and shows OL on an open one
- ✔ battery and multimeter says in Turkish what is wrong when the instrument is connected or set wrongly
- ✔ battery and multimeter formats readings like an autoranging meter
- ✔ light: battery, resistor, LED, push button and seven-segment display drives an LED with the analytically expected current across two breadboards
- ✔ light: battery, resistor, LED, push button and seven-segment display lights the LED only while the push button is pressed
- ✔ light: battery, resistor, LED, push button and seven-segment display shows a 7 on the seven-segment display with the computed segment currents
- ✔ potentiometer divides the battery voltage in proportion to the position of its shaft
- ✔ motors runs the 130 motor at the operating points of its data sheet
- ✔ motors runs a DC motor from two cells at the speed the motor equations give
- ✔ motors turns the horn of a servo to the angle of the pulse width
- ✔ RC charging charges a capacitor through a resistor along the exponential curve
- ✔ oscilloscope and function generator shows the generated sine wave with its amplitude and frequency
- ✔ oscilloscope and function generator follows the knobs: volts per division scales the trace, a square wave looks square
- ✔ oscilloscope and function generator shows an empty graticule and says so when no channel is connected or nothing is simulated
- ✔ laboratory power supply shows the output voltage and current, and the red CC mark when it limits the current
- ✔ character LCD shows the characters the simulated controller holds, its own characters and the cursor; stays dark without supply
- ✔ basic analog and digital circuits amplifies by 1 + R2/R1 with an operational amplifier
- ✔ basic analog and digital circuits computes the truth table of an AND gate

### `tests/integration/bench-connections.test.ts` — 3/3

- ✔ a connection of the schematic made on the bench joins two leads that sit in a breadboard through free holes of their strips
- ✔ a connection of the schematic made on the bench attaches the wire to the pin itself where the pin is free, and makes nothing where there is no room
- ✔ unresolved connections of the schematic lists a logical connection until its two ends are joined physically, and simulates it either way

### `tests/integration/board-link.test.ts` — 11/11

- ✔ the program of the digital twin is what the fixture was compiled from
- ✔ the program of the digital twin tells pins and leaves what the program prints as it was
- ✔ the program of the digital twin finds the rate of the serial line and opens one when the program does not
- ✔ the program of the digital twin passes bytes on that only look like a report
- ✔ the simulated board does what the real one tells
- ✔ the simulated board sets its sensors to what the voltages say
- ✔ the simulated board chooses the pins that are wired, and tells which are read as a voltage
- ✔ uploading a compiled program writes every page, reads it back and lets the program begin
- ✔ uploading a compiled program says when nobody answers, when a page is wrong and when it does not fit
- ✔ uploading MicroPython writes main.py byte for byte and restarts the board
- ✔ uploading MicroPython says when the board does not run MicroPython

### `tests/integration/circuit-library.test.ts` — 5/5

- ✔ the stored circuit library is a valid index: every circuit has its texts, its materials, its checked results and its project file
- ✔ the stored circuit library is copied unchanged into the resources of the application
- ✔ the stored circuit library is exactly what the recipes give: every circuit is rebuilt, simulated and compared with its hand calculation
- ✔ every circuit of the library in the application opens like a project file, draws a clean schematic and reaches a routed board without a finding
- ✔ every circuit of the library in the application routes every board completely after it was cut to the size of its parts

### `tests/integration/circuit-translations.test.ts` — 7/7

- ✔ English texts of the circuit library cover every category and every circuit, and no circuit that does not exist
- ✔ English texts of the circuit library say as much as the Turkish texts
- ✔ English texts of the circuit library have a label for every measured quantity
- ✔ English texts of the circuit library leave no Turkish and no decimal comma in formulas, results and tolerances
- ✔ English texts of the circuit library keep the numbers of the formulas and of the results
- ✔ English texts of the circuit library name every part of the lists of materials
- ✔ English texts of the circuit library write values the English way

### `tests/integration/circuit-trials.test.ts` — 7/7

- ✔ tolerance varies what is known to vary, by the tolerance that is written on it
- ✔ tolerance finds a sound circuit reliable and one at its limit not
- ✔ tolerance counts into bars
- ✔ battery life is the capacity over the current that falls with the voltage
- ✔ battery life ends with the shelf life when next to nothing is drawn
- ✔ fault finding breaks parts and wires in ways that can be measured
- ✔ fault finding accepts the broken part or wire and nothing else

### `tests/integration/describe-circuit.test.ts` — 8/8

- ✔ what a sentence says in Turkish
- ✔ what a sentence says in English
- ✔ the circuits of the sentences all example sentences become circuits whose programs are correct, in both languages
- ✔ the circuits of the sentences the lamp comes on in the dark
- ✔ the circuits of the sentences the park sensor beeps below its distance
- ✔ the circuits of the sentences the fan runs above 30 °C
- ✔ the circuits of the sentences the servo follows the potentiometer, a button switches over, the light stays on for a while
- ✔ the circuits of the sentences the displays show the value

### `tests/integration/device-bindings.test.ts` — 3/3

- ✔ the inputs of the device tables and the parameters of the models sets only parameters that take effect while the circuit runs, within the limits of the model
- ✔ the inputs of the device tables and the parameters of the models names the pins of the models by the convention the tables match pin names with
- ✔ every part of the library on a bench can be placed, translated and solved: no part is refused by its own model

### `tests/integration/drawing-export.test.ts` — 7/7

- ✔ drawings of the library circuit npn-anahtar-led draws the schematic and the routed board; the drill table and a copper zone agree with the manufacturing export
- ✔ drawings of the library circuit ne555-kararsiz-flasor draws the schematic and the routed board; the drill table and a copper zone agree with the manufacturing export
- ✔ drawings of the library circuit ve-kapisi-74hc08 draws the schematic and the routed board; the drill table and a copper zone agree with the manufacturing export
- ✔ drawings of projects saved with version 0.10.0 led-buton.arclabs is drawn as it is, and stays as it is
- ✔ drawings of projects saved with version 0.10.0 gerilim-bolucu.arclabs is drawn as it is, and stays as it is
- ✔ drawings of projects saved with version 0.10.0 rc-sarj.arclabs is drawn as it is, and stays as it is
- ✔ drawings of projects saved with version 0.10.0 arduino-blink.arclabs is drawn as it is, and stays as it is

### `tests/integration/eda-library.test.ts` — 5/5

- ✔ component library in the schematic and PCB editors gives every real part a valid symbol and keeps prototyping aids out of the schematic
- ✔ component library in the schematic and PCB editors uses the pin identifiers of the library on every symbol
- ✔ component library in the schematic and PCB editors registers all parts with an instance of the editors that starts with an empty library
- ✔ component library in the schematic and PCB editors writes and reads component values the way they are printed in a schematic
- ✔ component library in the schematic and PCB editors prints the quantity a schematic names as the value of a part, not any parameter with a matching unit

### `tests/integration/expansion-3d.test.ts` — 3/3

- ✔ expansion parts in the 3D workspace turns every definition into one the engine accepts
- ✔ expansion parts in the 3D workspace loads every model through the asset pipeline without a warning
- ✔ expansion parts in the 3D workspace puts every breadboard-compatible part into the breadboard, each pin in a strip of its own

### `tests/integration/expansion-eda.test.ts` — 18/18

- ✔ expansion parts in the schematic and PCB editors gives every real part a valid symbol under its own identifier
- ✔ expansion parts in the schematic and PCB editors draws every electrical pin with the pin number of the part
- ✔ expansion parts in the schematic and PCB editors keeps the meaning of a drawn symbol: the pin named in the symbol is the pin of that function
- ✔ expansion parts in the schematic and PCB editors brings 389 land patterns the PCB editor accepts
- ✔ expansion parts in the schematic and PCB editors writes the reference designator above the legend of every land pattern
- ✔ expansion parts in the schematic and PCB editors has exactly one pad group for every pin of every part
- ✔ expansion parts in the schematic and PCB editors generates land patterns that pass the default design rules of the editor, with two stated exceptions
- ✔ expansion parts in the schematic and PCB editors registers a part that is used together with its land pattern
- ✔ expansion parts in the schematic and PCB editors offers the whole catalogue without the land patterns nobody placed
- ✔ expansion parts in the schematic and PCB editors reports a land pattern that is missing or broken and offers the part without it
- ✔ expansion parts in the schematic and PCB editors puts the 3D model onto the footprint wherever the part is mounted on the board
- ✔ every part of the package in the editors of a project is drawn on the schematic and transferred to the board with its footprint
- ✔ a circuit of expansion parts from the schematic to manufacturing files draws the circuit with the nets of the project
- ✔ a circuit of expansion parts from the schematic to manufacturing files passes the electrical rule check
- ✔ a circuit of expansion parts from the schematic to manufacturing files transfers every part to the board with the footprint its package declares
- ✔ a circuit of expansion parts from the schematic to manufacturing files routes every connection and passes the design rule check
- ✔ a circuit of expansion parts from the schematic to manufacturing files exports files independent parsers accept and does not call the board ready for production
- ✔ a circuit of expansion parts from the schematic to manufacturing files keeps the board through save and reopen

### `tests/integration/expansion-library.test.ts` — 9/9

- ✔ expansion packages of the component library adds the components of the package to the hundred of the core library
- ✔ expansion packages of the component library delivers only definitions the shared contract accepts
- ✔ expansion packages of the component library names models and pictures that are files of the asset folder
- ✔ expansion packages of the component library files every component under a category of the panel and a group of its package
- ✔ expansion packages of the component library says honestly what each component can be used for
- ✔ expansion packages of the component library binds a symbol role and a footprint to every part and none to the twelve aids
- ✔ loader of the expansion packages reads the index the build wrote
- ✔ loader of the expansion packages refuses an index that names files outside the folder of its package
- ✔ loader of the expansion packages delivers what it can read and reports the rest

### `tests/integration/expansion-simulation-analog.test.ts` — 30/30

- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri opamp: İşlemsel yükselteç (tek): tek beslemede evirmeyen yükselteç
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri lm358: İşlemsel yükselteç (çift): tek beslemede evirmeyen yükselteç
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri lm324: İşlemsel yükselteç (dörtlü): tek beslemede evirmeyen yükselteç
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri comparator: Karşılaştırıcı (tek): açık toplayıcı çıkış, 10 kΩ çekme direnci
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri lm393: Karşılaştırıcı (çift): açık toplayıcı çıkış, 10 kΩ çekme direnci
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri lm339: Karşılaştırıcı (dörtlü): açık toplayıcı çıkış, 10 kΩ çekme direnci
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri ne555: 555 zamanlayıcı: kararsız (astable) çalışma
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri ne556: 556 çift zamanlayıcı: iki kararsız devre
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri instrumentation-amplifier: Enstrümantasyon yükselteci: 0,3 V fark gerilimi, kazanç R_G ile yaklaşık 10
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri linear-regulator: Doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri adjustable-regulator: Ayarlı düzenleyici: 240 Ω / 720 Ω bölücü
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri negative-linear-regulator: Negatif doğrusal düzenleyici: düzenleme ve düşüm bölgesi, 1 kΩ yük (GND kaynağın + ucunda)
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri negative-adjustable-regulator: Negatif ayarlı düzenleyici: 120 Ω / 360 Ω bölücü (toprak kaynağın + ucunda)
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri l293d: L293D: dört yarım köprü, 10 Ω yükler, 5 V (VCC1 = VCC2)
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri l298: L298: dört yarım köprü (iki tam köprü), 10 Ω yükler, 5 V (VSS = VS), SENSE bacakları toprakta
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri uln2003a: Darlington dizisi (7 kanal): 5 V lojik girişle 1 kΩ yük
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri uln2803a: Darlington dizisi (8 kanal): 5 V lojik girişle 1 kΩ yük
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri analog-switch-quad: Analog anahtar (dörtlü): 10 kΩ yük, anahtarlar sırayla açık/kapalı
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri analog-mux-8: Analog çoklayıcı (8 kanal): seçilen kanal 10 kΩ yüke bağlanır
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri analog-mux-dual-4: Analog çoklayıcı (çift 4 kanal): seçilen kanal 10 kΩ yüke bağlanır
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri analog-mux-triple-2: Analog çoklayıcı (üçlü 2 kanal): seçilen kanal 10 kΩ yüke bağlanır
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri dc-motor: DC motor / fan: 6 V, 1 Ω seri dirençle kararlı durum
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri servo-motor: Servo motor: 400 Hz kare dalga (1,25 ms darbe)
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri clock-source: Osilatör modülü: 5 V beslemede çıkış frekansı
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri push-button-4pin: Buton (4 bacaklı): 1 kΩ seri dirençle, bırakılmış ve basılı
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri switch-spdt: Anahtar (SPDT): iki konumda farklı yük
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri switch-dpdt: Anahtar (DPDT): iki konumda farklı yük
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri switch-dpst: Anahtar (DPST): iki kutup birlikte açılır ve kapanır
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri dip-switch-12: DIP anahtar: her anahtar ikili ağırlıklı bir direnci kısa devre eder
- ✔ Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri seven-segment: Yedi parçalı gösterge: her parça anma akımı için hesaplanan dirençle

### `tests/integration/expansion-simulation-logic.test.ts` — 79/79

- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri logic-gate-array: Kapı tümdevresi: her kapı doğruluk tablosunun bütün satırlarıyla
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74hc74: Çift D flip-flop (74x74)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x107: Çift JK flip-flop (74x107)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x109: Çift J-K̅ flip-flop (74x109)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x112: Çift JK flip-flop (74x112)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4013: Çift D flip-flop (CD4013)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4027: Çift JK flip-flop (CD4027)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x174: Altılı D flip-flop (74x174)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x175: Dörtlü D flip-flop (74x175)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x273: Sekizli D flip-flop (74x273)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x374: Sekizli D flip-flop, üç durumlu (74x374)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x377: Sekizli D flip-flop, izinli (74x377)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x373: Sekizli saydam tutucu (74x373)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x259: Adreslenebilir tutucu (74x259)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4043: Dörtlü R/S tutucu (CD4043)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x173: Dörtlü D yazmaç, üç durumlu (74x173)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x161: 4 bit ikili sayıcı, asenkron silmeli (74x161)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x163: 4 bit ikili sayıcı, senkron silmeli (74x163)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x191: 4 bit yukarı/aşağı sayıcı (74x191)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x193: 4 bit yukarı/aşağı sayıcı, çift saatli (74x193)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x390: Çift onluk sayıcı (74x390)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x393: Çift 4 bit ikili sayıcı (74x393)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x90: Onluk sayıcı (74x90)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x93: 4 bit ikili sayıcı (74x93)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4022: Sekizli Johnson sayıcı (CD4022)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4017: Onluk Johnson sayıcı (CD4017)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4020: 14 katlı ikili sayıcı (CD4020)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4040: 12 katlı ikili sayıcı (CD4040)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4024: 7 katlı ikili sayıcı (CD4024)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4060: 14 katlı sayıcı ve osilatör (CD4060)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4026: Onluk sayıcı, yedi parça çıkışlı (CD4026)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4033: Onluk sayıcı, yedi parça çıkışlı (CD4033)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4029: Ön ayarlı yukarı/aşağı sayıcı (CD4029)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4510: BCD yukarı/aşağı sayıcı (CD4510)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4516: İkili yukarı/aşağı sayıcı (CD4516)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4518: Çift BCD sayıcı (CD4518)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4520: Çift ikili sayıcı (CD4520)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x164: 8 bit kaydırmalı yazmaç, paralel çıkışlı (74x164)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x165: 8 bit kaydırmalı yazmaç, paralel girişli (74x165)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x166: 8 bit kaydırmalı yazmaç, senkron yüklemeli (74x166)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x194: 4 bit çift yönlü kaydırmalı yazmaç (74x194)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x195: 4 bit kaydırmalı yazmaç (74x195)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4094: 8 bit kaydırmalı yazmaç ve tutucu (CD4094)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x594: 8 bit kaydırmalı yazmaç ve çıkış yazmacı (74x594)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74hc595: 8 bit kaydırmalı yazmaç ve çıkış yazmacı (74x595)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x597: 8 bit giriş yazmaçlı kaydırmalı yazmaç (74x597)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4015: Çift 4 bit kaydırmalı yazmaç (CD4015)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4021: 8 bit kaydırmalı yazmaç, paralel girişli (CD4021)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x138: 3→8 kod çözücü (74x138)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x139: Çift 2→4 kod çözücü (74x139)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x154: 4→16 kod çözücü (74x154)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4028: BCD→onluk kod çözücü (CD4028)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4514: 4→16 tutuculu kod çözücü (CD4514)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4511: BCD→yedi parça tutucu/sürücü (CD4511)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x47: BCD→yedi parça sürücü, açık toplayıcı (74x47)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x151: 8→1 çoklayıcı (74x151)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x251: 8→1 çoklayıcı, üç durumlu (74x251)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x153: Çift 4→1 çoklayıcı (74x153)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x253: Çift 4→1 çoklayıcı, üç durumlu (74x253)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x157: Dörtlü 2→1 çoklayıcı (74x157)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x158: Dörtlü 2→1 çoklayıcı, evirici (74x158)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x257: Dörtlü 2→1 çoklayıcı, üç durumlu (74x257)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x147: 10→4 öncelikli kodlayıcı (74x147)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x148: 8→3 öncelikli kodlayıcı (74x148)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x283: 4 bit tam toplayıcı (74x283)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x85: 4 bit büyüklük karşılaştırıcı (74x85)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x688: 8 bit eşitlik karşılaştırıcı (74x688)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x125: Dörtlü üç durumlu tampon, alçak izinli (74x125)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x126: Dörtlü üç durumlu tampon, yüksek izinli (74x126)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x240: Sekizli evirici tampon (74x240)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x241: Sekizli tampon, karşıt izinli (74x241)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x244: Sekizli tampon (74x244)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x365: Altılı tampon (74x365)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x367: Altılı tampon, 4 + 2 (74x367)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x540: Sekizli evirici tampon (74x540)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x541: Sekizli tampon (74x541)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri 74x245: Sekizli çift yönlü alıcı-verici (74x245)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4049: Altılı evirici tampon (CD4049)
- ✔ Genişleme paketi – lojik tümdevrelerin aile devreleri cd4050: Altılı tampon (CD4050)

### `tests/integration/expansion-simulation-passive.test.ts` — 13/13

- ✔ Genişleme paketi – pasif parçaların aile devreleri resistor: Direnç: 1 kΩ ile gerilim bölücü
- ✔ Genişleme paketi – pasif parçaların aile devreleri capacitor: Kondansatör: seri dirençle şarj (boş başlangıç)
- ✔ Genişleme paketi – pasif parçaların aile devreleri inductor: Bobin: seri dirençle akımın yükselişi (akımsız başlangıç)
- ✔ Genişleme paketi – pasif parçaların aile devreleri potentiometer: Potansiyometre: 100 kΩ yüklü bölücü
- ✔ Genişleme paketi – pasif parçaların aile devreleri thermistor: NTC termistör: 1 kΩ ile bölücü, 25 °C ve 60 °C
- ✔ Genişleme paketi – pasif parçaların aile devreleri fuse: Sigorta: anma akımının yarısında iletim, sürekli aşırı akımda açma
- ✔ Genişleme paketi – pasif parçaların aile devreleri fuse-resettable: Sigorta: anma akımının yarısında iletim, sürekli aşırı akımda açma
- ✔ Genişleme paketi – pasif parçaların aile devreleri resistor-network-sip: Ortak uçlu direnç ağı: bütün dirençler paralel, 1 kΩ ile bölücü
- ✔ Genişleme paketi – pasif parçaların aile devreleri resistor-network-isolated: Ayrık dirençli ağ: bütün dirençler seri, 1 kΩ ile bölücü
- ✔ Genişleme paketi – pasif parçaların aile devreleri crystal: Kristal / rezonatör: 1 kΩ arkasında AC taraması
- ✔ Genişleme paketi – pasif parçaların aile devreleri battery: Pil: 1 kΩ yük
- ✔ Genişleme paketi – pasif parçaların aile devreleri speaker: Hoparlör: 100 Ω ile bölücü (ses bobininin DC direnci)
- ✔ Genişleme paketi – pasif parçaların aile devreleri buzzer-passive: Piezo eleman: 1 MΩ arkasında DC (yalnızca kaçak direnç iletir)

### `tests/integration/expansion-simulation-semiconductor.test.ts` — 20/20

- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri diode-rectifier: Diyot: 5 V ve 1 kΩ ile ileri ve ters kutuplama
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri diode-small-signal: Diyot: 5 V ve 1 kΩ ile ileri ve ters kutuplama
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri diode-schottky: Diyot: 5 V ve 1 kΩ ile ileri ve ters kutuplama
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri diode-zener: Zener / TVS diyot: test akımında ters kırılma, ileri yönde diyot
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri led: LED: anma akımı için hesaplanan seri dirençle
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri rgb-led: RGB LED: her renk kendi seri direnciyle
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri diode-dual: Çift diyot: her diyot ayrı ayrı anma akımında
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri bridge-rectifier: Köprü doğrultucu: 12 V girişin iki yönünde 1 kΩ yük
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri clamp-bidirectional: Çift yönlü kırpıcı (TVS / varistör): iki yönde test akımında
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri bjt-npn: NPN transistör: ortak emetör, taban direnciyle
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri bjt-pnp: PNP transistör: ortak emetör, taban direnciyle
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri darlington-npn: Darlington transistör (NPN): ortak emetör, taban direnciyle
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri darlington-pnp: Darlington transistör (PNP): ortak emetör, taban direnciyle
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri mosfet-n: MOSFET (N kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri mosfet-p: MOSFET (P kanal): 10 V kapı sürüşünde iletim direnci, V_GS = 0 iken kesim
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri jfet-n: JFET (N kanal): V_GS = 0 iken doyma akımı
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri igbt: IGBT: anma kapı geriliminde iletim, V_GE = 0 iken kesim
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri scr: Tristör (SCR): kapı akımıyla iletim, kapısız kesim
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri triac: Triyak: kapı akımıyla iki yönde iletim, kapısız kesim
- ✔ Genişleme paketi – yarı iletkenlerin aile devreleri optocoupler: Optokuplör: LED akımından toplayıcı akımına

### `tests/integration/expansion-simulation.test.ts` — 9/9

- ✔ simulation of the expansion packages binds 1577 parts to models (1572 family or device, 5 datasheet-specific), treats 113 as conductors and leaves none without a model
- ✔ simulation of the expansion packages has a reference circuit or a test in the engine for every model that is bound
- ✔ simulation of the expansion packages maps every pin of a model to a pin the part has, or declares it unconnected
- ✔ simulation of the expansion packages gives every model only parameters it has, with values inside their ranges
- ✔ simulation of the expansion packages says in the library that a family part is simulated with unverified data, and why - and names the datasheet of a part-specific model
- ✔ simulation of the expansion packages lets the current pass through every conductor: joined pins are one node, separate pins stay separate
- ✔ simulation of the expansion packages reports a part without a model and leaves it open, instead of simulating it as something else
- ✔ simulation of the expansion packages reports the brightness of every LED of the packages: what the body of its 3D model shines with
- ✔ simulation of the expansion packages does not short the elements of resistor arrays and chokes the package lists as joined pins

### `tests/integration/interactive-parts.test.ts` — 10/10

- ✔ controls and screens of the library models finds the expected controls and screens in the library
- ✔ controls and screens of the library models keeps every control and every screen as a node of its model that the pointer can reach
- ✔ controls and screens of the library models moves every control with its parameter, between the two ends of the part
- ✔ controls and screens of the library models turns the selector of the multimeter in steps of 30 degrees and the knobs of the supply over their travel
- ✔ controls and screens of the library models shows a picture of the application on every screen
- ✔ controls and screens of the library models parts of the expansion package finds a control for every potentiometer, switch and push button
- ✔ controls and screens of the library models parts of the expansion package keeps every control as a node of its model that the pointer can reach
- ✔ controls and screens of the library models parts of the expansion package moves every control with its parameter, by the travel of the real part
- ✔ controls and screens of the library models lights of the expansion package declares the body of every simulated LED as the material that shines, in the colour of its light
- ✔ controls and screens of the library models lights of the expansion package lights the body with the brightness and the colour the simulation reports, and puts it out again

### `tests/integration/kicad-export.test.ts` — 4/4

- ✔ KiCad files are a project with sheet, board and libraries, the same every time
- ✔ KiCad files draw every part on the grid of KiCad, with its reference and value
- ✔ KiCad files carry footprints, tracks and nets of the board
- ✔ KiCad files say what they do not hold

### `tests/integration/live-simulation.test.ts` — 5/5

- ✔ live simulation runs with the default settings: the limits of batch runs do not end it
- ✔ live simulation follows a button that is pressed and released while the simulation runs
- ✔ live simulation runs the Arduino example program: the LED on D13 changes every half second of circuit time
- ✔ live simulation measures how fast this computer can run the Arduino example (recorded for the performance report)
- ✔ live simulation the reset button of the board holds the program while it is pressed and starts it from the beginning when it is let go

### `tests/integration/old-projects.test.ts` — 5/5

- ✔ projects of version 0.10.0 are valid project files that carry the definitions of their version
- ✔ projects of version 0.10.0 are opened with the definitions of the library where those differ, and with nothing else changed
- ✔ projects of version 0.10.0 are not needed for the examples of the product: those are built with the library of today
- ✔ projects of version 0.10.0 get the controls and the colours of the 3D models of today
- ✔ projects of version 0.10.0 compute the same circuit before and after: "Buton ile LED" with the button pressed

### `tests/integration/own-part.test.ts` — 19/19

- ✔ the form begins with a part that works: analog-sensor
- ✔ the form begins with a part that works: digital-sensor
- ✔ the form begins with a part that works: relay
- ✔ the form begins with a part that works: lamp
- ✔ the form begins with a part that works: gate
- ✔ the form says what is missing, and where
- ✔ the form reads formulas in Turkish, English and with signs
- ✔ the form takes a file apart without trusting it
- ✔ the part is valid for a project: analog-sensor
- ✔ the part is valid for a project: digital-sensor
- ✔ the part is valid for a project: relay
- ✔ the part is valid for a project: lamp
- ✔ the part is valid for a project: gate
- ✔ the part stands on the grid of a breadboard, with its body as a GLB file
- ✔ the part has a hole for every pin, where the model has it
- ✔ the simulation an analog sensor follows its value
- ✔ the simulation a majority gate votes
- ✔ the simulation keeps the JSON of the rules within what the model reads
- ✔ the library of the user counts revisions, finds land patterns and keeps an imported part apart

### `tests/integration/pcb-auto-flow.test.ts` — 8/8

- ✔ a circuit built on the bench reaches production files with the automatic steps transistor switch with a push button
- ✔ a circuit built on the bench reaches production files with the automatic steps NE555 astable oscillator
- ✔ a circuit built on the bench reaches production files with the automatic steps two-transistor flasher
- ✔ a circuit built on the bench reaches production files with the automatic steps eight LEDs with their resistors
- ✔ a circuit built on the bench reaches production files with the automatic steps inverting amplifier on a split supply
- ✔ a circuit built on the bench reaches production files with the automatic steps Arduino Uno traffic light with potentiometer, buzzer and push button
- ✔ a circuit built on the bench reaches production files with the automatic steps sets the board to the size its parts need, before the routing or after it
- ✔ a circuit built on the bench reaches production files with the automatic steps gives the same board for the same circuit, whatever identifiers its parts and nets got

### `tests/integration/pcb-workflow.test.ts` — 6/6

- ✔ PCB design of the reference circuit plans the transfer: parts with a footprint are added, the battery needs a decision, the breadboard is left out
- ✔ PCB design of the reference circuit places footprints for the parts only, with the identity of the components
- ✔ PCB design of the reference circuit routes the nets of the project and passes the design rule check
- ✔ PCB design of the reference circuit exports manufacturing files that independent parsers accept
- ✔ PCB design of the reference circuit lists the manufacturable parts in the bill of materials and the placement file
- ✔ PCB design of the reference circuit keeps the board through save and reopen, and flags copper when the circuit changes afterwards

### `tests/integration/project-compare.test.ts` — 4/4

- ✔ project comparison on a real circuit a changed resistor value is a different circuit, reported with its unit
- ✔ project comparison on a real circuit a new LED in parallel: the part, its connections and the nets it joined
- ✔ project comparison on a real circuit moving a part leaves the circuit the same; a document compared with itself is identical
- ✔ project comparison on a real circuit the saved report has a heading, the verdict and marked lines

### `tests/integration/puzzles.test.ts` — 24/24

- ✔ motoru-dondur is solved by the circuit it was made from, with the parts it says
- ✔ motoru-dondur is not solved as it is given
- ✔ ledi-koru is solved by the circuit it was made from, with the parts it says
- ✔ ledi-koru is not solved as it is given
- ✔ uc-volt is solved by the circuit it was made from, with the parts it says
- ✔ uc-volt is not solved as it is given
- ✔ iki-anahtar-ve is solved by the circuit it was made from, with the parts it says
- ✔ iki-anahtar-ve is not solved as it is given
- ✔ iki-anahtar-veya is solved by the circuit it was made from, with the parts it says
- ✔ iki-anahtar-veya is not solved as it is given
- ✔ gerilimi-bol is solved by the circuit it was made from, with the parts it says
- ✔ gerilimi-bol is not solved as it is given
- ✔ mavi-de-yansin is solved by the circuit it was made from, with the parts it says
- ✔ mavi-de-yansin is not solved as it is given
- ✔ merdiven-lambasi is solved by the circuit it was made from, with the parts it says
- ✔ merdiven-lambasi is not solved as it is given
- ✔ ters-pil is solved by the circuit it was made from, with the parts it says
- ✔ ters-pil is not solved as it is given
- ✔ sabit-bes-volt is solved by the circuit it was made from, with the parts it says
- ✔ sabit-bes-volt is not solved as it is given
- ✔ gece-lambasi is solved by the circuit it was made from, with the parts it says
- ✔ gece-lambasi is not solved as it is given
- ✔ sees a part beyond its limits
- ✔ gives fewer stars for more parts, never none

### `tests/integration/reference-circuit.test.ts` — 5/5

- ✔ reference circuit: battery, breadboard, resistor, LED, push button turns breadboard strips and contacts into the expected nets
- ✔ reference circuit: battery, breadboard, resistor, LED, push button keeps the LED dark while the button is open
- ✔ reference circuit: battery, breadboard, resistor, LED, push button lights the LED with the analytically expected current when the button is pressed
- ✔ reference circuit: battery, breadboard, resistor, LED, push button dims the LED when the resistor is larger (the brightness follows the computed current)
- ✔ reference circuit: battery, breadboard, resistor, LED, push button undoes and redoes a connection together with its net

### `tests/integration/robot-track.test.ts` — 6/7

- ✘ robot track the line follower drives a lap: program, driver, motors, wheels and sensors in one loop
- ✔ robot track the obstacle avoider turns before the walls
- ✔ robot track finds the parts of a car in the order of their designators
- ✔ robot track drives as the wheels turn
- ✔ robot track stops at a wall, counts it once and can turn away
- ✔ robot track the sensors see the tape and the walls
- ✔ robot track a closed line counts laps only when it is driven all around

### `tests/integration/robustness.test.ts` — 15/15

- ✔ several breadboards carries one circuit across two boards joined by jumper wires
- ✔ several breadboards keeps the two halves of a board apart until a wire bridges the notch
- ✔ invalid connections rejects wires to pins that do not exist and leaves the project untouched
- ✔ invalid connections reports a short circuit across the battery instead of an absurd result
- ✔ invalid connections names components that are not connected to anything
- ✔ invalid connections warns about a pin left floating in the middle of a circuit
- ✔ components the simulation cannot compute leaves a component without a model out and says so
- ✔ components the simulation cannot compute reports a component whose definition is missing from the library
- ✔ PCB footprints that cannot be used asks for a decision when the assigned footprint does not exist
- ✔ PCB footprints that cannot be used never proposes footprints for breadboards and never for parts without a package
- ✔ damaged project files refuses a truncated file with an error code instead of opening half a project
- ✔ damaged project files refuses a file whose wires point to components that are not in it
- ✔ damaged project files opens a project whose stored schematic drawing is damaged and rebuilds the drawing from the circuit
- ✔ damaged project files restores a complete project from its file: circuit, drawing, board and simulation settings
- ✔ undo and redo across the workspaces undoes edits of the bench, the schematic and the board in the order they were made

### `tests/integration/schematic-auto-draw.test.ts` — 9/9

- ✔ automatic drawing of a schematic draws a transistor switch the way a textbook does: source at the left, no crossing, a junction at the branch
- ✔ automatic drawing of a schematic keeps parallel branches in their order and level with what they feed
- ✔ automatic drawing of a schematic draws the same circuit the same way every time, whatever identifiers its nets got
- ✔ automatic drawing of a schematic puts what hangs on the left pins of a board to its left and what it drives to its right
- ✔ automatic drawing of a schematic draws an integrated circuit with its surroundings: every rule of a clean drawing holds
- ✔ automatic drawing of a schematic adds to a stored drawing without moving it, and takes a junction away with its last branch
- ✔ automatic drawing of a schematic stays fast and correct for a circuit of 79 symbols
- ✔ automatic drawing of a schematic stays fast and correct for a circuit of 151 symbols
- ✔ automatic drawing of a schematic stays fast and correct for a circuit of 401 symbols

### `tests/integration/schematic-from-3d.test.ts` — 7/7

- ✔ schematic of a circuit built in the 3D workspace carries the components with their identity; breadboards stay prototyping infrastructure
- ✔ schematic of a circuit built in the 3D workspace carries the nets with their identity, in terms of the pins the symbols draw
- ✔ schematic of a circuit built in the 3D workspace draws a symbol for every part and connects exactly the nets of the project
- ✔ schematic of a circuit built in the 3D workspace is deterministic: the same project always yields the same drawing
- ✔ schematic of a circuit built in the 3D workspace passes the electrical rule check of the editor apart from what the circuit really lacks
- ✔ schematic of a circuit built in the 3D workspace follows a change made in the 3D workspace: a removed connection leaves the drawing, a new one enters it
- ✔ schematic of a circuit built in the 3D workspace removes the symbol of a component that is deleted in the 3D workspace

### `tests/integration/schematic-labels.test.ts` — 6/6

- ✔ net labels, notes and sheets of the schematic names the net of the project after a label put on one of its pins
- ✔ net labels, notes and sheets of the schematic refuses a label that would give a net the name of another net
- ✔ net labels, notes and sheets of the schematic connects a pin to a net by a label of the same name, as a logical connection
- ✔ net labels, notes and sheets of the schematic takes the connection back when the label is deleted
- ✔ net labels, notes and sheets of the schematic keeps a text note in the drawing without touching the circuit
- ✔ net labels, notes and sheets of the schematic adds a second sheet; a part placed there is a component of the same project and a global label reaches it

### `tests/integration/schematic-symbols.test.ts` — 4/4

- ✔ schematic symbols of thyristors, JFETs, switches and bench instruments draws every part with its own symbol instead of a generated block
- ✔ schematic symbols of thyristors, JFETs, switches and bench instruments connects in the drawing exactly the nets of the bench, pin for pin
- ✔ schematic symbols of thyristors, JFETs, switches and bench instruments keeps the bench instruments off the board and sends the parts with a package to it
- ✔ schematic symbols of thyristors, JFETs, switches and bench instruments simulates the same circuit the schematic shows

### `tests/integration/schematic-to-3d.test.ts` — 9/9

- ✔ editing the circuit in the schematic offers every part of the component library in the schematic, and nothing else
- ✔ editing the circuit in the schematic adds a component placed in the schematic to the project and marks it as not yet placed in 3D
- ✔ editing the circuit in the schematic turns a wire drawn in the schematic into a logical connection the 3D workspace lists as unresolved
- ✔ editing the circuit in the schematic removes a logical connection when its wire is deleted in the schematic
- ✔ editing the circuit in the schematic refuses to undo a physical connection from the schematic
- ✔ editing the circuit in the schematic takes a ground symbol as the reference node of the project
- ✔ editing the circuit in the schematic writes a value edited in the schematic into the parameter of the component
- ✔ editing the circuit in the schematic removes a component from the project when its symbol is deleted, including its connections
- ✔ editing the circuit in the schematic keeps everything through save and reopen

### `tests/integration/serial-monitor.test.ts` — 2/2

- ✔ serial monitor with the simulation service receives what the board writes, sends text to it and shows its answer
- ✔ serial monitor with the simulation service a bounded run (transient) shows what the board wrote until its end

### `tests/integration/shading-seams.test.ts` — 3/3

- ✔ round surfaces of library models joins the seams of round surfaces in the models that have them
- ✔ round surfaces of library models changes nothing but the direction of normals
- ✔ round surfaces of library models keeps the creases that belong to a part

### `tests/integration/share-code.test.ts` — 9/9

- ✔ a shared circuit akilli-istasyon.arclabs arrives as it was sent
- ✔ a shared circuit arduino-blink.arclabs arrives as it was sent
- ✔ a shared circuit gerilim-bolucu.arclabs arrives as it was sent
- ✔ a shared circuit led-buton.arclabs arrives as it was sent
- ✔ a shared circuit park-sensoru.arclabs arrives as it was sent
- ✔ a shared circuit rc-sarj.arclabs arrives as it was sent
- ✔ a shared circuit takes parts of the user along
- ✔ a shared circuit is found in links, messages and broken lines
- ✔ a shared circuit refuses what is not a circuit

### `tests/integration/simulation-bindings.test.ts` — 5/5

- ✔ simulation bindings of the component library binds 95 components to models that exist in the engine
- ✔ simulation bindings of the component library maps model pins to pins the library part really has, and leaves no model pin out
- ✔ simulation bindings of the component library writes the binding into the definition the application uses
- ✔ simulation bindings of the component library carries every bound parameter to the model: editable ones by name, data sheet values as fixed values
- ✔ simulation bindings of the component library hands every bound component to the engine in a form the engine accepts

### `tests/integration/simulation-history.test.ts` — 1/1

- ✔ simulation history of real runs keeps the summaries of two runs on disk; their comparison shows the effect of the changed resistor

### `tests/integration/simulation-service.test.ts` — 8/8

- ✔ simulation service: repeated and overlapping runs runs the same circuit fifty times in a row with the same result
- ✔ simulation service: repeated and overlapping runs starts and stops a live simulation thirty times without restarting the engine
- ✔ simulation service: repeated and overlapping runs a new run replaces a run that is still starting, and only the new one reports
- ✔ simulation service: repeated and overlapping runs takes over an edit that arrives while the engine is still loading the circuit
- ✔ simulation service: repeated and overlapping runs ends with the circuit of the last edit when edits follow each other faster than the engine restarts
- ✔ simulation service: repeated and overlapping runs follows forty random edits of a running circuit and shows the state of the last one
- ✔ simulation service: repeated and overlapping runs replaces an engine that does not answer a stop request and runs again afterwards
- ✔ simulation service: repeated and overlapping runs reports an engine that never accepts the circuit, in Turkish, and recovers

### `tests/integration/spice-export.test.ts` — 5/5

- ✔ SPICE netlist of the project names elements and nodes by the references and nets of the project, in plain ASCII
- ✔ SPICE netlist of the project describes the same circuit: read back by the SPICE importer it has the solution of the project
- ✔ SPICE netlist of the project writes the analysis chosen in the project and says what SPICE cannot express
- ✔ SPICE netlist of the project names a board or a chip once, not every element it is made of
- ✔ SPICE netlist of the project is accepted by ngspice, which computes the voltages of the project from it

### `tests/integration/spice-import.test.ts` — 6/6

- ✔ SPICE netlists reads values with the multipliers of SPICE
- ✔ SPICE netlists puts a divider on a breadboard and computes it
- ✔ SPICE netlists opens subcircuits and names what it cannot place
- ✔ SPICE netlists takes the generator, the transistor and the transient analysis over
- ✔ SPICE netlists refuses a file that is no netlist
- ✔ SPICE netlists lays a circuit too large for a breadboard out on the bench

### `tests/integration/sweep-requests.test.ts` — 5/5

- ✔ AC sweep takes a battery of the circuit as its input and reports the frequency response without a single error
- ✔ AC sweep is not sent to the engine without an input: the note says what to connect
- ✔ AC sweep accepts batteries and the function generator as the input, not the current-limited laboratory supply
- ✔ DC sweep chosen in the project is what runs although the host can only ask for an operating point
- ✔ DC sweep of a virtual source is refused with a note while the source is not connected, and runs once it is

### `tests/integration/virtual-environment.test.ts` — 10/10

- ✔ virtual environment finds every sensor of the library that reacts to its surroundings
- ✔ virtual environment light falls with the square of the distance, and a hand over the sensor makes it dark
- ✔ virtual environment an ultrasonic sensor measures to the front of what stands before it, whichever way it looks
- ✔ virtual environment warmth is felt close to the mug only, and a contactless thermometer sees it from a distance
- ✔ virtual environment a magnet switches a reed contact when it is near, and its pole counts for a Hall sensor
- ✔ virtual environment a PIR sensor sees a warm body that moves, a radar module anything that moves
- ✔ virtual environment a flame is seen and warms, and the room sets humidity
- ✔ virtual environment never leaves the range of a sensor and gives the same values again
- ✔ virtual environment is read back as it was stored and survives nonsense
- ✔ virtual environment puts new things beside each other, and knows its geometry

### `tests/integration/wifi-circuits.test.ts` — 4/4

- ✔ circuits of the virtual network their programs are correct in both languages
- ✔ circuits of the virtual network the lamp is switched from the web page of the board, in real time
- ✔ circuits of the virtual network the station sends what the DHT22 measures
- ✔ circuits of the virtual network a message on the topic switches the lamp, the board answers

### `tests/integration/wire-colors.test.ts` — 6/6

- ✔ jumper wire colours offers black, red, blue, green, yellow, orange, white, purple and gray - the colours of the 3D engine
- ✔ jumper wire colours recolours a wire without touching its connection, as one undoable step
- ✔ jumper wire colours keeps the colours in the project file and gives the same simulation result whatever the colours are
- ✔ jumper wire colours draws new wires in the chosen colour and recolours the selected one in the 3D engine
- ✔ jumper wire colours colours wires by what they carry: supply red, ground black, every signal its own colour
- ✔ jumper wire colours paints a jumper wire part and an LED with the colour of their parameter

### `tests/integration/wire-separation.test.ts` — 3/3

- ✔ wires keep out of each other keeps the leads of a multimeter apart, and out of each other's plugs
- ✔ wires keep out of each other separates wires that would run through each other, and only those
- ✔ wires keep out of each other moves a later wire aside while an earlier one is being dragged across it

### `tests/integration/wire-terminals.test.ts` — 3/3

- ✔ wires on the terminals of library parts reads from the models which connector a terminal takes
- ✔ wires on the terminals of library parts keeps the wires of the example circuit out of the 9 V battery, wherever the battery stands
- ✔ wires on the terminals of library parts keeps wires out of a power supply, a cell on its side and a multimeter

### `tests/unit/capabilities.test.ts` — 4/4

- ✔ capability indicators of the component library describes every component of the library with the four indicators
- ✔ capability indicators of the component library counts what the library offers for each workspace
- ✔ capability indicators of the component library never offers prototyping aids for the schematic or the board
- ✔ capability indicators of the component library shows nothing rather than guessing when the support matrix is missing

### `tests/unit/command-catalogue.test.ts` — 9/9

- ✔ normalising for search ignores case and Turkish diacritics
- ✔ scoring and search every word of the query must be found; titles count more than descriptions
- ✔ scoring and search finds commands without diacritics, by keyword, by category and by letters in order
- ✔ scoring and search letters picked from different words of a long title do not match
- ✔ scoring and search a word at the start of the title ranks first; the shorter title wins a tie
- ✔ scoring and search without a query: recent commands first, commands only for a search are left out
- ✔ scoring and search the result list is limited
- ✔ scoring and search remembers the most recent command first, without duplicates, up to a limit
- ✔ catalogue collects providers, refuses duplicate and malformed identifiers and survives a failing provider

### `tests/unit/library-search.test.ts` — 5/5

- ✔ search of the component library folds case, Turkish letters and accents
- ✔ search of the component library finds the same parts with and without Turkish letters
- ✔ search of the component library lists the everyday part of a kind first
- ✔ search of the component library matches every term of a query and nothing else
- ✔ search of the component library finds a part by its identifier and by its part number

### `tests/unit/print-document.test.ts` — 4/4

- ✔ pages for the PDF printer accepts drawing pages and removes the XML declaration
- ✔ pages for the PDF printer refuses scripts, event handlers, external references and foreign content
- ✔ pages for the PDF printer refuses what is not a set of drawing pages
- ✔ pages for the PDF printer lays every page on its own sheet of the paper size, with no script allowed

### `tests/unit/selection-trail.test.ts` — 5/5

- ✔ selection trail records what is selected, once in a row
- ✔ selection trail goes back and forward; a new selection after going back drops what lay ahead
- ✔ selection trail skips objects that no longer exist
- ✔ selection trail returns to the last object when nothing is selected now
- ✔ selection trail keeps the most recent entries within the limit

### `tests/unit/serial-log.test.ts` — 16/16

- ✔ reading the state of a board reads the fields the ATmega328P boards report
- ✔ reading the state of a board a component without a serial line, or malformed values, give no port
- ✔ taking over reports takes over only the bytes that are new since the previous report
- ✔ taking over reports returns the same log for a report that carries nothing new
- ✔ taking over reports counts bytes the board dropped before a report as lost and never invents them
- ✔ taking over reports a counter that goes back is a board that started again
- ✔ taking over reports stays within its character and entry limits and counts what it removed
- ✔ taking over reports clearing empties the view; bytes taken over before do not come back
- ✔ lines, hexadecimal rows and sending decodes UTF-8 across reports and splits lines at "\n", dropping "\r"
- ✔ lines, hexadecimal rows and sending shows sent text as lines of its own between the received data
- ✔ lines, hexadecimal rows and sending encodes typed text as UTF-8 with the chosen line ending
- ✔ lines, hexadecimal rows and sending hexadecimal rows hold at most 16 bytes, numbered per direction
- ✔ lines, hexadecimal rows and sending writes the log as text with time and direction
- ✔ bit rate check (ATmega328P datasheet, 8-bit frames) 9615 bit/s against a 9600 monitor matches
- ✔ bit rate check (ATmega328P datasheet, 8-bit frames) 115 200 at 16 MHz (U2X0, UBRR0 = 16, Arduino's setting) is marginal: +2.1 %
- ✔ bit rate check (ATmega328P datasheet, 8-bit frames) 115 200 without U2X0 (UBRR0 = 8) is −3.5 %: marginal; a wrong rate is a mismatch

### `tests/unit/simulation-settings.test.ts` — 10/10

- ✔ simulation settings stored in the project returns complete defaults for a project without settings
- ✔ simulation settings stored in the project keeps valid values and replaces everything else by defaults
- ✔ simulation settings stored in the project never returns anything but settings, whatever the file contains
- ✔ simulation settings stored in the project accepts firmware as Intel HEX text only, and only up to the size limit
- ✔ simulation settings stored in the project builds the analysis of a run from the stored parameters
- ✔ simulation settings stored in the project is read from the extension of the project
- ✔ signatures of the circuit change with connectivity and with parameters, and with nothing else
- ✔ plan of a run adds the virtual sources that are switched on and connected with both leads
- ✔ plan of a run records the oscilloscope channels that are connected
- ✔ plan of a run applies a pressed button to a running simulation and restarts it for anything structural

### `tests/unit/unresolved.test.ts` — 6/6

- ✔ unresolved connections lists a logical connection until it is made physically
- ✔ unresolved connections does not count a connection through another strip as made
- ✔ components that wait for their place clears the mark in the same undo step when the component is moved
- ✔ components that wait for their place removes the extension entry when the mark was all it held
- ✔ components that wait for their place leaves every other command exactly as it is
- ✔ components that wait for their place finds moved components inside a batch

### `tests/unit/waveform-export.test.ts` — 6/6

- ✔ CSV tables writes one header row and CR LF line ends; fields with a comma, a quote or a line break are quoted
- ✔ CSV tables numbers read back to the same double; values that are not finite are empty cells
- ✔ CSV tables a shorter column leaves its remaining cells empty
- ✔ oscilloscope traces channels with the same samples share one time column
- ✔ oscilloscope traces channels with different samples get a time column each
- ✔ file names replaces characters a file system refuses and keeps a fallback for an empty name

## 4. Paket testleri (dosya başına)

### `@notreda/core` — 151/151

| Dosya | Test | Geçen |
| --- | ---: | ---: |
| `tests/unit/commands.session.test.ts` | 16 | 16 |
| `tests/unit/compare.test.ts` | 8 | 8 |
| `tests/unit/connectivity.test.ts` | 13 | 13 |
| `tests/unit/contract.schemas.test.ts` | 25 | 25 |
| `tests/unit/definitions.refresh.test.ts` | 10 | 10 |
| `tests/unit/moduleRegistry.test.ts` | 22 | 22 |
| `tests/unit/public-api.test.ts` | 3 | 3 |
| `tests/unit/serialization.test.ts` | 24 | 24 |
| `tests/unit/settings.workspace.test.ts` | 4 | 4 |
| `tests/unit/simulation.history.test.ts` | 9 | 9 |
| `tests/unit/units.i18n.test.ts` | 13 | 13 |
| `tests/unit/wire.currents.test.ts` | 4 | 4 |

### `@notreda/engine3d` — 514/514

| Dosya | Test | Geçen |
| --- | ---: | ---: |
| `tests/assets/assetPipeline.test.ts` | 16 | 16 |
| `tests/assets/materialRefinement.test.ts` | 10 | 10 |
| `tests/assets/pathSafety.test.ts` | 4 | 4 |
| `tests/assets/pictureProjection.test.ts` | 4 | 4 |
| `tests/assets/shadingRefinement.test.ts` | 7 | 7 |
| `tests/breadboard/breadboard.test.ts` | 8 | 8 |
| `tests/camera/camera.test.ts` | 15 | 15 |
| `tests/components/definitions.test.ts` | 12 | 12 |
| `tests/connectivity/netBuilder.test.ts` | 16 | 16 |
| `tests/contracts/schema.test.ts` | 12 | 12 |
| `tests/core/commandTranslator.test.ts` | 29 | 29 |
| `tests/core/coreBridge.test.ts` | 3 | 3 |
| `tests/core/coreEditing.test.ts` | 35 | 35 |
| `tests/core/coreIntegration.test.ts` | 17 | 17 |
| `tests/core/definitions.test.ts` | 38 | 38 |
| `tests/core/extension.test.ts` | 7 | 7 |
| `tests/core/projectMapper.test.ts` | 22 | 22 |
| `tests/core/simulationAdapter.test.ts` | 8 | 8 |
| `tests/core/transforms.test.ts` | 8 | 8 |
| `tests/core/vendoredContract.test.ts` | 9 | 9 |
| `tests/engine/controls.test.ts` | 18 | 18 |
| `tests/engine/engine.test.ts` | 20 | 20 |
| `tests/engine/hosting.test.ts` | 12 | 12 |
| `tests/engine/interaction.test.ts` | 27 | 27 |
| `tests/engine/simulation.test.ts` | 11 | 11 |
| `tests/integration/projectDocument.test.ts` | 15 | 15 |
| `tests/integration/reducer.test.ts` | 12 | 12 |
| `tests/interaction/collision.test.ts` | 7 | 7 |
| `tests/interaction/placement.test.ts` | 18 | 18 |
| `tests/locales/i18n.test.ts` | 7 | 7 |
| `tests/performance/scaling.test.ts` | 7 | 7 |
| `tests/rendering/EffectsLayer.test.ts` | 3 | 3 |
| `tests/rendering/frameStatistics.test.ts` | 7 | 7 |
| `tests/rendering/overlayLayer.test.ts` | 4 | 4 |
| `tests/rendering/PropsLayer.test.ts` | 2 | 2 |
| `tests/rendering/shadowInvalidation.test.ts` | 2 | 2 |
| `tests/shared/math.test.ts` | 12 | 12 |
| `tests/shared/version.test.ts` | 5 | 5 |
| `tests/wires/obstacles.test.ts` | 10 | 10 |
| `tests/wires/separation.test.ts` | 8 | 8 |
| `tests/wires/wire.test.ts` | 27 | 27 |

### `@notreda/components` — 87/87

| Dosya | Test | Geçen |
| --- | ---: | ---: |
| `tests/assets.test.ts` | 3 | 3 |
| `tests/boards.test.ts` | 5 | 5 |
| `tests/breadboard.test.ts` | 5 | 5 |
| `tests/catalog.test.ts` | 15 | 15 |
| `tests/devices.test.ts` | 9 | 9 |
| `tests/expansion.test.ts` | 9 | 9 |
| `tests/families.test.ts` | 23 | 23 |
| `tests/helpers.test.ts` | 13 | 13 |
| `tests/library.version.test.ts` | 1 | 1 |
| `tests/schema.test.ts` | 4 | 4 |

### `@notreda/simulation` — 1503/1516

| Dosya | Test | Geçen |
| --- | ---: | ---: |
| `tests/ac/ac.test.ts` | 17 | 17 |
| `tests/connectivity/connectivity.test.ts` | 37 | 37 |
| `tests/dc/linear.test.ts` | 28 | 28 |
| `tests/dc/nonlinear.test.ts` | 39 | 39 |
| `tests/dc/pseudo-transient.test.ts` | 2 | 2 |
| `tests/digital/gates.test.ts` | 51 | 51 |
| `tests/digital/logic-family.test.ts` | 69 | 69 |
| `tests/digital/sequential.test.ts` | 17 | 17 |
| `tests/engine/api.test.ts` | 39 | 39 |
| `tests/engine/coarse.test.ts` | 1 | 1 |
| `tests/engine/contracts.test.ts` | 23 | 23 |
| `tests/engine/loose-nodes.test.ts` | 14 | 14 |
| `tests/engine/worker.test.ts` | 8 | 8 |
| `tests/examples/examples.test.ts` | 21 | 21 |
| `tests/instruments/instruments.test.ts` | 24 | 24 |
| `tests/instruments/protocols.test.ts` | 6 | 6 |
| `tests/instruments/signal-window.test.ts` | 2 | 2 |
| `tests/math/linear-algebra.test.ts` | 19 | 19 |
| `tests/mcu/adc-timing.test.ts` | 2 | 2 |
| `tests/mcu/graphics-libraries.test.ts` | 11 | 11 |
| `tests/mcu/libraries.test.ts` | 12 | 12 |
| `tests/mcu/mcu.test.ts` | 111 | 111 |
| `tests/mcu/serial.test.ts` | 8 | 8 |
| `tests/mcu/user-button.test.ts` | 4 | 4 |
| `tests/mixed/mixed.test.ts` | 23 | 23 |
| `tests/mixed/released-output.test.ts` | 1 | 1 |
| `tests/models/analog-specials.test.ts` | 19 | 19 |
| `tests/models/audio.test.ts` | 9 | 9 |
| `tests/models/bench-instruments.test.ts` | 21 | 21 |
| `tests/models/bus-sensors.test.ts` | 21 | 21 |
| `tests/models/chargers.test.ts` | 9 | 9 |
| `tests/models/clocks.test.ts` | 10 | 10 |
| `tests/models/converters.test.ts` | 14 | 14 |
| `tests/models/discretes.test.ts` | 15 | 15 |
| `tests/models/display-drivers.test.ts` | 10 | 10 |
| `tests/models/drivers.test.ts` | 18 | 18 |
| `tests/models/extended.test.ts` | 44 | 44 |
| `tests/models/families.test.ts` | 35 | 35 |
| `tests/models/gate-drivers.test.ts` | 9 | 9 |
| `tests/models/graphic-displays.test.ts` | 23 | 23 |
| `tests/models/ics.test.ts` | 18 | 18 |
| `tests/models/lab-instruments.test.ts` | 23 | 23 |
| `tests/models/links.test.ts` | 24 | 24 |
| `tests/models/memories.test.ts` | 16 | 16 |
| `tests/models/modules.test.ts` | 30 | 30 |
| `tests/models/motor-drivers.test.ts` | 13 | 13 |
| `tests/models/negative-regulators.test.ts` | 6 | 6 |
| `tests/models/opto.test.ts` | 11 | 11 |
| `tests/models/outputs.test.ts` | 31 | 31 |
| `tests/models/own-part.test.ts` | 18 | 18 |
| `tests/models/peripherals.test.ts` | 6 | 6 |
| `tests/models/port-expanders.test.ts` | 7 | 7 |
| `tests/models/power-converters.test.ts` | 9 | 9 |
| `tests/models/pwm-controllers.test.ts` | 9 | 9 |
| `tests/models/remote-codecs.test.ts` | 13 | 13 |
| `tests/models/sensors.test.ts` | 17 | 17 |
| `tests/models/serial-modules.test.ts` | 14 | 14 |
| `tests/models/single-wire.test.ts` | 9 | 9 |
| `tests/models/timers-and-pots.test.ts` | 17 | 17 |
| `tests/models/variants.test.ts` | 13 | 13 |
| `tests/models/wireless.test.ts` | 10 | 10 |
| `tests/python/hardware.test.ts` | 18 | 18 |
| `tests/python/language.test.ts` | 16 | 16 |
| `tests/shared/units.test.ts` | 35 | 35 |
| `tests/sketch/boards.test.ts` | 19 | 19 |
| `tests/sketch/debugger.test.ts` | 7 | 7 |
| `tests/sketch/editor.test.ts` | 4 | 4 |
| `tests/sketch/every-board.test.ts` | 132 | 119 |
| `tests/sketch/language.test.ts` | 25 | 25 |
| `tests/sketch/memory.test.ts` | 3 | 3 |
| `tests/sketch/module-libraries.test.ts` | 27 | 27 |
| `tests/sketch/network.test.ts` | 8 | 8 |
| `tests/spice/ngspice-reference.test.ts` | 11 | 11 |
| `tests/spice/spice.test.ts` | 24 | 24 |
| `tests/transient/ringing.test.ts` | 1 | 1 |
| `tests/transient/transient.test.ts` | 26 | 26 |

### `@notreda/pcb-schematic` — 353/353

| Dosya | Test | Geçen |
| --- | ---: | ---: |
| `tests/autoPlace.test.ts` | 7 | 7 |
| `tests/drawing.test.ts` | 26 | 26 |
| `tests/examples.test.ts` | 15 | 15 |
| `tests/export.test.ts` | 26 | 26 |
| `tests/fitBoard.test.ts` | 7 | 7 |
| `tests/format.test.ts` | 4 | 4 |
| `tests/geometry.test.ts` | 24 | 24 |
| `tests/integration-examples.test.ts` | 6 | 6 |
| `tests/libraries.test.ts` | 29 | 29 |
| `tests/libraryPayload.test.ts` | 2 | 2 |
| `tests/live.test.ts` | 3 | 3 |
| `tests/module.test.ts` | 23 | 23 |
| `tests/netlist-erc.test.ts` | 24 | 24 |
| `tests/pcb.test.ts` | 39 | 39 |
| `tests/routing-zones-sync.test.ts` | 33 | 33 |
| `tests/schematic.test.ts` | 25 | 25 |
| `tests/smoke.test.ts` | 1 | 1 |
| `tests/syncDecisions.test.ts` | 3 | 3 |
| `tests/syncParking.test.ts` | 3 | 3 |
| `tests/ui.test.tsx` | 17 | 17 |
| `tests/validation.test.ts` | 20 | 20 |
| `tests/viewer3d.test.ts` | 16 | 16 |

### `@notreda/desktop` — 280/280

| Dosya | Test | Geçen |
| --- | ---: | ---: |
| `tests/unit/appPaths.test.ts` | 4 | 4 |
| `tests/unit/arduino-tools.test.ts` | 8 | 8 |
| `tests/unit/assistant.test.ts` | 12 | 12 |
| `tests/unit/blocks.test.ts` | 11 | 11 |
| `tests/unit/collab.test.ts` | 19 | 19 |
| `tests/unit/enclosure.test.ts` | 5 | 5 |
| `tests/unit/gallery.test.ts` | 6 | 6 |
| `tests/unit/legacyProfile.test.ts` | 3 | 3 |
| `tests/unit/lessons.test.ts` | 6 | 6 |
| `tests/unit/live-tools.test.ts` | 9 | 9 |
| `tests/unit/main.services.test.ts` | 28 | 28 |
| `tests/unit/network.test.ts` | 9 | 9 |
| `tests/unit/screens.test.ts` | 13 | 13 |
| `tests/unit/security.settings.test.ts` | 10 | 10 |
| `tests/unit/simple-view.test.ts` | 5 | 5 |
| `tests/unit/sketch-examples.test.ts` | 46 | 46 |
| `tests/unit/sketch-pins.test.ts` | 3 | 3 |
| `tests/unit/slider-scale.test.ts` | 19 | 19 |
| `tests/unit/sound.test.ts` | 2 | 2 |
| `tests/unit/starter-sketch.test.ts` | 50 | 50 |
| `tests/unit/strain.test.ts` | 12 | 12 |

## 5. Uçtan uca testler (`tests/e2e`)

### `tests/e2e/product/05-security-layout.test.mjs` — 9/9

- ✔ the renderer is sandboxed, isolated and has no Node.js access _(4,0 s)_
- ✔ a strict Content Security Policy is delivered and enforced _(0,2 s)_
- ✔ no request can leave the computer and no window can be opened _(0,1 s)_
- ✔ the application protocol serves only files of the application _(0,0 s)_
- ✔ IPC payloads are validated and paths never come from the renderer _(0,0 s)_
- ✔ blocked attempts are written to the local log; user data stays in the chosen folder _(0,3 s)_
- ✔ the layout adapts to common desktop sizes and keeps the workspace dominant _(2,1 s)_
- ✔ the product build starts without the test hook and behaves the same _(2,5 s)_
- ✔ navigation away from the application is blocked _(1,8 s)_

### `tests/e2e/product/06-product-shell.test.mjs` — 6/6

- ✔ starts in Turkish and activates the four modules of the product _(2,5 s)_
- ✔ offers the five workspaces and every one of them is available _(0,8 s)_
- ✔ lists the 1793 real components with search, categories and capability indicators _(2,9 s)_
- ✔ files the parts of the expansion package under groups and says that their data is not verified _(1,4 s)_
- ✔ changes graphics quality and language in the settings and keeps them _(0,8 s)_
- ✔ shows the modules with their real versions and the application version _(1,2 s)_

### `tests/e2e/product/07-reference-workflow.test.mjs` — 11/11

- ✔ 1–3: a new project gets real components from the library, placed with the mouse _(5,9 s)_
- ✔ 4–5: jumper wires drawn with the wire tool complete the circuit; the nets are the expected ones _(2,6 s)_
- ✔ 6–8: the simulation computes the circuit; the LED follows the computed current _(2,3 s)_
- ✔ 9–10: the schematic shows the same components, pins and nets, and edits them in the same project _(0,9 s)_
- ✔ 10: the netlist of the schematic names the parts, values and nets of the project and is written to a file _(0,2 s)_
- ✔ 10: the export menu writes the circuit as a SPICE netlist, as the simulation engine solves it _(0,2 s)_
- ✔ 11–12: the parts are transferred to the board; breadboard and wires are not; footprints are assigned _(1,3 s)_
- ✔ 13–14: the board is routed automatically and passes the design rule check _(0,6 s)_
- ✔ 15: the 3D view of the board shows the routed board with the models of the component library _(1,3 s)_
- ✔ 16: manufacturing files are generated, checked and written; open issues are stated _(0,3 s)_
- ✔ 17–19: the project is saved, the application closed and started again; everything is restored _(4,5 s)_

### `tests/e2e/product/08-instruments-and-sync.test.mjs` — 5/5

- ✔ an Arduino Uno with an LED on D13 is built on the bench _(9,5 s)_
- ✔ the board runs an example program and the oscilloscope measures its square wave _(1,3 s)_
- ✔ the logic analyzer shows the same square wave for a channel on the net of D13 _(0,5 s)_
- ✔ a component added in the schematic exists in the project and waits for its place on the bench _(1,6 s)_
- ✔ a physical connection cannot be removed from the schematic; the user is told why _(0,4 s)_

### `tests/e2e/product/09-example-projects.test.mjs` — 6/6

- ✔ the welcome screen offers the examples of the examples folder _(1,7 s)_
- ✔ "Buton ile LED": the LED is dark until the button is pressed, then carries the analytic current; the board is routed _(4,2 s)_
- ✔ "Gerilim Bölücü": the tap voltage is the divider ratio of the values in the file _(3,4 s)_
- ✔ "Gerilim Bölücü": a DC sweep of the battery and an AC sweep with the battery as the input follow the divider ratio _(3,3 s)_
- ✔ "RC Şarj Devresi": the capacitor voltage follows 9 V · (1 − e^(−t/τ)) _(3,2 s)_
- ✔ "Arduino ile Yanıp Sönen LED": the program switches the LED every half second of simulated time _(5,4 s)_

### `tests/e2e/product/10-bench-editing.test.mjs` — 7/7

- ✔ the example is the expected circuit _(4,0 s)_
- ✔ a part is moved with the mouse: its position changes in the project, its wires stay attached _(0,9 s)_
- ✔ the R key turns the selected part by a quarter turn _(0,0 s)_
- ✔ pulling the LED out of the breadboard opens the circuit; undo seats it again _(0,9 s)_
- ✔ a wire is selected with a click and removed with Delete; undo brings the connection back _(0,0 s)_
- ✔ a component is dragged out of the library and dropped onto the breadboard: it is seated where it is dropped _(0,8 s)_
- ✔ the keyboard edits the bench: arrow keys nudge the selected part by a grid step, Ctrl+D duplicates it _(0,1 s)_

### `tests/e2e/product/11-generator-ac-sweep.test.mjs` — 5/5

- ✔ an RC low-pass is built on the breadboard, without a source of its own _(5,1 s)_
- ✔ the function generator drives an AC sweep; the plot shows the corner frequency of the circuit _(0,7 s)_
- ✔ at the corner frequency the oscilloscope shows the sine attenuated to 1/√2 _(0,5 s)_
- ✔ the adjustable DC supply sets its voltage; a capacitor takes no direct current _(0,4 s)_
- ✔ an AC sweep without an input is refused with a note that says what to connect _(0,1 s)_

### `tests/e2e/product/12-live-and-instruments.test.mjs` — 4/4

- ✔ a live simulation follows the push button while it runs; it is paused, resumed and stopped _(6,2 s)_
- ✔ computed voltages and currents are shown as labels in the 3D view on request, in Turkish number format _(5,5 s)_
- ✔ the probes of the multimeter are taken from the selection of the 3D view _(4,8 s)_
- ✔ a compiled program is loaded from a HEX file of the user and runs; a file that is no program is refused _(4,4 s)_

### `tests/e2e/product/13-expansion-parts.test.mjs` — 8/8

- ✔ parts of the expansion package are put on the bench; an IC turns by itself to straddle the channel _(6,8 s)_
- ✔ jumper wires connect leads in holes and the leads of the part that stands free _(4,4 s)_
- ✔ the simulation takes the parts in with the models of their families and says what the circuit lacks _(0,5 s)_
- ✔ the schematic draws the parts with the pin numbers of the parts _(0,8 s)_
- ✔ the parts go to the board with their land patterns, are routed and pass the design rule check _(1,6 s)_
- ✔ the 3D view of the board shows the models of the package on their pads _(1,3 s)_
- ✔ the manufacturing export states that the generated land pattern is not verified _(0,2 s)_
- ✔ the project is saved, the application closed and started again; the parts are all there _(2,8 s)_

### `tests/e2e/product/14-wire-terminals.test.mjs` — 1/1

- ✔ the wires of the 9 V battery leave its studs through a snap connector and never run through the cell _(4,0 s)_

### `tests/e2e/product/15-wire-obstacles.test.mjs` — 1/1

- ✔ a motor jumper clears the unrelated meter on placement, rotation and removal without changing pins, waypoints, or nets _(4,0 s)_

### `tests/e2e/product/16-scratch-to-board.test.mjs` — 6/6

- ✔ a transistor switch is built on an empty bench from library parts and jumper wires _(10,3 s)_
- ✔ the schematic of the circuit is drawn on its own: six symbols, every net wired _(0,3 s)_
- ✔ one click each: recommended footprint, transfer, automatic placement _(0,4 s)_
- ✔ the board is set to the size its parts need: offered after the placement, one click, one undo step _(0,3 s)_
- ✔ the board routes completely, passes the design rule check and its production files are not blocked _(0,5 s)_
- ✔ the project file brings the circuit and its board back after the application was closed _(2,5 s)_

### `tests/e2e/product/17-workbench-layout.test.mjs` — 4/4

- ✔ tabs that do not fit are announced by an arrow and brought in by it _(2,6 s)_
- ✔ the result tables fit the panel and the analysis settings are not cut off _(0,4 s)_
- ✔ the line between the laboratory and the workbench is a handle _(0,2 s)_
- ✔ a run that fails says why, in the workbench itself _(0,2 s)_

### `tests/e2e/product/18-bench-extras.test.mjs` — 5/5

- ✔ an empty bench says where to start, and stops saying it with the first part _(3,7 s)_
- ✔ a seated resistor is duplicated into the next free holes of the board (Edit menu) _(0,6 s)_
- ✔ the Edit menu turns the selected part, as the R key does _(0,6 s)_
- ✔ a view that was turned by hand is not shown as a named view any more _(1,2 s)_
- ✔ the shortcut list covers the bench and the editors _(0,4 s)_

### `tests/e2e/product/19-interactive-instruments.test.mjs` — 6/6

- ✔ the wire colour is chosen before drawing and changed afterwards _(5,8 s)_
- ✔ the library offers the wire colours in its wires category _(0,2 s)_
- ✔ the multimeter shows the simulated battery voltage on its own screen _(1,1 s)_
- ✔ the selector of the multimeter is turned on the model and the reading follows _(0,5 s)_
- ✔ a push button on the bench is pressed by holding the mouse on its cap _(0,5 s)_
- ✔ a connection of the schematic is made on the bench with one click, where there is room for a wire _(0,1 s)_

### `tests/e2e/product/20-older-projects-and-board-reset.test.mjs` — 2/2

- ✔ a project of version 0.10.0 passed on the command line gets the definitions of today: its button is pressed on the model _(4,0 s)_
- ✔ the reset button of the Arduino holds the program while it is pressed and starts it again when it is let go _(7,1 s)_

### `tests/e2e/product/21-circuit-library.test.mjs` — 6/6

- ✔ the welcome screen offers the library; the browser lists, searches and filters its circuits _(3,7 s)_
- ✔ a circuit is opened as an unsaved copy and gives the documented values in the simulation _(3,3 s)_
- ✔ the schematic of a library circuit is drawn from its nets and its board is made with the steps of the PCB workspace _(2,4 s)_
- ✔ unsaved work is not thrown away when a circuit of the library is opened _(0,4 s)_
- ✔ a circuit that is opened for the interactive simulation is operated on the bench _(1,7 s)_
- ✔ with the interface in English the library is in English _(0,9 s)_

### `tests/e2e/product/22-serial-and-export.test.mjs` — 2/2

- ✔ the serial port shows what the board writes and sends what the user types _(4,4 s)_
- ✔ the oscilloscope capture and the plotted series are saved as CSV _(0,6 s)_

### `tests/e2e/product/23-project-compare.test.mjs` — 2/2

- ✔ the open project is compared with its saved version _(3,7 s)_
- ✔ the open project is compared with a project file, which is read and not opened _(0,6 s)_

### `tests/e2e/product/24-command-palette.test.mjs` — 7/7

- ✔ Ctrl+K lists the commands that can run now; the keyboard moves through them and Escape closes _(4,7 s)_
- ✔ a part is found by its reference and selected; the palette then offers the commands for it _(0,4 s)_
- ✔ a deletion from the palette is one project command, and the palette undoes it _(0,8 s)_
- ✔ the analysis type is changed from the palette and Ctrl+Z takes the change back _(0,5 s)_
- ✔ layouts: a preset arranges the workspace, a layout is saved under a name and applied again _(1,3 s)_
- ✔ the context menu of a part in the project explorer runs the commands of the palette _(0,6 s)_
- ✔ recent commands and saved layouts are kept across a restart; without a project only file commands are offered _(4,5 s)_

### `tests/e2e/product/25-drawing-export.test.mjs` — 6/6

- ✔ the schematic is exported as an SVG drawing that opens and draws again _(8,4 s)_
- ✔ the schematic is exported as a black-and-white PDF: one A4 page, embedded fonts, vectors and text _(1,8 s)_
- ✔ the board is exported 1:1 as a PDF with the chosen layers and the drill table of the board _(0,8 s)_
- ✔ the board seen from below is exported as a mirrored black-and-white SVG at the true size _(0,4 s)_
- ✔ the bottom copper is printed on a page of the size of the board, without a title block; a scale that does not fit is said in the dialog _(0,9 s)_
- ✔ the palette offers the drawings; a drawing without layers is refused with a reason _(0,9 s)_

### `tests/e2e/product/26-simulation-history.test.mjs` — 2/2

- ✔ runs are kept, compared, exported as CSV and there again after a restart _(7,4 s)_
- ✔ a transient with hundreds of points is kept as a summary of a few kilobytes _(3,9 s)_

### `tests/e2e/product/27-workspace-navigation.test.mjs` — 4/4

- ✔ Ctrl+F goes to the filter of the project explorer, which finds parts, nets and connections _(3,3 s)_
- ✔ the arrow keys move through the rows of the project explorer _(0,1 s)_
- ✔ Alt+← and Alt+→ go back and forward through the selections and skip what was deleted _(0,7 s)_
- ✔ the context menu of a library part places it and keeps it among the favourites _(1,8 s)_

### `tests/e2e/product/28-programs-and-screens.test.mjs` — 3/3

- ✔ the parking sensor shows the distance that is set while it runs _(4,9 s)_
- ✔ a mistake in the program is named with its line; the corrected program runs; a program is written from the wiring _(7,6 s)_
- ✔ the smart station: display, ring, servo, warning light and buzzer follow the controls _(6,3 s)_

### `tests/e2e/product/29-simple-view.test.mjs` — 8/8

- ✔ a new user meets the simple view: three ways to begin, pictures of the usual parts, one run button _(2,1 s)_
- ✔ a circuit is built and run with the controls of the simple view alone; one line names the next step _(5,2 s)_
- ✔ the values of a part stand in a card over the bench that comes and goes with the selection _(0,4 s)_
- ✔ the simulation workspace has five tabs at most and one menu for the instruments _(0,2 s)_
- ✔ the messages open from the status bar _(0,1 s)_
- ✔ the detailed view is one click away, keeps the project as it is, and is remembered _(2,6 s)_
- ✔ a circuit with a board shows its code; nothing overlaps on small windows and in English _(5,0 s)_
- ✔ the hints can be switched off for good _(0,1 s)_

### `tests/e2e/product/30-live-circuit.test.mjs` — 5/5

- ✔ The simple sheet: parts are picked with P, placed and wired _(2,1 s)_
- ✔ The circuit runs on the sheet: levels, probe and paper _(2,9 s)_
- ✔ The simple board editor: placing, tracks, check, 3D board in layers _(1,0 s)_
- ✔ Currents and heat on the bench; an overloaded LED burns and is replaced _(1,9 s)_
- ✔ "What is wrong with my circuit?" finds a short circuit and takes the wire out _(0,2 s)_

### `tests/e2e/product/31-debug-and-learn.test.mjs` — 6/6

- ✔ The debugger stops at a line, shows variables and steps _(4,3 s)_
- ✔ The serial plotter draws what the program prints _(2,0 s)_
- ✔ The time line goes back to earlier moments _(0,2 s)_
- ✔ A lesson checks the run, the measured value and the change by itself _(0,5 s)_
- ✔ A puzzle is unsolved as given and solved with the missing part _(0,3 s)_
- ✔ Homework goes to the learner and back, and the points are computed anew _(0,9 s)_

### `tests/e2e/product/32-make-and-exchange.test.mjs` — 6/6

- ✔ The assembly guide goes through every step and is saved as a PDF _(4,0 s)_
- ✔ The shopping list adds up the prices of the user and is saved as a table _(0,4 s)_
- ✔ The enclosure fits the board and is saved as STL _(0,3 s)_
- ✔ The design is exported as a KiCad project _(0,2 s)_
- ✔ Tolerance, battery life and fault finding work on the open circuit _(0,8 s)_
- ✔ A SPICE netlist opens as a circuit on the bench and runs _(0,3 s)_

### `tests/e2e/product/33-virtual-world.test.mjs` — 4/4

- ✔ A sensor measures the obstacle on the bench, and the program reacts while it is dragged _(4,5 s)_
- ✔ The surroundings set the value in the Controls panel; the room gets dark; everything can be taken away _(2,2 s)_
- ✔ The running circuit is filmed _(6,4 s)_
- ✔ The line follower is built and drives on the track _(1,2 s)_

### `tests/e2e/product/34-other-boards.test.mjs` — 3/3

- ✔ ESP32: placed, wired, programmed and running _(8,8 s)_
- ✔ Pico: placed, wired, programmed and running _(5,7 s)_
- ✔ Mega: placed, wired, programmed and running _(5,7 s)_

### `tests/e2e/product/35-first-start-and-menu.test.mjs` — 2/2

- ✔ the first project begins with the tour, and only the first _(5,0 s)_
- ✔ a right click opens the menu of what is under the pointer _(0,7 s)_

### `tests/e2e/product/36-virtual-network.test.mjs` — 6/6

- ✔ the lamp is switched on the web page of the ESP32 _(5,0 s)_
- ✔ the page lives apart from the application _(0,0 s)_
- ✔ an address the program does not know, and a router that is switched off _(0,4 s)_
- ✔ measurements arrive at the cloud and are drawn _(5,5 s)_
- ✔ a message over MQTT switches the lamp _(2,4 s)_
- ✔ a site of the user is saved with the project _(0,1 s)_

### `tests/e2e/product/37-blocks.test.mjs` — 6/6

- ✔ a ready circuit begins with blocks for its parts _(2,8 s)_
- ✔ blocks are dragged into the program and into gaps _(0,5 s)_
- ✔ typing into a gap is one step to undo, throwing away another _(0,3 s)_
- ✔ an empty test says what is missing _(0,1 s)_
- ✔ the board runs the blocks and writes on the serial monitor; a change is loaded _(1,1 s)_
- ✔ code changed by hand is kept until the user decides for the blocks _(0,3 s)_

### `tests/e2e/product/38-micropython.test.mjs` — 3/3

- ✔ the example is Python and runs on the Pico _(7,9 s)_
- ✔ the debugger halts the Python program and shows its variables _(0,3 s)_
- ✔ mistakes: one in the text, one while it runs _(2,0 s)_

### `tests/e2e/product/39-assistant.test.mjs` — 6/6

- ✔ the start page builds a circuit from one line _(2,5 s)_
- ✔ a sentence becomes a circuit that runs, without the internet _(0,5 s)_
- ✔ the explainer names the lines of the program and the parts at its pins _(0,6 s)_
- ✔ the photo tool says what it needs, and the model is asked only once it is switched on _(0,5 s)_
- ✔ a wrong answer goes back once, the corrected circuit is built from the photo _(0,4 s)_
- ✔ the key and the address stay in the profile of the user, and nothing is asked when switched off _(0,1 s)_

### `tests/e2e/product/40-real-board.test.mjs` — 6/6

- ✔ an Arduino program is compiled by the tools of Arduino and uploaded _(3,5 s)_
- ✔ a mistake is shown with its line, a missing library is fetched when the user wants it _(1,3 s)_
- ✔ a compiled file goes to the Uno without any tools, page by page _(0,3 s)_
- ✔ the serial monitor shows what the real board writes and answers it _(0,0 s)_
- ✔ a MicroPython program is written into main.py _(0,3 s)_
- ✔ the model on the bench follows the real board _(1,1 s)_

### `tests/e2e/product/41-own-part.test.mjs` — 3/3

- ✔ the form says what is missing and saves the part _(3,8 s)_
- ✔ it works in a circuit: an Arduino reads its voltage, also when the value changes _(3,3 s)_
- ✔ it has a symbol and holes on the PCB, and is still there after a restart _(6,4 s)_

### `tests/e2e/product/42-sharing.test.mjs` — 4/4

- ✔ a link holds the whole circuit and opens it again _(3,6 s)_
- ✔ a link of the application opens in the window that is there _(0,3 s)_
- ✔ circuits of the gallery are listed and opened as copies _(0,3 s)_
- ✔ two windows build on one bench _(5,3 s)_

### `tests/e2e/product/43-web-version.test.mjs` — 3/3

- ✔ an Arduino circuit runs in the browser _(5,3 s)_
- ✔ a project is saved as a file, and its link opens it again _(0,9 s)_
- ✔ unsaved work is offered again after the page was closed _(3,2 s)_

### `tests/e2e/shell/01-startup-navigation.test.mjs` — 12/12

- ✔ starts on the Turkish welcome screen _(1,0 s)_
- ✔ creates a new project and shows the engineering workspace _(0,3 s)_
- ✔ offers the compact Turkish menu bar _(0,1 s)_
- ✔ provides labelled toolbar controls and keeps simulation controls disabled _(0,0 s)_
- ✔ navigates between the five workspaces and marks missing modules honestly _(0,2 s)_
- ✔ shows the organized component library without inventing components _(0,1 s)_
- ✔ collapses and restores every panel; diagnostics stay collapsed by default _(0,4 s)_
- ✔ keeps the 3D workspace dominant and offers camera, selection and fullscreen controls _(0,4 s)_
- ✔ reports real status information only _(0,0 s)_
- ✔ opens settings, switches the interface language and persists the choice _(0,6 s)_
- ✔ shows help, shortcuts, module manager and about with real version data _(1,2 s)_
- ✔ finishes without console errors _(0,0 s)_

### `tests/e2e/shell/02-project-lifecycle.test.mjs` — 10/10

- ✔ opens a sample circuit and shows only properties relevant to the selection _(1,2 s)_
- ✔ edits parameters, position and names as undoable commands _(0,5 s)_
- ✔ saves with "Farklı Kaydet" atomically and keeps a backup on the next save _(0,3 s)_
- ✔ lists the saved project under recent projects and reloads it unchanged _(0,2 s)_
- ✔ refuses corrupted or unsupported files without modifying them _(0,7 s)_
- ✔ opens files with dangling references and lists every problem in Turkish _(0,2 s)_
- ✔ asks before discarding unsaved changes - on close and on window close _(0,3 s)_
- ✔ validates in a background worker, exports and imports _(0,3 s)_
- ✔ opens a project passed on the command line and hands files over to the running instance _(2,1 s)_
- ✔ finishes without console errors _(0,0 s)_

### `tests/e2e/shell/03-autosave-recovery.test.mjs` — 5/5

- ✔ the autosave timer writes a recovery snapshot of unsaved work _(10,7 s)_
- ✔ after an unclean exit the snapshot is offered and restores the work _(2,6 s)_
- ✔ saving removes the snapshot _(0,0 s)_
- ✔ autosave can keep the saved project file up to date when enabled _(0,1 s)_
- ✔ a discarded snapshot is deleted and not offered again _(4,1 s)_

### `tests/e2e/shell/04-module-integration.test.mjs` — 8/8

- ✔ a simulation module registered later enables the simulation controls _(2,8 s)_
- ✔ the host hands a contract-conformant request to the module and shows only what it reports _(0,3 s)_
- ✔ a component library is validated against the contract before it reaches the interface _(0,3 s)_
- ✔ a 3D engine takes over the viewport and receives the host controls _(1,1 s)_
- ✔ schematic and PCB workspaces follow the declared capabilities _(0,6 s)_
- ✔ a failing or incompatible module is isolated and reported _(0,1 s)_
- ✔ deactivating a module withdraws its functions again _(0,0 s)_
- ✔ finishes without unexpected console errors _(0,0 s)_

## 6. Referans iş akışı (görev tanımı §16) ve onu doğrulayan testler

Dosya: `tests/e2e/product/07-reference-workflow.test.mjs` (gerçek uygulama, gerçek fare ve klavye).

| Adım | Doğrulama |
| --- | --- |
| 1 Yeni proje | “Yeni Proje” penceresi; boş proje, 4/4 modül etkin |
| 2–3 Kütüphaneden gerçek bileşenler, 3D yerleşim | Breadboard, buton, direnç, LED, 9 V pil kütüphane panelinden alınıp fareyle bırakılır; bacaklar deliklere oturur (`contact` bağlantıları) |
| 4 Fiziksel pinler arasında 3D kablo | Kablo aracıyla pil uçlarından breadboard deliklerine iki atlama kablosu |
| 5 Ağların doğrulanması | Beklenen 4 ağ; her bağlantı ucu bir bileşen örneği + pin kimliğidir; uygulamanın doğrulaması “sorun bulunamadı” |
| 6–7 Gerçek simülasyon, analitik karşılaştırma | Buton açık: akım < 1 µA. Buton kapalı: LED akımı bağımsız Shockley çözümünden en çok ‰1 sapar; Ohm ve Kirchhoff yasaları ağ gerilimlerinde sınanır; multimetre ‰2 içinde |
| 8 LED davranışı | Parlaklık = hesaplanan akım / 20 mA; 3D görünüme giden durum aynı değerdir |
| 9–10 Eşzamanlı şematik, kimlikler | Şematikteki bileşen, pin ve ağ kimlikleri projedekilerle aynı; şemada değer düzenleme ve geri alma tek geçmişte. Şemanın ağ listesi dosyaya yazılır ve projeyle pin pin karşılaştırılır (R1 “330 Ω”, BT1 “9 V”) |
| 11–12 PCB aktarımı, ayak izi atama | Breadboard ve atlama kabloları aktarılmaz; pil için önerilen vidalı klemens ayak izi (“Klemens 2'li (5,08 mm) ata”) tek tıkla atanır |
| 13 Yönlendirme | Otomatik yönlendirme (modülün iş parçacığında), tek geri alma adımı |
| 14 ERC ve DRC | 0 hata; “tasarım kuralı ihlali bulunamadı”; denetimin fiziksel güvenlik garantisi olmadığı metni |
| 15 3D PCB | Yönlendirilmiş kart, kütüphane GLB modelleriyle (≥ 3 model, pinler pedlerin üzerinde) |
| 16 Üretim dosyaları | ZIP içeriği diskten okunup doğrulanır: Gerber X2 başlıkları, Excellon delikleri, BOM, yerleştirme dosyası, rapor (durum: `not_reviewed` “İncelenmedi” — bütün ayak izleri doğrulanmış, engel listelenmez; kart bir üreticiyle denenmediği için “üretime hazır” yazılmaz) |
| 17–19 Kaydet, kapat, yeniden aç | Uygulama kapatılıp yeniden başlatılır; devre, şema, kart ve simülasyon ayarları aynen geri gelir |

## 7. Ek entegrasyon senaryoları ve kapsayan testler

| Senaryo | Test |
| --- | --- |
| Gerilim bölücü | `tests/accuracy/passive.test.ts`; `tests/e2e/product/09-example-projects.test.mjs` (“Gerilim Bölücü”) |
| Seri ve paralel dirençler | `tests/accuracy/passive.test.ts` |
| RC şarj devresi | `tests/accuracy/passive.test.ts`; `09-example-projects` (“RC Şarj Devresi”, osiloskop) |
| Diyot devresi | `tests/accuracy/semiconductor.test.ts` (1N4148, LED) |
| Transistörlü anahtarlama | `tests/accuracy/semiconductor.test.ts` (2N3904 kesim/doyum) |
| Sayısal lojik | `tests/accuracy/digital-mcu.test.ts` (74HC00 doğruluk tablosu) |
| Arduino Uno aygıt yazılımı | `tests/accuracy/digital-mcu.test.ts`; `tests/integration/live-simulation.test.ts`; `08-instruments-and-sync`; `09-example-projects` |
| Birden çok breadboard | `tests/integration/robustness.test.ts` (“several breadboards”) |
| Geçersiz bağlantılar | `tests/integration/robustness.test.ts` (“invalid connections”) |
| Eksik bileşenler / tanımlar | `tests/integration/robustness.test.ts` (“components the simulation cannot compute”) |
| Simülasyon modeli olmayan bileşenler | aynı dosya; `06-product-shell` (yetenek göstergeleri) |
| Geçersiz PCB ayak izleri | `tests/integration/robustness.test.ts` (“PCB footprints that cannot be used”) |
| Geri al / yinele | `tests/integration/robustness.test.ts` (“undo and redo across the workspaces”); `07`, `10-bench-editing` |
| Bozuk proje kurtarma | `tests/integration/robustness.test.ts` (“damaged project files”); `tests/e2e/shell/02`, `03` (otomatik kurtarma) |
| Canlı simülasyon | `tests/integration/live-simulation.test.ts`; `09-example-projects` (Arduino); `12-live-and-instruments` (çalışırken butona basma, duraklat / sürdür / durdur) |
| DC ve AC taramaları | `tests/accuracy/sweeps.test.ts`, `tests/integration/sweep-requests.test.ts`; `09-example-projects` (pilin DC taraması, pil girişli AC taraması); `11-generator-ac-sweep` (fonksiyon üreteci; girişsiz taramanın gerekçeli reddi) |
| Ölçü aletlerine giden diğer yollar | `12-live-and-instruments`: probların 3D seçimden alınması, 3D görünümde gerilim ve akım etiketleri, HEX dosyasından program yükleme |
| Şematikte ağ etiketleri, notlar, ikinci sayfa | `tests/integration/schematic-labels.test.ts` |
| SPICE netlist dışa aktarma | `tests/integration/spice-export.test.ts` (geri okuma; ngspice 45 ile karşılaştırma); `07-reference-workflow` (Dosya › Dışa Aktar) |
| Kütüphaneden sürükle-bırak, 3D önizleme | `10-bench-editing` (sürükleyip breadboard deliklerine bırakma); `06-product-shell` (modelin döndürülmesi) |
| 3D düzenleme (taşıma, döndürme, sökme, kablo silme) | `tests/e2e/product/10-bench-editing.test.mjs` |
| Şematik ↔ 3D eşzamanlama | `tests/integration/schematic-from-3d.test.ts`, `schematic-to-3d.test.ts`; `08-instruments-and-sync` |
| Sıfırdan kurulan devrenin karta aktarımı (örnek proje olmadan) | `tests/integration/pcb-auto-flow.test.ts`: altı devre (transistörlü anahtar, NE555, flaşör, sekiz LED, eviren yükselteç, Arduino trafik ışığı) boş projeden kurulur; önerilen ayak izi, aktarma, otomatik yerleşim, %100 yönlendirme, bulgusuz DRC, üretim dosyaları. `16-scratch-to-board`: aynı akış arayüzden, kütüphane parçaları ve atlama kablolarıyla, tek tıklarla |
| Otomatik şematik çizimi | `tests/integration/schematic-auto-draw.test.ts` (transistörlü anahtar kaynağı solda ve kesişmesiz çizilir; paralel kollar, kart ve entegre çevresi; 79, 151 ve 401 sembollü devrelerde ağlar doğru, çizim sayfanın içinde); `16-scratch-to-board` (altı sembol, her ağ çizili) |
| PCB otomatik yerleşimi, ayak izi önerileri | `packages/pcb-schematic/tests/autoPlace.test.ts`, `syncDecisions.test.ts`; `07-reference-workflow` (öneri metni ve tek tıkla atama) |
| Kütüphane araması (Türkçe karakter, ilgililik sırası) | `tests/unit/library-search.test.ts`; `06-product-shell` |
| Simülasyon tezgâhının yerleşimi | `17-workbench-layout`: sekme şeridinin okları, sürüklenen ayırıcı, dar tezgâhta sonuç tabloları, başarısız çalışmanın nedeni |
| Düzenle menüsü, çoğaltma, boş tezgâh notu, kısayol listesi | `18-bench-extras`; `packages/engine3d` (`engine.test.ts`: takılı parçanın kopyası boş deliklere oturur) |

## 8. Paketlenmiş uygulamanın doğrulanması

Kaynak: `release/release-verification.json` (26.12.2026 14:36); komut: `npm run verify:release`.

| Denetim | Sonuç |
| --- | --- |
| the packaged application starts and works (release/package-verification.json) | ✔ |
| the archive holds the 4175 files of the application | ✔ |
| the application starts from the extracted archive (release/portable-verification.json) | ✔ |
| the installer installs the 4175 files of the verified application, byte sizes equal | ✔ |
| the executable inside the installer is identical to the verified one (SHA-256) | ✔ |
| the application code inside the installer is identical to the verified one (SHA-256) | ✔ |

| Dosya | Boyut | SHA-256 |
| --- | ---: | --- |
| `release/Arc-Labs-Setup-0.15.0-x64.exe` | 140,0 MB | `b2c4a8a4f3dd5ffb318e97e8bd913696687ff539cb01cda2d89e74e75cd39cbc` |
| `release/Arc-Labs-0.15.0-x64-portable.zip` | 171,7 MB | `1a1b28b03a1402c923ffc1ead95bdc24155021dbb18b118cd025495779b98d81` |

- Kurulum programı **çalıştırılmamıştır**: kurulum, bu betiği çalıştıran kullanıcının profiline kısayol, kaldırma kaydı ve `.arclabs` dosya ilişkilendirmesi eklerdi. Bunun yerine kurulum dosyasının içeriği açılmış ve doğrulanmış uygulamayla dosya dosya karşılaştırılmıştır.
- Paketlenmiş yürütülebilir dosyada hata ayıklama arayüzü kapalıdır (Electron sigortaları); bu yüzden paket, uygulamanın kendi günlüğünden doğrulanır (`scripts/verify-package.mjs`).
- İmza: **imzasız**.

## 9. Testleri yineleme

```
npm run build                # paketler, destek matrisi, varlıklar, uygulama
npm run typecheck            # bütün çalışma alanları + tests/
npm run test                 # paket testleri + modüller arası testler
npm run test:e2e             # uçtan uca (uygulamayı derler, ~9 dk)
npm run test:collect         # birim/entegrasyon sonuçlarını tests/results altına yazar
npm run dist && npm run verify:release
npm run reports              # bu raporu yeniden üretir
```
