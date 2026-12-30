import { FURNITURE, ROOMS } from "./catalogue";
import { itemArea, doorClearance, fixtureArea, overlaps, placeDoors, voidsOf, wallArea } from "./geometry";
import { reachableRooms, roomsBeside, roomsOf } from "./rooms";
import type { FurnitureType, Interior } from "./schema";
import { entranceOf, openingFront, openingPoint, windowsOf, type Shell } from "./shell";
import { groundOf, reachable } from "./walk";

/**
 * Points à revoir dans un plan : du bon sens, calculé sur le dessin.
 *
 * Ce ne sont PAS des vérifications réglementaires : ni l'accessibilité, ni la sécurité, ni les
 * surfaces minimales ne sont contrôlées ici.
 */
export interface PlanIssue {
  id: string;
  /** warning : à corriger · info : à savoir. */
  level: "warning" | "info";
  code: "access" | "passage" | "furniture" | "window" | "window-wall" | "bedrooms" | "equipment";
  message: string;
  target: { type: "item" | "wall" | "door" | "room" | "fixture"; id: string } | null;
}

/** Les cloisons qui arrivent devant une fenêtre. */
export const wallsAtWindows = (plan: Pick<Interior, "walls">, shell: Shell) => {
  const fronts = windowsOf(shell).map((o) => openingFront(shell, o, 0.03));
  return plan.walls.filter((wall) => fronts.some((f) => overlaps(f, wallArea(wall), 0.005)));
};

export function inspectPlan(plan: Interior, shell: Shell): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const add = (code: PlanIssue["code"], level: PlanIssue["level"], message: string, target: PlanIssue["target"] = null) =>
    issues.push({ id: `${target ? `${target.type}-${target.id}` : "plan"}-${issues.length}`, level, code, message, target });
  const rooms = roomsOf(plan, shell);
  const doors = placeDoors(plan);
  const solid = plan.items.filter((i) => !FURNITURE[i.type].flat);
  const name = (type: FurnitureType) => `« ${FURNITURE[type].label} »`;

  // Accès aux pièces.
  const reached = reachableRooms(plan, shell, rooms);
  for (const room of rooms) {
    if (!reached.has(room.id)) add("access", "warning", `« ${room.name} » n'a pas d'accès : ajoutez une porte.`, { type: "room", id: room.id });
  }
  const start = openingPoint(shell, entranceOf(shell), 0.4);
  const sides = doors.flatMap((d) => {
    const beside = roomsBeside(rooms, d);
    return ([-1, 1] as const).map((s, i) => ({
      door: d.door.id,
      room: beside[i],
      point: d.span.vertical ? { x: d.center.x + s * 0.32, y: d.center.y } : { x: d.center.x, y: d.center.y + s * 0.32 },
    }));
  });
  const points = sides.map((s) => s.point);
  const empty = reachable(groundOf(plan, shell, false), start, points);
  const full = reachable(groundOf(plan, shell), start, points);
  const blocked = new Set<string>();
  sides.forEach(({ door, room }, i) => {
    if (!empty[i] || full[i] || !room || blocked.has(room.id)) return;
    blocked.add(room.id);
    add("passage", "warning", `Des meubles gênent le passage vers « ${room.name} ».`, { type: "door", id: door });
  });

  // Meubles qui se chevauchent, ou qui empêchent une porte de s'ouvrir.
  const walls = plan.walls.map(wallArea);
  solid.forEach((item, index) => {
    const area = itemArea(item);
    const target = { type: "item" as const, id: item.id };
    if (walls.some((w) => overlaps(w, area, 0.02))) return add("furniture", "warning", `${name(item.type)} traverse une cloison.`, target);
    if (voidsOf(plan).some((v) => overlaps(v, area, 0.02))) return add("furniture", "warning", `${name(item.type)} sort du logement.`, target);
    const fixture = plan.fixtures.find((f) => overlaps(fixtureArea(f), area, 0.02));
    if (fixture) return add("furniture", "warning", `${name(item.type)} est à la place ${fixture.kind === "column" ? "d'un poteau" : "d'une gaine"}.`, target);
    const other = solid.slice(index + 1).find((o) => overlaps(itemArea(o), area, 0.03));
    if (other) return add("furniture", "warning", `${name(item.type)} et ${name(other.type)} se chevauchent.`, target);
    const swing = doors.find((d) => d.door.kind === "hinged" && overlaps(doorClearance(d)[d.door.swing === 1 ? 0 : 1], area, 0.05));
    if (swing) return add("furniture", "warning", `${name(item.type)} gêne l'ouverture d'une porte.`, target);
    if (overlaps(openingFront(shell, entranceOf(shell), 0.9), area, 0.05)) add("furniture", "warning", `${name(item.type)} gêne la porte d'entrée du logement.`, target);
  });

  // Fenêtres.
  for (const room of rooms) {
    const needsLight = room.labels.filter((l) => l.kind === "living" || l.kind === "bedroom" || l.kind === "office");
    if (needsLight.length > 0 && !room.openings.some((o) => o.kind !== "entrance")) {
      add("window", "warning", `« ${room.name} » n'a pas de fenêtre.`, { type: "room", id: room.id });
    }
  }
  for (const wall of wallsAtWindows(plan, shell)) add("window-wall", "warning", "Une cloison arrive devant une fenêtre.", { type: "wall", id: wall.id });

  // Ce que le programme annonce.
  const expected = Number(shell.typology[1]) - 1;
  const bedrooms = plan.rooms.filter((r) => r.kind === "bedroom").length;
  if (bedrooms !== expected) {
    const count = (n: number) => (n === 0 ? "aucune chambre" : n === 1 ? "1 chambre" : `${n} chambres`);
    add("bedrooms", "info", `Un ${shell.typology} compte habituellement ${count(expected)} ; ce plan en a ${bedrooms === 0 ? "aucune" : bedrooms}. Le programme, lui, ne change pas.`);
  }
  if (plan.items.length > 0) {
    const missing = (types: FurnitureType[], label: string) => {
      if (!plan.items.some((i) => types.includes(i.type))) add("equipment", "info", `Aucun équipement « ${label} » n'est placé.`);
    };
    missing(["kitchen", "kitchen_large", "kitchen_small"], ROOMS.kitchen.label);
    missing(["bathtub", "shower"], "Douche ou baignoire");
    missing(["toilet"], ROOMS.toilet.label);
  }
  return issues;
}
