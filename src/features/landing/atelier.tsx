"use client";

import { clsx } from "clsx";
import { Footprints, RotateCcw, Undo2 } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { french } from "@/components/ui/french";
import { ProsAndCons } from "@/components/ui/pros-and-cons";
import type { Variant } from "@/domain/design";
import { roomsOf, type Interior, type Shell } from "@/domain/interior";
import { formatArea, plural } from "@/domain/program";
import { Composer, Suggestions } from "./chat";
import type { InsideAnswer } from "./engine";
import { pill } from "./entrance-links";
import { INSIDE_PHRASES, type InsidePhrase } from "./phrases";
import { SAMPLE, SAMPLE_UNIT } from "./sample";
import { UnitStage } from "./unit-stage";
import { useReducedMotion } from "./use-reduced-motion";
import { VisitButton } from "./visit";
import { useInView } from "./use-in-view";

interface Sheet {
  shell: Shell;
  plan: Interior;
}
interface Turn {
  said: string;
  steps?: string[];
  answer: Exclude<InsideAnswer, { kind: "undo" }>;
  chosen: number;
}
const START: Sheet = { shell: SAMPLE_UNIT.shell, plan: SAMPLE_UNIT.plan };

/** L'atelier : une phrase, et le plan se redessine. Le visiteur modifie un vrai logement du projet. */
export function Atelier() {
  const [past, setPast] = useState<Sheet[]>([START]);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [draft, setDraft] = useState("");
  const sheet = past.at(-1)!;
  const rooms = useMemo(() => roomsOf(sheet.plan, sheet.shell), [sheet]);

  /** Montre un plan. Une variante en remplace une autre : on n'empile que les demandes. */
  const show = (next: Sheet, from: Sheet[] = past) => setPast([...from, next]);
  const pickVariant = (variants: Variant[], chosen: number, from: Sheet[]) => show({ shell: variants[chosen].shell, plan: variants[chosen].plan }, from);

  const run = async ({ said, steps, note }: InsidePhrase, from: Sheet) => {
    const { askInside, followInside } = await import("./engine");
    const open = { saved: START, design: SAMPLE.design, shell: from.shell, plan: from.plan, rooms: roomsOf(from.plan, from.shell), roomId: null };
    const answer = steps ? followInside(steps, note ?? "", open) : askInside(said, open, SAMPLE);
    if (answer.kind === "undo") return back();
    setTurn({ said, steps, answer, chosen: 0 });
    if (answer.kind === "edit") show({ shell: from.shell, plan: answer.plan }, from === START ? [START] : past);
    if (answer.kind === "variants") pickVariant(answer.variants, 0, from === START ? [START] : past);
  };
  const back = () => {
    setPast((p) => (p.length > 1 ? p.slice(0, -1) : p));
    setTurn(null);
  };
  /** Une phrase de la liste repart toujours du logement d'origine : son résultat est toujours le même. */
  const pick = (phrase: InsidePhrase) => void run(phrase, START);
  const say = (said: string) => {
    setDraft("");
    void run({ said }, sheet);
  };

  // La première phrase se joue quand le plan arrive à l'écran : on comprend sans lire.
  const stage = useRef<HTMLDivElement>(null);
  const inView = useInView(stage, "-35% 0px -35% 0px");
  const still = useReducedMotion();
  const played = useRef(false);
  const play = useEffectEvent(() => {
    if (turn === null && past.length === 1) pick(INSIDE_PHRASES[0]);
  });
  useEffect(() => {
    if (!inView || still || played.current) return;
    const timer = setTimeout(() => {
      played.current = true;
      play();
    }, 900);
    return () => clearTimeout(timer);
  }, [inView, still]);

  const listed = INSIDE_PHRASES.some((p) => p.said === turn?.said);
  return (
    <section id="plans" aria-labelledby="plans-titre" className="bg-white px-(--lp-gutter) py-(--lp-space)">
      <div className="grid items-start gap-x-[clamp(2rem,6vw,7rem)] gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-[auto_1fr]">
        <div className="lg:col-start-1">
          <h2 id="plans-titre" className="lp-title text-navy-deep">
            Un autre plan&nbsp;? Demandez-le.
          </h2>
          <p className="lp-lead mt-6 max-w-[40ch] text-ink-soft">
            En neuf comme en réhabilitation, écrivez ce qu&apos;il vous faut. Le plan se redessine, avantages et inconvénients mesurés.
          </p>
        </div>
        <div ref={stage} className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <UnitStage
            shell={sheet.shell}
            plan={sheet.plan}
            before={START.plan}
            onEdit={(plan) => {
              played.current = true;
              show({ ...sheet, plan });
            }}
          />
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            <p className="w-full text-ink-soft">
              <strong className="font-semibold text-ink">
                {sheet.shell.typology}, {formatArea(sheet.shell.area)}.
              </strong>{" "}
              Tirez une cloison : les surfaces suivent.
            </p>
            {past.length > 1 && (
              <span className="order-last flex gap-1">
                <SmallButton icon={Undo2} onClick={back}>
                  Annuler
                </SmallButton>
                <SmallButton
                  icon={RotateCcw}
                  onClick={() => {
                    setPast([START]);
                    setTurn(null);
                  }}
                >
                  Plan de départ
                </SmallButton>
              </span>
            )}
            <VisitButton program={SAMPLE} unitId={SAMPLE_UNIT.shell.unitId} shell={sheet.shell} plan={sheet.plan} rooms={rooms} className={pill("navy")}>
              <Footprints className="size-4" aria-hidden />
              Visiter ce logement
            </VisitButton>
          </div>
        </div>
        <div className="lg:col-start-1">
          <ul className="border-t border-navy-deep/15" aria-live="polite">
            {INSIDE_PHRASES.map((phrase) => {
              const active = turn?.said === phrase.said;
              return (
                <li key={phrase.said} className="border-b border-navy-deep/15">
                  <button type="button" aria-expanded={active} onClick={() => pick(phrase)} className={clsx("lp-phrase", active && "text-[#1d5bbf]")}>
                    {french(phrase.said)}
                  </button>
                  {active && <InsideReply turn={turn} onChoose={(i) => choose(i)} onPick={say} />}
                </li>
              );
            })}
          </ul>
          {turn && !listed && (
            <div className="border-b border-navy-deep/15" aria-live="polite">
              <p className="lp-phrase text-[#1d5bbf]">{french(turn.said)}</p>
              <InsideReply turn={turn} onChoose={(i) => choose(i)} onPick={say} />
            </div>
          )}
          <div className="mt-5">
            <Composer id="demande-plan" label="Écrivez une modification du logement" value={draft} placeholder="Ferme la cuisine…" onChange={setDraft} onSend={() => say(draft.trim())} />
          </div>
        </div>
      </div>
    </section>
  );

  function choose(chosen: number) {
    if (!turn || turn.answer.kind !== "variants") return;
    setTurn({ ...turn, chosen });
    pickVariant(turn.answer.variants, chosen, past.slice(0, -1));
  }
}

function SmallButton({ icon: Icon, onClick, children }: { icon: typeof Undo2; onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-navy hover:bg-tint">
      <Icon className="size-4" aria-hidden />
      {children}
    </button>
  );
}

/** Combien d'avantages, et combien d'inconvénients, sont écrits en entier. */
const SHOWN = 2;

/** L'essentiel d'une variante. Ce qui n'est pas écrit est compté : rien n'est passé sous silence. */
function Measured({ pros, cons }: Pick<Variant, "pros" | "cons">) {
  const hidden = Math.max(0, pros.length - SHOWN) + Math.max(0, cons.length - SHOWN);
  return (
    <div className="[&_li]:text-sm">
      <ProsAndCons pros={pros.slice(0, SHOWN)} cons={cons.slice(0, SHOWN)} />
      {hidden > 0 && <span className="mt-1.5 block text-[13px] text-ink-muted">et {plural(hidden, "autre point mesuré", "autres points mesurés")} dans l&apos;application</span>}
    </div>
  );
}

function InsideReply({ turn: { steps, answer, chosen }, onChoose, onPick }: { turn: Turn; onChoose: (index: number) => void; onPick: (text: string) => void }) {
  return (
    <div className="lp-rise pb-6">
      {steps && (
        <>
          <p className="text-[15px] text-ink-soft">L&apos;IA traduit la phrase, le moteur dessine :</p>
          <ol className="mt-2.5 space-y-1.5">
            {steps.map((step, i) => (
              <li key={step} className="lp-rise w-fit rounded-lg bg-tint px-3 py-1.5 text-[15px] font-medium text-navy" style={{ animationDelay: `${180 + i * 160}ms` }}>
                {french(step)}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-ink-muted">Traduction préparée d&apos;avance pour cette page. Un repère, pas un contrôle d&apos;accessibilité.</p>
        </>
      )}
      {!steps && answer.kind !== "variants" && <p className="max-w-[52ch] text-[15px] leading-relaxed whitespace-pre-line text-ink-soft">{french(answer.text)}</p>}
      {answer.kind === "message" && answer.suggestions.length > 0 && (
        <div className="mt-3">
          <Suggestions items={answer.suggestions.slice(0, 3)} onPick={onPick} />
        </div>
      )}
      {answer.kind === "variants" && (
        <ul className="-mx-4 grid gap-1">
          {answer.variants.map((variant, i) => (
            <li key={variant.id}>
              <button
                type="button"
                aria-pressed={i === chosen}
                onClick={() => onChoose(i)}
                className="block w-full rounded-lg px-4 py-3 text-left transition-colors hover:bg-canvas aria-pressed:bg-tint"
              >
                <span className="block font-semibold">{french(variant.title)}</span>
                {i === chosen && <Measured {...variant} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
