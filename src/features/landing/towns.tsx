"use client";

import { useState } from "react";
import { atCommune, MARKET_SOURCES, type Commune, type SmallNeeds } from "@/domain/market";
import { formatPercent } from "@/domain/program";
import { findTowns, townNeeds } from "@/server/market/presentation";
import { CommuneField } from "../market/commune-field";
import { RollingNumber } from "./rolling-number";

const SOURCES = (["households", "social"] as const).map((id) => MARKET_SOURCES[id]);

/** Les ménages et le parc social, en France puis dans la commune du visiteur : de vraies données publiques. */
export function Towns({ france }: { france: SmallNeeds }) {
  const [text, setText] = useState("");
  const [town, setTown] = useState<{ place: string; needs: SmallNeeds } | null>(null);
  const [failed, setFailed] = useState(false);
  const { place, needs } = town ?? { place: "En France", needs: france };

  const choose = async ({ code, name }: Commune) => {
    setText(name);
    const found = await townNeeds(code).catch(() => null);
    setFailed(found === null);
    if (found) setTown({ place: atCommune(name).replace(/^./, (c) => c.toUpperCase()), needs: found });
  };

  return (
    <section id="commune" aria-labelledby="commune-titre" className="px-(--lp-gutter) py-(--lp-space)">
      <div className="grid gap-x-[clamp(2rem,6vw,7rem)] gap-y-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div>
          <h2 id="commune-titre" className="lp-title text-navy-deep">
            Des logements à la taille des ménages.
          </h2>
          <p className="lp-lead mt-6 max-w-[40ch] text-ink-soft">
            Chaque programme se compare aux données publiques de sa commune : ménages, parc social, loyers.
          </p>
          <div className="mt-8 max-w-sm">
            <label htmlFor="commune-presentation" className="mb-2 block font-semibold text-navy-deep">
              Essayez avec votre commune
            </label>
            <div className="lp-field">
              <CommuneField id="commune-presentation" value={text} onType={setText} onSelect={(commune) => void choose(commune)} search={findTowns} searchFirst placeholder="Nom ou code postal" />
            </div>
            {failed && (
              <p role="status" className="mt-2 text-sm text-danger">
                Les données ne répondent pas. Réessayez dans un instant.
              </p>
            )}
          </div>
        </div>
        <div>
          <p className="lp-subtitle text-navy-deep" aria-live="polite">
            {place}
          </p>
          <Share value={needs.households} color="#0c2142" label="des ménages comptent une ou deux personnes" missing="Taille des ménages : rien n'est publié pour cette commune." />
          <Share value={needs.homes} color="#1d5bbf" label="des logements sociaux sont des T1 ou des T2" missing="Aucun logement social recensé dans cette commune." />
          <p className="mt-8 text-xs leading-relaxed text-ink-muted">
            Sources :{" "}
            {SOURCES.map(({ url, credit, period }, i) => (
              <span key={url}>
                {i > 0 && " ; "}
                <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
                  {credit}
                </a>
                , {period}
              </span>
            ))}
            . Un écart n&apos;est pas une erreur : à vous d&apos;en juger.
          </p>
        </div>
      </div>
    </section>
  );
}

function Share({ value, color, label, missing }: { value: number | null; color: string; label: string; missing: string }) {
  if (value === null) return <p className="mt-8 text-ink-soft">{missing}</p>;
  return (
    <div className="mt-8">
      <p className="flex items-baseline gap-x-5 max-sm:flex-col">
        <span className="lp-percent text-navy-deep">
          <RollingNumber value={value} format={(v) => formatPercent(Math.round(v * 100) / 100)} />
        </span>
        <span className="lp-lead max-w-[24ch] text-ink-soft">{label}</span>
      </p>
      <div aria-hidden className="mt-3 h-3 bg-navy-deep/10">
        <div className="h-full rounded-r-[4px] transition-[width] duration-700 ease-out" style={{ width: `${value * 100}%`, background: color }} />
      </div>
    </div>
  );
}
