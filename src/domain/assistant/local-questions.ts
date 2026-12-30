import { TYPOLOGIES, type ProgramMetrics } from "../program";
import type { Interpretation, Query, UnsupportedTopic } from "./interpretation";

/** Sujets reconnus mais pas encore traités : l'application le dit, sans appeler l'IA. */
const UNSUPPORTED: [RegExp, UnsupportedTopic][] = [
  [/\b(?:reglement[a-z]*|normes?|pmr|plu|re ?2020|incendie|accessibilite)\b/, "regulation"],
  [/\b(?:loyers?|prix du marche|marche (?:immobilier|locatif|local)|concurren[a-z]*|prix (?:de l |d un |du )?immobilier)\b/, "market"],
  [
    /^(?:quel(?:le)?s? (?:programme|programmation|typologies?|repartition|logements)\b.*\b(?:pertinente?s?|adaptee?s?|ideale?s?|recherchee?s?|demandee?s?|construire)|(?:que|quoi)(?: faut[ -]il| (?:dois|devrais)[ -]je)? construire)\b/,
    "market",
  ],
  [/\b(?:pdf|ifc|dxf|dwg|bim)\b/, "documents"],
  // « Sur le plan financier » ne parle pas d'un dessin.
  [/\bplans?\b(?! (?:financi|economi|techni|soci|humain|energ|environn|thermi)[a-z]*)/, "documents"],
  [/\blogements [a-z]\d{3,4}\b/, "single_unit"],
  [
    /\b(?:parkings?|stationnements?|garages?|caves?|ascenseurs?|piscines?|facades?|toitures?|toits?|balcons?|terrasses?|jardins?|loggias?|couleurs?|panneaux solaires)\b/,
    "building",
  ],
];

const QUESTION =
  /^(?:combien|quel|quels|quelles?|qu |que |est ce|y a t il|donne|affiche|montre|resume|recapitule|rappelle|presente|decris|fai(?:s|tes)(?:[ -](?:moi|nous))? (?:un |une |le |la )(?:point|resume|synthese|recapitulatif)|(?:la |le |les )?(?:surface|repartition|nombre|points?|resume|synthese))|\?$/;

/**
 * Demande de conseil, hypothèse, modification, ou donnée que le programme ne contient
 * pas (terrain, balcons, orientation…) : on ne répond pas à côté.
 */
const NOT_A_LOOKUP =
  /\b(?:faut|faudrait|devrait|devrais|ideale?|conseil[a-z]*|pourquoi|comment|minim[a-z]*|maxim[a-z]*|si|pourrai[a-z]*|ajout[a-z]*|retir[a-z]*|suppri[a-z]*|enlev[a-z]*|remplac[a-z]*|augment[a-z]*|redui[a-z]*|agrandi[a-z]*|pass[a-z]*|\d+(?:er|e|eme) niveaux|premier niveaux|terrain|plancher|balcons?|terrasses?|jardins?|parkings?|stationnements?|toitures?|facades?|sociaux|plai|pls|nord|sud|ouest|orient[a-z]*)\b/;

/** L'ordre compte : « combien de logements par étage » parle d'étages, pas du total. */
const TOPICS: [RegExp, Query["topic"]][] = [
  [/vigilance|incoheren|coheren|alerte|anomalie/, "warnings"],
  [/\bcommun(?:s|es)?\b/, "economics"],
  [/par niveaux|chaque niveaux|quel niveaux .*\b(?:plus|moins)\b|repartition|combien (?:de|d) niveaux|nombre de niveaux/, "floors"],
  [/(?:surface|superficie|taille).*moyen/, "average_area"],
  [/surface|superficie/, "habitable_area"],
  [/prix|cout|budget|montant/, "economics"],
  [/(?:combien|nombre).*(?:logements|t[1-5])/, "unit_count"],
  [/resum|synthese|recapitul|presente|decris|faites? .*point|fais .*point/, "summary"],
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
