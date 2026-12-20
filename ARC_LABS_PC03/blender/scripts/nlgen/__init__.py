"""nlgen - NOTREDA Labs procedural electronic component generator (runs inside Blender's Python).

Modules:
    geometry   pure-Python parametric mesh assembler (millimetres)
    materials  shared texture-free PBR palette
    scene      Blender realisation, GLB export, .blend source, CPU thumbnails
    spec       declarative component specification helpers
    metadata   ComponentDefinition writer (schema 1.0.0)
    catalog    the 100 component specifications
    sysmem     memory probes used for adaptive batching
"""
from .spec import GENERATOR_VERSION, SCHEMA_VERSION  # noqa: F401
