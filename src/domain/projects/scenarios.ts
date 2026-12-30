import { z } from "zod";
import type { Scenario } from "./types";

/** Au-delà, la comparaison n'est plus lisible. */
export const MAX_SCENARIOS = 8;
export const FIRST_SCENARIO_NAME = "Scénario A";

export const scenarioNameSchema = z
  .string()
  .trim()
  .min(1, "Donnez un nom au scénario.")
  .max(60, "Le nom est trop long (60 caractères maximum).");

export const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase("fr") === b.trim().toLocaleLowerCase("fr");

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** Les prochains noms libres, après la dernière lettre utilisée : « Scénario B », « Scénario C »… */
export function nextScenarioNames(existing: readonly string[], count: number): string[] {
  const lastUsed = LETTERS.findLastIndex((letter) => existing.some((name) => sameName(name, `Scénario ${letter}`)));
  const start = lastUsed < 0 ? existing.length : lastUsed + 1;
  return LETTERS.map((_, i) => `Scénario ${LETTERS[(start + i) % LETTERS.length]}`)
    .filter((name) => !existing.some((other) => sameName(other, name)))
    .slice(0, count);
}

export const mainScenarioOf = <S extends Pick<Scenario, "isMain">>(scenarios: readonly S[]): S =>
  scenarios.find((s) => s.isMain) ?? scenarios[0];
