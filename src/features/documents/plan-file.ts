import type { PDFDocumentProxy } from "pdfjs-dist";
import type { DocumentFormat } from "@/domain/documents";
import { tableMark, zoneTables, type TextPage } from "@/domain/land";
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

/** Un morceau de texte et sa place sur la page, en unités de la page à 100 %. */
export interface TextSpot extends Point, Size {
  text: string;
}
/** Un PDF a aussi un texte. */
export interface PdfFile extends PlanFile {
  /** Le texte, page par page. Un document scanné n'en a pas : la liste est vide. */
  readText: (onProgress?: (progress: number) => void) => Promise<TextPage[]>;
  /** Où se trouvent les mots d'une page : pour y surligner une phrase. */
  spots: (number: number) => Promise<TextSpot[]>;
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
export async function readPdfText(file: Blob, onProgress?: (progress: number) => void): Promise<TextPage[]> {
  const pdf = await openPdf(file);
  try {
    return await pdf.readText(onProgress);
  } finally {
    pdf.close();
  }
}

/** Un morceau de texte tel que le lit pdf.js. */
interface TextPart {
  str: string;
  hasEOL: boolean;
  transform: number[];
  width: number;
  height: number;
}
type ToView = (x: number, y: number) => number[];
const spotOf = ({ str, transform, width, height }: TextPart, toView: ToView, scale: number): TextSpot => {
  const [x, y] = toView(Number(transform[4]), Number(transform[5]));
  const size = (height || 10) * scale;
  return { text: str, x, y: y - size * 0.85, width: width * scale, height: size * 1.1 };
};

/** Le texte d'une page. Un tableau dont les colonnes sont des zones est lu à part, case par case. */
export function pageText(parts: readonly TextPart[], toView: ToView): Omit<TextPage, "page"> {
  const { tables, used } = zoneTables(parts.map((part) => spotOf(part, toView, 1)));
  const owner = new Map(used.flatMap((set, i) => [...set].map((part) => [part, i] as const)));
  const marked = new Set<number>();
  const text = joinLines(
    parts.flatMap((part, i) => {
      const [y, height] = [Number(part.transform[5]), part.height];
      const table = owner.get(i);
      if (table === undefined) return [{ text: part.str, endsLine: part.hasEOL, y, height }];
      if (marked.has(table)) return [];
      marked.add(table);
      return [{ text: "", endsLine: true, y, height }, { text: tableMark(table), endsLine: true, y, height }];
    }),
  );
  return tables.length > 0 ? { text, tables } : { text };
}

async function textOf(pdf: PDFDocumentProxy, onProgress: (progress: number) => void) {
  const count = Math.min(pdf.numPages, MAX_TEXT_PAGES);
  const pages: TextPage[] = [];
  for (let number = 1; number <= count; number++) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    const read = pageText(items.filter((item) => "str" in item), (x, y) => viewport.convertToViewportPoint(x, y));
    if (read.text.trim() !== "") pages.push({ page: number, ...read });
    onProgress(number / count);
  }
  return pages;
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

export async function openPdf(file: Blob): Promise<PdfFile> {
  const { pdf, close } = await loadPdf(file);
  return {
    pageCount: pdf.numPages,
    close,
    readText: (onProgress = () => {}) => textOf(pdf, onProgress),
    spots: async (number) => {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: PDF_SCALE });
      const { items } = await page.getTextContent();
      return items.flatMap((item) => ("str" in item && item.str.trim() !== "" ? [spotOf(item, (x, y) => viewport.convertToViewportPoint(x, y), PDF_SCALE)] : []));
    },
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
  /** `null` : inconnue. La réponse la donne le plus souvent. */
  size: number | null,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
): Promise<Blob> {
  const response = await fetch(address, { signal });
  if (!response.ok || !response.body) throw new Error(`Téléchargement refusé (${response.status}).`);
  const total = size ?? (Number(response.headers.get("content-length")) || null);
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    parts.push(next.value);
    received += next.value.length;
    if (total) onProgress(Math.min(1, received / total));
  }
  return new Blob(parts, { type: response.headers.get("content-type") ?? "" });
}
