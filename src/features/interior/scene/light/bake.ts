import { Tracer, type Bounds } from "./tracer";

/*
 * L'éclairage d'un logement, calculé comme dans la réalité : la lumière du ciel entre par les
 * fenêtres, celle du soleil et des lampes touche les surfaces, puis tout rebondit de proche en
 * proche en prenant la couleur des murs, des sols et des meubles.
 *
 * Deux résultats : une image de lumière plaquée sur les murs, les sols et les plafonds, et une
 * grille de points dans l'air, qui éclaire les meubles. Le calcul est une illustration : il ne
 * mesure ni l'éclairement réel ni l'ensoleillement.
 */

type Rgb = readonly [number, number, number];
type Xyz = readonly [number, number, number];

/** Un rectangle éclairé. Les directions `along` et `across` suivent les axes. */
export interface Surface {
  /** Le premier coin, puis les deux côtés, longueur comprise. */
  origin: Xyz;
  along: Xyz;
  across: Xyz;
  normal: Xyz;
  /** Sa place dans l'image : colonne, ligne, largeur, hauteur. */
  chart: readonly [number, number, number, number];
}
/** Une fenêtre : un rectangle par lequel on voit le ciel. `normal` va vers l'intérieur. */
export interface Portal {
  center: Xyz;
  along: Xyz;
  across: Xyz;
  normal: Xyz;
}
export interface Lamp {
  at: Xyz;
  radius: number;
  color: Rgb;
  /** Un plafonnier n'éclaire que vers le bas. */
  down: boolean;
}
export interface Sky {
  zenith: Rgb;
  horizon: Rgb;
  ground: Rgb;
}

export interface LightScene {
  boxes: Bounds;
  /** Couleur de chaque boîte : trois nombres. */
  albedo: Float32Array;
  surfaces: Surface[];
  portals: Portal[];
  lamps: Lamp[];
  sky: Sky;
  sun: { toward: Xyz; color: Rgb } | null;
  /** Vrai pour la maquette sans plafond : le ciel éclaire aussi par le dessus. */
  open: boolean;
  /** Part de la dominante de couleur que l'on corrige, de 0 à 1. */
  neutral: number;
  atlas: { width: number; height: number };
  /** Le logement lui-même. Au-delà, un point de la grille est dehors, sous le ciel. */
  indoor: { min: Xyz; max: Xyz };
  grid: { min: Xyz; max: Xyz; size: readonly [number, number, number] };
}

export interface LightResult {
  /** Éclairement de l'image, quatre nombres par point. */
  map: Float32Array;
  /** Neuf coefficients de trois couleurs par point de la grille. */
  probes: Float32Array;
  passes: number;
}

/** Un « hasard » bien réparti, toujours le même : deux calculs identiques donnent la même image. */
const G1 = 0.7548776662466927;
const G2 = 0.5698402909980532;
const frac = (v: number) => v - Math.floor(v);
function hash(n: number) {
  let t = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

const PROBE_RAYS = 48;
const BOUNCES = 5;
const REACH = 60;

/** Les neuf fonctions de base, dans l'ordre attendu par three.js. */
function basis(x: number, y: number, z: number, out: Float64Array) {
  out[0] = 0.282095;
  out[1] = 0.488603 * y;
  out[2] = 0.488603 * z;
  out[3] = 0.488603 * x;
  out[4] = 1.092548 * x * y;
  out[5] = 1.092548 * y * z;
  out[6] = 0.315392 * (3 * z * z - 1);
  out[7] = 1.092548 * x * z;
  out[8] = 0.546274 * (x * x - y * y);
}
/** L'éclairement d'une face tournée vers la direction donnée, à partir des coefficients. */
const COSINE = [Math.PI, 2.094395, 2.094395, 2.094395, 0.785398, 0.785398, 0.785398, 0.785398, 0.785398];

export class Bake {
  private readonly tracer: Tracer;
  private readonly probes: Float32Array;
  private readonly blocked: Uint8Array;
  /** Lumière directe des fenêtres et des lampes, et lumière réfléchie : deux sommes séparées. */
  private readonly direct: Float32Array;
  private readonly bounced: Float32Array;
  private readonly place: Float32Array;
  private readonly buried: Uint8Array;
  private readonly texels: { surface: Surface; first: number; columns: number; rows: number }[] = [];
  private readonly count: number;
  private passes = 0;
  private readonly light = new Float64Array(3);
  private readonly shape = new Float64Array(9);

  constructor(private readonly scene: LightScene) {
    this.tracer = new Tracer(scene.boxes);
    const [nx, ny, nz] = scene.grid.size;
    this.probes = new Float32Array(nx * ny * nz * 27);
    this.blocked = new Uint8Array(nx * ny * nz);
    let count = 0;
    for (const surface of scene.surfaces) {
      const [, , columns, rows] = surface.chart;
      this.texels.push({ surface, first: count, columns, rows });
      count += columns * rows;
    }
    this.count = count;
    this.direct = new Float32Array(count * 3);
    this.bounced = new Float32Array(count * 3);
    this.place = new Float32Array(count * 3);
    this.buried = new Uint8Array(count);
    this.placeTexels();
    this.solveProbes();
  }

  /** Chaque point de l'image, un peu en avant de sa surface et à l'écart des angles. */
  private placeTexels() {
    for (const { surface, first, columns, rows } of this.texels) {
      const { origin, along, across, normal } = surface;
      const inset = (steps: number, side: Xyz) => Math.min(0.45 / Math.max(1, steps - 1), 0.02 / Math.max(0.04, Math.hypot(...side)));
      const [du, dv] = [inset(columns, along), inset(rows, across)];
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < columns; i++) {
          const u = du + (1 - 2 * du) * (columns > 1 ? i / (columns - 1) : 0.5);
          const v = dv + (1 - 2 * dv) * (rows > 1 ? j / (rows - 1) : 0.5);
          const at = first + j * columns + i;
          for (let k = 0; k < 3; k++) this.place[at * 3 + k] = origin[k] + along[k] * u + across[k] * v + normal[k] * 0.012;
          if (this.tracer.inside(this.place[at * 3], this.place[at * 3 + 1], this.place[at * 3 + 2])) this.buried[at] = 1;
        }
    }
  }

  private sky(dy: number, out: Float64Array, weight: number) {
    const { zenith, horizon, ground } = this.scene.sky;
    const t = dy > 0 ? Math.sqrt(dy) : Math.min(1, -dy * 6);
    const to = dy > 0 ? zenith : ground;
    for (let k = 0; k < 3; k++) out[k] += (horizon[k] + (to[k] - horizon[k]) * t) * weight;
  }

  /** La lumière que renvoie la surface que l'on vient de toucher. */
  private reflect(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, out: Float64Array, weight: number) {
    const { box, distance, axis, sign } = this.tracer.hit;
    const { albedo, sun } = this.scene;
    const n = [0, 0, 0];
    n[axis] = sign;
    const [x, y, z] = [ox + dx * distance + n[0] * 0.01, oy + dy * distance + n[1] * 0.01, oz + dz * distance + n[2] * 0.01];
    const e = this.light;
    e.fill(0);
    this.irradiance(x, y, z, n[0], n[1], n[2], e);
    if (sun) {
      const facing = sun.toward[axis] * sign;
      if (facing > 0 && !this.tracer.trace(x, y, z, sun.toward[0], sun.toward[1], sun.toward[2], REACH, true))
        for (let k = 0; k < 3; k++) e[k] += sun.color[k] * facing;
    }
    for (let k = 0; k < 3; k++) out[k] += (albedo[box * 3 + k] / Math.PI) * e[k] * weight;
  }

  /** L'éclairement lu dans la grille, sans tenir compte des points enfermés dans un volume. */
  private irradiance(x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float64Array) {
    const { min, max, size } = this.scene.grid;
    const [sx, sy, sz] = size;
    const px = Math.max(0, Math.min(sx - 1, ((x + nx * 0.12 - min[0]) / (max[0] - min[0])) * sx - 0.5));
    const py = Math.max(0, Math.min(sy - 1, ((y + ny * 0.12 - min[1]) / (max[1] - min[1])) * sy - 0.5));
    const pz = Math.max(0, Math.min(sz - 1, ((z + nz * 0.12 - min[2]) / (max[2] - min[2])) * sz - 0.5));
    const [i, j, k] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
    const shape = this.shape;
    basis(nx, ny, nz, shape);
    let total = 0;
    let [r, g, b] = [0, 0, 0];
    for (let c = 0; c < 8; c++) {
      const [a, d, f] = [c & 1, (c >> 1) & 1, c >> 2];
      const [ii, jj, kk] = [Math.min(sx - 1, i + a), Math.min(sy - 1, j + d), Math.min(sz - 1, k + f)];
      const at = ii + jj * sx + kk * sx * sy;
      if (this.blocked[at]) continue;
      const w = (a ? px - i : 1 - px + i) * (d ? py - j : 1 - py + j) * (f ? pz - k : 1 - pz + k) + 1e-5;
      total += w;
      for (let m = 0; m < 9; m++) {
        const s = shape[m] * COSINE[m] * w;
        r += this.probes[at * 27 + m * 3] * s;
        g += this.probes[at * 27 + m * 3 + 1] * s;
        b += this.probes[at * 27 + m * 3 + 2] * s;
      }
    }
    if (total === 0) return;
    out[0] += Math.max(0, r / total);
    out[1] += Math.max(0, g / total);
    out[2] += Math.max(0, b / total);
  }

  /** Remplit la grille : d'abord la lumière qui arrive, puis un rebond de plus à chaque tour. */
  private solveProbes() {
    const { grid, open } = this.scene;
    const [nx, ny, nz] = grid.size;
    const step = [0, 1, 2].map((k) => (grid.max[k] - grid.min[k]) / grid.size[k]);
    const total = nx * ny * nz;
    const spot = (p: number): Xyz => [
      grid.min[0] + ((p % nx) + 0.5) * step[0],
      grid.min[1] + ((Math.floor(p / nx) % ny) + 0.5) * step[1],
      grid.min[2] + (Math.floor(p / (nx * ny)) + 0.5) * step[2],
    ];
    const { min, max } = this.scene.indoor;
    const outside = (at: Xyz) => at.some((v, k) => v < min[k] || v > max[k]);
    for (let p = 0; p < total; p++) this.blocked[p] = Number(this.tracer.inside(...spot(p)));
    const straight = new Float32Array(this.probes.length);
    const shape = new Float64Array(9);
    const c = new Float64Array(3);
    for (let p = 0; p < total; p++) {
      if (this.blocked[p]) continue;
      const [x, y, z] = spot(p);
      if (outside([x, y, z])) continue;
      this.eachSource(x, y, z, p, 12, (dx, dy, dz, light) => {
        basis(dx, dy, dz, shape);
        for (let m = 0; m < 9; m++) for (let k = 0; k < 3; k++) straight[p * 27 + m * 3 + k] += light[k] * shape[m];
      });
    }
    this.probes.set(straight);

    // Chaque point lance les mêmes rayons à chaque tour : on ne les suit qu'une fois.
    const heading = new Float32Array(PROBE_RAYS * 3);
    for (let r = 0; r < PROBE_RAYS; r++) {
      const up = 1 - (2 * (r + 0.5)) / PROBE_RAYS;
      const turn = 2 * Math.PI * frac(r * 0.618034);
      const flat = Math.sqrt(Math.max(0, 1 - up * up));
      heading.set([flat * Math.cos(turn), up, flat * Math.sin(turn)], r * 3);
    }
    const hits: number[] = [];
    const starts = new Uint32Array(total + 1);
    const { sun, albedo } = this.scene;
    for (let p = 0; p < total; p++) {
      starts[p] = hits.length;
      if (this.blocked[p]) continue;
      const [x, y, z] = spot(p);
      const free = open || outside([x, y, z]);
      // Un tour différent d'un point à l'autre : aucun motif n'apparaît.
      const angle = 2 * Math.PI * hash(p * 2 + 7919);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      for (let r = 0; r < PROBE_RAYS; r++) {
        const [hx, dy, hz] = [heading[r * 3], heading[r * 3 + 1], heading[r * 3 + 2]];
        const [dx, dz] = [hx * cos - hz * sin, hx * sin + hz * cos];
        if (!this.tracer.trace(x, y, z, dx, dy, dz, REACH)) {
          if (!free) continue;
          c.fill(0);
          this.sky(dy, c, (4 * Math.PI) / PROBE_RAYS);
          basis(dx, dy, dz, shape);
          for (let m = 0; m < 9; m++) for (let k = 0; k < 3; k++) straight[p * 27 + m * 3 + k] += c[k] * shape[m];
          continue;
        }
        const { box, distance, axis, sign } = this.tracer.hit;
        const [px, py, pz] = [x + dx * distance, y + dy * distance, z + dz * distance];
        hits.push(dx, dy, dz, px, py, pz, axis * 2 + (sign > 0 ? 1 : 0), box, 0);
        if (!sun) continue;
        const facing = sun.toward[axis] * sign;
        const lift = (k: number) => (k === axis ? sign * 0.01 : 0);
        if (facing > 0 && !this.tracer.trace(px + lift(0), py + lift(1), pz + lift(2), ...sun.toward, REACH, true)) hits[hits.length - 1] = facing;
      }
    }
    starts[total] = hits.length;
    const list = Float32Array.from(hits);

    const next = new Float32Array(this.probes.length);
    const e = this.light;
    for (let bounce = 0; bounce < BOUNCES; bounce++) {
      next.set(straight);
      for (let p = 0; p < total; p++)
        for (let h = starts[p]; h < starts[p + 1]; h += 9) {
          const side = list[h + 6];
          const axis = side >> 1;
          const sign = side & 1 ? 1 : -1;
          e.fill(0);
          this.irradiance(list[h + 3], list[h + 4], list[h + 5], axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0, e);
          const lit = list[h + 8];
          const box = list[h + 7] * 3;
          basis(list[h], list[h + 1], list[h + 2], shape);
          for (let k = 0; k < 3; k++) {
            const back = (e[k] + (lit > 0 ? sun!.color[k] * lit : 0)) * albedo[box + k] * (4 / PROBE_RAYS);
            for (let m = 0; m < 9; m++) next[p * 27 + m * 3 + k] += back * shape[m];
          }
        }
      this.probes.set(next);
    }
  }

  /** Les fenêtres et les lampes vues d'un point : pour chaque rayon qui passe, sa direction et sa lumière. */
  private eachSource(x: number, y: number, z: number, seed: number, rays: number, add: (dx: number, dy: number, dz: number, light: Float64Array) => void, normal?: Xyz, pass = 0) {
    const { portals, lamps, open } = this.scene;
    const light = this.light;
    if (!open)
      for (let w = 0; w < portals.length; w++) {
        const { center, along, across, normal: inward } = portals[w];
        // Du côté de la rue, ou dos à la fenêtre : rien à voir.
        if ((x - center[0]) * inward[0] + (y - center[1]) * inward[1] + (z - center[2]) * inward[2] < 0.02) continue;
        const area = Math.hypot(...along) * Math.hypot(...across);
        const [a, b] = [hash(seed * 31 + w), hash(seed * 31 + w + 104729)];
        for (let r = 0; r < rays; r++) {
          const n = pass * rays + r;
          const u = frac(a + n * G1) - 0.5;
          const v = frac(b + n * G2) - 0.5;
          const px = center[0] + along[0] * u + across[0] * v - x;
          const py = center[1] + along[1] * u + across[1] * v - y;
          const pz = center[2] + along[2] * u + across[2] * v - z;
          const far = Math.hypot(px, py, pz);
          const [dx, dy, dz] = [px / far, py / far, pz / far];
          if (normal && dx * normal[0] + dy * normal[1] + dz * normal[2] <= 0) continue;
          const through = -(dx * inward[0] + dy * inward[1] + dz * inward[2]);
          if (through <= 0 || this.tracer.trace(x, y, z, dx, dy, dz, far - 0.02, true)) continue;
          light.fill(0);
          this.sky(dy, light, (through * area) / Math.max(far * far, 0.09) / rays);
          add(dx, dy, dz, light);
        }
      }
    for (let l = 0; l < lamps.length; l++) {
      const { at, radius, color, down } = lamps[l];
      const [a, b] = [hash(seed * 17 + l + 31), hash(seed * 17 + l + 7907)];
      const few = Math.max(1, rays >> 1);
      for (let r = 0; r < few; r++) {
        const n = pass * few + r;
        const turn = 2 * Math.PI * frac(a + n * G1);
        const wide = radius * Math.sqrt(frac(b + n * G2));
        const px = at[0] + Math.cos(turn) * wide - x;
        const pz = at[2] + Math.sin(turn) * wide - z;
        const py = at[1] + (down ? 0 : (frac(a * 7 + n * G2) - 0.5) * radius) - y;
        const far = Math.hypot(px, py, pz);
        const [dx, dy, dz] = [px / far, py / far, pz / far];
        if (normal && dx * normal[0] + dy * normal[1] + dz * normal[2] <= 0) continue;
        const toward = down ? Math.max(0, dy) : 0.6 + 0.4 * Math.abs(dy);
        if (toward === 0 || this.tracer.trace(x, y, z, dx, dy, dz, far - 0.02, true)) continue;
        const strength = toward / Math.max(far * far, 0.04) / few;
        for (let k = 0; k < 3; k++) light[k] = color[k] * strength;
        add(dx, dy, dz, light);
      }
    }
  }

  /** Affine l'image d'un cran : quelques rayons de plus pour chaque point. */
  pass() {
    const { open } = this.scene;
    const rays = 6;
    const c = new Float64Array(3);
    for (const { surface, first, columns, rows } of this.texels) {
      const [nx, ny, nz] = surface.normal;
      // Un repère posé sur la surface, pour répartir les rayons au-dessus d'elle.
      const [tx, ty, tz] = Math.abs(ny) > 0.5 ? [1, 0, 0] : [0, 1, 0];
      const [bx, by, bz] = [ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx];
      for (let at = first; at < first + columns * rows; at++) {
        if (this.buried[at]) continue;
        const [x, y, z] = [this.place[at * 3], this.place[at * 3 + 1], this.place[at * 3 + 2]];
        this.eachSource(x, y, z, at, 4, (dx, dy, dz, light) => {
          const facing = dx * nx + dy * ny + dz * nz;
          for (let k = 0; k < 3; k++) this.direct[at * 3 + k] += light[k] * facing;
        }, surface.normal, this.passes);
        const [a, b] = [hash(at * 3 + 5), hash(at * 3 + 15485863)];
        c.fill(0);
        for (let r = 0; r < rays; r++) {
          const n = this.passes * rays + r;
          const u = frac(a + n * G1);
          const turn = 2 * Math.PI * frac(b + n * G2);
          const flat = Math.sqrt(u);
          const up = Math.sqrt(1 - u);
          const [p, q] = [flat * Math.cos(turn), flat * Math.sin(turn)];
          const dx = tx * p + bx * q + nx * up;
          const dy = ty * p + by * q + ny * up;
          const dz = tz * p + bz * q + nz * up;
          if (this.tracer.trace(x, y, z, dx, dy, dz, REACH)) this.reflect(x, y, z, dx, dy, dz, c, Math.PI / rays);
          else if (open) this.sky(dy, c, Math.PI / rays);
        }
        for (let k = 0; k < 3; k++) this.bounced[at * 3 + k] += c[k];
      }
    }
    this.passes++;
  }

  result(): LightResult {
    const { width, height } = this.scene.atlas;
    const map = new Float32Array(width * height * 4);
    for (const { surface, first, columns, rows } of this.texels) {
      const [left, top] = surface.chart;
      const size = columns * rows;
      const known = (at: number) => !this.buried[first + at];
      const soft = this.smooth(this.bounced, first, columns, rows, 3);
      const crisp = this.smooth(this.direct, first, columns, rows, 1);
      const sum = new Float32Array(size * 3);
      for (let i = 0; i < size * 3; i++) sum[i] = (soft[i] + crisp[i]) / Math.max(1, this.passes);
      fill(sum, columns, rows, known);
      // La marge reprend la valeur du bord.
      for (let j = -1; j <= rows; j++)
        for (let i = -1; i <= columns; i++) {
          const from = (Math.max(0, Math.min(rows - 1, j)) * columns + Math.max(0, Math.min(columns - 1, i))) * 3;
          map.set([sum[from], sum[from + 1], sum[from + 2], 1], ((top + j) * width + left + i) * 4);
        }
    }
    return { map, probes: this.filledProbes(), passes: this.passes };
  }

  /** Adoucit le grain, sans mélanger deux surfaces ni un point caché par un meuble. */
  private smooth(values: Float32Array, first: number, columns: number, rows: number, reach: number): Float32Array {
    let from = values.subarray(first * 3, (first + columns * rows) * 3);
    // Deux passages, dans un sens puis dans l'autre.
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const to = new Float32Array(from.length);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < columns; i++) {
          const at = j * columns + i;
          if (this.buried[first + at]) continue;
          let weight = 0;
          for (let s = -reach; s <= reach; s++) {
            const [x, y] = [i + di * s, j + dj * s];
            if (x < 0 || y < 0 || x >= columns || y >= rows) continue;
            const other = y * columns + x;
            if (this.buried[first + other]) continue;
            const w = Math.exp((-s * s) / (reach * 0.9) ** 2);
            weight += w;
            for (let k = 0; k < 3; k++) to[at * 3 + k] += from[other * 3 + k] * w;
          }
          for (let k = 0; k < 3; k++) to[at * 3 + k] /= weight;
        }
      from = to;
    }
    return from;
  }

  /** La grille, où les points enfermés dans un volume prennent la lumière de leurs voisins. */
  private filledProbes(): Float32Array {
    const [nx, ny, nz] = this.scene.grid.size;
    const probes = this.probes.slice();
    const known = Uint8Array.from(this.blocked, (b) => 1 - b);
    for (let round = 0; round < 4; round++) {
      const before = known.slice();
      for (let p = 0; p < known.length; p++) {
        if (before[p]) continue;
        const [i, j, k] = [p % nx, Math.floor(p / nx) % ny, Math.floor(p / (nx * ny))];
        let count = 0;
        const sum = new Float64Array(27);
        for (const [di, dj, dk] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const [x, y, z] = [i + di, j + dj, k + dk];
          if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
          const other = x + y * nx + z * nx * ny;
          if (!before[other]) continue;
          count++;
          for (let m = 0; m < 27; m++) sum[m] += probes[other * 27 + m];
        }
        if (count === 0) continue;
        known[p] = 1;
        for (let m = 0; m < 27; m++) probes[p * 27 + m] = sum[m] / count;
      }
    }
    return probes;
  }
}

/** Prolonge les valeurs connues dans les points cachés : aucun bord noir n'apparaît au ras d'un meuble. */
function fill(values: Float32Array, columns: number, rows: number, known: (at: number) => boolean) {
  const done = Uint8Array.from({ length: columns * rows }, (_, i) => Number(known(i)));
  for (let round = 0; round < Math.max(columns, rows); round++) {
    const before = done.slice();
    let changed = false;
    for (let at = 0; at < done.length; at++) {
      if (before[at]) continue;
      const i = at % columns;
      let count = 0;
      const sum = [0, 0, 0];
      for (const other of [i > 0 ? at - 1 : -1, i < columns - 1 ? at + 1 : -1, at - columns, at + columns]) {
        if (other < 0 || other >= done.length || !before[other]) continue;
        count++;
        for (let k = 0; k < 3; k++) sum[k] += values[other * 3 + k];
      }
      if (count === 0) continue;
      changed = true;
      done[at] = 1;
      for (let k = 0; k < 3; k++) values[at * 3 + k] = sum[k] / count;
    }
    if (!changed) break;
  }
}
