import { BufferAttribute, BufferGeometry, CapsuleGeometry, Color, CylinderGeometry, ExtrudeGeometry, Matrix4, Quaternion, Shape, SphereGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/* Passants et voitures : ils donnent l'échelle. Silhouettes simples, teintes sourdes. */

/** Un morceau teinté : la couleur est rangée dans ses sommets, pour tout réunir en un seul objet. */
function tinted(geometry: BufferGeometry, color: string): BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  plain.deleteAttribute("uv");
  plain.clearGroups();
  const { r, g, b } = new Color(color);
  const count = plain.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
  plain.setAttribute("color", new BufferAttribute(colors, 3));
  return plain;
}

type Point = [number, number, number];
function bone(from: Point, to: Point, thick: number): BufferGeometry {
  const [a, b] = [new Vector3(...from), new Vector3(...to)];
  const along = b.clone().sub(a);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize());
  return new CapsuleGeometry(thick, along.length(), 3, 8).applyMatrix4(new Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1)));
}

interface Outfit {
  coat: string;
  legs: string;
  hair: string;
  skin: string;
}
const OUTFITS: Outfit[] = [
  { coat: "#4c5661", legs: "#2e3238", hair: "#3a2f28", skin: "#c99f80" },
  { coat: "#a3937c", legs: "#3d4650", hair: "#221d1a", skin: "#8d6248" },
  { coat: "#d8d3c8", legs: "#565049", hair: "#7a5b3c", skin: "#dcb294" },
];

/** Une personne d'1,72 m qui marche vers `z`. */
function walker({ coat, legs, hair, skin }: Outfit): BufferGeometry {
  return mergeGeometries([
    tinted(bone([0.09, 0.9, 0], [0.1, 0.48, 0.14], 0.075), legs),
    tinted(bone([0.1, 0.48, 0.14], [0.1, 0.08, 0.2], 0.055), legs),
    tinted(bone([-0.09, 0.9, 0], [-0.1, 0.48, -0.06], 0.075), legs),
    tinted(bone([-0.1, 0.48, -0.06], [-0.1, 0.1, -0.26], 0.055), legs),
    tinted(bone([0.1, 0.04, 0.2], [0.1, 0.04, 0.33], 0.04), "#26282b"),
    tinted(bone([-0.1, 0.06, -0.28], [-0.1, 0.03, -0.17], 0.04), "#26282b"),
    tinted(new CapsuleGeometry(0.155, 0.42, 4, 12).scale(1.12, 1, 0.78).translate(0, 1.13, 0.01), coat),
    tinted(bone([0.2, 1.36, 0], [0.25, 1.1, -0.1], 0.05), coat),
    tinted(bone([0.25, 1.1, -0.1], [0.24, 0.88, 0], 0.042), coat),
    tinted(bone([-0.2, 1.36, 0], [-0.25, 1.1, 0.06], 0.05), coat),
    tinted(bone([-0.25, 1.1, 0.06], [-0.23, 0.92, 0.2], 0.042), coat),
    tinted(new SphereGeometry(0.045, 8, 6).translate(0.24, 0.83, 0.02), skin),
    tinted(new SphereGeometry(0.045, 8, 6).translate(-0.22, 0.88, 0.24), skin),
    tinted(new CylinderGeometry(0.05, 0.055, 0.12, 10).translate(0, 1.47, 0.01), skin),
    tinted(new SphereGeometry(0.1, 14, 12).scale(0.9, 1.2, 1).translate(0, 1.6, 0.03), skin),
    tinted(new SphereGeometry(0.108, 14, 12).scale(0.95, 1.12, 1).translate(0, 1.63, -0.005), hair),
  ]);
}
let people: BufferGeometry[] | undefined;
export const peopleGeometries = () => (people ??= OUTFITS.map(walker));

/** Le profil d'une citadine, de l'arrière vers l'avant : longueur 4,1 m le long de `z`, hauteur 1,5 m. */
const BODY: [number, number][] = [[-2.04, 0.34], [-2.06, 0.72], [-1.98, 0.92], [-1.78, 0.96], [1.05, 0.9], [1.72, 0.78], [2, 0.64], [2.05, 0.4], [1.98, 0.28], [-1.96, 0.28]];
const CABIN: [number, number][] = [[-1.86, 0.93], [-1.62, 1.34], [-1.32, 1.46], [-0.1, 1.48], [0.36, 1.4], [1.14, 0.9]];
const ROOF: [number, number][] = [[-1.58, 1.37], [-1.32, 1.46], [-0.1, 1.48], [0.34, 1.41], [0.28, 1.44], [-0.1, 1.515], [-1.3, 1.5]];

function profile(points: [number, number][], width: number, soft: number): BufferGeometry {
  const shape = new Shape();
  points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: width - 2 * soft, bevelEnabled: true, bevelSize: soft * 0.6, bevelThickness: soft, bevelSegments: 2 });
  // Dessiné de profil, puis tourné pour rouler vers `z`.
  return geometry.translate(0, 0, -(width - 2 * soft) / 2).rotateY(-Math.PI / 2);
}
function car(color: string): BufferGeometry {
  const wheel = (x: number, z: number) => [
    tinted(new CylinderGeometry(0.32, 0.32, 0.2, 18).rotateZ(Math.PI / 2).translate(x, 0.32, z), "#1b1c1e"),
    tinted(new CylinderGeometry(0.2, 0.2, 0.212, 14).rotateZ(Math.PI / 2).translate(x, 0.32, z), "#8d9195"),
  ];
  const lamp = (x: number, y: number, z: number, tone: string) => tinted(new SphereGeometry(0.09, 8, 6).scale(1.9, 0.7, 0.5).translate(x, y, z), tone);
  return mergeGeometries([
    tinted(profile(BODY, 1.76, 0.1), color),
    tinted(profile(CABIN, 1.52, 0.12), "#20262b"),
    tinted(profile(ROOF, 1.42, 0.08), color),
    ...[-1, 1].flatMap((side) => [...wheel(side * 0.79, 1.27), ...wheel(side * 0.79, -1.24), lamp(side * 0.66, 0.68, 2, "#e9ecec"), lamp(side * 0.68, 0.8, -2.04, "#7c2320")]),
  ]);
}
let cars: BufferGeometry[] | undefined;
/** Blanc, gris clair, anthracite, bleu nuit : les voitures que l'on croise vraiment. */
export const carGeometries = () => (cars ??= ["#e9e9e6", "#a9adb0", "#3a3e42", "#35455a"].map(car));
