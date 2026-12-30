"use client";

import { clsx } from "clsx";
import { DEFAULT_LATITUDE, SUN_DAYS, sunPosition, towardSun, type Site, type SunDay } from "@/domain/site";
import type { SunDirection } from "./viewer";

export interface SunMoment {
  day: SunDay;
  /** Heure solaire : midi quand le soleil est au plus haut. */
  hour: number;
}
export const NOON: SunMoment = { day: "equinox", hour: 12 };

/** La lumière de la maquette à ce moment, d'après l'orientation du terrain. */
export function sunDirection({ north, latitude }: Site, { day, hour }: SunMoment): SunDirection | null {
  if (north === null) return null;
  const { altitude, azimuth } = sunPosition(latitude ?? DEFAULT_LATITUDE, SUN_DAYS[day].day, hour);
  if (altitude < 1) return "night";
  const { x, y } = towardSun(north, azimuth);
  const rise = (altitude * Math.PI) / 180;
  return [x * Math.cos(rise), Math.sin(rise), y * Math.cos(rise)];
}

const DAYS: SunDay[] = ["summer", "equinox", "winter"];
const clock = (hour: number) => `${Math.floor(hour)} h${hour % 1 ? " 30" : ""}`;

export function SunControl({ site, moment, onChange, className }: { site: Site; moment: SunMoment; onChange: (moment: SunMoment) => void; className?: string }) {
  const isNight = sunDirection(site, moment) === "night";
  return (
    <section aria-label="Course du soleil" className={clsx("w-72 max-w-full space-y-3 p-4 text-sm", className)}>
      {site.north === null ? (
        <p className="text-ink-soft">Indiquez où se trouve le nord dans l&apos;onglet « Terrain » : les ombres seront alors celles du vrai soleil.</p>
      ) : (
        <>
          <div role="group" aria-label="Jour" className="grid grid-cols-3 gap-1 rounded-lg bg-canvas p-1">
            {DAYS.map((day) => (
              <button
                key={day}
                type="button"
                aria-pressed={moment.day === day}
                onClick={() => onChange({ ...moment, day })}
                className="rounded-md px-1 py-1.5 text-xs font-medium text-ink-soft aria-pressed:bg-surface aria-pressed:text-navy aria-pressed:shadow-sm"
              >
                {SUN_DAYS[day].label}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="flex justify-between font-medium">
              <span>Heure solaire</span>
              <span className="tabular-nums">{clock(moment.hour)}</span>
            </span>
            <input
              type="range"
              min={4}
              max={21}
              step={0.5}
              value={moment.hour}
              aria-valuetext={clock(moment.hour)}
              onChange={(e) => onChange({ ...moment, hour: Number(e.target.value) })}
              className="mt-2 w-full accent-navy"
            />
          </label>
          <p className="text-xs text-ink-muted">
            {isNight ? "Le soleil est couché à cette heure. " : ""}
            {site.latitude === null ? "Position du soleil au centre de la France : choisissez la commune pour être plus précis. " : ""}
            Les bâtiments voisins ne sont pas représentés.
          </p>
        </>
      )}
    </section>
  );
}
