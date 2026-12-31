import { useCallback, useEffect, useRef, useState } from "react";
import type { TextPage } from "@/domain/land";
import { PlanError, downloadFile, openPdf, type PdfFile } from "../documents/plan-file";

/** Le texte à lire : le règlement officiel, un PDF du projet ou un fichier de l'ordinateur. */
export interface RegulationSource {
  key: string;
  name: string;
  /** Date du document, si elle est connue. */
  date: string | null;
  load: (signal: AbortSignal, onProgress: (progress: number) => void) => Promise<Blob>;
}
interface Book {
  key: string;
  file: PdfFile;
  pages: TextPage[];
}
/** Le dernier règlement lu reste ouvert : revenir dessus ne le télécharge pas de nouveau. */
let shelf: Book | null = null;

/** L'adresse d'un document, sans la page visée. */
export const fileUrl = (url: string) => url.split("#")[0];
export const officialSource = (url: string, name: string, date: string | null): RegulationSource => ({
  key: fileUrl(url),
  name,
  date,
  load: (signal, onProgress) => downloadFile(fileUrl(url), null, signal, onProgress),
});

export type RegulationState =
  | { status: "idle" }
  | { status: "loading"; step: "download" | "read"; progress: number }
  | { status: "ready"; file: PdfFile; pages: TextPage[] }
  | { status: "error"; message: string };

export function useRegulation() {
  const [source, setSource] = useState<RegulationSource | null>(null);
  const [state, setState] = useState<RegulationState>({ status: "idle" });
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const open = useCallback(async (next: RegulationSource) => {
    request.current?.abort();
    const own = (request.current = new AbortController());
    setSource(next);
    if (shelf?.key === next.key) return setState({ status: "ready", file: shelf.file, pages: shelf.pages });
    const show = (value: RegulationState) => !own.signal.aborted && setState(value);
    show({ status: "loading", step: "download", progress: 0 });
    try {
      const blob = await next.load(own.signal, (progress) => show({ status: "loading", step: "download", progress }));
      const file = await openPdf(blob);
      const pages = await file.readText((progress) => show({ status: "loading", step: "read", progress }));
      if (own.signal.aborted) return file.close();
      shelf?.file.close();
      shelf = { key: next.key, file, pages };
      show({ status: "ready", file, pages });
    } catch (cause) {
      if (own.signal.aborted) return;
      show({ status: "error", message: cause instanceof PlanError ? cause.message : "Le règlement n'a pas pu être téléchargé. Ouvrez-le dans un onglet, ou choisissez un PDF." });
    }
  }, []);
  return { source, state, open };
}
