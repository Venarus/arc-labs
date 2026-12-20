"""Category J - bench instruments (3 component types).

Generic instruments drawn for Arc Labs; they are not models of commercial products. Their electrical
behaviour is given by the simulation models named in the binding table: the multimeter and the
oscilloscope load the circuit with their input resistances and report what the solved circuit shows,
the function generator is a source with a 50 ohm output.
"""
from __future__ import annotations

from ..spec import EP, P, REF, component, mount, p_char, p_rating

GENERIC = "generic-default"
KNOWLEDGE = "engineering-knowledge"

METER_MODES = ["off", "dc-voltage", "ac-voltage", "dc-current", "ac-current", "resistance", "continuity", "diode",
               "frequency"]
# 1-2-5 sequences as decimal strings (enum options are strings; the binding converts them to numbers).
TIME_BASES = ["0.00001", "0.00002", "0.00005", "0.0001", "0.0002", "0.0005", "0.001", "0.002", "0.005", "0.01",
              "0.02", "0.05", "0.1", "0.2", "0.5"]
VOLT_SCALES = ["0.01", "0.02", "0.05", "0.1", "0.2", "0.5", "1", "2", "5", "10"]
FREQUENCY_RANGES = ["1", "10", "100", "1000", "10000", "100000"]

SOCKET_REF = REF("4 mm laboratory sockets and plugs (banana) - common laboratory practice", "generic",
                 used_for=("connector",), verification=KNOWLEDGE)

COMPONENTS = [
    component(
        101, "instrument-multimeter", "instrument", "MM", "Dijital Multimetre (El Tipi)",
        "Digital Multimeter (Hand-Held)",
        "Seçici düğmeli el tipi dijital multimetre: DC/AC gerilim, DC/AC akım, direnç, süreklilik, diyot ve "
        "frekans. Üç adet 4 mm giriş: A (akım, 0,1 Ω şönt), COM ve VΩ (10 MΩ giriş direnci). Ekran, simülasyonun "
        "hesapladığı değeri gösterir.",
        build=("instruments.multimeter", dict()),
        pins=[P("v", "V\u03a9", "V\u03a9", "passive", tr="Gerilim / direnç girişi (VΩ)", en="Voltage / resistance input (VΩ)",
                polarity="positive"),
              P("com", "COM", "COM", "passive", tr="Ortak uç (COM)", en="Common (COM)", polarity="negative"),
              P("a", "A", "A", "passive", tr="Akım girişi (A)", en="Current input (A)", polarity="positive")],
        variant=dict(manufacturer="generic", partNumber="Arc Labs DMM-1 (genel el tipi multimetre)",
                     package="El tipi 84 × 164 × 37 mm"),
        mounting=mount("free", hosts=["workbench"], snap="free", rotation_step=90,
                       notes_tr="Tezgâha yatık konur; girişlere 4 mm banana fişli kablolar takılır."),
        params=[EP("mode", "Ölçüm kipi", "Measurement mode", None, "dc-voltage", value_type="enum", options=METER_MODES,
                   note_tr="Seçici düğmenin konumu. Akım kiplerinde kırmızı prob A girişine takılır ve alet devreye "
                           "seri bağlanır."),
                p_char("inputResistance", "Giriş direnci (gerilim kipleri)", "Input resistance (voltage modes)", "ohm",
                       10.0e6, source=GENERIC),
                p_char("shuntResistance", "Akım şöntü direnci", "Current shunt resistance", "ohm", 0.1, source=GENERIC),
                p_rating("maxCurrent", "Azami ölçüm akımı", "Maximum measured current", "A", 10.0, source=GENERIC),
                p_rating("maxVoltage", "Azami giriş gerilimi", "Maximum input voltage", "V", 600.0, source=GENERIC)],
        keywords=["multimetre", "multimeter", "avometre", "ölçü aleti", "voltmetre", "ampermetre", "ohmmetre", "dmm"],
        sim="instrument-multimeter", sym="multimeter", footprint=None,
        refs=[REF("Hand-held digital multimeter - generic 3 1/2 digit class (dimensions nominal)", "generic",
                  used_for=("dimensions",)), SOCKET_REF],
        pin_verification="by-construction", body=dict(width=84.0, height=37.0, length=164.0, socketSpacing=24.0),
        notes_tr=["Belirli bir markanın kopyası değildir; ölçüler bu sınıftaki el multimetreleri için nominaldir.",
                  "Ekran (PART__screen) 0..1 UV'lidir; seçici düğme (PART__selector) ayrı ve dönebilen bir düğümdür.",
                  "Kademe seçimi yoktur (otomatik kademe varsayılır); kapasite ve sıcaklık kipleri bulunmaz."],
    ),
    component(
        102, "instrument-oscilloscope", "instrument", "OSC", "Dijital Osiloskop (2 Kanal)",
        "Digital Oscilloscope (2 Channels)",
        "İki kanallı masaüstü dijital osiloskop. Kanal girişleri toprağa göre 1 MΩ'dur; iki kanalın toprağı "
        "ortaktır. Zaman tabanı, kanal ölçekleri, tetik seviyesi ve çalıştır/durdur düğmeleri ön paneldedir; ekran, "
        "simülasyonda ölçülen işaretleri çizer.",
        build=("instruments.oscilloscope", dict()),
        pins=[P("ch1", "K1", "CH1", "analog-in", tr="Kanal 1 girişi", en="Channel 1 input"),
              P("ch2", "K2", "CH2", "analog-in", tr="Kanal 2 girişi", en="Channel 2 input"),
              P("gnd", "GND", "GND", "ground", tr="Ortak toprak (prob şasesi)", en="Common ground (probe shield)")],
        variant=dict(manufacturer="generic", partNumber="Arc Labs DSO-2 (genel 2 kanallı masaüstü osiloskop)",
                     package="Masaüstü 310 × 157 × 125 mm"),
        mounting=mount("free", hosts=["workbench"], snap="free", rotation_step=90,
                       notes_tr="Girişler 4 mm sokettir; prob toprağı (GND) devrenin referans noktasına bağlanır."),
        params=[EP("timeDiv", "Zaman tabanı (s/bölme)", "Time base (s/div)", None, "0.001", value_type="enum",
                   options=TIME_BASES),
                EP("voltsDiv1", "Kanal 1 ölçeği (V/bölme)", "Channel 1 scale (V/div)", None, "1", value_type="enum",
                   options=VOLT_SCALES),
                EP("voltsDiv2", "Kanal 2 ölçeği (V/bölme)", "Channel 2 scale (V/div)", None, "1", value_type="enum",
                   options=VOLT_SCALES),
                EP("triggerLevel", "Tetik seviyesi", "Trigger level", "V", 0.0, -5.0, 5.0,
                   note_tr="Kanal 1 bu seviyeyi yükselerek kestiğinde süpürme başlar."),
                EP("running", "Yakalama açık", "Acquisition running", None, True, value_type="boolean"),
                p_char("inputResistance", "Kanal giriş direnci", "Channel input resistance", "ohm", 1.0e6,
                       source=GENERIC),
                p_rating("maxVoltage", "Azami giriş gerilimi", "Maximum input voltage", "V", 300.0, source=GENERIC)],
        keywords=["osiloskop", "oscilloscope", "skop", "dalga biçimi", "ölçü aleti", "dso"],
        sim="instrument-oscilloscope", sym="oscilloscope", footprint=None,
        refs=[REF("Two-channel bench digital oscilloscope - generic class (dimensions nominal)", "generic",
                  used_for=("dimensions",)), SOCKET_REF],
        pin_verification="by-construction", body=dict(width=310.0, height=157.0, depth=125.0),
        notes_tr=["Belirli bir markanın kopyası değildir. Gerçek osiloskoplarda girişler BNC'dir; burada tezgâh "
                  "kablolarıyla uyum için 4 mm soket kullanılmıştır.",
                  "Ekran (PART__screen) 0..1 UV'lidir, 10 × 8 bölmelidir. Düğmeler (PART__knob_time, PART__knob_ch1, "
                  "PART__knob_ch2, PART__knob_trigger) ve çalıştır/durdur düğmesi (PART__button_run) hareketli "
                  "düğümlerdir."],
    ),
    component(
        103, "instrument-function-generator", "instrument", "FG", "Fonksiyon Üreteci", "Function Generator",
        "Sinüs, kare ve üçgen dalga üreten masaüstü fonksiyon üreteci (1 Hz – 1 MHz). Frekans, kadran değeri ile "
        "kademenin çarpımıdır; genlik yüksüz tepe değeridir. Çıkış empedansı 50 Ω'dur.",
        build=("instruments.function_generator", dict()),
        pins=[P("out", "OUT", "OUT", "analog-out", tr="İşaret çıkışı (50 Ω)", en="Signal output (50 Ω)",
                polarity="positive"),
              P("gnd", "GND", "GND", "ground", tr="Çıkış toprağı", en="Output ground", polarity="negative")],
        variant=dict(manufacturer="generic", partNumber="Arc Labs FG-1 (genel masaüstü fonksiyon üreteci)",
                     package="Masaüstü 230 × 102 × 170 mm"),
        mounting=mount("free", hosts=["workbench"], snap="free", rotation_step=90,
                       notes_tr="Çıkış ve toprak 4 mm sokettir."),
        params=[EP("waveform", "Dalga biçimi", "Waveform", None, "sine", value_type="enum",
                   options=["sine", "square", "triangle"]),
                EP("dial", "Frekans kadranı", "Frequency dial", None, 1.0, 1.0, 10.0,
                   note_tr="Frekans = kadran × kademe."),
                EP("range", "Frekans kademesi", "Frequency range", None, "1000", value_type="enum",
                   options=FREQUENCY_RANGES),
                EP("amplitude", "Genlik (tepe, yüksüz)", "Amplitude (peak, unloaded)", "V", 1.0, 0.0, 10.0),
                EP("offset", "DC ofset", "DC offset", "V", 0.0, -5.0, 5.0),
                EP("outputEnabled", "Çıkış açık", "Output enabled", None, True, value_type="boolean"),
                p_char("outputResistance", "Çıkış empedansı", "Output impedance", "ohm", 50.0, source=GENERIC),
                p_rating("maxVoltage", "Azami çıkış gerilimi (tepe)", "Maximum output voltage (peak)", "V", 15.0,
                         source=GENERIC)],
        keywords=["fonksiyon üreteci", "function generator", "sinyal üreteci", "signal generator", "ölçü aleti"],
        sim="instrument-function-generator", sym="function-generator", footprint=None,
        refs=[REF("Bench function generator - generic class (dimensions nominal)", "generic", used_for=("dimensions",)),
              SOCKET_REF],
        pin_verification="by-construction", body=dict(width=230.0, height=102.0, depth=170.0),
        notes_tr=["Belirli bir markanın kopyası değildir; ölçüler bu sınıftaki cihazlar için nominaldir.",
                  "Ekran (PART__screen) 0..1 UV'lidir. Düğmeler (PART__knob_frequency, PART__knob_range, "
                  "PART__knob_amplitude, PART__knob_offset) ve basmalı düğmeler (PART__button_waveform, "
                  "PART__button_output) hareketli düğümlerdir."],
    ),
]
