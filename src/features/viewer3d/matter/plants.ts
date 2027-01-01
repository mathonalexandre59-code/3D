import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, IcosahedronGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { varies } from "../geometry";
import { isSoftwareRendered } from "../use-webgl";

/*
 * Arbres et haies : des centaines de petits bouquets de feuilles, tournés en tous sens dans le volume
 * de la plante. Chaque bouquet garde l'orientation de la couronne : l'ensemble prend la lumière comme
 * un vrai feuillage, clair dessus, sombre au cœur.
 */

/** Une suite de nombres entre 0 et 1, toujours la même pour une même graine. */
function dice(seed: number): () => number {
  let state = Math.floor(varies(seed, 3) * 2 ** 31) || 1;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

interface Blob {
  at: [number, number, number];
  size: [number, number, number];
  share: number;
}

interface Crown {
  blobs: Blob[];
  cards: number;
  /** Côté d'un bouquet, en mètres. */
  card: number;
  /** Une haie est taillée : ses feuilles suivent une boîte, pas une boule. */
  boxy?: boolean;
  /** Hauteur du bas et du haut, pour assombrir le dessous. */
  low: number;
  high: number;
}

function crownGeometry({ blobs, cards, card, boxy = false, low, high }: Crown, seed: number): BufferGeometry {
  const random = dice(seed);
  const position = new Float32Array(cards * 12);
  const normal = new Float32Array(cards * 12);
  const uv = new Float32Array(cards * 8);
  const color = new Float32Array(cards * 12);
  const index: number[] = [];
  const [a, b, out, spot, p] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const total = blobs.reduce((sum, blob) => sum + blob.share, 0);
  for (let i = 0; i < cards; i++) {
    let left = random() * total;
    const blob = blobs.find(({ share }) => (left -= share) <= 0) ?? blobs[0];
    const y = random() * 2 - 1;
    const turn = random() * Math.PI * 2;
    const flat = Math.sqrt(1 - y * y);
    out.set(Math.cos(turn) * flat, y, Math.sin(turn) * flat);
    // Surtout près du bord : le cœur d'un arbre a peu de feuilles.
    const deep = 1 - 0.55 * random() ** 1.7;
    spot.copy(out).multiplyScalar(deep);
    if (boxy) {
      const most = Math.max(Math.abs(out.x), Math.abs(out.y), Math.abs(out.z));
      spot.divideScalar(most);
    }
    spot.set(spot.x * blob.size[0] + blob.at[0], spot.y * blob.size[1] + blob.at[1], spot.z * blob.size[2] + blob.at[2]);
    // Un bouquet posé à peu près face au dehors, de travers.
    a.set(random() - 0.5, random() - 0.5, random() - 0.5).addScaledVector(out, 0.35).normalize();
    b.set(random() - 0.5, random() - 0.5, random() - 0.5).cross(a).normalize();
    a.cross(b).normalize();
    const half = (card * (0.72 + random() * 0.56)) / 2;
    const rise = (spot.y - low) / (high - low);
    const shade = (0.5 + 0.5 * ((deep - 0.45) / 0.55)) * (0.72 + 0.34 * Math.min(1, Math.max(0, rise))) * (0.88 + random() * 0.24);
    const warm = (random() - 0.5) * 0.12;
    out.set(out.x / blob.size[0], out.y / blob.size[1] + 0.12, out.z / blob.size[2]).normalize();
    const corner = Math.floor(random() * 4);
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], k) => {
      const at = i * 4 + k;
      p.copy(spot).addScaledVector(a, u * half).addScaledVector(b, v * half);
      position.set([p.x, p.y, p.z], at * 3);
      // Un peu de relief propre à chaque bouquet, sans casser la rondeur de l'ensemble.
      p.sub(spot).multiplyScalar(0.45 / half).add(out).normalize();
      normal.set([p.x, p.y, p.z], at * 3);
      const [tu, tv] = [[0, 0], [1, 0], [1, 1], [0, 1]][(k + corner) % 4];
      uv.set([tu, tv], at * 2);
      color.set([shade * (1 + warm), shade, shade * (1 - warm)], at * 3);
    });
    index.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setAttribute("color", new BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * La même plante en volumes pleins, sans feuilles : cent fois moins de travail. Réservé aux machines
 * sans carte graphique, où le feuillage prendrait à lui seul les trois quarts de chaque image.
 */
function solidCrown({ blobs, boxy = false, low, high }: Crown, seed: number): BufferGeometry {
  const p = new Vector3();
  return mergeGeometries(
    blobs.map(({ at, size }, which) => {
      const shape = boxy ? new BoxGeometry(2, 2, 2).toNonIndexed() : new IcosahedronGeometry(1, 1);
      const position = shape.getAttribute("position");
      const color = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i);
        // Une boule un peu cabossée : un même sommet bouge toujours pareil, la surface reste fermée.
        if (!boxy) p.multiplyScalar(0.92 + 0.2 * varies(Math.round(p.x * 50) + which * 7, Math.round(p.y * 50) + seed, Math.round(p.z * 50)));
        p.set(p.x * size[0] + at[0], p.y * size[1] + at[1], p.z * size[2] + at[2]);
        position.setXYZ(i, p.x, p.y, p.z);
        color.fill(0.62 + 0.38 * Math.min(1, Math.max(0, (p.y - low) / (high - low))), i * 3, i * 3 + 3);
      }
      shape.setAttribute("color", new BufferAttribute(color, 3));
      return shape;
    }),
  );
}
const crownOf = (crown: Crown, seed: number) => (isSoftwareRendered() ? solidCrown(crown, seed) : crownGeometry(crown, seed));

/** Un tronc ou une branche, d'un point à un autre, qui s'affine. */
function limb(from: Vector3, to: Vector3, thick: number, thin: number): BufferGeometry {
  const along = to.clone().sub(from);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize());
  return new CylinderGeometry(thin, thick, along.length(), 7, 1, true).applyMatrix4(new Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)));
}

export interface Plant {
  leaves: BufferGeometry;
  wood: BufferGeometry;
}

/** Les arbres de la maquette, d'environ 6 à 8 m. Le premier est rond, le deuxième élancé, le troisième étalé. */
const SPECIES: { crown: Crown; trunk: number; thick: number }[] = [
  {
    trunk: 2.1,
    thick: 0.15,
    crown: {
      low: 1.9, high: 7, cards: 560, card: 1.15,
      blobs: [
        { at: [0, 4.3, 0], size: [1.9, 2, 1.9], share: 5 },
        { at: [0.9, 3.7, 0.5], size: [1.25, 1.2, 1.2], share: 2 },
        { at: [-0.8, 3.9, -0.7], size: [1.3, 1.3, 1.2], share: 2 },
        { at: [-0.2, 5.6, 0.3], size: [1.2, 1.1, 1.2], share: 2 },
      ],
    },
  },
  {
    trunk: 1.5,
    thick: 0.12,
    crown: {
      low: 1.2, high: 8, cards: 460, card: 0.95,
      blobs: [
        { at: [0, 3.2, 0], size: [1.15, 1.9, 1.15], share: 3 },
        { at: [0.05, 5.2, 0.05], size: [0.95, 2.1, 0.95], share: 3 },
      ],
    },
  },
  {
    trunk: 2.3,
    thick: 0.17,
    crown: {
      low: 2.2, high: 6.6, cards: 620, card: 1.15,
      blobs: [
        { at: [1.2, 4.1, 0.2], size: [1.5, 1.25, 1.5], share: 3 },
        { at: [-1.1, 4.4, 0.7], size: [1.45, 1.3, 1.4], share: 3 },
        { at: [-0.3, 4, -1.2], size: [1.4, 1.15, 1.4], share: 3 },
        { at: [0.1, 5.4, 0], size: [1.5, 1.2, 1.5], share: 3 },
      ],
    },
  },
];

let trees: Plant[] | undefined;
export function treePlants(): Plant[] {
  trees ??= SPECIES.map(({ crown, trunk, thick }, seed) => {
    const fork = new Vector3(0, trunk, 0);
    const branches = crown.blobs.map(({ at }) => limb(fork.clone().setY(trunk - 0.3), new Vector3(...at), thick * 0.62, thick * 0.18));
    return { leaves: crownOf(crown, seed + 11), wood: mergeGeometries([limb(new Vector3(0, -0.05, 0), fork, thick, thick * 0.72), ...branches]) };
  });
  return trees;
}

/** Un mètre de haie taillée, de 90 cm de haut et 50 cm d'épaisseur, le long de `x`. */
export const HEDGE = { length: 1, height: 0.95, depth: 0.5 };
let hedge: BufferGeometry | undefined;
export function hedgeGeometry(): BufferGeometry {
  const { length, height, depth } = HEDGE;
  hedge ??= crownOf({ blobs: [{ at: [0, height / 2, 0], size: [length / 2, height / 2 - 0.05, depth / 2 - 0.06], share: 1 }], cards: 64, card: 0.46, boxy: true, low: -0.5, high: height }, 31);
  return hedge;
}
