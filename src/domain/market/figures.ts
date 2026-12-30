import type { ByTypology } from "../program";
import type { Commune } from "./communes";

/** Loyer d'annonce au m², charges comprises, pour un logement vide de taille courante. */
export interface RentLevel {
  perSqm: number;
  /** La fourchette donnée par la source : un logement précis peut s'y trouver n'importe où. */
  low: number;
  high: number;
  /** Annonces de la commune utilisées pour le calcul. */
  listings: number;
  /** « area » : calculé sur un groupe de communes comparables, faute d'annonces suffisantes. */
  scope: "commune" | "area";
  /** La source invite elle-même à la prudence. */
  isFragile: boolean;
}

export interface SalesLevel {
  medianPerSqm: number;
  sales: number;
}

/** Le parc des bailleurs sociaux. Les taux sont en pourcentage. */
export interface SocialHousing {
  total: number;
  per100Homes: number;
  /** Logements par nombre de pièces. T5 : cinq pièces et plus. */
  rooms: ByTypology<number>;
  vacancyRate: number;
  /** Logements vides depuis plus de trois mois. */
  longVacancyRate: number;
  /** Part des logements qui ont changé de locataire dans l'année. */
  turnoverRate: number;
  /** `null` quand trop peu de logements existent : la valeur est protégée par le secret statistique. */
  rentPerSqm: number | null;
  /** Logements mis en service depuis cinq ans ou moins. */
  recentRentPerSqm: number | null;
}

/** Nombre de ménages de 1, 2, 3, 4, 5, puis 6 personnes et plus. */
export interface Households {
  total: number;
  bySize: readonly number[];
}

export interface Sales {
  apartment: SalesLevel | null;
  house: SalesLevel | null;
}

/** Tout ce que l'application sait du marché d'une commune. `null` : la source ne publie rien. */
export interface MarketProfile {
  commune: Commune;
  /** `small` : appartements d'une ou deux pièces. `large` : trois pièces et plus. */
  rents: { small: RentLevel; large: RentLevel } | null;
  sales: Sales;
  social: SocialHousing | null;
  households: Households | null;
  /** Les mêmes chiffres pour la France entière, comme repère. La source des loyers n'en publie pas. */
  france: { sales: Sales; social: SocialHousing; households: Households };
}

/** Seuils indiqués par l'Anil : R² inférieur à 0,5 ou moins de 30 annonces dans la commune. */
export const isFragileRent = (listings: number, fit: number) => listings < 30 || fit < 0.5;

/** La base DVF ne couvre ni l'Alsace-Moselle (livre foncier), ni Mayotte. */
const WITHOUT_SALES = new Set(["57", "67", "68", "976"]);
export const MIN_SALES = 10;

/** Pourquoi il n'y a pas de prix de vente. */
export const missingSales = ({ department }: Commune) =>
  WITHOUT_SALES.has(department.code)
    ? "La base publique des ventes ne couvre ni l'Alsace, ni la Moselle, ni Mayotte."
    : `Moins de ${MIN_SALES} ventes en cinq ans : une médiane ne voudrait rien dire.`;
export const MISSING_RENTS = "Aucune estimation de loyer n'est publiée pour cette commune.";
export const MISSING_SOCIAL = "Le répertoire national ne recense aucun logement social dans cette commune.";
export const MISSING_HOUSEHOLDS = "La taille des ménages n'est pas publiée pour cette commune.";
