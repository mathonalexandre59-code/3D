"use client";

import { FileText, TextSearch, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { readBrief, type BriefReading, type Found } from "@/domain/brief";
import { plural } from "@/domain/program";
import { PlanError, readPdfText } from "../documents/plan-file";
import { ReadingList, keepAll, type Kept } from "../requirements/reading-list";
import type { PendingPlan } from "./new-project";

const usable = (found: Found) => found.kind !== "drop";

export interface ReadingChoice {
  reading: BriefReading;
  kept: Kept;
  source: { kind: "brief" | "document"; label: string };
}

/** « Lire mes consignes » : ce qui est écrit dans le brief ou dans le PDF choisi remplit le formulaire, après validation. */
export function ReadingPanel({ brief, plan, onKeep }: { brief: string; plan: PendingPlan | null; onKeep: (choice: ReadingChoice) => void }) {
  const [choice, setChoice] = useState<ReadingChoice | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "warning"; text: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const pdf = plan?.document.format === "pdf" ? plan : null;

  const show = (reading: BriefReading, source: ReadingChoice["source"]) => {
    if (reading.readings.length === 0 && !reading.unread.some((u) => u.looksImportant)) {
      return setMessage({ tone: "warning", text: "Aucune consigne reconnue. Écrivez-les simplement, par exemple « 10 T2 et 20 T3 en R+3, terrain de 2 500 m², 30 % d'espaces verts »." });
    }
    setMessage(null);
    setChoice({ reading, source, kept: keepAll(reading, usable) });
  };
  const readPdf = async ({ document, file }: PendingPlan) => {
    setMessage(null);
    setProgress(0);
    try {
      const pages = await readPdfText(file, setProgress);
      if (pages.length === 0) setMessage({ tone: "warning", text: "Ce PDF ne contient pas de texte : c'est sans doute un dessin ou un document scanné. Recopiez les consignes utiles dans le brief." });
      else show(readBrief(pages, { source: { kind: "document", label: document.name } }), { kind: "document", label: document.name });
    } catch (cause) {
      setMessage({ tone: "warning", text: cause instanceof PlanError ? cause.message : "Ce PDF n'a pas pu être lu." });
    } finally {
      setProgress(null);
    }
  };

  if (choice) {
    const count = choice.kept.readings.size + choice.kept.notes.size;
    return (
      <section aria-label="Consignes lues" className="space-y-4 rounded-xl border border-line-strong bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold">{choice.source.kind === "document" ? `Lu dans « ${choice.source.label} »` : "Lu dans votre brief"}</h3>
          <button type="button" aria-label="Fermer sans rien reprendre" onClick={() => setChoice(null)} className="-m-1 rounded p-1 text-ink-muted hover:text-ink">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <ReadingList reading={choice.reading} kept={choice.kept} usable={usable} onChange={(kept) => setChoice({ ...choice, kept })} />
        <Button
          disabled={count === 0}
          onClick={() => {
            onKeep(choice);
            setChoice(null);
            setMessage({ tone: "info", text: `${plural(count, "information reprise", "informations reprises")} dans le formulaire. Vérifiez-les aux étapes suivantes : chaque modification leur sera ensuite comparée.` });
          }}
        >
          {count === 0 ? "Cochez au moins une ligne" : `Remplir le formulaire avec ${plural(count, "ligne")}`}
        </Button>
      </section>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 empty:hidden">
        {brief.trim() !== "" && (
          <Button variant="secondary" disabled={progress !== null} onClick={() => show(readBrief(brief, { source: { kind: "brief" } }), { kind: "brief", label: "Brief de départ" })}>
            <TextSearch className="size-4" aria-hidden />
            Lire mes consignes
          </Button>
        )}
        {pdf && (
          <Button variant="secondary" disabled={progress !== null} onClick={() => void readPdf(pdf)}>
            <FileText className="size-4" aria-hidden />
            {progress === null ? "Lire le texte du PDF" : `Lecture : ${Math.round(progress * 100)} %`}
          </Button>
        )}
      </div>
      {message && (
        <div role="status">
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      )}
    </div>
  );
}
