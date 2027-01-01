"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import type { Project } from "@/domain/projects";
import { renameProject, type ActionResult } from "@/server/projects/actions";
import { CommuneField } from "../market/commune-field";

/** Le nom et la ville du projet. */
export function RenameDialog({ project, onClose }: { project: Pick<Project, "id" | "name" | "city" | "communeCode">; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(project.name);
  const [place, setPlace] = useState({ city: project.city, communeCode: project.communeCode });
  const [{ error, fieldErrors }, setResult] = useState<ActionResult>({});
  const [pending, startTransition] = useTransition();
  useEffect(() => dialog.current?.showModal(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await renameProject(project.id, { name, ...place }).catch((): ActionResult => ({ error: "La connexion a échoué. Vérifiez votre réseau, puis réessayez." }));
      if (result.error || result.fieldErrors) setResult(result);
      else onClose();
    });
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="rename-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] overflow-visible rounded-xl bg-surface p-6 text-left text-ink shadow-float backdrop:bg-ink/40"
    >
      <form onSubmit={submit} noValidate>
        <h2 id="rename-title" className="font-display text-lg font-semibold">Renommer le projet</h2>
        <div className="mt-5 space-y-5">
          <Field id="rename-name" label="Nom du projet" error={fieldErrors?.name}>
            {(props) => <TextInput {...props} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />}
          </Field>
          <Field id="rename-city" label="Ville" error={fieldErrors?.city} hint={place.communeCode ? "Commune reconnue." : "Choisissez-la dans la liste pour obtenir ses données de marché."}>
            {(props) => (
              <CommuneField
                {...props}
                value={place.city}
                onType={(city) => setPlace({ city, communeCode: null })}
                onSelect={(commune) => setPlace({ city: commune.name, communeCode: commune.code })}
              />
            )}
          </Field>
        </div>
        {error && !fieldErrors && <Notice tone="error" className="mt-4">{error}</Notice>}
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
        </div>
      </form>
    </dialog>
  );
}
