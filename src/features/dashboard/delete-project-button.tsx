"use client";

import { Trash2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { deleteProject } from "@/server/projects/actions";

export function DeleteProjectButton({ id, name }: { id: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const result = await deleteProject(id);
      if (result.error) setError(result.error);
      else dialog.current?.close();
    });

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="rounded-md p-2 text-ink-muted transition-colors hover:bg-danger-tint hover:text-danger"
        aria-label={`Supprimer le projet ${name}`}
      >
        <Trash2 className="size-4" aria-hidden />
      </button>
      <dialog
        ref={dialog}
        onClose={() => setError(undefined)}
        aria-labelledby={`delete-${id}`}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-surface p-6 text-left whitespace-normal text-ink shadow-float backdrop:bg-ink/40"
      >
        <h2 id={`delete-${id}`} className="font-display text-lg font-semibold">
          Supprimer «&nbsp;{name}&nbsp;»&nbsp;?
        </h2>
        <p className="mt-2 text-sm text-ink-soft">
          Le projet, ses scénarios, son historique et ses plans seront effacés définitivement.
        </p>
        {error && (
          <Notice tone="error" className="mt-4">
            {error}
          </Notice>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            Conserver
          </Button>
          <Button variant="danger" onClick={confirm} disabled={pending}>
            {pending ? "Suppression…" : "Supprimer le projet"}
          </Button>
        </div>
      </dialog>
    </>
  );
}
