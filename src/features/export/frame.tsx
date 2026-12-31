import { Fragment, type ReactNode } from "react";
import { COLUMN, PAGE, barLength, onPaper } from "@/domain/sheets";
import { INK, LINE, MUTED, NAVY, SOFT, Text, fit, widthOf, wrap } from "./text";

/** Ce qui est écrit sur toutes les pages. */
export interface DocumentInfo {
  project: string;
  city: string;
  /** « Scénario A, version 3 ». */
  version: string;
  /** Le jour de l'export. */
  date: string;
  /** Qui remet le document. Vide : rien n'est écrit. */
  author: string;
}

const RIGHT = PAGE.width - PAGE.margin;
export const COLUMN_X = RIGHT - COLUMN.width;
const FOOT = PAGE.height - 9;

/** Une page A4 couchée : un titre, un dessin, et en bas d'où viennent les chiffres. L'unité est le millimètre. */
export function Page({ title, subtitle, info, number, total, isCover = false, children }: {
  title: string;
  subtitle: string;
  info: DocumentInfo;
  number: number;
  total: number;
  /** La présentation porte déjà le nom du projet en grand. */
  isCover?: boolean;
  children: ReactNode;
}) {
  const full = RIGHT - PAGE.margin;
  const drawn = fit(title, isCover ? full : full * 0.7, 7.4, "title");
  // À droite, le nom du projet prend la place que laisse le titre.
  const left = Math.min(90, full - widthOf(drawn, 7.4, "title") - 10);
  return (
    <svg
      data-sheet
      viewBox={`0 0 ${PAGE.width} ${PAGE.height}`}
      className="block w-full bg-white"
      role="img"
      aria-label={`Page ${number} sur ${total} : ${title}`}
    >
      <rect width={PAGE.width} height={PAGE.height} fill="#ffffff" />
      <Text x={PAGE.margin} y={19.5} size={7.4} font="title">{drawn}</Text>
      <Text x={PAGE.margin} y={26} size={3.7} color={SOFT}>{fit(subtitle, isCover ? full : full - 80, 3.7)}</Text>
      {!isCover && (
        <>
          <Text x={RIGHT} y={19.5} size={3.7} font="bold" anchor="end">{fit(info.project, left, 3.7, "bold")}</Text>
          <Text x={RIGHT} y={25} size={3.2} color={SOFT} anchor="end">{fit(info.city, 74, 3.2)}</Text>
        </>
      )}
      {children}
      <path d={`M${PAGE.margin} ${FOOT - 5} H${RIGHT}`} stroke={LINE} strokeWidth={0.25} />
      <Text x={PAGE.margin} y={FOOT} size={2.5} color={MUTED}>
        Document indicatif, non contractuel. Il ne remplace ni les plans d&apos;un architecte, ni une vérification réglementaire.
      </Text>
      <Text x={RIGHT} y={FOOT} size={2.5} color={MUTED} anchor="end">
        {[info.author && fit(info.author, 60, 2.5), info.version, info.date, `page ${number} sur ${total}`].filter(Boolean).join(", ").replace(/^v/, "V")}
      </Text>
    </svg>
  );
}

const ROW = 6;
/** La colonne de droite : un grand chiffre, puis une ligne par information. */
export function Column({ value, unit, rows }: { value: string; unit: string; rows: readonly (readonly [string, string])[] }) {
  return (
    <g>
      <Text x={COLUMN_X} y={PAGE.top + 8} size={11} font="title">{value}</Text>
      <Text x={COLUMN_X + widthOf(value, 11, "title") + 2} y={PAGE.top + 8} size={3.8} color={SOFT}>{unit}</Text>
      <Rows y={PAGE.top + 14} rows={rows} />
    </g>
  );
}
export const columnBottom = (rows: number) => PAGE.top + 14 + rows * ROW;

export function Rows({ y, rows, step = ROW }: { y: number; rows: readonly (readonly [string, string])[]; step?: number }) {
  return (
    <g>
      {rows.map(([label, value], i) => {
        const base = y + (i + 1) * step - step * 0.32;
        const room = COLUMN.width - Math.min(widthOf(label, 3.2), COLUMN.width * 0.6) - 3;
        return (
          <Fragment key={`${label}-${i}`}>
            <Text x={COLUMN_X} y={base} color={SOFT}>{fit(label, COLUMN.width * 0.6, 3.2)}</Text>
            <Text x={RIGHT} y={base} font="bold" anchor="end">{fit(value, room, 3.2, "bold")}</Text>
            <path d={`M${COLUMN_X} ${y + (i + 1) * step} H${RIGHT}`} stroke={LINE} strokeWidth={0.2} />
          </Fragment>
        );
      })}
    </g>
  );
}

export const Heading = ({ y, children }: { y: number; children: string }) => (
  <Text x={COLUMN_X} y={y} size={3.4} font="bold" color={NAVY}>{children}</Text>
);

const NOTE = 2.7;
/** Un texte sur plusieurs lignes, dans la colonne de droite. `y` est sa première ligne. */
export function Note({ y, children, width = COLUMN.width, x = COLUMN_X }: { y: number; children: string; width?: number; x?: number }) {
  return wrap(children, width, NOTE).map((line, i) => <Text key={i} x={x} y={y + i * NOTE * 1.4} size={NOTE} color={MUTED}>{line}</Text>);
}
/** Hauteur d'une note, pour écrire en dessous. */
export const noteHeight = (text: string, width: number = COLUMN.width) => wrap(text, width, NOTE).length * NOTE * 1.4;

/** L'échelle, écrite et dessinée : le dessin reste mesurable, même si l'impression l'a réduit. */
export function Ruler({ scale }: { scale: number }) {
  const length = barLength(scale);
  const width = onPaper(length, scale);
  const y = PAGE.height - PAGE.bottom - 2;
  return (
    <g>
      <rect x={PAGE.margin} y={y - 1.4} width={width / 2} height={1.4} fill={INK} />
      <rect x={PAGE.margin} y={y - 1.4} width={width} height={1.4} fill="none" stroke={INK} strokeWidth={0.2} />
      <Text x={PAGE.margin + width + 2} y={y} size={2.9} color={SOFT}>
        {`${length} m, échelle 1:${scale} sur une feuille A4 imprimée à 100 %`}
      </Text>
    </g>
  );
}

/** Une flèche vers le nord. `angle` : depuis le haut du dessin, dans le sens des aiguilles d'une montre. */
export function North({ x, y, angle }: { x: number; y: number; angle: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={5.4} fill="#ffffff" stroke={LINE} strokeWidth={0.25} />
      <g transform={`translate(${x} ${y}) rotate(${angle})`}>
        <path d="M0 -4.4 L1.7 1.2 L0 0.2 L-1.7 1.2 Z" fill={INK} />
        <Text x={0} y={4} size={2.6} font="bold" anchor="middle">N</Text>
      </g>
    </g>
  );
}
