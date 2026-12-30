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

async function openPdf(file: Blob): Promise<PlanFile> {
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
