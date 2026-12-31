import { layoutBuilding } from "@/domain/building";
import { interiorOf } from "@/domain/interior";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";

/* Le projet fictif de la page : celui de la démonstration, « Résidence Horizon ». */

let count = 0;
/** Identifiants numérotés : le serveur et le navigateur dessinent exactement la même page. */
export const SAMPLE = programFromBrief(HORIZON_BRIEF, () => `h${++count}`);

const layout = layoutBuilding(SAMPLE);
/** Le T2 que l'on transforme dans l'atelier de plan. */
const placed = layout.units.find((u) => u.label === "A102")!;
export const SAMPLE_UNIT = interiorOf(SAMPLE, placed.unitId, layout)!;
