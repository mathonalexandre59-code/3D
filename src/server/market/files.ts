import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  COMMUNE_CODE,
  isFragileRent,
  plainName,
  searchCommunes,
  type Commune,
  type CommuneEntry,
  type Households,
  type MarketProfile,
  type RentLevel,
  type Sales,
  type SocialHousing,
} from "@/domain/market";
import { TYPOLOGIES, byTypology } from "@/domain/program";

/**
 * Les données publiques sont livrées avec l'application, en fichiers préparés à l'avance
 * (`scripts/build-market-data.mjs`) : aucun service extérieur n'est interrogé, et rien sur le projet
 * de l'utilisateur ne sort de l'application.
 */
const file = (...names: string[]) => path.join(process.cwd(), "data", "market", ...names);
const readJson = async (...names: string[]): Promise<unknown> => JSON.parse(await readFile(file(...names), "utf8"));

const count = z.number().int().min(0);
const rentSchema = z
  .tuple([z.number().positive(), z.number().positive(), z.number().positive(), count, z.literal([0, 1]), z.number()])
  .transform(([perSqm, low, high, listings, own, fit]): RentLevel => ({
    perSqm, low, high, listings, scope: own ? "commune" : "area", isFragile: isFragileRent(listings, fit),
  }));
const saleSchema = z
  .tuple([z.number().positive(), count])
  .transform(([medianPerSqm, sales]) => ({ medianPerSqm, sales }))
  .nullable();
const salesSchema = z.tuple([saleSchema, saleSchema]).transform(([apartment, house]): Sales => ({ apartment, house }));
const socialSchema = z
  .tuple([
    count,
    z.number().min(0),
    z.tuple([count, count, count, count, count]),
    z.tuple([z.number().min(0), z.number().min(0), z.number().min(0)]),
    z.tuple([z.number().positive().nullable(), z.number().positive().nullable()]),
  ])
  .transform(
    ([total, per100Homes, rooms, [vacancyRate, longVacancyRate, turnoverRate], [rentPerSqm, recentRentPerSqm]]): SocialHousing => ({
      total, per100Homes, rooms: byTypology((t) => rooms[TYPOLOGIES.indexOf(t)]),
      vacancyRate, longVacancyRate, turnoverRate, rentPerSqm, recentRentPerSqm,
    }),
  );
const householdsSchema = z
  .array(count)
  .length(6)
  .transform((bySize): Households => ({ bySize, total: bySize.reduce((sum, n) => sum + n, 0) }));

/** Une commune : r, loyers · v, ventes · s, parc social · m, ménages. Une clé absente : rien n'est publié. */
export const figuresSchema = z.object({
  r: z.tuple([rentSchema, rentSchema]).optional(),
  v: salesSchema.optional(),
  s: socialSchema.optional(),
  m: householdsSchema.optional(),
});
const franceSchema = z.object({ v: salesSchema, s: socialSchema, m: householdsSchema });
const communesSchema = z.object({
  departments: z.record(z.string(), z.string()),
  communes: z.array(z.tuple([z.string().regex(COMMUNE_CODE), z.string().min(1), z.string(), count, z.string()])),
});

/** Un fichier est lu une fois, puis gardé en mémoire. Un échec n'est pas retenu : on réessaie la fois suivante. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | null = null;
  return () =>
    (result ??= load().catch((error) => {
      result = null;
      throw error;
    }));
}

export const loadCommunes = once(async (): Promise<ReadonlyMap<string, CommuneEntry>> => {
  const { departments, communes } = communesSchema.parse(await readJson("communes.json"));
  return new Map(
    communes.map(([code, name, postcodes, population, department]) => [
      code,
      {
        code,
        name,
        postcodes: postcodes.split(" ").filter(Boolean),
        population,
        department: { code: department, name: departments[department] },
        plain: plainName(name),
      },
    ]),
  );
});
const readFrance = once(async () => franceSchema.parse(await readJson("france.json")));
/** Les mêmes chiffres, pour tout le pays. */
export async function loadFrance(): Promise<MarketProfile["france"]> {
  const { v, s, m } = await readFrance();
  return { sales: v, social: s, households: m };
}

/** Les communes dont le nom ou le code postal ressemble au texte. */
export async function searchTowns(query: unknown): Promise<Commune[]> {
  const parsed = z.string().max(120).safeParse(query);
  return parsed.success ? searchCommunes([...(await loadCommunes()).values()], parsed.data) : [];
}

/** Les chiffres d'une commune. `null` si le code n'existe pas. */
export async function loadMarketProfile(code: string): Promise<MarketProfile | null> {
  const entry = (await loadCommunes()).get(code);
  if (!entry) return null;
  // Le nom du fichier vient de notre liste de communes, jamais de la demande reçue.
  const [figures, france] = await Promise.all([readJson("departments", `${entry.department.code}.json`), loadFrance()]);
  const { r, v, s, m } = figuresSchema.parse((figures as Record<string, unknown>)[code]);
  const { name, postcodes, department } = entry;
  return {
    commune: { code, name, postcodes, department },
    rents: r ? { small: r[0], large: r[1] } : null,
    sales: v ?? { apartment: null, house: null },
    social: s ?? null,
    households: m ?? null,
    france,
  };
}
