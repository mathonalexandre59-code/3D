import { useSyncExternalStore } from "react";

/** Les noms sous lesquels un navigateur annonce que le processeur dessine à la place d'une carte graphique. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

let support: { works: boolean; isSoftware: boolean } | undefined;
function graphics() {
  if (support) return support;
  const gl = document.createElement("canvas").getContext("webgl2");
  const details = gl?.getExtension("WEBGL_debug_renderer_info");
  const name = gl ? String(gl.getParameter(details ? details.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "";
  return (support = { works: gl !== null, isSoftware: SOFTWARE.test(name) });
}
const hasWebgl = () => graphics().works;
const noSubscription = () => () => {};

/** Le navigateur sait-il afficher la 3D ? `null` tant que la page n'est pas prête, ou que l'on ne demande rien. */
export const useWebgl = (asked = true) => useSyncExternalStore(noSubscription, () => (asked ? hasWebgl() : null), () => null);

/**
 * Vrai sans carte graphique : bureau à distance, vieux poste, machine d'essais. Une image demande alors
 * plusieurs dixièmes de seconde, pendant lesquels la page ne répond plus : on la dessine plus simplement.
 */
export const isSoftwareRendered = () => typeof document !== "undefined" && graphics().isSoftware;

/** Finesse du dessin, en points par point d'écran : `max` sur un écran très fin, moins sans carte graphique. */
export const pixelRatio = (max: number): number | [number, number] => (isSoftwareRendered() ? 0.6 : [1, max]);
