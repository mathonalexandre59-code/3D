import "server-only";
import type { Bounds } from "@/domain/land";

/*
 * Les services publics interrogés, gratuits et sans clé :
 *  - la Géoplateforme de l'IGN : adresses, cadastre, bâtiments, altitudes, et les couches du
 *    Géoportail de l'urbanisme (zonage, prescriptions, servitudes) ;
 *  - Géorisques : les risques connus à une adresse.
 *
 * Seules une adresse ou des coordonnées sont envoyées : jamais le nom du projet ni celui de
 * l'utilisateur. Un service qui ne répond pas donne `null` : on le dit, on ne devine pas.
 */
const MAPS = () => process.env.LAND_MAPS_URL?.trim() || "https://data.geopf.fr";
const RISKS = () => process.env.LAND_RISKS_URL?.trim() || "https://www.georisques.gouv.fr";

const TIMEOUT_MS = 12_000;
/** Au-delà, la réponse n'est pas celle d'un terrain. */
const MAX_BYTES = 12_000_000;

async function readJson(address: URL, retries = 1): Promise<unknown> {
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json" }, cache: "no-store" });
    if (response.status >= 500 && retries > 0) return await readJson(address, retries - 1);
    if (!response.ok) throw new Error(`réponse ${response.status}`);
    if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("réponse trop lourde");
    return await response.json();
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    if (!isTimeout && retries > 0 && error instanceof TypeError) return readJson(address, retries - 1);
    // L'adresse complète contient des coordonnées : seul le service est noté dans le journal.
    console.error(`[terrain] ${address.host}${address.pathname} :`, error instanceof Error ? error.message : error);
    return null;
  }
}

function withParams(base: string, path: string, params: Record<string, string | number>): URL {
  const url = new URL(path, base);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  return url;
}

// ─────────────────────────── Couches de la carte ───────────────────────────

export type Layer =
  | "CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle"
  | "BDTOPO_V3:batiment"
  | `wfs_du:${"zone_urba" | "secteur_cc" | "municipality" | `${"prescription" | "info"}_${"surf" | "lin" | "pct"}`}`
  | `wfs_sup:assiette_sup_${"s" | "l" | "p"}`;

/** Les objets d'une couche qui répondent à une condition (langage CQL). `properties` : sans leur dessin. */
export const layer = (name: Layer, filter: string, { count = 200, properties }: { count?: number; properties?: string } = {}) =>
  readJson(
    withParams(MAPS(), "/wfs/ows", {
      SERVICE: "WFS", VERSION: "2.0.0", REQUEST: "GetFeature", OUTPUTFORMAT: "application/json", SRSNAME: "EPSG:4326",
      TYPENAMES: name, COUNT: count, CQL_FILTER: filter, ...(properties && { PROPERTYNAME: properties }),
    }),
  );

const degrees = (value: number) => value.toFixed(7);
/** Les objets d'une couche dans un cadre : ouest, sud, est, nord. */
export const layerIn = (name: Layer, bounds: Bounds, count: number, properties?: string) =>
  readJson(
    withParams(MAPS(), "/wfs/ows", {
      SERVICE: "WFS", VERSION: "2.0.0", REQUEST: "GetFeature", OUTPUTFORMAT: "application/json", SRSNAME: "EPSG:4326",
      TYPENAMES: name, COUNT: count, BBOX: `${bounds.map(degrees).join(",")},CRS:84`, ...(properties && { PROPERTYNAME: properties }),
    }),
  );

export const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;
export const polygonText = (points: readonly (readonly [number, number])[]) =>
  `SRID=4326;POLYGON((${[...points, points[0]].map(([lon, lat]) => `${degrees(lon)} ${degrees(lat)}`).join(",")}))`;

// ─────────────────────────── Adresses, altitudes, risques ───────────────────────────

export const geocode = (query: string, limit: number) => readJson(withParams(MAPS(), "/geocodage/search", { q: query, limit, index: "address" }));
export const addressAt = (lon: number, lat: number) => readJson(withParams(MAPS(), "/geocodage/reverse", { lon: degrees(lon), lat: degrees(lat), limit: 1, index: "address" }));
export const elevations = (points: readonly (readonly [number, number])[]) =>
  readJson(
    withParams(MAPS(), "/altimetrie/1.0/calcul/alti/rest/elevation.json", {
      resource: "ign_rge_alti_wld", delimiter: "|", zonly: "true", lon: points.map((p) => degrees(p[0])).join("|"), lat: points.map((p) => degrees(p[1])).join("|"),
    }),
  );
export const riskReport = (lon: number, lat: number) => readJson(withParams(RISKS(), "/api/v1/resultats_rapport_risque", { latlon: `${degrees(lon)},${degrees(lat)}` }));
