import { BoxGeometry, BufferAttribute, BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Area } from "@/domain/interior";
import { isTurned } from "@/domain/interior";
import type { Surface } from "./light/bake";
import type { LightLayout } from "./light/scene-of";
import { inwardOf, type Box, type Panel } from "./structure";

/** Réunit des volumes en un seul objet : la carte graphique n'a qu'un dessin à faire. */
export function boxesGeometry(boxes: readonly Box[]): BufferGeometry {
  if (boxes.length === 0) return new BufferGeometry();
  return mergeGeometries(boxes.map(({ at, size }) => new BoxGeometry(...size).translate(...at)));
}

type Corner = [x: number, y: number, z: number, u: number, v: number];

/** Des rectangles. Les coins sont donnés dans le sens inverse des aiguilles d'une montre, vus de face. */
function quads(list: { corners: [Corner, Corner, Corner, Corner]; normal: [number, number, number] }[]): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  list.forEach(({ corners, normal: n }, i) => {
    for (const [x, y, z, u, v] of corners) {
      position.push(x, y, z);
      normal.push(...n);
      uv.push(u, v);
    }
    index.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geometry.setIndex(index);
  return geometry;
}

/** Ajoute à chaque rectangle sa place dans l'image de lumière. Les rectangles suivent l'ordre des surfaces. */
export function withLight(geometry: BufferGeometry, surfaces: readonly Surface[], { width, height }: Pick<LightLayout, "width" | "height">): BufferGeometry {
  const position = geometry.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  const part = (p: readonly number[], origin: Surface["origin"], side: Surface["along"]) => {
    const long = side[0] ** 2 + side[1] ** 2 + side[2] ** 2;
    return Math.max(0, Math.min(1, side.reduce((sum, s, k) => sum + (p[k] - origin[k]) * s, 0) / long));
  };
  for (let i = 0; i < position.count; i++) {
    const { origin, along, across, chart } = surfaces[i >> 2];
    const p = [position.getX(i), position.getY(i), position.getZ(i)];
    uv[i * 2] = (chart[0] + 0.5 + part(p, origin, along) * (chart[2] - 1)) / width;
    uv[i * 2 + 1] = (chart[1] + 0.5 + part(p, origin, across) * (chart[3] - 1)) / height;
  }
  geometry.setAttribute("uv1", new BufferAttribute(uv, 2));
  return geometry;
}

/** Léger recouvrement entre deux morceaux d'un même mur : aucun jour ne se voit. */
const JOIN = 0.002;

/** Les murs peints d'une pièce. `u`, `v` en mètres. */
export function panelsGeometry(panels: readonly Panel[], offset = 0.002): BufferGeometry {
  return quads(
    panels.map(({ face, from, to, bottom, top }) => {
      const inward = inwardOf(face);
      const line = face.line + inward * offset;
      const turned = isTurned(face.rotation);
      const corner = (along: number, y: number): Corner => (turned ? [line, y, along, along, y] : [along, y, line, along, y]);
      // Vu de l'intérieur, on parcourt le mur de gauche à droite.
      const [a, b] = turned === (inward === 1) ? [to + JOIN, from - JOIN] : [from - JOIN, to + JOIN];
      return {
        corners: [corner(a, bottom), corner(b, bottom), corner(b, top), corner(a, top)],
        normal: turned ? [inward, 0, 0] : [0, 0, inward],
      };
    }),
  );
}

/** Une surface horizontale, tournée vers le haut (ou vers le bas pour un plafond). `u`, `v` en mètres. */
export function flatGeometry(areas: readonly Area[], y: number, up = true): BufferGeometry {
  return quads(
    areas.map(({ x0, x1, y0, y1 }) => {
      const corners: [Corner, Corner, Corner, Corner] = [
        [x0, y, y1, x0, -y1],
        [x1, y, y1, x1, -y1],
        [x1, y, y0, x1, -y0],
        [x0, y, y0, x0, -y0],
      ];
      return { corners: up ? corners : ([...corners].reverse() as typeof corners), normal: [0, up ? 1 : -1, 0] };
    }),
  );
}
