"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { COMMUNE_CODE, searchCommunes, type Commune, type MarketProfile } from "@/domain/market";
import { requireSession } from "../auth/session";
import { projectRepository } from "../projects";
import { loadCommunes, loadMarketProfile } from "./files";

/** Les communes dont le nom ou le code postal ressemble au texte. `null` si la recherche a échoué. */
export async function findCommunes(query: string): Promise<Commune[] | null> {
  await requireSession();
  const parsed = z.string().max(120).safeParse(query);
  if (!parsed.success) return [];
  try {
    return searchCommunes([...(await loadCommunes()).values()], parsed.data);
  } catch (error) {
    console.error("[marché] recherche impossible :", error);
    return null;
  }
}

const choiceSchema = z.object({ projectId: z.uuid(), code: z.string().regex(COMMUNE_CODE) });
export type CommuneChoice = { status: "saved"; market: MarketProfile } | { status: "error"; message: string };

/** Rattache le projet à une commune, et renvoie ses chiffres. */
export async function chooseCommune(input: z.input<typeof choiceSchema>): Promise<CommuneChoice> {
  const { mode } = await requireSession();
  const failure = (message: string): CommuneChoice => ({ status: "error", message });
  const parsed = choiceSchema.safeParse(input);
  if (!parsed.success) return failure("Cette commune n'est pas reconnue. Choisissez-la dans la liste.");
  const { projectId, code } = parsed.data;
  try {
    const market = await loadMarketProfile(code);
    if (!market) return failure("Cette commune n'est pas reconnue. Choisissez-la dans la liste.");
    // Sans base de données, le choix reste à l'écran, comme toutes les autres modifications.
    if (mode !== "demo") {
      if (!(await (await projectRepository()).setCommune(projectId, code))) {
        return failure("Votre accès permet de consulter ce projet, pas de changer sa commune.");
      }
      revalidatePath(`/projets/${projectId}`);
    }
    return { status: "saved", market };
  } catch (error) {
    console.error("[marché] commune non enregistrée :", error);
    return failure("La commune n'a pas pu être enregistrée. Réessayez dans un instant.");
  }
}
