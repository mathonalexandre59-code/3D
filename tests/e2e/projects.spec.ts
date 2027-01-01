import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createHorizonCopy, expectMix, goTo, openTool, projectAction, scenarioCards, screen, send, slowServer, startProject, waitForSave } from "./assistant";

/*
 * Ce que l'audit du MVP a ajouté : renommer, sauvegarder et restaurer un projet, revenir à l'écran
 * précédent, et regarder la maquette autrement par une simple phrase.
 */
const here = (page: Page) => page.getByRole("navigation", { name: "Écrans du projet" }).locator('[aria-current="page"]');
const log = (page: Page) => page.getByRole("log", { name: "Conversation" });

async function createProject(page: Page, name: string) {
  await startProject(page, name);
  await page.getByLabel("Nombre de T2").fill("4");
  await page.getByLabel("Nombre de T3").fill("6");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("renommer un projet et corriger sa ville", async ({ page }) => {
  const name = `Ancien ${crypto.randomUUID()}`;
  const next = `Nouveau ${crypto.randomUUID()}`;
  await createProject(page, name);
  await page.goto("/projets");
  await projectAction(page, name, "Renommer");
  await page.getByLabel("Nom du projet").fill(" ");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Donnez un nom au projet.")).toBeVisible();
  await page.getByLabel("Nom du projet").fill(next);
  await page.getByLabel("Ville").fill("Roubaix");
  await page.getByRole("option", { name: /^Roubaix/ }).click();
  await expect(page.getByText("Commune reconnue.")).toBeVisible();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: next })).toContainText("Roubaix, 10 logements");
  await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);

  // Les données de marché suivent la commune choisie.
  await page.getByRole("link", { name: next, exact: true }).click();
  await goTo(page, "Marché");
  await expect(screen(page, "Marché")).toContainText("Roubaix (59)");
});

test("télécharger une sauvegarde, supprimer le projet, puis le restaurer", async ({ page }) => {
  const name = `Sauvé ${crypto.randomUUID()}`;
  await createProject(page, name);
  await send(page, "Crée un nouveau scénario avec 3 T4 de plus");
  await log(page).getByRole("button", { name: /^Créer/ }).click();
  await expect(page.getByRole("banner")).toContainText("Scénario B");
  await waitForSave(page);

  await page.goto("/projets");
  const download = page.waitForEvent("download");
  await projectAction(page, name, "Télécharger une sauvegarde");
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^sauvegarde-sauve-.*-\d{4}-\d\d-\d\d\.json$/);
  const content = await readFile(await file.path(), "utf8");
  await projectAction(page, name, "Supprimer");
  await page.getByRole("button", { name: "Supprimer le projet", exact: true }).click();
  await expect(page.getByText(name)).toHaveCount(0);

  // Un fichier coupé ou étranger est refusé, avec une explication.
  const upload = (text: string) => page.getByLabel("Fichier de sauvegarde").setInputFiles({ name: "sauvegarde.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.goto("/parametres");
  await upload(content.slice(0, 200));
  await expect(page.getByText("Ce fichier est illisible, ou incomplet.", { exact: false })).toBeVisible();
  await upload('{"bonjour":1}');
  await expect(page.getByText("n'est pas une sauvegarde d'ARCHI CHAT AI", { exact: false })).toBeVisible();

  await upload(content);
  await expect(page.getByRole("checkbox", { name })).toBeChecked();
  await page.getByRole("button", { name: "Restaurer 1 projet" }).click();
  await page.getByRole("link", { name, exact: true }).click();
  await expectMix(page, { T2: 4, T3: 6 });
  await goTo(page, "Scénarios");
  await expect(scenarioCards(page)).toHaveCount(2);

  // Restaurer une seconde fois ne remplace rien : le nouveau projet porte un autre nom.
  await page.goto("/parametres");
  await upload(content);
  await page.getByRole("button", { name: "Restaurer 1 projet" }).click();
  await expect(page.getByRole("link", { name: `${name} (restauré)` })).toBeVisible();
});

test("la flèche « Précédent » revient à l'écran d'avant, sans quitter le projet ni perdre un plan en cours", async ({ page }) => {
  await createHorizonCopy(page);
  const address = page.url();
  await goTo(page, "Terrain");
  await goTo(page, "Scénarios");
  await page.goBack();
  await expect(here(page)).toHaveText("Terrain");
  await page.goBack();
  await expect(here(page)).toHaveText("Bâtiment");
  await expect(page).toHaveURL(address);
  await page.goForward();
  await expect(here(page)).toHaveText("Terrain");
  await page.goBack();

  // Un aménagement non enregistré : l'application demande, et l'adresse reste celle du logement.
  await send(page, "Entre dans le A101");
  const unit = page.getByRole("region", { name: "Intérieur du logement A101" });
  await expect(unit).toBeVisible();
  await openTool(page, "Pièces");
  await send(page, "Peins le séjour en vert");
  await expect(log(page)).toContainText("Rien n'est enregistré");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Quitter sans enregistrer ?" })).toBeVisible();
  await expect(page).toHaveURL(/[?&]logement=/);
  await page.getByRole("button", { name: "Continuer l'aménagement" }).click();
  await expect(unit).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Quitter sans enregistrer", exact: true }).click();
  await expect(unit).toHaveCount(0);
  await expect(page).toHaveURL(address);

  // Après la création, on remonte à la liste des projets : jamais au formulaire déjà envoyé.
  await page.goBack();
  await page.waitForURL((url) => url.href !== address);
  expect(page.url()).not.toContain("/nouveau");
});

test("un geste fait pendant un enregistrement lent n'est pas perdu", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Entre dans le A104");
  const plan = page.getByRole("region", { name: "Intérieur du logement A104" }).getByRole("group", { name: /^Plan du logement/ });
  const bar = page.getByRole("region", { name: "Enregistrement" });
  const item = (name: string) => plan.getByRole("button", { name, exact: true });
  await openTool(page, "Meubler");
  const [armchairs, tables] = [await item("Fauteuil").count(), await item("Table basse").count()];
  const add = (name: string) => page.getByRole("tabpanel").getByRole("button", { name, exact: true }).click();
  await slowServer(page);
  await add("Fauteuil");
  await bar.getByRole("button", { name: "Enregistrer" }).click();
  await add("Table basse");
  await expect(page.getByRole("banner")).toContainText("Version 2");
  await expect(item("Fauteuil")).toHaveCount(armchairs + 1);
  await expect(item("Table basse")).toHaveCount(tables + 1);

  // Il reste à enregistrer. « Annuler » revient au plan enregistré, pas plus loin.
  await expect(bar).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(bar).toBeHidden();
  await expect(item("Fauteuil")).toHaveCount(armchairs + 1);
  await page.keyboard.press("Control+y");
  await bar.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("banner")).toContainText("Version 3");
  await expect(bar).toBeHidden();
  await waitForSave(page);
  await page.reload();
  await expect(item("Table basse")).toHaveCount(tables + 1);
});

test("regarder un niveau ou changer de point de vue se demande en une phrase, sans IA", async ({ page }) => {
  await createHorizonCopy(page);
  const floors = page.getByRole("group", { name: "Niveaux" });
  await goTo(page, "Scénarios");
  await send(page, "Montre-moi le premier étage");
  await expect(log(page)).toContainText("Voici le niveau R+1.");
  await expect(here(page)).toHaveText("Bâtiment");
  await expect(floors.getByRole("button", { name: "Étudier le niveau R+1" })).toHaveAttribute("aria-pressed", "true");
  await log(page).getByRole("button", { name: "Affiche tout le bâtiment" }).click();
  await expect(log(page)).toContainText("Voici tout le bâtiment.");
  await send(page, "Vue de dessus");
  await expect(log(page)).toContainText("C'est fait. Ces vues sont aussi dans « Affichage »");
  // Le bouton de la maquette ; la conversation propose aussi cette phrase.
  const byType = page.getByRole("group", { name: "Commandes de la maquette" }).getByRole("button", { name: "Couleurs par type" });
  await send(page, "Couleurs par type");
  await expect(byType).toHaveAttribute("aria-pressed", "true");
  await log(page).getByRole("button", { name: "Vue réaliste" }).click();
  await expect(log(page)).toContainText("Les matières sont données à titre d'illustration.");
  await expect(byType).toHaveAttribute("aria-pressed", "false");
  await send(page, "Exporte en PDF");
  await expect(page.getByRole("heading", { name: "Exporter pour un client" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(log(page)).not.toContainText("interprétée par l'IA");
});

test("l'assistant et la maquette annoncent les mêmes points de vigilance", async ({ page }) => {
  await createHorizonCopy(page);
  await page.getByRole("button", { name: "Refermer le panneau" }).click();
  await expect(page.getByRole("region", { name: "En bref" })).toBeVisible();
  await expect(page.getByRole("region", { name: "En bref" })).not.toContainText("à vérifier");
  await send(page, "Le prix est de 3 000 € par m² et le budget de 5 000 000 €");
  await log(page).getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("region", { name: "En bref" })).toContainText("1 point à vérifier");
  await send(page, "Y a-t-il des problèmes ?");
  await expect(log(page)).toContainText("Un point de vigilance :");
  await expect(log(page)).toContainText("dépasse le budget prévisionnel");
});
