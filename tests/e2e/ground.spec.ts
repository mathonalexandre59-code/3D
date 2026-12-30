import { expect, test, type Page } from "@playwright/test";
import { pdfFile } from "../files";
import { createHorizonCopy, dataPanel, openPlans, plansList, proposalBar, send, uploadPlans, waitForSave } from "./assistant";

const land = (page: Page) => page.getByRole("region", { name: "Terrain", exact: true });
const rules = (page: Page) => page.getByRole("region", { name: "Consignes", exact: true });
const comparison = (page: Page) => page.getByRole("region", { name: "Comparaison des scénarios" });
const conversation = (page: Page) => page.getByRole("log", { name: "Conversation" });
const open = (page: Page, screen: "Terrain" | "Consignes") => page.getByRole("banner").getByRole("button", { name: screen, exact: true }).click();
/** La ligne d'une consigne, par son nom. */
const rule = (page: Page, name: string) => rules(page).getByRole("listitem").filter({ hasText: name });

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
  await page.getByRole("button", { name: /Partir d'un terrain/ }).click();
  await page.getByLabel("Nom du projet").fill(`Terrain ${crypto.randomUUID()}`);
  await page.getByLabel("Ville").fill("Lille");
  await page.getByRole("option", { name: /^Lille/ }).first().click();

  const create = page.getByRole("button", { name: "Étudier le terrain et créer le projet" });
  await create.click();
  await expect(page.getByText("Indiquez la surface ou les dimensions du terrain.")).toBeVisible();
  await page.getByLabel("Surface (m²)").fill("2 500");
  await page.getByLabel("Rue principale").selectOption({ label: "au sud du terrain" });
  await expect(page.getByRole("img", { name: "Terrain de 2 500 m²" })).toBeVisible();
  await create.click();

  await expect(page).toHaveURL(/comparer=1/);
  await expect(comparison(page).getByRole("columnheader", { name: /^Scénario/ })).toHaveCount(3);
  await expect(comparison(page).getByText("Toutes respectées")).toHaveCount(3);
  await expect(conversation(page)).toContainText("J'ai cherché ce que l'on peut construire sur votre terrain. 3 scénarios sont créés");
  await expect(conversation(page)).toContainText("La forme du terrain est supposée");

  // Un scénario s'ouvre en 3D, et tout y reste modifiable.
  await comparison(page).getByRole("button", { name: /^Ouvrir/ }).first().click();
  await expect(page.getByText("Implantation et volumétrie indicatives", { exact: false })).toBeVisible();
  await expect(dataPanel(page).getByText("6 consignes", { exact: false }).or(dataPanel(page).getByText("7 consignes", { exact: false }))).toBeVisible();
  await expect(page).toHaveURL(/scenario=/);
  await page.reload();
  await expect(page.getByRole("banner")).toContainText("Scénario B");
});

test("les consignes du brief remplissent le projet, puis encadrent les modifications", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(`Brief ${crypto.randomUUID()}`);
  await page.getByLabel("Brief").fill("Résidence à Lille sur un terrain de 45 m sur 60 m, rue au sud. 8 T2 et 12 T3 en R+2. Hauteur maximale 10 m. Retrait de 4 m sur rue. 30 % d'espaces verts.");
  await page.getByRole("button", { name: "Lire mes consignes" }).click();
  const reading = page.getByRole("region", { name: "Consignes lues" });
  await expect(reading.getByRole("checkbox", { name: /^Hauteur des bâtiments : 10 m au plus/ })).toBeChecked();
  await expect(reading).toContainText("Terrain de 45 m sur 60 m");
  await reading.getByRole("button", { name: /^Remplir le formulaire/ }).click();

  await expect(page.getByLabel("Ville")).toHaveValue("Lille");
  await expect(page.getByText("Commune reconnue", { exact: false })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Nombre de T3" })).toHaveValue("12");
  await expect(page.getByLabel("Hauteur maximale (m)")).toHaveValue("10");
  await expect(page.getByLabel("Largeur sur rue (m)")).toHaveValue("45");
  await page.getByRole("button", { name: "Créer le projet" }).click();

  // Le programme est posé sur le terrain, avec l'écran « Terrain » pour le vérifier.
  await expect(land(page)).toBeVisible();
  await expect(conversation(page)).toContainText("J'ai cherché où poser vos 20 logements");
  await open(page, "Consignes");
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("Brief de départ");
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("« Hauteur maximale 10 m »");
  await expect(rules(page).getByRole("list", { name: "Bilan" })).not.toContainText("écart");

  // Une demande qui l'enfreint est refusée, en citant la consigne.
  await send(page, "Ajoute un étage");
  await expect(conversation(page)).toContainText(/hauteur des bâtiments/i);
  await expect(proposalBar(page)).toBeHidden();

  // Devenue un simple souhait, elle laisse faire et signale l'écart.
  await rules(page).getByLabel("Importance : Hauteur des bâtiments").selectOption("wish");
  await rules(page).getByRole("button", { name: "Enregistrer les consignes" }).click();
  await expect(rules(page).getByText("Modifications non enregistrées")).toBeHidden();
  await send(page, "Ajoute un étage");
  await expect(proposalBar(page)).toBeVisible();
});

test("tire des consignes d'un PDF importé, avec la page d'origine", async ({ page }) => {
  await createHorizonCopy(page);
  await openPlans(page);
  await uploadPlans(page, [RULEBOOK]);
  await expect(plansList(page).getByRole("listitem")).toHaveCount(1);

  await open(page, "Consignes");
  await rules(page).getByRole("button", { name: "Lire un texte ou un PDF" }).click();
  await rules(page).getByRole("button", { name: "Essai zone U1" }).click();
  await expect(rules(page).getByRole("checkbox", { name: /^Retrait par rapport à la rue : au moins 5 m/ })).toBeChecked();
  await expect(rules(page).getByRole("list", { name: "Informations lues" })).toContainText("p. 2");
  await rules(page).getByText("phrase non chiffrée", { exact: false }).click();
  await rules(page).getByRole("checkbox", { name: /arbres existants/ }).check();
  await rules(page).getByLabel("Texte daté du").fill("2025-03-14");
  await rules(page).getByRole("button", { name: "Reprendre 3 lignes cochées" }).click();

  await expect(rules(page)).toContainText("3 consignes reprises");
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("Essai zone U1, p. 2");
  await expect(rule(page, "Retrait par rapport à la rue")).toContainText("Renseigner le terrain");
  await rules(page).getByRole("button", { name: "Enregistrer les consignes" }).click();
  await expect(rules(page).getByText("Modifications non enregistrées")).toBeHidden();
  await waitForSave(page);
  await page.reload();
  await expect(rule(page, "Hauteur des bâtiments")).toContainText("11 m au plus");

  // Rien n'est perdu sans prévenir : on peut aussi revenir en arrière.
  await rules(page).getByRole("button", { name: "Retirer : Hauteur des bâtiments" }).click();
  await expect(rules(page).getByText("Modifications non enregistrées")).toBeVisible();
  await page.getByRole("link", { name: "Retour aux projets" }).click();
  await page.getByRole("button", { name: "Rester ici" }).click();
  await rules(page).getByRole("button", { name: "Abandonner" }).click();
  await expect(rule(page, "Hauteur des bâtiments")).toBeVisible();
  await page.getByRole("button", { name: "Annuler la dernière modification" }).click();
  await expect(rules(page)).toContainText("Aucune consigne pour l'instant");
});

test("dessine le terrain, l'étudie, et applique une implantation au scénario", async ({ page }) => {
  await createHorizonCopy(page);
  await open(page, "Terrain");
  await land(page).getByLabel("Surface du terrain (m²)").fill("3 000");
  await land(page).getByRole("button", { name: "Dessiner ce terrain" }).first().click();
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
  await land(page).getByLabel("La rue principale est située").selectOption({ label: "au sud du terrain" });
  await expect(land(page)).toContainText("Compléter les règles manquantes par des hypothèses de travail");

  await land(page).getByRole("button", { name: "Étudier le terrain" }).click();
  await expect(comparison(page).getByRole("columnheader", { name: /^Scénario/ })).toHaveCount(4);
  await expect(conversation(page)).toContainText("3 variantes proposées");
  await comparison(page).getByRole("button", { name: /^Appliquer à « Scénario A »/ }).first().click();
  await expect(conversation(page)).toContainText("est appliqué à « Scénario A »");
  await expect(dataPanel(page)).toContainText("consignes respectées");
  await expect(dataPanel(page).getByRole("img", { name: /^Plan du terrain/ })).toBeVisible();

  // Le terrain et ses hypothèses, puis l'implantation : deux versions, donc deux annulations possibles.
  await expect(page.getByRole("banner")).toContainText("Version 3");
  await open(page, "Consignes");
  await expect(rules(page).getByText("Hypothèse de travail").first()).toBeVisible();
});

test("répond à la demande du cahier des charges, terrain et trois scénarios", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Je dispose d'un terrain de 2 500 m² à Lille. Propose-moi trois scénarios de construction pour y réaliser une résidence de logements sociaux.");
  await expect(conversation(page)).toContainText("3 variantes proposées");
  await expect(conversation(page)).toContainText("logement");
  await conversation(page).getByRole("button", { name: /^Voir/ }).first().click();
  await expect(proposalBar(page)).toBeVisible();
  await expect(page.getByText("Implantation et volumétrie indicatives", { exact: false })).toBeVisible();
  await conversation(page).getByRole("button", { name: /^Créer/ }).click();
  await expect(conversation(page)).toContainText("3 scénarios créés");
  await waitForSave(page);
});
