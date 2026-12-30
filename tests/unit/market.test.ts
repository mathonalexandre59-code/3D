import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { interpretLocally, replyToMarket, type MarketQuestion } from "@/domain/assistant";
import {
  MARKET_SOURCES,
  atCommune,
  compareMix,
  describeMix,
  describePriceGap,
  describeRents,
  estimateRents,
  isFragileRent,
  missingSales,
  namesCommune,
  searchCommunes,
  shareOfSizes,
  typologyToExplore,
  type CommuneEntry,
  type MarketProfile,
} from "@/domain/market";
import { TYPOLOGIES, byTypology, computeMetrics } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { figuresSchema, loadCommunes, loadMarketProfile } from "@/server/market/files";
import { counterId } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());
const metrics = computeMetrics(horizon);
/** Les espaces insécables des nombres français, ramenées à des espaces simples. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

let communes: CommuneEntry[];
const profile = async (code: string) => (await loadMarketProfile(code))!;
let roubaix: MarketProfile;
beforeAll(async () => {
  communes = [...(await loadCommunes()).values()];
  roubaix = await profile("59512");
});

describe("recherche d'une commune", () => {
  const names = (query: string) => searchCommunes(communes, query).map((c) => `${c.name} (${c.department.code})`);

  it.each([
    ["roubaix", "Roubaix (59)"],
    ["SAINT ETIENNE", "Saint-Étienne (42)"],
    ["st-étienne", "Saint-Étienne (42)"],
    ["Rochelle", "La Rochelle (17)"],
    ["le havre", "Le Havre (76)"],
    ["Paris 15", "Paris 15e (75)"],
    ["59100", "Roubaix (59)"],
    ["Saint-Denis (974)", "Saint-Denis (974)"],
    ["Ajacc", "Ajaccio (2A)"],
  ])("« %s » propose d'abord %s", (query, expected) => expect(names(query)[0]).toBe(expected));

  it("classe les homonymes par population, et s'arrête à huit", () => {
    expect(names("Saint-Denis").slice(0, 2).sort()).toEqual(["Saint-Denis (93)", "Saint-Denis (974)"]);
    expect(names("saint")).toHaveLength(8);
  });

  it("ne propose rien pour un texte vide, trop court ou inconnu", () => {
    for (const query of ["", " ", "r", "Ville de test", "%", "(59)"]) expect(names(query)).toEqual([]);
  });

  it("reconnaît le lieu cité, sans confondre deux villes", () => {
    const named = (name: string) => ({ ...roubaix.commune, name });
    for (const [place, name] of [["Havre", "Le Havre"], ["Lyon", "Lyon 3e"], ["Paris 15ème", "Paris 15e"], ["roubaix (59)", "Roubaix"]]) {
      expect(namesCommune(place, named(name)), place).toBe(true);
    }
    for (const [place, name] of [["Paris", "Parisot"], ["Lyon 7e", "Lyon 3e"], ["Lille", "Roubaix"]]) {
      expect(namesCommune(place, named(name)), place).toBe(false);
    }
  });

  it("écrit le lieu en bon français", () => {
    expect([atCommune("Roubaix"), atCommune("Le Havre"), atCommune("Les Ulis"), atCommune("La Rochelle")]).toEqual([
      "à Roubaix", "au Havre", "aux Ulis", "à La Rochelle",
    ]);
  });
});

describe("fichiers de données publiques", () => {
  it("sont complets et bien formés pour chaque commune", () => {
    const known = new Map(communes.map((c) => [c.code, c.department.code]));
    const seen = { rents: 0, sales: 0, social: 0, households: 0 };
    let rows = 0;
    for (const name of readdirSync("data/market/departments")) {
      const department = name.replace(".json", "");
      for (const [code, figures] of Object.entries(JSON.parse(readFileSync(`data/market/departments/${name}`, "utf8")))) {
        rows += 1;
        if (known.get(code) !== department) throw new Error(`${code} : département inattendu`);
        const { r, v, s, m } = figuresSchema.parse(figures);
        if (r) seen.rents += 1;
        for (const level of r ?? []) if (level.low > level.perSqm || level.perSqm > level.high) throw new Error(`${code} : fourchette de loyer`);
        for (const sale of [v?.apartment, v?.house]) if (sale && sale.sales < 10) throw new Error(`${code} : trop peu de ventes`);
        if (v?.apartment) seen.sales += 1;
        if (s) seen.social += 1;
        if (s && TYPOLOGIES.reduce((sum, t) => sum + s.rooms[t], 0) !== s.total) throw new Error(`${code} : parc social`);
        if (m) seen.households += 1;
      }
    }
    expect(rows).toBe(communes.length);
    expect(seen).toEqual({ rents: 34900, sales: expect.any(Number), social: 16840, households: 34900 });
    expect(seen.sales).toBeGreaterThan(5000);
  });

  it("citent chacune une source datée, consultable et libre d'usage", () => {
    for (const source of Object.values(MARKET_SOURCES)) {
      expect(source.url).toMatch(/^https:\/\/www\.(?:data\.gouv|insee|statistiques\.developpement-durable\.gouv)\.fr\//);
      expect(source.period).toMatch(/20\d\d/);
      expect(source.published).toMatch(/20\d\d/);
    }
    // Mention imposée par la source.
    expect(MARKET_SOURCES.rents.credit).toBe("Estimations ANIL, à partir des données du Groupe SeLoger et de leboncoin");
  });

  it("donnent les chiffres publiés pour Roubaix", () => {
    expect(roubaix.commune).toEqual({ code: "59512", name: "Roubaix", postcodes: ["59100"], department: { code: "59", name: "Nord" } });
    expect(roubaix.rents!.large).toMatchObject({ perSqm: 11.8, low: 9.32, high: 14.94, scope: "commune", isFragile: false });
    expect(roubaix.sales).toEqual({ apartment: { medianPerSqm: 2106, sales: 1676 }, house: { medianPerSqm: 1412, sales: 2976 } });
    expect(roubaix.social).toMatchObject({ total: 15046, per100Homes: 38.5, rentPerSqm: 6.44, vacancyRate: 1.6 });
    expect(roubaix.households!.total).toBe(39680);
    expect(roubaix.france.social.total).toBe(5396259);
  });

  it("disent ce qui n'est pas publié, sans le remplacer par une estimation", async () => {
    const strasbourg = await profile("67482");
    expect(strasbourg.sales).toEqual({ apartment: null, house: null });
    expect(missingSales(strasbourg.commune)).toContain("Alsace");
    const mayotte = await profile("97611");
    expect([mayotte.rents, mayotte.households]).toEqual([null, null]);
    expect((await profile("01012")).social!.rentPerSqm).toBeNull();
    expect(await loadMarketProfile("99999")).toBeNull();
    expect(await loadMarketProfile("../../package")).toBeNull();
  });
});

describe("le programme face au marché", () => {
  it("compare les répartitions en parts", () => {
    const rows = compareMix(roubaix.social!, metrics);
    expect(rows.map((r) => r.program)).toEqual([0, 0.25, 0.5, 0.25, 0]);
    expect(rows.reduce((sum, r) => sum + r.social, 0)).toBeCloseTo(1);
    expect(plain(describeMix(roubaix, metrics).join("\n"))).toBe("T3 : 50 % de votre programme, 39,4 % du parc social de la commune.");
  });

  it("ne suggère un type que si l'écart est net", () => {
    const more = (mix: Partial<Record<(typeof TYPOLOGIES)[number], number>>) =>
      computeMetrics(programFromBrief({ ...HORIZON_BRIEF, mix: byTypology((t) => mix[t] ?? 0) }, counterId()));
    expect(typologyToExplore(roubaix, more({ T3: 40 }))).toBe("T2");
    expect(typologyToExplore(roubaix, metrics)).toBeNull();
    expect(typologyToExplore({ ...roubaix, social: null }, metrics)).toBeNull();
  });

  it("donne des loyers mensuels arrondis, dans leur fourchette", () => {
    const estimates = estimateRents(roubaix, metrics);
    expect(estimates.map(({ typology, monthly, low, high }) => [typology, monthly, low, high])).toEqual([
      ["T2", 740, 600, 910], // 47 m² × 15,67 €, 12,66 € et 19,38 €
      ["T3", 770, 610, 970], // 65 m² × 11,80 €, 9,32 € et 14,94 €
      ["T4", 970, 760, 1230], // 82 m²
    ]);
  });

  it("signale une estimation fragile, avec les seuils de la source", () => {
    expect([isFragileRent(29, 0.9), isFragileRent(30, 0.49), isFragileRent(30, 0.5)]).toEqual([true, true, false]);
    const fragile = { ...roubaix.rents!.small, isFragile: true, scope: "area" as const };
    const text = describeRents({ ...roubaix, rents: { ...roubaix.rents!, small: fragile } }, metrics).join("\n");
    expect(text).toContain("prudence");
    expect(text).toContain("groupe de communes comparables");
  });

  it("situe le prix saisi, et se tait sans prix", () => {
    const at = (pricePerSqm: number | null) => {
      const gap = describePriceGap(roubaix, computeMetrics(programFromBrief({ ...HORIZON_BRIEF, pricePerSqm }, counterId())));
      return gap && plain(gap);
    };
    expect(at(null)).toBeNull();
    expect(at(3159)).toBe("Votre prix, 3 159 €/m², est 50 % au-dessus de la médiane des appartements vendus.");
    expect(at(2106)).toBe("Votre prix, 2 106 €/m², est égal à la médiane des appartements vendus.");
  });

  it("additionne les tailles de ménages", () => {
    expect(shareOfSizes(roubaix.households!, 1, 6)).toBe(1);
    expect(shareOfSizes({ total: 0, bySize: [0, 0, 0, 0, 0, 0] }, 1)).toBe(0);
  });
});

describe("questions de marché, comprises sans IA", () => {
  it.each([
    ["Que dit le marché ?", "overview", null],
    ["Marché local", "overview", null],
    ["Quel programme construire ici ?", "program", null],
    ["Quel programme immobilier serait le plus pertinent à construire à cet emplacement ?", "program", null],
    ["Que faut-il construire ?", "program", null],
    ["Mon programme est-il adapté au marché local ?", "program", null],
    ["Compare le programme au marché", "program", null],
    ["Quels sont les loyers ?", "rents", null],
    ["À combien pourrait-on louer ces appartements dans le quartier ?", "rents", null],
    ["Quel loyer pour les T3 à Lyon ?", "rents", "Lyon"],
    ["Quels loyers à La Roche-sur-Yon pour un T2 ?", "rents", "La Roche-sur-Yon"],
    ["Quel est le prix du marché dans ce quartier ?", "sales", null],
    ["Quel est le prix au m² à Roubaix ?", "sales", "Roubaix"],
    ["Quel est le prix de l'immobilier au Havre ?", "sales", "Havre"],
    ["Montre le parc social", "social", null],
    ["Combien de logements sociaux à Roubaix ?", "social", "Roubaix"],
    ["Quelle est la taille des ménages ?", "households", null],
    ["Combien d'habitants dans la commune ?", "households", null],
  ])("%s", (text, topic, place) => expect(interpretLocally(text, horizon)).toEqual({ kind: "market", topics: [topic], place }));

  it.each([
    "Quel est le prix de vente ?",
    "Quel est le prix au m² ?",
    "Ça fait combien de mètres carrés à louer, tout compris ?",
    "Combien de logements sociaux ?",
    "Combien de logements sociaux faut-il dans la commune ?",
    "Combien de ménages peut-on loger ?",
    "Le loyer est de 12 € par m²",
    "Remplace 5 T2 par 5 T3 pour coller au marché",
    "Propose un programme adapté au marché",
    "Quelle est la marche à suivre ?",
  ])("ne prend pas « %s » pour une question de marché", (text) => expect(interpretLocally(text, horizon)?.kind).not.toBe("market"));
});

describe("réponses de l'assistant sur le marché", () => {
  const ask = (topics: MarketQuestion["topics"], market: MarketProfile | null = roubaix, place: string | null = null) => {
    const reply = replyToMarket({ kind: "market", topics, place }, market, horizon);
    if (reply.kind !== "message") throw new Error(reply.kind);
    return { text: plain(reply.text), suggestions: reply.suggestions };
  };

  it("cite la source et la date de chaque sujet", () => {
    for (const [topic, sources] of [
      ["rents", ["rents", "social"]],
      ["sales", ["sales"]],
      ["social", ["social"]],
      ["households", ["households"]],
      ["program", ["social", "households", "sales"]],
      ["overview", ["rents", "sales", "social", "households"]],
    ] as const) {
      const { text } = ask([topic]);
      for (const id of sources) {
        expect(text).toContain(MARKET_SOURCES[id].credit);
        expect(text).toContain(MARKET_SOURCES[id].period);
      }
      expect(text).toContain("pas un quartier");
    }
  });

  it("ne mélange ni les sources, ni les loyers avec et sans charges", () => {
    const sections = ask(["overview"]).text.split("\n\n");
    expect(sections.find((s) => s.includes("ANIL"))).not.toContain("parc social");
    expect(ask(["rents"]).text).toContain("charges comprises");
    expect(ask(["rents"]).text).toContain("Loyer moyen du parc social, hors charges : 6,44 €/m²");
  });

  it("ne prétend pas savoir quel programme construire", () => {
    const { text } = ask(["program"]);
    expect(text).not.toContain("devriez");
    expect(text).toContain("Aucune donnée publique ne dit quel programme construire à Roubaix");
    expect(text).toContain("Un écart n'est pas une erreur");
  });

  it("demande la commune avant tout chiffre", () => {
    const { text } = ask(["rents"], null);
    expect(text).toContain("j'ai besoin de la commune");
    expect(text).not.toMatch(/\d/);
  });

  it("ne répond jamais avec les chiffres d'une autre ville", () => {
    expect(ask(["rents"], roubaix, "Lyon").text).toContain("Je ne regarde que la commune du projet, Roubaix (59)");
    expect(ask(["rents"], roubaix, "Roubaix").text).toContain("11,8 €/m²");
  });

  it("annonce une donnée absente, sans citer de source pour elle", async () => {
    const strasbourg = await profile("67482");
    expect(ask(["sales"], strasbourg).text).toContain("La base publique des ventes ne couvre");
    const mayotte = await profile("97611");
    expect(ask(["households"], mayotte).text).toContain("n'est pas publiée");
    expect(ask(["households"], mayotte).text).not.toContain("Source : Insee");
  });

  it("propose des suites que les règles gratuites comprennent", async () => {
    const programs = [horizon, programFromBrief({ ...HORIZON_BRIEF, mix: byTypology((t) => (t === "T3" ? 40 : 0)) }, counterId())];
    for (const program of programs) {
      for (const topics of [["overview"], ["program"], ["social"], ["households"]] as const) {
        const reply = replyToMarket({ kind: "market", topics: [...topics], place: null }, roubaix, program);
        if (reply.kind !== "message") throw new Error(reply.kind);
        expect(reply.suggestions.length).toBeGreaterThan(0);
        for (const text of reply.suggestions) expect(interpretLocally(text, program), text).not.toBeNull();
      }
    }
  });
});
