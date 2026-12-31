import type { SVGProps } from "react";

/**
 * Les trois polices d'une planche. Les mêmes fichiers servent à l'aperçu et au PDF : un texte prend
 * donc exactement la même place dans les deux.
 */
export const FONTS = {
  regular: { family: "PlanRegular", file: "plan-regular.ttf" },
  bold: { family: "PlanBold", file: "plan-bold.ttf" },
  title: { family: "PlanTitle", file: "plan-title.ttf" },
} as const;
export type FontName = keyof typeof FONTS;

let fonts: Promise<Record<FontName, ArrayBuffer>> | undefined;
/** Charge les polices, une seule fois. */
export function loadFonts(): Promise<Record<FontName, ArrayBuffer>> {
  fonts ??= Promise.all(
    (Object.keys(FONTS) as FontName[]).map(async (name) => {
      const { family, file } = FONTS[name];
      const response = await fetch(`/fonts/${file}`);
      if (!response.ok) throw new Error(`Police absente : ${file}`);
      const data = await response.arrayBuffer();
      document.fonts.add(await new FontFace(family, data).load());
      return [name, data] as const;
    }),
  ).then((entries) => Object.fromEntries(entries) as Record<FontName, ArrayBuffer>);
  // Une panne de réseau ne doit pas empêcher un second essai.
  fonts.catch(() => (fonts = undefined));
  return fonts;
}

let context: CanvasRenderingContext2D | null = null;
/** Largeur d'un texte, dans l'unité de sa taille. Les polices doivent être chargées. */
export function widthOf(text: string, size: number, font: FontName = "regular"): number {
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) return text.length * size * 0.55;
  context.font = `100px ${FONTS[font].family}`;
  context.fontKerning = "none";
  return (context.measureText(text).width * size) / 100;
}

/** Coupe un texte trop long pour sa place. */
export function fit(text: string, width: number, size: number, font: FontName = "regular"): string {
  if (widthOf(text, size, font) <= width) return text;
  let end = text.length;
  while (end > 1 && widthOf(`${text.slice(0, end).trimEnd()}…`, size, font) > width) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}

/** Va à la ligne entre deux mots, jamais avant une ponctuation double. */
export function wrap(text: string, width: number, size: number, font: FontName = "regular"): string[] {
  const lines: string[] = [];
  for (const word of text.replace(/ (?=[:;!?»%])/g, "\u00a0").split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && widthOf(`${last} ${word}`, size, font) <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(fit(word, width, size, font));
  }
  return lines;
}

export const INK = "#0e1b2e";
export const SOFT = "#42526a";
export const MUTED = "#607089";
export const LINE = "#d9e0e9";
export const NAVY = "#14315e";

/** Un texte posé sur la feuille : `y` est la ligne sur laquelle il est écrit. */
export function Text({ x, y, size = 3.2, font = "regular", color = INK, anchor = "start", children, ...props }: {
  x: number;
  y: number;
  size?: number;
  font?: FontName;
  color?: string;
  anchor?: "start" | "middle" | "end";
  children: string;
} & Pick<SVGProps<SVGTextElement>, "transform">) {
  return (
    <text x={x} y={y} fontFamily={FONTS[font].family} fontSize={size} fontWeight="normal" fill={color} textAnchor={anchor} style={{ fontKerning: "none" }} {...props}>
      {children}
    </text>
  );
}
