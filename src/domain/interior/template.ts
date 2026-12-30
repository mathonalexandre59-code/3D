import { facadeBays, serviceCells, studioBathroom } from "../building";
import type { Typology } from "../program";
import { cm, wallOf } from "./geometry";
import type { Door, Interior, RoomKind, RoomLabel, Wall } from "./schema";

/*
 * Plan de départ d'un logement, séjour à droite :
 *
 *      ┌───────┬──────┬──────┬──────────┐  façade
 *      │ ch. 1 │ ch.2 │ ch.3 │  séjour  │
 *      ├───────┴──────┴──────┤          │
 *      │        couloir              cuisine
 *      ├──────┬──────┬──┐    │          │
 *      │ bain │ buan.│WC│ent.│          │
 *      └──────┴──────┴──┴─▲──┴──────────┘  palier
 *
 * C'est une hypothèse de départ, que l'on modifie ensuite dans l'éditeur.
 */
const BEDROOM_DEPTH = 0.55;
const CORRIDOR = 1.1;
const ENTRANCE_DOOR = 0.93;

const lines = (depth: number) => {
  const top = depth * BEDROOM_DEPTH;
  return { top, bottom: Math.min(top + CORRIDOR, depth - 1.2) };
};

/** Position de la porte palière, séjour à droite. `onSide` : elle donne sur le côté, au niveau du couloir. */
export function entranceAt(typology: Typology, width: number, depth: number, onSide: boolean): number {
  if (onSide) {
    const { top, bottom } = lines(depth);
    return (top + bottom) / 2;
  }
  if (typology === "T1") return (studioBathroom(width) + width) / 2;
  return width - facadeBays({ envelope: typology, width }).living - serviceCells({ envelope: typology, width }).at(-1)!.width / 2;
}
export const ENTRANCE_WIDTH = ENTRANCE_DOOR;

/** Les cloisons, portes et pièces de départ, sans meubles, séjour à droite. */
export function templatePlan(typology: Typology, width: number, depth: number, onSide: boolean): Interior {
  const walls: Wall[] = [];
  const doors: Door[] = [];
  const rooms: RoomLabel[] = [];
  const wall = (vertical: boolean, line: number, from: number, to: number) => {
    const id = `w${walls.length + 1}`;
    walls.push(wallOf(id, { vertical, line, from, to }));
    return { id, from, length: to - from };
  };
  type Built = ReturnType<typeof wall>;
  const door = (
    { id, from, length }: Built,
    position: number,
    wanted: number,
    options: Partial<Pick<Door, "kind" | "hinge" | "swing">> = {},
  ) => {
    const doorWidth = Math.max(0.6, Math.min(wanted, length - 0.16));
    const half = doorWidth / 2 + 0.05;
    const at = Math.max(half, Math.min(position - from, length - half));
    doors.push({ id: `d${doors.length + 1}`, wallId: id, at: cm(at), width: cm(doorWidth), kind: "hinged", hinge: "end", swing: -1, ...options });
  };
  const room = (kind: RoomKind, x: number, y: number, name: string | null = null) =>
    rooms.push({ id: `r${rooms.length + 1}`, kind, name, x: cm(x), y: cm(y), floor: null, paint: null });

  const { top, bottom } = lines(depth);
  const finish = (): Interior => ({ width, depth, flipped: false, walls, doors, rooms, items: [], fixtures: [] });

  if (typology === "T1") {
    const bath = studioBathroom(width);
    const side = wall(true, bath, bottom, depth);
    wall(false, bottom, 0, bath);
    door(side, bottom + 0.6, 0.83, { swing: -1, hinge: "start" });
    room("living", width / 2, top * 0.45);
    room("kitchen", (bath + width) / 2, bottom - 0.2);
    room("bathroom", bath / 2, (bottom + depth) / 2);
    return finish();
  }

  const { living, bedrooms } = facadeBays({ envelope: typology, width });
  const night = width - living;
  const cells = serviceCells({ envelope: typology, width });
  const party = wall(true, night, 0, depth);
  const middle = (top + bottom) / 2;
  door(party, middle, 0.93, { kind: "opening" });

  // Chambres, le long de la façade.
  let x = 0;
  const bedroomWall = wall(false, top, 0, night);
  /** T2 : pas de couloir, la salle de bains monte jusqu'à la chambre. */
  const compact = typology === "T2" && !onSide;
  const hall = cells.slice(0, -1).reduce((sum, c) => sum + c.width, 0);
  bedrooms.forEach((bay, i) => {
    const end = x + bay;
    if (i < bedrooms.length - 1) wall(true, end, 0, top);
    door(bedroomWall, compact ? hall + (night - hall) / 2 : end - 0.62, 0.83, { swing: -1, hinge: "end" });
    room("bedroom", x + bay / 2, top / 2);
    x = end;
  });

  // Pièces de service, le long du palier.
  x = 0;
  const serviceTop = compact ? top : bottom;
  const serviceWall = compact ? null : wall(false, bottom, 0, onSide ? night : hall);
  cells.forEach((cell, i) => {
    const end = x + cell.width;
    const isEntrance = i === cells.length - 1;
    if (!isEntrance) {
      const side = wall(true, end, serviceTop, depth);
      if (serviceWall) door(serviceWall, end - 0.45, 0.83, { swing: 1, hinge: "end" });
      else door(side, serviceTop + 0.6, 0.83, { swing: -1, hinge: "start" });
      room(cell.kind, (x + end) / 2, (serviceTop + depth) / 2, cell.name);
    } else if (onSide && serviceWall) {
      // La porte palière donne sur le couloir : la dernière pièce devient un rangement.
      door(serviceWall, (x + end) / 2, 0.83, { swing: -1, hinge: "end" });
      room("storage", (x + end) / 2, (serviceTop + depth) / 2);
      room("entrance", night / 2, middle);
    } else {
      room("entrance", (x + end) / 2, compact ? (top + depth) / 2 : bottom + 0.1);
    }
    x = end;
  });

  room("living", night + living / 2, top * 0.45);
  room("kitchen", night + living / 2, depth - 1.1);
  return finish();
}

/** Le même plan, vu dans un miroir : séjour à gauche. */
export function mirrored(plan: Interior): Interior {
  const { width } = plan;
  const flip = (x: number) => cm(width - x);
  const horizontal = new Set(plan.walls.filter((w) => w.y1 === w.y2).map((w) => w.id));
  const length = new Map(plan.walls.map((w) => [w.id, Math.abs(w.x2 - w.x1)]));
  return {
    ...plan,
    flipped: !plan.flipped,
    walls: plan.walls.map((w) => ({ ...w, x1: flip(Math.max(w.x1, w.x2)), x2: flip(Math.min(w.x1, w.x2)) })),
    doors: plan.doors.map((d) =>
      horizontal.has(d.wallId)
        ? { ...d, at: cm(length.get(d.wallId)! - d.at), hinge: d.hinge === "start" ? "end" : "start" }
        : { ...d, swing: d.swing === 1 ? -1 : 1 },
    ),
    rooms: plan.rooms.map((r) => ({ ...r, x: flip(r.x) })),
    fixtures: plan.fixtures.map((f) => ({ ...f, x: flip(f.x) })),
    items: plan.items.map((i) => ({ ...i, x: flip(i.x), rotation: i.rotation === 90 ? 270 : i.rotation === 270 ? 90 : i.rotation })),
  };
}
