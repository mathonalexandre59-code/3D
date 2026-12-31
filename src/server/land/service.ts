import "server-only";
import { z } from "zod";
import {
  frameAt,
  landFacts,
  plotFrom,
  readParcels,
  readReference,
  surroundings,
  textOf,
  type Bounds,
  type FoundPlace,
  type LandReading,
  type LonLat,
  type MapParcel,
  type MapShape,
  type ParcelsAnswer,
  type PlaceSearch,
} from "@/domain/land";
import { labelPoint, parcelName } from "@/domain/site";
import { searchCommunes } from "@/domain/market";
import { loadCommunes } from "../market/files";
import { addressAt, elevations, geocode, layer, layerIn, polygonText, quoted, riskReport } from "./public-services";

const PARCELS = "CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle";
const UNAVAILABLE = "Le service de recherche de l'IGN ne répond pas. Réessayez dans un instant, ou dessinez le terrain vous-même.";

const centerOf = ({ rings }: Pick<MapParcel, "rings">): { lon: number; lat: number } => {
  // Au milieu de la parcelle, même en forme de L.
  const point = labelPoint(rings[0].map(([x, y]) => ({ x: x * 1e5, y: y * 1e5 })));
  return { lon: point.x / 1e5, lat: point.y / 1e5 };
};
const parcelPlace = (parcel: MapParcel): FoundPlace => ({
  label: `Parcelle ${parcelName(parcel.id)}${parcel.commune.name ? `, ${parcel.commune.name}` : ""}`,
  detail: parcel.area ? `Cadastre, ${parcel.area.toLocaleString("fr-FR")} m²` : "Cadastre",
  center: centerOf(parcel),
  parcelId: parcel.id,
});

const addressesSchema = z.object({
  features: z.array(z.object({
    geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]).rest(z.number()) }),
    properties: z.object({ label: z.string(), context: z.string().nullish(), type: z.string().nullish() }),
  })),
});
const KINDS: Record<string, string> = { housenumber: "Adresse", street: "Rue", locality: "Lieu-dit", municipality: "Commune" };

/** Une adresse, ou une référence cadastrale. `communeCode` : la commune du projet, si le texte n'en donne pas. */
export async function searchPlaces(query: string, communeCode: string | null): Promise<PlaceSearch> {
  const reference = readReference(query);
  if (reference) {
    const found = await searchReference(reference, communeCode);
    if (found) return found;
  }
  const answer = await geocode(query, 6);
  if (answer === null) return { status: "unavailable", message: UNAVAILABLE };
  const parsed = addressesSchema.safeParse(answer);
  if (!parsed.success) return { status: "unavailable", message: UNAVAILABLE };
  const places = parsed.data.features.map(({ geometry, properties }): FoundPlace => ({
    label: textOf(properties.label),
    detail: [KINDS[properties.type ?? ""] ?? "Adresse", textOf(properties.context)].filter(Boolean).join(", "),
    center: { lon: geometry.coordinates[0], lat: geometry.coordinates[1] },
    parcelId: null,
  }));
  return places.length > 0 ? { status: "found", places } : { status: "none", message: "Aucune adresse ne correspond. Vérifiez l'orthographe, ou écrivez la rue et la commune." };
}

async function searchReference(reference: NonNullable<ReturnType<typeof readReference>>, communeCode: string | null): Promise<PlaceSearch | null> {
  const { id, section, number, prefix, place } = reference;
  let filter: string;
  let town = "";
  if (id) filter = `idu=${quoted(id)}`;
  else {
    const communes = place ? searchCommunes([...(await loadCommunes()).values()], place, 3) : [];
    const codes = communes.length > 0 ? communes.map((c) => c.code) : place === "" && communeCode ? [communeCode] : [];
    if (codes.length === 0) {
      return place === "" ? { status: "none", message: "Ajoutez la commune : « AB 123, Roubaix ». Une même référence existe dans beaucoup de communes." } : null;
    }
    town = communes[0]?.name ?? "";
    filter = `code_insee IN (${codes.map(quoted).join(",")}) AND section=${quoted(section)} AND numero=${quoted(number)}${prefix === "000" ? "" : ` AND com_abs=${quoted(prefix)}`}`;
  }
  const parcels = readParcels(await layer(PARCELS, filter, { count: 8 }));
  if (!parcels) return { status: "unavailable", message: UNAVAILABLE };
  if (parcels.length > 0) return { status: "found", places: parcels.map(parcelPlace) };
  return { status: "none", message: `La parcelle ${id ? parcelName(id) : `${section.replace(/^0/, "")} ${Number(number)}`} n'existe pas au cadastre${town ? ` de ${town}` : ""}. Vérifiez la section et le numéro.` };
}

/** Au-delà, les parcelles seraient trop petites à l'écran pour être choisies. En degrés. */
const MAX_SPAN = 0.02;
const MAX_PARCELS = 1500;

export async function parcelsIn(bounds: Bounds): Promise<ParcelsAnswer> {
  const [west, south, east, north] = bounds;
  if (east - west > MAX_SPAN || north - south > MAX_SPAN) return { status: "ok", parcels: [], isPartial: true };
  const parcels = readParcels(await layerIn(PARCELS, bounds, MAX_PARCELS));
  if (!parcels) return { status: "unavailable" };
  return { status: "ok", isPartial: parcels.length >= MAX_PARCELS, parcels: parcels.map(({ id, area, rings }): MapShape => ({ id, area, rings: rings.map((r) => r.map(([x, y]): LonLat => [Math.round(x * 1e7) / 1e7, Math.round(y * 1e7) / 1e7])) })) };
}

type Collection = { features: unknown[] };
/** Deux réponses de la même couche. Si l'une manque, l'ensemble est incomplet : `null`. */
const together = (a: unknown, b: unknown): unknown => {
  const isCollection = (x: unknown): x is Collection => typeof x === "object" && x !== null && Array.isArray((x as Collection).features);
  return isCollection(a) && isCollection(b) ? { features: [...a.features, ...b.features] } : null;
};
const elevationsSchema = z.object({ elevations: z.array(z.number()) });

/** Tout ce que les services publics savent des parcelles choisies. `address` : l'adresse cherchée, si elle est connue. */
export async function readLand(ids: readonly string[], address: string, today: string): Promise<LandReading> {
  const answer = await layer(PARCELS, `idu IN (${ids.map(quoted).join(",")})`, { count: ids.length });
  const parcels = readParcels(answer);
  if (!parcels) return { status: "error", message: "Le cadastre ne répond pas. Réessayez dans un instant, ou dessinez le terrain vous-même." };
  if (parcels.length < ids.length) return { status: "error", message: "Une des parcelles choisies n'a pas été retrouvée au cadastre. Choisissez-la de nouveau sur la carte." };
  const reading = plotFrom(ids.map((id) => parcels.find((p) => p.id === id)!));
  if (!reading.ok) return { status: "error", message: reading.message };
  const { plot } = reading;
  const { toMap } = frameAt(plot.anchor);
  const outline = plot.outline.map(toMap);
  const [lon, lat] = toMap(labelPoint(plot.outline));
  const frame = surroundings(plot);

  const area = polygonText(outline);
  const touches = `INTERSECTS(the_geom,${area})`;
  const covers = `CONTAINS(the_geom,${area})`;
  /** Une surface qui couvre tout le terrain : son nom suffit. Une autre : on demande aussi son dessin. */
  const surface = async (name: Parameters<typeof layer>[0], properties: string) =>
    together(...(await Promise.all([layer(name, covers, { properties }), layer(name, `${touches} AND NOT ${covers}`, { count: 40 })])));
  const PLAN = "libelle,txt,nomfic,urlfic,partition,gpu_doc_id,datvalid";
  const EASEMENT = "suptype,typeass,nomsuplitt,fichier,urlreg,partition,gpu_doc_id,datesrcass";

  const [neighbours, buildings, zones, sectors, municipality, pSurf, pLin, pPct, iSurf, iLin, iPct, sSurf, sLin, sPct, risks, heights, reverse] = await Promise.all([
    layerIn(PARCELS, frame, 400),
    layerIn("BDTOPO_V3:batiment", frame, 400, "geometrie,hauteur,etat_de_l_objet,construction_legere"),
    layer("wfs_du:zone_urba", touches, { count: 20 }),
    layer("wfs_du:secteur_cc", touches, { count: 20 }),
    layer("wfs_du:municipality", `insee=${quoted(parcels[0].commune.code)}`, { count: 1, properties: "insee,is_rnu" }),
    surface("wfs_du:prescription_surf", PLAN),
    layer("wfs_du:prescription_lin", touches, { properties: PLAN }),
    layer("wfs_du:prescription_pct", touches, { properties: PLAN }),
    surface("wfs_du:info_surf", PLAN),
    layer("wfs_du:info_lin", touches, { properties: PLAN }),
    layer("wfs_du:info_pct", touches, { properties: PLAN }),
    surface("wfs_sup:assiette_sup_s", EASEMENT),
    layer("wfs_sup:assiette_sup_l", touches, { properties: EASEMENT }),
    layer("wfs_sup:assiette_sup_p", touches, { properties: EASEMENT }),
    riskReport(lon, lat),
    elevations([...outline, [lon, lat]]),
    address ? Promise.resolve(null) : addressAt(lon, lat),
  ]);
  const nearest = addressesSchema.safeParse(reverse);
  const facts = landFacts(
    plot,
    {
      neighbours, buildings, zones, sectors, municipality,
      prescriptions: [pSurf, pLin, pPct], informations: [iSurf, iLin, iPct], easements: [sSurf, sLin, sPct],
      risks, altitudes: elevationsSchema.safeParse(heights).data?.elevations ?? null,
      address: address || (nearest.success ? (nearest.data.features[0]?.properties.label ?? "") : ""),
    },
    today,
  );
  return { status: "read", facts, hasHoles: plot.hasHoles };
}
