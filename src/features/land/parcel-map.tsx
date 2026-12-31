"use client";

import { clsx } from "clsx";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { floating } from "@/components/ui/floating";
import type { Bounds, MapShape } from "@/domain/land";
import { formatNumber } from "@/domain/program";
import { parcelName } from "@/domain/site";
import { loadParcels } from "./parcels";
import { BACKGROUNDS, type Background } from "./tiles";

/** Un lieu à montrer. Un nouvel objet déplace la carte, même vers le même point. */
export interface Target {
  center: { lon: number; lat: number };
  zoom: number;
}
/** À partir de là, une parcelle est assez grande pour être choisie. */
const PARCEL_ZOOM = 17;
const NAME_ZOOM = 19;
const FRANCE: Target = { center: { lon: 2.5, lat: 46.6 }, zoom: 6 };

/** La carte du cadastre. Un clic choisit une parcelle, un second la retire. */
export default function ParcelMap({ target, selected, disabled, onToggle }: { target: Target | null; selected: readonly MapShape[]; disabled: boolean; onToggle: (shape: MapShape) => void }) {
  const element = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [background, setBackground] = useState<Background>("plan");
  const [zoom, setZoom] = useState(FRANCE.zoom);
  const [shapes, setShapes] = useState<MapShape[]>([]);
  const [state, setState] = useState<"ready" | "loading" | "failed">("ready");

  useEffect(() => {
    const created = L.map(element.current!, { zoomControl: false, maxZoom: 20, minZoom: 5, zoomSnap: 0.5 }).setView([FRANCE.center.lat, FRANCE.center.lon], FRANCE.zoom);
    created.attributionControl.setPrefix(false).addAttribution("Carte et cadastre : IGN, Géoplateforme");
    L.control.zoom({ position: "topright", zoomInTitle: "Zoomer", zoomOutTitle: "Dézoomer" }).addTo(created);
    L.control.scale({ imperial: false, position: "bottomleft" }).addTo(created);
    setMap(created);
    const observer = new ResizeObserver(() => created.invalidateSize());
    observer.observe(element.current!);
    return () => {
      observer.disconnect();
      created.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const layer = L.tileLayer(BACKGROUNDS[background].url, { maxNativeZoom: 19, maxZoom: 20 }).addTo(map);
    return () => void layer.remove();
  }, [map, background]);

  // Les parcelles visibles, relues quand la carte s'arrête.
  useEffect(() => {
    if (!map) return;
    let request: AbortController | null = null;
    /** Le cadre déjà lu, plus large que l'écran : un petit déplacement ne redemande rien. */
    let known: L.LatLngBounds | null = null;
    const read = () => {
      setZoom(map.getZoom());
      if (map.getZoom() < PARCEL_ZOOM || known?.contains(map.getBounds())) return;
      request?.abort();
      const own = (request = new AbortController());
      const box = map.getBounds().pad(0.35);
      const bounds: Bounds = [box.getWest(), box.getSouth(), box.getEast(), box.getNorth()];
      setState("loading");
      loadParcels(bounds, own.signal)
        .then((answer) => {
          if (own.signal.aborted) return;
          setState(answer.status === "ok" ? "ready" : "failed");
          if (answer.status !== "ok") return;
          known = box;
          setShapes(answer.parcels);
        })
        .catch(() => !own.signal.aborted && setState("failed"));
    };
    map.on("moveend", read);
    return () => {
      map.off("moveend", read);
      request?.abort();
    };
  }, [map]);

  useEffect(() => {
    if (!map || !target) return;
    map.setView([target.center.lat, target.center.lon], target.zoom, { animate: false });
  }, [map, target]);

  // De près, le plan de l'IGN écrit déjà les numéros : on ne les ajoute que sur la photo.
  const hasNames = zoom >= NAME_ZOOM && background === "photo";
  const isClose = zoom >= PARCEL_ZOOM;
  useEffect(() => {
    if (!map || !isClose) return;
    const chosen = new Set(selected.map((s) => s.id));
    const color = background === "photo" ? "#ffffff" : "#42526a";
    const group = L.layerGroup().addTo(map);
    const draw = (shape: MapShape, isChosen: boolean) => {
      const name = parcelName(shape.id);
      for (const ring of shape.rings) {
        const polygon = L.polygon(ring.map(([lon, lat]) => [lat, lon]), {
          color: isChosen ? "#14305a" : color,
          weight: isChosen ? 3 : 1,
          fillColor: isChosen ? "#1d5bbf" : color,
          fillOpacity: isChosen ? 0.34 : 0,
          bubblingMouseEvents: false,
        });
        polygon.addTo(group).on("click", () => onToggle(shape));
        polygon.getElement()?.setAttribute("data-parcel", shape.id);
        polygon.on("mouseover", () => !isChosen && polygon.setStyle({ fillOpacity: 0.14 }));
        polygon.on("mouseout", () => !isChosen && polygon.setStyle({ fillOpacity: 0 }));
        polygon.bindTooltip(hasNames || isChosen ? name : `${name}${shape.area ? `, ${formatNumber(shape.area)} m²` : ""}`, {
          permanent: hasNames || isChosen,
          sticky: !(hasNames || isChosen),
          direction: hasNames || isChosen ? "center" : "top",
          className: clsx("parcel-name", background === "photo" && !isChosen && "on-photo", isChosen && "is-chosen"),
        });
      }
    };
    for (const shape of shapes) if (!chosen.has(shape.id)) draw(shape, false);
    // Les parcelles choisies par-dessus : leur contour reste visible.
    for (const shape of selected) draw(shape, true);
    return () => void group.remove();
  }, [map, shapes, selected, background, hasNames, isClose, onToggle]);

  return (
    <div className="absolute inset-0 isolate">
      <div ref={element} role="application" aria-label="Carte du cadastre" className={clsx("h-full w-full", disabled && "pointer-events-none opacity-70")} />
      <div role="radiogroup" aria-label="Fond de carte" className={clsx(floating, "absolute top-3 right-14 z-[1000] flex p-1 text-xs font-semibold")}>
        {(Object.keys(BACKGROUNDS) as Background[]).map((key) => (
          <button key={key} type="button" role="radio" aria-checked={background === key} onClick={() => setBackground(key)} className="h-7 rounded-lg px-2.5 text-ink-soft aria-checked:bg-navy aria-checked:text-white">
            {BACKGROUNDS[key].name}
          </button>
        ))}
      </div>
      {(!isClose || state !== "ready") && zoom > 10 && (
        <p role="status" className={clsx(floating, "pointer-events-none absolute top-16 left-1/2 z-[1000] -translate-x-1/2 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-ink-soft")}>
          {!isClose ? "Zoomez pour voir les parcelles" : state === "loading" ? "Lecture du cadastre…" : "Le cadastre ne répond pas. Déplacez la carte pour réessayer."}
        </p>
      )}
    </div>
  );
}
