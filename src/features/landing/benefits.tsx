"use client";

import { Footprints } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { french } from "@/components/ui/french";
import { layoutBuilding } from "@/domain/building";
import { interiorOf, roomsOf } from "@/domain/interior";
import { computeMetrics, formatRoundArea, plural } from "@/domain/program";
import { pill } from "./entrance-links";
import type { LandOption } from "./showcase";
import { unitToVisit } from "./unit-to-visit";
import { useReducedMotion } from "./use-reduced-motion";
import { VisitButton } from "./visit";
import { useApproached } from "./use-in-view";
import { useWebglLater } from "./use-settled";

const DescentScene = dynamic(() => import("./descent-scene"), { ssr: false });

const STEPS = 3;
/** La maquette a un temps de plus que le texte : l'étage s'ouvre entre le programme et le logement. */
const toScene = (text: number) => (text <= 1 ? text : 2 * text - 1);

const WIDE = "(min-width: 1024px)";
const onResize = (notify: () => void) => {
  const media = window.matchMedia(WIDE);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

/** Trois bénéfices, une seule maquette : au fil du défilement, elle descend du terrain au logement. */
export function Benefits({ options, notes }: { options: LandOption[]; notes: string[] }) {
  const [chosen, setChosen] = useState(0);
  const option = options[chosen];
  const { program } = option;
  const rule = useRef<HTMLDivElement>(null);
  const steps = useRef<HTMLDivElement>(null);
  const scroll = useRef({ progress: -1, changed: () => {} });
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  // Moins que le titre de la section : rien ne se construit tant que le visiteur n'a pas défilé.
  const near = useApproached(stage, "200px");
  const webgl = useWebglLater();
  const still = useReducedMotion();
  const wide = useSyncExternalStore(onResize, () => window.matchMedia(WIDE).matches, () => true);

  useEffect(() => {
    const read = () => {
      const { top, height } = steps.current!.getBoundingClientRect();
      const each = height / STEPS;
      // Sur grand écran, le texte est au milieu de son étape ; sur téléphone, en haut, sous la maquette.
      const reached = window.matchMedia(WIDE).matches ? (window.innerHeight / 2 - top) / each - 0.5 : (window.innerHeight * 0.62 - top) / each;
      // Avant la première étape, de -1 à 0 : les étages se posent sur le terrain.
      const progress = toScene(Math.min(STEPS - 1, Math.max(-1, reached)));
      scroll.current.progress = progress;
      setStep(Math.max(0, Math.round(progress)));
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

  const { visited, area } = useMemo(() => {
    const layout = layoutBuilding(program);
    const interior = interiorOf(program, unitToVisit(layout).unitId, layout)!;
    return { visited: { ...interior, rooms: roomsOf(interior.plan, interior.shell) }, area: computeMetrics(program).habitableArea };
  }, [program]);

  return (
    <section id="benefices" aria-labelledby="benefices-titre" className="lp-descent">
      <h2 id="benefices-titre" className="lp-title px-(--lp-gutter) pt-(--lp-space) text-navy-deep">
        Moins d&apos;allers-retours <span className="lg:block">avant le comité.</span>
      </h2>
      <div>
        <div ref={stage} className="lp-descent-stage" data-ready={ready}>
          {webgl && near && <DescentScene program={program} scroll={scroll} step={step} still={still} rule={rule} wide={wide} onReady={() => setReady(true)} />}
          {webgl !== false && (
            <div aria-hidden className="lp-rule">
              <div ref={rule} data-length="" />
            </div>
          )}
        </div>
        <div ref={steps} className="lp-descent-steps">
          <Benefit title="Répondez vite sur un terrain." text="Une adresse suffit pour retrouver la parcelle, sa zone du PLU et ses risques. L'application compare ensuite les implantations possibles.">
            <ul aria-label="Trois implantations du même terrain" className="lp-choices">
              {options.map(({ name, title, units }, i) => (
                <li key={name}>
                  <button type="button" aria-pressed={i === chosen} aria-label={`${title} : ${plural(units, "logement")}`} onClick={() => setChosen(i)} className="lp-choice">
                    <span className="lp-figure">{units}</span>
                    <span className="text-sm">logements</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 max-w-[40ch] text-[15px]" aria-live="polite">
              <strong className="font-semibold text-navy-deep">{french(option.title)}.</strong> {option.pros[0] && french(`${option.pros[0]}.`)}
            </p>
            <details className="mt-1.5 text-sm text-ink-soft">
              <summary className="w-fit underline decoration-ink-muted/50 underline-offset-4">Étude sur hypothèses, sans PLU</summary>
              <ul className="mt-2 max-w-[52ch] space-y-1.5">
                {notes.map((note) => (
                  <li key={note}>{french(note)}</li>
                ))}
              </ul>
            </details>
          </Benefit>
          <Benefit title="Ajustez la répartition en séance." text="La commune demande plus de T4 ? Une phrase suffit. Vous voyez l'effet sur les surfaces et le bâtiment avant d'accepter.">
            <p className="font-semibold text-navy-deep">
              {[plural(option.units, "logement"), plural(option.floors, "niveau", "niveaux"), formatRoundArea(area)].join(", ")} habitables
            </p>
          </Benefit>
          <Benefit title="Montrez les logements au comité." text="Élus et administrateurs entrent dans les pièces, à hauteur d'œil, avant même les études d'architecte.">
            <VisitButton program={program} unitId={visited.shell.unitId} {...visited} className={pill("navy", true)}>
              <Footprints className="size-5" aria-hidden />
              Visiter un {visited.shell.typology}
            </VisitButton>
          </Benefit>
        </div>
      </div>
    </section>
  );
}

function Benefit({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <article className="lp-step">
      <div>
        <h3 className="lp-subtitle text-navy-deep">{title}</h3>
        <p className="lp-lead mt-4 max-w-[36ch] text-ink-soft">{french(text)}</p>
        <div className="mt-6">{children}</div>
      </div>
    </article>
  );
}
