"use client";

import { ChevronRight } from "lucide-react";
import { ruleTitle, type ProgramAlert } from "@/domain/design";
import { plural } from "@/domain/program";
import { LevelIcon } from "./level-icon";

const SHOWN = 24;

/** Les alertes de conception de tout le programme, dans la synthèse. Un clic ouvre le logement concerné. */
export function ProgramAlerts({ alerts, onOpenUnit }: { alerts: ProgramAlert[]; onOpenUnit: (unitId: string) => void }) {
  return (
    <ul className="-mx-2">
      {alerts.map(({ rule, level, units }) => (
        <li key={`${level}-${rule}`}>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-canvas [&::-webkit-details-marker]:hidden">
              <LevelIcon level={level} />
              <span className="min-w-0 flex-1">{ruleTitle(rule)}</span>
              <span className="shrink-0 text-ink-muted tabular-nums">{plural(units.length, "logement")}</span>
              <ChevronRight className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-90" aria-hidden />
            </summary>
            <div className="flex flex-wrap gap-1.5 px-2 pt-1 pb-3">
              {units.slice(0, SHOWN).map(({ unitId, label, typology, message }) => (
                <button
                  key={unitId}
                  type="button"
                  title={message}
                  onClick={() => onOpenUnit(unitId)}
                  className="rounded-md border border-line px-2 py-1 text-xs font-medium tabular-nums hover:bg-tint"
                >
                  {label} <span className="text-ink-muted">{typology}</span>
                </button>
              ))}
              {units.length > SHOWN && <span className="px-1 py-1 text-xs text-ink-muted">et {units.length - SHOWN} autres</span>}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
