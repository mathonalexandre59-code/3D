import { z } from "zod";
import { MAX_KEEP_OUTS, keepOutSchema, landSchema } from "./land";
import { MAX_SIZE, coordinate, pointSchema, type SitePoint } from "./point";

export { pointSchema, type SitePoint } from "./point";

/*
 * Le terrain du projet, et la place des bâtiments dessus. Uniquement des FAITS : sa forme, ses rues,
 * son orientation, ses accès. Les règles (hauteur, retraits, espaces verts…) sont des consignes
 * (`src/domain/requirements`). Tout ce qui se mesure (emprise, places, espaces verts) est recalculé
 * par `measureSite` : rien de calculé n'est enregistré ici.
 *
 * Repère, en mètres : `x` vers la droite et `y` vers le bas, comme sur un plan. Dans la maquette,
 * `y` devient l'axe `z`. Un bâtiment d'angle 0 a sa façade avant, celle des entrées, vers le bas.
 */
export const SITE_LIMITS = { maxPoints: 40, maxSize: MAX_SIZE, minArea: 50, maxArea: 200_000, maxBuildings: 6 } as const;

const edgeIndex = z.number().int().min(0).max(SITE_LIMITS.maxPoints - 1);

/** Un point sur le contour : le côté, et la position le long de ce côté, de 0 à 1. */
export const accessSchema = z.object({ edge: edgeIndex, at: z.number().min(0).max(1) });
export type Access = z.infer<typeof accessSchema>;

export const placementSchema = z.object({
  /** Centre du bâtiment. */
  x: coordinate,
  y: coordinate,
  /** En degrés, dans le sens des aiguilles d'une montre. */
  angle: z.number().min(-360).max(360),
  /** Part des logements de chaque niveau. Le total des parts vaut environ 1. */
  share: z.number().min(0.02).max(1),
});
export type Placement = z.infer<typeof placementSchema>;

/** Les partis d'implantation que l'étude sait chercher. `custom` : déplacée à la main. */
export const LAYOUT_KINDS = ["street", "back", "perpendicular", "parallel", "corner", "blocks", "custom"] as const;
export type LayoutKind = (typeof LAYOUT_KINDS)[number];
export const LAYOUT_LABELS: Record<LayoutKind, { name: string; help: string }> = {
  street: { name: "Le long de la rue", help: "Un seul bâtiment, face à la rue. Le terrain reste libre derrière lui." },
  back: { name: "En retrait", help: "Un seul bâtiment, au fond du terrain. L'espace libre est côté rue." },
  perpendicular: { name: "Perpendiculaire à la rue", help: "Un seul bâtiment, dans la profondeur du terrain." },
  parallel: { name: "Deux bâtiments parallèles", help: "L'un sur la rue, l'autre derrière, avec un cœur d'îlot entre les deux." },
  corner: { name: "Deux bâtiments en équerre", help: "L'un sur la rue, l'autre en retour, autour d'un espace commun." },
  blocks: { name: "Petits immeubles séparés", help: "Plusieurs bâtiments courts, avec des passages et des vues entre eux." },
  custom: { name: "Implantation personnalisée", help: "Placée à la main sur le terrain." },
};

export const siteSchema = z
  .object({
    /** Le contour, dans l'ordre. Le premier côté va du point 0 au point 1. */
    outline: z.array(pointSchema).min(3).max(SITE_LIMITS.maxPoints),
    /** Vrai si seule la surface est connue : la forme est alors un rectangle supposé. */
    assumedShape: z.boolean(),
    /** Les côtés qui longent une rue. */
    streets: z.array(edgeIndex).max(SITE_LIMITS.maxPoints),
    /** Direction du nord, en degrés depuis le haut du plan, dans le sens des aiguilles d'une montre. `null` : inconnue. */
    north: z.number().min(0).max(360).nullable(),
    /** Latitude, pour la course du soleil. `null` : la commune n'est pas choisie. */
    latitude: z.number().min(-90).max(90).nullable(),
    /** Entrée des véhicules et des piétons. `null` : placée par l'application au milieu de la rue. */
    vehicleAccess: accessSchema.nullable(),
    pedestrianAccess: accessSchema.nullable(),
    parking: z.enum(["surface", "underground"]),
    /** Référence cadastrale ou adresse, telle que l'utilisateur l'écrit. */
    reference: z.string().trim().max(200),
    /** Relevé des services publics, si la parcelle a été choisie sur la carte. `null` : terrain déclaré à la main. */
    land: landSchema.nullable().default(null),
    /** Les parties où l'on ne construit pas. */
    keepOut: z.array(keepOutSchema).max(MAX_KEEP_OUTS).default([]),
    kind: z.enum(LAYOUT_KINDS),
    buildings: z.array(placementSchema).min(1).max(SITE_LIMITS.maxBuildings),
  })
  .superRefine((site, ctx) => {
    const problem = siteProblem(site);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
export type Site = z.infer<typeof siteSchema>;

/** Surface signée : positive quand le contour tourne dans le sens des aiguilles d'une montre à l'écran. */
export const signedArea = (outline: readonly SitePoint[]) =>
  outline.reduce((sum, p, i) => {
    const q = outline[(i + 1) % outline.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0) / 2;

const cross = (o: SitePoint, a: SitePoint, b: SitePoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** Deux segments qui se coupent franchement (une extrémité commune ne compte pas). */
export function segmentsCross(a: SitePoint, b: SitePoint, c: SitePoint, d: SitePoint): boolean {
  const [d1, d2, d3, d4] = [cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)];
  return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
}

/** Ce qui rend un contour inutilisable, en clair, ou `null`. */
export function outlineProblem(outline: readonly SitePoint[]): string | null {
  const n = outline.length;
  if (n < 3) return "Un terrain a au moins trois côtés.";
  for (let i = 0; i < n; i++) {
    const [a, b] = [outline[i], outline[(i + 1) % n]];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1) return "Deux sommets du terrain sont à moins d'un mètre l'un de l'autre.";
    for (let j = i + 1; j < n; j++) if (segmentsCross(a, b, outline[j], outline[(j + 1) % n])) return "Les côtés du terrain se croisent.";
  }
  const area = Math.abs(signedArea(outline));
  if (area < SITE_LIMITS.minArea) return `Le terrain doit faire au moins ${SITE_LIMITS.minArea} m².`;
  if (area > SITE_LIMITS.maxArea) return `Le terrain est limité à ${SITE_LIMITS.maxArea.toLocaleString("fr-FR")} m².`;
  return null;
}

export function siteProblem(site: Pick<Site, "outline" | "streets" | "vehicleAccess" | "pedestrianAccess">): string | null {
  const edges = site.outline.length;
  const used = [...site.streets, site.vehicleAccess?.edge ?? 0, site.pedestrianAccess?.edge ?? 0];
  if (used.some((e) => e >= edges)) return "Une rue ou un accès est placé sur un côté qui n'existe pas.";
  return outlineProblem(site.outline);
}
