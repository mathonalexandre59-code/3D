import { useCallback, useMemo, useState } from "react";
import type { Operation } from "@/domain/changes";
import type { Program } from "@/domain/program";
import type { Requirement } from "@/domain/requirements";
import type { Site } from "@/domain/site";

/** Le terrain et les consignes : ce qui encadre toutes les modifications. */
export interface Ground {
  site: Site | null;
  requirements: Requirement[];
}
interface Draft extends Ground {
  /** Ce qui était enregistré quand le brouillon a commencé. */
  base: string;
  past: Ground[];
}
const MAX_PAST = 50;
const written = ({ site, requirements }: Ground) => JSON.stringify([site, requirements]);

/**
 * Le brouillon commun aux écrans « Terrain » et « Consignes » : on passe de l'un à l'autre sans rien
 * perdre, et un seul enregistrement crée une seule version. Si le programme enregistré change
 * entre-temps (une demande acceptée, un autre scénario), le brouillon, qui partait d'une autre
 * base, est abandonné.
 */
export function useGround(program: Program) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const saved = useMemo(() => written(program), [program]);
  const current = draft?.base === saved ? draft : null;
  const { site, requirements } = current ?? program;

  /** `isGesture` : la suite d'un même geste, qui ne compte qu'une fois dans « Annuler ». */
  const change = useCallback(
    (next: Partial<Ground>, isGesture = false) =>
      setDraft((d) => {
        const from: Draft = d?.base === saved ? d : { base: saved, site: program.site, requirements: program.requirements, past: [] };
        const past = isGesture ? from.past : [...from.past, { site: from.site, requirements: from.requirements }].slice(-MAX_PAST);
        return { ...from, ...next, past };
      }),
    [saved, program],
  );
  const undo = () => setDraft((d) => (d && d.past.length > 0 ? { ...d, ...d.past.at(-1)!, past: d.past.slice(0, -1) } : d));
  const discard = useCallback(() => setDraft(null), []);

  const siteChanged = current !== null && JSON.stringify(site) !== JSON.stringify(program.site);
  const rulesChanged = current !== null && JSON.stringify(requirements) !== JSON.stringify(program.requirements);
  /** Ce qu'il faut enregistrer, sous forme d'instructions : le serveur vérifie et recalcule. */
  const operations: Operation[] = [
    ...(siteChanged ? [{ action: "set_site" as const, site }] : []),
    ...(rulesChanged ? [{ action: "set_requirements" as const, requirements }] : []),
  ];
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
  };
}
export type GroundDraft = ReturnType<typeof useGround>;
