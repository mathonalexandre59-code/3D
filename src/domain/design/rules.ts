import type { DesignSettings, Level } from "./settings";

export const THEMES = {
  structure: "Structure et murs porteurs",
  networks: "Gaines, eau et évacuations",
  size: "Dimensions des pièces",
  access: "Accessibilité",
  circulation: "Circulations",
  light: "Fenêtres et éclairage naturel",
  ventilation: "Ventilation",
  layout: "Usage et mobilier",
  cost: "Travaux et coûts",
} as const;
export type Theme = keyof typeof THEMES;

/** Le texte officiel dont un seuil est tiré. */
export interface Source {
  label: string;
  url: string;
}
const legifrance = (path: string) => `https://www.legifrance.gouv.fr/${path}`;
export const SOURCES = {
  decency: { label: "Décret n° 2002-120 du 30 janvier 2002, art. 4 (logement décent)", url: legifrance("loda/article_lc/LEGIARTI000043842463") },
  access: { label: "Arrêté du 24 décembre 2015, art. 11 (accessibilité des logements neufs)", url: legifrance("jorf/id/JORFTEXT000031692481") },
  turning: { label: "Arrêté du 24 décembre 2015, art. 13 (logements accessibles)", url: legifrance("loda/article_lc/LEGIARTI000039239989") },
  light: { label: "Code de la construction, ancien art. R. 111-10, recodifié en 2021", url: legifrance("codes/article_lc/LEGIARTI000006896346") },
  windows: { label: "Arrêté du 4 août 2021, art. 23 (RE2020)", url: legifrance("loda/article_lc/LEGIARTI000043938753") },
  air: { label: "Arrêté du 24 mars 1982, art. 1 et 2 (aération des logements)", url: legifrance("loda/article_lc/LEGIARTI000006830556") },
  occupancy: { label: "Code de la construction, art. R. 156-1", url: legifrance("codes/article_lc/LEGIARTI000043819221") },
  fire: { label: "Arrêté du 31 janvier 1986 (sécurité incendie des bâtiments d'habitation)", url: legifrance("loda/article_lc/LEGIARTI000038933527") },
} as const satisfies Record<string, Source>;

export interface Rule {
  theme: Theme;
  title: string;
  /** Ce que la règle regarde, en une phrase. */
  help: string;
  level: Level;
  value?: { default: number; min: number; max: number; step: number; unit: "m" | "m²" | "%" };
  /** `null` : un repère de conception, à régler selon le projet, et non un texte officiel. */
  source: Source | null;
}

/**
 * Le catalogue des règles. Chaque projet peut changer leur niveau et leur seuil.
 *
 * Un seuil tiré d'un texte cite ce texte. Le contrôle porte sur un dessin simplifié : il aide à
 * concevoir, il ne vaut jamais conformité.
 */
export const RULES = {
  "bearing-wall": {
    theme: "structure",
    title: "Mur porteur conservé",
    help: "Un mur indiqué comme porteur ne peut être ni déplacé, ni raccourci, ni supprimé.",
    level: "blocking",
    source: null,
  },
  column: {
    theme: "structure",
    title: "Poteau conservé",
    help: "Un poteau ne peut être ni déplacé ni supprimé, et ne se trouve pas dans le passage d'une porte.",
    level: "blocking",
    source: null,
  },
  "bearing-opening": {
    theme: "structure",
    title: "Porte dans un mur porteur",
    help: "Ouvrir un mur porteur demande une étude de structure.",
    level: "warning",
    source: null,
  },
  "wall-nature": {
    theme: "structure",
    title: "Nature des murs à confirmer",
    help: "Signale les cloisons déplacées ou supprimées dont personne n'a confirmé qu'elles ne portent rien.",
    level: "info",
    source: null,
  },
  shaft: {
    theme: "networks",
    title: "Gaine technique conservée",
    help: "Une gaine dessert tous les niveaux : elle ne peut être ni déplacée, ni supprimée, ni barrée par une porte.",
    level: "blocking",
    source: null,
  },
  "wet-distance": {
    theme: "networks",
    title: "Pièces d'eau près d'une gaine",
    help: "Distance entre une pièce d'eau et la gaine la plus proche, dès qu'une gaine est renseignée.",
    level: "warning",
    value: { default: 2, min: 0, max: 10, step: 0.5, unit: "m" },
    source: null,
  },
  "wet-moved": {
    theme: "networks",
    title: "Pièce d'eau déplacée",
    help: "Signale une cuisine, une salle de bains ou des WC prévus là où il n'y avait pas d'eau.",
    level: "warning",
    source: null,
  },
  "main-room": {
    theme: "size",
    title: "Au moins une grande pièce",
    help: "Surface de la plus grande pièce de séjour ou de sommeil.",
    level: "blocking",
    value: { default: 9, min: 7, max: 40, step: 0.5, unit: "m²" },
    source: SOURCES.decency,
  },
  bedroom: {
    theme: "size",
    title: "Surface minimale d'une chambre",
    help: "Repère à fixer selon votre cahier des charges.",
    level: "warning",
    value: { default: 9, min: 5, max: 30, step: 0.5, unit: "m²" },
    source: null,
  },
  living: {
    theme: "size",
    title: "Surface minimale du séjour",
    help: "Cuisine comprise si elle est ouverte. Repère à fixer selon votre cahier des charges.",
    level: "warning",
    value: { default: 16, min: 9, max: 80, step: 1, unit: "m²" },
    source: null,
  },
  occupancy: {
    theme: "size",
    title: "Nombre d'habitants",
    help: "Nombre d'habitants que permet la surface du logement : 14 m² pour chacun des quatre premiers, 10 m² ensuite.",
    level: "info",
    source: SOURCES.occupancy,
  },
  "door-width": {
    theme: "access",
    title: "Largeur des portes intérieures",
    help: "Largeur minimale d'une porte ou d'un passage.",
    level: "warning",
    value: { default: 0.8, min: 0.6, max: 1.2, step: 0.01, unit: "m" },
    source: SOURCES.access,
  },
  "turning-space": {
    theme: "access",
    title: "Demi-tour en fauteuil dans la salle de bains",
    help: "Diamètre libre de tout meuble. Demandé dans les logements dits accessibles : au moins 20 % des logements d'un immeuble collectif neuf (loi ELAN).",
    level: "info",
    value: { default: 1.5, min: 0.9, max: 2, step: 0.1, unit: "m" },
    source: SOURCES.turning,
  },
  "circulation-width": {
    theme: "circulation",
    title: "Largeur des couloirs",
    help: "Largeur libre de l'entrée et des couloirs, entre les murs.",
    level: "warning",
    value: { default: 0.9, min: 0.7, max: 2, step: 0.05, unit: "m" },
    source: SOURCES.access,
  },
  "natural-light": {
    theme: "light",
    title: "Fenêtre dans chaque pièce de vie",
    help: "Un séjour ou une chambre doit avoir une fenêtre sur l'extérieur.",
    level: "blocking",
    source: SOURCES.light,
  },
  "window-ratio": {
    theme: "light",
    title: "Part des fenêtres",
    help: "Surface des fenêtres dessinées, rapportée à la surface habitable du logement. Le texte demande un sixième, avec des exceptions.",
    level: "info",
    value: { default: 16.7, min: 5, max: 40, step: 0.1, unit: "%" },
    source: SOURCES.windows,
  },
  facade: {
    theme: "light",
    title: "Façade redessinée",
    help: "Signale un changement de fenêtres ou de porte palière.",
    level: "warning",
    source: null,
  },
  ventilation: {
    theme: "ventilation",
    title: "Entrées et sorties d'air",
    help: "Rappelle les pièces où l'air doit entrer et celles d'où il doit sortir.",
    level: "info",
    source: SOURCES.air,
  },
  works: {
    theme: "cost",
    title: "Quantités et coût des modifications",
    help: "Mètres de cloison et nombre de portes, par rapport au plan enregistré. Le coût n'apparaît que si vous donnez vos prix.",
    level: "info",
    source: null,
  },
} as const satisfies Record<string, Rule>;
export type RuleId = keyof typeof RULES;
export const RULE_IDS = Object.keys(RULES) as RuleId[];

/** Une règle telle qu'elle s'applique à ce projet. */
export function ruleFor(settings: DesignSettings, id: RuleId): Omit<Rule, "level"> & { level: Level | "off"; threshold: number } {
  const rule: Rule = RULES[id];
  const own = settings.rules[id];
  return { ...rule, level: own?.level ?? rule.level, threshold: own?.value ?? rule.value?.default ?? 0 };
}

/** Ce que l'application ne vérifie pas. Toujours affiché avec les résultats. */
export const UNCHECKED: readonly { label: string; detail: string; source?: Source }[] = [
  { label: "Sécurité incendie", detail: "classement du bâtiment, désenfumage, dégagements, accès des secours", source: SOURCES.fire },
  { label: "Thermique et environnement", detail: "étude RE2020 : besoins, carbone, confort d'été", source: SOURCES.windows },
  { label: "Calcul de structure", detail: "portées, descentes de charges, renforts" },
  { label: "Réseaux", detail: "pentes d'évacuation, diamètres, raccordement de la ventilation" },
  { label: "Acoustique", detail: "isolement entre logements et sur l'extérieur" },
  { label: "Urbanisme", detail: "plan local d'urbanisme, permis de construire" },
];
