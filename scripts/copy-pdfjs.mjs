// Copie dans `public/pdfjs` les fichiers dont la visionneuse de PDF a besoin à la demande :
// polices standard, jeux de caractères, profils de couleur et décodeurs d'images (plans
// numérisés). Lancé automatiquement avant `npm run dev` et `npm run build`.
import { cp, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "public", "pdfjs");

await rm(target, { recursive: true, force: true });
for (const folder of ["cmaps", "iccs", "standard_fonts", "wasm"]) {
  await cp(path.join(root, "node_modules", "pdfjs-dist", folder), path.join(target, folder), { recursive: true });
}
