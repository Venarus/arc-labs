"""Category H - power components (5 component types)."""
from __future__ import annotations

from ..spec import EP, P, REF, component, mount, p_char, p_rating, polar_pins

CROSS = "web-crosscheck"
KNOWLEDGE = "engineering-knowledge"
GENERIC = "generic-default"


def _cell_params(voltage, capacity_ah, resistance):
    return [EP("voltage", "Açık devre gerilimi", "Open-circuit voltage", "V", voltage, 0.0, voltage * 1.15),
            EP("capacity", "Kapasite (model)", "Capacity (model)", "Ah", capacity_ah, 0.001, capacity_ah * 4.0,
               note_tr="Tipik değer; kimya ve yüke göre değişir."),
            EP("internalResistance", "İç direnç (model)", "Internal resistance (model)", "ohm", resistance, 0.0, 50.0),
            EP("stateOfCharge", "Doluluk oranı", "State of charge", "ratio", 1.0, 0.0, 1.0)]


COMPONENTS = [
    component(
        89, "battery-aa", "power", "BT", "AA Pil (LR6, 1,5 V)", "AA Battery (LR6, 1.5 V)",
        "IEC LR6 ölçülerinde 1,5 V silindirik alkalin pil. Çap en fazla 14,5 mm, uzunluk en fazla 50,5 mm; "
        "çıkıntılı uç artı kutuptur.",
        build=("power.aa_battery", dict()), pins=polar_pins("supply"),
        variant=dict(manufacturer="generic", partNumber="AA / IEC LR6 alkalin", package="AA (R6) silindirik"),
        mounting=mount("free", hosts=["workbench", "battery-holder"], snap="battery-slot-aa", rotation_step=0,
                       notes_tr="Pil yuvasına artı ucu yuvadaki '+' işaretine gelecek şekilde yerleştirilir."),
        params=_cell_params(1.5, 2.5, 0.15) + [p_rating("nominalVoltage", "Anma gerilimi", "Nominal voltage", "V", 1.5)],
        keywords=["pil", "batarya", "aa", "kalem pil", "battery", "lr6"], sim="battery", sym="battery-cell", footprint=None,
        refs=[REF("IEC 60086-2 primary batteries - physical and electrical specifications (LR6)", "IEC",
                  used_for=("dimensions",), verification=CROSS)],
        dim_source="standard-outline", dim_verification=CROSS, pin_verification="by-construction",
        body=dict(diameterMax=14.5, diameterMin=13.7, lengthMax=50.5, lengthMin=49.5),
    ),
    component(
        90, "battery-9v", "power", "BT", "9 V Pil (6LR61)", "9 V Battery (6LR61)",
        "Çıtçıt kutuplu 9 V blok pil (PP3). Ölçüler en fazla 26,5 × 17,5 × 48,5 mm; küçük yuvarlak çıtçıt artı, "
        "büyük altıgen çıtçıt eksi kutuptur.",
        build=("power.battery_9v", dict()), pins=polar_pins("supply"),
        variant=dict(manufacturer="generic", partNumber="9 V / IEC 6LR61 alkalin", package="PP3 blok"),
        mounting=mount("free", hosts=["workbench"], snap="free", rotation_step=0,
                       notes_tr="9 V pil başlığı (çıtçıt klips) ile bağlanır."),
        params=_cell_params(9.0, 0.55, 1.7) + [p_rating("nominalVoltage", "Anma gerilimi", "Nominal voltage", "V", 9.0)],
        keywords=["pil", "9v", "batarya", "blok pil", "pp3", "battery"], sim="battery", sym="battery", footprint=None,
        refs=[REF("IEC 60086-2 primary batteries - physical and electrical specifications (6LR61)", "IEC",
                  used_for=("dimensions",), verification=CROSS),
              REF("Energizer 522 (9 V, ANSI 1604A / IEC 6LR61) product datasheet", "Energizer",
                  "https://data.energizer.com/pdfs/522.pdf", used_for=("dimensions", "terminal-spacing", "polarity"),
                  verification=CROSS)],
        dim_source="standard-outline", dim_verification=CROSS, pin_verification=CROSS,
        body=dict(heightMax=48.5, widthMax=26.5, depthMax=17.5, snapSpacing=12.7, snapSpacingRange=[12.45, 12.95]),
        notes_tr=["Azami ölçüler (48,5 × 26,5 × 17,5 mm), çıtçıt merkez aralığı (12,45–12,95 mm) ve kutup biçimleri "
                  "(küçük yuvarlak erkek çıtçıt = artı, büyük altıgen/sekizgen dişi çıtçıt = eksi) kaynaklarla çapraz "
                  "doğrulanmıştır."],
    ),
    component(
        91, "battery-coin-cr2032", "power", "BT", "Düğme Pil (CR2032, 3 V)", "Coin-Cell Battery (CR2032, 3 V)",
        "20 mm çapında, 3,2 mm kalınlığında 3 V lityum düğme pil. Yazılı düz yüz ve yan kenar artı, karşı "
        "yüzdeki küçük kapak eksi kutuptur.",
        build=("power.coin_cell", dict()), pins=polar_pins("supply"),
        variant=dict(manufacturer="generic", partNumber="CR2032", package="Düğme pil 20 × 3,2 mm"),
        mounting=mount("free", hosts=["workbench", "battery-holder"], snap="free", rotation_step=0,
                       notes_tr="Düğme pil yuvasına artı yüz üstte kalacak şekilde takılır."),
        params=_cell_params(3.0, 0.225, 15.0) + [p_rating("nominalVoltage", "Anma gerilimi", "Nominal voltage", "V", 3.0)],
        keywords=["pil", "düğme pil", "cr2032", "lityum", "coin cell"], sim="battery", sym="battery-cell", footprint=None,
        refs=[REF("IEC 60086-2 primary batteries - physical and electrical specifications (CR2032)", "IEC",
                  used_for=("dimensions", "polarity"), verification=CROSS)],
        dim_source="standard-outline", dim_verification=CROSS, pin_verification=CROSS,
        body=dict(diameter=20.0, height=3.2),
    ),
    component(
        92, "battery-holder-2aa", "power", "BT", "İkili AA Pil Yuvası (Kablolu)", "Two-AA Battery Holder (with Leads)",
        "İki AA pili yan yana ve seri bağlı tutan açık pil yuvası; kırmızı (+) ve siyah (−) kablo uçludur. "
        "Dolu iken yaklaşık 3 V verir. Piller ayrı bileşenlerdir.",
        build=("power.battery_holder_2aa", dict()),
        pins=[P("pos", "+", "+", "power-out", tr="Artı çıkış (kırmızı kablo)", en="Positive output (red lead)", polarity="positive"),
              P("link", "L", "LINK", "passive", tr="Piller arası seri köprü", en="Series link between cells"),
              P("neg", "-", "-", "power-out", tr="Eksi çıkış (siyah kablo)", en="Negative output (black lead)", polarity="negative")],
        variant=dict(manufacturer="generic", partNumber="2 × AA açık pil yuvası, 150 mm kablolu", package="2×AA yan yana"),
        mounting=mount("free", hosts=["workbench"], snap="free", rotation_step=0,
                       notes_tr="Kalaylı kablo uçları breadboard güç hatlarına takılabilir."),
        params=[p_char("cellCount", "Pil sayısı", "Cell count", "count", 2, source=GENERIC),
                EP("contactResistance", "Kontak direnci (model)", "Contact resistance (model)", "ohm", 0.05, 0.0, 2.0)],
        keywords=["pil yuvası", "pil yatağı", "battery holder", "aa", "güç"], sim="battery-holder-2-series", sym="battery-holder-2",
        footprint=None,
        refs=[REF("2 x AA battery holder with wire leads - generic outline", "generic", used_for=("dimensions",))],
        pin_verification="by-construction", body=dict(length=57.8, width=31.4, height=15.6),
        notes_tr=["Kablo uçları (PART__lead_pos, PART__lead_neg) bağımsız konumlandırılan ayrı düğümlerdir; "
                  "PART__lead_preview yalnızca önizlemedir.",
                  "Her pil yuvası attachPoints içinde 'battery-slot-aa' olarak verilir; yön vektörü pilin artı ucunu gösterir.",
                  "pos pini: kırmızı kablo ucu + 1. pilin artı kontağı; link: 1. pilin eksi ve 2. pilin artı kontağı; "
                  "neg: siyah kablo ucu + 2. pilin eksi kontağı."],
    ),
    component(
        93, "power-supply-lab", "power", "PS", "Ayarlı Laboratuvar DC Güç Kaynağı", "Adjustable Laboratory DC Power Supply",
        "Tek kanallı, sabit gerilim / sabit akım modlu ayarlı masaüstü güç kaynağı (0–30 V, 0–5 A sınıfı). "
        "19 mm aralıklı üç adet 4 mm bağlama direği: − (siyah), GND (yeşil), + (kırmızı).",
        build=("power.lab_psu", dict()),
        pins=[P("pos", "+", "+", "power-out", tr="Artı çıkış (+)", en="Positive output (+)", polarity="positive"),
              P("neg", "-", "-", "power-out", tr="Eksi çıkış (−)", en="Negative output (−)", polarity="negative"),
              P("gnd", "GND", "GND", "ground", tr="Şasi / koruma toprağı", en="Chassis / protective earth")],
        variant=dict(manufacturer="generic", partNumber="0–30 V / 0–5 A tek kanallı doğrusal/anahtarlamalı kaynak",
                     package="Masaüstü 110 × 156 × 260 mm"),
        mounting=mount("free", hosts=["workbench"], snap="free", rotation_step=90,
                       notes_tr="Çıkış uçları yalıtılmıştır (yüzer); GND direği şasi toprağıdır."),
        params=[EP("voltage", "Çıkış gerilimi ayarı", "Output voltage setting", "V", 5.0, 0.0, 30.0),
                EP("currentLimit", "Akım sınırı ayarı", "Current limit setting", "A", 1.0, 0.0, 5.0),
                EP("outputEnabled", "Çıkış açık", "Output enabled", None, False, value_type="boolean"),
                p_rating("maxVoltage", "Azami çıkış gerilimi", "Maximum output voltage", "V", 30.0, source=GENERIC),
                p_rating("maxCurrent", "Azami çıkış akımı", "Maximum output current", "A", 5.0, source=GENERIC)],
        keywords=["güç kaynağı", "power supply", "ayarlı", "laboratuvar", "dc kaynak", "psu"], sim="source-dc-cv-cc",
        sym="power-supply-dc", footprint=None,
        refs=[REF("Bench DC power supply - generic single-channel 30 V / 5 A class", "generic", used_for=("dimensions",)),
              REF("4 mm binding posts on 19 mm (0.75 inch) centres - industry practice", "generic",
                  used_for=("connector-spacing",), verification=CROSS)],
        pin_verification="by-construction", body=dict(width=110.0, height=156.0, depth=260.0, bindingPostSpacing=19.0),
        notes_tr=["Belirli bir markanın kopyası değildir; ölçüler bu sınıftaki cihazlar için nominaldir.",
                  "Gösterge (PART__screen) 0..1 UV'lidir; düğmeler (PART__knob_voltage, PART__knob_current) ve çıkış "
                  "düğmesi (PART__button_output) hareketli düğümlerdir."],
    ),
]
