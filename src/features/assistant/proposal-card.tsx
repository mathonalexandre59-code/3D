import { clsx } from "clsx";
import { Box, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { ProposalEntry } from "@/domain/assistant";
import { plural } from "@/domain/program";
import { ComparisonRows } from "./comparison-table";

/** Une modification proposée : ce qui change, puis accepter, modifier ou refuser. */
export function ProposalCard({
  entry,
  open,
  saving,
  undone,
  canSave,
  disabled,
  error,
  onAccept,
  onRefuse,
  onEdit,
  onShowModel,
}: {
  entry: ProposalEntry;
  /** Vrai si la proposition peut encore être acceptée. */
  open: boolean;
  saving: boolean;
  /** Acceptée, puis annulée depuis. */
  undone: boolean;
  canSave: boolean;
  disabled: boolean;
  error?: string;
  onAccept: () => void;
  onRefuse: () => void;
  onEdit: () => void;
  onShowModel: () => void;
}) {
  const { proposal } = entry;
  return (
    <section
      aria-label="Proposition de modification"
      className={clsx("rounded-xl border bg-surface", open ? "border-line-strong shadow-float" : "border-line")}
    >
      <div className="px-4 pt-3.5 pb-3">
        <h3 className="font-semibold">{proposal.summary}</h3>
        {proposal.keptTotal !== null && (
          <p className="mt-0.5 text-xs text-ink-muted">Toujours {plural(proposal.keptTotal, "logement")}</p>
        )}
      </div>

      <div className="border-t border-line">
        <ComparisonRows caption="Avant et après la modification" rows={proposal.rows} />
      </div>

      {(proposal.notes.length > 0 || proposal.warnings.length > 0) && open && (
        <div className="space-y-2 border-t border-line p-3">
          {proposal.notes.map((note) => (
            <Notice key={note}>{note}</Notice>
          ))}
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
        {open ? (
          <div className="grid grid-cols-2 gap-2">
            {/* Sur grand écran, la maquette est déjà visible à côté. */}
            <Button variant="secondary" className="col-span-2 lg:hidden" onClick={onShowModel}>
              <Box className="size-4" aria-hidden />
              Voir sur la maquette
            </Button>
            <Button className="col-span-2" disabled={disabled} onClick={onAccept}>
              <Check className="size-4" aria-hidden />
              {saving ? "Enregistrement…" : "Accepter"}
            </Button>
            <Button variant="secondary" disabled={disabled} onClick={onEdit}>
              Modifier
            </Button>
            <Button variant="secondary" disabled={disabled} onClick={onRefuse}>
              Refuser
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-2 px-1 text-sm text-ink-soft">
            <Outcome entry={entry} undone={undone} canSave={canSave} />
          </p>
        )}
      </div>
    </section>
  );
}

function Outcome({ entry, undone, canSave }: { entry: ProposalEntry; undone: boolean; canSave: boolean }) {
  if (entry.status === "refused") {
    return (
      <>
        <X className="size-4" aria-hidden />
        Refusée, rien n&apos;a changé
      </>
    );
  }
  if (entry.status !== "accepted") return "Non appliquée, le programme ou la demande a changé depuis";
  const version = entry.saved ? `version ${entry.saved.number}` : "nouvelle version";
  if (undone) return `Acceptée (${version}), puis annulée`;
  return (
    <>
      <Check className="size-4 text-good" aria-hidden />
      {entry.proposal.action.type === "move"
        ? `Acceptée, ${version} rétablie`
        : canSave
          ? `Acceptée, ${version} enregistrée`
          : "Appliquée à l'écran, sans enregistrement"}
    </>
  );
}
