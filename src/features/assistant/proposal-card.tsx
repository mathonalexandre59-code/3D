import { clsx } from "clsx";
import { ArrowRight, Check, X } from "lucide-react";
import { Swatch } from "@/components/charts/swatch";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { comparePrograms, type ComparisonRow } from "@/domain/changes";
import {
  TYPOLOGIES,
  checkProgram,
  computeMetrics,
  formatArea,
  formatEuros,
  formatNumber,
  plural,
} from "@/domain/program";
import type { ProposalEntry } from "./use-conversation";

const FORMATS: Record<ComparisonRow["unit"], (value: number) => string> = {
  count: formatNumber,
  area: formatArea,
  euro: formatEuros,
};
const show = (row: ComparisonRow, value: number | null) => (value === null ? "–" : FORMATS[row.unit](value));

/** Une modification proposée : ce qui change, puis accepter, modifier ou refuser. */
export function ProposalCard({
  entry,
  canSave,
  disabled,
  onAccept,
  onRefuse,
  onEdit,
}: {
  entry: ProposalEntry;
  canSave: boolean;
  disabled: boolean;
  onAccept: () => void;
  onRefuse: () => void;
  onEdit: () => void;
}) {
  const { proposal, base, status, error } = entry;
  const rows = comparePrograms(base.program, proposal.program).filter((row) => row.before !== row.after);
  const known = new Set(checkProgram(computeMetrics(base.program)).map((w) => w.message));
  const newWarnings = checkProgram(computeMetrics(proposal.program)).filter((w) => !known.has(w.message));
  const total = proposal.program.units.length;
  const open = status === "pending" || status === "saving";

  return (
    <section
      aria-label="Proposition de modification"
      className={clsx("rounded-xl border bg-surface", open ? "border-line-strong shadow-float" : "border-line")}
    >
      <div className="px-4 pt-3.5 pb-3">
        <h3 className="font-semibold">{proposal.summary}</h3>
        {total === base.program.units.length && (
          <p className="mt-0.5 text-xs text-ink-muted">Toujours {plural(total, "logement")}</p>
        )}
      </div>

      {rows.length > 0 && (
        <table className="w-full border-t border-line text-sm tabular-nums">
          <caption className="sr-only">Avant et après la modification</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Donnée</th>
              <th scope="col">Avant</th>
              <th scope="col">Après</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const typology = TYPOLOGIES.find((t) => t === row.key);
              return (
                <tr key={row.key} className="border-b border-line last:border-b-0">
                  <th scope="row" className="py-2 pr-2 pl-4 text-left font-normal text-ink-soft">
                    <span className="flex items-center gap-2">
                      {typology && <Swatch typology={typology} />}
                      {row.label}
                    </span>
                  </th>
                  <td className="py-2 text-right whitespace-nowrap text-ink-muted">{show(row, row.before)}</td>
                  <td className="py-2 pr-4 pl-1.5 text-right font-semibold whitespace-nowrap">
                    <ArrowRight className="mr-1.5 inline size-3 text-ink-muted" aria-hidden />
                    {show(row, row.after)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {(proposal.notes.length > 0 || newWarnings.length > 0) && open && (
        <div className="space-y-2 border-t border-line p-3">
          {proposal.notes.map((note) => (
            <Notice key={note}>{note}</Notice>
          ))}
          {newWarnings.map(({ message }) => (
            <Notice key={message} tone="warning">
              {message}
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
            <Button className="col-span-2" disabled={disabled} onClick={onAccept}>
              <Check className="size-4" aria-hidden />
              {status === "saving" ? "Enregistrement…" : "Accepter"}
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
            {status === "accepted" && (
              <>
                <Check className="size-4 text-good" aria-hidden />
                {canSave ? `Acceptée, version ${base.number + 1} enregistrée` : "Appliquée à l'écran, sans enregistrement"}
              </>
            )}
            {status === "refused" && (
              <>
                <X className="size-4" aria-hidden />
                Refusée, rien n&apos;a changé
              </>
            )}
            {status === "replaced" && "Non appliquée, remplacée par la suite"}
          </p>
        )}
      </div>
    </section>
  );
}
