import { PanelLeftClose, SendHorizontal, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components/ui/notice";
import { french } from "@/components/ui/french";
import { MAX_MESSAGE_LENGTH, type DecisionEntry } from "@/domain/assistant";
import { MAX_SCENARIOS, type Scenario } from "@/domain/projects";
import { ComparisonRows } from "./comparison-table";
import { EditCard } from "./edit-card";
import { ProposalCard } from "./proposal-card";
import { VariantsCard } from "./variants-card";
import type { Conversation } from "./use-conversation";

function Suggestions({ items, disabled, onChoose }: { items: string[]; disabled: boolean; onChoose: (text: string) => void }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((text) => (
        <li key={text}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChoose(text)}
            className="rounded-lg bg-tint/70 px-3 py-2 text-left text-sm font-medium text-navy transition-colors hover:bg-tint disabled:opacity-50"
          >
            {text}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** La conversation : l'utilisateur demande, le moteur propose, l'utilisateur valide. */
export function AssistantPanel({
  brief,
  conversation,
  scenarios,
  activeScenarioId,
  activeRevisionIds,
  canSave,
  shownVariantId,
  currentRevisionId,
  onUndo,
  onShowProposal,
  onShowVariant,
  onCompare,
  onFold,
  inside,
  subject,
}: {
  brief: string;
  conversation: Conversation;
  scenarios: readonly Scenario[];
  activeScenarioId: string;
  /** Les versions du scénario affiché qui n'ont pas été annulées. */
  activeRevisionIds: ReadonlySet<string>;
  canSave: boolean;
  /** La variante proposée visible dans la maquette. */
  shownVariantId: string | null;
  currentRevisionId: string;
  /** Annule la dernière modification, s'il y en a une. */
  onUndo: (() => void) | null;
  onShowProposal: () => void;
  onShowVariant: (id: string) => void;
  onCompare: () => void;
  /** Replie la conversation, sur grand écran. */
  onFold: () => void;
  /** Le logement ouvert : le dernier changement demandé, que l'on peut annuler, et où le regarder. */
  inside: { lastKey: string | null; onUndo: () => void; onShowPlan: () => void; onShowModel?: () => void };
  /** Ce qui est choisi à l'écran, et dont la prochaine phrase peut parler sans le nommer. */
  subject: { name: string; onClear: () => void } | null;
}) {
  const { entries, useful, unplaced, placeholder, pending, thinking, busy, error, isSaved, saveFailed, send, accept, acceptApart, createVariants, refuse, clear } =
    conversation;
  const [clearing, setClearing] = useState(false);
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const last = entries.at(-1);
  /** Le nom du scénario concerné par une décision, s'il n'est pas affiché. Vide s'il a été supprimé. */
  const otherScenario = ({ scenarioId }: DecisionEntry) =>
    scenarioId === null || scenarioId === activeScenarioId
      ? null
      : (scenarios.find((s) => s.id === scenarioId)?.name ?? "");
  const lastStatus = last && "status" in last ? last.status : null;
  /** Des idées au-dessus de la saisie, sauf si la dernière réponse en donne déjà ou attend une décision. */
  const showsUseful = entries.length > 0 && !pending && !busy && (unplaced !== null || (useful.length > 0 && !((last?.kind === "message" || last?.kind === "edit") && last.suggestions.length > 0)));

  useEffect(() => {
    // « nearest » montre le début d'une réponse trop haute pour tenir à l'écran.
    // On suit le dernier message, et non leur nombre : il ne change plus une fois la conversation pleine.
    log.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [last?.id, thinking, lastStatus]);

  const submit = (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || busy) return;
    setText("");
    void send(trimmed);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center gap-0.5 border-b border-line pr-1.5 pl-4">
        <h2 className="font-display mr-auto text-base font-semibold">Assistant</h2>
        {entries.length > 0 &&
          (clearing ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clear();
                  setClearing(false);
                }}
                className="rounded-lg px-2.5 py-2 text-sm font-semibold text-danger hover:bg-danger-tint disabled:opacity-50"
              >
                Effacer
              </button>
              <button
                type="button"
                onClick={() => setClearing(false)}
                className="rounded-lg px-2.5 py-2 text-sm font-semibold text-ink-soft hover:bg-canvas"
              >
                Garder
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setClearing(true)}
              aria-label="Effacer la conversation"
              title="Effacer la conversation (les versions du programme sont conservées)"
              className="grid size-9 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          ))}
        <button
          type="button"
          onClick={onFold}
          aria-label="Replier l'assistant"
          title="Replier l'assistant"
          className="grid size-9 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink max-lg:hidden"
        >
          <PanelLeftClose className="size-[18px]" aria-hidden />
        </button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-4 text-sm leading-relaxed">
        {brief && (
          <details className="mb-4">
            <summary className="w-fit cursor-pointer font-medium text-ink-soft hover:text-ink">Brief du projet</summary>
            <p className="mt-2 border-l-2 border-line pl-3 whitespace-pre-line text-ink-soft">{brief}</p>
          </details>
        )}
        {entries.length === 0 && (
          <>
            <p className="text-ink-soft">Écrivez ce que vous voulez changer. Je le chiffre, puis vous décidez : rien ne change sans votre accord.</p>
            <div className="mt-3">
              <Suggestions items={useful.slice(0, 3)} disabled={busy} onChoose={submit} />
            </div>
          </>
        )}

        <div ref={log} role="log" aria-label="Conversation" data-saved={isSaved} className="space-y-4 *:scroll-my-4">
          {entries.map((entry) => {
            if (entry.kind === "user") {
              return (
                <p key={entry.id} className="ml-8 w-fit max-w-full justify-self-end rounded-xl rounded-br-sm bg-navy px-3.5 py-2.5 break-words whitespace-pre-line text-white">
                  {entry.text}
                </p>
              );
            }
            const isPending = entry === pending;
            const saving = isPending && busy && !thinking;
            return (
              <div key={entry.id}>
                {entry.kind === "variants" ? (
                  <>
                    <VariantsCard
                      entry={entry}
                      open={isPending}
                      saving={saving}
                      disabled={busy}
                      canSave={canSave}
                      shownId={shownVariantId}
                      otherScenario={otherScenario(entry)}
                      onShow={onShowVariant}
                      onCompare={onCompare}
                      onCreate={(ids) => void createVariants(entry, ids)}
                      onRefuse={() => refuse(entry)}
                    />
                    {error?.entryId === entry.id && (
                      <Notice tone="error" className="mt-2">
                        {error.message}
                      </Notice>
                    )}
                  </>
                ) : entry.kind === "edit" ? (
                  <>
                    <EditCard
                      entry={entry}
                      disabled={busy}
                      onUndo={entry.key === inside.lastKey ? inside.onUndo : undefined}
                      onShowPlan={inside.onShowPlan}
                      onShowModel={inside.onShowModel}
                    />
                    {entry.suggestions.length > 0 && entry === last && (entry.status === "draft" || entry.status === "saved") && (
                      <div className="mt-2">
                        <Suggestions items={entry.suggestions} disabled={busy} onChoose={submit} />
                      </div>
                    )}
                  </>
                ) : entry.kind === "message" ? (
                  <>
                    <p className="break-words whitespace-pre-line">{french(entry.text)}</p>
                    {entry.table && (
                      <div className="mt-3 rounded-xl border border-line">
                        <ComparisonRows caption={`${entry.table.before} et ${entry.table.after}`} showHeader {...entry.table} />
                      </div>
                    )}
                    {entry.suggestions.length > 0 && entry === last && (
                      <div className="mt-3">
                        <Suggestions items={entry.suggestions} disabled={busy} onChoose={submit} />
                      </div>
                    )}
                  </>
                ) : (
                  <ProposalCard
                    entry={entry}
                    open={isPending}
                    saving={saving}
                    undone={
                      entry.saved !== null &&
                      (entry.scenarioId ?? activeScenarioId) === activeScenarioId &&
                      !activeRevisionIds.has(entry.saved.id)
                    }
                    otherScenario={otherScenario(entry)}
                    canSave={canSave}
                    disabled={busy}
                    error={error?.entryId === entry.id ? error.message : undefined}
                    onShowModel={onShowProposal}
                    onAccept={() => void accept(entry)}
                    onAcceptApart={
                      entry.proposal.action.type === "change" && scenarios.length < MAX_SCENARIOS
                        ? () => void acceptApart(entry)
                        : undefined
                    }
                    onUndo={
                      onUndo && entry.saved?.id === currentRevisionId && entry.proposal.action.type === "change"
                        ? onUndo
                        : undefined
                    }
                    quantity={isPending ? conversation.quantity : null}
                    onQuantity={(value) => conversation.resize(entry, value)}
                    onJoin={isPending && conversation.join ? () => conversation.join?.(entry) : undefined}
                    onRefuse={() => refuse(entry)}
                    onEdit={() => {
                      setText(entry.prompt);
                      input.current?.focus();
                    }}
                  />
                )}
                {entry.byAi && <p className="mt-1.5 text-xs text-ink-muted">Demande interprétée par l&apos;IA</p>}
              </div>
            );
          })}
          {thinking && <p className="animate-pulse text-ink-muted">Analyse de votre demande…</p>}
          {saveFailed && (
            <p className="text-xs text-ink-muted">
              La conversation n&apos;a pas pu être enregistrée. Les versions du programme, elles, le sont.
            </p>
          )}
        </div>
      </div>

      <form
        className="space-y-2 border-t border-line p-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(text);
        }}
      >
        {showsUseful && (
          <div role="group" aria-label="Idées de demandes">
            <Suggestions items={unplaced ? [unplaced] : useful.slice(0, 2)} disabled={busy} onChoose={submit} />
          </div>
        )}
        {subject && (
          <p className="flex w-fit max-w-full items-center rounded-lg border border-line-strong pl-2.5 text-[13px] text-ink-soft">
            <span className="truncate">
              À propos de <span className="font-semibold text-ink">{subject.name}</span>
            </span>
            <button type="button" aria-label={`Ne plus parler de ${subject.name}`} title="Ne plus en parler" onClick={subject.onClear} className="grid size-7 shrink-0 place-items-center rounded-lg text-ink-muted hover:text-ink">
              <X className="size-3.5" aria-hidden />
            </button>
          </p>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface p-1.5 pl-3 focus-within:outline-2 focus-within:outline-[#1d5bbf]">
          <textarea
            ref={input}
            value={text}
            rows={2}
            maxLength={MAX_MESSAGE_LENGTH}
            aria-label="Message à l'assistant"
            placeholder={placeholder}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              submit(text);
            }}
            className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-sm outline-none placeholder:text-ink-muted"
          />
          <button
            type="submit"
            aria-label="Envoyer"
            disabled={busy || !text.trim()}
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-navy text-white transition-colors hover:bg-navy-deep disabled:bg-line disabled:text-ink-muted"
          >
            <SendHorizontal className="size-4" aria-hidden />
          </button>
        </div>
      </form>
    </div>
  );
}
