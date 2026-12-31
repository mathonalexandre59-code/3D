/** Les échelles courantes des plans, de la plus détaillée à la plus large. */
export const SCALES = [50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 5000] as const;

/** Une place sur la feuille, en millimètres. */
export interface Box {
  width: number;
  height: number;
}

/** Une feuille A4 couchée, et ce qui reste au dessin. En millimètres. */
export const PAGE = { width: 297, height: 210, margin: 14, top: 34, bottom: 18, /** L'échelle graphique, sous le dessin. */ ruler: 9 } as const;
/** La colonne des informations, à droite du dessin. */
export const COLUMN = { width: 68, gap: 11 } as const;
const height = PAGE.height - PAGE.top - PAGE.bottom - PAGE.ruler;
/** Le dessin à côté de ses informations, ou sur toute la largeur. */
export const DRAWING: Box = { width: PAGE.width - 2 * PAGE.margin - COLUMN.width - COLUMN.gap, height };
export const WIDE: Box = { width: PAGE.width - 2 * PAGE.margin, height };

/** Millimètres sur la feuille d'une longueur réelle, en mètres. */
export const onPaper = (meters: number, scale: number) => (meters * 1000) / scale;

/** La plus grande échelle à laquelle un dessin (en mètres) tient dans sa place. */
export const scaleFor = (size: Box, box: Box): number =>
  SCALES.find((s) => onPaper(size.width, s) <= box.width + 1e-6 && onPaper(size.height, s) <= box.height + 1e-6) ?? SCALES[SCALES.length - 1];

/** La longueur ronde, en mètres, d'une échelle graphique d'environ quatre centimètres. */
export function barLength(scale: number): number {
  const wanted = (40 * scale) / 1000;
  return [100, 50, 20, 10, 5, 2, 1].find((l) => l <= wanted) ?? 1;
}
