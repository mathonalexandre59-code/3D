import { describeOption, firstStudy } from "../changes";
import type { Program } from "../program";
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
    welcome: [
      {
        id: 0,
        kind: "message",
        text: text.slice(0, 10_000),
        suggestions: items.length > 0 ? ["Compare les scénarios", "Quelles consignes sont respectées ?"] : ["Quelles consignes sont respectées ?"],
        table: null,
        byAi: false,
      },
    ],
  };
}
