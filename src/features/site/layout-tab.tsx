"use client";

import { clsx } from "clsx";
import { AlignHorizontalJustifyCenter, Box, LocateFixed, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import { Notice } from "@/components/ui/notice";
import type { BuildingLayout } from "@/domain/building";
import type { Envelope } from "@/domain/changes";
import { floorLabel, formatNumber, plural } from "@/domain/program";
import { checkRequirements, isBuiltIn, subjectInfo, type Measured } from "@/domain/requirements";
import { SITE_LIMITS, addBuilding, mainStreet, moveBuilding, removeBuilding, setShare, siteEdges, startClearances, type Site } from "@/domain/site";
import { Action } from "../interior/action";
import { CheckLine } from "../requirements/check-row";
import type { SiteSelection } from "./site-canvas";
import { Facts } from "./site-parts";
import type { GroundDraft } from "./use-ground";

type Part = "parking" | "buildings" | "rules" | "measures";
const square = (area: number) => `${formatNumber(Math.round(area))} m²`;

/** Étape 3 : le volume permis, les bâtiments posés dessus, et ce que cela donne. */
export function LayoutTab({ site, ground, layout, measured, envelope, selection, onSelect, onOpenRequirements, onOpenRules, onShowEnvelope }: {
  site: Site;
  ground: GroundDraft;
  layout: BuildingLayout;
  measured: Measured;
  envelope: Envelope;
  selection: SiteSelection;
  onSelect: (selection: SiteSelection) => void;
  onOpenRequirements: () => void;
  onOpenRules: () => void;
  onShowEnvelope: () => void;
}) {
  const change = (next: Site | null) => next && ground.change({ site: next });
  const street = mainStreet(siteEdges(site));
  const checks = checkRequirements(measured).filter((c) => isBuiltIn(c.requirement) || subjectInfo(c.requirement.subject).family === "planning");
  const measure = measured.site!;
  const broken = checks.filter((c) => c.state === "broken").length;
  const unknown = checks.filter((c) => c.state === "unknown").length;

  // Tout est replié, sauf ce qui demande une correction.
  const [part, setPart] = useState<Part | null>(broken > 0 ? "rules" : null);
  const [lastSelection, setLastSelection] = useState(selection);
  if (selection !== lastSelection) {
    setLastSelection(selection);
    if (selection?.type === "building") setPart("buildings");
  }
  const section = (id: Part) => ({ open: part === id, onToggle: (open: boolean) => setPart(open ? id : null) });

  return (
    <div>
      <EnvelopeSummary envelope={envelope} isSaved={!ground.dirty} onOpenRules={onOpenRules} onShow={onShowEnvelope} />
      <Disclosure
        title="Règles d'urbanisme"
        value={
          broken > 0 ? <span className="font-semibold text-warning-ink">{plural(broken, "écart")}</span> : unknown > 0 ? `${unknown} à vérifier` : checks.length > 1 ? "Respectées" : "Aucune"
        }
        {...section("rules")}
      >
        <ul className="divide-y divide-line">{checks.map((check) => <CheckLine key={check.requirement.id} check={check} />)}</ul>
        <button type="button" onClick={onOpenRequirements} className="mt-2 text-sm font-semibold text-navy underline-offset-4 hover:underline">
          Toutes les consignes
        </button>
      </Disclosure>

      <Disclosure title="Bâtiments" value={site.buildings.length} {...section("buildings")}>
        <ul className="space-y-1">
          {layout.buildings.map(({ index, levels }) => {
            const units = layout.units.filter((u) => u.building === index).length;
            const isActive = selection?.type === "building" && selection.index === index;
            const placement = site.buildings[index];
            return (
              <li key={index} className={clsx("rounded-lg", isActive && "bg-tint")}>
                <button
                  type="button"
                  aria-expanded={isActive}
                  onClick={() => onSelect(isActive ? null : { type: "building", index })}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-tint"
                >
                  <span className="font-medium">Bâtiment {index + 1}</span>
                  <span className="text-ink-muted tabular-nums">
                    {levels > 0 ? `${floorLabel(levels - 1)}, ` : ""}
                    {plural(units, "logement")}
                  </span>
                </button>
                {isActive && (
                  <div className="space-y-3 px-2 pb-3">
                    <div className="flex items-end gap-2">
                      <DegreesInput value={placement.angle} onChange={(angle) => change(moveBuilding(site, index, { angle }))} />
                      <Action icon={AlignHorizontalJustifyCenter} onClick={() => change(moveBuilding(site, index, { angle: street.angle }))}>
                        Face à la rue
                      </Action>
                    </div>
                    {site.buildings.length > 1 && (
                      <label className="block text-xs font-medium text-ink-soft">
                        <span className="flex justify-between">
                          Part des logements <span className="tabular-nums">{Math.round(placement.share * 100)} %</span>
                        </span>
                        <input type="range" min={10} max={90} step={5} value={Math.round(placement.share * 100)} onChange={(event) => change(setShare(site, index, Number(event.target.value) / 100))} className="mt-1 w-full accent-navy" />
                      </label>
                    )}
                    {site.buildings.length > 1 && (
                      <Action
                        icon={Trash2}
                        onClick={() => {
                          onSelect(null);
                          change(removeBuilding(site, index));
                        }}
                      >
                        Retirer ce bâtiment
                      </Action>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-2">
          <Action icon={Plus} disabled={site.buildings.length >= SITE_LIMITS.maxBuildings} onClick={() => change(addBuilding(site, startClearances(ground.requirements)))}>
            Ajouter un bâtiment
          </Action>
        </div>
        <p className="mt-2 text-xs text-ink-muted">Les logements du programme se répartissent entre les bâtiments : leur longueur en dépend.</p>
      </Disclosure>

      <Disclosure title="Stationnement et accès" value={measure.spacesNeeded > 0 || measure.spaces > 0 ? plural(measure.spaces, "place") : "Aucune place"} {...section("parking")}>
        <div role="radiogroup" aria-label="Stationnement" className="grid grid-cols-2 gap-1 rounded-lg bg-canvas p-1">
          {([["surface", "En surface"], ["underground", "En sous-sol"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={site.parking === value}
              onClick={() => change({ ...site, parking: value })}
              className="h-8 rounded-md text-sm font-medium text-ink-soft aria-checked:bg-surface aria-checked:text-navy aria-checked:shadow-sm"
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm">
          {plural(measure.spaces, "place dessinée", "places dessinées")}
          {measure.spacesNeeded > 0 ? ` sur ${measure.spacesNeeded} demandées` : ". Ajoutez une consigne de stationnement pour en demander."}
          {site.parking === "underground" && measure.undergroundLevels > 0 && `, sur ${plural(measure.undergroundLevels, "niveau", "niveaux")} de sous-sol`}
        </p>
        {!measure.reachable && <Notice tone="warning" className="mt-2 text-xs">Aucune voie n&apos;atteint le stationnement : déplacez un bâtiment ou l&apos;entrée des véhicules.</Notice>}
        <p className="mt-2 text-xs text-ink-muted">Faites glisser les repères V (véhicules) et P (piétons) le long du terrain.</p>
        {(site.vehicleAccess || site.pedestrianAccess) && (
          <div className="mt-2">
            <Action icon={LocateFixed} onClick={() => change({ ...site, vehicleAccess: null, pedestrianAccess: null })}>
              Placer les accès automatiquement
            </Action>
          </div>
        )}
      </Disclosure>

      <Disclosure title="Mesures" value={`${square(measure.footprint)} au sol`} {...section("measures")}>
        <Facts
          rows={[
            ["Emprise au sol", square(measure.footprint)],
            ["Espaces verts", square(measure.green)],
            ["Hauteur", `${formatNumber(Math.round(measure.height * 10) / 10)} m`],
            ["Plus près de la rue", measure.toStreet === null ? "–" : `${formatNumber(Math.round(Math.max(0, measure.toStreet) * 10) / 10)} m`],
            ["Plus près d'un voisin", measure.toBoundary === null ? "–" : `${formatNumber(Math.round(Math.max(0, measure.toBoundary) * 10) / 10)} m`],
          ]}
        />
        <p className="mt-3 text-xs text-ink-muted">Étude informatique sur les informations saisies. Elle ne remplace ni un géomètre, ni le service d&apos;urbanisme, ni un architecte.</p>
      </Disclosure>
    </div>
  );
}

/** Ce que les consignes laissent construire, en trois chiffres. */
function EnvelopeSummary({ envelope: { levels, hasHeight, maxFloors, most }, isSaved, onOpenRules, onShow }: { envelope: Envelope; isSaved: boolean; onOpenRules: () => void; onShow: () => void }) {
  const ground = levels[0]?.area ?? 0;
  return (
    <section aria-label="Gabarit" className="border-b border-line px-5 py-4">
      <h3 className="mb-2.5 font-semibold">Gabarit permis par vos règles</h3>
      {hasHeight && maxFloors === 0 ? (
        <Notice tone="warning">La hauteur maximale ne laisse la place à aucun niveau.</Notice>
      ) : ground < 1 ? (
        <Notice tone="warning">Avec ces retraits, il ne reste aucune place pour un bâtiment.</Notice>
      ) : (
        <Facts
          rows={[
            ["Zone constructible", square(ground)],
            [
              "Hauteur",
              hasHeight ? (
                `${floorLabel(maxFloors! - 1)}, ${formatNumber(Math.round(levels.at(-1)!.height * 10) / 10)} m`
              ) : (
                <button key="rules" type="button" onClick={onOpenRules} className="font-semibold text-navy underline-offset-4 hover:underline">
                  À renseigner
                </button>
              ),
            ],
            ["Plancher, au maximum", most ? square(most.floorArea) : "–"],
          ]}
        />
      )}
      <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">Maximum théorique, avant le stationnement, les espaces verts et la forme des logements.</p>
      {ground >= 1 && isSaved && (
        <div className="mt-2.5">
          <Action icon={Box} onClick={onShow}>
            Voir le gabarit en 3D
          </Action>
        </div>
      )}
    </section>
  );
}

function DegreesInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <label className="text-xs font-medium text-ink-soft">
      Angle (°)
      <input
        key={value}
        type="number"
        step={1}
        defaultValue={value}
        className="mt-1 block h-8 w-20 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink tabular-nums"
        onBlur={(event) => {
          const next = event.target.valueAsNumber;
          if (Number.isFinite(next) && next !== value) onChange(next);
          else event.target.value = String(value);
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
    </label>
  );
}
