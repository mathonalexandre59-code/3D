"use client";

import { useMemo, useRef } from "react";
import { french } from "@/components/ui/french";
import { layoutBuilding } from "@/domain/building";
import { formatNumber } from "@/domain/program";
import { facadeOf, Facade } from "./elevation";
import { LIMIT_REQUEST, REFUSED_REQUEST } from "./phrases";
import type { LandOption, Showcase } from "./showcase";
import { useInView } from "./use-in-view";

const metres = (value: number) => `${formatNumber(value)} m`;

/** Une règle, une demande de trop : le vrai refus du moteur. */
export function Rules({ option, limits }: { option: LandOption; limits: Showcase["limits"] }) {
  return (
    <section aria-labelledby="regles-titre" className="bg-navy-deep px-(--lp-gutter) py-(--lp-space) text-white">
      <div className="grid items-end gap-x-[clamp(2rem,6vw,7rem)] gap-y-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div>
          <h2 id="regles-titre" className="lp-title">
            Votre cahier des charges tient bon.
          </h2>
          <p className="lp-lead mt-6 max-w-[40ch] text-white/80">
            Donnez vos règles une fois, ou importez le PDF. Une demande qui en enfreint une est refusée, chiffre à l&apos;appui.
          </p>
          <dl className="lp-exchange mt-10">
            <dt>Votre règle</dt>
            <dd>{french(LIMIT_REQUEST)}</dd>
            <dt>La demande</dt>
            <dd>{REFUSED_REQUEST}</dd>
            <dt>La réponse</dt>
            <dd className="text-[#ffb8a3]">
              {french(`Refusé : ${metres(limits.refused)}, pour ${metres(limits.limit)} au plus`)}
            </dd>
          </dl>
        </div>
        <Heights option={option} limits={limits} />
      </div>
    </section>
  );
}

/** La façade, la hauteur permise, et l'étage qui n'entre pas. */
function Heights({ option, limits: { refused, height, limit } }: { option: LandOption; limits: Showcase["limits"] }) {
  const container = useRef<SVGSVGElement>(null);
  const seen = useInView(container, "-25% 0px");
  const layout = useMemo(() => layoutBuilding(option.program), [option]);
  const { width, levels } = facadeOf(layout);
  const level = refused - height;
  return (
    <svg
      ref={container}
      data-seen={seen}
      viewBox={`-1 ${-refused - 3.4} ${width + 7} ${refused + 3.6}`}
      className="lp-heights w-full"
      role="img"
      aria-label={`Façade de ${levels} niveaux, ${metres(height)}. La limite est à ${metres(limit)}. Un étage de plus porterait le bâtiment à ${metres(refused)}.`}
    >
      <Facade layout={layout} />
      <path d={`M-1 .06H${width + 6}`} stroke="#fff" strokeWidth={0.12} />
      <g className="lp-ghost">
        <rect x={0.06} y={-refused} width={width - 0.12} height={level} fill="#ff8f70" fillOpacity={0.22} stroke="#ff8f70" strokeWidth={0.12} strokeDasharray="0.5 0.3" />
        <text x={width / 2} y={-refused + level / 2 + 0.4} textAnchor="middle" fill="#ffb8a3">
          {metres(refused)}
        </text>
      </g>
      <path d={`M-1 ${-limit}H${width + 6}`} stroke="#fff" strokeWidth={0.09} strokeDasharray="0.35 0.25" />
      <text x={width + 6} y={-limit - 0.45} textAnchor="end" fill="#fff">
        {metres(limit)}
      </text>
    </svg>
  );
}
