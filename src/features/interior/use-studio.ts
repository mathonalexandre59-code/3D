import { useCallback, useMemo, useState } from "react";
import type { BuildingLayout } from "@/domain/building";
import {
  fitPlan,
  inspectPlan,
  interiorOf,
  removeDoor,
  removeItem,
  removeWallAt,
  roomsOf,
  type Interior,
} from "@/domain/interior";
import type { Program } from "@/domain/program";

/** plan : dessin vu de dessus · model : maquette 3D · walk : visite à hauteur d'œil. */
export type StudioMode = "plan" | "model" | "walk";
export type Tool = "select" | "wall" | "door";
export type Selection =
  | { type: "item"; id: string }
  | { type: "door"; id: string }
  | { type: "room"; id: string }
  /** `along` : la portion de cloison désignée, entre deux jonctions. */
  | { type: "wall"; id: string; along: number };

interface Draft {
  unitId: string;
  typology: string;
  base: Interior;
  plan: Interior;
  past: Interior[];
  future: Interior[];
}
const MEMORY = 80;

/**
 * Le logement ouvert et son brouillon. Rien n'est enregistré ici : les gestes modifient le
 * brouillon, que l'utilisateur valide ou abandonne.
 */
export function useStudio(program: Program, layout: BuildingLayout, initialUnitId: string | null) {
  const [unitId, setUnitId] = useState(initialUnitId);
  const [mode, setMode] = useState<StudioMode>("plan");
  const [tool, setTool] = useState<Tool>("select");
  const [selection, setSelection] = useState<Selection | null>(null);
  /** La pièce que l'on demande à visiter. Un nouvel objet à chaque demande. */
  const [goal, setGoal] = useState<{ roomId: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Le plan pendant qu'on déplace quelque chose : il ne rejoint le brouillon qu'au relâchement. */
  const [live, setLive] = useState<Interior | null>(null);

  const interior = useMemo(() => (unitId ? interiorOf(program, unitId, layout) : null), [program, layout, unitId]);
  const shell = interior?.shell ?? null;
  // Si le type du logement a changé entre-temps, le brouillon ne lui convient plus.
  const own = draft && shell && draft.unitId === shell.unitId && draft.typology === shell.typology ? draft : null;
  const settled = useMemo(() => {
    if (!interior) return null;
    return own ? fitPlan(own.plan, interior.shell) : interior.plan;
  }, [interior, own]);
  const plan = live ?? settled;
  // Les meubles ne changent pas les pièces : pas besoin de les recalculer quand on en déplace un.
  const walls = plan?.walls;
  const labels = plan?.rooms;
  const rooms = useMemo(() => (walls && labels && shell ? roomsOf({ walls, rooms: labels }, shell) : []), [walls, labels, shell]);
  const issues = useMemo(() => (settled && shell ? inspectPlan(settled, shell) : []), [settled, shell]);
  const dirty = own !== null && own.plan !== own.base;

  const open = useCallback((id: string, nextMode?: StudioMode) => {
    setUnitId(id);
    setSelection(null);
    setTool("select");
    setLive(null);
    setGoal(null);
    if (nextMode) setMode(nextMode);
  }, []);
  const close = useCallback(() => {
    setUnitId(null);
    setDraft(null);
    setLive(null);
    setSelection(null);
  }, []);

  /** Un geste terminé : il s'ajoute au brouillon, et peut être annulé. */
  const edit = useCallback(
    (next: Interior | null | undefined) => {
      setLive(null);
      if (!next || !settled || !shell || next === settled) return;
      const past = own ? own.past : [];
      setDraft({
        unitId: shell.unitId,
        typology: shell.typology,
        base: own?.base ?? settled,
        plan: next,
        past: [...past, settled].slice(-MEMORY),
        future: [],
      });
    },
    [own, settled, shell],
  );
  const undo = () => {
    if (!own || own.past.length === 0) return;
    setDraft({ ...own, plan: own.past.at(-1)!, past: own.past.slice(0, -1), future: [own.plan, ...own.future] });
  };
  const redo = () => {
    if (!own || own.future.length === 0) return;
    setDraft({ ...own, plan: own.future[0], past: [...own.past, own.plan], future: own.future.slice(1) });
  };

  const removeSelected = () => {
    if (!settled || !selection || selection.type === "room") return;
    if (selection.type === "item") edit(removeItem(settled, selection.id));
    else if (selection.type === "door") edit(removeDoor(settled, selection.id));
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
    customised: interior?.customised ?? false,
    rooms,
    issues,
    dirty,
    mode,
    tool,
    selection,
    goal,
    canUndo: (own?.past.length ?? 0) > 0,
    canRedo: (own?.future.length ?? 0) > 0,
    setMode,
    setTool,
    select: setSelection,
    preview: setLive,
    open,
    close,
    visitRoom: (roomId: string) => {
      setMode("walk");
      setSelection({ type: "room", id: roomId });
      setGoal({ roomId });
    },
    edit,
    undo,
    redo,
    removeSelected,
    /** Abandonne le brouillon : le logement redevient tel qu'il est enregistré. */
    discard: () => {
      setDraft(null);
      setLive(null);
      setSelection(null);
    },
  };
}
export type Studio = ReturnType<typeof useStudio>;
/** Le studio, quand un logement est ouvert. */
export type OpenStudio = Studio & { shell: NonNullable<Studio["shell"]>; plan: Interior; settled: Interior };
export const isOpen = (studio: Studio): studio is OpenStudio => studio.shell !== null && studio.plan !== null && studio.settled !== null;
