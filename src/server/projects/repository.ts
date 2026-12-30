import type { Program } from "@/domain/program";
import type { ProgramRevision, Project } from "@/domain/projects";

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
