import { useCallback, useEffect, useRef, useState } from "react";
import {
  interpretLocally,
  reconcileEntries,
  recentEntries,
  replyTo,
  replyToHistory,
  type Entry,
  type Interpretation,
  type ProposalEntry,
  type Reply,
} from "@/domain/assistant";
import { interpretMessage, saveConversation, type InterpretResult } from "@/server/assistant/actions";
import type { ProgramHistory } from "../workspace/use-program-history";

type NewEntry = Entry extends infer E ? (E extends Entry ? Omit<E, "id"> : never) : never;

export const EXAMPLES = [
  "Remplace 5 T2 par 5 T3",
  "Réduis la surface des T2 à 45\u00a0m²",
  "Ajoute 3 T4",
  "Quels sont les points de vigilance ?",
];

const SIMPLE_ONLY = "Je comprends les demandes simples, comme celles-ci :";
const FAILURES: Record<Extract<InterpretResult, { ok: false }>["reason"], string> = {
  not_configured: `Je n'ai pas compris cette demande. ${SIMPLE_ONLY}`,
  forbidden: "Votre accès permet de consulter ce projet, pas de demander des modifications.",
  budget: `Le budget mensuel de l'IA est atteint. ${SIMPLE_ONLY}`,
  quota: `Le crédit ou le plafond du compte OpenAI est atteint. ${SIMPLE_ONLY}`,
  rate: "Vous avez envoyé beaucoup de demandes en peu de temps. Réessayez dans une minute.",
  unavailable: `L'IA ne répond pas pour le moment. Réessayez dans un instant. ${SIMPLE_ONLY}`,
  unusable_answer: "Je n'ai pas réussi à interpréter cette demande. Pouvez-vous la formuler autrement ?",
};

const STATUS_FOR_AI = { pending: "en attente", accepted: "acceptée", refused: "refusée", replaced: "non appliquée" };

/** Résumé d'un échange pour l'IA : jamais plus que les quatre derniers messages. */
function recentHistory(entries: Entry[]) {
  return entries.slice(-4).map((entry) => ({
    role: entry.kind === "user" ? ("user" as const) : ("assistant" as const),
    content: (entry.kind === "proposal"
      ? `Proposition ${STATUS_FOR_AI[entry.status]} : ${entry.proposal.summary}`
      : entry.text
    ).slice(0, 1000),
  }));
}

export function useConversation({
  projectId,
  initialEntries,
  program: { revision, history, load, commit, committing },
  aiEnabled,
  canSave,
  onProposal,
}: {
  projectId: string;
  initialEntries: Entry[];
  program: ProgramHistory;
  aiEnabled: boolean;
  canSave: boolean;
  /** Une proposition vient d'arriver : l'écran peut la montrer dans la maquette. */
  onProposal: () => void;
}) {
  const [entries, setEntries] = useState<Entry[]>(() => reconcileEntries(initialEntries, history));
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<{ entryId: number; message: string } | null>(null);
  /** La dernière conversation dont l'enregistrement est confirmé. */
  const [savedEntries, setSavedEntries] = useState(entries);
  const [saveFailed, setSaveFailed] = useState(false);
  const busy = thinking || committing;

  /** La seule proposition que l'on peut encore accepter : elle porte sur la version affichée. */
  const pending =
    entries.findLast(
      (e): e is ProposalEntry => e.kind === "proposal" && e.status === "pending" && e.baseRevisionId === revision.id,
    ) ?? null;

  const add = useCallback((entry: NewEntry) => {
    setEntries((all) => {
      const previous: Entry[] =
        entry.kind === "proposal"
          ? all.map((e) => (e.kind === "proposal" && e.status === "pending" ? { ...e, status: "replaced" } : e))
          : all;
      return recentEntries([...previous, { ...entry, id: (all.at(-1)?.id ?? -1) + 1 }]);
    });
  }, []);
  const note = useCallback(
    (text: string, suggestions: string[] = []) => add({ kind: "message", text, suggestions, table: null, byAi: false }),
    [add],
  );
  const update = (id: number, change: Partial<ProposalEntry>) =>
    setEntries((all) => all.map((e) => (e.id === id && e.kind === "proposal" ? { ...e, ...change } : e)));

  // Enregistre la conversation après chaque échange terminé, jamais au milieu.
  const sent = useRef(entries);
  useEffect(() => {
    if (!canSave || busy || entries === sent.current) return;
    sent.current = entries;
    void saveConversation(projectId, entries)
      .catch(() => false)
      .then((ok) => {
        setSaveFailed(!ok);
        if (ok) setSavedEntries(entries);
      });
  }, [projectId, entries, busy, canSave]);

  const reply = async (interpretation: Interpretation): Promise<Reply> =>
    interpretation.kind === "history"
      ? replyToHistory(interpretation, { current: revision, history, load })
      : replyTo(interpretation, revision.program);

  const send = async (text: string) => {
    add({ kind: "user", text });
    setError(null);
    setThinking(true);
    try {
      // D'abord les règles gratuites, dans le navigateur. L'IA n'est appelée qu'ensuite.
      const local = interpretLocally(text, revision.program);
      const result: InterpretResult = local
        ? { ok: true, interpretation: local }
        : aiEnabled
          ? await interpretMessage({ projectId, text, history: recentHistory(entries) })
          : { ok: false, reason: "not_configured" };
      if (!result.ok) {
        const failure = FAILURES[result.reason];
        return note(failure, failure.endsWith(SIMPLE_ONLY) ? EXAMPLES : []);
      }
      const { interpretation } = result;
      if (pending && interpretation.kind === "history" && interpretation.action === "undo") {
        // « Annule » alors qu'une proposition attend : c'est elle que l'on écarte.
        update(pending.id, { status: "refused" });
        return note("La proposition en attente est écartée, rien n'a changé.");
      }
      const answer = await reply(interpretation);
      if (answer.kind === "message") return add({ ...answer, byAi: !local });
      add({ ...answer, prompt: text, baseRevisionId: revision.id, status: "pending", saved: null, byAi: !local });
      onProposal();
    } catch {
      note("La connexion a échoué. Vérifiez votre réseau, puis réessayez.", [text]);
    } finally {
      setThinking(false);
    }
  };

  /** Explique dans la conversation qu'un collègue a changé le programme. */
  const reportConflict = (current: { number: number; summary: string }, retry: string[]) =>
    note(
      `Le programme a été modifié entre-temps (« ${current.summary} »). L'écran affiche maintenant la version ${current.number}. Votre demande n'a pas été appliquée, vous pouvez la renvoyer.`,
      retry,
    );

  const accept = async (entry: ProposalEntry) => {
    setError(null);
    const result = await commit(entry.proposal.action, entry.prompt);
    if (result.status === "error") return setError({ entryId: entry.id, message: result.message });
    if (result.status === "saved") {
      const { id, number } = result.revision;
      return update(entry.id, { status: "accepted", saved: { id, number } });
    }
    update(entry.id, { status: "replaced" });
    reportConflict(result.revision, [entry.prompt]);
  };

  const refuse = (entry: ProposalEntry) => update(entry.id, { status: "refused" });
  const clear = () => setEntries([]);

  const isSaved = savedEntries === entries;
  return { entries, pending, thinking, busy, error, isSaved, saveFailed, send, accept, refuse, clear, note, reportConflict };
}
export type Conversation = ReturnType<typeof useConversation>;
