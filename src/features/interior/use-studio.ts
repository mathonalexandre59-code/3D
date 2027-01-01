import { useCallback, useMemo, useState } from "react";
import type { BuildingLayout } from "@/domain/building";
import type { Subject } from "@/domain/assistant";
import { analyse, newBlocking, planChanges, type Dwelling, type Goal, type Variant } from "@/domain/design";
import {
  fitPlan,
  interiorOf,
  isProject,
  isSurveyed,
  isTracing,
  removeDoor,
  removeFixture,
  removeItem,
  removeWallAt,
  roomsOf,
  shellFor,
  type FixtureKind,
  type Interior,
  type Surveyed,
} from "@/domain/interior";
import type { Program, Typology } from "@/domain/program";

/** plan : dessin vu de dessus · model : maquette 3D · walk : visite à hauteur d'œil. */
export type StudioMode = "plan" | "model" | "walk";
export type Tool = "select" | "wall" | "door" | FixtureKind;
/** Les onglets du panneau de droite. */
export type StudioTab = "furnish" | "rooms" | "variants" | "analysis";
export type Selection =
  | { type: "item"; id: string }
  | { type: "door"; id: string }
  | { type: "room"; id: string }
  /** Un poteau ou une gaine. */
  | { type: "fixture"; id: string }
  /** `along` : la portion de cloison désignée, entre deux jonctions. */
  | { type: "wall"; id: string; along: number };

/** Une demande faite à l'assistant, et exécutée sur le plan. */
export interface Asked {
  /** La réponse correspondante, dans la conversation. */
  key: string;
  /** Ce dont on parlait, et la phrase à refaire : « encore », « peins-la ». */
  about: Subject | null;
  again: string | null;
  /** Le plan dont la demande est partie. */
  before: Interior;
}
/** Un état du brouillon : le plan, et le type du logement s'il est en train de changer. */
interface Sketch {
  plan: Interior;
  typology: Typology;
  envelope: Typology;
  /** La demande qui a donné ce plan. Absente pour un geste à la souris. */
  asked?: Asked;
}
interface Draft {
  unitId: string;
  /** Le type enregistré au début du brouillon. S'il change, le brouillon ne convient plus. */
  typology: string;
  base: Sketch;
  now: Sketch;
  past: Sketch[];
  future: Sketch[];
}
/** Des variantes proposées, et le plan dont elles partent. */
export interface Options {
  goal: Goal;
  variants: Variant[];
  from: Sketch;
}
const MEMORY = 80;
const sketchOf = ({ plan, shell }: Variant): Sketch => ({ plan, typology: shell.typology, envelope: shell.envelope });
const sameSketch = (a: Sketch, b: Sketch) => a.plan === b.plan && a.typology === b.typology && a.envelope === b.envelope;

/**
 * Le logement ouvert et son brouillon. Rien n'est enregistré ici : les gestes modifient le
 * brouillon, que l'utilisateur valide ou abandonne.
 */
export function useStudio(program: Program, layout: BuildingLayout, initialUnitId: string | null) {
  const [unitId, setUnitId] = useState(initialUnitId);
  const [mode, setMode] = useState<StudioMode>("plan");
  const [tool, setTool] = useState<Tool>("select");
  const [tab, setOwnTab] = useState<StudioTab>("furnish");
  /** `null` : le panneau des outils ne s'ouvre qu'à la demande, sauf pendant un relevé, où chaque pièce tracée se nomme. */
  const [panelChoice, setShowsPanel] = useState<boolean | null>(null);
  const setTab = (next: StudioTab) => {
    setOwnTab(next);
    setShowsPanel(true);
  };
  const [selection, setSelection] = useState<Selection | null>(null);
  /** La pièce que l'on demande à visiter. Un nouvel objet à chaque demande. */
  const [goal, setGoal] = useState<{ roomId: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Le plan pendant qu'on déplace quelque chose : il ne rejoint le brouillon qu'au relâchement. */
  const [live, setLive] = useState<Interior | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  /** Vrai quand on regarde le plan enregistré, pour le comparer au brouillon. */
  const [showsBefore, setShowsBefore] = useState(false);

  const interior = useMemo(() => (unitId ? interiorOf(program, unitId, layout) : null), [program, layout, unitId]);
  const own = draft && interior && draft.unitId === interior.shell.unitId && draft.typology === interior.shell.typology ? draft : null;
  const [typology, envelope] = own ? [own.now.typology, own.now.envelope] : [undefined, undefined];
  const drawn = own?.now.plan;
  const base = useMemo(() => {
    if (!interior) return null;
    const { shell } = interior;
    return typology && (typology !== shell.typology || envelope !== shell.envelope) ? shell.as(typology, envelope) : shell;
  }, [interior, typology, envelope]);
  // Un logement redessiné apporte sa propre enveloppe.
  const shell = useMemo(() => base && shellFor(base, drawn ?? null), [base, drawn]);
  const settled = useMemo(() => {
    if (!interior || !shell) return null;
    return drawn ? fitPlan(drawn, shell) : interior.plan;
  }, [interior, shell, drawn]);
  const plan = live ?? settled;
  // Les meubles ne changent pas les pièces : pas besoin de les recalculer quand on en déplace un.
  const walls = plan?.walls;
  const labels = plan?.rooms;
  const fixtures = plan?.fixtures;
  const rooms = useMemo(() => (walls && labels && fixtures && shell ? roomsOf({ walls, rooms: labels, fixtures }, shell) : []), [walls, labels, fixtures, shell]);

  /** Le logement tel qu'il est enregistré : les conséquences d'une modification se mesurent par rapport à lui. */
  const saved = useMemo((): Dwelling | null => interior && { shell: interior.shell, plan: interior.plan }, [interior]);
  const { design } = program;
  const findings = useMemo(() => (settled && shell ? analyse({ shell, plan: settled }, design, saved) : []), [settled, shell, design, saved]);
  const dirty = own !== null && !sameSketch(own.now, own.base);
  /** Ce qui interdit l'enregistrement. Le serveur refait le même contrôle. */
  const blocking = useMemo(
    () => (dirty && saved && settled && shell ? newBlocking(saved, { shell, plan: settled }, design) : []),
    [dirty, saved, settled, shell, design],
  );

  const tracing = shell !== null && isTracing(shell);
  const showsPanel = panelChoice ?? tracing;
  /** Vrai si l'avant et l'après se comparent. Faux tant que l'on relève l'existant. */
  const comparable = useMemo(() => dirty && saved !== null && shell !== null && isProject(saved.shell, shell), [dirty, saved, shell]);

  const reset = useCallback(() => {
    setLive(null);
    setSelection(null);
    setOptions(null);
    setShowsBefore(false);
  }, []);
  const open = useCallback((id: string, nextMode?: StudioMode) => {
    setUnitId(id);
    setTool("select");
    setGoal(null);
    reset();
    if (nextMode) setMode(nextMode);
  }, [reset]);
  const close = useCallback(() => {
    setUnitId(null);
    setDraft(null);
    reset();
  }, [reset]);

  const current: Sketch | null = settled && shell && { plan: settled, typology: shell.typology, envelope: shell.envelope };
  /** Un geste terminé : il s'ajoute au brouillon, et peut être annulé. */
  const push = (next: Sketch) => {
    setLive(null);
    setShowsBefore(false);
    if (!current || !interior) return;
    const before = own?.now ?? current;
    setDraft({
      unitId: interior.shell.unitId,
      typology: interior.shell.typology,
      base: own?.base ?? before,
      now: next,
      past: [...(own?.past ?? []), before].slice(-MEMORY),
      future: [],
    });
  };
  const edit = (next: Interior | null | undefined, asked?: Asked) => {
    if (!next || !current || next === settled) return setLive(null);
    push({ ...current, plan: next, asked });
  };
  const undo = () => {
    if (!own || own.past.length === 0) return;
    setDraft({ ...own, now: own.past.at(-1)!, past: own.past.slice(0, -1), future: [own.now, ...own.future] });
  };
  const redo = () => {
    if (!own || own.future.length === 0) return;
    setDraft({ ...own, now: own.future[0], past: [...own.past, own.now], future: own.future.slice(1) });
  };

  const asked = own?.now.asked ?? null;
  const shownVariant = options?.variants.find((v) => v.plan === drawn) ?? null;
  /** Le plan d'où vient ce qui s'affiche, quand il vient d'une demande ou d'une variante : ce qui a changé se montre. */
  const origin = asked?.before ?? (shownVariant && options ? options.from.plan : null);
  const marks = useMemo(() => (origin && settled && shell && !tracing ? planChanges({ plan: origin, shell }, { plan: settled, shell }) : null), [origin, settled, shell, tracing]);

  const removeSelected = () => {
    if (!settled || !selection || selection.type === "room") return;
    if (selection.type === "item") edit(removeItem(settled, selection.id));
    else if (selection.type === "door") edit(removeDoor(settled, selection.id));
    else if (selection.type === "fixture") edit(removeFixture(settled, selection.id));
    else if (selection.type === "wall") edit(removeWallAt(settled, selection.id, selection.along));
    setSelection(null);
  };

  return {
    unitId: shell ? unitId : null,
    shell,
    /** Le plan affiché, geste en cours compris. */
    plan,
    /** Le plan du brouillon, sans le geste en cours. */
    settled,
    saved,
    design,
    customised: interior?.customised ?? false,
    rooms,
    findings,
    blocking,
    dirty,
    tracing,
    comparable,
    mode,
    tool,
    tab,
    showsPanel,
    selection,
    goal,
    options,
    /** La variante que montre le brouillon. */
    shownVariantId: shownVariant?.id ?? null,
    /** La dernière demande faite à l'assistant, tant qu'aucun autre geste ne l'a suivie. */
    asked,
    /** Les demandes qui ont donné le brouillon, et celle que « Rétablir » referait. */
    askedKeys: own ? [...own.past, own.now].flatMap((s) => s.asked?.key ?? []) : [],
    nextAskedKey: own?.future[0]?.asked?.key ?? null,
    marks,
    showsBefore: showsBefore && comparable,
    /** Vrai quand on regarde sans pouvoir modifier. */
    readOnly: false,
    canUndo: (own?.past.length ?? 0) > 0,
    canRedo: (own?.future.length ?? 0) > 0,
    setMode,
    setTool,
    /** Choisit un onglet du panneau, et l'ouvre. */
    setTab,
    closePanel: () => setShowsPanel(false),
    setShowsBefore,
    select: setSelection,
    preview: setLive,
    open,
    close,
    /** Ouvre un logement avec le plan que l'on vient de tracer sur un document. Rien n'est encore enregistré. */
    begin: (id: string, plan: Surveyed, typology: Typology) => {
      const target = interiorOf(program, id, layout);
      if (!target) return;
      const { shell } = target;
      open(id, "plan");
      setTool("wall");
      setTab("rooms");
      const base: Sketch = { plan: target.plan, typology: shell.typology, envelope: shell.envelope };
      const envelope = typology === shell.typology ? shell.envelope : typology;
      setDraft({ unitId: id, typology: shell.typology, base, now: { plan, typology, envelope }, past: [], future: [] });
    },
    /** Ouvre un logement et y applique aussitôt une demande, ou y montre des variantes. */
    enter: (id: string, arrival: { plan: Interior; asked: Asked } | { goal: Goal; variants: Variant[] }) => {
      const target = interiorOf(program, id, layout);
      if (!target) return;
      const { shell } = target;
      open(id, "plan");
      const base: Sketch = { plan: target.plan, typology: shell.typology, envelope: shell.envelope };
      const now: Sketch = "plan" in arrival ? { ...base, plan: arrival.plan, asked: arrival.asked } : sketchOf(arrival.variants[0]);
      if ("variants" in arrival) setOptions({ goal: arrival.goal, variants: arrival.variants, from: base });
      setDraft({ unitId: id, typology: shell.typology, base, now, past: [base], future: [] });
    },
    /** Le relevé est terminé, ou repris : la suite est alors un projet, ou une correction. */
    setFinished: (finished: boolean) => {
      if (settled && isSurveyed(settled)) edit({ ...settled, survey: { ...settled.survey, finished } });
    },
    visitRoom: (roomId: string) => {
      setMode("walk");
      setSelection({ type: "room", id: roomId });
      setGoal({ roomId });
    },
    edit,
    /** Présente des variantes, calculées à partir du plan à l'écran : la première s'y affiche aussitôt. */
    propose: (goal: Goal, variants: Variant[]) => {
      if (!current || variants.length === 0) return;
      setOptions({ goal, variants, from: own?.now ?? current });
      setSelection(null);
      // Le panneau ouvert les compare en détail. Fermé, il le reste : le plan suffit pour les parcourir.
      setOwnTab("variants");
      setMode((m) => (m === "walk" ? "plan" : m));
      push(sketchOf(variants[0]));
    },
    /** Montre une variante dans le brouillon. `null` : revient au plan dont elles partent. */
    tryVariant: (variant: Variant | null) => {
      if (!options) return;
      setSelection(null);
      push(variant ? sketchOf(variant) : options.from);
    },
    closeOptions: () => setOptions(null),
    undo,
    redo,
    removeSelected,
    /** Abandonne le brouillon : le logement redevient tel qu'il est enregistré. */
    discard: () => {
      setDraft(null);
      reset();
    },
    /**
     * Le brouillon de ce rendu vient d'être enregistré. Un geste fait pendant l'enregistrement
     * n'est pas perdu : il reste à enregistrer, et s'annule jusqu'au plan enregistré.
     */
    settle: () => {
      setDraft((d) => {
        if (d === null || d === draft) return null;
        if (draft === null || d.unitId !== draft.unitId) return d;
        const from = d.past.indexOf(draft.now);
        return { ...d, typology: draft.now.typology, base: draft.now, past: from < 0 ? [] : d.past.slice(from) };
      });
      reset();
    },
  };
}
export type Studio = ReturnType<typeof useStudio>;
/** Le studio, quand un logement est ouvert. */
export type OpenStudio = Studio & { shell: NonNullable<Studio["shell"]>; plan: Interior; settled: Interior; saved: Dwelling };
export const isOpen = (studio: Studio): studio is OpenStudio =>
  studio.shell !== null && studio.plan !== null && studio.settled !== null && studio.saved !== null;

const nothing = () => {};
/** Le même studio, sur le plan enregistré : on regarde « avant », sans rien pouvoir modifier. */
export function beforeStudio(studio: OpenStudio): OpenStudio {
  const { shell, plan } = studio.saved;
  return {
    ...studio,
    shell,
    plan,
    settled: plan,
    rooms: roomsOf(plan, shell),
    selection: null,
    tool: "select",
    readOnly: true,
    select: nothing,
    preview: nothing,
    edit: nothing,
    removeSelected: nothing,
  };
}
