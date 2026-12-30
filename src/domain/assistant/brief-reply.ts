import { operationsFrom, readBrief } from "../brief";
import { applyChange, buildOption, describeChange, describeOption, studySite, workingAssumptions, type ChangeRequest, type Study } from "../changes";
import { namesCommune, type Commune } from "../market";
import { computeMetrics, type Program } from "../program";
import { MAX_SCENARIOS, nextScenarioNames } from "../projects";
import { describeExpected, requirementLabel, type Requirement } from "../requirements";
import { latitudeOf } from "../site";
import type { BriefLines } from "./interpretation";
import { buildProposal } from "./proposal";
import { message, type Reply, type VariantItem } from "./reply";

export interface BriefContext {
  program: Program;
  /** Les noms des scénarios existants. */
  scenarioNames: readonly string[];
  commune: Commune | null;
  /** Ce que l'utilisateur a écrit, gardé comme origine de chaque consigne. */
  said: string;
}

/** « 4 niveaux (R+3) au plus » : assez court pour une liste. */
const describeAssumption = (r: Requirement) => `${requirementLabel(r).toLocaleLowerCase("fr")} ${describeExpected(r)}`;
const TOO_MANY = `Ce projet compte déjà ${MAX_SCENARIOS} scénarios, le maximum. Supprimez-en un dans l'écran « Scénarios » avant d'en créer un autre.`;

/** Enregistre le terrain et les consignes, ou lance l'étude. Rien n'est appliqué sans validation. */
export function replyToBrief({ lines, note }: BriefLines, { program, scenarioNames, commune, said }: BriefContext): Reply {
  const { readings, unread } = readBrief(lines.join("\n\n"), { source: { kind: "chat" } });
  const found = readings.map(({ found }) =>
    found.kind === "requirement" ? { ...found, requirement: { ...found.requirement, source: { ...found.requirement.source, quote: said.trim().slice(0, 400) } } } : found,
  );
  const { operations, notes } = operationsFrom(found, program, commune && latitudeOf(commune.department.code));
  const study = found.findLast((f) => f.kind === "study");
  if (study) {
    // Sans règle, l'étude collerait les bâtiments aux voisins : des hypothèses affichées valent mieux.
    const given = operations.findLast((o) => o.action === "set_requirements")?.requirements ?? program.requirements;
    const assumed = workingAssumptions(given);
    if (assumed.length > 0) {
      operations.splice(0, operations.length, ...operations.filter((o) => o.action !== "set_requirements"), { action: "set_requirements", requirements: [...given, ...assumed] });
      notes.push(`Règles non données, remplacées par des hypothèses de travail : ${assumed.map(describeAssumption).join(", ")}. Elles ne viennent pas du PLU : corrigez-les dans « Consignes ».`);
    }
  }
  if (note) notes.unshift(note);
  notes.push(...unread.map((u) => `${u.isPartial ? "Lu en partie, un chiffre n'a pas été reconnu" : "Non pris en compte"} : « ${u.text.slice(0, 200)} ».`));
  const place = found.findLast((f) => f.kind === "place")?.name;
  if (place && !(commune && namesCommune(place, commune))) {
    notes.push(`${place} : choisissez la commune du projet dans « Marché » pour disposer de ses données et de la course du soleil à cet endroit.`);
  }

  const request: ChangeRequest = { operations, preserveTotalUnits: false };
  const start = operations.length > 0 ? applyChange(program, request) : null;
  if (!study) {
    if (!start) return message(notes[0] ?? "C'est déjà le cas : rien à changer.");
    if (!start.ok) return message(start.message);
    return { kind: "proposal", proposal: buildProposal({ type: "change", request }, describeChange(program, start.program), program, start.program, [...notes, ...start.notes].slice(0, 20)) };
  }

  // « C'est déjà le cas » n'empêche pas d'étudier le terrain.
  const base = start?.ok ? start.program : program;
  if (start && !start.ok && start.code !== "no_change") return message(start.message);
  if (!base.site) {
    return message("Pour étudier ce que l'on peut construire, j'ai besoin du terrain. Donnez sa surface ou ses dimensions, ou dessinez-le dans l'écran « Terrain ».", [
      "Je dispose d'un terrain de 2 500 m². Propose-moi trois implantations",
    ]);
  }
  const free = MAX_SCENARIOS - scenarioNames.length;
  if (free <= 0) return message(TOO_MANY, ["Compare les scénarios"]);
  const result = studySite(base, Math.min(study.count, free));
  if (result.options.length === 0) return message([...result.notes, ...notes].join("\n"));
  const items = studyItems(program, scenarioNames, start?.ok ? operations : [], result);
  return { kind: "variants", items, notes: [...notes, ...result.notes].slice(0, 10) };
}

/** Les solutions d'une étude, prêtes à devenir des scénarios. */
export function studyItems(program: Program, scenarioNames: readonly string[], before: ChangeRequest["operations"], { options }: Pick<Study, "options">): VariantItem[] {
  const names = nextScenarioNames([...scenarioNames], options.length);
  return options.flatMap((option): VariantItem[] => {
    const request: ChangeRequest = { operations: [...before, buildOption(option)], preserveTotalUnits: false };
    const result = applyChange(program, request);
    if (!result.ok) return [];
    const metrics = computeMetrics(result.program);
    return [
      {
        id: crypto.randomUUID(),
        name: names[options.indexOf(option)],
        title: option.title,
        request,
        summary: describeOption(option),
        totalUnits: metrics.totalUnits,
        habitableArea: metrics.habitableArea,
        pros: option.pros,
        cons: option.cons,
      },
    ];
  });
}
