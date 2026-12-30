import { FileText, FileUp, Box } from "lucide-react";
import type { Metadata } from "next";
import { Notice } from "@/components/ui/notice";
import { BriefForm } from "@/features/project-creation/brief-form";
import { requireSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "Nouveau projet" };

const UPCOMING = [
  { icon: FileUp, title: "Importer un plan", text: "PDF ou image" },
  { icon: Box, title: "Importer un fichier BIM", text: "Format IFC" },
];

export default async function NewProjectPage() {
  const { mode } = await requireSession();
  return (
    <>
      <h1 className="font-display text-2xl font-bold sm:text-3xl">Nouveau projet</h1>
      <ul className="mt-6 mb-10 grid gap-3 sm:grid-cols-3" aria-label="Point de départ">
        <li className="flex items-center gap-3 rounded-xl border-2 border-navy bg-surface px-4 py-3.5">
          <FileText className="size-5 text-navy" aria-hidden />
          <div>
            <p className="text-sm font-semibold">Partir d&apos;un brief</p>
            <p className="text-xs text-ink-muted">Description et chiffres clés</p>
          </div>
        </li>
        {UPCOMING.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-3.5 text-ink-muted">
            <Icon className="size-5" aria-hidden />
            <div>
              <p className="text-sm font-semibold">{title}</p>
              <p className="text-xs">{text} · pas encore disponible</p>
            </div>
          </li>
        ))}
      </ul>
      {mode === "demo" ? (
        <Notice tone="warning">
          Connectez une base de données pour créer des projets. Les étapes sont dans le guide
          d&apos;installation (docs/02-installation.md).
        </Notice>
      ) : (
        <BriefForm />
      )}
    </>
  );
}
