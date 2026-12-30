import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { mainScenarioOf } from "@/domain/projects";
import { Workspace } from "@/features/workspace/workspace";
import { aiConfig } from "@/server/ai/config";
import { requireSession } from "@/server/auth/session";
import { projectDocuments } from "@/server/documents";
import { projectRepository } from "@/server/projects";

const loadProject = cache(async (id: string) => {
  await requireSession();
  return (await projectRepository()).get(id);
});

export async function generateMetadata({ params }: PageProps<"/projets/[id]">): Promise<Metadata> {
  const project = await loadProject((await params).id);
  return { title: project?.name ?? "Projet introuvable" };
}

export default async function ProjectPage({ params, searchParams }: PageProps<"/projets/[id]">) {
  const [{ id }, { scenario: wanted, plan, logement }] = await Promise.all([params, searchParams]);
  const project = await loadProject(id);
  if (!project) notFound();

  const repository = await projectRepository();
  // Une fois la page envoyée : n'allonge pas le temps d'affichage.
  after(() =>
    repository.markOpened(id).catch((e) => console.error("[projets] ouverture non enregistrée :", e)),
  );
  const [{ mode }, scenarios, conversation, documents] = await Promise.all([
    requireSession(),
    repository.scenarios(id),
    repository.getConversation(id),
    projectDocuments(id),
  ]);
  // « ?scenario=… » : le scénario affiché avant un rechargement. Sinon, le principal.
  const active = scenarios.find((s) => s.id === wanted) ?? mainScenarioOf(scenarios);
  const { name, city, brief, isDemo } = project;
  return (
    <Workspace
      project={{ id, name, city, brief, isDemo }}
      scenarios={scenarios}
      scenarioId={active.id}
      history={await repository.history(id, active.id)}
      documents={documents}
      documentId={documents.find((d) => d.id === plan)?.id ?? null}
      unitId={typeof logement === "string" ? logement : null}
      conversation={conversation}
      aiEnabled={aiConfig() !== null}
      canSave={mode !== "demo"}
    />
  );
}
