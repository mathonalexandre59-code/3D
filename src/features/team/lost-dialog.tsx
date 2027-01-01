import { useEffect, useRef } from "react";
import { ButtonLink } from "@/components/ui/button";

/** Le projet ouvert n'est plus accessible : rien de ce que l'on y ferait ne serait enregistré. */
export function LostDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => event.preventDefault()}
      aria-labelledby="lost-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-surface p-6 text-ink shadow-float backdrop:bg-ink/40"
    >
      <h2 id="lost-title" className="font-display text-lg font-semibold">Vous n&apos;avez plus accès à ce projet</h2>
      <p className="mt-2 text-sm text-ink-soft">Il a été supprimé, ou son propriétaire a retiré votre accès. Ce que vous aviez déjà enregistré y reste.</p>
      <div className="mt-6 flex justify-end">
        <ButtonLink href="/projets">Ouvrir mes projets</ButtonLink>
      </div>
    </dialog>
  );
}
