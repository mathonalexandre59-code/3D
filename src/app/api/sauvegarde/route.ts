import { backupFileName, toBackup, writeBackup, type BackupProject, type Project } from "@/domain/projects";
import { requireSession } from "@/server/auth/session";
import { projectRepository } from "@/server/projects";

/** La sauvegarde d'un projet (`?projet=…`), ou de tous ceux que l'utilisateur peut voir. */
export async function GET(request: Request) {
  await requireSession();
  const repository = await projectRepository();
  const id = new URL(request.url).searchParams.get("projet");
  const projects = id === null ? await repository.list() : [await repository.get(id)].filter((p): p is Project => p !== null);
  if (projects.length === 0) return new Response("Aucun projet à sauvegarder.", { status: 404 });

  async function* saved(): AsyncGenerator<BackupProject> {
    for (const project of projects) {
      const scenarios = await repository.scenarios(project.id);
      // Supprimé entre-temps par un collègue : il n'est plus dans la sauvegarde.
      if (scenarios.length > 0) yield toBackup(project, scenarios);
    }
  }
  const now = new Date().toISOString();
  const chunks = writeBackup(saved(), now);
  const encoder = new TextEncoder();
  // Une panne interrompt le téléchargement : jamais de fichier incomplet qui paraîtrait entier.
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
  });
  const name = backupFileName(id === null ? null : projects[0].name, now);
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
