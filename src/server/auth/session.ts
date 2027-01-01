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

/**
 * Pour la page de présentation : où mène l'entrée dans l'application, sans jamais bloquer le visiteur.
 *  - "account"  : il faut un compte ;
 *  - "signedIn" : le visiteur est déjà connecté ;
 *  - "open"     : pas de comptes (ordinateur de développement ou démonstration).
 */
export type Entrance = "account" | "signedIn" | "open";
export async function entrance(): Promise<Entrance> {
  await connection();
  if (storageMode() !== "supabase") return "open";
  try {
    const { data } = await (await createSupabaseClient()).auth.getClaims();
    return data?.claims ? "signedIn" : "account";
  } catch (error) {
    // La présentation doit s'afficher même si la base de données est en pause.
    console.error("[auth] session illisible sur la page de présentation :", error);
    return "account";
  }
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

/** Le visiteur arrive du lien reçu par e-mail : il a prouvé que l'adresse est la sienne. */
export async function comesFromResetLink(): Promise<boolean> {
  const { data } = await (await createSupabaseClient()).auth.getClaims();
  const methods: unknown = data?.claims.amr;
  return Array.isArray(methods) && methods.some((m) => m === "recovery" || m?.method === "recovery");
}
