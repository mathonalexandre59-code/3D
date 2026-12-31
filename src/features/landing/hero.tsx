"use client";

import { clsx } from "clsx";
import { Check, Pause, Play, Undo2 } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { TypologyBar } from "@/components/charts/typology-bar";
import { french } from "@/components/ui/french";
import { ProsAndCons } from "@/components/ui/pros-and-cons";
import { unitChanges } from "@/domain/changes";
import { byTypology, computeMetrics, formatRoundArea, plural, type Program } from "@/domain/program";
import { show } from "../assistant/comparison-table";
import poster from "@/app/connexion/maquette.webp";
import { useWebgl } from "../viewer3d/use-webgl";
import { Composer, Said, Suggestions } from "./chat";
import type { Answer } from "./engine";
import { DEMONSTRATION, FIRST_IDEAS } from "./phrases";
import { RollingNumber } from "./rolling-number";
import { SAMPLE } from "./sample";
import { useReducedMotion } from "./use-reduced-motion";

const HeroScene = dynamic(() => import("./hero-scene"), { ssr: false });
/** Le moteur n'est chargé qu'à la première phrase : la page s'affiche sans l'attendre. */
const loadEngine = () => import("./engine");

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Exchange {
  said: string;
  /** `null` : la réponse arrive. */
  answer: Answer | null;
  status: "open" | "accepted" | "refused";
  /** Le scénario regardé, quand il y en a plusieurs. */
  chosen: number;
}

/** Le haut de page est le produit : une phrase, une proposition, une maquette et des chiffres qui suivent. */
export function Hero({ children }: { children: React.ReactNode }) {
  const [versions, setVersions] = useState<Program[]>([SAMPLE]);
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const webgl = useWebgl();
  const still = useReducedMotion();
  const current = versions.at(-1)!;
  const { answer, status } = exchange ?? { answer: null, status: "open" };

  const proposed =
    status !== "open" || !answer ? null
    : answer.kind === "proposal" ? answer.program
    : answer.kind === "options" ? (answer.options[exchange!.chosen]?.program ?? null)
    : null;
  const shown = proposed ?? current;
  const metrics = useMemo(() => computeMetrics(shown), [shown]);
  const highlighted = useMemo(() => {
    // Une nouvelle implantation change tout l'immeuble : rien n'est à mettre en évidence.
    if (!proposed || JSON.stringify(proposed.site) !== JSON.stringify(current.site)) return null;
    const { added, changed, moved } = unitChanges(current, proposed);
    const ids = added.length + changed.length > 0 ? [...added, ...changed] : moved;
    // Tout a changé, ou rien : mettre en évidence n'apprendrait rien.
    return ids.length === 0 || ids.length > proposed.units.length * 0.6 ? null : new Set(ids);
  }, [current, proposed]);

  const send = useCallback(
    async (said: string) => {
      setDraft("");
      setExchange({ said, answer: null, status: "open", chosen: 0 });
      const { ask } = await loadEngine();
      const next = ask(said, current);
      if (next.kind !== "undo") return setExchange({ said, answer: next, status: "open", chosen: 0 });
      setVersions((v) => (v.length > 1 ? v.slice(0, -1) : v));
      setExchange({ said, status: "open", chosen: 0, answer: { kind: "message", suggestions: [], text: versions.length > 1 ? "Retour à la version précédente." : "Rien à annuler : c'est la version de départ." } });
    },
    [current, versions.length],
  );
  const accept = () => {
    if (!proposed) return;
    setVersions((v) => [...v, proposed]);
    setExchange((e) => e && { ...e, status: "accepted" });
  };
  const undo = () => {
    setVersions((v) => v.slice(0, -1));
    setExchange(null);
  };

  // ───────────── La démonstration, écrite toute seule, une seule fois ─────────────
  const stop = useCallback(() => setPlaying(false), []);
  const type = useEffectEvent((text: string) => setDraft(text));
  const submit = useEffectEvent((text: string) => send(text));
  const confirm = useEffectEvent(() => accept());
  const started = useRef(false);
  useEffect(() => {
    if (still || started.current || !(ready || webgl === false)) return;
    started.current = true;
    setPlaying(true);
  }, [ready, webgl, still]);
  useEffect(() => {
    if (!playing) return;
    let live = true;
    void (async () => {
      await wait(1300);
      for (const text of DEMONSTRATION) {
        for (let n = 1; n <= text.length && live; n++) {
          type(text.slice(0, n));
          await wait(34);
        }
        await wait(420);
        if (!live) return;
        await submit(text);
        await wait(3400);
        if (!live) return;
        confirm();
        await wait(2400);
        if (!live) return;
      }
      setPlaying(false);
    })();
    return () => {
      live = false;
    };
  }, [playing]);
  /** Un geste du visiteur : la démonstration lui laisse la place. */
  const byHand = (action: () => void) => () => {
    stop();
    action();
  };
  const pick = (text: string) => {
    stop();
    void send(text);
  };

  return (
    <section aria-label="Présentation" className="lp-hero relative isolate overflow-clip">
      <h1 className="lp-headline px-(--lp-gutter) text-navy-deep">
        Parlez à <span className="whitespace-nowrap">vos plans.</span>
      </h1>

      <div className="lp-hero-grid px-(--lp-gutter)">
        <div className="lp-hero-stage" data-ready={ready}>
          <Image src={poster} alt="" priority sizes="(min-width: 1024px) 70vw, 100vw" className="lp-hero-poster" />
          {webgl && <HeroScene program={shown} highlighted={highlighted} onReady={() => setReady(true)} />}
        </div>

        <div className="lp-hero-talk">
          {children}

          <div className="mt-7 space-y-3">
            <div aria-live={playing ? "off" : "polite"} className="space-y-3">
              {exchange && (
                <>
                  <Said key={exchange.said}>{exchange.said}</Said>
                  {answer && (
                    <Reply
                      exchange={exchange}
                      answer={answer}
                      version={versions.length}
                      onChoose={(chosen) => {
                        stop();
                        setExchange({ ...exchange, chosen });
                      }}
                      onAccept={byHand(accept)}
                      onRefuse={byHand(() => setExchange({ ...exchange, status: "refused" }))}
                      onUndo={byHand(undo)}
                      onPick={pick}
                    />
                  )}
                </>
              )}
            </div>
            {!exchange && <Suggestions items={FIRST_IDEAS} onPick={pick} />}
            <Composer
              id="demande"
              label="Écrivez une modification du programme"
              value={draft}
              placeholder="À vous : écrivez une modification…"
              onChange={(text) => {
                stop();
                setDraft(text);
              }}
              onFocus={() => {
                if (playing) setDraft("");
                stop();
              }}
              onSend={() => {
                stop();
                void send(draft.trim());
              }}
              trailing={
                playing || (!still && !exchange && ready) ? (
                  <button
                    type="button"
                    aria-label={playing ? "Arrêter la démonstration" : "Lancer la démonstration"}
                    title={playing ? "Arrêter la démonstration" : "Lancer la démonstration"}
                    onClick={() => {
                      setDraft("");
                      setPlaying(!playing);
                    }}
                    className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-tint hover:text-navy"
                  >
                    {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                  </button>
                ) : null
              }
            />
          </div>
        </div>

        <dl className="lp-hero-figures">
          <Figure label={metrics.totalUnits > 1 ? "logements" : "logement"}>
            <RollingNumber value={metrics.totalUnits} format={(v) => String(Math.round(v))} />
          </Figure>
          <Figure label="de surface habitable">
            <RollingNumber value={metrics.habitableArea} format={formatRoundArea} />
          </Figure>
          <Figure label={shown.floorCount > 1 ? "niveaux" : "niveau"}>
            <RollingNumber value={shown.floorCount} format={(v) => String(Math.round(v))} />
          </Figure>
          <div className="col-span-3 mt-1">
            <dt className="sr-only">Répartition des logements</dt>
            <dd>
              <TypologyBar size="tall" counts={byTypology((t) => metrics.byTypology[t].count)} />
            </dd>
          </div>
        </dl>
      </div>
      <p className="px-(--lp-gutter) pt-3 pb-6 text-xs text-navy/80 lg:text-right">
        Le vrai moteur de l&apos;application, sur un projet fictif. Maquette indicative.
      </p>
    </section>
  );
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-[13px] text-navy/85">{label}</dt>
      <dd className="lp-figure whitespace-nowrap text-navy-deep">{children}</dd>
    </div>
  );
}

const button = "inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors";

function Reply({ exchange, answer, version, onChoose, onAccept, onRefuse, onUndo, onPick }: {
  exchange: Exchange;
  answer: Answer;
  version: number;
  onChoose: (index: number) => void;
  onAccept: () => void;
  onRefuse: () => void;
  onUndo: () => void;
  onPick: (text: string) => void;
}) {
  if (answer.kind === "undo") return null;
  if (answer.kind === "message") {
    return (
      <div className="lp-rise space-y-3 rounded-2xl rounded-bl-sm bg-white/85 px-4 py-3.5">
        <p className="text-[15px] leading-snug whitespace-pre-line">{french(answer.text)}</p>
        <Suggestions items={answer.suggestions} onPick={onPick} />
      </div>
    );
  }
  if (exchange.status === "accepted") {
    return (
      <p className="lp-rise flex items-center gap-2 rounded-2xl rounded-bl-sm bg-white/85 py-2 pr-2 pl-4 text-[15px]">
        <Check className="size-4 text-good" aria-hidden />
        <span className="mr-auto">C&apos;est fait : version {version}.</span>
        <button type="button" onClick={onUndo} className={clsx(button, "h-9 px-3 text-navy hover:bg-tint")}>
          <Undo2 className="size-4" aria-hidden />
          Annuler
        </button>
      </p>
    );
  }
  if (exchange.status === "refused") {
    return <p className="lp-rise rounded-2xl rounded-bl-sm bg-white/85 px-4 py-3 text-[15px]">Rien n&apos;a changé.</p>;
  }
  return (
    <div className="lp-rise overflow-hidden rounded-2xl rounded-bl-sm bg-white">
      {answer.kind === "proposal" ? (
        <div className="px-4 pt-3.5">
          <p className="font-semibold">{french(answer.proposal.summary)}</p>
          {answer.proposal.keptTotal !== null && <p className="text-[13px] text-ink-muted">Toujours {plural(answer.proposal.keptTotal, "logement")}</p>}
          <table className="mt-2 w-full text-sm tabular-nums">
            <caption className="sr-only">Avant et après</caption>
            <tbody>
              {answer.proposal.rows.slice(0, 3).map((row) => (
                <tr key={row.label} className="border-t border-line">
                  <th scope="row" className="py-1.5 text-left font-normal text-ink-soft">{row.label}</th>
                  <td className="text-right text-ink-muted">{show(row, row.before)}</td>
                  <td className="w-24 text-right font-semibold">{show(row, row.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {answer.options.map((option, i) => (
            <li key={option.id}>
              <button type="button" aria-pressed={exchange.chosen === i} onClick={() => onChoose(i)} className="block w-full px-4 py-2.5 text-left transition-colors hover:bg-canvas aria-pressed:bg-tint">
                <span className="block font-semibold">{french(option.title)}</span>
                <span className="block text-[13px] text-ink-soft">{french(option.summary)}</span>
                {exchange.chosen === i && <ProsAndCons pros={option.pros.slice(0, 2)} cons={option.cons.slice(0, 1)} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* Les hypothèses de travail changent la lecture des chiffres : elles restent visibles. */}
      {answer.kind === "options" && answer.notes.length > 0 && (
        <p className="max-h-17 overflow-y-auto border-t border-line px-4 py-2 text-xs leading-snug text-ink-soft">{french(answer.notes.join(" "))}</p>
      )}
      <div className="flex gap-2 p-3">
        <button type="button" onClick={onAccept} className={clsx(button, "flex-1 bg-navy text-white hover:bg-navy-deep")}>
          <Check className="size-4" aria-hidden />
          Accepter
        </button>
        <button type="button" onClick={onRefuse} className={clsx(button, "flex-1 border border-line-strong hover:bg-canvas")}>
          Refuser
        </button>
      </div>
    </div>
  );
}
