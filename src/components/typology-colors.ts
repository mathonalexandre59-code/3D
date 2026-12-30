import type { ByTypology } from "@/domain/program";

/**
 * Couleurs des typologies, identiques dans la maquette 3D, les graphiques et
 * les légendes. Palette contrôlée par calcul : les cinq teintes restent
 * distinctes deux à deux, y compris pour les principales formes de daltonisme.
 * `text` est la couleur lisible par-dessus.
 */
export const TYPOLOGY_COLORS: ByTypology<{ fill: string; text: string }> = {
  T1: { fill: "#d99a10", text: "#0e1b2e" },
  T2: { fill: "#56a8f0", text: "#0e1b2e" },
  T3: { fill: "#1d5bbf", text: "#ffffff" },
  T4: { fill: "#00917a", text: "#ffffff" },
  T5: { fill: "#d8573c", text: "#ffffff" },
};

/** Circulations et volumes communs. */
export const COMMON_COLOR = "#c3ccd8";
