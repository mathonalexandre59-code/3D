import type { Interpretation } from "./interpretation";

/*
 * Ce qui se fait dans l'application, et non dans le programme : enregistrer, renommer, importer…
 * L'assistant dit où aller, sans appeler l'IA. Le texte est déjà normalisé, l'ouverture est retirée.
 */
const END = "(?:[\\s,]*(?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*$";
const phrase = (source: string) => new RegExp(`^(?:comment )?(?:${source})${END}`);
const PROJECT = "(?:(?:le |ce |mon |l )?(?:projet|operation))";
const FORMATS = "(?:ifc|dxf|dwg|bim|revit|autocad|archicad|sketchup|excel|word)";

const SAVE = phrase(`(?:enregistre|sauvegarde|sauve)[rz]?(?: (?:${PROJECT}|(?:le |mon |tout le )?(?:programme|travail)|tout))?`);
const RENAME = phrase(`(?:renomme[rz]? ${PROJECT}|(?:change|modifie|corrige)[rz]? (?:le |du )?(?:nom|titre) (?:du|de ce|de mon) projet)(?: (?:en|par|pour) .+)?`);
const CITY = phrase(`(?:change|modifie|corrige)[rz]? (?:la |de )?(?:ville|commune)(?: du projet)?(?: (?:en|par|pour) .+)?`);
const DELETE = phrase(`(?:supprime|efface|archive)[rz]? ${PROJECT}`);
const CREATE = phrase("(?:cree|creer|ajoute|commence|demarre|ouvre)[rz]? (?:un )?(?:nouveau|autre) projet");
const IMPORT = phrase("(?:importe|charge|televerse|depose|joindre|joins|ajoute)[rz]? (?:(?:un|le|mon|des|les|mes|une) )?(?:plans?|documents?|fichiers?|images?|pdf|photos?)(?: (?:pdf|en pdf|d architecte|du batiment))?");
const OTHER_FORMAT = new RegExp(`\\b${FORMATS}\\b`);
const EXPORTS = /\b(?:exporte|telecharge|enregistre|envoie|genere|sor)[a-z]*\b/;

const MENU = "Dans « Projets », ouvrez le menu « … » de sa carte";
const say = (question: string, suggestions: string[] = []): Interpretation => ({ kind: "clarify", question, suggestions });

export function interpretAppRequest(sentence: string): Interpretation | null {
  if (SAVE.test(sentence)) {
    return say(`Tout est déjà enregistré : chaque modification acceptée crée une version, à retrouver dans l'historique. Pour garder un fichier chez vous : ${MENU.replace("Dans", "dans")}, puis « Télécharger une sauvegarde ».`);
  }
  if (RENAME.test(sentence) || CITY.test(sentence)) return say(`Le nom et la ville se changent depuis la liste. ${MENU}, puis « Renommer ».`);
  if (DELETE.test(sentence)) return say(`Je ne supprime jamais un projet moi-même. ${MENU}, puis « Supprimer » : une confirmation vous sera demandée.`);
  if (CREATE.test(sentence)) return say("Un nouveau projet se crée depuis la liste : cliquez sur la flèche, en haut à gauche, puis sur « Nouveau projet ». Pour garder celui-ci et essayer autre chose, demandez plutôt un scénario.", ["Crée un nouveau scénario"]);
  if (OTHER_FORMAT.test(sentence)) {
    return EXPORTS.test(sentence)
      ? say("Ce format n'existe pas encore à l'export. Je sais préparer un PDF à l'échelle, avec la maquette, les niveaux et les logements.", ["Exporte le projet en PDF"])
      : say("Les fichiers IFC, DXF et DWG ne sont pas encore pris en charge. Exportez une vue en PDF depuis votre logiciel, puis déposez-la dans « Dossier », « Plans ».");
  }
  if (IMPORT.test(sentence)) {
    return say("Ouvrez « Dossier », puis « Plans », et déposez-y un PDF ou une image. Je n'en devine aucune dimension : vous pourrez le consulter, ou redessiner un logement par-dessus.");
  }
  return null;
}
