import {
  TYPOLOGIES,
  checkProgram,
  computeMetrics,
  floorLabel,
  formatArea,
  formatEuros,
  plural,
  roundTo2,
  sumAreas,
  type Program,
} from "../program";
import type { Query, UnsupportedTopic } from "./interpretation";

/** Répond à une question à partir des calculs du moteur. */
export function answerQuery(query: Query, program: Program): string {
  const metrics = computeMetrics(program);
  const { typology, floor } = query;
  if (floor !== null && floor >= program.floorCount) {
    return `Le bâtiment n'a pas de niveau ${floorLabel(floor)} : il va du RDC au ${floorLabel(program.floorCount - 1)}.`;
  }
  const units = program.units.filter(
    (u) => (typology === null || u.typology === typology) && (floor === null || u.floor === floor),
  );
  const scope = [
    typology ? `les ${typology}` : "l'ensemble des logements",
    floor === null ? "" : `du niveau ${floorLabel(floor)}`,
  ]
    .filter(Boolean)
    .join(" ");
  const what = (n: number) => (typology ? `${n} ${typology}` : plural(n, "logement"));
  const where = floor === null ? "" : ` au niveau ${floorLabel(floor)}`;
  const area = sumAreas(units.map((u) => u.area));

  switch (query.topic) {
    case "unit_count":
      return units.length === 0
        ? `Il n'y a aucun ${typology ?? "logement"}${where}.`
        : `Le programme compte ${what(units.length)}${where}.`;
    case "habitable_area":
      return units.length === 0
        ? `Il n'y a aucun ${typology ?? "logement"}${where}.`
        : `La surface habitable totale est de ${formatArea(area)} pour ${scope} (${what(units.length)}).`;
    case "average_area":
      return units.length === 0
        ? `Il n'y a aucun ${typology ?? "logement"}${where}.`
        : `La surface habitable moyenne est de ${formatArea(roundTo2(area / units.length))} pour ${scope}.`;
    case "floors":
      return [
        `Le bâtiment compte ${plural(program.floorCount, "niveau", "niveaux")}, rez-de-chaussée compris.`,
        ...metrics.byFloor
          .filter((f) => floor === null || f.floor === floor)
          .map(
            (f) =>
              `${floorLabel(f.floor)} : ${plural(f.unitCount, "logement")} (${
                TYPOLOGIES.filter((t) => f.counts[t] > 0)
                  .map((t) => `${f.counts[t]} ${t}`)
                  .join(", ") || "aucun"
              }), ${formatArea(f.habitableArea)}`,
          ),
      ].join("\n");
    case "economics": {
      const known = [
        metrics.estimatedAmount !== null && `montant estimatif de ${formatEuros(metrics.estimatedAmount)}`,
        metrics.budget !== null && `budget prévisionnel de ${formatEuros(metrics.budget)}`,
        metrics.commonArea !== null && `${formatArea(metrics.commonArea)} de parties communes`,
      ].filter((v) => v !== false);
      return known.length === 0
        ? "Ni prix au m², ni budget, ni parties communes ne sont renseignés pour ce projet. Je ne peux donc pas donner d'estimation."
        : `Données renseignées : ${known.join(", ")}.`;
    }
    case "warnings": {
      const warnings = checkProgram(metrics);
      const disclaimer =
        "Ces contrôles portent sur la cohérence des données saisies. Ils ne remplacent pas l'avis d'un professionnel sur la réglementation.";
      return warnings.length === 0
        ? `Aucune incohérence détectée. ${disclaimer}`
        : ["Points de vigilance :", ...warnings.map((w) => w.message), disclaimer].join("\n");
    }
    case "summary":
      return `Le programme compte ${plural(metrics.totalUnits, "logement")} sur ${plural(metrics.floorCount, "niveau", "niveaux")} (${TYPOLOGIES.filter(
        (t) => metrics.byTypology[t].count > 0,
      )
        .map((t) => `${metrics.byTypology[t].count} ${t}`)
        .join(", ")}), pour ${formatArea(metrics.habitableArea)} habitables.`;
  }
}

export const UNSUPPORTED_ANSWERS: Record<UnsupportedTopic, string> = {
  variants: "Je ne sais pas encore préparer plusieurs variantes : ce sera l'objet des scénarios. Vous pouvez déjà me demander une modification précise.",
  compare_versions: "La comparaison de versions n'est pas encore disponible. Chaque modification acceptée est toutefois conservée.",
  undo: "Je ne sais pas encore annuler une modification acceptée. La version précédente est conservée et pourra être rétablie.",
  single_unit: "Je modifie le programme par typologie, pas encore un appartement précis.",
  regulation: "Je ne vérifie pas la réglementation. Cette question relève d'un architecte ou d'un bureau de contrôle.",
  market: "Je n'ai pas de données de marché. Je préfère ne pas donner de chiffres que je ne peux pas justifier.",
  documents: "L'analyse de plans et de documents n'est pas encore disponible.",
  other: "Je ne peux pas traiter cette demande. Je sais modifier les typologies, les surfaces et les niveaux, et répondre aux questions sur le programme.",
};
