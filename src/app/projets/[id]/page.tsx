import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { Workspace } from "@/features/workspace/workspace";
import { requireSession } from "@/server/auth/session";
import { projectRepository } from "@/server/projects";

const loadProject = cache(async (id: string) => {
  await requireSession();
  return (await projectRepository()).get(id);
});

export async function generateMetadata({ params }: PageProps<"/projets/[id]">): Promise<Metadata> {
  const project = await loadProject((await params).id);
  return { title: project?.name ?? "Projet introuvable" };
}

export default async function ProjectPage({ params }: PageProps<"/projets/[id]">) {
  const { id } = await params;
  const project = await loadProject(id);
  if (!project) notFound();

  const repository = await projectRepository();
  // Une fois la page envoyée : n'allonge pas le temps d'affichage.
  after(() =>
    repository.markOpened(id).catch((e) => console.error("[projets] ouverture non enregistrée :", e)),
  );
  return <Workspace project={project} />;
}
