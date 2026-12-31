"use client";

import { clsx } from "clsx";
import { CornerDownRight, FileText, MapPinned, Trash2 } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { TextInput } from "@/components/ui/field";
import { MetersInput, readMeters } from "@/components/ui/meters-input";
import { Notice } from "@/components/ui/notice";
import { formatNumber, plural } from "@/domain/program";
import { SITE_LIMITS, assumedOutline, insertVertex, mainStreet, northFromStreet, parcelName, polygonArea, rectangleSize, removeVertex, reshape, setEdgeLength, siteArea, siteEdges, toggleStreet, type Site } from "@/domain/site";
import { Action } from "../interior/action";
import type { SiteSelection } from "./site-canvas";
import { Facts, SIDES, selectClass } from "./site-parts";
import type { GroundDraft } from "./use-ground";

const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });
export const longDate = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));

/** Étape 1 : quelle parcelle, quelle forme, quelle orientation. */
export function PlotTab({ site, ground, selection, latitude, communeName, onSelect, onOpenMap, onTrace, onOpenMarket }: {
  site: Site;
  ground: GroundDraft;
  selection: SiteSelection;
  latitude: number | null;
  communeName: string | null;
  onSelect: (selection: SiteSelection) => void;
  onOpenMap: () => void;
  /** Reprendre le contour sur un plan importé. */
  onTrace: () => void;
  onOpenMarket: () => void;
}) {
  const change = (next: Site | null) => next && ground.change({ site: next });
  const { land } = site;
  const rectangle = land ? null : rectangleSize(site.outline);
  const street = mainStreet(siteEdges(site));
  /** De quel côté regarde la rue, d'après le nord. */
  const facing = site.north === null ? null : (((Math.round((Math.atan2(-street.inward.x, street.inward.y) * 180) / Math.PI) - site.north) % 360) + 360) % 360;
  const side = facing === null ? "" : (SIDES.find(([, azimuth]) => Math.abs(azimuth - facing) < 0.6)?.[1] ?? "exact");
  const official = land?.parcels.reduce((sum, p) => sum + (p.area ?? 0), 0) ?? 0;
  const built = land?.existing.reduce((sum, { outline }) => sum + polygonArea(outline), 0) ?? 0;
  const drop = land?.altitudes ? land.altitudes.high - land.altitudes.low : 0;

  return (
    <div>
      <section aria-label="Parcelle" className="border-b border-line px-5 py-4">
        {land ? (
          <>
            <h3 className="font-semibold">
              {land.parcels.length === 1 ? "Parcelle" : "Parcelles"} {land.parcels.slice(0, 6).map((p) => parcelName(p.id)).join(", ")}
              {land.parcels.length > 6 && ` et ${land.parcels.length - 6} autres`}
            </h3>
            <p className="mt-0.5 mb-3 text-sm text-ink-soft">{[land.address, land.commune.name].filter((text, i) => text && !(i === 1 && land.address.includes(text))).join(", ")}</p>
            <Facts
              rows={[
                ["Surface mesurée", `${formatNumber(Math.round(siteArea(site)))} m²`],
                ...(built > 0 ? [["Déjà construit au sol", `${formatNumber(Math.round(built))} m²`] as const] : []),
                ...(site.streets.length === 0 ? [["Côtés sur l'espace public", "À indiquer"] as const] : []),
              ]}
            />
            {built > 0 && <Notice className="mt-3 text-xs">Des bâtiments existent déjà ici (en pointillé sur le plan). L&apos;étude suppose qu&apos;ils sont démolis.</Notice>}
            {drop >= 1.5 && <Notice className="mt-3 text-xs">Terrain en pente : {formatNumber(Math.round(drop * 10) / 10)} m d&apos;écart. La maquette et l&apos;étude le dessinent plat.</Notice>}
            <p className="mt-3 text-xs leading-relaxed text-ink-muted">Cadastre lu le {longDate(land.readAt)}. Un plan cadastral est indicatif : seul un géomètre fixe les limites.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Action icon={MapPinned} onClick={onOpenMap}>
                Changer de parcelle
              </Action>
            </div>
          </>
        ) : (
          <>
            {site.assumedShape && <Notice className="mb-3 text-xs">Forme supposée : un rectangle de cette surface. Retrouvez la parcelle, ou tapez ses dimensions.</Notice>}
            <Button variant={site.assumedShape ? "primary" : "secondary"} className="w-full" onClick={onOpenMap}>
              <MapPinned className="size-4" aria-hidden />
              Retrouver la parcelle
            </Button>
            <p className="mt-2 text-xs text-ink-muted">Sa vraie forme, ses voisins, son zonage et ses risques, à partir de son adresse.</p>
          </>
        )}
      </section>

      <Disclosure title="Forme et dimensions" value={rectangle ? `${formatNumber(rectangle.width)} × ${formatNumber(rectangle.depth)} m` : plural(site.outline.length, "côté")} key={String(land === null)} startsOpen={land === null} {...(selection?.type === "edge" || selection?.type === "vertex" ? { open: true } : {})}>
        {rectangle && (
          <div className="flex flex-wrap gap-3">
            <MetersInput label="Largeur" value={rectangle.width} min={5} max={SITE_LIMITS.maxSize} onChange={(width) => change(setEdgeLength(site, 0, width))} />
            <MetersInput label="Profondeur" value={rectangle.depth} min={5} max={SITE_LIMITS.maxSize} onChange={(depth) => change(setEdgeLength(site, 1, depth))} />
            {site.assumedShape && <AreaInput area={siteArea(site)} onChange={(area) => change(reshape(site, assumedOutline(area), true, ground.requirements))} />}
          </div>
        )}
        {land && (
          <Facts
            rows={[
              ...(official > 0 ? [["Contenance au cadastre", `${formatNumber(official)} m²`] as const] : []),
              ["Côtés sur l'espace public", site.streets.length === 0 ? "À indiquer" : site.streets.length],
              ...(land.altitudes ? [["Altitude", `${formatNumber(land.altitudes.low)} à ${formatNumber(land.altitudes.high)} m`] as const] : []),
            ]}
          />
        )}
        <SelectionTools site={site} selection={selection} onChange={change} onSelect={onSelect} />
        <div className="mt-3">
          <Action icon={FileText} onClick={onTrace}>
            Tracer sur un plan importé
          </Action>
        </div>
        {!land && (
          <label className="mt-4 block text-xs font-medium text-ink-soft">
            Référence ou adresse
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
        )}
      </Disclosure>

      <Disclosure title="Orientation" value={side === "" ? "À renseigner" : land ? "Donnée par la carte" : side === "exact" ? `Nord à ${Math.round(site.north!)}°` : `Rue ${SIDES.find(([, azimuth]) => azimuth === side)![0]}`}>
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
            `Course du soleil calculée pour ${communeName}, ${land ? "avec l'ombre des bâtiments voisins" : "sans les bâtiments voisins"}.`
          ) : (
            <>
              Course du soleil calculée {land ? "à cet endroit, avec l'ombre des bâtiments voisins." : "au centre de la France, sans les bâtiments voisins."}{" "}
              {!land && (
                <button type="button" onClick={onOpenMarket} className="font-semibold text-navy underline underline-offset-4">
                  Choisir la commune
                </button>
              )}
            </>
          )}
        </p>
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

