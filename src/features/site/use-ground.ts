import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Program } from "@/domain/program";
import { groundOperations, mergeGround, type Ground } from "@/domain/team";

interface Draft extends Ground {
  scenarioId: string;
  /** Ce qui était enregistré quand le brouillon a commencé, et son écriture pour le reconnaître. */
  base: Ground;
  key: string;
  past: Ground[];
}
/** Ce qui est enregistré maintenant, dans le scénario affiché. */
interface Saved {
  scenarioId: string;
  ground: Ground;
  key: string;
}
const MAX_PAST = 50;
const groundOf = ({ site, requirements }: Ground): Ground => ({ site, requirements });
const written = ({ site, requirements }: Ground) => JSON.stringify([site, requirements]);

/** Le brouillon, reporté sur ce qui est enregistré maintenant. `null` s'il concerne un autre scénario. */
function upToDate(draft: Draft | null, { scenarioId, ground, key }: Saved): Draft | null {
  if (draft === null || draft.key === key) return draft;
  if (draft.scenarioId !== scenarioId) return null;
  const onTop = (mine: Ground) => groundOf(mergeGround(draft.base, mine, ground));
  return { scenarioId, base: ground, key, ...onTop(draft), past: draft.past.map(onTop) };
}

/**
 * Le brouillon commun aux écrans « Terrain » et « Consignes » : on passe de l'un à l'autre sans rien
 * perdre, et un seul enregistrement crée une seule version. Si le programme enregistré change
 * entre-temps (une demande acceptée, un collègue), le brouillon est reporté sur la nouvelle version :
 * seul ce que l'on a changé soi-même reste à enregistrer.
 */
export function useGround(program: Program, scenarioId: string) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const key = useMemo(() => written(program), [program]);
  const saved = useMemo((): Saved => ({ scenarioId, ground: groundOf(program), key }), [scenarioId, program, key]);
  const current = useMemo(() => upToDate(draft, saved), [draft, saved]);
  const { site, requirements } = current ?? program;
  // Une réponse attendue (un service public) peut arriver après un enregistrement : elle s'ajoute à ce qui est enregistré alors.
  const latest = useRef(saved);
  useEffect(() => {
    latest.current = saved;
  }, [saved]);

  /**
   * `isGesture` : la suite d'un même geste, qui ne compte qu'une fois dans « Annuler ».
   * Après une attente, donner une fonction : elle reçoit le terrain tel qu'il est devenu, et rend `null` pour ne rien changer.
   */
  const change = useCallback((next: Partial<Ground> | ((now: Ground) => Partial<Ground> | null), isGesture = false) => {
    const now = latest.current;
    setDraft((d) => {
      const from: Draft = upToDate(d, now) ?? { scenarioId: now.scenarioId, base: now.ground, key: now.key, ...now.ground, past: [] };
      const changes = typeof next === "function" ? next(from) : next;
      if (!changes) return d;
      const past = isGesture ? from.past : [...from.past, groundOf(from)].slice(-MAX_PAST);
      return { ...from, ...changes, scenarioId: now.scenarioId, past };
    });
  }, []);
  const undo = () =>
    setDraft((d) => {
      const from = upToDate(d, saved);
      return from && from.past.length > 0 ? { ...from, ...from.past.at(-1)!, past: from.past.slice(0, -1) } : d;
    });
  const discard = useCallback(() => setDraft(null), []);
  /**
   * Le brouillon de ce rendu vient d'être enregistré, et a donné `next`. Un geste fait pendant
   * l'enregistrement n'est pas perdu : il reste à enregistrer, sur la nouvelle version.
   */
  const settle = (next: Program) =>
    setDraft((d) => {
      if (d === null || d === draft) return null;
      if (d.scenarioId !== scenarioId) return d;
      const ground = groundOf(next);
      // Ce que l'on a changé depuis l'enregistrement, et rien d'autre.
      const left = groundOf(mergeGround({ site, requirements }, d, ground));
      return { scenarioId, base: ground, key: written(next), ...left, past: [ground] };
    });

  /** Ce qu'il faut enregistrer, sous forme d'instructions : le serveur vérifie et recalcule. */
  const operations = useMemo(() => (current ? groundOperations(saved.ground, current) : []), [current, saved]);
  const siteChanged = operations.some((o) => o.action === "set_site");
  const rulesChanged = operations.some((o) => o.action === "set_requirements");
  /** Le programme affiché, avec le brouillon. Les logements ne changent pas. */
  const shown = useMemo((): Program => (siteChanged || rulesChanged ? { ...program, site, requirements } : program), [program, site, requirements, siteChanged, rulesChanged]);

  return {
    site,
    requirements,
    program: shown,
    operations,
    dirty: operations.length > 0,
    siteChanged,
    rulesChanged,
    canUndo: (current?.past.length ?? 0) > 0,
    change,
    undo,
    discard,
    settle,
  };
}
export type GroundDraft = ReturnType<typeof useGround>;
