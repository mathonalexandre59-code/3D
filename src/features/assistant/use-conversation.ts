import { useCallback, useState } from "react";
import { interpretLocally, replyTo, type Reply } from "@/domain/assistant";
import type { ProgramRevision } from "@/domain/projects";
import { acceptChange, interpretMessage, type InterpretResult } from "@/server/assistant/actions";

type Proposal = Extract<Reply, { kind: "proposal" }>;
export type ProposalStatus = "pending" | "saving" | "accepted" | "refused" | "replaced";

export type Entry =
  | { id: number; kind: "user"; text: string }
  | { id: number; kind: "message"; text: string; suggestions: string[]; byAi: boolean }
  | {
      id: number;
      kind: "proposal";
      proposal: Proposal;
      /** La demande d'origine, et la version du programme sur laquelle elle a été calculée. */
      prompt: string;
      base: ProgramRevision;
      status: ProposalStatus;
      error?: string;
      byAi: boolean;
    };
export type ProposalEntry = Extract<Entry, { kind: "proposal" }>;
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

/** Résumé d'un échange pour l'IA : jamais plus que les quatre derniers messages. */
function recentHistory(entries: Entry[]) {
  return entries.slice(-4).map((entry) => ({
    role: entry.kind === "user" ? ("user" as const) : ("assistant" as const),
    content: (entry.kind === "proposal" ? `Proposition (${entry.status}) : ${entry.proposal.summary}` : entry.text).slice(0, 1000),
  }));
}

export function useConversation({
  projectId,
  revision,
  aiEnabled,
  canSave,
  onRevision,
}: {
  projectId: string;
  revision: ProgramRevision;
  aiEnabled: boolean;
  /** Faux en mode démonstration : la modification n'est appliquée qu'à l'écran. */
  canSave: boolean;
  onRevision: (revision: ProgramRevision) => void;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [thinking, setThinking] = useState(false);

  const add = useCallback((entry: NewEntry) => {
    setEntries((all) => {
      // Une seule proposition à la fois peut être acceptée : la plus récente.
      const previous: Entry[] =
        entry.kind === "proposal"
          ? all.map((e) => (e.kind === "proposal" && e.status === "pending" ? { ...e, status: "replaced" } : e))
          : all;
      return [...previous, { ...entry, id: all.length }];
    });
  }, []);
  const update = useCallback((id: number, change: Partial<ProposalEntry>) => {
    setEntries((all) => all.map((e) => (e.id === id && e.kind === "proposal" ? { ...e, ...change } : e)));
  }, []);

  const send = async (text: string) => {
    add({ kind: "user", text });
    const answer = (reply: Reply, byAi: boolean) =>
      add(
        reply.kind === "message"
          ? { ...reply, byAi }
          : { kind: "proposal", proposal: reply, prompt: text, base: revision, status: "pending", byAi },
      );

    // D'abord les règles gratuites, dans le navigateur. L'IA n'est appelée qu'ensuite.
    const local = interpretLocally(text, revision.program);
    if (local) return answer(replyTo(local, revision.program), false);
    let result: InterpretResult = { ok: false, reason: "not_configured" };
    if (aiEnabled) {
      setThinking(true);
      result = await interpretMessage({ projectId, text, history: recentHistory(entries) }).catch(() => ({
        ok: false,
        reason: "unavailable",
      }));
      setThinking(false);
    }
    if (result.ok) return answer(replyTo(result.interpretation, revision.program), true);
    const message = FAILURES[result.reason];
    add({ kind: "message", text: message, suggestions: message.endsWith(SIMPLE_ONLY) ? EXAMPLES : [], byAi: false });
  };

  const accept = async (entry: ProposalEntry) => {
    const { proposal, base, prompt } = entry;
    if (!canSave) {
      onRevision({
        id: crypto.randomUUID(),
        number: base.number + 1,
        summary: proposal.summary,
        prompt,
        createdAt: new Date().toISOString(),
        program: proposal.program,
      });
      return update(entry.id, { status: "accepted" });
    }
    update(entry.id, { status: "saving", error: undefined });
    const result = await acceptChange({
      projectId,
      baseRevisionId: base.id,
      request: proposal.request,
      prompt,
    }).catch(() => ({ status: "error" as const, message: "La connexion a échoué. Vérifiez votre réseau, puis réessayez." }));
    switch (result.status) {
      case "saved":
        onRevision(result.revision);
        return update(entry.id, { status: "accepted" });
      case "conflict":
        onRevision(result.revision);
        update(entry.id, { status: "replaced" });
        return add({
          kind: "message",
          text: `Le programme a été modifié entre-temps : ${result.revision.summary.toLowerCase()}. L'écran affiche maintenant la version ${result.revision.number}. Votre demande n'a pas été appliquée, vous pouvez la renvoyer.`,
          suggestions: [prompt],
          byAi: false,
        });
      case "error":
        return update(entry.id, { status: "pending", error: result.message });
    }
  };

  const refuse = (entry: ProposalEntry) => update(entry.id, { status: "refused" });

  const busy = thinking || entries.some((e) => e.kind === "proposal" && e.status === "saving");
  return { entries, thinking, busy, send, accept, refuse };
}
