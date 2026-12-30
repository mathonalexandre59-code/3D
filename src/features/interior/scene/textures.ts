import { CanvasTexture, ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace, type Texture } from "three";
import type { FloorFinish } from "@/domain/interior";

/*
 * Matières dessinées par le programme : aucun fichier image à télécharger. Le « hasard » est
 * toujours le même, pour qu'un sol ne change pas d'aspect d'une visite à l'autre.
 */

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  draw(element.getContext("2d")!);
  return element;
}

const once = <T>(make: () => T) => {
  let value: T | undefined;
  return () => (value ??= make());
};

const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;

/** Des lames de parquet décalées, avec leurs veines. */
function planks(size: number, rows: number, [h, s, l]: [number, number, number], spread: number) {
  return canvas(size, size, (c) => {
    const next = random(rows * 97 + h);
    const height = size / rows;
    for (let row = 0; row < rows; row++) {
      // Deux lames par rangée, dessinées une seconde fois décalées : le motif se répète sans couture.
      const joint = Math.floor(next() * size);
      const half = Math.floor(size * (0.42 + next() * 0.16));
      const pair: [number, number, number][] = [
        [joint, half, 0],
        [joint + half, size - half, 1],
      ];
      for (const [x, w, board] of [...pair, ...pair.map(([at, w, b]): [number, number, number] => [at - size, w, b])]) {
        const tone = random(row * 31 + board);
        const lightness = l + (tone() - 0.5) * spread;
        c.fillStyle = hsl(h + (tone() - 0.5) * 6, s, lightness);
        c.fillRect(x, row * height, w, height);
        for (let i = 0; i < 16; i++) {
          c.strokeStyle = hsl(h - 4, s, lightness - 4 - tone() * 7);
          c.globalAlpha = 0.16 + tone() * 0.2;
          c.lineWidth = 0.6 + tone() * 1.2;
          const y = row * height + 2 + tone() * (height - 4);
          const bend = (tone() - 0.5) * 7;
          const start = x + tone() * w * 0.5;
          const length = w * (0.25 + tone() * 0.6);
          c.beginPath();
          c.moveTo(start, y);
          c.bezierCurveTo(start + length * 0.3, y + bend, start + length * 0.7, y - bend, Math.min(start + length, x + w), y);
          c.stroke();
        }
        c.globalAlpha = 1;
        c.fillStyle = hsl(h - 6, s, l - 24);
        c.fillRect(x, row * height, 1.6, height);
      }
      c.fillStyle = hsl(h - 6, s, l - 24);
      c.fillRect(0, row * height, size, 1.6);
    }
  });
}

/** Des carreaux avec leurs joints. */
function tiles(size: number, count: number, [h, s, l]: [number, number, number], spread: number, joint: string, veins: number) {
  return canvas(size, size, (c) => {
    const next = random(count * 53 + l);
    const step = size / count;
    for (let i = 0; i < count; i++)
      for (let j = 0; j < count; j++) {
        c.save();
        c.beginPath();
        c.rect(i * step, j * step, step, step);
        c.clip();
        c.fillStyle = hsl(h, s, l + (next() - 0.5) * spread);
        c.fillRect(i * step, j * step, step, step);
        for (let k = 0; k < veins; k++) {
          c.globalAlpha = 0.05 + next() * 0.05;
          c.fillStyle = next() > 0.5 ? "#ffffff" : "#5b6167";
          c.beginPath();
          c.ellipse(i * step + next() * step, j * step + next() * step, step * (0.05 + next() * 0.3), step * (0.02 + next() * 0.1), next() * 3, 0, 7);
          c.fill();
        }
        c.restore();
        c.strokeStyle = joint;
        c.lineWidth = 3;
        c.strokeRect(i * step, j * step, step, step);
      }
  });
}

/** Un sol souple, légèrement chiné. */
const carpet = (size: number) =>
  canvas(size, size, (c) => {
    const next = random(7);
    c.fillStyle = "#c9c4bb";
    c.fillRect(0, 0, size, size);
    for (let i = 0; i < 14000; i++) {
      c.fillStyle = next() > 0.5 ? "rgb(255 255 255 / .16)" : "rgb(70 62 50 / .13)";
      c.fillRect(next() * size, next() * size, 2, 2);
    }
  });

/** Dessin du sol, et la longueur qu'il couvre en mètres. */
const FLOORS: Record<FloorFinish, { draw: () => HTMLCanvasElement; meters: number }> = {
  oak: { draw: () => planks(1024, 12, [34, 31, 70], 8), meters: 2 },
  walnut: { draw: () => planks(1024, 12, [25, 28, 41], 8), meters: 2 },
  tile: { draw: () => tiles(1024, 3, [200, 8, 90], 2.5, "#c3c9cc", 0), meters: 1.35 },
  stone: { draw: () => tiles(1024, 2, [205, 5, 66], 5, "#8d9295", 26), meters: 1.4 },
  carpet: { draw: () => carpet(512), meters: 1.2 },
};

const floors = new Map<FloorFinish, Texture>();
/** Texture d'un sol ; elle se répète et ses coordonnées sont en mètres. */
export function floorTexture(floor: FloorFinish): Texture {
  const known = floors.get(floor);
  if (known) return known;
  const { draw, meters } = FLOORS[floor];
  const texture = new CanvasTexture(draw());
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / meters, 1 / meters);
  texture.anisotropy = 8;
  floors.set(floor, texture);
  return texture;
}


/** Les murs s'assombrissent un peu près du sol et du plafond, comme dans une vraie pièce. */
function shadeWall(c: CanvasRenderingContext2D, width: number) {
  const gradient = c.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, "#d3d3d6");
  gradient.addColorStop(0.09, "#efeff0");
  gradient.addColorStop(0.22, "#ffffff");
  gradient.addColorStop(0.72, "#ffffff");
  gradient.addColorStop(0.92, "#ededee");
  gradient.addColorStop(1, "#d6d5d6");
  c.fillStyle = gradient;
  c.fillRect(0, 0, width, 512);
}
function wallTexture(width: number, draw: (c: CanvasRenderingContext2D) => void) {
  const texture = new CanvasTexture(canvas(width, 512, draw));
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.anisotropy = 8;
  return texture;
}
const paintedWall = once(() => wallTexture(4, (c) => shadeWall(c, 4)));
/** Faïence de 20 × 40 cm, du sol au plafond ; le motif couvre 80 cm. */
const tiledWall = once(() => {
  const texture = wallTexture(256, (c) => {
    shadeWall(c, 256);
    const next = random(11);
    const height = 512 / 13;
    for (let row = 0; row < 13; row++)
      for (let column = -1; column < 2; column++) {
        const x = column * 128 + (row % 2) * 64;
        c.fillStyle = `rgb(120 135 140 / ${0.02 + next() * 0.05})`;
        c.fillRect(x, row * height, 128, height);
        c.strokeStyle = "rgb(150 160 165 / .38)";
        c.lineWidth = 1.2;
        c.strokeRect(x, row * height, 128, height);
      }
  });
  texture.repeat.x = 1 / 0.8;
  return texture;
});
export const wallMap = (tiled: boolean) => (tiled ? tiledWall() : paintedWall());

/** Dégradé d'opacité : noir contre le mur, transparent au large. */
export const edgeShade = once(
  () =>
    new CanvasTexture(
      canvas(4, 128, (c) => {
        const gradient = c.createLinearGradient(0, 128, 0, 0);
        for (let i = 0; i <= 10; i++) gradient.addColorStop(i / 10, `rgb(20 16 12 / ${0.3 * (1 - i / 10) ** 2.4})`);
        c.fillStyle = gradient;
        c.fillRect(0, 0, 4, 128);
      }),
    ),
);

/** L'ombre diffuse d'un meuble posé au sol. */
export const softShadow = once(
  () =>
    new CanvasTexture(
      canvas(128, 128, (c) => {
        c.filter = "blur(9px)";
        c.fillStyle = "rgb(20 16 12 / .62)";
        c.fillRect(22, 22, 84, 84);
      }),
    ),
);
