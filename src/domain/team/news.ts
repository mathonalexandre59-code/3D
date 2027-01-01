import type { RevisionInfo, Scenario } from "../projects";
import type { Team } from "./team";

type Shown = Pick<Scenario, "id" | "name"> & { revision: Pick<RevisionInfo, "id" | "number"> };

/** « Léa a enregistré ». Sans comptes, ou pour soi-même, le changement vient d'une autre fenêtre. */
export function whoSaved(authorId: string | null, team: Pick<Team, "me" | "people"> | null): string {
  if (!team) return "Une autre fenêtre a enregistré";
  if (authorId === team.me) return "Vous avez enregistré ailleurs";
  return `${team.people.find((p) => p.id === authorId)?.name ?? "Un collègue"} a enregistré`;
}

/**
 * Ce qui vient de changer à l'écran à cause de quelqu'un d'autre, en une phrase. `null` si le scénario
 * affiché est le même : un scénario ajouté ou renommé se voit dans la liste, sans interrompre.
 */
export function describeNews(
  before: Shown,
  after: Scenario,
  history: readonly RevisionInfo[],
  team: Pick<Team, "me" | "people"> | null,
): string | null {
  if (after.id !== before.id) return `« ${before.name} » vient d'être supprimé. Vous regardez maintenant « ${after.name} ».`;
  const { revision } = after;
  if (revision.id === before.revision.id) return null;
  // Annuler ou rétablir change de version sans en créer : on ne sait pas qui l'a fait.
  if (revision.number <= before.revision.number) return `Le programme vient d'être ramené à la version ${revision.number}.`;
  const earlier = history.filter((r) => r.number > before.revision.number && r.number < revision.number).length;
  const also = earlier === 0 ? "" : earlier === 1 ? " (et une autre juste avant)" : ` (et ${earlier} autres juste avant)`;
  return `${whoSaved(revision.authorId, team)} la version ${revision.number}${also} : ${revision.summary}.`;
}
