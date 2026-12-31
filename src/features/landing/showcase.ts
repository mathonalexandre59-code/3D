import "server-only";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { heightOf } from "@/domain/building";
import { smallNeeds, type SmallNeeds } from "@/domain/market";
import { computeMetrics, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { findRequirement } from "@/domain/requirements";
import { loadFrance } from "@/server/market/files";
import { ask, type Option } from "./engine";
import { LAND_REQUEST, LIMIT_REQUEST, REFUSED_REQUEST } from "./phrases";

/*
 * Ce que montre la page de présentation : de vraies réponses du moteur à de vraies phrases, jamais un
 * chiffre recopié. L'étude du terrain prend près d'une seconde : elle n'est faite qu'une fois par version du site.
 */

export interface LandOption extends Pick<Option, "name" | "title" | "pros" | "program"> {
  units: number;
  floors: number;
}
export interface Showcase {
  options: LandOption[];
  /** Les hypothèses annoncées par l'étude. */
  notes: string[];
  /** Hauteurs, en mètres : celle du projet, celle avec un étage de trop, et la limite donnée. */
  limits: { height: number; refused: number; limit: number };
  france: SmallNeeds;
}

async function compute(): Promise<Showcase> {
  const study = ask(LAND_REQUEST, numbered(programFromBrief(HORIZON_BRIEF)));
  if (study.kind !== "options" || study.options.length === 0) throw new Error("L'étude du terrain n'a rien donné.");
  const options = study.options.map(({ name, title, pros, program }): LandOption => ({
    name, title, pros, program,
    units: computeMetrics(program).totalUnits,
    floors: program.floorCount,
  }));
  return { options, notes: study.notes, limits: refuse(options[0].program), france: smallNeeds(await loadFrance()) };
}

/** Une hauteur maximale, puis un étage de trop : le moteur doit refuser. */
function refuse(program: Program): Showcase["limits"] {
  const limited = ask(LIMIT_REQUEST, program);
  if (limited.kind !== "proposal") throw new Error("La hauteur maximale n'a pas été comprise.");
  const answer = ask(REFUSED_REQUEST, limited.program);
  if (answer.kind !== "message" || !answer.text.includes("ne respecterait plus votre consigne")) throw new Error("L'étage de trop aurait dû être refusé.");
  return {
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
const stored = version ? unstable_cache(compute, ["presentation", version]) : null;
let kept: Promise<Showcase> | undefined;
export const showcase = cache((): Promise<Showcase> => (stored ? stored() : (kept ??= compute())));
