/** Petits fichiers fabriqués pour les tests : aucun plan réel n'est utilisé. */

/** Un vrai PDF d'une ou plusieurs pages : un cadre et un titre par page, ou un titre et des lignes de texte. */
export function pdfFile(pages: (string | string[])[], [width, height] = [842, 595]): Buffer {
  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  pages.forEach((content, i) => {
    const [title, ...lines] = [content].flat();
    const drawing = lines.length > 0
      ? `BT /F1 18 Tf 60 ${height - 80} Td (${title}) Tj /F1 11 Tf 0 -34 Td ${lines.map((line) => `(${line}) Tj 0 -15 Td`).join(" ")} ET`
      : `4 w 60 60 ${width - 120} ${height - 180} re S 1 w 300 60 m 300 ${height - 120} l S BT /F1 28 Tf 60 ${height - 80} Td (${title}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
    );
  });
  let content = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = content.length;
    content += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = content.length;
  content += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  content += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(content, "latin1");
}

/** Une image PNG d'un seul point, valide. */
export const PNG_FILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
