import { expect, test, type Page } from "@playwright/test";
import { pdfFile } from "../files";
import { compareAll, createHorizonCopy, dataPanel, goTo, nextStep, openDetails, openPlans, proposalBar, scenarioCards, screen, send, unfold, uploadPlans, waitForPlan, waitForSave } from "./assistant";

const land = (page: Page) => screen(page, "Terrain");
const rules = (page: Page) => screen(page, "Consignes");
const comparison = (page: Page) => screen(page, "Scénarios");
const conversation = (page: Page) => page.getByRole("log", { name: "Conversation" });
/** La ligne d'une consigne, par son nom. */
const rule = (page: Page, name: string) => rules(page).getByRole("listitem").filter({ has: page.getByRole("button", { name: new RegExp(name) }) });
/** Ouvre le détail d'une consigne : sa source, son importance, ses actions. */
const openRule = (page: Page, name: string) => rule(page, name).getByRole("button", { name: new RegExp(name) }).click();

/** Un extrait de règlement inventé pour l'essai. */
const RULEBOOK = {
  name: "Essai zone U1.pdf",
  mimeType: "application/pdf",
  buffer: pdfFile([
    ["Article 3 - Implantation par rapport aux voies", "Les constructions doivent être implantées à 5 mètres au", "moins de l'alignement."],
    ["Article 6 - Hauteur", "La hauteur maximale des constructions est fixée à 11 mètres.", "Les arbres existants doivent être conservés."],
  ]),
};

test("part d'un terrain : trois implantations calculées, créées et comparées", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(`Terrain ${crypto.randomUUID()}`);
  await page.getByLabel("Ville").fill("Lille");
  await page.getByRole("option", { name: /^Lille/ }).first().click();

  await nextStep(page);
  await unfold(page, /^Je connais seulement sa surface/);
  await page.getByLabel("Surface (m²)").fill("2 500");
  await page.getByLabel("Rue principale").selectOption({ label: "au sud du terrain" });
  await expect(page.getByRole("img", { name: "Terrain de 2 500 m²" })).toBeVisible();
  await nextStep(page);
  await expect(page.getByLabel("À déterminer par l'étude")).toBeChecked();
  await page.getByRole("button", { name: "Étudier le terrain et créer le projet" }).click();

  await expect(page).toHaveURL(/ecran=scenarios/);
  await expect(scenarioCards(page)).toHaveCount(3);
  await compareAll(page);
  await expect(comparison(page).getByText("Toutes respectées")).toHaveCount(3);
  await expect(conversation(page)).toContainText("J'ai cherché ce que l'on peut construire sur votre terrain. 3 scénarios sont créés");
  await expect(conversation(page)).toContainText("La forme du terrain est supposée");

  // Un scénario s'ouvre en 3D, et tout y reste modifiable.
  await comparison(page).getByRole("button", { name: /^Ouvrir/ }).first().click();
  await expect(page.getByText("Maquette indicative : places, voies", { exact: false })).toBeVisible();
  await openDetails(page);
  await expect(dataPanel(page).getByRole("button", { name: /^[67] consignes respectées$/ })).toBeVisible();
  await expect(page).toHaveURL(/scenario=/);
  await page.reload();
  await expect(page.getByRole("banner")).toContainText("Scénario B");
});

test("les consignes du brief remplissent le projet, puis encadrent les modifications", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(`Brief ${crypto.randomUUID()}`);
  await unfold(page, /^J'ai un brief ou un document/);
  await page.getByRole("textbox", { name: "Brief" }).fill("Résidence à Lille sur un terrain de 45 m sur 60 m, rue au sud. 8 T2 et 12 T3 en R+2. Hauteur maximale 10 m. Retrait de 4 m sur rue. 30 % d'espaces verts.");
  await page.getByRole("button", { name: "Lire mes consignes" }).click();
  const reading = page.getByRole("region", { name: "Consignes lues" });
  await expect(reading.getByRole("checkbox", { name: /^Hauteur des bâtiments : 10 m au plus/ })).toBeChecked();
  await expect(reading).toContainText("Terrain de 45 m sur 60 m");
  await reading.getByRole("button", { name: /^Remplir le formulaire/ }).click();

  await expect(page.getByLabel("Ville")).toHaveValue("Lille");
  await expect(page.getByText("Commune reconnue", { exact: false })).toBeVisible();
  await nextStep(page);
  await expect(page.getByLabel("Hauteur maximale (m)")).toHaveValue("10");
  await expect(page.getByLabel("Largeur sur rue (m)")).toHaveValue("45");
  await nextStep(page);
  await expect(page.getByRole("textbox", { name: "Nombre de T3" })).toHaveValue("12");
  await page.getByRole("button", { name: "Créer le projet" }).click();

  // Le programme est posé sur le terrain, avec l'écran « Terrain » pour le vérifier.
  await expect(land(page)).toBeVisible();
  await expect(conversation(page)).toContainText("J'ai cherché où poser vos 20 logements");
  await goTo(page, "Consignes");
  await openRule(page, "Hauteur des bâtiments");
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("Brief de départ");
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("« Hauteur maximale 10 m »");
  await expect(rules(page).getByRole("list", { name: "Bilan" })).not.toContainText("écart");

  // Une demande qui l'enfreint est refusée, en citant la consigne.
  await send(page, "Ajoute un étage");
  await expect(conversation(page)).toContainText(/hauteur des bâtiments/i);
  await expect(proposalBar(page)).toBeHidden();

  // Devenue un simple souhait, elle laisse faire et signale l'écart.
  await rule(page, "Hauteur des bâtiments").getByRole("radio", { name: "Souhait" }).click();
  await rules(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(rules(page).getByText("Consignes modifiées")).toBeHidden();
  await send(page, "Ajoute un étage");
  await expect(proposalBar(page)).toBeVisible();
});

test("tire des consignes d'un PDF importé, avec la page d'origine", async ({ page }) => {
  await createHorizonCopy(page);
  await openPlans(page);
  await uploadPlans(page, [RULEBOOK]);
  await waitForPlan(page, "Essai zone U1");

  await goTo(page, "Consignes");
  await rules(page).getByRole("button", { name: "Lire un texte ou un PDF" }).click();
  await rules(page).getByRole("button", { name: "Essai zone U1" }).click();
  await expect(rules(page).getByRole("checkbox", { name: /^Retrait par rapport à la rue : au moins 5 m/ })).toBeChecked();
  await expect(rules(page).getByRole("list", { name: "Informations lues" })).toContainText("p. 2");
  await rules(page).getByText("phrase non chiffrée", { exact: false }).click();
  await rules(page).getByRole("checkbox", { name: /arbres existants/ }).check();
  await rules(page).getByLabel("Texte daté du").fill("2025-03-14");
  await rules(page).getByRole("button", { name: "Reprendre 3 lignes cochées" }).click();

  await expect(rules(page)).toContainText("3 consignes reprises");
  await openRule(page, "Hauteur des bâtiments");
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("Essai zone U1, p. 2");
  await expect(rule(page, "Retrait par rapport à la rue")).toContainText("Terrain à renseigner");
  await rules(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(rules(page).getByText("Consignes modifiées")).toBeHidden();
  await waitForSave(page);
  await page.reload();
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("11 m au plus");

  // Rien n'est perdu sans prévenir : on peut aussi revenir en arrière.
  await openRule(page, "Hauteur des bâtiments");
  await rule(page, "Hauteur des bâtiments").getByRole("button", { name: "Retirer" }).click();
  await expect(rules(page).getByText("Consignes modifiées")).toBeVisible();
  await page.getByRole("link", { name: "Retour aux projets" }).click();
  await page.getByRole("button", { name: "Rester ici" }).click();
  await rules(page).getByRole("button", { name: "Abandonner" }).click();
  await expect(rule(page, "Hauteur des bâtiments")).toBeVisible();
  await page.getByRole("button", { name: "Annuler la dernière modification" }).click();
  await expect(rules(page)).toContainText("Aucune consigne pour l'instant");
});

test("dessine le terrain, l'étudie, et applique une implantation au scénario", async ({ page }) => {
  await createHorizonCopy(page);
  await goTo(page, "Terrain");
  await page.getByRole("button", { name: "Continuer sans adresse" }).click();
  await land(page).getByLabel("Surface du terrain (m²)").fill("3 000");
  await land(page).getByRole("button", { name: "Dessiner ce terrain" }).first().click();
  await land(page).getByRole("tab", { name: "Parcelle" }).click();
  await expect(land(page)).toContainText("Forme supposée");

  // Dimensions exactes au clavier, coin déplacé à la flèche, puis annulation du geste.
  await land(page).getByLabel("Largeur (m)").fill("50");
  await land(page).getByLabel("Profondeur (m)").fill("64");
  await page.keyboard.press("Enter");
  await expect(land(page)).toContainText("3 200 m²");
  await expect(land(page)).not.toContainText("Forme supposée");
  await land(page).getByRole("button", { name: "Coin 1, à déplacer" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(land(page)).not.toContainText("3 200 m²");
  await land(page).getByRole("button", { name: "Annuler le dernier geste" }).click();
  await expect(land(page)).toContainText("3 200 m²");
  await land(page).getByRole("button", { name: /^Orientation/ }).click();
  await land(page).getByLabel("La rue principale est située").selectOption({ label: "au sud du terrain" });
  await land(page).getByRole("tab", { name: "Implantation" }).click();
  await expect(land(page)).toContainText("l'étude prend des hypothèses, qui ne viennent pas du PLU");
  await land(page).getByText("règles manquantes", { exact: false }).click();
  await expect(land(page).getByRole("checkbox", { name: /^Hypothèses de travail/ })).toBeChecked();

  await land(page).getByRole("button", { name: "Étudier le terrain" }).click();
  await expect(scenarioCards(page)).toHaveCount(4);
  await expect(conversation(page)).toContainText("3 variantes proposées");
  await comparison(page).getByRole("button", { name: /^Appliquer à « Scénario A »/ }).first().click();
  await expect(conversation(page)).toContainText("est appliqué à « Scénario A »");
  await openDetails(page);
  await expect(dataPanel(page)).toContainText("consignes respectées");

  // Le terrain et ses hypothèses, puis l'implantation : deux versions, donc deux annulations possibles.
  await expect(page.getByRole("banner")).toContainText("Version 3");
  await goTo(page, "Consignes");
  await expect(rules(page).getByText("Hypothèse", { exact: true }).first()).toBeVisible();
});

test("répond à la demande du cahier des charges, terrain et trois scénarios", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Je dispose d'un terrain de 2 500 m² à Lille. Propose-moi trois scénarios de construction pour y réaliser une résidence de logements sociaux.");
  await expect(conversation(page)).toContainText("3 variantes proposées");
  await expect(conversation(page)).toContainText("logement");
  await conversation(page).getByRole("button", { name: /^Voir/ }).first().click();
  await expect(proposalBar(page)).toBeVisible();
  await expect(page.getByText("Maquette indicative : places, voies", { exact: false })).toBeVisible();
  await conversation(page).getByRole("button", { name: /^Créer/ }).click();
  await expect(conversation(page)).toContainText("3 scénarios créés");
  await waitForSave(page);
});
