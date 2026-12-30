import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { z } from "zod";
import { DOCUMENT_FORMATS, downloadName } from "@/domain/documents";
import { localDocumentStore } from "@/server/documents";

/*
 * Fichiers du mode LOCAL seulement (développement, sans compte). En ligne, le navigateur
 * échange directement avec l'espace de stockage de Supabase : cette adresse n'existe pas.
 */
type Context = RouteContext<"/api/documents/[projectId]/[documentId]">;
const NOT_FOUND = () => new Response("Introuvable", { status: 404 });

async function locate(context: Context) {
  const store = localDocumentStore();
  const { projectId, documentId } = await context.params;
  const valid = z.uuid().safeParse(projectId).success && z.uuid().safeParse(documentId).success;
  return store && valid ? { store, projectId, documentId } : null;
}

export async function PUT(request: Request, context: Context) {
  const target = await locate(context);
  if (!target || !request.body) return NOT_FOUND();
  const saved = await target.store.writeContent(target.projectId, target.documentId, request.body);
  return new Response(null, { status: saved ? 204 : 409 });
}

export async function GET(request: Request, context: Context) {
  const target = await locate(context);
  const found = target && (await target.store.content(target.projectId, target.documentId));
  if (!found) return NOT_FOUND();
  const { record, file, size } = found;
  const disposition = new URL(request.url).searchParams.has("telecharger") ? "attachment" : "inline";
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
    headers: {
      "Content-Type": DOCUMENT_FORMATS[record.format].mimeType,
      "Content-Length": String(size),
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(downloadName(record))}`,
      "Cache-Control": "private, no-store",
    },
  });
}
