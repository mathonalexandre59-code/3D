import {
  applyInteriorSteps,
  exampleRequests,
  interpretInterior,
  interpretLocally,
  replyTo,
  replyToBrief,
  replyToVariants,
  type OpenUnit,
  type Proposal,
  type Reply,
} from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { applyChange } from "@/domain/changes";
import type { Variant } from "@/domain/design";
import type { Interior } from "@/domain/interior";
import { computeMetrics, type Program } from "@/domain/program";
import type { Scenario } from "@/domain/projects";

/*
 * Le vrai moteur de l'application, dans la page de présentation. Tout se passe dans le navigateur du
 * visiteur : les règles gratuites comprennent la phrase, le moteur calcule. L'IA n'est jamais appelée ici.
 */

export interface Option {
  id: string;
  name: string;
  title: string;
  summary: string;
  pros: string[];
  cons: string[];
  program: Program;
}
export type Answer =
  | { kind: "proposal"; proposal: Proposal; program: Program }
  | { kind: "options"; options: Option[]; notes: string[] }
  | { kind: "undo" }
  | { kind: "message"; text: string; suggestions: string[] };

const say = (text: string, suggestions: string[] = []): Answer => ({ kind: "message", text, suggestions });

const IN_THE_APP = "Cette demande porte sur un projet enregistré : elle fonctionne dans l'application, une fois connecté.";
const NOT_UNDERSTOOD =
  "Cette page ne comprend que les demandes courantes, sans IA. Dans l'application, l'IA traduit les phrases plus libres. Essayez par exemple :";

/** Ce que répond l'application à une phrase, sur le programme affiché. */
export function ask(said: string, program: Program): Answer {
  const examples = exampleRequests(computeMetrics(program)).slice(0, 3);
  const understood = interpretLocally(said, program);
  if (!understood) {
    const interior = interpretInterior(said, layoutBuilding(program).units, null);
    return interior ? say("Pour travailler dans un logement, descendez jusqu'à l'atelier de plan, juste en dessous.") : say(NOT_UNDERSTOOD, examples);
  }
  switch (understood.kind) {
    case "history":
      return understood.action === "undo" ? { kind: "undo" } : say(IN_THE_APP);
    case "scenario":
      return say(IN_THE_APP);
    case "market":
      return say("L'analyse de marché demande la commune du projet. Dans l'application, elle met votre programme face aux données publiques de cette commune, avec leurs sources et leurs dates.");
    case "interior":
    case "units":
      return say(IN_THE_APP);
    case "variants":
      return answerFrom(replyToVariants(understood, alone(program)), program);
    case "brief":
      return answerFrom(replyToBrief(understood, { program, scenarioNames: ["Scénario A"], commune: null, said }), program);
    default:
      return answerFrom(replyTo(understood, program), program);
  }
}

export type InsideAnswer =
  | { kind: "edit"; plan: Interior; text: string }
  | { kind: "variants"; variants: Variant[]; text: string }
  | { kind: "undo" }
  | { kind: "message"; text: string; suggestions: string[] };

/** Ce que répond l'application à une phrase dite dans un logement. */
export function askInside(said: string, open: OpenUnit, program: Program): InsideAnswer {
  const reply = interpretInterior(said, [], open);
  if (!reply) {
    return interpretLocally(said, program)
      ? { kind: "message", text: "Cette demande porte sur le bâtiment : essayez-la en haut de la page. Ici, on travaille dans un logement.", suggestions: [] }
      : { kind: "message", text: NOT_UNDERSTOOD, suggestions: ["Ferme la cuisine", "Ajoute des rangements", "Peins le séjour en vert"] };
  }
  switch (reply.kind) {
    case "edit":
    case "variants":
    case "undo":
    case "message":
      return reply;
    default:
      return { kind: "message", text: IN_THE_APP, suggestions: [] };
  }
}

/** Exécute la traduction, préparée d'avance, qu'une IA donne d'une demande libre. */
export function followInside(steps: string[], note: string, open: OpenUnit): InsideAnswer {
  const { plan, text, suggestions } = applyInteriorSteps({ kind: "interior", steps, note }, open);
  return plan ? { kind: "edit", plan, text } : { kind: "message", text, suggestions };
}

/** Le programme de la page, présenté comme le seul scénario d'un projet. */
function alone(program: Program) {
  const active: Scenario = {
    id: "presentation",
    name: "Scénario A",
    isMain: true,
    revision: { id: "presentation", number: 1, parentId: null, summary: "", prompt: null, createdAt: "1970-01-01T00:00:00.000Z", authorId: null, program },
  };
  return { scenarios: [active], active };
}

function answerFrom(reply: Reply, program: Program): Answer {
  switch (reply.kind) {
    case "proposal": {
      const { action } = reply.proposal;
      const result = action.type === "change" ? applyChange(program, action.request) : null;
      return result?.ok ? { kind: "proposal", proposal: reply.proposal, program: result.program } : say(result?.message ?? IN_THE_APP);
    }
    case "variants":
      return {
        kind: "options",
        notes: reply.notes,
        options: reply.items.flatMap(({ id, name, title, summary, pros, cons, request }): Option[] => {
          const result = request && applyChange(program, request);
          return result?.ok ? [{ id, name, title: title ?? name, summary, pros, cons, program: result.program }] : [];
        }),
      };
    case "navigate":
      return say(reply.text);
    case "message":
      return say(reply.text, reply.suggestions.slice(0, 3));
  }
}
