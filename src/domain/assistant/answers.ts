import { heightOf } from "../building";
import {
  TYPOLOGIES,
  computeMetrics,
  floorLabel,
  formatArea,
  formatEuros,
  formatNumber,
  plural,
  roundTo2,
  sumAreas,
  type Program,
} from "../program";
import { checkRequirements, measureProgram } from "../requirements";
import { describeCheck, describeReview } from "../review";
import { shadingNeighbours, sunlightOf } from "../site";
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
        : `Le programme compte ${what(units.length)}${where}${typology && floor === null ? `, soit ${formatNumber(Math.round((units.length / metrics.totalUnits) * 1000) / 10)} % des logements` : ""}.`;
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
    case "warnings":
      return describeReview(program);
    case "site":
      return describeGround(program);
    case "requirements":
      return describeCompliance(program);
    case "summary":
      return `Le programme compte ${plural(metrics.totalUnits, "logement")} sur ${plural(metrics.floorCount, "niveau", "niveaux")} (${TYPOLOGIES.filter(
        (t) => metrics.byTypology[t].count > 0,
      )
        .map((t) => `${metrics.byTypology[t].count} ${t}`)
        .join(", ")}), pour ${formatArea(metrics.habitableArea)} habitables.`;
  }
}

const meters = (value: number) => `${formatNumber(Math.round(value * 10) / 10)} m`;

/** Le terrain, tel que le moteur le mesure. */
function describeGround(program: Program): string {
  const { site: measure, layout } = measureProgram(program);
  if (!program.site || !measure) {
    const { buildings, size } = layout;
    return [
      `Dans la maquette, le bâtiment fait ${meters(heightOf(buildings[0]?.levels ?? program.floorCount))} de haut (${floorLabel(program.floorCount - 1)}) et ${meters(size.width)} de long.`,
      "Le terrain n'est pas renseigné : je ne peux pas encore mesurer l'emprise au sol, les distances, les espaces verts ni le stationnement. Donnez-moi sa surface (« Je dispose d'un terrain de 2 500 m² »), ou dessinez-le dans l'écran « Terrain ».",
    ].join("\n");
  }
  const share = (area: number) => `${formatArea(Math.round(area))} (${formatNumber(Math.round((area / measure.area) * 100))} %)`;
  const sun = sunlightOf(program.site, layout);
  return [
    `Terrain de ${formatArea(Math.round(measure.area))}${program.site.assumedShape ? ", de forme supposée (un rectangle)" : ""} : ${plural(layout.buildings.length, "bâtiment")}, ${meters(measure.height)} de haut.`,
    ...(measure.overhang > 0.01 ? [`Attention, un bâtiment dépasse du terrain de ${meters(measure.overhang)} : les mesures ci-dessous n'ont de sens qu'une fois l'implantation corrigée. Demandez-moi « Propose-moi trois implantations sur le terrain ».`] : []),
    `• Emprise au sol : ${share(measure.footprint)}, balcons compris`,
    `• Espaces verts : ${share(measure.green)}`,
    `• Stationnement : ${plural(measure.spaces, "place")} ${program.site.parking === "underground" ? "en sous-sol" : "en surface"}${measure.spacesNeeded > measure.spaces ? ` sur ${measure.spacesNeeded} demandées` : ""}`,
    ...(measure.toStreet === null ? [] : [`• Retrait par rapport à la rue : ${meters(measure.toStreet)}`]),
    ...(measure.toBoundary === null ? [] : [`• Retrait par rapport aux limites : ${meters(measure.toBoundary)}`]),
    ...(measure.gap === null ? [] : [`• Distance entre bâtiments : ${meters(measure.gap)}`]),
    sun ? `• Soleil le 21 décembre : ${formatNumber(sun.average)} h par logement en moyenne, ${shadingNeighbours(program.site).length > 0 ? "ombre des voisins comprise" : "sans compter l'ombre des voisins"}` : "• Ensoleillement : indiquez l'orientation du terrain pour le mesurer",
  ].join("\n");
}

/** Chaque consigne, face à la valeur mesurée. */
function describeCompliance(program: Program): string {
  const checks = checkRequirements(measureProgram(program));
  if (program.requirements.length === 0) {
    return "Aucune consigne n'est enregistrée pour ce projet. Donnez-m'en une, par exemple « Hauteur maximale 12 m », ou lisez un texte dans l'écran « Consignes » : chaque modification sera ensuite contrôlée.";
  }
  const of = (state: (typeof checks)[number]["state"]) => checks.filter((c) => c.state === state);
  const lines = (title: string, list: typeof checks) =>
    list.length === 0 ? [] : [`${title} :`, ...list.map((c) => `• ${describeCheck(c)}`)];
  return [
    ...lines("Non respecté", of("broken")),
    ...lines("Respecté", of("met")),
    ...lines("À vérifier par vous", of("unknown")),
    "Ce contrôle porte sur les consignes enregistrées, pas sur la réglementation.",
  ].join("\n");
}

export const UNSUPPORTED_ANSWERS: Record<UnsupportedTopic, string> = {
  single_unit: "Je ne choisis pas la place ou l'orientation d'un logement dans l'étage. Je peux changer son type, sa surface ou son niveau : cliquez dessus dans la maquette, puis dites par exemple « Passe ce logement en T3 ». Pour ses cloisons, ses couleurs ou ses meubles, ouvrez-le, puis redites-moi votre demande.",
  regulation: "Je ne peux pas dire si un projet est conforme à la réglementation : cela relève d'un architecte et d'un bureau de contrôle. Je peux en revanche contrôler, à chaque modification, les règles que vous me donnez avec leur source : « Hauteur maximale 12 m », « Emprise au sol 50 % maximum ». Elles sont réunies dans l'écran « Consignes ».",
  market:
    "Je n'ai pas de données sur ce sujet : programmes concurrents, demandeurs de logement social, prévisions de prix. Je préfère ne rien inventer. Je connais en revanche, pour chaque commune, les loyers d'annonce, les ventes, le parc social et la taille des ménages. Demandez-moi par exemple « Que dit le marché ? ».",
  building:
    "Je ne modifie pas encore les façades, balcons ou ascenseurs : la maquette montre une volumétrie indicative, générée à partir du programme. Je sais changer les typologies, les surfaces, le nombre de niveaux, la place des bâtiments sur le terrain et le stationnement (« 1 place par logement »). Rien n'a été modifié.",
  documents:
    "Je ne sais pas lire un plan : je n'en devine ni surface, ni nombre de logements. Vous pouvez redessiner un logement par-dessus : importez le plan (PDF ou image) dans l'écran « Plans », puis cliquez sur « Redessiner un logement ». Ses dimensions viennent alors de votre échelle et de vos tracés. Pour le reste du programme, donnez-moi les chiffres que vous relevez. Pour remettre un plan à un client, cliquez sur « Exporter », en haut à droite : le document est un PDF, pas encore un fichier IFC ou DXF.",
  other: "Je ne peux pas traiter cette demande. Je sais modifier les typologies, les surfaces et les niveaux, et répondre aux questions sur le programme et sur le marché de la commune.",
};
