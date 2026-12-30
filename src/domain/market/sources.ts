/** D'où viennent les chiffres. Chaque chiffre affiché renvoie à l'une de ces sources. */
export interface MarketSource {
  /** Ce qu'elle décrit, pour l'utilisateur. */
  title: string;
  /** La mention à citer. Celle des loyers est imposée par la source, mot pour mot. */
  credit: string;
  /** La période décrite par les chiffres. */
  period: string;
  published: string;
  url: string;
}

/**
 * À mettre à jour en même temps que `data/market` (voir `scripts/build-market-data.mjs`).
 * Toutes ces données sont sous Licence Ouverte 2.0 : réutilisation libre, y compris commerciale,
 * à condition de citer la source et sa date.
 */
export const MARKET_SOURCES = {
  rents: {
    title: "Loyers d'annonce",
    credit: "Estimations ANIL, à partir des données du Groupe SeLoger et de leboncoin",
    period: "3e trimestre 2025",
    published: "décembre 2025",
    url: "https://www.data.gouv.fr/datasets/carte-des-loyers-indicateurs-de-loyers-dannonce-par-commune-en-2025",
  },
  sales: {
    title: "Ventes immobilières",
    credit: "Statistiques DVF de data.gouv.fr, d'après la Direction générale des finances publiques",
    period: "juillet 2021 à juin 2026",
    published: "octobre 2026",
    url: "https://www.data.gouv.fr/datasets/statistiques-dvf",
  },
  social: {
    title: "Parc social",
    credit: "SDES, répertoire des logements locatifs des bailleurs sociaux (RPLS)",
    period: "1er janvier 2025",
    published: "janvier 2026",
    url: "https://www.statistiques.developpement-durable.gouv.fr/54-millions-de-logements-locatifs-sociaux-en-france-au-1er-janvier-2025",
  },
  households: {
    title: "Ménages",
    credit: "Insee, recensement de la population",
    period: "2023",
    published: "octobre 2026",
    url: "https://www.insee.fr/fr/statistiques/9006167",
  },
} as const satisfies Record<string, MarketSource>;
export type MarketSourceId = keyof typeof MARKET_SOURCES;

export const LICENCE_URL = "https://www.etalab.gouv.fr/licence-ouverte-open-licence";

/** « Source : Insee, recensement de la population. Données : 2023. » */
export const citation = (id: MarketSourceId) => `Source\u00a0: ${MARKET_SOURCES[id].credit}. Données\u00a0: ${MARKET_SOURCES[id].period}.`;

/** Ce que ces sources ne disent pas. L'application l'annonce au lieu de l'estimer. */
export const MARKET_LIMITS = [
  "Le quartier : ces chiffres décrivent la commune, ou l'arrondissement, dans son ensemble.",
  "Les programmes neufs concurrents, leurs surfaces et leurs prix.",
  "Le nombre de demandeurs de logement social.",
  "Les loyers plafonds et les règles locales, comme le plan local d'urbanisme.",
];
