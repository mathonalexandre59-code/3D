"use client";

import { ArrowRight, Sparkles } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { MetersInput } from "@/components/ui/meters-input";
import { Notice } from "@/components/ui/notice";
import { SaveBar } from "@/components/ui/save-bar";
import { Screen } from "@/components/ui/screen";
import { Tabs } from "@/components/ui/tabs";
import { layoutBuilding } from "@/domain/building";
import { envelopeOf, workingAssumptions } from "@/domain/changes";
import { TOPICS, requirementsOn, type Topic } from "@/domain/land";
import { formatNumber, plural } from "@/domain/program";
import { describeExpected, measureProgram, requirementLabel, type Requirement } from "@/domain/requirements";
import { SITE_LIMITS, assumedOutline, newSite, rectangle, siteArea, type Site } from "@/domain/site";
import type { Documents } from "../documents/use-documents";
import { ParcelPicker, type PickedLand } from "../land/parcel-picker";
import { RegulationView } from "../land/regulation-view";
import { ConstraintsTab } from "./constraints-tab";
import { LayoutTab } from "./layout-tab";
import { PlotTab } from "./plot-tab";
import { SiteCanvas, type SiteSelection, type SiteTab } from "./site-canvas";
import { selectClass } from "./site-parts";
import { TracePlot } from "./trace-plot";
import type { GroundDraft } from "./use-ground";

export interface StudyRequest {
  count: number;
  /** Les hypothèses ajoutées aux consignes. Vide si l'utilisateur les a refusées, ou s'il ne manque rien. */
  assumptions: Requirement[];
}
interface Props {
  /** L'adresse ou la référence demandée dans la conversation. Vide : aucune. */
  search: string;
  onSearched: () => void;
  ground: GroundDraft;
  documents: Documents;
  scenarioName: string;
  /** Combien de scénarios le projet peut encore accueillir. */
  freeScenarios: number;
  latitude: number | null;
  commune: { code: string; name: string } | null;
  busy: boolean;
  error: string | null;
  onSave: () => void;
  onStudy: (request: StudyRequest) => void;
  onOpenRequirements: () => void;
  onOpenMarket: () => void;
  /** Montre le gabarit dans la maquette 3D. */
  onShowEnvelope: () => void;
}
/** Ce qui occupe tout l'écran par-dessus le plan. */
type Overlay = { type: "map" } | { type: "form" } | { type: "trace" } | { type: "rules"; topic?: Topic } | null;

/** Le terrain du scénario : le trouver, connaître ce qui s'y impose, puis y poser les bâtiments. */
export function SiteView(props: Props) {
  const { ground, commune, documents } = props;
  const { site } = ground;
  const [overlay, setOverlay] = useState<Overlay>(site && !props.search ? null : { type: "map" });
  const close = () => {
    setOverlay(null);
    if (props.search) props.onSearched();
  };
  const [note, setNote] = useState<string | null>(null);

  const place = (next: Site) => {
    ground.change({ site: next });
    close();
  };
  const pick = ({ facts, hasHoles }: PickedLand) => {
    setNote(hasHoles ? "Une parcelle enclavée au milieu du terrain n'en fait pas partie : marquez-la comme zone à ne pas construire." : null);
    place(newSite({ ...facts, parking: site?.parking ?? "surface" }, ground.requirements));
  };

  if (overlay?.type === "map" || (!site && overlay === null)) {
    return (
      <ParcelPicker
        communeCode={commune?.code ?? null}
        communeName={commune?.name ?? null}
        query={props.search}
        onPick={pick}
        onClose={site ? close : undefined}
        alternative={site ? undefined : { label: "Continuer sans adresse", onClick: () => setOverlay({ type: "form" }) }}
      />
    );
  }
  if (overlay?.type === "trace") {
    return <TracePlot documents={documents} onClose={() => setOverlay(site ? null : { type: "form" })} onDone={(land) => (setNote(null), place(newSite({ ...land, latitude: site?.latitude ?? props.latitude, parking: site?.parking ?? "surface" }, ground.requirements)))} />;
  }
  if (!site) {
    return <Start onTrace={() => setOverlay({ type: "trace" })} error={props.error} onOpenMap={() => setOverlay({ type: "map" })} onStart={(outline, assumedShape) => place(newSite({ outline, assumedShape, latitude: props.latitude }, ground.requirements))} />;
  }
  if (overlay?.type === "rules") {
    return <RegulationView land={site.land} requirements={ground.requirements} documents={documents} topic={overlay.topic} onChange={(requirements) => ground.change({ requirements })} onClose={close} />;
  }
  return (
    <section aria-label="Terrain" className="relative flex h-full flex-col bg-surface">
      <Editor {...props} site={site} note={note} onOpen={setOverlay} />
    </section>
  );
}

/** Pas encore de terrain : la surface suffit pour commencer. */
function Start({ error, onOpenMap, onTrace, onStart }: { error: string | null; onOpenMap: () => void; onTrace: () => void; onStart: (outline: Site["outline"], assumedShape: boolean) => void }) {
  const [area, setArea] = useState("");
  const [width, setWidth] = useState<number | null>(null);
  const [depth, setDepth] = useState<number | null>(null);
  const value = Number(area.replace(/[^\d,.]/g, "").replace(",", "."));
  const isValid = value >= SITE_LIMITS.minArea && value <= SITE_LIMITS.maxArea;
  return (
    <Screen title="Terrain" lead="Sans adresse, quelques mesures suffisent pour commencer. Vous choisirez la vraie parcelle plus tard.">
      <div className="max-w-3xl">
        {error && <Notice tone="error">{error}</Notice>}
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <form
            className="flex flex-col items-start rounded-xl border border-line p-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (isValid) onStart(assumedOutline(value), true);
            }}
          >
            <h3 className="font-semibold">Je connais la surface</h3>
            <p className="mt-1 mb-4 text-sm text-ink-soft">L&apos;application part d&apos;un rectangle, que vous corrigez ensuite.</p>
            <label className="text-xs font-medium text-ink-soft">
              Surface du terrain (m²)
              <input
                value={area}
                onChange={(event) => setArea(event.target.value)}
                inputMode="decimal"
                autoComplete="off"
                placeholder="2 500"
                className="mt-1 block h-10 w-36 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink tabular-nums placeholder:text-ink-muted"
              />
            </label>
            <Button type="submit" className="mt-4" disabled={!isValid}>
              Dessiner ce terrain
            </Button>
          </form>
          <form
            className="flex flex-col items-start rounded-xl border border-line p-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (width && depth) onStart(rectangle(width, depth), false);
            }}
          >
            <h3 className="font-semibold">Je connais les dimensions</h3>
            <p className="mt-1 mb-4 text-sm text-ink-soft">La largeur se mesure le long de la rue.</p>
            <div className="flex gap-3">
              <MetersInput label="Largeur" value={width} min={5} max={SITE_LIMITS.maxSize} placeholder="45" onChange={setWidth} />
              <MetersInput label="Profondeur" value={depth} min={5} max={SITE_LIMITS.maxSize} placeholder="55" onChange={setDepth} />
            </div>
            <Button type="submit" className="mt-4" disabled={!width || !depth || width * depth < SITE_LIMITS.minArea}>
              Dessiner ce terrain
            </Button>
          </form>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line p-5">
          <div className="min-w-52 flex-1">
            <h3 className="font-semibold">J&apos;ai un plan</h3>
            <p className="mt-1 text-sm text-ink-soft">Plan de masse ou de géomètre : vous retracez le contour par-dessus.</p>
          </div>
          <Button variant="secondary" onClick={onTrace}>
            Tracer sur un plan
          </Button>
        </div>
        <p className="mt-5 text-sm leading-relaxed text-ink-soft">Vous pouvez aussi l&apos;écrire à l&apos;assistant : « Je dispose d&apos;un terrain de 2 500 m², rue au sud. Propose-moi trois scénarios. »</p>
        <button type="button" onClick={onOpenMap} className="mt-4 text-sm font-semibold text-navy underline-offset-4 hover:underline">
          Chercher plutôt la parcelle sur la carte
        </button>
      </div>
    </Screen>
  );
}

const STEPS = [
  ["plot", "Parcelle"],
  ["constraints", "Contraintes"],
  ["layout", "Implantation"],
] as const satisfies (readonly [SiteTab, string])[];

function Editor({ site, note, ground, scenarioName, freeScenarios, latitude, commune, busy, error, onSave, onStudy, onOpen, onOpenRequirements, onOpenMarket, onShowEnvelope }: Omit<Props, "documents"> & {
  site: Site;
  /** Une remarque sur le terrain qui vient d'être choisi. */
  note: string | null;
  onOpen: (overlay: Overlay) => void;
}) {
  // On reprend là où il reste quelque chose à faire.
  const [tab, setTab] = useState<SiteTab>(() => (site.assumedShape && !site.land ? "plot" : TOPICS.some((t) => requirementsOn(t, ground.requirements).length > 0) ? "layout" : site.land ? "constraints" : "layout"));
  const [selection, setSelection] = useState<SiteSelection>(null);
  const [shownId, setShownId] = useState<string | null>(null);
  const [photo, setPhoto] = useState(false);
  // Les bâtiments suivent le pointeur ; les places, les voies et la zone constructible, plus longues à chercher, arrivent ensuite.
  const layout = useMemo(() => layoutBuilding(ground.program), [ground.program]);
  const settled = useDeferredValue(ground.program);
  const measured = useMemo(() => measureProgram(settled), [settled]);
  const envelope = useMemo(() => envelopeOf(settled.site ?? site, settled.requirements), [settled, site]);
  const shown = tab === "constraints" ? site.land?.constraints.find((c) => c.id === shownId) : undefined;
  /** Choisir un élément du plan ouvre l'étape qui le règle. */
  const select = (next: SiteSelection) => {
    setSelection(next);
    if (next) setTab(next.type === "building" ? "layout" : next.type === "zone" ? "constraints" : "plot");
  };
  const next = tab === "plot" ? ("constraints" as const) : ("layout" as const);
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(20rem,1fr)_auto] overflow-y-auto lg:grid-cols-[minmax(0,1fr)_21.5rem] lg:grid-rows-1 lg:overflow-hidden">
      <div className="relative min-h-0">
        <SiteCanvas
          site={site}
          tab={tab}
          layout={layout}
          measure={measured.site!}
          envelope={envelope}
          stale={settled !== ground.program}
          highlight={shown ? shown.areas : null}
          photo={photo}
          selection={selection}
          onPhoto={setPhoto}
          onSelect={select}
          onChange={(changed, isGesture) => ground.change({ site: changed }, isGesture)}
        />
        {(ground.dirty || error) && (
          <SaveBar
            message={error ?? (ground.siteChanged && ground.rulesChanged ? "Terrain et consignes modifiés" : ground.rulesChanged ? "Consignes modifiées" : "Terrain modifié")}
            isError={error !== null}
            busy={busy}
            canUndo={ground.canUndo}
            onUndo={ground.dirty ? ground.undo : undefined}
            onDiscard={ground.dirty ? ground.discard : undefined}
            onSave={ground.dirty ? onSave : undefined}
          />
        )}
      </div>
      <div className="flex flex-col border-line max-lg:border-t lg:min-h-0 lg:border-l">
        <header className="shrink-0 px-5 pt-4 pb-1">
          <h2 className="font-display text-xl leading-tight font-semibold">Terrain</h2>
          <p className="mt-0.5 truncate text-sm text-ink-muted">
            {formatNumber(Math.round(siteArea(site)))} m², {site.land?.commune.name || scenarioName}
          </p>
        </header>
        <Tabs id="site" label="Étapes du terrain" tabs={STEPS} value={tab} onChange={(value) => (setTab(value), setSelection(null))} />
        <div id={`site-panel-${tab}`} role="tabpanel" aria-labelledby={`site-tab-${tab}`} className="relative flex-1 lg:min-h-0 lg:overflow-y-auto">
          {note && tab !== "layout" && (
            <div className="px-5 pt-4">
              <Notice tone="warning" className="text-xs">{note}</Notice>
            </div>
          )}
          {tab === "plot" && (
            <PlotTab
              site={site}
              ground={ground}
              selection={selection}
              latitude={latitude}
              communeName={commune?.name ?? null}
              onSelect={select}
              onOpenMap={() => onOpen({ type: "map" })}
              onTrace={() => onOpen({ type: "trace" })}
              onOpenMarket={onOpenMarket}
            />
          )}
          {tab === "constraints" && (
            <ConstraintsTab
              site={site}
              ground={ground}
              selection={selection}
              shownId={shownId}
              onShow={setShownId}
              onSelect={select}
              onOpenRules={(topic) => onOpen({ type: "rules", topic })}
              onOpenMap={() => onOpen({ type: "map" })}
            />
          )}
          {tab === "layout" && (
            <LayoutTab
              site={site}
              ground={ground}
              layout={layout}
              measured={measured}
              envelope={envelope}
              selection={selection}
              onSelect={select}
              onOpenRequirements={onOpenRequirements}
              onOpenRules={() => onOpen({ type: "rules", topic: "height" })}
              onShowEnvelope={onShowEnvelope}
            />
          )}
        </div>
        {tab === "layout" ? (
          <StudyBox ground={ground} overflows={(measured.site?.overhang ?? 0) > 0.01} freeScenarios={freeScenarios} busy={busy} onStudy={onStudy} onOpenRules={() => onOpen({ type: "rules" })} />
        ) : (
          <div className="shrink-0 border-t border-line px-5 py-3">
            <Button variant="secondary" className="w-full" onClick={() => (setTab(next), setSelection(null))}>
              {next === "constraints" ? "Suivant : les contraintes" : "Suivant : l'implantation"}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** L'action principale de l'écran, toujours visible en bas du panneau. */
function StudyBox({ ground, overflows, freeScenarios, busy, onStudy, onOpenRules }: {
  ground: GroundDraft;
  /** Vrai si un bâtiment sort du terrain. */
  overflows: boolean;
  freeScenarios: number;
  busy: boolean;
  onStudy: (request: StudyRequest) => void;
  onOpenRules: () => void;
}) {
  const [wanted, setWanted] = useState(3);
  const [assumes, setAssumes] = useState(true);
  const count = Math.min(wanted, freeScenarios);
  const missing = useMemo(() => workingAssumptions(ground.requirements), [ground.requirements]);
  return (
    <section aria-label="Étude de faisabilité" className="shrink-0 border-t border-line px-5 py-4">
      <h3 className="font-semibold">Que peut-on construire ici ?</h3>
      {overflows && <p className="mt-1 text-xs text-ink-soft">Le bâtiment actuel dépasse du terrain : l&apos;étude cherche ce qui y tient.</p>}
      {missing.length > 0 && (
        <div className="mt-2 text-xs leading-relaxed text-ink-soft">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={assumes} onChange={(event) => setAssumes(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-navy" />
            <span>
              <span className="font-medium text-ink">Hypothèses de travail pour les règles manquantes</span> : {missing.map((r) => `${requirementLabel(r).toLocaleLowerCase("fr")} ${describeExpected(r)}`).join(", ")}. Elles ne viennent pas du PLU.
            </span>
          </label>
          <button type="button" onClick={onOpenRules} className="mt-1 ml-6 font-semibold text-navy underline-offset-4 hover:underline">
            Saisir les vraies règles
          </button>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <label>
          <span className="sr-only">Nombre d&apos;implantations</span>
          <select value={count} disabled={freeScenarios === 0} onChange={(event) => setWanted(Number(event.target.value))} className={`${selectClass} h-10`}>
            {Array.from({ length: Math.max(1, Math.min(4, freeScenarios)) }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {plural(n, "solution")}
              </option>
            ))}
          </select>
        </label>
        <Button className="flex-1 px-3" disabled={busy || freeScenarios === 0} onClick={() => onStudy({ count, assumptions: assumes ? missing : [] })}>
          <Sparkles className="size-4" aria-hidden />
          {busy ? "Recherche…" : "Étudier le terrain"}
        </Button>
      </div>
      {freeScenarios === 0 && <p className="mt-2 text-xs text-ink-soft">Le projet a déjà le nombre maximal de scénarios. Supprimez-en un dans « Scénarios » pour lancer une étude.</p>}
    </section>
  );
}
