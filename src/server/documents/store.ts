import type { DocumentFormat, NewDocument, ProjectDocument } from "@/domain/documents";

/** Où le navigateur doit envoyer un fichier, par une requête PUT. L'adresse est temporaire. */
export interface UploadTarget {
  url: string;
  contentType: string;
}

/** Ce qui est réellement arrivé dans l'espace de stockage. */
export interface ReceivedFile {
  /** Le début du fichier, pour reconnaître son format. */
  head: Uint8Array;
  size: number;
  /** Le format annoncé à la réservation. */
  format: DocumentFormat;
}

/**
 * Où sont rangés les documents. Le fichier ne passe pas par l'application : elle réserve une
 * place, le navigateur envoie le fichier, puis elle vérifie ce qui est arrivé.
 */
export interface DocumentStore {
  /** Les documents vérifiés, du plus récent au plus ancien. */
  list(projectId: string): Promise<ProjectDocument[]>;
  reserve(projectId: string, document: NewDocument, now?: Date): Promise<"saved" | "limit" | "forbidden">;
  uploadTarget(projectId: string, id: string, format: DocumentFormat): Promise<UploadTarget>;
  /** `null` si le document est inconnu ou si son fichier n'est pas arrivé. */
  received(projectId: string, id: string): Promise<ReceivedFile | null>;
  /** Le fichier est vérifié : le document apparaît dans la liste. */
  confirm(projectId: string, id: string, size: number): Promise<boolean>;
  rename(projectId: string, id: string, name: string): Promise<boolean>;
  /** Supprime le document et son fichier. */
  remove(projectId: string, id: string): Promise<boolean>;
  /** Adresse temporaire du fichier, pour l'afficher ou le télécharger. */
  address(projectId: string, id: string, options: { download: boolean }): Promise<string | null>;
  /**
   * À appeler AVANT de supprimer un projet : ses fichiers ne disparaissent pas avec lui.
   * Renvoie `false`, sans rien effacer, si l'utilisateur ne peut pas supprimer ce projet.
   */
  clearProject(projectId: string): Promise<boolean>;
}

/** Un envoi abandonné libère sa place au bout d'un jour. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
