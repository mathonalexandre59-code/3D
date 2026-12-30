import type { Metadata } from "next";
import { Notice } from "@/components/ui/notice";
import { NewProject } from "@/features/project-creation/new-project";
import { requireSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "Nouveau projet" };

export default async function NewProjectPage() {
  const { mode } = await requireSession();
  return (
    <>
      <h1 className="font-display text-2xl font-bold sm:text-3xl">Nouveau projet</h1>
      {mode === "demo" ? (
        <Notice tone="warning" className="mt-6">
          Connectez une base de données pour créer des projets. Les étapes sont dans le guide
          d&apos;installation (docs/02-installation.md).
        </Notice>
      ) : (
        <NewProject />
      )}
    </>
  );
}
