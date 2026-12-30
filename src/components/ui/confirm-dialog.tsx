"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { Button } from "./button";
import { Notice } from "./notice";

/** Avant une action irréversible : explique ce qui sera perdu, puis demande l'accord. */
export function ConfirmDialog({
  open,
  onClose,
  title,
  children,
  confirmLabel,
  pendingLabel,
  cancelLabel = "Conserver",
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Ce qui va être effacé. */
  children: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  cancelLabel?: string;
  onConfirm: () => Promise<{ error?: string }>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);

  const confirm = () =>
    startTransition(async () => {
      const result = await onConfirm();
      if (result?.error) setError(result.error);
      else onClose();
    });

  return (
    <dialog
      ref={dialog}
      onClose={() => {
        setError(undefined);
        onClose();
      }}
      aria-labelledby={titleId}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-surface p-6 text-left whitespace-normal text-ink shadow-float backdrop:bg-ink/40"
    >
      <h2 id={titleId} className="font-display text-lg font-semibold">
        {title}
      </h2>
      <p className="mt-2 text-sm text-ink-soft">{children}</p>
      {error && (
        <Notice tone="error" className="mt-4">
          {error}
        </Notice>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button variant="danger" onClick={confirm} disabled={pending}>
          {pending ? pendingLabel : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
