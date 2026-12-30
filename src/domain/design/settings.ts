import { z } from "zod";

/*
 * Les réglages de conception d'un projet : quelles règles s'appliquent, avec quel niveau et quel
 * seuil. Ils sont enregistrés dans le programme, donc dans chaque version : on sait toujours avec
 * quelles règles un plan a été vérifié. Ce fichier ne dépend de rien d'autre que de zod.
 */

/** blocking : l'enregistrement est refusé · warning : à vérifier · info : à savoir. */
export const LEVELS = ["blocking", "warning", "info"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABELS: Record<Level, { one: string; many: string; help: string }> = {
  blocking: { one: "Bloquant", many: "Bloquants", help: "La modification ne peut pas être enregistrée." },
  warning: { one: "Avertissement", many: "Avertissements", help: "À vérifier avant de décider." },
  info: { one: "Information", many: "Informations", help: "Une conséquence à connaître." },
};

const ruleSettingSchema = z.object({
  /** Absent : le niveau par défaut de la règle. */
  level: z.enum([...LEVELS, "off"]).optional(),
  /** Absent : le seuil par défaut de la règle. */
  value: z.number().min(0).max(1000).optional(),
});
export type RuleSetting = z.infer<typeof ruleSettingSchema>;

const price = z.number().positive().max(100_000).nullable().default(null);
/** Prix unitaires saisis par l'utilisateur, en euros. `null` : non renseigné. L'application n'en propose aucun. */
export const unitPricesSchema = z.object({
  /** Par mètre de cloison créée. */
  partition: price,
  /** Par mètre de cloison déposée. */
  removal: price,
  /** Par porte posée. */
  door: price,
});
export type UnitPrices = z.infer<typeof unitPricesSchema>;

export const designSettingsSchema = z.object({
  /** Seulement ce qui diffère des valeurs par défaut (`src/domain/design/rules.ts`), par nom de règle. */
  rules: z.record(z.string().max(40), ruleSettingSchema).refine((rules) => Object.keys(rules).length <= 60).default({}),
  prices: unitPricesSchema.default({ partition: null, removal: null, door: null }),
});
export type DesignSettings = z.infer<typeof designSettingsSchema>;
export const DEFAULT_DESIGN: DesignSettings = { rules: {}, prices: { partition: null, removal: null, door: null } };
