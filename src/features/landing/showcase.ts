import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { heightOf } from "@/domain/building";
import { computeMetrics, type ByTypology, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { findRequirement, measureProgram } from "@/domain/requirements";
import { ask, type Option } from "./engine";
import { LAND_REQUEST, LIMIT_REQUEST, REFUSED_REQUEST } from "./phrases";

/*
 * Ce que montre la page de présentation : de vraies réponses du moteur à de vraies phrases, jamais un
 * chiffre recopié. L'étude du terrain prend près d'une seconde : elle n'est faite qu'une fois par version du site.
 */

export interface LandOption extends Omit<Option, "id"> {
  units: number;
  /** Surface du terrain, en m². */
  land: number;
  spaces: number;
  /** Part d'espaces verts, entre 0 et 1. */
  green: number;
  floors: number;
  mix: ByTypology<number>;
}
export interface Showcase {
  options: LandOption[];
  /** Les hypothèses annoncées par l'étude. */
  notes: string[];
  refusal: { text: string; height: number; refused: number; limit: number };
}

function compute(): Showcase {
  const study = ask(LAND_REQUEST, numbered(programFromBrief(HORIZON_BRIEF)));
  if (study.kind !== "options" || study.options.length === 0) throw new Error("L'étude du terrain n'a rien donné.");
  const options = study.options.map(({ name, title, summary, pros, cons, program }): LandOption => {
    const { site } = measureProgram(program);
    const { totalUnits, byTypology } = computeMetrics(program);
    return {
      name, title, summary, pros, cons, program,
      units: totalUnits,
      land: site!.area,
      spaces: site!.spaces,
      green: site!.green / site!.area,
      floors: program.floorCount,
      mix: Object.fromEntries(Object.entries(byTypology).map(([t, m]) => [t, m.count])) as ByTypology<number>,
    };
  });
  return { options, notes: study.notes, refusal: refuse(options[0].program) };
}

/** Une hauteur maximale, puis un étage de trop : le moteur refuse, et dit pourquoi. */
function refuse(program: Program): Showcase["refusal"] {
  const limited = ask(LIMIT_REQUEST, program);
  if (limited.kind !== "proposal") throw new Error("La hauteur maximale n'a pas été comprise.");
  const answer = ask(REFUSED_REQUEST, limited.program);
  if (answer.kind !== "message") throw new Error("L'étage de trop aurait dû être refusé.");
  return {
    text: answer.text,
    height: heightOf(program.floorCount),
    refused: heightOf(program.floorCount + 1),
    limit: findRequirement(limited.program.requirements, "height")!.max!,
  };
}

/** Des identifiants courts et stables : le programme voyage dans la page. */
function numbered(program: Program): Program {
  return { ...program, units: program.units.map((unit, i) => ({ ...unit, id: `u${i + 1}` })) };
}

const version = process.env.VERCEL_GIT_COMMIT_SHA;
/** En ligne, le résultat est gardé d'une visite à l'autre, et refait à chaque nouvelle version du site. */
const stored = version ? unstable_cache(async () => compute(), ["presentation", version]) : null;
let kept: Showcase | undefined;
export const showcase = cache(async (): Promise<Showcase> => (stored ? stored() : (kept ??= compute())));
