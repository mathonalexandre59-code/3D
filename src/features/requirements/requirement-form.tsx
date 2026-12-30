"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { readMeters } from "@/components/ui/meters-input";
import { TYPOLOGIES, formatNumber } from "@/domain/program";
import { SUBJECT_NAMES, requirementProblem, subjectInfo, type Requirement, type Subject } from "@/domain/requirements";

const FAMILIES = [
  ["planning", "Urbanisme"],
  ["program", "Programme"],
  ["note", "Autre"],
] as const;
const UNITS = { count: "", percent: "%", area: "m²", meters: "m", floors: "niveaux", ratio: "" } as const;
const SENSES = [
  ["max", "au plus"],
  ["min", "au moins"],
  ["between", "entre"],
  ["exact", "exactement"],
] as const;
type Sense = (typeof SENSES)[number][0];

const field = "h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink";
/** Le sens le plus courant de chaque règle. */
const usualSense = (subject: Subject): Sense =>
  ["green_share", "street_setback", "boundary_setback", "boundary_height", "building_gap", "parking_per_unit", "parking_spaces"].includes(subject) ? "min" : "max";
const senseOf = ({ min, max }: Pick<Requirement, "min" | "max">): Sense => (min !== null && max !== null ? (min === max ? "exact" : "between") : min !== null ? "min" : "max");
const labelOf = (subject: Subject) => (subject === "note" ? "Consigne libre, à vérifier par vous" : subjectInfo(subject).label.replace("{type}", "chaque type").replace("Emprise au sol", subjectInfo(subject).unit === "area" ? "Emprise au sol (m²)" : "Emprise au sol (%)"));

/** Ajouter une consigne, ou en corriger une. */
export function RequirementForm({ initial, onSave, onCancel }: { initial: Requirement | null; onSave: (requirement: Requirement) => void; onCancel: () => void }) {
  const id = useId();
  const [subject, setSubject] = useState<Subject>(initial?.subject ?? "height");
  const [typology, setTypology] = useState(initial?.typology ?? "T3");
  const [sense, setSense] = useState<Sense>(initial ? senseOf(initial) : usualSense("height"));
  const [low, setLow] = useState(initial?.min != null ? formatNumber(initial.min) : "");
  const [high, setHigh] = useState(initial?.max != null ? formatNumber(initial.max) : "");
  const [text, setText] = useState(initial?.text ?? "");
  const [level, setLevel] = useState<Requirement["level"]>(initial?.level ?? "required");
  const [label, setLabel] = useState(initial && initial.source.kind !== "assumption" ? initial.source.label : "");
  const [date, setDate] = useState(initial?.source.date ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const info = subjectInfo(subject);
  const isNote = subject === "note";

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const [min, max] = [readMeters(low), readMeters(high)];
    const bounds = isNote ? { min: null, max: null } : { max: { min: null, max }, min: { min, max: null }, between: { min, max }, exact: { min: max, max } }[sense];
    if (!isNote && (sense === "between" ? min === null || max === null : (sense === "min" ? min : max) === null)) return setProblem("Indiquez un nombre.");
    const next: Requirement = {
      id: initial?.id ?? crypto.randomUUID(),
      subject,
      typology: info.byType ? typology : null,
      ...bounds,
      text: isNote ? text.trim() : "",
      level: isNote ? "wish" : level,
      // Une hypothèse corrigée à la main n'en est plus une : c'est l'utilisateur qui la donne.
      source: {
        kind: initial && initial.source.kind !== "assumption" ? initial.source.kind : "user",
        label: label.trim(),
        quote: initial?.source.quote ?? "",
        page: initial?.source.page ?? null,
        date: date || null,
      },
    };
    const wrong = requirementProblem(next);
    if (wrong) return setProblem(wrong);
    onSave(next);
  };
  const number = (value: string, change: (value: string) => void, name: string) => (
    <input aria-label={name} value={value} onChange={(event) => change(event.target.value)} inputMode="decimal" autoComplete="off" className={`${field} w-20 tabular-nums`} />
  );

  return (
    <form onSubmit={submit} noValidate aria-label={initial ? "Modifier la consigne" : "Nouvelle consigne"} className="space-y-4 rounded-xl border border-line-strong bg-canvas p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Labelled label="Sujet">
          <select
            value={subject}
            className={`${field} max-w-full`}
            onChange={(event) => {
              const next = event.target.value as Subject;
              setSubject(next);
              setSense(usualSense(next));
              setProblem(null);
            }}
          >
            {FAMILIES.map(([family, name]) => (
              <optgroup key={family} label={name}>
                {SUBJECT_NAMES.filter((s) => subjectInfo(s).family === family).map((s) => (
                  <option key={s} value={s}>
                    {labelOf(s)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Labelled>
        {info.byType && (
          <Labelled label="Type">
            <select value={typology} onChange={(event) => setTypology(event.target.value as typeof typology)} className={field}>
              {TYPOLOGIES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Labelled>
        )}
        {!isNote && (
          <Labelled label="Valeur">
            <span className="flex items-center gap-2 text-sm">
              <select aria-label="Sens" value={sense} onChange={(event) => setSense(event.target.value as Sense)} className={field}>
                {SENSES.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
              {(sense === "min" || sense === "between") && number(low, setLow, "Minimum")}
              {sense === "between" && "et"}
              {sense !== "min" && number(high, setHigh, sense === "exact" ? "Valeur" : "Maximum")}
              {subject === "boundary_height" ? "fois la hauteur" : UNITS[info.unit]}
            </span>
          </Labelled>
        )}
      </div>
      {isNote && (
        <Labelled label="Consigne">
          <textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={400} rows={2} className="w-full rounded-lg border border-line-strong bg-surface px-2 py-1.5 text-sm" />
        </Labelled>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {!isNote && (
          <Labelled label="Si une modification ne la respecte pas">
            <select value={level} onChange={(event) => setLevel(event.target.value as Requirement["level"])} className={field}>
              <option value="required">La refuser (obligatoire)</option>
              <option value="wish">La signaler (souhait)</option>
            </select>
          </Labelled>
        )}
        <Labelled label="Source (facultatif)">
          <input id={`${id}-source`} value={label} onChange={(event) => setLabel(event.target.value)} maxLength={200} placeholder="PLU de Lille, zone UB" autoComplete="off" className={`${field} w-56 placeholder:text-ink-muted`} />
        </Labelled>
        <Labelled label="Texte daté du (facultatif)">
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={field} />
        </Labelled>
      </div>
      {problem && (
        <p role="alert" className="text-sm font-medium text-danger">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" className="h-9">{initial ? "Valider" : "Ajouter la consigne"}</Button>
        <Button variant="secondary" className="h-9" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-xs font-medium text-ink-soft">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}
