import { useEffect, useEffectEvent, useRef, useState } from "react";

/** Ce que l'on regarde, écrit dans l'adresse : `?ecran=terrain`, `?plan=…`, `?logement=…`, `?scenario=…`. */
type Screen = Record<string, string | null>;

/**
 * Garde l'écran dans l'adresse de la page : il est toujours là après un rechargement, et la flèche
 * « Précédent » du navigateur revient à l'écran d'avant au lieu de quitter le projet.
 *
 * `onReturn` montre l'écran demandé. S'il ne change rien (un travail non enregistré attend une
 * réponse), l'adresse reprend celle de l'écran affiché.
 */
export function useScreenAddress(screen: Screen, enabled: boolean, onReturn: (params: URLSearchParams) => void) {
  const isFirst = useRef(true);
  const [returns, setReturns] = useState(0);
  const key = JSON.stringify(screen);

  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    const wanted = Object.entries(JSON.parse(key) as Screen);
    const changed = wanted.filter(([name, value]) => url.searchParams.get(name) !== value);
    // « Précédent » change d'écran, pas de scénario ; et passer d'un logement à son voisin n'ajoute pas une étape à remonter.
    const moves = changed.filter(([name, value]) => name !== "scenario" && !(name === "logement" && value && url.searchParams.has(name)));
    const replaces = isFirst.current || moves.length === 0;
    isFirst.current = false;
    if (changed.length === 0) return;
    for (const [name, value] of changed) {
      if (value) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    }
    if (replaces) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  }, [key, enabled, returns]);

  const showPrevious = useEffectEvent(() => {
    onReturn(new URLSearchParams(window.location.search));
    setReturns((n) => n + 1);
  });
  useEffect(() => {
    if (!enabled) return;
    const { pathname } = window.location;
    // Une autre page : le navigateur et Next.js s'en occupent.
    const onPopState = () => window.location.pathname === pathname && showPrevious();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [enabled]);
}
