import { layoutBuilding } from "../building";
import { applyChange, unitChanges } from "../changes";
import { itemsIn } from "../interior";
import { computeMetrics, floorLabel, plural, TYPOLOGIES, type Program } from "../program";
import { checkRequirements, measureProgram, type RequirementCheck } from "../requirements";
import { exampleRequests, neighbour } from "./examples";
import type { Entry } from "./conversation";
import { interiorExamples, interpretInterior, OPEN_A_UNIT, roomWithArticle, type OpenUnit } from "./local-interior";
import { subjectIn } from "./local-references";
import { interpretLocally } from "./local-interpreter";
import { WHICH_UNIT, type Pointed } from "./local-units";

/*
 * Ce que l'on peut demander maintenant, d'après ce qui est choisi à l'écran et ce qui ne va pas.
 * Chaque phrase est relue par les règles gratuites et essayée : elle n'est proposée que si elle marche.
 */
const SHOWN = 3;

/** La phrase qui ramène le programme dans une consigne, quand elle est évidente. */
function remedy({ requirement: { subject, typology, min, max } }: RequirementCheck, program: Program): string | null {
  const metrics = computeMetrics(program);
  const most = TYPOLOGIES.reduce((a, b) => (metrics.byTypology[b].count > metrics.byTypology[a].count ? b : a));
  const toward = (count: number, type: string) => (max !== null && count > max ? `Retire ${count - max} ${type}` : min !== null && count < min ? `Ajoute ${min - count} ${type}` : null);
  switch (subject) {
    case "floors": {
      const floors = max !== null && metrics.floorCount > max ? max : min;
      return floors === null ? null : `Passe le bâtiment à ${plural(floors, "niveau", "niveaux")}`;
    }
    case "units":
      return toward(metrics.totalUnits, most);
    case "typology_units":
      return typology && toward(metrics.byTypology[typology].count, typology);
    case "typology_area": {
      const limit = min ?? max;
      return typology && limit !== null ? `Passe la surface des ${typology} à ${limit} m²` : null;
    }
    default:
      return null;
  }
}

/** Devant la maquette : le logement choisi, le niveau affiché, une consigne non respectée, sinon le programme. */
export function usefulRequests(program: Program, pointed: Pointed): string[] {
  const { units } = layoutBuilding(program);
  const unit = units.find((u) => u.unitId === pointed.unitId);
  const onFloor = pointed.floor === null ? [] : units.filter((u) => u.floor === pointed.floor);
  const usual = TYPOLOGIES.reduce((a, b) => (onFloor.filter((u) => u.typology === b).length > onFloor.filter((u) => u.typology === a).length ? b : a));
  const broken = program.site || program.requirements.length > 0 ? checkRequirements(measureProgram(program)).filter((c) => c.state === "broken") : [];
  const candidates = unit
    ? [
        `Passe ce logement en ${neighbour(unit.typology)}`,
        "Agrandis ce logement de 5 m²",
        ...(program.floorCount > 1 ? [`Déplace ce logement au ${floorLabel(unit.floor === program.floorCount - 1 ? unit.floor - 1 : program.floorCount - 1)}`] : []),
      ]
    : pointed.floor !== null
      ? [`Ajoute 1 ${usual} à cet étage`, `Passe les ${usual} de cet étage en ${neighbour(usual)}`]
      : [...broken.flatMap((c) => remedy(c, program) ?? []), ...exampleRequests(computeMetrics(program)).slice(0, 3)];
  return [...new Set(candidates)].filter((text) => works(text, program, pointed)).slice(0, SHOWN);
}

/**
 * La demande restée sans réponse faute de savoir de quel logement il s'agit, une fois qu'il est choisi
 * ou ouvert : un clic suffit, sans la redire. `null` s'il n'y en a pas, ou si elle a déjà été reprise.
 */
export function unplacedRequest(entries: readonly Entry[], program: Program, unitId: string | null): string | null {
  if (unitId === null) return null;
  const talk = entries.slice(entries.findLastIndex((e) => e.kind !== "user" && e.kind !== "message") + 1);
  for (let i = talk.length - 2; i >= 0; i--) {
    const [said, reply] = [talk[i], talk[i + 1]];
    if (said.kind !== "user" || reply.kind !== "message" || (reply.text !== WHICH_UNIT && reply.text !== OPEN_A_UNIT)) continue;
    if (talk.slice(i + 1).some((e) => e.kind === "user" && e.text === said.text)) return null;
    return reply.text === OPEN_A_UNIT || works(said.text, program, { unitId, floor: null, recent: [] }) ? said.text : null;
  }
  return null;
}

function works(text: string, program: Program, pointed: Pointed): boolean {
  const understood = interpretLocally(text, program, [], pointed);
  if (understood?.kind !== "change") return understood !== null && understood.kind !== "clarify";
  return applyChange(program, understood.request).ok;
}

/** Dans un logement : ce qui va avec la pièce, le meuble ou la cloison dont on parle. */
export function usefulInside(open: OpenUnit): string[] {
  const about = open.subject || open.roomId ? subjectIn(open) : null;
  const candidates = (() => {
    switch (about?.type) {
      case "room": {
        const name = roomWithArticle(about.room);
        return [`Agrandis ${name}`, `${itemsIn(open.plan, about.room).length === 0 ? "Meuble" : "Divise"} ${name}${itemsIn(open.plan, about.room).length === 0 ? "" : " en deux"}`, `Peins ${name} en vert`, "Mets du parquet ici"];
      }
      case "item":
        return ["Tourne ce meuble", "Supprime ce meuble"];
      case "wall":
        return ["Supprime cette cloison", "Perce une porte"];
      case "door":
        return ["Rends-la coulissante", "Supprime cette porte"];
      default:
        return interiorExamples(open);
    }
  })();
  return candidates.filter((text) => interpretInterior(text, [], open)?.kind === "edit").slice(0, SHOWN);
}

const LISTED = 12;
/** « Quels logements changent ? » : leurs numéros, tels qu'ils sont affichés. Les ajoutés ont leur futur numéro. */
export function listChangedUnits(before: Program, after: Program): string {
  const changes = unitChanges(before, after);
  const typologyIn = (program: Program) => new Map(program.units.map((u) => [u.id, u.typology]));
  const [old, next] = [typologyIn(before), typologyIn(after)];
  const labels = (program: Program) =>
    new Map(
      layoutBuilding(program).units.map(({ unitId, label, typology }) => {
        const changed = old.has(unitId) && next.has(unitId) && old.get(unitId) !== next.get(unitId);
        return [unitId, `${label} (${changed ? `${old.get(unitId)} → ${next.get(unitId)}` : typology})`];
      }),
    );
  const [were, are] = [labels(before), labels(after)];
  const line = (title: string, ids: string[], from: Map<string, string>) => {
    const names = ids.map((id) => from.get(id)!).sort();
    return names.length > 0 && `${title} : ${names.slice(0, LISTED).join(", ")}${names.length > LISTED ? ` et ${names.length - LISTED} autres` : ""}.`;
  };
  const lines = [
    line("Modifiés", changes.changed, were),
    line("Ajoutés", changes.added, are),
    line("Retirés", changes.removed, were),
    line("Déplacés", changes.moved, were),
    line("Réaménagés", changes.arranged, were),
  ].filter(Boolean);
  return lines.length > 0 ? `${lines.join("\n")}\nIls sont mis en évidence dans la maquette.` : "Aucun logement ne change.";
}
