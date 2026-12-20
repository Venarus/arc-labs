"""Category D - development boards (10 component types).

Pin identifiers are electrical nets. A net that is reachable at several physical contacts (every GND
pin, the ST morpho and Arduino positions of the same MCU port on the Nucleo) is one pin with several
connection points. The ICSP headers of the AVR boards are exposed as connection points ``icsp_1`` ...
``icsp_6`` of the nets they carry; their numbering and orientation were read from the official Arduino
pinout documents (the ATmega16U2 programming header of the Uno and Mega is drawn only).
"""
from __future__ import annotations

from templates.dev_boards import (ESP32_J2, ESP32_J3, NODEMCU_LEFT, NODEMCU_RIGHT, NUCLEO_CN5, NUCLEO_CN6,
                                  NUCLEO_CN7, NUCLEO_CN8, NUCLEO_CN9, NUCLEO_CN10, PICO_PINS)

from ..spec import EP, P, REF, component, mount, p_char, p_rating

READ = "datasheet-read"
CROSS = "web-crosscheck"
GND = P("gnd", "GND", "GND", "ground", tr="Toprak (GND)", en="Ground")
ICSP_NOTE = ("ICSP başlığının altı pini (1 MISO, 2 +5V, 3 SCK, 4 MOSI, 5 RESET, 6 GND) ilgili ağların icsp_1…icsp_6 "
             "bağlantı noktalarıdır; numaralandırma, yön ve ped konumları resmi pinout belgesinden ve resmi kart "
             "dosyasından okunmuştur.")
DECOR_NOTE = ("Başlık, montaj deliği ve kart çevresi ölçüleri referans tasarıma göredir; entegre, pasif eleman, LED ve "
              "düğme konumları yaklaşık olarak yerleştirilmiştir.")
BOARD_FILE_NOTE = ("Kart çevresi, montaj delikleri, başlık pedleri, konnektörler ve çizilen bütün parçaların konumları "
                   "Arduino'nun ürün sayfasında yayımladığı resmi kart dosyasından (EAGLE .brd) okunmuştur; parça "
                   "gövdeleri kılıf ölçülerine göre sadeleştirilmiş özgün geometridir.")
USB_LED_NOTE = ("TX ve RX LED'leri D0/D1 hatlarına bağlı değildir; USB-seri köprü tarafından sürülür ve USB üzerinden "
                "veri aktarılırken yanıp söner (extensions.indicators[].driver = usb-bridge).")
FREE = mount("board", hosts=["workbench"], snap="free",
             notes_tr="Çalışma yüzeyine serbestçe yerleştirilir; dişi başlıklara erkek atlama kabloları takılır.")


def _board(n, comp_id, tr, en, desc, build, pins, part, maker, revision, mounting, params, sim, refs,
           pin_verification, dim_verification, body, notes, internal=(), keywords=(), decor_note=DECOR_NOTE):
    return component(
        n, comp_id, "development-board", "A", tr, en, desc, build=(f"dev_boards.{build[0]}", build[1]), pins=pins,
        variant=dict(manufacturer=maker, partNumber=part, package="Geliştirme kartı", revision=revision),
        mounting=mounting, params=params, keywords=["geliştirme kartı", "mikrodenetleyici", "board"] + list(keywords),
        sim=sim, sym=comp_id.replace("board-", "board."), footprint=None, refs=refs,
        dim_source="reference-design", dim_verification=dim_verification, pin_verification=pin_verification,
        body=body, notes_tr=list(notes) + [decor_note], internal=internal, sim_hint=part,
    )


def _io(pin_id, number, name, functions=(), etype="bidirectional", tr=None):
    label = name if not functions else f"{name} ({', '.join(functions[:3])})"
    return P(pin_id, number, name, etype, tr=tr or label, en=label, functions=functions)


def _avr_power(with_ioref=True, with_nc=True):
    pins = [P("vin", "VIN", "VIN", "power-in", tr="Harici giriş gerilimi (VIN)", en="External input voltage (VIN)"),
            P("5v", "5V", "5V", "power-out", tr="5 V hattı", en="5 V rail"),
            P("3v3", "3V3", "3.3V", "power-out", tr="3,3 V hattı", en="3.3 V rail"),
            GND,
            P("reset", "RESET", "RESET", "input", tr="Sıfırlama (aktif düşük)", en="Reset (active low)"),
            P("aref", "AREF", "AREF", "analog-in", tr="Analog referans", en="Analog reference")]
    if with_ioref:
        pins.append(P("ioref", "IOREF", "IOREF", "power-out", tr="G/Ç referans gerilimi", en="I/O reference voltage"))
    if with_nc:
        pins.append(P("nc", "NC", "NC", "no-connect", tr="Bağlantısız başlık pini", en="Unconnected header pin"))
    return pins


def _avr_params(vin_low=7.0, vin_high=12.0, logic=5.0, clock=16e6, flash=32768, io_current=0.02,
                reset_button=False):
    params = [EP("usbPowered", "USB'den besleniyor", "Powered from USB", None, True, value_type="boolean"),
              EP("inputVoltage", "VIN giriş gerilimi", "VIN input voltage", "V", 9.0, 6.0, 20.0),
              p_rating("inputVoltageRecommendedMin", "Önerilen en düşük VIN", "Recommended minimum VIN", "V", vin_low),
              p_rating("inputVoltageRecommendedMax", "Önerilen en yüksek VIN", "Recommended maximum VIN", "V", vin_high),
              p_char("logicLevel", "Lojik seviye", "Logic level", "V", logic),
              p_char("clockFrequency", "Saat frekansı", "Clock frequency", "Hz", clock),
              p_char("flashSize", "Program belleği (bayt)", "Flash memory (bytes)", "count", flash),
              p_rating("ioPinCurrent", "G/Ç pini başına önerilen akım", "Recommended current per I/O pin", "A", io_current)]
    if reset_button:
        # The reset button of the model (PART__button_reset) is operated through this parameter. Only
        # the boards whose processor is emulated declare it: on a board without a simulation model a
        # button that can be pressed would be decoration.
        params.insert(1, EP("resetPressed", "Sıfırlama düğmesi basılı", "Reset button pressed", None, False,
                            value_type="boolean",
                            note_tr="Basılıyken işlemci sıfırlamada tutulur; bırakılınca program baştan başlar."))
    return params


UNO_FUNCTIONS = {0: ["RX", "PD0"], 1: ["TX", "PD1"], 2: ["INT0", "PD2"], 3: ["PWM", "INT1", "PD3"], 4: ["PD4"],
                 5: ["PWM", "PD5"], 6: ["PWM", "PD6"], 7: ["PD7"], 8: ["PB0"], 9: ["PWM", "PB1"],
                 10: ["PWM", "SS", "PB2"], 11: ["PWM", "MOSI", "PB3"], 12: ["MISO", "PB4"], 13: ["SCK", "LED", "PB5"]}
UNO_ANALOG = {0: ["ADC0", "PC0"], 1: ["ADC1", "PC1"], 2: ["ADC2", "PC2"], 3: ["ADC3", "PC3"],
              4: ["ADC4", "SDA", "PC4"], 5: ["ADC5", "SCL", "PC5"]}
LEONARDO_FUNCTIONS = {0: ["RX"], 1: ["TX"], 2: ["SDA"], 3: ["SCL", "PWM"], 4: ["A6"], 5: ["PWM"], 6: ["PWM", "A7"], 7: [],
                      8: ["A8"], 9: ["PWM", "A9"], 10: ["PWM", "A10"], 11: ["PWM"], 12: ["A11"], 13: ["PWM", "LED"]}
NANO_FUNCTIONS = {0: ["RX"], 1: ["TX"], 2: ["INT0"], 3: ["PWM", "INT1"], 4: [], 5: ["PWM"], 6: ["PWM"], 7: [], 8: [],
                  9: ["PWM"], 10: ["PWM", "SS"], 11: ["PWM", "MOSI"], 12: ["MISO"], 13: ["SCK", "LED"]}


def _mega_functions(k):
    functions = []
    if 2 <= k <= 13 or 44 <= k <= 46:
        functions.append("PWM")
    functions += {0: ["RX0"], 1: ["TX0"], 14: ["TX3"], 15: ["RX3"], 16: ["TX2"], 17: ["RX2"], 18: ["TX1", "INT5"],
                  19: ["RX1", "INT4"], 20: ["SDA", "INT3"], 21: ["SCL", "INT2"], 2: ["INT0"], 3: ["INT1"],
                  13: ["LED"], 50: ["MISO"], 51: ["MOSI"], 52: ["SCK"], 53: ["SS"]}.get(k, [])
    return functions


def _digital(functions):
    return [_io(f"d{k}", f"D{k}", f"D{k}", functions[k] if isinstance(functions, dict) else functions(k))
            for k in (sorted(functions) if isinstance(functions, dict) else range(54))]


UNO_REFS = [REF("Arduino UNO Rev3 pinout (Pinout-UNOrev3_latest.pdf, 13/10/2021)", "Arduino",
                "https://content.arduino.cc/assets/Pinout-UNOrev3_latest.pdf",
                used_for=("header-order", "pin-functions", "icsp-numbering", "connector-sides"), verification=READ),
            REF("Arduino UNO R3 full pinout (A000066)", "Arduino", "https://content.arduino.cc/assets/A000066-full-pinout.pdf",
                used_for=("pin-functions",), verification=CROSS),
            REF("Arduino UNO Rev3 board file UNO-TH_Rev3e.brd (A000066 CAD files)", "Arduino",
                "https://docs.arduino.cc/hardware/uno-rev3/",
                used_for=("dimensions", "outline", "mounting-holes", "header-positions", "connector-positions", "part-placement", "pin-nets"),
                verification=READ)]
AVR_HEADER_NOTE = ("Başlıklardaki fiziksel pin sırası ve pin işlevleri (PWM, I2C, LED) resmi pinout belgesinden; kart "
                   "çevresi, montaj delikleri, her başlık pedinin konumu ve bağlı olduğu ağ (IOREF–5V bağlantısı dahil) "
                   "resmi kart dosyasından okunarak doğrulanmıştır.")

COMPONENTS = [
    _board(
        46, "board-arduino-uno-r3", "Arduino Uno R3", "Arduino Uno R3",
        "ATmega328P tabanlı 8 bit geliştirme kartı. 14 sayısal G/Ç (6'sı PWM), 6 analog giriş, USB-B ve "
        "5,5 × 2,1 mm DC giriş. Kart 68,58 × 53,34 mm; dişi başlıklar Arduino kalkan (shield) düzenindedir.",
        ("arduino_uno", dict()),
        _digital(UNO_FUNCTIONS) + [_io(f"a{k}", f"A{k}", f"A{k}", UNO_ANALOG[k]) for k in range(6)] + _avr_power(),
        "A000066", "Arduino", "Rev3 (kart dosyası UNO-TH_Rev3e, DIP ATmega328P-PU)", FREE,
        _avr_params(reset_button=True),
        "mcu.atmega328p", UNO_REFS,
        READ, READ, dict(pcb=[68.58, 53.34, 1.6], mountingHoles=[[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56]],
                         mountingHoleDiameter=3.2, headerHeight=8.5, usbOverhang=6.34, dcJackOverhang=1.8),
        [AVR_HEADER_NOTE, ICSP_NOTE, "SDA ve SCL başlık pinleri A4 ve A5 ile aynı ağdadır (a4/a5 pinlerinin ek bağlantı noktaları).",
         USB_LED_NOTE],
        internal=[["ioref", "5v"]], keywords=["arduino", "uno", "atmega328p"], decor_note=BOARD_FILE_NOTE,
    ),
    _board(
        47, "board-arduino-nano", "Arduino Nano (Klasik)", "Arduino Nano (Classic)",
        "ATmega328P tabanlı, breadboard'a takılabilen küçük geliştirme kartı. Kart 43,18 × 17,78 mm; iki sıra "
        "15'er pin, sıra aralığı 15,24 mm; Mini-B USB.",
        ("arduino_nano", dict()),
        [_io(f"d{k}", f"D{k}", f"D{k}", NANO_FUNCTIONS[k]) for k in range(14)]
        + [_io(f"a{k}", f"A{k}", f"A{k}", UNO_ANALOG[k][:2] if k in (4, 5) else [f"ADC{k}"]) for k in range(6)]
        + [_io("a6", "A6", "A6", ["ADC6"], etype="analog-in", tr="A6 (yalnızca analog giriş)"),
           _io("a7", "A7", "A7", ["ADC7"], etype="analog-in", tr="A7 (yalnızca analog giriş)")]
        + _avr_power(with_ioref=False, with_nc=False),
        "A000005", "Arduino", "Nano V3.3 (kart dosyası NanoV3.3; ATmega328P-MU, FT232RL)",
        mount("board", breadboard=True, pitch=2.54, row_spacing=15.24, straddle=True,
              notes_tr="Orta kanalın üzerine d–h (veya c–g) sütunlarına takılır; bir yanda üç, diğer yanda iki delik boş kalır."),
        _avr_params(reset_button=True), "mcu.atmega328p",
        [REF("Arduino Nano pinout (Pinout-NANO_latest.pdf, 30/06/2021)", "Arduino",
             "https://content.arduino.cc/assets/Pinout-NANO_latest.pdf",
             used_for=("header-order", "pin-functions", "icsp-numbering"), verification=READ),
         REF("Arduino Nano product reference manual (A000005)", "Arduino",
             "https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf", used_for=("dimensions", "pin-functions"),
             verification=CROSS),
         REF("Arduino Nano board file NanoV3.3.brd (A000005 CAD files)", "Arduino",
             "https://docs.arduino.cc/hardware/nano/",
             used_for=("dimensions", "outline", "mounting-holes", "header-positions", "connector-positions", "part-placement", "pin-nets"),
             verification=READ)],
        READ, READ, dict(pcb=[43.18, 17.78, 1.6], rowSpacing=15.24, pitch=2.54, mountingHoleDiameter=1.65,
                         mountingHoles=[[1.27, 1.27], [1.27, 16.51], [41.91, 1.27], [41.91, 16.51]], usbOverhang=1.83),
        ["İki sıradaki pin sırası (USB ucundan: D13…VIN ve D12…TX1) resmi pinout belgesinden; kart ölçüleri, "
         "delikler ve her pedin konumu ile ağı resmi kart dosyasından okunarak doğrulanmıştır.", ICSP_NOTE,
         "Üst yüzde yalnızca Mini-B USB, ATmega328P-MU (45° döndürülmüş), rezonatör, sıfırlama düğmesi, dört LED ve "
         "ICSP başlığı vardır; FT232RL, 5 V regülatörü ve pasif elemanlar alt yüzdedir.", USB_LED_NOTE],
        keywords=["arduino", "nano", "atmega328p"], decor_note=BOARD_FILE_NOTE,
    ),
    _board(
        48, "board-arduino-mega-2560", "Arduino Mega 2560 R3", "Arduino Mega 2560 R3",
        "ATmega2560 tabanlı, 54 sayısal G/Ç (15'i PWM) ve 16 analog girişli geliştirme kartı. Kart yaklaşık "
        "101,6 × 53,34 mm; ilk bölüm Uno ile aynı kalkan düzenindedir, sağ uçta 2×18 çift sıra başlık bulunur.",
        ("arduino_mega", dict()),
        _digital(_mega_functions) + [_io(f"a{k}", f"A{k}", f"A{k}", [f"ADC{k}"]) for k in range(16)] + _avr_power(),
        "A000067", "Arduino", "Rev3 (kart dosyası MEGA2560_Rev3e)", FREE, _avr_params(flash=262144), "mcu.atmega2560",
        [REF("Arduino Mega 2560 Rev3 pinout (Pinout-Mega2560rev3_latest.pdf, 16/12/2020)", "Arduino",
             "https://content.arduino.cc/assets/Pinout-Mega2560rev3_latest.pdf",
             used_for=("header-order", "double-row-header", "pin-functions", "icsp-numbering"), verification=READ),
         REF("Arduino Mega 2560 Rev3 product reference manual (A000067)", "Arduino",
             "https://docs.arduino.cc/resources/datasheets/A000067-datasheet.pdf",
             used_for=("dimensions", "double-row-header", "mounting-holes"), verification=CROSS),
         REF("Arduino Mega 2560 Rev3 board file MEGA2560_Rev3e.brd (A000067 CAD files)", "Arduino",
             "https://docs.arduino.cc/hardware/mega-2560/",
             used_for=("dimensions", "outline", "mounting-holes", "header-positions", "connector-positions", "part-placement", "pin-nets"),
             verification=READ)],
        READ, READ, dict(pcb=[101.6, 53.34, 1.6], officialSize=[101.52, 53.3], mountingHoleDiameter=3.2,
                         mountingHoles=[[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56], [90.17, 50.8],
                                        [96.52, 2.54]],
                         headerHeight=8.5, usbOverhang=6.34, dcJackOverhang=1.8),
        [AVR_HEADER_NOTE, ICSP_NOTE,
         "Çift sıra başlıkta çift numaralı pinler (22…52) iç sütunda, tek numaralılar (23…53) kart kenarındaki dış "
         "sütundadır; 5V çifti 22/23'ün, GND çifti 52/53'ün yanındadır (resmi pinout belgesinden okunmuştur).",
         "Çift sıra başlık kartın alt kenarından 7,62 mm (GND çifti) ile 50,80 mm (5V çifti) arasındadır; 5V çifti üst "
         "başlık sırasıyla aynı hizadadır (resmi kart dosyasından okunmuştur).", USB_LED_NOTE],
        internal=[["ioref", "5v"]], keywords=["arduino", "mega", "atmega2560"], decor_note=BOARD_FILE_NOTE,
    ),
    _board(
        49, "board-arduino-leonardo", "Arduino Leonardo", "Arduino Leonardo",
        "Dahili USB'li ATmega32U4 tabanlı geliştirme kartı; Uno ile aynı kart ölçüsü ve başlık düzeni, Micro-B USB. "
        "I2C hatları D2 (SDA) ve D3 (SCL) üzerindedir; SPI yalnızca ICSP başlığındadır.",
        ("arduino_leonardo", dict()),
        _digital(LEONARDO_FUNCTIONS) + [_io(f"a{k}", f"A{k}", f"A{k}", [f"ADC{7 - k if k < 4 else 5 - k}"]) for k in range(6)]
        + [_io("miso", "MISO", "MISO", ["CIPO", "PB3"], tr="MISO (yalnızca ICSP başlığında)"),
           _io("sck", "SCK", "SCK", ["PB1"], tr="SCK (yalnızca ICSP başlığında)"),
           _io("mosi", "MOSI", "MOSI", ["COPI", "PB2"], tr="MOSI (yalnızca ICSP başlığında)")]
        + _avr_power(),
        "A000057", "Arduino", "Rev3 (kart dosyası Leonardo_Rev3d, başlıklı)", FREE, _avr_params(), "mcu.atmega32u4",
        [REF("Arduino Leonardo pinout (Pinout-Leonardo_latest.pdf, 30/06/2021)", "Arduino",
             "https://content.arduino.cc/assets/Pinout-Leonardo_latest.pdf",
             used_for=("header-order", "pin-functions", "icsp-numbering"), verification=READ),
         REF("Arduino Leonardo documentation and tech specs (A000057)", "Arduino",
             "https://docs.arduino.cc/hardware/leonardo/", used_for=("dimensions", "connector-type", "header-layout"),
             verification=CROSS),
         REF("Arduino Leonardo board file Leonardo_Rev3d.brd (A000057 CAD files)", "Arduino",
             "https://docs.arduino.cc/hardware/leonardo/",
             used_for=("dimensions", "outline", "mounting-holes", "header-positions", "connector-positions", "part-placement", "pin-nets"),
             verification=READ)],
        READ, READ, dict(pcb=[68.58, 53.34, 1.6], officialSize=[68.6, 53.3], mountingHoleDiameter=3.2,
                         mountingHoles=[[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56]],
                         headerHeight=8.5, usbOverhang=0.84, dcJackOverhang=1.8),
        [AVR_HEADER_NOTE, ICSP_NOTE, "SDA ve SCL başlık pinleri D2 ve D3 ile aynı ağdadır.",
         "SPI hatları (MISO, SCK, MOSI) kart başlıklarına çıkarılmamıştır; yalnızca ICSP başlığının 1, 3 ve 4 numaralı "
         "pinlerinden erişilir.",
         "TX ve RX LED'leri +5 V ile mikrodenetleyicinin TXLED/RXLED uçları arasındadır (uç LOW iken yanar) ve USB "
         "veri trafiğinde aygıt yazılımı tarafından yakılır; bu uçlar başlıklara çıkarılmamıştır."],
        internal=[["ioref", "5v"]], keywords=["arduino", "leonardo", "atmega32u4"], decor_note=BOARD_FILE_NOTE,
    ),
    _board(
        50, "board-arduino-micro", "Arduino Micro", "Arduino Micro",
        "ATmega32U4 tabanlı, breadboard'a takılabilen dahili USB'li küçük kart. Kart 48 × 18 mm; iki sıra 17'şer "
        "pin, sıra aralığı 15,24 mm; Micro-B USB.",
        ("arduino_micro", dict()),
        [_io(f"d{k}", f"D{k}", f"D{k}", LEONARDO_FUNCTIONS[k]) for k in range(14)]
        + [_io(f"a{k}", f"A{k}", f"A{k}", []) for k in range(6)]
        + [_io("miso", "D14", "MISO", ["CIPO", "D14"]), _io("sck", "D15", "SCK", ["D15"]),
           _io("mosi", "D16", "MOSI", ["COPI", "D16"]), _io("ss", "D17", "SS", ["RXLED", "D17"]),
           P("nc1", "NC", "NC", "no-connect", tr="Bağlantısız pin 1", en="Not connected 1"),
           P("nc2", "NC", "NC", "no-connect", tr="Bağlantısız pin 2", en="Not connected 2")]
        + _avr_power(with_ioref=False, with_nc=False),
        "A000053", "Arduino", "Micro (kart dosyası Micro_Rev1j, başlıklı)",
        mount("board", breadboard=True, pitch=2.54, row_spacing=15.24, straddle=True,
              notes_tr="Orta kanalın üzerine d–h (veya c–g) sütunlarına takılır; bir yanda üç, diğer yanda iki delik boş kalır."),
        _avr_params(), "mcu.atmega32u4",
        [REF("Arduino Micro pinout (Pinout-Micro_latest.pdf, 10/11/2020)", "Arduino",
             "https://content.arduino.cc/assets/Pinout-Micro_latest.pdf",
             used_for=("header-order", "pin-functions", "icsp-numbering"), verification=READ),
         REF("Arduino Micro board file Micro_Rev1j.brd (A000053 CAD files)", "Arduino",
             "https://docs.arduino.cc/hardware/micro/",
             used_for=("dimensions", "outline", "mounting-holes", "header-positions", "connector-positions", "part-placement", "pin-nets"),
             verification=READ)],
        READ, READ, dict(pcb=[48.26, 17.78, 1.6], officialSize=[48.0, 18.0], rowSpacing=15.24, pitch=2.54,
                         mountingHoleDiameter=1.2,
                         mountingHoles=[[1.27, 1.27], [1.27, 16.51], [46.99, 1.27], [46.99, 16.51]], usbOverhang=0.84),
        ["İki sıradaki pin sırası resmi pinout belgesinden (USB ucunda D13/D12, uzak uçta SCK/MOSI); kart ölçüleri, "
         "delikler ve her pedin konumu ile ağı resmi kart dosyasından okunarak doğrulanmıştır.", ICSP_NOTE,
         "RX ve TX LED'leri uç ile GND arasındadır (uç HIGH iken yanar; Leonardo'nun tersi). RX LED'i başlığa "
         "çıkarılmış SS (D17) ucunu paylaşır; mavi güç LED'i kartın alt yüzündedir."],
        keywords=["arduino", "micro", "atmega32u4"], decor_note=BOARD_FILE_NOTE,
    ),
]


# --------------------------------------------------------------------------- ESP boards
ESP32_INFO = {
    "gpio36": (["VP", "ADC1_CH0"], "input"), "gpio39": (["VN", "ADC1_CH3"], "input"),
    "gpio34": (["ADC1_CH6"], "input"), "gpio35": (["ADC1_CH7"], "input"),
    "gpio32": (["ADC1_CH4", "TOUCH9"], None), "gpio33": (["ADC1_CH5", "TOUCH8"], None),
    "gpio25": (["DAC1", "ADC2_CH8"], None), "gpio26": (["DAC2", "ADC2_CH9"], None),
    "gpio27": (["ADC2_CH7", "TOUCH7"], None), "gpio14": (["ADC2_CH6", "TOUCH6", "HSPI_CLK"], None),
    "gpio12": (["ADC2_CH5", "TOUCH5", "HSPI_MISO", "STRAP"], None), "gpio13": (["ADC2_CH4", "TOUCH4", "HSPI_MOSI"], None),
    "gpio9": (["SD2", "FLASH"], None), "gpio10": (["SD3", "FLASH"], None), "gpio11": (["CMD", "FLASH"], None),
    "gpio23": (["VSPI_MOSI"], None), "gpio22": (["I2C_SCL"], None), "gpio1": (["U0TXD"], None), "gpio3": (["U0RXD"], None),
    "gpio21": (["I2C_SDA"], None), "gpio19": (["VSPI_MISO"], None), "gpio18": (["VSPI_CLK"], None),
    "gpio5": (["VSPI_CS", "STRAP"], None), "gpio17": (["U2TXD"], None), "gpio16": (["U2RXD"], None),
    "gpio4": (["ADC2_CH0", "TOUCH0"], None), "gpio0": (["BOOT", "ADC2_CH1", "TOUCH1", "STRAP"], None),
    "gpio2": (["ADC2_CH2", "TOUCH2", "STRAP"], None), "gpio15": (["ADC2_CH3", "TOUCH3", "HSPI_CS", "STRAP"], None),
    "gpio8": (["SD1", "FLASH"], None), "gpio7": (["SD0", "FLASH"], None), "gpio6": (["CLK", "FLASH"], None),
}


def _esp32_pins():
    pins, seen = [], set()
    for pin_id in ESP32_J2 + ESP32_J3:
        if pin_id in seen:
            continue
        seen.add(pin_id)
        if pin_id == "gnd":
            pins.append(GND)
        elif pin_id == "3v3":
            pins.append(P("3v3", "3V3", "3V3", "power-out", tr="3,3 V hattı", en="3.3 V rail"))
        elif pin_id == "5v":
            pins.append(P("5v", "5V", "5V", "power-in", tr="5 V hattı (USB / harici)", en="5 V rail (USB / external)"))
        elif pin_id == "en":
            pins.append(P("en", "EN", "EN", "input", tr="Etkinleştirme / sıfırlama", en="Enable / reset"))
        else:
            functions, etype = ESP32_INFO[pin_id]
            number = pin_id[4:]
            name = f"GPIO{number}"
            note = " (yalnızca giriş)" if etype == "input" else (" (dahili flaşa bağlı)" if "FLASH" in functions else "")
            pins.append(_io(pin_id, f"IO{number}", name, functions, etype=etype or "bidirectional",
                            tr=f"{name}{note}"))
    return pins


NODEMCU_INFO = {
    "d0": ("D0", ["GPIO16", "WAKE"]), "d1": ("D1", ["GPIO5", "SCL"]), "d2": ("D2", ["GPIO4", "SDA"]),
    "d3": ("D3", ["GPIO0", "FLASH"]), "d4": ("D4", ["GPIO2", "TXD1", "LED"]), "d5": ("D5", ["GPIO14", "HSCLK"]),
    "d6": ("D6", ["GPIO12", "HMISO"]), "d7": ("D7", ["GPIO13", "HMOSI", "RXD2"]), "d8": ("D8", ["GPIO15", "HCS", "TXD2"]),
    "rx": ("RX", ["GPIO3", "RXD0"]), "tx": ("TX", ["GPIO1", "TXD0"]),
    "sd3": ("SD3", ["GPIO10"]), "sd2": ("SD2", ["GPIO9"]), "sd1": ("SD1", ["GPIO8", "MOSI"]),
    "cmd": ("CMD", ["GPIO11", "CS"]), "sd0": ("SD0", ["GPIO7", "MISO"]), "clk": ("CLK", ["GPIO6", "SCLK"]),
}


def _nodemcu_pins():
    pins, seen = [], set()
    for pin_id in NODEMCU_LEFT + NODEMCU_RIGHT:
        if pin_id in seen:
            continue
        seen.add(pin_id)
        if pin_id == "gnd":
            pins.append(GND)
        elif pin_id == "3v3":
            pins.append(P("3v3", "3V3", "3V3", "power-out", tr="3,3 V hattı", en="3.3 V rail"))
        elif pin_id == "vin":
            pins.append(P("vin", "VIN", "Vin", "power-in", tr="Harici giriş gerilimi (5 V)", en="External input (5 V)"))
        elif pin_id == "en":
            pins.append(P("en", "EN", "EN", "input", tr="Çip etkinleştirme", en="Chip enable"))
        elif pin_id == "rst":
            pins.append(P("rst", "RST", "RST", "input", tr="Sıfırlama (aktif düşük)", en="Reset (active low)"))
        elif pin_id == "a0":
            pins.append(P("a0", "A0", "A0", "analog-in", tr="Analog giriş (ADC0, 220 kΩ/100 kΩ bölücülü, 0–3,3 V)",
                          en="Analog input (ADC0 through a 220 kΩ/100 kΩ divider, 0–3.3 V)", functions=["ADC0"]))
        elif pin_id == "rsv1":
            pins.append(P(pin_id, "RSV", "RSV", "no-connect",
                          tr="Ayrılmış pin (şemada ESP8266 TOUT/ADC hattı, 0–1 V — kullanılmamalı)",
                          en="Reserved pin (ESP8266 TOUT/ADC net in the schematic, 0–1 V - do not use)"))
        elif pin_id.startswith("rsv"):
            pins.append(P(pin_id, "RSV", "RSV", "no-connect", tr="Ayrılmış pin", en="Reserved pin"))
        else:
            name, functions = NODEMCU_INFO[pin_id]
            flash = pin_id in ("sd0", "sd1", "sd2", "sd3", "cmd", "clk")
            pins.append(_io(pin_id, name, name, functions, tr=f"{name} ({functions[0]}){' — dahili flaş hattı' if flash else ''}"))
    return pins


def _esp_params(vin):
    return [EP("usbPowered", "USB'den besleniyor", "Powered from USB", None, True, value_type="boolean"),
            EP("inputVoltage", "Harici giriş gerilimi", "External input voltage", "V", 5.0, 4.5, vin),
            p_char("logicLevel", "Lojik seviye", "Logic level", "V", 3.3),
            p_rating("ioPinVoltageMax", "G/Ç pini azami gerilimi", "Maximum I/O pin voltage", "V", 3.6),
            p_rating("ioPinCurrent", "G/Ç pini başına önerilen akım", "Recommended current per I/O pin", "A", 0.012,
                     source="generic-default", note_tr="Katalogdan doğrulanmalıdır.")]


COMPONENTS += [
    _board(
        51, "board-esp32-devkitc", "ESP32 DevKitC V4", "ESP32 DevKitC V4",
        "ESP32-WROOM-32E modüllü Wi-Fi ve Bluetooth geliştirme kartı. İki sıra 19'ar pin, sıra aralığı 25,4 mm; "
        "kart 48,26 × 27,94 mm, anten çıkıntısıyla toplam 54,3 mm. 3,3 V lojik.",
        ("esp32_devkitc", dict()), _esp32_pins(), "ESP32-DevKitC-32E", "Espressif Systems", "V4 (ESP32-WROOM-32E)",
        mount("board", breadboard=True, pitch=2.54, row_spacing=25.4, straddle=True,
              notes_tr="25,4 mm sıra aralığı nedeniyle tek breadboard'da yalnızca bir yanda bir delik boş kalır."),
        _esp_params(5.5), "mcu.esp32",
        [REF("ESP32-DevKitC V4 user guide (header block tables J2/J3, pin layout, board photo)", "Espressif Systems",
             "https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html",
             used_for=("pinout", "pin-types", "connector-sides", "part-placement"), verification=READ),
         REF("ESP32-DevKitC V4 dimensions (esp32_devkitc_v4_dimensions.pdf)", "Espressif Systems",
             "https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf",
             used_for=("dimensions", "row-spacing", "antenna-overhang"), verification=READ)],
        READ, READ, dict(pcb=[48.26, 27.94, 1.6], overallLength=54.3, antennaOverhang=6.04, moduleWidth=18.0,
                         rowSpacing=25.4, pitch=2.54),
        ["J2 ve J3 başlıklarının 38 konumunun tamamı Espressif kullanıcı kılavuzundaki tablolarla tek tek "
         "karşılaştırılmıştır; pin 1 anten ucundadır ve anten yukarıdayken J2 solda, J3 sağdadır.",
         "Kart 48,26 × 27,94 mm, sıra aralığı 25,40 mm, modül genişliği 18,00 mm ve anten çıkıntısı 6,04 mm ölçüleri "
         "üreticinin ölçü çiziminden okunmuştur.",
         "Kırmızı LED 5 V besleme göstergesidir (USB veya harici 5 V bağlıyken yanar).",
         "GPIO6–GPIO11 modül içi SPI flaşa bağlıdır ve genel amaçlı kullanılmamalıdır; GPIO34–39 yalnızca giriştir."],
        keywords=["esp32", "wifi", "bluetooth", "devkitc", "espressif"],
    ),
    _board(
        52, "board-esp8266-nodemcu", "ESP8266 NodeMCU (DevKit v1.0)", "ESP8266 NodeMCU (DevKit v1.0)",
        "ESP-12E modüllü Wi-Fi geliştirme kartı (NodeMCU DevKit v1.0, CP2102). İki sıra 15'er pin, sıra aralığı "
        "22,86 mm; kart 48,26 × 25,4 mm. 3,3 V lojik.",
        ("nodemcu", dict()), _nodemcu_pins(), "NodeMCU DevKit v1.0 (ESP-12E)", "NodeMCU (açık donanım)",
        "v1.0 'Amica', CP2102",
        mount("board", breadboard=True, pitch=2.54, row_spacing=22.86, straddle=True,
              notes_tr="22,86 mm sıra aralığı ile breadboard'da her iki yanda birer delik boş kalır."),
        _esp_params(10.0), "mcu.esp8266",
        [REF("NodeMCU DevKit v1.0 open hardware design: schematic (sheets IO CONN, KEY, ADC), PCB print and pin map",
             "NodeMCU team", "https://github.com/nodemcu/nodemcu-devkit-v1.0",
             used_for=("pinout", "connector-sides", "dimensions", "mounting-holes", "part-placement", "led-wiring"),
             verification=READ)],
        READ, READ, dict(pcb=[48.26, 25.4, 1.6], rowSpacing=22.86, pitch=2.54, mountingHoleSpacing=[43.66, 20.8],
                         mountingHoleDiameter=3.0, moduleOverhang=0.0),
        ["J1 (A0…Vin) ve J2 (D0…3V3) başlıklarının 30 konumu açık donanım şemasının 'IO CONN' sayfasından okunmuştur; "
         "pin 1 anten ucundadır, anten yukarıdayken J1 solda, J2 sağdadır. Bağlantı noktası kimlikleri şemadaki "
         "numaralarla aynıdır (j1_1…j1_15, j2_1…j2_15).",
         "Kart 25,40 × 48,26 mm, başlık sıraları kenardan 1,27 mm (aralık 22,86 mm), dört delik Ø3,0 mm ve köşelerden "
         "2,3 mm; ESP-12E modülü kart ucuyla aynı hizadadır. Bu ölçüler tasarımın PCB çıktısından okunmuştur.",
         "Mavi LED 3V3 ile GPIO16 (D0) arasındadır: D0 LOW iken yanar. RST düğmesi nRST'yi, FLASH düğmesi GPIO0'ı "
         "(D3) 470 Ω üzerinden toprağa çeker.",
         "A0 girişi 220 kΩ/100 kΩ bölücüden geçer (0–3,3 V). A0'ın yanındaki ilk RSV pini şemada doğrudan ESP8266 "
         "TOUT (0–1 V) hattına bağlıdır; üreticinin pin haritasında 'RESERVED' olarak geçtiği için bağlanmamalıdır.",
         "SD0–SD3, CMD ve CLK modül içi SPI flaşa bağlıdır ve genel amaçlı kullanılmamalıdır."],
        keywords=["esp8266", "nodemcu", "wifi", "esp-12e"],
    ),
]


# --------------------------------------------------------------------------- STM32 Nucleo
NUCLEO_ARDUINO = {"pa3": "D0", "pa2": "D1", "pa10": "D2", "pb3": "D3", "pb5": "D4", "pb4": "D5", "pb10": "D6",
                  "pa8": "D7", "pa9": "D8", "pc7": "D9", "pb6": "D10", "pa7": "D11", "pa6": "D12", "pa5": "D13",
                  "pb9": "D14", "pb8": "D15", "pa0": "A0", "pa1": "A1", "pa4": "A2", "pb0": "A3", "pc1": "A4", "pc0": "A5"}
NUCLEO_EXTRA = {"pa13": ["SWDIO"], "pa14": ["SWCLK"], "pc13": ["B1_USER"], "pa5": ["LD2"], "pa2": ["USART2_TX"],
                "pa3": ["USART2_RX"], "pc14": ["OSC32_IN"], "pc15": ["OSC32_OUT"], "ph0": ["OSC_IN"], "ph1": ["OSC_OUT"],
                "pb8": ["I2C1_SCL"], "pb9": ["I2C1_SDA"]}
NUCLEO_POWER = {
    "gnd": GND,
    "agnd": P("agnd", "AGND", "AGND", "ground", tr="Analog toprak", en="Analog ground"),
    "3v3": P("3v3", "+3V3", "+3V3", "power-out", tr="3,3 V hattı", en="3.3 V rail"),
    "5v": P("5v", "+5V", "+5V", "power-out", tr="5 V hattı", en="5 V rail"),
    "vin": P("vin", "VIN", "VIN", "power-in", tr="Harici giriş gerilimi (7–12 V)", en="External input (7–12 V)"),
    "e5v": P("e5v", "E5V", "E5V", "power-in", tr="Harici 5 V girişi", en="External 5 V input"),
    "u5v": P("u5v", "U5V", "U5V", "power-out", tr="USB 5 V hattı", en="USB 5 V rail"),
    "vdd": P("vdd", "VDD", "VDD", "power-out", tr="MCU beslemesi (VDD)", en="MCU supply (VDD)"),
    "avdd": P("avdd", "AVDD", "AVDD", "power-out", tr="Analog besleme / referans (AVDD)", en="Analog supply / reference (AVDD)"),
    "vbat": P("vbat", "VBAT", "VBAT", "power-in", tr="Yedek pil girişi (VBAT)", en="Backup battery input (VBAT)"),
    "ioref": P("ioref", "IOREF", "IOREF", "power-out", tr="G/Ç referans gerilimi (3,3 V)", en="I/O reference voltage (3.3 V)"),
    "nrst": P("nrst", "RESET", "NRST", "input", tr="Sıfırlama (aktif düşük)", en="Reset (active low)"),
    "boot0": P("boot0", "BOOT0", "BOOT0", "input", tr="Önyükleme seçimi (BOOT0)", en="Boot select (BOOT0)"),
}


def _nucleo_pins():
    pins, seen = [], set()
    for pin_id in NUCLEO_CN7 + NUCLEO_CN10 + NUCLEO_CN6 + NUCLEO_CN8 + NUCLEO_CN9 + NUCLEO_CN5:
        if pin_id in seen:
            continue
        seen.add(pin_id)
        if pin_id in NUCLEO_POWER:
            pins.append(NUCLEO_POWER[pin_id])
        elif pin_id.startswith("nc_"):
            pins.append(P(pin_id, "NC", "NC", "no-connect", tr="Bağlantısız konum", en="Not connected position"))
        else:
            name = pin_id.upper()
            functions = ([NUCLEO_ARDUINO[pin_id]] if pin_id in NUCLEO_ARDUINO else []) + NUCLEO_EXTRA.get(pin_id, [])
            pins.append(_io(pin_id, name, name, functions))
    return pins


def _pico_functions(number):
    if number in (26, 27, 28):
        functions = [f"ADC{number - 26}"]
    else:
        functions = []
    uart = {0: "UART0_TX", 1: "UART0_RX", 4: "UART1_TX", 5: "UART1_RX", 8: "UART1_TX", 9: "UART1_RX",
            12: "UART0_TX", 13: "UART0_RX", 16: "UART0_TX", 17: "UART0_RX"}
    if number in uart:
        functions.append(uart[number])
    functions.append(("I2C0_SDA", "I2C0_SCL", "I2C1_SDA", "I2C1_SCL")[number % 4])
    bus = "SPI0" if (number <= 7 or 16 <= number <= 23) else "SPI1"
    functions.append(f"{bus}_{('RX', 'CSn', 'SCK', 'TX')[number % 4]}")
    functions.append("PWM")
    return functions


def _pico_pins():
    special = {
        "gnd": GND,
        "agnd": P("agnd", "33", "AGND", "ground", tr="Analog toprak", en="Analog ground"),
        "run": P("run", "30", "RUN", "input", tr="Çalıştır / sıfırlama (aktif düşük)", en="Run / reset (active low)"),
        "adc_vref": P("adc_vref", "35", "ADC_VREF", "analog-in", tr="ADC referans gerilimi", en="ADC reference voltage"),
        "3v3": P("3v3", "36", "3V3(OUT)", "power-out", tr="3,3 V çıkışı", en="3.3 V output"),
        "3v3_en": P("3v3_en", "37", "3V3_EN", "input", tr="3,3 V regülatör etkinleştirme", en="3.3 V regulator enable"),
        "vsys": P("vsys", "39", "VSYS", "power-in", tr="Sistem girişi (1,8–5,5 V)", en="System input (1.8–5.5 V)"),
        "vbus": P("vbus", "40", "VBUS", "power-out", tr="USB 5 V hattı", en="USB 5 V rail"),
    }
    pins, seen = [], set()
    for index, pin_id in enumerate(PICO_PINS, start=1):
        if pin_id in seen:
            continue
        seen.add(pin_id)
        if pin_id in special:
            pins.append(special[pin_id])
        else:
            number = int(pin_id[2:])
            pins.append(_io(pin_id, str(index), f"GP{number}", _pico_functions(number)))
    return pins


def _pico_params():
    return [EP("usbPowered", "USB'den besleniyor", "Powered from USB", None, True, value_type="boolean"),
            EP("inputVoltage", "VSYS giriş gerilimi", "VSYS input voltage", "V", 5.0, 1.8, 5.5),
            p_char("logicLevel", "Lojik seviye", "Logic level", "V", 3.3),
            p_rating("ioPinVoltageMax", "G/Ç pini azami gerilimi", "Maximum I/O pin voltage", "V", 3.63,
                     source="generic-default", note_tr="IOVDD + 0,3 V; katalogdan doğrulanmalıdır."),
            p_char("clockFrequency", "Azami çekirdek frekansı", "Maximum core frequency", "Hz", 133e6),
            p_char("flashSize", "Program belleği (bayt)", "Flash memory (bytes)", "count", 2097152)]


PICO_MOUNT = mount("board", breadboard=True, pitch=2.54, row_spacing=17.78, straddle=True,
                   notes_tr="Lehimli pin başlıklarıyla orta kanalın üzerine takılır; her iki yanda ikişer delik boş kalır.")
PICO_NOTE = ("Kart, kullanıcı tarafından lehimlenmiş 2,54 mm erkek başlıklarla modellenmiştir (Pico H / WH düzeni). "
             "Hata ayıklama (SWD) pedleri çizilmiş ancak bağlantı noktası olarak tanımlanmamıştır.")

COMPONENTS += [
    _board(
        53, "board-stm32-nucleo-f401re", "STM32 Nucleo-F401RE", "STM32 Nucleo-F401RE",
        "STM32F401RE (ARM Cortex-M4) tabanlı Nucleo-64 geliştirme kartı; dahili ST-LINK/V2-1 hata ayıklayıcı, "
        "Arduino Uno V3 dişi başlıkları ve iki adet 2×19 ST morpho erkek başlık. Kart 70 × 82,5 mm, 3,3 V lojik.",
        ("nucleo_f401re", dict()), _nucleo_pins(), "NUCLEO-F401RE", "STMicroelectronics", "MB1136 rev C (Nucleo-64)",
        mount("board", hosts=["workbench"], snap="free",
              notes_tr="ST morpho pinleri üzerinde durur; Arduino yuvalarına erkek, morpho pinlerine dişi atlama kablosu takılır."),
        [EP("usbPowered", "USB'den besleniyor", "Powered from USB", None, True, value_type="boolean"),
         EP("inputVoltage", "VIN giriş gerilimi", "VIN input voltage", "V", 9.0, 7.0, 12.0),
         p_char("logicLevel", "Lojik seviye", "Logic level", "V", 3.3),
         p_char("clockFrequency", "Azami çekirdek frekansı", "Maximum core frequency", "Hz", 84e6),
         p_char("flashSize", "Program belleği (bayt)", "Flash memory (bytes)", "count", 524288)],
        "mcu.stm32f401re",
        [REF("UM1724 Rev 17 - STM32 Nucleo-64 boards (MB1136): tables 16 and 29, figures 5 and 17", "STMicroelectronics",
             "https://www.st.com/resource/en/user_manual/um1724-stm32-nucleo64-boards-mb1136-stmicroelectronics.pdf",
             used_for=("pinout", "connector-sides", "dimensions", "connector-positions", "mounting-holes", "part-placement"),
             verification=READ)],
        READ, READ, dict(pcb=[70.0, 82.5, 1.6], morphoPitch=2.54, arduinoRowSpacing=48.26, morphoOuterColumnSpacing=63.5,
                         morphoInnerColumnSpacing=58.42, arduinoColumnToEdge=10.87, lastRowToBoardEdge=3.04,
                         lastRowToTabBottom=5.04, bottomTab=[33.0, 2.0], mountingHoleDiameter=3.2),
        ["CN7 ve CN10 morpho (2×19) ile CN5, CN6, CN8, CN9 Arduino başlıklarının 184 bağlantı noktasının tamamı "
         "UM1724 Rev 17'deki Tablo 16 ve Tablo 29 ile tek tek karşılaştırılmıştır.",
         "Konnektör, delik ve kart çevresi konumları UM1724 Şekil 5'ten (mekanik ölçüler) okunmuştur: Arduino sütunları "
         "48,26 mm aralıklı ve yan kenarlardan 10,87 mm içeride; morpho sütunları bunların 5,08 ve 7,62 mm dışında "
         "(dış sütunlar arası 63,50 mm); son pin sırası kart kenarının 3,04 mm, alt çıkıntının 5,04 mm üzerinde.",
         "Montaj delikleri Arduino Uno düzenindedir (Ø3,2 mm): sol Arduino sütununda CN6-1'in 13,97 mm üzerinde, sağ "
         "sütunda CN5-10'un 3,56 mm üzerinde ve sol sütunun 33,02 mm sağında, son sıranın 2,54 mm altında.",
         "Aynı MCU portu hem morpho hem Arduino konumunda bulunuyorsa tek pin, birden çok bağlantı noktası olarak tanımlanmıştır."],
        keywords=["stm32", "nucleo", "f401re", "arm", "cortex-m4"],
    ),
    _board(
        54, "board-raspberry-pi-pico", "Raspberry Pi Pico", "Raspberry Pi Pico",
        "RP2040 çift çekirdekli mikrodenetleyicili kart. 51 × 21 × 1 mm; iki sıra 20'şer pin, sıra aralığı "
        "17,78 mm; Micro-B USB. 3,3 V lojik, 26 çok işlevli GPIO (3'ü ADC).",
        ("pico", dict(wireless=False)), _pico_pins(), "Raspberry Pi Pico (SC0915)", "Raspberry Pi Ltd", "2021, RP2040",
        PICO_MOUNT, _pico_params(), "mcu.rp2040",
        [REF("Raspberry Pi Pico datasheet (figures 2-4, section 2 mechanical specification)", "Raspberry Pi Ltd",
             "https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf",
             used_for=("pinout", "dimensions", "mounting-holes", "part-placement"), verification=READ)],
        READ, READ, dict(pcb=[51.0, 21.0, 1.0], rowSpacing=17.78, pitch=2.54, pinRowToEdge=1.61, firstPinToEnd=1.37,
                         mountingHoleDiameter=2.1, mountingHoleSpacing=[47.0, 11.4], usbOverhang=1.3),
        ["40 pinin tamamı veri sayfasındaki pinout şeklinden (Şekil 2) okunarak doğrulanmıştır; PIN30 RUN, PIN33 AGND, "
         "PIN35 ADC_VREF, PIN36 3V3, PIN37 3V3_EN, PIN39 VSYS ve PIN40 VBUS metinde de aynıdır.",
         "Kart 51 × 21 × 1 mm, sıra aralığı 17,78 mm, delikler Ø2,1 mm (uzun kenardan 4,8 mm, kısa kenardan 2,0 mm), "
         "USB çıkıntısı 1,3 mm ve hata ayıklama pedleri veri sayfasının ölçü çiziminden (Şekil 3) okunmuştur.",
         PICO_NOTE, "Kart üstü LED GP25'e bağlıdır (başlıkta bulunmaz); USB yukarıdayken pin 1–2'nin yanındadır."],
        keywords=["raspberry pi", "pico", "rp2040"],
    ),
    _board(
        55, "board-raspberry-pi-pico-w", "Raspberry Pi Pico W", "Raspberry Pi Pico W",
        "Pico ile aynı ölçü ve pin düzeninde, 2,4 GHz Wi-Fi ve Bluetooth modüllü (CYW43439) RP2040 kartı. "
        "Metal ekran kutusu ve kart üstü anten USB'nin karşı ucundadır.",
        ("pico", dict(wireless=True)), _pico_pins(), "Raspberry Pi Pico W (SC0918)", "Raspberry Pi Ltd", "2022, RP2040 + CYW43439",
        PICO_MOUNT, _pico_params(), "mcu.rp2040-cyw43439",
        [REF("Raspberry Pi Pico W datasheet (figures 2-4, section 2 mechanical specification)", "Raspberry Pi Ltd",
             "https://datasheets.raspberrypi.com/picow/pico-w-datasheet.pdf",
             used_for=("pinout", "dimensions", "mounting-holes", "part-placement"), verification=READ)],
        READ, READ, dict(pcb=[51.0, 21.0, 1.0], rowSpacing=17.78, pitch=2.54, pinRowToEdge=1.61, firstPinToEnd=1.37,
                         mountingHoleDiameter=2.1, mountingHoleSpacing=[47.0, 11.4], usbOverhang=1.3,
                         debugHeaderFromAntennaEnd=19.8),
        ["40 pinin tamamı veri sayfasındaki pinout şeklinden (Şekil 2) okunarak doğrulanmıştır; pin düzeni Pico ile aynıdır.",
         "Kart ölçüleri, delikler ve USB çıkıntısı Pico ile aynıdır; hata ayıklama (SWD) başlığı anten ucundan 19,8 mm "
         "içeridedir. Bu ölçüler veri sayfasının ölçü çiziminden (Şekil 3) okunmuştur.", PICO_NOTE,
         "Kart üstü LED kablosuz modülün WL_GPIO0 hattına bağlıdır; GP23, GP24, GP25 ve GP29 kablosuz arayüz için ayrılmıştır."],
        keywords=["raspberry pi", "pico w", "rp2040", "wifi"],
    ),
]
