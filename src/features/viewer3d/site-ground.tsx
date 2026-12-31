"use client";

import { useEffect, useMemo } from "react";
import { DoubleSide, ExtrudeGeometry, Shape, ShapeGeometry, Vector2 } from "three";
import type { BuildingLayout } from "@/domain/building";
import type { Site, SiteMeasure } from "@/domain/site";
import { groundOf } from "./ground";
import { InstancedBoxes } from "./instanced-boxes";
import { Neighbourhood } from "./neighbourhood";
import { Person, ShadowFloor, THICKNESS, TreeModel, useRoundedPlate } from "./surroundings";

/** La rue est un peu plus basse que les parcelles, comme en vrai. */
const CURB = 0.18;
const CAR_COLORS = ["#8ea0b5", "#c3ccd7"];

/** La vraie parcelle : son contour, ses rues, et tout ce que le moteur y a réellement posé. */
export function SiteGround({ site, layout, measure }: { site: Site; layout: BuildingLayout; measure: SiteMeasure }) {
  const ground = useMemo(() => groundOf(site, layout, measure), [site, layout, measure]);
  const { plate } = ground;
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
        <mesh geometry={base} rotation-x={-Math.PI / 2} position={[0, -THICKNESS - (site.land ? CURB : 0.03), 0]} castShadow receiveShadow>
          <meshStandardMaterial color={site.land ? "#d5dce5" : "#e9edf2"} roughness={1} />
        </mesh>
      </group>
      {site.land && <Neighbourhood plots={ground.plots} neighbours={ground.neighbours} layout={layout} />}
      <mesh geometry={lawn} rotation-x={-Math.PI / 2} position={[0, -0.06, 0]} receiveShadow>
        <meshStandardMaterial color="#cfdfca" roughness={1} />
      </mesh>
      <InstancedBoxes boxes={ground.roads} receiveShadow>
        <meshStandardMaterial color="#c6ced8" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.sidewalks} receiveShadow>
        <meshStandardMaterial color="#f4f6f9" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.dashes}>
        <meshStandardMaterial color="#f7f9fb" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.lanes} receiveShadow>
        <meshStandardMaterial color="#bcc6d1" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.marks}>
        <meshStandardMaterial color="#ffffff" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.ramps} receiveShadow>
        <meshStandardMaterial color="#5d6b7d" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.paths} receiveShadow>
        <meshStandardMaterial color="#f1ede4" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.terraces} receiveShadow>
        <meshStandardMaterial color="#f1f3f6" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={ground.limits} castShadow receiveShadow>
        <meshStandardMaterial color="#9dbb9a" roughness={1} />
      </InstancedBoxes>
      {CAR_COLORS.map((color, i) => (
        <InstancedBoxes key={color} boxes={ground.cars.filter((_, j) => j % 2 === i)} castShadow receiveShadow>
          <meshStandardMaterial color={color} roughness={0.7} />
        </InstancedBoxes>
      ))}
      <InstancedBoxes boxes={ground.cabins} castShadow>
        <meshStandardMaterial color="#5b6f87" roughness={0.5} />
      </InstancedBoxes>
      {site.north !== null && <Compass {...ground.compass} north={site.north} />}
      {ground.trees.map((tree, i) => (
        <TreeModel key={i} {...tree} />
      ))}
      {ground.people.map((person, i) => (
        <Person key={i} {...person} />
      ))}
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
