import { z } from "zod";

/** Le plus loin de l'origine, en mètres. */
export const MAX_SIZE = 1000;
export const coordinate = z.number().min(-MAX_SIZE).max(MAX_SIZE);
/** Un point du plan, en mètres : `x` vers la droite, `y` vers le bas. */
export const pointSchema = z.object({ x: coordinate, y: coordinate });
export type SitePoint = z.infer<typeof pointSchema>;
