import {
  TYPOLOGIES,
  formatArea,
  formatEuros,
  formatNumber,
  formatPercent,
  plural,
  type ProgramMetrics,
  type Typology,
} from "../program";
import { atCommune } from "./communes";
import {
  MISSING_HOUSEHOLDS,
  MISSING_RENTS,
  MISSING_SOCIAL,
  missingSales,
  type Households,
  type MarketProfile,
  type RentLevel,
  type SocialHousing,
} from "./figures";

/**
 * Met le programme en face des données publiques. Tout est constat : un écart n'est jamais présenté
 * comme une erreur, ni une donnée comme une recommandation. L'utilisateur juge.
 */

const oneDecimal = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Un loyer estimé : une décimale suffit. */
export const formatRent = (value: number) => `${oneDecimal.format(value)}\u00a0€/m²`;
/** Un loyer mesuré, publié au centime. */
export const formatSocialRent = (value: number) => `${twoDecimals.format(value)}\u00a0€/m²`;
export const formatPrice = (value: number) => `${formatEuros(value)}/m²`;
/** Les taux des sources sont déjà en pourcentage. Toujours une décimale : « 1,0 % » face à « 1,2 % ». */
export const formatRate = (value: number) => `${oneDecimal.format(value)}\u00a0%`;

// ─────────────────────────── Répartition ───────────────────────────

export interface MixRow {
  typology: Typology;
  program: number;
  social: number;
}

/** La part de chaque type, de 0 à 1 : dans le programme, et dans le parc social de la commune. */
export function compareMix(social: SocialHousing, metrics: ProgramMetrics): MixRow[] {
  const total = TYPOLOGIES.reduce((sum, t) => sum + social.rooms[t], 0);
  return TYPOLOGIES.map((typology) => ({
    typology,
    program: metrics.totalUnits === 0 ? 0 : metrics.byTypology[typology].count / metrics.totalUnits,
    social: total === 0 ? 0 : social.rooms[typology] / total,
  }));
}

/** Petits ménages (une ou deux personnes) et petits logements sociaux (T1, T2) : deux parts, de 0 à 1. */
export interface SmallNeeds {
  /** `null` : la source ne publie rien. */
  households: number | null;
  homes: number | null;
}
export function smallNeeds({ households, social }: Pick<MarketProfile, "households" | "social">): SmallNeeds {
  const homes = social ? TYPOLOGIES.reduce((sum, t) => sum + social.rooms[t], 0) : 0;
  return {
    households: households && households.total > 0 ? shareOfSizes(households, 1, 2) : null,
    homes: homes > 0 ? (social!.rooms.T1 + social!.rooms.T2) / homes : null,
  };
}

/** En dessous de dix points, l'écart ne mérite pas une phrase. */
const NOTABLE_GAP = 0.1;
export const notableGaps = (rows: readonly MixRow[]) =>
  rows
    .filter(({ program, social }) => Math.abs(program - social) >= NOTABLE_GAP)
    .sort((a, b) => Math.abs(b.program - b.social) - Math.abs(a.program - a.social));

/** Le type le moins présent dans le programme par rapport au parc existant, si l'écart est net. */
export function typologyToExplore({ social }: MarketProfile, metrics: ProgramMetrics): Typology | null {
  if (!social || metrics.totalUnits === 0) return null;
  return notableGaps(compareMix(social, metrics)).find((row) => row.program < row.social)?.typology ?? null;
}

// ─────────────────────────── Loyers ───────────────────────────

const isSmall = (typology: Typology) => typology === "T1" || typology === "T2";

export interface RentEstimate {
  typology: Typology;
  area: number;
  level: RentLevel;
  /** Loyer mensuel charges comprises, et sa fourchette, à dix euros près. */
  monthly: number;
  low: number;
  high: number;
}

/** Ordre de grandeur : le loyer d'annonce au m² de la commune, appliqué à la surface moyenne de chaque type. */
export function estimateRents({ rents }: MarketProfile, metrics: ProgramMetrics): RentEstimate[] {
  if (!rents) return [];
  return TYPOLOGIES.flatMap((typology) => {
    const area = metrics.byTypology[typology].averageArea;
    if (area === null) return [];
    const level = isSmall(typology) ? rents.small : rents.large;
    const rent = (perSqm: number) => Math.round((perSqm * area) / 10) * 10;
    return [{ typology, area, level, monthly: rent(level.perSqm), low: rent(level.low), high: rent(level.high) }];
  });
}

// ─────────────────────────── Ventes ───────────────────────────

/** L'écart entre le prix saisi et la médiane des ventes d'appartements : 0,42 pour « 42 % au-dessus ». */
export function priceGap({ sales }: MarketProfile, metrics: ProgramMetrics): number | null {
  if (!sales.apartment || metrics.pricePerSqm === null) return null;
  return metrics.pricePerSqm / sales.apartment.medianPerSqm - 1;
}

// ─────────────────────────── Phrases ───────────────────────────

export const shareOfSizes = ({ total, bySize }: Households, from: number, to = from) =>
  total === 0 ? 0 : bySize.slice(from - 1, to).reduce((sum, n) => sum + n, 0) / total;

/** Écart de prix en toutes lettres. */
export function describePriceGap(profile: MarketProfile, metrics: ProgramMetrics): string | null {
  const gap = priceGap(profile, metrics);
  if (gap === null) return null;
  const position =
    Math.abs(gap) < 0.005 ? "égal à" : `${formatPercent(Math.round(Math.abs(gap) * 100) / 100)} ${gap > 0 ? "au-dessus de" : "en dessous de"}`;
  return `Votre prix, ${formatPrice(metrics.pricePerSqm!)}, est ${position} la médiane des appartements vendus.`;
}

export const SALES_CAUTION = "Cette médiane réunit logements anciens et neufs.";
export const GAP_CAUTION = "Un écart n'est pas une erreur : il peut répondre à un manque, ou au public visé. À vous d'en juger.";
export const RENT_CAUTION =
  "Loyers demandés dans les annonces du parc privé, charges comprises, pour un logement vide. C'est un ordre de grandeur, pas un loyer social ni un plafond.";

/** Ce que l'on peut dire du programme, sujet par sujet. Mêmes phrases dans l'analyse et dans la conversation. */
export function describeMix(profile: MarketProfile, metrics: ProgramMetrics): string[] {
  if (!profile.social) return [MISSING_SOCIAL];
  const rows = compareMix(profile.social, metrics);
  const gaps = notableGaps(rows);
  if (gaps.length === 0) {
    return ["La répartition de votre programme est proche de celle du parc social de la commune : moins de 10 points d'écart pour chaque type."];
  }
  return gaps.map((r) => `${r.typology} : ${formatPercent(r.program)} de votre programme, ${formatPercent(r.social)} du parc social de la commune.`);
}

export function describeHouseholds({ commune, households }: MarketProfile, metrics: ProgramMetrics): string[] {
  if (!households) return [MISSING_HOUSEHOLDS];
  const share = (from: number, to?: number) => formatPercent(shareOfSizes(households, from, to));
  const mix = (types: Typology[]) => formatPercent(types.reduce((sum, t) => sum + metrics.byTypology[t].count, 0) / metrics.totalUnits);
  return [
    `${capitalize(atCommune(commune.name))}, ${share(1)} des ménages comptent une personne, ${share(2)} deux, ${share(3)} trois et ${share(4, 6)} quatre ou plus.`,
    ...(metrics.totalUnits > 0 ? [`Votre programme compte ${mix(["T1", "T2"])} de T1 et T2, ${mix(["T3"])} de T3, ${mix(["T4", "T5"])} de T4 et T5.`] : []),
  ];
}

export function describeRents(profile: MarketProfile, metrics: ProgramMetrics): string[] {
  if (!profile.rents) return [MISSING_RENTS];
  const { small, large } = profile.rents;
  return [
    `Loyer d'annonce ${atCommune(profile.commune.name)} : ${formatRent(small.perSqm)} pour un T1 ou un T2, ${formatRent(large.perSqm)} à partir du T3.`,
    ...estimateRents(profile, metrics).map(
      (e) => `${e.typology} de ${formatArea(e.area)} : environ ${formatEuros(e.monthly)} par mois, entre ${formatEuros(e.low)} et ${formatEuros(e.high)}.`,
    ),
    ...rentCautions(profile),
    RENT_CAUTION,
  ];
}

/** Le loyer moyen des bailleurs sociaux. Hors charges : il ne se compare pas directement à un loyer d'annonce. */
export function describeSocialRent({ social, france }: MarketProfile): string {
  if (!social) return MISSING_SOCIAL;
  return social.rentPerSqm
    ? `Loyer moyen du parc social, hors charges : ${formatSocialRent(social.rentPerSqm)} (${formatSocialRent(france.social.rentPerSqm!)} en France).`
    : "Loyer moyen du parc social non publié : trop peu de logements, la valeur est protégée par le secret statistique.";
}

/** Les réserves que la source demande de signaler. */
export function rentCautions({ rents }: MarketProfile): string[] {
  if (!rents) return [];
  const levels = [rents.small, rents.large];
  return [
    ...(levels.some((l) => l.scope === "area") ? ["Peu d'annonces dans cette commune : l'estimation s'appuie sur un groupe de communes comparables."] : []),
    ...(levels.some((l) => l.isFragile) ? ["L'Anil invite à lire cette estimation avec prudence : trop peu d'annonces, ou des loyers trop dispersés."] : []),
  ];
}

export function describeSales(profile: MarketProfile, metrics: ProgramMetrics): string[] {
  const { apartment, house } = profile.sales;
  if (!apartment && !house) return [missingSales(profile.commune)];
  const parts = [
    apartment && `${formatPrice(apartment.medianPerSqm)} pour un appartement (${plural(apartment.sales, "vente")})`,
    house && `${formatPrice(house.medianPerSqm)} pour une maison (${plural(house.sales, "vente")})`,
  ].filter((p) => p !== null);
  const gap = describePriceGap(profile, metrics);
  return [`Prix médian des ventes ${atCommune(profile.commune.name)} : ${parts.join(", ")}.`, ...(gap ? [gap] : []), SALES_CAUTION];
}

export function describeSocial(profile: MarketProfile): string[] {
  const { commune, social, france } = profile;
  if (!social) return [MISSING_SOCIAL];
  return [
    `${capitalize(atCommune(commune.name))}, le parc social compte ${plural(social.total, "logement")}, soit ${formatNumber(social.per100Homes)} pour 100 résidences (${formatNumber(france.social.per100Homes)} en France).`,
    `Logements vacants : ${formatRate(social.vacancyRate)} (${formatRate(france.social.vacancyRate)} en France). Changements de locataire dans l'année : ${formatRate(social.turnoverRate)} (${formatRate(france.social.turnoverRate)} en France).`,
    describeSocialRent(profile),
  ];
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
