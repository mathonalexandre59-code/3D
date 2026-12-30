"use client";

import { FileText, TextSearch } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { goalsFrom, noteFrom, readBrief, siteFrom, type BriefReading, type Found } from "@/domain/brief";
import type { ProjectDocument } from "@/domain/documents";
import { plural } from "@/domain/program";
import { MAX_REQUIREMENTS, mergeRequirements, type Source } from "@/domain/requirements";
import { PlanError, readPdfText } from "../documents/plan-file";
import type { Documents } from "../documents/use-documents";
import type { GroundDraft } from "../site/use-ground";
import { ReadingList, keepAll, type Kept } from "./reading-list";

const UNUSABLE: Found["kind"][] = ["price", "budget", "place", "study", "drop"];
const usable = (found: Found) => !UNUSABLE.includes(found.kind);

interface Result {
  reading: BriefReading;
  kept: Kept;
  source: Pick<Source, "kind" | "label">;
}

/** Tire des consignes d'un texte collé ou d'un PDF du projet. Rien n'est ajouté sans être coché. */
export function BriefReader({ ground, documents, latitude, onDone }: { ground: GroundDraft; documents: Documents; latitude: number | null; onDone: (message: string | null) => void }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [label, setLabel] = useState("");
  const [date, setDate] = useState("");
  const [progress, setProgress] = useState<{ name: string; value: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pdfs = documents.documents.filter((d) => d.format === "pdf");

  const show = (reading: BriefReading, source: Result["source"]) => {
    if (reading.readings.length === 0 && !reading.unread.some((u) => u.looksImportant)) {
      return setProblem("Aucune consigne reconnue dans ce texte. Écrivez-les une par ligne, par exemple « Hauteur maximale 12 m ».");
    }
    setLabel(source.label);
    setResult({ reading, source, kept: keepAll(reading, usable) });
  };
  const readDocument = async (document: ProjectDocument) => {
    setProblem(null);
    setProgress({ name: document.name, value: 0 });
    try {
      const file = await documents.load(document, new AbortController().signal, () => {});
      const pages = await readPdfText(file, (value) => setProgress({ name: document.name, value }));
      if (pages.length === 0) setProblem("Ce PDF ne contient pas de texte : c'est sans doute un document scanné. Recopiez les consignes utiles dans le cadre ci-dessus.");
      else show(readBrief(pages, { source: { kind: "document", label: document.name } }), { kind: "document", label: document.name });
    } catch (cause) {
      setProblem(cause instanceof PlanError ? cause.message : "Le document n'a pas pu être lu. Vérifiez votre réseau, puis réessayez.");
    } finally {
      setProgress(null);
    }
  };
  const add = ({ reading, kept, source: { kind } }: Result) => {
    const base = { kind, label: label.trim(), date: date || null };
    const chosen = reading.readings.filter((_, i) => kept.readings.has(i));
    const added = chosen.flatMap(({ found, quote, page }) => {
      const source: Source = { ...base, quote, page };
      return found.kind === "requirement" ? [{ ...found.requirement, source }] : goalsFrom(found, source);
    });
    const notes = reading.unread.filter((_, i) => kept.notes.has(i)).map((u) => noteFrom(u, base));
    const requirements = mergeRequirements(ground.requirements, [...added, ...notes]);
    if (requirements.length > MAX_REQUIREMENTS) return setProblem(`Un projet est limité à ${MAX_REQUIREMENTS} consignes : décochez-en quelques-unes.`);
    const { site, notes: siteNotes } = siteFrom(chosen.map((r) => r.found), ground.site, requirements, latitude);
    ground.change({ requirements, site });
    const changed = site !== ground.site ? " Le terrain a été mis à jour." : "";
    onDone([`${plural(added.length + notes.length, "consigne reprise", "consignes reprises")}.${changed} Vérifiez, puis enregistrez.`, ...siteNotes].join(" "));
  };

  if (result) {
    const count = result.kept.readings.size + result.kept.notes.size;
    return (
      <div className="space-y-4">
        <ReadingList reading={result.reading} kept={result.kept} usable={usable} existing={ground.requirements} onChange={(kept) => setResult({ ...result, kept })} />
        <div className="flex flex-wrap gap-3">
          <label className="text-xs font-medium text-ink-soft">
            Source de ces consignes
            <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={200} placeholder="PLU de Lille, zone UB" className="mt-1 block h-9 w-72 max-w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink placeholder:text-ink-muted" />
          </label>
          <label className="text-xs font-medium text-ink-soft">
            Texte daté du
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-1 block h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink" />
          </label>
        </div>
        {problem && <Notice tone="error">{problem}</Notice>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={count === 0} onClick={() => add(result)}>
            {count === 0 ? "Cochez au moins une ligne" : `Reprendre ${plural(count, "ligne cochée", "lignes cochées")}`}
          </Button>
          <Button variant="secondary" onClick={() => setResult(null)}>
            Lire un autre texte
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div>
        <TextArea
          aria-label="Texte à lire"
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={"Collez un brief, un cahier des charges ou un extrait de règlement.\nExemple : hauteur maximale 12 m, retrait de 5 m sur rue, 30 % d'espaces verts, 1 place par logement."}
        />
        <Button
          className="mt-2"
          disabled={text.trim() === ""}
          onClick={() => {
            setProblem(null);
            show(readBrief(text, { source: { kind: "brief" } }), { kind: "brief", label: "" });
          }}
        >
          <TextSearch className="size-4" aria-hidden />
          Lire ce texte
        </Button>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium">Ou lire un PDF du projet</p>
        {pdfs.length === 0 ? (
          <p className="text-sm text-ink-muted">Importez d&apos;abord un PDF dans l&apos;onglet « Plans » : règlement, cahier des charges, note de cadrage…</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {pdfs.map((document) => (
              <li key={document.id}>
                <Button variant="secondary" className="max-w-xs" disabled={progress !== null} onClick={() => void readDocument(document)}>
                  <FileText className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{document.name}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {progress && (
          <p role="status" className="mt-2 text-sm text-ink-soft">
            Lecture de « {progress.name} » : {Math.round(progress.value * 100)} %
          </p>
        )}
      </div>
      {problem && <Notice tone="warning">{problem}</Notice>}
      <p className="text-xs text-ink-muted">La lecture se fait dans votre navigateur, sans IA et sans coût. Seuls les mots sont lus : aucune dimension n&apos;est déduite d&apos;un dessin.</p>
    </div>
  );
}
