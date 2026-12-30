import type { Entry } from "@/domain/assistant";
import type { Program } from "@/domain/program";
import type { ProgramRevision, Project, RevisionInfo } from "@/domain/projects";

export interface NewProject {
  name: string;
  city: string;
  brief: string;
  program: Program;
  isDemo?: boolean;
}

export interface NewRevision {
  /** Version sur laquelle la modification a été calculée. */
  baseRevisionId: string;
  summary: string;
  prompt: string | null;
  program: Program;
}

export type SaveResult =
  | { status: "saved"; revision: ProgramRevision }
  /** Quelqu'un d'autre a modifié le programme entre-temps : rien n'est enregistré. */
  | { status: "conflict" }
  | { status: "forbidden" };

/**
 * Tout ce que l'application sait faire avec les projets enregistrés.
 * Le reste du code ignore si les données sont dans Supabase ou dans des fichiers.
 */
export interface ProjectRepository {
  list(): Promise<Project[]>;
  get(id: string): Promise<Project | null>;
  /** Enregistre le projet et renvoie son identifiant. */
  create(project: NewProject): Promise<string>;
  /** Renvoie `false` si le projet n'existe pas ou si l'utilisateur n'en a pas le droit. */
  delete(id: string): Promise<boolean>;
  /** Ajoute une version au scénario et la rend courante. Les précédentes sont conservées. */
  addRevision(projectId: string, scenarioId: string, revision: NewRevision): Promise<SaveResult>;
  /**
   * Annule (vers la version d'origine de `baseRevisionId`) ou rétablit (vers une version
   * qui en est issue). Rien n'est créé ni effacé.
   */
  moveTo(projectId: string, scenarioId: string, baseRevisionId: string, targetRevisionId: string): Promise<SaveResult>;
  /** Toutes les versions, de la plus récente à la plus ancienne. */
  history(projectId: string, scenarioId: string): Promise<RevisionInfo[]>;
  getRevision(projectId: string, scenarioId: string, revisionId: string): Promise<ProgramRevision | null>;
  /** Conversation de l'utilisateur avec l'assistant, dans ce projet. */
  getConversation(projectId: string): Promise<Entry[]>;
  saveConversation(projectId: string, entries: Entry[]): Promise<void>;
  markOpened(id: string): Promise<void>;
  /** Crée le projet de démonstration s'il ne l'a jamais été. */
  seedDemo(demo: NewProject): Promise<void>;
}

/** L'enregistrement est impossible dans le mode de stockage actuel. */
export class ReadOnlyStorageError extends Error {
  constructor() {
    super("Aucune base de données n'est configurée.");
    this.name = "ReadOnlyStorageError";
  }
}
