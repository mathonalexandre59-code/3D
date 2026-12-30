/** Typologies de logement gérées par l'application (du studio/T1 au T5). */
export const TYPOLOGIES = ["T1", "T2", "T3", "T4", "T5"] as const;

export type Typology = (typeof TYPOLOGIES)[number];

/** Une valeur par typologie, par exemple `{ T1: 0, T2: 10, T3: 20, T4: 10, T5: 0 }`. */
export type ByTypology<T> = Record<Typology, T>;

/**
 * Surfaces proposées par défaut à la création d'un projet, en m² habitables.
 *
 * Ce sont des HYPOTHÈSES DE DÉPART modifiables, pas des statistiques de marché
 * ni des seuils réglementaires. L'interface les présente comme telles.
 */
export const DEFAULT_AREAS: ByTypology<number> = { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 };

export function byTypology<T>(valueFor: (typology: Typology) => T): ByTypology<T> {
  return Object.fromEntries(TYPOLOGIES.map((t) => [t, valueFor(t)])) as ByTypology<T>;
}
