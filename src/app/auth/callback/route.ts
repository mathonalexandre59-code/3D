import { NextResponse, type NextRequest } from "next/server";
import { storageMode } from "@/server/config";
import { newDemoProject, projectRepository } from "@/server/projects";
import { createSupabaseClient } from "@/server/supabase";

/** Page d'arrivée du lien de confirmation envoyé par e-mail. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (storageMode() === "supabase" && code) {
    const supabase = await createSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      await (await projectRepository())
        .seedDemo(newDemoProject())
        .catch((e) => console.error("[projets] création de la démonstration impossible :", e));
      return NextResponse.redirect(new URL("/projets", request.url));
    }
  }
  // Lien ouvert dans un autre navigateur ou expiré : l'adresse est souvent déjà
  // confirmée, il suffit alors de se connecter.
  return NextResponse.redirect(new URL("/connexion?lien=a-verifier", request.url));
}
