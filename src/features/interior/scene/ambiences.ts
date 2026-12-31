/**
 * Ambiances lumineuses. Purement illustratives : l'orientation réelle du bâtiment n'est pas connue.
 * Les intensités sont relatives : l'exposition s'adapte ensuite à la pièce, comme sur une photo.
 */
export const AMBIENCES = {
  day: {
    label: "Journée",
    sun: { position: [-4.6, 7.4, -8], color: "#fff0dc", intensity: 34 },
    sky: { zenith: "#cfe0f7", horizon: "#f4f7fb", ground: "#c9c6b8", strength: 11 },
    lamps: 0,
  },
  evening: {
    label: "Fin de journée",
    sun: { position: [-9, 3.3, -7], color: "#ffb676", intensity: 20 },
    sky: { zenith: "#b9c7e2", horizon: "#ffe2c6", ground: "#b7a48c", strength: 6.5 },
    lamps: 0.35,
  },
  night: {
    label: "Nuit",
    sun: { position: [-5, 8, -7], color: "#a9c0ec", intensity: 0.12 },
    sky: { zenith: "#23365e", horizon: "#3b5078", ground: "#1c2430", strength: 0.35 },
    lamps: 1,
  },
} as const satisfies Record<
  string,
  {
    label: string;
    sun: { position: [number, number, number]; color: string; intensity: number };
    sky: { zenith: string; horizon: string; ground: string; strength: number };
    /** Force des plafonniers et des lampadaires, de 0 à 1. */
    lamps: number;
  }
>;
export type Ambience = keyof typeof AMBIENCES;
export const AMBIENCE_IDS = Object.keys(AMBIENCES) as Ambience[];
/** La teinte d'une ampoule « blanc chaud », en partie corrigée comme le fait un appareil photo. */
export const LAMP_COLOR = "#ffdcb0";
