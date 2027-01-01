import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/connexion", "/auth/", "/api/entree", "/invitation/"];
const isPublicPage = (path: string) => PUBLIC_PATHS.some((start) => path.startsWith(start));

/**
 * Exécuté avant chaque page : renouvelle la session et renvoie les visiteurs non
 * connectés vers la page de connexion. C'est un confort de navigation ; la vraie
 * protection est dans `requireSession` et dans les règles de la base de données.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet, extraHeaders) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(extraHeaders ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims && !isPublicPage(request.nextUrl.pathname)) {
    const redirection = NextResponse.redirect(new URL("/connexion", request.url));
    response.cookies.getAll().forEach((cookie) => redirection.cookies.set(cookie));
    return redirection;
  }
  return response;
}

/**
 * La page de présentation (`/`) ne passe pas par ici : elle est la même pour tous, et part sans attendre (`.+`).
 * Un projet ouvert interroge `/api/projets/` toutes les quelques secondes : l'adresse vérifie elle-même l'identité.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|pdfjs/|interior/|fonts/|api/documents/|api/projets/|.*\\.(?:svg|png|ico|jpg|webp)$).+)"],
};
