"""Fabrique les matières de la maquette du bâtiment (`public/exterior`) : `python scripts/exterior/textures.py [noms…]`.

Tout est calculé, aucune photo : briques et joints, grain de l'enduit, brins d'herbe, feuillage. Chaque
image se répète sans couture. `<nom>.webp` : la couleur ; `<nom>_n.webp` : le relief.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/furniture"))
from textures import noise, save_color, save_relief, smooth, srgb  # noqa: E402

OUT = str(ROOT / "public/exterior")


def mix(a, b, t):
    return a + (b - a) * t[..., None]


def brick(out, size=1024, across=8, courses=24):
    """Brique de parement claire, nuancée. 1,84 m × 1,80 m : 8 briques de 22 cm sur 24 rangs."""
    rng = np.random.default_rng(301)
    meters = (across * 0.23, courses * 0.075)
    v, u = np.mgrid[0:size, 0:size]
    y = (v + 0.5) / size * courses
    row = np.floor(y).astype(int)
    x = (u + 0.5) / size * across + 0.5 * (row % 2)
    column = np.floor(x).astype(int) % across
    # Distance au bord de la brique, en mètres ; les bords ne sont pas tout à fait droits.
    wobble = 0.0011 * noise((size, size), (14, 14), 302)
    fx, fy = (x % 1) * 0.23, (y % 1) * 0.075
    edge = np.minimum(np.minimum(fx, 0.23 - fx), np.minimum(fy, 0.075 - fy)) + wobble
    body = smooth(0.0042, 0.0068, edge)
    tones = np.array([srgb(c) for c in ("#b79c86", "#ad8f78", "#c2aa95", "#a48873", "#b39a88", "#9c8475")])
    pick = rng.integers(0, len(tones), (courses, across))
    shade = rng.normal(1, 0.055, (courses, across))
    color = tones[pick[row, column]] * shade[row, column][..., None]
    grain = noise((size, size), (4, 9), 303) * 0.045 + noise((size, size), (26, 40), 304) * 0.05
    color = color * (1 + grain)[..., None]
    color = mix(color, color * 0.62, smooth(1.9, 2.8, noise((size, size), (5, 6), 305)) * 0.6)
    joint = srgb("#c9c1b4") * (1 + 0.05 * noise((size, size), (3, 3), 306))[..., None]
    save_color(out, "brick", mix(joint, color, body), 82)
    tilt = rng.normal(0, 0.0006, (courses, across))[row, column]
    height = body * (0.0042 + tilt) + 0.00022 * noise((size, size), (3, 4), 307) * body + 0.00018 * noise((size, size), (2, 2), 308)
    save_relief(out, "brick", height, meters, 84)


def render(out, size=1024, meters=3.0):
    """Enduit gratté : un grain fin, des nuances à peine visibles."""
    grain = noise((size, size), (2.2, 2.2), 311) * 0.02 + noise((size, size), (7, 7), 312) * 0.012
    cloud = noise((size, size), (260, 200), 313) * 0.014 + noise((size, size), (70, 50), 314) * 0.01
    save_color(out, "render", srgb("#f1eee8") * (1 + grain + cloud)[..., None], 78)
    save_relief(out, "render", 0.0006 * noise((size, size), (2.6, 2.6), 315) + 0.0005 * noise((size, size), (9, 9), 316), (meters, meters), 78)


def concrete(out, size=512, meters=2.4):
    """Béton lisse : nuages et petites bulles."""
    cloud = noise((size, size), (90, 120), 321) * 0.04 + noise((size, size), (20, 26), 322) * 0.022 + noise((size, size), (2, 2), 323) * 0.014
    color = srgb("#cfccc5") * (1 + cloud)[..., None]
    color = mix(color, color * 0.66, smooth(2.5, 3.2, noise((size, size), (2.4, 2.4), 324)))
    save_color(out, "concrete", color, 80)


def even(color, spot):
    """Enlève les grandes taches (plus larges que `spot` pixels) : vue de loin, l'image répétée ne fait pas de damier."""
    rows, columns = color.shape[:2]
    far = np.hypot(np.fft.fftfreq(rows)[:, None], np.fft.rfftfreq(columns)[None, :]) * spot
    for c in range(3):
        broad = np.fft.irfft2(np.fft.rfft2(color[..., c]) * np.exp(-(far**2) * 4), (rows, columns))
        color[..., c] *= broad.mean() / np.maximum(broad, 1e-3)
    return color


def asphalt(out, size=512, meters=1.6):
    """Enrobé : des petits cailloux clairs pris dans un liant gris."""
    stones = noise((size, size), (2.6, 2.6), 331)
    color = srgb("#96969a") * (1 + 0.14 * stones + 0.05 * noise((size, size), (40, 50), 332))[..., None]
    color = mix(color, srgb("#c6c5c1"), smooth(1.6, 2.6, stones) * 0.55)
    save_color(out, "asphalt", even(color, 48), 78)


def pavers(out, size=1024, meters=2.4):
    """Dalles de béton clair, 60 × 30 cm, à joints croisés."""
    rng = np.random.default_rng(341)
    across, courses = 4, 8
    v, u = np.mgrid[0:size, 0:size]
    y = (v + 0.5) / size * courses
    row = np.floor(y).astype(int)
    x = (u + 0.5) / size * across + 0.5 * (row % 2)
    column = np.floor(x).astype(int) % across
    fx, fy = (x % 1) * 0.6, (y % 1) * 0.3
    edge = np.minimum(np.minimum(fx, 0.6 - fx), np.minimum(fy, 0.3 - fy))
    body = smooth(0.002, 0.006, edge)
    shade = rng.normal(1, 0.03, (courses, across))[row, column]
    color = srgb("#cdc8be") * (shade * (1 + 0.03 * noise((size, size), (2.4, 2.4), 342) + 0.025 * noise((size, size), (60, 60), 343)))[..., None]
    save_color(out, "pavers", mix(srgb("#8f8a80") * np.ones_like(color), color, body), 80)
    save_relief(out, "pavers", body * 0.003 + 0.0001 * noise((size, size), (3, 3), 344), (meters, meters), 80)


def cells(size, count, seed):
    """Un pavage irrégulier qui se répète : distances au premier et au deuxième caillou, et numéro du premier."""
    rng = np.random.default_rng(seed)
    at = (np.stack(np.meshgrid(np.arange(count), np.arange(count), indexing="ij"), -1) + rng.uniform(0.08, 0.92, (count, count, 2))) / count
    v, u = np.mgrid[0:size, 0:size] / size + 0.5 / size
    row, column = np.floor(v * count).astype(int), np.floor(u * count).astype(int)
    first = np.full((size, size), 9.0)
    second = np.full((size, size), 9.0)
    owner = np.zeros((size, size), int)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            r, c = (row + dy) % count, (column + dx) % count
            p = at[r, c]
            d = np.hypot((v - p[..., 0] + 0.5) % 1 - 0.5, (u - p[..., 1] + 0.5) % 1 - 0.5) * count
            closer = d < first
            second = np.where(closer, first, np.minimum(second, d))
            owner = np.where(closer, r * count + c, owner)
            first = np.where(closer, d, first)
    return first, second, owner


def gravel(out, size=768, meters=1.5, count=46):
    """Gravillons de toiture."""
    rng = np.random.default_rng(351)
    first, second, owner = cells(size, count, 352)
    stone = smooth(0.02, 0.2, second - first)
    tones = np.array([srgb(c) for c in ("#b9b5ac", "#cfcbc2", "#a39e95", "#c2b8a8", "#8f8c87")])
    color = tones[rng.integers(0, len(tones), count * count)[owner]] * rng.normal(1, 0.07, count * count)[owner][..., None]
    save_color(out, "gravel", even(mix(srgb("#6d6a64") * np.ones_like(color), color, stone), 48), 78)
    save_relief(out, "gravel", stone * 0.006 * (1 - 0.5 * first), (meters, meters), 80)


def grass(out, size=1024, meters=3.2):
    """Une pelouse tondue, vue d'en haut : des milliers de brins, aucun motif reconnaissable."""
    rng = np.random.default_rng(361)
    scale = 2
    side = size * scale
    image = Image.new("RGB", (side, side), (84, 97, 58))
    draw = ImageDraw.Draw(image)
    low = np.array([88, 110, 64])
    high = np.array([164, 184, 122])
    patch = noise((64, 64), (14, 14), 362)
    count = 52000
    for i in range(count):
        x, y = rng.uniform(0, side, 2)
        angle = rng.uniform(0, np.pi * 2)
        long = rng.uniform(0.018, 0.045) / meters * side
        light = np.clip(i / count * 0.75 + rng.normal(0.1, 0.16) + 0.07 * patch[int(y / side * 64), int(x / side * 64)], 0, 1)
        dry = rng.random() < 0.05
        color = low + (high - low) * light
        if dry:
            color = color * 0.4 + np.array([176, 164, 110]) * 0.6
        dx, dy = np.cos(angle) * long, np.sin(angle) * long
        fill = tuple(int(c) for c in color)
        for ox in (-side, 0, side) if x < long or x > side - long else (0,):
            for oy in (-side, 0, side) if y < long or y > side - long else (0,):
                draw.line([(x + ox, y + oy), (x + ox + dx, y + oy + dy)], fill=fill, width=int(rng.integers(3, 6)))
    image.resize((size, size), Image.LANCZOS).save(f"{out}/grass.webp", quality=72, method=6)


def leaf_shape(x, y, angle, long, wide):
    """Le contour d'une feuille, et sa nervure."""
    t = np.linspace(0, 1, 9)
    half = wide * np.sin(np.pi * t**0.85) ** 0.9
    along = np.concatenate([t, t[::-1]]) * long
    aside = np.concatenate([half, -half[::-1]])
    cos, sin = np.cos(angle), np.sin(angle)
    return [(x + a * cos - b * sin, y + a * sin + b * cos) for a, b in zip(along, aside)]


def foliage(out, size=512):
    """Un bouquet de feuilles sur fond transparent : des centaines, tournées en tous sens, font une couronne d'arbre."""
    rng = np.random.default_rng(371)
    scale = 3
    side = size * scale
    color = Image.new("RGB", (side, side), (92, 112, 62))
    alpha = Image.new("L", (side, side), 0)
    paint, cut = ImageDraw.Draw(color), ImageDraw.Draw(alpha)
    middle = side / 2
    # Les rameaux d'abord, puis les feuilles, de la plus sombre à la plus claire.
    twigs = []
    for k in range(13):
        angle = k / 13 * 2 * np.pi + rng.normal(0, 0.2)
        reach = side * rng.uniform(0.32, 0.4)
        end = (middle + np.cos(angle) * reach, middle + np.sin(angle) * reach)
        for d, tone in ((paint, (96, 84, 62)), (cut, 255)):
            d.line([(middle, middle), end], fill=tone, width=scale * 2)
        twigs.append((angle, reach))
    leaves = 420
    for i in range(leaves):
        angle, reach = twigs[rng.integers(0, len(twigs))]
        at = rng.uniform(0.12, 1.04) * reach
        x = middle + np.cos(angle) * at + rng.normal(0, side * 0.032)
        y = middle + np.sin(angle) * at + rng.normal(0, side * 0.035)
        turn = angle + rng.choice([-1, 1]) * rng.uniform(0.3, 1.5)
        long = side * rng.uniform(0.055, 0.095)
        shape = leaf_shape(x, y, turn, long, long * rng.uniform(0.2, 0.28))
        light = np.clip(i / leaves * 0.6 + rng.normal(0.2, 0.14), 0, 1)
        tone = np.array([82, 98, 58]) + (np.array([164, 174, 118]) - np.array([82, 98, 58])) * light
        paint.polygon(shape, fill=tuple(int(c) for c in tone))
        cut.polygon(shape, fill=255)
        tip = (x + np.cos(turn) * long * 0.9, y + np.sin(turn) * long * 0.9)
        paint.line([(x, y), tip], fill=tuple(int(c * 1.13) for c in tone), width=scale)
    # Hors des feuilles, la couleur déborde un peu : aucun liseré au bord.
    spread = np.asarray(color.filter(ImageFilter.GaussianBlur(scale * 6)), float)
    solid = np.asarray(alpha, float)[..., None] / 255
    merged = Image.fromarray((np.asarray(color, float) * solid + spread * (1 - solid)).astype("uint8"))
    picture = merged.resize((size, size), Image.LANCZOS)
    picture.putalpha(alpha.resize((size, size), Image.LANCZOS))
    picture.save(f"{out}/foliage.webp", quality=82, method=6, exact=True)


ALL = {"brick": brick, "render": render, "concrete": concrete, "asphalt": asphalt, "pavers": pavers, "gravel": gravel, "grass": grass, "foliage": foliage}
if __name__ == "__main__":
    for name in sys.argv[1:] or ALL:
        ALL[name](OUT)
        print(name, flush=True)
