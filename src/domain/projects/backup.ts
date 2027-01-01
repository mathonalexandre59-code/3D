import { z } from "zod";
import { programSchema } from "../program";
import { projectDetailsSchema, projectTextSchema } from "./brief";
import { MAX_SCENARIOS, mainScenarioOf, scenarioNameSchema } from "./scenarios";
import type { Project, Scenario } from "./types";

/*
 * La copie d'un ou de plusieurs projets, dans un fichier que l'utilisateur garde chez lui.
 * Elle contient ce qui permet de reprendre le travail : chaque scénario avec son terrain, ses
 * consignes et ses aménagements, dans sa version actuelle. Ni l'historique des versions, ni la
 * conversation, ni les plans importés n'y sont : l'écran le dit.
 */
const APPLICATION = "ARCHI CHAT AI";
/** À augmenter si le contenu change au point de ne plus être lu par les versions précédentes. */
const FORMAT = 1;

export const backupProjectSchema = projectDetailsSchema.extend({
  brief: projectTextSchema,
  scenarios: z
    .array(z.object({ name: scenarioNameSchema, isMain: z.boolean(), program: programSchema }))
    .min(1)
    .max(MAX_SCENARIOS),
});
export type BackupProject = z.infer<typeof backupProjectSchema>;

const envelopeSchema = z.object({ application: z.literal(APPLICATION), format: z.number().int().min(1), projects: z.array(z.unknown()).min(1).max(1000) });

export const toBackup = (project: Pick<Project, "name" | "city" | "communeCode" | "brief">, scenarios: readonly Scenario[]): BackupProject => ({
  name: project.name,
  city: project.city,
  communeCode: project.communeCode,
  brief: project.brief,
  scenarios: scenarios.map(({ name, isMain, revision }) => ({ name, isMain, program: revision.program })),
});

/** Le fichier, écrit projet par projet : même cent projets ne sont jamais tous en mémoire. */
export async function* writeBackup(projects: AsyncIterable<BackupProject> | Iterable<BackupProject>, savedAt: string): AsyncGenerator<string> {
  yield `{"application":${JSON.stringify(APPLICATION)},"format":${FORMAT},"savedAt":${JSON.stringify(savedAt)},"projects":[`;
  let separator = "\n";
  for await (const project of projects) {
    yield separator + JSON.stringify(project);
    separator = ",\n";
  }
  yield "\n]}\n";
}

export type BackupReading = { ok: true; projects: BackupProject[]; /** Projets du fichier que l'on n'a pas su lire. */ damaged: number } | { ok: false; message: string };

/** Lit un fichier choisi par l'utilisateur. Il a pu être modifié, coupé, ou n'avoir rien à voir. */
export function readBackup(text: string): BackupReading {
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    return { ok: false, message: "Ce fichier est illisible, ou incomplet. Choisissez un fichier téléchargé depuis ARCHI CHAT AI." };
  }
  const envelope = envelopeSchema.safeParse(content);
  if (!envelope.success) return { ok: false, message: "Ce fichier n'est pas une sauvegarde d'ARCHI CHAT AI, ou il ne contient aucun projet." };
  if (envelope.data.format > FORMAT) return { ok: false, message: "Cette sauvegarde vient d'une version plus récente de l'application. Rechargez la page, puis réessayez." };
  const read = envelope.data.projects.map((p) => backupProjectSchema.safeParse(p));
  const projects = read.flatMap((r) => (r.success ? [r.data] : []));
  const damaged = read.length - projects.length;
  return projects.length > 0 ? { ok: true, projects, damaged } : { ok: false, message: "Les projets de cette sauvegarde sont abîmés : aucun n'a pu être lu." };
}

/** « sauvegarde-residence-horizon-2027-01-31.json » */
export function backupFileName(projectName: string | null, savedAt: string): string {
  const slug = (projectName ?? "projets")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `sauvegarde-${slug || "projet"}-${savedAt.slice(0, 10)}.json`;
}

/** Un nom libre : un projet restauré se distingue de celui qui existe peut-être encore. */
export function restoredName(name: string, existing: readonly string[]): string {
  if (!existing.includes(name)) return name;
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? " (restauré)" : ` (restauré ${n})`;
    const candidate = name.slice(0, 120 - suffix.length) + suffix;
    if (!existing.includes(candidate)) return candidate;
  }
}

/** « 3 scénarios, 40 logements » : de quoi reconnaître un projet avant de le restaurer. */
export const mainProgramOf = (project: BackupProject) => mainScenarioOf(project.scenarios).program;
