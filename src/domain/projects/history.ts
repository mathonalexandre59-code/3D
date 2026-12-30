import type { ProgramRevision, RevisionInfo } from "./types";

/**
 * L'historique est un arbre : chaque version connaît celle dont elle est issue.
 *
 *   v1 ── v2 ── v3        On annule v3 : la version courante redevient v2.
 *          └─── v4        On modifie : v4 part de v2. v3 est conservée, « annulée ».
 */

export function toInfo({ program: _program, ...info }: ProgramRevision): RevisionInfo {
  return info;
}

/** Où mène « Annuler » : la version précédente, ou `null` s'il n'y en a pas. */
export function undoTarget(history: readonly RevisionInfo[], current: RevisionInfo): RevisionInfo | null {
  return history.find((r) => r.id === current.parentId) ?? null;
}

/** Où mène « Rétablir » : la dernière version issue de la version courante. */
export function redoTarget(history: readonly RevisionInfo[], current: RevisionInfo): RevisionInfo | null {
  return history
    .filter((r) => r.parentId === current.id)
    .reduce<RevisionInfo | null>((last, r) => (last === null || r.number > last.number ? r : last), null);
}

/** Les versions dont la version courante est issue, elle comprise. Les autres ont été annulées. */
export function activeRevisionIds(history: readonly RevisionInfo[], current: RevisionInfo): Set<string> {
  const byId = new Map(history.map((r) => [r.id, r]));
  const active = new Set<string>();
  for (let r: RevisionInfo | undefined = current; r && !active.has(r.id); r = byId.get(r.parentId ?? "")) {
    active.add(r.id);
  }
  return active;
}

export const restoreSummary = (target: Pick<RevisionInfo, "number">) => `Retour à la version ${target.number}`;
