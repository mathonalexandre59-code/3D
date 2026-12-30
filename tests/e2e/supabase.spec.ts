import { expect, test, type Page } from "@playwright/test";
import { DEMO_REQUEST, expectMix, send, waitForSave } from "./assistant";

const password = "un-mot-de-passe-de-test";

async function signUp(page: Page, organization: string) {
  const email = `${crypto.randomUUID()}@example.com`;
  await page.goto("/");
  await expect(page).toHaveURL(/\/connexion$/);
  await page.getByRole("button", { name: "Créer un compte" }).click();
  await page.getByLabel("Organisation").fill(organization);
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page.getByRole("heading", { name: "Projets", exact: true })).toBeVisible();
  return email;
}

test("inscription, démonstration, création, déconnexion et reconnexion", async ({ page }) => {
  const email = await signUp(page, "Bailleur A");
  await expect(page.getByRole("link", { name: "Résidence Horizon" })).toBeVisible();

  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill("Projet en ligne");
  await page.getByLabel("Ville").fill("Ville de test");
  await page.getByLabel("Nombre de T3").fill("9");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Projet en ligne" })).toBeVisible();

  await page.goto("/parametres");
  await expect(page.getByRole("main")).toContainText(email);
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/connexion$/);

  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Mot de passe").fill("mauvais-mot-de-passe");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("E-mail ou mot de passe incorrect.")).toBeVisible();
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("row").getByRole("link", { name: "Projet en ligne" })).toBeVisible();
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

  await send(page, "Remplace la moitié des T2 par des T3");
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("log")).toContainText("version 3 enregistrée");

  await page.goto("/parametres");
  await expect(page.getByRole("main")).toContainText("Ce mois-ci : 1 demande à l'IA");
  await page.goto("/");
  await expect(page.getByRole("row", { name: /Résidence Horizon/ })).toContainText("40");
});

test("créer des scénarios et choisir le principal, dans la base réelle", async ({ page }) => {
  await signUp(page, "Bailleur A");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await send(page, "Propose-moi trois variantes de programmation.");
  await page.getByRole("button", { name: "Créer les 3 scénarios" }).click();
  const comparison = page.getByRole("region", { name: "Comparaison des scénarios" });
  await expect(comparison.getByRole("button", { name: /^Ouvrir / })).toHaveCount(3);
  await comparison.getByRole("button", { name: "Définir comme principal : Scénario D" }).click();
  await expect(comparison).toContainText("Écarts par rapport à « Scénario D »");
  await comparison.getByRole("button", { name: "Supprimer Scénario C" }).click();
  await comparison.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(comparison.getByRole("columnheader")).toHaveCount(3);
  await comparison.getByRole("button", { name: "Ouvrir Scénario B" }).click();
  await send(page, "Ajoute 3 T4");
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(page.getByRole("banner")).toContainText("Scénario BVersion 2");
  await waitForSave(page);
  await page.reload();
  await expectMix(page, { T2: 5, T3: 25, T4: 13 });

  await page.goto("/");
  await expect(page.getByRole("row", { name: /Résidence Horizon/ })).toContainText("3 scénarios");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await expect(page.getByRole("banner")).toContainText("Scénario DVersion 1");
  await expectMix(page, { T2: 15, T3: 15, T4: 10 });
});
