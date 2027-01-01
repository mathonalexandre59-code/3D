import "server-only";
import { storageMode } from "../config";
import { createSupabaseClient } from "../supabase";
import { SupabaseTeamStore } from "./store";

/** `null` sans comptes utilisateurs (ordinateur de développement, démonstration) : il n'y a personne avec qui partager. */
export async function teamStore(): Promise<SupabaseTeamStore | null> {
  return storageMode() === "supabase" ? new SupabaseTeamStore(await createSupabaseClient()) : null;
}
