import type { SpokenOperation } from "../changes";
import { TYPOLOGIES, byTypology, plural, type ByTypology, type ProgramMetrics, type Typology } from "../program";
import type { Interpretation } from "./interpretation";

/*
 * Demandes exprimées par le résultat voulu, et non par ce qui change :
 * « Je veux 10 T2, 20 T3 et 10 T4 », « Passe à 45 logements », « 30 % de T2, 70 % de T3 ».
 * Le texte est déjà normalisé, l'ouverture (« Je veux… ») est retirée.
 */
const END = "(?: (?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*$";
const AND = "(?: ?, ?| et | ?, et )";
const VERB =
  "(?:(?<exact>passe[rz]?|fixe[rz]?|vise[rz]?|avoir|porte[rz]?|arrive[rz]?)|met(?:s|tre|tez)|prevoi[rst]?|prevoyez|(?:re)?fai(?:s|re|tes)|compose[rz]?)";
const START = `^(?:${VERB} )?(?:(?:a|avec) )?(?:(?:le |ce |un |une )?(?:programme|projet|repartition|batiment|residence) (?:a |de |avec )?)?(?:un total de )?`;
const TOTAL = "(?: (?<total>au total|en tout))?";

const MIX = new RegExp(`${START}(?<list>\\d+ t[1-5](?:${AND}\\d+ t[1-5])*)${TOTAL}${END}`);
const SHARE = "\\d+(?:\\.\\d+)? ?(?:%|pour ?cent) (?:de |d )?t[1-5]";
const SHARES = new RegExp(`${START}(?<list>${SHARE}(?:${AND}${SHARE})*)${TOTAL}${END}`);
const UNITS = new RegExp(`${START}(?<count>\\d+) logements${TOTAL}${END}`);
const MORE_UNITS = new RegExp(
  `^(?:(?:(?<add>ajoute|rajoute|cree)|(?<remove>retire|supprime|enleve|ote))[rz]? )?(?<count>\\d+|une?) logements(?<more> de plus| supplementaires?| en plus)?(?<less> de moins| en moins)?${END}`,
);

const clarify = (question: string, suggestions: string[] = []): Interpretation => ({
  kind: "clarify",
  question,
  suggestions: suggestions.slice(0, 3),
});
const present = (metrics: ProgramMetrics) => TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0);
/** « 10 T2, 20 T3 et 10 T4 » */
const listOf = (parts: (readonly [Typology, number])[]) =>
  parts.map(([t, n]) => `${n} ${t}`).join(", ").replace(/, ([^,]+)$/, " et $1");

const changeTo = (wanted: ByTypology<number>, metrics: ProgramMetrics, assumption: string | null): Interpretation => {
  const changes = byTypology((t) => wanted[t] - metrics.byTypology[t].count);
  if (TYPOLOGIES.every((t) => changes[t] === 0)) return clarify("C'est déjà la composition du programme affiché : rien à changer.");
  const operations: SpokenOperation[] = [{ action: "update_typology_distribution", changes }];
  return { kind: "change", request: { operations, preserveTotalUnits: false }, assumption };
};

const entries = (list: string) =>
  [...list.matchAll(/(\d+(?:\.\d+)?) ?(?:%|pour ?cent)? ?(?:de |d )?t([1-5])/g)].map(
    ([, n, t]) => [`T${t}` as Typology, Number(n)] as const,
  );
const hasRepeat = (parts: (readonly [Typology, number])[]) => new Set(parts.map(([t]) => t)).size < parts.length;

export function interpretTarget(sentence: string, metrics: ProgramMetrics): Interpretation | null {
  const mix = MIX.exec(sentence)?.groups;
  if (mix) return interpretMix(entries(mix.list), metrics, !mix.total && !mix.exact);

  const shares = SHARES.exec(sentence)?.groups;
  if (shares) return interpretShares(entries(shares.list), metrics);

  const total = UNITS.exec(sentence)?.groups;
  if (total) return interpretTotal(Number(total.count), metrics);

  const more = MORE_UNITS.exec(sentence)?.groups;
  if (more) {
    const count = /^une?$/.test(more.count) ? 1 : Number(more.count);
    if (more.add || (more.more && !more.remove)) return interpretTotal(metrics.totalUnits + count, metrics);
    if (more.remove || more.less) return interpretTotal(metrics.totalUnits - count, metrics);
  }
  return null;
}

function interpretMix(parts: (readonly [Typology, number])[], metrics: ProgramMetrics, ambiguous: boolean): Interpretation | null {
  if (hasRepeat(parts)) return null;
  const current = (t: Typology) => metrics.byTypology[t].count;
  const target = new Map(parts);
  const wanted = byTypology((t) => target.get(t) ?? current(t));

  if (parts.length === 1) {
    const [t, n] = parts[0];
    // « Je veux 12 T2 » : douze en tout, ou douze de plus ? Sans T2 aujourd'hui, c'est pareil.
    if (ambiguous && n > 0 && current(t) > 0) {
      return clarify(`Voulez-vous ${n} ${t} en tout, ou ${n} ${t} de plus ? Le programme en compte ${current(t)}.`, [
        `Je veux ${n} ${t} en tout`,
        `Ajoute ${n} ${t}`,
      ]);
    }
    const gap = n - current(t);
    return changeTo(wanted, metrics, `J'ai compris ${n} ${t} en tout, soit ${Math.abs(gap)} de ${gap > 0 ? "plus" : "moins"}. Les autres typologies ne changent pas.`);
  }

  const forgotten = present(metrics).filter((t) => !target.has(t));
  if (forgotten.length > 0) {
    const kept = forgotten.map((t) => [t, current(t)] as const);
    const inOrder = (extra: (readonly [Typology, number])[]) =>
      listOf([...parts, ...extra].sort(([a], [b]) => TYPOLOGIES.indexOf(a) - TYPOLOGIES.indexOf(b)));
    return clarify(`Le programme contient aussi ${listOf(kept)}. Faut-il les garder ?`, [
      `Je veux ${inOrder(kept)}`,
      `Je veux ${inOrder(forgotten.map((t) => [t, 0] as const))}`,
    ]);
  }
  return changeTo(wanted, metrics, null);
}

/** Des parts en nombres entiers dont la somme est exacte : les plus grands restes sont servis d'abord. */
function interpretShares(parts: (readonly [Typology, number])[], metrics: ProgramMetrics): Interpretation | null {
  if (hasRepeat(parts)) return null;
  const { totalUnits } = metrics;
  const sum = Math.round(parts.reduce((s, [, share]) => s + share, 0) * 100) / 100;
  const units = plural(totalUnits, "logement");

  if (parts.length === 1 && sum < 100) {
    const [t, share] = parts[0];
    const target = Math.round((totalUnits * share) / 100);
    const gap = target - metrics.byTypology[t].count;
    const intro = `${String(share).replace(".", ",")} % de ${units}, cela fait ${target} ${t}. Le programme en compte ${metrics.byTypology[t].count}`;
    if (gap === 0) return clarify(`${intro} : rien à changer.`);
    const others = present(metrics).filter((other) => other !== t);
    const suggestions =
      gap > 0
        ? others.filter((o) => metrics.byTypology[o].count >= gap).map((o) => `Remplace ${gap} ${o} par ${gap} ${t}`)
        : (others.length > 0 ? others : TYPOLOGIES.filter((o) => o === "T3" || o === "T2").filter((o) => o !== t)).map((o) => `Remplace ${-gap} ${t} par ${-gap} ${o}`);
    return clarify(`${intro}. ${gap > 0 ? "Quels logements remplacer" : "Par quoi remplacer les autres"} ?`, suggestions);
  }
  if (sum !== 100) return clarify(`Ces parts font ${String(sum).replace(".", ",")} % au total. Elles doivent faire 100 %.`);

  const exact = parts.map(([t, share]) => ({ t, value: (totalUnits * share) / 100 }));
  const counts = byTypology((t) => Math.floor(exact.find((e) => e.t === t)?.value ?? 0));
  const missing = totalUnits - TYPOLOGIES.reduce((s, t) => s + counts[t], 0);
  [...exact]
    .sort((a, b) => (b.value % 1) - (a.value % 1))
    .slice(0, missing)
    .forEach(({ t }) => (counts[t] += 1));
  return changeTo(counts, metrics, `Sur ${units}, cela donne ${listOf(parts.map(([t]) => [t, counts[t]] as const))}.`);
}

/** Un nouveau total ne dit pas quels logements ajouter ou retirer : on le demande. */
function interpretTotal(total: number, metrics: ProgramMetrics): Interpretation | null {
  const gap = total - metrics.totalUnits;
  const now = `Le programme compte ${plural(metrics.totalUnits, "logement")}`;
  if (total < 1) return clarify(`${now} : il doit en garder au moins un.`);
  if (gap === 0) return clarify(`${now} : c'est déjà le cas.`, [`Conserve ${total} logements au total`]);
  const n = Math.abs(gap);
  const what = n > 1 ? `les ${n} logements` : "le logement";
  // Les typologies les plus présentes d'abord.
  const types = present(metrics).sort((a, b) => metrics.byTypology[b].count - metrics.byTypology[a].count);
  return gap > 0
    ? clarify(`${now}. De quelle typologie sont ${what} à ajouter ?`, types.map((t) => `Ajoute ${n} ${t}`))
    : clarify(
        `${now}. De quelle typologie sont ${what} à retirer ?`,
        types.filter((t) => metrics.byTypology[t].count >= n).map((t) => `Retire ${n} ${t}`),
      );
}
