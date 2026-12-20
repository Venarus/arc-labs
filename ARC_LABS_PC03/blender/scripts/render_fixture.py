"""Build and render the breadboard alignment fixture from the exported GLB files.

    blender --background --factory-startup --python blender/scripts/render_fixture.py

Reads tests/fixtures/breadboard_alignment.json, imports the half-size breadboard and every fixture
component as GLB, applies the stored transforms (runtime frame: millimetres, +Y up, degrees) and renders
docs/images/fixture_breadboard_alignment.png on the CPU. The scene is also saved as
blender/source/fixtures/breadboard_alignment.blend.
"""
from __future__ import annotations

import json
import math
import os
import sys

import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(SCRIPT_DIR))
sys.dont_write_bytecode = True  # keep the transferable folder free of __pycache__ folders
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from nlgen import scene as nl_scene  # noqa: E402

MM = 0.001


def blender_position(position):
    """Runtime (x, y, z) millimetres -> Blender (x, -z, y) metres."""
    return Vector((position["x"] * MM, -position["z"] * MM, position["y"] * MM))


def import_component(component_id):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "assets", "models", f"{component_id}.glb"))
    created = [scene_object for scene_object in bpy.context.scene.objects if scene_object not in before]
    root = next(scene_object for scene_object in created if scene_object.name.startswith("NL_ROOT__"))
    return root, created


def place(fixture):
    root, created = import_component(fixture["component"])
    root.location = blender_position(fixture["transform"]["position"])
    root.rotation_mode = "XYZ"
    root.rotation_euler = Euler((0.0, 0.0, math.radians(fixture["transform"]["rotation"]["y"])), "XYZ")
    for node_name, transform in (fixture.get("partTransforms") or {}).items():
        part = next((item for item in created if item.name.split(".")[0] == node_name), None)
        if part is not None:
            part.location = blender_position(transform["position"])
    if fixture.get("partTransforms"):
        for item in created:
            if item.name.split(".")[0] == "PART__wire_preview":
                item.hide_render = True  # the engine draws its own wire; hide the fixed preview
    return root


def main():
    with open(os.path.join(ROOT, "tests", "fixtures", "breadboard_alignment.json"), "r", encoding="utf-8") as handle:
        document = json.load(handle)
    scene = nl_scene.reset_scene()  # empty factory scene, no .blend1 backup when the fixture is saved again
    import_component(document["exampleCircuit"]["breadboard"])
    fixtures = document["exampleCircuit"]["fixtures"] + [
        item for item in document["alignmentFixtures"] if item["breadboard"] == document["exampleCircuit"]["breadboard"]]
    for fixture in fixtures:
        place(fixture)

    camera_data = bpy.data.cameras.new("FIXTURE_CAMERA")
    camera_data.lens = 70.0
    camera_data.clip_start = 0.005
    camera = bpy.data.objects.new("FIXTURE_CAMERA", camera_data)
    camera.location = (0.075, -0.150, 0.115)
    target = Vector((-0.002, 0.0, 0.006))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(camera)
    scene.camera = camera
    sun_data = bpy.data.lights.new("FIXTURE_SUN", "SUN")
    sun_data.energy = 2.8
    sun_data.angle = math.radians(25.0)
    sun = bpy.data.objects.new("FIXTURE_SUN", sun_data)
    sun.rotation_euler = Vector((0.35, 0.45, -0.82)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun)
    mesh = bpy.data.meshes.new("FIXTURE_BENCH")
    mesh.from_pydata([(-0.6, -0.6, 0.0), (0.6, -0.6, 0.0), (0.6, 0.6, 0.0), (-0.6, 0.6, 0.0)], [], [(0, 1, 2, 3)])
    bench_material = bpy.data.materials.new("FIXTURE_BENCH")
    if bench_material.node_tree is None:
        bench_material.use_nodes = True
    shader = next(node for node in bench_material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (0.012, 0.013, 0.015, 1.0)
    shader.inputs["Roughness"].default_value = 0.7
    mesh.materials.append(bench_material)
    scene.collection.objects.link(bpy.data.objects.new("FIXTURE_BENCH", mesh))
    world = bpy.data.worlds.new("FIXTURE_WORLD")
    if world.node_tree is None:
        world.use_nodes = True
    background = next((node for node in world.node_tree.nodes if node.type == "BACKGROUND"), None)
    if background is not None:
        background.inputs[0].default_value = (1.0, 1.0, 1.0, 1.0)
        background.inputs[1].default_value = 0.8
    scene.world = world

    render = scene.render
    render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    render.resolution_x = 1280
    render.resolution_y = 720
    render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    output = os.path.join(ROOT, "docs", "images", "fixture_breadboard_alignment.png")
    # Shared helpers: no source path or date inside the PNG, no folder of this computer inside the .blend.
    nl_scene.render_thumbnail(output)
    blend = os.path.join(ROOT, "blender", "source", "fixtures", "breadboard_alignment.blend")
    nl_scene.save_blend(blend)
    print(f"[fixture] rendered {len(fixtures)} placed components -> {os.path.relpath(output, ROOT)}")


if __name__ == "__main__":
    main()
