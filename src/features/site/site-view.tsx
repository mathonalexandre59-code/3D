"use client";

import { Save, Sparkles, Undo2, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { MetersInput } from "@/components/ui/meters-input";
import { Notice } from "@/components/ui/notice";
import { layoutBuilding } from "@/domain/building";
import { workingAssumptions } from "@/domain/changes";
import { TYPOLOGIES, computeMetrics, formatPercent } from "@/domain/program";
import { describeExpected, findRequirement, measureProgram, requirementLabel, type Requirement } from "@/domain/requirements";
import { SITE_LIMITS, assumedOutline, newSite, rectangle, type Site } from "@/domain/site";
import { SiteCanvas, type SiteSelection } from "./site-canvas";
import { SitePanel, selectClass } from "./site-panel";
import type { GroundDraft } from "./use-ground";

export interface StudyRequest {
  count: number;
  /** Les hypothèses ajoutées aux consignes. Vide si l'utilisateur les a refusées, ou s'il ne manque rien. */
  assumptions: Requirement[];
}

/** Le terrain du scénario : le dessiner, y poser les bâtiments, puis étudier ce que l'on peut y construire. */
export function SiteView({ ground, scenarioName, freeScenarios, latitude, communeName, busy, error, onSave, onStudy, onOpenRequirements, onOpenMarket, onClose }: {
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
  onClose: () => void;
}) {
  const { site } = ground;
  return (
    <section aria-label="Terrain" className="flex h-full flex-col bg-surface">
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1.5 pr-2 pl-5">
        <h2 className="font-display text-base font-semibold">Terrain</h2>
        <p className="hidden text-sm text-ink-soft md:block">{scenarioName}</p>
        <div className="ml-auto flex items-center gap-1">
          {ground.dirty && (
            <>
              <button
                type="button"
                aria-label="Annuler le dernier geste"
                title="Annuler le dernier geste"
                disabled={!ground.canUndo}
                onClick={ground.undo}
                className="grid size-8 place-items-center rounded-lg text-navy hover:bg-tint disabled:text-line-strong"
              >
                <Undo2 className="size-4" aria-hidden />
              </button>
              <button type="button" onClick={ground.discard} className="h-8 rounded-lg px-2.5 text-sm font-semibold text-ink-soft hover:bg-canvas">
                Abandonner
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onSave}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-navy px-3 text-sm font-semibold text-white hover:bg-navy-deep disabled:opacity-50"
              >
                <Save className="size-4" aria-hidden />
                Enregistrer
              </button>
            </>
          )}
          <button type="button" onClick={onClose} className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-navy hover:bg-tint">
            <X className="size-4" aria-hidden />
            Voir la maquette
          </button>
        </div>
      </div>
      {error && (
        <div className="px-5 pt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {site ? (
        <Editor
          site={site}
          ground={ground}
          freeScenarios={freeScenarios}
          latitude={latitude}
          communeName={communeName}
          busy={busy}
          onStudy={onStudy}
          onOpenRequirements={onOpenRequirements}
          onOpenMarket={onOpenMarket}
        />
      ) : (
        <Start onStart={(outline, assumedShape) => ground.change({ site: newSite({ outline, assumedShape, latitude }, ground.requirements) })} />
      )}
    </section>
  );
}

/** Pas encore de terrain : la surface suffit pour commencer. */
function Start({ onStart }: { onStart: (outline: Site["outline"], assumedShape: boolean) => void }) {
  const [area, setArea] = useState("");
  const [width, setWidth] = useState<number | null>(null);
  const [depth, setDepth] = useState<number | null>(null);
  const value = Number(area.replace(/[^\d,.]/g, "").replace(",", "."));
  const isValid = value >= SITE_LIMITS.minArea && value <= SITE_LIMITS.maxArea;
  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto px-5 py-8">
      <div className="mx-auto max-w-2xl">
        <h3 className="font-display text-xl font-semibold">Que peut-on construire sur votre terrain ?</h3>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          Indiquez le terrain, puis vos règles (hauteur, retraits, espaces verts, stationnement). L&apos;application cherche les implantations qui les respectent, les compare et les montre en 3D.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <form
            className="rounded-xl border border-line-strong p-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (isValid) onStart(assumedOutline(value), true);
            }}
          >
            <h4 className="font-semibold">Je connais la surface</h4>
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
            className="rounded-xl border border-line-strong p-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (width && depth) onStart(rectangle(width, depth), false);
            }}
          >
            <h4 className="font-semibold">Je connais les dimensions</h4>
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
        <Notice className="mt-6">
          Vous pouvez aussi l&apos;écrire à l&apos;assistant : « Je dispose d&apos;un terrain de 2 500 m², rue au sud. Propose-moi trois scénarios. » L&apos;import automatique du cadastre et du PLU n&apos;est pas encore disponible : les règles que vous saisissez gardent leur source et leur date.
        </Notice>
      </div>
    </div>
  );
}

function Editor({ site, ground, freeScenarios, latitude, communeName, busy, onStudy, onOpenRequirements, onOpenMarket }: {
  site: Site;
  ground: GroundDraft;
  freeScenarios: number;
  latitude: number | null;
  communeName: string | null;
  busy: boolean;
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
    <div className="relative grid min-h-0 flex-1 grid-rows-[minmax(20rem,1fr)_auto] overflow-y-auto lg:grid-cols-[1fr_21.5rem] lg:grid-rows-1 lg:overflow-hidden">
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
      <div className="relative border-line lg:min-h-0 lg:overflow-y-auto lg:border-l">
        <StudyBox ground={ground} overflows={(measured.site?.overhang ?? 0) > 0.01} freeScenarios={freeScenarios} busy={busy} onStudy={onStudy} onOpenRequirements={onOpenRequirements} />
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
    </div>
  );
}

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
  const { totalUnits, byTypology } = computeMetrics(ground.program);
  const mix = TYPOLOGIES.filter((t) => byTypology[t].count > 0).map((t) => `${formatPercent(byTypology[t].count / totalUnits)} de ${t}`);
  return (
    <section aria-label="Étude de faisabilité" className="border-b border-line bg-tint px-5 py-4">
      <h3 className="font-semibold">Que peut-on construire ici ?</h3>
      <p className="mt-1 text-xs leading-relaxed text-ink-soft">
        L&apos;application cherche les implantations qui respectent toutes vos consignes, avec la répartition du programme affiché : {mix.join(", ")}.
      </p>
      {overflows && <p className="mt-2 text-xs font-semibold">Le bâtiment actuel dépasse du terrain : l&apos;étude cherchera ce qui y tient.</p>}
      {missing.length > 0 && (
        <label className="mt-3 flex items-start gap-2 text-xs leading-relaxed">
          <input type="checkbox" checked={assumes} onChange={(event) => setAssumes(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-navy" />
          <span>
            <span className="font-semibold">Compléter les règles manquantes par des hypothèses de travail</span> : {missing.map((r) => `${requirementLabel(r).toLocaleLowerCase("fr")} ${describeExpected(r)}`).join(", ")}. Elles ne viennent pas du PLU.{" "}
            <button type="button" onClick={onOpenRequirements} className="font-semibold text-navy underline underline-offset-4">
              Saisir les vraies règles
            </button>
          </span>
        </label>
      )}
      <div className="mt-3 flex gap-2">
        <label>
          <span className="sr-only">Nombre d&apos;implantations</span>
          <select value={count} disabled={freeScenarios === 0} onChange={(event) => setWanted(Number(event.target.value))} className={`${selectClass} h-10 w-16`}>
            {Array.from({ length: Math.max(1, Math.min(4, freeScenarios)) }, (_, i) => i + 1).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <Button className="flex-1" disabled={busy || freeScenarios === 0} onClick={() => onStudy({ count, assumptions: assumes ? missing : [] })}>
          <Sparkles className="size-4" aria-hidden />
          {busy ? "Recherche…" : "Étudier le terrain"}
        </Button>
      </div>
      {freeScenarios === 0 && <p className="mt-2 text-xs text-ink-soft">Le projet a déjà le nombre maximal de scénarios. Supprimez-en un dans « Comparer » pour lancer une étude.</p>}
    </section>
  );
}
