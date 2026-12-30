import { useEffect } from "react";

/** Garde un choix dans l'adresse de la page : il est toujours là après un rechargement. */
export function useUrlParam(name: string, value: string | null, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get(name) === value) return;
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
    window.history.replaceState(null, "", url);
  }, [name, value, enabled]);
}
