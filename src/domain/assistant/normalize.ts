const DIGITS = ["deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf"];
const TEENS = ["dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix[ -]sept", "dix[ -]huit", "dix[ -]neuf"];
const TENS = ["vingt", "trente", "quarante", "cinquante", "soixante"];
const ORDINALS = ["premier", "deuxieme", "troisieme", "quatrieme", "cinquieme", "sixieme"];

/** Nombres écrits en lettres, les plus longs d'abord : « vingt-cinq » avant « vingt ». */
const NUMBER_WORDS: [RegExp, string][] = [
  ...TENS.flatMap((ten, i): [string, number][] => [
    [`${ten}[ -](?:et[ -])?une?`, (i + 2) * 10 + 1],
    ...DIGITS.map((digit, j): [string, number] => [`${ten}[ -]${digit}`, (i + 2) * 10 + j + 2]),
    [ten, (i + 2) * 10],
  ]),
  ...TEENS.map((word, i): [string, number] => [word, i + 10]).reverse(),
  ...DIGITS.map((word, i): [string, number] => [word, i + 2]),
].map(([source, value]) => [new RegExp(`\\b${source}\\b`, "g"), String(value)]);

/**
 * Ramène un message à une écriture unique, plus facile à reconnaître :
 * « Remplace cinq deux-pièces par 5 T3 ! » → « remplace 5 t2 par 5 t3 ! »
 *
 * « un » n'est pas converti : ce peut être un article aussi bien qu'un nombre.
 */
export function normalize(text: string): string {
  let s = text
    .toLowerCase()
    .replace(/m²/g, "m2")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’'`«»"“”()]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\bm ?2\b|\bmetres? carres?\b/g, "m2")
    .replace(/(\d)m2/g, "$1 m2")
    // « 8 000 000 » est un seul nombre.
    .replace(/\b\d{1,3}(?: \d{3})+\b/g, (digits) => digits.replaceAll(" ", ""));
  for (const [word, digits] of NUMBER_WORDS) s = s.replace(word, digits);
  // Le 2e étage est le niveau R+2 ; « 2e niveau » reste ambigu et n'est pas traduit.
  ORDINALS.forEach((word, i) => (s = s.replace(new RegExp(`\\b${word} etage\\b`, "g"), `r+${i + 1}`)));
  return s
    .replace(/\b(\d+)(?:er|e|eme|nd|ieme) etage\b/g, "r+$1")
    .replace(/\br ?\+ ?(\d+)\b/g, "r+$1")
    .replace(/\brez[ -]de[ -]chaussee\b/g, "rdc")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\bstudios?\b/g, "t1")
    .replace(/\b(?:t|f|type) ?([1-5])s?\b/g, "t$1")
    .replace(/\b([1-5])[ -]pieces?\b/g, "t$1")
    .replace(/\b(?:appartements?|logements?)\b/g, "logements")
    .replace(/\b(?:etages?|niveaux?)\b/g, "niveaux")
    .replace(/\s+/g, " ")
    .trim();
}
