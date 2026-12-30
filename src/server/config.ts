import "server-only";
import path from "node:path";

/**
 * Où sont enregistrés les projets ?
 *  - "supabase" : base de données en ligne, comptes utilisateurs, données isolées ;
 *  - "local"    : fichiers sur l'ordinateur de développement, sans compte ;
 *  - "demo"     : application publiée sans base de données. Seul le projet de
 *                 démonstration est visible et rien n'est enregistré.
 */
export type StorageMode = "supabase" | "local" | "demo";

export function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  return url && key ? { url, key } : null;
}

/** Le stockage local n'a pas de comptes : il n'est jamais choisi d'office en production. */
export function storageMode(): StorageMode {
  if (supabaseConfig()) return "supabase";
  const localAllowed =
    process.env.NODE_ENV !== "production" || process.env.ARCHI_STORAGE === "local";
  return localAllowed ? "local" : "demo";
}

/** Dossier des données en mode local. `.data` est ignoré par Git. */
export const localDataDirectory = () => process.env.ARCHI_DATA_DIR ?? path.join(process.cwd(), ".data");
