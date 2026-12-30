"use client";

import { Download, FileText, Image as ImageIcon, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { formatDate } from "@/components/format-date";
import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/ui/field";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { Screen } from "@/components/ui/screen";
import { DOCUMENT_FORMATS, MAX_DOCUMENTS, formatFileSize, type ProjectDocument } from "@/domain/documents";
import { FORMATS_HINT, PlanDropZone, PlanPicker, UploadProgress } from "./plan-picker";
import type { Documents } from "./use-documents";

/** L'écran « Plans » : importer des fichiers et choisir celui que l'on consulte. */
export function DocumentList({ documents: state, onOpen }: { documents: Documents; onOpen: (id: string) => void }) {
  const { documents, upload, errors, busy, canSave } = state;
  const isFull = documents.length >= MAX_DOCUMENTS;
  const add = async (files: File[]) => {
    const first = await state.importFiles(files);
    if (first) onOpen(first);
  };
  const picker = <PlanPicker label="Importer un plan" multiple hint={null} isPrimary disabled={busy || isFull} onFiles={(files) => void add(files)} />;

  return (
    <PlanDropZone disabled={busy || isFull} onFiles={(files) => void add(files)} className="h-full">
      <Screen title="Plans" lead="Consultez un plan, redessinez un logement par-dessus, ou lisez le texte d'un PDF dans « Consignes »." actions={documents.length > 0 && picker}>
        <div className="max-w-3xl space-y-4">
          {isFull && <Notice>Un projet est limité à {MAX_DOCUMENTS} documents. Supprimez-en un pour en importer un autre.</Notice>}
          {upload && (
            <UploadProgress label={upload.total > 1 ? `${upload.name} (${upload.position} sur ${upload.total})` : upload.name} progress={upload.progress}>
              <button type="button" onClick={state.cancelUpload} className="font-semibold text-navy underline underline-offset-4">
                Annuler
              </button>
            </UploadProgress>
          )}
          {errors.map((message) => (
            <Notice key={message} tone="error" className="break-words">
              {message}
            </Notice>
          ))}
          {documents.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-line-strong px-6 py-14 text-center">
              <FileText className="size-8 text-line-strong" aria-hidden />
              <p className="mt-3 font-semibold">Aucun plan pour l&apos;instant</p>
              <p className="mt-1 mb-5 text-sm text-ink-soft">Déposez un fichier ici, ou choisissez-le sur votre ordinateur. {FORMATS_HINT}</p>
              {picker}
            </div>
          ) : (
            <ul aria-label="Plans du projet" className="divide-y divide-line border-y border-line">
              {documents.map((document) => (
                <DocumentItem
                  key={document.id}
                  document={document}
                  busy={busy}
                  onOpen={() => onOpen(document.id)}
                  onRename={(name) => state.rename(document.id, name)}
                  onDownload={() => void state.download(document)}
                  onDelete={() => void state.remove(document.id)}
                />
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-muted">
            Les dessins sont affichés, pas mesurés : aucune surface n&apos;en est déduite.
            {!canSave && " Mode démonstration : vos fichiers restent dans ce navigateur, sans être enregistrés."}
          </p>
        </div>
      </Screen>
    </PlanDropZone>
  );
}

function DocumentItem({
  document,
  busy,
  onOpen,
  onRename,
  onDownload,
  onDelete,
}: {
  document: ProjectDocument;
  busy: boolean;
  onOpen: () => void;
  onRename: (name: string) => Promise<boolean>;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const Icon = document.format === "pdf" ? FileText : ImageIcon;

  if (mode === "rename") {
    return (
      <li className="py-3">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name")).trim();
            if (!name) return;
            void onRename(name).then((done) => done && setMode("view"));
          }}
        >
          <div className="min-w-56 flex-1">
            <TextInput name="name" aria-label="Nom du plan" defaultValue={document.name} maxLength={120} autoFocus required autoComplete="off" />
          </div>
          <Choices busy={busy} confirm="Renommer" type="submit" onCancel={() => setMode("view")} />
        </form>
      </li>
    );
  }
  if (mode === "delete") {
    return (
      <li className="my-2 space-y-3 rounded-lg bg-danger-tint p-4 text-sm">
        <p className="break-words">
          Supprimer «&nbsp;{document.name}&nbsp;» ? Le fichier sera effacé définitivement. Un logement redessiné dessus garde son tracé.
        </p>
        <Choices busy={busy} confirm="Supprimer" variant="danger" onClick={onDelete} onCancel={() => setMode("view")} />
      </li>
    );
  }
  return (
    <li className="flex items-center gap-1">
      <button type="button" aria-label={document.name} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-3.5 text-left transition-colors hover:bg-canvas">
        <Icon className="size-5 shrink-0 text-ink-muted" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{document.name}</span>
          <span className="block truncate text-xs text-ink-muted">
            {DOCUMENT_FORMATS[document.format].label} · {formatFileSize(document.size)} · {formatDate(document.createdAt)}
          </span>
        </span>
      </button>
      <Menu
        label={`Actions sur « ${document.name} »`}
        triggerClassName="grid size-9 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
        className="top-full right-0 mt-1 w-48"
        trigger={() => (
          <>
            <MoreHorizontal className="size-5" aria-hidden />
            <span className="sr-only">Actions sur « {document.name} »</span>
          </>
        )}
      >
        {(close) => (
          <>
            <MenuItem icon={Pencil} disabled={busy} onClick={() => setMode("rename")}>
              Renommer
            </MenuItem>
            <MenuItem
              icon={Download}
              onClick={() => {
                close();
                onDownload();
              }}
            >
              Télécharger
            </MenuItem>
            <MenuLine />
            <MenuItem icon={Trash2} danger disabled={busy} onClick={() => setMode("delete")}>
              Supprimer
            </MenuItem>
          </>
        )}
      </Menu>
    </li>
  );
}

function Choices({ busy, confirm, onCancel, ...props }: { busy: boolean; confirm: string; onCancel: () => void } & ComponentProps<typeof Button>) {
  return (
    <div className="flex gap-2">
      <Button disabled={busy} {...props}>
        {confirm}
      </Button>
      <Button variant="secondary" onClick={onCancel}>
        Annuler
      </Button>
    </div>
  );
}
