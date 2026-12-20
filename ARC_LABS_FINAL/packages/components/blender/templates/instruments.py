"""Bench instruments: hand-held multimeter, two-channel oscilloscope and function generator.

Generic instruments in the Arc Labs colours (charcoal case, orange accents); none is a copy of a
commercial product. Every control the user operates is its own glTF node with a pivot (selector,
knobs, buttons) and every display is a UV-mapped surface (0..1 across the window, +U right, +V up),
so the 3D engine can turn the controls and draw the readings the simulation computes.

Terminals are 4 mm sockets: the anchor sits in the opening and its direction points out of it.
"""
from __future__ import annotations

import math

from nlgen.geometry import rounded_rect
from nlgen.materials import M

from .common import DECAL

SOCKET_DEPTH = 12.0


def _socket(asm, part, pin, colour, label=None, label_offset=(0.0, 9.5), text_height=3.0, ink=None):
    """4 mm safety socket in the current frame (opening at z = 0, facing +z)."""
    part.revolve(colour, [(6.2, 0.0), (6.2, 2.2), (2.4, 2.2)], segments=20)
    part.revolve(M.BRASS, [(2.4, 2.2), (2.4, 0.3)], segments=14)
    part.disc(M.BLACK, (0.0, 0.0, 0.3), 2.4, segments=14)
    asm.pin(pin, (0.0, 0.0, 2.2), direction=(0.0, 0.0, 1.0), connector="binding-post-4mm", shape="round",
            size=(4.0,), length=SOCKET_DEPTH)
    if label:
        part.text(ink or M.INK_WHITE, label, text_height, at=(label_offset[0], label_offset[1], DECAL))


def _knob(asm, name, radius, height, parameter, limits, note, pointer=M.INK_WHITE, skirt=True, grip=False):
    """Rotary control in the current frame, turning about +z; the pointer shows +y at angle 0."""
    knob = asm.part(name, pivot=(0.0, 0.0, 0.0))
    profile = [(radius + (1.6 if skirt else 0.0), 0.0), (radius + (1.6 if skirt else 0.0), 1.6), (radius, 1.6),
               (radius * 0.9, height), (0.0, height)]
    knob.revolve(M.BLACK, profile, segments=24)
    if grip:
        knob.box2(M.GREY_DARK, (-radius * 0.2, -radius * 0.92, 1.6), (radius * 0.2, radius * 0.92, height + 2.6))
        top = height + 2.6
    else:
        top = height
    knob.box2(pointer, (-0.7, radius * 0.25, top), (0.7, radius * 0.92, top + DECAL))
    asm.movable(name, "rotary", (0.0, 0.0, 1.0), limits, parameter=parameter, note_tr=note)
    return knob


def _button(asm, name, size, colour, parameter, note, travel=1.0, height=3.0):
    """Push button in the current frame, pressed along -z."""
    button = asm.part(name, pivot=(0.0, 0.0, 0.0))
    button.box2(colour, (-size[0] / 2.0, -size[1] / 2.0, 0.0), (size[0] / 2.0, size[1] / 2.0, height))
    asm.movable(name, "push", (0.0, 0.0, -1.0), (0.0, travel), parameter=parameter, note_tr=note)
    return button


def _screen(asm, part, center, window, bezel=4.0, z=0.0, material=None):
    """Display window: a bezel on the panel and the UV-mapped screen surface as its own node."""
    half_w, half_h = window[0] / 2.0 + bezel, window[1] / 2.0 + bezel
    part.box2(M.BEZEL, (center[0] - half_w, center[1] - half_h, z), (center[0] + half_w, center[1] + half_h, z + 1.4))
    screen = asm.part("screen", pivot=(center[0], center[1], z + 1.4))
    surface = material or M.SCREEN_OFF
    screen.rect(surface, (center[0], center[1], z + 1.4 + DECAL), window, uv=True)
    asm.dynamic(surface, "display-surface", None)


def _feet(part, half_w, half_d, height, inset=14.0, size=14.0):
    for x in (-half_w + inset, half_w - inset):
        for y in (-half_d + inset, half_d - inset):
            part.box(M.RUBBER, (x, y, height / 2.0), (size, size, height))


def multimeter(asm):
    """Hand-held digital multimeter lying on the bench, face up; the display end points to +Y."""
    part = asm.part()
    width, length, holster, height = 84.0, 164.0, 30.0, 36.0
    part.prism(M.ORANGE, rounded_rect(width, length, 11.0), 0.0, holster)
    part.prism(M.GREY_DARK, rounded_rect(width - 9.0, length - 9.0, 7.5), holster, height)
    face = height
    # Protective holster: raised corners
    for x in (-1.0, 1.0):
        for y in (-1.0, 1.0):
            part.prism(M.ORANGE, rounded_rect(13.0, 13.0, 5.0, center=(x * (width / 2.0 - 7.5), y * (length / 2.0 - 7.5))),
                       holster, height + 1.2)

    with asm.at((0.0, 0.0, face)):
        _screen(asm, part, (0.0, 53.0), (58.0, 30.0), bezel=3.5)
        part.text(M.INK_WHITE, "ARC LABS", 3.0, at=(-13.0, 30.6, DECAL))
        part.text(M.INK_LASER, "DMM-1", 2.4, at=(19.0, 30.6, DECAL))

        # Selector: nine positions, 30 degrees apart, from 8 o'clock (OFF) clockwise to 4 o'clock.
        dial = (0.0, -6.0)
        labels = ("OFF", "V=", "V~", "A=", "A~", "\u03a9", "BIP", "DIY", "Hz")
        part.annulus(M.GREY, (dial[0], dial[1], DECAL), 22.5, 24.0, segments=36)
        for index, label in enumerate(labels):
            angle = math.radians(120.0 - 30.0 * index)
            x = dial[0] - 30.5 * math.sin(angle)
            y = dial[1] + 30.5 * math.cos(angle)
            part.text(M.INK_RED if index in (3, 4) else M.INK_WHITE, label, 2.6, at=(x, y, DECAL))
            tick_x = dial[0] - 25.2 * math.sin(angle)
            tick_y = dial[1] + 25.2 * math.cos(angle)
            part.disc(M.INK_WHITE, (tick_x, tick_y, DECAL), 0.55, segments=8)
        with asm.at((dial[0], dial[1], 0.0)):
            _knob(asm, "selector", 19.0, 9.0, "mode", (120.0, -120.0),
                  "Seçici düğme dokuz konumludur (30° aralıklı): KAPALI, DC gerilim, AC gerilim, DC akım, AC akım, "
                  "direnç, süreklilik, diyot, frekans.", grip=True)

        # Input sockets: 10 A (red), COM (black), V/ohm (red), 19 mm apart.
        sockets = (("a", -24.0, M.RED, "A"), ("com", 0.0, M.BLACK, "COM"), ("v", 24.0, M.RED, "V\u03a9"))
        for pin, x, colour, label in sockets:
            with asm.at((x, -62.0, 0.0)):
                _socket(asm, part, pin, colour, label, label_offset=(0.0, 10.0), text_height=3.0)
        part.text(M.INK_LASER, "10 A", 2.0, at=(-24.0, -74.0, DECAL))
        part.text(M.INK_LASER, "600 V", 2.0, at=(24.0, -74.0, DECAL))

    asm.info["display"] = {"node": "PART__screen", "type": "multimeter", "activeAreaMm": [58.0, 30.0],
                           "uv": "0..1 across the window, +U right, +V up",
                           "fields": ["reading", "unit", "mode", "overload", "beep", "warning"]}
    asm.info["instrument"] = {"kind": "multimeter", "socketSpacingMm": 24.0,
                              "controls": {"selector": "PART__selector"}}


def oscilloscope(asm):
    """Two-channel bench oscilloscope; the front panel faces -Y."""
    part = asm.part()
    width, depth, height, feet = 310.0, 125.0, 150.0, 7.0
    half_w, half_d = width / 2.0, depth / 2.0
    part.prism(M.GREY_DARK, rounded_rect(width, depth, 6.0), feet, feet + height)
    _feet(part, half_w, half_d, feet)
    # Carrying handle recess and ventilation slots on the top
    part.box2(M.BLACK, (-40.0, -12.0, feet + height), (40.0, 12.0, feet + height + 6.0))
    for index in range(7):
        y = -half_d + 22.0 + index * 9.0
        part.box2(M.BLACK, (half_w - 70.0, y, feet + height), (half_w - 18.0, y + 3.0, feet + height + DECAL))

    with asm.at((0.0, -half_d, feet), rot=(90.0, 0.0, 0.0)):  # panel X -> world X, panel Y -> world Z, +z out of the panel
        part.prism(M.GREY, rounded_rect(width, height, 5.0, center=(0.0, height / 2.0)), 0.0, 2.5)
        with asm.at((0.0, 0.0, 2.5)):
            _screen(asm, part, (-66.0, 80.0), (156.0, 100.0), bezel=5.0)
            part.text(M.INK_BLACK, "ARC LABS", 4.2, at=(-128.0, 16.0, DECAL), anchor="l")
            part.text(M.INK_BLACK, "DSO-2  2 KANAL", 3.0, at=(-66.0, 16.0, DECAL), anchor="l")

            controls = (
                ("knob_time", (52.0, 112.0), 11.0, "timeDiv", "ZAMAN/B\u00d6L",
                 "Zaman tabanı düğmesi: 1-2-5 adımlarıyla saniye/bölme."),
                ("knob_trigger", (118.0, 112.0), 8.0, "triggerLevel", "TET\u0130K",
                 "Tetik seviyesi düğmesi: -150°..+150° aralığında gerilimi doğrusal tarar."),
                ("knob_ch1", (52.0, 66.0), 11.0, "voltsDiv1", "K1 V/B\u00d6L",
                 "Kanal 1 düşey ölçek düğmesi: 1-2-5 adımlarıyla volt/bölme."),
                ("knob_ch2", (118.0, 66.0), 11.0, "voltsDiv2", "K2 V/B\u00d6L",
                 "Kanal 2 düşey ölçek düğmesi: 1-2-5 adımlarıyla volt/bölme."),
            )
            for name, (x, y), radius, parameter, label, note in controls:
                part.annulus(M.GREY_DARK, (x, y, DECAL), radius + 2.4, radius + 3.6, segments=28)
                part.text(M.INK_BLACK, label, 2.9, at=(x, y + radius + 8.0, DECAL))
                with asm.at((x, y, 0.0)):
                    _knob(asm, name, radius, 13.0, parameter, (150.0, -150.0), note)
            with asm.at((86.0, 113.0, 0.0)):
                _button(asm, "button_run", (15.0, 11.0), M.GREEN, "running",
                        "Çalıştır / durdur düğmesi: durdurulunca ekrandaki iz dondurulur.")
            part.text(M.INK_BLACK, "RUN", 2.6, at=(86.0, 124.5, DECAL))

            sockets = (("ch1", 44.0, M.YELLOW, "K1"), ("ch2", 92.0, M.BLUE, "K2"), ("gnd", 134.0, M.BLACK, "GND"))
            for pin, x, colour, label in sockets:
                with asm.at((x, 24.0, 0.0)):
                    _socket(asm, part, pin, colour, label, label_offset=(0.0, 10.5), text_height=3.4, ink=M.INK_BLACK)
            part.text(M.INK_BLACK, "1 M\u03a9", 2.2, at=(68.0, 24.0, DECAL))

    asm.info["display"] = {"node": "PART__screen", "type": "oscilloscope", "activeAreaMm": [156.0, 100.0],
                           "uv": "0..1 across the window, +U right, +V up",
                           "divisions": [10, 8],
                           "fields": ["trace1", "trace2", "timeDiv", "voltsDiv1", "voltsDiv2", "triggerLevel",
                                      "running", "vpp1", "freq1", "vpp2", "freq2"]}
    asm.info["instrument"] = {"kind": "oscilloscope", "channels": 2,
                              "controls": {"timeDiv": "PART__knob_time", "voltsDiv1": "PART__knob_ch1",
                                           "voltsDiv2": "PART__knob_ch2", "triggerLevel": "PART__knob_trigger",
                                           "running": "PART__button_run"}}


def function_generator(asm):
    """Bench function generator (sine, square, triangle; 1 Hz - 1 MHz); the front panel faces -Y."""
    part = asm.part()
    width, depth, height, feet = 230.0, 170.0, 95.0, 7.0
    half_w, half_d = width / 2.0, depth / 2.0
    part.prism(M.GREY_DARK, rounded_rect(width, depth, 6.0), feet, feet + height)
    _feet(part, half_w, half_d, feet)
    for index in range(6):
        y = -half_d + 30.0 + index * 10.0
        part.box2(M.BLACK, (-half_w + 20.0, y, feet + height), (-half_w + 80.0, y + 3.0, feet + height + DECAL))

    with asm.at((0.0, -half_d, feet), rot=(90.0, 0.0, 0.0)):
        part.prism(M.GREY, rounded_rect(width, height, 5.0, center=(0.0, height / 2.0)), 0.0, 2.5)
        with asm.at((0.0, 0.0, 2.5)):
            _screen(asm, part, (-60.0, 60.0), (84.0, 38.0), bezel=4.0)
            part.text(M.INK_BLACK, "ARC LABS  FG-1", 3.2, at=(-102.0, 88.0, DECAL), anchor="l")

            with asm.at((-84.0, 20.0, 0.0)):
                _button(asm, "button_waveform", (24.0, 12.0), M.BLUE, "waveform",
                        "Dalga biçimi düğmesi: her basışta sinüs, kare, üçgen sırasıyla değişir.")
            part.text(M.INK_BLACK, "DALGA", 2.6, at=(-84.0, 32.0, DECAL))
            with asm.at((-40.0, 20.0, 0.0)):
                _button(asm, "button_output", (24.0, 12.0), M.GREEN, "outputEnabled",
                        "Çıkışı açıp kapatan kilitlemeli düğme.")
            part.text(M.INK_BLACK, "\u00c7IKI\u015e", 2.6, at=(-40.0, 32.0, DECAL))

            controls = (
                ("knob_frequency", (16.0, 60.0), 14.0, "dial", "FREKANS",
                 "Frekans kadranı: 1,0 – 10,0 arasında doğrusal; frekans = kadran × kademe."),
                ("knob_range", (62.0, 62.0), 9.0, "range", "KADEME",
                 "Frekans kademesi: ×1 Hz, ×10 Hz, ×100 Hz, ×1 kHz, ×10 kHz, ×100 kHz."),
                ("knob_amplitude", (16.0, 20.0), 9.0, "amplitude", "GENL\u0130K",
                 "Genlik düğmesi: yüksüz tepe genliği 0 – 10 V arasında doğrusal tarar."),
                ("knob_offset", (62.0, 20.0), 9.0, "offset", "OFSET",
                 "Ofset düğmesi: DC ofseti -5 V – +5 V arasında doğrusal tarar."),
            )
            for name, (x, y), radius, parameter, label, note in controls:
                part.annulus(M.GREY_DARK, (x, y, DECAL), radius + 2.2, radius + 3.2, segments=28)
                part.text(M.INK_BLACK, label, 2.6, at=(x, y + radius + 7.0, DECAL))
                with asm.at((x, y, 0.0)):
                    _knob(asm, name, radius, 12.0, parameter, (150.0, -150.0), note)

            for pin, y, colour, label in (("out", 60.0, M.RED, "\u00c7IKI\u015e"), ("gnd", 24.0, M.BLACK, "GND")):
                with asm.at((96.0, y, 0.0)):
                    _socket(asm, part, pin, colour, label, label_offset=(0.0, 10.5), text_height=2.8, ink=M.INK_BLACK)
            part.text(M.INK_BLACK, "50 \u03a9", 2.2, at=(96.0, 44.0, DECAL))

    asm.info["display"] = {"node": "PART__screen", "type": "function-generator", "activeAreaMm": [84.0, 38.0],
                           "uv": "0..1 across the window, +U right, +V up",
                           "fields": ["waveform", "frequency", "amplitude", "offset", "outputEnabled"]}
    asm.info["instrument"] = {"kind": "function-generator",
                              "controls": {"dial": "PART__knob_frequency", "range": "PART__knob_range",
                                           "amplitude": "PART__knob_amplitude", "offset": "PART__knob_offset",
                                           "waveform": "PART__button_waveform", "outputEnabled": "PART__button_output"}}
