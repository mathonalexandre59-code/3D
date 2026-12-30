import { expect, test, type Page } from "@playwright/test";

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
