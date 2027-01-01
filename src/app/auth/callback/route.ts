import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { storageMode } from "@/server/config";
import { newDemoProject, projectRepository } from "@/server/projects";
import { createSupabaseClient } from "@/server/supabase";
import { enterInvitedProject } from "@/server/team/invitation";

/**
 * Page d'arrivée des liens envoyés par e-mail : confirmation d'une adresse, ou nouveau mot de passe.
 * `redirect` garde l'adresse du site telle que le navigateur la connaît : les cookies de connexion
 * posés ici n'y seraient pas lus sous un autre nom.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (storageMode() === "supabase" && code) {
    const supabase = await createSupabaseClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // La bibliothèque range ce détail dans la réponse, sans le déclarer partout.
      if ((data as { redirectType?: string | null }).redirectType === "recovery") redirect("/mot-de-passe");
      await enterInvitedProject();
      await (await projectRepository())
        .seedDemo(newDemoProject())
        .catch((e) => console.error("[projets] création de la démonstration impossible :", e));
      redirect("/projets");
    }
  }
  // Lien ouvert dans un autre navigateur ou expiré : l'adresse est souvent déjà
  // confirmée, il suffit alors de se connecter.
  redirect("/connexion?lien=a-verifier");
}
