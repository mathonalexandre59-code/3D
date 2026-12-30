/*
 * Fabrique « docs/exemples/plan-exemple.pdf » : un logement fictif aux dimensions connues, à
 * l'échelle 1:50 sur une page A4. Il sert à s'exercer au relevé et aux tests.
 *
 *   node scripts/build-sample-plan.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";

/** Le logement, en mètres, entre les faces intérieures des murs extérieurs. */
const WIDTH = 9;
const DEPTH = 7;
/** Le coin en bas à droite n'est pas dans le logement : c'est le palier. */
const NOTCH = { x: 7, y: 5 };
const OUTER = 0.2;
const INNER = 0.07;

const PAGE = { width: 841.89, height: 595.28 };
/** 1:50 : un mètre fait deux centimètres, soit 56,69 points. */
const POINTS = (72 / 25.4) * 20;
const ORIGIN = { x: 165, y: 110 };
const at = (x, y) => `${(ORIGIN.x + x * POINTS).toFixed(2)} ${(PAGE.height - ORIGIN.y - y * POINTS).toFixed(2)}`;

const out = [];
const box = (x0, y0, x1, y1, gray) => out.push(`${gray} g ${at(x0, y0)} m ${at(x1, y0)} l ${at(x1, y1)} l ${at(x0, y1)} l h f`);
const line = (x0, y0, x1, y1, weight = 0.6) => out.push(`${weight} w 0.15 G ${at(x0, y0)} m ${at(x1, y1)} l S`);
const text = (x, y, size, value, bold = false) => {
  const safe = value.replace(/[()\\]/g, "\\$&");
  // Helvetica : une lettre fait en moyenne la moitié de sa hauteur.
  const shift = (value.length * size * 0.25) / POINTS;
  out.push(`0.1 g BT /${bold ? "F2" : "F1"} ${size} Tf ${at(x - shift, y)} Td (${safe}) Tj ET`);
};
/** Une porte battante : les gonds en (x, y), le vantail ouvert vers (dx, dy), la baie le long de (ax, ay). */
const door = (x, y, size, [ax, ay], [dx, dy]) => {
  const k = 0.5523 * size;
  const [open, shut] = [[x + dx * size, y + dy * size], [x + ax * size, y + ay * size]];
  line(x, y, ...open, 1);
  out.push(`0.4 w ${at(...open)} m ${at(open[0] + ax * k, open[1] + ay * k)} ${at(shut[0] + dx * k, shut[1] + dy * k)} ${at(...shut)} c S`);
};
const window = (x0, y0, x1, y1) => {
  box(x0, y0, x1, y1, 1);
  const across = x1 - x0 > y1 - y0;
  for (const t of [0, 0.5, 1]) {
    if (across) line(x0, y0 + (y1 - y0) * t, x1, y0 + (y1 - y0) * t);
    else line(x0 + (x1 - x0) * t, y0, x0 + (x1 - x0) * t, y1);
  }
};
/** Une cote. `away` : de quel côté du trait s'écrit une cote verticale. */
const dimension = (x0, y0, x1, y1, label, away = -1) => {
  const vertical = x0 === x1;
  line(x0, y0, x1, y1, 0.5);
  const [dx, dy] = vertical ? [0.12, 0] : [0, 0.12];
  for (const [x, y] of [[x0, y0], [x1, y1]]) line(x - dx, y - dy, x + dx, y + dy, 0.8);
  if (vertical) text(x0 + 0.35 * away, (y0 + y1) / 2 + 0.06, 10, label);
  else text((x0 + x1) / 2, y0 - 0.1, 10, label);
};

// Murs extérieurs.
box(-OUTER, -OUTER, WIDTH + OUTER, 0, 0.25);
box(-OUTER, 0, 0, DEPTH + OUTER, 0.25);
box(WIDTH, 0, WIDTH + OUTER, NOTCH.y + OUTER, 0.25);
box(NOTCH.x, NOTCH.y, WIDTH, NOTCH.y + OUTER, 0.25);
box(NOTCH.x, NOTCH.y + OUTER, NOTCH.x + OUTER, DEPTH + OUTER, 0.25);
box(0, DEPTH, NOTCH.x, DEPTH + OUTER, 0.25);
// Cloisons, données par leur axe.
const vertical = (x, y0, y1) => box(x - INNER / 2, y0, x + INNER / 2, y1, 0.35);
const horizontal = (y, x0, x1) => box(x0, y - INNER / 2, x1, y + INNER / 2, 0.35);
vertical(5, 0, 7);
horizontal(3.8, 0, 5);
vertical(2.6, 0, 3.8);
vertical(2.4, 3.8, 7);
// Fenêtres et portes.
window(0.8, -OUTER, 2.2, 0);
window(3.2, -OUTER, 4.4, 0);
window(5.8, -OUTER, 8.2, 0);
const gap = (x0, y0, x1, y1) => box(x0, y0, x1, y1, 1);
gap(5 - INNER, 4.3, 5 + INNER, 5.23);
door(5, 4.3, 0.93, [0, 1], [1, 0]);
gap(1.4, 3.8 - INNER, 2.23, 3.8 + INNER);
gap(3.4, 3.8 - INNER, 4.23, 3.8 + INNER);
door(3.4, 3.8, 0.83, [1, 0], [0, -1]);
door(1.4, 3.8, 0.83, [1, 0], [0, -1]);
gap(2.4 - INNER, 5.6, 2.4 + INNER, 6.43);
door(2.4, 5.6, 0.83, [0, 1], [-1, 0]);
gap(3.2, DEPTH, 4.13, DEPTH + OUTER);
door(3.2, DEPTH, 0.93, [1, 0], [0, -1]);
// Pièces.
for (const [x, y, name] of [[1.3, 1.9, "Chambre 1"], [3.8, 1.9, "Chambre 2"], [7, 2.4, "Séjour et cuisine"], [1.2, 5.3, "Salle de bains"], [3.75, 5.1, "Entrée"], [8.1, 6.2, "Palier"]]) {
  text(x, y, 10, name, true);
}
// Cotes.
dimension(0, -0.75, 9, -0.75, "9,00");
dimension(-0.75, 0, -0.75, 7, "7,00");
dimension(0, 7.75, 7, 7.75, "7,00");
dimension(9.65, 0, 9.65, 5, "5,00", 1);
text(4.5, -1.3, 14, "Logement d'exemple", true);
text(4.5, 8.3, 8, "Plan fictif, échelle 1:50 sur une page A4. Cotes en mètres, entre les murs extérieurs.");

const drawing = out.join("\n");
const font = (name) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
  font("Helvetica"),
  font("Helvetica-Bold"),
  `<< /Length ${Buffer.byteLength(drawing, "latin1")} >>\nstream\n${drawing}\nendstream`,
];
let content = "%PDF-1.4\n";
const offsets = objects.map((object, i) => {
  const offset = content.length;
  content += `${i + 1} 0 obj\n${object}\nendobj\n`;
  return offset;
});
const start = content.length;
content += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;

const folder = new URL("../docs/exemples/", import.meta.url);
await mkdir(folder, { recursive: true });
await writeFile(new URL("plan-exemple.pdf", folder), Buffer.from(content, "latin1"));
console.log("docs/exemples/plan-exemple.pdf");
