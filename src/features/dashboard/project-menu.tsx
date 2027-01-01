"use client";

import { Download, LogOut, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import type { Project } from "@/domain/projects";
import { deleteProject } from "@/server/projects/actions";
import { leaveProject } from "@/server/team/actions";
import { downloadBackup } from "./download-backup";
import { RenameDialog } from "./rename-dialog";

/** Les actions rares d'un projet, sur sa carte. */
export function ProjectMenu({
  project,
  isGuest,
  isShared,
}: {
  project: Pick<Project, "id" | "name" | "city" | "communeCode">;
  /** Vrai si le projet appartient à quelqu'un d'autre : on peut le quitter, pas le supprimer. */
  isGuest: boolean;
  isShared: boolean;
}) {
  const [open, setOpen] = useState<"rename" | "delete" | "leave" | null>(null);
  const { id, name } = project;
  return (
    <>
      <Menu
        label={`Actions du projet ${name}`}
        title="Plus d'actions"
        triggerClassName="grid size-9 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-tint hover:text-navy aria-expanded:bg-tint aria-expanded:text-navy"
        className="right-0 bottom-full mb-1.5 w-64"
        trigger={() => (
          <>
            <MoreHorizontal className="size-5" aria-hidden />
            <span className="sr-only">Actions du projet {name}</span>
          </>
        )}
      >
        {(close) => (
          <>
            <MenuItem icon={Pencil} onClick={() => (close(), setOpen("rename"))}>Renommer</MenuItem>
            <MenuItem icon={Download} onClick={() => (close(), downloadBackup(id))}>Télécharger une sauvegarde</MenuItem>
            <MenuLine />
            {isGuest ? (
              <MenuItem icon={LogOut} danger onClick={() => (close(), setOpen("leave"))}>Quitter le projet</MenuItem>
            ) : (
              <MenuItem icon={Trash2} danger onClick={() => (close(), setOpen("delete"))}>Supprimer</MenuItem>
            )}
          </>
        )}
      </Menu>
      {open === "rename" && <RenameDialog project={project} onClose={() => setOpen(null)} />}
      <ConfirmDialog
        open={open === "delete"}
        onClose={() => setOpen(null)}
        title={`Supprimer « ${name} » ?`}
        confirmLabel="Supprimer le projet"
        pendingLabel="Suppression…"
        onConfirm={() => deleteProject(id)}
      >
        Le projet, ses scénarios, son historique et ses plans seront effacés définitivement{isShared && ", pour toutes les personnes qui y participent"}.
      </ConfirmDialog>
      <ConfirmDialog
        open={open === "leave"}
        onClose={() => setOpen(null)}
        title={`Quitter « ${name} » ?`}
        cancelLabel="Rester"
        confirmLabel="Quitter le projet"
        pendingLabel="Un instant…"
        onConfirm={() => leaveProject(id)}
      >
        Le projet ne sera plus dans votre liste. Ce que vous y avez enregistré reste aux autres participants. Pour revenir, il faudra une
        nouvelle invitation.
      </ConfirmDialog>
    </>
  );
}
