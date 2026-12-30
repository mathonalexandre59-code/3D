import "server-only";
import { storageMode } from "../config";

export interface AiConfig {
  apiKey: string;
  baseUrl: string;
  /** Dépense maximale par organisation et par mois civil (UTC), en dollars. */
  monthlyBudgetUsd: number;
}

export const DEFAULT_MONTHLY_BUDGET_USD = 5;
/** Protège d'une boucle ou d'un abus : une conversation normale en est loin. */
export const MAX_CALLS_PER_MINUTE = 10;

/**
 * Réglages de l'IA, ou `null` si elle n'est pas activée.
 *
 * Elle est toujours coupée en mode démonstration : sans base de données, on ne peut
 * ni savoir qui l'utilise, ni compter les dépenses, donc ni les plafonner.
 */
export function aiConfig(): AiConfig | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey || storageMode() === "demo") return null;
  const budget = Number(process.env.AI_MONTHLY_BUDGET_USD?.trim().replace(",", ".") || DEFAULT_MONTHLY_BUDGET_USD);
  if (!Number.isFinite(budget) || budget < 0) {
    console.error("[ia] AI_MONTHLY_BUDGET_USD doit être un nombre positif : l'IA est coupée.");
    return null;
  }
  return {
    apiKey,
    baseUrl: process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1",
    monthlyBudgetUsd: budget,
  };
}
