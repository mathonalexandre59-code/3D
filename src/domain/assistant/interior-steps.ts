import {
  FLOOR_LABELS,
  FURNITURE,
  FURNITURE_TYPES,
  inspectPlan,
  itemsIn,
  PAINT_LABELS,
  ROOM_KINDS,
  ROOMS,
  roomsOf,
  type Interior,
} from "../interior";
import { formatArea } from "../program";
import type { InteriorSteps } from "./interpretation";
import { interpretInterior, roomWithArticle, TIGHT, type OpenUnit } from "./local-interior";

/*
 * L'intérieur d'un logement, quand l'IA est nécessaire. Elle ne dessine rien : elle traduit une
 * demande libre en phrases simples, que les règles gratuites exécutent comme si on les avait tapées.
 */

/** Les phrases que l'IA peut écrire. Un test vérifie que les règles les comprennent toutes. */
export const INTERIOR_FORMS = [
  "Peins {pièce} en {couleur}",
  "Mets {sol} dans {pièce}",
  "Ajoute {nombre} {meuble} dans {pièce}",
  "Enlève les {meuble} dans {pièce}",
  "Meuble {pièce}",
  "Vide {pièce}",
  "Transforme {pièce} en {usage}",
  "Divise {pièce} en deux",
  "Crée une pièce {usage} dans {pièce}",
  "Supprime la cloison entre {pièce} et {pièce}",
  "Agrandis {pièce}",
  "Réduis {pièce}",
  "Déplace la cloison entre {pièce} et {pièce} de {nombre} cm vers {pièce}",
  "Ajoute une porte entre {pièce} et {pièce}",
  "Supprime la porte entre {pièce} et {pièce}",
  "Surface des pièces",
  "Vérifie le plan",
] as const;

const lower = (labels: string[]) => labels.map((l) => l.toLowerCase());
/** Les mots que l'IA peut employer dans ces phrases. */
export const INTERIOR_WORDS = {
  couleur: lower(Object.values(PAINT_LABELS)),
  sol: lower(Object.values(FLOOR_LABELS)),
  meuble: lower(FURNITURE_TYPES.map((t) => FURNITURE[t].label)),
  usage: lower(ROOM_KINDS.filter((k) => k !== "other").map((k) => ROOMS[k].label)),
};

/** Longueur maximale de la description envoyée à l'IA. Borne le coût d'un appel. */
export const MAX_UNIT_DESCRIPTION = 4000;

/** Le logement ouvert en quelques lignes : ses pièces, leurs finitions et leurs meubles. */
export function describeOpenUnit(open: OpenUnit): string {
  const rooms = open.rooms.map((room) => {
    const items = itemsIn(open.plan, room);
    const furniture = FURNITURE_TYPES.flatMap((type) => {
      const count = items.filter((i) => i.type === type).length;
      return count > 0 ? [`${count} × ${FURNITURE[type].label.toLowerCase()}`] : [];
    });
    return [
      `- ${roomWithArticle(room)}${room.id === open.roomId ? " (sélectionnée par l'utilisateur)" : ""} : ${formatArea(Math.round(room.area * 10) / 10)}`,
      `murs ${PAINT_LABELS[room.paint].toLowerCase()}`,
      `sol ${FLOOR_LABELS[room.floor].toLowerCase()}`,
      furniture.join(" ; ") || "aucun meuble",
    ].join(", ");
  });
  return [`${open.shell.typology} de ${formatArea(open.shell.area)}`, ...rooms].join("\n").slice(0, MAX_UNIT_DESCRIPTION);
}

/**
 * Exécute les phrases de l'IA, l'une après l'autre, sur le brouillon. Ce qui n'a pas pu être
 * fait est dit, avec la raison, et le contrôle du plan signale ce qu'elles ont dégradé.
 * `plan` vaut `null` si rien n'a changé.
 */
export function applyInteriorSteps(
  { steps, note }: InteriorSteps,
  open: OpenUnit,
): { plan: Interior | null; text: string; suggestions: string[] } {
  let current = open;
  const done: string[] = [];
  const answers: string[] = [];
  const suggestions = new Set<string>();
  for (const step of steps) {
    const reply = interpretInterior(step, [], current);
    if (reply?.kind === "edit") {
      current = { ...current, plan: reply.plan, rooms: roomsOf(reply.plan, current.shell) };
      done.push(reply.text.replace(TIGHT, ""));
    } else if (reply?.kind === "message") {
      answers.push(steps.length > 1 ? `« ${step} » : ${reply.text}` : reply.text);
      reply.suggestions.forEach((s) => suggestions.add(s));
    } else {
      // Quitter, annuler ou enregistrer reste un geste de l'utilisateur.
      answers.push(`« ${step} » : je ne sais pas le faire.`);
    }
  }
  const known = new Set(inspectPlan(open.plan, open.shell).map((i) => i.message));
  const issues = current.plan === open.plan ? [] : inspectPlan(current.plan, open.shell).filter((i) => !known.has(i.message));
  const text = [
    done.length > 0 && note,
    done.length > 2 ? done.map((d) => `• ${d}`).join("\n") : done.join(" "),
    done.length > 0 && answers.length > 0 && "Je n'ai pas pu tout faire :",
    ...answers,
    issues.length > 0 && `À vérifier sur le plan : ${issues.slice(0, 3).map((i) => i.message).join(" ")}`,
  ];
  return {
    plan: current.plan === open.plan ? null : current.plan,
    text: text.filter(Boolean).join("\n\n"),
    suggestions: [...suggestions].slice(0, 4),
  };
}
