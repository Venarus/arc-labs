"""Shared procedural material palette (no textures).

Every GLB in the library uses materials from this palette by name, so a runtime engine can share
one material instance per name across all loaded components. Colours are sRGB hex strings.

Naming rules the 3D engine may rely on:
* ``NL_dyn_*``  - recoloured / lit at runtime per component instance (clone before changing).
* ``NL_ink_*`` and ``NL_silk_*`` - flat markings 0.02 mm above a surface (polygonOffset friendly).
"""
from __future__ import annotations

from types import SimpleNamespace

GENERATOR_MATERIAL_VERSION = "1.0.0"

# key: (glTF material name, sRGB colour, metallic, roughness, alpha, emissive colour or None)
PALETTE = {
    # metals
    "TIN": ("NL_metal_tin", "#c8cacc", 1.0, 0.38, 1.0, None),
    "STEEL": ("NL_metal_steel", "#a9adb2", 1.0, 0.42, 1.0, None),
    "STEEL_DARK": ("NL_metal_dark", "#5d6064", 1.0, 0.5, 1.0, None),
    "GOLD": ("NL_metal_gold", "#dcb65a", 1.0, 0.32, 1.0, None),
    "COPPER": ("NL_metal_copper", "#b9733a", 1.0, 0.4, 1.0, None),
    "BRASS": ("NL_metal_brass", "#c7a24e", 1.0, 0.4, 1.0, None),
    "ALU": ("NL_metal_aluminium", "#d2d4d6", 1.0, 0.45, 1.0, None),
    # plastics and coatings
    "BLACK": ("NL_plastic_black", "#1c1c1e", 0.0, 0.6, 1.0, None),
    "WHITE": ("NL_plastic_white", "#eceae4", 0.0, 0.6, 1.0, None),
    "GREY": ("NL_plastic_grey", "#8b8d90", 0.0, 0.6, 1.0, None),
    "GREY_DARK": ("NL_plastic_dark_grey", "#3c3d40", 0.0, 0.65, 1.0, None),
    "BLUE": ("NL_plastic_blue", "#2463c4", 0.0, 0.55, 1.0, None),
    "RED": ("NL_plastic_red", "#c22b2e", 0.0, 0.55, 1.0, None),
    "GREEN": ("NL_plastic_green", "#2e8f4a", 0.0, 0.55, 1.0, None),
    "YELLOW": ("NL_plastic_yellow", "#e2b21f", 0.0, 0.55, 1.0, None),
    "ORANGE": ("NL_plastic_orange", "#e2731d", 0.0, 0.55, 1.0, None),
    "BROWN": ("NL_plastic_brown", "#6b4423", 0.0, 0.6, 1.0, None),
    "EPOXY": ("NL_epoxy_black", "#26262a", 0.0, 0.72, 1.0, None),
    "RUBBER": ("NL_rubber_black", "#121212", 0.0, 0.9, 1.0, None),
    "RESISTOR_BODY": ("NL_coat_resistor_beige", "#d9c49c", 0.0, 0.55, 1.0, None),
    "CERAMIC_TAN": ("NL_ceramic_tan", "#c8923f", 0.0, 0.6, 1.0, None),
    "CERAMIC_WHITE": ("NL_ceramic_white", "#e6e3da", 0.0, 0.7, 1.0, None),
    "MLCC": ("NL_ceramic_mlcc", "#b89b74", 0.0, 0.65, 1.0, None),
    "FERRITE": ("NL_ferrite", "#2e2e32", 0.0, 0.82, 1.0, None),
    "TANTALUM": ("NL_coat_tantalum", "#d59a1c", 0.0, 0.5, 1.0, None),
    "FILM_RED": ("NL_coat_film_red", "#b3261e", 0.0, 0.5, 1.0, None),
    "INDUCTOR_GREEN": ("NL_coat_inductor_green", "#5a9a8a", 0.0, 0.55, 1.0, None),
    "CAP_SLEEVE": ("NL_sleeve_capacitor", "#1b2740", 0.0, 0.45, 1.0, None),
    "CAP_STRIPE": ("NL_sleeve_stripe", "#c9cdd3", 0.0, 0.5, 1.0, None),
    "THERMISTOR": ("NL_coat_thermistor", "#3f6f4f", 0.0, 0.55, 1.0, None),
    "PTC_COAT": ("NL_coat_ptc", "#c9a21a", 0.0, 0.55, 1.0, None),
    "LDR_FACE": ("NL_ldr_face", "#d9c7a1", 0.0, 0.5, 1.0, None),
    "LDR_TRACK": ("NL_ldr_track", "#a8431e", 0.0, 0.5, 1.0, None),
    # glass and lenses (alpha blended, no transmission pass required)
    "GLASS": ("NL_glass_clear", "#f4f8fa", 0.0, 0.08, 0.28, None),
    "GLASS_AMBER": ("NL_glass_amber", "#d9601c", 0.0, 0.1, 0.7, None),
    "LENS_CLEAR": ("NL_lens_clear", "#f1f1f1", 0.0, 0.2, 0.55, None),
    "LENS_DARK": ("NL_lens_ir_dark", "#1a1215", 0.0, 0.15, 0.92, None),
    "LENS_WHITE": ("NL_lens_fresnel_white", "#f2f1ec", 0.0, 0.45, 0.93, None),
    # printed circuit boards
    "PCB_GREEN": ("NL_pcb_green", "#1f6b3c", 0.0, 0.45, 1.0, None),
    "PCB_BLUE": ("NL_pcb_blue", "#1c4f9e", 0.0, 0.45, 1.0, None),
    "PCB_TEAL": ("NL_pcb_teal", "#0f7d83", 0.0, 0.45, 1.0, None),
    "PCB_BLACK": ("NL_pcb_black", "#1b1c1f", 0.0, 0.45, 1.0, None),
    "PCB_RED": ("NL_pcb_red", "#a82424", 0.0, 0.45, 1.0, None),
    "PCB_PURPLE": ("NL_pcb_purple", "#4b2a7a", 0.0, 0.45, 1.0, None),
    "PCB_WHITE": ("NL_pcb_white", "#e9e9e6", 0.0, 0.5, 1.0, None),
    "FR4": ("NL_pcb_fr4_edge", "#b9aa78", 0.0, 0.6, 1.0, None),
    "PAD": ("NL_pcb_pad_gold", "#d8b65c", 1.0, 0.35, 1.0, None),
    "SOLDER": ("NL_solder", "#c2c5c8", 1.0, 0.3, 1.0, None),
    # markings
    "SILK": ("NL_silk_white", "#f3f3f1", 0.0, 0.8, 1.0, None),
    "SILK_BLACK": ("NL_silk_black", "#161616", 0.0, 0.8, 1.0, None),
    "INK_WHITE": ("NL_ink_white", "#eeeeea", 0.0, 0.7, 1.0, None),
    "INK_LASER": ("NL_ink_laser", "#b4b4b0", 0.0, 0.7, 1.0, None),
    "INK_BLACK": ("NL_ink_black", "#141414", 0.0, 0.7, 1.0, None),
    "INK_RED": ("NL_ink_red", "#d0312d", 0.0, 0.7, 1.0, None),
    "INK_BLUE": ("NL_ink_blue", "#2a5bd7", 0.0, 0.7, 1.0, None),
    "INK_SILVER": ("NL_ink_silver", "#c4c6c8", 0.0, 0.5, 1.0, None),
    # breadboard
    "BB_BODY": ("NL_breadboard_abs", "#f1efe7", 0.0, 0.55, 1.0, None),
    "BB_HOLE": ("NL_breadboard_hole", "#2b2b2d", 0.0, 0.8, 1.0, None),
    "BB_CLIP": ("NL_breadboard_clip", "#9a9da1", 1.0, 0.45, 1.0, None),
    # displays
    "SCREEN_OFF": ("NL_dyn_screen", "#0b0d10", 0.0, 0.18, 1.0, None),
    "LCD_GREEN": ("NL_dyn_lcd_backlight", "#9fc22c", 0.0, 0.3, 1.0, None),
    "BEZEL": ("NL_bezel_black", "#18181a", 0.0, 0.4, 1.0, None),
    "SEG_FACE": ("NL_segment_face", "#2a2a2d", 0.0, 0.6, 1.0, None),
    "SEGMENT": ("NL_dyn_segment", "#5a2a2a", 0.0, 0.4, 1.0, None),
    # light emitters and per-instance colours
    "LED_LENS": ("NL_dyn_led_lens", "#e0261c", 0.0, 0.25, 0.78, None),
    "LED_LENS_RGB": ("NL_dyn_led_lens_rgb", "#f2f2f0", 0.0, 0.3, 0.6, None),
    "LED_SMD_GREEN": ("NL_dyn_led_power", "#7bd66a", 0.0, 0.3, 1.0, None),
    "LED_SMD_AMBER": ("NL_dyn_led_user", "#f0b24a", 0.0, 0.3, 1.0, None),
    "BAND1": ("NL_dyn_band_1", "#6b4423", 0.0, 0.5, 1.0, None),
    "BAND2": ("NL_dyn_band_2", "#141414", 0.0, 0.5, 1.0, None),
    "BAND3": ("NL_dyn_band_3", "#c22b2e", 0.0, 0.5, 1.0, None),
    "BAND4": ("NL_dyn_band_tolerance", "#c9a13b", 0.6, 0.4, 1.0, None),
    "WIRE": ("NL_dyn_wire_insulation", "#c22b2e", 0.0, 0.6, 1.0, None),
    # wires with fixed colours
    "WIRE_RED": ("NL_wire_red", "#c22b2e", 0.0, 0.6, 1.0, None),
    "WIRE_BLACK": ("NL_wire_black", "#151515", 0.0, 0.6, 1.0, None),
    "WIRE_ORANGE": ("NL_wire_orange", "#e2731d", 0.0, 0.6, 1.0, None),
    "WIRE_BROWN": ("NL_wire_brown", "#5c3a1e", 0.0, 0.6, 1.0, None),
    "WIRE_YELLOW": ("NL_wire_yellow", "#e2c21f", 0.0, 0.6, 1.0, None),
    "WIRE_BLUE": ("NL_wire_blue", "#2463c4", 0.0, 0.6, 1.0, None),
    "WIRE_PINK": ("NL_wire_pink", "#e58aa8", 0.0, 0.6, 1.0, None),
    # batteries and labels
    "LABEL_GOLD": ("NL_label_gold", "#c9a03a", 0.4, 0.4, 1.0, None),
    "LABEL_BLACK": ("NL_label_black", "#141416", 0.0, 0.4, 1.0, None),
    "LABEL_SILVER": ("NL_label_silver", "#b9bcc0", 0.6, 0.35, 1.0, None),
}

M = SimpleNamespace(**{key: value[0] for key, value in PALETTE.items()})
BY_NAME = {value[0]: value for value in PALETTE.values()}


def srgb_to_linear(channel):
    if channel <= 0.04045:
        return channel / 12.92
    return ((channel + 0.055) / 1.055) ** 2.4


def hex_to_linear(hex_colour):
    value = hex_colour.lstrip("#")
    return tuple(srgb_to_linear(int(value[k:k + 2], 16) / 255.0) for k in (0, 2, 4))


def library_json():
    """Engine-facing description of the palette (written to assets/materials)."""
    entries = []
    for key, (name, colour, metallic, roughness, alpha, emissive) in sorted(PALETTE.items(), key=lambda item: item[1][0]):
        entries.append({
            "name": name,
            "key": key,
            "baseColor": colour,
            "metallic": metallic,
            "roughness": roughness,
            "alpha": alpha,
            "alphaMode": "BLEND" if alpha < 1.0 else "OPAQUE",
            "doubleSided": alpha < 1.0,
            "dynamic": name.startswith("NL_dyn_"),
            "decal": name.startswith("NL_ink_") or name.startswith("NL_silk_"),
            "textures": [],
        })
    return {
        "schemaVersion": "1.0.0",
        "materialLibraryVersion": GENERATOR_MATERIAL_VERSION,
        "colorSpace": "sRGB hex for baseColor; glTF factors are linear",
        "materials": entries,
    }


def ensure_material(name):
    """Create (or fetch) the Blender material for a palette name."""
    import bpy

    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    _, colour, metallic, roughness, alpha, emissive = BY_NAME[name]
    material = bpy.data.materials.new(name)
    if material.node_tree is None:
        material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    red, green, blue = hex_to_linear(colour)
    shader.inputs["Base Color"].default_value = (red, green, blue, 1.0)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Alpha"].default_value = alpha
    material.diffuse_color = (red, green, blue, alpha)
    material.metallic = metallic
    material.roughness = roughness
    if alpha < 1.0:
        if hasattr(material, "surface_render_method"):
            material.surface_render_method = "BLENDED"
        if hasattr(material, "blend_method"):
            material.blend_method = "BLEND"
        material.use_backface_culling = False
    else:
        material.use_backface_culling = True
    return material
