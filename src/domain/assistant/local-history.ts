import type { HistoryCommand, Interpretation } from "./interpretation";
import { wantsBack } from "./local-small-talk";

/*
 * Annuler, rétablir, revenir à une version, comparer, lister. Le texte est déjà
 * normalisé. Comme pour les modifications, la phrase doit être comprise en entier.
 */
const END = "(?:[\\s,]*(?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*$";
const phrase = (source: string) => new RegExp(`^(?:${source})${END}`);

const CHANGE = "(?:modification|modif|changement|demande|proposition|action|operation)";
const BACK =
  "(?:reviens?|revenir|revenez|retour|retourne[rz]?|retabli(?:s|r|ssez)|restaure[rz]?|repren(?:ds|dre|ez)|remet(?:s|tre|tez)|passe[rz]?)";
const FIRST = "(?:initiale?|originale?|d origine|de depart)";

const UNDO = [
  phrase(
    `(?:annule[rz]?|defai(?:s|re|tes))(?:[ -](?:la|le|ca|cela))?(?: (?:la |ma |mon |cette |ce |le )?(?:derniere? )?${CHANGE}(?: precedente?)?)?`,
  ),
  phrase(
    `${BACK} (?:en arriere|(?:a |au |sur )?(?:la |l )?(?:version|etat|programme) (?:precedente?|d avant|anterieure?))`,
  ),
];
const REDO = phrase(
  `(?:retabli(?:s|r|ssez)|refai(?:s|re|tes))(?:[ -](?:la|le|ca|cela))?(?: (?:la |ma |cette |ce |le )?(?:derniere? )?${CHANGE}(?: annulee?)?)?`,
);
const RESTORE = phrase(`${BACK} (?:a |au |sur )?(?:la )?(?:version |v)(?<number>\\d+)`);
const RESTORE_FIRST = phrase(
  `${BACK} (?:a |au |sur )?(?:la |le |l )?(?:(?:version|programme|etat) ${FIRST}|(?:premiere|1e?re) version)`,
);
const START_OVER = phrase(
  "(?:remet(?:s|tre|tez)|repar(?:s|t|tir|tez)|recommence[rz]?|repren(?:ds|dre|ez)|revien(?:s|t)|revenir)(?: (?:le |ce |tout |tout le )?(?:programme|projet|scenario)?)?(?: ?(?:a|de) zero| ?(?:du|au) (?:debut|depart|point de depart))|(?:reinitialise|recommence)[rz]? (?:le |ce )(?:programme|projet|scenario)",
);
const LIST = phrase(
  "(?:(?:montre|affiche|donne|liste|presente)[rz]?(?:[ -]moi)? |quelles? sont )?(?:l |les |toutes les )?(?:historique(?: des (?:versions|modifications))?|(?:differentes )?versions(?: du (?:programme|projet))?)",
);

const command = (action: HistoryCommand["action"], versions: number[] = []): Interpretation => ({
  kind: "history",
  action,
  versions,
});

export function interpretHistory(sentence: string): Interpretation | null {
  if (wantsBack(sentence) || UNDO.some((pattern) => pattern.test(sentence))) return command("undo");
  if (REDO.test(sentence)) return command("redo");
  const number = RESTORE.exec(sentence)?.groups?.number;
  if (number) return command("restore", [Number(number)]);
  if (RESTORE_FIRST.test(sentence) || START_OVER.test(sentence)) return command("restore", [1]);
  if (LIST.test(sentence)) return command("list");

  const compare = /^(?:compare[rz]?(?:[ -]moi)?|qu est[ -]ce qui a change|(?:quelles? (?:est|sont) )?(?:la |les )?differences?)\b(?<rest>.*)$/.exec(sentence);
  const versions = compare && comparedVersions(compare.groups!.rest);
  if (versions) return command("compare", versions);

  // L'intention est claire, mais pas la version visée : on le demande.
  if (/^compar.*\bversions?\b/.test(sentence)) {
    return {
      kind: "clarify",
      question: "Quelles versions voulez-vous comparer ?",
      suggestions: ["Compare les deux dernières versions", "Montre l'historique"],
    };
  }
  if (/^(?:annul|defai[st]|revien|revenir)|^(?:retabli|restaur|repren|remet).*\bversions?\b/.test(sentence)) {
    return {
      kind: "clarify",
      question: "Je peux annuler la dernière modification, ou revenir à une version précise. Que voulez-vous faire ?",
      suggestions: ["Annule la dernière modification", "Montre l'historique"],
    };
  }
  return null;
}

/**
 * « les versions 1 et 3 » → [1, 3] · « avec la version initiale » → [1] · « les 2 dernières
 * versions » → [] · `null` s'il reste un mot inconnu ou si les versions sont ambiguës.
 */
function comparedVersions(text: string): number[] | null {
  const numbers: number[] = [];
  let previous = false;
  const unknown = text
    .replace(/\b2 dernieres\b|\b(?:precedente?|d avant)\b/g, () => ((previous = true), ""))
    .replace(new RegExp(`\\b(?:${FIRST}|premiere|1e?re)\\b`, "g"), () => (numbers.push(1), ""))
    .replace(/\bv?(\d+)\b/g, (_, n) => (numbers.push(Number(n)), ""))
    .replace(/\b(?:actuelle?|courante?|derniere|versions?|programme|celle|depuis|entre|avec|et|les?|la|l|au?)\b|[\s,.!?]/g, "");
  if (unknown !== "" || numbers.length > 2 || (previous && numbers.length > 0)) return null;
  return previous || numbers.length > 0 || /^[\s?]*$/.test(text) ? numbers : null;
}
