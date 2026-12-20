"""Declarative component specification helpers (pure Python, no Blender dependency).

A component spec is a plain dict created with :func:`component`. The same spec drives geometry
generation (through ``build``), metadata, the catalog and the validators, so identifiers cannot drift.
"""
from __future__ import annotations

SCHEMA_VERSION = "1.0.0"
GENERATOR_VERSION = "1.0.0"
RESEARCH_DATE = "2026-12-02"

# id: (order, Turkish name, English name, required number of component types)
CATEGORIES = {
    "passive": (1, "Pasif Bileşenler", "Passive Components", 15),
    "semiconductor": (2, "Diyotlar ve Transistörler", "Diodes and Transistors", 15),
    "integrated-circuit": (3, "Entegre Devreler", "Integrated Circuits", 15),
    "development-board": (4, "Geliştirme Kartları", "Development Boards", 10),
    "sensor": (5, "Sensörler", "Sensors", 15),
    "output": (6, "Çıkış Bileşenleri", "Output Components", 10),
    "switch-relay": (7, "Anahtarlar ve Röleler", "Switches and Relays", 8),
    "power": (8, "Güç Bileşenleri", "Power Components", 5),
    "prototyping": (9, "Prototipleme ve Bağlantılar", "Prototyping and Connections", 7),
    "instrument": (10, "Ölçü Aletleri", "Measurement Instruments", 3),
}

REFERENCE_VERIFICATION_LEVELS = ("datasheet-read", "web-crosscheck", "engineering-knowledge")
PIN_VERIFICATION_LEVELS = ("datasheet-read", "web-crosscheck", "by-construction", "engineering-knowledge",
                           "requires-validation")
DIMENSION_VERIFICATION_LEVELS = ("datasheet-read", "web-crosscheck", "engineering-knowledge", "nominal-generic")

PIN_TYPES = (
    "passive", "input", "output", "bidirectional", "power-in", "power-out", "ground",
    "open-collector", "open-drain", "analog-in", "analog-out", "no-connect",
)

UNIT_SYMBOLS = {
    "ohm": "Ω", "F": "F", "H": "H", "V": "V", "A": "A", "W": "W", "Hz": "Hz", "s": "s",
    "degC": "°C", "K": "K", "percent": "%", "ratio": "", "lux": "lx", "m": "m", "Pa": "Pa",
    "deg": "°", "Ah": "Ah", "C": "C", "ppm/K": "ppm/K", "V/V": "V/V", "V/degC": "V/°C",
    "N.m": "N·m", "rpm": "rpm", "bit": "bit", "count": "", "kg": "kg", "dB": "dB", "T": "T",
    "percentRH": "%RH", "m/s2": "m/s²", "deg/s": "°/s", "steps": "steps", "V/s": "V/s",
    "m/s": "m/s", "g": "g", "lm": "lm", "cd": "cd", "px": "px", "N": "N",
}


def P(pin_id, number, name, etype="passive", tr=None, en=None, polarity=None, functions=None,
      note_tr=None):
    """Electrical pin definition. ``pin_id`` is the stable identifier shared with all other modules."""
    if etype not in PIN_TYPES:
        raise ValueError(f"unknown pin type {etype!r} for pin {pin_id!r}")
    return {
        "id": str(pin_id), "number": str(number), "name": name, "electricalType": etype,
        "displayName": {"tr": tr or name, "en": en or name},
        "polarity": polarity, "functions": list(functions or []), "noteTr": note_tr,
    }


def EP(param_id, tr, en, unit, default, minimum=None, maximum=None, kind="configurable",
       source="generic-default", options=None, value_type="number", note_tr=None):
    """Electrical parameter. ``kind``: configurable | rating | characteristic.

    ``source``: generic-default (user editable starting value) or manufacturer-spec (taken from
    the cited datasheet of the selected variant)."""
    if unit is not None and unit not in UNIT_SYMBOLS:
        raise ValueError(f"unknown unit {unit!r} for parameter {param_id!r}")
    return {
        "id": param_id, "name": {"tr": tr, "en": en}, "unit": unit,
        "unitSymbol": UNIT_SYMBOLS.get(unit, "") if unit else "",
        "valueType": value_type, "default": default, "min": minimum, "max": maximum,
        "options": options, "kind": kind, "source": source, "editable": kind == "configurable",
        "noteTr": note_tr,
    }


def REF(title, publisher, url=None, document=None, used_for=("pinout", "dimensions"),
        verification="engineering-knowledge", accessed=None):
    """Technical reference. ``verification``:

    * ``datasheet-read`` - the cited document itself was opened on RESEARCH_DATE and the relevant
      table or drawing was read directly (the strongest level used in this library).
    * ``web-crosscheck`` - the listed facts were cross-checked on RESEARCH_DATE through a web
      research query that cited this publisher's document.
    * ``engineering-knowledge`` - compiled from the cited document by engineering knowledge and NOT
      independently re-read in this session; requires independent validation.
    """
    if verification not in REFERENCE_VERIFICATION_LEVELS:
        raise ValueError(f"unknown reference verification {verification!r} for {title!r}")
    return {
        "title": title, "publisher": publisher, "url": url, "document": document,
        "usedFor": list(used_for), "verification": verification, "accessed": accessed or RESEARCH_DATE,
        "redistributed": False,
    }


def mount(kind, breadboard=False, pitch=None, row_spacing=None, hosts=None, straddle=False,
          rotation_step=90, snap=None, notes_tr=None):
    """Mounting and placement rules.

    ``kind``: tht | smd | module | board | panel | free | base.
    ``hosts``: surfaces that may carry the component (breadboard, pcb, workbench, panel)."""
    if hosts is None:
        hosts = ["breadboard", "pcb"] if breadboard else ["pcb"]
    return {
        "type": kind, "breadboardCompatible": bool(breadboard), "pinPitchMm": pitch,
        "rowSpacingMm": row_spacing,
        "placement": {
            "hosts": list(hosts),
            "snap": snap or ("breadboard-grid" if breadboard else "free"),
            "rotationStepDeg": rotation_step,
            "straddlesCentreChannel": bool(straddle),
            "notesTr": notes_tr,
        },
    }


def component(n, id, cat, prefix, tr, en, desc, build, pins, variant, mounting, params=(),
              keywords=(), sim=None, sym=None, footprint=None, refs=(), dim_source="generic-nominal",
              dim_verification="nominal-generic", pin_verification="engineering-knowledge",
              internal=(), body=None, notes_tr=(), group="component", instancing=False,
              sim_hint=None):
    """Create a component specification.

    ``pin_verification``: datasheet-read | web-crosscheck | engineering-knowledge |
    requires-validation | by-construction (the pin map is defined by this library, e.g. breadboards
    and passives).
    ``dim_verification``: datasheet-read | web-crosscheck | engineering-knowledge | nominal-generic.
    """
    if pin_verification not in PIN_VERIFICATION_LEVELS:
        raise ValueError(f"unknown pin verification {pin_verification!r} for {id!r}")
    if dim_verification not in DIMENSION_VERIFICATION_LEVELS:
        raise ValueError(f"unknown dimension verification {dim_verification!r} for {id!r}")
    if cat not in CATEGORIES and group == "component":
        raise ValueError(f"unknown category {cat!r}")
    return {
        "typeNumber": n, "id": id, "category": cat, "referencePrefix": prefix,
        "names": {"tr": tr, "en": en}, "descriptionTr": desc, "keywords": list(keywords),
        "build": build, "pins": list(pins), "internalConnections": [list(group_) for group_ in internal],
        "variant": dict(variant), "mounting": mounting, "parameters": list(params),
        "simulationRef": sim, "symbolRef": sym, "footprint": footprint, "references": list(refs),
        "dimensionSource": dim_source, "dimensionVerification": dim_verification,
        "pinVerification": pin_verification, "nominalBodyMm": body, "notesTr": list(notes_tr),
        "group": group, "instancing": bool(instancing), "simulationHint": sim_hint,
    }


def two_pins(first="1", second="2", etype="passive"):
    return [P(first, "1", "1", etype, tr="Uç 1", en="Terminal 1"),
            P(second, "2", "2", etype, tr="Uç 2", en="Terminal 2")]


def polar_pins(kind="diode"):
    """Standard anode/cathode or +/- pin pairs."""
    if kind == "diode":
        return [P("anode", "A", "A", "passive", tr="Anot", en="Anode", polarity="anode"),
                P("cathode", "K", "K", "passive", tr="Katot", en="Cathode", polarity="cathode")]
    return [P("pos", "+", "+", "passive", tr="Artı (+)", en="Positive (+)", polarity="positive"),
            P("neg", "-", "-", "passive", tr="Eksi (−)", en="Negative (−)", polarity="negative")]


def FP(name, library=None):
    """PCB footprint reference: a stable NOTREDA name plus the closest KiCad library equivalent.

    Footprints are references only; none has been verified against a land-pattern drawing here."""
    return {"name": name, "kicad": f"{library}:{name}" if library else None}


# Frequently used parameters -------------------------------------------------------------------
def p_resistance(default=1000.0, minimum=0.1, maximum=1.0e7):
    return EP("resistance", "Direnç", "Resistance", "ohm", default, minimum, maximum)


def p_tolerance(default=5.0):
    return EP("tolerance", "Tolerans", "Tolerance", "percent", default, 0.05, 20.0)


def p_capacitance(default, minimum=1e-12, maximum=1e-2):
    return EP("capacitance", "Kapasite", "Capacitance", "F", default, minimum, maximum)


def p_inductance(default, minimum=1e-9, maximum=1.0):
    return EP("inductance", "Endüktans", "Inductance", "H", default, minimum, maximum)


def p_rating(param_id, tr, en, unit, value, source="manufacturer-spec", note_tr=None):
    return EP(param_id, tr, en, unit, value, kind="rating", source=source, note_tr=note_tr)


def p_char(param_id, tr, en, unit, value, source="manufacturer-spec", note_tr=None):
    return EP(param_id, tr, en, unit, value, kind="characteristic", source=source, note_tr=note_tr)


def ic_pins(entries):
    """Numbered IC pins from (name, type[, Turkish name[, English name]]) tuples; ids are p1..pN."""
    pins = []
    for number, entry in enumerate(entries, start=1):
        name, etype = entry[0], entry[1]
        tr = entry[2] if len(entry) > 2 else None
        en = entry[3] if len(entry) > 3 else None
        pins.append(P(f"p{number}", str(number), name, etype, tr=tr, en=en))
    return pins


VCC_TR = "Besleme (+)"
GND_TR = "Toprak (GND)"
