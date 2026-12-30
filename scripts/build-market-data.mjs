// Prépare les données de marché affichées par l'application, à partir des fichiers officiels :
//   node scripts/build-market-data.mjs <dossier de travail>
//
// Les fichiers absents du dossier sont téléchargés, puis réutilisés. Le résultat va dans `data/market` :
//   communes.json          les communes, pour la recherche ;
//   france.json            les valeurs nationales, servant de repère ;
//   departments/59.json    les chiffres de chaque commune, département par département.
//
// Aucun chiffre n'est estimé ici : une valeur absente de la source reste absente. À relancer quand une
// source publie une nouvelle version ; mettre alors à jour `src/domain/market/sources.ts` (dates, adresses).
// La commande `unzip` est nécessaire.
import { execFileSync, spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const work = process.argv[2];
if (!work) throw new Error("Indiquez un dossier de travail : node scripts/build-market-data.mjs /tmp/marche");
mkdirSync(work, { recursive: true });
const output = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "market");

/** En dessous, une médiane ne décrit pas un marché, et elle pourrait révéler le prix d'une vente précise. */
const MIN_SALES = 10;

const resource = (id) => `https://www.data.gouv.fr/api/1/datasets/r/${id}`;
const SALES = "https://tabular-api.data.gouv.fr/api/resources/851d342f-9c96-41c1-924a-11a7a7aae8a6/data/csv/";
const FILES = {
  "communes.json":
    "https://geo.api.gouv.fr/communes?fields=nom,code,population,codesPostaux,codeDepartement&type=commune-actuelle,arrondissement-municipal",
  "departements.json": "https://geo.api.gouv.fr/departements?fields=nom,code",
  "loyers-t1-t2.csv": resource("14a1fe11-b2d1-49b3-9f6b-83d12df9482c"),
  "loyers-t3-plus.csv": resource("5e3b28a4-cf56-43a3-ae79-43cceeb27f8c"),
  "ventes-communes.csv": `${SALES}?echelle_geo__exact=commune`,
  "ventes-france.csv": `${SALES}?echelle_geo__exact=nation`,
  "parc-social.zip": "https://www.statistiques.developpement-durable.gouv.fr/media/8938/download?inline",
  "menages.zip": "https://www.insee.fr/fr/statistiques/fichier/9006167/DS_RP_TD_MENAGES_NOC_COMP_2023_CSV_FR.zip",
};
const inWork = (name) => path.join(work, name);

await Promise.all(
  Object.entries(FILES).map(async ([name, url]) => {
    if (existsSync(inWork(name))) return;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${name} : réponse ${response.status}`);
    // Écrit à côté puis renomme : un téléchargement coupé n'est jamais pris pour un fichier complet.
    await pipeline(Readable.fromWeb(response.body), createWriteStream(`${inWork(name)}.part`));
    renameSync(`${inWork(name)}.part`, inWork(name));
  }),
);

// ─────────────────────────── Lecture ───────────────────────────

const round = (value, digits) => Number(value.toFixed(digits));

function readCsv(name, separator, encoding = "utf8") {
  const text = new TextDecoder(encoding).decode(readFileSync(inWork(name)));
  // Aucune des valeurs utilisées ne contient de séparateur : les noms de communes ne servent pas.
  const cells = (line) => line.split(separator).map((v) => v.replace(/^"|"$/g, ""));
  const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
  const columns = cells(head);
  return lines.map((line) => {
    const values = cells(line);
    if (values.length !== columns.length) throw new Error(`${name} : ligne inattendue « ${line} »`);
    return Object.fromEntries(columns.map((c, i) => [c, values[i]]));
  });
}

/**
 * Loyer au m², intervalle, annonces dans la commune, 1 si le calcul porte sur la commune seule (0 : sur un
 * groupe de communes, « maille » ou « EPCI »), R² ajusté.
 */
function readRents(name) {
  const number = (text) => {
    const value = Number(text.replace(",", "."));
    if (!Number.isFinite(value)) throw new Error(`${name} : nombre illisible « ${text} »`);
    return value;
  };
  return new Map(
    readCsv(name, ";", "windows-1252").map((r) => {
      if (!["commune", "maille", "EPCI"].includes(r.TYPPRED)) throw new Error(`${name} : calcul inconnu « ${r.TYPPRED} »`);
      return [
        r.INSEE_C,
        [
          round(number(r.loypredm2), 2), round(number(r["lwr.IPm2"]), 2), round(number(r["upr.IPm2"]), 2),
          number(r.nbobs_com), r.TYPPRED === "commune" ? 1 : 0, round(number(r.R2_adj), 2),
        ],
      ];
    }),
  );
}

/** [prix médian au m², nombre de ventes] pour les appartements, puis les maisons. */
function salesOf(row) {
  const pair = (kind) => {
    const count = Number(row[`nb_ventes_whole_${kind}`]);
    return count >= MIN_SALES ? [Number(row[`med_prix_m2_whole_${kind}`]), count] : null;
  };
  return [pair("appartement"), pair("maison")];
}

/** Ménages de 1, 2, 3, 4, 5, puis 6 personnes et plus, par commune. */
async function readHouseholds() {
  const SIZES = ["P1", "P2", "P3", "P4", "P5", "P_GE6"];
  const archive = inWork("menages.zip");
  const unzip = spawn("unzip", ["-p", archive, "*_data.csv"], { stdio: ["ignore", "pipe", "inherit"] });
  const households = new Map();
  let head;
  for await (const line of createInterface({ input: unzip.stdout })) {
    head ??= line;
    // Le fichier détaille aussi l'âge et le sexe : on ne garde que les totaux.
    if (!line.includes(';"_T";"_T";"A";')) continue;
    const [code, level, , , size, , , , status, , value] = line.split(";").map((v) => v.replace(/^"|"$/g, ""));
    if (level !== "COM" && level !== "ARM" && !(level === "FRANCE" && code === "F")) continue;
    if (size === "_T") continue;
    if (!SIZES.includes(size) || status !== "A") throw new Error(`Ménages : ligne inattendue « ${line} »`);
    if (!households.has(code)) households.set(code, SIZES.map(() => 0));
    households.get(code)[SIZES.indexOf(size)] = Math.round(Number(value));
  }
  if (head !== '"GEO";"GEO_OBJECT";"RP_MEASURE";"OCS";"NOC";"SEX";"AGE";"FREQ";"OBS_STATUS";"TIME_PERIOD";"OBS_VALUE"') {
    throw new Error("Ménages : les colonnes ont changé.");
  }
  return households;
}

/** Le classeur du parc social, lu sans dépendance : une feuille est une suite de lignes et de cellules. */
function readSocialHousing() {
  const book = inWork("parc-social.xlsx");
  const run = (file, entry) => execFileSync("unzip", ["-p", file, entry], { maxBuffer: 2 ** 29 });
  writeFileSync(book, run(inWork("parc-social.zip"), "*.xlsx"));
  const part = (entry) => run(book, entry).toString("utf8");
  const text = (xml) =>
    [...xml.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]).join("").replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">");
  const strings = [...part("xl/sharedStrings.xml").matchAll(/<si>(.*?)<\/si>/gs)].map((m) => text(m[1]));
  const names = [...part("xl/workbook.xml").matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]);

  const rows = (sheet) => {
    const xml = part(`xl/worksheets/sheet${names.indexOf(sheet) + 1}.xml`);
    const lines = [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((row) => {
      const cells = new Map();
      for (const [, column, attributes, content = ""] of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
        const value = /<v>([^<]*)<\/v>/.exec(content)?.[1];
        if (value !== undefined) cells.set(column, /t="s"/.test(attributes) ? strings[Number(value)] : Number(value));
      }
      return cells;
    });
    // Sous les titres fusionnés, une ligne donne le nom technique de chaque colonne.
    const start = lines.findIndex((cells) => [...cells.values()].includes("nb_ls_1piece"));
    const columns = lines[start];
    return lines.slice(start + 1).map((cells) => Object.fromEntries([...columns].map(([c, name]) => [name, cells.get(c) ?? null])));
  };

  const figure = (row, name) => {
    if (!(name in row)) throw new Error(`Parc social : la colonne ${name} a disparu.`);
    return row[name];
  };
  /** Un loyer absent est protégé par le secret statistique ; un loyer nul signifie « aucun logement de ce type ». */
  const rent = (row, name) => (figure(row, name) ? round(figure(row, name), 2) : null);
  const percent = (row, name) => round(figure(row, name), 1);
  const summary = (row) => [
    figure(row, "nb_ls"),
    round(figure(row, "densite"), 1),
    ["nb_ls_1piece", "nb_ls_2piece", "nb_ls_3piece", "nb_ls_4piece", "nb_ls_5piece_plus"].map((name) => figure(row, name)),
    [percent(row, "tx_vac"), percent(row, "tx_vac3"), percent(row, "tx_mob")],
    [rent(row, "loymoy"), rent(row, "loymoy_r")],
  ];
  const housing = new Map(rows("COMMUNE").filter((r) => r.nb_ls > 0).map((r) => [r.DEPCOM_ARM, summary(r)]));
  housing.set("F", summary(rows("REGION").find((r) => r.LIBREG === "Total France entière")));
  rmSync(book);
  return housing;
}

// ─────────────────────────── Écriture ───────────────────────────

const [small, large] = [readRents("loyers-t1-t2.csv"), readRents("loyers-t3-plus.csv")];
const sales = new Map(readCsv("ventes-communes.csv", ",").map((r) => [r.code_geo, salesOf(r)]));
const social = readSocialHousing();
const households = await readHouseholds();

/** Les sources détaillent Paris, Lyon et Marseille par arrondissement : la ville entière n'a pas de chiffres. */
const WHOLE_CITIES = new Set(["75056", "69123", "13055"]);
const departments = new Map();
const communes = [];
for (const { code, nom, population, codesPostaux, codeDepartement } of JSON.parse(readFileSync(inWork("communes.json"), "utf8"))) {
  if (WHOLE_CITIES.has(code)) continue;
  const [apartment, house] = sales.get(code) ?? [null, null];
  const figures = {
    ...(small.has(code) && { r: [small.get(code), large.get(code)] }),
    ...((apartment || house) && { v: [apartment, house] }),
    ...(social.has(code) && { s: social.get(code) }),
    ...(households.has(code) && { m: households.get(code) }),
  };
  if (Object.keys(figures).length === 0) continue;
  // Les arrondissements n'ont pas de département dans le référentiel : leur code commence par lui.
  const department = codeDepartement ?? code.slice(0, 2);
  if (!departments.has(department)) departments.set(department, {});
  departments.get(department)[code] = figures;
  communes.push([code, nom.replace(/ Arrondissement$/, ""), codesPostaux.join(" "), population ?? 0, department]);
}
const names = Object.fromEntries(
  JSON.parse(readFileSync(inWork("departements.json"), "utf8")).filter((d) => departments.has(d.code)).map((d) => [d.code, d.nom]),
);
const missing = [...departments.keys()].filter((code) => !names[code]);
if (missing.length > 0) throw new Error(`Départements sans nom : ${missing.join(", ")}`);

rmSync(output, { recursive: true, force: true });
mkdirSync(path.join(output, "departments"), { recursive: true });
/** Une commune par ligne : une mise à jour se relit commune par commune. */
const lines = (entries) => entries.join(",\n");
writeFileSync(
  path.join(output, "communes.json"),
  `{"departments":${JSON.stringify(names)},\n"communes":[\n${lines(communes.map((c) => JSON.stringify(c)))}\n]}\n`,
);
writeFileSync(
  path.join(output, "france.json"),
  `${JSON.stringify({ v: salesOf(readCsv("ventes-france.csv", ",")[0]), s: social.get("F"), m: households.get("F") }, null, 1)}\n`,
);
for (const [code, figures] of departments) {
  const body = lines(Object.entries(figures).map(([commune, f]) => `${JSON.stringify(commune)}:${JSON.stringify(f)}`));
  writeFileSync(path.join(output, "departments", `${code}.json`), `{\n${body}\n}\n`);
}
console.log(`${communes.length} communes, ${departments.size} départements.`);
