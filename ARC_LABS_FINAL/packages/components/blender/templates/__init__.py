"""Reusable parametric package templates for the NOTREDA component library.

Every template is a function ``build(asm, **params)`` that adds geometry to an ``nlgen.geometry.Asm``
and registers one connection anchor per physical contact. Templates never touch ``bpy`` directly.
"""
