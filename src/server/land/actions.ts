"use server";

import { z } from "zod";
import type { LandReading, PlaceSearch } from "@/domain/land";
import { COMMUNE_CODE } from "@/domain/market";
import { LAND_LIMITS, PARCEL_ID } from "@/domain/site";
import { requireSession } from "../auth/session";
import { readLand, searchPlaces } from "./service";

const searchSchema = z.object({ query: z.string().trim().min(3).max(160), communeCode: z.string().regex(COMMUNE_CODE).nullable() });

/** Cherche une adresse ou une parcelle. */
export async function findPlaces(input: z.input<typeof searchSchema>): Promise<PlaceSearch> {
  await requireSession();
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { status: "none", message: "Écrivez une adresse, ou une référence comme « AB 123, Roubaix »." };
  try {
    return await searchPlaces(parsed.data.query, parsed.data.communeCode);
  } catch (error) {
    console.error("[terrain] recherche impossible :", error);
    return { status: "unavailable", message: "La recherche a échoué. Réessayez dans un instant." };
  }
}

const landRequestSchema = z.object({
  parcels: z.array(z.string().regex(PARCEL_ID)).min(1).max(LAND_LIMITS.parcels).refine((ids) => new Set(ids).size === ids.length),
  address: z.string().trim().max(200),
});

/** Relève les parcelles choisies : contour, voisins, contraintes. Rien n'est enregistré ici. */
export async function surveyLand(input: z.input<typeof landRequestSchema>): Promise<LandReading> {
  await requireSession();
  const parsed = landRequestSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "Ces parcelles ne sont pas reconnues. Choisissez-les de nouveau sur la carte." };
  try {
    return await readLand(parsed.data.parcels, parsed.data.address, new Date().toISOString().slice(0, 10));
  } catch (error) {
    console.error("[terrain] relevé impossible :", error);
    return { status: "error", message: "Le relevé de la parcelle a échoué. Réessayez dans un instant." };
  }
}
