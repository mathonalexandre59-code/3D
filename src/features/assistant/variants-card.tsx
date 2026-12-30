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

  return (
    <section
      aria-label="Scénarios proposés"
      className={clsx("rounded-xl border bg-surface", open ? "border-line-strong shadow-float" : "border-line")}
    >
      <h3 className="px-4 pt-3.5 pb-3 font-semibold">{single ? "Un nouveau scénario" : `${entry.items.length} variantes proposées`}</h3>
      <ul className="divide-y divide-line border-y border-line">
        {entry.items.map((variant) => {
          const kept = open ? !excluded.has(variant.id) : entry.created.includes(variant.id) || entry.applied === variant.id;
          return (
            <li key={variant.id} className={clsx("flex items-start gap-2.5 px-4 py-3 transition-colors", open && shownId === variant.id && "bg-tint")}>
              {open && !single && (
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
                {variant.title && <p>{variant.title}</p>}
                <p className="text-xs text-ink-muted">{variant.summary}</p>
                <p className="text-xs text-ink-muted tabular-nums">
                  {plural(variant.totalUnits, "logement")}, {formatRoundArea(variant.habitableArea)} habitables
                </p>
                <ProsAndCons pros={variant.pros} cons={variant.cons} />
              </div>
              {open && (
                <button
                  type="button"
                  aria-pressed={shownId === variant.id}
                  onClick={() => onShow(variant.id)}
                  className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-navy hover:bg-tint"
                >
                  Voir
                  <span className="sr-only"> {variant.name}</span>
                </button>
              )}
              {!open && kept && <Check className="mt-1 size-4 shrink-0 text-good" aria-label={entry.applied ? "Appliqué" : "Créé"} />}
            </li>
          );
        })}
      </ul>

      {open && entry.notes.length > 0 && (
        <div className="space-y-2 border-b border-line p-3">
          {entry.notes.map((note) => (
            <Notice key={note}>{french(note)}</Notice>
          ))}
        </div>
      )}

      <div className="p-3">
        {open ? (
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
        ) : (
          <p className="flex items-center gap-2 px-1 text-sm text-ink-soft">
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
        )}
      </div>
    </section>
  );
}
