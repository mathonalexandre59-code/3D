import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { INVITATION_DAYS } from "@/domain/team";
import { createSupabaseClient } from "../supabase";
import { teamStore } from "./index";

/** L'invitation de quelqu'un qui doit encore confirmer son adresse e-mail. Illisible par la page. */
const COOKIE = "invitation";
const waitingSchema = z.object({ token: z.string(), email: z.string() });
const read = (written: string) => {
  try {
    return waitingSchema.safeParse(JSON.parse(written)).data ?? null;
  } catch {
    return null;
  }
};

export async function rememberInvitation(token: string, email: string) {
  const isHttps = (await headers()).get("x-forwarded-proto")?.startsWith("https") ?? false;
  (await cookies()).set(COOKIE, JSON.stringify({ token, email }), {
    httpOnly: true,
    secure: isHttps,
    sameSite: "lax",
    path: "/",
    maxAge: INVITATION_DAYS * 24 * 60 * 60,
  });
}

/** L'invitation gardée, si elle est bien pour la personne qui vient de se connecter : un ordinateur se partage. */
async function rememberedInvitation(): Promise<string | null> {
  const jar = await cookies();
  const written = jar.get(COOKIE)?.value;
  if (!written) return null;
  const waiting = read(written);
  const { data } = await (await createSupabaseClient()).auth.getClaims();
  if (!waiting || waiting.email.toLowerCase() !== String(data?.claims.email).toLowerCase()) return null;
  jar.delete(COOKIE);
  return waiting.token;
}

/**
 * Après une connexion : ouvre le projet où l'on est invité, par ce formulaire (`token`) ou par un lien
 * accepté avant de confirmer son adresse. Ne fait rien s'il n'y a pas d'invitation.
 */
export async function enterInvitedProject(token: string | null = null): Promise<void> {
  const wanted = token || (await rememberedInvitation());
  if (!wanted) return;
  let projectId: string | null = null;
  try {
    const store = await teamStore();
    if (!store) return;
    // Un compte qui n'a pas encore de nom prend celui de l'invitation. Il se change dans « Paramètres ».
    const [name, preview] = await Promise.all([store.name(), store.preview(wanted)]);
    projectId = preview && (await store.accept(wanted, name ? null : preview.guest));
  } catch (error) {
    console.error("[équipe] invitation non acceptée après la connexion :", error);
  }
  redirect(projectId ? `/projets/${projectId}` : `/invitation/${encodeURIComponent(wanted)}`);
}
