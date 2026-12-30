import { TYPOLOGIES, floorLabel, formatArea, formatEuros, formatNumber, plural } from "../program";
import { describeRequirement, requirementKey, subjectInfo, type Requirement, type Source } from "../requirements";
import { mixTotal, type Found, type Reading } from "./read";

/** Ce qui a été lu, en clair : « Hauteur des bâtiments : 12 m au plus », « Terrain de 2 500 m² ». */
export function describeFound(found: Found): string {
  switch (found.kind) {
    case "requirement":
      return describeRequirement(found.requirement);
    case "site_area":
      return `Terrain de ${formatArea(found.area)}`;
    case "site_size":
      return `Terrain de ${formatNumber(found.width)} m sur ${formatNumber(found.depth)} m`;
    case "street_side":
      return `Rue principale : ${found.name}`;
    case "parking_mode":
      return found.mode === "surface" ? "Stationnement en surface" : "Stationnement en sous-sol";
    case "mix":
      return `Programme : ${TYPOLOGIES.filter((t) => found.mix[t]).map((t) => `${found.mix[t]} ${t}`).join(", ")}`;
    case "total":
      return `Programme : ${plural(found.units, "logement")}`;
    case "floors":
      return `${plural(found.count, "niveau", "niveaux")} (${floorLabel(found.count - 1)})`;
    case "unit_area":
      return `Surface des ${found.typology} : ${formatArea(found.area)}`;
    case "price":
      return `Prix au m² : ${formatEuros(found.value)}`;
    case "budget":
      return `Budget : ${formatEuros(found.value)}`;
    case "place":
      return `Lieu : ${found.name}`;
    case "drop":
      return `Retirer : ${found.subjects.map((s) => subjectInfo(s).label).join(", ")}`;
    case "study":
      return `Étudier ${plural(found.count, "implantation")}`;
  }
}

/**
 * Les chiffres d'un brief (« 10 T2 et 20 T3, en R+3 »), gardés comme objectifs : chaque modification
 * qui s'en éloigne sera signalée, sans être bloquée.
 */
export function goalsFrom(found: Found, source: Source, createId: () => string = () => crypto.randomUUID()): Requirement[] {
  const goal = (r: Pick<Requirement, "subject"> & Partial<Requirement>): Requirement => ({ id: createId(), typology: null, min: null, max: null, text: "", level: "wish", source, ...r });
  switch (found.kind) {
    case "mix": {
      const total = mixTotal(found.mix);
      return [
        goal({ subject: "units", min: total, max: total }),
        ...TYPOLOGIES.filter((t) => found.mix[t]).map((t) => goal({ subject: "typology_units", typology: t, min: found.mix[t]!, max: found.mix[t]! })),
      ];
    }
    case "total":
      return [goal({ subject: "units", min: found.units, max: found.units })];
    case "floors":
      return [goal({ subject: "floors", max: found.count })];
    case "unit_area":
      return [goal({ subject: "typology_area", typology: found.typology, min: found.area, max: found.area })];
    default:
      return [];
  }
}

/** Deux valeurs différentes pour la même règle : souvent, un règlement qui décrit plusieurs zones. */
export function conflictsIn(readings: readonly Reading[]): Set<number> {
  const places = new Map<string, number[]>();
  readings.forEach(({ found }, i) => {
    const key = found.kind === "requirement" ? (found.requirement.subject === "note" ? null : requirementKey(found.requirement)) : ["mix", "total"].includes(found.kind) ? "program" : found.kind;
    if (key !== null) places.set(key, [...(places.get(key) ?? []), i]);
  });
  return new Set([...places].flatMap(([key, list]) => (list.length > 1 && key !== "unit_area" && key !== "program" ? list : [])));
}
