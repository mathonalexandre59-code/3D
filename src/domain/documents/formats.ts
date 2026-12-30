import { z } from "zod";

/**
 * Les formats que l'application sait afficher.
 *
 * Pour en ajouter un (DXF, IFC…) : le décrire ici, l'autoriser dans la base de données
 * (table `documents` et espace de stockage), puis apprendre à la visionneuse à le dessiner.
 */
export const DOCUMENT_FORMATS = {
  pdf: { label: "PDF", mimeType: "application/pdf", extensions: ["pdf"] },
  png: { label: "PNG", mimeType: "image/png", extensions: ["png"] },
  jpeg: { label: "JPG", mimeType: "image/jpeg", extensions: ["jpg", "jpeg"] },
  webp: { label: "WebP", mimeType: "image/webp", extensions: ["webp"] },
} as const;
export type DocumentFormat = keyof typeof DOCUMENT_FORMATS;
export const documentFormatSchema = z.enum(Object.keys(DOCUMENT_FORMATS) as [DocumentFormat, ...DocumentFormat[]]);

/** 50 Mo : la limite de l'offre gratuite de Supabase. Aussi écrite dans la base de données. */
export const MAX_DOCUMENT_SIZE = 50 * 1024 * 1024;
/** Par projet. Aussi écrit dans la base de données. */
export const MAX_DOCUMENTS = 30;
/** Nombre d'octets à lire au début d'un fichier pour reconnaître son format. */
export const HEAD_SIZE = 1024;

/** Formats que l'on nous demandera, avec ce qu'il faut répondre en attendant. */
const NOT_YET: Record<string, string> = {
  ifc: "Les maquettes BIM (IFC) ne sont pas encore prises en charge. Exportez une vue en PDF depuis votre logiciel.",
  dxf: "Les fichiers DXF ne sont pas encore pris en charge. Exportez le plan en PDF depuis votre logiciel.",
  dwg: "Les fichiers DWG ne sont pas pris en charge. Exportez le plan en PDF depuis votre logiciel.",
  tif: "Le format TIFF ne s'affiche pas dans un navigateur. Convertissez le fichier en PDF ou en PNG.",
  heic: "Le format HEIC ne s'affiche pas dans tous les navigateurs. Convertissez la photo en JPG.",
};
const ALIASES: Record<string, string> = { tiff: "tif", heif: "heic" };

const startsWith = (bytes: Uint8Array, text: string, offset = 0) =>
  [...text].every((character, i) => bytes[offset + i] === character.charCodeAt(0));

/**
 * Reconnaît un format d'après le CONTENU du fichier, pas d'après son nom : renommer un
 * fichier en « .pdf » n'en fait pas un PDF.
 */
export function detectFormat(head: Uint8Array): DocumentFormat | null {
  if (startsWith(head, "\x89PNG\r\n\x1a\n")) return "png";
  if (startsWith(head, "\xff\xd8\xff")) return "jpeg";
  if (startsWith(head, "RIFF") && startsWith(head, "WEBP", 8)) return "webp";
  // Quelques octets parasites sont tolérés avant l'en-tête d'un PDF, comme dans les lecteurs courants.
  const limit = Math.min(head.length, HEAD_SIZE);
  for (let i = 0; i < limit; i++) if (startsWith(head, "%PDF-", i)) return "pdf";
  return null;
}

export type FileCheck = { ok: true; format: DocumentFormat } | { ok: false; message: string };

/** Vérifie un fichier choisi par l'utilisateur, avant de l'envoyer. */
export function checkFile({ name, size, head }: { name: string; size: number; head: Uint8Array }): FileCheck {
  const refuse = (message: string): FileCheck => ({ ok: false, message });
  if (size === 0) return refuse("Ce fichier est vide.");
  if (size > MAX_DOCUMENT_SIZE) {
    return refuse(`Ce fichier pèse ${formatFileSize(size)}. La limite est de ${formatFileSize(MAX_DOCUMENT_SIZE)}.`);
  }
  const format = detectFormat(head);
  if (format) return { ok: true, format };
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
  const known = NOT_YET[ALIASES[extension] ?? extension];
  if (known) return refuse(known);
  const expected = Object.values(DOCUMENT_FORMATS).some((f) => (f.extensions as readonly string[]).includes(extension));
  return refuse(
    expected
      ? `Ce fichier porte l'extension « .${extension} », mais son contenu est différent ou abîmé.`
      : "Ce format n'est pas pris en charge. Choisissez un PDF ou une image (PNG, JPG, WebP).",
  );
}

/** « 820 ko », « 2,4 Mo ». */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} octets`;
  const [value, unit] = bytes < 1024 * 1024 ? [bytes / 1024, "ko"] : [bytes / 1024 / 1024, "Mo"];
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
}
