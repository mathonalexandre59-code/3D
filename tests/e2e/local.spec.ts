import { expect, test, type Page } from "@playwright/test";

async function openHorizon(page: Page) {
  await page.goto("/");
  await page.getByRole("row").getByRole("link", { name: "Résidence Horizon" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Résidence Horizon" })).toBeVisible();
}

async function fillBrief(page: Page, name: string) {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(name);
  await page.getByLabel("Ville").fill("Ville de test");
  await page.getByLabel("Nombre de niveaux").fill("4");
  await page.getByLabel("Nombre de T2").fill("8");
  await page.getByLabel("Nombre de T3").fill("12");
  await page.getByLabel("Surface d'un T2 en m²").fill("46,5");
}

test("le projet de démonstration affiche les bons chiffres", async ({ page }) => {
  await openHorizon(page);
  const data = page.getByRole("complementary", { name: "Données du projet" });
  await expect(data.getByRole("definition").first()).toHaveText("40");
  await expect(data.getByRole("row", { name: /^T2 10 / })).toBeVisible();
  await expect(data.getByRole("row", { name: /^T3 20 / })).toBeVisible();
  await expect(data.getByRole("row", { name: /^T4 10 / })).toBeVisible();
  await expect(data.getByText("Aucune incohérence détectée")).toBeVisible();
});

test("la maquette 3D s'affiche et réagit au clic", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openHorizon(page);
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();

  // En vue de dessus d'un étage, chaque logement porte une étiquette : on clique sous l'une d'elles.
  await page.getByRole("button", { name: "Étudier le niveau R+1" }).click();
  const labels = page.getByRole("main").getByText(/^T[1-5]\d+ m²$/);
  await expect(labels).toHaveCount(14);
  await page.getByRole("button", { name: "Vue de dessus" }).click();
  await page.waitForTimeout(1500); // fin du mouvement de caméra
  const box = (await labels.first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const card = page.getByRole("region", { name: /^Logement [AB]1\d\d$/ });
  await expect(card).toContainText("R+1");

  // Cliquer dans le vide ferme la fiche.
  await page.mouse.click(700, 820);
  await expect(card).toBeHidden();
  expect(errors).toEqual([]);
});

test("les niveaux se masquent et s'isolent", async ({ page }) => {
  await openHorizon(page);
  const floors = page.getByRole("group", { name: "Niveaux" });
  const hide = floors.getByRole("button", { name: "Masquer le niveau R+2" });
  await hide.click();
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  // Étudier un niveau masqué le fait réapparaître.
  await floors.getByRole("button", { name: "Étudier le niveau R+2" }).click();
  await expect(hide).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("main").getByText(/^T[1-5]\d+ m²$/)).toHaveCount(13);
});

test("un logement se retrouve depuis le tableau, au clavier", async ({ page }) => {
  await openHorizon(page);
  await page.getByRole("tab", { name: "Logements" }).click();
  const row = page.getByRole("button", { name: /^A203/ });
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Logement A203" })).toContainText("R+2");
});

test("créer, retrouver puis supprimer un projet", async ({ page }) => {
  const name = `Projet ${Date.now()}`;
  await fillBrief(page, name);
  // 8 × 46,5 + 12 × 65 = 1 152 m²
  await expect(page.getByRole("complementary", { name: "Aperçu du programme" })).toContainText(/1\s152 m²/);
  await page.getByRole("button", { name: "Créer le projet" }).click();

  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const url = page.url();
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Données du projet" })).toContainText(/1\s152 m²/);

  await page.goto("/");
  await expect(page.getByRole("region", { name: "Derniers projets ouverts" })).toContainText(name);
  await page.getByRole("button", { name: `Supprimer le projet ${name}` }).click();
  await page.getByRole("button", { name: "Supprimer le projet", exact: true }).click();
  await expect(page.getByText(name)).toHaveCount(0);
  expect((await page.goto(url))!.status()).toBe(404);
});

test("les saisies incorrectes sont expliquées et rien n'est enregistré", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByText("Donnez un nom au projet.")).toBeVisible();
  await expect(page.getByText("Ajoutez au moins un logement.")).toBeVisible();
  await expect(page.getByLabel("Nom du projet")).toBeFocused();

  await fillBrief(page, "Projet invalide");
  await page.getByLabel("Surface d'un T3 en m²").fill("-65");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByText("La surface doit être supérieure à 0.")).toBeVisible();
  await page.getByLabel("Surface d'un T3 en m²").fill("65");
  await page.getByLabel("Nombre de niveaux").fill("25");
  await expect(page.getByText("Il faut au moins un logement par niveau : 20 pour 25 niveaux.")).toBeVisible();
  await expect(page).toHaveURL(/nouveau$/);
});
