/** Une commune française, ou un arrondissement de Paris, Lyon ou Marseille. */
export interface Commune {
  /** Code officiel de l'Insee, à ne pas confondre avec le code postal. */
  code: string;
  name: string;
  postcodes: string[];
  department: { code: string; name: string };
}

export const COMMUNE_CODE = /^\d[\dAB]\d{3}$/;

/** « Roubaix (59) » : le département distingue les communes de même nom. */
export const communeLabel = ({ name, department }: Commune) => `${name} (${department.code})`;

/** « à Roubaix », « au Havre », « aux Ulis », « à La Rochelle ». */
export const atCommune = (name: string) =>
  name.startsWith("Le ") ? `au ${name.slice(3)}` : name.startsWith("Les ") ? `aux ${name.slice(4)}` : `à ${name}`;

/** Écriture unique d'un nom : « Saint-Étienne », « st etienne » et « SAINT ETIENNE » se valent. */
export const plainName = (text: string) =>
  text
    .toLowerCase()
    .replaceAll("œ", "oe")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\bst\b/g, "saint")
    .replace(/\bste\b/g, "sainte");

/** Une commune prête pour la recherche. */
export interface CommuneEntry extends Commune {
  plain: string;
  /** Sert seulement à classer les résultats : les grandes villes d'abord. */
  population: number;
}

/**
 * Cherche par nom, par code postal ou par début de l'un ou de l'autre. D'abord le nom exact, puis les
 * noms qui commencent ainsi, puis ceux qui contiennent un tel mot (« Tignieu » dans « Tignieu-Jameyzieu »).
 */
export function searchCommunes(communes: readonly CommuneEntry[], query: string, limit = 8): Commune[] {
  // « Lyon (69) » : le département entre parenthèses départage les homonymes.
  const [, typed, department] = /^(.*?)(?:\(\s*(\d[\dab]\d?)\s*\))?\s*$/i.exec(query)!;
  const wanted = plainName(typed);
  if (wanted.length < 2) return [];
  const isPostcode = /^\d+$/.test(wanted);
  const article = /^(?:l|la|le|les) /;
  const rank = ({ plain, postcodes, department: own }: CommuneEntry): number => {
    if (department && own.code !== department.toUpperCase()) return 0;
    if (isPostcode) return postcodes.some((p) => p.startsWith(wanted)) ? 1 : 0;
    if (plain === wanted) return 4;
    if (plain.startsWith(wanted)) return 3;
    // « Rochelle » trouve « La Rochelle ».
    if (plain.replace(article, "").startsWith(wanted)) return 2;
    return plain.includes(` ${wanted}`) ? 1 : 0;
  };
  return communes
    .map((commune) => ({ commune, score: rank(commune) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.commune.population - a.commune.population)
    .slice(0, limit)
    .map(({ commune: { code, name, postcodes, department } }) => ({ code, name, postcodes, department }));
}

const bare = (name: string) =>
  plainName(name.replace(/\(.*$/, ""))
    .replace(/^(?:l|la|le|les) /, "")
    .replace(/\b(\d+)(?:er|eme|e)\b/g, "$1");

/** Vrai si le lieu cité désigne la commune : « Havre » pour « Le Havre », « Lyon » pour « Lyon 3e ». */
export function namesCommune(place: string, { name }: Commune): boolean {
  const wanted = bare(place);
  return wanted === "" || `${bare(name)} `.startsWith(`${wanted} `);
}
