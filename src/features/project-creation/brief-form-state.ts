import {
  DEFAULT_AREAS,
  TYPOLOGIES,
  byTypology,
  type ByTypology,
  type Program,
} from "@/domain/program";
import { briefErrors, programFromBrief, projectBriefSchema } from "@/domain/projects";

/** Ce que l'utilisateur tape, tel quel : les nombres restent du texte pendant la saisie. */
export interface BriefFormState {
  name: string;
  city: string;
  /** Le code officiel, si la ville a été choisie dans la liste. */
  communeCode: string | null;
  brief: string;
  floorCount: string;
  mix: ByTypology<string>;
  areas: ByTypology<string>;
  commonArea: string;
  pricePerSqm: string;
  budget: string;
}

export const INITIAL_BRIEF: BriefFormState = {
  name: "",
  city: "",
  communeCode: null,
  brief: "",
  floorCount: "3",
  mix: byTypology(() => "0"),
  areas: byTypology((t) => String(DEFAULT_AREAS[t])),
  commonArea: "",
  pricePerSqm: "",
  budget: "",
};

/** Comprend les nombres à la française : « 62,5 » et « 1 250 000 ». */
export function parseFrenchNumber(text: string): number {
  const compact = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(compact) ? Number(compact) : NaN;
}

const optional = (text: string) => (text.trim() === "" ? null : parseFrenchNumber(text));

export const toBriefInput = (state: BriefFormState) => ({
  name: state.name,
  city: state.city,
  communeCode: state.communeCode,
  brief: state.brief,
  floorCount: parseFrenchNumber(state.floorCount),
  // Une case vide compte pour zéro logement.
  mix: byTypology((t) => optional(state.mix[t]) ?? 0),
  areas: byTypology((t) => parseFrenchNumber(state.areas[t])),
  commonArea: optional(state.commonArea),
  pricePerSqm: optional(state.pricePerSqm),
  budget: optional(state.budget),
});

export function validateBrief(state: BriefFormState): Record<string, string> {
  const result = projectBriefSchema.safeParse(toBriefInput(state));
  return result.success ? {} : briefErrors(result.error);
}

/** Programme affiché dans l'aperçu dès que les données chiffrées sont complètes. */
export function previewProgram(state: BriefFormState): Program | null {
  const result = projectBriefSchema.safeParse({
    ...toBriefInput(state),
    name: "Aperçu",
    city: "Aperçu",
    brief: "",
  });
  if (!result.success) return null;
  let n = 0;
  return programFromBrief(result.data, () => `preview-${++n}`);
}

export const totalUnits = (state: BriefFormState) =>
  TYPOLOGIES.reduce((sum, t) => sum + (parseFrenchNumber(state.mix[t]) || 0), 0);
