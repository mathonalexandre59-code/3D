// Faux services publics pour les tests : un quartier inventé, au format de l'IGN et de Géorisques.
// Aucun appel extérieur. Les parcelles « ZZ » n'existent dans aucun cadastre.
//
//        ZZ 5 (jardins)
//  ZZ 4 | ZZ 1 | ZZ 2 | ZZ 3
//  ═══════ rue de l'Essai ═══════
//        ZZ 6 (en face)
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const ORIGIN = { lon: 3.06, lat: 50.63 };
const phi = (ORIGIN.lat * Math.PI) / 180;
/** Un mètre, en degrés, à cette latitude : la Terre n'est pas tout à fait une sphère. */
const [EAST, NORTH] = [1 / (111_412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi)), 1 / (111_132.95 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi))];
/** Mètres vers l'est et vers le nord, à partir du coin de la parcelle ZZ 1. */
export const place = (x, y) => [ORIGIN.lon + x * EAST, ORIGIN.lat + y * NORTH];
const box = (x0, y0, x1, y1) => ({ type: "Polygon", coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => place(x, y))] });
const feature = (properties, geometry = null) => ({ type: "Feature", geometry, properties });
const collection = (...features) => ({ type: "FeatureCollection", features });

export const parcelId = (number) => `59350000ZZ${String(number).padStart(4, "0")}`;
const parcel = (number, x0, y0, x1, y1) =>
  feature({ idu: parcelId(number), code_insee: "59350", section: "ZZ", numero: String(number).padStart(4, "0"), com_abs: "000", nom_com: "Lille", contenance: Math.round((x1 - x0) * (y1 - y0)) }, box(x0, y0, x1, y1));
const PARCELS = [parcel(1, 0, 0, 30, 60), parcel(2, 30, 0, 62, 60), parcel(3, 62, 0, 95, 60), parcel(4, -30, 0, 0, 60), parcel(5, -30, 60, 95, 100), parcel(6, -30, -52, 95, -12)];

const building = (height, ...sides) => feature({ hauteur: height, etat_de_l_objet: "En service", construction_legere: false }, box(...sides));
const BUILDINGS = [building(9.2, 64, 2, 92, 14), building(6.1, -26, 3, -4, 13), building(null, -10, -40, 20, -28), building(4, 4, 40, 12, 48)];

const DOCUMENT = { partition: "DU_59350", gpu_doc_id: "0".repeat(32), datvalid: "20240315" };
const ZONES = [feature({ ...DOCUMENT, libelle: "UA", libelong: "Zone urbaine inventée pour les tests", nomfic: "59350_reglement_20240315.pdf" }, box(-200, -200, 300, 300))];
/** Un espace boisé au fond des parcelles ZZ 1 et ZZ 2. */
const WOODS = feature({ ...DOCUMENT, libelle: "Espace boisé classé", txt: "EBC", nomfic: null }, box(-5, 52, 70, 62));
const EASEMENTS = [feature({ ...DOCUMENT, suptype: "ac1", typeass: "Périmètre", nomsuplitt: "Chapelle de l'Essai", fichier: null })];
const RISK = (present, libelle, here) => ({ present, libelle, libelleStatutCommune: "Risque Existant - modéré", libelleStatutAdresse: here });
const RISKS = {
  url: "https://www.georisques.gouv.fr/mes-risques/connaitre-les-risques-pres-de-chez-moi/rapport2",
  risquesNaturels: { retraitGonflementArgile: RISK(true, "Retrait gonflement des argiles", "Risque Existant - important"), radon: RISK(false, "Radon", null) },
  risquesTechnologiques: { icpe: RISK(true, "Installations industrielles classées", "Risque non Concerné") },
};

const ADDRESS = (type, label, [lon, lat]) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { type, label, context: "59, Nord, Hauts-de-France" } });

function wfs(params) {
  const layer = params.get("TYPENAMES") ?? "";
  const filter = params.get("CQL_FILTER") ?? "";
  const whole = filter.startsWith("CONTAINS");
  if (layer.endsWith(":parcelle")) {
    if (params.has("BBOX")) return collection(...PARCELS);
    const ids = [...filter.matchAll(/59350000ZZ\d{4}/g)].map((m) => m[0]);
    const number = /numero='(\d{4})'/.exec(filter)?.[1];
    return collection(...PARCELS.filter(({ properties: p }) => ids.includes(p.idu) || (number === p.numero && filter.includes("'59350'") && filter.includes("section='ZZ'"))));
  }
  if (layer.endsWith(":batiment")) return collection(...BUILDINGS);
  if (layer.endsWith(":zone_urba")) return collection(...ZONES);
  if (layer.endsWith(":municipality")) return collection(feature({ insee: "59350", is_rnu: false }));
  if (layer.endsWith(":prescription_surf")) return collection(...(whole ? [] : [WOODS]));
  if (layer.endsWith(":assiette_sup_s")) return collection(...(whole ? EASEMENTS : []));
  return collection();
}

/** La réponse à une adresse, comme le ferait le vrai service. `null` : inconnue. */
export function landAnswer(address) {
  const url = new URL(address);
  const query = (url.searchParams.get("q") ?? "").toLowerCase();
  switch (url.pathname) {
    case "/wfs/ows":
      return wfs(url.searchParams);
    case "/geocodage/search":
      if (/introuvable/.test(query)) return collection();
      if (/essai/.test(query)) return collection(ADDRESS("housenumber", "10 Rue de l'Essai 59000 Lille", place(15, -2)));
      return collection(ADDRESS("municipality", "Lille", place(15, 30)));
    case "/geocodage/reverse":
      return collection(ADDRESS("housenumber", "12 Rue de l'Essai 59000 Lille", place(20, -2)));
    case "/altimetrie/1.0/calcul/alti/rest/elevation.json":
      return { elevations: (url.searchParams.get("lon") ?? "").split("|").map((_, i) => 21 + (i % 3) * 0.4) };
    case "/api/v1/resultats_rapport_risque":
      return RISKS;
    default:
      return null;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.argv[2]);
  // Géorisques est en panne pour la première lecture de la parcelle ZZ 3, et pour son second essai automatique.
  let outages = 2;
  createServer((request, response) => {
    const url = new URL(`http://127.0.0.1:${port}${request.url}`);
    const [lon] = (url.searchParams.get("latlon") ?? "").split(",").map(Number);
    if (lon > place(70, 0)[0] && outages-- > 0) return response.writeHead(503).end();
    const answer = request.url === "/" ? {} : landAnswer(url.href);
    response.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" });
    response.end(JSON.stringify(answer ?? {}));
  }).listen(port, "127.0.0.1");
}
