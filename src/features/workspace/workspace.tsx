"use client";

import { clsx } from "clsx";
import { ChartColumn, Columns3, DoorOpen, FileText, ListChecks, Box, Map, MessageSquare, PanelLeftOpen, Sofa, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  applyInteriorSteps,
  describeOpenUnit,
  interiorExamples,
  interpretInterior,
  openUnitFirst,
  studyItems,
  type Entry,
  type ExportRequest,
  type InteriorSteps,
  type OpenUnit,
  type ViewRequest,
} from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { applyChange, describeUnitChanges, studySite, unitChanges, type ChangeRequest, type Operation } from "@/domain/changes";
import type { ProjectDocument } from "@/domain/documents";
import type { MarketProfile } from "@/domain/market";
import type { DesignSettings } from "@/domain/design";
import { interiorOf, isSurveyed, roomsOf, type Interior, type Surveyed } from "@/domain/interior";
import { computeMetrics, floorLabel, plural, type Typology } from "@/domain/program";
import {
  MAX_SCENARIOS,
  actionTo,
  activeRevisionIds,
  nextScenarioNames,
  redoTarget,
  undoTarget,
  type Failure,
  type ProgramRevision,
  type Project,
  type RevisionInfo,
  type Scenario,
} from "@/domain/projects";
import { reviewProgram } from "@/domain/review";
import { communeOfParcel } from "@/domain/land";
import { LAYOUT_LABELS, latitudeOf } from "@/domain/site";
import { AssistantPanel } from "../assistant/assistant-panel";
import { useConversation } from "../assistant/use-conversation";
import { RulesDialog } from "../design/rules-dialog";
import { DocumentList } from "../documents/document-list";
import { DocumentView } from "../documents/document-view";
import type { SheetChoice } from "../documents/plan-viewer";
import { useDocuments } from "../documents/use-documents";
import { Inspector, StudioTools } from "../interior/inspector";
import { MarketView } from "../market/market-view";
import { useMarket } from "../market/use-market";
import { StudioPanel } from "../interior/studio";
import { isOpen, useStudio, type StudioMode } from "../interior/use-studio";
import { RequirementsView } from "../requirements/requirements-view";
import { ScenarioComparison, type ComparedScenario } from "../scenarios/scenario-comparison";
import { SiteView, type StudyRequest } from "../site/site-view";
import { useGround } from "../site/use-ground";
import { SurveyView } from "../survey/survey-view";
import { useSurvey } from "../survey/use-survey";
import { useWebgl } from "../viewer3d/use-webgl";
import type { ViewerHandle } from "../viewer3d/viewer";
import { ViewerPanel } from "../viewer3d/viewer-panel";
import { DataPanel } from "./data-panel";
import { ProposalBar, VersionBar } from "./preview-bar";
import { PROPOSAL, usePreviews } from "./use-previews";
import { useScenarios } from "./use-scenarios";
import { useScreenAddress } from "./use-screen-address";
import { WorkspaceHeader } from "./workspace-header";
import { PLACES, placeOf, type Place } from "./workspace-nav";

// L'export ne sert qu'à la demande : il n'est téléchargé qu'à ce moment-là.
const ExportDialog = dynamic(() => import("../export/export-dialog").then((m) => m.ExportDialog), { ssr: false });

/** Sur téléphone, un seul panneau à la fois. */
type Tab = "assistant" | "model" | "data";
const PLACE_ICONS: Record<Place, LucideIcon> = { site: Map, requirements: ListChecks, building: Box, comparison: Columns3, market: ChartColumn, plans: FileText };

/** Ce que l'utilisateur a choisi de regarder. */
type View = { type: "current" } | { type: "preview"; id: string } | { type: "version"; revision: ProgramRevision };
const CURRENT: View = { type: "current" };

/** L'écran ouvert à la place de la maquette. Dans « Plans », c'est la liste, un plan, ou le calque où l'on redessine un logement. */
type Screen = Exclude<Place, "building">;
type Overlay = { type: Screen } | { type: "document"; id: string } | { type: "survey" };

/** Un travail non enregistré que l'on s'apprête à perdre, et ce que l'on fera ensuite. */
interface Leaving {
  work: "interior" | "survey" | "ground";
  next: () => void;
}

/**
 * Écran principal : conversation, maquette et données.
 *
 * Un seul programme est affiché à la fois : celui du scénario ouvert, une proposition en
 * attente ou une ancienne version. Les chiffres (`computeMetrics`) et les volumes 3D
 * (`layoutBuilding`) en sont recalculés : les panneaux ne peuvent donc pas se contredire.
 */
export function Workspace({
  project,
  scenarios: initialScenarios,
  scenarioId,
  history: initialHistory,
  documents: initialDocuments,
  documentId,
  unitId,
  market: initialMarket,
  place: initialPlace,
  conversation: initialEntries,
  aiEnabled,
  canSave,
}: {
  project: Pick<Project, "id" | "name" | "city" | "brief" | "isDemo">;
  scenarios: Scenario[];
  /** Le scénario à afficher en premier, et son historique. */
  scenarioId: string;
  history: RevisionInfo[];
  documents: ProjectDocument[];
  /** Le plan à afficher en arrivant, s'il y en a un. */
  documentId: string | null;
  /** Le logement dont on montre l'intérieur en arrivant. Ignoré s'il n'existe pas. */
  unitId: string | null;
  /** Les données publiques de la commune du projet, si elle est choisie. */
  market: MarketProfile | null;
  /** L'écran à montrer en arrivant. */
  place: Place;
  conversation: Entry[];
  aiEnabled: boolean;
  /** Faux en mode démonstration : les modifications restent à l'écran. */
  canSave: boolean;
}) {
  const state = useScenarios({
    projectId: project.id,
    initialScenarios,
    initialScenarioId: scenarioId,
    initialHistory,
    canSave,
  });
  const { scenarios, active, revision, history, load, commit } = state;
  const [tab, setTab] = useState<Tab>("model");
  const [view, setView] = useState<View>(CURRENT);
  const [overlay, setOverlay] = useState<Overlay | null>(
    documentId ? { type: "document", id: documentId } : initialPlace === "building" ? null : { type: initialPlace },
  );
  /** L'assistant se replie séparément sur « Terrain », où le plan et ses réglages prennent toute la place. */
  const [folds, setFolds] = useState(() => ({
    // Juste après la création, il reste ouvert : il dit où le bâtiment a été posé, et ce qui manque.
    site: !(initialPlace === "site" && initialEntries.length > 0 && !initialEntries.some((e) => e.kind === "user")),
    others: false,
  }));
  /** Le détail du bâtiment s'ouvre à la demande : l'essentiel est écrit sur la maquette. */
  const [showsDetails, setShowsDetails] = useState(false);
  const market = useMarket(project.id, initialMarket);
  const [scenarioError, setScenarioError] = useState<string | null>(null);

  /** La maquette occupe tout l'écran, pour une projection. « Échap » rend les panneaux. */
  const [expanded, setExpanded] = useState(false);
  /** Le gabarit permis par les consignes, superposé à la maquette. */
  const [showsEnvelope, setShowsEnvelope] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded]);

  const documents = useDocuments({ projectId: project.id, initialDocuments, canSave });
  const findDocument = (id: string | undefined) => documents.documents.find((d) => d.id === id) ?? null;
  const openDocument = overlay?.type === "document" ? findDocument(overlay.id) : null;
  const survey = useSurvey();
  const { draft: surveyDraft } = survey;
  const surveyDocument = findDocument(surveyDraft?.document.id);
  // Tant que l'on corrige le relevé d'un logement, le calque reste devant lui.
  const surveying = surveyDocument !== null && (overlay?.type === "survey" || (overlay === null && surveyDraft!.unitId !== null && view.type === "current"));
  /** L'écran où l'on se trouve, tel que la barre du haut l'indique. */
  const place: Place = surveying ? (surveyDraft!.unitId ? "building" : "plans") : overlay === null || overlay.type === "survey" ? "building" : overlay.type === "document" ? "plans" : overlay.type;
  const folded = folds[place === "site" ? "site" : "others"];
  const fold = (isFolded: boolean) => setFolds((f) => ({ ...f, [place === "site" ? "site" : "others"]: isFolded }));
  /** Vrai quand la maquette est visible. */
  const showsModel = place === "building" && !surveying;
  /** Les données accompagnent le bâtiment et ses logements. Les autres écrans contiennent déjà les leurs. */
  const shownTab: Tab = tab === "data" && !showsModel ? "model" : tab;

  /** Montre un programme dans la maquette, à la place de la comparaison ou d'un plan. */
  const showModel = useCallback((next: View = CURRENT) => {
    setView(next);
    setOverlay(null);
    setTab("model");
  }, []);
  const showComparison = useCallback(() => {
    setView(CURRENT);
    setScenarioError(null);
    setOverlay({ type: "comparison" });
    setTab("model");
  }, []);

  /** L'analyse suit le programme affiché : on garde la proposition ou la version que l'on regardait. */
  const showMarket = useCallback(() => {
    setOverlay({ type: "market" });
    setTab("model");
  }, []);

  const [groundError, setGroundError] = useState<string | null>(null);
  /** Le terrain et les consignes se modifient toujours sur le programme actuel du scénario. */
  const showGround = useCallback((type: "site" | "requirements") => {
    setView(CURRENT);
    setGroundError(null);
    setOverlay({ type });
    setTab("model");
  }, []);
  const [studying, setStudying] = useState(false);
  /** L'adresse demandée dans la conversation, à chercher sur la carte. */
  const [landSearch, setLandSearch] = useState({ query: "", id: 0 });
  const ground = useGround(revision.program);
  const commune = market.market?.commune ?? null;
  const latitude = commune && latitudeOf(commune.department.code);

  const [chosenFloor, setChosenFloor] = useState<number | null>(null);
  const [hiddenFloors, setHiddenFloors] = useState<ReadonlySet<number>>(new Set());
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  /** Le document en préparation pour un client. `null` : la fenêtre est fermée. */
  const [exporting, setExporting] = useState<{ unitId: string | null } | null>(null);
  const router = useRouter();
  const [studioError, setStudioError] = useState<string | null>(null);

  const currentLayout = useMemo(() => layoutBuilding(revision.program), [revision.program]);
  const studio = useStudio(revision.program, currentLayout, unitId);
  const webgl = useWebgl();
  const viewer = useRef<ViewerHandle>(null);
  /** L'intérieur d'un logement recouvre la maquette, sauf quand on regarde autre chose. */
  const interior = showsModel && view.type === "current" && isOpen(studio) ? studio : null;
  /** Le logement ouvert, vu par l'assistant : le brouillon, et la pièce choisie. */
  const openUnit: OpenUnit | null = interior && {
    saved: interior.saved,
    design: interior.design,
    shell: interior.shell,
    plan: interior.settled,
    rooms: interior.rooms,
    roomId: interior.selection?.type === "room" ? interior.selection.id : null,
  };
  // Fermer l'onglet ou recharger la page : le navigateur demande confirmation.
  const unsaved = studio.dirty || survey.hasWork || ground.dirty;
  useEffect(() => {
    if (!unsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [unsaved]);

  /** Le rappel n'est utile qu'au premier geste. */
  function withReminder(text: string, separator: string): string {
    return studio.dirty ? text : `${text}${separator}Rien n'est enregistré tant que vous ne cliquez pas sur « Enregistrer ».`;
  }
  /** Exécute les phrases de l'IA dans le logement où la demande a été faite. Un seul geste à annuler. */
  function followSteps(answer: InteriorSteps, unitId: string | null): { text: string; suggestions: string[] } {
    if (unitId === null) {
      const [text, suggestions] = openUnitFirst(currentLayout.units);
      return { text, suggestions };
    }
    if (!openUnit || openUnit.shell.unitId !== unitId) {
      return { text: "Vous avez quitté ce logement entre-temps : je n'y ai rien changé.", suggestions: [] };
    }
    const { plan, variants, text, suggestions } = applyInteriorSteps(answer, openUnit);
    if (variants) interior!.propose(variants.goal, variants.variants);
    if (variants || !plan) return { text, suggestions };
    interior!.edit(plan);
    return { text: withReminder(text, "\n\n"), suggestions };
  }
  // L'IA répond après quelques secondes : ses phrases s'appliquent au plan tel qu'il est alors.
  const latestSteps = useRef(followSteps);
  useEffect(() => {
    latestSteps.current = followSteps;
  });
  const conversation = useConversation({
    projectId: project.id,
    initialEntries,
    scenarios: state,
    aiEnabled,
    canSave,
    // Sur téléphone, la conversation reste à l'écran : la carte propose d'aller voir.
    onDecision: (kind, isSingle) => {
      setFolds((f) => ({ ...f, others: false }));
      setView(kind === "proposal" ? { type: "preview", id: PROPOSAL } : CURRENT);
      setOverlay(isSingle ? null : { type: "comparison" });
    },
    onScenarioOpened: () => {
      setView(CURRENT);
      setOverlay(null);
    },
    onCompare: showComparison,
    market: market.market,
    onMissingCommune: showMarket,
    onInterior: (text) => answerInterior(text),
    onExport: (request) => answerExport(request),
    onView: (request) => answerView(request),
    onFindLand: (query) => {
      setLandSearch(({ id }) => ({ query, id: id + 1 }));
      showGround("site");
      // La demande vient de la conversation : la réponse reste à l'écran, à côté de la carte.
      setFolds((f) => ({ ...f, site: false }));
    },
    openUnit: openUnit && { id: openUnit.shell.unitId, describe: () => describeOpenUnit(openUnit) },
    onInteriorSteps: (answer, unitId) => latestSteps.current(answer, unitId),
    interiorExamples: interior && interiorExamples(interior),
  });
  /** « Exporte le plan » : ouvre le document sur ce que l'on regarde, ou sur le logement nommé. */
  function answerExport({ scope, label }: ExportRequest): string {
    const unit = label === null ? null : currentLayout.units.find((u) => u.label === label);
    if (unit === undefined) return `Je ne trouve pas le logement ${label} dans ce scénario. Vérifiez son numéro dans « Bâtiment », « Voir le détail ».`;
    setExporting({ unitId: unit?.unitId ?? (scope === "project" ? null : (interior?.unitId ?? (scope === "unit" ? (selectedUnitId ?? currentLayout.units[0].unitId) : null))) });
    return "J'ouvre le document. Vérifiez l'aperçu, puis téléchargez le PDF : vous pourrez le joindre à votre message.";
  }
  const { pending, busy } = conversation;
  /** Replié, l'assistant signale ce qui n'a pas encore été lu. */
  const [readCount, setReadCount] = useState(initialEntries.length);
  if (!folded && readCount !== conversation.entries.length) setReadCount(conversation.entries.length);
  const waiting = pending ? "Une proposition attend votre réponse" : folded && conversation.entries.length > readCount ? "Un nouveau message" : null;

  // Le programme affiché, et ce qui le distingue du programme actuel.
  const previews = usePreviews(pending, state);
  const viewed = view.type === "version" && view.revision.id !== revision.id ? view.revision : null;
  const preview = view.type === "preview" ? previews.find((p) => p.id === view.id) : undefined;
  const program = (viewed ?? preview ?? revision).program;
  /** Ce que l'on remet à un client : la version affichée, jamais une proposition qui n'est pas acceptée. */
  const exported = viewed ?? revision;
  const showsOther = program !== revision.program;
  // Une seule proposition : ses effets sont visibles aussi sur le programme actuel.
  const compared = showsOther ? program : previews.length === 1 ? previews[0].program : null;
  const changes = useMemo(() => compared && unitChanges(revision.program, compared), [revision.program, compared]);
  const highlightedUnitIds = useMemo(() => {
    if (!changes) return null;
    const ids = [...changes.changed, ...changes.moved, ...(showsOther ? changes.added : changes.removed)];
    return ids.length > 0 ? new Set(ids) : null;
  }, [changes, showsOther]);

  const metrics = useMemo(() => computeMetrics(program), [program]);
  const layout = useMemo(() => layoutBuilding(program), [program]);
  const { warnings, checks, alerts, points } = useMemo(() => reviewProgram(program, layout), [program, layout]);
  const gaps = checks.filter((c) => c.state === "broken").length;
  const arrangedUnitIds = useMemo(() => new Set(program.plans.flatMap((p) => p.unitIds)), [program]);
  const savedUnitIds = useMemo(() => new Set(revision.program.plans.flatMap((p) => p.unitIds)), [revision.program]);
  const activeIds = useMemo(() => activeRevisionIds(history, revision), [history, revision]);

  // L'étage étudié peut ne pas exister dans tous les programmes que l'on compare.
  const activeFloor = chosenFloor !== null && chosenFloor < program.floorCount ? chosenFloor : null;

  const selectFloor = useCallback(
    (floor: number | null) => {
      setChosenFloor(floor);
      if (floor === null) return setHiddenFloors(new Set());
      setHiddenFloors((hidden) => new Set([...hidden].filter((f) => f !== floor)));
      // Un logement sélectionné ailleurs ne serait plus visible.
      setSelectedUnitId((id) => (layout.units.find((u) => u.unitId === id)?.floor === floor ? id : null));
    },
    [layout],
  );
  const toggleFloor = useCallback((floor: number) => {
    setChosenFloor(null);
    setSelectedUnitId(null);
    setHiddenFloors((hidden) => {
      const next = new Set(hidden);
      if (!next.delete(floor)) next.add(floor);
      return next;
    });
  }, []);
  /** Depuis le tableau des logements : montre l'étage concerné dans la maquette. */
  const locateUnit = useCallback(
    (unitId: string) => {
      const unit = layout.units.find((u) => u.unitId === unitId);
      if (!unit) return;
      selectFloor(unit.floor);
      setSelectedUnitId(unitId);
      setOverlay(null);
      setTab("model");
    },
    [layout, selectFloor],
  );

  /** Un refus ou une panne s'explique dans la conversation : on la déplie. */
  const warn = (message: string) => {
    fold(false);
    conversation.note(message);
  };
  /** Une question toute prête, posée à l'assistant depuis un autre écran. */
  const ask = (text: string) => {
    setTab("assistant");
    fold(false);
    void conversation.send(text);
  };
  /** Annuler, rétablir ou revenir à une version, par un bouton : le clic vaut validation. */
  const goTo = async (target: RevisionInfo, message: string) => {
    const result = await commit(actionTo(target, revision), null);
    setView(CURRENT);
    if (result.status === "saved") conversation.note(message);
    else if (result.status === "conflict") conversation.reportConflict(result.revision, []);
    else warn(result.message);
  };
  const viewVersion = async (id: string) => {
    if (id === revision.id) return showModel();
    const loaded = await load(id).catch(() => null);
    if (!loaded) return warn("Cette version n'a pas pu être chargée. Réessayez dans un instant.");
    showModel({ type: "version", revision: loaded });
  };

  /** Signale un échec à l'endroit que l'on regarde. Renvoie vrai si tout s'est bien passé. */
  const succeeded = (result: { status: string } | Failure) => {
    const message = "message" in result ? result.message : null;
    setScenarioError(message);
    if (message && place !== "comparison") warn(message);
    return message === null;
  };
  const openScenario = async (id: string) => {
    if (id !== active.id && ground.dirty) return setLeaving({ work: "ground", next: () => void openAnyway(id) });
    await openAnyway(id);
  };
  const openAnyway = async (id: string) => {
    if (id === active.id || succeeded(await state.open(id))) showModel();
  };
  const duplicate = async () => {
    const [name] = nextScenarioNames(scenarios.map((s) => s.name), 1);
    const id = crypto.randomUUID();
    if (!succeeded(await state.create({ drafts: [{ id, name, request: null }], prompt: null }, id))) return;
    showModel();
    conversation.note(`« ${name} » est créé, à l'identique de « ${active.name} ». Vos demandes portent maintenant sur lui.`);
  };
  const columns = useMemo((): ComparedScenario[] => {
    const proposed = pending?.kind === "variants" ? previews : [];
    const argumentsOf = (id: string) => {
      const item = pending?.kind === "variants" ? pending.items.find((i) => i.id === id) : undefined;
      return { pros: item?.pros ?? [], cons: item?.cons ?? [] };
    };
    return [
      ...scenarios.map(({ id, name, isMain, revision: { program } }) => ({
        id, name, program, isMain, isActive: id === active.id, isProposal: false, note: program.site && program.site.kind !== "custom" ? LAYOUT_LABELS[program.site.kind].name : null, pros: [], cons: [],
      })),
      ...proposed.map(({ id, name, program, summary }) => ({
        id, name, program, isMain: false, isActive: false, isProposal: true, note: summary, ...argumentsOf(id),
      })),
    ];
  }, [scenarios, active.id, pending, previews]);

  // ───────────── Terrain et consignes ─────────────

  const requestOf = (operations: Operation[]): ChangeRequest => ({ operations, preserveTotalUnits: false });
  /** Enregistre des changements de terrain ou de consignes. Rend la nouvelle version, ou `null` en cas d'échec. */
  const commitGround = async (operations: Operation[], toAll: boolean): Promise<ProgramRevision | null> => {
    setGroundError(null);
    const request = requestOf(operations);
    const preview = applyChange(revision.program, request);
    const result = toAll
      ? await state.commitAll(request, requestOf(operations.filter((o) => o.action === "set_requirements")))
      : { left: [], ...(await commit({ type: "change", request }, null)) };
    if (result.status !== "saved") {
      setGroundError(result.status === "error" ? result.message : "Le programme vient d'être modifié ailleurs. Vérifiez vos changements, puis enregistrez à nouveau.");
      return null;
    }
    ground.settle(result.revision.program);
    // La parcelle dit dans quelle commune se trouve le projet : ses données de marché suivent.
    const parcel = operations.find((o) => o.action === "set_site")?.site?.land?.commune;
    const linked = parcel && !market.market && (await market.choose({ code: communeOfParcel(parcel.code) }));
    const left: string[] = result.left;
    conversation.note(
      [
        `${result.revision.summary}. C'est enregistré (version ${result.revision.number})${toAll && left.length === 0 ? " dans tous les scénarios" : ""} ; vous pouvez annuler à tout moment.`,
        ...(left.length > 0 ? [`Consignes non appliquées à : ${left.join(", ")}. Ouvrez ces scénarios pour les vérifier.`] : []),
        ...(preview.ok ? preview.notes : []),
        ...(linked ? [`Le projet est rattaché à la commune de ${parcel.name}, d'après la parcelle : l'écran « Marché » est renseigné.`] : []),
      ].join("\n"),
    );
    return result.revision;
  };
  /** Cherche ce que l'on peut construire. Le terrain et les règles sont d'abord enregistrés : les propositions s'y rapportent. */
  const study = async ({ count, assumptions }: StudyRequest) => {
    setStudying(true);
    try {
      setGroundError(null);
      // Laisse l'écran afficher « Recherche… » : le calcul occupe ensuite le navigateur une seconde ou deux.
      await new Promise((resolve) => setTimeout(resolve, 40));
      const result = studySite({ ...revision.program, site: ground.site, requirements: [...ground.requirements, ...assumptions] }, count);
      if (result.options.length === 0) return setGroundError(result.notes.join(" "));
      // Une hypothèse qui empêchait tout n'est pas enregistrée.
      const kept = assumptions.filter((r) => !result.relaxed.includes(r));
      const others = ground.operations.filter((o) => o.action !== "set_requirements");
      const operations: Operation[] = kept.length > 0 ? [...others, { action: "set_requirements", requirements: [...ground.requirements, ...kept] }] : ground.operations;
      const base = operations.length > 0 ? await commitGround(operations, false) : revision;
      if (!base) return;
      const names = scenarios.map((s) => s.name);
      conversation.proposeVariants(`Étudie le terrain : ${count > 1 ? `${count} implantations` : "une implantation"}`, studyItems(base.program, names, [], result), result.notes, base.id);
    } finally {
      setStudying(false);
    }
  };
  const start = history.find((r) => r.number === 1);
  const startId = start && start.id !== revision.id ? start.id : null;
  const loadStart = useCallback(async () => {
    const first = startId ? await load(startId) : null;
    return first && { number: first.number, program: first.program };
  }, [load, startId]);
  const sharesRules = useMemo(() => {
    const written = JSON.stringify(revision.program.requirements);
    return scenarios.every((s) => JSON.stringify(s.revision.program.requirements) === written);
  }, [scenarios, revision]);
  const unlockTotal = async () => {
    const result = await commit({ type: "change", request: requestOf([{ action: "lock_total_units", totalUnits: null }]) }, null);
    if (result.status === "saved") conversation.note(`${result.revision.summary}. C'est enregistré (version ${result.revision.number}).`);
    else setGroundError(result.status === "error" ? result.message : "Le programme vient d'être modifié ailleurs. Réessayez.");
  };

  // ───────────── Intérieur d'un logement ─────────────

  const goToUnit = (unitId: string | null, mode?: StudioMode) => {
    setStudioError(null);
    if (unitId === null) return studio.close();
    setView(CURRENT);
    setOverlay(null);
    setSelectedUnitId(unitId);
    studio.open(unitId, mode);
    setTab("model");
  };
  /** Abandonne le relevé en cours, après confirmation s'il contient un travail. */
  const leaveSurvey = (next: () => void) => {
    const run = () => {
      survey.close();
      next();
    };
    if (survey.hasWork) setLeaving({ work: "survey", next: run });
    else run();
  };
  /** Demande confirmation si le brouillon serait perdu. */
  const leaveStudio = (unitId: string | null, mode?: StudioMode) => {
    const isOther = unitId !== studio.unitId;
    // La correction d'un relevé fait partie du logement ouvert.
    if (isOther && surveyDraft?.unitId) return leaveSurvey(() => goToUnit(unitId, mode));
    if (isOther && studio.dirty) setLeaving({ work: "interior", next: () => goToUnit(unitId, mode) });
    else goToUnit(unitId, mode);
  };

  // ───────────── Redessiner un logement sur un plan importé ─────────────

  const openSurvey = () => {
    setView(CURRENT);
    setOverlay({ type: "survey" });
    setTab("model");
  };
  const traceOn = (document: ProjectDocument, sheet: SheetChoice) => {
    if (surveyDraft?.document.id === document.id && surveyDraft.unitId === null && survey.hasWork) return openSurvey();
    leaveSurvey(() => {
      survey.start({ id: document.id, name: document.name }, sheet);
      openSurvey();
    });
  };
  const reviseSurvey = (unitId: string, plan: Surveyed) =>
    leaveSurvey(() => {
      survey.revise(unitId, plan);
      openSurvey();
    });
  /** Le calque est terminé : la suite se dessine dans le logement. */
  const finishTracing = (plan: Surveyed, unitId: string, typology: Typology) => {
    const isRevision = surveyDraft?.unitId === unitId;
    const enter = () => {
      if (isRevision) studio.edit(plan);
      else {
        goToUnit(unitId, "plan");
        studio.begin(unitId, plan, typology);
      }
      survey.close();
      setOverlay(null);
      setTab("model");
    };
    if (studio.dirty && !isRevision) setLeaving({ work: "interior", next: enter });
    else enter();
  };
  const closeTracing = () => {
    const { id } = surveyDocument!;
    if (surveyDraft!.unitId) leaveSurvey(() => setOverlay(null));
    else setOverlay({ type: "document", id });
  };

  const stepUnit = (direction: 1 | -1) => {
    const units = currentLayout.units;
    const index = units.findIndex((u) => u.unitId === studio.unitId);
    leaveStudio(units[(index + direction + units.length) % units.length].unitId);
  };
  const shell = studio.shell;
  /** Le type enregistré compte : celui du brouillon est peut-être en train de changer. */
  const model = studio.saved?.shell;
  const similarUnits = model
    ? currentLayout.units.filter((u) => u.unitId !== model.unitId && u.typology === model.typology && u.area === model.area)
    : [];
  /** Enregistre l'aménagement : le clic sur « Enregistrer » vaut validation. */
  const saveInterior = async (plan: Interior | null, toSimilar: boolean) => {
    if (!shell || !model) return;
    if (plan && studio.blocking.length > 0) return setStudioError(null);
    setStudioError(null);
    const unitIds = [shell.unitId, ...(toSimilar ? similarUnits.map((u) => u.unitId) : [])];
    const changed = plan !== null && (shell.typology !== model.typology || shell.envelope !== model.envelope);
    const type = changed ? { typology: shell.typology, envelope: shell.envelope } : {};
    const request = { operations: [{ action: "set_unit_plan" as const, unitIds, plan, ...type }], preserveTotalUnits: false };
    const result = await commit({ type: "change", request }, null);
    if (result.status === "saved") {
      if (plan) studio.settle();
      else studio.discard();
      conversation.note(`${result.revision.summary}. C'est enregistré (version ${result.revision.number}) ; vous pouvez annuler à tout moment.`);
    } else if (result.status === "conflict") {
      setStudioError("Le programme vient d'être modifié ailleurs. Vérifiez votre aménagement, puis enregistrez à nouveau.");
    } else setStudioError(result.message);
  };

  const [editsRules, setEditsRules] = useState(false);
  /** Les règles se changent dans leur fenêtre : « Enregistrer les règles » vaut validation. */
  const saveRules = async (design: DesignSettings): Promise<string | null> => {
    const request = { operations: [{ action: "set_design_rules" as const, design }], preserveTotalUnits: false };
    const result = await commit({ type: "change", request }, null);
    if (result.status === "saved") {
      conversation.note(`${result.revision.summary}. C'est enregistré (version ${result.revision.number}) ; vous pouvez annuler à tout moment.`);
      return null;
    }
    return result.status === "conflict" ? "Le programme vient d'être modifié ailleurs. Fermez cette fenêtre, puis recommencez." : result.message;
  };

  const examplesFor = (unitId: string) => {
    const { shell, plan } = interiorOf(revision.program, unitId, currentLayout)!;
    return interiorExamples({ plan, rooms: roomsOf(plan, shell) }).slice(0, 3);
  };
  /** Les demandes sur l'intérieur modifient le brouillon à l'écran : l'utilisateur l'enregistre ensuite. */
  function answerInterior(text: string): { text: string; suggestions: string[] } | null {
    const reply = interpretInterior(text, currentLayout.units, openUnit);
    if (!reply) return null;
    const say = (message: string, suggestions: string[] = []) => ({ text: message, suggestions });
    switch (reply.kind) {
      case "message":
        return say(reply.text, reply.suggestions);
      case "open": {
        const label = currentLayout.units.find((u) => u.unitId === reply.unitId)!.label;
        leaveStudio(reply.unitId, reply.walk ? "walk" : undefined);
        return studio.dirty && reply.unitId !== studio.unitId
          ? say(`Le logement ${studio.shell?.label} a des modifications non enregistrées. Que voulez-vous en faire ?`)
          : say(`Vous êtes dans le logement ${label}. Que voulez-vous changer ?`, examplesFor(reply.unitId));
      }
      case "close":
        leaveStudio(null);
        return say(studio.dirty ? "Ce logement a des modifications non enregistrées. Que voulez-vous en faire ?" : "Retour au bâtiment.");
      case "visit":
        studio.visitRoom(reply.roomId);
        return say(reply.text);
      case "undo":
        // Rien à défaire dans le logement : « annule » vise alors la dernière version du programme.
        if (!studio.canUndo) return null;
        studio.undo();
        return say("Dernier geste annulé dans le logement.");
      case "save":
        if (!interior || !studio.dirty) return say("Il n'y a rien à enregistrer : l'aménagement est à jour.");
        if (studio.blocking.length > 0) return say(`Je ne peux pas enregistrer ce plan : ${studio.blocking.map((f) => f.message).join(" ")}`);
        void saveInterior(interior.settled, false);
        return say("J'enregistre l'aménagement de ce logement.");
      case "variants":
        interior!.propose(reply.goal, reply.variants);
        return say(reply.text);
      case "edit": {
        interior!.edit(reply.plan);
        return say(withReminder(reply.text, " "));
      }
    }
  }

  /** « Montre le R+1 », « Vue de dessus » : on regarde la maquette autrement, le programme ne change pas. */
  function answerView(request: ViewRequest): { text: string; suggestions: string[] } {
    const say = (text: string, suggestions: string[] = []) => ({ text, suggestions });
    if (request.kind === "say") return say(request.text, request.suggestions);
    if (surveying || (interior && studio.dirty)) return say("Terminez ou enregistrez d'abord ce que vous dessinez, puis revenez au bâtiment.");
    if (interior) studio.close();
    setOverlay(null);
    setTab("model");
    if (request.kind === "floor") {
      selectFloor(request.floor);
      return say(request.floor === null ? "Voici tout le bâtiment." : `Voici le niveau ${floorLabel(request.floor)}. Cliquez sur un logement pour le sélectionner ou y entrer.`, request.floor === null ? [] : ["Affiche tout le bâtiment"]);
    }
    if (request.kind === "hide") {
      if (!hiddenFloors.has(request.floor)) toggleFloor(request.floor);
      return say(`Le niveau ${floorLabel(request.floor)} est masqué.`, ["Affiche tout le bâtiment"]);
    }
    if (!webgl) return say("La maquette 3D n'est pas disponible dans ce navigateur : il n'y a pas de point de vue à changer.");
    if (request.kind === "zoom") viewer.current?.zoom(request.direction);
    else viewer.current?.show(request.view);
    return say("C'est fait. Ces vues sont aussi dans « Affichage », en bas de la maquette.");
  }
  /** Le logement ouvert, si son relevé peut être corrigé sur le plan importé. */
  const revisable =
    interior && isSurveyed(interior.settled) && findDocument(interior.settled.survey.document.id)
      ? { unitId: interior.shell.unitId, plan: interior.settled }
      : null;
  /** Change d'écran. « Bâtiment » rend ce que l'on y regardait ; un second clic quitte le logement. */
  const go = (next: Place) => {
    setTab("model");
    if (next === "site" || next === "requirements") return showGround(next);
    if (next === "comparison") return showComparison();
    if (next === "market") return showMarket();
    if (next === "plans") return setOverlay({ type: "plans" });
    if (place !== "building") return setOverlay(null);
    if (surveying) closeTracing();
    else if (interior) leaveStudio(null);
  };
  /** « Précédent » et « Suivant » du navigateur : montre l'écran que dit l'adresse. */
  function showAddress(params: URLSearchParams) {
    const asked = findDocument(params.get("plan") ?? undefined);
    const next = placeOf(params.get("ecran"));
    const unitId = params.get("logement");
    if (asked) {
      setTab("model");
      return setOverlay({ type: "document", id: asked.id });
    }
    if (next !== "building") return go(next);
    if (unitId && currentLayout.units.some((u) => u.unitId === unitId)) return leaveStudio(unitId);
    if (interior) return leaveStudio(null);
    studio.close();
    setOverlay(null);
  }
  useScreenAddress(
    {
      ecran: place === "building" || openDocument || surveying ? null : PLACES.find((p) => p.id === place)!.slug,
      plan: openDocument?.id ?? null,
      logement: interior?.unitId ?? null,
      scenario: active.isMain ? null : active.id,
    },
    canSave,
    showAddress,
  );
  const undo = undoTarget(history, revision);
  const undoLast =
    undo &&
    (() => void goTo(undo, `Modification annulée : « ${revision.summary} ». Le programme est revenu à la version ${undo.number}.`));
  const redo = redoTarget(history, revision);
  const changeText = changes && describeUnitChanges(changes);
  /** À droite, sur grand écran : un panneau ouvert, ou les outils d'un logement quand il est refermé. */
  const aside = !showsModel ? null : interior ? (interior.showsPanel ? "panel" : "tools") : showsDetails ? "panel" : null;

  return (
    <div className="flex h-dvh flex-col">
      <WorkspaceHeader
        project={project}
        scenarios={scenarios}
        active={active}
        busy={busy}
        nav={{
          place,
          marks: {
            requirements: { count: gaps, isAlert: true, description: gaps > 0 ? plural(gaps, "consigne non respectée", "consignes non respectées") : "" },
            comparison: { count: columns.length > 1 ? columns.length : 0, isAlert: false, description: columns.length > 1 ? `${columns.length} à comparer` : "" },
          },
          onGo: go,
        }}
        undo={
          interior
            ? { label: "Annuler le dernier geste (Ctrl+Z)", hint: "Annuler le dernier geste (Ctrl+Z)", onClick: interior.canUndo ? interior.undo : undefined }
            : { label: "Annuler la dernière modification", hint: undo ? `Annuler : ${revision.summary}` : "Rien à annuler", onClick: busy || !undoLast ? undefined : undoLast }
        }
        redo={
          interior
            ? { label: "Rétablir le geste (Ctrl+Y)", hint: "Rétablir le geste (Ctrl+Y)", onClick: interior.canRedo ? interior.redo : undefined }
            : {
                label: "Rétablir la modification annulée",
                hint: redo ? `Rétablir : ${redo.summary}` : "Rien à rétablir",
                onClick: busy || !redo ? undefined : () => void goTo(redo, `Modification rétablie : « ${redo.summary} » (version ${redo.number}).`),
              }
        }
        onExport={() => setExporting({ unitId: interior?.unitId ?? null })}
        onLeave={() => {
          if (unsaved) setLeaving({ work: studio.dirty ? "interior" : survey.hasWork ? "survey" : "ground", next: () => router.push("/projets") });
          return !unsaved;
        }}
        onOpenScenario={(id) => void openScenario(id)}
        onDuplicate={() => void duplicate()}
        onCompare={showComparison}
      />

      <div
        className="grid min-h-0 flex-1 lg:grid-cols-(--columns)"
        style={{ "--columns": expanded ? "minmax(0,1fr)" : `${folded ? "3.25rem" : "20.5rem"} minmax(0,1fr) ${aside === null ? "" : aside === "panel" ? "21.5rem" : "5rem"}` } as CSSProperties}
      >
        {folded && !expanded && (
          <button
            type="button"
            onClick={() => fold(false)}
            aria-label={waiting ? `Ouvrir l'assistant. ${waiting}` : "Ouvrir l'assistant"}
            title={waiting ?? "Ouvrir l'assistant"}
            className="group hidden flex-col items-center gap-3 border-r border-line bg-surface pt-3.5 text-ink-soft transition-colors hover:bg-canvas hover:text-navy lg:flex"
          >
            <PanelLeftOpen className="size-[18px]" aria-hidden />
            <span className="text-sm font-semibold [writing-mode:vertical-rl]">Assistant</span>
            {waiting && <span className="size-2 rounded-full bg-navy" aria-hidden />}
          </button>
        )}
        <aside aria-label="Assistant" className={clsx("min-h-0 border-line bg-surface lg:border-r", expanded || folded ? "lg:hidden" : "lg:block", shownTab !== "assistant" && "hidden")}>
          <AssistantPanel
            brief={project.brief}
            conversation={conversation}
            scenarios={scenarios}
            activeScenarioId={active.id}
            activeRevisionIds={activeIds}
            canSave={canSave}
            shownVariantId={showsModel ? (preview?.id ?? null) : null}
            currentRevisionId={revision.id}
            onUndo={undoLast}
            onShowProposal={() => showModel({ type: "preview", id: PROPOSAL })}
            onShowVariant={(id) => showModel({ type: "preview", id })}
            onCompare={showComparison}
            onFold={() => fold(true)}
          />
        </aside>
        <main className={clsx("min-h-0 min-w-0 flex-col lg:flex", shownTab === "model" ? "flex" : "hidden")}>
          {viewed && showsModel ? (
            <VersionBar
              number={viewed.number}
              changes={changeText}
              busy={busy}
              onRestore={() =>
                void goTo(viewed, `Le programme est revenu au contenu de la version ${viewed.number}. Rien n'est effacé de l'historique.`)
              }
              onClose={() => setView(CURRENT)}
            />
          ) : (
            pending &&
            showsModel && (
              <ProposalBar
                previews={previews}
                shownId={preview?.id ?? null}
                changes={changeText}
                onShow={(id) => setView(id === null ? CURRENT : { type: "preview", id })}
              />
            )
          )}
          <div className="relative min-h-0 flex-1">
            {/* Par-dessus la maquette, qui reste chargée : on y revient aussitôt. */}
            {openDocument && (
              <div className="absolute inset-0 z-10">
                <DocumentView
                  key={openDocument.id}
                  document={openDocument}
                  documents={documents}
                  resumes={surveyDraft?.document.id === openDocument.id && surveyDraft.unitId === null && survey.hasWork}
                  onTrace={(sheet) => traceOn(openDocument, sheet)}
                  onClose={() => setOverlay({ type: "plans" })}
                />
              </div>
            )}
            {place === "plans" && !openDocument && !surveying && (
              <div className="absolute inset-0 z-10">
                <DocumentList documents={documents} onOpen={(id) => setOverlay({ type: "document", id })} />
              </div>
            )}
            {surveying && (
              <div className="absolute inset-0 z-10">
                <SurveyView
                  survey={{ ...survey, draft: surveyDraft! }}
                  document={surveyDocument}
                  documents={documents}
                  units={currentLayout.units}
                  arrangedUnitIds={savedUnitIds}
                  suggestedUnitId={selectedUnitId}
                  onClose={closeTracing}
                  onDone={finishTracing}
                />
              </div>
            )}
            {place === "site" && (
              <div className="absolute inset-0 z-10">
                <SiteView
                  key={landSearch.id}
                  search={landSearch.query}
                  onSearched={() => setLandSearch((s) => ({ ...s, query: "" }))}
                  ground={ground}
                  documents={documents}
                  scenarioName={active.name}
                  freeScenarios={MAX_SCENARIOS - scenarios.length}
                  latitude={latitude}
                  commune={commune}
                  busy={busy || studying}
                  error={groundError}
                  onSave={() => void commitGround(ground.operations, false)}
                  onStudy={(request) => void study(request)}
                  onOpenRequirements={() => showGround("requirements")}
                  onOpenMarket={showMarket}
                  onShowEnvelope={() => {
                    setShowsEnvelope(true);
                    showModel();
                  }}
                />
              </div>
            )}
            {place === "requirements" && (
              <div className="absolute inset-0 z-10">
                <RequirementsView
                  key={active.id}
                  ground={ground}
                  lockedTotalUnits={revision.program.lockedTotalUnits}
                  otherScenarios={scenarios.length - 1}
                  sharedByDefault={sharesRules}
                  documents={documents}
                  latitude={latitude}
                  busy={busy}
                  error={groundError}
                  loadStart={loadStart}
                  onSave={(toAll) => void commitGround(ground.operations, toAll)}
                  onUnlock={() => void unlockTotal()}
                  onOpenSite={() => showGround("site")}
                />
              </div>
            )}
            {place === "comparison" && (
              <div className="absolute inset-0 z-10">
                <ScenarioComparison
                  scenarios={columns}
                  busy={busy}
                  error={scenarioError}
                  onOpen={(id) => void openScenario(id)}
                  onPreview={(id) => showModel({ type: "preview", id })}
                  onApply={pending?.kind === "variants" ? (id) => void conversation.applyVariant(pending, id) : null}
                  onSetMain={(id) => void state.setMain(id).then(succeeded)}
                  onRename={(id, name) => state.rename(id, name).then(succeeded)}
                  onDelete={(id) => state.remove(id).then(succeeded)}
                  onDuplicate={scenarios.length < MAX_SCENARIOS ? () => void duplicate() : null}
                  onAsk={ask}
                />
              </div>
            )}
            {place === "market" && (
              <div className="absolute inset-0 z-10">
                <MarketView
                  project={project}
                  state={market}
                  metrics={metrics}
                  programLabel={viewed ? `Version ${viewed.number}` : preview ? "Proposition" : active.name}
                  busy={busy}
                  onAsk={ask}
                />
              </div>
            )}
            {interior && (
              <div className="absolute inset-0 z-10">
                <StudioPanel
                  studio={interior}
                  documents={documents}
                  similarCount={similarUnits.length}
                  busy={busy}
                  error={studioError}
                  webgl={webgl === true}
                  onSave={(toSimilar) => void saveInterior(interior.settled, toSimilar)}
                  onFinish={(toSimilar) => {
                    const { settled } = interior;
                    if (isSurveyed(settled)) void saveInterior({ ...settled, survey: { ...settled.survey, finished: true } }, toSimilar);
                  }}
                  onClose={() => leaveStudio(null)}
                  onStep={stepUnit}
                />
              </div>
            )}
            <div className="isolate h-full" inert={!showsModel || interior !== null}>
              <ViewerPanel
                viewer={viewer}
                program={program}
                layout={layout}
                metrics={metrics}
                activeFloor={activeFloor}
                hiddenFloors={hiddenFloors}
                highlightedUnitIds={highlightedUnitIds}
                selectedUnitId={selectedUnitId}
                onSelectFloor={selectFloor}
                onSelectUnit={setSelectedUnitId}
                onEnterUnit={showsOther ? null : (id) => leaveStudio(id)}
                showsEnvelope={showsEnvelope}
                onShowEnvelope={setShowsEnvelope}
                points={points}
                onShowDetails={aside === null ? () => setShowsDetails(true) : null}
                expanded={expanded}
                onToggleExpanded={() => setExpanded(!expanded)}
              />
            </div>
          </div>
        </main>
        {aside === "tools" && !expanded && (
          <div className="hidden min-h-0 border-l border-line bg-surface lg:block">
            <StudioTools studio={interior!} />
          </div>
        )}
        {/* Sur téléphone, le panneau a son propre écran : il est toujours prêt. */}
        <aside
          aria-label="Données du projet"
          className={clsx("min-h-0 border-line bg-surface lg:border-l", aside !== "panel" || expanded ? "lg:hidden" : "lg:block", shownTab !== "data" && "hidden")}
        >
          {interior ? (
            <Inspector
              studio={interior}
              similarCount={similarUnits.length}
              onReset={() => void saveInterior(null, false)}
              onApplyToSimilar={() => void saveInterior(interior.settled, true)}
              onShowPlan={() => setTab("model")}
              onOpenRules={() => setEditsRules(true)}
              onReviseSurvey={revisable && (() => reviseSurvey(revisable.unitId, revisable.plan))}
            />
          ) : (
            <DataPanel
              layout={layout}
              metrics={metrics}
              lockedTotalUnits={program.lockedTotalUnits}
              previewNotice={
                viewed
                  ? `Chiffres de la version ${viewed.number}. La version actuelle est la ${revision.number}.`
                  : (preview?.notice ?? null)
              }
              history={{
                history,
                currentId: revision.id,
                viewedId: viewed?.id ?? null,
                activeIds,
                onView: (id) => void viewVersion(id),
              }}
              checks={{
                warnings,
                checks,
                alerts,
                onOpenRequirements: () => showGround("requirements"),
                onOpenUnit: (id) => {
                  if (showsOther) return locateUnit(id);
                  goToUnit(id, "plan");
                  studio.setTab("analysis");
                },
                onOpenRules: showsOther ? null : () => setEditsRules(true),
              }}
              activeFloor={activeFloor}
              hiddenFloors={hiddenFloors}
              arrangedUnitIds={arrangedUnitIds}
              selectedUnitId={selectedUnitId}
              onSelectFloor={selectFloor}
              onToggleFloor={toggleFloor}
              onLocateUnit={locateUnit}
              onClose={() => setShowsDetails(false)}
            />
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title={leaving?.work === "survey" ? "Abandonner ce relevé ?" : "Quitter sans enregistrer ?"}
        cancelLabel={leaving?.work === "survey" ? "Continuer le relevé" : leaving?.work === "ground" ? "Rester ici" : "Continuer l'aménagement"}
        confirmLabel="Quitter sans enregistrer"
        pendingLabel="Fermeture…"
        onConfirm={async () => {
          if (leaving?.work === "interior") studio.discard();
          if (leaving?.work === "ground") ground.discard();
          leaving?.next();
          return {};
        }}
      >
        {leaving?.work === "survey"
          ? "Ce que vous avez tracé sur le plan importé n'est pas enregistré, et sera perdu."
          : leaving?.work === "ground"
            ? "Vos changements sur le terrain ou les consignes ne sont pas enregistrés. Ils seront perdus."
            : `Les modifications faites dans le logement ${shell?.label} ne sont pas enregistrées. Elles seront perdues.`}
      </ConfirmDialog>

      {exporting && (
        <ExportDialog
          project={project}
          program={exported.program}
          version={`${scenarios.length > 1 ? `${active.name}, ` : ""}version ${exported.number}`}
          start={{ unitId: exported.program.units.some((u) => u.id === exporting.unitId) ? exporting.unitId : null }}
          points={exported.program === program ? points : 0}
          leftOut={studio.dirty || ground.dirty ? "draft" : preview && !viewed ? "proposal" : null}
          onClose={() => setExporting(null)}
        />
      )}

      <RulesDialog open={editsRules} design={revision.program.design} onClose={() => setEditsRules(false)} onSave={saveRules} />

      <nav aria-label="Panneaux" className="grid shrink-0 auto-cols-fr grid-flow-col border-t border-line bg-surface lg:hidden">
        {[
          { id: "assistant" as const, label: "Assistant", icon: MessageSquare },
          interior
            ? { id: "model" as const, label: "Logement", icon: DoorOpen }
            : { id: "model" as const, label: place === "building" ? "Maquette" : PLACES.find((p) => p.id === place)!.label, icon: PLACE_ICONS[place] },
          ...(!showsModel ? [] : [interior ? { id: "data" as const, label: "Aménager", icon: Sofa } : { id: "data" as const, label: "Détails", icon: ChartColumn }]),
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={shownTab === id}
            onClick={() => setTab(id)}
            className={clsx("flex flex-col items-center gap-1 py-2 text-xs font-medium", shownTab === id ? "text-navy" : "text-ink-muted")}
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
