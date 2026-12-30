"use client";

import { Sparkles } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { MetersInput } from "@/components/ui/meters-input";
import { Notice } from "@/components/ui/notice";
import { SaveBar } from "@/components/ui/save-bar";
import { Screen } from "@/components/ui/screen";
import { layoutBuilding } from "@/domain/building";
import { workingAssumptions } from "@/domain/changes";
import { formatNumber, plural } from "@/domain/program";
import { describeExpected, findRequirement, measureProgram, requirementLabel, type Requirement } from "@/domain/requirements";
import { SITE_LIMITS, assumedOutline, newSite, rectangle, siteArea, type Site } from "@/domain/site";
import { SiteCanvas, type SiteSelection } from "./site-canvas";
import { SitePanel, selectClass } from "./site-panel";
import type { GroundDraft } from "./use-ground";

export interface StudyRequest {
  count: number;
  /** Les hypothèses ajoutées aux consignes. Vide si l'utilisateur les a refusées, ou s'il ne manque rien. */
  assumptions: Requirement[];
}

/** Le terrain du scénario : le dessiner, y poser les bâtiments, puis étudier ce que l'on peut y construire. */
export function SiteView({ ground, scenarioName, freeScenarios, latitude, communeName, busy, error, onSave, onStudy, onOpenRequirements, onOpenMarket }: {
  ground: GroundDraft;
  scenarioName: string;
  /** Combien de scénarios le projet peut encore accueillir. */
  freeScenarios: number;
  latitude: number | null;
  communeName: string | null;
  busy: boolean;
  error: string | null;
  onSave: () => void;
  onStudy: (request: StudyRequest) => void;
  onOpenRequirements: () => void;
  onOpenMarket: () => void;
}) {
  const { site } = ground;
  if (!site) return <Start error={error} onStart={(outline, assumedShape) => ground.change({ site: newSite({ outline, assumedShape, latitude }, ground.requirements) })} />;
  return (
    <section aria-label="Terrain" className="relative flex h-full flex-col bg-surface">
      <Editor
        site={site}
        ground={ground}
        scenarioName={scenarioName}
        freeScenarios={freeScenarios}
        latitude={latitude}
        communeName={communeName}
        busy={busy}
        error={error}
        onSave={onSave}
        onStudy={onStudy}
        onOpenRequirements={onOpenRequirements}
        onOpenMarket={onOpenMarket}
      />
    </section>
  );
}

/** Pas encore de terrain : la surface suffit pour commencer. */
function Start({ error, onStart }: { error: string | null; onStart: (outline: Site["outline"], assumedShape: boolean) => void }) {
  const [area, setArea] = useState("");
  const [width, setWidth] = useState<number | null>(null);
  const [depth, setDepth] = useState<number | null>(null);
  const value = Number(area.replace(/[^\d,.]/g, "").replace(",", "."));
  const isValid = value >= SITE_LIMITS.minArea && value <= SITE_LIMITS.maxArea;
  return (
    <Screen title="Terrain" lead="Indiquez votre terrain : l'application cherche ensuite ce que l'on peut y construire.">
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
        <p className="mt-5 text-sm leading-relaxed text-ink-soft">Vous pouvez aussi l&apos;écrire à l&apos;assistant : « Je dispose d&apos;un terrain de 2 500 m², rue au sud. Propose-moi trois scénarios. »</p>
        <p className="mt-2 text-xs text-ink-muted">L&apos;import automatique du cadastre et du PLU n&apos;est pas encore disponible.</p>
      </div>
    </Screen>
  );
}

function Editor({ site, ground, scenarioName, freeScenarios, latitude, communeName, busy, error, onSave, onStudy, onOpenRequirements, onOpenMarket }: {
  site: Site;
  ground: GroundDraft;
  scenarioName: string;
  freeScenarios: number;
  latitude: number | null;
  communeName: string | null;
  busy: boolean;
  error: string | null;
  onSave: () => void;
  onStudy: (request: StudyRequest) => void;
  onOpenRequirements: () => void;
  onOpenMarket: () => void;
}) {
  const [selection, setSelection] = useState<SiteSelection>(null);
  // Les bâtiments suivent le pointeur ; les places et les voies, plus longues à chercher, arrivent ensuite.
  const layout = useMemo(() => layoutBuilding(ground.program), [ground.program]);
  const settled = useDeferredValue(ground.program);
  const measured = useMemo(() => measureProgram(settled), [settled]);
  const retreat = {
    street: findRequirement(ground.requirements, "street_setback")?.min ?? 0,
    boundary: findRequirement(ground.requirements, "boundary_setback")?.min ?? 0,
  };
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(20rem,1fr)_auto] overflow-y-auto lg:grid-cols-[minmax(0,1fr)_21.5rem] lg:grid-rows-1 lg:overflow-hidden">
      <div className="relative min-h-0">
        <SiteCanvas
          site={site}
          layout={layout}
          measure={measured.site!}
          stale={settled !== ground.program}
          retreat={retreat}
          selection={selection}
          onSelect={setSelection}
          onChange={(next, isGesture) => ground.change({ site: next }, isGesture)}
        />
        {(ground.dirty || error) && (
          <SaveBar
            message={error ?? "Terrain modifié"}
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
        <header className="shrink-0 border-b border-line px-5 pt-4 pb-3.5">
          <h2 className="font-display text-xl leading-tight font-semibold">Terrain</h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            {formatNumber(siteArea(site))} m², {scenarioName}
          </p>
        </header>
        <div className="relative flex-1 lg:min-h-0 lg:overflow-y-auto">
          <SitePanel
            site={site}
            ground={ground}
            layout={layout}
            measured={measured}
            selection={selection}
            latitude={latitude}
            communeName={communeName}
            onSelect={setSelection}
            onOpenRequirements={onOpenRequirements}
            onOpenMarket={onOpenMarket}
          />
        </div>
        <StudyBox ground={ground} overflows={(measured.site?.overhang ?? 0) > 0.01} freeScenarios={freeScenarios} busy={busy} onStudy={onStudy} onOpenRequirements={onOpenRequirements} />
      </div>
    </div>
  );
}

/** L'action principale de l'écran, toujours visible en bas du panneau. */
function StudyBox({ ground, overflows, freeScenarios, busy, onStudy, onOpenRequirements }: {
  ground: GroundDraft;
  /** Vrai si un bâtiment sort du terrain. */
  overflows: boolean;
  freeScenarios: number;
  busy: boolean;
  onStudy: (request: StudyRequest) => void;
  onOpenRequirements: () => void;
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
          <button type="button" onClick={onOpenRequirements} className="mt-1 ml-6 font-semibold text-navy underline-offset-4 hover:underline">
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
