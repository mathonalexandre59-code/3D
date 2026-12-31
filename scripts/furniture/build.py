"""Fabrique les meubles : `python build.py <catalogue.json> <dossier> [types…]`.

Un fichier .glb par meuble. `scripts/build-furniture.mjs` prépare le catalogue et les réunit.
"""
import json
import sys
import time

import bpy

import kit
import models

catalogue, out, *wanted = sys.argv[1:]
sizes = json.load(open(catalogue))
for kind in wanted or sizes:
    start = time.time()
    kit.reset()
    size = sizes[kind]
    placed, hung = models.build(kind, size["width"], size["depth"], size["height"])
    items = [kit.assemble(kind, placed)]
    if hung:
        items.append(kit.assemble(f"{kind}__hung", hung, floor=False))
    bpy.ops.export_scene.gltf(filepath=f"{out}/{kind}.glb", export_format="GLB", export_yup=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="EXPORT", export_normals=True, export_texcoords=True, export_animations=False)
    print(f"{kind}: {sum(len(i.data.loop_triangles) or sum(len(p.vertices) - 2 for p in i.data.polygons) for i in items)} triangles, {time.time() - start:.1f} s", flush=True)
