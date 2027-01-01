import { expect, test, type Page } from "@playwright/test";
import { pdfFile } from "../files";
import { DEMO_REQUEST, choose, compareAll, expectMix, goTo, nextStep, openPlans, planView, plansList, scenarioCards, screen, send, startProject, unfold, uploadPlans, waitForPlan, waitForSave } from "./assistant";

const password = "un-mot-de-passe-de-test";

async function signUp(page: Page, organization: string) {
  const email = `${crypto.randomUUID()}@example.com`;
  await page.goto("/projets");
  await expect(page).toHaveURL(/\/connexion$/);
  await page.getByRole("button", { name: "Créer un compte" }).click();
  await page.getByLabel("Organisation").fill(organization);
  await page.getByLabel("Adresse e-mail").fill(email);
  // Un refus ne fait pas perdre le reste de la saisie.
  await page.getByLabel("Mot de passe").fill("court");
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page.getByText("au moins 10 caractères")).toBeVisible();
  await expect(page.getByLabel("Organisation")).toHaveValue(organization);
  await expect(page.getByLabel("Adresse e-mail")).toHaveValue(email);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page.getByRole("heading", { name: "Projets", exact: true })).toBeVisible();
  return email;
}

test("la présentation est publique et mène à la connexion ou à la création d'un compte", async ({ page }) => {
  await page.goto("/");
  const header = page.getByRole("banner");
  await expect(page.getByRole("heading", { level: 1, name: "Décrivez votre résidence, elle se dessine sous vos yeux." })).toBeVisible();
  // Les données publiques d'une commune se lisent sans compte ; rien d'autre n'est ouvert.
  await page.getByLabel("Essayez avec votre commune").fill("Roubaix");
  await page.getByRole("option", { name: /^Roubaix/ }).click();
  await expect(page.getByText("À Roubaix", { exact: true })).toBeVisible();
  await header.getByRole("link", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible();
  await page.goto("/");
  await header.getByRole("link", { name: "Créer un compte" }).click();
  await expect(page.getByLabel("Organisation")).toBeVisible();
  // Une fois connecté, la présentation mène directement aux projets.
  await signUp(page, "Bailleur de passage");
  await page.goto("/");
  await header.getByRole("link", { name: "Mes projets" }).click();
  await expect(page.getByRole("heading", { name: "Projets", exact: true })).toBeVisible();
});

test("inscription, démonstration, création, déconnexion et reconnexion", async ({ page }) => {
  const email = await signUp(page, "Bailleur A");
  await expect(page.getByRole("link", { name: "Résidence Horizon" })).toBeVisible();

  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill("Projet en ligne");
  await page.getByLabel("Ville").fill("Roubaix");
  await page.getByRole("option", { name: /^Roubaix/ }).click();
  await nextStep(page);
  await nextStep(page);
  await page.getByLabel("Nombre de T3").fill("9");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Projet en ligne" })).toBeVisible();

  // La commune choisie à la création est enregistrée, puis on en change.
  await goTo(page, "Marché");
  const market = screen(page, "Marché");
  await expect(market).toContainText("Roubaix (59)");
  await market.getByRole("button", { name: "Changer de commune" }).click();
  await market.getByLabel("Commune ou code postal").fill("69003");
  await market.getByRole("option", { name: /^Lyon 3e/ }).click();
  await expect(market.getByText("Lyon 3e (69), face à", { exact: false })).toBeVisible();
  await page.reload();
  await expect(market.getByText("Lyon 3e (69), face à", { exact: false })).toBeVisible();

  await page.goto("/parametres");
  await expect(page.getByRole("main")).toContainText(email);
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  await page.goto("/projets");
  await expect(page).toHaveURL(/\/connexion$/);

  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill("mauvais-mot-de-passe");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("E-mail ou mot de passe incorrect.")).toBeVisible();
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("link", { name: "Projet en ligne" })).toBeVisible();
});

test("un autre client ne peut pas ouvrir le projet, même avec son adresse", async ({ page, browser }) => {
  await signUp(page, "Bailleur A");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await expect(page).toHaveURL(/\/projets\//);
  const url = page.url();

  const other = await (await browser.newContext()).newPage();
  await signUp(other, "Bailleur B");
  expect((await other.goto(url))!.status()).toBe(404);
  await expect(other.getByText("Page introuvable")).toBeVisible();
});

test("modifier le programme par conversation, puis suivre la consommation de l'IA", async ({ page }) => {
  await signUp(page, "Bailleur A");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await send(page, DEMO_REQUEST);
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("log")).toContainText("version 2 enregistrée");
  await page.getByRole("button", { name: "Annuler la dernière modification" }).click();
  await expect(page.getByRole("banner")).toContainText("Version 1");
  await page.getByRole("button", { name: "Rétablir la modification annulée" }).click();
  await expect(page.getByRole("log")).toContainText("Modification rétablie");
  await waitForSave(page);
  await page.reload();
  await expectMix(page, { T2: 5, T3: 25, T4: 10 });
  await expect(page.getByRole("log")).toContainText("Modification rétablie");

  await send(page, "Rends le programme un peu plus familial");
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("log")).toContainText("version 3 enregistrée");

  await page.goto("/parametres");
  await expect(page.getByRole("main")).toContainText("Ce mois-ci : 1 demande à l'IA");
  // « Tester l'IA » pose cinq vraies demandes, comptées comme les autres.
  await page.getByRole("button", { name: "Tester l'IA" }).click();
  await expect(page.getByRole("status")).toContainText("L'IA fonctionne : 5 sur 5");
  await expect(page.getByRole("main")).toContainText("Ce mois-ci : 6 demandes à l'IA");
  await page.goto("/projets");
  await expect(page.getByRole("listitem").filter({ hasText: "Résidence Horizon" })).toContainText("40");
});

test("remettre la démonstration à zéro avant une présentation", async ({ page }) => {
  await signUp(page, "Bailleur A");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await expect(page).toHaveURL(/\/projets\//);
  const url = page.url();
  await send(page, "Ajoute 3 T4");
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("log")).toContainText("version 2 enregistrée");
  await waitForSave(page);
  await startProject(page, "Projet à garder");
  await page.getByLabel("Nombre de T3").fill("9");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Projet à garder" })).toBeVisible();

  await page.goto("/parametres");
  await page.getByRole("button", { name: "Remettre la Résidence Horizon à zéro" }).click();
  await page.getByRole("button", { name: "Remettre à zéro", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Résidence Horizon" })).toBeVisible();
  await expect(page.getByRole("banner")).toContainText("Version 1");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  await expect(page.getByRole("log")).toBeEmpty();
  await page.goto("/projets");
  await expect(page.getByRole("listitem").filter({ hasText: "Résidence Horizon" })).toHaveCount(1);
  await expect(page.getByRole("listitem").filter({ hasText: "Projet à garder" })).toBeVisible();
  expect((await page.goto(url))!.status()).toBe(404);
});

test("créer des scénarios et choisir le principal, dans la base réelle", async ({ page }) => {
  await signUp(page, "Bailleur A");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await send(page, "Propose-moi trois variantes de programmation.");
  await page.getByRole("button", { name: "Créer les 3 scénarios" }).click();
  const comparison = screen(page, "Scénarios");
  await expect(comparison.getByRole("button", { name: /^Ouvrir / })).toHaveCount(3);
  await choose(page, "Scénario D", "Définir comme principal");
  await compareAll(page);
  await expect(comparison).toContainText("Écarts calculés par rapport à « Scénario D »");
  await choose(page, "Scénario C", "Supprimer");
  await comparison.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(scenarioCards(page)).toHaveCount(3);
  await comparison.getByRole("button", { name: "Ouvrir Scénario B" }).click();
  await send(page, "Ajoute 3 T4");
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("banner")).toContainText("Scénario BVersion 2");
  await waitForSave(page);
  await page.reload();
  await expectMix(page, { T2: 5, T3: 25, T4: 13 });

  await page.goto("/projets");
  await expect(page.getByRole("listitem").filter({ hasText: "Résidence Horizon" })).toContainText("3 scénarios");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await expect(page.getByRole("banner")).toContainText("Scénario DVersion 1");
  await expectMix(page, { T2: 15, T3: 15, T4: 10 });
});

test("un plan va directement dans l'espace privé, et disparaît avec le projet", async ({ page, browser }) => {
  await signUp(page, "Bailleur A");
  await page.goto("/projets/nouveau");
  await uploadPlans(page, [{ name: "Plan_RDC.pdf", mimeType: "application/pdf", buffer: pdfFile(["Rez-de-chaussee"]) }]);
  await waitForPlan(page, "Plan RDC");
  await page.getByLabel("Nom du projet").fill("Projet depuis un plan");
  await page.getByLabel("Ville").fill("Ville de test");
  await nextStep(page);
  await nextStep(page);
  await page.getByLabel("Nombre de T3").fill("12");
  const upload = page.waitForRequest((r) => r.method() === "PUT");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  // Le fichier ne passe pas par l'application : l'hébergeur le refuserait au-delà de 4,5 Mo.
  expect(new URL((await upload).url()).origin).toBe(process.env.SUPABASE_URL);
  await expect(page).toHaveURL(/\?plan=/);
  await waitForPlan(page, "Plan RDC");

  const download = page.waitForRequest((r) => r.url().includes("/storage/v1/object/sign/"));
  await page.reload();
  const file = (await download).url();
  await waitForPlan(page, "Plan RDC");
  await page.getByRole("button", { name: "Tous les plans" }).click();
  await choose(page, "« Plan RDC »", "Renommer");
  await page.getByLabel("Nom du plan").fill("Niveau 0");
  await page.getByRole("button", { name: "Renommer", exact: true }).click();
  await expect(plansList(page)).toContainText("Niveau 0");
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    choose(page, "« Niveau 0 »", "Télécharger"),
  ]);
  expect(saved.suggestedFilename()).toBe("Niveau 0.pdf");
  await plansList(page).getByRole("button", { name: "Niveau 0", exact: true }).click();
  await expect(page).toHaveURL(/plan=/);

  // L'adresse réservée au développement local n'existe pas en ligne.
  const [projectId, planId] = [/projets\/([^?]+)/, /plan=(.+)/].map((pattern) => pattern.exec(page.url())![1]);
  expect((await page.request.get(`/api/documents/${projectId}/${planId}`)).status()).toBe(404);
  expect((await page.request.put(`/api/documents/${projectId}/${planId}`, { data: "x" })).status()).toBe(404);
  // Sans l'autorisation temporaire, l'adresse du fichier ne donne rien.
  expect((await page.request.get(file)).status()).toBe(200);
  expect((await page.request.get(file.split("?")[0])).ok()).toBe(false);
  const address = page.url();
  const other = await (await browser.newContext()).newPage();
  await signUp(other, "Bailleur B");
  expect((await other.goto(address))!.status()).toBe(404);

  await page.goto("/projets");
  const row = page.getByRole("listitem").filter({ hasText: "Projet depuis un plan" });
  await row.getByRole("button", { name: /Supprimer/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Supprimer/ }).click();
  await expect(row).toBeHidden();
  expect((await page.request.get(file)).ok()).toBe(false);

  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await openPlans(page);
  await expect(screen(page, "Plans")).toContainText("Aucun plan pour l'instant");
  await expect(planView(page)).toBeHidden();
});

test("étudier un terrain, garder ses scénarios et ses consignes dans la base réelle", async ({ page }) => {
  await signUp(page, "Bailleur T");
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill("Terrain en base");
  await page.getByLabel("Ville").fill("Lille");
  await page.getByRole("option", { name: /^Lille/ }).first().click();
  await nextStep(page);
  await unfold(page, /^Je connais seulement sa surface/);
  await page.getByLabel("Surface (m²)").fill("2 500");
  await nextStep(page);
  await page.getByRole("button", { name: "Étudier le terrain et créer le projet" }).click();
  await expect(scenarioCards(page)).toHaveCount(3);

  await send(page, "La hauteur maximale est de 13 m");
  await page.getByRole("log").getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("banner")).toContainText("Version 2");
  await waitForSave(page);
  await page.reload();
  await send(page, "Ajoute un étage");
  await expect(page.getByRole("log")).toContainText("ne respecterait plus votre consigne. Hauteur des bâtiments");
  await goTo(page, "Consignes");
  await expect(screen(page, "Consignes")).toContainText("13 m au plus");
});
