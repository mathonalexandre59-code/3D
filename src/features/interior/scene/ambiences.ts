/** Ambiances lumineuses. Purement illustratives : l'orientation réelle du bâtiment n'est pas connue. */
export const AMBIENCES = {
  day: {
    label: "Journée",
    sun: { position: [-4.5, 9, -8], color: "#fff6e8", intensity: 3.6 },
    environment: 0.42,
    fill: ["#f4f8ff", "#efe7db", 1.5],
    sky: ["#7fb2e6", "#dcebf7"],
    ground: "#a9c09a",
    lamps: 0,
    shade: 0.25,
  },
  evening: {
    label: "Fin de journée",
    sun: { position: [-9, 3.6, -7], color: "#ffb877", intensity: 4.6 },
    environment: 0.28,
    fill: ["#f3dfd0", "#d9c3ac", 0.95],
    sky: ["#7f9cc6", "#ffd9b0"],
    ground: "#8f9d78",
    lamps: 1.1,
    shade: 0.9,
  },
  night: {
    label: "Nuit",
    sun: { position: [-5, 8, -7], color: "#9db8e8", intensity: 0.35 },
    environment: 0.08,
    fill: ["#8ea6d2", "#5b5a66", 0.3],
    sky: ["#0c1730", "#263a5e"],
    ground: "#27332c",
    lamps: 4.2,
    shade: 2.4,
  },
} as const satisfies Record<
  string,
  {
    label: string;
    sun: { position: [number, number, number]; color: string; intensity: number };
    environment: number;
    /** Lumière réfléchie : couleur venue du haut, du sol, et force. */
    fill: [string, string, number];
    sky: [string, string];
    ground: string;
    lamps: number;
    shade: number;
  }
>;
export type Ambience = keyof typeof AMBIENCES;
export const AMBIENCE_IDS = Object.keys(AMBIENCES) as Ambience[];
