"use client";

import { clsx } from "clsx";
import { useState } from "react";
import { TypologyBar } from "@/components/charts/typology-bar";
import { french } from "@/components/ui/french";
import { ProsAndCons } from "@/components/ui/pros-and-cons";
import { formatPercent, plural } from "@/domain/program";
import { SiteThumbnail } from "../site/site-plan";
import { Descent } from "./descent";
import type { LandOption } from "./showcase";

/** Une phrase, trois implantations ; puis la descente dans celle que le visiteur a choisie. */
export function Land({ options, notes, request }: { options: LandOption[]; notes: string[]; request: string }) {
  const [chosen, setChosen] = useState(0);
  return (
    <>
      <section id="terrain" aria-labelledby="terrain-titre" className="px-(--lp-gutter) py-[clamp(4.5rem,10vw,9rem)]">
        <h2 id="terrain-titre" className="lp-title text-navy-deep">
          Un terrain, une phrase, <span className="lg:block">trois projets à comparer.</span>
        </h2>
        <p className="mt-[clamp(1.75rem,3vw,3rem)] ml-auto w-fit max-w-xl rounded-2xl rounded-br-sm bg-navy px-5 py-3 text-lg leading-snug text-white">{french(request)}</p>
        <ul className="mt-8 grid gap-x-8 gap-y-14 lg:grid-cols-3">
          {options.map((option, i) => (
            <li key={option.name} className="flex flex-col">
              <button
                type="button"
                aria-pressed={i === chosen}
                aria-label={`Choisir : ${option.title}`}
                onClick={() => setChosen(i)}
                className={clsx("overflow-hidden rounded-2xl bg-[#e2e9f1] transition-shadow", i === chosen ? "ring-4 ring-[#1d5bbf]" : "hover:ring-4 hover:ring-[#1d5bbf]/30")}
              >
                <SiteThumbnail program={option.program} height={330} className="block w-full" />
              </button>
              <h3 className="lp-subtitle mt-5 text-navy-deep">{french(option.title)}</h3>
              <dl className="mt-4 mb-4 flex gap-8">
                <Fact label="logements">{option.units}</Fact>
                <Fact label="places">{option.spaces}</Fact>
                <Fact label="d'espaces verts">{formatPercent(option.green)}</Fact>
              </dl>
              <TypologyBar counts={option.mix} size="tall" />
              <div className="mt-2 [&_ul]:text-[15px]">
                <ProsAndCons pros={option.pros} cons={option.cons} />
              </div>
              <a
                href="#projet"
                onClick={() => setChosen(i)}
                className="mt-4 w-fit font-semibold text-[#1d5bbf] underline underline-offset-4 hover:text-navy-deep"
              >
                {i === chosen ? "Descendre dans ce projet" : "Choisir et descendre dans ce projet"}
              </a>
            </li>
          ))}
        </ul>
        <details className="mt-12 max-w-[72ch] text-sm text-ink-soft">
          <summary className="w-fit font-semibold text-ink">
            Ces trois études reposent sur {plural(notes.length, "hypothèse affichée", "hypothèses affichées")}, pas sur un PLU
          </summary>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            {notes.map((note) => (
              <li key={note}>{french(note)}</li>
            ))}
          </ul>
        </details>
      </section>
      <Descent key={chosen} option={options[chosen]} />
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="lp-figure text-navy-deep">{children}</dd>
    </div>
  );
}
