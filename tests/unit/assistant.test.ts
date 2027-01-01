import { describe, expect, it } from "vitest";
import { exampleRequests, interpretDecision, interpretLocally, interpretationSchema, replyTo, viewRequested } from "@/domain/assistant";
import { applyChange, changeRequestSchema } from "@/domain/changes";
import { TYPOLOGIES, byTypology, computeMetrics, type ByTypology } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());
const understand = (text: string) => {
  const result = interpretLocally(text, horizon);
  // Les règles gratuites désignent un logement par son identifiant, ce que l'IA ne peut pas faire.
  if (result?.kind === "change") expect(changeRequestSchema.parse(result.request)).toEqual(result.request);
  else if (result) expect(interpretationSchema.parse(result)).toEqual(result);
  return result;
};
const operations = (text: string) => {
  const result = understand(text);
  return result?.kind === "change" ? result.request.operations : result;
};
const mix = (changes: Partial<ByTypology<number>>) => ({
  action: "update_typology_distribution",
  changes: { ...byTypology(() => 0), ...changes },
});
const respond = (text: string) => {
  const result = understand(text);
  if (!result || ["history", "variants", "scenario", "interior", "market"].includes(result.kind)) {
    throw new Error(`Réponse inattendue à « ${text} »`);
  }
  return replyTo(result as Parameters<typeof replyTo>[0], horizon);
};
const answer = (text: string) => {
  const reply = respond(text);
  return reply.kind === "message" ? reply.text : reply.kind;
};

describe("exemples du cahier des charges, compris sans IA", () => {
  it("test de démonstration complet", () => {
    const text =
      "Remplace cinq T2 par cinq T3, conserve le nombre total de logements et répartis les logements de manière cohérente sur les trois étages.";
    expect(understand(text)).toEqual({
      kind: "change",
      assumption: null,
      request: { operations: [mix({ T2: -5, T3: 5 }), { action: "redistribute_floors" }], preserveTotalUnits: true },
    });
    const reply = respond(text);
    if (reply.kind !== "proposal") throw new Error(reply.kind);
    const { action, summary, keptTotal } = reply.proposal;
    const result = action.type === "change" ? applyChange(horizon, action.request) : null;
    if (!result?.ok) throw new Error("Proposition inapplicable");
    const metrics = computeMetrics(result.program);
    expect(TYPOLOGIES.map((t) => metrics.byTypology[t].count)).toEqual([0, 5, 25, 10, 0]);
    expect([metrics.totalUnits, metrics.habitableArea]).toEqual([40, 2680]);
    expect([summary, keptTotal]).toEqual(["5 T2 en moins, 5 T3 en plus", 40]);
  });

  it("la version avec rappel du contexte", () => {
    expect(
      understand(
        "Sur cette résidence de 40 logements, remplace 5 T2 par 5 T3, conserve le nombre total de logements et répartis les appartements de manière cohérente sur les étages.",
      ),
    ).toMatchObject({ kind: "change", request: { preserveTotalUnits: true } });
    expect(understand("Sur cette résidence de 60 logements, remplace 5 T2 par 5 T3")?.kind).toBe("clarify");
  });

  it.each([
    ["Ajoute 3 T4.", [mix({ T4: 3 })]],
    ["Remplace 5 T2 par 5 T3.", [mix({ T2: -5, T3: 5 })]],
    ["Réduis la surface moyenne des T2 à 45 m².", [{ action: "set_typology_area", typology: "T2", area: 45 }]],
    ["Répartis les logements de manière équilibrée sur les étages.", [{ action: "redistribute_floors" }]],
    ["Conserve 40 logements au total.", [{ action: "lock_total_units", totalUnits: 40 }]],
  ])("%s", (text, expected) => expect(operations(text)).toEqual(expected));

  it("demande une précision pour « davantage de logements familiaux »", () => {
    const result = understand("Je veux davantage de logements familiaux.");
    expect(result?.kind).toBe("clarify");
    // Chaque piste proposée est elle-même une demande comprise.
    for (const s of result?.kind === "clarify" ? result.suggestions : []) expect(understand(s)?.kind).toBe("change");
  });

  it("répond aux questions avec les chiffres du moteur", () => {
    expect(answer("Quelle est la surface habitable totale ?")).toContain("2 590 m²".replace(" ", "\u202f"));
    expect(answer("Quels sont les points de vigilance de ce programme ?")).toContain("Aucune incohérence détectée");
  });

  it("annonce ce qui n'est pas encore disponible", () => {
    expect(understand("Propose-moi trois variantes de programmation.")).toEqual({ kind: "variants", count: 3, items: [] });
  });
});

describe("autres formulations", () => {
  it.each([
    ["Peux-tu remplacer cinq deux-pièces par cinq trois-pièces, s'il te plaît ?", [mix({ T2: -5, T3: 5 })]],
    ["Je voudrais transformer 2 F3 en studios", [mix({ T3: -2, T1: 2 })]],
    ["ajoute 2 T3 et un T4 puis retire vingt-et-un T2", [mix({ T3: 2, T4: 1, T2: -21 })]],
    ["Supprime tous les T4", [mix({ T4: -10 })]],
    ["Augmente la surface des T3 de 5 m²", [{ action: "adjust_typology_area", typology: "T3", delta: 5, unit: "m2" }]],
    ["Réduis les T4 de 10 %", [{ action: "adjust_typology_area", typology: "T4", delta: -10, unit: "percent" }]],
    [
      "Passe la surface des T2 à 46,5 m² et celle des T3 à 62 m²",
      [
        { action: "set_typology_area", typology: "T2", area: 46.5 },
        { action: "set_typology_area", typology: "T3", area: 62 },
      ],
    ],
    ["Ajoute un étage", [{ action: "set_floor_count", floorCount: 4 }]],
    ["Passe le bâtiment à cinq niveaux", [{ action: "set_floor_count", floorCount: 5 }]],
    ["Équilibre les étages", [{ action: "redistribute_floors" }]],
    ["Libère le total de logements", [{ action: "lock_total_units", totalUnits: null }]],
  ])("%s", (text, expected) => expect(operations(text)).toEqual(expected));

  it("ne pose pas de contrainte durable quand le total est une condition de la demande", () => {
    for (const text of ["Remplace 5 T2 par 5 T3 en conservant 40 logements", "Remplace 5 T2 par 5 T3 sans changer le total"]) {
      expect(understand(text)).toMatchObject({
        request: { operations: [{ action: "update_typology_distribution" }], preserveTotalUnits: true },
      });
      expect(operations(text)).toHaveLength(1);
    }
  });

  it("explique quand « les T2 » est compris comme « tous les T2 »", () => {
    expect(understand("Remplace les T2 par des T3")).toMatchObject({ assumption: expect.stringContaining("les 10 T2") });
  });

  it.each([
    "Ajoute des T4",
    "Remplace des T2 par des T3",
    "Réduis les T2 à 50 m²",
    "Supprime les T5",
    "Répartis les logements sur les cinq étages",
    "Je veux plus de T3",
  ])("demande une précision : %s", (text) => expect(understand(text)?.kind).toBe("clarify"));
});

describe("questions", () => {
  it.each([
    ["Combien de logements ?", "40 logements"],
    ["Combien y a-t-il de T3 au R+1 ?", "6 T3 au niveau R+1"],
    ["Combien de T2 au deuxième étage ?", "3 T2 au niveau R+2"],
    ["Combien de T4 au rez-de-chaussée ?", "3 T4 au niveau RDC"],
    ["Quelle est la surface moyenne des T2 ?", "47 m²"],
    ["Quelle est la surface des T2 et des T3 ?", "470 m²"],
    ["Combien d'étages ?", "3 niveaux"],
    ["Combien de logements par étage ?", "R+1 : 14 logements"],
    ["Combien de T3 au R+7 ?", "n'a pas de niveau R+7"],
    ["Quel est le budget ?", "ne sont renseignés"],
    ["Quelle est la surface des parties communes ?", "ne sont renseignés"],
    ["Quelle est la surface du R+1 ?", "906 m²"],
    ["Résume le programme", "10 T2, 20 T3, 10 T4"],
  ])("%s", (text, expected) => expect(answer(text)).toContain(expected));
});

describe("demandes exprimées par le résultat voulu", () => {
  it.each([
    ["Je veux 5 T2, 25 T3 et 10 T4", mix({ T2: -5, T3: 5 })],
    ["Je voudrais 8 T2, 22 T3 et 10 T4 au total", mix({ T2: -2, T3: 2 })],
    ["Passe à 12 T2", mix({ T2: 2 })],
    ["Je veux 6 T2 en tout", mix({ T2: -4 })],
    ["Je veux 5 T5", mix({ T5: 5 })],
    ["Il faudrait 25 % de T2, 60 % de T3 et 15 % de T4", mix({ T3: 4, T4: -4 })],
    // 13,2 + 13,2 + 13,6 logements : le total reste exactement 40.
    ["Je veux 33 % de T2, 33 % de T3 et 34 % de T4", mix({ T2: 3, T3: -7, T4: 4 })],
    ["Mets 3 T4 de plus", mix({ T4: 3 })],
    ["2 T2 de moins et 2 T4 de plus", mix({ T2: -2, T4: 2 })],
    ["Passe 4 T3 en T4", mix({ T3: -4, T4: 4 })],
    ["Échange 2 T4 contre 2 T3", mix({ T4: -2, T3: 2 })],
    ["Double le nombre de T4", mix({ T4: 10 })],
    ["Remplace la moitié des T2 par des T3", mix({ T2: -5, T3: 5 })],
    ["Je veux un bâtiment de 4 étages", { action: "set_floor_count", floorCount: 4 }],
  ])("%s", (text, expected) => expect(operations(text)).toEqual([expected]));

  it.each([
    // Douze en tout, ou douze de plus ?
    ["Je veux 12 T2", ["Je veux 12 T2 en tout", "Ajoute 12 T2"]],
    ["Je veux 10 T2 et 30 T3", ["Je veux 10 T2, 30 T3 et 10 T4", "Je veux 10 T2, 30 T3 et 0 T4"]],
    ["Je veux 45 logements", ["Ajoute 5 T3", "Ajoute 5 T2", "Ajoute 5 T4"]],
    ["Retire 12 logements", ["Retire 12 T3"]],
    ["Je veux 60 % de T3", ["Remplace 4 T2 par 4 T3", "Remplace 4 T4 par 4 T3"]],
    ["Je ne veux plus de T2", ["Remplace 10 T2 par 10 T3", "Retire 10 T2"]],
    // Le dernier étage ne compte que trois T2.
    ["Remplace 5 T2 par 5 T3 au dernier étage", ["Transforme les T2 du R+2 en T3"]],
    ["Mets les T4 en haut", ["Répartis les logements de manière équilibrée"]],
    ["Supprime le dernier étage", ["Passe le bâtiment à 2 niveaux", "Retire 3 T2, 7 T3, 3 T4 et passe le bâtiment à 2 niveaux"]],
    ["Agrandis les T3", ["Augmente la surface des T3 de 3 m²", "Augmente la surface des T3 de 5 m²"]],
  ])("demande une précision, avec des réponses toutes prêtes : %s", (text, suggestions) => {
    const result = understand(text);
    expect(result).toMatchObject({ kind: "clarify", suggestions });
    // Chaque réponse proposée est elle-même une demande comprise.
    for (const s of suggestions) expect(understand(s)?.kind).toBe("change");
  });

  it("refuse des parts qui ne font pas 100 %, et reconnaît ce qui est déjà fait", () => {
    expect(understand("Je veux 50 % de T2 et 20 % de T3")).toMatchObject({ kind: "clarify", question: expect.stringContaining("70 %") });
    for (const text of ["Je veux 10 T2, 20 T3 et 10 T4", "Je veux 50 % de T3", "Je veux 40 logements"]) {
      expect(understand(text)?.kind).toBe("clarify");
    }
  });
});

describe("politesses, aide et décisions", () => {
  it("répond sans IA, avec des exemples applicables au programme", () => {
    for (const text of ["Bonjour", "Bonjour !", "Que sais-tu faire ?", "Aide-moi"]) {
      const result = understand(text);
      if (result?.kind !== "clarify") throw new Error(text);
      expect(result.suggestions).toHaveLength(3);
      for (const s of result.suggestions) expect(["change", "variants"]).toContain(understand(s)?.kind);
    }
    expect(understand("Merci beaucoup")?.kind).toBe("clarify");
  });

  it("propose des exemples qui existent dans le programme, quel qu'il soit", () => {
    const onlyT5 = programFromBrief({ ...HORIZON_BRIEF, mix: byTypology((t) => (t === "T5" ? 3 : 0)) }, counterId());
    const examples = exampleRequests(computeMetrics(onlyT5));
    expect(examples[0]).toBe("Remplace 3 T5 par 3 T4");
    for (const text of examples) {
      const result = interpretLocally(text, onlyT5);
      if (result?.kind === "change") expect(applyChange(onlyT5, result.request).ok).toBe(true);
      else expect(["variants", "question"]).toContain(result?.kind);
    }
  });

  it.each([
    ["Oui", "accept"],
    ["Ok, vas-y !", "accept"],
    ["J'accepte la proposition", "accept"],
    ["Non merci", "refuse"],
    ["Refuse", "refuse"],
    ["Oui mais avec 3 T4", null],
    ["Non, plutôt 3", null],
    ["Accepte 3 T4", null],
  ])("décision « %s »", (text, expected) => expect(interpretDecision(text)).toBe(expected));
});

describe("demandes hors du périmètre", () => {
  it.each([
    ["Ajoute un parking", "building"],
    ["Ajoute un niveau de parking", "building"],
    ["Remplace 5 T2 par 5 T3 et fais une piscine", "building"],
    ["Quels sont les programmes concurrents ?", "market"],
    ["Combien de demandeurs de logement social à Roubaix ?", "market"],
    ["Quel est le plafond de loyer ?", "regulation"],
    ["Le projet est-il conforme PMR ?", "regulation"],
  ])("%s", (text, topic) => expect(understand(text)).toEqual({ kind: "unsupported", topic }));
});

/** Plutôt ne rien faire que faire la moitié : ces phrases sont laissées à l'IA. */
describe("n'exécute jamais une demande comprise à moitié", () => {
  it.each([
    "",
    "Ne remplace pas 5 T2 par 5 T3",
    "Remplace 5 T2 par 5 T3 côté sud",
    "Remplace 5 T2 par 5 T3 seulement si le budget le permet",
    "Remplace les T2 par un T3",
    "Ajoute 3 T4 ou 4 T3",
    "Combien de T4 faut-il ajouter pour atteindre 3 000 m² ?",
    "Si on ajoute 3 T4, que devient le budget ?",
    "Remplace tous les T2 et les T3 par des T4",
    "Ajoute 3 T4 mais pas au rez-de-chaussée",
    "Ajoute 3 T4 et supprime le projet",
    "Quelle surface faut-il pour un T3 ?",
    "Combien de logements sociaux ?",
    "Conserve le nombre de T2",
    "Remplace 5 T2 et 3 T3 par des T4",
    "Ajoute trois T4 au total",
    "Réduis la surface des T2 à 45 m² au rez-de-chaussée",
    "Passe les T2 à 5",
    "Ajoute 1,5 T3",
    "Rends le programme un peu plus familial",
    "Remplace 5 T2 par 5 T3 et repeins l'entrée",
    "Je veux 5 T2 et 3 T2",
    "Agrandis les T3 au rez-de-chaussée de tous les immeubles",
    "Je veux 45 logements neufs",
    "Rétablis l'équilibre entre les T2 et les T3",
    "Compare avec d'autres résidences",
  ])("« %s »", (text) => expect(understand(text)).toBeNull());
});

describe("les plans importés", () => {
  it.each(["Lis le plan importé", "Redessine un logement sur mon plan", "Comment redessiner un logement ?"])("« %s » : ne devine rien, et montre comment redessiner", (text) => {
    expect(understand(text)).toEqual({ kind: "unsupported", topic: "documents" });
    expect(answer(text)).toContain("« Redessiner un logement »");
  });
});

describe("formulations courantes, comprises sans IA depuis l'audit", () => {
  it.each([
    ["Il me faudrait 4 T3 de plus", [mix({ T3: 4 })]],
    ["On a besoin de 5 T2 de plus", [mix({ T2: 5 })]],
    ["Passe en R+4", [{ action: "set_floor_count", floorCount: 5 }]],
    ["Je voudrais un immeuble en R+4", [{ action: "set_floor_count", floorCount: 5 }]],
    ["Mets 5 étages", [{ action: "set_floor_count", floorCount: 5 }]],
    ["Mets 2 étages de plus", [{ action: "set_floor_count", floorCount: 5 }]],
    ["Les T4 doivent faire 85 m²", [{ action: "set_typology_area", typology: "T4", area: 85 }]],
    ["Convertis 20 % des T3 en T4", [mix({ T3: -4, T4: 4 })]],
    ["Avec 3 T2 en moins et 3 T3 en plus", [mix({ T2: -3, T3: 3 })]],
  ])("%s", (text, expected) => expect(operations(text)).toEqual(expected));

  it("montre l'effet d'une hypothèse, sans rien changer", () => {
    for (const text of ["Et si on ajoutait 2 T5 ?", "Que se passe-t-il si on ajoute 2 T5 ?"]) {
      expect(understand(text), text).toMatchObject({ kind: "change", assumption: "Voici ce que cela donnerait.", request: { operations: [mix({ T5: 2 })] } });
    }
  });

  it("n'arrondit jamais une part, et ne la prend jamais pour le tout", () => {
    const result = understand("Supprime 25 % des T2");
    if (result?.kind !== "clarify") throw new Error("Une question était attendue");
    expect(result.question).toContain("25 % ne tombe pas juste");
    expect(result.suggestions).toEqual(["Retire 2 T2", "Retire 3 T2"]);
  });

  it("ne propose que des remplacements quand le total ne doit pas changer", () => {
    for (const text of ["Je veux davantage de logements familiaux sans changer le total", "Garde 40 logements mais avec plus de T3"]) {
      const result = understand(text);
      if (result?.kind !== "clarify") throw new Error(text);
      expect(result.suggestions.length, text).toBeGreaterThan(0);
      for (const s of result.suggestions) {
        expect(s).toMatch(/^Remplace/);
        expect(understand(s)?.kind).toBe("change");
      }
    }
  });

  it("donne la fiche d'un logement et la part d'une typologie", () => {
    expect(answer("Quelle est la surface du logement A102 ?")).toMatch(/A102 est un T\d de .* au R\+1/);
    expect(answer("Quel est le type du logement Z999 ?")).toContain("Je ne trouve pas");
    expect(answer("Quel est le pourcentage de T2 ?")).toContain("25 % des logements");
  });

  it("donne la hauteur de la maquette même sans terrain", () => {
    expect(answer("Quelle est la hauteur du bâtiment ?")).toContain("9,3 m de haut (R+2)");
  });

  it.each([
    ["Sauvegarde le projet", "Télécharger une sauvegarde"],
    ["Renomme le projet en Les Tilleuls", "Renommer"],
    ["Change la ville du projet", "Renommer"],
    ["Supprime le projet", "une confirmation vous sera demandée"],
    ["Crée un nouveau projet", "Nouveau projet"],
    ["Exporte en IFC", "n'existe pas encore"],
    ["Importe un plan", "déposez-y un PDF ou une image"],
    ["Importe ma maquette BIM", "ne sont pas encore pris en charge"],
    ["Tu peux faire quoi ?", "Rien ne change sans votre accord"],
    ["Y a-t-il des problèmes ?", "Aucune incohérence détectée"],
  ])("« %s » : dit où aller", (text, expected) => expect(answer(text)).toContain(expected));
});

describe("regarder la maquette autrement, sans IA", () => {
  const look = (text: string) => viewRequested(text, horizon);
  it.each([
    ["Montre-moi le R+1", { kind: "floor", floor: 1 }],
    ["Affiche l'étage 2", { kind: "floor", floor: 2 }],
    ["Passe au rez-de-chaussée", { kind: "floor", floor: 0 }],
    ["Montre le dernier étage", { kind: "floor", floor: 2 }],
    ["Affiche tout le bâtiment", { kind: "floor", floor: null }],
    ["Masque le R+2", { kind: "hide", floor: 2 }],
    ["Vue de dessus", { kind: "camera", view: "top" }],
    ["Mets en vue de face s'il te plaît", { kind: "camera", view: "facade" }],
    ["Vue d'ensemble", { kind: "camera", view: "perspective" }],
    ["Zoome un peu", { kind: "zoom", direction: "in" }],
    ["Dézoome", { kind: "zoom", direction: "out" }],
    ["Affiche les couleurs par type", { kind: "colors", byType: true }],
    ["Couleurs par typologie", { kind: "colors", byType: true }],
    ["Colore les logements par type", { kind: "colors", byType: true }],
    ["Montre les types de logements en couleur", { kind: "colors", byType: true }],
    ["Vue réaliste", { kind: "colors", byType: false }],
    ["Remets les façades", { kind: "colors", byType: false }],
    ["Enlève les couleurs", { kind: "colors", byType: false }],
  ])("%s", (text, expected) => expect(look(text)).toEqual(expected));

  it("demande quel niveau, ou dit qu'il n'existe pas", () => {
    expect(look("Montre le niveau 2")).toMatchObject({ kind: "say", suggestions: ["Montre le R+1", "Montre le R+2"] });
    expect(look("Montre le R+7")).toMatchObject({ kind: "say", text: expect.stringContaining("n'a pas de niveau R+7") });
  });

  it.each(["Passe à 4 étages", "Passe en R+4", "Montre les points de vigilance", "Montre le plan du A102", "Ajoute un étage", "Montre le R+1 et ajoute 3 T4", "Supprime le dernier étage", "Affiche le budget", "Retire le T2 du R+1", "Combien de types de logements ?", "Retire les T2 de la façade"])(
    "« %s » n'est pas une façon de regarder",
    (text) => expect(look(text)).toBeNull(),
  );
});
