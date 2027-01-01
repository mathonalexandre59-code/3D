import { X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { french } from "@/components/ui/french";

const DURATION = 9_000;

/** Ce qu'un collègue vient de faire. S'efface tout seul. */
export function TeamNews({ id, text, onClose }: { id: number; text: string; onClose: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onClose(id), DURATION);
    return () => clearTimeout(timer);
  }, [id, onClose]);
  return (
    <div className="flex items-start gap-2 rounded-xl border border-line bg-surface py-2 pr-1.5 pl-4 text-sm shadow-float">
      <p className="min-w-0 flex-1 py-1 [overflow-wrap:anywhere]">{french(text)}</p>
      <button type="button" aria-label="Fermer ce message" onClick={() => onClose(id)} className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/**
 * Deux personnes ont changé la même chose : rien n'est choisi à la place de l'utilisateur. Le message
 * reste, sans bloquer l'écran : on peut finir son geste avant de répondre.
 */
export function TeamChoice({
  work,
  who,
  theirs,
  scenarioName,
  busy,
  error,
  onKeepBoth,
  onTakeTheirs,
}: {
  /** Ce que l'on modifie des deux côtés : « le logement A104 ». */
  work: string;
  /** « Léa a enregistré ». `null` : le scénario a été supprimé. */
  who: string | null;
  theirs: { number: number; summary: string } | null;
  scenarioName: string;
  busy: boolean;
  error: string | null;
  onKeepBoth: () => void;
  onTakeTheirs: () => void;
}) {
  return (
    <section aria-label="Deux versions à départager" className="rounded-xl border border-line bg-surface p-4 text-sm shadow-float">
      <div role="alert">
        <h2 className="font-semibold">{theirs ? `Vous modifiez ${work} en même temps` : french(`« ${scenarioName} » vient d'être supprimé`)}</h2>
        <p className="mt-1 text-ink-soft [overflow-wrap:anywhere]">
          {theirs
            ? french(`${who} la version ${theirs.number} : ${theirs.summary}. Votre travail, lui, n'est pas encore enregistré.`)
            : "Ce que vous n'aviez pas enregistré ne peut plus l'être dans ce scénario. Notez ce qui vous est utile avant de le quitter."}
        </p>
        {error && <p className="mt-2 font-medium text-danger">{error}</p>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {theirs && (
          <Button className="h-9 px-3.5" disabled={busy} title="Votre travail s'enregistre dans un nouveau scénario" onClick={onKeepBoth}>
            Garder les deux
          </Button>
        )}
        <Button variant="secondary" className="h-9 px-3.5" disabled={busy} onClick={onTakeTheirs}>
          {theirs ? "Abandonner la mienne" : "Quitter ce scénario"}
        </Button>
      </div>
    </section>
  );
}
