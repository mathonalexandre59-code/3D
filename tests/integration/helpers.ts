import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import type { NewProject } from "@/server/projects/repository";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
/** Vrai quand la base de test est démarrée (`npm run test:integration`). */
export const hasSupabase = Boolean(url && key);

export const horizon = (): NewProject => ({ ...HORIZON_BRIEF, program: programFromBrief(HORIZON_BRIEF) });

/** Un visiteur non connecté. */
export const anonymous = () => createClient(url!, key!, { auth: { persistSession: false } });

export async function newUser(organization: string): Promise<SupabaseClient> {
  const client = anonymous();
  const { error } = await client.auth.signUp({
    email: `${crypto.randomUUID()}@example.com`,
    password: "un-mot-de-passe-de-test",
    options: { data: { organization_name: organization } },
  });
  if (error) throw error;
  return client;
}

/** Un collègue de `member`, avec le rôle donné dans toute l'organisation. L'application, elle, n'invite que sur un projet. */
export async function newColleague(member: SupabaseClient, role: "editor" | "viewer"): Promise<SupabaseClient> {
  const colleague = await newUser("Collègue");
  const { data: org } = await member.from("organizations").select("id").limit(1).single();
  const { error } = await colleague.rpc("test_join", { p_organization_id: org!.id, p_role: role });
  if (error) throw error;
  return colleague;
}
