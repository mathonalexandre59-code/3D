import "server-only";
import { applyInteriorSteps, describeOpenUnit, interpretUnitSteps, NOTHING_POINTED, replyTo, replyToBrief, replyToMarket, type BriefLines, type Interpretation, type OpenUnit } from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { applyChange } from "@/domain/changes";
import { interiorOf, roomsOf } from "@/domain/interior";
import { computeMetrics, TYPOLOGIES } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { sameArea } from "@/domain/site";
import type { AiConfig } from "./config";
import { interpretWithAi, type AiFailure } from "./interpret";
import type { UsageStore } from "./usage";

export interface AiCheck {
  text: string;
  /** Vrai si la réponse est celle que l'on attendait. */
  ok: boolean;
  /** Ce que l'assistant aurait répondu dans la conversation. */
  answer: string;
  seconds: number;
  costUsd: number;
}
export type AiTestResult = { ok: true; checks: AiCheck[] } | { ok: false; reason: AiFailure; detail?: string };

type Judge = (interpretation: Interpretation) => { ok: boolean; answer: string };

/** De vraies demandes, sur la Résidence Horizon : rien ne vient des projets de l'utilisateur. */
export function testCases(): { program: ReturnType<typeof programFromBrief>; openUnit: string; cases: { text: string; judge: Judge }[] } {
  const program = programFromBrief(HORIZON_BRIEF);
  const layout = layoutBuilding(program);
  const { shell, plan } = interiorOf(program, layout.units.find((u) => u.typology === "T3")!.unitId, layout)!;
  const open: OpenUnit = { saved: { shell, plan }, design: program.design, shell, plan, rooms: roomsOf(plan, shell), roomId: null };

  const studyReply = (lines: BriefLines) => replyToBrief(lines, { program, scenarioNames: ["Scénario A"], commune: null, said: "" });
  /** La réponse telle que l'application l'écrirait. Les commandes n'ont pas de réponse ici. */
  const answerTo = (interpretation: Interpretation): string => {
    if (interpretation.kind === "interior") return applyInteriorSteps(interpretation, open).text;
    if (interpretation.kind === "history" || interpretation.kind === "scenario" || interpretation.kind === "variants") return "Demande comprise autrement.";
    const reply =
      interpretation.kind === "market"
        ? replyToMarket(interpretation, null, program)
        : interpretation.kind === "brief"
          ? studyReply(interpretation)
          : interpretation.kind === "units"
            ? replyTo(interpretUnitSteps(interpretation.steps, program, NOTHING_POINTED), program)
            : replyTo(interpretation, program);
    if (reply.kind === "variants") return reply.items.map((i) => `${i.title} : ${i.summary}`).join(" ; ");
    return reply.kind === "proposal" ? reply.proposal.summary : reply.kind === "message" ? reply.text : "";
  };
  const judge =
    (expected: (interpretation: Interpretation) => boolean): Judge =>
    (interpretation) => ({ ok: expected(interpretation), answer: answerTo(interpretation) });

  const before = computeMetrics(program);
  /** Le nombre total de pièces : à nombre de logements égal, il dit si le programme est plus familial. */
  const roomCount = ({ byTypology }: typeof before) => TYPOLOGIES.reduce((sum, t, i) => sum + byTypology[t].count * (i + 1), 0);
  return {
    program,
    openUnit: describeOpenUnit(open),
    cases: [
      {
        text: "On attend surtout des familles nombreuses : adapte la répartition, sans construire plus de logements",
        judge: judge((i) => {
          if (i.kind !== "change") return false;
          const result = applyChange(program, i.request);
          if (!result.ok) return false;
          const after = computeMetrics(result.program);
          return after.totalUnits === before.totalUnits && roomCount(after) > roomCount(before);
        }),
      },
      {
        text: "Ça fait combien de mètres carrés à louer, tout compris ?",
        judge: judge((i) => i.kind === "question" && i.queries.some((q) => q.topic === "habitable_area" || q.topic === "summary")),
      },
      {
        text: "Rends le salon plus chaleureux",
        judge: judge((i) => i.kind === "interior" && applyInteriorSteps(i, open).plan !== null),
      },
      {
        // La bonne réponse renvoie aux données publiques : l'IA n'écrit aucun chiffre.
        text: "À combien pourrait-on louer ces appartements dans le quartier ?",
        judge: judge((i) => i.kind === "market" && i.topics.includes("rents")),
      },
      {
        // La lecture gratuite doit tout retrouver : la surface, la règle de hauteur et l'étude.
        text: "On nous propose une parcelle de deux mille cinq cents mètres carrés où on ne pourra pas dépasser trois étages au-dessus du rez-de-chaussée. Montre-nous ce qu'on pourrait y mettre",
        judge: judge((i) => {
          if (i.kind !== "brief") return false;
          const [first] = [studyReply(i)].flatMap((r) => (r.kind === "variants" ? r.items : []));
          const result = first?.request && applyChange(program, first.request);
          return Boolean(result?.ok && result.program.site && sameArea(result.program.site, 2500) && result.program.requirements.some((r) => r.subject === "floors" && r.max === 4));
        }),
      },
    ],
  };
}

/** Pose les questions d'essai à OpenAI. Elles sont comptées dans la consommation, comme les autres. */
export async function runAiTest(services: { config: AiConfig; usage: UsageStore }, projectId: string): Promise<AiTestResult> {
  const { program, openUnit, cases } = testCases();
  const run = async ({ text, judge }: (typeof cases)[number]) => {
    const start = performance.now();
    const result = await interpretWithAi(services, { projectId, program, openUnit, text, history: [] });
    const seconds = (performance.now() - start) / 1000;
    if (result.ok) return { result, check: { text, ...judge(result.interpretation), seconds, costUsd: result.usage.costUsd } };
    return { result, check: { text, ok: false, answer: "Réponse inutilisable.", seconds, costUsd: 0 } };
  };
  // La première demande dit si la clé fonctionne, et met les consignes en mémoire pour les suivantes.
  const outcomes = [await run(cases[0])];
  const failed = () => outcomes.map((o) => o.result).find((r) => !r.ok && r.reason !== "unusable_answer");
  if (!failed()) outcomes.push(...(await Promise.all(cases.slice(1).map(run))));
  const failure = failed();
  if (failure && !failure.ok) return failure;
  return { ok: true, checks: outcomes.map((o) => o.check) };
}
