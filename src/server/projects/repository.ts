import type { Entry } from "@/domain/assistant";
import type { Program } from "@/domain/program";
import type { Project, ProjectDetails, ScenarioStore } from "@/domain/projects";

export interface NewProject {
  name: string;
  city: string;
  communeCode?: string | null;
  brief: string;
  program: Program;
  isDemo?: boolean;
}

/**
 * Tout ce que l'application sait faire avec les projets enregistrés.
 * Le reste du code ignore si les données sont dans Supabase ou dans des fichiers.
 */
export interface ProjectRepository extends ScenarioStore {
  list(): Promise<Project[]>;
  get(id: string): Promise<Project | null>;
  /** Enregistre le projet et renvoie son identifiant. */
  create(project: NewProject): Promise<string>;
  /** Renvoie `false` si le projet n'existe pas ou si l'utilisateur n'en a pas le droit. */
  delete(id: string): Promise<boolean>;
  /** Renvoie `false` si le projet n'existe pas ou si l'utilisateur ne peut pas le modifier. */
  setCommune(id: string, communeCode: string): Promise<boolean>;
  /** Change le nom et la ville. Renvoie `false` si le projet n'existe pas ou si l'utilisateur ne peut pas le modifier. */
  setDetails(id: string, details: ProjectDetails): Promise<boolean>;
  /** Conversation de l'utilisateur avec l'assistant, dans ce projet. */
  getConversation(projectId: string): Promise<Entry[]>;
  saveConversation(projectId: string, entries: Entry[]): Promise<void>;
  markOpened(id: string): Promise<void>;
  /** Crée le projet de démonstration s'il ne l'a jamais été. */
  seedDemo(demo: NewProject): Promise<void>;
  /** Les projets de démonstration créés par l'utilisateur, jamais ceux de ses collègues. */
  ownDemos(): Promise<string[]>;
}

/** L'enregistrement est impossible dans le mode de stockage actuel. */
export class ReadOnlyStorageError extends Error {
  constructor() {
    super("Aucune base de données n'est configurée.");
    this.name = "ReadOnlyStorageError";
  }
}
