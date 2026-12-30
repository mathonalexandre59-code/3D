import "server-only";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { localDataDirectory, storageMode } from "../config";
import { createSupabaseClient } from "../supabase";
import type { Usage } from "./openai";

export interface UsageStatus {
  /** Depuis le début du mois (UTC), pour l'organisation. */
  monthCalls: number;
  monthCostUsd: number;
  /** Appels de l'utilisateur dans la dernière minute. */
  recentCalls: number;
  /** L'utilisateur a-t-il le droit de modifier le projet, donc d'utiliser l'IA ? */
  allowed: boolean;
}

/** Suivi de la consommation : ce qui permet de plafonner les dépenses. */
export interface UsageStore {
  /** Pour l'organisation du projet, ou pour toutes celles de l'utilisateur. */
  status(projectId?: string): Promise<UsageStatus>;
  record(projectId: string, usage: Usage): Promise<void>;
}

const statusSchema = z.object({
  month_calls: z.number(),
  month_cost_usd: z.number(),
  recent_calls: z.number(),
  allowed: z.boolean(),
});

export class SupabaseUsageStore implements UsageStore {
  constructor(private readonly client: SupabaseClient) {}

  async status(projectId?: string) {
    const { data, error } = await this.client.rpc("ai_usage_status", { p_project_id: projectId ?? null });
    if (error) throw error;
    const s = statusSchema.parse(data);
    return {
      monthCalls: s.month_calls,
      monthCostUsd: s.month_cost_usd,
      recentCalls: s.recent_calls,
      allowed: s.allowed,
    };
  }

  async record(projectId: string, usage: Usage) {
    const { error } = await this.client.rpc("record_ai_usage", {
      p_project_id: projectId,
      p_model: usage.model,
      p_input_tokens: usage.inputTokens,
      p_cached_input_tokens: usage.cachedInputTokens,
      p_output_tokens: usage.outputTokens,
      p_cost_usd: usage.costUsd,
    });
    if (error) throw error;
  }
}

const lineSchema = z.object({ at: z.string(), costUsd: z.number() });

/** Développement sans Supabase : une ligne par appel dans `.data/ai-usage.jsonl`. */
export class LocalUsageStore implements UsageStore {
  constructor(private readonly file: string) {}

  async status() {
    const content = await readFile(this.file, "utf8").catch(() => "");
    const calls = content
      .split("\n")
      .filter(Boolean)
      .map((line) => lineSchema.parse(JSON.parse(line)));
    const now = new Date().toISOString();
    const minuteAgo = new Date(Date.now() - 60_000).toISOString();
    const month = calls.filter((c) => c.at.slice(0, 7) === now.slice(0, 7));
    return {
      monthCalls: month.length,
      monthCostUsd: month.reduce((sum, c) => sum + c.costUsd, 0),
      recentCalls: calls.filter((c) => c.at > minuteAgo).length,
      allowed: true,
    };
  }

  async record(projectId: string, usage: Usage) {
    await mkdir(path.dirname(this.file), { recursive: true });
    await appendFile(this.file, `${JSON.stringify({ at: new Date().toISOString(), projectId, ...usage })}\n`);
  }
}

export async function usageStore(): Promise<UsageStore> {
  return storageMode() === "supabase"
    ? new SupabaseUsageStore(await createSupabaseClient())
    : new LocalUsageStore(path.join(localDataDirectory(), "ai-usage.jsonl"));
}
