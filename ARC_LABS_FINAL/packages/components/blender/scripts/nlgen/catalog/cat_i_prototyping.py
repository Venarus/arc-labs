"""Category I - prototyping and connections (7 component types) plus stand-alone jumper ends."""
from __future__ import annotations

from templates.prototyping import breadboard_layout

from ..spec import EP, P, REF, component, mount

WIRE_COLOURS = ["#c22b2e", "#151515", "#e2c21f", "#2e8f4a", "#2463c4", "#e2731d", "#eceae4",
                "#6b4423", "#7a3fa0", "#8b8d90"]


def _breadboard_pins(rows, rails, rail_groups, rail_first):
    points, _rail_x, _row_x = breadboard_layout(rows, rails, rail_groups, rail_first)
    pins, seen = [], set()
    for point in points:
        pin_id = point["pin"]
        if pin_id in seen:
            continue
        seen.add(pin_id)
        if pin_id.startswith("rail_"):
            top = pin_id[5] == "t"
            sign = "+" if pin_id.endswith("p") else "−"
            pins.append(P(pin_id, f"{'T' if top else 'B'}{sign}", f"{'Top' if top else 'Bottom'} rail {sign}",
                          "passive", tr=f"{'Üst' if top else 'Alt'} güç hattı ({sign})",
                          en=f"{'Top' if top else 'Bottom'} power rail ({sign})",
                          note_tr="Kutup işareti yalnızca baskıdır; hat elektriksel olarak nötr bir iletkendir."))
        else:
            row = int(pin_id[1:3])
            letters = "a–e" if pin_id.endswith("ae") else "f–j"
            pins.append(P(pin_id, f"{row}{letters[0]}", f"{row} {letters}", "passive",
                          tr=f"Satır {row}, {letters} şeridi", en=f"Row {row}, strip {letters}"))
    return pins


BREADBOARD_PARAMS = [
    EP("contactCurrent", "Kontak akım sınırı", "Contact current rating", "A", 2.0, kind="rating",
       source="manufacturer-spec"),
    EP("ratedVoltage", "Anma gerilimi", "Rated voltage", "V", 36.0, kind="rating", source="manufacturer-spec"),
    EP("contactResistance", "Kontak direnci (model)", "Contact resistance (model)", "ohm", 0.0, 0.0, 1.0,
       note_tr="Benzetim için ayarlanabilir genel varsayılan; üretici verisi değildir."),
    EP("stripCapacitance", "Komşu şerit kapasitesi (model)", "Adjacent strip capacitance (model)", "F",
       2e-12, 0.0, 2e-11, note_tr="Tipik parazitik değer; ayarlanabilir genel varsayılan."),
]

BB_KEYWORDS = ["breadboard", "deney tahtası", "delikli tahta", "prototip", "lehimsiz"]
BB_NOTES = [
    "Her bağlantı noktası tek bir karo ağının GPU örneğidir (EXT_mesh_gpu_instancing); örnek sırası "
    "connectionPoints[].instanceIndex ile aynıdır.",
    "Elektriksel gruplar: her satırda a–e ve f–j olmak üzere iki ayrı 5'li şerit; orta kanal iki tarafı ayırır.",
]


def _breadboard(n, comp_id, tr, en, desc, rows, rails, groups, first, length, width, height, part,
                refs, notes, dim_verification, pin_verification="by-construction", hole_style="square"):
    return component(
        n, comp_id, "prototyping", "BB", tr, en, desc,
        build=("prototyping.breadboard", dict(rows=rows, rails=rails, rail_groups=groups, rail_first=first,
                                              length=length, width=width, height=height, design=part,
                                              hole_style=hole_style)),
        pins=_breadboard_pins(rows, rails, groups, first),
        variant=dict(manufacturer="BusBoard Prototype Systems", partNumber=part,
                     package=f"{rows * 10 + (groups * 5 * 4 if rails else 0)} bağlantı noktalı lehimsiz breadboard"),
        mounting=mount("base", hosts=["workbench"], snap="free",
                       notes_tr="Çalışma yüzeyine serbestçe yerleştirilir; bileşenler üst yüzeydeki "
                                "2,54 mm aralıklı deliklere takılır."),
        params=BREADBOARD_PARAMS, keywords=BB_KEYWORDS, sim="breadboard-strips", sym=None, footprint=None,
        refs=refs, dim_source="manufacturer-datasheet", dim_verification=dim_verification,
        pin_verification=pin_verification, body=dict(length=length, width=width, height=height),
        notes_tr=BB_NOTES + notes, instancing=True,
    )


COMPONENTS = [
    _breadboard(
        94, "breadboard-full-830", "Tam Boy Breadboard (830 Nokta)", "Full-Size Breadboard (830 Tie Points)",
        "63 satırlı terminal alanı (630 nokta) ve dört adet 50 noktalı kesintisiz güç hattı içeren tam boy "
        "lehimsiz breadboard. Ölçüler 165,1 × 54,6 × 8,5 mm, delik aralığı 2,54 mm.",
        63, True, 10, 3.0, 165.1, 54.6, 8.5, "BB830",
        [REF("BB830 830 tie-point solderless plug-in BreadBoard, product datasheet Rev 7 (legend and internal connection drawings)",
             "BusBoard Prototype Systems", "https://www.busboard.com/documents/datasheets/BPS-DAT-(BB830)-Datasheet.pdf",
             used_for=("dimensions", "tie-point-count", "electrical-groups", "rail-continuity", "rail-layout", "legend",
                       "current-rating", "wire-size"),
             verification="datasheet-read"),
         REF("BB400M modular solderless plug-in BreadBoard, product datasheet Rev 1 (measurement drawing)",
             "BusBoard Prototype Systems", "https://www.busboard.com/documents/datasheets/BPS-DAT-(BB400M)-Datasheet.pdf",
             used_for=("rail-row-offset",), verification="datasheet-read")],
        ["Elektriksel gruplar üreticinin iç bağlantı çiziminden okunmuştur: A–E ve F–J beşli şeritler ile tam boy "
         "kesintisiz dört güç hattı (ortadan bölünmüş değildir).",
         "Güç hattı delikleri terminal sütunlarıyla aynı 2,54 mm ızgaradadır: 3–7, 9–13, … 57–61 numaralı sütunlarda "
         "beşli on grup (çizimden okunmuştur).",
         "Her dağıtım şeridinde '+' sırası kırmızı, '−' sırası siyah çizgilidir. a sütununun yanındaki şeritte '+' "
         "dış sıradadır, j sütununun yanındaki şeritte '+' iç sıradadır (her iki şeritte a'dan j'ye doğru sıra: "
         "kırmızı çizgi, +, −, siyah çizgi).",
         "Güç hattı sıralarının terminal alanına uzaklığı (en yakın sıra 6,68 mm) aynı üreticinin BB400M ölçü "
         "çiziminden alınmıştır; BB830 veri sayfası bu ölçüyü vermez.",
         "Gerçek kartta yazılar ters yönden düz okunur (1 numaralı sütun sağda, A satırı uzakta); modelde varsayılan "
         "bakışta düz okunacak şekilde basılmıştır."],
        "datasheet-read", pin_verification="datasheet-read",
    ),
    _breadboard(
        95, "breadboard-half-400", "Yarım Boy Breadboard (400 Nokta)", "Half-Size Breadboard (400 Tie Points)",
        "30 satırlı terminal alanı (300 nokta) ve dört adet 25 noktalı kesintisiz güç hattı içeren yarım boy "
        "lehimsiz breadboard. Ölçüler 84,0 × 54,3 × 8,5 mm.",
        30, True, 5, 1.5, 84.0, 54.3, 8.5, "BB400",
        [REF("BB400M modular solderless plug-in BreadBoard, product datasheet Rev 1 (measurements and internal connection drawings)",
             "BusBoard Prototype Systems", "https://www.busboard.com/documents/datasheets/BPS-DAT-(BB400M)-Datasheet.pdf",
             used_for=("dimensions", "tie-point-count", "electrical-groups", "rail-continuity", "rail-layout",
                       "rail-row-offset", "legend", "current-rating", "wire-size"),
             verification="datasheet-read")],
        ["Elektriksel gruplar üreticinin iç bağlantı çiziminden okunmuştur: A–E ve F–J beşli şeritler ile tam boy "
         "kesintisiz dört güç hattı.",
         "Güç hattı delikleri terminal satırlarına göre yarım adım (1,27 mm) kaydırılmıştır: 1,5–5,5; 7,5–11,5; … "
         "25,5–29,5 konumlarında beşli beş grup (üreticinin çiziminden okunmuştur).",
         "Her dağıtım şeridinde '+' sırası kırmızı, '−' sırası siyah çizgilidir. a sütununun yanındaki şeritte '+' "
         "dış sıradadır, j sütununun yanındaki şeritte '+' iç sıradadır.",
         "Ölçü çizimine göre dağıtım şeridi 9,3 mm, terminal bloğu 34,54 mm genişliğindedir; en yakın güç hattı "
         "sırası dış terminal sütunundan 6,68 mm uzaktadır. Veri sayfası toplam genişliği 54,3 mm (2,10 inç) olarak "
         "verir; iki değer birbiriyle tam örtüşmez, model 54,3 mm dış ölçüyü kullanır.",
         "BB400M modülerdir: dağıtım şeritleri ve terminal bloğu birbirinden ayrılabilir; model tek parça çizilmiştir.",
         "Gerçek kartta yazılar ters yönden düz okunur (1 numaralı satır sağda, A sütunu uzakta); modelde varsayılan "
         "bakışta düz okunacak şekilde basılmıştır."],
        "datasheet-read", pin_verification="datasheet-read",
    ),
    _breadboard(
        96, "breadboard-mini-170", "Mini Breadboard (170 Nokta)", "Mini Breadboard (170 Tie Points)",
        "17 satırlı, güç hattı bulunmayan 170 noktalı mini lehimsiz breadboard. Ölçüler 45,7 × 35,6 × 9,4 mm.",
        17, False, 0, 0.0, 45.7, 35.6, 9.4, "BB170",
        [REF("BB170 plug-in solderless BreadBoards, datasheet BPS-MAR-(BB170)-001 Rev 4.00",
             "BusBoard Prototype Systems", "https://www.busboard.com/documents/datasheets/BPS-DAT-(BB170)-Datasheet.pdf",
             used_for=("dimensions", "tie-point-count", "hole-style", "current-rating", "wire-size"),
             verification="datasheet-read")],
        ["Güç hattı yoktur. Ölçüler (45,7 × 35,6 × 9,4 mm), 170 bağlantı noktası ve yuvarlak delik biçimi üretici veri "
         "sayfasından okunmuştur.",
         "Gerçek BB170 kartında baskı yoktur; satır/sütun etiketleri kullanım kolaylığı için modellenmiştir. "
         "Yan yüzlerdeki birleştirme çıkıntıları ve montaj vida delikleri modellenmemiştir."],
        "datasheet-read", hole_style="round",
    ),
]

JUMPER_PARAMS = [
    EP("color", "Kablo rengi", "Wire colour", None, WIRE_COLOURS[0], value_type="color", options=WIRE_COLOURS),
    EP("length", "Kablo uzunluğu", "Wire length", "m", 0.2, 0.05, 0.5),
    EP("resistance", "Seri direnç (model)", "Series resistance (model)", "ohm", 0.05, 0.0, 1.0,
       note_tr="Genel varsayılan; ideal iletken için 0 seçilebilir."),
    EP("maxCurrent", "Önerilen azami akım", "Recommended maximum current", "A", 1.0, kind="rating",
       source="generic-default", note_tr="Tipik 26 AWG atlama kablosu için ihtiyatlı genel değer."),
]
JUMPER_REFS = [REF("2.54 mm crimp housing and jumper lead - generic industry practice", "generic",
                   used_for=("dimensions",), verification="engineering-knowledge")]
JUMPER_NOTES = [
    "Konnektör uçları (PART__end_a, PART__end_b) ve kablo önizlemesi (PART__wire_preview) ayrı düğümlerdir.",
    "3B motor önizleme gövdesini gizleyip ATTACH__wire_a ile ATTACH__wire_b arasında kendi dinamik "
    "eğrisini üretmelidir; sabit uzunluk dayatılmaz.",
]


def _jumper(n, comp_id, tr, en, desc, ends):
    return component(
        n, comp_id, "prototyping", "W", tr, en, desc,
        build=("prototyping.jumper", dict(ends=ends, span=25.4)),
        pins=[P("a", "A", "A", "passive", tr="A ucu", en="End A"),
              P("b", "B", "B", "passive", tr="B ucu", en="End B")],
        internal=[["a", "b"]],
        variant=dict(manufacturer="generic", partNumber=f"Dupont 2.54 mm {ends[0]}-{ends[1]} jumper lead",
                     package="2,54 mm tekli krimp yuva"),
        mounting=mount("free", hosts=["breadboard", "workbench"], snap="connector",
                       rotation_step=0, notes_tr="Uçlar uyumlu bağlantı noktalarına takılır; kablo gövdesi esnektir."),
        params=JUMPER_PARAMS, keywords=["jumper", "atlama kablosu", "dupont", "kablo", "bağlantı"],
        sim="wire", sym="wire", footprint=None, refs=JUMPER_REFS,
        dim_source="generic-nominal", dim_verification="nominal-generic",
        pin_verification="by-construction", body=dict(housing=[2.5, 2.5, 14.0], wireDiameter=1.4),
        notes_tr=JUMPER_NOTES,
    )


COMPONENTS += [
    _jumper(97, "jumper-wire-mm", "Atlama Kablosu (Erkek–Erkek)", "Jumper Wire (Male–Male)",
            "İki ucu 0,64 mm kare erkek pinli 2,54 mm atlama kablosu; breadboard deliklerine ve dişi "
            "başlıklara takılır.", ("male", "male")),
    _jumper(98, "jumper-wire-ff", "Atlama Kablosu (Dişi–Dişi)", "Jumper Wire (Female–Female)",
            "İki ucu dişi krimp yuvalı 2,54 mm atlama kablosu; erkek pin başlıklarına takılır.",
            ("female", "female")),
    _jumper(99, "jumper-wire-mf", "Atlama Kablosu (Erkek–Dişi)", "Jumper Wire (Male–Female)",
            "Bir ucu erkek pinli, diğer ucu dişi yuvalı 2,54 mm atlama kablosu; modül pinlerini "
            "breadboard'a taşımak için kullanılır.", ("male", "female")),
    component(
        100, "pin-header-1x40", "prototyping", "J", "Pin Başlığı (1×40, 2,54 mm Erkek)",
        "Pin Header (1×40, 2.54 mm Male)",
        "Kırılabilir tek sıra 40 pinli erkek başlık. Pin kesiti 0,64 mm kare, eşleşme boyu 6,1 mm, "
        "lehim ucu 3,0 mm, plastik yüksekliği 2,54 mm.",
        build=("prototyping.pin_header", dict(count=40, tail=3.0)),
        pins=[P(f"p{k}", str(k), str(k), "passive", tr=f"Pin {k}", en=f"Pin {k}") for k in range(1, 41)],
        variant=dict(manufacturer="generic", partNumber="1x40 2.54 mm breakaway header",
                     package="PinHeader 1x40 P2.54mm"),
        mounting=mount("tht", breadboard=True, pitch=2.54,
                       notes_tr="Lehim ucu breadboard'a veya karta, uzun uç dişi konnektöre takılır."),
        params=[EP("contactCurrent", "Kontak akım sınırı", "Contact current rating", "A", 3.0, kind="rating",
                   source="generic-default", note_tr="Tipik 2,54 mm başlık değeri; üreticiye göre değişir.")],
        keywords=["pin header", "başlık", "konnektör", "erkek pin", "2.54"],
        sim="connector-passthrough", sym="connector-1x40",
        footprint=dict(name="PinHeader_1x40_P2.54mm_Vertical",
                       kicad="Connector_PinHeader_2.54mm:PinHeader_1x40_P2.54mm_Vertical"),
        refs=[REF("2.54 mm square-pin header - generic industry outline", "generic",
                  used_for=("dimensions",), verification="engineering-knowledge")],
        dim_source="standard-outline", dim_verification="engineering-knowledge",
        pin_verification="by-construction", body=dict(pitch=2.54, pin=0.64, mating=6.1, tail=3.0),
        notes_tr=["Her pinin iki fiziksel bağlantı noktası vardır: 'tail' (alt) ve 'top' (üst)."],
    ),
]

CONNECTOR_PARTS = [
    component(
        0, f"dupont-{gender}-end", "prototyping", "W",
        f"Atlama Kablosu Ucu ({'Erkek' if gender == 'male' else 'Dişi'})",
        f"Jumper Connector End ({'Male' if gender == 'male' else 'Female'})",
        "Dinamik kablo üreten 3B motorlar için tek başına konnektör ucu geometrisi.",
        build=("prototyping.jumper_end", dict(gender=gender)),
        pins=[P("contact", "1", "contact", "passive", tr="Kontak", en="Contact")],
        variant=dict(manufacturer="generic", partNumber=f"Dupont 2.54 mm {gender} crimp end",
                     package="2,54 mm tekli krimp yuva"),
        mounting=mount("free", hosts=["breadboard", "workbench"], snap="connector", rotation_step=0),
        params=[], keywords=["dupont", gender], sim=None, sym=None, footprint=None, refs=JUMPER_REFS,
        pin_verification="by-construction", group="connector",
    )
    for gender in ("male", "female")
]
