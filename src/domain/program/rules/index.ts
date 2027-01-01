import { floorLabel, formatArea, formatEuros } from "../format";
import type { ProgramMetrics } from "../metrics";
import { TYPOLOGIES } from "../typology";

/**
 * Contrôles de cohérence du programme.
 *
 * Pour ajouter une règle (conception, exigence d'un bailleur, réglementation…),
 * il suffit d'écrire un objet `Rule` et de l'ajouter à la liste `RULES`.
 *
 * ATTENTION : ces contrôles informatiques ne valent ni certification ni avis
 * réglementaire. Une règle « regulatory » devra citer son texte de référence.
 */
export interface Rule {
  id: string;
  category: "coherence" | "design" | "regulatory";
  check: (metrics: ProgramMetrics) => string[];
}

export interface RuleWarning {
  ruleId: string;
  category: Rule["category"];
  message: string;
}

const emptyFloor: Rule = {
  id: "empty-floor",
  category: "coherence",
  check: ({ byFloor }) =>
    byFloor
      .filter((f) => f.unitCount === 0)
      .map((f) => `Aucun logement au niveau ${floorLabel(f.floor)}.`),
};

const unbalancedFloors: Rule = {
  id: "unbalanced-floors",
  category: "design",
  check: ({ byFloor }) => {
    const counts = byFloor.map((f) => f.unitCount).filter((n) => n > 0);
    if (counts.length < 2) return [];
    const [min, max] = [Math.min(...counts), Math.max(...counts)];
    return max - min > 2
      ? [`Répartition inégale entre les niveaux : de ${min} à ${max} logements.`]
      : [];
  },
};

const typologyAreaOrder: Rule = {
  id: "typology-area-order",
  category: "coherence",
  check: ({ byTypology }) => {
    const present = TYPOLOGIES.filter((t) => byTypology[t].averageArea !== null);
    return present.slice(1).flatMap((larger, i) => {
      const smaller = present[i];
      const [a, b] = [byTypology[smaller].averageArea!, byTypology[larger].averageArea!];
      return b <= a
        ? [
            `Les ${larger} (${formatArea(b)} en moyenne) ne sont pas plus grands que les ${smaller} (${formatArea(a)}).`,
          ]
        : [];
    });
  },
};

/** Deux montants donnés par l'utilisateur, qui se contredisent. Aucun prix n'est supposé. */
const overBudget: Rule = {
  id: "over-budget",
  category: "coherence",
  check: ({ estimatedAmount, budget }) =>
    estimatedAmount !== null && budget !== null && estimatedAmount > budget
      ? [`Le montant estimatif (${formatEuros(estimatedAmount)}) dépasse le budget prévisionnel (${formatEuros(budget)}).`]
      : [],
};

export const RULES: readonly Rule[] = [emptyFloor, unbalancedFloors, typologyAreaOrder, overBudget];

export function checkProgram(
  metrics: ProgramMetrics,
  rules: readonly Rule[] = RULES,
): RuleWarning[] {
  return rules.flatMap((rule) =>
    rule
      .check(metrics)
      .map((message) => ({ ruleId: rule.id, category: rule.category, message })),
  );
}
