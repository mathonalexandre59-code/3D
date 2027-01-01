/*
 * L'image du haut de la page de présentation (src/features/landing/maquette.webp) : la maquette, vue exactement
 * comme elle apparaîtra en 3D. Elle s'affiche aussitôt, pendant que la 3D se prépare.
 *
 * À refaire quand la maquette change d'aspect, avec le site construit et démarré :
 *   npm run build && ARCHI_STORAGE=local npx next start -p 3400
 *   node scripts/build-hero-poster.mjs http://localhost:3400
 */
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/** Le cadre où la maquette touche les quatre bords, et ce que l'image montre autour. Repris dans `landing.css`. */
const FRAME = { width: 1060, height: 502 };
const AROUND = 1.5;

const preinstalled = "/opt/pw-browsers/chromium";
const browser = await chromium.launch(existsSync(preinstalled) ? { executablePath: preinstalled } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
await page.addInitScript((around) => {
  for (const context of [WebGLRenderingContext, WebGL2RenderingContext]) {
    // Même sans carte graphique, l'image est dessinée en pleine qualité.
    const read = context.prototype.getParameter;
    context.prototype.getParameter = function (name) {
      return name === 37446 || name === this.RENDERER ? "pleine qualité" : read.call(this, name);
    };
    // Élargit le champ sans déplacer la caméra. Une projection en perspective se reconnaît à ses derniers termes.
    const write = context.prototype.uniformMatrix4fv;
    context.prototype.uniformMatrix4fv = function (place, transpose, values, ...rest) {
      const isView = values.length === 16 && values[11] === -1 && values[15] === 0;
      const wider = isView ? values.map((v, i) => (i % 4 < 2 ? v / around : v)) : values;
      return write.call(this, place, transpose, wider, ...rest);
    };
  }
}, AROUND);
await page.goto(process.argv[2] ?? "http://localhost:3400");
await page.addStyleTag({
  content: `
    html, body, .lp, .lp-hero { background: none !important; }
    body * { visibility: hidden; }
    .lp-hero-stage { position: fixed !important; inset: 0 auto auto 0 !important; margin: 0 !important; z-index: 99;
      width: ${FRAME.width}px !important; height: ${FRAME.height}px !important; mask: none !important; }
    .lp-hero-stage canvas { visibility: visible; transition: none !important; }`,
});
await page.locator('.lp-hero-stage[data-ready="true"]').waitFor({ state: "attached", timeout: 30_000 });
await page.waitForTimeout(3000);
const picture = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, ...FRAME } });
await browser.close();
const file = fileURLToPath(new URL("../src/features/landing/maquette.webp", import.meta.url));
const { size } = await sharp(picture).resize({ width: 1800 }).webp({ quality: 76, alphaQuality: 85, effort: 6 }).toFile(file);
console.log(`maquette.webp : ${Math.round(size / 1024)} Ko`);
