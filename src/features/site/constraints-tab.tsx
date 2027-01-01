"use client";

import { clsx } from "clsx";
import { Ban, BookOpenText, Eye, EyeOff, MapPinned, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Notice } from "@/components/ui/notice";
import { TOPICS, TOPIC_RULES, canReadAgain, isBetterReading, offersOn, requirementsOn, ruleState, zonesOf, type Topic } from "@/domain/land";
import { describeExpected } from "@/domain/requirements";
import { MAX_KEEP_OUTS, addKeepOut, newKeepOut, removeKeepOut, renameKeepOut, type Constraint, type ConstraintKind, type Land, type Site } from "@/domain/site";
import { surveyLand } from "@/server/land/actions";
import { Action } from "../interior/action";
import { RULE_ICONS } from "../land/regulation-view";
import { longDate } from "./plot-tab";
import type { SiteSelection } from "./site-canvas";
import type { GroundDraft } from "./use-ground";

const GROUPS: { kind: ConstraintKind; title: string }[] = [
  { kind: "prescription", title: "Prescriptions du plan" },
  { kind: "easement", title: "Servitudes" },
  { kind: "risk", title: "Risques" },
  { kind: "information", title: "Autres informations" },
];

/** Étape 2 : ce qui s'impose au terrain. Les règles chiffrées d'abord, puis ce que disent les cartes. */
export function ConstraintsTab({ site, ground, selection, shownId, onShow, onSelect, onOpenRules, onOpenMap }: {
  site: Site;
  ground: GroundDraft;
  selection: SiteSelection;
  /** La contrainte montrée sur le plan. */
  shownId: string | null;
  onShow: (id: string | null) => void;
  onSelect: (selection: SiteSelection) => void;
  onOpenRules: (topic?: Topic) => void;
  onOpenMap: () => void;
}) {
  const { land } = site;
  const zones = zonesOf(land);
  const national = land?.constraints.find((c) => c.code === "RNU");
  const change = (next: Site | null) => next && ground.change({ site: next });
  const missing = TOPICS.filter((t) => requirementsOn(t, ground.requirements).length === 0).length;
  const keep = (constraint: Constraint) =>
    change(
      constraint.areas.reduce<Site | null>(
        (next, outline, i) => next && (addKeepOut(next, { id: `${constraint.id}-${i}`, label: constraint.label.slice(0, 120), outline }) ?? next),
        site,
      ),
    );

  return (
    <div>
      <section aria-label="Règles du PLU" className="border-b border-line px-5 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-semibold">Règles du PLU</h3>
          {zones.length > 0 && <span className="truncate text-sm font-semibold text-navy">{zones.map((z) => `Zone ${z.code}`).join(", ")}</span>}
        </div>
        {zones[0]?.detail && <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{zones[0].detail}</p>}
        {national && <Notice className="mt-2 text-xs">{national.detail}</Notice>}
        <ul className="mt-2 -mx-2">
          {TOPICS.map((topic) => {
            const own = requirementsOn(topic, ground.requirements);
            const { state, text } = ruleState(topic, ground.requirements, null, offersOn(topic, null, { label: "", date: null }, land));
            const { icon: Icon, className } = RULE_ICONS[state];
            return (
              <li key={topic}>
                <button type="button" onClick={() => onOpenRules(topic)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-tint">
                  <Icon className={clsx("size-4 shrink-0", className)} aria-hidden />
                  <span className="shrink-0">{TOPIC_RULES[topic].label}</span>
                  <span className={clsx("ml-auto min-w-0 truncate text-right", own.length > 0 ? "font-medium" : "text-ink-muted")}>
                    {own.length > 0 ? own.map((r) => describeExpected(r)).join(", ") : text}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <Button variant={missing > 0 ? "primary" : "secondary"} className="mt-3 w-full" onClick={() => onOpenRules()}>
          <BookOpenText className="size-4" aria-hidden />
          {zones[0]?.url ? "Lire le règlement de la zone" : "Lire un règlement ou saisir les règles"}
        </Button>
      </section>

      {land ? (
        <>
          {GROUPS.map(({ kind, title }) => {
            const list = land.constraints.filter((c) => c.kind === kind);
            if (list.length === 0) return null;
            const here = list.filter((c) => c.code === "adresse").length;
            return (
              <Disclosure key={kind} title={title} value={kind === "risk" ? (here > 0 ? `${here} à cette adresse` : "Aucun à cette adresse") : list.length}>
                <ul className="space-y-3.5">
                  {list.map((c) => (
                    <ConstraintRow key={c.id} constraint={c} isShown={shownId === c.id} isKept={site.keepOut.some((z) => z.id.startsWith(`${c.id}-`))} onShow={() => onShow(shownId === c.id ? null : c.id)} onKeep={() => keep(c)} />
                  ))}
                </ul>
              </Disclosure>
            );
          })}
        </>
      ) : (
        <section className="border-b border-line px-5 py-4">
          <h3 className="font-semibold">Zonage, servitudes et risques</h3>
          <p className="mt-1 mb-3 text-sm text-ink-soft">Ils se lisent automatiquement dès que la parcelle est choisie sur la carte.</p>
          <Action icon={MapPinned} onClick={onOpenMap}>
            Retrouver la parcelle
          </Action>
        </section>
      )}

      <Disclosure title="Zones à ne pas construire" value={site.keepOut.length || "Aucune"} key={site.keepOut.length === 0 ? "none" : "some"} startsOpen={site.keepOut.length > 0}>
        <ul className="space-y-1">
          {site.keepOut.map((zone, index) => {
            const isActive = selection?.type === "zone" && selection.index === index;
            return (
              <li key={zone.id} className={clsx("flex items-center gap-1 rounded-lg", isActive && "bg-tint")}>
                <input
                  aria-label={`Nom de la zone ${index + 1}`}
                  key={zone.label}
                  defaultValue={zone.label}
                  maxLength={120}
                  onFocus={() => onSelect({ type: "zone", index })}
                  onBlur={(event) => {
                    const label = event.target.value.trim();
                    if (label && label !== zone.label) change(renameKeepOut(site, index, label));
                    else event.target.value = zone.label;
                  }}
                  onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
                  className="h-9 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-sm font-medium hover:bg-canvas"
                />
                <button
                  type="button"
                  aria-label={`Retirer « ${zone.label} »`}
                  title="Retirer"
                  onClick={() => {
                    onSelect(null);
                    change(removeKeepOut(site, index));
                  }}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-2">
          <Action
            icon={Plus}
            disabled={site.keepOut.length >= MAX_KEEP_OUTS}
            onClick={() => {
              change(addKeepOut(site, newKeepOut(site, crypto.randomUUID())));
              onSelect({ type: "zone", index: site.keepOut.length });
            }}
          >
            Ajouter une zone
          </Action>
        </div>
        <p className="mt-2 text-xs text-ink-muted">Arbres à garder, canalisation, zone inondable… Ni bâtiment, ni stationnement n&apos;y seront posés. Déplacez la zone et ses coins sur le plan.</p>
      </Disclosure>

      <div className="space-y-3 px-5 py-4">
        {land && land.missing.length > 0 && (
          <Notice tone="warning" className="text-xs">
            <p className="font-semibold">{canReadAgain(land) ? "Non lu" : "Non lu, à demander à la mairie"}</p>
            <ul className="mt-1 space-y-1">{land.missing.map((text) => <li key={text}>{text}</li>)}</ul>
            {canReadAgain(land) && <ReadAgain land={land} onRead={(next) => ground.change(({ site }) => (site?.land && isSamePlot(site.land, next) ? { site: { ...site, land: next } } : null))} />}
          </Notice>
        )}
        <p className="text-xs leading-relaxed text-ink-muted">
          {land ? `Géoportail de l'urbanisme et Géorisques, lus le ${longDate(land.readAt)}. ` : ""}
          Informations indicatives, qui peuvent être incomplètes. Pour une réponse officielle, demandez un certificat d&apos;urbanisme à la mairie : c&apos;est gratuit.
        </p>
      </div>
    </div>
  );
}

const isSamePlot = (a: Land, b: Land) => a.parcels.map((p) => p.id).join() === b.parcels.map((p) => p.id).join();

/** Un service public était en panne : on l'interroge de nouveau, sans toucher au terrain ni aux bâtiments. */
function ReadAgain({ land, onRead }: { land: Land; onRead: (land: Land) => void }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const read = () =>
    startTransition(async () => {
      const result = await surveyLand({ parcels: land.parcels.map((p) => p.id), address: land.address }).catch(() => null);
      if (result?.status === "read" && isBetterReading(result.facts.land, land)) onRead(result.facts.land);
      else setMessage("Toujours pas de réponse. Réessayez plus tard, ou demandez à la mairie.");
    });
  return (
    <div className="mt-2" role="status">
      {message && <p className="mb-1.5">{message}</p>}
      <button type="button" disabled={pending} onClick={read} className="font-semibold text-navy underline underline-offset-4 disabled:opacity-60">
        {pending ? "Lecture en cours…" : "Lire de nouveau"}
      </button>
    </div>
  );
}

function ConstraintRow({ constraint: c, isShown, isKept, onShow, onKeep }: { constraint: Constraint; isShown: boolean; isKept: boolean; onShow: () => void; onKeep: () => void }) {
  const share = c.coverage === null || c.coverage === 1 ? "" : `${Math.max(1, Math.round(c.coverage * 100))} % du terrain`;
  const canShow = c.coverage !== null;
  return (
    <li className="text-sm">
      <p className="font-medium">{c.label}</p>
      {c.detail && <p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">{c.detail}</p>}
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        {share && <span className="font-semibold text-ink-soft">{share}</span>}
        {canShow && share && (
          <button type="button" aria-pressed={isShown} onClick={onShow} className="inline-flex items-center gap-1 font-semibold text-navy hover:underline">
            {isShown ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
            {isShown ? "Masquer" : "Voir sur le plan"}
          </button>
        )}
        {c.areas.length > 0 && !isKept && (
          <button type="button" onClick={onKeep} className="inline-flex items-center gap-1 font-semibold text-navy hover:underline">
            <Ban className="size-3.5" aria-hidden />
            Ne pas y construire
          </button>
        )}
        {c.url && (
          <a href={c.url} target="_blank" rel="noreferrer" className="font-semibold text-navy hover:underline">
            {c.kind === "risk" ? "Rapport" : "Document"}
          </a>
        )}
        {c.date && <span>{longDate(c.date)}</span>}
      </p>
    </li>
  );
}
