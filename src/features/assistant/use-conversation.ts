import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  exampleRequests,
  exportRequested,
  interpretDecision,
  interpretLocally,
  isDecision,
  landToFind,
  reconcileEntries,
  recentEntries,
  renewProposal,
  replyTo,
  replyToBrief,
  replyToHistory,
  replyToMarket,
  replyToScenario,
  replyToVariants,
  viewRequested,
  type DecisionEntry,
  type Entry,
  type ExportRequest,
  type InteriorSteps,
  type Interpretation,
  type ProposalEntry,
  type Reply,
  type VariantItem,
  type VariantsEntry,
  type ViewRequest,
} from "@/domain/assistant";
import type { MarketProfile } from "@/domain/market";
import { computeMetrics } from "@/domain/program";
import { nextScenarioNames, type ProgramRevision } from "@/domain/projects";
import { interpretMessage, saveConversation, type InterpretResult } from "@/server/assistant/actions";
import type { Scenarios } from "../workspace/use-scenarios";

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

const STATUS_FOR_AI = { pending: "en attente", accepted: "acceptée", refused: "refusée", replaced: "non appliquée" };

/** Résumé d'un échange pour l'IA : jamais plus que les quatre derniers messages. */
function recentHistory(entries: Entry[]) {
  const describe = (entry: Entry) => {
    if (entry.kind === "proposal") return `Proposition ${STATUS_FOR_AI[entry.status]} : ${entry.proposal.summary}`;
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
  interiorExamples,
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
  /** Traite une demande sur l'intérieur d'un logement. `null` si ce n'en est pas une. */
  onInterior: (text: string) => { text: string; suggestions: string[] } | null;
  /** L'utilisateur veut un document à remettre à un client. Rend la réponse à écrire. */
  onExport: (request: ExportRequest) => string;
  /** L'utilisateur veut regarder la maquette autrement : un niveau, un point de vue. */
  onView: (request: ViewRequest) => { text: string; suggestions: string[] };
  /** L'utilisateur donne l'adresse ou la référence de son terrain : la carte s'ouvre dessus. */
  onFindLand: (query: string) => void;
  /** Le logement ouvert, tel qu'on le décrit à l'IA. `null` si l'on regarde le bâtiment. */
  openUnit: { id: string; describe: () => string } | null;
  /** Exécute les phrases de l'IA dans le logement qui était ouvert au moment de la demande. */
  onInteriorSteps: (answer: InteriorSteps, unitId: string | null) => { text: string; suggestions: string[] };
  /** Des demandes possibles pour le logement ouvert. `null` si l'on regarde le bâtiment. */
  interiorExamples: string[] | null;
}) {
  const { scenarios, active, revision, history, load, commit, committing } = state;
  const [entries, setEntries] = useState<Entry[]>(() => reconcileEntries(initialEntries, history, scenarios));
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<{ entryId: number; message: string } | null>(null);
  /** La dernière conversation dont l'enregistrement est confirmé. */
  const [savedEntries, setSavedEntries] = useState(entries);
  const [saveFailed, setSaveFailed] = useState(false);
  const busy = thinking || committing;
  const programExamples = useMemo(() => exampleRequests(computeMetrics(revision.program)), [revision]);
  const examples = interiorExamples ?? programExamples;

  /** La seule décision que l'on peut encore prendre : elle porte sur la version affichée. */
  const pending =
    entries.findLast((e): e is DecisionEntry => isDecision(e) && e.status === "pending" && e.baseRevisionId === revision.id) ??
    null;

  const add = useCallback((entry: NewEntry) => {
    setEntries((all) => {
      const previous: Entry[] =
        entry.kind === "proposal" || entry.kind === "variants"
          ? all.map((e) => (isDecision(e) && e.status === "pending" ? { ...e, status: "replaced" } : e))
          : all;
      return recentEntries([...previous, { ...entry, id: (all.at(-1)?.id ?? -1) + 1 }]);
    });
  }, []);
  const note = useCallback(
    (text: string, suggestions: string[] = [], byAi = false) => add({ kind: "message", text, suggestions, table: null, byAi }),
    [add],
  );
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

  const reply = async (interpretation: Exclude<Interpretation, InteriorSteps>, said: string): Promise<Reply> => {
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

  const send = async (text: string) => {
    add({ kind: "user", text });
    setError(null);
    const decision = interpretDecision(text);
    if (decision) return decide(decision);
    const wanted = exportRequested(text);
    if (wanted) return note(onExport(wanted));
    // L'intérieur des logements : les phrases simples se traitent dans le navigateur, sans IA.
    const interior = onInterior(text);
    if (interior) return note(interior.text, interior.suggestions);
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
    setThinking(true);
    try {
      // D'abord les règles gratuites, dans le navigateur. L'IA n'est appelée qu'ensuite.
      const known = scenarios.map(({ id, name, isMain }) => ({ name, isMain, isActive: id === active.id }));
      const local = interpretLocally(text, revision.program, known);
      const result: InterpretResult = local
        ? { ok: true, interpretation: local }
        : aiEnabled
          ? await interpretMessage({ projectId, scenarioId: active.id, openUnit: openUnit?.describe() ?? null, text, history: recentHistory(entries) })
          : { ok: false, reason: "not_configured" };
      if (!result.ok) {
        const failure = FAILURES[result.reason];
        return note(failure, failure.endsWith(SIMPLE_ONLY) ? examples : []);
      }
      const { interpretation } = result;
      if (pending && interpretation.kind === "history" && interpretation.action === "undo") {
        // « Annule » alors qu'une proposition attend : c'est elle que l'on écarte.
        refuse(pending);
        return note("La proposition en attente est écartée, rien n'a changé.");
      }
      if (interpretation.kind === "interior") {
        const { text, suggestions } = onInteriorSteps(interpretation, openUnit?.id ?? null);
        return note(text, suggestions, true);
      }
      if (interpretation.kind === "market" && !market) onMissingCommune();
      const answer = await reply(interpretation, text);
      const byAi = !local;
      if (answer.kind === "message") return add({ ...answer, byAi });
      if (answer.kind === "navigate") {
        if (answer.to.type === "comparison") onCompare();
        else {
          const opened = await state.open(answer.to.id);
          if (opened.status === "error") return note(opened.message);
          onScenarioOpened();
        }
        return add({ kind: "message", text: answer.text, suggestions: [], table: null, byAi });
      }
      const decision = { prompt: text, scenarioId: active.id, baseRevisionId: revision.id, status: "pending" as const, byAi };
      if (answer.kind === "proposal") add({ ...answer, ...decision, saved: null, savedAs: null });
      else add({ ...answer, ...decision, created: [], applied: null });
      onDecision(answer.kind, answer.kind === "proposal" || answer.items.length === 1);
    } catch {
      note("La connexion a échoué. Vérifiez votre réseau, puis réessayez.", [text]);
    } finally {
      setThinking(false);
    }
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
    entries, examples, placeholder: `${interiorExamples?.[0] ?? "Ajoute 3 T4"}…`, pending, thinking, busy, error, isSaved, saveFailed,
    send, accept, acceptApart, createVariants, applyVariant, proposeVariants, refuse, clear, note, reportConflict, renew,
  };
}
export type Conversation = ReturnType<typeof useConversation>;
