import { ChevronRight, CircleCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { plural, type RuleWarning } from "@/domain/program";
import type { RequirementCheck } from "@/domain/requirements";
import { ProgramAlerts } from "../design/program-alerts";
import type { ProgramAlert } from "@/domain/design";

/** Tous les contrôles au même endroit : le programme, les consignes, puis les plans des logements. */
export function ChecksSummary({ warnings, checks, alerts, onOpenRequirements, onOpenUnit, onOpenRules }: {
  warnings: RuleWarning[];
  /** Vide si le projet n'a ni terrain ni consigne. */
  checks: RequirementCheck[];
  alerts: ProgramAlert[];
  onOpenRequirements: () => void;
  onOpenUnit: (unitId: string) => void;
  /** `null` quand on regarde autre chose que le programme actuel. */
  onOpenRules: (() => void) | null;
}) {
  const broken = checks.filter((c) => c.state === "broken").length;
  const unknown = checks.filter((c) => c.state === "unknown").length;
  const met = checks.length - broken - unknown;
  const rules = [
    broken > 0 ? plural(broken, "consigne non respectée", "consignes non respectées") : met > 0 ? plural(met, "consigne respectée", "consignes respectées") : "",
    unknown > 0 ? `${unknown} à vérifier` : "",
  ].filter(Boolean).join(", ");
  return (
    <section aria-label="Contrôles" className="border-b border-line px-5 py-4">
      <h3 className="mb-1.5 text-sm font-semibold">Contrôles</h3>
      <ul className="-mx-2 text-sm">
        {warnings.length === 0 ? (
          <Line isGood>Programme cohérent</Line>
        ) : (
          warnings.map((w) => <Line key={w.message}>{w.message}</Line>)
        )}
        <li>
          <button type="button" onClick={onOpenRequirements} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-canvas">
            <State isGood={broken === 0} isEmpty={checks.length === 0} />
            <span className="min-w-0 flex-1">{checks.length === 0 ? "Aucune consigne à respecter" : rules}</span>
            <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
          </button>
        </li>
        {alerts.length === 0 && <Line isGood>Aucune alerte dans les logements</Line>}
      </ul>
      {alerts.length > 0 && <ProgramAlerts alerts={alerts} onOpenUnit={onOpenUnit} />}
      <p className="mt-2 text-xs leading-relaxed text-ink-muted">
        Contrôle informatique : il ne vaut jamais conformité, ni avis d&apos;architecte.{" "}
        {onOpenRules && (
          <button type="button" onClick={onOpenRules} className="font-semibold text-navy underline-offset-4 hover:underline">
            Règles du projet
          </button>
        )}
      </p>
    </section>
  );
}

function State({ isGood, isEmpty = false }: { isGood: boolean; isEmpty?: boolean }) {
  if (isEmpty) return <span className="mx-0.5 size-3 shrink-0 rounded-full border-2 border-line-strong" aria-hidden />;
  return isGood ? <CircleCheck className="size-4 shrink-0 text-good" aria-hidden /> : <TriangleAlert className="size-4 shrink-0 text-[#b7791f]" aria-hidden />;
}

function Line({ isGood = false, children }: { isGood?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 px-2 py-1.5">
      <span className="mt-0.5">
        <State isGood={isGood} />
      </span>
      <span>{children}</span>
    </li>
  );
}
