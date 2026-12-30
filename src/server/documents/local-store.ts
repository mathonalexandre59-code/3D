import "server-only";
import { access, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  DOCUMENT_FORMATS,
  HEAD_SIZE,
  MAX_DOCUMENTS,
  MAX_DOCUMENT_SIZE,
  documentFormatSchema,
  type DocumentFormat,
  type NewDocument,
} from "@/domain/documents";
import { STALE_AFTER_MS, type DocumentStore } from "./store";

const recordSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  format: documentFormatSchema,
  size: z.number(),
  createdAt: z.string(),
  isReady: z.boolean(),
});
type DocumentRecord = z.infer<typeof recordSchema>;

/**
 * Développement sans Supabase : un dossier par projet, dans `.data/documents`. Chaque document
 * y a deux fichiers : sa fiche (`.json`) et son contenu (`.bin`).
 */
export class LocalDocumentStore implements DocumentStore {
  constructor(private readonly dataDirectory: string) {}

  /** Refuse tout identifiant qui n'est pas un UUID, par exemple « ../../secret ». */
  private folder(projectId: string) {
    return path.join(this.dataDirectory, "documents", z.uuid().parse(projectId));
  }
  private file(projectId: string, id: string, extension: "json" | "bin") {
    // Le commentaire évite que la compilation n'embarque tout le projet avec le serveur.
    return path.join(/*turbopackIgnore: true*/ this.folder(projectId), `${z.uuid().parse(id)}.${extension}`);
  }

  private async read(projectId: string, id: string): Promise<DocumentRecord | null> {
    const content = await readFile(this.file(projectId, id, "json"), "utf8").catch(() => null);
    return content === null ? null : recordSchema.parse(JSON.parse(content));
  }
  private async readAll(projectId: string): Promise<DocumentRecord[]> {
    const names = await readdir(this.folder(projectId)).catch(() => [] as string[]);
    const ids = names.filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -".json".length));
    const records = await Promise.all(ids.map((id) => this.read(projectId, id)));
    return records.filter((r) => r !== null);
  }
  /** Écrit à côté puis renomme : une coupure ne laisse jamais un fichier à moitié écrit. */
  private async write(target: string, content: string) {
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    await writeFile(temporary, content);
    await rename(temporary, target);
  }
  private save(projectId: string, record: DocumentRecord) {
    return this.write(this.file(projectId, record.id, "json"), JSON.stringify(record, null, 2));
  }

  async list(projectId: string) {
    return (await this.readAll(projectId))
      .filter((r) => r.isReady)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(({ isReady: _isReady, ...document }) => document);
  }

  async reserve(projectId: string, document: NewDocument, now = new Date()) {
    const project = path.join(this.dataDirectory, "projects", `${z.uuid().parse(projectId)}.json`);
    if (!(await access(project).then(() => true, () => false))) return "forbidden";
    const records = await this.readAll(projectId);
    const isStale = (r: DocumentRecord) => !r.isReady && now.getTime() - Date.parse(r.createdAt) > STALE_AFTER_MS;
    for (const { id } of records.filter(isStale)) await this.remove(projectId, id);
    if (records.some((r) => r.id === document.id)) return "saved";
    if (records.filter((r) => !isStale(r)).length >= MAX_DOCUMENTS) return "limit";
    await mkdir(this.folder(projectId), { recursive: true });
    await this.save(projectId, { ...document, createdAt: new Date().toISOString(), isReady: false });
    return "saved";
  }

  async uploadTarget(projectId: string, id: string, format: DocumentFormat) {
    return { url: `/api/documents/${projectId}/${id}`, contentType: DOCUMENT_FORMATS[format].mimeType };
  }

  /** Reçoit le fichier envoyé par le navigateur (voir `src/app/api/documents`). */
  async writeContent(projectId: string, id: string, content: ReadableStream<Uint8Array>): Promise<boolean> {
    const record = await this.read(projectId, id);
    if (!record || record.isReady) return false;
    const target = this.file(projectId, id, "bin");
    const temporary = `${target}.${crypto.randomUUID()}.tmp`;
    const output = await open(temporary, "wx");
    let size = 0;
    try {
      const reader = content.getReader();
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        size += next.value.length;
        if (size > MAX_DOCUMENT_SIZE) {
          await reader.cancel();
          break;
        }
        await output.write(next.value);
      }
    } finally {
      await output.close();
    }
    if (size === 0 || size > MAX_DOCUMENT_SIZE) {
      await rm(temporary);
      return false;
    }
    await rename(temporary, target);
    return true;
  }

  async received(projectId: string, id: string) {
    const record = await this.read(projectId, id);
    const input = record && (await open(this.file(projectId, id, "bin")).catch(() => null));
    if (!record || !input) return null;
    try {
      const head = new Uint8Array(HEAD_SIZE);
      const { bytesRead } = await input.read(head, 0, HEAD_SIZE, 0);
      return { head: head.subarray(0, bytesRead), size: (await input.stat()).size, format: record.format };
    } finally {
      await input.close();
    }
  }

  private async change(projectId: string, id: string, change: Partial<DocumentRecord>) {
    const record = await this.read(projectId, id);
    if (record) await this.save(projectId, { ...record, ...change });
    return record !== null;
  }
  confirm(projectId: string, id: string, size: number) {
    return this.change(projectId, id, { isReady: true, size });
  }
  rename(projectId: string, id: string, name: string) {
    return this.change(projectId, id, { name });
  }

  async remove(projectId: string, id: string) {
    const known = (await this.read(projectId, id)) !== null;
    await rm(this.file(projectId, id, "json"), { force: true });
    await rm(this.file(projectId, id, "bin"), { force: true });
    return known;
  }

  async address(projectId: string, id: string, { download }: { download: boolean }) {
    const record = await this.read(projectId, id);
    return record?.isReady ? `/api/documents/${projectId}/${id}${download ? "?telecharger" : ""}` : null;
  }

  /** La fiche d'un document et l'emplacement de son contenu, pour l'envoyer au navigateur. */
  async content(projectId: string, id: string) {
    const record = await this.read(projectId, id);
    if (!record?.isReady) return null;
    const file = this.file(projectId, id, "bin");
    return { record, file, size: (await stat(file)).size };
  }

  async clearProject(projectId: string) {
    await rm(this.folder(projectId), { recursive: true, force: true });
    return true;
  }
}
