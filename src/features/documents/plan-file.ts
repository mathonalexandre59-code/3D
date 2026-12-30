import type { PDFDocumentProxy } from "pdfjs-dist";
import type { DocumentFormat } from "@/domain/documents";
import { rotatedSize, type Point, type Rotation, type Size } from "./plan-view";

export interface Drawing {
  /** La partie de la page à dessiner, en pixels de la toile. */
  region: Point & Size;
  /** Pixels de la toile par unité de la page. */
  scale: number;
  rotation: Rotation;
}
export interface PlanPage {
  /** Taille à 100 % : celle du papier pour un PDF, un point par pixel pour une image. */
  size: Size;
  draw: (canvas: HTMLCanvasElement, drawing: Drawing) => { done: Promise<void>; cancel: () => void };
}
/** Un plan ouvert. PDF et images se consultent de la même façon. */
export interface PlanFile {
  pageCount: number;
  page: (number: number) => Promise<PlanPage>;
  close: () => void;
}

/** Une erreur que l'on peut expliquer à l'utilisateur. */
export class PlanError extends Error {}
const DAMAGED = "Ce fichier ne peut pas être affiché : il est abîmé, ou son contenu n'est pas pris en charge.";

export const openPlan = (file: Blob, format: DocumentFormat): Promise<PlanFile> =>
  format === "pdf" ? openPdf(file) : openImage(file);

/** Un point de PDF mesure 1/72 de pouce ; un pixel d'écran, 1/96. */
const PDF_SCALE = 96 / 72;

async function loadPdf(file: Blob): Promise<{ pdf: PDFDocumentProxy; close: () => void }> {
  // Lourd : téléchargé seulement quand on ouvre un PDF. La version « legacy » fonctionne
  // aussi dans les navigateurs qui ne sont pas à jour, fréquents en entreprise.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const thread = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  const worker = pdfjs.PDFWorker.create({ port: thread });
  const assets = new URL("/pdfjs/", window.location.origin).href;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    worker,
    cMapUrl: `${assets}cmaps/`,
    iccUrl: `${assets}iccs/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  const close = () => {
    void task.destroy();
    worker.destroy();
    thread.terminate();
  };
  let pdf: PDFDocumentProxy;
  try {
    pdf = await task.promise;
  } catch (cause) {
    close();
    throw new PlanError(
      cause instanceof pdfjs.PasswordException
        ? "Ce PDF est protégé par un mot de passe. Enregistrez-en une copie sans protection, puis importez-la."
        : DAMAGED,
      { cause },
    );
  }
  return { pdf, close };
}

/** Un règlement complet dépasse rarement cette taille ; au-delà, la lecture bloquerait le navigateur. */
export const MAX_TEXT_PAGES = 400;

/**
 * Le texte d'un PDF, page par page, pour y chercher des consignes. Seuls les mots sont lus : aucun
 * trait, aucune cote ni aucune surface dessinée. Un document scanné n'a pas de texte : la liste est vide.
 */
export async function readPdfText(file: Blob, onProgress: (progress: number) => void = () => {}): Promise<{ page: number; text: string }[]> {
  const { pdf, close } = await loadPdf(file);
  try {
    const count = Math.min(pdf.numPages, MAX_TEXT_PAGES);
    const pages: { page: number; text: string }[] = [];
    for (let number = 1; number <= count; number++) {
      const { items } = await (await pdf.getPage(number)).getTextContent();
      const text = joinLines(items.flatMap((item) => ("str" in item ? [{ text: item.str, endsLine: item.hasEOL, y: Number(item.transform[5]), height: item.height }] : [])));
      if (text.trim() !== "") pages.push({ page: number, text });
      onProgress(number / count);
    }
    return pages;
  } finally {
    close();
  }
}

/**
 * Rassemble les morceaux de texte d'une page. Un grand blanc entre deux lignes sépare deux
 * paragraphes. Un titre reste attaché au texte qu'il annonce : il dit souvent de quoi l'on parle
 * (« Implantation par rapport aux voies : 5 mètres au moins »).
 */
export function joinLines(parts: readonly { text: string; endsLine: boolean; y: number; height: number }[]): string {
  let result = "";
  let line = "";
  /** Position et taille de la ligne en cours, puis de la précédente. Un morceau vide ne compte pas : il porte la position de la ligne suivante. */
  let here = { y: 0, height: 0 };
  let last = null as typeof here | null;
  const flush = () => {
    if (line.trim() !== "") {
      if (last) {
        const isTitle = here.height > last.height * 1.12;
        const isApart = Math.abs(last.y - here.y) > 1.9 * Math.max(last.height, here.height, 1);
        const followsTitle = last.height > here.height * 1.12 && /[\p{L}\d)]$/u.test(result);
        result += isTitle || isApart ? "\n\n" : followsTitle ? " :\n" : "\n";
      }
      result += line.trim();
      last = here;
    }
    line = "";
    here = { y: 0, height: 0 };
  };
  for (const { text, endsLine, y, height } of parts) {
    line += text;
    if (text.trim() !== "" && height >= here.height) here = { y, height };
    if (endsLine) flush();
  }
  flush();
  // Un mot coupé en fin de ligne : « station-\nnement ».
  return result.replace(/(\p{Ll})-\n(?=\p{Ll})/gu, "$1");
}

async function openPdf(file: Blob): Promise<PlanFile> {
  const { pdf, close } = await loadPdf(file);
  return {
    pageCount: pdf.numPages,
    close,
    page: async (number) => {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: PDF_SCALE });
      return {
        size: { width, height },
        draw: (canvas, { region, scale, rotation }) => {
          prepare(canvas, region);
          const viewport = page.getViewport({
            scale: PDF_SCALE * scale,
            // Le PDF peut déjà demander une rotation : celle de l'utilisateur s'y ajoute.
            rotation: (page.rotate + rotation) % 360,
            offsetX: -region.x,
            offsetY: -region.y,
          });
          const rendering = page.render({ canvas, viewport });
          return { done: rendering.promise, cancel: () => rendering.cancel() };
        },
      };
    },
  };
}

async function openImage(file: Blob): Promise<PlanFile> {
  const image = new Image();
  const address = URL.createObjectURL(file);
  image.src = address;
  try {
    await image.decode();
  } catch (cause) {
    URL.revokeObjectURL(address);
    throw new PlanError(DAMAGED, { cause });
  }
  const size = { width: image.naturalWidth, height: image.naturalHeight };
  return {
    pageCount: 1,
    close: () => URL.revokeObjectURL(address),
    page: async () => ({
      size,
      draw: (canvas, { region, scale, rotation }) => {
        prepare(canvas, region);
        const context = canvas.getContext("2d")!;
        const turned = rotatedSize(size, rotation);
        context.imageSmoothingQuality = "high";
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.translate(-region.x, -region.y);
        context.scale(scale, scale);
        context.translate(turned.width / 2, turned.height / 2);
        context.rotate((rotation * Math.PI) / 180);
        context.drawImage(image, -size.width / 2, -size.height / 2);
        return { done: Promise.resolve(), cancel: () => {} };
      },
    }),
  };
}

function prepare(canvas: HTMLCanvasElement, { width, height }: Size) {
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
}

/** Télécharge un fichier en suivant sa progression (de 0 à 1). */
export async function downloadFile(
  address: string,
  size: number,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
): Promise<Blob> {
  const response = await fetch(address, { signal });
  if (!response.ok || !response.body) throw new Error(`Téléchargement refusé (${response.status}).`);
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    parts.push(next.value);
    received += next.value.length;
    onProgress(Math.min(1, received / size));
  }
  return new Blob(parts, { type: response.headers.get("content-type") ?? "" });
}
