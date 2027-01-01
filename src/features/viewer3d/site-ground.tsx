"use client";

import { useEffect, useMemo } from "react";
import { DoubleSide, ExtrudeGeometry, Shape, ShapeGeometry, Vector2 } from "three";
import type { BuildingLayout } from "@/domain/building";
import type { Site, SiteMeasure } from "@/domain/site";
import { groundOf } from "./ground";
import { InstancedBoxes, ignorePointer } from "./instanced-boxes";
import { Neighbourhood } from "./neighbourhood";
import { Cars, Hedges, People, Trees } from "./instanced-objects";
import { useMatters } from "./stage";
import { ShadowFloor, THICKNESS, occluder, useRoundedPlate } from "./surroundings";

/** La rue est un peu plus basse que les parcelles, comme en vrai. */
const CURB = 0.18;

/** La vraie parcelle : son contour, ses rues, et tout ce que le moteur y a réellement posé. */
export function SiteGround({ site, layout, measure }: { site: Site; layout: BuildingLayout; measure: SiteMeasure }) {
  const ground = useMemo(() => groundOf(site, layout, measure), [site, layout, measure]);
  const { plate } = ground;
  const matters = useMatters();
  const base = useRoundedPlate(plate, 0, THICKNESS);
  const lawn = useMemo(() => {
    const shape = new Shape();
    // Le dessin est à plat puis couché : `y` du plan devient `-y` dans le dessin.
    ground.lawn.forEach(({ x, y }, i) => (i === 0 ? shape.moveTo(x, -y) : shape.lineTo(x, -y)));
    return new ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false });
  }, [ground.lawn]);
  useEffect(() => () => lawn.dispose(), [lawn]);

  return (
    <group>
      <group position={[plate.x, 0, plate.z]}>
        <ShadowFloor radius={Math.max(plate.width, plate.depth) * 4 + 100} />
        <mesh
          geometry={base}
          material={matters.get(site.land ? "asphalt" : "plinth")}
          rotation-x={-Math.PI / 2}
          position={[0, -THICKNESS - (site.land ? CURB : 0.03), 0]}
          castShadow
          receiveShadow
          raycast={ignorePointer}
          ref={occluder}
        />
      </group>
      {site.land && <Neighbourhood plots={ground.plots} neighbours={ground.neighbours} layout={layout} />}
      <mesh geometry={lawn} material={matters.get("grass")} rotation-x={-Math.PI / 2} position={[0, -0.06, 0]} receiveShadow raycast={ignorePointer} />
      <InstancedBoxes boxes={ground.roads} matter="asphalt" />
      <InstancedBoxes boxes={ground.sidewalks} matter="pavers" />
      <InstancedBoxes boxes={ground.dashes} matter="paint" />
      <InstancedBoxes boxes={ground.lanes} matter="asphalt" />
      <InstancedBoxes boxes={ground.marks} matter="paint" />
      <InstancedBoxes boxes={ground.ramps} matter="door" />
      <InstancedBoxes boxes={ground.paths} matter="pavers" />
      <InstancedBoxes boxes={ground.terraces} matter="pavers" />
      <Hedges hedges={ground.limits} />
      <Cars cars={ground.cars} />
      {site.north !== null && <Compass {...ground.compass} north={site.north} />}
      <Trees trees={ground.trees} />
      <People people={ground.people} />
    </group>
  );
}

/** La flèche du nord, posée à plat sur le socle : un « N » et sa pointe. */
function Compass({ x, z, north }: { x: number; z: number; north: number }) {
  const geometry = useMemo(() => {
    const arrow = new Shape([new Vector2(0, 2.7), new Vector2(1.15, 0.75), new Vector2(-1.15, 0.75)]);
    const letter = new Shape(
      [[-0.95, 0.3], [-0.95, -2.3], [-0.45, -2.3], [-0.45, -0.65], [0.45, -2.3], [0.95, -2.3], [0.95, 0.3], [0.45, 0.3], [0.45, -1.35], [-0.45, 0.3]].map(([a, b]) => new Vector2(a, b)),
    );
    return new ShapeGeometry([arrow, letter]);
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group position={[x, 0.01, z]} rotation-y={(-north * Math.PI) / 180}>
      <mesh geometry={geometry} rotation-x={-Math.PI / 2}>
        <meshBasicMaterial color="#42526a" side={DoubleSide} />
      </mesh>
    </group>
  );
}
