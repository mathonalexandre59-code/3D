"use client";

import { clsx } from "clsx";
import { CircleCheck, CircleDashed, CircleHelp, ExternalLink, FileText, PencilLine, Upload, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import { readMeters } from "@/components/ui/meters-input";
import { Notice } from "@/components/ui/notice";
import { TOPICS, TOPIC_RULES, choose, isChosen, offersOn, readRegulation, requirementsOn, ruleState, typeRule, zonesOf, type Offer, type RuleField, type RuleState, type Topic } from "@/domain/land";
import { formatNumber } from "@/domain/program";
import { describeExpected, describeSource, requirementLabel, type Requirement } from "@/domain/requirements";
import type { Land } from "@/domain/site";
import type { Documents } from "../documents/use-documents";
import { RegulationPage } from "./regulation-page";
import { fileUrl, officialSource, useRegulation, type RegulationSource } from "./use-regulation";

export const RULE_ICONS: Record<RuleState, { icon: typeof CircleCheck; className: string }> = {
  chosen: { icon: CircleCheck, className: "text-good" },
  typed: { icon: CircleCheck, className: "text-good" },
  assumed: { icon: PencilLine, className: "text-warning-ink" },
  offered: { icon: CircleHelp, className: "text-[#b7791f]" },
  free: { icon: CircleDashed, className: "text-ink-muted" },
  missing: { icon: CircleDashed, className: "text-ink-muted" },
};

/**
 * Les règles du PLU, une par une. L'application montre les phrases du règlement qui portent un
 * chiffre ; c'est l'utilisateur qui retient la bonne, la page sous les yeux.
 */
export function RegulationView({ land, requirements, documents, topic: firstTopic = "height", onChange, onClose }: {
  land: Land | null;
  requirements: Requirement[];
  /** Les PDF du projet. `null` avant sa création. */
  documents: Documents | null;
  topic?: Topic;
  onChange: (requirements: Requirement[]) => void;
  onClose: () => void;
}) {
  const zones = useMemo(() => zonesOf(land), [land]);
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? null);
  const zone = zones.find((z) => z.id === zoneId) ?? null;
  const [code, setCode] = useState(zones[0]?.code ?? "");
  const [topic, setTopic] = useState<Topic>(firstTopic);
  const [shown, setShown] = useState<{ page: number; quote: string } | null>(null);
  const { source, state, open } = useRegulation();
  const picker = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const place = land?.commune.name ?? "";

  const official = (z: typeof zone): RegulationSource | null => (z?.url && /\.pdf$/i.test(fileUrl(z.url)) ? officialSource(z.url, `PLU, ${[place, `zone ${z.code}`].filter(Boolean).join(", ")}`, z.date) : null);
  const started = useRef(false);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const first = official(zones[0] ?? null);
    if (started.current || !first) return;
    started.current = true;
    void Promise.resolve().then(() => open(first));
    // À l'ouverture seulement : ensuite, c'est l'utilisateur qui change de document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pages = state.status === "ready" ? state.pages : null;
  const reading = useMemo(() => (pages && code.trim() !== "" ? readRegulation(pages, code.trim()) : null), [pages, code]);
  const from = { label: source?.key === fileUrl(zone?.url ?? "") ? source.name : [source?.name ?? "", code.trim() && `zone ${code.trim()}`].filter(Boolean).join(", "), date: source?.date ?? null };
  const offers = Object.fromEntries(TOPICS.map((t) => [t, offersOn(t, reading, from, land)])) as Record<Topic, ReturnType<typeof offersOn>>;
  const own = requirementsOn(topic, requirements);
  const topicReading = reading?.topics.find((t) => t.topic === topic) ?? null;
  const chosenPage = own.find((r) => r.source.page !== null)?.source;
  const page = shown ?? (chosenPage?.page ? { page: chosenPage.page, quote: chosenPage.quote } : offers[topic].main.find((o) => o.page !== null) ?? (topicReading?.page ? { page: topicReading.page, quote: "" } : reading?.pages ? { page: reading.pages.first, quote: "" } : null));

  /** Sur un petit écran, la page est plus bas : on y va. */
  const showPage = (at: { page: number; quote: string }) => {
    setShown(at);
    sheet.current?.scrollIntoView({ block: "nearest" });
  };
  const go = (next: Topic) => {
    setTopic(next);
    setShown(null);
  };
  const next = TOPICS[TOPICS.indexOf(topic) + 1];
  const pdfs = documents?.documents.filter((d) => d.format === "pdf") ?? [];
  const isEmpty = state.status === "ready" && state.pages.reduce((n, p) => n + p.text.length, 0) < 4000;
  const isScanned = state.status === "ready" && state.pages.length === 0;

  const offerCard = (offer: Offer, i: number) => {
    const chosen = isChosen(offer, requirements);
    return (
      <li key={i} className={clsx("rounded-xl border p-3.5", chosen ? "border-navy bg-tint/60" : "border-line")}>
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 text-sm font-semibold">
            {offer.subject !== TOPIC_RULES[topic].subjects[0] || topic === "footprint" ? `${requirementLabel({ subject: offer.subject, typology: null })} : ` : ""}
            {describeExpected({ ...offer, text: "" })}
          </p>
          <Button variant={chosen ? "quiet" : "secondary"} className="h-8 shrink-0 px-3" aria-pressed={chosen} onClick={() => onChange(chosen ? requirements.filter((r) => r.subject !== offer.subject) : choose(requirements, offer, crypto.randomUUID()))}>
            {chosen ? "Retenue" : "Retenir"}
          </Button>
        </div>
        <blockquote className="mt-1.5 border-l-2 border-line-strong pl-2.5 text-[13px] leading-relaxed text-ink-soft">{offer.quote}</blockquote>
        <p className="mt-1.5 text-xs text-ink-muted">
          {offer.page === null ? (
            describeSource({ kind: "document", quote: "", page: null, ...offer.from })
          ) : (
            <button type="button" onClick={() => showPage({ page: offer.page!, quote: offer.quote })} className="font-semibold text-navy underline-offset-4 hover:underline">
              Voir la page {offer.page}
            </button>
          )}
        </p>
      </li>
    );
  };

  return (
    <section
      aria-label="Règles du PLU"
      className="@container flex h-full flex-col bg-surface"
      onKeyDown={(event) => event.key === "Escape" && !event.defaultPrevented && onClose()}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-3">
        <div className="min-w-0 flex-1 basis-60">
          <h2 ref={heading} tabIndex={-1} className="font-display text-xl leading-tight font-semibold outline-none">
            Règles du PLU
          </h2>
          <p className="truncate text-sm text-ink-muted">{source ? source.name : "Choisissez le règlement à lire, ou saisissez les règles à la main."}</p>
        </div>
        {zones.length > 1 ? (
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            Zone
            <select
              value={zoneId ?? ""}
              className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink"
              onChange={(event) => {
                const z = zones.find((item) => item.id === event.target.value)!;
                setZoneId(z.id);
                setCode(z.code);
                setShown(null);
                const file = official(z);
                if (file) void open(file);
              }}
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.code}
                  {z.coverage !== null && `, ${Math.round(z.coverage * 100)} % du terrain`}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            Zone
            <input
              key={code}
              defaultValue={code}
              placeholder="UA"
              maxLength={20}
              autoComplete="off"
              onBlur={(event) => setCode(event.target.value.trim())}
              onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
              className="h-9 w-24 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink placeholder:text-ink-muted"
            />
          </label>
        )}
        <Menu
          label="Document à lire"
          trigger={() => (
            <>
              <FileText className="size-4" aria-hidden />
              {source ? "Autre document" : "Choisir le règlement"}
            </>
          )}
          triggerClassName="inline-flex h-9 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-semibold hover:bg-canvas"
          className="top-full right-0 mt-1.5 max-h-80 w-72 overflow-y-auto"
        >
          {(close) => (
            <>
              {official(zone) && (
                <MenuItem icon={FileText} onClick={() => (close(), void open(official(zone)!))} hint="Géoportail de l'urbanisme">
                  Règlement officiel
                </MenuItem>
              )}
              {pdfs.map((d) => (
                <MenuItem key={d.id} icon={FileText} onClick={() => (close(), void open({ key: d.id, name: d.name, date: null, load: (signal, onProgress) => documents!.load(d, signal, onProgress) }))} hint="Document du projet">
                  {d.name}
                </MenuItem>
              ))}
              {(official(zone) || pdfs.length > 0) && <MenuLine />}
              <MenuItem icon={Upload} onClick={() => (close(), picker.current?.click())} hint="Lu sur votre ordinateur, sans être envoyé">
                Un PDF de cet ordinateur
              </MenuItem>
            </>
          )}
        </Menu>
        <input
          ref={picker}
          type="file"
          accept="application/pdf"
          className="sr-only"
          tabIndex={-1}
          aria-label="Règlement en PDF"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void open({ key: `${file.name}-${file.size}-${file.lastModified}`, name: file.name.replace(/\.pdf$/i, ""), date: null, load: async () => file });
          }}
        />
        <button type="button" aria-label="Fermer les règles du PLU" title="Fermer" onClick={onClose} className="-mr-2 grid size-9 place-items-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink">
          <X className="size-4" aria-hidden />
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] @max-[58rem]:overflow-y-auto @[58rem]:grid-cols-[14.5rem_minmax(20rem,1fr)_minmax(22rem,1.1fr)]">
        <nav aria-label="Règles" className="border-line p-2 @max-[58rem]:border-b @[58rem]:min-h-0 @[58rem]:overflow-y-auto @[58rem]:border-r">
          <ul className="@max-[58rem]:flex @max-[58rem]:gap-1 @max-[58rem]:overflow-x-auto">
            {TOPICS.map((t) => {
              const { state: ruleStatus, text } = ruleState(t, requirements, reading, offers[t]);
              const { icon: Icon, className } = RULE_ICONS[ruleStatus];
              const values = requirementsOn(t, requirements).map((r) => describeExpected(r)).join(", ");
              return (
                <li key={t} className="shrink-0">
                  <button type="button" aria-current={t === topic} onClick={() => go(t)} className={clsx("flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left", t === topic ? "bg-tint" : "hover:bg-canvas")}>
                    <Icon className={clsx("mt-0.5 size-4 shrink-0", className)} aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{TOPIC_RULES[t].label}</span>
                      <span className="block text-xs text-ink-muted">{values || text}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="px-5 py-5 @[58rem]:min-h-0 @[58rem]:overflow-y-auto">
          <h3 className="font-display text-lg font-semibold">{TOPIC_RULES[topic].label}</h3>
          <div className="mt-3 flex flex-wrap gap-4">
            {TOPIC_RULES[topic].fields.map((field) => (
              <RuleInput key={field.subject} field={field} requirements={requirements} onChange={onChange} />
            ))}
          </div>
          {own.map((r) => (
            <p key={r.id} className="mt-2 text-xs text-ink-muted">
              {own.length > 1 && `${requirementLabel(r)} : `}
              {describeSource(r.source)}
              {r.source.kind === "assumption" && ". Elle ne vient pas du PLU."}
            </p>
          ))}

          <div className="mt-6" aria-live="polite">
            {state.status === "loading" && (
              <p role="status" className="text-sm text-ink-soft">
                {state.step === "download" ? "Téléchargement du règlement" : "Lecture du règlement"} : {Math.round(state.progress * 100)} %
              </p>
            )}
            {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
            {isScanned && <Notice tone="warning">Ce document est scanné : il n&apos;a pas de texte à lire. Parcourez ses pages, et saisissez les règles.</Notice>}
            {state.status === "ready" && !isScanned && code.trim() === "" && <Notice>Indiquez en haut la zone du terrain, par exemple « UA ».</Notice>}
            {reading && !isScanned && !reading.chapter && (
              <Notice tone="warning">
                {isEmpty ? "Ce document ne contient presque rien : les vraies règles sont ailleurs." : `Aucun chapitre trouvé pour la zone ${code}.`} Cherchez-le dans les pages, ou choisissez un autre document.
              </Notice>
            )}
          </div>
          {offers[topic].main.length > 0 && (
            <>
              <h4 className="mb-2 text-sm font-semibold">{offers[topic].main.length === 1 ? "Une valeur lue, à confirmer" : `${offers[topic].main.length} valeurs lues : retenez celle qui concerne le projet`}</h4>
              <ul className="space-y-2.5">{offers[topic].main.map(offerCard)}</ul>
            </>
          )}
          {reading?.chapter && offers[topic].main.length === 0 && (
            <p className="text-sm text-ink-soft">
              {topicReading?.isFree ? "Le règlement de la zone dit que ce point n'est pas réglementé. Vérifiez la page." : "Aucun chiffre trouvé sur ce sujet dans le règlement de la zone. Lisez la page, puis saisissez la règle si elle existe."}
            </p>
          )}
          {(topicReading?.notes.length ?? 0) > 0 && (
            <div className="mt-4 border-t border-line">
              <Disclosure flush title="Le règlement précise aussi" value={topicReading!.notes.length}>
                <ul className="space-y-3">
                  {topicReading!.notes.map((note, i) => (
                    <li key={i} className="text-[13px] leading-relaxed text-ink-soft">
                      {note.quote}{" "}
                      <button type="button" onClick={() => showPage(note)} className="font-semibold whitespace-nowrap text-navy underline-offset-4 hover:underline">
                        Page {note.page}
                      </button>
                    </li>
                  ))}
                </ul>
              </Disclosure>
            </div>
          )}
          {offers[topic].special.length > 0 && (
            <div className={clsx("border-line", (topicReading?.notes.length ?? 0) === 0 && "mt-4 border-t")}>
              <Disclosure flush title="Cas particuliers et autres secteurs" value={offers[topic].special.length}>
                <ul className="space-y-2.5">{offers[topic].special.map(offerCard)}</ul>
              </Disclosure>
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button onClick={() => (next ? go(next) : onClose())}>{next ? `Suivante : ${TOPIC_RULES[next].label.toLocaleLowerCase("fr")}` : "Terminer"}</Button>
            {next && (
              <Button variant="quiet" className="px-3" onClick={onClose}>
                Terminer
              </Button>
            )}
          </div>
          <p className="mt-5 text-xs leading-relaxed text-ink-muted">Lecture automatique, sans IA, à vérifier : le règlement contient des exceptions, des schémas et des tableaux que l&apos;application ne comprend pas. Seul le service d&apos;urbanisme de la commune fait foi.</p>
        </div>

        <aside ref={sheet} aria-label="Page du règlement" className="border-line bg-canvas @max-[58rem]:h-[34rem] @max-[58rem]:border-t @[58rem]:min-h-0 @[58rem]:border-l">
          {state.status === "ready" && page ? (
            <div className="flex h-full flex-col">
              <div className="min-h-0 flex-1">
                <RegulationPage file={state.file} page={page.page ?? 1} quote={page.quote} onPage={(n) => setShown({ page: n, quote: "" })} />
              </div>
              {source && zone?.url && source.key === fileUrl(zone.url) && (
                <a href={`${source.key}#page=${page.page ?? 1}`} target="_blank" rel="noreferrer" className="flex shrink-0 items-center justify-center gap-1.5 border-t border-line py-2 text-sm font-semibold text-navy hover:underline">
                  Ouvrir le document officiel
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              )}
            </div>
          ) : (
            <p className="grid h-full place-items-center px-8 text-center text-sm text-ink-muted">{state.status === "loading" ? "Le règlement arrive…" : "La page du règlement s'affichera ici."}</p>
          )}
        </aside>
      </div>
    </section>
  );
}

/** Une valeur saisie à la main. Vide : aucune règle. */
function RuleInput({ field, requirements, onChange }: { field: RuleField; requirements: Requirement[]; onChange: (requirements: Requirement[]) => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const errorId = useId();
  const value = requirements.find((r) => r.subject === field.subject)?.[field.side] ?? null;
  const written = value === null ? "" : formatNumber(value);
  return (
    <label className="text-xs font-medium text-ink-soft">
      {field.label}
      <input
        key={written}
        defaultValue={written}
        inputMode="decimal"
        autoComplete="off"
        placeholder="–"
        aria-invalid={problem !== null}
        aria-describedby={problem ? errorId : undefined}
        className={clsx("mt-1 block h-10 w-32 rounded-lg border bg-surface px-3 text-base font-semibold text-ink tabular-nums placeholder:text-ink-muted", problem ? "border-danger" : "border-line-strong")}
        onBlur={(event) => {
          const text = event.target.value.trim();
          if (text === written) return setProblem(null);
          const typed = text === "" ? null : readMeters(text.replace(/%$/, ""));
          if (text !== "" && typed === null) return setProblem("Indiquez un nombre.");
          const next = typeRule(requirements, field, typed, crypto.randomUUID());
          if (typeof next === "string") return setProblem(next);
          setProblem(null);
          onChange(next);
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
      {problem && (
        <span id={errorId} role="alert" className="mt-1 block font-medium text-danger">
          {problem}
        </span>
      )}
    </label>
  );
}
