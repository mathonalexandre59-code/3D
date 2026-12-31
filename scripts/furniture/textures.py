"""Fabrique les matières : `python textures.py <dossier> [noms…]`.

Tout est calculé, aucune photo : cernes du bois, trames des tissus, joints des carreaux. Chaque
image se répète sans couture. `<nom>.webp` : la couleur ; `<nom>_n.webp` : le relief.
"""
import sys

import numpy as np
from PIL import Image

TAU = 2 * np.pi


def srgb(hexa):
    v = np.array([int(hexa[i : i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def save_color(out, name, linear, quality=84):
    v = np.clip(linear, 0, 1)
    v = np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)
    Image.fromarray((v * 255 + 0.5).astype("uint8")).save(f"{out}/{name}.webp", quality=quality, method=6)


def save_relief(out, name, height, meters, quality=88):
    """Du relief en mètres à une image de normales. L'axe vertical de l'image descend."""
    rows, columns = height.shape
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * meters[0] / columns)
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * meters[1] / rows)
    n = np.stack([-dx, dy, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype("uint8")).save(f"{out}/{name}_n.webp", quality=quality, method=6)


def noise(shape, scale, seed, sharp=2.0):
    """Un bruit doux qui se répète. `scale` : taille des taches en pixels, (verticale, horizontale)."""
    rng = np.random.default_rng(seed)
    f = np.fft.rfft2(rng.normal(size=shape))
    ky = np.fft.fftfreq(shape[0])[:, None] * scale[0]
    kx = np.fft.rfftfreq(shape[1])[None, :] * scale[1]
    f *= np.exp(-((ky**2 + kx**2) * 4) ** (sharp / 2))
    v = np.fft.irfft2(f, shape)
    return (v - v.mean()) / v.std()


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    out = np.zeros((*t.shape, 3))
    for c in range(3):
        out[..., c] = np.interp(t, [s[0] for s in stops], [s[1][c] for s in stops])
    return out


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# --- Bois -------------------------------------------------------------------------------------


def board(rows, columns, per_meter, seed, cathedral):
    """Une planche sciée dans un tronc : les cernes, les fibres, les pores. Fil horizontal."""
    rng = np.random.default_rng(seed)
    v = (np.arange(rows) / per_meter)[:, None]
    u = (np.arange(columns) / per_meter)[None, :]
    wide = rows / per_meter
    slow = lambda s, a, k: a * noise((rows, columns), (per_meter * 0.12, per_meter * s), seed * 17 + k)
    # Distance au cœur du tronc : proche, le dessin fait des flammes ; loin, il est droit.
    center = wide * rng.uniform(0.3, 0.7) if cathedral else wide * rng.choice([-1, 1]) * rng.uniform(1.2, 2.2)
    depth = rng.uniform(0.008, 0.02) if cathedral else rng.uniform(0.02, 0.08)
    lean = rng.uniform(0.012, 0.028) * rng.choice([-1, 1]) if cathedral else rng.uniform(-0.01, 0.01)
    start = rng.uniform(0, columns / per_meter)
    across = v - center + slow(0.7, 0.0035, 1) + slow(0.2, 0.0007, 2)
    down = depth + np.abs(lean * (u - start)) + slow(0.5, 0.0025, 3)
    radius = np.hypot(across, down)
    step = rng.uniform(0.0034, 0.0052)
    ring = radius / step + 0.35 * noise((rows, columns), (per_meter * 0.03, per_meter * 0.4), seed * 17 + 4)
    phase = ring - np.floor(ring)
    late = smooth(0.35, 0.92, phase) * (1 - smooth(0.94, 1.0, phase))
    # Chaque cerne a sa force.
    index = np.floor(ring).astype(int)
    strength = np.random.default_rng(seed + 5).uniform(0.35, 1.0, index.max() - index.min() + 2)[index - index.min()]
    fibre = noise((rows, columns), (per_meter * 0.0011, per_meter * 0.07), seed * 17 + 6)
    fine = noise((rows, columns), (per_meter * 0.0007, per_meter * 0.018), seed * 17 + 7)
    pores = smooth(1.55, 2.3, noise((rows, columns), (per_meter * 0.0009, per_meter * 0.007), seed * 17 + 8)) * (1 - late * 0.8)
    broad = noise((rows, columns), (per_meter * 0.05, per_meter * 0.5), seed * 17 + 9)
    tone = 0.36 + 0.3 * late * strength + 0.06 * fibre + 0.035 * fine + 0.05 * broad
    return tone, pores


OAK = [(0, "#dcc6a6"), (0.35, "#cbb08b"), (0.7, "#b2946d"), (1, "#947552")]
WALNUT = [(0, "#96755a"), (0.35, "#7a5a42"), (0.7, "#5d4231"), (1, "#432e22")]
palette = lambda stops: [(t, srgb(c)) for t, c in stops]


def parquet(out, size=2048, meters=2.4, count=14):
    """Des lames décalées : deux par rangée, le motif se répète."""
    rng = np.random.default_rng(4)
    tone, pore, height = np.zeros((size, size)), np.zeros((size, size)), np.zeros((size, size))
    edges = np.round(np.linspace(0, size, count + 1)).astype(int)
    shades = np.zeros((size, size))
    per = size / meters
    bevel = 0.0016 * per
    for r in range(count):
        a, b = edges[r], edges[r + 1]
        joint = int(rng.uniform(0, size))
        half = int(size * rng.uniform(0.4, 0.6))
        for k, (start, length) in enumerate(((joint, half), (joint + half, size - half))):
            t, p = board(b - a, length, per, 100 + r * 2 + k, rng.random() < 0.45)
            columns = np.arange(start, start + length) % size
            tone[a:b][:, columns] = t
            pore[a:b][:, columns] = p
            shades[a:b][:, columns] = rng.normal(0, 1)
            y = np.arange(b - a)[:, None] + 0.5
            x = np.arange(length)[None, :] + 0.5
            edge = np.minimum(np.minimum(y, (b - a) - y), np.minimum(x, length - x))
            height[a:b][:, columns] = np.minimum(edge / bevel, 1)
    seam = 1 - smooth(0.0, 1.0, height)
    for name, stops in (("oak", OAK), ("walnut", WALNUT)):
        color = ramp(tone + shades * 0.045, palette(stops))
        color *= (1 - pore * 0.28)[..., None] * (1 + shades * 0.055)[..., None] * (1 - seam * 0.62)[..., None]
        save_color(out, name, color, 80)
    fine = noise((size, size), (1.6, 40), 5)
    save_relief(out, "planks", height * 0.0011 - pore * 0.00016 + fine * 0.000018, (meters, meters), 84)


def veneer(out, size=1024, meters=1.2):
    """Placage clair des meubles : un fil presque droit."""
    per = size / meters
    tone, pore = board(size, size, per, 7, True)
    # Les bords se répondent : l'image est répétée en miroir.
    color = ramp(tone - 0.04, palette(OAK)) * (1 - pore * 0.22)[..., None]
    save_color(out, "veneer", color, 84)


# --- Tissus -----------------------------------------------------------------------------------


def weave(out, name, size, meters, threads, relief, seed, mix):
    """Une toile : fils de chaîne et de trame qui se croisent, irréguliers."""
    v, u = np.mgrid[0:size, 0:size] / size
    wobble = 0.16
    x = u * threads + wobble * noise((size, size), (size / 3, size / threads * 2), seed)
    y = v * threads + wobble * noise((size, size), (size / threads * 2, size / 3), seed + 1)
    ix, iy = np.floor(x).astype(int) % threads, np.floor(y).astype(int) % threads
    warp = np.sqrt(np.clip(1 - (2 * (x % 1) - 1) ** 2, 0, 1)) * (0.62 + 0.38 * np.cos(np.pi * (y + ix)))
    weft = np.sqrt(np.clip(1 - (2 * (y % 1) - 1) ** 2, 0, 1)) * (0.62 - 0.38 * np.cos(np.pi * (x + iy)))
    top = warp > weft
    height = np.maximum(warp, weft)
    rng = np.random.default_rng(seed)
    own = np.where(top, rng.normal(0, 1, threads)[ix], rng.normal(0, 1, threads)[iy])
    fibre = np.where(top, noise((size, size), (size * 0.05, 1.6), seed + 2), noise((size, size), (1.6, size * 0.05), seed + 3))
    height = height + fibre * 0.05
    tone = 0.84 + 0.13 * height + own * mix + fibre * 0.025 + noise((size, size), (size / 5, size / 5), seed + 4) * 0.012
    tone *= 0.72 + 0.28 * smooth(0.1, 0.75, height)
    save_color(out, name, np.repeat(tone[..., None], 3, -1) ** 1.6, 84)
    save_relief(out, name, height * relief, (meters, meters), 84)


def carpet(out, size=1024, meters=0.8):
    """Une moquette bouclée, légèrement chinée."""
    knots = noise((size, size), (9, 9), 21)
    fine = noise((size, size), (3.4, 3.4), 22)
    broad = noise((size, size), (size / 4, size / 4), 23)
    height = np.tanh(knots * 0.8) + fine * 0.35
    tone = 0.5 + 0.11 * height + 0.02 * broad + 0.045 * noise((size, size), (12, 12), 24)
    save_color(out, "carpet", tone[..., None] * srgb("#d8d0c3") * 1.75, 76)
    save_relief(out, "carpet", height * 0.0011, (meters, meters), 76)


def wool(out, size=768, meters=0.36):
    """Un tapis de laine : des rangs de boucles serrées."""
    v, u = np.mgrid[0:size, 0:size] / size
    rows, loops = 40, 30
    x = u * loops + 0.18 * noise((size, size), (30, 30), 31)
    y = v * rows + 0.2 * noise((size, size), (40, 40), 32)
    shift = (np.floor(y).astype(int) % 2) * 0.5
    a, b = (x + shift) % 1 * 2 - 1, y % 1 * 2 - 1
    height = np.sqrt(np.clip(1 - 0.75 * a**2 - 0.95 * b**2, 0, 1)) + 0.07 * noise((size, size), (3, 7), 33)
    rng = np.random.default_rng(34)
    own = rng.normal(0, 1, (rows, loops))[np.floor(y).astype(int) % rows, np.floor(x + shift).astype(int) % loops]
    tone = (0.6 + 0.34 * height + own * 0.045 + 0.03 * noise((size, size), (3, 9), 35)) ** 1.35
    save_color(out, "wool", np.repeat(tone[..., None], 3, -1), 82)
    save_relief(out, "wool", height * 0.0019, (meters, meters), 82)


def wicker(out, size=512, meters=0.12):
    v, u = np.mgrid[0:size, 0:size] / size
    rows, stakes = 14, 6
    x, y = u * stakes, v * rows + 0.12 * noise((size, size), (40, 60), 41)
    side = (np.floor(y).astype(int) % 2) * 2 - 1
    wave = side * np.cos(np.pi * x)
    strand = np.sqrt(np.clip(1 - (2 * (y % 1) - 1) ** 2, 0, 1))
    height = strand * (0.65 + 0.35 * wave)
    grain = noise((size, size), (2, 60), 42)
    tone = 0.5 - 0.34 * height + 0.06 * grain + 0.06 * noise((size, size), (30, 90), 43)
    save_color(out, "wicker", ramp(tone, palette([(0, "#dcc296"), (0.4, "#b99360"), (0.8, "#7b5a34"), (1, "#3f2c18")])), 82)
    save_relief(out, "wicker", height * 0.0028, (meters, meters), 82)


# --- Minéral ----------------------------------------------------------------------------------


def tiles(size, count, joint, per_meter, seed, ratio=1.0):
    """Joints, relief et numéro de chaque carreau. `ratio` : hauteur / largeur en nombre de carreaux."""
    rows = int(round(count * ratio))
    v, u = np.mgrid[0:size, 0:size] / size
    x, y = u * count % 1, v * rows % 1
    w, h = size / count, size / rows
    edge = np.minimum(np.minimum(x, 1 - x) * w, np.minimum(y, 1 - y) * h) / per_meter
    ix, iy = np.floor(u * count).astype(int), np.floor(v * rows).astype(int)
    own = np.random.default_rng(seed).normal(0, 1, (rows, count))[iy, ix]
    inside = smooth(joint * 0.5, joint * 0.5 + 0.0012, edge)
    return inside, own


def porcelain(out, size=1536, meters=1.8):
    """Grès cérame clair, 60 × 60 cm."""
    per = size / meters
    inside, own = tiles(size, 3, 0.003, per, 51)
    cloud = noise((size, size), (150, 220), 52) * 0.5 + noise((size, size), (40, 55), 53) * 0.3 + noise((size, size), (9, 9), 54) * 0.16
    speck = smooth(2.1, 3.0, noise((size, size), (3, 3), 55))
    color = srgb("#d9d5cd") * (1 + 0.035 * cloud + 0.014 * own)[..., None] * (1 - speck * 0.1)[..., None]
    grout = srgb("#a9a59d")
    save_color(out, "tile", grout + (color - grout) * inside[..., None], 82)
    save_relief(out, "tile", inside * 0.0009 + noise((size, size), (5, 5), 56) * 0.000012, (meters, meters), 84)


def slate(out, size=1536, meters=1.8):
    """Pierre grise, 90 × 90 cm."""
    per = size / meters
    inside, own = tiles(size, 2, 0.003, per, 61)
    cloud = noise((size, size), (170, 170), 62) * 0.6 + noise((size, size), (45, 45), 63) * 0.42 + noise((size, size), (12, 12), 64) * 0.28 + noise((size, size), (3, 3), 65) * 0.16
    vein = 1 - smooth(0.0, 0.06, np.abs(noise((size, size), (110, 160), 66) + 0.25 * noise((size, size), (18, 22), 67)))
    color = srgb("#a29f98") * (1 + 0.075 * cloud + 0.03 * own + 0.07 * vein)[..., None]
    grout = srgb("#6f6d69")
    save_color(out, "stone", grout + (color - grout) * inside[..., None], 80)
    save_relief(out, "stone", inside * 0.0009 + cloud * 0.00006, (meters, meters), 82)


def faience(out, size=1024, meters=1.2):
    """Faïence murale blanche, 30 × 60 cm, posée droite."""
    per = size / meters
    inside, own = tiles(size, 2, 0.002, per, 71, 2)
    cloud = noise((size, size), (120, 160), 72)
    color = srgb("#efede8") * (1 + 0.012 * cloud + 0.012 * own)[..., None]
    grout = srgb("#c4c1ba")
    save_color(out, "faience", grout + (color - grout) * inside[..., None], 84)
    save_relief(out, "faience", inside * 0.001 + noise((size, size), (70, 70), 73) * 0.00009, (meters, meters), 86)


def plaster(out, size=512, meters=0.9):
    """Peinture au rouleau : un grain à peine visible."""
    height = noise((size, size), (5, 5), 81) + 0.6 * noise((size, size), (12, 12), 82) + 1.4 * noise((size, size), (60, 60), 83)
    save_relief(out, "plaster", height * 0.00008, (meters, meters), 84)


def quartz(out, size=1024, meters=0.8):
    """Plan de travail : composite clair, au grain très fin."""
    cloud = noise((size, size), (130, 160), 105) * 0.5 + noise((size, size), (30, 34), 106) * 0.3
    dark = smooth(1.5, 2.6, noise((size, size), (4, 4), 107)) * 0.5 + smooth(1.7, 2.8, noise((size, size), (8, 8), 108)) * 0.3
    light = smooth(1.4, 2.4, noise((size, size), (5, 5), 109)) * 0.5
    color = srgb("#d9d5cc") * (1 + 0.02 * cloud)[..., None]
    color += (srgb("#8d867b") - color) * dark[..., None]
    color += (srgb("#f4f2ed") - color) * light[..., None]
    save_color(out, "quartz", color, 78)


def leaf(out, size=256):
    """Une feuille : nervure centrale et nervures latérales."""
    v, u = np.mgrid[0:size, 0:size] / size
    side = np.abs(u - 0.5) * 2
    middle = np.exp(-((side / 0.035) ** 2))
    rib = (v * 9 + side * 1.6) % 1
    ribs = np.exp(-(((rib - 0.5) / 0.055) ** 2)) * smooth(1.0, 0.1, side)
    tone = 0.5 + 0.1 * noise((size, size), (50, 50), 111) + 0.05 * noise((size, size), (5, 5), 112) - 0.12 * smooth(0.2, 0.5, np.abs(rib - 0.5))
    color = ramp(tone, palette([(0, "#24401f"), (0.5, "#40642f"), (1, "#6b8c46")]))
    pale = srgb("#9fb277")
    color += (pale - color) * np.clip(0.75 * middle + 0.4 * ribs, 0, 1)[..., None]
    save_color(out, "leaf", color, 82)


# --- Dehors -----------------------------------------------------------------------------------


def outside(out, width=1536, height=768):
    """Un horizon flou et clair, comme derrière la fenêtre d'une photo prise à l'intérieur : ciel, arbres, façades lointaines."""
    rng = np.random.default_rng(121)
    up = (0.5 - (np.arange(height) + 0.5) / height)[:, None] * 180
    ones = np.ones((1, width))
    sky = ramp(np.clip(up / 70, 0, 1) * ones, palette([(0, "#f3f5f7"), (0.2, "#dfe9f3"), (1, "#a9c4e4")]))
    cloud = smooth(-0.2, 1.8, noise((height, width), (70, 200), 122) + 0.5 * noise((height, width), (25, 60), 123))
    sky += (1.0 - sky) * (0.55 * cloud * smooth(0, 16, up))[..., None]
    image = sky

    def layer(top, color, spread):
        nonlocal image
        cover = smooth(-0.5, 0.5, top - up)
        tone = color * np.clip(1 + spread, 0.45, 1.7)[..., None]
        image = image + (tone - image) * cover[..., None]

    around = lambda scale, seed: noise((8, width), (4, scale), seed)[4:5]
    leafy = lambda seed: 0.34 * noise((height, width), (9, 11), seed) + 0.25 * noise((height, width), (28, 34), seed + 1)
    layer(3.2 + 1.2 * around(120, 131) + 0.5 * around(25, 132), srgb("#a9b9b4"), 0.2 * leafy(133))
    # Quelques façades claires, avec leurs rangées de fenêtres.
    x = np.arange(width)[None, :]
    for k in range(16):
        left, wide, tall = rng.uniform(0, width), rng.uniform(34, 90), rng.uniform(4.5, 9.5)
        away = (x - left) % width
        mask = (away < wide) & (up < tall) & (up > -9)
        rows, columns = np.sin((tall - up) * TAU / 1.7) > 0.1, np.sin(away * TAU / 9.5) > 0.0
        wall = srgb(["#e9e4da", "#ddd5c8", "#d5c4b0", "#e4e2de"][k % 4]) * rng.uniform(0.75, 0.95)
        tone = np.where((rows & columns)[..., None], wall * 0.62, wall)
        image = np.where(mask[..., None], image * 0.12 + tone * 0.88, image)
    layer(2.6 + 2.6 * around(70, 141) + 1.2 * around(18, 142), srgb("#8a9a7c"), leafy(143))
    layer(-1.5 + 2.2 * around(45, 151) + 1.1 * around(13, 152), srgb("#73875f"), leafy(153))
    ground = srgb("#b7b4a6") * (1 + 0.06 * noise((height, width), (12, 60), 161))[..., None]
    image += (ground - image) * smooth(-9, -13, up * ones)[..., None]
    # Le flou d'une mise au point faite sur la pièce.
    f = np.fft.rfft2(image, axes=(0, 1))
    ky, kx = np.fft.fftfreq(height)[:, None], np.fft.rfftfreq(width)[None, :]
    image = np.fft.irfft2(f * np.exp(-((ky**2 + kx**2) * (TAU * 3.2) ** 2) / 2)[..., None], (height, width), axes=(0, 1))
    save_color(out, "outside", image, 84)


ALL = {
    "parquet": parquet,
    "veneer": veneer,
    "linen": lambda out: weave(out, "linen", 512, 0.16, 64, 0.00042, 11, 0.03),
    "tweed": lambda out: weave(out, "tweed", 512, 0.16, 36, 0.0009, 12, 0.055),
    "carpet": carpet,
    "wool": wool,
    "wicker": wicker,
    "tile": porcelain,
    "stone": slate,
    "faience": faience,
    "plaster": plaster,
    "quartz": quartz,
    "leaf": leaf,
    "outside": outside,
}
if __name__ == "__main__":
    folder, *names = sys.argv[1:]
    for n in names or ALL:
        ALL[n](folder)
        print(n, flush=True)
