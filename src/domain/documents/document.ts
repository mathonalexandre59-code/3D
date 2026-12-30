import { z } from "zod";
import { DOCUMENT_FORMATS, documentFormatSchema, type DocumentFormat } from "./formats";

/** Un plan ou un document joint à un projet. Son contenu n'est pas analysé. */
export interface ProjectDocument {
  id: string;
  name: string;
  format: DocumentFormat;
  /** En octets. */
  size: number;
  createdAt: string;
}

export const documentNameSchema = z
  .string()
  .trim()
  .min(1, "Donnez un nom au document.")
  .max(120, "Le nom est limité à 120 caractères.");

export const newDocumentSchema = z.object({
  /** Choisi par le navigateur : renvoyer la même demande ne crée pas de doublon. */
  id: z.uuid(),
  name: documentNameSchema,
  format: documentFormatSchema,
  size: z.number().int().positive(),
});
export type NewDocument = z.infer<typeof newDocumentSchema>;

/** Le nom affiché : celui du fichier, sans chemin, extension ni caractère invisible. */
export function documentNameFrom(fileName: string): string {
  const base = fileName.split(/[\\/]/).at(-1)!;
  const readable = base
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return readable.slice(0, 120).trim() || "Document";
}

/** Le nom du fichier téléchargé, avec la bonne extension et sans caractère interdit. */
export const downloadName = ({ name, format }: Pick<ProjectDocument, "name" | "format">) =>
  `${name.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-")}.${DOCUMENT_FORMATS[format].extensions[0]}`;
