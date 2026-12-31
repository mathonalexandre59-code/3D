import { floorLabel, formatArea, formatNumber, plural } from "../program/format";
import { subjectInfo, type Requirement, type Source, type Subject } from "./schema";

/** « 12 m », « 30 % », « 40 », « 4 niveaux (R+3) » : la façon d'écrire une valeur dépend de son sujet. */
export function formatValue(subject: Subject, value: number): string {
  switch (subjectInfo(subject).unit) {
    case "percent":
      return `${formatNumber(Math.round(value * 10) / 10)} %`;
    case "area":
      return formatArea(value);
    case "meters":
      return `${formatNumber(Math.round(value * 100) / 100)} m`;
    case "floors":
      return `${plural(value, "niveau", "niveaux")} (${floorLabel(value - 1)})`;
    case "ratio":
      return subject === "boundary_height" ? `${formatNumber(Math.round(value * 100) / 100)} fois la hauteur` : formatNumber(Math.round(value * 100) / 100);
    case "count":
      return formatNumber(value);
  }
}

export function requirementLabel({ subject, typology }: Pick<Requirement, "subject" | "typology">): string {
  return subjectInfo(subject).label.replace("{type}", typology ?? "");
}

/** « 40 au plus », « de 60 à 70 m² », « au moins 30 % ». */
export function describeExpected({ subject, min, max, text }: Pick<Requirement, "subject" | "min" | "max" | "text">): string {
  if (subject === "note") return text;
  const write = (value: number) => formatValue(subject, value);
  // « Implantation à l'alignement ou sur les limites » : rien n'oblige à reculer.
  if (min === 0 && max === null) return "aucun minimum";
  if (min !== null && max !== null) return min === max ? write(min) : `de ${write(min)} à ${write(max)}`;
  return max !== null ? `${write(max)} au plus` : `au moins ${write(min!)}`;
}
/** « Hauteur des bâtiments : 12 m au plus » */
export const describeRequirement = (r: Requirement) => (r.subject === "note" ? r.text : `${requirementLabel(r)} : ${describeExpected(r)}`);

const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });
/** « Brief de départ », « PLU zone UB, p. 12, daté du 3 mars 2026 », « Hypothèse de travail ». */
export function describeSource({ kind, label, page, date: day }: Source, inSentence = false): string {
  const name = { user: "Saisie", brief: "Brief de départ", document: "Document importé", chat: "Conversation", assumption: "Hypothèse de travail" }[kind];
  const parts = [label || (inSentence ? name.toLocaleLowerCase("fr") : name), page ? `p. ${page}` : "", day ? `daté du ${date.format(new Date(`${day}T00:00:00Z`))}` : ""];
  return parts.filter(Boolean).join(", ");
}
