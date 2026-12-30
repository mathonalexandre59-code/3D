import type { Program } from "../program";

/** Une version enregistrée du programme. Elle n'est jamais modifiée après coup. */
export interface ProgramRevision {
  id: string;
  number: number;
  /** Phrase lisible décrivant l'origine de la version. */
  summary: string;
  createdAt: string;
  program: Program;
}

/** Une variante du projet. En phase 1, chaque projet a un scénario principal. */
export interface Scenario {
  id: string;
  name: string;
  isMain: boolean;
  revision: ProgramRevision;
}

export interface Project {
  id: string;
  name: string;
  city: string;
  brief: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
  mainScenario: Scenario;
}
