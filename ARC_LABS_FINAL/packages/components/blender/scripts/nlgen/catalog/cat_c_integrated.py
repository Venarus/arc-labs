"""Category C - integrated circuits (15 component types). Every part is modelled in its PDIP variant
because that is the package students place on a breadboard.

The pin function table of every part was read directly in the cited Texas Instruments document and
compared with the specification below (``datasheet-read``)."""
from __future__ import annotations

from ..spec import EP, FP, GND_TR, REF, VCC_TR, component, ic_pins, mount, p_char, p_rating

READ = "datasheet-read"
CROSS = "web-crosscheck"
KNOWLEDGE = "engineering-knowledge"
BODY_LENGTH = {8: 9.81, 14: 19.3, 16: 19.3}
TI = "Texas Instruments"
DIP_NOTE = ("Pin 1, çentiğin solundaki noktalı köşededir; numaralandırma üstten bakışta saat yönünün tersinedir. "
            "Entegre, breadboard'un orta kanalı üzerine iki sıra bacak ayrı taraflarda kalacak şekilde takılır.")


def _ic(n, comp_id, tr, en, desc, part, count, pins, params, sim, sym, doc, url, pin_verification,
        keywords=(), marking=None, prefix="U"):
    return component(
        n, comp_id, "integrated-circuit", prefix, tr, en, desc,
        build=("ic_packages.dip", dict(n=count, body_len=BODY_LENGTH[count], marking=marking or (part,))),
        pins=ic_pins(pins),
        variant=dict(manufacturer=TI, partNumber=part, package=f"PDIP-{count} ({'P' if count == 8 else 'N'})"),
        mounting=mount("tht", breadboard=True, pitch=2.54, row_spacing=7.62, straddle=True,
                       notes_tr="Orta kanalın üzerine yerleştirilir; ters takılmamalıdır."),
        params=params, keywords=["entegre", "ic", "dip", part.lower()] + list(keywords), sim=sim, sym=sym,
        footprint=FP(f"DIP-{count}_W7.62mm", "Package_DIP"),
        refs=[REF(doc, TI, url, used_for=("pinout", "ratings", "package"),
                  verification=pin_verification if pin_verification in (READ, CROSS) else KNOWLEDGE)],
        dim_source="manufacturer-datasheet", dim_verification=CROSS, pin_verification=pin_verification,
        body=dict(length=BODY_LENGTH[count], width=6.35, height=3.3, rowSpacing=7.62, pitch=2.54),
        notes_tr=[DIP_NOTE], sim_hint=part,
    )


def _supply(low, high, default=5.0, source="manufacturer-spec"):
    return [EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", default, low, high),
            p_rating("supplyVoltageMin", "En düşük besleme gerilimi", "Minimum supply voltage", "V", low, source=source),
            p_rating("supplyVoltageMax", "En yüksek besleme gerilimi", "Maximum supply voltage", "V", high, source=source)]


def _gate_pins(names):
    """14-pin quad two-input gate layout shared by 74HC00/08/32/86."""
    inputs = "Giriş"
    return [
        ("1A", "input", f"1A {inputs}"), ("1B", "input", f"1B {inputs}"), ("1Y", "output", "1Y Çıkış"),
        ("2A", "input", f"2A {inputs}"), ("2B", "input", f"2B {inputs}"), ("2Y", "output", "2Y Çıkış"),
        ("GND", "ground", GND_TR),
        ("3Y", "output", "3Y Çıkış"), ("3A", "input", f"3A {inputs}"), ("3B", "input", f"3B {inputs}"),
        ("4Y", "output", "4Y Çıkış"), ("4A", "input", f"4A {inputs}"), ("4B", "input", f"4B {inputs}"),
        ("VCC", "power-in", VCC_TR),
    ]


HC_PARAMS = _supply(2.0, 6.0) + [
    p_char("propagationDelay", "Yayılım gecikmesi (tipik, 5 V)", "Propagation delay (typical, 5 V)", "s", 9e-9,
           source="generic-default", note_tr="Tipik değer; kesin değer için kataloğa bakılmalıdır."),
    p_rating("outputCurrent", "Çıkış akımı sınırı", "Output drive current", "A", 0.0052, source="generic-default",
             note_tr="6 V beslemede önerilen ±5,2 mA; katalogdan doğrulanmalıdır."),
]
OPAMP_OUT = "Çıkış"

COMPONENTS = [
    _ic(31, "ic-ne555-dip8", "NE555 Zamanlayıcı", "NE555 Timer",
        "Tek kararlı ve kararsız çalışma için hassas zamanlayıcı entegresi, 8 bacaklı PDIP kılıf.",
        "NE555P", 8,
        [("GND", "ground", GND_TR), ("TRIG", "input", "Tetikleme"), ("OUT", "output", "Çıkış"),
         ("RESET", "input", "Sıfırlama (aktif düşük)"), ("CONT", "analog-in", "Kontrol gerilimi"),
         ("THRES", "analog-in", "Eşik"), ("DISCH", "open-collector", "Boşaltma"), ("VCC", "power-in", VCC_TR)],
        _supply(4.5, 16.0) + [p_rating("outputCurrent", "Çıkış akımı sınırı", "Output current", "A", 0.2)],
        "ic.ne555", "ne555", "xx555 Precision Timers (SLFS022)", "https://www.ti.com/lit/ds/symlink/ne555.pdf",
        READ, keywords=["555", "zamanlayıcı", "timer", "osilatör"]),
    _ic(32, "ic-lm358-dip8", "LM358 Çift İşlemsel Yükselteç", "LM358 Dual Operational Amplifier",
        "Tek beslemeyle çalışabilen çift işlemsel yükselteç, 8 bacaklı PDIP kılıf.",
        "LM358P", 8,
        [("1OUT", "output", f"1. yükselteç {OPAMP_OUT}"), ("1IN-", "analog-in", "1. eviren giriş"),
         ("1IN+", "analog-in", "1. evirmeyen giriş"), ("GND", "power-in", "Toprak / V−"),
         ("2IN+", "analog-in", "2. evirmeyen giriş"), ("2IN-", "analog-in", "2. eviren giriş"),
         ("2OUT", "output", f"2. yükselteç {OPAMP_OUT}"), ("VCC", "power-in", "Besleme V+")],
        _supply(3.0, 32.0) + [p_char("gainBandwidth", "Kazanç-bant genişliği çarpımı", "Gain-bandwidth product", "Hz", 0.7e6,
                                     source="generic-default", note_tr="Sürüme göre 0,7–1,2 MHz.")],
        "ic.opamp-dual", "opamp-dual", "LM358 Industry-Standard Dual Operational Amplifiers (SLOS068)",
        "https://www.ti.com/lit/ds/symlink/lm358.pdf", READ, keywords=["opamp", "işlemsel yükselteç", "lm358"]),
    _ic(33, "ic-lm324-dip14", "LM324 Dörtlü İşlemsel Yükselteç", "LM324 Quad Operational Amplifier",
        "Tek beslemeyle çalışabilen dörtlü işlemsel yükselteç, 14 bacaklı PDIP kılıf.",
        "LM324N", 14,
        [("1OUT", "output", "1. çıkış"), ("1IN-", "analog-in", "1. eviren giriş"), ("1IN+", "analog-in", "1. evirmeyen giriş"),
         ("VCC", "power-in", "Besleme V+"),
         ("2IN+", "analog-in", "2. evirmeyen giriş"), ("2IN-", "analog-in", "2. eviren giriş"), ("2OUT", "output", "2. çıkış"),
         ("3OUT", "output", "3. çıkış"), ("3IN-", "analog-in", "3. eviren giriş"), ("3IN+", "analog-in", "3. evirmeyen giriş"),
         ("GND", "power-in", "Toprak / V−"),
         ("4IN+", "analog-in", "4. evirmeyen giriş"), ("4IN-", "analog-in", "4. eviren giriş"), ("4OUT", "output", "4. çıkış")],
        _supply(3.0, 32.0) + [p_char("gainBandwidth", "Kazanç-bant genişliği çarpımı", "Gain-bandwidth product", "Hz", 1.2e6,
                                     source="generic-default")],
        "ic.opamp-quad", "opamp-quad", "LM324 Quadruple Operational Amplifiers (SLOS066)",
        "https://www.ti.com/lit/ds/symlink/lm324.pdf", READ, keywords=["opamp", "işlemsel yükselteç", "lm324"]),
    _ic(34, "ic-lm393-dip8", "LM393 Çift Karşılaştırıcı", "LM393 Dual Comparator",
        "Açık kolektör çıkışlı çift gerilim karşılaştırıcı, 8 bacaklı PDIP kılıf. Çıkışlara çekme direnci gerekir.",
        "LM393P", 8,
        [("1OUT", "open-collector", "1. çıkış (açık kolektör)"), ("1IN-", "analog-in", "1. eviren giriş"),
         ("1IN+", "analog-in", "1. evirmeyen giriş"), ("GND", "ground", GND_TR),
         ("2IN+", "analog-in", "2. evirmeyen giriş"), ("2IN-", "analog-in", "2. eviren giriş"),
         ("2OUT", "open-collector", "2. çıkış (açık kolektör)"), ("VCC", "power-in", VCC_TR)],
        _supply(2.0, 36.0) + [p_char("responseTime", "Tepki süresi (tipik)", "Response time (typical)", "s", 1.3e-6,
                                     source="generic-default")],
        "ic.comparator-dual", "comparator-dual", "LM393 Dual Differential Comparators (SLCS005)",
        "https://www.ti.com/lit/ds/symlink/lm393.pdf", READ, keywords=["karşılaştırıcı", "comparator", "lm393"]),
    _ic(35, "ic-lm741-dip8", "LM741 İşlemsel Yükselteç", "LM741 Operational Amplifier",
        "Klasik genel amaçlı tekli işlemsel yükselteç, 8 bacaklı PDIP kılıf. Simetrik besleme ile çalışır.",
        "LM741CN", 8,
        [("OFFSET NULL", "passive", "Ofset sıfırlama 1"), ("IN-", "analog-in", "Eviren giriş"),
         ("IN+", "analog-in", "Evirmeyen giriş"), ("V-", "power-in", "Negatif besleme (V−)"),
         ("OFFSET NULL", "passive", "Ofset sıfırlama 2"), ("OUT", "output", "Çıkış"),
         ("V+", "power-in", "Pozitif besleme (V+)"), ("NC", "no-connect", "Bağlantı yok")],
        [EP("supplyVoltage", "Besleme gerilimi (± simetrik)", "Supply voltage (± symmetric)", "V", 15.0, 5.0, 18.0),
         p_rating("supplyVoltageMax", "En yüksek besleme gerilimi (±)", "Maximum supply voltage (±)", "V", 18.0),
         p_char("gainBandwidth", "Kazanç-bant genişliği çarpımı", "Gain-bandwidth product", "Hz", 1.0e6,
                source="generic-default"),
         p_char("slewRate", "Yükselme hızı", "Slew rate", "V/s", 0.5e6, source="generic-default",
                note_tr="0,5 V/µs tipik değer.")],
        "ic.opamp-single", "opamp-single", "LM741 Operational Amplifier (SNOSC25)",
        "https://www.ti.com/lit/ds/symlink/lm741.pdf", READ, keywords=["opamp", "741", "işlemsel yükselteç"]),
    _ic(36, "ic-74hc00-dip14", "74HC00 Dörtlü VE DEĞİL (NAND) Kapısı", "74HC00 Quad NAND Gate",
        "Dört adet iki girişli VE DEĞİL kapısı içeren yüksek hızlı CMOS entegre, 14 bacaklı PDIP.",
        "SN74HC00N", 14, _gate_pins("NAND"), HC_PARAMS, "logic.74hc00", "74xx00",
        "SNx4HC00 Quadruple 2-Input NAND Gates (SCLS181)", "https://www.ti.com/lit/ds/symlink/sn74hc00.pdf",
        READ, keywords=["nand", "ve değil", "lojik", "kapı", "74hc00"]),
    _ic(37, "ic-74hc04-dip14", "74HC04 Altılı DEĞİL (Evirici) Kapısı", "74HC04 Hex Inverter",
        "Altı adet evirici (DEĞİL) kapısı içeren yüksek hızlı CMOS entegre, 14 bacaklı PDIP.",
        "SN74HC04N", 14,
        [("1A", "input", "1A Giriş"), ("1Y", "output", "1Y Çıkış"), ("2A", "input", "2A Giriş"), ("2Y", "output", "2Y Çıkış"),
         ("3A", "input", "3A Giriş"), ("3Y", "output", "3Y Çıkış"), ("GND", "ground", GND_TR),
         ("4Y", "output", "4Y Çıkış"), ("4A", "input", "4A Giriş"), ("5Y", "output", "5Y Çıkış"), ("5A", "input", "5A Giriş"),
         ("6Y", "output", "6Y Çıkış"), ("6A", "input", "6A Giriş"), ("VCC", "power-in", VCC_TR)],
        HC_PARAMS, "logic.74hc04", "74xx04", "SNx4HC04 Hex Inverters (SCLS078)",
        "https://www.ti.com/lit/ds/symlink/sn74hc04.pdf", READ, keywords=["değil", "evirici", "inverter", "not", "74hc04"]),
    _ic(38, "ic-74hc08-dip14", "74HC08 Dörtlü VE (AND) Kapısı", "74HC08 Quad AND Gate",
        "Dört adet iki girişli VE kapısı içeren yüksek hızlı CMOS entegre, 14 bacaklı PDIP.",
        "SN74HC08N", 14, _gate_pins("AND"), HC_PARAMS, "logic.74hc08", "74xx08",
        "SNx4HC08 Quadruple 2-Input AND Gates (SCLS081)", "https://www.ti.com/lit/ds/symlink/sn74hc08.pdf",
        READ, keywords=["and", "ve", "lojik", "kapı", "74hc08"]),
    _ic(39, "ic-74hc32-dip14", "74HC32 Dörtlü VEYA (OR) Kapısı", "74HC32 Quad OR Gate",
        "Dört adet iki girişli VEYA kapısı içeren yüksek hızlı CMOS entegre, 14 bacaklı PDIP.",
        "SN74HC32N", 14, _gate_pins("OR"), HC_PARAMS, "logic.74hc32", "74xx32",
        "SNx4HC32 Quadruple 2-Input OR Gates (SCLS200)", "https://www.ti.com/lit/ds/symlink/sn74hc32.pdf",
        READ, keywords=["or", "veya", "lojik", "kapı", "74hc32"]),
    _ic(40, "ic-74hc86-dip14", "74HC86 Dörtlü ÖZEL VEYA (XOR) Kapısı", "74HC86 Quad XOR Gate",
        "Dört adet iki girişli ÖZEL VEYA kapısı içeren yüksek hızlı CMOS entegre, 14 bacaklı PDIP.",
        "SN74HC86N", 14, _gate_pins("XOR"), HC_PARAMS, "logic.74hc86", "74xx86",
        "SNx4HC86 Quadruple 2-Input XOR Gates (SCLS100)", "https://www.ti.com/lit/ds/symlink/sn74hc86.pdf",
        READ, keywords=["xor", "özel veya", "lojik", "kapı", "74hc86"]),
    _ic(41, "ic-74hc74-dip14", "74HC74 Çift D Tipi Flip-Flop", "74HC74 Dual D-Type Flip-Flop",
        "Kurma ve silme girişli, yükselen kenar tetiklemeli iki D tipi flip-flop; 14 bacaklı PDIP.",
        "SN74HC74N", 14,
        [("1CLR", "input", "1. silme (aktif düşük)"), ("1D", "input", "1. veri girişi"), ("1CLK", "input", "1. saat"),
         ("1PRE", "input", "1. kurma (aktif düşük)"), ("1Q", "output", "1. Q çıkışı"), ("1Q̅", "output", "1. Q değil çıkışı"),
         ("GND", "ground", GND_TR),
         ("2Q̅", "output", "2. Q değil çıkışı"), ("2Q", "output", "2. Q çıkışı"), ("2PRE", "input", "2. kurma (aktif düşük)"),
         ("2CLK", "input", "2. saat"), ("2D", "input", "2. veri girişi"), ("2CLR", "input", "2. silme (aktif düşük)"),
         ("VCC", "power-in", VCC_TR)],
        HC_PARAMS, "logic.74hc74", "74xx74", "SNx4HC74 Dual D-Type Positive-Edge-Triggered Flip-Flops (SCLS094)",
        "https://www.ti.com/lit/ds/symlink/sn74hc74.pdf", READ, keywords=["flip-flop", "d tipi", "bellek", "74hc74"]),
    _ic(42, "ic-74hc595-dip16", "74HC595 Kaydırmalı Kaydedici", "74HC595 Shift Register",
        "Çıkış tutuculu 8 bit seri giriş-paralel çıkış kaydırmalı kaydedici, 16 bacaklı PDIP. Az pinle çok "
        "çıkış sürmek için kullanılır.",
        "SN74HC595N", 16,
        [("QB", "output", "QB çıkışı"), ("QC", "output", "QC çıkışı"), ("QD", "output", "QD çıkışı"),
         ("QE", "output", "QE çıkışı"), ("QF", "output", "QF çıkışı"), ("QG", "output", "QG çıkışı"),
         ("QH", "output", "QH çıkışı"), ("GND", "ground", GND_TR),
         ("QH'", "output", "Seri çıkış (QH')"), ("SRCLR", "input", "Kaydedici silme (aktif düşük)"),
         ("SRCLK", "input", "Kaydırma saati"), ("RCLK", "input", "Tutucu (latch) saati"),
         ("OE", "input", "Çıkış etkinleştirme (aktif düşük)"), ("SER", "input", "Seri veri girişi"),
         ("QA", "output", "QA çıkışı"), ("VCC", "power-in", VCC_TR)],
        HC_PARAMS, "logic.74hc595", "74xx595", "SNx4HC595 8-Bit Shift Registers With 3-State Output Registers (SCLS041)",
        "https://www.ti.com/lit/ds/symlink/sn74hc595.pdf", READ, keywords=["shift register", "kaydırmalı kaydedici", "595"]),
    _ic(43, "ic-cd4017-dip16", "CD4017 Onlu Sayıcı", "CD4017 Decade Counter",
        "On adet kodu çözülmüş çıkışı olan CMOS onlu (Johnson) sayıcı, 16 bacaklı PDIP.",
        "CD4017BE", 16,
        [("Q5", "output", "Çıkış 5"), ("Q1", "output", "Çıkış 1"), ("Q0", "output", "Çıkış 0"), ("Q2", "output", "Çıkış 2"),
         ("Q6", "output", "Çıkış 6"), ("Q7", "output", "Çıkış 7"), ("Q3", "output", "Çıkış 3"), ("VSS", "ground", "Toprak (VSS)"),
         ("Q8", "output", "Çıkış 8"), ("Q4", "output", "Çıkış 4"), ("Q9", "output", "Çıkış 9"),
         ("CARRY OUT", "output", "Elde çıkışı"), ("CLOCK INHIBIT", "input", "Saat engelleme"),
         ("CLOCK", "input", "Saat"), ("RESET", "input", "Sıfırlama"), ("VDD", "power-in", "Besleme (VDD)")],
        _supply(3.0, 18.0) + [p_char("maxClockFrequency", "Azami saat frekansı (tipik, 10 V)",
                                     "Maximum clock frequency (typical, 10 V)", "Hz", 5.0e6, source="generic-default")],
        "logic.cd4017", "cd4017", "CD4017B, CD4022B CMOS Counter/Dividers (SCHS027)",
        "https://www.ti.com/lit/ds/symlink/cd4017b.pdf", READ, keywords=["sayıcı", "counter", "4017", "johnson"]),
    _ic(44, "ic-lm386-dip8", "LM386 Ses Yükselteci", "LM386 Audio Amplifier",
        "Düşük gerilimli ses güç yükselteci, 8 bacaklı PDIP. Kazanç 20–200 arasında dış elemanlarla ayarlanır.",
        "LM386N-1", 8,
        [("GAIN", "passive", "Kazanç ayarı 1"), ("-INPUT", "analog-in", "Eviren giriş"),
         ("+INPUT", "analog-in", "Evirmeyen giriş"), ("GND", "ground", GND_TR),
         ("VOUT", "output", "Çıkış"), ("VS", "power-in", "Besleme (Vs)"),
         ("BYPASS", "passive", "Baypas"), ("GAIN", "passive", "Kazanç ayarı 2")],
        _supply(4.0, 12.0, default=9.0) + [
            EP("gain", "Gerilim kazancı", "Voltage gain", "V/V", 20.0, 20.0, 200.0),
            p_char("outputPower", "Çıkış gücü (6 V, 8 Ω, tipik)", "Output power (6 V, 8 Ω, typical)", "W", 0.325,
                   source="generic-default")],
        "ic.lm386", "lm386", "LM386 Low Voltage Audio Power Amplifier (SNAS545)",
        "https://www.ti.com/lit/ds/symlink/lm386.pdf", READ, keywords=["ses", "yükselteç", "audio", "amplifier", "lm386"]),
    _ic(45, "ic-uln2003a-dip16", "ULN2003A Darlington Transistör Dizisi", "ULN2003A Darlington Transistor Array",
        "Yedi kanallı, serbest geçiş diyotlu yüksek gerilim Darlington sürücü dizisi; 16 bacaklı PDIP. "
        "Röle ve adım motoru sürmek için kullanılır.",
        "ULN2003AN", 16,
        [(f"{k}B", "input", f"{k}. giriş (beyz)") for k in range(1, 8)]
        + [("E", "ground", "Ortak emiter (toprak)"), ("COM", "passive", "Ortak diyot katodu")]
        + [(f"{k}C", "open-collector", f"{k}. çıkış (kolektör)") for k in range(7, 0, -1)],
        [p_rating("outputVoltageMax", "Azami çıkış gerilimi", "Maximum output voltage", "V", 50.0),
         p_rating("outputCurrentMax", "Kanal başına azami akım", "Maximum current per channel", "A", 0.5),
         EP("inputHighVoltage", "Giriş lojik gerilimi", "Input logic voltage", "V", 5.0, 2.4, 30.0)],
        "ic.uln2003a", "uln2003a", "ULN2003A High-Voltage, High-Current Darlington Transistor Arrays (SLRS027)",
        "https://www.ti.com/lit/ds/symlink/uln2003a.pdf", READ,
        keywords=["darlington", "sürücü", "driver", "uln2003", "röle sürücü"]),
]
