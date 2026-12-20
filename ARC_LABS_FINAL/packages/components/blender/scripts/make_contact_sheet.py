"""Contact sheet of every rendered thumbnail (uses only Blender's bundled Python and numpy).

    blender --background --factory-startup --python blender/scripts/make_contact_sheet.py

Writes docs/images/contact_sheet.png: 10 columns x 10 rows in catalog order on a charcoal background.
"""
from __future__ import annotations

import json
import os

import bpy
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CELL = 160
COLUMNS = 10
BACKGROUND = (0.022, 0.023, 0.026)  # linear charcoal


def load_pixels(path):
    image = bpy.data.images.load(path)
    width, height = image.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(height, width, 4)


def shrink(pixels, size):
    height, width, _channels = pixels.shape
    factor = height // size
    if factor <= 1:
        return pixels[:size, :size]
    cropped = pixels[:factor * size, :factor * size]
    return cropped.reshape(size, factor, size, factor, 4).mean(axis=(1, 3))


def main():
    with open(os.path.join(ROOT, "COMPONENT_CATALOG.json"), "r", encoding="utf-8") as handle:
        catalog = json.load(handle)
    entries = [entry for entry in catalog["components"] if entry["assets"].get("thumbnail")]
    rows = (len(entries) + COLUMNS - 1) // COLUMNS
    sheet = np.empty((rows * CELL, COLUMNS * CELL, 4), dtype=np.float32)
    sheet[..., 0:3] = BACKGROUND
    sheet[..., 3] = 1.0
    placed = 0
    for index, entry in enumerate(entries):
        path = os.path.join(ROOT, entry["assets"]["thumbnail"])
        if not os.path.isfile(path):
            continue
        tile = shrink(load_pixels(path), CELL)
        row = rows - 1 - index // COLUMNS  # Blender images start at the bottom-left corner
        column = index % COLUMNS
        region = sheet[row * CELL:(row + 1) * CELL, column * CELL:(column + 1) * CELL]
        alpha = tile[..., 3:4]
        region[..., 0:3] = tile[..., 0:3] * alpha + region[..., 0:3] * (1.0 - alpha)
        placed += 1
    image = bpy.data.images.new("contact_sheet", width=COLUMNS * CELL, height=rows * CELL, alpha=False)
    image.pixels.foreach_set(sheet.ravel())
    output = os.path.join(ROOT, "docs", "images", "contact_sheet.png")
    os.makedirs(os.path.dirname(output), exist_ok=True)
    image.filepath_raw = output
    image.file_format = "PNG"
    image.save()
    print(f"[contact-sheet] {placed} thumbnails -> {os.path.relpath(output, ROOT)}")


if __name__ == "__main__":
    main()
