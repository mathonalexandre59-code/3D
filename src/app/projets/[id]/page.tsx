import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { mainScenarioOf } from "@/domain/projects";
import { Workspace } from "@/features/workspace/workspace";
import { placeOf } from "@/features/workspace/workspace-nav";
import { aiConfig } from "@/server/ai/config";
import { requireSession } from "@/server/auth/session";
import { projectDocuments } from "@/server/documents";
import { loadMarketProfile } from "@/server/market/files";
import { projectRepository } from "@/server/projects";
import { teamStore } from "@/server/team";

const loadProject = cache(async (id: string) => {
  await requireSession();
  return (await projectRepository()).get(id);
});

export async function generateMetadata({ params }: PageProps<"/projets/[id]">): Promise<Metadata> {
  const project = await loadProject((await params).id);
  // Les données de ventes ne doivent pas être indexées par un moteur de recherche (conditions de DVF).
  return { title: project?.name ?? "Projet introuvable", robots: { index: false, follow: false } };
}

export default async function ProjectPage({ params, searchParams }: PageProps<"/projets/[id]">) {
  const [{ id }, { scenario: wanted, plan, logement, ecran }] = await Promise.all([params, searchParams]);
  const project = await loadProject(id);
  if (!project) notFound();

  const repository = await projectRepository();
  // Une fois la page envoyée : n'allonge pas le temps d'affichage.
  after(() =>
    repository.markOpened(id).catch((e) => console.error("[projets] ouverture non enregistrée :", e)),
  );
  const [{ mode }, scenarios, conversation, documents, team, market] = await Promise.all([
    requireSession(),
    repository.scenarios(id),
    repository.getConversation(id),
    projectDocuments(id),
    // Sans la liste des participants, chacun peut encore travailler : on ne propose simplement pas de partager.
    teamStore()
      .then((store) => store?.team(id) ?? null)
      .catch((e) => (console.error("[équipe] participants illisibles :", e), null)),
    // L'analyse de marché est un complément : son absence n'empêche pas d'ouvrir le projet.
    project.communeCode &&
      loadMarketProfile(project.communeCode).catch((e) => void console.error("[marché] données illisibles :", e)),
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
      place={placeOf(ecran)}
      unitId={typeof logement === "string" ? logement : null}
      market={market || null}
      conversation={conversation}
      team={team}
      aiEnabled={aiConfig() !== null}
      canSave={mode !== "demo"}
    />
  );
}
