import type { Operation } from "../changes";
import { savedPlanOf } from "../interior";
import type { Program } from "../program";
import type { Requirement } from "../requirements";
import type { Site } from "../site";

/*
 * Deux personnes modifient le même projet. Chacune part d'une version enregistrée (`base`) ; la plus
 * rapide enregistre (`theirs`) pendant que l'autre a encore un travail à l'écran (`mine`).
 * Si elles n'ont pas touché à la même chose, les deux s'additionnent. Sinon, rien n'est choisi ici.
 */

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Le terrain et les consignes d'un programme. */
export interface Ground {
  site: Site | null;
  requirements: Requirement[];
}

/** Une consigne en remplace une autre si elle porte sur le même sujet. Les consignes libres sont toutes différentes. */
const topicOf = (r: Requirement) => (r.subject === "note" ? `note ${r.id}` : `${r.subject} ${r.typology ?? ""}`);
function byTopic(requirements: readonly Requirement[]): Map<string, Requirement[]> {
  const topics = new Map<string, Requirement[]>();
  for (const r of requirements) topics.set(topicOf(r), [...(topics.get(topicOf(r)) ?? []), r]);
  return topics;
}

/**
 * `clash` : les deux ont changé le terrain, ou la même consigne, de deux façons différentes.
 * Le résultat garde alors `mine` pour ce qui s'oppose. Le terrain est un tout : ses rues, ses
 * accès et ses bâtiments se rapportent à son contour.
 */
export function mergeGround(base: Ground, mine: Ground, theirs: Ground): Ground & { clash: boolean } {
  let clash = false;
  const choose = <T>(b: T, m: T, t: T): T => {
    if (same(m, b)) return t;
    if (!same(t, b) && !same(t, m)) clash = true;
    return m;
  };
  const site = choose(base.site, mine.site, theirs.site);
  const [b, m, t] = [base, mine, theirs].map((g) => byTopic(g.requirements));
  const requirements = [...new Set([...t.keys(), ...m.keys()])].flatMap((topic) => choose(b.get(topic) ?? [], m.get(topic) ?? [], t.get(topic) ?? []));
  return { site, requirements: same(requirements, theirs.requirements) ? theirs.requirements : requirements, clash };
}

/** Ce qu'il faut enregistrer pour passer de l'un à l'autre, sous forme d'instructions. */
export function groundOperations(from: Ground, to: Ground): Operation[] {
  return [
    ...(same(from.site, to.site) ? [] : [{ action: "set_site" as const, site: to.site }]),
    ...(same(from.requirements, to.requirements) ? [] : [{ action: "set_requirements" as const, requirements: to.requirements }]),
  ];
}

/** Vrai si l'un de ces logements a été réaménagé, redimensionné ou supprimé entre les deux versions. */
export function unitsTouched(base: Program, theirs: Program, unitIds: readonly string[]): boolean {
  const saved = (program: Program, id: string) => {
    const unit = program.units.find((u) => u.id === id);
    return unit ? [unit, savedPlanOf(program.plans, id)] : null;
  };
  return unitIds.some((id) => !same(saved(base, id), saved(theirs, id)));
}
