"""Connector vocabulary and mating rules for physical connection points (pure Python).

``direction`` of a connection point is the outward unit vector along which it mates:
* male contacts: the anchor sits at the base of the mating length and ``direction`` points to the tip;
* female contacts: the anchor sits in the opening and ``direction`` points out of the opening.
Two points mate when their types are compatible, their positions coincide and their directions are
opposite (male tip direction = minus female outward direction).
"""
from __future__ import annotations

# id: (gender, Turkish name, English name, mates-with, external)
_TYPES = {
    "tht-lead": ("male", "Delikten geçen bacak", "Through-hole lead",
                 ["breadboard-tie-point", "header-socket-2.54", "pcb-through-hole"], False),
    "ic-lead": ("male", "Entegre bacağı", "IC lead",
                ["breadboard-tie-point", "ic-socket", "pcb-through-hole"], False),
    "header-pin-0.64": ("male", "0,64 mm kare başlık pini", "0.64 mm square header pin",
                        ["breadboard-tie-point", "header-socket-2.54", "dupont-female", "pcb-through-hole"], False),
    "dupont-male": ("male", "Atlama kablosu erkek ucu", "Jumper wire male end",
                    ["breadboard-tie-point", "header-socket-2.54", "dupont-female"], False),
    "dupont-female": ("female", "Atlama kablosu dişi ucu", "Jumper wire female end",
                      ["header-pin-0.64", "dupont-male"], False),
    "header-socket-2.54": ("female", "2,54 mm dişi başlık yuvası", "2.54 mm header socket",
                           ["header-pin-0.64", "dupont-male", "tht-lead", "wire-end"], False),
    "breadboard-tie-point": ("female", "Breadboard bağlantı noktası", "Breadboard tie point",
                             ["tht-lead", "ic-lead", "header-pin-0.64", "dupont-male", "wire-end"], False),
    "smd-pad": ("surface", "SMD lehim ucu", "SMD termination", ["pcb-smd-land"], False),
    "solder-lug": ("surface", "Lehim kulağı / bıçak uç", "Solder lug / blade terminal",
                   ["wire-end", "alligator-clip"], False),
    "wire-end": ("male", "Soyulmuş kablo ucu", "Stripped wire end",
                 ["breadboard-tie-point", "header-socket-2.54", "screw-terminal", "solder-lug", "binding-post-4mm"], False),
    "mounting-tab": ("surface", "Metal montaj sekmesi", "Metal mounting tab", ["alligator-clip"], False),
    "battery-terminal": ("surface", "Pil kutup yüzeyi", "Battery terminal face",
                         ["battery-holder-contact", "alligator-clip"], False),
    "battery-holder-contact": ("surface", "Pil yuvası kontağı", "Battery holder contact", ["battery-terminal"], False),
    "battery-snap-9v": ("surface", "9 V çıtçıt kutup", "9 V snap terminal",
                        ["battery-snap-clip-9v", "alligator-clip"], False),
    "binding-post-4mm": ("female", "4 mm bağlama direği", "4 mm binding post",
                         ["banana-plug-4mm", "wire-end", "alligator-clip"], False),
    "jst-ph-header-2.0": ("male", "JST PH 2,0 mm kart konnektörü", "JST PH 2.0 mm board header",
                          ["jst-ph-plug-2.0"], False),
    # mating parts that are not part of this library (declared so that references stay valid)
    "pcb-through-hole": ("female", "PCB kaplamalı delik", "PCB plated through hole", [], True),
    "pcb-smd-land": ("surface", "PCB SMD lehim adası", "PCB SMD land", [], True),
    "ic-socket": ("female", "Entegre soketi", "IC socket", [], True),
    "alligator-clip": ("clamp", "Krokodil kıskaç", "Alligator clip", [], True),
    "banana-plug-4mm": ("male", "4 mm banana fiş", "4 mm banana plug", [], True),
    "battery-snap-clip-9v": ("surface", "9 V pil başlığı", "9 V battery snap clip", [], True),
    "screw-terminal": ("female", "Vidalı klemens", "Screw terminal", [], True),
    "jst-ph-plug-2.0": ("female", "JST PH 2,0 mm fiş", "JST PH 2.0 mm plug", [], True),
}


def connector_types():
    """Symmetric mating table as a JSON-serialisable document."""
    mates = {identifier: set(entry[3]) for identifier, entry in _TYPES.items()}
    for identifier, partners in list(mates.items()):
        for partner in partners:
            mates[partner].add(identifier)
    types = []
    for identifier, (gender, tr, en, _partners, external) in _TYPES.items():
        types.append({
            "id": identifier, "gender": gender, "names": {"tr": tr, "en": en},
            "matesWith": sorted(mates[identifier]), "providedByLibrary": not external,
        })
    return {
        "schemaVersion": "1.0.0",
        "directionConvention": "outward unit vector; mating requires opposite directions",
        "advisoryFit": {"breadboard-tie-point": {"acceptedLeadDiameterMm": [0.4, 0.7],
                                                 "note": "0.64 mm square header pins are accepted in practice"}},
        "types": types,
    }


def is_known(identifier):
    return identifier in _TYPES


def female_like(identifier):
    return _TYPES[identifier][0] == "female"
