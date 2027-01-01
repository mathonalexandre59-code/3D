import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  asksWhatChanges,
  buildProposal,
  completeAnswer,
  exampleRequests,
  exportRequested,
  interpretChoice,
  interpretDecision,
  interpretFollowUp,
  interpretLocally,
  interpretUnitSteps,
  isDecision,
  landToFind,
  listChangedUnits,
  reconcileEntries,
  recentEntries,
  renewProposal,
  replyTo,
  replyToBrief,
  replyToHistory,
  replyToMarket,
  replyToScenario,
  replyToVariants,
  quantityOf,
  sayRequest,
  unplacedRequest,
  usefulRequests,
  viewRequested,
  withQuantity,
  type DecisionEntry,
  type EditEntry,
  type Entry,
  type ExportRequest,
  type InteriorSteps,
  type Pointed,
  type ProposalEntry,
  type Reply,
  type Thread,
  type Understood,
  type VariantItem,
  type VariantsEntry,
  type ViewRequest,
} from "@/domain/assistant";
import { applyChange, combineRequests, describeChange, unitChanges, type ChangeRequest } from "@/domain/changes";
import type { MarketProfile } from "@/domain/market";
import { computeMetrics } from "@/domain/program";
import { nextScenarioNames, type ProgramRevision } from "@/domain/projects";
import { interpretMessage, saveConversation, type InterpretResult } from "@/server/assistant/actions";
import type { Scenarios } from "../workspace/use-scenarios";

/** Ce que répond une demande faite dans un logement : un message, ou un changement du plan et ses effets. */
export type InsideAnswer = { text: string; suggestions: string[] } | { edit: Omit<EditEntry, "id" | "kind" | "status" | "byAi"> };
type NewEntry = Entry extends infer E ? (E extends Entry ? Omit<E, "id"> : never) : never;

const SIMPLE_ONLY = "Je comprends les demandes simples, comme celles-ci :";
const FAILURES: Record<Extract<InterpretResult, { ok: false }>["reason"], string> = {
  not_configured: `Je n'ai pas compris cette demande. ${SIMPLE_ONLY}`,
  forbidden: "Votre accès permet de consulter ce projet, pas de demander des modifications.",
  budget: `Le budget mensuel de l'IA est atteint. ${SIMPLE_ONLY}`,
  access: `OpenAI refuse la clé de l'application. Le bouton « Tester l'IA » de la page Paramètres dit pourquoi. ${SIMPLE_ONLY}`,
  quota: `Le crédit ou le plafond du compte OpenAI est atteint. ${SIMPLE_ONLY}`,
  rate: "Vous avez envoyé beaucoup de demandes en peu de temps. Réessayez dans une minute.",
  unavailable: `L'IA ne répond pas pour le moment. Réessayez dans un instant. ${SIMPLE_ONLY}`,
  unusable_answer: "Je n'ai pas réussi à interpréter cette demande. Pouvez-vous la formuler autrement ?",
};

const WAITING = "Un collègue a enregistré une version qui s'oppose à votre travail en cours. Choisissez d'abord ce que vous gardez, en haut de l'écran.";

const STATUS_FOR_AI = { pending: "en attente", accepted: "acceptée", refused: "refusée", replaced: "non appliquée", revised: "corrigée ensuite" };

/** La demande qui modifie le programme, dans une proposition. `null` : elle fait autre chose. */
const requestOf = (entry: DecisionEntry | null): ChangeRequest | null =>
  entry?.kind === "proposal" && entry.proposal.action.type === "change" ? entry.proposal.action.request : null;

/** Résumé d'un échange pour l'IA : jamais plus que les quatre derniers messages. */
function recentHistory(entries: Entry[]) {
  const describe = (entry: Entry) => {
    if (entry.kind === "proposal") return `Proposition ${STATUS_FOR_AI[entry.status]} : ${entry.proposal.summary}`;
    if (entry.kind === "edit") return `${entry.text}${entry.status === "undone" || entry.status === "lost" ? " (annulé ensuite)" : ""}`;
    if (entry.kind !== "variants") return entry.text;
    return `Variantes, décision ${STATUS_FOR_AI[entry.status]} : ${entry.items.map((i) => `${i.name}, ${i.summary}`).join(" ; ")}`;
  };
  return entries.slice(-4).map((entry) => ({
    role: entry.kind === "user" ? ("user" as const) : ("assistant" as const),
    content: describe(entry).slice(0, 1000),
  }));
}

export function useConversation({
  projectId,
  initialEntries,
  scenarios: state,
  aiEnabled,
  canSave,
  onDecision,
  onScenarioOpened,
  onCompare,
  market,
  onMissingCommune,
  onInterior,
  onExport,
  onView,
  onFindLand,
  openUnit,
  onInteriorSteps,
  insideExamples,
  pointed: onScreen,
  shownVariantId,
  onShowVariant,
}: {
  projectId: string;
  initialEntries: Entry[];
  scenarios: Scenarios;
  aiEnabled: boolean;
  canSave: boolean;
  /** Une proposition vient d'arriver : l'écran peut la montrer. */
  onDecision: (kind: DecisionEntry["kind"], isSingle: boolean) => void;
  /** Un autre scénario est maintenant affiché. */
  onScenarioOpened: () => void;
  onCompare: () => void;
  /** Les données publiques de la commune du projet. `null` tant qu'elle n'est pas choisie. */
  market: MarketProfile | null;
  /** Une question de marché attend le choix de la commune. */
  onMissingCommune: () => void;
  /** Traite une demande sur l'intérieur d'un logement. `null` si ce n'en est pas une, "done" si tout est dit. `onlyChanges` : sans poser de question. */
  onInterior: (text: string, onlyChanges?: boolean) => InsideAnswer | "done" | null;
  /** L'utilisateur veut un document à remettre à un client. Rend la réponse à écrire. */
  onExport: (request: ExportRequest) => string;
  /** L'utilisateur veut regarder la maquette autrement : un niveau, un point de vue. */
  onView: (request: ViewRequest) => { text: string; suggestions: string[] };
  /** L'utilisateur donne l'adresse ou la référence de son terrain : la carte s'ouvre dessus. */
  onFindLand: (query: string) => void;
  /** Le logement ouvert, tel qu'on le décrit à l'IA. `null` si l'on regarde le bâtiment. */
  openUnit: { id: string; describe: () => string } | null;
  /** Exécute les phrases de l'IA dans le logement qui était ouvert au moment de la demande. */
  onInteriorSteps: (answer: InteriorSteps, unitId: string | null) => InsideAnswer;
  /** Des demandes utiles dans le logement ouvert. `null` si l'on regarde le bâtiment. */
  insideExamples: string[] | null;
  /** Le logement choisi et le niveau affiché : « ce logement », « cet étage ». */
  pointed: Pick<Pointed, "unitId" | "floor">;
  /** La variante proposée visible dans la maquette : « garde celle-là ». */
  shownVariantId: string | null;
  onShowVariant: (id: string) => void;
}) {
  const { scenarios, active, revision, history, load, commit, committing } = state;
  const [entries, setEntries] = useState<Entry[]>(() => reconcileEntries(initialEntries, history, scenarios));
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<{ entryId: number; message: string } | null>(null);
  /** La dernière conversation dont l'enregistrement est confirmé. */
  const [savedEntries, setSavedEntries] = useState(entries);
  const [saveFailed, setSaveFailed] = useState(false);
  /** Les logements touchés par la dernière demande acceptée : « agrandis-les ». */
  const [touched, setTouched] = useState<{ revisionId: string; unitIds: string[] } | null>(null);
  const busy = thinking || committing;
  const programExamples = useMemo(() => exampleRequests(computeMetrics(revision.program)), [revision]);
  const examples = insideExamples ?? programExamples;

  /** La seule décision que l'on peut encore prendre : elle porte sur la version affichée. */
  const pending =
    entries.findLast((e): e is DecisionEntry => isDecision(e) && e.status === "pending" && e.baseRevisionId === revision.id) ??
    null;

  const waiting = requestOf(pending);
  const lastAccepted = entries.findLast((e): e is ProposalEntry => e.kind === "proposal" && e.status === "accepted" && e.saved?.id === revision.id);
  const accepted = requestOf(lastAccepted ?? null);
  const pointed = useMemo((): Pointed => {
    const named = (waiting ?? accepted)?.operations.flatMap((o) => (o.action === "change_units" ? o.unitIds : [])) ?? [];
    return { unitId: onScreen.unitId, floor: onScreen.floor, recent: named.length > 0 ? named : touched?.revisionId === revision.id ? touched.unitIds : [] };
  }, [onScreen.unitId, onScreen.floor, waiting, accepted, touched, revision.id]);
  /** « Passe ce logement en T4 », puis un clic sur le logement : il ne reste qu'à confirmer. */
  const unplaced = useMemo(() => unplacedRequest(entries, revision.program, openUnit?.id ?? pointed.unitId), [entries, revision.program, openUnit?.id, pointed.unitId]);
  /** Ce qu'il peut être utile de demander maintenant. Rien tant qu'une décision est attendue. */
  const useful = useMemo(() => insideExamples ?? usefulRequests(revision.program, pointed), [insideExamples, revision.program, pointed]);

  const add = useCallback((entry: NewEntry, before: "replaced" | "revised" = "replaced") => {
    setEntries((all) => {
      const previous: Entry[] =
        entry.kind === "proposal" || entry.kind === "variants"
          ? all.map((e) => (isDecision(e) && e.status === "pending" ? { ...e, status: before } : e))
          : all;
      return recentEntries([...previous, { ...entry, id: (all.at(-1)?.id ?? -1) + 1 }]);
    });
  }, []);
  const note = useCallback(
    (text: string, suggestions: string[] = [], byAi = false) => add({ kind: "message", text, suggestions, table: null, byAi }),
    [add],
  );
  const answer = (said: InsideAnswer, byAi = false) =>
    "edit" in said ? add({ kind: "edit", ...said.edit, status: "draft", byAi }) : note(said.text, said.suggestions, byAi);
  /** Un changement du plan annulé, rétabli, enregistré ou abandonné : sa carte le dit aussi. */
  const markEdits = (keys: readonly string[], status: EditEntry["status"]) => {
    if (keys.length > 0) setEntries((all) => all.map((e) => (e.kind === "edit" && keys.includes(e.key) ? { ...e, status } : e)));
  };
  const update = <K extends DecisionEntry["kind"]>(
    { id, kind }: Extract<DecisionEntry, { kind: K }>,
    change: Partial<Extract<DecisionEntry, { kind: K }>>,
  ) => setEntries((all) => all.map((e) => (e.id === id && e.kind === kind ? ({ ...e, ...change } as Entry) : e)));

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

  const reply = async (interpretation: Exclude<Understood, { kind: "interior" | "units" }>, said: string): Promise<Reply> => {
    switch (interpretation.kind) {
      case "history":
        return replyToHistory(interpretation, { current: revision, history, load });
      case "variants":
        return replyToVariants(interpretation, { scenarios, active });
      case "scenario":
        return replyToScenario(interpretation, { scenarios, active });
      case "market":
        return replyToMarket(interpretation, market, revision.program);
      case "brief":
        return replyToBrief(interpretation, {
          program: revision.program,
          scenarioNames: scenarios.map((s) => s.name),
          commune: market?.commune ?? null,
          said,
        });
      default:
        return replyTo(interpretation, revision.program);
    }
  };

  /** « J'accepte », « Non merci » : même effet que les boutons de la proposition. */
  const decide = async (decision: "accept" | "refuse") => {
    if (!pending) return note("Aucune proposition n'attend votre décision. Que voulez-vous étudier ?", examples);
    if (decision === "refuse") {
      refuse(pending);
      return note("C'est noté : rien n'a changé.");
    }
    if (pending.kind === "variants") return note("Cochez les scénarios à garder, puis cliquez sur le bouton « Créer » de la proposition.");
    if (await accept(pending)) note("C'est fait. La maquette et les chiffres sont à jour ; vous pouvez annuler à tout moment.");
  };

  /** « La deuxième », « garde la première » : un choix parmi les scénarios proposés. */
  const choose = (text: string): boolean => {
    if (pending?.kind !== "variants") return false;
    const shown = pending.items.findIndex((i) => i.id === shownVariantId);
    const choice = interpretChoice(text, pending.items.length, shown < 0 ? null : shown);
    if (!choice) return false;
    const { id, name, title } = pending.items[choice.rank];
    if (choice.keep) void (/appliqu/i.test(text) ? applyVariant(pending, id) : createVariants(pending, [id]));
    else {
      onShowVariant(id);
      note(`Voici « ${title ?? name} » dans la maquette. Rien n'est encore enregistré.`, ["Garde celle-là", "Applique celle-là"]);
    }
    return true;
  };

  const send = async (typed: string) => {
    let text = typed;
    add({ kind: "user", text });
    setError(null);
    const decision = interpretDecision(text);
    if (decision) return decide(decision);
    if (choose(text)) return;
    const wanted = exportRequested(text);
    if (wanted) return note(onExport(wanted));
    // L'intérieur des logements : les phrases simples se traitent dans le navigateur, sans IA.
    const interior = onInterior(text);
    if (interior) return interior === "done" ? undefined : answer(interior);
    const look = viewRequested(text, revision.program);
    if (look) {
      const { text: answer, suggestions } = onView(look);
      return note(answer, suggestions);
    }
    const land = landToFind(text);
    if (land) {
      onFindLand(land);
      return note(`J'ouvre la carte du cadastre et j'y cherche « ${land} ». Vérifiez la parcelle, ajoutez ses voisines si besoin, puis cliquez sur « Utiliser ce terrain ».`);
    }
    if (waiting && asksWhatChanges(text)) {
      const after = applyChange(revision.program, waiting);
      if (after.ok) return note(listChangedUnits(revision.program, after.program));
    }
    setThinking(true);
    try {
      const known = scenarios.map(({ id, name, isMain }) => ({ name, isMain, isActive: id === active.id }));
      // « Plutôt 3 », « et un T4 aussi », « encore » : la suite de la demande d'avant. Dans un logement, elle y reste.
      const thread: Thread = { program: revision.program, pending: waiting, accepted: openUnit ? null : accepted };
      const next = interpretFollowUp(text, thread, known, pointed);
      // D'abord les règles gratuites, dans le navigateur. L'IA n'est appelée qu'ensuite.
      let local = next ?? interpretLocally(text, revision.program, known, pointed);
      // « De 5 m² », « la chambre 1 » : la réponse à la question que l'assistant vient de poser.
      const question = entries.at(-1);
      const said = entries.findLast((e) => e.kind === "user")?.text;
      if (!local && said && question?.kind === "message" && (question.suggestions.length > 0 || question.text.includes("?"))) {
        for (const whole of completeAnswer(text, { said, suggestions: question.suggestions })) {
          const inside = onInterior(whole, true);
          if (inside) return inside === "done" ? undefined : answer(inside);
          const meant = interpretLocally(whole, revision.program, known, pointed);
          if (!meant || meant.kind === "clarify") continue;
          [local, text] = [meant, whole];
          break;
        }
      }
      const result: InterpretResult | { ok: true; interpretation: Understood } = local
        ? { ok: true, interpretation: local }
        : aiEnabled
          ? await interpretMessage({
              projectId,
              scenarioId: active.id,
              openUnit: openUnit?.describe() ?? null,
              pointed: { unitId: pointed.unitId, floor: pointed.floor },
              text,
              history: recentHistory(entries),
            })
          : { ok: false, reason: "not_configured" };
      if (!result.ok) {
        const failure = FAILURES[result.reason];
        return note(failure, failure.endsWith(SIMPLE_ONLY) ? examples : []);
      }
      if (pending && result.interpretation.kind === "history" && result.interpretation.action === "undo") {
        // « Annule » alors qu'une proposition attend : c'est elle que l'on écarte.
        refuse(pending);
        return note("La proposition en attente est écartée, rien n'a changé.");
      }
      if (result.interpretation.kind === "interior") return answer(onInteriorSteps(result.interpretation, openUnit?.id ?? null), true);
      let interpretation: Exclude<Understood, { kind: "interior" | "units" }> =
        result.interpretation.kind === "units" ? interpretUnitSteps(result.interpretation.steps, revision.program, pointed) : result.interpretation;
      // « Sans changer le nombre de logements », alors qu'une proposition attend : cela la complète.
      let completes = next !== null && waiting !== null;
      if (waiting && !completes && interpretation.kind === "change" && interpretation.request.operations.every((o) => o.action === "lock_total_units")) {
        const both = combineRequests(waiting, interpretation.request);
        if (both) [interpretation, completes] = [{ ...interpretation, request: both }, true];
      }
      if (interpretation.kind === "market" && !market) onMissingCommune();
      const done = await reply(interpretation, text);
      const byAi = !local;
      if (done.kind === "message") return add({ ...done, byAi });
      if (done.kind === "navigate") {
        if (done.to.type === "comparison") onCompare();
        else {
          const opened = await state.open(done.to.id);
          if (opened.status === "error") return note(opened.message);
          onScenarioOpened();
        }
        return add({ kind: "message", text: done.text, suggestions: [], table: null, byAi });
      }
      // La suite d'une demande est gardée comme une demande entière : « Remplace 3 T2 par 3 T3 ».
      const prompt = ((next?.kind === "change" && next.prompt) || (completes && interpretation.kind === "change" && sayRequest(interpretation.request, revision.program))) || text;
      const proposed = { prompt, scenarioId: active.id, baseRevisionId: revision.id, status: "pending" as const, byAi };
      if (done.kind === "proposal") add({ ...done, ...proposed, saved: null, savedAs: null }, completes ? "revised" : "replaced");
      else add({ ...done, ...proposed, created: [], applied: null });
      onDecision(done.kind, done.kind === "proposal" || done.items.length === 1);
    } catch {
      note("La connexion a échoué. Vérifiez votre réseau, puis réessayez.", [text]);
    } finally {
      setThinking(false);
    }
  };

  /** Recalcule une proposition avec une autre demande, sans rouvrir la conversation. Faux si elle est impossible. */
  const rework = (entry: ProposalEntry, request: ChangeRequest | null): boolean => {
    const result = request && applyChange(revision.program, request);
    if (!result) return false;
    if (!result.ok) return fail(entry, result.message);
    setError(null);
    const summary = describeChange(revision.program, result.program, request);
    update(entry, {
      prompt: sayRequest(request, revision.program) ?? entry.prompt,
      proposal: buildProposal({ type: "change", request }, summary, revision.program, result.program, result.notes),
    });
    return true;
  };
  /** Les boutons − et + d'une proposition. */
  const quantity = waiting && quantityOf(waiting, revision.program);
  const resize = (entry: ProposalEntry, value: number) => {
    const request = requestOf(entry);
    rework(entry, request && withQuantity(request, value));
  };
  /** La demande que celle-ci vient de remplacer, si les deux peuvent se faire ensemble. */
  const joinable = ((): ChangeRequest | null => {
    const request = waiting;
    const before = entries.filter(isDecision).at(-2);
    const other = before?.status === "replaced" && before.baseRevisionId === revision.id ? requestOf(before) : null;
    const both = request && other && combineRequests(other, request);
    return both && applyChange(revision.program, both).ok ? both : null;
  })();
  const join = (entry: ProposalEntry) => {
    if (!joinable) return;
    const before = entries.filter(isDecision).at(-2)!;
    if (rework(entry, joinable)) update(before, { status: "revised" });
  };

  const fail = (entry: DecisionEntry, message: string) => {
    setError({ entryId: entry.id, message });
    return false;
  };

  /** Le programme a changé ailleurs, et l'action demandée par un bouton n'a pas été faite. */
  const reportConflict = (current: { number: number; summary: string }, wasShown: boolean) =>
    note(
      wasShown
        ? `Le programme a été modifié entre-temps (« ${current.summary} »). L'écran affiche maintenant la version ${current.number}. Rien n'a été annulé : vérifiez, puis recommencez si c'est toujours utile.`
        : WAITING,
    );

  /**
   * La version d'un collègue vient de s'afficher pendant qu'une proposition attendait. Ses chiffres ne
   * sont plus bons : on la recalcule sur cette version, et l'utilisateur décide à nouveau.
   */
  const renew = (current: ProgramRevision, whoSaved: string) => {
    if (!pending) return;
    const why = `${whoSaved} la version ${current.number} (« ${current.summary} ») pendant que cette proposition attendait.`;
    if (pending.kind === "variants") {
      update(pending, { status: "replaced" });
      return note(`${why} Ces variantes partaient de l'ancienne version : renvoyez la demande pour les recalculer.`, [pending.prompt]);
    }
    const renewed = renewProposal(pending.proposal, current.program);
    if (!renewed.ok) {
      update(pending, { status: "replaced" });
      return note(`${why} Votre demande ne peut plus s'appliquer telle quelle. ${renewed.message}`, [pending.prompt]);
    }
    note(`${why} Voici votre demande recalculée : vérifiez, puis acceptez ou refusez.`);
    add({ ...pending, proposal: renewed.proposal, baseRevisionId: current.id });
  };

  /** Renvoie vrai si la modification est appliquée. */
  const accept = async (entry: ProposalEntry): Promise<boolean> => {
    setError(null);
    const { action } = entry.proposal;
    if (action.type === "main") {
      const result = await state.setMain(action.scenarioId);
      if (result.status === "error") return fail(entry, result.message);
      update(entry, { status: "accepted" });
      return true;
    }
    const result = await commit(action, entry.prompt);
    if (result.status === "error") return fail(entry, result.message);
    if (result.status === "saved") {
      const { id, number } = result.revision;
      const { added, changed, moved } = unitChanges(revision.program, result.revision.program);
      setTouched({ revisionId: id, unitIds: [...added, ...changed, ...moved] });
      update(entry, { status: "accepted", saved: { id, number } });
      return true;
    }
    // Affichée, la version du collègue a déjà fait recalculer la proposition (`renew`).
    return result.shown ? false : fail(entry, WAITING);
  };

  /** Garde la proposition dans un nouveau scénario, qui s'affiche. L'actuel ne change pas. */
  const acceptApart = async (entry: ProposalEntry) => {
    const { action } = entry.proposal;
    if (action.type !== "change") return;
    setError(null);
    const [name] = nextScenarioNames(scenarios.map((s) => s.name), 1);
    const id = crypto.randomUUID();
    const result = await state.create({ drafts: [{ id, name, request: action.request }], prompt: entry.prompt }, id);
    if (result.status === "error") return setError({ entryId: entry.id, message: result.message });
    update(entry, { status: "accepted", savedAs: result.scenarios.find((s) => s.id === id)?.name ?? name });
    onScenarioOpened();
  };

  /** Crée les variantes choisies. Un scénario seul s'affiche ; plusieurs se comparent. */
  const createVariants = async (entry: VariantsEntry, ids: string[]) => {
    setError(null);
    const drafts = entry.items
      .filter((item) => ids.includes(item.id))
      .map(({ id, name, request }) => ({ id, name, request }));
    const openId = entry.items.length === 1 ? entry.items[0].id : undefined;
    const result = await state.create({ drafts, prompt: entry.prompt }, openId);
    if (result.status === "error") return setError({ entryId: entry.id, message: result.message });
    update(entry, { status: "accepted", created: ids });
    if (openId) onScenarioOpened();
    else onCompare();
  };

  /** Applique une seule variante au scénario affiché, sans en créer d'autre. */
  const applyVariant = async (entry: VariantsEntry, id: string) => {
    const item = entry.items.find((i) => i.id === id);
    if (!item?.request) return;
    setError(null);
    const result = await commit({ type: "change", request: item.request }, entry.prompt);
    if (result.status === "error") return setError({ entryId: entry.id, message: result.message });
    if (result.status === "conflict") return void (result.shown || fail(entry, WAITING));
    update(entry, { status: "accepted", applied: id });
    note(`« ${item.title ?? item.name} » est appliqué à « ${active.name} » (version ${result.revision.number}). Vous pouvez annuler à tout moment.`);
    onScenarioOpened();
  };

  /** Des scénarios trouvés par l'étude du terrain : même validation que s'ils venaient d'une phrase. */
  const proposeVariants = (prompt: string, items: VariantItem[], notes: string[], baseRevisionId: string) => {
    add({ kind: "user", text: prompt });
    add({ kind: "variants", items, notes, prompt, scenarioId: active.id, baseRevisionId, status: "pending", byAi: false, created: [], applied: null });
    onDecision("variants", items.length === 1);
  };

  const refuse = (entry: DecisionEntry) => update(entry, { status: "refused" });
  const clear = () => setEntries([]);

  const isSaved = savedEntries === entries;
  return {
    entries, examples, useful, unplaced, placeholder: pending?.kind === "proposal" ? "Corrigez ou complétez…" : pending ? "La deuxième, garde la première…" : "Que voulez-vous changer ?", pending, thinking, busy, error, isSaved, saveFailed,
    send, accept, acceptApart, createVariants, applyVariant, proposeVariants, refuse, clear, note, reportConflict, renew,
    quantity, resize, join: joinable ? join : null, markEdits,
  };
}
export type Conversation = ReturnType<typeof useConversation>;
