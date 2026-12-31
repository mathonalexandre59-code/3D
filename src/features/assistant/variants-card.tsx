import { clsx } from "clsx";
import { Check, Columns3, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { french } from "@/components/ui/french";
import { Notice } from "@/components/ui/notice";
import { ProsAndCons } from "@/components/ui/pros-and-cons";
import type { VariantsEntry } from "@/domain/assistant";
import { formatRoundArea, plural } from "@/domain/program";

/** Des scénarios proposés : les regarder, cocher ceux que l'on garde, puis les créer. */
export function VariantsCard({
  entry,
  open,
  saving,
  disabled,
  canSave,
  shownId,
  otherScenario,
  onShow,
  onCompare,
  onCreate,
  onRefuse,
}: {
  entry: VariantsEntry;
  open: boolean;
  saving: boolean;
  disabled: boolean;
  canSave: boolean;
  /** La variante affichée dans la maquette. */
  shownId: string | null;
  /** Le scénario de départ, s'il n'est pas celui qui est affiché. Vide s'il a été supprimé. */
  otherScenario: string | null;
  onShow: (id: string) => void;
  onCompare: () => void;
  onCreate: (ids: string[]) => void;
  onRefuse: () => void;
}) {
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const chosen = entry.items.filter((i) => !excluded.has(i.id));
  const single = entry.items.length === 1;
  const toggle = (id: string) =>
    setExcluded((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const title = single ? "Un nouveau scénario" : `${entry.items.length} variantes proposées`;
  if (!open) {
    const kept = entry.items.filter((i) => entry.created.includes(i.id) || entry.applied === i.id);
    return (
      <section aria-label="Scénarios proposés" className="rounded-xl border border-line px-4 py-3">
        <h3 className="font-semibold">{title}</h3>
        <Outcome entry={entry} canSave={canSave} otherScenario={otherScenario} />
        {kept.length > 0 && !entry.applied && (
          <ul className="mt-1.5 space-y-0.5 text-[13px]">
            {kept.map((i) => (
              <li key={i.id}>
                <span className="font-medium">{i.name}</span>
                {i.title && <span className="text-ink-soft">, {i.title}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  return (
    <section
      aria-label="Scénarios proposés"
      className="rounded-xl border border-line-strong bg-surface shadow-float"
    >
      <h3 className="px-4 pt-3.5 pb-3 font-semibold">{title}</h3>
      <ul className="divide-y divide-line border-y border-line">
        {entry.items.map((variant) => {
          const kept = !excluded.has(variant.id);
          return (
            <li key={variant.id} className={clsx("flex items-start gap-2.5 px-4 py-3 transition-colors", shownId === variant.id && "bg-tint")}>
              {!single && (
                <input
                  type="checkbox"
                  checked={kept}
                  disabled={disabled}
                  onChange={() => toggle(variant.id)}
                  aria-label={`Garder ${variant.name}`}
                  className="mt-1 size-4 shrink-0 accent-navy"
                />
              )}
              <div className={clsx("min-w-0 flex-1", !kept && "text-ink-muted")}>
                <p className="font-semibold">{variant.name}</p>
                <p className="text-[13px]">{variant.title ?? variant.summary}</p>
                <p className="text-[13px] text-ink-muted tabular-nums">
                  {plural(variant.totalUnits, "logement")}, {formatRoundArea(variant.habitableArea)}
                </p>
                {/* À plusieurs, les points forts et les limites se comparent dans « Scénarios ». */}
                {single && <ProsAndCons pros={variant.pros} cons={variant.cons} />}
              </div>
              <button
                type="button"
                aria-pressed={shownId === variant.id}
                onClick={() => onShow(variant.id)}
                className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-navy hover:bg-tint"
              >
                Voir
                <span className="sr-only"> {variant.name}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {entry.notes.length > 0 && (
        <div className="border-b border-line p-3">
          <Notice className="text-[13px]">
            <ul className="space-y-1.5">
              {entry.notes.map((note) => (
                <li key={note}>{french(note)}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}

      <div className="p-3">
        <div className="grid grid-cols-2 gap-2">
          <Button className="col-span-2" disabled={disabled || chosen.length === 0} onClick={() => onCreate(chosen.map((i) => i.id))}>
            <Check className="size-4" aria-hidden />
            {saving
              ? "Enregistrement…"
              : chosen.length === 0
                ? "Cochez au moins une variante"
                : chosen.length === 1
                  ? `Créer « ${chosen[0].name} »`
                  : `Créer les ${chosen.length} scénarios`}
          </Button>
          <Button variant="secondary" onClick={onCompare}>
            <Columns3 className="size-4" aria-hidden />
            Comparer
          </Button>
          <Button variant="secondary" disabled={disabled} onClick={onRefuse}>
            Refuser
          </Button>
        </div>
      </div>
    </section>
  );
}

function Outcome({ entry, canSave, otherScenario }: { entry: VariantsEntry; canSave: boolean; otherScenario: string | null }) {
  return (
    <p className="mt-1 flex items-center gap-2 text-[13px] text-ink-soft">
      {entry.status === "accepted" ? (
        <>
          <Check className="size-4 text-good" aria-hidden />
          {entry.applied ? "Appliqué au scénario de départ" : plural(entry.created.length, "scénario créé", "scénarios créés")}
          {!canSave && " à l'écran, sans enregistrement"}
        </>
      ) : entry.status === "refused" ? (
        <>
          <X className="size-4" aria-hidden />
          Refusé, rien n&apos;a changé
        </>
      ) : entry.status === "pending" && otherScenario ? (
        `En attente. Ouvrez « ${otherScenario} » pour décider`
      ) : (
        "Non appliqué, le programme ou la demande a changé depuis"
      )}
    </p>
  );
}
