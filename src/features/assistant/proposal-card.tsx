import { clsx } from "clsx";
import { Box, Check, ChevronDown, CornerDownRight, Minus, Plus, Undo2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { french } from "@/components/ui/french";
import { Notice } from "@/components/ui/notice";
import type { ProposalEntry, Quantity } from "@/domain/assistant";
import { sortRows } from "@/domain/changes";
import { plural } from "@/domain/program";
import { ComparisonRows } from "./comparison-table";

const link = "rounded-md py-1 font-medium text-ink-soft underline-offset-4 hover:text-navy hover:underline disabled:opacity-50";

/** Une modification proposée : ce qui change, puis accepter, modifier ou refuser. */
export function ProposalCard({
  entry,
  open,
  saving,
  undone,
  otherScenario,
  canSave,
  disabled,
  error,
  onAccept,
  onAcceptApart,
  onRefuse,
  onEdit,
  onShowModel,
  onUndo,
  quantity,
  onQuantity,
  onJoin,
}: {
  entry: ProposalEntry;
  /** Vrai si la proposition peut encore être acceptée. */
  open: boolean;
  saving: boolean;
  /** Acceptée, puis annulée depuis. */
  undone: boolean;
  /** Le scénario concerné, s'il n'est pas celui qui est affiché. Vide s'il a été supprimé. */
  otherScenario: string | null;
  canSave: boolean;
  disabled: boolean;
  error?: string;
  onAccept: () => void;
  /** Absent si la proposition ne peut pas devenir un scénario à part. */
  onAcceptApart?: () => void;
  onRefuse: () => void;
  onEdit: () => void;
  onShowModel: () => void;
  /** Présent tant que cette modification est la dernière du programme affiché. */
  onUndo?: () => void;
  /** Ce que l'on règle sans réécrire la demande : « 5 logements ». */
  quantity?: Quantity | null;
  onQuantity: (value: number) => void;
  /** Reprend aussi la demande que celle-ci a remplacée. Absent si les deux ne vont pas ensemble. */
  onJoin?: () => void;
}) {
  const { proposal } = entry;
  const [showsRows, setShowsRows] = useState(false);
  // Une demande corrigée, remplacée ou refusée n'a plus à attirer l'œil.
  if (!open && !error && (entry.status === "refused" || entry.status === "replaced" || entry.status === "revised")) {
    return (
      <section aria-label="Proposition de modification" className="text-[13px] text-ink-muted">
        {otherScenario !== null && <Elsewhere name={otherScenario} />}
        <h3 className="font-medium text-ink-soft">{proposal.summary}</h3>
        <p className="flex items-center gap-1.5">
          <Outcome entry={entry} undone={undone} otherScenario={otherScenario} canSave={canSave} />
        </p>
      </section>
    );
  }
  // Une demande déjà tranchée tient en deux lignes : la carte complète ne sert qu'à décider.
  if (!open) {
    return (
      <section aria-label="Proposition de modification" className="rounded-xl border border-line px-4 py-3">
        {otherScenario !== null && <Elsewhere name={otherScenario} />}
        <h3 className="font-semibold">{proposal.summary}</h3>
        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-ink-soft">
          <Outcome entry={entry} undone={undone} otherScenario={otherScenario} canSave={canSave} />
        </p>
        {error && (
          <Notice tone="error" className="mt-2">
            {error}
          </Notice>
        )}
        <div className="mt-1 flex items-center justify-between gap-2 empty:hidden">
          {proposal.rows.length > 0 && (
            <button type="button" aria-expanded={showsRows} onClick={() => setShowsRows(!showsRows)} className="flex h-8 items-center gap-1 text-[13px] font-medium text-ink-muted hover:text-ink">
              Avant et après
              <ChevronDown className={clsx("size-3.5 transition-transform", showsRows && "rotate-180")} aria-hidden />
            </button>
          )}
          {onUndo && (
            <button
              type="button"
              disabled={disabled}
              onClick={onUndo}
              aria-label="Annuler cette modification"
              className="-mr-2 ml-auto flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-navy transition-colors hover:bg-tint disabled:opacity-50"
            >
              <Undo2 className="size-4" aria-hidden />
              Annuler
            </button>
          )}
        </div>
        {showsRows && (
          <div className="-mx-4 mt-1 -mb-3 border-t border-line">
            <ComparisonRows caption="Avant et après la modification" rows={proposal.rows} />
          </div>
        )}
      </section>
    );
  }
  const { main, detail } = sortRows(proposal.rows);
  return (
    <section
      aria-label="Proposition de modification"
      className="rounded-xl border border-line-strong bg-surface shadow-float"
    >
      <div className="px-4 pt-3.5 pb-3">
        {otherScenario !== null && <Elsewhere name={otherScenario} />}
        <h3 className="font-semibold">{proposal.summary}</h3>
        {(quantity || proposal.keptTotal !== null) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            {quantity && <Stepper quantity={quantity} disabled={disabled} onChange={onQuantity} />}
            {proposal.keptTotal !== null && <p className="text-xs text-ink-muted">Toujours {plural(proposal.keptTotal, "logement")}</p>}
          </div>
        )}
        {onJoin && (
          <button type="button" disabled={disabled} onClick={onJoin} className="mt-1.5 flex items-center gap-1.5 text-left text-[13px] font-medium text-navy underline-offset-4 hover:underline disabled:opacity-50">
            <CornerDownRight className="size-3.5 shrink-0" aria-hidden />
            Faire aussi la demande précédente
          </button>
        )}
      </div>

      <div className="border-t border-line">
        <ComparisonRows caption="Avant et après la modification" rows={main} />
        {detail.length > 0 && (
          <>
            {showsRows && (
              <div className="border-t border-line">
                <ComparisonRows caption="Détail de la modification" rows={detail} />
              </div>
            )}
            <button
              type="button"
              aria-expanded={showsRows}
              onClick={() => setShowsRows(!showsRows)}
              className="flex h-9 w-full items-center gap-1 border-t border-line px-4 text-[13px] font-medium text-ink-muted hover:text-ink"
            >
              {showsRows ? "Masquer le détail" : "Tout ce qui change"}
              <ChevronDown className={clsx("size-3.5 transition-transform", showsRows && "rotate-180")} aria-hidden />
            </button>
          </>
        )}
      </div>

      {(proposal.notes.length > 0 || proposal.warnings.length > 0) && (
        <div className="space-y-2 border-t border-line p-3">
          {proposal.notes.length > 0 && (
            <ul className="space-y-1 px-1 text-[13px] text-ink-soft">
              {proposal.notes.map((note) => (
                <li key={note}>{french(note)}</li>
              ))}
            </ul>
          )}
          {proposal.warnings.map((warning) => (
            <Notice key={warning} tone="warning">
              {warning}
            </Notice>
          ))}
        </div>
      )}

      <div className="border-t border-line p-3">
        {error && (
          <Notice tone="error" className="mb-3">
            {error}
          </Notice>
        )}
        <div className="grid grid-cols-2 gap-2">
          {/* Sur grand écran, la maquette est déjà visible à côté. */}
          <Button variant="secondary" className="col-span-2 lg:hidden" onClick={onShowModel}>
            <Box className="size-4" aria-hidden />
            Voir sur la maquette
          </Button>
          <Button disabled={disabled} onClick={onAccept}>
            <Check className="size-4" aria-hidden />
            {saving ? "Enregistrement…" : "Accepter"}
          </Button>
          <Button variant="secondary" disabled={disabled} onClick={onRefuse}>
            Refuser
          </Button>
          <div className="col-span-2 -mb-1 flex flex-wrap justify-between gap-x-3 text-[13px]">
            <button type="button" disabled={disabled} onClick={onEdit} title="Reprendre le texte de la demande" className={link}>
              Modifier
            </button>
            {onAcceptApart && (
              <button type="button" disabled={disabled} title="Le scénario affiché reste tel quel" onClick={onAcceptApart} className={link}>
                Garder dans un nouveau scénario
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const step = "grid size-8 place-items-center rounded-lg text-navy transition-colors enabled:hover:bg-tint disabled:text-ink-muted disabled:opacity-40";

/** « − 5 logements + » : la proposition et la maquette se recalculent aussitôt. */
function Stepper({ quantity: { value, min, max, label }, disabled, onChange }: { quantity: Quantity; disabled: boolean; onChange: (value: number) => void }) {
  return (
    <div role="group" aria-label="Quantité" className="-ml-1 flex items-center rounded-lg border border-line-strong">
      <button type="button" aria-label="Diminuer" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} className={step}>
        <Minus className="size-3.5" aria-hidden />
      </button>
      <span className="min-w-20 px-1 text-center text-[13px] font-semibold tabular-nums" aria-live="polite">
        {label}
      </span>
      <button type="button" aria-label="Augmenter" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} className={step}>
        <Plus className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

const Elsewhere = ({ name }: { name: string }) => <p className="mb-0.5 text-xs text-ink-muted">{name ? `Dans « ${name} »` : "Dans un scénario supprimé depuis"}</p>;

function Outcome({
  entry,
  undone,
  otherScenario,
  canSave,
}: {
  entry: ProposalEntry;
  undone: boolean;
  otherScenario: string | null;
  canSave: boolean;
}) {
  if (entry.status === "refused") {
    return (
      <>
        <X className="size-4" aria-hidden />
        Refusée, rien n&apos;a changé
      </>
    );
  }
  if (entry.status === "pending" && otherScenario) return `En attente. Ouvrez « ${otherScenario} » pour décider`;
  if (entry.status === "revised") return "Reprise dans la suite";
  if (entry.status !== "accepted") return "Non appliquée, le programme ou la demande a changé depuis";
  const version = entry.saved ? `version ${entry.saved.number}` : "nouvelle version";
  if (undone) return `Acceptée (${version}), puis annulée`;
  const { type } = entry.proposal.action;
  return (
    <>
      <Check className="size-4 text-good" aria-hidden />
      {entry.savedAs
        ? `Gardée à part, dans « ${entry.savedAs} »`
        : type === "main"
          ? "Acceptée, scénario principal changé"
          : type === "move"
            ? `Acceptée, ${version} rétablie`
            : canSave
              ? `Acceptée, ${version} enregistrée`
              : "Appliquée à l'écran, sans enregistrement"}
    </>
  );
}
