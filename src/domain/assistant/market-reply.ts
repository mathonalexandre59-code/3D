import {
  GAP_CAUTION,
  MARKET_SOURCES,
  atCommune,
  citation,
  communeLabel,
  describeHouseholds,
  describeMix,
  describeRents,
  describeSales,
  describeSocial,
  describeSocialRent,
  namesCommune,
  rentCautions,
  typologyToExplore,
  type MarketProfile,
  type MarketSourceId,
} from "../market";
import { computeMetrics, type Program, type ProgramMetrics } from "../program";
import type { MarketQuestion, MarketTopic } from "./interpretation";
import { message, type Reply } from "./reply";

const list = (lines: string[]) => lines.map((line) => `• ${line}`).join("\n");
/** Pas de source pour un chiffre absent. Le parc social fait exception : c'est elle qui dit « aucun logement ». */
const cite = (id: MarketSourceId, { rents, sales, households }: MarketProfile): string[] => {
  const isKnown = { rents, sales: sales.apartment ?? sales.house, households, social: true }[id];
  return isKnown ? [citation(id)] : [];
};
const block = (id: MarketSourceId, lines: string[], profile: MarketProfile, title: string = MARKET_SOURCES[id].title) =>
  [title, list(lines), ...cite(id, profile)].join("\n");

const wholeCommune = (name: string) => `Ces chiffres décrivent ${name} dans son ensemble, pas un quartier.`;

/** Répond à une question sur le marché avec les données de la commune, chacune suivie de sa source. */
export function replyToMarket({ topics, place }: MarketQuestion, profile: MarketProfile | null, program: Program): Reply {
  if (!profile) {
    return message(
      "Pour répondre, j'ai besoin de la commune du projet. Choisissez-la dans l'analyse de marché, puis reposez votre question : je réponds avec des données publiques, sourcées et datées.",
    );
  }
  const { commune } = profile;
  // « Et à Lyon ? » : ne jamais répondre avec les chiffres d'une autre ville.
  if (place && !namesCommune(place, commune)) {
    return message(
      `Je ne regarde que la commune du projet, ${communeLabel(commune)}, sans pouvoir descendre au quartier. Pour en étudier une autre, changez-la dans l'analyse de marché (bouton « Marché »).`,
    );
  }
  const metrics = computeMetrics(program);
  const answers = [...new Set(topics)].map((topic) => answer(topic, profile, metrics));
  return message([...answers, wholeCommune(commune.name)].join("\n\n"), suggestionsFor(topics, profile, metrics));
}

function answer(topic: MarketTopic, profile: MarketProfile, metrics: ProgramMetrics): string {
  switch (topic) {
    case "rents":
      return [...describeRents(profile, metrics), ...cite("rents", profile), "", describeSocialRent(profile), citation("social")].join("\n");
    case "sales":
      return [...describeSales(profile, metrics), ...cite("sales", profile)].join("\n");
    case "social":
      return [...describeSocial(profile), ...cite("social", profile)].join("\n");
    case "households":
      return [...describeHouseholds(profile, metrics), ...cite("households", profile)].join("\n");
    case "program":
      return [
        `Aucune donnée publique ne dit quel programme construire ${atCommune(profile.commune.name)}. Voici ce qu'elles permettent de constater.`,
        block("social", describeMix(profile, metrics), profile, "Types de logements"),
        block("households", describeHouseholds(profile, metrics), profile),
        block("sales", describeSales(profile, metrics), profile),
        GAP_CAUTION,
      ].join("\n\n");
    case "overview":
      return [
        `Le marché ${atCommune(profile.commune.name)}, d'après les données publiques :`,
        block("rents", [...describeRents(profile, metrics).slice(0, 1), ...rentCautions(profile)], profile),
        block("sales", describeSales(profile, metrics), profile),
        block("social", describeSocial(profile), profile),
        block("households", describeHouseholds(profile, metrics).slice(0, 1), profile),
      ].join("\n\n");
  }
}

/** Des suites possibles, toutes comprises par les règles gratuites. */
function suggestionsFor(topics: MarketTopic[], profile: MarketProfile, metrics: ProgramMetrics): string[] {
  const typology = typologyToExplore(profile, metrics);
  const explore = typology ? [`Propose trois variantes avec plus de ${typology}`] : ["Propose-moi trois variantes"];
  if (topics.includes("program")) return [...explore, "Quels sont les loyers ?"];
  if (topics.includes("overview")) return ["Quel programme construire ici ?", "Quels sont les loyers ?"];
  return topics.includes("social") || topics.includes("households") ? explore : [];
}
