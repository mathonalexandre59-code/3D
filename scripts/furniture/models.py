"""Les meubles du catalogue, aux dimensions de `src/domain/interior/catalogue.ts`.

Le dos de chaque meuble est vers -z. Une fonction renvoie ses morceaux ; `hung` contient ceux
qui sont accrochés au mur, masqués dans la maquette coupée.
"""
import math
import random

import numpy as np

from kit import UV_METERS, Part, bend, box, drape, hem, lathe, loft, ring, thin, tube
from kit import pillow as raw_pillow
from kit import seat_cushion as raw_seat


def pillow(*args, **options):
    return thin(raw_pillow(*args, **options), 0.5)


def seat_cushion(*args, **options):
    return thin(raw_seat(*args, **options), 0.4)


def legs(finish, w, d, h, thick=0.045, tilt=0.0, z=0, slim=0.6):
    """Quatre pieds ronds, un peu plus fins en bas."""
    out = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, y = sx * (w / 2 - thick), sz * (d / 2 - thick) + z
            out.append(tube(finish, [(x + sx * tilt, 0, y + sz * tilt), (x, h, y)], [thick / 2 * slim, thick / 2], 14, grain="y"))
    return out


def frame(finish, w, d, h, bar=0.025, z=0):
    """Un piétement en cadre métallique, un de chaque côté."""
    out = []
    for s in (-1, 1):
        x = s * (w / 2 - bar / 2)
        out += [box(finish, (x, 0, z - d / 2 + bar / 2), (bar, h, bar), 0.002), box(finish, (x, 0, z + d / 2 - bar / 2), (bar, h, bar), 0.002)]
        out += [box(finish, (x, 0, z), (bar, bar, d - bar * 2), 0.002), box(finish, (x, h - bar, z), (bar, bar, d - bar * 2), 0.002)]
    return out


def bowl(finish, at, r=0.13, h=0.07):
    return lathe(finish, [(r * 0.35, 0), (r * 0.42, 0.004), (r * 0.8, h * 0.45), (r, h), (r * 0.97, h + 0.002), (r * 0.76, h * 0.5), (r * 0.3, h * 0.16), (0, h * 0.15)], at, 36)


def vase(finish, at, r=0.055, h=0.2):
    return lathe(finish, [(r * 0.55, 0), (r * 0.6, 0.004), (r, h * 0.34), (r * 0.95, h * 0.55), (r * 0.42, h * 0.86), (r * 0.46, h), (r * 0.38, h), (r * 0.34, h * 0.86), (r * 0.5, h * 0.7)], at, 28, close=(True, False))


def leaf(at, heading, tilt, length, width, curl=0.35, finish="leaf"):
    """Une feuille : une lame creusée le long de sa nervure, qui retombe."""
    points, faces = [], []
    rows, half = 7, 2
    for r in range(rows + 1):
        t = r / rows
        breadth = width / 2 * math.sin(math.pi * min(1, t * 0.94 + 0.05)) ** 0.75
        out = length * t
        drop = tilt * out - curl * out * out / length
        for k in range(-half, half + 1):
            side = breadth * k / half
            points.append((side, drop + abs(k) / half * breadth * 0.28, out))
    n = 2 * half + 1
    for r in range(rows):
        for k in range(n - 1):
            a = r * n + k
            faces.append([a, a + 1, a + n + 1, a + n])
    from kit import Part

    part = Part(points, faces, finish, angle=70)
    part.uv = [[((points[i][0] / width + 0.5) * UV_METERS, points[i][2] / length * UV_METERS) for i in f] for f in faces]
    return part.turn("y", heading).move(*at)


def twigs(at, height, seed, count=7, finish="woodDark", spread=0.16):
    """Quelques rameaux secs dans un vase."""
    rng = random.Random(seed)
    out = []
    for i in range(count):
        a = 2 * math.pi * i / count + rng.random()
        r = spread * (0.5 + rng.random() * 0.6)
        top = (at[0] + r * math.cos(a), at[1] + height * (0.75 + rng.random() * 0.3), at[2] + r * math.sin(a) * 0.8)
        middle = (at[0] + r * 0.3 * math.cos(a), at[1] + height * 0.45, at[2] + r * 0.3 * math.sin(a))
        out.append(tube(finish, bend([at, middle, top], 4), 0.0018, 5))
        for k in range(5):
            t = 0.5 + k * 0.11
            p = [middle[j] + (top[j] - middle[j]) * (t - 0.45) / 0.55 for j in range(3)]
            out.append(leaf(p, math.degrees(a) + rng.uniform(-70, 70), rng.uniform(0.2, 0.9), 0.055, 0.024, finish="leafDry"))
    return out


def books(at, width, height, depth, seed):
    """Une rangée de livres, tous différents."""
    rng = random.Random(seed)
    out, x = [], -width / 2
    while True:
        thick = rng.uniform(0.016, 0.042)
        if x + thick > width / 2:
            break
        tall, deep = height * rng.uniform(0.68, 0.96), depth * rng.uniform(0.62, 0.9)
        finish = rng.choice(["books", "booksWarm", "booksPale", "booksPale", "black", "linen", "booksOlive"])
        out.append(box(finish, (at[0] + x + thick / 2, at[1], at[2] + depth / 2 - deep / 2 - 0.02), (thick - 0.0015, tall, deep), 0.0025, 1))
        x += thick
    return out


# --- Séjour -------------------------------------------------------------------------------


def sofa(w, d, h, places):
    arm, seat_h = 0.13, 0.41
    inner = w - 2 * arm
    parts = legs("woodDark", w - 0.06, d - 0.08, 0.13, 0.045, 0.012)
    parts.append(box("fabric", (0, 0.12, 0.01), (w - 0.02, 0.17, d - 0.04), 0.03, 4))
    parts.append(seat_cushion("fabric", w - 0.02, 0.2, 0.52, 5).turn("x", 90).move(0, 0.24 + 0.26, -d / 2 + 0.0))
    for s in (-1, 1):
        side = seat_cushion("fabric", d - 0.02, arm, 0.36, 9 + s, 0.035, 1.0).turn("x", 90).turn("y", 90)
        side.move(s * (w / 2 - arm / 2) - side.points[:, 0].mean(), 0.24 + 0.17 - (side.points[:, 1].max() + side.points[:, 1].min()) / 2, 0)
        parts.append(side)
    each = inner / places
    for i in range(places):
        x = -inner / 2 + each * (i + 0.5)
        parts.append(seat_cushion("fabric", each - 0.004, 0.17, d - 0.24, 20 + i).move(x, seat_h - 0.145, 0.1))
        back = seat_cushion("fabric", each - 0.01, 0.17, 0.4, 30 + i, 0.035, 2.0).turn("x", 90 - 12)
        back.move(x, seat_h + 0.18 - (back.points[:, 1].max() + back.points[:, 1].min()) / 2, -d / 2 + 0.26 - (back.points[:, 2].max() + back.points[:, 2].min()) / 2)
        parts.append(back)
    if places > 1:
        for s, finish in ((-1, "accent"), (1, "linen")):
            p = pillow(finish, 0.45, 0.15, 0.45, 40 + s).turn("x", 90 - 20).turn("y", s * -14)
            p.move(s * (inner / 2 - 0.25), seat_h + 0.215 - (p.points[:, 1].max() + p.points[:, 1].min()) / 2, -d / 2 + 0.42 - (p.points[:, 2].max() + p.points[:, 2].min()) / 2)
            parts.append(p)
    return parts


def armchair(w, d, h):
    """Un fauteuil à structure en bois et coussins."""
    parts = []
    for s in (-1, 1):
        x = s * (w / 2 - 0.022)
        parts.append(tube("wood", bend([(x, 0, d / 2 - 0.08), (x, 0.56, d / 2 - 0.1), (x, 0.57, -d / 2 + 0.16)], 8), 0.017, 12, "y"))
        parts.append(tube("wood", [(x, 0, -d / 2 + 0.05), (x, 0.58, -d / 2 + 0.17)], [0.014, 0.018], 12, "y"))
        parts.append(box("wood", (x, 0.27, 0.0), (0.026, 0.045, d - 0.2), 0.006))
        parts.append(box("wood", (x, 0.572, 0.02), (0.052, 0.022, d - 0.22), 0.01, 3))
    for z in (-d / 2 + 0.13, d / 2 - 0.11):
        parts.append(box("wood", (0, 0.27, z), (w - 0.05, 0.045, 0.026), 0.006))
    seat = seat_cushion("fabricLight", w - 0.1, 0.15, d - 0.2, 61).turn("x", -3)
    parts.append(seat.move(0, 0.31, 0.05))
    back = seat_cushion("fabricLight", w - 0.1, 0.15, 0.44, 62, 0.035, 2.0).turn("x", 90 - 17)
    parts.append(back.move(0, 0.58 - (back.points[:, 1].max() + back.points[:, 1].min()) / 2, -d / 2 + 0.17 - (back.points[:, 2].max() + back.points[:, 2].min()) / 2))
    return parts


def coffee_table(w, d, h):
    top = loft("wood", [ring((0, h - 0.034, 0), w / 2 - 0.02, d / 2 - 0.02, 5, 56), ring((0, h - 0.02, 0), w / 2 - 0.002, d / 2 - 0.002, 5, 56), ring((0, h - 0.004, 0), w / 2, d / 2, 5, 56), ring((0, h, 0), w / 2 - 0.004, d / 2 - 0.004, 5, 56)], grain="x")
    parts = [top] + legs("wood", w - 0.16, d - 0.1, h - 0.03, 0.04, 0.03)
    shelf = box("wood", (0, 0.13, 0), (w - 0.2, 0.012, d - 0.16), 0.004)
    parts.append(shelf)
    parts += [box("booksPale", (-0.22, h, 0.03), (0.29, 0.022, 0.21), 0.002, 1), box("books", (-0.21, h + 0.022, 0.025), (0.25, 0.018, 0.18), 0.002, 1).turn("y", 7, (-0.21, 0, 0.025))]
    parts.append(vase("ceramicWarm", (0.24, h, -0.05), 0.05, 0.15))
    parts += twigs((0.24, h + 0.12, -0.05), 0.24, 4, 5, spread=0.1)
    return parts


def tv(w, d, h):
    body = 0.4
    parts = [box("wood", (0, 0.12, 0), (w, 0.02, d), 0.003), box("wood", (0, 0.5, 0), (w, 0.022, d), 0.003)]
    for s in (-1, 1):
        parts.append(box("wood", (s * (w / 2 - 0.011), 0.14, 0), (0.022, 0.36, d), 0.003, grain="y"))
    parts.append(box("wood", (0, 0.14, -d / 2 + 0.01), (w - 0.044, 0.36, 0.012), 0.002))
    # Deux portes à lames verticales, un casier ouvert au milieu.
    for s in (-1, 1):
        wide = w * 0.34
        x = s * (w / 2 - 0.025 - wide / 2)
        parts.append(box("woodDark", (x, 0.142, d / 2 - 0.028), (wide, 0.356, 0.012), 0.001))
        count = int(wide / 0.022)
        for i in range(count):
            parts.append(box("wood", (x - wide / 2 + (i + 0.5) * wide / count, 0.142, d / 2 - 0.014), (0.014, 0.356, 0.016), 0.002, 1, "y"))
        parts.append(box("wood", (s * (w / 2 - 0.03 - wide - 0.008), 0.14, 0.0), (0.018, 0.36, d - 0.03), 0.002, grain="y"))
    parts.append(box("black", (0.0, 0.142, 0.02), (0.34, 0.05, 0.2), 0.006))
    parts += frame("black", w - 0.2, d - 0.08, 0.12, 0.018)
    parts.append(box("black", (0, 0.522, -0.02), (0.36, 0.01, 0.2), 0.004))
    parts.append(box("black", (0, 0.53, -0.05), (0.06, 0.08, 0.03), 0.004))
    parts.append(box("black", (0, 0.585, -0.06), (1.23, 0.705, 0.022), 0.004))
    parts.append(box("screen", (0, 0.593, -0.0475), (1.214, 0.689, 0.004), 0.001, 1))
    parts.append(vase("ceramic", (w / 2 - 0.16, 0.522, 0.02), 0.045, 0.17))
    return parts


def rug(w, d, h):
    rng = np.random.default_rng(3)
    nx, nz = 44, 30
    points, faces = [], []
    for k in range(nz + 1):
        for i in range(nx + 1):
            edge = min(i, nx - i, k, nz - k)
            points.append((w * (i / nx - 0.5), 0.004 + (0.009 if edge > 0 else 0) + rng.uniform(0, 0.0012), d * (k / nz - 0.5)))
    for k in range(nz):
        for i in range(nx):
            a = k * (nx + 1) + i
            faces.append([a, a + nx + 1, a + nx + 2, a + 1])
    part = Part(points, faces, "rug", angle=180)
    fringe = []
    for s in (-1, 1):
        for i in range(70):
            x = -w / 2 + (i + 0.5) * w / 70
            left = x + rng.uniform(-0.004, 0.004) - 0.007
            near, far = sorted((s * (d / 2 - 0.001), s * (d / 2 - 0.036)))
            # Un brin à plat : seul son dessus se voit.
            flat = [(left, 0.004, near), (left, 0.004, far), (left + 0.014, 0.004, far), (left + 0.014, 0.004, near)]
            fringe.append(Part(flat, [[0, 1, 2, 3]], "rugLight"))
    part.points[:, 2] *= (d - 0.06) / d
    return [part] + fringe


def bookshelf(w, d, h):
    t = 0.022
    parts = [box("wood", (s * (w / 2 - t / 2), 0, 0), (t, h, d), 0.002) for s in (-1, 1)]
    parts.append(box("wood", (0, 0.01, -d / 2 + 0.006), (w - 2 * t, h - 0.02, 0.008), 0.001, grain="y"))
    rows = 5
    step = (h - 0.06 - t) / rows
    for i in range(rows + 1):
        parts.append(box("wood", (0, 0.05 + i * step, 0.004), (w - 2 * t, t, d - 0.012), 0.002))
    parts.append(box("wood", (0, 0, d / 2 - 0.03), (w - 2 * t, 0.05, 0.016), 0.002))
    inner = w - 2 * t
    y = lambda i: 0.05 + i * step + t
    parts += books((-inner * 0.2, y(0), 0), inner * 0.56, step - 0.05, d - 0.03, 11)
    parts.append(basket((inner * 0.3, y(0), 0.0), 0.28, 0.2, d - 0.07))
    parts += books((inner * 0.12, y(1), 0), inner * 0.7, step - 0.05, d - 0.03, 12)
    parts.append(vase("ceramicWarm", (-inner * 0.36, y(1), 0.0), 0.055, 0.2))
    parts += books((-inner * 0.26, y(2), 0), inner * 0.44, step - 0.05, d - 0.03, 13)
    parts.append(bowl("ceramic", (inner * 0.26, y(2), 0.0), 0.09, 0.055))
    parts += books((inner * 0.2, y(3), 0), inner * 0.54, step - 0.05, d - 0.03, 14)
    parts += potted((-inner * 0.33, y(3), 0.01), 0.055, 0.09, 15, 0.13, 14)
    parts += books((-inner * 0.14, y(4), 0), inner * 0.6, step - 0.05, d - 0.03, 16)
    return parts


def basket(at, w, h, d):
    """Un panier tressé, un peu évasé."""
    rings = []
    for i in range(12):
        t = i / 11
        swell = 0.003 * (i % 2)
        rings.append(ring((at[0], at[1] + 0.002 + h * t, at[2]), (w / 2) * (0.93 + 0.07 * t) + swell, (d / 2) * (0.93 + 0.07 * t) + swell, 5, 32))
    rings.append(ring((at[0], at[1] + h, at[2]), w / 2 - 0.012, d / 2 - 0.012, 5, 32))
    rings.append(ring((at[0], at[1] + h * 0.6, at[2]), w / 2 - 0.02, d / 2 - 0.02, 5, 32))
    return loft("wicker", rings)


def potted(at, r, h, seed, size, count):
    """Une petite plante en pot."""
    rng = random.Random(seed)
    parts = [lathe("ceramicWarm", [(r * 0.75, 0), (r * 0.8, 0.003), (r, h), (r * 0.9, h), (r * 0.86, h * 0.85)], at, 24), lathe("soil", [(r * 0.86, h * 0.84), (0.001, h * 0.88)], at, 24)]
    for i in range(count):
        t = i / count
        parts.append(leaf((at[0], at[1] + h * 0.8, at[2]), i * 137.5 + rng.uniform(-12, 12), 1.7 - 1.35 * t + rng.uniform(-0.1, 0.1), size * rng.uniform(0.75, 1.1), size * 0.42, 0.55))
    return parts


def plant(w, d, h):
    """Un ficus lyrata : de grandes feuilles autour de deux troncs fins."""
    rng = random.Random(8)
    r = 0.165
    parts = [
        lathe("pot", [(r * 0.78, 0), (r * 0.8, 0.006), (r * 0.98, 0.26), (r, 0.3), (r * 0.93, 0.3), (r * 0.9, 0.27)], count=40),
        lathe("soil", [(r * 0.92, 0.265), (0.002, 0.275)], count=30),
    ]
    stems = [[(0.02, 0.26, 0), (0.035, 0.6, 0.02), (0.01, 0.95, 0.03), (0.02, 1.16, 0.02)], [(-0.03, 0.26, 0.01), (-0.05, 0.5, -0.01), (-0.035, 0.75, -0.03), (-0.06, 0.96, -0.03)]]
    turn = 0
    for s, path in enumerate(stems):
        path = bend(path, 5)
        parts.append(tube("bark", path, [0.012 - 0.007 * i / len(path) for i in range(len(path))], 9, "y"))
        amount = 30 if s == 0 else 20
        for i in range(amount):
            t = 0.22 + 0.78 * i / (amount - 1)
            p = path[min(len(path) - 1, int(t * (len(path) - 1)))]
            turn += 137.5
            size = rng.uniform(0.17, 0.21) * (1.08 - 0.25 * t)
            # Reste dans l'encombrement du catalogue.
            parts.append(leaf(p, turn, 0.45 + 0.55 * t + rng.uniform(-0.2, 0.2), size, size * 0.68, 0.6))
    return parts


def lamp(w, d, h):
    r = w / 2
    parts = [lathe("black", [(0.14, 0), (0.142, 0.004), (0.14, 0.014), (0.02, 0.02)], count=40), tube("black", [(0, 0.015, 0), (0, h - 0.1, 0)], 0.0075, 12)]
    shade = [(r - 0.01, h - 0.27), (r * 0.8, h - 0.005), (r * 0.8 - 0.004, h - 0.005), (r - 0.014, h - 0.27)]
    parts.append(lathe("shade", shade + [shade[0]], count=48, close=(False, False)))
    parts.append(lathe("bulb", [(0.012, h - 0.2), (0.032, h - 0.165), (0.03, h - 0.135), (0.012, h - 0.11)], count=18))
    return parts


# --- Repas et cuisine ---------------------------------------------------------------------


def chair(x, z, facing):
    """Une chaise en bois au dossier cintré, assise en tissu."""
    parts = []
    for sx in (-1, 1):
        parts.append(tube("wood", [(sx * 0.2, 0, 0.185), (sx * 0.172, 0.43, 0.155)], [0.011, 0.0165], 12, "y"))
        parts.append(tube("wood", bend([(sx * 0.2, 0, -0.205), (sx * 0.175, 0.44, -0.165), (sx * 0.18, 0.79, -0.215)], 6), [0.011] + [0.0165] * 7 + [0.012], 12, "y"))
    parts.append(loft("wood", [ring((0, 0.42, -0.005), 0.185, 0.18, 4.5, 40), ring((0, 0.445, -0.005), 0.2, 0.195, 4.5, 40)], grain="x"))
    parts.append(loft("fabricLight", [ring((0, 0.443, -0.005), 0.198, 0.193, 4.5, 40), ring((0, 0.468, -0.005), 0.201, 0.196, 4.2, 40), ring((0, 0.482, -0.005), 0.18, 0.175, 4, 40), ring((0, 0.486, -0.005), 0.1, 0.1, 3, 40), ring((0, 0.4865, -0.005), 0.01, 0.01, 2, 40)], angle=70))
    # Dossier : une lame courbe.
    points, faces, n = [], [], 14
    for i in range(n + 1):
        t = i / n * 2 - 1
        cx, cz = 0.205 * t, -0.225 - 0.045 * (1 - t * t)
        for dy, dz in ((0.655, 0.008), (0.655, -0.008), (0.795, -0.014), (0.795, 0.002)):
            lift = 0.012 * (1 - t * t) if dy > 0.7 else 0
            points.append((cx, dy + lift, cz + dz))
    for i in range(n):
        for k in range(4):
            a, b = i * 4 + k, i * 4 + (k + 1) % 4
            faces.append([a, b, b + 4, a + 4])
    faces += [[3, 2, 1, 0], [n * 4 + k for k in range(4)]]
    from kit import Part

    parts.append(Part(points, faces, "wood", grain="x", angle=40))
    for p in parts:
        if facing < 0:
            p.turn("y", 180)
        p.move(x, 0, z)
    return parts


def dining(w, side):
    top = 0.7 if side == 1 else 0.84
    parts = [
        loft("wood", [ring((0, 0.715, 0), w / 2 - 0.03, top / 2 - 0.03, 9, 64), ring((0, 0.742, 0), w / 2 - 0.001, top / 2 - 0.001, 9, 64), ring((0, 0.752, 0), w / 2, top / 2, 9, 64), ring((0, 0.755, 0), w / 2 - 0.003, top / 2 - 0.003, 9, 64)], grain="x"),
        box("wood", (0, 0.655, 0), (w - 0.3, 0.06, top - 0.26), 0.003),
    ]
    parts += legs("wood", w - 0.1, top - 0.08, 0.72, 0.058, 0.02)
    for i in range(side):
        x = -w / 2 + (w / side) * (i + 0.5)
        parts += chair(x, -top / 2 - 0.09, 1) + chair(x, top / 2 + 0.09, -1)
    parts.append(bowl("ceramicWarm", (0.02, 0.755, 0.0), 0.14, 0.075))
    for i, (dx, dz) in enumerate(((0.05, 0.03), (-0.045, 0.025), (0.0, -0.05))):
        parts.append(lathe("lemon", [(0.004, 0), (0.02, 0.006), (0.031, 0.026), (0.03, 0.04), (0.012, 0.062), (0.003, 0.068)], (0.02 + dx, 0.777, dz), 16).turn("z", 60 + i * 47, (0.02 + dx, 0.81, dz)))
    return parts


def faucet(x, y, z, reach=0.19, rise=0.3):
    return [
        lathe("steel", [(0.025, 0), (0.026, 0.004), (0.019, 0.02)], (x, y, z), 22),
        tube("steel", bend([(x, y + 0.01, z), (x, y + rise, z), (x, y + rise + 0.02, z + reach), (x, y + rise - 0.09, z + reach)], 9), 0.0115, 14),
        tube("steel", [(x + 0.012, y + 0.055, z), (x + 0.065, y + 0.085, z)], [0.006, 0.0045], 10),
    ]


def kitchen(w, d):
    back = -d / 2
    parts = [box("black", (0, 0, back + 0.25), (w - 0.01, 0.1, 0.48), 0.001)]
    units = max(2, round(w / 0.6))
    wide = w / units
    parts.append(box("front", (0, 0.1, back + 0.275), (w, 0.765, 0.55), 0.001))
    hob, sink = w / 2 - wide / 2, -w / 2 + max(0.42, wide * 0.7)
    for i in range(units):
        x = -w / 2 + wide * (i + 0.5)
        if i == units - 1:
            parts.append(box("oven", (x, 0.235, back + 0.562), (wide - 0.006, 0.59, 0.022), 0.003))
            parts.append(box("screen", (x, 0.3, back + 0.574), (wide - 0.09, 0.36, 0.002), 0.001, 1))
            parts.append(box("front", (x, 0.105, back + 0.562), (wide - 0.006, 0.124, 0.02), 0.002))
            parts.append(tube("steel", [(x - wide * 0.36, 0.735, back + 0.612), (x + wide * 0.36, 0.735, back + 0.612)], 0.007, 12))
            for s in (-1, 1):
                parts.append(tube("steel", [(x + s * wide * 0.33, 0.735, back + 0.57), (x + s * wide * 0.33, 0.735, back + 0.612)], 0.005, 8))
            for s in (-1, 0, 1):
                parts.append(tube("steel", [(x + s * 0.09, 0.79, back + 0.572), (x + s * 0.09, 0.79, back + 0.592)], 0.013, 18))
        else:
            drawers = (0.24, 0.24, 0.235) if i == 1 else (0.722,)
            y = 0.105
            for tall in drawers:
                parts.append(box("front", (x, y, back + 0.562), (wide - 0.005, tall - 0.005, 0.019), 0.0015))
                y += tall
    # Prise de main continue sous le plan de travail.
    parts.append(box("black", (-(wide / 2), 0.83, back + 0.545), (w - wide, 0.034, 0.02), 0.001))
    # Plan de travail, percé pour l'évier.
    top, thick, deep = 0.865, 0.022, 0.62
    sw, sd, sz = 0.5, 0.38, back + 0.33
    for x0, x1, z0, z1 in ((-w / 2, sink - sw / 2, back, back + deep), (sink + sw / 2, w / 2, back, back + deep), (sink - sw / 2, sink + sw / 2, back, sz - sd / 2), (sink - sw / 2, sink + sw / 2, sz + sd / 2, back + deep)):
        parts.append(box("counter", ((x0 + x1) / 2, top, (z0 + z1) / 2), (x1 - x0, thick, z1 - z0), 0.0008, 1, "x"))
    parts.append(loft("steel", [ring((sink, top + thick + 0.001, sz), sw / 2 + 0.006, sd / 2 + 0.006, 9, 48), ring((sink, top + thick + 0.001, sz), sw / 2 - 0.006, sd / 2 - 0.006, 9, 48), ring((sink, top - 0.13, sz), sw / 2 - 0.02, sd / 2 - 0.02, 8, 48), ring((sink, top - 0.15, sz), sw / 2 - 0.05, sd / 2 - 0.05, 6, 48), ring((sink, top - 0.153, sz), 0.03, 0.03, 2, 48)], close=(False, True)))
    parts += faucet(sink, top + thick, back + 0.075)
    parts.append(box("screen", (hob, top + thick - 0.0005, back + 0.32), (min(0.56, wide - 0.02), 0.006, 0.5), 0.002))
    for dx, dz, r in ((-0.13, -0.11, 0.075), (0.13, -0.11, 0.095), (-0.13, 0.12, 0.095), (0.13, 0.12, 0.075)):
        parts.append(lathe("hobRing", [(r, 0), (r, 0.0006), (r - 0.0025, 0.0006), (r - 0.0025, 0)], (hob + dx, top + thick + 0.0055, back + 0.32 + dz), 40, close=(False, False)))
    # Quelques objets du quotidien.
    if w > 2:
        cx = sink + 0.52
        parts.append(box("woodDark", (cx, top + thick + 0.005, back + 0.045), (0.24, 0.33, 0.016), 0.006, grain="y").turn("x", -7, (cx, top + thick, back + 0.05)))
        parts.append(lathe("ceramic", [(0.045, 0), (0.05, 0.005), (0.052, 0.13), (0.045, 0.13), (0.044, 0.03)], (cx + 0.21, top + thick, back + 0.13), 26))
        for k, (dx, dz) in enumerate(((0.012, 0.01), (-0.016, 0.0), (0.006, -0.018))):
            parts.append(tube("wood", [(cx + 0.21, top + thick + 0.03, back + 0.13), (cx + 0.21 + dx * 3, top + thick + 0.27, back + 0.13 + dz * 2)], [0.004, 0.0075], 8, "y"))
    hung = [box("splash", (0, top + thick, back + 0.005), (w, 1.45 - top - thick, 0.01), 0.0006, 1)]
    hung.append(box("front", (0, 1.45, back + 0.165), (w, 0.74, 0.33), 0.001))
    for i in range(units):
        x = -w / 2 + wide * (i + 0.5)
        hung.append(box("wood" if w > 2 and i not in (0, units - 1) else "front", (x, 1.445, back + 0.34), (wide - 0.004, 0.744, 0.019), 0.0015, grain="y"))
    hung.append(box("steel", (hob, 1.43, back + 0.18), (wide - 0.05, 0.02, 0.3), 0.003))
    hung.append(box("strip", (-(wide / 2), 1.442, back + 0.1), (w - wide - 0.06, 0.008, 0.016), 0.001, 1))
    return parts, hung


def fridge(w, d, h):
    parts = [box("steelDark", (0, 0.02, -0.025), (w - 0.004, h - 0.02, d - 0.06), 0.004)]
    split = 0.66
    for y, tall in ((0.05, split - 0.054), (split, h - split)):
        parts.append(box("brushed", (0, y, d / 2 - 0.03), (w, tall - 0.004, 0.055), 0.008, 3, "y"))
    parts.append(box("black", (0, split - 0.006, d / 2 - 0.034), (w - 0.01, 0.008, 0.045), 0.001))
    for y, tall in ((split + 0.05, 0.62), (split - 0.42, 0.36)):
        x = -w / 2 + 0.055
        parts.append(tube("steel", [(x, y, d / 2 + 0.028), (x, y + tall, d / 2 + 0.028)], 0.0085, 12))
        for t in (0.06, tall - 0.06):
            parts.append(tube("steel", [(x, y + t, d / 2 - 0.004), (x, y + t, d / 2 + 0.028)], 0.0055, 8))
    # Les poignées restent dans la profondeur annoncée.
    for p in parts:
        p.points[:, 2] -= 0.03
    return parts


def island(w, d, h):
    parts = [box("black", (0, 0, -0.06), (w - 0.12, 0.09, d - 0.3), 0.001), box("wood", (0, 0.09, -0.06), (w - 0.06, h - 0.115, d - 0.2), 0.002, grain="y")]
    count = 3
    for i in range(count):
        wide = (w - 0.06) / count
        parts.append(box("wood", (-w / 2 + 0.03 + wide * (i + 0.5), 0.095, -0.06 - (d - 0.2) / 2 - 0.009), (wide - 0.004, h - 0.15, 0.018), 0.0015, grain="y"))
    parts.append(box("counter", (0, h - 0.025, 0), (w, 0.025, d), 0.002, 2))
    parts.append(bowl("ceramicWarm", (0.35, h, 0.02), 0.15, 0.08))
    for i, (dx, dz) in enumerate(((0.05, 0.03), (-0.05, 0.02), (0.0, -0.05))):
        parts.append(lathe("lemon", [(0.004, 0), (0.02, 0.006), (0.031, 0.026), (0.03, 0.04), (0.012, 0.062), (0.003, 0.068)], (0.35 + dx, h + 0.024, 0.02 + dz), 16).turn("z", 60 + i * 47, (0.35 + dx, h + 0.057, 0.02 + dz)))
    parts.append(vase("ceramic", (-0.45, h, -0.1), 0.06, 0.22))
    parts += twigs((-0.45, h + 0.18, -0.1), 0.36, 5, 6)
    return parts


# --- Chambre ------------------------------------------------------------------------------


def bedding(w, d, base, pillows, seed, cover="duvet"):
    """Matelas, couette qui retombe et oreillers. `base` : hauteur du sommier."""
    top = base + 0.23
    mattress = seat_cushion("linen", w - 0.04, 0.24, d - 0.09, seed, 0.06, 0.5).move(0, base, 0.025)
    length = d - 0.55
    solid = box("linen", (0, 0, 0.02), (w - 0.03, top, d - 0.08), 0.03, 2)
    duvet = drape(cover, w + 0.42, length + 0.24, 0.05, (0, top + 0.09, d / 2 - length / 2 + 0.09), [solid], seed, 0.042)
    # Tombe le long du lit, sans prendre la place du meuble voisin.
    middle = duvet.points[:, 2].min()
    duvet.move(z=-middle)
    hem(duvet, 2, d / 2 - 0.02 - middle, 0.055)
    duvet.move(z=middle)
    hem(duvet, 0, w / 2 - 0.02, 0.06)
    # Les coins pendent davantage : ils s'arrêtent au-dessus du sol.
    soft, low = base - 0.03, base - 0.16
    y = duvet.points[:, 1]
    deepest = min(y.min(), low - 1e-6)
    duvet.points[:, 1] = np.where(y < soft, soft - (soft - y) * (soft - low) / (soft - deepest), y)
    parts = [mattress, thin(duvet, 0.45)]
    each = (w - 0.1) / pillows
    for i in range(pillows):
        x = -w / 2 + 0.05 + each * (i + 0.5)
        parts.append(pillow("linen", min(each - 0.02, 0.68), 0.17, 0.44, seed + 3 + i).turn("x", 24).move(x, top + 0.055, -d / 2 + 0.31))
        parts.append(pillow(cover, min(each - 0.06, 0.62), 0.16, 0.42, seed + 13 + i).turn("x", 40).move(x + 0.012 * (1 - 2 * (i % 2)), top + 0.1, -d / 2 + 0.43))
    return parts


def bed_double(w, d, h):
    parts = [box("fabric", (0, 0.06, 0.02), (w, 0.24, d - 0.04), 0.02, 3)] + legs("woodDark", w - 0.12, d - 0.16, 0.07, 0.05)
    # Tête de lit capitonnée en panneaux verticaux.
    count = 5
    for i in range(count):
        wide = w / count
        parts.append(seat_cushion("fabric", wide - 0.002, 0.09, h - 0.06, 70 + i, 0.045, 1.2).turn("x", 90).move(-w / 2 + wide * (i + 0.5), 0.06 + (h - 0.06) / 2, -d / 2 + 0.0))
    parts += bedding(w, d, 0.27, 2, 80)
    parts.append(pillow("accent", 0.5, 0.13, 0.32, 95).turn("x", 52).move(0, 0.62, -d / 2 + 0.6))
    return parts


def slats(w, d, h, base=0.0):
    """Un cadre de lit en bois."""
    parts = [box("wood", (s * (w / 2 - 0.0125), base + 0.14, 0), (0.025, 0.16, d - 0.05), 0.003) for s in (-1, 1)]
    parts.append(box("wood", (0, base + 0.14, d / 2 - 0.0125), (w, 0.16, 0.025), 0.003))
    parts.append(box("wood", (0, base + 0.2, 0), (w - 0.06, 0.03, d - 0.08), 0.002))
    return parts


def bed_single(w, d, h):
    parts = slats(w, d, h) + legs("wood", w - 0.01, d - 0.01, 0.15, 0.05, slim=0.8)
    parts.append(box("wood", (0, 0.14, -d / 2 + 0.014), (w, h - 0.14, 0.026), 0.004, 3, "x"))
    return parts + bedding(w - 0.03, d - 0.03, 0.225, 1, 110, "duvetBlue")


def bunk_bed(w, d, h):
    parts = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append(box("wood", (sx * (w / 2 - 0.028), 0, sz * (d / 2 - 0.028)), (0.055, h, 0.055), 0.004, grain="y"))
    for y in (0.22, 1.02):
        for s in (-1, 1):
            parts.append(box("wood", (s * (w / 2 - 0.028), y, 0), (0.026, 0.12, d - 0.11), 0.003))
            parts.append(box("wood", (0, y, s * (d / 2 - 0.028)), (w - 0.11, 0.12, 0.026), 0.003))
        parts.append(box("wood", (0, y + 0.05, 0), (w - 0.07, 0.02, d - 0.07), 0.002))
    for s in (-1, 1):
        for y in (1.34, 1.52):
            parts.append(box("wood", (s * (w / 2 - 0.028), y, -0.12 if s > 0 else 0), (0.022, 0.07, d - (0.55 if s > 0 else 0.11)), 0.003))
        parts.append(box("wood", (0, 1.52, s * (d / 2 - 0.028)), (w - 0.11, 0.07, 0.022), 0.003))
    for i in range(5):
        parts.append(tube("wood", [(w / 2 - 0.03, 0.42 + i * 0.24, d / 2 - 0.44), (w / 2 - 0.03, 0.42 + i * 0.24, d / 2 - 0.05)], 0.016, 12, "z"))
    parts.append(box("wood", (w / 2 - 0.028, 0.3, d / 2 - 0.45), (0.03, h - 0.32, 0.035), 0.003, grain="y"))
    for base, cover, seed in ((0.29, "duvetBlue", 120), (1.09, "duvet", 130)):
        parts.append(seat_cushion("linen", w - 0.12, 0.16, d - 0.13, seed, 0.06, 0.4).move(0, base, 0))
        parts.append(seat_cushion(cover, w - 0.1, 0.1, d - 0.68, seed + 1, 0.05, 1.6).move(0, base + 0.12, 0.27))
        parts.append(pillow("linen", 0.62, 0.13, 0.4, seed + 2).move(0, base + 0.15, -d / 2 + 0.32))
    return parts


def crib(w, d, h):
    parts = legs("wood", w, d, h, 0.042, slim=0.9)
    for s in (-1, 1):
        for y in (0.3, h - 0.05):
            parts.append(tube("wood", [(s * (w / 2 - 0.021), y, -d / 2 + 0.03), (s * (w / 2 - 0.021), y, d / 2 - 0.03)], 0.014, 12, "z"))
            parts.append(tube("wood", [(-w / 2 + 0.03, y, s * (d / 2 - 0.021)), (w / 2 - 0.03, y, s * (d / 2 - 0.021))], 0.014, 12, "x"))
        for i in range(1, 12):
            z = -d / 2 + i * d / 12
            parts.append(tube("wood", [(s * (w / 2 - 0.021), 0.3, z), (s * (w / 2 - 0.021), h - 0.05, z)], 0.0065, 8, "y"))
        for i in range(1, 6):
            x = -w / 2 + i * w / 6
            parts.append(tube("wood", [(x, 0.3, s * (d / 2 - 0.021)), (x, h - 0.05, s * (d / 2 - 0.021))], 0.0065, 8, "y"))
    parts.append(box("wood", (0, 0.29, 0), (w - 0.06, 0.02, d - 0.06), 0.002))
    parts.append(seat_cushion("linen", w - 0.07, 0.12, d - 0.07, 140, 0.04, 0.5).move(0, 0.31, 0))
    parts.append(seat_cushion("duvet", w - 0.08, 0.05, d * 0.5, 141, 0.035, 1.6).move(0, 0.41, d * 0.21))
    return parts


def nightstand(w, d, h):
    parts = legs("wood", w - 0.02, d - 0.02, 0.17, 0.034, 0.006)
    parts += [box("wood", (0, 0.16, 0), (w, 0.018, d), 0.003), box("wood", (0, h - 0.018, 0), (w, 0.018, d), 0.003)]
    for s in (-1, 1):
        parts.append(box("wood", (s * (w / 2 - 0.009), 0.178, 0), (0.018, h - 0.196, d), 0.002, grain="y"))
    parts.append(box("wood", (0, 0.178, -d / 2 + 0.006), (w - 0.036, h - 0.196, 0.008), 0.001))
    parts.append(box("wood", (0, 0.33, d / 2 - 0.012), (w - 0.042, h - 0.352, 0.018), 0.002))
    parts.append(box("wood", (0, 0.316, 0), (w - 0.036, 0.012, d - 0.02), 0.001))
    parts.append(tube("black", [(0, 0.33 + (h - 0.352) / 2, d / 2 - 0.004), (0, 0.33 + (h - 0.352) / 2, d / 2 + 0.012)], 0.008, 14))
    parts += [box("booksPale", (0.0, 0.178, 0.0), (0.2, 0.025, 0.15), 0.002, 1), box("booksWarm", (0.01, 0.203, 0.0), (0.19, 0.02, 0.14), 0.002, 1)]
    # La lampe de chevet.
    parts.append(lathe("ceramicWarm", [(0.045, 0), (0.05, 0.004), (0.058, 0.05), (0.04, 0.11), (0.012, 0.13)], (0, h, -0.04), 28))
    parts.append(lathe("shade", [(0.09, h + 0.135), (0.065, h + 0.255), (0.0625, h + 0.255), (0.0875, h + 0.135), (0.09, h + 0.135)], (0, 0, -0.04), 36, close=(False, False)))
    return parts


def wardrobe(w, d, h, doors):
    parts = [box("white", (0, 0.0, -0.012), (w, h, d - 0.026), 0.0015), ]
    wide = w / doors
    for i in range(doors):
        x = -w / 2 + wide * (i + 0.5)
        parts.append(box("white", (x, 0.062, d / 2 - 0.0135), (wide - 0.004, h - 0.066, 0.019), 0.0015))
        side = 1 if i % 2 == 0 else -1
        at = x + side * (wide / 2 - 0.035)
        parts.append(box("wood", (at, h * 0.36, d / 2 + 0.002), (0.022, 0.62, 0.014), 0.005, 3, "y"))
    parts.append(box("black", (0, 0.056, d / 2 - 0.0245), (w - 0.004, h - 0.06, 0.003), 0.0005, 1))
    return parts


def drawers(w, d, h, rows, columns=1, finish="wood"):
    parts = legs(finish, w - 0.04, d - 0.04, 0.15, 0.042, 0.012)
    parts += [box(finish, (0, 0.14, 0), (w, 0.02, d), 0.003), box(finish, (0, h - 0.022, 0), (w, 0.022, d), 0.004)]
    for s in (-1, 1):
        parts.append(box(finish, (s * (w / 2 - 0.01), 0.16, 0), (0.02, h - 0.182, d), 0.002, grain="y"))
    parts.append(box("black", (0, 0.16, -0.01), (w - 0.04, h - 0.182, d - 0.03), 0.001))
    tall, wide = (h - 0.182) / rows, (w - 0.04) / columns
    for r in range(rows):
        for c in range(columns):
            x, y = -w / 2 + 0.02 + wide * (c + 0.5), 0.16 + tall * r
            parts.append(box(finish, (x, y + 0.002, d / 2 - 0.012), (wide - 0.005, tall - 0.004, 0.018), 0.002, grain="x"))
            for s in (-1, 1) if columns == 1 and w > 0.7 else (0,):
                k = x + s * wide * 0.25
                parts.append(tube("black", [(k, y + tall / 2, d / 2 - 0.004), (k, y + tall / 2, d / 2 + 0.014)], [0.006, 0.0105], 16))
    return parts


def dresser(w, d, h):
    parts = drawers(w, d, h, 3)
    parts.append(vase("ceramic", (0.34, h, 0), 0.07, 0.24))
    parts += twigs((0.34, h + 0.2, 0), 0.34, 6, 7)
    parts += [box("booksPale", (-0.3, h, 0.0), (0.24, 0.03, 0.17), 0.002, 1), box("booksOlive", (-0.29, h + 0.03, 0.0), (0.21, 0.022, 0.15), 0.002, 1)]
    parts.append(bowl("ceramicWarm", (-0.02, h, 0.05), 0.07, 0.035))
    return parts


def desk(w, d, h):
    back = -d / 2
    parts = [box("wood", (0, 0.72, back + 0.3), (w, 0.024, 0.6), 0.004, 3)] + frame("black", w - 0.06, 0.54, 0.72, 0.025, back + 0.3)
    parts.append(box("black", (0, 0.66, back + 0.04), (w - 0.1, 0.04, 0.02), 0.002))
    # Écran, clavier, souris, carnet, pot à crayons.
    parts.append(lathe("steelDark", [(0.1, 0), (0.1, 0.006), (0.012, 0.01)], (0, 0.744, back + 0.15), 32))
    parts.append(box("steelDark", (0, 0.75, back + 0.13), (0.035, 0.2, 0.01), 0.002))
    parts.append(box("black", (0, 0.85, back + 0.15), (0.54, 0.315, 0.012), 0.004))
    parts.append(box("screen", (0, 0.857, back + 0.1565), (0.528, 0.301, 0.002), 0.0008, 1))
    parts.append(box("white", (-0.03, 0.744, back + 0.4), (0.36, 0.012, 0.115), 0.004))
    parts.append(loft("white", [ring((0.22, 0.744, back + 0.4), 0.028, 0.048, 2.6, 22), ring((0.22, 0.762, back + 0.4), 0.026, 0.045, 2.4, 22), ring((0.22, 0.77, back + 0.39), 0.012, 0.022, 2, 22)], angle=80))
    parts.append(box("booksOlive", (-0.42, 0.744, back + 0.33), (0.15, 0.016, 0.21), 0.002, 1).turn("y", 9, (-0.42, 0, back + 0.33)))
    parts.append(lathe("ceramicWarm", [(0.034, 0), (0.036, 0.003), (0.038, 0.095), (0.034, 0.095), (0.033, 0.01)], (0.46, 0.744, back + 0.14), 24))
    for i, f in enumerate(("wood", "black", "booksWarm")):
        parts.append(tube(f, [(0.46, 0.76, back + 0.14), (0.445 + i * 0.016, 0.9, back + 0.13 + i * 0.012)], 0.0035, 7))
    # La chaise de bureau.
    z = 0.21
    for i in range(5):
        a = math.radians(i * 72 + 18)
        parts.append(tube("black", [(0, 0.1, z), (0.2 * math.cos(a), 0.065, z + 0.2 * math.sin(a))], [0.018, 0.01], 10))
        parts.append(tube("black", [(0.2 * math.cos(a) - 0.011, 0.026, z + 0.2 * math.sin(a)), (0.2 * math.cos(a) + 0.011, 0.026, z + 0.2 * math.sin(a))], 0.025, 16))
    parts.append(tube("steelDark", [(0, 0.08, z), (0, 0.42, z)], 0.02, 16))
    parts.append(loft("fabric", [ring((0, 0.42, z), 0.2, 0.19, 3.4, 40), ring((0, 0.44, z), 0.232, 0.222, 3.4, 40), ring((0, 0.475, z), 0.234, 0.224, 3.2, 40), ring((0, 0.492, z - 0.003), 0.2, 0.19, 3, 40), ring((0, 0.49, z - 0.005), 0.1, 0.1, 2.5, 40), ring((0, 0.489, z - 0.005), 0.01, 0.01, 2, 40)], angle=80))
    points, faces, n, m = [], [], 14, 8
    for side in (0, 1):
        for j in range(m + 1):
            for i in range(n + 1):
                t, v = i / n * 2 - 1, j / m
                wide = 0.215 * (1 - 0.12 * (2 * v - 1) ** 4 - 0.1 * v)
                corner = 1 - 0.16 * max(0, abs(t) - 0.75) / 0.25 * (abs(2 * v - 1) ** 4)
                points.append((wide * t * corner, 0.6 + 0.4 * v, z + 0.235 - 0.075 * t * t - 0.03 * (1 - v) ** 2 + (0 if side else 0.034)))
    size = (n + 1) * (m + 1)
    for j in range(m):
        for i in range(n):
            a = j * (n + 1) + i
            faces.append([a, a + 1, a + n + 2, a + n + 1])
            faces.append([size + a, size + a + n + 1, size + a + n + 2, size + a + 1])
    edge = [j for j in range(n + 1)] + [(j + 1) * (n + 1) + n for j in range(m)] + [m * (n + 1) + n - 1 - i for i in range(n)] + [(m - 1 - j) * (n + 1) for j in range(m - 1)]
    for i in range(len(edge)):
        a, b = edge[i], edge[(i + 1) % len(edge)]
        faces.append([a, a + size, b + size, b])
    from kit import Part

    parts.append(Part(points, faces, "fabric", angle=60))
    parts.append(tube("black", bend([(0, 0.415, z + 0.04), (0, 0.415, z + 0.265), (0, 0.72, z + 0.272)], 8), 0.0125, 12))
    return parts


# --- Salle de bains et rangement ----------------------------------------------------------


def bathtub(w, d, h):
    rim = 0.05
    n = 72
    outer = lambda y, inset=0: ring((0, y, 0), w / 2 - inset, d / 2 - inset, 24, n)
    parts = [loft("ceramic", [outer(0.0, 0.008), outer(h - 0.03, 0.008), outer(h - 0.028), outer(h - 0.006), outer(h, 0.006), ring((0, h, 0), w / 2 - rim, d / 2 - rim, 5, n), ring((0, h - 0.012, 0), w / 2 - rim - 0.014, d / 2 - rim - 0.012, 4.6, n), ring((0.02, h - 0.24, 0), w / 2 - rim - 0.08, d / 2 - rim - 0.045, 4, n), ring((0.03, 0.16, 0), w / 2 - rim - 0.17, d / 2 - rim - 0.09, 3.4, n), ring((0.03, 0.135, 0), w / 2 - rim - 0.28, d / 2 - rim - 0.16, 3, n), ring((0.03, 0.13, 0), 0.02, 0.02, 2, n)], angle=30)]
    x = -w / 2 + 0.045
    parts.append(tube("steel", [(x, h, -0.075), (x, h + 0.06, -0.075)], 0.013, 14))
    parts.append(tube("steel", [(x, h, 0.075), (x, h + 0.06, 0.075)], 0.013, 14))
    parts.append(tube("steel", [(x, h + 0.075, -0.125), (x, h + 0.075, 0.125)], 0.021, 18))
    parts.append(tube("steel", bend([(x, h + 0.07, 0), (x + 0.11, h + 0.075, 0), (x + 0.13, h + 0.035, 0)], 6), 0.012, 14))
    parts.append(lathe("steel", [(0.03, 0), (0.03, 0.003), (0.004, 0.004)], (-0.44, 0.137, 0), 26))
    return parts


def shower(w, d, h):
    parts = [box("ceramic", (0, 0, 0), (w, 0.032, d), 0.006, 3), box("steelDark", (0, 0.0325, -d / 2 + 0.09), (0.3, 0.002, 0.07), 0.001, 1)]
    parts.append(box("glass", (w / 2 - 0.006, 0.034, 0), (0.008, h - 0.034, d - 0.01), 0.0008, 1))
    parts.append(box("glass", (-w / 4, 0.034, d / 2 - 0.006), (w / 2 - 0.004, h - 0.034, 0.008), 0.0008, 1))
    for a, b in (((w / 2 - 0.006, h - 0.004, -d / 2), (w / 2 - 0.006, h - 0.004, d / 2 - 0.004)), ((-w / 2, h - 0.004, d / 2 - 0.006), (w / 2 - 0.004, h - 0.004, d / 2 - 0.006))):
        parts.append(tube("steel", [a, b], 0.007, 10))
    z = -d / 2 + 0.05
    parts.append(tube("steel", bend([(0.0, 1.02, z), (0.0, h + 0.1, z), (0, h + 0.1, z + 0.32)], 10), 0.0105, 14))
    parts.append(lathe("steel", [(0.115, 0), (0.118, 0.003), (0.118, 0.009), (0.02, 0.018)], (0, h + 0.065, z + 0.32), 44))
    parts.append(tube("steel", [(-0.14, 1.03, z + 0.005), (0.14, 1.03, z + 0.005)], 0.021, 20))
    for y in (1.35, 1.75):
        parts.append(tube("steel", [(0, y, -d / 2), (0, y, z)], 0.008, 10))
    parts.append(lathe("steel", [(0.045, 0), (0.048, 0.006), (0.02, 0.026)], (0.1, 1.62, z + 0.05), 26).turn("x", 60, (0.1, 1.62, z + 0.05)))
    parts.append(tube("steel", [(0.1, 1.43, z + 0.02), (0.1, 1.62, z + 0.045)], 0.009, 12))
    hose = [(0.1, 1.43, z + 0.02), (0.13, 1.15, z + 0.05), (0.14, 0.78, z + 0.06), (0.07, 0.72, z + 0.05), (0.04, 0.95, z + 0.02), (0.05, 1.02, z + 0.01)]
    parts.append(tube("steel", bend(hose, 8), 0.0065, 10))
    return parts


def washbasin(w, d, h):
    front = d / 2
    parts = [box("wood", (0, 0.3, -0.008), (w - 0.004, 0.44, d - 0.02), 0.002, grain="x")]
    for i in range(2):
        parts.append(box("wood", (0, 0.303 + i * 0.217, front - 0.017), (w - 0.008, 0.212, 0.018), 0.002, grain="x"))
    parts.append(box("black", (0, 0.3, front - 0.028), (w - 0.012, 0.438, 0.004), 0.0005, 1))
    n = 72
    top = 0.855
    parts.append(loft("ceramic", [ring((0, 0.742, 0), w / 2, d / 2 - 0.002, 26, n), ring((0, top - 0.006, 0), w / 2, d / 2 - 0.002, 26, n), ring((0, top, 0), w / 2 - 0.006, d / 2 - 0.008, 24, n), ring((0, top, 0.035), 0.265, 0.155, 5, n), ring((0, top - 0.01, 0.035), 0.257, 0.147, 5, n), ring((0, top - 0.075, 0.035), 0.225, 0.12, 4, n), ring((0, top - 0.092, 0.03), 0.15, 0.07, 3, n), ring((0, top - 0.095, 0.03), 0.018, 0.018, 2, n)], close=(True, True), angle=30))
    parts.append(lathe("steel", [(0.022, 0), (0.022, 0.003), (0.004, 0.004)], (0, top - 0.094, 0.03), 22))
    z = -d / 2 + 0.065
    parts.append(tube("steel", bend([(0, top, z), (0, top + 0.13, z), (0, top + 0.135, z + 0.13), (0, top + 0.115, z + 0.135)], 7), 0.013, 16))
    parts.append(tube("steel", [(0, top + 0.13, z), (0, top + 0.175, z - 0.012)], [0.009, 0.006], 12))
    parts.append(lathe("amber", [(0.028, 0), (0.03, 0.003), (0.03, 0.1), (0.011, 0.118), (0.011, 0.135)], (0.31, top, z + 0.0), 24))
    parts.append(tube("black", bend([(0.31, top + 0.13, z), (0.31, top + 0.165, z), (0.31, top + 0.165, z + 0.04)], 5), 0.005, 10))
    parts.append(lathe("ceramicWarm", [(0.032, 0), (0.034, 0.003), (0.034, 0.095), (0.03, 0.095), (0.029, 0.01)], (-0.31, top, z + 0.01), 24))
    hung = [box("black", (0, 1.13, -d / 2 + 0.011), (w - 0.05, 0.76, 0.02), 0.003), box("mirror", (0, 1.136, -d / 2 + 0.0225), (w - 0.062, 0.748, 0.002), 0.0005, 1)]
    hung += [box("black", (0, 1.95, -d / 2 + 0.02), (0.42, 0.022, 0.03), 0.003), box("strip", (0, 1.944, -d / 2 + 0.036), (0.4, 0.012, 0.022), 0.002, 1)]
    return parts, hung


def toilet(w, d, h):
    n = 48
    back = -d / 2
    parts = [box("ceramic", (0, 0.4, back + 0.085), (w, h - 0.42, 0.165), 0.028, 5), box("ceramic", (0, h - 0.022, back + 0.086), (w + 0.006, 0.026, 0.172), 0.01, 4)]
    parts.append(lathe("steel", [(0.02, 0), (0.02, 0.006), (0.004, 0.008)], (0, h + 0.003, back + 0.086), 24))
    c = 0.09
    parts.append(loft("ceramic", [ring((0, 0, -0.01), 0.105, 0.2, 3.2, n), ring((0, 0.02, -0.01), 0.1, 0.195, 3.2, n), ring((0, 0.18, 0.0), 0.105, 0.2, 3, n), ring((0, 0.3, 0.04), 0.155, 0.235, 2.6, n), ring((0, 0.375, c - 0.02), 0.176, 0.245, 2.4, n), ring((0, 0.4, c - 0.02), 0.18, 0.248, 2.4, n)], angle=60))
    parts.append(loft("ceramic", [ring((0, 0.402, c - 0.018), 0.182, 0.25, 2.4, n), ring((0, 0.418, c - 0.018), 0.184, 0.252, 2.4, n), ring((0, 0.421, c - 0.018), 0.178, 0.246, 2.4, n)], angle=40))
    parts.append(loft("ceramic", [ring((0, 0.424, c - 0.018), 0.18, 0.248, 2.4, n), ring((0, 0.438, c - 0.018), 0.183, 0.251, 2.4, n), ring((0, 0.447, c - 0.02), 0.165, 0.232, 2.4, n), ring((0, 0.449, c - 0.02), 0.08, 0.12, 2.2, n), ring((0, 0.4495, c - 0.02), 0.01, 0.01, 2, n)], angle=60))
    return parts


def washer(w, d, h):
    front = d / 2
    parts = [box("white", (0, 0.012, -0.012), (w, h - 0.012, d - 0.024), 0.008, 3)]
    parts += [box("black", (sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.07)), (0.035, 0.014, 0.035), 0.002, 1) for sx in (-1, 1) for sz in (-1, 1)]
    parts.append(box("steelDark", (0.07, h - 0.108, front - 0.018), (w * 0.5, 0.07, 0.014), 0.003))
    parts.append(box("screen", (0.09, h - 0.096, front - 0.01), (0.12, 0.046, 0.001), 0.0004, 1))
    parts.append(box("white", (-w / 2 + 0.1, h - 0.11, front - 0.018), (0.16, 0.075, 0.014), 0.003))
    y = 0.4
    knob = lathe("steel", [(0.026, 0), (0.026, 0.016), (0.022, 0.02), (0.002, 0.021)], (0, 0, 0), 30).turn("x", 90).move(w / 2 - 0.09, h - 0.072, front - 0.013)
    parts.append(knob)
    ringed = lathe("steelDark", [(0.21, 0), (0.212, 0.012), (0.2, 0.024), (0.165, 0.026), (0.152, 0.018), (0.15, 0.0)], (0, 0, 0), 56, close=(False, False)).turn("x", 90).move(0, y, front - 0.026)
    parts.append(ringed)
    dome = lathe("screen", [(0.152, 0.008), (0.14, 0.003), (0.1, -0.003), (0.05, -0.006), (0.002, -0.007)], (0, 0, 0), 48, close=(False, True)).turn("x", 90).move(0, y, front - 0.012)
    parts.append(dome)
    return parts


def console(w, d, h):
    parts = [box("wood", (0, h - 0.026, 0), (w, 0.026, d), 0.004, 3)] + legs("wood", w - 0.03, d - 0.02, h - 0.02, 0.036, 0.0, slim=0.75)
    parts.append(box("wood", (0, h - 0.15, -0.005), (w - 0.05, 0.126, d - 0.03), 0.002))
    for s in (-1, 1):
        parts.append(box("wood", (s * (w - 0.05) / 4, h - 0.146, d / 2 - 0.018), ((w - 0.05) / 2 - 0.004, 0.118, 0.014), 0.002))
        parts.append(tube("black", [(s * (w - 0.05) / 4, h - 0.087, d / 2 - 0.012), (s * (w - 0.05) / 4, h - 0.087, d / 2 + 0.006)], [0.006, 0.0105], 16))
    parts.append(box("wood", (0, 0.17, 0), (w - 0.06, 0.016, d - 0.04), 0.003))
    parts += [basket((-0.17, 0.186, 0.0), 0.3, 0.18, d - 0.08)]
    parts.append(vase("ceramicWarm", (-0.27, h, 0), 0.065, 0.24))
    parts += twigs((-0.27, h + 0.2, 0), 0.36, 9, 7, spread=0.13)
    parts.append(bowl("ceramic", (0.2, h, 0.03), 0.08, 0.035))
    frame_ = lathe("black", [(0.3, 0), (0.3, 0.018), (0.29, 0.02), (0.29, 0.008), (0.285, 0.008)], (0, 0, 0), 64, close=(False, False)).turn("x", 90).move(0.08, h + 0.6, -d / 2)
    glass = lathe("mirror", [(0.291, 0.009), (0.002, 0.0091)], (0, 0, 0), 64, close=(False, True)).turn("x", 90).move(0.08, h + 0.6, -d / 2)
    return parts, [frame_, glass]


def shelf(w, d, h):
    parts = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append(box("black", (sx * (w / 2 - 0.0125), 0, sz * (d / 2 - 0.0125)), (0.025, h, 0.025), 0.002))
    rows = 4
    step = (h - 0.12) / rows
    for i in range(rows + 1):
        parts.append(box("wood", (0, 0.08 + i * step, 0), (w - 0.012, 0.022, d - 0.012), 0.003))
    y = lambda i: 0.102 + i * step
    parts += [basket((s * 0.22, y(0), 0), 0.38, 0.26, d - 0.06) for s in (-1, 1)]
    for i in range(3):
        parts.append(seat_cushion("linen" if i % 2 == 0 else "duvet", 0.36, 0.07, 0.28, 160 + i, 0.045, 0.7).move(-0.21, y(1) + i * 0.066, 0))
    parts.append(basket((0.22, y(1), 0), 0.36, 0.24, d - 0.08))
    parts += [box("booksPale", (-0.2, y(2), 0), (0.38, 0.24, d - 0.08), 0.004), box("booksPale", (0.22, y(2), 0), (0.36, 0.2, d - 0.08), 0.004)]
    parts.append(basket((-0.2, y(3), 0), 0.4, 0.24, d - 0.06))
    parts += books((0.2, y(3), 0), 0.36, 0.3, d - 0.1, 21)
    return parts


def build(kind, w, d, h):
    """Tous les morceaux d'un meuble : ceux qui sont posés, et ceux qui sont accrochés."""
    make = {
        "sofa": lambda: sofa(w, d, h, 3), "sofa_small": lambda: sofa(w, d, h, 2), "armchair": lambda: armchair(w, d, h),
        "coffee_table": lambda: coffee_table(w, d, h), "tv": lambda: tv(w, d, h), "rug": lambda: rug(w, d, h),
        "bookshelf": lambda: bookshelf(w, d, h), "plant": lambda: plant(w, d, h), "lamp": lambda: lamp(w, d, h),
        "dining_2": lambda: dining(w, 1), "dining_4": lambda: dining(w, 2), "dining_6": lambda: dining(w, 3),
        "kitchen_large": lambda: kitchen(w, d), "kitchen": lambda: kitchen(w, d), "kitchen_small": lambda: kitchen(w, d),
        "fridge": lambda: fridge(w, d, h), "island": lambda: island(w, d, h), "bed_double": lambda: bed_double(w, d, h),
        "bed_single": lambda: bed_single(w, d, h), "bunk_bed": lambda: bunk_bed(w, d, h), "crib": lambda: crib(w, d, h),
        "nightstand": lambda: nightstand(w, d, h), "wardrobe": lambda: wardrobe(w, d, h, 3), "wardrobe_small": lambda: wardrobe(w, d, h, 2),
        "dresser": lambda: dresser(w, d, h), "desk": lambda: desk(w, d, h), "bathtub": lambda: bathtub(w, d, h),
        "shower": lambda: shower(w, d, h), "washbasin": lambda: washbasin(w, d, h), "toilet": lambda: toilet(w, d, h),
        "washer": lambda: washer(w, d, h), "console": lambda: console(w, d, h), "shelf": lambda: shelf(w, d, h),
    }[kind]()
    placed, hung = make if isinstance(make, tuple) else (make, [])
    return placed, hung
