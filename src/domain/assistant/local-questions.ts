import { layoutBuilding } from "../building";
import { TYPOLOGIES, floorLabel, formatArea, type Program, type ProgramMetrics } from "../program";
import type { Interpretation, Query, UnsupportedTopic } from "./interpretation";

/** Sujets reconnus mais pas encore traités : l'application le dit, sans appeler l'IA. */
const UNSUPPORTED: [RegExp, UnsupportedTopic][] = [
  [/\b(?:reglement[a-z]*|normes?|pmr|plu|re ?2020|incendie|accessibilite)\b/, "regulation"],
  [/\b(?:pdf|ifc|dxf|dwg|bim)\b/, "documents"],
  // « Sur le plan financier » ne parle pas d'un dessin.
  [/\bredessine[rz]?\b.*\b(?:logements?|appartements?|t[1-5])\b/, "documents"],
  [/\bplans?\b(?! (?:financi|economi|techni|soci|humain|energ|environn|thermi)[a-z]*)/, "documents"],
  [/\blogements [a-z]\d{3,4}\b/, "single_unit"],
  [
    /\b(?:parkings?|stationnements?|garages?|caves?|ascenseurs?|piscines?|facades?|toitures?|toits?|balcons?|terrasses?|jardins?|loggias?|couleurs?|panneaux solaires)\b/,
    "building",
  ],
];

const QUESTION =
  /^(?:combien|quel|quels|quelles?|qu |que |est[ -]ce|y a[ -]t[ -]il|donne|affiche|montre|resume|recapitule|rappelle|presente|decris|fai(?:s|tes)(?:[ -](?:moi|nous))? (?:un |une |le |la )(?:point|resume|synthese|recapitulatif)|(?:la |le |les )?(?:surface|repartition|nombre|points?|resume|synthese))|\?$/;

/**
 * Demande de conseil, hypothèse, modification, ou donnée que le programme ne contient
 * pas (terrain, balcons, orientation…) : on ne répond pas à côté.
 */
const NOT_A_LOOKUP =
  /\b(?:faut|faudrait|devrait|devrais|ideale?|conseil[a-z]*|pourquoi|comment|minim[a-z]*|maxim[a-z]*|si|pourrai[a-z]*|ajout[a-z]*|retir[a-z]*|suppri[a-z]*|enlev[a-z]*|remplac[a-z]*|augment[a-z]*|redui[a-z]*|agrandi[a-z]*|pass[a-z]*|\d+(?:er|e|eme) niveaux|premier niveaux|terrain|plancher|balcons?|terrasses?|jardins?|parkings?|stationnements?|toitures?|facades?|sociaux|plai|pls|nord|sud|ouest|orient[a-z]*)\b/;

/** L'ordre compte : « combien de logements par étage » parle d'étages, pas du total. */
const TOPICS: [RegExp, Query["topic"]][] = [
  [/vigilance|incoheren|coheren|alerte|anomalie|\bproblemes?\b|\berreurs?\b|points? faibles?/, "warnings"],
  [/\bcommun(?:s|es)?\b/, "economics"],
  [/par niveaux|chaque niveaux|quel niveaux .*\b(?:plus|moins)\b|repartition|combien (?:de|d) niveaux|nombre de niveaux/, "floors"],
  [/(?:surface|superficie|taille).*moyen/, "average_area"],
  [/surface|superficie/, "habitable_area"],
  [/prix|cout|budget|montant/, "economics"],
  [/(?:combien|nombre|pourcentage|proportion|\bpart\b).*(?:logements|t[1-5])/, "unit_count"],
  [/chiffres (?:cles|principaux|essentiels)|resum|synthese|recapitul|presente|decris|faites? .*point|fais .*point/, "summary"],
];

/** Reconnaît une question sur le programme. La réponse est calculée par le moteur. */
export function interpretQuestion(sentence: string, metrics: ProgramMetrics): Interpretation | null {
  const unsupported = UNSUPPORTED.find(([pattern]) => pattern.test(sentence));
  if (unsupported) return { kind: "unsupported", topic: unsupported[1] };
  if (!QUESTION.test(sentence) || NOT_A_LOOKUP.test(sentence)) return null;

  const topic = TOPICS.find(([pattern]) => pattern.test(sentence))?.[1];
  if (!topic) return null;

  const explicitFloor = /\br\+(\d+)\b/.exec(sentence)?.[1];
  const floor = explicitFloor
    ? Number(explicitFloor)
    : /\brdc\b/.test(sentence)
      ? 0
      : /\bdernier niveaux\b/.test(sentence)
        ? metrics.floorCount - 1
        : null;
  const named = TYPOLOGIES.filter((t) => sentence.includes(t.toLowerCase()));
  const typologies = /par (?:typologies?|types?)\b/.test(sentence)
    ? TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0)
    : named;
  return {
    kind: "question",
    queries: (typologies.length > 0 ? typologies : [null]).map((typology) => ({ topic, typology, floor })),
  };
}

const UNIT_LABEL = /\b([a-z]{1,2}\d{3,4})\b/;
const ABOUT_UNIT = /\b(?:surface|superficie|taille|type|typologie|caracteristiques|niveaux|m2|fait|mesure|combien)\b/;
const CHANGES_UNIT = /\b(?:supprime|enleve|retire|remplace|transforme|converti|change|modifie|passe|met|agrandi|redui|augmente|deplace|oriente|ajoute|ouvre|entre|visite|exporte|telecharge|a \d+ m2)[a-z]*\b/;

/** « Quelle est la surface du logement A102 ? » : la fiche du logement, telle que la maquette la montre. */
export function interpretUnitQuestion(sentence: string, program: Program): Interpretation | null {
  const label = UNIT_LABEL.exec(sentence)?.[1].toUpperCase();
  if (!label || !QUESTION.test(sentence) || !ABOUT_UNIT.test(sentence) || CHANGES_UNIT.test(sentence)) return null;
  const unit = layoutBuilding(program).units.find((u) => u.label === label);
  return unit
    ? { kind: "clarify", question: `Le logement ${label} est un ${unit.typology} de ${formatArea(unit.area)}, au ${floorLabel(unit.floor)}.`, suggestions: [`Entre dans le ${label}`] }
    : { kind: "clarify", question: `Je ne trouve pas de logement ${label} dans ce scénario. Les numéros se lisent sur la maquette, en choisissant un niveau.`, suggestions: [] };
}
