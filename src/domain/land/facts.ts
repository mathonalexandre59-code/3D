import { z } from "zod";
import { normalize } from "../assistant/normalize";
import { LAND_LIMITS, PARCEL_ID, type BuiltShape, type Constraint, type ConstraintKind, type Land } from "../site/land";
import { distanceToSegment, polygonArea } from "../site/geometry";
import { MAX_SIZE } from "../site/point";
import { cutOut, overlap, regionArea, regionsArea, simplify, unite, type Region } from "../site/polygons";
import type { Site, SitePoint } from "../site/schema";
import { boundsOf, frameAt, type Bounds, type LonLat } from "./frame";
import { mergeParcels, publicSides } from "./plot";

/*
 * Des réponses des services publics aux faits du projet. Rien n'est interprété : on convertit, on
 * découpe à la forme du terrain et on range. Une réponse absente ou illisible devient une ligne de
 * « ce qui n'a pas pu être lu ».
 */

// ─────────────────────────── Les réponses ───────────────────────────

const position = z.array(z.number()).min(2);
const ring = z.array(position);
const geometrySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Polygon"), coordinates: z.array(ring) }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(ring)) }),
  z.object({ type: z.literal("Point"), coordinates: position }),
  z.object({ type: z.literal("MultiPoint"), coordinates: z.array(position) }),
  z.object({ type: z.literal("LineString"), coordinates: ring }),
  z.object({ type: z.literal("MultiLineString"), coordinates: z.array(ring) }),
]);
const collectionSchema = z.object({
  features: z.array(z.object({ geometry: geometrySchema.nullish(), properties: z.record(z.string(), z.unknown()).nullish() })),
});
export interface MapFeature {
  /** Les contours extérieurs, en degrés. Vide pour un point ou une ligne. */
  rings: LonLat[][];
  properties: Record<string, unknown>;
}
/** `null` si la réponse n'a pas la forme attendue. */
export function readFeatures(raw: unknown): MapFeature[] | null {
  const parsed = collectionSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data.features.map(({ geometry, properties }) => {
    const polygons = geometry?.type === "Polygon" ? [geometry.coordinates] : geometry?.type === "MultiPolygon" ? geometry.coordinates : [];
    return {
      rings: polygons.flatMap(([outer]) => (outer && outer.length >= 4 ? [outer.slice(0, -1).map(([x, y]): LonLat => [x, y])] : [])),
      properties: properties ?? {},
    };
  });
}

/** Un champ de texte. Certains documents ont été enregistrés avec le mauvais alphabet : « HÃ´tel ». */
export function textOf(value: unknown, max = 200): string {
  let text = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  if (/Ã[\u0080-\u00bf]/.test(text)) {
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    const fixed = [...text].every((c) => c.charCodeAt(0) < 256) ? new TextDecoder().decode(bytes) : text;
    if (!fixed.includes("\ufffd")) text = fixed;
  }
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trim()}…` : clean;
}
/** « 20251017 » → « 2025-10-17 ». `null` si ce n'est pas une date. */
export function dateOf(value: unknown): string | null {
  const digits = textOf(value).replace(/-/g, "").slice(0, 8);
  if (!/^(?:19|20)\d{6}$/.test(digits)) return null;
  const iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
  return z.iso.date().safeParse(iso).success ? iso : null;
}

// ─────────────────────────── Les parcelles ───────────────────────────

export interface MapParcel {
  id: string;
  area: number | null;
  commune: { code: string; name: string };
  rings: LonLat[][];
}
export function readParcels(raw: unknown): MapParcel[] | null {
  const features = readFeatures(raw);
  return (
    features?.flatMap(({ rings, properties }) => {
      const id = textOf(properties.idu);
      if (!PARCEL_ID.test(id) || rings.length === 0) return [];
      const area = Number(properties.contenance);
      return [{ id, area: Number.isFinite(area) && area > 0 ? area : null, commune: { code: id.slice(0, 5), name: textOf(properties.nom_com, 100) }, rings }];
    }) ?? null
  );
}

export type PlotReading =
  | { ok: true; plot: Plot }
  | { ok: false; message: string };
export interface Plot {
  anchor: { lon: number; lat: number };
  outline: SitePoint[];
  parcels: MapParcel[];
  /** Vrai si une parcelle enclavée au milieu du terrain n'en fait pas partie. */
  hasHoles: boolean;
}
/** Réunit les parcelles choisies en un terrain, dans un plan en mètres dont le nord est en haut. */
export function plotFrom(parcels: readonly MapParcel[]): PlotReading {
  if (parcels.length === 0) return { ok: false, message: "Cette parcelle n'a pas été trouvée au cadastre." };
  if (parcels.length > LAND_LIMITS.parcels) return { ok: false, message: `Un terrain est limité à ${LAND_LIMITS.parcels} parcelles.` };
  const points = parcels.flatMap((p) => p.rings.flat());
  const [west, , , north] = boundsOf(points);
  // L'origine est le coin haut gauche : toutes les coordonnées du terrain sont positives.
  const anchor = { lon: Math.round(west * 1e7) / 1e7, lat: Math.round(north * 1e7) / 1e7 };
  const { toPlan } = frameAt(anchor);
  const merged = mergeParcels(parcels.flatMap((p) => p.rings.map((r) => r.map(toPlan))));
  return merged.ok ? { ok: true, plot: { anchor, outline: merged.outline, parcels: [...parcels], hasHoles: merged.hasHoles } } : merged;
}

// ─────────────────────────── Autour du terrain ───────────────────────────

const round = (p: SitePoint): SitePoint => ({ x: Math.round(p.x * 10) / 10 + 0, y: Math.round(p.y * 10) / 10 + 0 });

/** Les voisins, découpés au cadre utile : un champ de 20 hectares n'est pas gardé en entier. */
function aroundShapes(outline: readonly SitePoint[], rings: readonly LonLat[][], anchor: Plot["anchor"], tolerance: number): SitePoint[][] {
  const { toPlan } = frameAt(anchor);
  const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
  const reach = LAND_LIMITS.reach;
  const [x0, x1, y0, y1] = [Math.min(...xs) - reach, Math.max(...xs) + reach, Math.min(...ys) - reach, Math.max(...ys) + reach];
  const frame = { outer: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], holes: [] };
  return rings.flatMap((r) => {
    const placed = r.map(toPlan);
    const isInside = placed.every((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1);
    const parts = isInside ? [placed] : overlap(placed, frame).map((region) => region.outer);
    return parts
      .map((part) => simplify(part, tolerance).map(round))
      .filter((part) => part.length >= 3 && part.length <= LAND_LIMITS.points && polygonArea(part) > 2 && part.every((p) => Math.abs(p.x) <= MAX_SIZE && Math.abs(p.y) <= MAX_SIZE));
  });
}
/** Les morceaux utiles d'une forme découpée. */
const piecesOf = (regions: readonly Region[]) =>
  regions.filter((r) => regionArea(r) > 2).map(({ outer }) => simplify(outer, 0.2).map(round)).filter((part) => part.length >= 3 && part.length <= LAND_LIMITS.points && polygonArea(part) > 2);
const awayFrom = (outline: readonly SitePoint[], p: SitePoint) => Math.min(...outline.map((a, i) => distanceToSegment(p, a, outline[(i + 1) % outline.length])));
/** Les plus proches d'abord : s'il y en a trop, ce sont les plus lointains qui manquent. */
const nearest = <T>(outline: readonly SitePoint[], items: readonly T[], shape: (item: T) => readonly SitePoint[]) =>
  items
    .map((item) => ({ item, away: Math.min(...shape(item).map((p) => awayFrom(outline, p))) }))
    .sort((a, b) => a.away - b.away)
    .slice(0, LAND_LIMITS.around)
    .map(({ item }) => item);

// ─────────────────────────── Les contraintes ───────────────────────────

const GPU = "Géoportail de l'urbanisme";
/** Les dossiers publiés : adresse officielle d'un document à partir de son nom. */
function documentUrl(properties: Record<string, unknown>, file: unknown): string | null {
  const [partition, id, name] = [textOf(properties.partition), textOf(properties.gpu_doc_id), textOf(file, 300)];
  if (!/^[\w-]{3,80}$/.test(partition) || !/^[0-9a-f]{32}$/.test(id) || !/^[^\s/\\?]+\.pdf(?:#.*)?$/i.test(name)) return null;
  const [path, anchor] = name.split("#");
  return `https://data.geopf.fr/annexes/gpu/documents/${partition}/${id}/${encodeURIComponent(path)}${anchor ? `#${encodeURIComponent(anchor).replace("%3D", "=")}` : ""}`;
}
const linkOf = (value: unknown): string | null => {
  const url = textOf(value, 600).replace(/^http:/, "https:");
  return z.url({ protocol: /^https$/ }).safeParse(url).success ? url : null;
};
/** La date écrite dans le nom d'un document : « 91377_reglement_20220519.pdf ». */
const fileDate = (value: unknown) => dateOf(/_((?:19|20)\d{6})(?=[_.])/.exec(textOf(value, 300))?.[1]);

const PLANS: Record<string, string> = { PSMV: "Plan de sauvegarde et de mise en valeur" };

/** Ce que désigne une servitude, d'après la nomenclature nationale. */
const EASEMENTS: Record<string, { label: string; detail?: string }> = {
  a1: { label: "Protection des bois et forêts" },
  a4: { label: "Passage le long d'un cours d'eau" },
  a5: { label: "Canalisation publique d'eau ou d'assainissement" },
  ac1: { label: "Abords d'un monument historique", detail: "Un projet y est en principe soumis à l'accord de l'architecte des Bâtiments de France." },
  ac2: { label: "Site inscrit ou classé" },
  ac3: { label: "Réserve naturelle" },
  ac4: { label: "Site patrimonial remarquable", detail: "Un projet y est en principe soumis à l'accord de l'architecte des Bâtiments de France." },
  as1: { label: "Protection d'un captage d'eau potable" },
  el3: { label: "Halage et marchepied le long d'un cours d'eau" },
  el5: { label: "Visibilité sur la voie publique" },
  el7: { label: "Alignement de voirie" },
  el9: { label: "Passage des piétons sur le littoral" },
  el11: { label: "Accès interdit sur une route express ou une déviation" },
  i1: { label: "Canalisation de matières dangereuses" },
  i3: { label: "Canalisation de gaz" },
  i4: { label: "Ligne électrique" },
  i6: { label: "Mines et carrières" },
  int1: { label: "Voisinage d'un cimetière" },
  pm1: { label: "Plan de prévention des risques naturels" },
  pm2: { label: "Installation classée ou sol pollué" },
  pm3: { label: "Plan de prévention des risques technologiques" },
  pm4: { label: "Zone de rétention d'eau" },
  pt1: { label: "Protection d'un centre radioélectrique contre les perturbations" },
  pt2: { label: "Protection d'une liaison radioélectrique contre les obstacles" },
  pt3: { label: "Réseau de télécommunications" },
  t1: { label: "Voisinage d'une voie ferrée" },
  t4: { label: "Balisage aéronautique" },
  t5: { label: "Dégagement aéronautique" },
  t7: { label: "Installations soumises à autorisation autour d'un aérodrome" },
};

interface Zone {
  outline: readonly SitePoint[];
  area: number;
  anchor: Plot["anchor"];
}
/** La part du terrain couverte, et son dessin quand elle n'en couvre qu'une partie. */
function cover({ outline, area, anchor }: Zone, rings: readonly LonLat[][]): Pick<Constraint, "areas" | "coverage"> {
  const { toPlan } = frameAt(anchor);
  // Réunies d'abord : deux périmètres qui se recouvrent ne comptent pas deux fois.
  const parts = unite(rings.flatMap((r) => overlap(r.map(toPlan), { outer: [...outline], holes: [] }).map((region) => region.outer)));
  const coverage = Math.min(1, parts.reduce((sum, p) => sum + regionArea(p), 0) / area);
  if (coverage > 0.99) return { areas: [], coverage: 1 };
  const areas = parts
    .sort((a, b) => regionArea(b) - regionArea(a))
    .map((p) => simplify(p.outer, 0.15).map(round))
    .filter((p) => p.length >= 3 && p.length <= LAND_LIMITS.points)
    .slice(0, LAND_LIMITS.areas);
  return { areas, coverage: Math.round(coverage * 1000) / 1000 };
}
/** Un voisin qui touche seulement la limite n'est pas une contrainte du terrain. */
const TOUCH = 0.004;

/** Les réponses, avec `null` pour un service qui n'a pas répondu. */
export interface LandAnswers {
  neighbours: unknown;
  buildings: unknown;
  zones: unknown;
  /** Une carte communale, quand il n'y a pas de PLU. */
  sectors: unknown;
  municipality: unknown;
  /** Prescriptions et informations en surface, puis en ligne et en point. */
  prescriptions: unknown[];
  informations: unknown[];
  easements: unknown[];
  risks: unknown;
  /** Altitudes relevées sur le terrain, en mètres. */
  altitudes: unknown;
  address: string;
}

export function zoningFrom(answers: Pick<LandAnswers, "zones" | "sectors" | "municipality">, zone: Zone, missing: string[]): Constraint[] {
  const zones = readFeatures(answers.zones);
  if (!zones) {
    missing.push("Le zonage du PLU : le Géoportail de l'urbanisme n'a pas répondu.");
    return [];
  }
  const list = zones.flatMap(({ rings, properties: p }, i): Constraint[] => {
    const code = textOf(p.libelle, 60);
    const place = cover(zone, rings);
    if (code === "" || (place.coverage ?? 1) < TOUCH) return [];
    const partition = textOf(p.partition);
    return [{
      id: `zone-${i}`, kind: "zoning", code, label: `Zone ${code.replace(/^zone\s+/i, "")}`,
      detail: [textOf(p.libelong, 300), PLANS[partition.split("_")[0]] ?? ""].filter((t) => t !== "" && t !== code).join(". "),
      url: documentUrl(p, p.nomfic) ?? linkOf(p.urlfic),
      source: GPU, date: fileDate(p.nomfic) ?? dateOf(p.datvalid), ...place,
    }];
  });
  if (list.length > 0) return list;
  const sectors = (readFeatures(answers.sectors) ?? []).flatMap(({ rings, properties: p }, i): Constraint[] => {
    const place = cover(zone, rings);
    if ((place.coverage ?? 1) < TOUCH) return [];
    return [{ id: `sector-${i}`, kind: "zoning", code: textOf(p.typesect, 60), label: textOf(p.libelle, 180) || "Secteur de la carte communale", detail: "Carte communale", url: documentUrl(p, p.nomfic) ?? linkOf(p.urlfic), source: GPU, date: fileDate(p.nomfic) ?? dateOf(p.datvalid), ...place }];
  });
  if (sectors.length > 0) return sectors;
  const isNational = readFeatures(answers.municipality)?.some(({ properties }) => properties.is_rnu === true);
  if (isNational) {
    return [{ id: "zone-rnu", kind: "zoning", code: "RNU", label: "Règlement national d'urbanisme", detail: "La commune n'a pas de plan local d'urbanisme : les règles nationales s'appliquent. Voyez la mairie avant toute étude.", url: null, source: GPU, date: null, areas: [], coverage: null }];
  }
  missing.push("Le zonage : le PLU de cette commune n'est pas publié sur le Géoportail de l'urbanisme. Demandez-le à la mairie.");
  return [];
}

/** Un élément du plan avant mesure. `rings` vide et `isWhole` : il couvre tout le terrain. */
interface RawItem extends Omit<Constraint, "id" | "areas" | "coverage"> {
  key: string;
  name: string;
  rings: LonLat[][];
  isWhole: boolean;
}
const rawItem = (features: MapFeature[] | null, shape: number, read: (properties: Record<string, unknown>) => Omit<RawItem, "rings" | "isWhole"> | null): RawItem[] =>
  (features ?? []).flatMap(({ rings, properties }) => {
    const item = read(properties);
    // En ligne ou en point : on sait seulement qu'il touche le terrain.
    return item ? [{ ...item, rings: shape > 0 ? [] : rings, isWhole: shape === 0 && rings.length === 0 }] : [];
  });

const planItems = (kind: "prescription" | "information", collections: readonly unknown[]): RawItem[] =>
  collections.flatMap((raw, shape) =>
    rawItem(readFeatures(raw), shape, (p) => {
      const [label, short] = [textOf(p.libelle, 200), textOf(p.txt, 60)];
      if (label === "" && short === "") return null;
      return { key: `${kind} ${normalize(label || short)}`, name: "", kind, code: short, label: label || short, detail: "", url: documentUrl(p, p.nomfic) ?? linkOf(p.urlfic), source: GPU, date: fileDate(p.nomfic) ?? dateOf(p.datvalid) };
    }),
  );

const easementItems = (collections: readonly unknown[]): RawItem[] =>
  collections.flatMap((raw, shape) =>
    rawItem(readFeatures(raw), shape, (p) => {
      const type = textOf(p.suptype, 12).toUpperCase();
      if (type === "") return null;
      const known = EASEMENTS[type.toLowerCase()];
      return { key: `easement ${type}`, name: textOf(p.nomsuplitt, 120), kind: "easement", code: type, label: known?.label ?? `Servitude ${type}`, detail: known?.detail ?? "", url: documentUrl(p, p.fichier) ?? linkOf(p.urlreg), source: GPU, date: fileDate(p.fichier) ?? dateOf(p.datesrcass) };
    }),
  );

const MAX_NAMES = 5;
/** Les éléments de même nature n'en font qu'un : treize monuments voisins donnent une seule ligne. */
function grouped(items: readonly RawItem[], zone: Zone): Constraint[] {
  const groups = new Map<string, RawItem[]>();
  for (const item of items) groups.set(item.key, [...(groups.get(item.key) ?? []), item]);
  return [...groups.values()].flatMap((group): Constraint[] => {
    const [{ kind, code, label, detail, url, source, date }] = group;
    const rings = group.flatMap((item) => item.rings);
    const place = group.some((item) => item.isWhole) ? { areas: [], coverage: 1 } : rings.length > 0 ? cover(zone, rings) : { areas: [], coverage: null };
    if (place.coverage !== null && place.coverage < TOUCH) return [];
    const names = [...new Map(group.filter((item) => item.name !== "" && normalize(item.name) !== normalize(label)).map((item) => [normalize(item.name), item.name])).values()];
    const list = names.length === 0 ? "" : `${names.slice(0, MAX_NAMES).join(", ")}${names.length > MAX_NAMES ? `, et ${names.length - MAX_NAMES} autres` : ""}.`;
    return [{ id: "", kind, code, label, detail: [list, detail].filter(Boolean).join(" ").slice(0, 600), url, source, date, ...place }];
  });
}

const riskSchema = z.object({ present: z.boolean(), libelle: z.string(), libelleStatutCommune: z.string().nullish(), libelleStatutAdresse: z.string().nullish() });
const reportSchema = z.object({
  url: z.string().nullish(),
  risquesNaturels: z.record(z.string(), z.unknown()),
  risquesTechnologiques: z.record(z.string(), z.unknown()),
});
/** Le rapport de Géorisques porte sur un point : on garde ce qu'il dit de l'adresse, sinon de la commune. */
export function risksFrom(raw: unknown): Constraint[] | null {
  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) return null;
  const url = linkOf(parsed.data.url);
  return Object.entries({ ...parsed.data.risquesNaturels, ...parsed.data.risquesTechnologiques }).flatMap(([key, value]): Constraint[] => {
    const risk = riskSchema.safeParse(value);
    if (!risk.success || !risk.data.present) return [];
    const { libelle, libelleStatutAdresse: here, libelleStatutCommune: town } = risk.data;
    const level = (text: string | null | undefined) => /-\s*(.+)$/.exec(text ?? "")?.[1].trim().toLowerCase() ?? "";
    const isHere = /^risque (?:existant|concerne)/i.test(here ?? "");
    const isClear = /non concerne/i.test(here ?? "");
    const detail = isHere
      ? `Signalé à cette adresse${level(here) ? ` : niveau ${level(here)}` : ""}.`
      : isClear
        ? "Signalé sur la commune, pas à cette adresse."
        : `Signalé sur la commune${level(town) ? ` : niveau ${level(town)}` : ""}. Non connu à cette adresse.`;
    return [{ id: `risk-${key}`.slice(0, 80), kind: "risk", code: isHere ? "adresse" : "commune", label: textOf(libelle), detail, url, source: "Géorisques", date: null, areas: [], coverage: null }];
  });
}

const ORDER: ConstraintKind[] = ["zoning", "prescription", "easement", "risk", "information"];

export type LandFacts = Pick<Site, "outline" | "assumedShape" | "streets" | "north" | "latitude" | "reference"> & { land: Land };

/** Tout ce que l'on sait du terrain, prêt à être enregistré dans le programme. */
export function landFacts(plot: Plot, answers: LandAnswers, today: string): LandFacts {
  const { anchor, outline, parcels } = plot;
  const zone: Zone = { outline, area: polygonArea(outline), anchor };
  const missing: string[] = [];
  const chosen = new Set(parcels.map((p) => p.id));

  const others = readParcels(answers.neighbours)?.filter((p) => !chosen.has(p.id)) ?? null;
  if (!others) missing.push("Les parcelles voisines : le cadastre n'a pas répondu. Indiquez vous-même les côtés sur rue.");
  const neighbours = aroundShapes(outline, others?.flatMap((p) => p.rings) ?? [], anchor, 0.3);

  const built = readFeatures(answers.buildings);
  if (!built) missing.push("Les bâtiments voisins : la carte de l'IGN n'a pas répondu.");
  const [buildings, existing]: [BuiltShape[], BuiltShape[]] = [[], []];
  for (const { rings, properties } of built ?? []) {
    if (properties.etat_de_l_objet === "En ruine" || properties.construction_legere === true) continue;
    const measured = Number(properties.hauteur);
    const height = Number.isFinite(measured) && measured > 0 && measured < 400 ? Math.round(measured * 10) / 10 : null;
    for (const shape of aroundShapes(outline, rings, anchor, 0.4)) {
      const inside = overlap(shape, { outer: outline, holes: [] });
      const share = regionsArea(inside) / polygonArea(shape);
      // La carte des bâtiments et le cadastre ne se superposent pas au mètre près : un léger débord n'est pas un bâtiment du terrain.
      if (regionsArea(inside) < 0.5) buildings.push({ outline: shape, height });
      else {
        if (share > 0.15 && regionsArea(inside) > 5) existing.push(...piecesOf(inside).map((part) => ({ outline: part, height })));
        buildings.push(...piecesOf(cutOut(shape, [outline])).map((part) => ({ outline: part, height })));
      }
    }
  }

  const [prescriptions, informations, easements] = [answers.prescriptions, answers.informations, answers.easements];
  const zoning = zoningFrom(answers, zone, missing);
  if ([...prescriptions, ...informations].some((raw) => readFeatures(raw) === null)) missing.push("Une partie des règles du plan : le Géoportail de l'urbanisme n'a pas tout renvoyé.");
  if (easements.some((raw) => readFeatures(raw) === null)) missing.push("Une partie des servitudes : le Géoportail de l'urbanisme n'a pas tout renvoyé.");
  const risks = risksFrom(answers.risks);
  if (!risks) missing.push("Les risques : Géorisques n'a pas répondu.");
  const heights = z.array(z.number()).safeParse(answers.altitudes);
  const known = heights.success ? heights.data.filter((h) => h > -100 && h < 5000) : [];
  if (known.length === 0) missing.push("L'altitude du terrain.");

  const official = easementItems(easements);
  // Les plans recopient souvent les servitudes dans leurs annexes : une seule suffit.
  const isCopy = ({ code, label }: RawItem) => code === "[SUP]" || official.some((e) => new RegExp(`^${e.code}(?![\\w])`, "i").test(label));
  const constraints = [
    ...zoning,
    ...grouped(planItems("prescription", prescriptions), zone),
    ...grouped(official, zone),
    ...(risks ?? []),
    ...grouped(planItems("information", informations).filter((item) => !isCopy(item)), zone),
  ]
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (b.coverage ?? 0) - (a.coverage ?? 0))
    .slice(0, LAND_LIMITS.constraints)
    .map((c, i) => ({ ...c, id: `${c.kind}-${i + 1}` }));

  const land: Land = {
    anchor,
    parcels: parcels.map(({ id, area }) => ({ id, area })),
    address: textOf(answers.address),
    commune: parcels[0].commune,
    readAt: today,
    around: { parcels: nearest(outline, neighbours, (s) => s), buildings: nearest(outline, buildings, (b) => b.outline) },
    existing: [...existing].sort((a, b) => polygonArea(b.outline) - polygonArea(a.outline)).slice(0, LAND_LIMITS.existing),
    altitudes: known.length > 0 ? { low: Math.round(Math.min(...known) * 10) / 10, high: Math.round(Math.max(...known) * 10) / 10 } : null,
    constraints,
    missing,
  };
  return { outline, assumedShape: false, streets: others ? publicSides(outline, neighbours) : [], north: 0, latitude: Math.round(anchor.lat * 1000) / 1000, reference: land.address, land };
}

/** Vrai si un service était en panne pendant le relevé : le même relevé, plus tard, en dirait davantage. */
export const canReadAgain = ({ missing }: Pick<Land, "missing">) => missing.some((text) => /n'a pas (?:répondu|tout renvoyé)|^L'altitude/.test(text));

/** Un nouveau relevé des mêmes parcelles ne remplace l'ancien que s'il en dit plus. */
export const isBetterReading = (next: Land, previous: Land) => next.missing.length < previous.missing.length;

/** Le cadre de la carte à demander pour connaître les voisins. */
export const surroundings = ({ parcels }: Pick<Plot, "parcels">): Bounds => boundsOf(parcels.flatMap((p) => p.rings.flat()), LAND_LIMITS.reach);

// ─────────────────────────── Des règles chiffrées sur la carte ───────────────────────────

/** Une hauteur ou une emprise écrite dans le nom d'une prescription : à confirmer, jamais appliquée seule. */
export function rulesInLabel({ kind, label }: Pick<Constraint, "kind" | "label">): { subject: "height" | "floors" | "footprint_share" | "green_share"; min: number | null; max: number | null }[] {
  if (kind !== "prescription") return [];
  const text = normalize(label);
  const [subjectPart, ...rest] = text.split(":");
  const tail = rest.length > 0 ? rest[rest.length - 1] : subjectPart;
  if (/\bhauteurs?\b/.test(text)) {
    const levels = [...tail.matchAll(/r\+(\d{1,2})/g)].map((m) => ({ subject: "floors" as const, min: null, max: Number(m[1]) + 1 }));
    const heights = [...tail.replace(/r\+\d+/g, " ").matchAll(/(?<![\d.])(\d{1,3}(?:\.\d+)?)(?! ?%)(?![\d.])/g)].map((m) => Number(m[1])).filter((v) => v >= 3 && v <= 150);
    return [...levels, ...[...new Set(heights)].map((max) => ({ subject: "height" as const, min: null, max }))];
  }
  const share = /(\d{1,3}(?:\.\d+)?) ?%/.exec(tail);
  if (share && Number(share[1]) <= 100) {
    if (/emprise/.test(text)) return [{ subject: "footprint_share", min: null, max: Number(share[1]) }];
    if (/espaces? (?:verts?|libres?)|pleine terre/.test(text)) return [{ subject: "green_share", min: Number(share[1]), max: null }];
  }
  return [];
}
