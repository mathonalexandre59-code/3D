import { expect, test, type Page } from "@playwright/test";
import { choose, compareAll, createHorizonCopy, dataPanel, expectMix, goTo, proposalBar, scenarioCards, screen, send, waitForSave } from "./assistant";

const comparison = (page: Page) => screen(page, "Scénarios");
const row = (page: Page, name: string) => comparison(page).getByRole("row", { name: new RegExp(`^${name} `) });
const banner = (page: Page) => page.getByRole("banner");
const log = (page: Page) => page.getByRole("log", { name: "Conversation" });
/** La carte du scénario principal : elle le dit. */
const mainScenario = (page: Page) => scenarioCards(page).filter({ hasText: "Scénario principal" });
const variants = (page: Page) => page.getByRole("region", { name: "Scénarios proposés" });

/** Change de scénario par la liste de l'en-tête. */
async function openFromMenu(page: Page, name: string) {
  await page.getByTitle("Changer de scénario").click();
  await page.getByRole("group", { name: "Scénarios du projet" }).getByRole("button", { name: new RegExp(`^${name} `) }).click();
  await expect(banner(page)).toContainText(name);
}

test("trois variantes : voir, choisir, comparer, retenir la principale", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  const name = (await page.getByRole("heading", { level: 1 }).textContent())!;

  await send(page, "Propose-moi trois variantes de programmation.");
  await expect(variants(page)).toContainText(/Scénario B.*Davantage de T3.*40 logements, 2\s680 m²/);
  // La comparaison s'ouvre d'elle-même : quatre cartes, puis tous les chiffres recalculés.
  await expect(scenarioCards(page)).toHaveCount(4);
  await expect(scenarioCards(page).nth(1)).toContainText(/40 logements.*2\s680 m² habitables.*T2\s*5\s*T3\s*25\s*T4\s*10/);
  await compareAll(page);
  await expect(row(page, "Logements")).toContainText(/40.*40.*40.*40/);
  await expect(row(page, "T3")).toContainText(/20.*25\+5.*15−5.*15−5/);
  await expect(row(page, "Surface habitable")).toContainText(/2\s590 m².*2\s680 m²\+90 m².*2\s675 m².*2\s500 m²/);
  await expect(comparison(page)).toContainText("Sans prix au m² ni budget");

  // Regarder une variante : maquette et chiffres suivent, rien n'est enregistré.
  await variants(page).getByRole("button", { name: "Voir Scénario C" }).click();
  await expect(comparison(page)).toBeHidden();
  await expect(dataPanel(page)).toContainText("Chiffres de « Scénario C », proposé. Rien n'est encore enregistré.");
  await expectMix(page, { T2: 10, T3: 15, T4: 15 });
  await proposalBar(page).getByRole("button", { name: "Actuel" }).click();
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });

  // On ne garde que deux variantes sur trois.
  await variants(page).getByLabel("Garder Scénario D").uncheck();
  await variants(page).getByRole("button", { name: "Créer les 2 scénarios" }).click();
  await expect(variants(page)).toContainText("2 scénarios créés");
  await expect(scenarioCards(page)).toHaveCount(3);

  await compareAll(page);
  await choose(page, "Scénario B", "Définir comme principal");
  await expect(comparison(page)).toContainText("Écarts calculés par rapport à « Scénario B »");
  await expect(row(page, "T3")).toContainText(/20−5.*25.*15−10/);
  await comparison(page).getByRole("button", { name: "Ouvrir Scénario B" }).click();
  await expect(banner(page)).toContainText("Scénario BVersion 1");
  await expectMix(page, { T2: 5, T3: 25, T4: 10 });

  // Tout est conservé, et la liste des projets montre le scénario principal.
  await page.goto("/projets");
  const project = page.getByRole("listitem").filter({ hasText: name });
  await expect(project).toContainText("3 scénarios");
  await project.getByRole("link", { name }).click();
  await expect(banner(page)).toContainText("Scénario B");
  await expectMix(page, { T2: 5, T3: 25, T4: 10 });
  expect(errors).toEqual([]);
});

test("chaque scénario a son programme et son historique", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Ajoute 3 T4");
  await page.getByRole("button", { name: "Garder dans un nouveau scénario" }).click();
  await expect(log(page)).toContainText("Gardée à part, dans « Scénario B »");
  await expect(banner(page)).toContainText("Scénario BVersion 1");
  await expectMix(page, { T2: 10, T3: 20, T4: 13 });

  await send(page, "Remplace 5 T2 par 5 T3");
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(banner(page)).toContainText("Scénario BVersion 2");
  await waitForSave(page);
  await page.reload(); // Le scénario affiché le reste.
  await expect(banner(page)).toContainText("Scénario BVersion 2");
  await expectMix(page, { T2: 5, T3: 25, T4: 13 });

  await openFromMenu(page, "Scénario A");
  await expect(banner(page)).toContainText("Scénario AVersion 1");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  await expect(page.getByRole("button", { name: "Annuler la dernière modification" })).toBeDisabled();
  await expect(log(page)).toContainText("Dans « Scénario B »");

  // Annuler dans B ne change rien à A.
  await openFromMenu(page, "Scénario B");
  await page.getByRole("button", { name: "Annuler la dernière modification" }).click();
  await expectMix(page, { T2: 10, T3: 20, T4: 13 });
  await openFromMenu(page, "Scénario A");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
});

test("piloter les scénarios par la conversation", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Crée un scénario avec 8 T2, 22 T3 et 10 T4");
  await expect(variants(page)).toContainText(/Un nouveau scénario.*Scénario B/);
  await page.getByRole("button", { name: "Créer « Scénario B »" }).click();
  await expect(banner(page)).toContainText("Scénario B");
  await expectMix(page, { T2: 8, T3: 22, T4: 10 });

  await send(page, "Compare les scénarios");
  await compareAll(page);
  await expect(row(page, "T2")).toContainText(/10.*8−2/);
  await send(page, "Compare avec le scénario A");
  await expect(log(page).getByRole("table", { name: "Scénario B et Scénario A" })).toBeVisible();

  // Changer le scénario principal par une phrase demande une validation.
  await send(page, "Définis ce scénario comme principal");
  await expect(log(page)).toContainText("« Scénario B » devient le scénario principal");
  await page.getByTitle("Changer de scénario").click();
  await expect(page.getByRole("group", { name: "Scénarios du projet" }).getByRole("button", { name: /Principal/ })).toContainText("Scénario A");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Accepter" }).click();
  await expect(log(page)).toContainText("Acceptée, scénario principal changé");
  await goTo(page, "Scénarios");
  await expect(mainScenario(page)).toHaveAccessibleName("Scénario B");

  await send(page, "Ouvre le scénario A");
  await expect(banner(page)).toContainText("Scénario A");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });

  // Une demande orientée est décrite par l'IA, puis chiffrée par le moteur.
  await send(page, "Propose deux variantes plus familiales");
  await expect(variants(page).last()).toContainText(/Grands logements.*40 logements, 2\s800 m²/);
  // 6 T2 en moins, 6 T4 en plus : la carte de la variante donne la répartition obtenue.
  await expect(scenarioCards(page).filter({ hasText: "Grands logements" }).getByRole("list", { name: "Types de logements" })).toContainText(/T2\s*4\s*T3\s*20\s*T4\s*16/);
  await send(page, "Annule");
  await expect(log(page)).toContainText("La proposition en attente est écartée");
  await expect(variants(page).last()).toContainText("Refusé, rien n'a changé");
});

test("renommer, dupliquer, supprimer", async ({ page }) => {
  await createHorizonCopy(page);
  // Un seul scénario : pas de liste où choisir, la copie se fait depuis l'écran « Scénarios ».
  await expect(page.getByTitle("Changer de scénario")).toBeHidden();
  await goTo(page, "Scénarios");
  await comparison(page).getByRole("button", { name: "Dupliquer « Scénario A »" }).click();
  await expect(banner(page)).toContainText("Scénario B");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });

  await goTo(page, "Scénarios");
  await choose(page, "Scénario B", "Renommer");
  const field = comparison(page).getByLabel("Nouveau nom du scénario");
  await field.fill("scénario a");
  await field.press("Enter");
  await expect(comparison(page).getByRole("alert")).toContainText("déjà");
  await field.fill("Option familiale");
  await field.press("Enter");
  await expect(scenarioCards(page).filter({ hasText: "Option familiale" })).toBeVisible();
  await expect(banner(page)).toContainText("Option familiale");

  // Le scénario principal ne se supprime pas ; un autre, seulement après confirmation.
  await comparison(page).getByRole("button", { name: "Actions sur Scénario A" }).click();
  await expect(page.getByRole("group", { name: "Actions sur Scénario A" }).getByRole("button")).toHaveText(["Renommer"]);
  await page.keyboard.press("Escape");
  await choose(page, "Option familiale", "Supprimer");
  await comparison(page).getByRole("button", { name: "Garder" }).click();
  await choose(page, "Option familiale", "Supprimer");
  await comparison(page).getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(scenarioCards(page)).toHaveCount(1);
  await expect(banner(page)).toContainText("Scénario A");
  await page.reload();
  await expect(banner(page)).toContainText("Scénario A");
});

test("un scénario supprimé ailleurs est signalé, sans rien casser", async ({ page, context }) => {
  await createHorizonCopy(page);
  await send(page, "Propose deux variantes");
  await page.getByRole("button", { name: "Créer les 2 scénarios" }).click();
  await expect(variants(page)).toContainText("2 scénarios créés");

  const colleague = await context.newPage();
  // L'adresse retient l'écran affiché : le collègue arrive sur la comparaison.
  await colleague.goto(page.url());
  await choose(colleague, "Scénario C", "Supprimer");
  await comparison(colleague).getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(scenarioCards(colleague)).toHaveCount(2);

  await comparison(page).getByRole("button", { name: "Ouvrir Scénario C" }).click();
  await expect(comparison(page).getByRole("alert")).toContainText("n'existe plus");
  await comparison(page).getByRole("button", { name: "Ouvrir Scénario B" }).click();
  await expectMix(page, { T2: 5, T3: 25, T4: 10 });
});
