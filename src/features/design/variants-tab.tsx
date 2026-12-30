"use client";

import { clsx } from "clsx";
import { ArrowLeft, Check, Info, Minus, Plus, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { noVariantReason, proposeVariants, removedSpans, type Goal, type Variant } from "@/domain/design";
import { roomsOf } from "@/domain/interior";
import { formatEuros, plural, TYPOLOGIES } from "@/domain/program";
import { Action } from "../interior/action";
import { FormerWalls, PlanPicture } from "../interior/plan-drawing";
import type { OpenStudio } from "../interior/use-studio";

const GOALS: [label: string, goal: Goal][] = [
  ["Plan plus fonctionnel", { kind: "optimise" }],
  ["Séjour plus grand", { kind: "optimise", focus: "living" }],
  ["Chambres plus grandes", { kind: "optimise", focus: "bedrooms" }],
  ["Plus de rangements", { kind: "optimise", focus: "storage" }],
  ["Moins de couloir", { kind: "optimise", focus: "circulation" }],
  ["Couloir plus large", { kind: "corridor" }],
  ["Cuisine autrement", { kind: "kitchen" }],
  ["Salle de bains autrement", { kind: "bathroom" }],
];
const chip = "rounded-lg border border-line px-2.5 py-1.5 text-left text-xs font-semibold text-ink-soft transition-colors hover:border-navy/40 hover:bg-tint hover:text-navy";

/** Cherche des plans meilleurs, les montre côte à côte, et laisse choisir. */
export function VariantsTab({ studio, onShowPlan }: { studio: OpenStudio; onShowPlan: () => void }) {
  const { shell, settled, design, options } = studio;
  const [message, setMessage] = useState<string | null>(null);
  const search = (goal: Goal) => {
    const variants = proposeVariants({ shell, plan: settled }, goal, design);
    setMessage(variants.length > 0 ? null : noVariantReason(goal, shell));
    if (variants.length > 0) studio.propose(goal, variants);
  };

  if (!options) {
    return (
      <div className="px-5 py-4">
        <h3 className="text-sm font-semibold">Que voulez-vous améliorer ?</h3>
        <p className="mt-1 text-xs text-ink-muted">
          L&apos;application essaie de vraies modifications, écarte celles que vos règles interdisent et mesure les autres. Aucun appel payant.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {GOALS.map(([label, goal]) => (
            <button key={label} type="button" onClick={() => search(goal)} className={chip}>
              {label}
            </button>
          ))}
        </div>
        <h3 className="mt-5 text-sm font-semibold">Transformer ce {shell.typology} en</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {TYPOLOGIES.filter((t) => t !== shell.typology).map((typology) => (
            <button key={typology} type="button" onClick={() => search({ kind: "convert", typology })} className={chip}>
              {typology}
            </button>
          ))}
        </div>
        <p role="status" className={clsx(message && "mt-4 rounded-lg bg-warning-tint px-3 py-2.5 text-sm text-warning-ink")}>
          {message}
        </p>
      </div>
    );
  }

  const { variants } = options;
  return (
    <div className="px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-semibold">{plural(variants.length, "variante")} pour le {shell.label}</h3>
        <Action icon={ArrowLeft} onClick={studio.closeOptions}>
          Autre demande
        </Action>
      </div>
      <p className="mt-1 text-xs text-ink-muted">Regardez-les en plan, en maquette et en visite. Rien n&apos;est enregistré avant votre clic sur « Enregistrer ».</p>
      <ol className="mt-3 space-y-3">
        {variants.map((variant, i) => (
          <VariantCard
            key={variant.id}
            variant={variant}
            number={i + 1}
            from={options.from}
            shown={studio.shownVariantId === variant.id}
            onShow={() => {
              studio.tryVariant(variant);
              onShowPlan();
            }}
          />
        ))}
      </ol>
      {studio.shownVariantId && (
        <div className="mt-3">
          <Action icon={Undo2} onClick={() => studio.tryVariant(null)}>
            Revenir au plan précédent
          </Action>
        </div>
      )}
      <p className="mt-4 text-xs text-ink-muted">
        Surfaces, longueurs et quantités sont mesurées sur le dessin. À faire valider par un architecte, et par un bureau d&apos;études pour la structure et les réseaux.
      </p>
    </div>
  );
}

function VariantCard({ variant, number, from, shown, onShow }: { variant: Variant; number: number; from: NonNullable<OpenStudio["options"]>["from"]; shown: boolean; onShow: () => void }) {
  const { shell, plan, title, summary, pros, cons, notes, cost } = variant;
  const rooms = useMemo(() => roomsOf(plan, shell), [plan, shell]);
  const former = useMemo(() => removedSpans(from.plan, plan), [from.plan, plan]);
  return (
    <li aria-label={`Variante ${number} : ${title}`} className={clsx("rounded-xl border p-3", shown ? "border-navy ring-1 ring-navy" : "border-line")}>
      <div className="flex gap-3">
        <PlanPicture shell={shell} plan={plan} rooms={rooms} className="w-24 shrink-0 self-start">
          <FormerWalls spans={former} />
        </PlanPicture>
        <div className="min-w-0">
          <h4 className="text-sm font-semibold">
            {number}. {title}
          </h4>
          <p className="mt-0.5 text-xs text-ink-soft">{summary}</p>
          {cost !== null && cost > 0 && <p className="mt-1 text-xs font-semibold tabular-nums">Environ {formatEuros(cost)} avec vos prix</p>}
        </div>
      </div>
      <Points icon={Plus} className="text-good" label="Avantages" points={pros} />
      <Points icon={Minus} className="text-warning-ink" label="Inconvénients" points={cons} empty="Aucun inconvénient mesuré sur le dessin." />
      <Points icon={Info} className="text-ink-muted" label="À savoir" points={notes} />
      {shown ? (
        <p className="mt-3 flex h-9 items-center justify-center gap-1.5 text-sm font-semibold text-navy">
          <Check className="size-4" aria-hidden /> Affichée sur le plan
        </p>
      ) : (
        <Button variant="secondary" className="mt-3 h-9 w-full" onClick={onShow}>
          Voir sur le plan
        </Button>
      )}
    </li>
  );
}

function Points({ icon: Icon, className, label, points, empty }: { icon: typeof Plus; className: string; label: string; points: string[]; empty?: string }) {
  if (points.length === 0 && !empty) return null;
  return (
    <div className="mt-2.5">
      <h5 className="text-[11px] font-semibold text-ink-muted">{label}</h5>
      {points.length === 0 ? (
        <p className="mt-1 text-xs text-ink-soft">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {points.map((point) => (
            <li key={point} className="flex gap-1.5 text-xs leading-snug">
              <Icon className={clsx("mt-px size-3.5 shrink-0", className)} aria-hidden />
              {point}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
