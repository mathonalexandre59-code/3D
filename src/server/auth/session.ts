import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { storageMode, type StorageMode } from "../config";
import { createSupabaseClient } from "../supabase";

export interface Session {
  mode: StorageMode;
  /** `null` dans les modes sans compte utilisateur (local et démonstration). */
  email: string | null;
}

/** À appeler au début de chaque page et de chaque action : vérifie l'identité. */
export const requireSession = cache(async (): Promise<Session> => {
  // Interdit de figer la page à la construction : la réponse dépend du visiteur
  // et de la configuration du serveur au moment de la visite.
  await connection();
  const mode = storageMode();
  if (mode !== "supabase") return { mode, email: null };
  const supabase = await createSupabaseClient();
  // `getClaims` vérifie la signature du jeton, contrairement à `getSession`.
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/connexion");
  return { mode, email: typeof data.claims.email === "string" ? data.claims.email : null };
});
