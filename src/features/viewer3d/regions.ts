import { useEffect, useMemo } from "react";
import { BufferGeometry, EdgesGeometry, ExtrudeGeometry, Float32BufferAttribute, Path, Shape } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Region, SitePoint } from "@/domain/site";

/*
 * Des formes du plan vers la maquette. Un dessin se fait à plat puis se couche : le `y` du plan devient
 * `-y` dans le dessin, puis la profondeur `z` de la scène.
 */
const trace = <T extends Path>(path: T, ring: readonly SitePoint[]): T => {
  ring.forEach(({ x, y }, i) => (i === 0 ? path.moveTo(x, -y) : path.lineTo(x, -y)));
  path.closePath();
  return path;
};
const shapeOf = ({ outer, holes }: Region) => {
  const shape = trace(new Shape(), outer);
  shape.holes.push(...holes.map((hole) => trace(new Path(), hole)));
  return shape;
};
export interface Slab {
  regions: readonly Region[];
  bottom: number;
  top: number;
}
/** Des volumes droits posés entre deux hauteurs, réunis en un seul objet déjà couché. */
export function slabGeometry(slabs: readonly Slab[]): BufferGeometry {
  const parts = slabs.flatMap(({ regions, bottom, top }) =>
    regions.map((region) => new ExtrudeGeometry(shapeOf(region), { depth: Math.max(0.01, top - bottom), bevelEnabled: false }).translate(0, 0, bottom)),
  );
  const merged = parts.length > 0 ? mergeGeometries(parts) : new BufferGeometry().setAttribute("position", new Float32BufferAttribute([], 3));
  for (const part of parts) part.dispose();
  return merged.rotateX(-Math.PI / 2);
}
export function useSlabs(slabs: readonly Slab[]): BufferGeometry {
  const geometry = useMemo(() => slabGeometry(slabs), [slabs]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}
/** Les arêtes vives d'un volume. */
export function useEdges(geometry: BufferGeometry): BufferGeometry {
  const edges = useMemo(() => new EdgesGeometry(geometry, 25), [geometry]);
  useEffect(() => () => edges.dispose(), [edges]);
  return edges;
}
