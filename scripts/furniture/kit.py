"""Boîte à outils : formes, tissus simulés, coordonnées de matière et ombres des creux.

Repère identique à celui du site, en mètres : x vers la droite, y vers le haut, z vers l'avant.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree


# Un tour complet des coordonnées de matière couvre quatre mètres.
UV_METERS = 4


def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


class Part:
    """Un morceau de meuble : des points, des faces, une matière."""

    def __init__(self, points, faces, finish, grain=None, smooth=True, angle=35):
        self.points = np.array(points, dtype=float)
        self.faces = faces
        self.finish = finish
        self.grain = grain
        self.smooth = smooth
        self.angle = angle
        self.uv = None

    def move(self, x=0, y=0, z=0):
        self.points += np.array([x, y, z])
        return self

    def turn(self, axis, degrees, about=(0, 0, 0)):
        a = math.radians(degrees)
        c, s = math.cos(a), math.sin(a)
        m = {
            "x": [[1, 0, 0], [0, c, -s], [0, s, c]],
            "y": [[c, 0, s], [0, 1, 0], [-s, 0, c]],
            "z": [[c, -s, 0], [s, c, 0], [0, 0, 1]],
        }[axis]
        self.points = (self.points - about) @ np.array(m).T + about
        return self

    def copy(self):
        twin = Part(self.points.copy(), self.faces, self.finish, self.grain, self.smooth, self.angle)
        twin.uv = self.uv
        return twin


def from_bmesh(bm, finish, **options):
    bm.verts.ensure_lookup_table()
    points = [(v.co.x, v.co.y, v.co.z) for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return Part(points, faces, finish, **options)


def box(finish, center, size, round=0.004, steps=2, grain=None):
    """Un volume droit aux arêtes adoucies. `center` : milieu du dessous."""
    w, h, d = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    r = min(round, w / 2.05, h / 2.05, d / 2.05)
    if r > 0.0004:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, segments=steps, profile=0.5, affect="EDGES", clamp_overlap=True)
    bm.verts.index_update()
    if grain is None:
        grain = "xyz"[int(np.argmax(size))]
    return from_bmesh(bm, finish, grain=grain).move(center[0], center[1] + h / 2, center[2])


def loft(finish, rings, close=(True, True), grain=None, angle=35):
    """Relie des anneaux de même nombre de points."""
    count = len(rings[0])
    points = [p for ring in rings for p in ring]
    faces = []
    for r in range(len(rings) - 1):
        for i in range(count):
            j = (i + 1) % count
            faces.append([r * count + i, r * count + j, (r + 1) * count + j, (r + 1) * count + i])
    if close[0]:
        faces.append(list(range(count))[::-1])
    if close[1]:
        faces.append([(len(rings) - 1) * count + i for i in range(count)])
    return Part(points, faces, finish, grain=grain, angle=angle)


def ring(center, a, b, power=2.0, count=28, plane="xz"):
    """Une ellipse plus ou moins carrée : 2 donne une ellipse, 5 un rectangle aux coins ronds."""
    out = []
    for i in range(count):
        t = 2 * math.pi * i / count
        c, s = math.cos(t), math.sin(t)
        u = a * math.copysign(abs(c) ** (2 / power), c)
        v = b * math.copysign(abs(s) ** (2 / power), s)
        if plane == "xz":
            out.append((center[0] + u, center[1], center[2] - v))
        elif plane == "xy":
            out.append((center[0] + u, center[1] + v, center[2]))
        else:
            out.append((center[0], center[1] + v, center[2] + u))
    return out


def lathe(finish, profile, at=(0, 0, 0), count=28, squash=1.0, close=(True, True), angle=40):
    """Une forme de révolution. `profile` : (rayon, hauteur), de bas en haut."""
    return loft(finish, [ring((at[0], at[1] + y, at[2]), max(r, 0.0005), max(r, 0.0005) * squash, 2, count) for r, y in profile], close=close, angle=angle)


def tube(finish, path, radius, count=10, grain=None, caps=True):
    """Un tube qui suit une suite de points. `radius` : un nombre, ou un par point."""
    path = [np.array(p, dtype=float) for p in path]
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * len(path)
    rings = []
    before = None
    for i, p in enumerate(path):
        ahead = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        ahead /= np.linalg.norm(ahead)
        if before is None:
            side = np.cross(ahead, [0, 0, 1] if abs(ahead[2]) < 0.9 else [1, 0, 0])
        else:
            side = before - ahead * np.dot(before, ahead)
        side /= np.linalg.norm(side)
        before = side
        up = np.cross(ahead, side)
        rings.append([tuple(p + radii[i] * (math.cos(2 * math.pi * k / count) * side + math.sin(2 * math.pi * k / count) * up)) for k in range(count)])
    part = loft(finish, rings, close=(caps, caps), angle=45)
    part.grain = grain
    return part


def bend(points, steps=6):
    """Arrondit les angles d'une ligne brisée."""
    out = [points[0]]
    for i in range(1, len(points) - 1):
        a, b, c = (np.array(points[i + k], dtype=float) for k in (-1, 0, 1))
        r = min(np.linalg.norm(b - a), np.linalg.norm(c - b)) * 0.49
        start, end = b + (a - b) / np.linalg.norm(a - b) * r, b + (c - b) / np.linalg.norm(c - b) * r
        for k in range(steps + 1):
            t = k / steps
            out.append(tuple((1 - t) ** 2 * start + 2 * t * (1 - t) * b + t * t * end))
    out.append(points[-1])
    return out


# --- Tissus ---------------------------------------------------------------------------------


def _object(part, name="corps"):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_blender(p) for p in part.points], [], part.faces)
    mesh.update()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    return item


def _read(item, finish):
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = item.evaluated_get(graph).to_mesh()
    points = [(v.co.x, v.co.z, -v.co.y) for v in mesh.vertices]
    faces = [list(f.vertices) for f in mesh.polygons]
    item.evaluated_get(graph).to_mesh_clear()
    return Part(points, faces, finish, angle=180)


def _grid_box(w, h, d, cell):
    """Une boîte dont toutes les faces sont quadrillées : elle peut se plier partout."""
    counts = [max(2, int(math.ceil(v / cell))) for v in (w, h, d)]
    index, points, faces = {}, [], []

    def vertex(i, j, k):
        key = (i, j, k)
        if key not in index:
            index[key] = len(points)
            points.append((w * (i / counts[0] - 0.5), h * (j / counts[1] - 0.5), d * (k / counts[2] - 0.5)))
        return index[key]

    nx, ny, nz = counts
    for i in range(nx):
        for k in range(nz):
            faces.append([vertex(i, ny, k), vertex(i, ny, k + 1), vertex(i + 1, ny, k + 1), vertex(i + 1, ny, k)])
            faces.append([vertex(i, 0, k), vertex(i + 1, 0, k), vertex(i + 1, 0, k + 1), vertex(i, 0, k + 1)])
    for i in range(nx):
        for j in range(ny):
            faces.append([vertex(i, j, nz), vertex(i + 1, j, nz), vertex(i + 1, j + 1, nz), vertex(i, j + 1, nz)])
            faces.append([vertex(i, j, 0), vertex(i, j + 1, 0), vertex(i + 1, j + 1, 0), vertex(i + 1, j, 0)])
    for j in range(ny):
        for k in range(nz):
            faces.append([vertex(nx, j, k), vertex(nx, j + 1, k), vertex(nx, j + 1, k + 1), vertex(nx, j, k + 1)])
            faces.append([vertex(0, j, k), vertex(0, j, k + 1), vertex(0, j + 1, k + 1), vertex(0, j + 1, k)])
    return Part(points, faces, "linen")


def _simulate(body, frames, *, pressure=0.0, shrink=0.0, gravity=0.0, obstacles=(), mass=0.25, bending=0.6, stiffness=18.0, friction=12.0, pins=None):
    """Laisse un tissu se gonfler ou tomber, puis lit sa forme finale."""
    scene = bpy.context.scene
    scene.gravity = (0, 0, -9.81 * gravity)
    scene.frame_start, scene.frame_end = 1, frames
    cloth = _object(body, "tissu")
    solids = []
    for o in obstacles:
        solid = _object(o, "obstacle")
        solid.modifiers.new("Collision", "COLLISION")
        solid.collision.thickness_outer = 0.006
        solid.collision.cloth_friction = friction
        solids.append(solid)
    modifier = cloth.modifiers.new("Cloth", "CLOTH")
    s = modifier.settings
    s.quality = 8
    s.mass = mass
    s.tension_stiffness = s.compression_stiffness = s.shear_stiffness = stiffness
    s.bending_stiffness = bending
    s.air_damping = 2
    if pressure:
        s.use_pressure = True
        s.uniform_pressure_force = pressure
    s.shrink_min = shrink
    if pins:
        group = cloth.vertex_groups.new(name="tenu")
        group.add(pins, 1.0, "REPLACE")
        s.vertex_group_mass = "tenu"
    modifier.collision_settings.use_collision = bool(obstacles)
    modifier.collision_settings.distance_min = 0.006
    modifier.point_cache.frame_start, modifier.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    smooth = cloth.modifiers.new("Lisse", "SMOOTH")
    smooth.factor, smooth.iterations = 0.4, 2
    out = _read(cloth, body.finish)
    for item in [cloth, *solids]:
        mesh = item.data
        bpy.data.objects.remove(item)
        bpy.data.meshes.remove(mesh)
    return out


def _fit(part, w, h, d):
    """Ramène une forme à un encombrement exact, centrée, posée sur zéro."""
    low, high = part.points.min(axis=0), part.points.max(axis=0)
    part.points = (part.points - (low + high) / 2) * (np.array([w, h, d]) / (high - low))
    part.points[:, 1] += h / 2
    return part


def _jitter(part, amount, seed):
    rng = np.random.default_rng(seed)
    part.points += rng.normal(0, amount, part.points.shape)
    return part


def pillow(finish, w, h, d, seed=1, cell=0.03):
    """Un oreiller ou un coussin : deux tissus cousus, gonflés de l'intérieur."""
    body = _jitter(_grid_box(w, 0.02, d, cell), 0.002, seed)
    out = _simulate(body, 34, pressure=3.4, shrink=-0.06, bending=0.25, stiffness=12)
    out.finish = finish
    return _fit(out, w, h, d)


def seat_cushion(finish, w, h, d, seed=1, cell=0.035, pressure=1.5):
    """Une assise : une mousse épaisse dans sa housse, à peine bombée."""
    body = _jitter(_grid_box(w, h * 0.8, d, cell), 0.0015, seed)
    out = _simulate(body, 26, pressure=pressure, shrink=-0.035, bending=1.2, stiffness=20)
    out.finish = finish
    return _fit(out, w, h, d)


def drape(finish, w, d, thick, at, obstacles, seed=1, cell=0.04, frames=70, bending=1.5, pressure=0.5):
    """Une couette ou un plaid qui tombe sur ce qu'il recouvre."""
    body = _jitter(_grid_box(w, thick, d, cell), 0.004, seed).move(*at)
    out = _simulate(body, frames, pressure=pressure, shrink=-0.05, gravity=1, obstacles=obstacles, mass=0.35, bending=bending, stiffness=14)
    out.finish = finish
    return out


# --- Assemblage ----------------------------------------------------------------------------


def _box_uv(part, seed):
    """Coordonnées en mètres, projetées face par face. Le fil du bois suit la longueur de la pièce."""
    rng = random.Random(seed)
    # Toujours entre 0 et 4 mètres : `assemble` les ramène entre 0 et 1.
    shift = (1.5 + rng.random(), 1.5 + rng.random())
    grain = "xyz".index(part.grain) if part.grain else None
    p = part.points
    uv = []
    for face in part.faces:
        a, b, c = p[face[0]], p[face[1]], p[face[2]]
        n = np.abs(np.cross(b - a, c - a)) if len(face) == 3 else np.abs(np.cross(p[face[2]] - p[face[0]], p[face[-1]] - p[face[1]]))
        axis = int(np.argmax(n))
        u, v = [k for k in range(3) if k != axis]
        if grain is not None and v == grain:
            u, v = v, u
        elif grain in (0, 2) and axis == grain and u == 1:
            # Le bout d'un caisson : le fil reste horizontal.
            u, v = v, u
        elif grain is None and axis != 1 and u == 1:
            u, v = v, u
        uv.append([(p[i][u] + shift[0], p[i][v] + shift[1]) for i in face])
    return uv


def _occlusion(mesh_points, normals, tree, near):
    """Part du ciel visible depuis chaque point : les creux et le dessous s'assombrissent."""
    count = 40
    dirs = []
    for i in range(count):
        u = (i + 0.5) / count
        t = 2.399963 * i
        r = math.sqrt(u)
        dirs.append((r * math.cos(t), r * math.sin(t), math.sqrt(1 - u)))
    out = []
    for p, n, gap in zip(mesh_points, normals, near):
        n = Vector(n)
        side = n.orthogonal().normalized()
        up = n.cross(side)
        start = Vector(p) + n * gap
        shade = 0.0
        for a, b, c in dirs:
            _, _, _, distance = tree.ray_cast(start, side * a + up * b + n * c, 0.45)
            if distance is not None:
                shade += (1 - distance / 0.45) ** 1.5
        out.append(max(0.25, 1 - shade / count))
    return out


def assemble(name, parts, floor=True):
    """Réunit les morceaux en un objet : une matière par finition, normales, coordonnées et ombres des creux."""
    points, faces, finishes, uvs, corners_smooth = [], [], [], [], []
    names = list(dict.fromkeys(p.finish for p in parts))
    for index, part in enumerate(parts):
        base = len(points)
        points.extend(part.points.tolist())
        uvs.extend(part.uv or _box_uv(part, index * 7 + len(name)))
        faces.extend([[base + i for i in f] for f in part.faces])
        finishes.extend([names.index(part.finish)] * len(part.faces))
        corners_smooth.extend([math.radians(part.angle)] * len(part.faces))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_blender(p) for p in points], [], faces)
    for n in names:
        material = bpy.data.materials.get(n) or bpy.data.materials.new(n)
        mesh.materials.append(material)
    mesh.polygons.foreach_set("material_index", finishes)
    layer = mesh.uv_layers.new(name="UVMap")
    flat = [c for face in uvs for c in face]
    layer.data.foreach_set("uv", [min(1.0, max(0.0, v / UV_METERS)) for c in flat for v in c])
    mesh.validate(clean_customdata=False)
    mesh.update()
    # Une arête reste vive au-delà de l'angle voulu par le morceau.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Un tapis est une surface ouverte : son dessus doit rester dessus.
    if "rug" in names:
        for f in bm.faces:
            if f.normal.z < 0:
                f.normal_flip()
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            limit = min(corners_smooth[f.index] for f in e.link_faces)
            e.smooth = e.calc_face_angle(0) < limit
    bm.to_mesh(mesh)
    bm.free()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    weighted = item.modifiers.new("Normales", "WEIGHTED_NORMAL")
    weighted.keep_sharp = True
    bpy.context.view_layer.objects.active = item
    item.select_set(True)
    bpy.ops.object.modifier_apply(modifier=weighted.name)
    item.select_set(False)
    # Ombres des creux.
    tree_points = [v.co.copy() for v in mesh.vertices]
    tree_faces = [list(f.vertices) for f in mesh.polygons]
    if floor:
        base = len(tree_points)
        tree_points += [Vector((-4, -4, -0.001)), Vector((4, -4, -0.001)), Vector((4, 4, -0.001)), Vector((-4, 4, -0.001))]
        tree_faces.append([base, base + 1, base + 2, base + 3])
    tree = BVHTree.FromPolygons(tree_points, tree_faces)
    # Deux épaisseurs de tissu se touchent : on regarde d'un peu plus haut.
    cloth = {i for i, n in enumerate(names) if n in ("fabric", "fabricLight", "linen", "accent", "duvet", "duvetBlue")}
    near = [0.003] * len(mesh.vertices)
    for p in mesh.polygons:
        if p.material_index in cloth:
            for v in p.vertices:
                near[v] = 0.022
    shade = _occlusion([v.co for v in mesh.vertices], [v.normal for v in mesh.vertices], tree, near)
    if "rug" in names:
        shade = [1.0] * len(shade)
    color = mesh.color_attributes.new("Ombre", "FLOAT_COLOR", "POINT")
    color.data.foreach_set("color", [c for s in shade for c in (s, s, s, 1.0)])
    mesh.color_attributes.active_color = color
    return item


def hem(part, axis, limit, room):
    """Resserre ce qui dépasse d'une limite, sans l'aplatir : `room` est la place laissée au tissu."""
    v = part.points[:, axis]
    beyond = np.abs(v) - limit
    far = max(beyond.max(), 1e-6)
    squeezed = limit + np.where(beyond > 0, beyond * min(1.0, room / far), 0)
    part.points[:, axis] = np.where(beyond > 0, np.sign(v) * squeezed, v)
    return part


def thin(part, ratio):
    """Allège un maillage dense sans changer sa forme."""
    item = _object(part, "allege")
    modifier = item.modifiers.new("Moins", "DECIMATE")
    modifier.ratio = ratio
    out = _read(item, part.finish)
    out.grain, out.angle = part.grain, part.angle
    mesh = item.data
    bpy.data.objects.remove(item)
    bpy.data.meshes.remove(mesh)
    return out
