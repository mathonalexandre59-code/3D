"use client";

import { useMemo, useRef } from "react";
import { french } from "@/components/ui/french";
import { layoutBuilding } from "@/domain/building";
import { formatNumber } from "@/domain/program";
import { facadeOf, Facade } from "./elevation";
import { useInView } from "./scene";
import type { LandOption, Showcase } from "./showcase";

const ROLES = [
  { title: "L'IA comprend la phrase.", text: "Elle la traduit en une consigne précise. Elle ne calcule rien et ne dessine rien." },
  { title: "Le moteur calcule.", text: "Surfaces, hauteurs, distances : chaque chiffre vient du programme, jamais d'un texte généré." },
  { title: "Vous décidez.", text: "Rien n'est appliqué sans votre accord, et tout s'annule." },
];

/** Une consigne, une demande de trop : le vrai refus du moteur, et le partage des rôles. */
export function Refusal({ option, refusal, said }: { option: LandOption; refusal: Showcase["refusal"]; said: { limit: string; tooMuch: string } }) {
  return (
    <section id="limites" aria-labelledby="limites-titre" className="bg-navy-deep px-(--lp-gutter) py-[clamp(4.5rem,10vw,9rem)] text-white">
      <h2 id="limites-titre" className="lp-title">
        Elle sait aussi dire non.
      </h2>
      <div className="mt-[clamp(2.5rem,5vw,5rem)] grid items-end gap-x-[clamp(2rem,6vw,7rem)] gap-y-12 lg:grid-cols-[minmax(0,25rem)_1fr]">
        <div className="space-y-3 text-[15px] leading-snug">
          <Mine>{said.limit}</Mine>
          <p className="w-fit rounded-2xl rounded-bl-sm bg-white/10 px-4 py-2.5">La consigne est enregistrée.</p>
          <Mine>{said.tooMuch}</Mine>
          <p className="rounded-2xl rounded-bl-sm bg-[#ffd9cc] px-4 py-3 text-[#5c1a0a]">{french(refusal.text)}</p>
        </div>
        <Heights option={option} refusal={refusal} />
      </div>
      <ul className="mt-[clamp(3.5rem,7vw,7rem)] grid gap-x-12 gap-y-8 border-t border-white/20 pt-8 md:grid-cols-3">
        {ROLES.map(({ title, text }) => (
          <li key={title}>
            <h3 className="lp-subtitle">{title}</h3>
            <p className="mt-2.5 max-w-[34ch] text-white/80">{french(text)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-12 max-w-[68ch] text-white/80">
        Elle n&apos;interprète pas le PLU à votre place et n&apos;invente aucun prix. Elle contrôle les règles que vous avez confirmées, et vous dit ce qui reste à vérifier avec votre architecte.
      </p>
    </section>
  );
}

const Mine = ({ children }: { children: string }) => <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-sm bg-[#56a8f0] px-4 py-2.5 font-medium text-navy-deep">{french(children)}</p>;

/** La façade, la hauteur permise, et l'étage qui n'entre pas. */
function Heights({ option, refusal: { refused, height, limit } }: { option: LandOption; refusal: Showcase["refusal"] }) {
  const container = useRef<SVGSVGElement>(null);
  const seen = useInView(container, "-25% 0px");
  const layout = useMemo(() => layoutBuilding(option.program), [option]);
  const { width, levels } = facadeOf(layout);
  const level = refused - height;
  const metres = (value: number) => `${formatNumber(value)} m`;
  return (
    <svg
      ref={container}
      data-seen={seen}
      viewBox={`-1 ${-refused - 3.4} ${width + 7} ${refused + 4.2}`}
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
      <text x={width + 6} y={-limit + 1.35} textAnchor="end" fill="#fff" fillOpacity={0.8} className="lp-small">
        votre consigne
      </text>
    </svg>
  );
}
