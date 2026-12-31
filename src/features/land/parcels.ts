import { boundsOf, parcelAt, type Bounds, type FoundPlace, type MapShape, type ParcelsAnswer } from "@/domain/land";

/** Les parcelles d'une partie de la carte. */
export async function loadParcels(bounds: Bounds, signal?: AbortSignal): Promise<ParcelsAnswer> {
  const response = await fetch(`/api/terrain/parcelles?cadre=${bounds.map((n) => n.toFixed(5)).join(",")}`, { signal });
  return response.ok ? ((await response.json()) as ParcelsAnswer) : { status: "unavailable" };
}

/** La parcelle d'un résultat de recherche : celle demandée, ou celle de l'adresse. */
export async function parcelOf({ center, parcelId }: FoundPlace): Promise<MapShape | null> {
  const answer = await loadParcels(boundsOf([[center.lon, center.lat]], 60)).catch(() => null);
  if (answer?.status !== "ok") return null;
  return parcelId ? (answer.parcels.find((p) => p.id === parcelId) ?? null) : parcelAt(answer.parcels, center);
}
