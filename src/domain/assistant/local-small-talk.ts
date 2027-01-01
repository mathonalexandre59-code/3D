import { plural, type ProgramMetrics } from "../program";
import { exampleRequests } from "./examples";
import type { Interpretation } from "./interpretation";
import { normalize } from "./normalize";

const END = "[\\s,.!?]*$";
const phrase = (source: string) => new RegExp(`^(?:${source})${END}`);

const HELLO = "(?:bonjour|bonsoir|salut|coucou|hello)(?: a (?:tous|toi|vous))?";
const POLITE = "(?:svp|stp|s il (?:te|vous) plait)";
const GREETING = phrase(HELLO);
const THANKS = phrase(
  "(?:(?:ok|super|parfait|tres bien|genial)[\\s,!.]*)?(?:merci(?: (?:beaucoup|bien|a toi|a vous|pour tout))?|super|parfait|tres bien|genial|bravo)",
);
const HELP = phrase(
  `(?:${HELLO}[\\s,!.]*)?(?:(?:a l )?aide(?:[ -]moi)?|help|(?:tu peux|peux[ -]tu|vous pouvez|pouvez[ -]vous) m aider|j ai besoin d aide|(?:que|qu est[ -]ce que|dis[ -]moi ce que) (?:(?:sais|peux)[ -]tu|(?:savez|pouvez)[ -]vous|tu (?:sais|peux)|vous (?:savez|pouvez)) faire|(?:tu|vous) (?:sais|peux|savez|pouvez) faire quoi|(?:tu es|vous etes) qui|qui (?:es[ -]tu|etes[ -]vous)|a quoi (?:tu sers|sers[ -]tu|servez[ -]vous)|comment (?:ca marche|ca fonctionne|faire|t utiliser)|(?:quelles? sont )?tes (?:fonctions|capacites|possibilites))(?: ${POLITE})?`,
);

const say = (question: string, suggestions: string[] = []): Interpretation => ({ kind: "clarify", question, suggestions });

/** Politesses et « Que sais-tu faire ? » : une réponse courte, sans jamais appeler l'IA. */
export function interpretSmallTalk(sentence: string, metrics: ProgramMetrics): Interpretation | null {
  const examples = exampleRequests(metrics).slice(0, 3);
  if (GREETING.test(sentence)) {
    return say(`Bonjour. Que voulez-vous étudier sur ce programme de ${plural(metrics.totalUnits, "logement")} ?`, examples);
  }
  if (THANKS.test(sentence)) return say("Avec plaisir. Dites-moi quand vous voulez étudier autre chose.");
  if (HELP.test(sentence)) {
    return say(
      "Je sais modifier les typologies, les surfaces et le nombre de niveaux, proposer et comparer des scénarios, annuler une modification et répondre aux questions sur le programme. Rien ne change sans votre accord.",
      examples,
    );
  }
  return null;
}

const ACCEPT = phrase(
  "(?:(?:oui|ok|d accord|parfait|tres bien)[\\s,!.]*)?(?:oui|ok|d accord|(?:j )?accepte[rz]?|(?:je )?valide[rz]?|applique[rz]?|vas[ -]y|allez[ -]y|c est (?:bon|ok|parfait)|je suis d accord)(?:[ -](?:la|le|ca|cela|cette (?:proposition|modification)|la (?:proposition|modification)))?",
);
const REFUSE = phrase(
  "(?:non[\\s,!.]*)?(?:non(?: merci)?|(?:je )?refuse[rz]?|(?:je )?rejette|laisse tomber)(?:[ -](?:la|le|ca|cela|cette (?:proposition|modification)|la (?:proposition|modification)))?",
);

/** « Oui, j'accepte », « Non merci » : une décision sur la proposition en attente. */
export function interpretDecision(text: string): "accept" | "refuse" | null {
  const sentence = normalize(text);
  return ACCEPT.test(sentence) ? "accept" : REFUSE.test(sentence) ? "refuse" : null;
}
