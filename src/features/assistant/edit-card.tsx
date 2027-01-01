import { Box, Map, Undo2 } from "lucide-react";
import { french } from "@/components/ui/french";
import { Notice } from "@/components/ui/notice";
import type { EditEntry } from "@/domain/assistant";
import { ComparisonRows } from "./comparison-table";

const action = "-ml-2 flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-navy transition-colors hover:bg-tint disabled:opacity-50";

/** Un changement déjà visible sur le plan : ce qu'il fait gagner ou perdre, et de quoi revenir en arrière. */
export function EditCard({
  entry: { unit, text, rows, alerts, finishes, status },
  disabled,
  onUndo,
  onShowPlan,
  onShowModel,
}: {
  entry: EditEntry;
  disabled: boolean;
  /** Présent tant que ce changement est le dernier du plan affiché. */
  onUndo?: () => void;
  onShowPlan: () => void;
  /** Le logement en 3D : une couleur ou un sol ne se jugent pas sur un plan. */
  onShowModel?: () => void;
}) {
  if (status === "undone" || status === "lost") {
    return (
      <section aria-label="Modification du plan" className="text-[13px] text-ink-muted">
        <p className="line-clamp-1">{french(text)}</p>
        <p>{status === "undone" ? "Annulé" : "Non enregistré"}</p>
      </section>
    );
  }
  return (
    <section aria-label="Modification du plan">
      <p className="break-words whitespace-pre-line">{french(text)}</p>
      {rows.length > 0 && (
        <div className="mt-2 rounded-xl border border-line">
          <ComparisonRows caption={`Surface des pièces du logement ${unit}, avant et après`} rows={rows.map((row) => ({ ...row, key: row.label, unit: "area" }))} />
        </div>
      )}
      {alerts.length > 0 && (
        <Notice tone="warning" className="mt-2 text-[13px]">
          {alerts.length === 1 ? (
            french(alerts[0])
          ) : (
            <ul className="space-y-1">
              {alerts.map((message) => (
                <li key={message}>{french(message)}</li>
              ))}
            </ul>
          )}
        </Notice>
      )}
      {onUndo && (
        <div className="mt-1 flex flex-wrap gap-x-3">
          <button type="button" disabled={disabled} onClick={onUndo} aria-label="Annuler ce changement" className={action}>
            <Undo2 className="size-4" aria-hidden />
            Annuler
          </button>
          {finishes && onShowModel ? (
            <button type="button" onClick={onShowModel} className={action}>
              <Box className="size-4" aria-hidden />
              Voir en 3D
            </button>
          ) : (
            // Sur grand écran, le plan est déjà visible à côté.
            <button type="button" onClick={onShowPlan} className={`${action} lg:hidden`}>
              <Map className="size-4" aria-hidden />
              Voir sur le plan
            </button>
          )}
        </div>
      )}
    </section>
  );
}
