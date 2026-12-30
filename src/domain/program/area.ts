/**
 * Additionne des surfaces sans erreur d'arrondi.
 *
 * En JavaScript, 0.1 + 0.2 vaut 0.30000000000000004. On additionne donc des
 * centièmes de m² (nombres entiers), puis on revient aux m².
 */
export function sumAreas(areas: readonly number[]): number {
  return areas.reduce((total, area) => total + Math.round(area * 100), 0) / 100;
}

export function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}
