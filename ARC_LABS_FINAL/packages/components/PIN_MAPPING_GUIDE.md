# Pin mapping guide

## Model

```
ComponentDefinition
 └─ pins[]                     electrical pins = nets a wire can join
     ├─ id                     stable identifier shared by 3D, schematic, simulation and PCB
     ├─ number / name          manufacturer pin number and name
     ├─ electricalType         passive | input | output | bidirectional | power-in | power-out | ground |
     │                         open-collector | open-drain | analog-in | analog-out | no-connect
     └─ connectionPoints[]     physical contacts of that pin
         ├─ id                 unique within the pin ("main", "header", "tail", "a5", "cn7_12_top"...)
         ├─ node               glTF anchor name CP__<pin>__<id> (null for instanced tie points)
         ├─ position           millimetres, component frame, +Y up
         ├─ direction          outward mating direction (unit vector)
         ├─ connector          connector type id (assets/connectors/connector_types.json)
         └─ contact            shape, size and mating length in millimetres
internalConnections[]          pins that are always connected inside the component
```

Rules:

* Electrical connectivity is always stored as `PinReference { componentInstanceId, pinId }`.
  Coordinates are used only to *suggest* a connection (`suggestBreadboardConnections`, `canMate`).
* A pin with several connection points is one net: the Uno's `gnd` pin owns its three header sockets;
  the Nucleo's `pa5` owns the Arduino socket `cn5_6` and both ends of morpho pin `cn10_11`.
* `no-connect` positions are still listed so that every physical contact has an identity.

## Direction convention

* Male contact (lead, header pin, jumper pin): anchor at the base of the mating length (the seating
  plane), direction towards the tip — `(0, -1, 0)` for anything pushed down into a breadboard.
* Female contact (tie point, header socket, jumper socket): anchor in the opening, direction out of the
  opening — `(0, +1, 0)` for a breadboard tie point.
* Two contacts mate when their connector types are partners, their positions coincide and their
  directions are opposite.

## Identifier conventions

| Family | Pin ids | Notes |
| --- | --- | --- |
| Two-lead passives | `1`, `2` | no polarity |
| Polarised parts | `anode` / `cathode`, `pos` / `neg` | anode / positive at -X in the model |
| Transistors, thyristors | `e b c`, `g d s`, `d s g`, `k a g`, `mt1 mt2 g` | pin 1 at -X seen from the marked face |
| DIP / SIP ICs | `p1` ... `pN` | pin 1 at the notch end, front row; counter-clockwise from above |
| Arduino boards | `d0`..`d53`, `a0`..`a15`, `vin`, `5v`, `3v3`, `gnd`, `reset`, `aref`, `ioref`, `nc`; `miso`, `sck`, `mosi` (Leonardo, Micro), `ss` (Micro) | ICSP header contacts are the connection points `icsp_1`..`icsp_6` of the nets they carry (1 MISO, 2 +5V, 3 SCK, 4 MOSI, 5 RESET, 6 GND) |
| ESP32 / NodeMCU | `gpio<N>` / silk names (`d0`, `rx`, `sd3`...) | connection points carry the manufacturer's header designators: `j2_<n>`, `j3_<n>` (ESP32-DevKitC) and `j1_<n>`, `j2_<n>` (NodeMCU), pin 1 at the antenna end |
| Raspberry Pi Pico | `gp<N>`, `run`, `vsys`, `vbus`, `3v3`, `3v3_en`, `adc_vref`, `agnd`, `gnd` | connection points `pin1`..`pin40` |
| Nucleo-F401RE | MCU port names `pa0`..`ph1`, supply nets, `nc_<connector>_<n>` | connection points `cn7_<n>_top/bottom`, `cn5_<n>`... |
| Breadboards | `r<row>_ae`, `r<row>_fj`, `rail_tp`, `rail_tn`, `rail_bp`, `rail_bn` | connection points are tie points: `a1`..`j63`, `tp1`.. |
| Jumper wires | `a`, `b` (internally connected) | |

## Breadboards

* Terminal strips: for each row the five tie points `a`..`e` are one pin and `f`..`j` another. The
  centre channel separates them. Adjacent rows are never connected.
* Power rails: four independent pins. On the modelled BusBoard BB830 / BB400M designs each rail is
  continuous over the full length (`extensions.breadboard.powerRails[].split = false`), as shown in the
  internal-connection drawings of the datasheets. The printed `+` / `-` marks are labels only.
* Rail polarity legend (read from the datasheet drawings): each strip has a `+` row with a red line and a
  `-` row with a black line. Beside column `a` the `+` row is the outer one (`rail_bp`), beside column `j`
  it is the inner one (`rail_tp`); `powerRails[].rowInStrip` records this. The nearest rail row is 6.68 mm
  from the outer terminal column (`railRowGapMm`), not on the 2.54 mm grid of the columns.
* Rail holes along the board: on the same grid as the rows in the positions 3-7, 9-13 ... 57-61 (full
  size); offset by half a pitch, positions 1.5-5.5, 7.5-11.5 ... 25.5-29.5, on the half-size board. Both
  were read from the manufacturer's drawings.
* The mini board (BB170) has no rails, round holes and no printed legend on the physical part; the model
  prints row numbers and column letters for convenience.
* Legend orientation: the model prints numbers and letters upright for its default view (row 1 at -X,
  column `a` near). The physical boards read upright from the opposite side.

## Verification status of a pin map

`validation.pinMappingSource` records where the mapping comes from:

| Value | Meaning | `capabilities.electricalPins` after the automated checks |
| --- | --- | --- |
| `datasheet-read` | the cited manufacturer document was opened in this session and the pin table or package drawing was read and compared with the model | `validated` |
| `web-crosscheck` | cross-checked in this session through a web research query that cited the manufacturer document (the document itself was not opened) | `validated` |
| `by-construction` | defined by this library (two-lead passives, breadboard groups, jumper ends) | `validated` |
| `engineering-knowledge` | compiled from the cited datasheet by engineering knowledge, not re-read in this session | `structure-validated` |
| `requires-validation` | a specific open point is described in `notes.tr` | `requires-validation` |

The automated structure checks (unique ids, every pin has a contact, anchors exist in the GLB at the
metadata position and touch real geometry) run for every component regardless of this label.
`COMPLETION_REPORT.md` lists the components in each group.

## Variants selected where several incompatible designs exist

DIP packages for all ICs · 2N3904 / 2N3906 (E-B-C) · IRLZ44N / IRF9540N (G-D-S) · 2N5457 (D-S-G) ·
BT151 (K-A-G) · BT136 (MT1-MT2-G) · bare DHT11 / DHT22 (VDD, DATA, NC, GND) · HC-SR04 (VCC, Trig, Echo,
GND) · GY-BMP280-3.3 · GY-521 · capacitive soil sensor v1.2 · 0.96" SSD1306 I2C module in the
**GND-VCC-SCL-SDA** pin order · common-cathode RGB LED YSL-R596CR3G4B5C-C10 (red, common, green, blue) ·
Kingbright SC56-11EWA · Songle SRD-05VDC-SL-C relay · Bourns PEC11R-4215F-S0024 encoder · Bourns
PTV09A-4020F-B103 potentiometer · Bourns 3362P-1-103LF trimmer · Tinsharp TC1602A-01T (the common 1602A
layout) · A3144EUA with the leads formed to 2.54 mm (the data sheet's -LC lead form) · HC-SR501 with the
header opposite the trimmers (VCC, OUT, GND seen from the component side, header edge down) · NodeMCU
DevKit v1.0 (Amica, 22.86 mm rows) · ESP32-DevKitC V4 with ESP32-WROOM-32E · Pico / Pico W with soldered
headers · NUCLEO-F401RE on MB1136 rev C · Arduino boards in the revision of the board file published on
each product page: Uno Rev3 (UNO-TH_Rev3e, socketed DIP ATmega328P-PU), Mega 2560 Rev3 (MEGA2560_Rev3e),
Leonardo Rev3 (Leonardo_Rev3d, ATmega32U4 in TQFP-44), Nano V3.3 (ATmega328P-MU on top, FT232RL
underneath) and Micro Rev1j.

## Corrections made after reading the manufacturer documents first-hand

| Component | What changed |
| --- | --- |
| `relay-spdt-5v` | NO and NC were swapped relative to the Songle bottom-view wiring diagram; corrected. The body is now offset 1 mm so that NO/NC sit 3.4 mm from the end face. |
| `photodiode-bpw34` | Body 4.5 x 4.0 x 2.0 mm with the leads leaving the short ends (the 5.4 x 4.3 x 3.2 mm catalogue figure is the overall size); cathode tab confirmed. |
| `sensor-ir-receiver-tsop38238` | Minicast package is 5.0 x 6.95 x 4.8 mm (the previous 6.0 x 6.95 x 5.6 mm belongs to the Mold package). |
| `potentiometer-rotary-9mm` | Terminal row 7.0 mm from the shaft axis, lugs on the shaft centre line 10.6 mm apart, mechanical angle 280 degrees. |
| `encoder-rotary-ec11` | Body 12.5 x 13.4 mm, rows 7.5 / 7.0 mm from the shaft axis, shaft length 15 mm for the selected part number. |
| `sensor-pir-hc-sr501` | Trimmers moved to the edge opposite the header; the pin order was already right, the note describing it was mirrored and has been rewritten. |
| AVR boards | ICSP header pins exposed as connection points; the Leonardo gained the nets `miso`, `sck`, `mosi`. |
| `board-stm32-nucleo-f401re` | The ST morpho columns were 2.54 mm too close to the board centre. UM1724 figure 5 gives 63.50 mm between the outer columns, so the inner and outer columns now sit 5.08 mm and 7.62 mm outside the Arduino columns (all 152 morpho contacts moved). The pin rows moved 1.76 mm relative to the outline (last row 5.04 mm above the bottom of the tab), the outline gained its 33.00 mm tab and the three mounting holes of the Uno pattern, and the MCU, buttons, LEDs, jumpers and the mini-USB connector were placed as in the drawing. |
| `trimmer-pot-3362p` | Body is 6.60 x 6.99 mm (was modelled 6.99 mm square) and is not centred on the pins: pins 1 and 3 lie 3.53 mm behind the marked front edge, the wiper pin 2.54 mm further back. Pins are 0.46 mm in diameter and 5.46 mm long. Rotation direction now defined from the schematic (clockwise moves the wiper towards terminal 3). |
| `board-raspberry-pi-pico`, `board-raspberry-pi-pico-w` | The user LED was drawn beside pin 40; the datasheet shows it beside pins 1 and 2. Power-supply parts, flash, crystal, RP2040 and the debug contacts moved to the positions of the datasheet drawings (Pico W debug header 19.8 mm from the antenna end). |
| `board-esp32-devkitc` | Antenna overhang 6.04 mm (overall 54.30 mm, was 54.4 mm). The red LED is the 5 V power indicator beside the EN button (it was drawn on the Boot side and tied to 3V3); CP2102 and regulator moved to the centre line. |
| `board-esp8266-nodemcu` | The ESP-12E module ends flush with the board (it overhung by 1.6 mm). Buttons moved beside the USB connector, LED1 moved to its place near the EN/RST pins and marked active-low on D0, tantalum capacitor added. Connection points renamed `left_n` / `right_n` to `j1_n` / `j2_n`. The first RSV pin is documented as the raw ADC net of the schematic. |
| `display-lcd-1602` | Bezel 71.3 x 26.8 x 8.9 mm (was 71.2 x 24.2 x 7.0), viewing area 64.5 x 13.8 mm (was 64.6 x 14.6), mounting holes 2.5 mm (was 3.0 mm); character size 2.95 x 4.35 mm on a 3.65 x 5.05 mm pitch. |
| `sensor-dht11`, `sensor-dht22` | Pins are 8.0 mm and 8.5 mm long, so with 5 mm inserted the bodies start 3.0 mm and 3.5 mm above the seating plane (was 1.6 mm). DHT22 overall height 25.1 mm. The read AM2302 sheet lists pin 3 as GND in its table but leaves it unconnected in its wiring diagram; the model keeps it as NC. |
| `sensor-hall-a3144` | Operate and release point ranges taken from the data sheet (35-450 G and 25-430 G). |
| `breadboard-full-830`, `breadboard-half-400` | The `+` and `-` rows of both distribution strips were printed the wrong way round compared with the BusBoard drawings (the tie-point ids kept their meaning, the rows moved): beside column `a` the `+` row is now the outer one, beside column `j` the inner one, and the `-` line is black. The rail rows moved 0.94 mm towards the terminal area (6.68 mm instead of 7.62 mm from the outer column). Column letters are printed at the row-1 end only, in capitals. The half-pitch offset of the BB400 rail holes and the 3-7 ... 57-61 grouping on the BB830 were confirmed. |
| `breadboard-mini-170` | Round tie-point openings as on the BB170 (were square). |
| `board-arduino-mega-2560` | The 2 x 18 header was drawn one pitch (2.54 mm) too low. The official board file puts the GND pair 7.62 mm and the 5 V pair 50.80 mm above the lower board edge, level with the upper header row; all 36 contacts moved (before, the physical place of D22 was the model's 5 V contact). The reset button sits beside the USB connector (it was drawn in the middle of the board) and the ATmega2560 at (50.8, 28.35) mm. |
| `board-arduino-uno-r3`, `board-arduino-leonardo`, `board-arduino-mega-2560` | The edge opposite the USB connector was stepped the wrong way round: the board projects 2.54 mm between 5.08 mm and 37.85 mm above the lower edge and steps back above that (the mounting hole at 66.04 / 7.62 mm had ended up on the edge). Three corners have a 1 mm radius. USB-B overhangs the edge by 6.34 mm, the Leonardo's Micro-B by 0.84 mm; the DC jack is centred 7.80 mm above the lower edge. ICSP pads at 63.627 / 66.167 mm and 25.40 / 27.94 / 30.48 mm (0.05 mm off before). Every drawn part moved to its position in the board file: on the Uno the DIP socket, ATmega16U2, crystal, regulators, capacitors and LEDs; on the Leonardo the ATmega32U4 is square to the board (it was drawn at 45 degrees) and the four LEDs form a column beside the USB connector. |
| `board-arduino-nano` | Modelled as revision V3.3 of the official board file: ATmega328P-MU (QFN, turned 45 degrees), resonator, reset button and LEDs on top, FT232RL, regulator and passives underneath. LEDs in the order L, PWR, RX, TX starting at the D13 row (the order was reversed). Mounting holes 1.65 mm without rings, Mini-B overhang 1.83 mm, ICSP pads at 39.268 / 41.808 mm (0.10 mm off before). |
| `board-arduino-micro` | Mounting holes 1.2 mm, Micro-B overhang 0.84 mm. TX and RX LEDs added: they sit between the pin and GND (lit while HIGH, the opposite of the Leonardo) and RX shares the SS / D17 header pin. The blue power LED is on the underside, as are the regulator, the fuse and most passives. |
| AVR boards | The TX / RX LEDs no longer claim to follow D1 / D0. On the Uno, Mega and Nano they are switched by the USB bridge while it forwards data (`driver: "usb-bridge"`, `activityOf` names the serial pin whose traffic they report); on the Leonardo and Micro the firmware switches them (`driver: "mcu"`). |

Documents on manufacturer sites that refuse scripted downloads (Infineon IRLZ44N / IRF9540N, WeEn BT136 /
BT151, Energizer cells) could not be opened first-hand; those components stay `web-crosscheck`, as do the
generic modules without a manufacturer document (SG90, 0.96" OLED, GY-BMP280, GY-521, HC-SR501, soil sensor).
