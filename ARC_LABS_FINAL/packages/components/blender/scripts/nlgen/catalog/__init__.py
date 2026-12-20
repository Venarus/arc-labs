"""Component registry: collects the category modules into one validated list of specs."""
from __future__ import annotations

import importlib

from ..spec import CATEGORIES

CATEGORY_MODULES = (
    "cat_a_passive",
    "cat_b_semiconductor",
    "cat_c_integrated",
    "cat_d_boards",
    "cat_e_sensors",
    "cat_f_output",
    "cat_g_switches",
    "cat_h_power",
    "cat_i_prototyping",
    "cat_j_instruments",
)
TARGET_COMPONENT_COUNT = 103


def load_specs(strict=True):
    """Return (components, connector_parts). ``strict`` enforces the numbering and the category counts."""
    components, connector_parts = [], []
    for name in CATEGORY_MODULES:
        try:
            module = importlib.import_module(f"{__name__}.{name}")
        except ModuleNotFoundError:
            if strict:
                raise
            continue
        components.extend(getattr(module, "COMPONENTS", []))
        connector_parts.extend(getattr(module, "CONNECTOR_PARTS", []))
    components.sort(key=lambda spec: spec["typeNumber"])
    identifiers = [spec["id"] for spec in components + connector_parts]
    duplicates = sorted({identifier for identifier in identifiers if identifiers.count(identifier) > 1})
    if duplicates:
        raise ValueError(f"duplicate component identifiers: {duplicates}")
    if strict:
        numbers = [spec["typeNumber"] for spec in components]
        if numbers != list(range(1, TARGET_COMPONENT_COUNT + 1)):
            raise ValueError(f"component type numbers must be exactly 1..{TARGET_COMPONENT_COUNT} without gaps")
        for category, (_order, _tr, _en, expected) in CATEGORIES.items():
            actual = sum(1 for spec in components if spec["category"] == category)
            if actual != expected:
                raise ValueError(f"category {category}: expected {expected} components, found {actual}")
    return components, connector_parts


def spec_by_id(strict=False):
    components, connector_parts = load_specs(strict=strict)
    return {spec["id"]: spec for spec in components + connector_parts}
