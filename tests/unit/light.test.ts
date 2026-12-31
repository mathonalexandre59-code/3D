import { describe, expect, it } from "vitest";
import { layoutBuilding } from "@/domain/building";
import { defaultPlan, placeDoors, roomsOf, unitShell, type Interior, type Room } from "@/domain/interior";
import { buildProgram } from "@/domain/program";
import type { Ambience } from "@/features/interior/scene/ambiences";
import { Bake, type LightResult, type Surface } from "@/features/interior/scene/light/bake";
import { half, pack } from "@/features/interior/scene/light/pack";
import { lightLayout, lightScene, type LightLayout } from "@/features/interior/scene/light/scene-of";
import { Tracer } from "@/features/interior/scene/light/tracer";
import { CEILING, CUT, wallPanels } from "@/features/interior/scene/structure";

const building = layoutBuilding(buildProgram({ mix: { T1: 0, T2: 0, T3: 4, T4: 0, T5: 0 }, floorCount: 1, areas: { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 } }));
const shell = unitShell(building, building.units[0]);
const plan = defaultPlan(shell);

function setUp(of: Interior, ambience: Ambience, cut = false) {
  const rooms = roomsOf(of, shell);
  const height = cut ? CUT : CEILING;
  const doors = placeDoors(of);
  const layout = lightLayout(rooms, new Map(rooms.map((r) => [r.id, wallPanels(r, shell, of.walls, doors, height)])), cut);
  return { rooms, layout, scene: lightScene(shell, of, rooms, layout, ambience, cut, height) };
}
function light(of: Interior, ambience: Ambience, cut = false, passes = 3) {
  const { rooms, layout, scene } = setUp(of, ambience, cut);
  const bake = new Bake(scene);
  for (let i = 0; i < passes; i++) bake.pass();
  return { rooms, layout, scene, result: bake.result() };
}
/** Éclairement moyen d'une liste de surfaces. */
function level({ map }: LightResult, { width }: LightLayout, surfaces: readonly Surface[]): number {
  let [sum, count] = [0, 0];
  for (const { chart: [left, top, columns, rows] } of surfaces)
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const at = ((top + j) * width + left + i) * 4;
        sum += (map[at] + map[at + 1] + map[at + 2]) / 3;
        count++;
      }
  return sum / count;
}
const floorOf = (lit: ReturnType<typeof light>, kind: Room["kind"]) => level(lit.result, lit.layout, lit.layout.rooms.get(lit.rooms.find((r) => r.kind === kind)!.id)!.floor);

describe("parcours des rayons", () => {
  // Un cube d'un mètre, posé à deux mètres.
  const tracer = new Tracer(Float32Array.from([2, 0, -0.5, 3, 1, 0.5]));
  it("trouve la face touchée, sa distance et son orientation", () => {
    expect(tracer.trace(0, 0.5, 0, 1, 0, 0, 10, false)).toBe(true);
    expect(tracer.hit).toMatchObject({ box: 0, axis: 0, sign: -1 });
    expect(tracer.hit.distance).toBeCloseTo(2);
    expect(tracer.trace(0, 0.5, 0, -1, 0, 0, 10, false)).toBe(false);
    expect(tracer.trace(0, 0.5, 0, 1, 0, 0, 1.5, true)).toBe(false);
  });
  it("reconnaît un point enfermé dans un volume", () => {
    expect(tracer.inside(2.5, 0.5, 0)).toBe(true);
    expect(tracer.inside(1.5, 0.5, 0)).toBe(false);
  });
});

describe("lumière d'un logement", () => {
  it("ne laisse aucun chevauchement dans l'image de lumière", () => {
    const { layout } = setUp(plan, "day");
    const taken = new Set<number>();
    for (const { chart: [left, top, columns, rows] } of [...layout.rooms.values()].flatMap((r) => [...r.floor, ...r.ceiling, ...r.walls]))
      for (let j = -1; j <= rows; j++)
        for (let i = -1; i <= columns; i++) {
          const at = (top + j) * layout.width + left + i;
          expect(left + i).toBeGreaterThanOrEqual(0);
          expect(left + i).toBeLessThan(layout.width);
          expect(top + j).toBeLessThan(layout.height);
          expect(taken.has(at)).toBe(false);
          taken.add(at);
        }
  });

  it("donne toujours la même image pour le même logement, sans valeur impossible", () => {
    const [a, b] = [light(plan, "day", false, 1), light(plan, "day", false, 1)];
    expect(a.result.map).toEqual(b.result.map);
    expect(a.result.probes).toEqual(b.result.probes);
    for (const values of [a.result.map, a.result.probes]) expect(values.every(Number.isFinite)).toBe(true);
    expect(a.result.map.every((v) => v >= 0)).toBe(true);
  });

  it("éclaire davantage le sol près de la baie qu'au fond du séjour", () => {
    const { rooms, layout, result } = light({ ...plan, items: [] }, "day");
    const room = rooms.find((r) => r.kind === "living")!;
    const [near, far] = [[0.4, 1.4], [room.bounds.y1 - 1.4, room.bounds.y1 - 0.4]].map(([from, to]) => {
      let [sum, count] = [0, 0];
      for (const { origin, across, chart: [left, top, columns, rows] } of layout.rooms.get(room.id)!.floor)
        for (let j = 0; j < rows; j++) {
          const y = origin[2] + (across[2] * j) / (rows - 1);
          if (y < from || y > to) continue;
          for (let i = 0; i < columns; i++) [sum, count] = [sum + result.map[((top + j) * layout.width + left + i) * 4 + 1], count + 1];
        }
      return sum / count;
    });
    expect(near).toBeGreaterThan(far * 2);
    expect(far).toBeGreaterThan(0);
  });

  it("allume les lampes la nuit, et seulement les pièces sans fenêtre le jour", () => {
    expect(setUp(plan, "night").scene.lamps.length).toBeGreaterThanOrEqual(setUp(plan, "night").rooms.length);
    const blind = setUp(plan, "day").rooms.filter((r) => !r.openings.some((o) => o.kind !== "entrance"));
    expect(blind.length).toBeGreaterThan(0);
    expect(setUp(plan, "day").scene.lamps).toHaveLength(blind.length);
  });

  it("assombrit une pièce peinte en bleu nuit et garde claire la même pièce blanche", () => {
    const bedroom = roomsOf(plan, shell).find((r) => r.kind === "bedroom")!;
    const painted = { ...plan, rooms: plan.rooms.map((r) => (r.id === bedroom.id ? { ...r, paint: "navy" as const } : r)) };
    expect(floorOf(light(painted, "day"), "bedroom")).toBeLessThan(floorOf(light(plan, "day"), "bedroom") * 0.97);
  });

  it("éclaire toute la maquette ouverte, même les pièces sans fenêtre", () => {
    const lit = light(plan, "day", true, 1);
    expect(floorOf(lit, "bathroom")).toBeGreaterThan(floorOf(lit, "living") * 0.3);
  });
});

describe("préparation pour la carte graphique", () => {
  it("écrit des nombres sur seize bits", () => {
    expect([0, 1, 2, 0.5, -1, 1024].map(half)).toEqual([0, 0x3c00, 0x4000, 0x3800, 0xbc00, 0x6400]);
  });
  it("corrige la dominante de couleur sans changer la luminosité", () => {
    const map = Float32Array.from([4, 3, 1, 1]);
    const { balance } = pack({ map, probes: new Float32Array(27), passes: 1 }, { grid: { min: [0, 0, 0], max: [1, 1, 1], size: [1, 1, 1] }, neutral: 1 });
    const [r, g, b] = [4 * balance[0], 3 * balance[1], balance[2]];
    expect(r).toBeCloseTo(g);
    expect(g).toBeCloseTo(b);
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeCloseTo(0.2126 * 4 + 0.7152 * 3 + 0.0722);
  });
});
