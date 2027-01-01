"use client";

import { Download, Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { plural } from "@/domain/program";
import { mainProgramOf, readBackup, type BackupProject } from "@/domain/projects";
import { downloadBackup } from "@/features/dashboard/download-backup";
import { restoreProject } from "@/server/projects/actions";

type State =
  | { step: "idle"; message?: string }
  | { step: "choose"; projects: BackupProject[]; damaged: number; chosen: ReadonlySet<number> }
  | { step: "restoring"; done: number; total: number }
  | { step: "done"; restored: { id: string; name: string }[]; failed: string[] };

/** Garder une copie de ses projets, et la remettre en place. Le fichier est lu dans le navigateur. */
export function Backups() {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ step: "idle" });

  const read = async (file: File) => {
    const reading = await file.text().then(readBackup, () => ({ ok: false as const, message: "Ce fichier n'a pas pu être lu." }));
    if (reading.ok) setState({ step: "choose", projects: reading.projects, damaged: reading.damaged, chosen: new Set(reading.projects.keys()) });
    else setState({ step: "idle", message: reading.message });
  };
  const restore = async (projects: BackupProject[]) => {
    const restored: { id: string; name: string }[] = [];
    const failed: string[] = [];
    // L'un après l'autre : une panne en cours de route laisse en place ce qui est déjà restauré.
    for (const project of projects) {
      setState({ step: "restoring", done: restored.length + failed.length, total: projects.length });
      const { id, name } = await restoreProject(project).catch(() => ({ id: undefined, name: undefined }));
      if (id && name) restored.push({ id, name });
      else failed.push(project.name);
    }
    setState({ step: "done", restored, failed });
  };

  return (
    <div className="space-y-4">
      <p>
        Gardez une copie chez vous : programme, scénarios, terrain, consignes et aménagements, dans leur version actuelle.
        L&apos;historique des versions, les conversations et les plans importés n&apos;y sont pas.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => downloadBackup(null)}>
          <Download className="size-4" aria-hidden />
          Télécharger tous les projets
        </Button>
        <Button variant="secondary" disabled={state.step === "restoring"} onClick={() => input.current?.click()}>
          <Upload className="size-4" aria-hidden />
          Restaurer une sauvegarde
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          aria-label="Fichier de sauvegarde"
          className="hidden"
          onChange={(event) => {
            const [file] = event.target.files ?? [];
            // Le même fichier peut être choisi de nouveau.
            event.target.value = "";
            if (file) void read(file);
          }}
        />
      </div>

      {state.step === "idle" && state.message && <Notice tone="error">{state.message}</Notice>}

      {state.step === "choose" && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="font-medium text-ink">{state.projects.length === 1 ? "Un projet dans cette sauvegarde" : `${state.projects.length} projets dans cette sauvegarde`}</p>
          <ul className="mt-2 max-h-72 overflow-y-auto">
            {state.projects.map((project, i) => (
              <li key={i}>
                <label className="flex cursor-pointer items-baseline gap-3 rounded-lg px-2 py-2 hover:bg-canvas">
                  <input
                    type="checkbox"
                    checked={state.chosen.has(i)}
                    onChange={(event) => {
                      const chosen = new Set(state.chosen);
                      if (event.target.checked) chosen.add(i);
                      else chosen.delete(i);
                      setState({ ...state, chosen });
                    }}
                    className="size-4 translate-y-0.5 accent-navy"
                  />
                  <span className="min-w-0">
                    <span className="font-medium text-ink">{project.name}</span>
                    <span className="block text-xs text-ink-muted">
                      {project.city}, {plural(mainProgramOf(project).units.length, "logement")}
                      {project.scenarios.length > 1 && `, ${project.scenarios.length} scénarios`}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {state.damaged > 0 && <Notice tone="warning" className="mt-3">{plural(state.damaged, "projet abîmé", "projets abîmés")} dans ce fichier : impossible de {state.damaged > 1 ? "les" : "le"} restaurer.</Notice>}
          <p className="mt-3 text-xs text-ink-muted">De nouveaux projets sont créés : rien de ce qui existe n&apos;est remplacé.</p>
          <div className="mt-3 flex gap-3">
            <Button disabled={state.chosen.size === 0} onClick={() => void restore(state.projects.filter((_, i) => state.chosen.has(i)))}>
              Restaurer {plural(state.chosen.size, "projet")}
            </Button>
            <Button variant="quiet" onClick={() => setState({ step: "idle" })}>Annuler</Button>
          </div>
        </div>
      )}

      <div role="status">
        {state.step === "restoring" && <p>Restauration en cours : {state.done} sur {state.total}…</p>}
        {state.step === "done" && (
          <div className="rounded-xl border border-line bg-surface p-4">
            {state.restored.length > 0 && (
              <>
                <p className="font-medium text-ink">{state.restored.length === 1 ? "Projet restauré" : `${state.restored.length} projets restaurés`}</p>
                <ul className="mt-1.5 space-y-1">
                  {state.restored.map(({ id, name }) => (
                    <li key={id}><Link href={`/projets/${id}`} className="font-medium text-navy hover:underline">{name}</Link></li>
                  ))}
                </ul>
              </>
            )}
            {state.failed.length > 0 && <p className="mt-2 font-medium text-danger">Non restauré : {state.failed.join(", ")}. Réessayez dans un instant.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
