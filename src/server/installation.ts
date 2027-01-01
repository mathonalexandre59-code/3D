import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * La base est-elle installée ? Les fichiers SQL s'exécutent à la main dans Supabase : il est facile
 * d'en oublier un. Chaque fichier est reconnu à un élément qu'il crée, interrogé sans aucun droit :
 * une réponse « accès refusé » suffit à prouver qu'il existe, et rien n'est lu ni modifié.
 */
export const INSTALLATION: { file: string; table?: string; column?: string; call?: { name: string; args: object } }[] = [
  { file: "20261230000001_initial_schema.sql", table: "projects" },
  { file: "20261230100000_assistant.sql", table: "ai_usage" },
  { file: "20261230120000_history_and_conversation.sql", table: "conversations" },
  {
    file: "20261230160000_scenarios.sql",
    call: { name: "create_scenarios", args: { p_project_id: "00000000-0000-0000-0000-000000000000", p_scenarios: [] } },
  },
  { file: "20261230200000_documents.sql", table: "documents" },
  { file: "20261231090000_project_commune.sql", table: "projects", column: "commune_code" },
  { file: "20270101100000_collaboration.sql", table: "project_members" },
];

/** Réponses de Supabase quand une table, une fonction ou une colonne n'existe pas. */
const ABSENT = new Set(["PGRST205", "PGRST202", "42P01", "42883", "42703"]);

/** Les fichiers à exécuter, dans l'ordre. `null` si la base n'a pas répondu : on ne peut alors rien affirmer. */
export async function missingFiles(client: SupabaseClient, steps = INSTALLATION): Promise<string[] | null> {
  const results = await Promise.all(
    steps.map(async ({ file, table, column = "*", call }) => {
      const signal = AbortSignal.timeout(4000);
      const { error, status } = call
        ? await client.rpc(call.name, call.args).abortSignal(signal)
        : await client.from(table!).select(column).limit(0).abortSignal(signal);
      if (error && ABSENT.has(error.code)) return { file, state: "absent" as const };
      return { file, state: !error || error.code === "42501" ? ("present" as const) : unexpected(file, status, error.code) };
    }),
  );
  if (results.some((r) => r.state === "unknown")) return null;
  return results.filter((r) => r.state === "absent").map((r) => r.file);
}

function unexpected(file: string, status: number, code: string) {
  console.error(`[installation] réponse inattendue pour ${file} : ${status} ${code}`);
  return "unknown" as const;
}

let complete = false;

/**
 * Le projet Supabase que le site utilise vraiment : on en a facilement plusieurs, et installer la base
 * dans un autre ne sert à rien. Son identifiant n'est pas secret, il figure dans l'adresse des fichiers.
 */
export function linkedProject(url: string): { id: string; sqlEditor: string } | null {
  const id = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(url)?.[1];
  return id ? { id, sqlEditor: `https://supabase.com/dashboard/project/${id}/sql/new` } : null;
}

/** Tous les fichiers réunis, pour une base vide. */
const COMPLETE_SCRIPT = "installation.sql";

/** Une base complète le reste : la question n'est plus posée ensuite. */
export async function filesToInstall(client: SupabaseClient): Promise<string[]> {
  if (complete) return [];
  const missing = await missingFiles(client);
  complete = missing?.length === 0;
  return missing?.length === INSTALLATION.length ? [COMPLETE_SCRIPT] : (missing ?? []);
}
