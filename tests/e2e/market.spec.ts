import { expect, test, type Page } from "@playwright/test";
import { createHorizonCopy, dataPanel, send, waitForSave } from "./assistant";

const marketView = (page: Page) => page.getByRole("region", { name: "Analyse de marché" });
const log = (page: Page) => page.getByRole("log", { name: "Conversation" });

async function chooseCommune(page: Page, text: string, option: RegExp) {
  await marketView(page).getByLabel("Commune ou code postal").fill(text);
  await marketView(page).getByRole("option", { name: option }).first().click();
}

test("choisir une commune affiche ses chiffres et leurs sources, et le projet s'en souvient", async ({ page }) => {
  await createHorizonCopy(page);
  await dataPanel(page).getByRole("button", { name: "Choisir la commune" }).click();
  const view = marketView(page);
  // La ville saisie à la création est cherchée d'office ; elle n'existe pas, et l'application le dit.
  await expect(view.getByText("Aucune commune ne porte ce nom")).toBeVisible();
  await chooseCommune(page, "59100", /^Roubaix/);

  await expect(view.getByRole("heading", { name: "Marché local · Roubaix (59)" })).toBeVisible();
  await expect(view.getByRole("row", { name: /^T3 50 % 39,4 %/ })).toBeVisible();
  await expect(view.getByRole("row", { name: /^T3 65 m² ≈ 770 €/ })).toBeVisible();
  await expect(view).toContainText(/2\s106\s€\/m²/);
  for (const name of [/Estimations ANIL/, /Statistiques DVF/, /RPLS/, /Insee/]) {
    await expect(view.getByRole("link", { name }).first()).toHaveAttribute("href", /^https:\/\/www\./);
  }
  await expect(view).toContainText("Ce que ces données ne disent pas");
  await expect(dataPanel(page)).toContainText("Roubaix (59)");

  // L'analyse et la commune survivent au rechargement.
  await page.reload();
  await expect(view.getByRole("heading", { name: "Marché local · Roubaix (59)" })).toBeVisible();
  await view.getByRole("button", { name: "Voir la maquette" }).click();
  await expect(view).toBeHidden();
  await expect(page.getByRole("button", { name: "Marché", exact: true })).toHaveAttribute("aria-pressed", "false");
});

test("l'analyse suit la proposition étudiée, puis change de commune", async ({ page }) => {
  await createHorizonCopy(page);
  await page.getByRole("button", { name: "Marché", exact: true }).click();
  await chooseCommune(page, "strasbourg", /^Strasbourg/);
  const view = marketView(page);
  // L'Alsace-Moselle n'a pas de ventes publiées : on le dit, sans chiffre de remplacement.
  await expect(view).toContainText("La base publique des ventes ne couvre ni l'Alsace");

  await send(page, "Remplace 10 T2 par 10 T4");
  await page.getByRole("button", { name: "Marché", exact: true }).click();
  await expect(view.getByText("Proposition").first()).toBeVisible();
  await expect(view.getByRole("row", { name: /^T4 50 %/ })).toBeVisible();

  await view.getByRole("button", { name: /^Changer/ }).click();
  await chooseCommune(page, "Paris 15", /^Paris 15e/);
  await expect(view.getByRole("heading", { name: "Marché local · Paris 15e (75)" })).toBeVisible();
});

test("l'assistant répond avec les données de la commune, sans IA", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Quels sont les loyers ?");
  await expect(log(page)).toContainText("j'ai besoin de la commune du projet");
  await chooseCommune(page, "Roubaix", /^Roubaix/);
  await expect(marketView(page).getByRole("heading", { name: /Roubaix/ })).toBeVisible();
  await send(page, "Quels sont les loyers ?");
  await expect(log(page)).toContainText("Loyer d'annonce à Roubaix");
  await expect(log(page)).toContainText("Estimations ANIL, à partir des données du Groupe SeLoger et de leboncoin");
  await send(page, "Et quels sont les loyers à Lyon ?");
  await expect(log(page)).toContainText("Je ne regarde que la commune du projet, Roubaix (59)");
  await send(page, "Quels sont les programmes concurrents ?");
  await expect(log(page)).toContainText("Je préfère ne rien inventer");
  await expect(log(page)).not.toContainText("interprétée par l'IA");
  await waitForSave(page);
});

test("une ville choisie à la création donne tout de suite accès au marché, même au clavier", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(`Marché ${crypto.randomUUID()}`);
  const city = page.getByRole("combobox", { name: "Ville" });
  await city.pressSequentially("saint-etienne");
  await expect(page.getByRole("option").first()).toContainText("Saint-Étienne");
  await city.press("ArrowDown");
  await city.press("Enter");
  await expect(city).toHaveValue("Saint-Étienne");
  await expect(page.getByText("Commune reconnue")).toBeVisible();
  // Modifier le nom à la main annule le choix.
  await city.press("End");
  await city.pressSequentially("x");
  await expect(page.getByText("Commune reconnue")).toBeHidden();
  await city.fill("saint-etienne");
  await page.getByRole("option", { name: /^Saint-Étienne 42/ }).click();
  await page.getByLabel("Nombre de T3").fill("9");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page).toHaveURL(/\/projets\/[0-9a-f-]{36}$/);
  await expect(dataPanel(page)).toContainText("Saint-Étienne (42)");
});
