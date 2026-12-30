"use client";

import { clsx } from "clsx";
import { Download, FileText, Image as ImageIcon, Pencil, Trash2 } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { formatDate } from "@/components/format-date";
import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { DOCUMENT_FORMATS, MAX_DOCUMENTS, formatFileSize, type ProjectDocument } from "@/domain/documents";
import { PlanDropZone, PlanPicker, UploadProgress } from "./plan-picker";
import type { Documents } from "./use-documents";

/** L'onglet « Plans » : importer des fichiers et choisir celui que l'on consulte. */
export function DocumentList({
  documents: state,
  openId,
  onOpen,
}: {
  documents: Documents;
  openId: string | null;
  onOpen: (id: string) => void;
}) {
  const { documents, upload, errors, busy, canSave } = state;
  const isFull = documents.length >= MAX_DOCUMENTS;
  const add = async (files: File[]) => {
    const first = await state.importFiles(files);
    if (first) onOpen(first);
  };

  return (
    <PlanDropZone disabled={busy || isFull} onFiles={(files) => void add(files)} className="min-h-full px-3 py-4">
      <div className="space-y-4 px-2">
        <PlanPicker label="Importer un plan" multiple disabled={busy || isFull} onFiles={(files) => void add(files)} />
        {isFull && <Notice>Un projet est limité à {MAX_DOCUMENTS} documents. Supprimez-en un pour en importer un autre.</Notice>}
        {upload && (
          <UploadProgress
            label={upload.total > 1 ? `${upload.name} (${upload.position} sur ${upload.total})` : upload.name}
            progress={upload.progress}
          >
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
        {!canSave && <p className="text-xs text-ink-muted">Mode démonstration : vos fichiers restent dans ce navigateur, sans être enregistrés.</p>}
      </div>

      {documents.length === 0 ? (
        <p className="mt-6 px-2 text-sm text-ink-soft">
          Aucun plan pour l&apos;instant. Un plan importé s&apos;affiche à la place de la maquette, à côté des
          chiffres du programme.
        </p>
      ) : (
        <ul aria-label="Plans du projet" className="mt-5 space-y-1">
          {documents.map((document) => (
            <DocumentItem
              key={document.id}
              document={document}
              isOpen={document.id === openId}
              busy={busy}
              onOpen={() => onOpen(document.id)}
              onRename={(name) => state.rename(document.id, name)}
              onDownload={() => void state.download(document)}
              onDelete={() => void state.remove(document.id)}
            />
          ))}
        </ul>
      )}
      <p className="mt-5 px-2 text-xs text-ink-muted">
        Les dessins sont affichés, pas mesurés : aucune surface n&apos;en est déduite. Ouvrez-en un pour redessiner un logement par-dessus. Le texte d&apos;un PDF peut être lu dans « Consignes ».
      </p>
    </PlanDropZone>
  );
}

function DocumentItem({
  document,
  isOpen,
  busy,
  onOpen,
  onRename,
  onDownload,
  onDelete,
}: {
  document: ProjectDocument;
  isOpen: boolean;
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
      <li className="rounded-lg bg-canvas p-3">
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name")).trim();
            if (!name) return;
            void onRename(name).then((done) => done && setMode("view"));
          }}
        >
          <TextInput name="name" aria-label="Nom du plan" defaultValue={document.name} maxLength={120} autoFocus required autoComplete="off" />
          <Choices busy={busy} confirm="Renommer" type="submit" onCancel={() => setMode("view")} />
        </form>
      </li>
    );
  }
  if (mode === "delete") {
    return (
      <li className="space-y-3 rounded-lg bg-danger-tint p-3 text-sm">
        <p className="break-words">
          Supprimer «&nbsp;{document.name}&nbsp;» ? Le fichier sera effacé définitivement. Un logement redessiné dessus garde son tracé.
        </p>
        <Choices busy={busy} confirm="Supprimer" variant="danger" onClick={onDelete} onCancel={() => setMode("view")} />
      </li>
    );
  }
  return (
    <li className={clsx("rounded-lg transition-colors", isOpen ? "bg-tint" : "hover:bg-canvas")}>
      <button
        type="button"
        aria-pressed={isOpen}
        onClick={onOpen}
        className="flex w-full items-start gap-2.5 rounded-lg px-2 pt-2.5 pb-1 text-left text-sm"
      >
        <Icon className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />
        <span className={clsx("line-clamp-2 min-w-0 font-semibold break-words", isOpen && "text-navy")}>{document.name}</span>
      </button>
      <div className="flex items-center pr-1 pb-1 pl-8.5">
        <span className="min-w-0 flex-1 truncate text-xs text-ink-muted">
          {DOCUMENT_FORMATS[document.format].label} · {formatFileSize(document.size)} · {formatDate(document.createdAt)}
        </span>
        <IconButton label={`Renommer « ${document.name} »`} icon={Pencil} disabled={busy} onClick={() => setMode("rename")} />
        <IconButton label={`Télécharger « ${document.name} »`} icon={Download} onClick={onDownload} />
        <IconButton label={`Supprimer « ${document.name} »`} icon={Trash2} disabled={busy} onClick={() => setMode("delete")} />
      </div>
    </li>
  );
}

function Choices({ busy, confirm, onCancel, ...props }: { busy: boolean; confirm: string; onCancel: () => void } & ComponentProps<typeof Button>) {
  return (
    <div className="flex gap-2">
      <Button className="h-9 px-3" disabled={busy} {...props}>
        {confirm}
      </Button>
      <Button variant="secondary" className="h-9 px-3" onClick={onCancel}>
        Annuler
      </Button>
    </div>
  );
}

function IconButton({ label, icon: Icon, ...props }: { label: string; icon: typeof Pencil } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-50"
      {...props}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
