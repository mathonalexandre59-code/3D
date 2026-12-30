import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseConfig } from "./config";

/** Client Supabase agissant au nom de l'utilisateur connecté (session lue dans les cookies). */
export async function createSupabaseClient() {
  const config = supabaseConfig();
  if (!config) throw new Error("Supabase n'est pas configuré.");
  const cookieStore = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Pendant l'affichage d'une page, les cookies sont en lecture seule :
          // c'est `src/proxy.ts` qui renouvelle la session dans ce cas.
        }
      },
    },
  });
}
