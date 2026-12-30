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
        metrics.pricePerSqm !== null && `prix de ${formatEuros(metrics.pricePerSqm)} par m² habitable`,
        metrics.estimatedAmount !== null && `montant estimatif de ${formatEuros(metrics.estimatedAmount)}`,
        metrics.budget !== null && `budget prévisionnel de ${formatEuros(metrics.budget)}`,
        metrics.commonArea !== null && `${formatArea(metrics.commonArea)} de parties communes`,
      ].filter((v) => v !== false);
      return known.length === 0
        ? "Ni prix au m², ni budget, ni parties communes ne sont renseignés pour ce projet. Je n'invente pas de prix : donnez-moi le vôtre, par exemple « Le prix est de 3 200 € par m² », et je calcule le montant."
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
  single_unit: "Je ne choisis pas la place ou l'orientation d'un logement dans l'étage. Pour changer ses cloisons, ses couleurs ou ses meubles, ouvrez-le depuis la maquette ou le tableau des logements, puis redites-moi votre demande.",
  regulation: "Je ne peux pas dire si un projet est conforme à la réglementation : cela relève d'un architecte et d'un bureau de contrôle. Dans un logement ouvert, l'onglet « Analyse » compare seulement le dessin aux règles de votre projet.",
  market:
    "Je n'ai pas de données sur ce sujet : programmes concurrents, demandeurs de logement social, prévisions de prix. Je préfère ne rien inventer. Je connais en revanche, pour chaque commune, les loyers d'annonce, les ventes, le parc social et la taille des ménages. Demandez-moi par exemple « Que dit le marché ? ».",
  building:
    "Je ne modifie pas encore les façades, balcons, parkings ou ascenseurs : la maquette montre une volumétrie indicative, générée à partir du programme. Je sais changer les typologies, les surfaces et le nombre de niveaux. Rien n'a été modifié.",
  documents:
    "Je ne sais pas lire un plan : je n'en devine ni surface, ni nombre de logements. Vous pouvez redessiner un logement par-dessus : importez le plan (PDF ou image) dans l'onglet « Plans », puis cliquez sur « Redessiner un logement ». Ses dimensions viennent alors de votre échelle et de vos tracés. Pour le reste du programme, donnez-moi les chiffres que vous relevez.",
  other: "Je ne peux pas traiter cette demande. Je sais modifier les typologies, les surfaces et les niveaux, et répondre aux questions sur le programme et sur le marché de la commune.",
};
