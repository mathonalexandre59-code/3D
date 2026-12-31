import { PAGE } from "@/domain/sheets";
import { FONTS, loadFonts, type FontName } from "./text";

const toBase64 = (data: ArrayBuffer) => {
  const bytes = new Uint8Array(data);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

/**
 * Le PDF des planches affichées, une par page. Tout se passe dans le navigateur : rien n'est envoyé.
 * Les dessins restent des traits, nets à toutes les tailles, et les textes peuvent être copiés.
 */
export async function createPdf(sheets: readonly SVGSVGElement[], { title, author }: { title: string; author: string }): Promise<Blob> {
  // Ces deux bibliothèques ne servent qu'ici : elles ne sont téléchargées qu'au premier export.
  const [{ jsPDF }, { svg2pdf }, fonts] = await Promise.all([import("jspdf"), import("svg2pdf.js"), loadFonts()]);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
  for (const name of Object.keys(FONTS) as FontName[]) {
    const { family, file } = FONTS[name];
    pdf.addFileToVFS(file, toBase64(fonts[name]));
    pdf.addFont(file, family, "normal");
  }
  pdf.setProperties({ title, author, creator: "ARCHI CHAT AI" });
  pdf.setLanguage("fr-FR");
  for (const [index, sheet] of sheets.entries()) {
    if (index > 0) pdf.addPage("a4", "landscape");
    await svg2pdf(sheet, pdf, { x: 0, y: 0, width: PAGE.width, height: PAGE.height });
  }
  return pdf.output("blob");
}
