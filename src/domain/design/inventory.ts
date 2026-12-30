import {
  FURNITURE,
  entranceOf,
  isBearing,
  edgesOf,
  itemsIn,
  lengthOf,
  placeDoors,
  pointOn,
  roomsBeside,
  sectionsOf,
  spanOf,
  thicknessOf,
  windowsOf,
  type Certainty,
  type Room,
} from "../interior";
import { formatArea, formatNumber, plural } from "../program/format";
import { isWet, narrowest, shown, type Dwelling, type Finding } from "./analyse";

/**
 * D'où vient une information.
 * drawn : mesurée sur le modèle · missing : personne ne l'a donnée, l'application ne la devine pas.
 */
export type Origin = Certainty | "drawn" | "missing";
export const ORIGINS: Record<Origin, { label: string; help: string }> = {
  confirmed: { label: "Confirmé", help: "Vous avez indiqué qu'un professionnel ou un document fiable l'a confirmé." },
  declared: { label: "Indiqué", help: "Vous l'avez indiqué, sans confirmation d'un professionnel." },
  assumed: { label: "Supposé", help: "Personne ne l'a vérifié : c'est l'hypothèse de départ." },
  drawn: { label: "Mesuré", help: "Mesuré sur le modèle de l'application, pas sur le bâtiment réel." },
  missing: { label: "Non renseigné", help: "L'application ne le devine pas." },
};

export interface PlanElement {
  id: string;
  name: string;
  detail: string;
  origin: Origin;
  target: Finding["target"];
  /** Vrai pour la ligne qui dit qu'aucun élément de cette sorte n'est renseigné. */
  absent?: true;
}
export interface ElementGroup {
  id: string;
  title: string;
  elements: PlanElement[];
}

const meters = (value: number) => `${formatNumber(Math.round(value * 100) / 100)} m`;
const SIDES = { front: "façade", back: "palier", left: "côté gauche", right: "côté droit" } as const;
/** Un logement redessiné garde le sens du plan importé : la façade peut être n'importe où. */
const SURVEY_SIDES = { front: "en haut du plan", back: "en bas du plan", left: "à gauche du plan", right: "à droite du plan" } as const;
const DOORS = { hinged: "Battante", sliding: "Coulissante", opening: "Passage libre" } as const;

/** Tous les éléments du plan, avec leurs caractéristiques et ce que l'on sait vraiment d'eux. */
export function inventoryOf({ shell, plan }: Dwelling, rooms: readonly Room[]): ElementGroup[] {
  const { survey } = shell;
  const sides = survey ? SURVEY_SIDES : SIDES;
  const names = (beside: readonly (Room | undefined)[]) => beside.map((r) => r?.name ?? "extérieur").join(" et ");
  const walls = plan.walls.map((wall): PlanElement & { bearing: boolean } => {
    const span = spanOf(wall);
    const longest = sectionsOf(plan.walls, wall).reduce((a, b) => (lengthOf(b) > lengthOf(a) ? b : a));
    const beside = roomsBeside(rooms, { span: longest, center: pointOn(longest, (longest.from + longest.to) / 2) });
    return {
      id: wall.id,
      name: `Entre ${names(beside)}`,
      detail: `${meters(lengthOf(span))} de long, ${Math.round(thicknessOf(wall) * 100)} cm d'épaisseur dessinée${survey && !wall.certainty ? ", nature à vérifier" : ""}`,
      origin: wall.certainty ?? "assumed",
      target: { type: "wall", id: wall.id },
      bearing: isBearing(wall),
    };
  });
  const outer = edgesOf(shell).map(({ side, from, to }, i): PlanElement => ({
    id: `outer-${i}`,
    name: survey
      ? `${shell.exterior[side] ? "Mur extérieur" : "Mur du contour"}, ${sides[side]}`
      : shell.exterior[side] ? `Mur extérieur, ${sides[side]}` : side === "back" ? "Mur du palier" : `Mur mitoyen, ${sides[side]}`,
    detail: `${meters(to - from)} de long. Il ne se modifie pas. Porteur ou non : inconnu.`,
    origin: "missing",
    target: null,
  }));
  const guessed = new Set(survey?.openings.filter((o) => !o.heightGiven).map((o) => o.id));
  const windows = windowsOf(shell).map((o, i): PlanElement => {
    const height = "id" in o && guessed.has(o.id as string) ? "hauteur supposée " : "";
    const inside = rooms.find((r) => r.openings.includes(o));
    return {
      id: `window-${i}`,
      name: `${o.kind === "french" ? "Porte-fenêtre" : "Fenêtre"}, ${sides[o.side]}`,
      detail: `${meters(o.width)} × ${height}${meters(o.height)}${inside ? `, dans « ${inside.name} »` : ""}`,
      origin: survey ? "declared" : "drawn",
      target: inside ? { type: "room", id: inside.id } : null,
    };
  });
  const doors = placeDoors(plan).map((placed): PlanElement => ({
    id: placed.door.id,
    name: `Entre ${names(roomsBeside(rooms, placed))}`,
    detail: `${DOORS[placed.door.kind]}, ${meters(placed.door.width)} de large`,
    origin: "drawn",
    target: { type: "door", id: placed.door.id },
  }));
  const entrance = entranceOf(shell);
  doors.push({ id: "entrance", name: survey ? "Porte d'entrée" : "Porte palière", detail: `${meters(entrance.width)} de large, ${sides[entrance.side]}`, origin: survey ? "declared" : "drawn", target: null });

  const sorted = [...rooms].sort((a, b) => b.area - a.area);
  const place = (r: Room, detail: string): PlanElement => ({ id: r.id, name: r.name, detail, origin: "drawn", target: { type: "room", id: r.id } });
  const fixtures = (kind: "column" | "shaft") =>
    plan.fixtures.filter((f) => f.kind === kind).map((f, i): PlanElement => ({
      id: f.id,
      name: `${kind === "column" ? "Poteau" : "Gaine"} ${i + 1}`,
      detail: `${meters(f.width)} × ${meters(f.depth)}`,
      origin: f.certainty,
      target: { type: "fixture", id: f.id },
    }));
  /** Ce qui manque est écrit : une liste vide laisserait croire qu'il n'y en a pas. */
  const orMissing = (elements: PlanElement[], id: string, name: string, detail: string): PlanElement[] =>
    elements.length > 0 ? elements : [{ id, name, detail, origin: "missing", target: null, absent: true }];

  return [
    { id: "bearing", title: "Murs porteurs", elements: orMissing(walls.filter((w) => w.bearing), "no-bearing", "Aucun mur porteur indiqué", "Choisissez un mur sur le plan pour l'indiquer.") },
    { id: "partitions", title: "Cloisons", elements: walls.filter((w) => !w.bearing) },
    { id: "outer", title: survey ? "Contour du logement" : "Murs du bâtiment", elements: outer },
    { id: "columns", title: "Poteaux", elements: orMissing(fixtures("column"), "no-column", "Aucun poteau indiqué", "L'outil « Poteau » du plan permet d'en placer un.") },
    { id: "shafts", title: "Gaines techniques", elements: orMissing(fixtures("shaft"), "no-shaft", "Aucune gaine indiquée", "L'outil « Gaine » du plan permet d'en placer une.") },
    { id: "windows", title: "Fenêtres", elements: windows },
    { id: "doors", title: "Portes et passages", elements: doors },
    { id: "rooms", title: "Pièces", elements: sorted.filter((r) => r.kind !== "entrance" && !isWet(r)).map((r) => place(r, formatArea(shown(r.area)))) },
    {
      id: "wet",
      title: "Cuisine, salle de bains et WC",
      elements: sorted.filter(isWet).map((r) => {
        const equipment = [...new Set(itemsIn(plan, r).filter((i) => FURNITURE[i.type].group === "Salle de bains" || i.type.startsWith("kitchen") || i.type === "island").map((i) => FURNITURE[i.type].label))];
        return place(r, `${formatArea(shown(r.area))}${equipment.length > 0 ? ` : ${equipment.join(", ").toLowerCase().replace("wc", "WC")}` : ", sans équipement dessiné"}`);
      }),
    },
    {
      id: "circulation",
      title: "Entrée et couloirs",
      elements: sorted.filter((r) => r.kind === "entrance").map((r) => place(r, `${formatArea(shown(r.area))}, ${meters(narrowest(r, plan, shell))} au plus étroit`)),
    },
    {
      id: "commons",
      title: "Parties communes",
      elements: [
        { id: "stairs", name: "Escalier et hall", detail: "Dessinés dans la maquette du bâtiment, sans dimensions détaillées.", origin: "assumed", target: null },
        { id: "lift", name: "Ascenseur", detail: "Non représenté dans la maquette.", origin: "missing", target: null },
      ],
    },
  ].filter((g) => g.elements.length > 0) as ElementGroup[];
}

/** « 12 cloisons », pour l'en-tête d'un groupe. */
export const countOf = ({ elements }: ElementGroup) => {
  const known = elements.filter((e) => !e.absent).length;
  return known === 0 ? "Non renseigné" : plural(known, "élément");
};
