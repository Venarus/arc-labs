"""Category B - diodes and transistors (15 component types)."""
from __future__ import annotations

from nlgen.materials import M

from ..spec import EP, FP, P, REF, component, mount, p_char, p_rating, polar_pins

KNOWLEDGE = "engineering-knowledge"
READ = "datasheet-read"
CROSS = "web-crosscheck"
BAND_NOTE = "Gövdedeki bant katot (K) ucunu gösterir; modelde katot +X tarafındadır."
THICK_LEAD = ("Bacak çapı 0,8 mm'dir; breadboard üreticisinin önerdiği 0,4–0,7 mm aralığının üzerindedir, "
              "takılabilir ancak kontakları zorlayabilir.")
TO92_NOTE = ("Bacaklar breadboard için 2,54 mm aralığa açılmış olarak modellenmiştir (gövde çıkışında 1,27 mm). "
             "Pin 1, düz yüz size bakarken soldadır.")
TO220_NOTE = "Pin 1, yazılı ön yüz size bakarken soldadır. Metal sekme orta bacağa bağlıdır."


def _diode(n, comp_id, tr, en, desc, build, part, package, footprint, refs, params, sim_hint, sym="diode",
           notes=(), pitch=10.16, dim_verification=KNOWLEDGE, keywords=()):
    return component(
        n, comp_id, "semiconductor", "D", tr, en, desc, build=build, pins=polar_pins("diode"),
        variant=dict(manufacturer=refs[0]["publisher"], partNumber=part, package=package),
        mounting=mount("tht", breadboard=True, pitch=pitch,
                       notes_tr="Kutupludur; iki bacak farklı şeritlere takılmalıdır."),
        params=params, keywords=["diyot", "diode"] + list(keywords), sim="diode", sym=sym,
        footprint=footprint, refs=refs, dim_source="standard-outline", dim_verification=dim_verification,
        pin_verification="by-construction", notes_tr=[BAND_NOTE] + list(notes), sim_hint=sim_hint,
    )


def _vf(default, low=0.1, high=3.0):
    return EP("forwardVoltage", "İleri gerilim (model)", "Forward voltage (model)", "V", default, low, high)


COMPONENTS = [
    _diode(
        16, "diode-rectifier-1n4007", "Doğrultucu Diyot (1N4007)", "Rectifier Diode (1N4007)",
        "1 A, 1000 V genel amaçlı silikon doğrultucu diyot. DO-41 kılıf; gümüş renkli bant katodu gösterir.",
        ("leaded.axial", dict(pins=("anode", "cathode"), body_len=5.0, body_dia=2.7, lead_dia=0.8, pitch=10.16,
                               style="epoxy", band=M.INK_SILVER)),
        "1N4007", "DO-41", FP("D_DO-41_SOD81_P10.16mm_Horizontal", "Diode_THT"),
        [REF("1N4001 - 1N4007 axial lead standard recovery rectifiers", "onsemi",
             "https://www.onsemi.com/pdf/datasheet/1n4001-d.pdf", used_for=("ratings", "package"))],
        [_vf(0.7), p_rating("maxForwardCurrent", "Azami ileri akım (ortalama)", "Average forward current", "A", 1.0),
         p_rating("peakReverseVoltage", "Azami ters gerilim", "Peak repetitive reverse voltage", "V", 1000.0)],
        "1N4007", notes=[THICK_LEAD], keywords=["doğrultucu", "rectifier", "1n4007"],
    ),
    _diode(
        17, "diode-signal-1n4148", "Küçük Sinyal Diyodu (1N4148)", "Small-Signal Diode (1N4148)",
        "Hızlı anahtarlama yapan küçük sinyal diyodu. Cam DO-35 kılıf; siyah bant katodu gösterir.",
        ("leaded.axial", dict(pins=("anode", "cathode"), body_len=3.9, body_dia=1.85, lead_dia=0.5, pitch=7.62,
                               style="glass", band=M.INK_BLACK)),
        "1N4148", "DO-35", FP("D_DO-35_SOD27_P7.62mm_Horizontal", "Diode_THT"),
        [REF("1N4148 small signal fast switching diode", "Vishay", "https://www.vishay.com/docs/81857/1n4148.pdf",
             used_for=("ratings", "package"))],
        [_vf(0.65), p_rating("maxForwardCurrent", "Azami sürekli ileri akım", "Continuous forward current", "A", 0.3),
         p_rating("peakReverseVoltage", "Azami ters gerilim", "Repetitive peak reverse voltage", "V", 100.0),
         p_char("reverseRecoveryTime", "Ters toparlanma süresi", "Reverse recovery time", "s", 4e-9)],
        "1N4148", pitch=7.62, keywords=["sinyal", "1n4148", "anahtarlama"],
    ),
    _diode(
        18, "diode-schottky-1n5819", "Schottky Diyot (1N5819)", "Schottky Diode (1N5819)",
        "1 A, 40 V düşük ileri gerilimli Schottky bariyer diyodu. DO-41 kılıf; bant katodu gösterir.",
        ("leaded.axial", dict(pins=("anode", "cathode"), body_len=5.0, body_dia=2.7, lead_dia=0.8, pitch=10.16,
                               style="epoxy", band=M.INK_WHITE, body_mat=M.GREY_DARK)),
        "1N5819", "DO-41", FP("D_DO-41_SOD81_P10.16mm_Horizontal", "Diode_THT"),
        [REF("1N5817, 1N5818, 1N5819 axial lead Schottky rectifiers", "onsemi",
             "https://www.onsemi.com/pdf/datasheet/1n5817-d.pdf", used_for=("ratings", "package"))],
        [_vf(0.35), p_rating("maxForwardCurrent", "Azami ileri akım (ortalama)", "Average forward current", "A", 1.0),
         p_rating("peakReverseVoltage", "Azami ters gerilim", "Peak repetitive reverse voltage", "V", 40.0)],
        "1N5819", sym="diode-schottky", notes=[THICK_LEAD], keywords=["schottky", "1n5819", "şotki"],
    ),
    _diode(
        19, "diode-zener-1n4733a", "Zener Diyot (1N4733A, 5,1 V)", "Zener Diode (1N4733A, 5.1 V)",
        "5,1 V, 1 W zener gerilim regülatör diyodu. Cam DO-41 kılıf; siyah bant katodu gösterir. Ters "
        "kutuplamada zener geriliminde iletir.",
        ("leaded.axial", dict(pins=("anode", "cathode"), body_len=4.2, body_dia=2.6, lead_dia=0.8, pitch=10.16,
                               style="glass", band=M.INK_BLACK)),
        "1N4733A", "DO-41 (cam)", FP("D_DO-41_SOD81_P10.16mm_Horizontal", "Diode_THT"),
        [REF("1N4728A to 1N4764A Zener diodes", "Vishay", "https://www.vishay.com",
             used_for=("ratings", "package"))],
        [EP("zenerVoltage", "Zener gerilimi", "Zener voltage", "V", 5.1, 2.4, 100.0), _vf(0.9),
         p_rating("powerRating", "Güç sınırı", "Power dissipation", "W", 1.0),
         p_char("testCurrent", "Test akımı (Izt)", "Test current (Izt)", "A", 0.049)],
        "1N4733A", sym="diode-zener", notes=[THICK_LEAD], keywords=["zener", "1n4733", "regülatör"],
    ),
    _diode(
        20, "diode-tvs-p6ke6v8a", "TVS Diyot (P6KE6.8A)", "TVS Diode (P6KE6.8A)",
        "600 W tepe güçlü tek yönlü geçici gerilim bastırıcı diyot. DO-15 kılıf; bant katodu gösterir.",
        ("leaded.axial", dict(pins=("anode", "cathode"), body_len=7.0, body_dia=3.3, lead_dia=0.8, pitch=12.7,
                               style="epoxy", band=M.INK_SILVER)),
        "P6KE6.8A", "DO-15 (DO-204AC)", FP("D_DO-15_P12.70mm_Horizontal", "Diode_THT"),
        [REF("P6KE series TRANSZORB transient voltage suppressors", "Vishay", "https://www.vishay.com",
             used_for=("ratings", "package"))],
        [EP("breakdownVoltage", "Kırılma gerilimi", "Breakdown voltage", "V", 6.8, 5.0, 600.0),
         p_rating("standoffVoltage", "Çalışma (stand-off) gerilimi", "Stand-off voltage", "V", 5.8),
         p_rating("peakPulsePower", "Tepe darbe gücü (10/1000 µs)", "Peak pulse power (10/1000 µs)", "W", 600.0)],
        "P6KE6.8A", sym="diode-tvs", pitch=12.7, notes=[THICK_LEAD], keywords=["tvs", "transil", "koruma", "p6ke"],
    ),
    component(
        21, "photodiode-bpw34", "semiconductor", "D", "Fotodiyot (BPW34)", "Photodiode (BPW34)",
        "Görünür ve yakın kızılötesi ışığa duyarlı silikon PIN fotodiyot. Şeffaf düz gövde 4,5 × 4,0 × 2,0 mm, "
        "bacaklar gövdenin iki kısa kenarından çıkar; bacak aralığı 5,1 mm, duyarlı alan 3 × 3 mm.",
        build=("leaded.photodiode", dict(pins=("anode", "cathode"))),
        pins=polar_pins("diode"),
        variant=dict(manufacturer="Vishay", partNumber="BPW34", package="BPW34 düz kılıf"),
        mounting=mount("tht", breadboard=True, pitch=5.08,
                       notes_tr="Genellikle ters kutuplamada (fotoiletken kip) kullanılır."),
        params=[EP("illuminance", "Aydınlık şiddeti (ortam)", "Illuminance (environment)", "lux", 500.0, 0.0, 100000.0),
                p_char("sensitivity", "Kısa devre akımı (1 klx)", "Short-circuit current at 1 klx", "A", 70e-6),
                p_rating("reverseVoltage", "Azami ters gerilim", "Reverse voltage", "V", 60.0)],
        keywords=["fotodiyot", "photodiode", "ışık", "bpw34", "optik"],
        sim="photodiode", sym="photodiode", footprint=FP("BPW34_P5.08mm", None),
        refs=[REF("BPW34, BPW34S silicon PIN photodiode (doc. 81521, Rev. 2.1)", "Vishay",
                  "https://www.vishay.com/docs/81521/bpw34.pdf", document="81521",
                  used_for=("dimensions", "cathode-marking", "ratings"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(length=4.5, width=4.0, height=2.0, flange=[4.65, 4.3], leadSpacing=5.1, overallHeight=5.5,
                  sensitiveArea=[3.0, 3.0], catalogueSize=[5.4, 4.3, 3.2]),
        notes_tr=["Katot, gövdeye yakın yerinde küçük bir çıkıntı bulunan bacaktır (üretici çizimindeki 'cathode "
                  "marking'); modelde +X tarafındadır. Üstten görünüşte A ve C harfleri karşılıklı iki bacağı gösterir.",
                  "Üretici özetindeki 5,4 × 4,3 × 3,2 mm değeri bacaklar dahil dış ölçüdür; gövde ölçüleri kılıf "
                  "çiziminden alınmıştır. Gövde oturma düzlemine dayanır, bacaklar 3,5 mm aşağı uzanır."],
        sim_hint="BPW34",
    ),
    component(
        22, "bridge-rectifier-db107", "semiconductor", "BR", "Köprü Doğrultucu (DB107)", "Bridge Rectifier (DB107)",
        "1 A, 1000 V tek fazlı köprü doğrultucu, DIP-4 (DB-1) kılıf. İki AC girişi ve +/− DC çıkışı vardır.",
        build=("ic_packages.dip", dict(n=4, body_len=8.3, body_w=6.4, body_h=3.3, pitch=5.15, marking=("DB107",),
                                        notch=False, dot=False, pin_ids=["pos", "neg", "ac2", "ac1"],
                                        top_labels=[(-2.9, -2.2, "+", 1.1), (2.9, -2.2, "-", 1.1),
                                                    (2.9, 2.2, "~", 1.1), (-2.9, 2.2, "~", 1.1)])),
        pins=[P("pos", "+", "+", "power-out", tr="DC çıkış (+)", en="DC output (+)", polarity="positive"),
              P("neg", "-", "-", "power-out", tr="DC çıkış (−)", en="DC output (−)", polarity="negative"),
              P("ac2", "~", "AC2", "passive", tr="AC giriş 2", en="AC input 2"),
              P("ac1", "~", "AC1", "passive", tr="AC giriş 1", en="AC input 1")],
        variant=dict(manufacturer="Diodes Incorporated (ve eşdeğerleri)", partNumber="DB107", package="DB-1 (DIP-4)"),
        mounting=mount("tht", breadboard=False, pitch=5.15, row_spacing=7.62, hosts=["pcb"],
                       notes_tr="Sıra içi bacak aralığı 5,15 mm'dir; 2,54 mm ızgaraya tam oturmaz."),
        params=[EP("forwardVoltage", "Diyot başına ileri gerilim (model)", "Forward voltage per diode (model)", "V", 1.0, 0.3, 1.5),
                p_rating("maxForwardCurrent", "Azami çıkış akımı", "Average rectified output current", "A", 1.0),
                p_rating("peakReverseVoltage", "Azami ters gerilim", "Peak repetitive reverse voltage", "V", 1000.0)],
        keywords=["köprü", "doğrultucu", "bridge", "rectifier", "db107"],
        sim="diode-bridge", sym="diode-bridge", footprint=FP("Diode_Bridge_DIP-4_W7.62mm_P5.08mm", "Diode_THT"),
        refs=[REF("DB101 - DB107 1.0A glass passivated bridge rectifier (DS21211 Rev. 5-3)", "Diodes Incorporated",
                  "https://www.diodes.com/assets/Datasheets/products_inactive_data/ds21211_R5.pdf", document="DS21211",
                  used_for=("dimensions", "terminal-arrangement", "ratings"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(length=8.3, width=6.4, height=3.3, pinPitch=5.15, rowSpacing=7.62,
                  datasheetLimits=dict(bodyWidth=[6.10, 6.60], bodyLengthMax=9.40, bodyHeightMax=3.30, leadSpan=[8.13, 9.40])),
        notes_tr=["Uç yerleşimi üretici kılıf çiziminden okunmuştur: üstten bakışta iki AC (~) ucu bir sırada, + ve − "
                  "uçları karşı sıradadır; AC sırası uzakta iken + solda, − sağdadır. Kutup simgeleri gövdeye "
                  "basılıdır; kılıfta yön çentiği yoktur."],
    ),
]


TO92_READ_NOTE = ("Pin numaraları ve işlevleri üretici veri sayfasındaki kılıf çiziminden okunmuştur; gövde ölçüleri "
                  "TO-92 kılıf tablosunun sınırları içindedir (genişlik 4,45–5,20 mm, yükseklik 4,32–5,33 mm, derinlik "
                  "3,18–4,19 mm) ve 2,54 mm aralıklı bacak biçimi aynı çizimdeki 'bent lead' seçeneğidir.")


def _to92(n, comp_id, tr, en, desc, pins, pin_ids, marking, part, publisher, url, params, sim, sym,
          pin_verification, prefix="Q", sim_hint=None, keywords=(), title=None, dim_verification=CROSS):
    notes = [TO92_NOTE] + ([TO92_READ_NOTE] if pin_verification == READ else [])
    return component(
        n, comp_id, "semiconductor", prefix, tr, en, desc,
        build=("leaded.to92", dict(pins=pin_ids, marking=marking)), pins=pins,
        variant=dict(manufacturer=publisher, partNumber=part, package="TO-92 (TO-226AA)"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="Üç bacak ardışık üç ayrı şeride takılır."),
        params=params, keywords=["transistör", "transistor", "to-92"] + list(keywords), sim=sim, sym=sym,
        footprint=FP("TO-92_Inline_Wide", "Package_TO_SOT_THT"),
        refs=[REF(title or f"{part} datasheet", publisher, url, used_for=("pinout", "ratings", "package"),
                  verification=pin_verification if pin_verification in (CROSS, READ) else KNOWLEDGE)],
        dim_source="standard-outline", dim_verification=dim_verification, pin_verification=pin_verification,
        body=dict(width=4.7, depth=3.6, height=4.8, datasheetLimits=dict(width=[4.45, 5.20], height=[4.32, 5.33],
                                                                           depth=[3.18, 4.19])),
        notes_tr=notes, sim_hint=sim_hint or part,
    )


def _to220(n, comp_id, tr, en, desc, pins, pin_ids, marking, part, publisher, url, params, sim, sym,
           pin_verification, prefix="Q", keywords=()):
    return component(
        n, comp_id, "semiconductor", prefix, tr, en, desc,
        build=("leaded.to220", dict(pins=pin_ids, marking=marking)), pins=pins,
        variant=dict(manufacturer=publisher, partNumber=part, package="TO-220AB"),
        mounting=mount("tht", breadboard=True, pitch=2.54,
                       notes_tr="Üç bacak ardışık üç ayrı şeride takılır; yüksek akımda soğutucu gerekir."),
        params=params, keywords=["to-220"] + list(keywords), sim=sim, sym=sym,
        footprint=FP("TO-220-3_Vertical", "Package_TO_SOT_THT"),
        refs=[REF(f"{part} datasheet", publisher, url, used_for=("pinout", "ratings", "package"),
                  verification=pin_verification if pin_verification == CROSS else KNOWLEDGE)],
        dim_source="standard-outline", dim_verification=KNOWLEDGE, pin_verification=pin_verification,
        body=dict(width=10.0, depth=4.5, height=15.6, leadPitch=2.54), notes_tr=[TO220_NOTE], sim_hint=part,
    )


BJT_PINS = [P("e", "1", "E", "passive", tr="Emiter", en="Emitter"),
            P("b", "2", "B", "input", tr="Beyz", en="Base"),
            P("c", "3", "C", "passive", tr="Kolektör", en="Collector")]
MOSFET_PINS = [P("g", "1", "G", "input", tr="Kapı (Gate)", en="Gate"),
               P("d", "2", "D", "passive", tr="Akaç (Drain)", en="Drain"),
               P("s", "3", "S", "passive", tr="Kaynak (Source)", en="Source")]

COMPONENTS += [
    _to92(23, "transistor-npn-2n3904", "NPN Transistör (2N3904)", "NPN Bipolar Transistor (2N3904)",
          "Genel amaçlı NPN küçük sinyal transistörü, TO-92 kılıf. Bacak sırası (düz yüz önde): E, B, C.",
          BJT_PINS, ("e", "b", "c"), ("2N", "3904"), "2N3904", "onsemi",
          "https://www.onsemi.com/pdf/datasheet/2n3903-d.pdf",
          [EP("beta", "Akım kazancı (hFE)", "Current gain (hFE)", "ratio", 150.0, 20.0, 600.0),
           p_rating("vceo", "Kolektör-emiter gerilimi", "Collector-emitter voltage", "V", 40.0),
           p_rating("icMax", "Azami kolektör akımı", "Collector current", "A", 0.2),
           p_rating("powerRating", "Güç sınırı", "Power dissipation", "W", 0.625)],
          "bjt-npn", "bjt-npn", READ, keywords=["npn", "bjt", "2n3904"], dim_verification=READ,
          title="2N3903, 2N3904 general purpose transistors, NPN silicon (2N3903/D, Rev. 9) - TO-92 case 29 style 1"),
    _to92(24, "transistor-pnp-2n3906", "PNP Transistör (2N3906)", "PNP Bipolar Transistor (2N3906)",
          "Genel amaçlı PNP küçük sinyal transistörü, TO-92 kılıf. Bacak sırası (düz yüz önde): E, B, C.",
          BJT_PINS, ("e", "b", "c"), ("2N", "3906"), "2N3906", "onsemi",
          "https://www.onsemi.com/pdf/datasheet/2n3906-d.pdf",
          [EP("beta", "Akım kazancı (hFE)", "Current gain (hFE)", "ratio", 150.0, 20.0, 600.0),
           p_rating("vceo", "Kolektör-emiter gerilimi", "Collector-emitter voltage", "V", -40.0),
           p_rating("icMax", "Azami kolektör akımı", "Collector current", "A", -0.2),
           p_rating("powerRating", "Güç sınırı", "Power dissipation", "W", 0.625)],
          "bjt-pnp", "bjt-pnp", READ, keywords=["pnp", "bjt", "2n3906"], dim_verification=READ,
          title="2N3906 general purpose transistors, PNP silicon (2N3906/D, Rev. 4) - TO-92 case 29 style 1"),
    _to220(25, "mosfet-n-irlz44n", "N-Kanal MOSFET (IRLZ44N)", "N-Channel MOSFET (IRLZ44N)",
           "Mantık seviyesinde sürülebilen 55 V N-kanal güç MOSFET'i, TO-220AB kılıf. Bacak sırası: G, D, S.",
           MOSFET_PINS, ("g", "d", "s"), ("IRLZ44N",), "IRLZ44N", "Infineon (International Rectifier)",
           "https://www.infineon.com",
           [EP("thresholdVoltage", "Eşik gerilimi (model)", "Threshold voltage (model)", "V", 1.5, 1.0, 2.0),
            p_rating("vdss", "Akaç-kaynak gerilimi", "Drain-source voltage", "V", 55.0),
            p_rating("idMax", "Azami sürekli akaç akımı (25 °C)", "Continuous drain current (25 °C)", "A", 47.0),
            p_char("rdsOn", "İletim direnci (Vgs = 10 V)", "On-resistance (Vgs = 10 V)", "ohm", 0.022)],
           "mosfet-n", "mosfet-n", CROSS, keywords=["mosfet", "n-kanal", "irlz44n", "transistör"]),
    _to220(26, "mosfet-p-irf9540n", "P-Kanal MOSFET (IRF9540N)", "P-Channel MOSFET (IRF9540N)",
           "−100 V P-kanal güç MOSFET'i, TO-220AB kılıf. Bacak sırası: G, D, S.",
           MOSFET_PINS, ("g", "d", "s"), ("IRF9540N",), "IRF9540N", "Infineon (International Rectifier)",
           "https://www.infineon.com",
           [EP("thresholdVoltage", "Eşik gerilimi (model)", "Threshold voltage (model)", "V", -3.0, -4.0, -2.0),
            p_rating("vdss", "Akaç-kaynak gerilimi", "Drain-source voltage", "V", -100.0),
            p_rating("idMax", "Azami sürekli akaç akımı (25 °C)", "Continuous drain current (25 °C)", "A", -23.0),
            p_char("rdsOn", "İletim direnci (Vgs = −10 V)", "On-resistance (Vgs = −10 V)", "ohm", 0.117)],
           "mosfet-p", "mosfet-p", CROSS, keywords=["mosfet", "p-kanal", "irf9540n", "transistör"]),
    _to92(27, "jfet-n-2n5457", "N-Kanal JFET (2N5457)", "N-Channel JFET (2N5457)",
          "Genel amaçlı N-kanal eklem alan etkili transistör, TO-92 kılıf. Bacak sırası (düz yüz önde): D, S, G.",
          [P("d", "1", "D", "passive", tr="Akaç (Drain)", en="Drain"),
           P("s", "2", "S", "passive", tr="Kaynak (Source)", en="Source"),
           P("g", "3", "G", "input", tr="Kapı (Gate)", en="Gate")],
          ("d", "s", "g"), ("2N", "5457"), "2N5457", "onsemi", "https://www.onsemi.com/pdf/datasheet/2n5457-d.pdf",
          [EP("idss", "Doyma akaç akımı (IDSS)", "Zero-gate-voltage drain current (IDSS)", "A", 3e-3, 1e-3, 5e-3),
           EP("pinchOffVoltage", "Kısılma gerilimi (VGS(off))", "Gate-source cutoff voltage", "V", -2.0, -6.0, -0.5),
           p_rating("vds", "Akaç-kaynak gerilimi", "Drain-source voltage", "V", 25.0)],
          "jfet-n", "jfet-n", READ, keywords=["jfet", "fet", "2n5457"], dim_verification=READ,
          title="2N5457, 2N5458 JFETs, general purpose N-channel depletion (2N5457/D, Rev. 6) - TO-92 case 29 style 5"),
    _to220(28, "scr-bt151", "Tristör (SCR, BT151-500R)", "SCR Thyristor (BT151-500R)",
           "500 V, 12 A tristör (SCR), TO-220AB kılıf. Bacak sırası: K (katot), A (anot), G (kapı).",
           [P("k", "1", "K", "passive", tr="Katot", en="Cathode", polarity="cathode"),
            P("a", "2", "A", "passive", tr="Anot", en="Anode", polarity="anode"),
            P("g", "3", "G", "input", tr="Kapı (Gate)", en="Gate")],
           ("k", "a", "g"), ("BT151", "500R"), "BT151-500R", "WeEn Semiconductors (NXP)", "https://www.ween-semi.com",
           [EP("gateTriggerCurrent", "Kapı tetikleme akımı (model)", "Gate trigger current (model)", "A", 2e-3, 1e-4, 15e-3),
            EP("holdingCurrent", "Tutma akımı (model)", "Holding current (model)", "A", 7e-3, 1e-3, 20e-3),
            p_rating("vdrm", "Tekrarlı tepe kapama gerilimi", "Repetitive peak off-state voltage", "V", 500.0),
            p_rating("itRms", "Azami etkin akım", "RMS on-state current", "A", 12.0)],
           "scr", "scr", CROSS, prefix="Q", keywords=["tristör", "scr", "thyristor", "bt151"]),
    _to220(29, "triac-bt136", "Triyak (BT136-600E)", "TRIAC (BT136-600E)",
           "600 V, 4 A hassas kapılı triyak, TO-220AB kılıf. Bacak sırası: MT1, MT2, G.",
           [P("mt1", "1", "MT1", "passive", tr="Ana uç 1 (MT1)", en="Main terminal 1"),
            P("mt2", "2", "MT2", "passive", tr="Ana uç 2 (MT2)", en="Main terminal 2"),
            P("g", "3", "G", "input", tr="Kapı (Gate)", en="Gate")],
           ("mt1", "mt2", "g"), ("BT136", "600E"), "BT136-600E", "WeEn Semiconductors (NXP)", "https://www.ween-semi.com",
           [EP("gateTriggerCurrent", "Kapı tetikleme akımı (model)", "Gate trigger current (model)", "A", 5e-3, 1e-3, 25e-3),
            EP("holdingCurrent", "Tutma akımı (model)", "Holding current (model)", "A", 10e-3, 1e-3, 30e-3),
            p_rating("vdrm", "Tekrarlı tepe kapama gerilimi", "Repetitive peak off-state voltage", "V", 600.0),
            p_rating("itRms", "Azami etkin akım", "RMS on-state current", "A", 4.0)],
           "triac", "triac", CROSS, prefix="Q", keywords=["triyak", "triac", "ac anahtar", "bt136"]),
    component(
        30, "optocoupler-pc817", "semiconductor", "U", "Optokuplör (PC817)", "Optocoupler (PC817)",
        "Kızılötesi LED ve fototransistörden oluşan tek kanallı optik yalıtıcı, DIP-4 kılıf. "
        "Pinler: 1 anot, 2 katot, 3 emiter, 4 kolektör.",
        build=("ic_packages.dip", dict(n=4, body_len=4.58, body_w=6.5, body_h=3.5, marking=("PC817",),
                                        notch=False, dot=True, text_height=0.95)),
        pins=[P("p1", "1", "A", "passive", tr="LED anot", en="LED anode", polarity="anode"),
              P("p2", "2", "K", "passive", tr="LED katot", en="LED cathode", polarity="cathode"),
              P("p3", "3", "E", "passive", tr="Emiter", en="Emitter"),
              P("p4", "4", "C", "passive", tr="Kolektör", en="Collector")],
        variant=dict(manufacturer="Sharp", partNumber="PC817X", package="DIP-4"),
        mounting=mount("tht", breadboard=True, pitch=2.54, row_spacing=7.62, straddle=True,
                       notes_tr="Orta kanalın üzerine yerleştirilir; giriş ve çıkış tarafları kanalın iki yanında kalır."),
        params=[EP("ctr", "Akım aktarım oranı (CTR)", "Current transfer ratio", "percent", 100.0, 50.0, 600.0),
                EP("forwardVoltage", "LED ileri gerilimi (model)", "LED forward voltage (model)", "V", 1.2, 0.9, 1.5),
                p_rating("ifMax", "Azami LED akımı", "Forward current", "A", 0.05),
                p_rating("vceo", "Kolektör-emiter gerilimi", "Collector-emitter voltage", "V", 80.0, source="generic-default",
                         note_tr="Alt tipe göre 35–80 V; katalogdan doğrulanmalıdır."),
                p_rating("isolationVoltage", "Yalıtım gerilimi (etkin)", "Isolation voltage (rms)", "V", 5000.0)],
        keywords=["optokuplör", "optocoupler", "yalıtım", "pc817", "optik"],
        sim="optocoupler", sym="optocoupler", footprint=FP("DIP-4_W7.62mm", "Package_DIP"),
        refs=[REF("PC817XxNSZ1B series photocoupler (sheet OP18002EN, 15 Jan 2018): internal connection diagram, outline",
                  "Sharp", "https://global.sharp/products/device/lineup/data/pdf/datasheet/pc817xnnsz_e.pdf",
                  used_for=("pinout", "dimensions"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(length=4.58, width=6.5, height=3.5, rowSpacing=7.62,
                  datasheetValues=dict(length="4.60 ± 0.35", width="6.5 ± 0.5", height="3.5 ± 0.5",
                                       rowSpacing="7.62 ± 0.30", pitch="2.54 ± 0.25")),
        notes_tr=["Pinler (1 anot, 2 katot, 3 emiter, 4 kolektör), anot işaretinin pin 1 köşesinde olması ve kılıf "
                  "ölçüleri Sharp veri sayfasındaki iç bağlantı şeması ile dış ölçü çiziminden okunmuştur."],
        sim_hint="PC817",
    ),
]
