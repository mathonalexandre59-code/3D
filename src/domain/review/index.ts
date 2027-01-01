import { layoutBuilding, type BuildingLayout } from "../building";
import { ruleTitle, scanProgram, type ProgramAlert } from "../design";
import { checkProgram, computeMetrics, formatNumber, plural, type Program, type RuleWarning } from "../program";
import { checkRequirements, isBuiltIn, measureProgram, type RequirementCheck } from "../requirements";

/** Tout ce que l'application sait contrôler sur un programme, réuni au même endroit. */
export interface ProgramReview {
  /** Cohérence des données : répartition, surfaces, budget, forme du bâtiment. */
  warnings: RuleWarning[];
  /** Les consignes, face à ce qui est mesuré. Vide sans terrain ni consigne. */
  checks: RequirementCheck[];
  /** Les règles de conception qui se déclenchent dans des logements. */
  alerts: ProgramAlert[];
  /** Ce qui mérite un regard. Zéro ne veut pas dire « conforme » : rien d'autre n'a été vérifié. */
  points: number;
}

/** Au-delà, la maquette signale une forme peu crédible. C'est un repère de lecture, pas une règle de construction. */
const LONG_FACADE = 120;

/** Trois cents logements sur trois niveaux donnent une barre d'un kilomètre : autant le dire. */
function checkShape({ buildings }: BuildingLayout): RuleWarning[] {
  const longest = Math.max(0, ...buildings.map((b) => b.width));
  return longest <= LONG_FACADE
    ? []
    : [
        {
          ruleId: "long-facade",
          category: "coherence",
          message: `${buildings.length > 1 ? "Un bâtiment s'étire" : "Le bâtiment s'étire"} sur ${formatNumber(Math.round(longest))} m d'un seul tenant. Ajoutez des niveaux, ou étudiez plusieurs bâtiments sur un terrain.`,
        },
      ];
}

/** La cohérence du programme et de sa forme. */
export const checkCoherence = (program: Program, layout: BuildingLayout = layoutBuilding(program)): RuleWarning[] => [
  ...checkProgram(computeMetrics(program)),
  ...checkShape(layout),
];

/** Les mêmes contrôles pour la maquette, le panneau de détail et l'assistant : ils ne peuvent pas se contredire. */
export function reviewProgram(program: Program, layout: BuildingLayout = layoutBuilding(program)): ProgramReview {
  const warnings = checkCoherence(program, layout);
  const checks = program.site || program.requirements.length > 0 ? checkRequirements(measureProgram(program)) : [];
  const alerts = scanProgram(program, layout);
  return { warnings, checks, alerts, points: warnings.length + checks.filter((c) => c.state === "broken").length + alerts.length };
}

/** Une consigne en une ligne : « Hauteur : 15,5 m, pour 12 m au plus ». */
export const describeCheck = (c: RequirementCheck) =>
  c.requirement.subject === "note" && !isBuiltIn(c.requirement) ? c.requirement.text : `${c.label} : ${c.actual}, pour ${c.expected}`;

const SHOWN_UNITS = 6;

/** « Quels sont les points de vigilance ? » : ce qui est à revoir, puis ce qui n'a pas pu être contrôlé. */
export function describeReview(program: Program): string {
  const { warnings, checks, alerts, points } = reviewProgram(program);
  const metrics = computeMetrics(program);
  const unknown = checks.filter((c) => c.state === "unknown").length;
  const missing = [
    !program.site && "le terrain",
    program.requirements.length === 0 && "les consignes et les règles du PLU",
    metrics.pricePerSqm === null && "le prix au m²",
    metrics.budget === null && "le budget",
  ].filter((v) => v !== false);
  const units = (alert: ProgramAlert) => {
    const shown = alert.units.slice(0, SHOWN_UNITS).map((u) => u.label).join(", ");
    return alert.units.length > SHOWN_UNITS ? `${shown}…` : shown;
  };
  return [
    points === 0 ? "Aucune incohérence détectée dans ce qui est renseigné." : points === 1 ? "Un point de vigilance :" : `${points} points de vigilance :`,
    ...warnings.map((w) => `• ${w.message}`),
    ...checks.filter((c) => c.state === "broken").map((c) => `• Consigne non respectée. ${describeCheck(c)}`),
    ...alerts.map((a) => `• ${ruleTitle(a.rule)} : ${plural(a.units.length, "logement")} à revoir (${units(a)})`),
    ...(unknown > 0 ? [`À vérifier par vous : ${plural(unknown, "consigne")}, dans « Consignes ».`] : []),
    ...(missing.length > 0 ? [`Non renseigné, donc non contrôlé : ${missing.join(", ")}.`] : []),
    "Ces contrôles portent sur la cohérence des données saisies. Ils ne remplacent pas l'avis d'un professionnel sur la réglementation.",
  ].join("\n");
}
