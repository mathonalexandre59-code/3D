/*
 * Lancer de rayons dans un logement. Tout y est fait de volumes droits (murs, planchers, éléments de
 * meubles) : un arbre de boîtes suffit, et reste assez rapide pour un calcul dans le navigateur.
 */

/** Six nombres par boîte : coin le plus bas, puis coin le plus haut. */
export type Bounds = Float32Array;

export interface Hit {
  /** Numéro de la boîte touchée, ou -1. */
  box: number;
  distance: number;
  /** Axe de la face touchée (0, 1, 2) et son sens. */
  axis: number;
  sign: number;
}

const LEAF = 3;
const NEAR = 1e-4;

export class Tracer {
  private readonly count: number;
  /** Les boîtes, rangées dans l'ordre de l'arbre. */
  private readonly boxes: Float32Array;
  private readonly order: Uint32Array;
  /** Par nœud : son enveloppe. */
  private readonly nodes: Float32Array;
  /** Par nœud : premier enfant ou première boîte, puis nombre de boîtes (0 pour un nœud intérieur). */
  private readonly links: Uint32Array;
  /** Par nœud intérieur : l'axe selon lequel ses boîtes sont partagées. */
  private readonly axes: Uint8Array;
  private readonly stack = new Uint32Array(64);
  readonly hit: Hit = { box: -1, distance: Infinity, axis: 0, sign: 1 };

  constructor(bounds: Bounds) {
    this.count = bounds.length / 6;
    this.order = Uint32Array.from({ length: this.count }, (_, i) => i);
    this.nodes = new Float32Array(Math.max(1, this.count * 2) * 6);
    this.links = new Uint32Array(Math.max(1, this.count * 2) * 2);
    this.axes = new Uint8Array(Math.max(1, this.count * 2));
    let used = 1;
    const build = (node: number, from: number, to: number) => {
      const low = [Infinity, Infinity, Infinity];
      const high = [-Infinity, -Infinity, -Infinity];
      const lowMiddle = [Infinity, Infinity, Infinity];
      const highMiddle = [-Infinity, -Infinity, -Infinity];
      for (let i = from; i < to; i++) {
        const at = this.order[i] * 6;
        for (let k = 0; k < 3; k++) {
          low[k] = Math.min(low[k], bounds[at + k]);
          high[k] = Math.max(high[k], bounds[at + 3 + k]);
          const middle = bounds[at + k] + bounds[at + 3 + k];
          lowMiddle[k] = Math.min(lowMiddle[k], middle);
          highMiddle[k] = Math.max(highMiddle[k], middle);
        }
      }
      this.nodes.set([...low, ...high], node * 6);
      const spread = highMiddle.map((v, k) => v - lowMiddle[k]);
      const axis = spread.indexOf(Math.max(...spread));
      if (to - from <= LEAF || spread[axis] < 1e-6) {
        this.links[node * 2] = from;
        this.links[node * 2 + 1] = to - from;
        return;
      }
      const middleOf = (i: number) => bounds[i * 6 + axis] + bounds[i * 6 + 3 + axis];
      this.order.subarray(from, to).sort((a, b) => middleOf(a) - middleOf(b));
      const half = (from + to) >> 1;
      const child = used;
      used += 2;
      this.links[node * 2] = child;
      this.axes[node] = axis;
      build(child, from, half);
      build(child + 1, half, to);
    };
    if (this.count > 0) build(0, 0, this.count);
    this.boxes = new Float32Array(this.count * 6);
    this.order.forEach((box, i) => this.boxes.set(bounds.subarray(box * 6, box * 6 + 6), i * 6));
  }

  /**
   * Suit un rayon jusqu'à `reach`. Avec `any`, s'arrête au premier obstacle, sans chercher le plus
   * proche. Le résultat est dans `hit`, réutilisé d'un appel à l'autre.
   */
  trace(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, any = false): boolean {
    const { boxes, nodes, links, axes, stack, hit } = this;
    hit.box = -1;
    hit.distance = reach;
    if (this.count === 0) return false;
    // Une direction nulle donnerait 0 × l'infini : on l'écarte d'un rien.
    const ix = 1 / (dx || 1e-9);
    const iy = 1 / (dy || 1e-9);
    const iz = 1 / (dz || 1e-9);
    let top = 0;
    stack[top++] = 0;
    while (top > 0) {
      const node = stack[--top];
      const at = node * 6;
      const ax = (nodes[at] - ox) * ix;
      const bx = (nodes[at + 3] - ox) * ix;
      const ay = (nodes[at + 1] - oy) * iy;
      const by = (nodes[at + 4] - oy) * iy;
      const az = (nodes[at + 2] - oz) * iz;
      const bz = (nodes[at + 5] - oz) * iz;
      const enter = Math.max(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz), 0);
      const leave = Math.min(Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz), hit.distance);
      if (enter > leave) continue;
      const first = links[node * 2];
      const size = links[node * 2 + 1];
      if (size === 0) {
        // La moitié la plus proche d'abord : l'autre est souvent écartée d'office.
        const axis = axes[node];
        const back = (axis === 0 ? dx : axis === 1 ? dy : dz) < 0 ? 0 : 1;
        stack[top++] = first + back;
        stack[top++] = first + 1 - back;
        continue;
      }
      for (let i = first; i < first + size; i++) {
        const b = i * 6;
        const cx = (boxes[b] - ox) * ix;
        const ex = (boxes[b + 3] - ox) * ix;
        const cy = (boxes[b + 1] - oy) * iy;
        const ey = (boxes[b + 4] - oy) * iy;
        const cz = (boxes[b + 2] - oz) * iz;
        const ez = (boxes[b + 5] - oz) * iz;
        const nx = Math.min(cx, ex);
        const ny = Math.min(cy, ey);
        const nz = Math.min(cz, ez);
        const near = Math.max(nx, ny, nz);
        const far = Math.min(Math.max(cx, ex), Math.max(cy, ey), Math.max(cz, ez));
        // Un rayon qui part de l'intérieur d'une boîte est arrêté tout de suite.
        if (near > far || far < NEAR || near >= hit.distance) continue;
        hit.box = this.order[i];
        hit.distance = Math.max(near, 0);
        hit.axis = near === nx ? 0 : near === ny ? 1 : 2;
        hit.sign = (hit.axis === 0 ? dx : hit.axis === 1 ? dy : dz) > 0 ? -1 : 1;
        if (any) return true;
      }
    }
    return hit.box >= 0;
  }

  /** Vrai si le point est dans un volume plein. */
  inside(x: number, y: number, z: number): boolean {
    const { boxes, nodes, links, stack } = this;
    if (this.count === 0) return false;
    let top = 0;
    stack[top++] = 0;
    const within = (list: Float32Array, at: number) =>
      x > list[at] && x < list[at + 3] && y > list[at + 1] && y < list[at + 4] && z > list[at + 2] && z < list[at + 5];
    while (top > 0) {
      const node = stack[--top];
      if (!within(nodes, node * 6)) continue;
      const first = links[node * 2];
      const size = links[node * 2 + 1];
      if (size === 0) {
        stack[top++] = first;
        stack[top++] = first + 1;
      } else for (let i = first; i < first + size; i++) if (within(boxes, i * 6)) return true;
    }
    return false;
  }
}
