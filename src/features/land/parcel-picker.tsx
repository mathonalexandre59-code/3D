"use client";

import { clsx } from "clsx";
import { MapPin, Search, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { floating } from "@/components/ui/floating";
import { boundsOf, gatherShapes, type FoundPlace, type LandFacts, type MapShape } from "@/domain/land";
import { formatNumber, plural } from "@/domain/program";
import { LAND_LIMITS, parcelName } from "@/domain/site";
import { findPlaces, surveyLand } from "@/server/land/actions";
import type { Target } from "./parcel-map";
import { parcelOf } from "./parcels";

// La carte ne fonctionne que dans le navigateur, et n'est téléchargée que sur cet écran.
const ParcelMap = dynamic(() => import("./parcel-map"), { ssr: false, loading: () => <p className="grid h-full place-items-center text-sm text-ink-muted">Ouverture de la carte…</p> });

export interface PickedLand {
  facts: LandFacts;
  /** Vrai si une parcelle enclavée au milieu du terrain n'en fait pas partie. */
  hasHoles: boolean;
}

/**
 * Trouver son terrain : une adresse ou une référence, puis un clic sur la carte du cadastre. Les
 * parcelles voisines se réunissent. Rien n'est enregistré : l'écran qui l'ouvre reçoit le relevé.
 */
export function ParcelPicker({ communeCode, communeName, query: firstQuery = "", onPick, onClose, alternative }: {
  communeCode: string | null;
  /** Pour ouvrir la carte au bon endroit. */
  communeName: string | null;
  /** Une recherche à lancer aussitôt. */
  query?: string;
  onPick: (land: PickedLand) => void;
  onClose?: () => void;
  /** L'autre façon de faire, sans la carte. */
  alternative?: { label: string; onClick: () => void };
}) {
  const [query, setQuery] = useState(firstQuery);
  const [places, setPlaces] = useState<FoundPlace[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [selected, setSelected] = useState<MapShape[]>([]);
  /** L'adresse trouvée, et sa parcelle : elle ne vaut que si cette parcelle est retenue. */
  const [address, setAddress] = useState<{ text: string; parcelId: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Seule la dernière recherche compte : une réponse lente n'écrase pas la suivante. */
  const latest = useRef(0);
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined);

  const goTo = useCallback(async (place: FoundPlace) => {
    setPlaces([]);
    setMessage(null);
    setProblem(null);
    const isArea = /^(?:Commune|Rue|Lieu-dit)\b/.test(place.detail);
    setTarget({ center: place.center, zoom: place.detail.startsWith("Commune") ? 14 : isArea ? 17.5 : 19 });
    setAddress(null);
    if (isArea) return setMessage(place.detail.startsWith("Commune") ? "Zoomez jusqu'aux parcelles, puis cliquez sur celles du projet." : "Cliquez sur les parcelles du projet.");
    const shape = await parcelOf(place);
    if (shape) {
      setSelected([shape]);
      if (!place.parcelId) setAddress({ text: place.label, parcelId: shape.id });
    }
    else setMessage("Lieu trouvé. Cliquez sur la parcelle du projet.");
  }, []);

  const search = useCallback(
    async (text: string, opensFirst: boolean) => {
      clearTimeout(typing.current);
      const own = ++latest.current;
      if (text.trim().length < 3) return;
      setSearching(true);
      const answer = await findPlaces({ query: text, communeCode }).catch(() => ({ status: "unavailable" as const, message: "La connexion a échoué. Vérifiez votre réseau, puis réessayez." }));
      if (own !== latest.current) return;
      setSearching(false);
      if (answer.status !== "found") {
        setPlaces([]);
        // Pendant la frappe, un texte incomplet n'est pas une erreur.
        if (opensFirst) setMessage(answer.message);
        return;
      }
      setMessage(null);
      if (opensFirst && (answer.places.length === 1 || answer.places[0].parcelId)) await goTo(answer.places[0]);
      else setPlaces(answer.places);
    },
    [communeCode, goTo],
  );
  const type = (text: string) => {
    setQuery(text);
    setMessage(null);
    latest.current += 1;
    clearTimeout(typing.current);
    setSearching(false);
    if (text.trim().length < 6) setPlaces([]);
    else typing.current = setTimeout(() => void search(text, false), 350);
  };

  // À l'ouverture : la recherche demandée, sinon la commune du projet.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (firstQuery) void Promise.resolve().then(() => search(firstQuery, true));
    else if (communeName) {
      void findPlaces({ query: communeName, communeCode })
        .then((answer) => answer.status === "found" && setTarget((t) => t ?? { center: answer.places[0].center, zoom: 14 }))
        .catch(() => {});
    }
  }, [firstQuery, communeName, communeCode, search]);
  useEffect(() => () => clearTimeout(typing.current), []);

  const toggle = useCallback((shape: MapShape) => {
    setProblem(null);
    setMessage(null);
    setSelected((list) => (list.some((s) => s.id === shape.id) ? list.filter((s) => s.id !== shape.id) : list.length < LAND_LIMITS.parcels ? [...list, shape] : list));
  }, []);
  const gathered = useMemo(() => (selected.length > 0 ? gatherShapes(selected) : null), [selected]);

  const use = async () => {
    setReading(true);
    setProblem(null);
    const result = await surveyLand({ parcels: selected.map((s) => s.id), address: address && selected.some((s) => s.id === address.parcelId) ? address.text : "" }).catch(() => ({ status: "error" as const, message: "La connexion a échoué. Vérifiez votre réseau, puis réessayez." }));
    setReading(false);
    if (result.status === "read") onPick({ facts: result.facts, hasHoles: result.hasHoles });
    else setProblem(result.message);
  };
  const showSelection = () => {
    const [west, south, east, north] = boundsOf(selected.flatMap((s) => s.rings.flat()));
    setTarget({ center: { lon: (west + east) / 2, lat: (south + north) / 2 }, zoom: 19 });
  };

  return (
    <section aria-label="Choisir la parcelle" className="relative h-full min-h-[26rem] overflow-hidden bg-[#e8ecf1]">
      <ParcelMap target={target} selected={selected} disabled={reading} onToggle={toggle} />

      <div className={clsx(floating, "!bg-surface absolute top-3 left-3 z-[1100] w-[min(24rem,calc(100%-1.5rem))] p-4 max-sm:top-14")}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-lg leading-tight font-semibold">Où se trouve le terrain ?</h2>
          {onClose && (
            <button type="button" aria-label="Fermer la carte" title="Fermer la carte" onClick={onClose} className="-mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <form
          role="search"
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void search(query, true);
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Adresse ou référence cadastrale</span>
            <input
              type="search"
              value={query}
              onChange={(event) => type(event.target.value)}
              placeholder="12 rue de Lille, Roubaix"
              autoComplete="off"
              maxLength={160}
              className="block h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm placeholder:text-ink-muted focus-visible:outline-offset-0"
            />
          </label>
          <Button type="submit" className="w-10 shrink-0 !px-0" aria-label="Chercher" disabled={query.trim().length < 3}>
            <Search className="size-4" aria-hidden />
          </Button>
        </form>
        <div aria-live="polite">
          {places.length > 0 && (
            <ul aria-label="Lieux trouvés" className="mt-2 -mb-1 divide-y divide-line">
              {places.map((place, i) => (
                <li key={i}>
                  <button type="button" onClick={() => void goTo(place)} className="flex w-full items-start gap-2.5 rounded-lg px-1.5 py-2 text-left text-sm hover:bg-tint">
                    <MapPin className="mt-0.5 size-4 shrink-0 text-navy" aria-hidden />
                    <span className="min-w-0">
                      <span className="block font-medium">{place.label}</span>
                      <span className="block truncate text-xs text-ink-muted">{place.detail}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searching && places.length === 0 && <p className="mt-2 text-xs text-ink-muted">Recherche…</p>}
          {message && <p className="mt-2 text-sm text-ink-soft">{message}</p>}
        </div>
        {places.length === 0 && !message && !searching && selected.length === 0 && (
          <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">Une adresse, ou une référence comme « AB 123, Roubaix ». Cliquez ensuite sur vos parcelles : celles qui se touchent forment un seul terrain. Recherche faite par l&apos;IGN, service public gratuit.</p>
        )}
        {alternative && (
          <button type="button" onClick={alternative.onClick} className="mt-3 text-left text-sm font-semibold text-navy underline-offset-4 hover:underline">
            {alternative.label}
          </button>
        )}
      </div>

      {gathered && (
        <div role="region" aria-label="Parcelles choisies" className={clsx(floating, "!bg-surface absolute inset-x-3 bottom-6 z-[1100] mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-5 gap-y-2 py-2.5 pr-2.5 pl-4")}>
          <div className="min-w-0 text-sm">
            <p className="font-semibold">
              {plural(selected.length, "parcelle")}
              {gathered.problem ? "" : `, ${formatNumber(Math.round(gathered.area))} m²`}
            </p>
            {gathered.problem || problem ? (
              <p role="alert" className="max-w-sm text-xs font-medium text-danger">
                {problem ?? gathered.problem}
              </p>
            ) : (
              <button type="button" onClick={showSelection} title="Recentrer la carte" className="block max-w-xs truncate text-xs text-ink-muted hover:text-ink">
                {selected.map((s) => parcelName(s.id)).join(", ")}
              </button>
            )}
          </div>
          <div className="ml-auto flex gap-1.5">
            <Button variant="quiet" className="h-9 px-3" disabled={reading} onClick={() => setSelected([])}>
              Effacer
            </Button>
            <Button className="h-9 px-3.5" disabled={reading || gathered.problem !== null} onClick={() => void use()}>
              {reading ? "Lecture du PLU et des risques…" : "Utiliser ce terrain"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
