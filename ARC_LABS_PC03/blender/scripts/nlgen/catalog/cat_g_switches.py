"""Category G - switches and relays (8 component types)."""
from __future__ import annotations

from ..spec import EP, FP, P, REF, component, mount, p_char, p_rating, two_pins

READ = "datasheet-read"
CROSS = "web-crosscheck"
KNOWLEDGE = "engineering-knowledge"
GENERIC = "generic-default"


def _flag(param_id, tr, en, default=False):
    return EP(param_id, tr, en, None, default, value_type="boolean")


COMPONENTS = [
    component(
        81, "button-tactile-6mm", "switch-relay", "SW", "Anlık Basmalı Buton (6 × 6 mm)", "Momentary Push Button (6 × 6 mm)",
        "6 × 6 mm dokunmatik (tact) anahtar, yükseklik 4,3 mm. Dört bacağın 1–2 ve 3–4 çiftleri gövde içinde "
        "sürekli bağlıdır; butona basıldığında iki çift birbirine bağlanır.",
        build=("electromech.tact_button", dict()),
        pins=[P("p1", "1", "1", "passive", tr="Uç 1 (A tarafı)", en="Terminal 1 (side A)"),
              P("p2", "2", "2", "passive", tr="Uç 2 (A tarafı)", en="Terminal 2 (side A)"),
              P("p3", "3", "3", "passive", tr="Uç 3 (B tarafı)", en="Terminal 3 (side B)"),
              P("p4", "4", "4", "passive", tr="Uç 4 (B tarafı)", en="Terminal 4 (side B)")],
        internal=[["p1", "p2"], ["p3", "p4"]],
        variant=dict(manufacturer="Omron", partNumber="B3F-1000", package="6 × 6 mm THT tact switch"),
        mounting=mount("tht", breadboard=True, pitch=5.08, row_spacing=7.62, straddle=True,
                       notes_tr="Orta kanalın üzerine yerleştirilir; kanalın aynı tarafındaki iki bacak butonun "
                                "iki ayrı ucudur, karşılıklı bacaklar ise sürekli bağlıdır."),
        params=[_flag("pressed", "Basılı", "Pressed"),
                EP("contactResistance", "Kontak direnci (model)", "Contact resistance (model)", "ohm", 0.1, 0.0, 10.0),
                p_rating("maxCurrent", "Azami anahtarlama akımı", "Maximum switching current", "A", 0.05),
                p_rating("maxVoltage", "Azami anahtarlama gerilimi (DC)", "Maximum switching voltage (DC)", "V", 24.0),
                p_char("operatingForce", "Çalıştırma kuvveti", "Operating force", "N", 0.98, source=GENERIC,
                       note_tr="Yaklaşık 100 gf; katalogdan doğrulanmalıdır.")],
        keywords=["buton", "tuş", "push button", "tact", "anlık", "düğme"], sim="switch-spst-momentary", sym="push-button",
        footprint=FP("SW_PUSH_6mm", "Button_Switch_THT"),
        refs=[REF("B3F tactile switch data sheet: dimensions, terminal arrangement / internal connections (B3F-1000)",
                  "Omron", "https://omronfs.omron.com/en_US/ecb/products/pdf/en-b3f.pdf",
                  used_for=("pinout", "dimensions", "ratings"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(body=[6.0, 6.0], height=4.3, datasheetTerminalPattern=[6.5, 4.5], modelledTerminalPattern=[7.62, 5.08]),
        notes_tr=["Üretici kart deseni 6,5 × 4,5 mm'dir; model, bacakların breadboard'a takıldığında aldığı "
                  "7,62 × 5,08 mm biçimiyle (bükülmüş bacaklar) oluşturulmuştur."],
    ),
    component(
        82, "switch-toggle-spdt", "switch-relay", "SW", "SPDT Mandallı Anahtar (Toggle)", "SPDT Toggle Switch",
        "Tek kutuplu çift konumlu minyatür mandallı anahtar. Gövde 13,2 × 7,9 mm, uç aralığı 4,7 mm, M6 "
        "dişli burç; orta uç ortak uçtur.",
        build=("electromech.toggle_switch", dict()),
        pins=[P("p1", "1", "1", "passive", tr="Uç 1", en="Throw 1"),
              P("p2", "2", "COM", "passive", tr="Ortak uç", en="Common"),
              P("p3", "3", "3", "passive", tr="Uç 3", en="Throw 3")],
        variant=dict(manufacturer="generic", partNumber="MTS-102", package="Minyatür toggle, lehim kulaklı"),
        mounting=mount("panel", hosts=["panel", "workbench"], snap="free", rotation_step=0,
                       notes_tr="6 mm panel deliğine burç somunuyla bağlanır; uçlara kablo lehimlenir."),
        params=[EP("position", "Kol konumu", "Lever position", None, "1", value_type="enum", options=["1", "3"],
                   note_tr="Ortak ucun bağlı olduğu uç numarası."),
                p_rating("maxCurrent", "Azami akım (125 VAC)", "Maximum current (125 VAC)", "A", 6.0, source=GENERIC),
                p_rating("maxVoltage", "Azami gerilim (AC)", "Maximum voltage (AC)", "V", 250.0, source=GENERIC)],
        keywords=["anahtar", "toggle", "mandallı", "spdt", "şalter"], sim="switch-spdt", sym="switch-spdt",
        footprint=None,
        refs=[REF("MTS-102 miniature toggle switch specification", "generic", used_for=("dimensions", "pinout"),
                  verification=CROSS)],
        dim_source="manufacturer-datasheet", dim_verification=CROSS, pin_verification="by-construction",
        body=dict(length=13.2, width=7.9, height=9.4, terminalPitch=4.7, bushing="M6 x 0.75"),
        notes_tr=["Mekanik yapı gereği kol, bağlı olan ucun tersi yöne yatıktır; modelde kol yönü yalnızca görseldir "
                  "ve 'position' parametresi elektriksel durumu belirler."],
    ),
    component(
        83, "switch-slide-spdt", "switch-relay", "SW", "Sürgülü Anahtar (SPDT)", "Slide Switch (SPDT)",
        "Tek kutuplu çift konumlu minyatür sürgülü anahtar. Metal gövde 8,6 × 3,6 × 3,5 mm, üç bacak; orta "
        "bacak ortak uçtur.",
        build=("electromech.slide_switch", dict()),
        pins=[P("p1", "1", "1", "passive", tr="Uç 1", en="Throw 1"),
              P("p2", "2", "COM", "passive", tr="Ortak uç", en="Common"),
              P("p3", "3", "3", "passive", tr="Uç 3", en="Throw 3")],
        variant=dict(manufacturer="generic", partNumber="SS12D00G3", package="SS12D00, 3 pin THT"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="Üç bacak ardışık üç ayrı şeride takılır."),
        params=[EP("position", "Sürgü konumu", "Slider position", None, "1", value_type="enum", options=["1", "3"],
                   note_tr="Ortak ucun bağlı olduğu uç numarası."),
                p_rating("maxCurrent", "Azami akım", "Maximum current", "A", 0.3, source=GENERIC),
                p_rating("maxVoltage", "Azami gerilim (DC)", "Maximum voltage (DC)", "V", 50.0, source=GENERIC)],
        keywords=["sürgülü", "slide", "anahtar", "spdt"], sim="switch-spdt", sym="switch-spdt",
        footprint=FP("SW_Slide_SPDT_SS12D00_P2.54mm", None),
        refs=[REF("SS12D00 slide switch specification", "generic", used_for=("dimensions", "pinout"), verification=CROSS)],
        dim_source="manufacturer-datasheet", dim_verification=CROSS, pin_verification="by-construction",
        body=dict(length=8.6, width=3.6, height=3.5, actuatorHeight=3.0, pinPitch=2.54),
        notes_tr=["Bacak aralığı kaynaklarda 2,5–2,54 mm olarak verilir; model 2,54 mm kullanır."],
    ),
    component(
        84, "switch-dip-4", "switch-relay", "SW", "DIP Anahtar (4'lü)", "DIP Switch (4-Position)",
        "Dört bağımsız aç-kapa anahtarı içeren DIP anahtar. Bacak aralığı 2,54 mm, sıra aralığı 7,62 mm; "
        "k numaralı anahtar k ile (9 − k) numaralı bacakları bağlar.",
        build=("electromech.dip_switch", dict(positions=4)),
        pins=[P(f"p{k}", str(k), str(k), "passive", tr=f"Anahtar {k if k <= 4 else 9 - k} ucu {'A' if k <= 4 else 'B'}",
                en=f"Switch {k if k <= 4 else 9 - k} terminal {'A' if k <= 4 else 'B'}") for k in range(1, 9)],
        variant=dict(manufacturer="generic", partNumber="DS-04 (4 konumlu DIP anahtar)", package="DIP-8, W7.62mm"),
        mounting=mount("tht", breadboard=True, pitch=2.54, row_spacing=7.62, straddle=True,
                       notes_tr="Orta kanalın üzerine yerleştirilir; her anahtarın iki ucu kanalın iki yanında kalır."),
        params=[_flag(f"switch{k}", f"Anahtar {k} kapalı (ON)", f"Switch {k} closed (ON)") for k in range(1, 5)]
               + [p_rating("maxCurrent", "Azami anahtarlama akımı", "Maximum switching current", "A", 0.025, source=GENERIC),
                  p_rating("maxVoltage", "Azami gerilim (DC)", "Maximum voltage (DC)", "V", 24.0, source=GENERIC)],
        keywords=["dip switch", "dip anahtar", "ayar", "konfigürasyon"], sim="switch-dip-4", sym="switch-dip-4",
        footprint=FP("SW_DIP_SPSTx04_Slide_9.78x12.34mm_W7.62mm_P2.54mm", "Button_Switch_THT"),
        refs=[REF("4-position DIP switch, 2.54 mm pitch - generic outline", "generic", used_for=("dimensions", "pinout"))],
        pin_verification="by-construction", body=dict(length=11.8, width=9.9, height=5.6),
    ),
    component(
        85, "encoder-rotary-ec11", "switch-relay", "SW", "Döner Kodlayıcı (Enkoder, Butonlu)", "Rotary Encoder (with Push Switch)",
        "Mekanik artımlı döner kodlayıcı, mile basılarak çalışan butonlu. Bir yanda A, C (ortak), B uçları; "
        "karşı yanda iki buton ucu bulunur. Tur başına 24 kademe; gövde 12,5 × 13,4 × 6,5 mm, mil boyu 15 mm.",
        build=("electromech.rotary_encoder", dict(shaft_len=15.0)),
        pins=[P("a", "A", "A", "passive", tr="A kanalı", en="Channel A"),
              P("c", "C", "C", "passive", tr="Ortak uç (C)", en="Common (C)"),
              P("b", "B", "B", "passive", tr="B kanalı", en="Channel B"),
              P("s1", "1", "S1", "passive", tr="Buton ucu 1", en="Switch terminal 1"),
              P("s2", "2", "S2", "passive", tr="Buton ucu 2", en="Switch terminal 2")],
        variant=dict(manufacturer="Bourns", partNumber="PEC11R-4215F-S0024", package="PEC11R-4xxxF-Sxxxx, dikey THT"),
        mounting=mount("tht", breadboard=False, pitch=2.5, row_spacing=14.5, hosts=["pcb", "panel"],
                       notes_tr="Uç aralığı 2,5 mm ve montaj tırnakları nedeniyle breadboard'a doğrudan oturmaz."),
        params=[EP("angle", "Mil açısı", "Shaft angle", "deg", 0.0, 0.0, 360.0),
                _flag("pressed", "Mile basılı", "Shaft pressed"),
                p_char("pulsesPerRevolution", "Tur başına darbe", "Pulses per revolution", "count", 24),
                p_char("detents", "Tur başına kademe", "Detents per revolution", "count", 24),
                p_rating("maxCurrent", "Azami kontak akımı", "Maximum contact current", "A", 0.01)],
        keywords=["enkoder", "encoder", "döner", "kodlayıcı", "rotary"], sim="encoder-quadrature-switch", sym="rotary-encoder-switch",
        footprint=FP("RotaryEncoder_Alps_EC11E-Switch_Vertical_H20mm", "Rotary_Encoder"),
        refs=[REF("PEC11R series - 12 mm incremental encoder", "Bourns",
                  "https://www.bourns.com/docs/product-datasheets/PEC11R.pdf",
                  used_for=("pinout", "dimensions", "ratings"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(width=12.5, depth=13.4, height=6.5, shaftDiameter=6.0, shaftLength=15.0, terminalRowSpacing=14.5,
                  encoderRowFromAxis=7.5, switchRowFromAxis=7.0, lugSpacing=13.2),
        notes_tr=["Uç yerleşimi Bourns çiziminden okunmuştur: mil tarafından bakışta bir kenarda soldan A, C (ortak), "
                  "B (A–B arası 5,0 mm); karşı kenarda 1 ve 2 numaralı buton uçları (1, A'nın karşısındadır). "
                  "Kodlayıcı sırası mil ekseninden 7,5 mm, buton sırası 7,0 mm uzaktadır."],
    ),
    component(
        86, "switch-reed", "switch-relay", "SW", "Reed Anahtar (Manyetik)", "Reed Switch",
        "Cam tüp içinde iki ferromanyetik dil içeren, mıknatıs yaklaştığında kapanan normalde açık anahtar. "
        "Cam gövde yaklaşık 14 × 2,2 mm.",
        build=("leaded.axial", dict(body_len=14.0, body_dia=2.2, lead_dia=0.5, pitch=20.32, style="reed", standoff=0.4)),
        pins=two_pins(),
        variant=dict(manufacturer="generic", partNumber="14 mm cam reed anahtar (N.A.)", package="Reed D2.2mm L14mm"),
        mounting=mount("tht", breadboard=True, pitch=20.32, notes_tr="Kutupsuzdur; cam gövde kırılgandır."),
        params=[_flag("magnetPresent", "Mıknatıs yakın (ortam girdisi)", "Magnet present (environment input)"),
                EP("contactResistance", "Kontak direnci (model)", "Contact resistance (model)", "ohm", 0.1, 0.0, 10.0),
                p_rating("maxCurrent", "Azami anahtarlama akımı", "Maximum switching current", "A", 0.5, source=GENERIC),
                p_rating("maxVoltage", "Azami anahtarlama gerilimi", "Maximum switching voltage", "V", 100.0, source=GENERIC),
                p_rating("maxPower", "Azami anahtarlama gücü", "Maximum switching power", "W", 10.0, source=GENERIC)],
        keywords=["reed", "manyetik", "mıknatıs", "anahtar", "dil kontak"], sim="switch-reed", sym="reed-switch",
        footprint=None,
        refs=[REF("Glass reed switch, 14 mm - generic outline", "generic", used_for=("dimensions",))],
        pin_verification="by-construction", body=dict(glassLength=14.0, glassDiameter=2.2, leadDiameter=0.5),
    ),
    component(
        87, "relay-spdt-5v", "switch-relay", "K", "SPDT Elektromanyetik Röle (5 V)", "SPDT Electromagnetic Relay (5 V)",
        "5 V bobinli, tek kutuplu çift konumlu güç rölesi. Gövde 19,0 × 15,5 × 15,3 mm; beş bacak: iki bobin ucu, "
        "ortak (COM), normalde açık (NO) ve normalde kapalı (NC).",
        build=("electromech.relay", dict()),
        pins=[P("com", "COM", "COM", "passive", tr="Ortak kontak", en="Common contact"),
              P("coil1", "A1", "A1", "passive", tr="Bobin ucu 1", en="Coil terminal 1"),
              P("coil2", "A2", "A2", "passive", tr="Bobin ucu 2", en="Coil terminal 2"),
              P("no", "NO", "NO", "passive", tr="Normalde açık kontak", en="Normally open contact"),
              P("nc", "NC", "NC", "passive", tr="Normalde kapalı kontak", en="Normally closed contact")],
        variant=dict(manufacturer="Songle", partNumber="SRD-05VDC-SL-C", package="SRD (T73), 5 pin THT"),
        mounting=mount("tht", breadboard=False, pitch=None, hosts=["pcb"],
                       notes_tr="Bacak dizilimi 2,54 mm ızgaraya uymaz; baskı devre kartında veya röle modülünde kullanılır."),
        params=[EP("coilVoltage", "Bobin gerilimi", "Coil voltage", "V", 5.0, 0.0, 6.5),
                p_char("coilResistance", "Bobin direnci", "Coil resistance", "ohm", 69.4,
                       note_tr="0,36 W (L) bobin, 5 V: 69,4 Ω ± %10."),
                EP("pickupVoltage", "Çekme gerilimi (model)", "Pick-up voltage (model)", "V", 3.75, 1.0, 5.0),
                EP("dropoutVoltage", "Bırakma gerilimi (model)", "Drop-out voltage (model)", "V", 0.5, 0.1, 3.0),
                p_rating("contactCurrent", "Kontak akımı", "Contact current", "A", 10.0),
                p_rating("contactVoltageAc", "Kontak gerilimi (AC)", "Contact voltage (AC)", "V", 250.0)],
        keywords=["röle", "relay", "spdt", "bobin", "anahtarlama"], sim="relay-spdt", sym="relay-spdt",
        footprint=FP("Relay_SPDT_SANYOU_SRD_Series_Form_C", "Relay_THT"),
        refs=[REF("SRD (T73) series subminiature high power relay", "Songle Relay",
                  "https://www.songlerelay.com/upload/8670/srd-t73-relay-290486.pdf",
                  used_for=("dimensions", "terminal-layout", "contact-functions", "ratings"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(length=19.0, width=15.5, height=15.3, maximumSize=[19.2, 15.5, 15.8], holeDiameter=1.3,
                  pinLayout="COM orta eksende; bobin uçları 2,0 mm içeride, aralarında 12,0 mm; NO/NC bobin "
                            "uçlarından 12,2 mm ötede, aralarında 12,0 mm ve o uçtaki gövde yüzünden 3,4 mm içeride"),
        notes_tr=["Bacak yerleşimi ve kontak işlevleri üretici veri sayfasındaki alttan görünüş çizimlerinden "
                  "okunmuştur. Üstten bakışta COM solda iken uzak uçtaki iki bacaktan size yakın olanı NO, uzak "
                  "olanı NC'dir (alttan görünüşün ayna görüntüsü).",
                  "Üretici bacakları numaralandırmaz; A1/A2 bobin adları bu kütüphanenin adlandırmasıdır ve bobin "
                  "kutupsuzdur."],
    ),
    component(
        88, "switch-rocker-spst", "switch-relay", "SW", "SPST Işıksız Rocker Anahtar", "SPST Rocker Switch",
        "Panele geçmeli tek kutuplu aç-kapa rocker anahtar. Çerçeve 21 × 15 mm, panel açıklığı yaklaşık "
        "19 × 13 mm; iki adet 4,8 mm bıçak uç.",
        build=("electromech.rocker_switch", dict()), pins=two_pins("p1", "p2"),
        variant=dict(manufacturer="generic", partNumber="KCD1-101", package="KCD1, 2 pin geçmeli"),
        mounting=mount("panel", hosts=["panel", "workbench"], snap="free", rotation_step=0,
                       notes_tr="19 × 13 mm panel açıklığına geçer; uçlara faston veya lehim ile bağlanır."),
        params=[_flag("closed", "Kapalı (I konumu)", "Closed (I position)"),
                p_rating("maxCurrent", "Azami akım (250 VAC)", "Maximum current (250 VAC)", "A", 6.0, source=GENERIC),
                p_rating("maxVoltage", "Azami gerilim (AC)", "Maximum voltage (AC)", "V", 250.0, source=GENERIC)],
        keywords=["rocker", "anahtar", "aç kapa", "spst", "güç anahtarı"], sim="switch-spst", sym="switch-spst",
        footprint=None,
        refs=[REF("KCD1-101 rocker switch specification", "generic", used_for=("dimensions",))],
        dim_source="manufacturer-datasheet", dim_verification=KNOWLEDGE, pin_verification="by-construction",
        body=dict(bezel=[21.0, 15.0], panelCutout=[19.0, 13.0], depthBelowPanel=12.5),
    ),
]
