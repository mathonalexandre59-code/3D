"use client";

import { clsx } from "clsx";
import { AlignHorizontalJustifyCenter, CornerDownRight, LocateFixed, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import { MetersInput, readMeters } from "@/components/ui/meters-input";
import { Notice } from "@/components/ui/notice";
import { TextInput } from "@/components/ui/field";
import type { BuildingLayout } from "@/domain/building";
import { floorLabel, formatNumber, plural } from "@/domain/program";
import { checkRequirements, subjectInfo, type Measured } from "@/domain/requirements";
import {
  SITE_LIMITS,
  addBuilding,
  insertVertex,
  mainStreet,
  moveBuilding,
  northFromStreet,
  rectangleSize,
  removeBuilding,
  removeVertex,
  reshape,
  assumedOutline,
  setEdgeLength,
  setShare,
  siteArea,
  siteEdges,
  startClearances,
  toggleStreet,
  type Site,
} from "@/domain/site";
import { Action } from "../interior/action";
import { CheckLine } from "../requirements/check-row";
import type { SiteSelection } from "./site-canvas";
import type { GroundDraft } from "./use-ground";

export const SIDES = [
  ["au nord", 0],
  ["au nord-est", 45],
  ["à l'est", 90],
  ["au sud-est", 135],
  ["au sud", 180],
  ["au sud-ouest", 225],
  ["à l'ouest", 270],
  ["au nord-ouest", 315],
] as const;
export const selectClass = "h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink";

type Part = "plot" | "sun" | "parking" | "buildings" | "rules" | "measures";

/**
 * Tout ce qui se règle au clavier. Une seule rubrique ouverte à la fois ; les autres disent
 * l'essentiel sur une ligne. Choisir un élément du plan ouvre la rubrique qui le règle.
 */
export function SitePanel({ site, ground, layout, measured, selection, latitude, communeName, onSelect, onOpenRequirements, onOpenMarket }: {
  site: Site;
  ground: GroundDraft;
  layout: BuildingLayout;
  measured: Measured;
  selection: SiteSelection;
  latitude: number | null;
  communeName: string | null;
  onSelect: (selection: SiteSelection) => void;
  onOpenRequirements: () => void;
  onOpenMarket: () => void;
}) {
  const change = (next: Site | null) => next && ground.change({ site: next });
  const edges = siteEdges(site);
  const rectangle = rectangleSize(site.outline);
  const checks = checkRequirements(measured).filter((c) => c.requirement.id === "inside" || subjectInfo(c.requirement.subject).family === "planning");
  const measure = measured.site!;
  const street = mainStreet(edges);
  /** De quel côté regarde la rue, d'après le nord. */
  const facing = site.north === null ? null : (((Math.round((Math.atan2(-street.inward.x, street.inward.y) * 180) / Math.PI) - site.north) % 360) + 360) % 360;
  const side = facing === null ? "" : (SIDES.find(([, azimuth]) => Math.abs(azimuth - facing) < 0.6)?.[1] ?? "exact");

  const broken = checks.filter((c) => c.state === "broken").length;
  const unknown = checks.filter((c) => c.state === "unknown").length;

  const [part, setPart] = useState<Part | null>(site.assumedShape ? "plot" : "rules");
  const [lastSelection, setLastSelection] = useState(selection);
  if (selection !== lastSelection) {
    setLastSelection(selection);
    if (selection) setPart(selection.type === "building" ? "buildings" : "plot");
  }
  const section = (id: Part) => ({ open: part === id, onToggle: (open: boolean) => setPart(open ? id : null) });

  return (
    <div>
      <Disclosure title="Parcelle" value={rectangle ? `${formatNumber(rectangle.width)} × ${formatNumber(rectangle.depth)} m` : plural(site.outline.length, "côté")} {...section("plot")}>
        {rectangle ? (
          <div className="flex flex-wrap gap-3">
            <MetersInput label="Largeur" value={rectangle.width} min={5} max={SITE_LIMITS.maxSize} onChange={(width) => change(setEdgeLength(site, 0, width))} />
            <MetersInput label="Profondeur" value={rectangle.depth} min={5} max={SITE_LIMITS.maxSize} onChange={(depth) => change(setEdgeLength(site, 1, depth))} />
            {site.assumedShape && <AreaInput area={siteArea(site)} onChange={(area) => change(reshape(site, assumedOutline(area), true, ground.requirements))} />}
          </div>
        ) : null}
        {site.assumedShape && (
          <Notice className="mt-2 text-xs">Forme supposée : un rectangle de cette surface. Tapez les vraies dimensions, ou faites glisser les coins sur le plan.</Notice>
        )}
        <SelectionTools site={site} selection={selection} onChange={change} onSelect={onSelect} />
        <label className="mt-3 block text-xs font-medium text-ink-soft">
          Référence cadastrale ou adresse
          <TextInput
            key={site.reference}
            defaultValue={site.reference}
            maxLength={200}
            placeholder="Facultatif, par exemple AB 123"
            autoComplete="off"
            className="mt-1 h-9"
            onBlur={(event) => event.target.value.trim() !== site.reference && change({ ...site, reference: event.target.value.trim() })}
            onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          />
        </label>
      </Disclosure>

      <Disclosure title="Orientation" value={side === "" ? "À renseigner" : side === "exact" ? `Nord à ${Math.round(site.north!)}°` : `Rue ${SIDES.find(([, azimuth]) => azimuth === side)![0]}`} {...section("sun")}>
        <label className="block text-xs font-medium text-ink-soft">
          La rue principale est située
          <select
            value={side}
            className={clsx(selectClass, "mt-1")}
            onChange={(event) => change({ ...site, north: event.target.value === "" ? null : northFromStreet(site, Number(event.target.value)), latitude: site.latitude ?? latitude })}
          >
            <option value="">Je ne sais pas</option>
            {side === "exact" && <option value="exact">Réglage précis</option>}
            {SIDES.map(([name, azimuth]) => (
              <option key={azimuth} value={azimuth}>
                {name} du terrain
              </option>
            ))}
          </select>
        </label>
        {site.north !== null && (
          <label className="mt-3 block text-xs font-medium text-ink-soft">
            <span className="flex justify-between">
              Direction du nord sur le plan <span className="tabular-nums">{Math.round(site.north)}°</span>
            </span>
            <input type="range" min={0} max={359} value={site.north} onChange={(event) => change({ ...site, north: Number(event.target.value) })} className="mt-1 w-full accent-navy" />
          </label>
        )}
        <p className="mt-2 text-xs text-ink-muted">
          {communeName ? (
            `Course du soleil calculée pour ${communeName}, sans les bâtiments voisins.`
          ) : (
            <>
              Course du soleil calculée au centre de la France, sans les bâtiments voisins.{" "}
              <button type="button" onClick={onOpenMarket} className="font-semibold text-navy underline underline-offset-4">
                Choisir la commune
              </button>
            </>
          )}
        </p>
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

      <Disclosure
        title="Règles d'urbanisme"
        value={
          broken > 0 ? <span className="font-semibold text-warning-ink">{plural(broken, "écart")}</span> : unknown > 0 ? `${unknown} à vérifier` : checks.length > 1 ? "Respectées" : "Aucune"
        }
        {...section("rules")}
      >
        <ul className="divide-y divide-line">{checks.map((check) => <CheckLine key={check.requirement.id} check={check} />)}</ul>
        <button type="button" onClick={onOpenRequirements} className="mt-2 text-sm font-semibold text-navy underline-offset-4 hover:underline">
          Modifier les consignes
        </button>
      </Disclosure>

      <Disclosure title="Mesures" value={`${formatNumber(Math.round(measure.footprint))} m² au sol`} {...section("measures")}>
        <dl className="space-y-1.5 text-sm">
          {(
            [
              ["Emprise au sol", `${formatNumber(Math.round(measure.footprint))} m²`],
              ["Espaces verts", `${formatNumber(Math.round(measure.green))} m²`],
              ["Hauteur", `${formatNumber(Math.round(measure.height * 10) / 10)} m`],
              ["Plus près de la rue", measure.toStreet === null ? "–" : `${formatNumber(Math.round(Math.max(0, measure.toStreet) * 10) / 10)} m`],
              ["Plus près d'un voisin", measure.toBoundary === null ? "–" : `${formatNumber(Math.round(Math.max(0, measure.toBoundary) * 10) / 10)} m`],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-ink-soft">{label}</dt>
              <dd className="font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-ink-muted">Étude informatique sur les informations saisies. Elle ne remplace ni un géomètre, ni le service d&apos;urbanisme, ni un architecte.</p>
      </Disclosure>
    </div>
  );
}

/** Ce que l'on peut faire du côté ou du coin choisi sur le plan. */
function SelectionTools({ site, selection, onChange, onSelect }: { site: Site; selection: SiteSelection; onChange: (site: Site | null) => void; onSelect: (selection: SiteSelection) => void }) {
  if (selection?.type === "vertex" && selection.index < site.outline.length) {
    return (
      <div className="mt-3 rounded-lg bg-tint p-3">
        <p className="mb-2 text-sm font-medium">Coin {selection.index + 1}</p>
        <Action
          icon={Trash2}
          disabled={site.outline.length <= 3}
          onClick={() => {
            onSelect(null);
            onChange(removeVertex(site, selection.index));
          }}
        >
          Retirer ce coin
        </Action>
      </div>
    );
  }
  const edge = selection?.type === "edge" ? siteEdges(site)[selection.index] : undefined;
  if (!edge) return <p className="mt-2 text-xs text-ink-muted">Cliquez sur un côté du plan pour régler sa longueur ou dire qu&apos;il longe une rue.</p>;
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-tint p-3">
      <p className="text-sm font-medium">Côté {edge.index + 1}</p>
      <MetersInput label="Longueur" value={edge.length} min={1} max={SITE_LIMITS.maxSize} onChange={(length) => onChange(setEdgeLength(site, edge.index, length))} className="block" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={edge.street} onChange={() => onChange(toggleStreet(site, edge.index))} className="size-4 accent-navy" />
        Ce côté longe une rue
      </label>
      <Action
        icon={CornerDownRight}
        disabled={site.outline.length >= SITE_LIMITS.maxPoints}
        onClick={() => {
          onChange(insertVertex(site, edge.index));
          onSelect({ type: "vertex", index: edge.index + 1 });
        }}
      >
        Ajouter un coin au milieu
      </Action>
    </div>
  );
}

function AreaInput({ area, onChange }: { area: number; onChange: (area: number) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="text-xs font-medium text-ink-soft">
      Surface (m²)
      <input
        id={id}
        key={area}
        inputMode="decimal"
        defaultValue={formatNumber(area)}
        className="mt-1 block h-9 w-24 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink tabular-nums"
        onBlur={(event) => {
          const next = readMeters(event.target.value.replace(/m²|m2/i, ""));
          if (next !== null && next >= SITE_LIMITS.minArea && next <= SITE_LIMITS.maxArea) {
            if (Math.abs(next - area) >= 0.05) onChange(next);
          } else event.target.value = formatNumber(area);
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
    </label>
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
