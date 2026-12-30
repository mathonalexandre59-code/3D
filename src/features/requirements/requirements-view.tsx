"use client";

import { clsx } from "clsx";
import { Lock, Pencil, Plus, Save, TextSearch, Trash2, Undo2, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { COMPARED_FORMATS, compareAll, isDifferent } from "@/domain/changes";
import { plural, type Program } from "@/domain/program";
import {
  checkRequirements,
  describeRequirement,
  describeSource,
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
export function RequirementsView({ ground, scenarioName, lockedTotalUnits, otherScenarios, sharedByDefault, documents, latitude, busy, error, loadStart, onSave, onUnlock, onOpenSite, onClose }: {
  ground: GroundDraft;
  scenarioName: string;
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
  onClose: () => void;
}) {
  const [adding, setAdding] = useState<"form" | "text" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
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
    ["écart", broken.length, broken.some((c) => c.requirement.level === "required") ? "text-danger" : "text-[#b7791f]"],
    ["à vérifier", checks.filter((c) => c.state === "unknown").length, "text-ink-muted"],
  ];

  return (
    <section aria-label="Consignes" className="flex h-full flex-col bg-surface">
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1.5 pr-2 pl-5">
        <h2 className="font-display text-base font-semibold">Consignes</h2>
        <p className="hidden text-sm text-ink-soft md:block">{scenarioName}</p>
        <div className="ml-auto flex items-center gap-1">
          {ground.dirty && (
            <>
              <button
                type="button"
                aria-label="Annuler le dernier geste"
                title="Annuler le dernier geste"
                disabled={!ground.canUndo}
                onClick={ground.undo}
                className="grid size-8 place-items-center rounded-lg text-navy hover:bg-tint disabled:text-line-strong"
              >
                <Undo2 className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessage(null);
                  ground.discard();
                }}
                className="h-8 rounded-lg px-2.5 text-sm font-semibold text-ink-soft hover:bg-canvas"
              >
                Abandonner
              </button>
            </>
          )}
          <button type="button" onClick={onClose} className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-navy hover:bg-tint">
            <X className="size-4" aria-hidden />
            Voir la maquette
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-8 px-5 py-6">
          <div>
            <p className="max-w-2xl text-sm leading-relaxed text-ink-soft">
              Ce que le projet doit respecter, du départ à la dernière modification. Une consigne <strong className="font-semibold text-ink">obligatoire</strong> bloque toute demande qui ne la respecterait plus ; un <strong className="font-semibold text-ink">souhait</strong> laisse faire et signale l&apos;écart.
            </p>
            {checks.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Bilan">
                {counts.filter(([, n]) => n > 0).map(([label, n, color]) => (
                  <li key={label} className={clsx("font-semibold", color)}>
                    {label === "à vérifier" ? `${n} à vérifier` : plural(n, label)}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error && <Notice tone="error">{error}</Notice>}
          {message && <Notice>{message}</Notice>}

          {checks.length === 0 && lockedTotalUnits === null && (
            <div className="rounded-xl border border-dashed border-line-strong px-5 py-6 text-center">
              <p className="font-semibold">Aucune consigne pour l&apos;instant</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">Ajoutez vos règles une par une, ou faites lire un brief, un règlement ou un cahier des charges.</p>
            </div>
          )}

          {GROUPS.map(([family, title]) => {
            const list = checks.filter((c) => (c.requirement.id === "inside" ? family === "planning" : subjectInfo(c.requirement.subject).family === family));
            const locked = family === "program" ? lockedTotalUnits : null;
            if (list.length === 0 && locked === null) return null;
            return (
              <section key={family} aria-label={title}>
                <h3 className="mb-2 text-sm font-semibold">{title}</h3>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {locked !== null && (
                    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                      <Lock className="size-4 shrink-0 text-ink-muted" aria-hidden />
                      <span className="min-w-0 flex-1 font-medium">Total fixé à {plural(locked, "logement")}</span>
                      <button type="button" disabled={busy} onClick={onUnlock} className="font-semibold text-navy underline-offset-4 hover:underline disabled:opacity-50">
                        Libérer
                      </button>
                    </li>
                  )}
                  {list.map((check) =>
                    editing === check.requirement.id ? (
                      <li key={check.requirement.id} className="p-3">
                        <RequirementForm initial={check.requirement} onSave={put} onCancel={() => setEditing(null)} />
                      </li>
                    ) : (
                      <Row
                        key={check.requirement.id}
                        check={check}
                        onLevel={(level) => change(requirements.map((r) => (r.id === check.requirement.id ? { ...r, level } : r)))}
                        onEdit={() => setEditing(check.requirement.id)}
                        onDelete={() => change(requirements.filter((r) => r.id !== check.requirement.id))}
                        onOpenSite={onOpenSite}
                      />
                    ),
                  )}
                </ul>
              </section>
            );
          })}

          <section aria-label="Ajouter des consignes">
            {adding === null && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setAdding("form")}>
                  <Plus className="size-4" aria-hidden />
                  Ajouter une consigne
                </Button>
                <Button variant="secondary" onClick={() => setAdding("text")}>
                  <TextSearch className="size-4" aria-hidden />
                  Lire un texte ou un PDF
                </Button>
              </div>
            )}
            {adding === "form" && <RequirementForm initial={null} onSave={put} onCancel={() => setAdding(null)} />}
            {adding === "text" && (
              <div className="rounded-xl border border-line-strong p-4">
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
              </div>
            )}
          </section>

          <SinceStart program={ground.program} load={loadStart} />

          <p className="text-xs leading-relaxed text-ink-muted">
            Contrôle informatique des informations saisies. Il ne vaut ni conformité au PLU, ni avis d&apos;un architecte, d&apos;un géomètre ou du service d&apos;urbanisme.
          </p>
        </div>
      </div>

      {ground.dirty && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-surface px-5 py-3">
          <p className="text-sm font-medium">Modifications non enregistrées</p>
          {otherScenarios > 0 && ground.rulesChanged && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={shared} onChange={(event) => setToAll(event.target.checked)} className="size-4 accent-navy" />
              Appliquer les consignes aux {otherScenarios + 1} scénarios
            </label>
          )}
          <Button className="ml-auto" disabled={busy} onClick={() => onSave(shared && otherScenarios > 0 && ground.rulesChanged)}>
            <Save className="size-4" aria-hidden />
            {busy ? "Enregistrement…" : "Enregistrer les consignes"}
          </Button>
        </div>
      )}
    </section>
  );
}

function Row({ check, onLevel, onEdit, onDelete, onOpenSite }: {
  check: RequirementCheck;
  onLevel: (level: Requirement["level"]) => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenSite: () => void;
}) {
  const { requirement, label, expected, actual, state } = check;
  const { source } = requirement;
  const isNote = requirement.subject === "note";
  const isOwn = requirement.id === "inside";
  const name = describeRequirement(requirement);
  const needsSite = state === "unknown" && !isNote && actual === "Renseignez le terrain";
  return (
    <li className="grid grid-cols-[1.25rem_1fr_auto] gap-x-3 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,14rem)_auto]">
      <StateIcon check={check} className="mt-0.5" />
      <div className="min-w-0">
        <p className="font-medium">{isNote && !isOwn ? expected : label}</p>
        {!(isNote && !isOwn) && <p className="text-ink-soft">{expected.charAt(0).toLocaleUpperCase("fr") + expected.slice(1)}</p>}
        <p className="mt-0.5 text-xs text-ink-muted" title={source.quote || undefined}>
          {isOwn ? "Toujours vérifié" : describeSource(source)}
          {source.quote && !isNote && <span className="line-clamp-2">« {source.quote} »</span>}
        </p>
      </div>
      <div className="col-span-2 col-start-2 flex flex-wrap items-baseline gap-x-2 sm:col-span-1 sm:col-start-auto sm:block sm:text-right">
        {needsSite ? (
          <button type="button" onClick={onOpenSite} className="font-semibold text-navy underline-offset-4 hover:underline">
            Renseigner le terrain
          </button>
        ) : (
          <>
            <p className={clsx("tabular-nums", state === "broken" ? "font-semibold" : "text-ink-soft")}>
              {!(isNote && !isOwn) && <span className="sm:hidden">Projet : </span>}
              {isNote && !isOwn ? "" : actual}
            </p>
            <p className={clsx("text-xs", stateOf(check).className)} aria-hidden>
              {stateOf(check).label}
            </p>
          </>
        )}
      </div>
      <div className="col-span-2 col-start-2 flex items-start gap-1 sm:col-span-1 sm:col-start-4 sm:row-start-1">
        {!isOwn && (
          <>
            {!isNote && (
              <select
                aria-label={`Importance : ${name}`}
                value={requirement.level}
                onChange={(event) => onLevel(event.target.value as Requirement["level"])}
                className="h-8 rounded-lg border border-line bg-surface px-1.5 text-xs font-medium"
              >
                <option value="required">Obligatoire</option>
                <option value="wish">Souhait</option>
              </select>
            )}
            <IconButton label={`Modifier : ${name}`} onClick={onEdit}>
              <Pencil className="size-3.5" aria-hidden />
            </IconButton>
            <IconButton label={`Retirer : ${name}`} onClick={onDelete}>
              <Trash2 className="size-3.5" aria-hidden />
            </IconButton>
          </>
        )}
      </div>
    </li>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label.split(" : ")[0]} onClick={onClick} className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-canvas hover:text-ink">
      {children}
    </button>
  );
}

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
    <section aria-label="Depuis le départ">
      <h3 className="mb-2 text-sm font-semibold">Depuis le départ</h3>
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
    </section>
  );
}
