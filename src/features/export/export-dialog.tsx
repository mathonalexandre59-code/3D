"use client";

import { Download, Send, X } from "lucide-react";
import dynamic from "next/dynamic";
import { Component, useDeferredValue, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { FullScreen } from "@/components/ui/full-screen";
import { Notice } from "@/components/ui/notice";
import { formatDate } from "@/components/format-date";
import { formatArea, plural, type Program } from "@/domain/program";
import { measureProgram } from "@/domain/requirements";
import { fileName, projectSheets, unitSheet, type Section } from "@/domain/sheets";
import { useWebgl } from "../viewer3d/use-webgl";
import { createPdf } from "./pdf";
import { PICTURE, SheetView } from "./sheets";
import { loadFonts } from "./text";
import type { DocumentInfo } from "./frame";

const Picture = dynamic(() => import("../viewer3d/picture"), { ssr: false });

export interface ExportScope {
  /** Le logement à remettre. `null` : tout le projet. */
  unitId: string | null;
}

/** Le temps laissé à la maquette pour se dessiner, en millisecondes. */
const PATIENCE = 30_000;
const SECTION_LABELS: Record<Section, string> = { site: "Le terrain", floors: "Les plans des niveaux", units: "Les logements" };
/** Le nom de l'expéditeur, gardé dans ce navigateur : il est le même d'un export à l'autre. */
const AUTHOR = "archi-chat-ai:prepare-par";
const readAuthor = () => {
  try {
    return localStorage.getItem(AUTHOR) ?? "";
  } catch {
    return "";
  }
};
const keepAuthor = (author: string) => {
  try {
    localStorage.setItem(AUTHOR, author);
  } catch {
    // Navigation privée : le nom sera à retaper.
  }
};
/** Le téléphone (et certains ordinateurs) sait remettre un fichier à la messagerie. */
const canSend = () => {
  try {
    return navigator.canShare?.({ files: [new File([""], "plan.pdf", { type: "application/pdf" })] }) ?? false;
  } catch {
    return false;
  }
};

/** Sans maquette, le document garde sa place au schéma des niveaux. */
class PictureBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Le document à remettre à un client : son aperçu, ce qu'il contient, et le fichier PDF. L'aperçu et le
 * PDF sont le même dessin. Rien n'est enregistré ni envoyé : le fichier est créé dans le navigateur.
 */
export function ExportDialog({ project, program, version, start, points, leftOut, onClose }: {
  project: { name: string; city: string };
  program: Program;
  /** « Scénario A, version 3 ». */
  version: string;
  start: ExportScope;
  /** Ce qui mérite un regard avant l'envoi. */
  points: number;
  /** Ce qui est à l'écran sans être dans le programme : des changements à enregistrer, une proposition à accepter. */
  leftOut: "draft" | "proposal" | null;
  onClose: () => void;
}) {
  const measured = measureProgram(program);
  const { layout } = measured;
  const [scope, setScope] = useState<"project" | "unit">(start.unitId ? "unit" : "project");
  const [unitId, setUnitId] = useState(start.unitId ?? layout.units[0].unitId);
  const [left, setLeft] = useState<ReadonlySet<Section>>(new Set());
  const [author, setAuthor] = useState(readAuthor);
  const [today] = useState(() => formatDate(new Date().toISOString()));
  const [sends] = useState(canSend);

  const [ready, setReady] = useState(false);
  const [state, setState] = useState<{ status: "idle" | "working" | "done" | "again" } | { status: "error"; message: string }>({ status: "idle" });
  useEffect(() => {
    let isHere = true;
    loadFonts().then(
      () => isHere && setReady(true),
      () => isHere && setState({ status: "error", message: "Le document n'a pas pu être préparé. Vérifiez votre connexion, puis rouvrez cette fenêtre." }),
    );
    return () => {
      isHere = false;
    };
  }, []);

  const webgl = useWebgl();
  /** `undefined` : l'image se prépare. */
  const [taken, setTaken] = useState<string | null | undefined>(undefined);
  const picture = webgl === false ? null : taken;
  const shownSite = program.site && measured.site ? { site: program.site, measure: measured.site } : null;
  const takesPicture = scope === "project" && webgl === true && taken === undefined;
  useEffect(() => {
    if (!takesPicture) return;
    // Une carte graphique en panne ne doit pas empêcher d'exporter : le schéma des niveaux la remplace.
    const id = setTimeout(() => setTaken(null), PATIENCE);
    return () => clearTimeout(id);
  }, [takesPicture]);

  const all = projectSheets(program, layout);
  const sheets = scope === "unit" ? [unitSheet(program, layout, unitId)!] : projectSheets(program, layout, left);
  const sections = (["site", "floors", "units"] as const).map((id) => ({ id, count: all.filter((s) => s.kind === (id === "units" ? "unit" : id)).length })).filter((s) => s.count > 0);
  const label = layout.units.find((u) => u.unitId === unitId)!.label;
  // L'aperçu peut suivre la frappe avec un léger retard, jamais le fichier : il est dessiné d'après ces pages.
  const typed = useDeferredValue(author.trim());
  const shownAuthor = state.status === "working" ? author.trim() : typed;
  const info: DocumentInfo = { project: project.name, city: project.city, version, date: today, author: shownAuthor };
  const waits = !ready || (scope === "project" && picture === undefined);

  const pages = useRef<HTMLDivElement>(null);
  /** Le dernier fichier créé, tant que rien ne change : le renvoyer ne le recalcule pas. */
  const made = useRef<{ key: string; file: File } | null>(null);
  const key = JSON.stringify([scope, unitId, [...left], author.trim(), version]);
  const makeFile = async () => {
    if (made.current?.key === key) return made.current.file;
    const name = fileName(scope === "unit" ? [project.name, `logement ${label}`] : [project.name]);
    const drawings = [...pages.current!.querySelectorAll<SVGSVGElement>("svg[data-sheet]")];
    const blob = await createPdf(drawings, { title: name.replace(/\.pdf$/, ""), author: author.trim() });
    const file = new File([blob], name, { type: "application/pdf" });
    made.current = { key, file };
    return file;
  };
  const run = async (action: (file: File) => Promise<void> | void) => {
    // Les pages sont redessinées tout de suite, avec les derniers choix.
    flushSync(() => setState({ status: "working" }));
    keepAuthor(author.trim());
    try {
      // Laisse l'écran afficher « Préparation… » : le calcul occupe ensuite le navigateur.
      await new Promise((resolve) => setTimeout(resolve, 40));
      await action(await makeFile());
      setState({ status: "done" });
    } catch (error) {
      // L'utilisateur a refermé la fenêtre d'envoi de son téléphone.
      if (error instanceof DOMException && error.name === "AbortError") return setState({ status: "idle" });
      // Le fichier a mis trop de temps à se préparer : le navigateur demande un nouveau geste.
      if (error instanceof DOMException && error.name === "NotAllowedError") return setState({ status: "again" });
      setState({ status: "error", message: "Le PDF n'a pas pu être créé. Réessayez ; si cela continue, retirez des pages." });
    }
  };
  const download = () =>
    run((file) => {
      const url = URL.createObjectURL(file);
      const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
  const send = () => run((file) => navigator.share({ files: [file], title: file.name.replace(/\.pdf$/, "") }));

  const change = (act: () => void) => {
    act();
    setState({ status: "idle" });
  };
  const working = state.status === "working";

  return (
    <FullScreen label="Exporter pour un client" onClose={onClose}>
      <div className="flex h-full flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-line pr-2 pl-5">
          <h2 className="font-display text-[15px] font-bold">Exporter pour un client</h2>
          <button type="button" onClick={onClose} aria-label="Fermer l'export" className="grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-canvas">
            <X className="size-5" aria-hidden />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_21.5rem] lg:grid-rows-[minmax(0,1fr)_auto]">
          <section aria-label="Contenu du document" className="max-h-[42dvh] space-y-5 overflow-y-auto p-5 max-lg:border-b max-lg:border-line lg:col-start-2 lg:row-start-1 lg:max-h-none lg:border-l lg:border-line">
            <div role="radiogroup" aria-label="Que voulez-vous remettre ?" className="grid grid-cols-2 gap-1 rounded-lg bg-canvas p-1">
              {([["project", "Tout le projet"], ["unit", "Un logement"]] as const).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={scope === value}
                  onClick={() => change(() => setScope(value))}
                  className="h-9 rounded-md text-sm font-medium text-ink-soft aria-checked:bg-surface aria-checked:text-navy aria-checked:shadow-sm"
                >
                  {text}
                </button>
              ))}
            </div>

            {scope === "unit" ? (
              <Field id="export-unit" label="Logement">
                {(props) => (
                  <select {...props} value={unitId} onChange={(event) => change(() => setUnitId(event.target.value))} className="h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink">
                    {layout.units.map((u) => <option key={u.unitId} value={u.unitId}>{`${u.label}, ${u.typology} de ${formatArea(u.area)}`}</option>)}
                  </select>
                )}
              </Field>
            ) : (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium">Pages</legend>
                <ul className="space-y-0.5 text-sm">
                  <li className="flex justify-between py-1.5">
                    La présentation du projet <span className="text-ink-muted">1 page</span>
                  </li>
                  {sections.map(({ id, count }) => (
                    <li key={id}>
                      <label className="flex cursor-pointer items-center gap-2.5 py-1.5">
                        <input
                          type="checkbox"
                          checked={!left.has(id)}
                          onChange={(event) => change(() => setLeft(new Set(event.target.checked ? [...left].filter((s) => s !== id) : [...left, id])))}
                          className="size-4 accent-navy"
                        />
                        {SECTION_LABELS[id]}
                        <span className="ml-auto text-ink-muted">{plural(count, "page")}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}

            <Field id="export-author" label="Préparé par" optional hint="Votre nom ou votre société, en bas de chaque page.">
              {(props) => <TextInput {...props} value={author} maxLength={80} autoComplete="organization" onChange={(event) => change(() => setAuthor(event.target.value))} />}
            </Field>

            {leftOut && (
              <Notice tone="warning">
                {leftOut === "draft"
                  ? "Vos changements en cours ne sont pas enregistrés : ils n'apparaissent pas dans ce document."
                  : "La proposition affichée n'est pas encore acceptée : elle n'apparaît pas dans ce document."}
              </Notice>
            )}
            {points > 0 && (
              <Notice>
                Avant l&apos;envoi, {points > 1 ? `${points} points restent` : "un point reste"} à vérifier dans ce projet (« Bâtiment », « Voir le détail »).
              </Notice>
            )}
            <p className="text-xs leading-relaxed text-ink-muted">
              Le prix, le budget et vos échanges avec l&apos;assistant n&apos;y figurent jamais. Le PDF est créé sur votre appareil : c&apos;est vous qui l&apos;envoyez.
            </p>
          </section>

          <div ref={pages} role="region" aria-label="Aperçu du document" tabIndex={0} className="min-h-0 overflow-y-auto bg-canvas p-4 sm:p-6 lg:row-span-2">
            {ready ? (
              <div className="mx-auto max-w-4xl space-y-5">
                {sheets.map((sheet, i) => (
                  <div key={sheet.kind === "unit" ? sheet.example.unitId : `${sheet.kind}-${i}`} className="overflow-hidden rounded-sm shadow-float">
                    <SheetView sheet={sheet} measured={measured} info={info} isAlone={scope === "unit"} number={i + 1} total={sheets.length} picture={picture ?? null} />
                  </div>
                ))}
              </div>
            ) : (
              state.status !== "error" && <p className="grid h-full place-items-center text-sm text-ink-muted">Préparation du document…</p>
            )}
          </div>

          <div className="space-y-2.5 border-t border-line p-5 lg:col-start-2 lg:row-start-2 lg:border-l">
            {state.status === "error" && <Notice tone="error">{state.message}</Notice>}
            <p role="status" className="text-sm text-ink-soft empty:hidden">
              {state.status === "done" ? "Le PDF est prêt." : state.status === "again" ? "Le PDF est prêt : touchez encore « Envoyer »." : ""}
            </p>
            <div className="flex gap-2.5 lg:flex-col">
              <Button onClick={() => void download()} disabled={waits || working} className="max-lg:flex-1">
                <Download className="size-4" aria-hidden />
                {working || waits ? "Préparation…" : "Télécharger le PDF"}
              </Button>
              {sends && (
                <Button variant="secondary" onClick={() => void send()} disabled={waits || working} className="max-lg:flex-1">
                  <Send className="size-4" aria-hidden />
                  Envoyer
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
      {takesPicture && (
        <PictureBoundary onFail={() => setTaken(null)}>
          <Picture layout={layout} shownSite={shownSite} width={PICTURE.width * 5} height={PICTURE.height * 5} onPicture={setTaken} />
        </PictureBoundary>
      )}
    </FullScreen>
  );
}
