import { describeOption, firstStudy, placeProgram } from "../changes";
import { plural, type Program } from "../program";
import type { ScenarioDraft } from "../projects";
import type { Entry } from "./conversation";
import { studyItems } from "./brief-reply";

export type ProjectStart =
  | {
      ok: true;
      program: Program;
      /** Les autres implantations, à créer comme scénarios à côté du premier. */
      drafts: ScenarioDraft[];
      /** Le premier message de la conversation : ce qui a été trouvé, et ce qui a manqué. */
      welcome: Entry[];
    }
  | { ok: false; message: string };

/** Un projet qui n'a que son terrain : l'étude donne le programme, et les scénarios à comparer. */
export function startFromSite(base: Program, count = 3): ProjectStart {
  const study = firstStudy(base, count);
  if (!study.ok) return study;
  const { options: [main, ...others], program } = study;
  const items = studyItems(program, ["Scénario A"], [], { options: others });
  const lines = [
    { name: "Scénario A", title: main.title, summary: describeOption(main), pros: main.pros, cons: main.cons },
    ...items,
  ].map(({ name, title, summary, pros, cons }) => [`${name}, ${title?.toLocaleLowerCase("fr")} : ${summary}.`, ...pros.map((p) => `+ ${p}`), ...cons.map((c) => `− ${c}`)].join("\n"));
  const text = [`J'ai cherché ce que l'on peut construire sur votre terrain. ${items.length > 0 ? `${items.length + 1} scénarios sont créés, à comparer et à modifier :` : "Un scénario est créé, à modifier :"}`, ...lines, ...study.notes].join("\n\n");
  return {
    ok: true,
    program,
    drafts: items.map(({ id, name, request }) => ({ id, name, request })),
    welcome: [message(text, items.length > 0 ? ["Compare les scénarios", RULES_QUESTION] : [RULES_QUESTION])],
  };
}

/** Un programme connu et un terrain : l'application cherche où le poser, sans rien y changer. */
export function startWithProgram(program: Program): Extract<ProjectStart, { ok: true }> {
  if (!program.site) return { ok: true, program, drafts: [], welcome: [] };
  const units = plural(program.units.length, "logement");
  const placed = placeProgram(program);
  const text = placed
    ? `J'ai cherché où poser vos ${units} sur le terrain. Implantation retenue : ${placed.option.title.toLocaleLowerCase("fr")}. ${program.requirements.length > 0 ? "Elle respecte toutes vos consignes" : "Rien ne dépasse du terrain"}. Déplacez le bâtiment dans « Terrain », ou demandez-moi d'autres implantations.`
    : `Je n'ai pas trouvé d'implantation qui respecte toutes vos consignes avec ${units} sur ${plural(program.floorCount, "niveau", "niveaux")}. Le bâtiment est posé provisoirement : les écarts sont listés dans « Consignes ». Demandez une étude pour voir ce que ce terrain accepte.`;
  return { ok: true, program: placed?.program ?? program, drafts: [], welcome: [message(text, ["Étudie le terrain", RULES_QUESTION])] };
}

const RULES_QUESTION = "Quelles consignes sont respectées ?";
const message = (text: string, suggestions: string[]): Entry => ({ id: 0, kind: "message", text: text.slice(0, 10_000), suggestions, table: null, byAi: false });
