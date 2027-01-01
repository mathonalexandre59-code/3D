import type { Program } from "../program";

/** Une version enregistrée du programme. Elle n'est jamais modifiée après coup. */
export interface ProgramRevision {
  id: string;
  number: number;
  /** Version à partir de laquelle celle-ci a été faite : c'est là que mène « Annuler ». */
  parentId: string | null;
  /** Phrase lisible décrivant l'origine de la version. */
  summary: string;
  /** Les mots de l'utilisateur, si la version vient d'une demande à l'assistant. */
  prompt: string | null;
  createdAt: string;
  /** Le compte de la personne qui l'a enregistrée. `null` sans comptes, ou si ce compte n'existe plus. */
  authorId: string | null;
  program: Program;
}

/** Une ligne de l'historique : la version, sans son programme (chargé à la demande). */
export type RevisionInfo = Omit<ProgramRevision, "program">;

/**
 * Une hypothèse de programme. Chaque scénario a ses propres versions : modifier l'un ne
 * touche jamais les autres. Le scénario principal représente le projet dans les listes.
 */
export interface Scenario {
  id: string;
  name: string;
  isMain: boolean;
  /** La version courante. */
  revision: ProgramRevision;
}

export interface Project {
  id: string;
  name: string;
  /** Texte libre, tel que l'utilisateur l'a saisi. */
  city: string;
  /** La commune de référence des données de marché. `null` tant qu'elle n'est pas choisie. */
  communeCode: string | null;
  brief: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
  mainScenario: Scenario;
  scenarioCount: number;
}
