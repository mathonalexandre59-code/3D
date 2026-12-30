"use client";

import { clsx } from "clsx";
import { ChevronRight, CircleCheck, ExternalLink, SlidersHorizontal } from "lucide-react";
import { useMemo } from "react";
import { compareAreas, countOf, inventoryOf, LEVEL_LABELS, LEVELS, ORIGINS, THEMES, UNCHECKED, type Finding, type Source } from "@/domain/design";
import { spanOf } from "@/domain/interior";
import { formatArea, plural } from "@/domain/program";
import { Action } from "../interior/action";
import type { OpenStudio } from "../interior/use-studio";
import { LevelIcon } from "./level-icon";

/** Ce que l'application a vérifié sur ce plan, ce qu'elle sait de chaque élément, et ce qu'elle ne vérifie pas. */
export function AnalysisTab({ studio, onOpenRules }: { studio: OpenStudio; onOpenRules: () => void }) {
  const { findings, settled, shell, saved, rooms, comparable, blocking } = studio;
  const areas = useMemo(() => (comparable ? compareAreas(saved, { shell, plan: settled }) : []), [comparable, saved, shell, settled]);
  const groups = useMemo(() => inventoryOf({ shell, plan: settled }, rooms), [shell, settled, rooms]);
  const choose = (target: Finding["target"]) => {
    if (!target) return;
    if (target.type !== "wall") return studio.select({ type: target.type, id: target.id });
    const wall = settled.walls.find((w) => w.id === target.id);
    if (wall) studio.select({ type: "wall", id: wall.id, along: spanOf(wall).from });
  };

  return (
    <div className="px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold">
          {LEVELS.map((level) => {
            const count = findings.filter((f) => f.level === level).length;
            const { one, many } = LEVEL_LABELS[level];
            return (
              <span key={level} className="mr-3 inline-flex items-center gap-1 whitespace-nowrap tabular-nums" title={LEVEL_LABELS[level].help}>
                <LevelIcon level={level} />
                {count}
                <span className="sr-only">{count > 1 ? many : one}</span>
              </span>
            );
          })}
        </p>
        <Action icon={SlidersHorizontal} onClick={onOpenRules}>
          Règles du projet
        </Action>
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        Contrôle d&apos;un dessin simplifié. Il aide à concevoir et ne vaut jamais conformité : seuls des professionnels compétents peuvent la vérifier.
      </p>

      {studio.tracing && (
        <p className="mt-3 rounded-lg bg-tint px-3 py-2.5 text-sm">
          Relevé en cours : ces remarques décrivent l&apos;existant et n&apos;empêchent pas d&apos;enregistrer.
        </p>
      )}
      {blocking.length > 0 && (
        <p role="status" className="mt-3 rounded-lg bg-danger-tint px-3 py-2.5 text-sm text-danger">
          Ce plan ne peut pas être enregistré : corrigez {blocking.length > 1 ? "les points bloquants" : "le point bloquant"} ou annulez le dernier geste.
        </p>
      )}

      {areas.length > 0 && (
        <table className="mt-4 w-full text-sm tabular-nums">
          <caption className="pb-1 text-left text-sm font-semibold">
            Avant et après{saved.shell.typology !== shell.typology && ` : ${saved.shell.typology} → ${shell.typology}`}
          </caption>
          <thead className="text-xs text-ink-muted">
            <tr>
              <th scope="col" className="py-1 text-left font-medium">Pièce</th>
              <th scope="col" className="py-1 text-right font-medium">Avant</th>
              <th scope="col" className="py-1 text-right font-medium">Après</th>
            </tr>
          </thead>
          <tbody>
            {areas.map(({ label, before, after }) => (
              <tr key={label} className="border-t border-line">
                <th scope="row" className="py-1 text-left font-normal">{label}</th>
                <td className="text-right text-ink-muted">{before === null ? "–" : formatArea(before)}</td>
                <td className={clsx("text-right", before !== after && "font-semibold")}>{after === null ? "–" : formatArea(after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {LEVELS.map((level) => {
        const list = findings.filter((f) => f.level === level);
        if (list.length === 0) return null;
        const { one, many } = LEVEL_LABELS[level];
        return (
          <section key={level} aria-label={list.length > 1 ? many : one} className="mt-4">
            <h3 className="text-sm font-semibold">{list.length > 1 ? many : one}</h3>
            <ul className="mt-1.5 space-y-1.5">
              {list.map(({ key, message, target, theme, source }) => (
                <li
                  key={key}
                  className={clsx("rounded-lg px-3 py-2 text-sm", level === "blocking" ? "bg-danger-tint" : level === "warning" ? "bg-warning-tint" : "bg-canvas")}
                >
                  <div className="flex items-start gap-2">
                    <LevelIcon level={level} className="mt-0.5" />
                    <div className="min-w-0">
                      {target ? (
                        <button type="button" onClick={() => choose(target)} className="text-left underline-offset-2 hover:underline">
                          {message}
                        </button>
                      ) : (
                        <p>{message}</p>
                      )}
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {THEMES[theme]}
                        {source && <SourceLink source={source} />}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {findings.every((f) => f.level === "info") && (
        <p className="mt-4 flex items-start gap-2 text-sm">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
          Aucun point bloquant et aucun avertissement avec les règles de ce projet.
        </p>
      )}

      <section aria-label="Éléments du plan" className="mt-6 border-t border-line pt-4">
        <h3 className="text-sm font-semibold">Éléments du plan</h3>
        <p className="mt-1 text-xs text-ink-muted">Chaque élément dit d&apos;où vient l&apos;information. Rien n&apos;est tenu pour certain sans avoir été confirmé.</p>
        <div className="mt-2">
          {groups.map((group) => (
            <details key={group.id} className="group border-t border-line first:border-t-0">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 text-ink-muted transition-transform group-open:rotate-90" aria-hidden />
                {group.title}
                <span className="ml-auto text-xs font-normal text-ink-muted">{countOf(group)}</span>
              </summary>
              <ul className="space-y-1 pb-3 pl-5.5">
                {group.elements.map(({ id, name, detail, origin, target }) => (
                  <li key={id}>
                    <button type="button" disabled={!target} onClick={() => choose(target)} className="w-full rounded-md px-1.5 py-1 text-left text-xs enabled:hover:bg-canvas">
                      <span className="flex justify-between gap-2">
                        <span className="font-medium">{name}</span>
                        <span title={ORIGINS[origin].help} className={clsx("shrink-0", origin === "confirmed" ? "text-good" : "text-ink-muted")}>
                          {ORIGINS[origin].label}
                        </span>
                      </span>
                      <span className="block text-ink-soft">{detail}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>

      <section aria-label="Non contrôlé" className="mt-4 border-t border-line pt-4">
        <h3 className="text-sm font-semibold">Ce que l&apos;application ne vérifie pas</h3>
        <ul className="mt-1.5 space-y-1.5 text-xs text-ink-soft">
          {UNCHECKED.map(({ label, detail, source }) => (
            <li key={label}>
              <span className="font-medium text-ink">{label}</span> : {detail}
              {source && <SourceLink source={source} />}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-ink-muted">{plural(findings.length, "remarque")}, avec les règles enregistrées dans cette version du projet.</p>
      </section>
    </div>
  );
}

/** Le texte officiel dont vient un seuil. */
export function SourceLink({ source }: { source: Source }) {
  return (
    <>
      {" · "}
      <a href={source.url} target="_blank" rel="noreferrer" title={source.label} className="inline-flex items-center gap-0.5 font-medium text-navy underline underline-offset-2">
        Texte
        <ExternalLink className="size-3" aria-hidden />
        <span className="sr-only">: {source.label} (nouvel onglet)</span>
      </a>
    </>
  );
}
