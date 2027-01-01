import { useEffect, useSyncExternalStore } from "react";
import type { Entrance } from "@/server/auth/session";
import { useSettled } from "./use-settled";

/*
 * La page est préparée une fois pour tous : elle ne sait pas qui la regarde. Le navigateur le devine aussitôt
 * à la présence d'une session, puis le serveur confirme. Ce n'est qu'un libellé : l'accès aux projets est
 * vérifié par le serveur à chaque page.
 */

let confirmed: Entrance | null = null;
let asked = false;
const waiting = new Set<() => void>();
const subscribe = (notify: () => void) => {
  waiting.add(notify);
  return () => void waiting.delete(notify);
};

const hasSession = () => /(^|; )sb-[^=]+-auth-token/.test(document.cookie);

async function confirm() {
  asked = true;
  const response = await fetch("/api/entree").catch(() => null);
  if (!response?.ok) return;
  confirmed = (await response.json()) as Entrance;
  waiting.forEach((notify) => notify());
}

/** `usual` : l'entrée écrite dans la page, celle de presque tous les visiteurs. */
export function useEntrance(usual: Entrance): Entrance {
  const settled = useSettled();
  useEffect(() => {
    if (settled && !asked) void confirm();
  }, [settled]);
  return useSyncExternalStore(subscribe, () => confirmed ?? (hasSession() ? "signedIn" : usual), () => usual);
}
