"use client";

import { Footprints } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { layoutBuilding } from "@/domain/building";
import { interiorOf, roomsOf } from "@/domain/interior";
import { computeMetrics, formatArea, formatPercent, formatRoundArea, plural } from "@/domain/program";
import { useWebgl } from "../viewer3d/use-webgl";
import { useApproached } from "./scene";
import type { LandOption } from "./showcase";
import { unitToVisit } from "./unit-to-visit";
import { useReducedMotion } from "./use-reduced-motion";
import { VisitButton } from "./visit";

const DescentScene = dynamic(() => import("./descent-scene"), { ssr: false });

const WIDE = "(min-width: 1024px)";
const onResize = (notify: () => void) => {
  const media = window.matchMedia(WIDE);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

/** Du terrain au logement : au fil du défilement, la caméra descend dans le même projet. */
export function Descent({ option }: { option: LandOption }) {
  const { program } = option;
  const section = useRef<HTMLElement>(null);
  const rule = useRef<HTMLDivElement>(null);
  const steps = useRef<HTMLDivElement>(null);
  const scroll = useRef({ progress: 0, changed: () => {} });
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  const near = useApproached(section, "900px");
  const webgl = useWebgl();
  const still = useReducedMotion();
  const wide = useSyncExternalStore(onResize, () => window.matchMedia(WIDE).matches, () => true);

  useEffect(() => {
    const read = () => {
      const { top, height } = steps.current!.getBoundingClientRect();
      const each = height / 4;
      // Sur grand écran, le texte est au milieu de son étape ; sur téléphone, en haut, sous la maquette.
      const reached = window.matchMedia(WIDE).matches ? (window.innerHeight / 2 - top) / each - 0.5 : (window.innerHeight * 0.62 - top) / each;
      const progress = Math.min(3, Math.max(0, reached));
      scroll.current.progress = progress;
      setStep(Math.round(progress));
      scroll.current.changed();
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, []);

  const { visited, floorUnits, area } = useMemo(() => {
    const layout = layoutBuilding(program);
    const unit = unitToVisit(layout);
    const interior = interiorOf(program, unit.unitId, layout)!;
    return {
      visited: { ...interior, rooms: roomsOf(interior.plan, interior.shell) },
      floorUnits: layout.units.filter((u) => u.floor === unit.floor).length,
      area: computeMetrics(program).habitableArea,
    };
  }, [program]);

  const living = visited.rooms.find((room) => room.kind === "living");

  return (
    <section ref={section} id="projet" aria-labelledby="projet-titre" className="lp-descent">
      <h2 id="projet-titre" className="lp-title px-(--lp-gutter) pt-[clamp(4.5rem,10vw,9rem)] text-navy-deep">
        Du terrain au canapé, <span className="lg:block">c&apos;est le même projet.</span>
      </h2>
      <div className="lp-descent-body">
        <div className="lp-descent-stage" data-ready={ready}>
          {webgl && near && <DescentScene program={program} scroll={scroll} step={step} still={still} rule={rule} wide={wide} onReady={() => setReady(true)} />}
          {webgl !== false && (
            <div aria-hidden className="lp-rule">
              <div ref={rule} data-length="" />
            </div>
          )}
        </div>
        <div ref={steps} className="lp-descent-steps">
          <Step
            title="Posez le terrain"
            facts={[formatRoundArea(option.land), plural(option.spaces, "place de parking", "places de parking"), `${formatPercent(option.green)} d'espaces verts`]}
          >
            Une surface suffit pour commencer, ou dessinez votre parcelle. Le moteur y pose de vrais bâtiments : distances aux voisins, stationnement, pleine terre et soleil se mesurent sur le dessin.
          </Step>
          <Step title="Montez le bâtiment" facts={[plural(option.units, "logement"), plural(option.floors, "niveau", "niveaux"), `${formatRoundArea(area)} habitables`]}>
            Combien de logements, de quels types, sur combien de niveaux : une phrase change le programme, et la maquette se reconstruit avec lui.
          </Step>
          <Step title="Ouvrez un étage" facts={[`${plural(floorUnits, "logement")} à ce niveau`]}>
            Chaque logement y est dessiné et meublé. Vous repérez tout de suite un T2 trop étroit ou une façade mal partagée.
          </Step>
          <Step
            title="Entrez dans un logement"
            facts={[`${visited.shell.typology}, ${formatArea(visited.shell.area)}`, ...(living ? [`Séjour de ${formatArea(Math.round(living.area * 10) / 10)}`] : [])]}
            action={
              <VisitButton program={program} unitId={visited.shell.unitId} {...visited} className="inline-flex h-12 items-center gap-2 rounded-full bg-navy-deep px-6 font-semibold text-white transition-colors hover:bg-[#1d5bbf]">
                <Footprints className="size-4.5" aria-hidden />
                Entrer
              </VisitButton>
            }
          >
            Déplacez une cloison, changez un sol, puis marchez dans les pièces à hauteur d&apos;œil. De jour comme de nuit.
          </Step>
        </div>
      </div>
    </section>
  );
}

function Step({ title, facts, action, children }: { title: string; facts: string[]; action?: ReactNode; children: ReactNode }) {
  return (
    <article className="lp-step">
      <div>
        <h3 className="lp-subtitle text-navy-deep">{title}</h3>
        <p className="mt-3 max-w-[38ch] text-[17px] leading-relaxed text-ink-soft">{children}</p>
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1 font-semibold text-navy">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
        {action && <div className="mt-7">{action}</div>}
      </div>
    </article>
  );
}
