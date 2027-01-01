import { applyChange, changedRows, describeChange, isSameProgram, proposeVariants } from "../changes";
import { TYPOLOGIES, computeMetrics, formatArea, plural, type Program } from "../program";
import { MAX_SCENARIOS, nextScenarioNames, type Scenario } from "../projects";
import type { ScenarioCommand, VariantsRequest } from "./interpretation";
import { findScenario } from "./local-scenarios";
import { buildProposal } from "./proposal";
import { message, type Reply, type VariantItem } from "./reply";

export interface ScenarioContext {
  scenarios: readonly Scenario[];
  /** Le scénario affiché, sur lequel portent les demandes. */
  active: Scenario;
}

const PROPOSE = "Propose-moi trois variantes";

/** « 10 T2, 20 T3, 10 T4 » */
export function describeMix(program: Program): string {
  const { byTypology } = computeMetrics(program);
  return TYPOLOGIES.filter((t) => byTypology[t].count > 0).map((t) => `${byTypology[t].count} ${t}`).join(", ");
}

/** Calcule les variantes demandées. Rien n'est créé : l'utilisateur choisit celles qu'il garde. */
export function replyToVariants({ count, items }: VariantsRequest, { scenarios, active }: ScenarioContext): Reply {
  const { program } = active.revision;
  const free = MAX_SCENARIOS - scenarios.length;
  if (free <= 0) {
    return message(
      `Ce projet compte déjà ${MAX_SCENARIOS} scénarios, le maximum. Supprimez-en un dans l'écran « Scénarios » avant d'en créer un autre.`,
      ["Compare les scénarios"],
    );
  }
  const notes: string[] = [];
  const asked = items.length > 0 ? items : proposeVariants(program, Math.min(count, free), scenarios.map((s) => s.revision.program));
  if (asked.length === 0) {
    return message("Je n'ai pas trouvé de nouvelle piste pour ce programme. Décrivez celle que vous voulez étudier.", [
      "Crée un scénario",
    ]);
  }
  if (items.length === 0) {
    notes.push(
      "Pistes calculées à nombre de logements égal, en changeant une partie des typologies. À vous de juger laquelle convient.",
    );
    if (asked.length < count) {
      const reason = asked.length === free ? `un projet est limité à ${MAX_SCENARIOS} scénarios` : "les autres existent déjà";
      notes.push(`${plural(asked.length, "piste")} sur les ${count} demandées : ${reason}.`);
    }
  } else if (asked.length > free) {
    notes.push(`Un projet est limité à ${MAX_SCENARIOS} scénarios : seules les ${free} premières variantes sont retenues.`);
  }

  const names = nextScenarioNames(scenarios.map((s) => s.name), asked.length);
  const result: VariantItem[] = [];
  for (const { title, request } of asked.slice(0, free)) {
    const change = request && applyChange(program, request);
    if (change && !change.ok) {
      notes.push(title ? `« ${title} » est écartée. ${change.message}` : change.message);
      continue;
    }
    if (change) notes.push(...change.notes.filter((note) => !notes.includes(note)));
    const metrics = computeMetrics(change ? change.program : program);
    result.push({
      id: crypto.randomUUID(),
      name: names[result.length],
      title,
      request,
      summary: change ? describeChange(program, change.program, request) : `Copie de « ${active.name} »`,
      totalUnits: metrics.totalUnits,
      habitableArea: metrics.habitableArea,
      pros: [],
      cons: [],
    });
  }
  if (result.length === 0) return message(notes.at(-1)!);
  return { kind: "variants", items: result, notes: notes.slice(0, 10) };
}

/** Répond à une demande sur les scénarios existants. Changer le principal reste à valider. */
export function replyToScenario({ action, names }: ScenarioCommand, { scenarios, active }: ScenarioContext): Reply {
  const known = scenarios.map((s) => ({ ...s, isActive: s.id === active.id }));
  const found = names.map((name) => findScenario(known, name));
  const missing = names[found.indexOf(undefined)];
  if (missing !== undefined) {
    return message(
      `Je ne trouve pas de scénario « ${missing.toLocaleUpperCase("fr")} ». Ce projet contient : ${scenarios.map((s) => s.name).join(", ")}.`,
      scenarios.length > 1 ? ["Compare les scénarios"] : [PROPOSE],
    );
  }
  const chosen = found.filter((s) => s !== undefined);

  switch (action) {
    case "open": {
      const target = chosen[0];
      if (!target) return message("Quel scénario voulez-vous ouvrir ?", scenarios.slice(0, 5).map((s) => `Ouvre ${s.name}`));
      if (target.isActive) return message(`« ${target.name} » est déjà affiché.`);
      return {
        kind: "navigate",
        to: { type: "scenario", id: target.id },
        text: `« ${target.name} » est affiché : ${describeMix(target.revision.program)}. Vos demandes portent maintenant sur lui.`,
      };
    }
    case "set_main": {
      const target = chosen[0] ?? known.find((s) => s.isActive)!;
      if (target.isMain) return message(`« ${target.name} » est déjà le scénario principal.`);
      const main = scenarios.find((s) => s.isMain) ?? active;
      return {
        kind: "proposal",
        proposal: buildProposal(
          { type: "main", scenarioId: target.id },
          `« ${target.name} » devient le scénario principal`,
          main.revision.program,
          target.revision.program,
          [`Il représentera le projet dans vos listes, à la place de « ${main.name} ». Tous les scénarios sont conservés.`],
        ),
      };
    }
    case "manage":
      return scenarios.length === 1
        ? message("Ce projet n'a qu'un scénario.", [PROPOSE])
        : {
            kind: "navigate",
            to: { type: "comparison" },
            text: "Pour renommer ou supprimer un scénario, utilisez les boutons sous son nom dans la comparaison, qui vient de s'afficher.",
          };
    case "compare": {
      if (scenarios.length === 1) {
        return message("Ce projet n'a qu'un scénario : il n'y a rien à comparer pour l'instant.", [PROPOSE, "Crée un scénario"]);
      }
      // Un seul nom : on le compare au scénario affiché.
      const pair = chosen.length === 1 ? [active, chosen[0]] : chosen;
      if (pair.length === 2) {
        const [a, b] = pair;
        if (a.id === b.id) return message(`Il faut deux scénarios différents : « ${a.name} » est le seul cité.`);
        const [before, after] = [a.revision.program, b.revision.program];
        if (isSameProgram(before, after)) return message(`« ${a.name} » et « ${b.name} » contiennent le même programme.`);
        return message(`De « ${a.name} » à « ${b.name} » : ${describeChange(before, after)}.`, [], {
          before: a.name,
          after: b.name,
          rows: changedRows(before, after),
        });
      }
      return {
        kind: "navigate",
        to: { type: "comparison" },
        text: [
          "Voici les scénarios côte à côte.",
          ...scenarios.map((s) => {
            const { habitableArea } = computeMetrics(s.revision.program);
            return `${s.name}${s.isMain ? " (principal)" : ""} : ${describeMix(s.revision.program)}, ${formatArea(habitableArea)}`;
          }),
        ].join("\n"),
      };
    }
  }
}
