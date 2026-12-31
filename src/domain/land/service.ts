import type { LandFacts } from "./facts";
import type { LonLat } from "./frame";

/** Une parcelle dessinée sur la carte de recherche. */
export interface MapShape {
  id: string;
  /** Contenance inscrite au cadastre, en m². */
  area: number | null;
  rings: LonLat[][];
}
export interface FoundPlace {
  label: string;
  /** « Parcelle du cadastre », « Adresse ». */
  detail: string;
  center: { lon: number; lat: number };
  /** L'identifiant, quand une parcelle précise a été demandée. */
  parcelId: string | null;
}
export type PlaceSearch = { status: "found"; places: FoundPlace[] } | { status: "none" | "unavailable"; message: string };
export type ParcelsAnswer = { status: "ok"; parcels: MapShape[]; /** Vrai si la zone en contient davantage. */ isPartial: boolean } | { status: "unavailable" };
export type LandReading = { status: "read"; facts: LandFacts; hasHoles: boolean } | { status: "error"; message: string };
