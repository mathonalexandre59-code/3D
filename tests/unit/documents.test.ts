import { describe, expect, it } from "vitest";
import { interpretLocally } from "@/domain/assistant";
import {
  MAX_DOCUMENT_SIZE,
  checkFile,
  detectFormat,
  documentNameFrom,
  documentNameSchema,
  downloadName,
  formatFileSize,
} from "@/domain/documents";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import {
  fitView,
  fitZoom,
  maxZoom,
  moveBy,
  placeView,
  rotatedSize,
  turn,
  visibleRegion,
  zoomAt,
  type Rotation,
} from "@/features/documents/plan-view";
import { PNG_FILE, pdfFile } from "../files";
import { seededRandom } from "./helpers";

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const PDF = new Uint8Array(pdfFile(["Plan"]));
const check = (name: string, head: Uint8Array, size = 5000) => checkFile({ name, size, head });

describe("formats de fichiers", () => {
  it("reconnaît un fichier à son contenu, quel que soit son nom", () => {
    expect(detectFormat(PDF)).toBe("pdf");
    expect(detectFormat(new Uint8Array(PNG_FILE))).toBe("png");
    expect(detectFormat(bytes("\xff\xd8\xff\xe0\x00\x10JFIF"))).toBe("jpeg");
    expect(detectFormat(bytes("RIFF\x10\x00\x00\x00WEBPVP8 "))).toBe("webp");
    expect(detectFormat(bytes("\ufeff\n%PDF-1.7".replace("\ufeff", "\xef\xbb\xbf")))).toBe("pdf");
    expect(check("sans-extension", PDF)).toEqual({ ok: true, format: "pdf" });
    expect(check("PLAN.JPG", PDF)).toEqual({ ok: true, format: "pdf" });
  });

  it("ne se laisse pas tromper par une extension ou un fichier tronqué", () => {
    for (const head of ["", "%PD", "RIFF\x10\x00\x00\x00WAVE", "<svg onload=alert(1)>", "<html>", "PK\x03\x04"]) {
      expect(detectFormat(bytes(head))).toBeNull();
    }
    expect(check("plan.pdf", bytes("<html><script>"))).toMatchObject({ ok: false, message: expect.stringContaining("« .pdf »") });
  });

  it("explique quoi faire des formats pas encore pris en charge", () => {
    const message = (name: string) => {
      const result = check(name, bytes("contenu quelconque"));
      return result.ok ? "" : result.message;
    };
    expect(message("maquette.IFC")).toMatch(/BIM.*pas encore/);
    expect(message("plan.dxf")).toMatch(/DXF.*pas encore/);
    expect(message("plan.dwg")).toMatch(/DWG.*Exportez le plan en PDF/);
    expect(message("scan.tiff")).toMatch(/TIFF/);
    expect(message("photo.heic")).toMatch(/JPG/);
    for (const name of ["dessin.svg", "notes.docx", "sans-extension"]) expect(message(name)).toMatch(/PDF ou une image/);
  });

  it("refuse un fichier vide ou trop lourd, en donnant la limite", () => {
    expect(check("plan.pdf", new Uint8Array(), 0)).toMatchObject({ message: "Ce fichier est vide." });
    expect(check("plan.pdf", PDF, MAX_DOCUMENT_SIZE)).toMatchObject({ ok: true });
    expect(check("plan.pdf", PDF, MAX_DOCUMENT_SIZE * 1.5)).toMatchObject({
      message: "Ce fichier pèse 75 Mo. La limite est de 50 Mo.",
    });
  });

  it("écrit les tailles à la française", () => {
    expect([12, 2048, 1_400_000, 52_428_800].map(formatFileSize)).toEqual(["12 octets", "2 ko", "1,3 Mo", "50 Mo"]);
  });
});

describe("noms de documents", () => {
  it("tire un nom lisible du nom de fichier", () => {
    expect(documentNameFrom("Plan_masse__v2.PDF")).toBe("Plan masse v2");
    expect(documentNameFrom("C:\\Projets\\Façade sud.jpeg")).toBe("Façade sud");
    expect(documentNameFrom("../../etc/passwd")).toBe("passwd");
    expect(documentNameFrom("plan\u202Efdp.pdf")).toBe("planfdp");
    expect(documentNameFrom("Lot 3.12 - R+1.pdf")).toBe("Lot 3.12 - R+1");
    expect(documentNameFrom(".pdf")).toBe("Document");
    expect(documentNameFrom("a".repeat(300) + ".pdf")).toHaveLength(120);
  });
  it("donne toujours un nom accepté par la base de données", () => {
    for (const name of ["", "   ", "\n.pdf", "é".repeat(200), "x.pdf", "🏠 plan.png"]) {
      expect(documentNameSchema.safeParse(documentNameFrom(name)).success).toBe(true);
    }
  });
  it("prépare un nom de fichier sûr pour le téléchargement", () => {
    expect(downloadName({ name: 'Plan R+1 : "A/B"', format: "jpeg" })).toBe("Plan R+1 - -A-B-.jpg");
  });
});

describe("déplacement et zoom dans un plan", () => {
  const page = { width: 3179, height: 2245 };
  const frame = { width: 768, height: 796 };

  it("montre d'abord toute la page, centrée", () => {
    const view = fitView(page, frame);
    expect(view.x).toBeGreaterThanOrEqual(19);
    expect(view.x * 2 + page.width * view.zoom).toBeCloseTo(frame.width, -1);
    expect(view.y * 2 + page.height * view.zoom).toBeCloseTo(frame.height, -1);
    expect(visibleRegion(view, page, frame)).toEqual({ x: 0, y: 0, width: page.width * view.zoom, height: page.height * view.zoom });
  });

  it("garde sous le pointeur le même endroit du plan", () => {
    const start = zoomAt(fitView(page, frame), 6, { x: 300, y: 400 }, page, frame);
    const at = { x: 500, y: 200 };
    const under = (v: typeof start) => ({ x: (at.x - v.x) / v.zoom, y: (at.y - v.y) / v.zoom });
    const zoomed = zoomAt(start, 1.5, at, page, frame);
    expect(zoomed.zoom).toBeCloseTo(start.zoom * 1.5);
    expect(under(zoomed).x).toBeCloseTo(under(start).x, -1);
    expect(under(zoomed).y).toBeCloseTo(under(start).y, -1);
  });

  it("ne perd jamais la page, quels que soient les gestes", () => {
    const random = seededRandom(7);
    let view = fitView(page, frame);
    for (let i = 0; i < 2000; i++) {
      const at = { x: random() * frame.width, y: random() * frame.height };
      view = random() < 0.5 ? zoomAt(view, 0.3 + random() * 3, at, page, frame) : moveBy(view, (random() - 0.5) * 9000, (random() - 0.5) * 9000, page, frame);
      expect(view.zoom).toBeGreaterThanOrEqual(fitZoom(page, frame));
      expect(view.zoom).toBeLessThanOrEqual(maxZoom(page, frame));
      const region = visibleRegion(view, page, frame);
      expect(region.width).toBeGreaterThan(300);
      expect(region.height).toBeGreaterThan(300);
      expect(region.x + region.width).toBeLessThanOrEqual(page.width * view.zoom + 1);
      expect(region.width).toBeLessThanOrEqual(frame.width);
      expect(placeView(view, page, frame)).toEqual(view);
    }
  });

  it("revient au départ après quatre quarts de tour", () => {
    let rotation: Rotation = 0;
    const sizes = [0, 1, 2, 3].map(() => rotatedSize(page, (rotation = turn(rotation))).width);
    expect(sizes).toEqual([2245, 3179, 2245, 3179]);
    expect(rotation).toBe(0);
  });
});

describe("questions sur les plans", () => {
  const program = programFromBrief(HORIZON_BRIEF);
  it("dit franchement que les plans ne sont pas lus", () => {
    for (const text of [
      "Lis le plan que j'ai importé",
      "Combien de T2 sur le plan ?",
      "Ajoute 2 T3 comme sur le plan",
      "Quelle est la surface d'après le PDF ?",
      "Ouvre les plans du RDC",
      "Importe ma maquette BIM",
    ]) {
      expect(interpretLocally(text, program), text).toEqual({ kind: "unsupported", topic: "documents" });
    }
  });
  it("ne confond pas un plan et une façon de parler", () => {
    for (const text of ["Sur le plan financier, quel est le budget ?", "Ajoute 2 T3", "Quel est le prix du plancher ?"]) {
      expect(interpretLocally(text, program)).not.toEqual({ kind: "unsupported", topic: "documents" });
    }
  });
});
