import type { BuildingLayout } from "../building";
import { emptyPlan, fitPlan, savedPlanOf, shellFor, unitShell } from "../interior";
import type { Program } from "../program";
import { analyse, type Finding } from "./analyse";
import type { Level } from "./settings";

/** Une règle qui se déclenche dans plusieurs logements du programme. */
export interface ProgramAlert {
  rule: Finding["rule"];
  level: Level;
  units: { unitId: string; label: string; typology: string; message: string }[];
}

/**
 * Le moteur de contraintes sur tout le programme, pour le tableau de bord. Les logements identiques
 * ne sont analysés qu'une fois, et le mobilier est laissé de côté : il se vérifie dans le logement.
 */
export function scanProgram(program: Program, layout: BuildingLayout): ProgramAlert[] {
  const known = new Map<string, Finding[]>();
  const alerts = new Map<string, ProgramAlert>();
  for (const unit of layout.units) {
    const saved = savedPlanOf(program.plans, unit.unitId);
    const shell = shellFor(unitShell(layout, unit), saved);
    const key = saved ? unit.unitId : JSON.stringify([shell.typology, shell.envelope, shell.area, shell.width, shell.depth, shell.flipped, shell.openings]);
    let findings = known.get(key);
    if (!findings) {
      const plan = saved ? fitPlan(saved, shell) : emptyPlan(shell);
      findings = analyse({ shell, plan }, program.design, null, true).filter((f) => f.level !== "info");
      known.set(key, findings);
    }
    const seen = new Set<string>();
    for (const { rule, level, message } of findings) {
      const id = `${level}:${rule}`;
      const alert = alerts.get(id) ?? { rule, level, units: [] };
      alerts.set(id, alert);
      if (seen.has(id)) continue;
      seen.add(id);
      alert.units.push({ unitId: unit.unitId, label: unit.label, typology: unit.typology, message });
    }
  }
  return [...alerts.values()].sort((a, b) => Number(b.level === "blocking") - Number(a.level === "blocking") || b.units.length - a.units.length);
}
