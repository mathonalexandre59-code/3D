import { z } from "zod";
import type { ProjectDocument } from "../documents";
import type { RevisionInfo, Scenario } from "../projects";

/*
 * Travailler à plusieurs sur un même projet : qui y participe, qui est là, et comment savoir si ce
 * que l'on voit est encore ce qui est enregistré.
 */

export const MAX_GUESTS = 10;
/** Durée de validité d'une invitation. La base de données applique la même. */
export const INVITATION_DAYS = 7;

/** Le nom d'une personne, tel que ses collègues le voient. */
export const personNameSchema = z
  .string()
  .trim()
  .min(1, "Indiquez un nom.")
  .max(80, "Ce nom est trop long (80 caractères maximum).")
  .regex(/^\P{Cc}*$/u, "Ce nom contient des caractères interdits.");

export interface Person {
  id: string;
  name: string;
  /** Connue du propriétaire seulement : un nom se choisit librement, une adresse est vérifiée. */
  email: string | null;
  /** `null` : n'a plus accès au projet, mais a enregistré d'anciennes versions. */
  role: "owner" | "editor" | "viewer" | null;
}

/** Une invitation pas encore acceptée. Le lien n'est montré qu'à sa création : il n'est enregistré nulle part. */
export interface Invitation {
  id: string;
  /** Pour qui. */
  guest: string;
  expiresAt: string;
}

/** Une autre personne, dans ce projet en ce moment. */
export interface Present {
  id: string;
  name: string;
  /** L'écran qu'elle regarde, en toutes lettres : « Terrain », « Logement A104 ». */
  place: string;
}

/** L'équipe d'un projet, vue par l'utilisateur. */
export interface Team {
  me: string;
  /** Le nom que l'utilisateur s'est choisi. `null` : les autres voient le début de son adresse. */
  myName: string | null;
  people: Person[];
  /** Vide si l'utilisateur n'est pas le propriétaire. */
  invitations: Invitation[];
}

/** Un projet de la liste que plusieurs personnes peuvent ouvrir. */
export interface SharedProject {
  projectId: string;
  /** Vrai si le projet appartient à quelqu'un d'autre. */
  isGuest: boolean;
  ownerName: string;
  /** Combien de personnes y ont accès, sans compter l'utilisateur. */
  others: number;
}

export const activePeople = (people: readonly Person[]) => people.filter((p) => p.role !== null);
export const isOwner = ({ me, people }: Team) => people.some((p) => p.id === me && p.role === "owner");

/** « Léa Martin » devient « LM », pour une pastille. */
export function initials(name: string): string {
  const words = name.split(/[\s.'-]+/u).filter(Boolean);
  const [first = "?", ...others] = words;
  return [first, ...others.slice(-1)].map((w) => [...w][0]).join("").toLocaleUpperCase("fr");
}

/** « Léa », « Léa et Paul », « Léa, Paul et Jean ». */
export const listNames = (names: readonly string[]) => new Intl.ListFormat("fr", { type: "conjunction" }).format(names);

/** Ce qui est enregistré, sans les programmes : seulement de quoi voir si quelque chose a changé. */
export interface SavedState {
  name: string;
  city: string;
  scenarios: readonly { id: string; name: string; isMain: boolean; revisionId: string }[];
  documents: readonly { id: string; name: string }[];
  /** Ceux qui ont accès au projet. */
  people: readonly string[];
}

/**
 * Deux états identiques donnent le même texte. Le navigateur envoie celui de son écran ; le serveur
 * ne renvoie les programmes que s'il diffère de celui de la base.
 */
export const fingerprint = ({ name, city, scenarios, documents, people }: SavedState): string =>
  JSON.stringify([
    name,
    city,
    scenarios.map((s) => [s.id, s.name, s.isMain, s.revisionId]),
    documents.map((d) => [d.id, d.name]).toSorted(([a], [b]) => (a < b ? -1 : 1)),
    people.toSorted(),
  ]);

/** Ce que demande un projet ouvert, toutes les quelques secondes. */
export const pulseRequestSchema = z.object({
  /** L'écran regardé. `null` : l'utilisateur ferme le projet. */
  place: z.string().trim().min(1).max(120).nullable(),
  /** Le scénario affiché : son historique est joint à une mise à jour. */
  scenarioId: z.uuid(),
  known: z.string().max(40_000),
});
export type PulseRequest = z.infer<typeof pulseRequestSchema>;

/** La réponse. `update` : tout ce qui est enregistré maintenant, si l'écran n'était plus à jour. */
export interface Pulse {
  present: Present[];
  update: {
    name: string;
    city: string;
    scenarios: Scenario[];
    /** Du scénario demandé ou, s'il a disparu, du principal. */
    history: RevisionInfo[];
    documents: ProjectDocument[];
    team: Team;
  } | null;
}
