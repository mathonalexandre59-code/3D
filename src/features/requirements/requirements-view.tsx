"use client";

import { clsx } from "clsx";
import { ChevronDown, Lock, Plus, TextSearch, X } from "lucide-react";
import { useDeferredValue, useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Notice } from "@/components/ui/notice";
import { SaveBar } from "@/components/ui/save-bar";
import { Screen } from "@/components/ui/screen";
import { COMPARED_FORMATS, compareAll, isDifferent } from "@/domain/changes";
import { plural, type Program } from "@/domain/program";
import {
  checkRequirements,
  describeSource,
  isBuiltIn,
  measureProgram,
  requirementKey,
  subjectInfo,
  type Requirement,
  type RequirementCheck,
} from "@/domain/requirements";
import type { Documents } from "../documents/use-documents";
import type { GroundDraft } from "../site/use-ground";
import { BriefReader } from "./brief-reader";
import { StateIcon, stateOf } from "./check-row";
import { RequirementForm } from "./requirement-form";

const GROUPS = [
  ["program", "Programme"],
  ["planning", "Urbanisme et implantation"],
  ["note", "À vérifier par vous"],
] as const;

/**
 * Les consignes du scénario : ce que l'on s'est fixé au départ, et ce que chaque modification doit
 * respecter ensuite. Les écarts sont mesurés sur le programme affiché, brouillon compris.
 */
export function RequirementsView({ ground, lockedTotalUnits, otherScenarios, sharedByDefault, documents, latitude, busy, error, loadStart, onSave, onUnlock, onOpenSite }: {
  ground: GroundDraft;
  lockedTotalUnits: number | null;
  /** Le nombre d'autres scénarios, à qui l'on peut donner les mêmes consignes. */
  otherScenarios: number;
  /** Vrai si tous les scénarios ont aujourd'hui les mêmes consignes : on propose alors de continuer. */
  sharedByDefault: boolean;
  documents: Documents;
  latitude: number | null;
  busy: boolean;
  error: string | null;
  /** Le programme de la première version. `null` si l'on y est encore, ou s'il ne peut pas être lu. */
  loadStart: () => Promise<{ number: number; program: Program } | null>;
  onSave: (toAll: boolean) => void;
  onUnlock: () => void;
  onOpenSite: () => void;
}) {
  const [adding, setAdding] = useState<"form" | "text" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [toAll, setToAll] = useState<boolean | null>(null);
  const shared = toAll ?? sharedByDefault;
  const shown = useDeferredValue(ground.program);
  const checks = useMemo(() => checkRequirements(measureProgram(shown)), [shown]);
  const { requirements } = ground;
  const change = (next: Requirement[]) => {
    setMessage(null);
    ground.change({ requirements: next });
  };
  const put = (requirement: Requirement) => {
    // Une seule consigne par sujet : la nouvelle remplace l'ancienne.
    const others = requirements.filter((r) => r.id === requirement.id || requirementKey(r) !== requirementKey(requirement));
    change(others.some((r) => r.id === requirement.id) ? others.map((r) => (r.id === requirement.id ? requirement : r)) : [...others, requirement]);
    setAdding(null);
    setEditing(null);
  };
  const broken = checks.filter((c) => c.state === "broken");
  const counts: [string, number, string][] = [
    ["respectée", checks.filter((c) => c.state === "met").length, "text-good"],
    ["écart", broken.length, broken.some((c) => c.requirement.level === "required") ? "text-danger" : "text-[#8a5a12]"],
    ["à vérifier", checks.filter((c) => c.state === "unknown").length, "text-ink-muted"],
  ];
  const isEmpty = checks.length === 0 && lockedTotalUnits === null;
  const buttons = (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => setAdding("text")}>
        <TextSearch className="size-4" aria-hidden />
        Lire un texte ou un PDF
      </Button>
      <Button onClick={() => setAdding("form")}>
        <Plus className="size-4" aria-hidden />
        Ajouter une consigne
      </Button>
    </div>
  );
  const asksScope = otherScenarios > 0 && ground.rulesChanged;

  return (
    <Screen
      narrow
      title="Consignes"
      lead="Ce que le projet doit respecter, vérifié à chaque modification."
      actions={!isEmpty && adding === null && buttons}
      footer={
        (ground.dirty || error) && (
          <SaveBar
            message={error ?? "Consignes modifiées"}
            isError={error !== null}
            busy={busy}
            canUndo={ground.canUndo}
            onUndo={ground.dirty ? ground.undo : undefined}
            onDiscard={
              ground.dirty
                ? () => {
                    setMessage(null);
                    ground.discard();
                  }
                : undefined
            }
            onSave={ground.dirty ? () => onSave(shared && asksScope) : undefined}
          >
            {ground.dirty && asksScope && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={shared} onChange={(event) => setToAll(event.target.checked)} className="size-4 accent-navy" />
                Pour les {otherScenarios + 1} scénarios
              </label>
            )}
          </SaveBar>
        )
      }
    >
      <div className="max-w-3xl space-y-7">
        {message && <Notice>{message}</Notice>}
        {adding === "form" && <RequirementForm initial={null} onSave={put} onCancel={() => setAdding(null)} />}
        {adding === "text" && (
          <section aria-label="Lire un texte ou un PDF" className="rounded-xl border border-line-strong p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="font-semibold">Lire un texte ou un PDF</h3>
              <button type="button" aria-label="Fermer la lecture" onClick={() => setAdding(null)} className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink">
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <BriefReader
              ground={ground}
              documents={documents}
              latitude={latitude}
              onDone={(text) => {
                setAdding(null);
                setMessage(text);
              }}
            />
          </section>
        )}

        {isEmpty && adding === null && (
          <div className="flex flex-col items-center rounded-xl border border-dashed border-line-strong px-6 py-14 text-center">
            <p className="font-semibold">Aucune consigne pour l&apos;instant</p>
            <p className="mt-1 mb-5 max-w-md text-sm text-ink-soft">Ajoutez vos règles une par une, ou faites lire un brief, un règlement ou un cahier des charges.</p>
            {buttons}
          </div>
        )}

        {checks.length > 0 && (
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Bilan">
            {counts.filter(([, n]) => n > 0).map(([label, n, color]) => (
              <li key={label} className={clsx("font-semibold", color)}>
                {label === "à vérifier" ? `${n} à vérifier` : plural(n, label)}
              </li>
            ))}
          </ul>
        )}

        {GROUPS.map(([family, title]) => {
          const list = checks
            .filter((c) => (isBuiltIn(c.requirement) ? family === "planning" : subjectInfo(c.requirement.subject).family === family))
            // Les écarts d'abord : c'est ce que l'on vient chercher.
            .sort((a, b) => Number(b.state === "broken") - Number(a.state === "broken"));
          const locked = family === "program" ? lockedTotalUnits : null;
          if (list.length === 0 && locked === null) return null;
          return (
            <section key={family} aria-label={title}>
              <h3 className="mb-1.5 text-sm font-semibold text-ink-muted">{title}</h3>
              <ul className="divide-y divide-line border-y border-line">
                {locked !== null && (
                  <li className="flex items-center gap-x-3 py-3 text-sm">
                    <Lock className="size-4 shrink-0 text-ink-muted" aria-hidden />
                    <span className="min-w-0 flex-1 font-medium">Total fixé à {plural(locked, "logement")}</span>
                    <button type="button" disabled={busy} onClick={onUnlock} className="font-semibold text-navy underline-offset-4 hover:underline disabled:opacity-50">
                      Libérer
                    </button>
                  </li>
                )}
                {list.map((check) => {
                  const { id } = check.requirement;
                  return editing === id ? (
                    <li key={id} className="py-3">
                      <RequirementForm initial={check.requirement} onSave={put} onCancel={() => setEditing(null)} />
                    </li>
                  ) : (
                    <Row
                      key={id}
                      check={check}
                      isOpen={openRow === id}
                      onToggle={() => setOpenRow(openRow === id ? null : id)}
                      onLevel={(level) => change(requirements.map((r) => (r.id === id ? { ...r, level } : r)))}
                      onEdit={() => setEditing(id)}
                      onDelete={() => change(requirements.filter((r) => r.id !== id))}
                      onOpenSite={onOpenSite}
                    />
                  );
                })}
              </ul>
            </section>
          );
        })}

        <SinceStart program={ground.program} load={loadStart} />

        <p className="text-xs leading-relaxed text-ink-muted">
          Contrôle informatique des informations saisies. Il ne vaut ni conformité au PLU, ni avis d&apos;un architecte, d&apos;un géomètre ou du service d&apos;urbanisme.
        </p>
      </div>
    </Screen>
  );
}

const LEVELS = [
  ["required", "Obligatoire"],
  ["wish", "Souhait"],
] as const;

/** Une consigne sur une ligne : son état, sa règle, ce que fait le projet. Sa source et ses réglages s'ouvrent au clic. */
function Row({ check, isOpen, onToggle, onLevel, onEdit, onDelete, onOpenSite }: {
  check: RequirementCheck;
  isOpen: boolean;
  onToggle: () => void;
  onLevel: (level: Requirement["level"]) => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenSite: () => void;
}) {
  const detailId = useId();
  const { requirement, label, expected, actual, state } = check;
  const { source } = requirement;
  const isOwn = isBuiltIn(requirement);
  const isNote = requirement.subject === "note" && !isOwn;
  const needsSite = state === "unknown" && requirement.subject !== "note" && actual === "Renseignez le terrain";
  const link = "font-semibold text-navy underline-offset-4 hover:underline";
  return (
    <li>
      <button type="button" aria-expanded={isOpen} aria-controls={detailId} onClick={onToggle} className="group grid w-full grid-cols-[1.25rem_minmax(0,1fr)_auto_1rem] items-center gap-x-3 py-3 text-left text-sm">
        <StateIcon check={check} />
        <span className="min-w-0">
          <span className="font-medium group-hover:text-navy">{isNote ? expected : label}</span>
          {!isNote && <span className="text-ink-muted"> {expected}</span>}
          {!isOwn && !isNote && requirement.level === "wish" && <Tag>{source.kind === "assumption" ? "Hypothèse" : "Souhait"}</Tag>}
        </span>
        <span className={clsx("text-right tabular-nums", state === "broken" ? clsx("font-semibold", stateOf(check).className) : "text-ink-soft")}>{isNote ? "" : needsSite ? "Terrain à renseigner" : actual}</span>
        <ChevronDown className={clsx("size-4 text-ink-muted transition-transform", isOpen && "rotate-180")} aria-hidden />
      </button>
      <div id={detailId} hidden={!isOpen} className="space-y-3 pb-4 pl-8 text-sm">
        <p className="text-ink-soft">
          {isOwn ? "Toujours vérifié par l'application." : describeSource(source)}
          {source.quote && !isNote && <span className="mt-1 block border-l-2 border-line pl-3">« {source.quote} »</span>}
        </p>
        {!isOwn && !isNote && (
          <p className="text-xs text-ink-muted">{requirement.level === "required" ? "Obligatoire : une demande qui ne la respecte plus est refusée." : "Souhait : l'écart est signalé, sans rien bloquer."}</p>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {!isOwn && !isNote && (
            <div role="radiogroup" aria-label="Importance" className="flex rounded-lg bg-canvas p-0.5">
              {LEVELS.map(([level, name]) => (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={requirement.level === level}
                  onClick={() => onLevel(level)}
                  className="h-7 rounded-md px-3 text-xs font-semibold text-ink-soft aria-checked:bg-surface aria-checked:text-navy aria-checked:shadow-sm"
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {!isOwn && (
            <>
              <button type="button" onClick={onEdit} className={link}>
                Modifier
              </button>
              <button type="button" onClick={onDelete} className="font-semibold text-danger underline-offset-4 hover:underline">
                Retirer
              </button>
            </>
          )}
          {(needsSite || isOwn) && (
            <button type="button" onClick={onOpenSite} className={link}>
              {needsSite ? "Renseigner le terrain" : "Voir le terrain"}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

const Tag = ({ children }: { children: string }) => <span className="ml-2 inline-block rounded-md bg-canvas px-1.5 py-0.5 text-xs font-medium text-ink-soft">{children}</span>;

/** Ce qui a changé entre la première version du scénario et le programme affiché. */
function SinceStart({ program, load }: { program: Program; load: () => Promise<{ number: number; program: Program } | null> }) {
  const [start, setStart] = useState<Awaited<ReturnType<typeof load>>>(null);
  useEffect(() => {
    let isCurrent = true;
    void load().then((found) => isCurrent && setStart(found), () => isCurrent && setStart(null));
    return () => {
      isCurrent = false;
    };
  }, [load]);
  const rows = useMemo(() => (start ? compareAll([start.program, program]).filter((r) => isDifferent(r) && !/^(?:floor|area)-/.test(r.key)) : []), [start, program]);
  if (!start || rows.length === 0) return null;
  const write = (value: number | null, unit: (typeof rows)[number]["unit"]) => (value === null ? "–" : COMPARED_FORMATS[unit](value));
  return (
    <Disclosure flush title="Depuis le départ" value={plural(rows.length, "changement")}>
      <table className="w-full max-w-xl text-sm tabular-nums">
        <thead className="text-xs text-ink-muted">
          <tr>
            <th scope="col" className="py-1.5 text-left font-medium">Donnée</th>
            <th scope="col" className="py-1.5 text-right font-medium">Version {start.number}</th>
            <th scope="col" className="py-1.5 text-right font-medium">Aujourd&apos;hui</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, unit, values: [before, after] }) => (
            <tr key={key} className="border-t border-line">
              <th scope="row" className="py-1.5 text-left font-normal">{label}</th>
              <td className="text-right text-ink-soft">{write(before, unit)}</td>
              <td className="text-right font-semibold">{write(after, unit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Disclosure>
  );
}
