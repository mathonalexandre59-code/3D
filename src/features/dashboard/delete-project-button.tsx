"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteProject } from "@/server/projects/actions";

export function DeleteProjectButton({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md p-2 text-ink-muted transition-colors hover:bg-danger-tint hover:text-danger"
        aria-label={`Supprimer le projet ${name}`}
      >
        <Trash2 className="size-4" aria-hidden />
      </button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Supprimer « ${name} » ?`}
        confirmLabel="Supprimer le projet"
        pendingLabel="Suppression…"
        onConfirm={() => deleteProject(id)}
      >
        Le projet, ses scénarios, son historique et ses plans seront effacés définitivement.
      </ConfirmDialog>
    </>
  );
}
