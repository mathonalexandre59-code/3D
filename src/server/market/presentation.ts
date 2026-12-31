"use server";

import { z } from "zod";
import { COMMUNE_CODE, smallNeeds, type Commune, type SmallNeeds } from "@/domain/market";
import { loadMarketProfile, searchTowns } from "./files";

/*
 * Les deux seules lectures ouvertes sans compte, pour la page de présentation. Elles ne donnent que des
 * données publiques livrées avec l'application : aucun projet, aucune organisation, rien n'est enregistré.
 */

export async function findTowns(query: string): Promise<Commune[] | null> {
  try {
    return await searchTowns(query);
  } catch (error) {
    console.error("[présentation] recherche impossible :", error);
    return null;
  }
}

/** Petits ménages et petits logements sociaux d'une commune. `null` si le code n'existe pas. */
export async function townNeeds(code: string): Promise<SmallNeeds | null> {
  const parsed = z.string().regex(COMMUNE_CODE).safeParse(code);
  const profile = parsed.success ? await loadMarketProfile(parsed.data) : null;
  return profile && smallNeeds(profile);
}
