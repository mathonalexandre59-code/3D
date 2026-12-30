import { useState } from "react";
import {
  addVoid,
  placeOpening,
  reframe,
  startSurvey,
  tiltOf,
  toDwelling,
  type Point,
  type Surveyed,
  type SurveyFrame,
  type SurveyOpening,
} from "@/domain/interior";
import type { SheetChoice } from "../documents/plan-viewer";

/** scale : donner l'échelle · outline : tracer le contour · openings : porte d'entrée et fenêtres · unit : choisir le logement. */
export type SurveyStep = "scale" | "outline" | "openings" | "unit";
/** Ce que fait un clic sur le plan. */
export type TraceMode = "scale" | "straighten" | "outline" | "void" | SurveyOpening["kind"];

/** Ce qui est tracé, et que l'on peut annuler. */
export interface Trace {
  /** Les deux extrémités de la longueur connue, sur la page. */
  a: Point | null;
  b: Point | null;
  meters: number | null;
  angle: number;
  plan: Surveyed | null;
}
export interface SurveyDraft {
  document: { id: string; name: string };
  /** Le logement dont on corrige le relevé. `null` : on le choisit à la dernière étape. */
  unitId: string | null;
  sheet: SheetChoice;
  step: SurveyStep;
  mode: TraceMode;
  trace: Trace;
  past: Trace[];
  /** Le tracé au début du geste en cours. */
  held: Trace | null;
  /** Le premier des deux points attendus. */
  pending: Point | null;
  /** L'ouverture choisie. */
  openingId: string | null;
  /** Ce qui n'a pas marché, et pourquoi. */
  message: string | null;
}

const MEMORY = 60;
const EMPTY: Trace = { a: null, b: null, meters: null, angle: 0, plan: null };
const START: Omit<SurveyDraft, "document"> = {
  unitId: null, sheet: { page: 1, rotation: 0 }, step: "scale", mode: "scale", trace: EMPTY, past: [], held: null, pending: null, openingId: null, message: null,
};
/** Une longueur connue trop courte à l'écran rendrait l'échelle imprécise. En unités de la page. */
const MIN_SPREAD = 12;
export const MIN_METERS = 0.5;
export const MAX_METERS = 500;

/** L'échelle, quand elle est complète. */
export function frameOf({ document, sheet, trace: { a, b, meters, angle } }: Pick<SurveyDraft, "document" | "sheet" | "trace">): SurveyFrame | null {
  if (!a || !b || !meters || meters < MIN_METERS || meters > MAX_METERS || Math.hypot(b.x - a.x, b.y - a.y) < MIN_SPREAD) return null;
  return { document, ...sheet, scale: { a, b, meters }, angle };
}
export const hasEntrance = (plan: Surveyed | null) => plan?.survey.openings.some((o) => o.kind === "entrance") ?? false;
/** Jusqu'où l'on peut aller avec ce qui est tracé. */
export function canReach(draft: SurveyDraft, step: SurveyStep): boolean {
  if (step === "scale") return true;
  if (step === "outline") return frameOf(draft) !== null;
  return draft.trace.plan !== null && (step === "openings" || (draft.unitId === null && hasEntrance(draft.trace.plan)));
}
const modeFor = (step: SurveyStep, plan: Surveyed | null): TraceMode =>
  step === "openings" ? (hasEntrance(plan) ? "window" : "entrance") : step === "scale" ? "scale" : "outline";

/** Le nouvel état du tracé, après un changement que l'on peut annuler. */
function commit(draft: SurveyDraft, change: Partial<Trace>): SurveyDraft {
  const trace = { ...draft.trace, ...change };
  return { ...draft, trace: refit(draft, trace), past: [...draft.past, draft.held ?? draft.trace].slice(-MEMORY), held: null, pending: null, message: null };
}
/** Une nouvelle échelle ou un nouvel angle s'applique à ce qui est déjà tracé. */
function refit(draft: SurveyDraft, trace: Trace): Trace {
  const frame = frameOf({ ...draft, trace });
  if (!trace.plan || !frame) return trace;
  const { scale, angle } = trace.plan.survey;
  const isSame = angle === frame.angle && JSON.stringify(scale) === JSON.stringify(frame.scale);
  return isSame ? trace : { ...trace, plan: reframe(trace.plan, frame) };
}

/** Un clic sur le plan. */
function clicked(draft: SurveyDraft, at: Point): SurveyDraft {
  const { mode, pending, trace } = draft;
  const { a, b, plan } = trace;
  const frame = frameOf(draft);
  const wait = (): SurveyDraft => ({ ...draft, pending: at, message: null });
  const refuse = (message: string): SurveyDraft => ({ ...draft, pending: null, message });
  switch (mode) {
    case "scale":
      if (!a) return commit(draft, { a: at });
      // Les deux points sont posés : un clic de plus ne les efface pas, on les fait glisser.
      if (b) return { ...draft, message: "Les deux points sont posés. Faites-les glisser pour les ajuster." };
      if (Math.hypot(at.x - a.x, at.y - a.y) < MIN_SPREAD) return { ...draft, message: "Ces deux points sont trop proches. Choisissez une longueur plus grande." };
      return commit(draft, { b: at });
    case "straighten": {
      if (!pending) return wait();
      if (Math.hypot(at.x - pending.x, at.y - pending.y) < MIN_SPREAD) return refuse("Ces deux points sont trop proches : prenez un long mur.");
      return { ...commit(draft, { angle: tiltOf(pending, at) }), mode: "scale" };
    }
    case "outline": {
      if (plan || !frame) return draft;
      if (!pending) return wait();
      const started = startSurvey(frame, pending, at);
      return started ? commit(draft, { plan: started }) : refuse("Ce contour n'a pas la taille d'un logement. Vérifiez les deux coins, puis l'échelle.");
    }
  }
  if (!plan) return draft;
  if (!pending) return wait();
  const [from, to] = [toDwelling(plan.survey, pending), toDwelling(plan.survey, at)];
  if (mode === "void") {
    const cut = addVoid(plan, from, to);
    return cut ? { ...commit(draft, { plan: cut }), mode: "outline" } : refuse("Cette partie ne peut pas être retirée : cliquez sur deux coins opposés, à l'intérieur du contour.");
  }
  const placed = placeOpening(plan, mode, from, to);
  if (!placed.ok) return refuse(placed.message);
  return { ...commit(draft, { plan: placed.plan }), openingId: placed.id, mode: mode === "entrance" ? "window" : mode };
}

/**
 * Le relevé en cours. Il reste en mémoire tant que la page est ouverte : on peut consulter autre
 * chose, puis y revenir. Rien n'est enregistré ici.
 */
export function useSurvey() {
  const [draft, setDraft] = useState<SurveyDraft | null>(null);
  const update = (change: (draft: SurveyDraft) => SurveyDraft) => setDraft((d) => d && change(d));
  return {
    draft,
    /** Vrai si l'abandonner ferait perdre un travail. */
    hasWork: draft !== null && draft.past.length > 0,
    start: (document: SurveyDraft["document"], sheet: SheetChoice) => setDraft({ ...START, document, sheet }),
    /** Reprend l'échelle, le contour ou les ouvertures d'un logement déjà redessiné. */
    revise: (unitId: string, plan: Surveyed) => {
      const { document, page, rotation, scale, angle } = plan.survey;
      setDraft({ ...START, document, unitId, sheet: { page, rotation }, step: "outline", mode: "outline", trace: { ...scale, angle, plan } });
    },
    close: () => setDraft(null),
    click: (at: Point) => update((d) => clicked(d, at)),
    /** La page ou son orientation : seulement avant de tracer. */
    setSheet: (sheet: SheetChoice) => update((d) => (d.trace.a || d.trace.plan ? d : { ...d, sheet })),
    goTo: (step: SurveyStep) =>
      update((d) => (canReach(d, step) ? { ...d, step, mode: modeFor(step, d.trace.plan), pending: null, openingId: null, message: null } : d)),
    setMode: (mode: TraceMode) => update((d) => ({ ...d, mode, pending: null, message: null, openingId: null })),
    selectOpening: (openingId: string | null) => update((d) => ({ ...d, openingId, pending: null, message: null })),
    /** « Échap » : oublie le premier point, ou quitte l'outil en cours. */
    cancelPoint: () =>
      update((d) => ({ ...d, pending: null, message: null, openingId: null, mode: d.pending ? d.mode : d.mode === "void" ? "outline" : d.mode === "straighten" ? "scale" : d.mode })),
    /** Un changement terminé. */
    change: (change: Partial<Trace>) => update((d) => commit(d, change)),
    /** Un changement pendant un geste : `settle` le termine. */
    preview: (change: Partial<Trace>) => update((d) => ({ ...d, held: d.held ?? d.trace, trace: refit(d, { ...(d.held ?? d.trace), ...change }), message: null })),
    settle: () => update((d) => (d.held ? { ...d, past: [...d.past, d.held].slice(-MEMORY), held: null } : d)),
    undo: () =>
      update((d) => {
        // Un premier point posé s'annule d'abord.
        if (d.pending) return { ...d, pending: null, message: null };
        const trace = d.past.at(-1);
        if (!trace) return d;
        const next = { ...d, trace, past: d.past.slice(0, -1), openingId: null, message: null };
        const step = canReach(next, d.step) ? d.step : canReach(next, "outline") ? "outline" : "scale";
        return { ...next, step, mode: step === d.step && d.mode !== "void" ? d.mode : modeFor(step, trace.plan) };
      }),
    clear: () => update((d) => ({ ...commit(d, EMPTY), step: "scale", mode: "scale", openingId: null })),
  };
}
export type SurveyState = ReturnType<typeof useSurvey>;
export type OpenSurvey = SurveyState & { draft: SurveyDraft };
