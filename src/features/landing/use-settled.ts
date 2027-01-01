import { useSyncExternalStore } from "react";
import { useWebgl } from "../viewer3d/use-webgl";

/*
 * La page d'abord, la 3D ensuite. Le texte et l'image de la maquette s'affichent aussitôt ; ce qui occupe
 * longtemps le navigateur attend qu'il ait tout montré et qu'il soit disponible.
 */

let settled = false;
const waiting = new Set<() => void>();

function settle() {
  settled = true;
  waiting.forEach((notify) => notify());
}
/** Certains navigateurs ne disent pas quand ils sont disponibles : on leur laisse alors un court répit. */
const whenIdle = () => ("requestIdleCallback" in window ? window.requestIdleCallback(settle, { timeout: 1500 }) : setTimeout(settle, 200));

function subscribe(notify: () => void) {
  if (waiting.size === 0 && !settled) {
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
  }
  waiting.add(notify);
  return () => void waiting.delete(notify);
}

/** Vrai une fois la page affichée et le navigateur disponible. */
export const useSettled = () => useSyncExternalStore(subscribe, () => settled, () => false);

/** Comme `useWebgl`, sans gêner l'affichage : `null` jusque-là, car poser la question prend déjà du temps. */
export const useWebglLater = () => useWebgl(useSettled());
