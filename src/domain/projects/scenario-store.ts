import type { Program } from "../program";
import { toInfo } from "./history";
import { MAX_SCENARIOS } from "./scenarios";
import type { ProgramRevision, RevisionInfo, Scenario } from "./types";

export interface NewRevision {
  /** Version sur laquelle la modification a été calculée. */
  baseRevisionId: string;
  summary: string;
  prompt: string | null;
  program: Program;
}

export interface NewScenario {
  /** Choisi par l'appelant : renvoyer deux fois la même demande ne crée pas de doublon. */
  id: string;
  name: string;
  summary: string;
  prompt: string | null;
  program: Program;
}

export type SaveResult =
  | { status: "saved"; revision: ProgramRevision }
  /** Quelqu'un d'autre a modifié le programme entre-temps : rien n'est enregistré. */
  | { status: "conflict" }
  | { status: "forbidden" };

/** Où sont rangés les scénarios et leurs versions : base de données, fichiers ou mémoire. */
export interface ScenarioStore {
  /** Tous les scénarios, dans l'ordre de création, avec leur version courante. */
  scenarios(projectId: string): Promise<Scenario[]>;
  /** Toutes les versions d'un scénario, de la plus récente à la plus ancienne. */
  history(projectId: string, scenarioId: string): Promise<RevisionInfo[]>;
  getRevision(projectId: string, scenarioId: string, revisionId: string): Promise<ProgramRevision | null>;
  /** Ajoute une version au scénario et la rend courante. Les précédentes sont conservées. */
  addRevision(projectId: string, scenarioId: string, revision: NewRevision): Promise<SaveResult>;
  /**
   * Annule (vers la version d'origine de `baseRevisionId`) ou rétablit (vers une version
   * qui en est issue). Rien n'est créé ni effacé.
   */
  moveTo(projectId: string, scenarioId: string, baseRevisionId: string, targetRevisionId: string): Promise<SaveResult>;
  /** Crée tous les scénarios demandés, ou aucun. */
  createScenarios(projectId: string, scenarios: NewScenario[]): Promise<"saved" | "limit" | "forbidden">;
  /** Les trois opérations suivantes renvoient `false` si le scénario est introuvable ou les droits insuffisants. */
  renameScenario(projectId: string, scenarioId: string, name: string): Promise<boolean>;
  /** Refuse aussi de supprimer le scénario principal. */
  deleteScenario(projectId: string, scenarioId: string): Promise<boolean>;
  setMainScenario(projectId: string, scenarioId: string): Promise<boolean>;
}

/** Un scénario complet, avec toutes ses versions. */
export interface ScenarioRecord {
  id: string;
  name: string;
  isMain: boolean;
  currentId: string;
  revisions: ProgramRevision[];
}

const currentOf = (record: ScenarioRecord) => record.revisions.find((r) => r.id === record.currentId)!;
export const toScenario = (record: ScenarioRecord): Scenario => ({
  id: record.id,
  name: record.name,
  isMain: record.isMain,
  revision: currentOf(record),
});

/**
 * Les scénarios d'UN projet, en mémoire. Sert au mode démonstration, dans le navigateur, et
 * au stockage par fichiers. La base de données applique les mêmes règles (voir les migrations).
 */
export class MemoryScenarioStore implements ScenarioStore {
  constructor(public records: readonly ScenarioRecord[]) {}

  private find = (id: string) => this.records.find((r) => r.id === id);
  private replace(record: ScenarioRecord) {
    this.records = this.records.map((r) => (r.id === record.id ? record : r));
  }

  async scenarios() {
    return this.records.map(toScenario);
  }

  async history(_projectId: string, scenarioId: string) {
    return (this.find(scenarioId)?.revisions ?? []).map(toInfo).sort((a, b) => b.number - a.number);
  }

  async getRevision(_projectId: string, scenarioId: string, revisionId: string) {
    return this.find(scenarioId)?.revisions.find((r) => r.id === revisionId) ?? null;
  }

  async addRevision(_projectId: string, scenarioId: string, { baseRevisionId, ...content }: NewRevision): Promise<SaveResult> {
    const record = this.find(scenarioId);
    if (!record) return { status: "forbidden" };
    if (record.currentId !== baseRevisionId) return { status: "conflict" };
    const revision: ProgramRevision = {
      id: crypto.randomUUID(),
      number: Math.max(...record.revisions.map((r) => r.number)) + 1,
      parentId: baseRevisionId,
      createdAt: new Date().toISOString(),
      authorId: null,
      ...content,
    };
    this.replace({ ...record, currentId: revision.id, revisions: [...record.revisions, revision] });
    return { status: "saved", revision };
  }

  async moveTo(_projectId: string, scenarioId: string, baseRevisionId: string, targetRevisionId: string): Promise<SaveResult> {
    const record = this.find(scenarioId);
    if (!record) return { status: "forbidden" };
    const current = currentOf(record);
    const target = record.revisions.find((r) => r.id === targetRevisionId);
    if (current.id !== baseRevisionId || !target) return { status: "conflict" };
    if (target.id !== current.parentId && target.parentId !== current.id) return { status: "conflict" };
    this.replace({ ...record, currentId: target.id });
    return { status: "saved", revision: target };
  }

  async createScenarios(_projectId: string, scenarios: NewScenario[]) {
    if (this.records.length === 0) return "forbidden";
    const created = scenarios.filter((s) => !this.find(s.id));
    if (this.records.length + created.length > MAX_SCENARIOS) return "limit";
    this.records = [
      ...this.records,
      ...created.map(({ id, name, ...content }) => newScenarioRecord({ id, name, ...content })),
    ];
    return "saved";
  }

  async renameScenario(_projectId: string, scenarioId: string, name: string) {
    const record = this.find(scenarioId);
    if (record) this.replace({ ...record, name });
    return record !== undefined;
  }

  async deleteScenario(_projectId: string, scenarioId: string) {
    const record = this.find(scenarioId);
    if (!record || record.isMain) return false;
    this.records = this.records.filter((r) => r.id !== scenarioId);
    return true;
  }

  async setMainScenario(_projectId: string, scenarioId: string) {
    if (!this.find(scenarioId)) return false;
    this.records = this.records.map((r) => ({ ...r, isMain: r.id === scenarioId }));
    return true;
  }
}

/** Un scénario tout neuf, avec une seule version. */
export function newScenarioRecord(
  { id, name, ...content }: NewScenario,
  { isMain = false, revisionId = crypto.randomUUID() as string, now = new Date().toISOString() } = {},
): ScenarioRecord {
  return {
    id,
    name,
    isMain,
    currentId: revisionId,
    revisions: [{ id: revisionId, number: 1, parentId: null, createdAt: now, authorId: null, ...content }],
  };
}
