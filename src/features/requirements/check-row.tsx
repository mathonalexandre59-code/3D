import { clsx } from "clsx";
import { CircleCheck, CircleHelp, OctagonX, TriangleAlert } from "lucide-react";
import { isBuiltIn, type RequirementCheck } from "@/domain/requirements";

/** L'état d'une consigne. Le texte dit toujours la même chose que la couleur. */
export function stateOf({ state, requirement }: RequirementCheck) {
  if (state === "met") return { icon: CircleCheck, className: "text-good", label: "Respectée" };
  if (state === "unknown") return { icon: CircleHelp, className: "text-ink-muted", label: "À vérifier" };
  return requirement.level === "required"
    ? { icon: OctagonX, className: "text-danger", label: "Non respectée" }
    : { icon: TriangleAlert, className: "text-[#b7791f]", label: "Écart" };
}

export function StateIcon({ check, className }: { check: RequirementCheck; className?: string }) {
  const { icon: Icon, className: color, label } = stateOf(check);
  return (
    <>
      <Icon className={clsx("size-4 shrink-0", color, className)} aria-hidden />
      <span className="sr-only">{label} : </span>
    </>
  );
}

/** Une consigne et sa mesure, sur deux lignes : dans un panneau étroit. */
export function CheckLine({ check }: { check: RequirementCheck }) {
  return (
    <li className="flex gap-2 py-1.5 text-sm">
      <StateIcon check={check} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="flex justify-between gap-3">
          <span className="min-w-0">{check.requirement.subject === "note" && !isBuiltIn(check.requirement) ? check.expected : check.label}</span>
          <span className={clsx("shrink-0 text-right tabular-nums", check.state === "broken" ? "font-semibold" : "text-ink-soft")}>{check.actual}</span>
        </span>
        {(check.requirement.subject !== "note" || isBuiltIn(check.requirement)) && <span className="block text-xs text-ink-muted">Demandé : {check.expected}</span>}
      </span>
    </li>
  );
}
