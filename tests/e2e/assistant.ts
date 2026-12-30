import { expect, type Page } from "@playwright/test";

/** La demande du test de démonstration obligatoire du cahier des charges. */
export const DEMO_REQUEST =
  "Remplace cinq T2 par cinq T3, conserve le nombre total de logements et répartis les logements de manière cohérente sur les trois étages.";

export const dataPanel = (page: Page) => page.getByRole("complementary", { name: "Données du projet" });

export async function send(page: Page, text: string) {
  await page.getByLabel("Message à l'assistant").fill(text);
  await page.getByRole("button", { name: "Envoyer" }).click();
}

export const proposalBar = (page: Page) => page.getByRole("region", { name: "Aperçu de la proposition" });

/** Attend que la conversation soit enregistrée, avant de quitter ou de recharger la page. */
export const waitForSave = (page: Page) =>
  expect(page.getByRole("log", { name: "Conversation" })).toHaveAttribute("data-saved", "true");

/** Les écrans d'un projet, dans la barre du haut. */
type ScreenName = "Terrain" | "Consignes" | "Bâtiment" | "Scénarios" | "Marché" | "Plans";
export const goTo = (page: Page, name: ScreenName) => page.getByRole("navigation", { name: "Écrans du projet" }).getByRole("button", { name, exact: true }).click();
export const screen = (page: Page, name: ScreenName) => page.getByRole("region", { name, exact: true });
/** Une ligne du menu « … » d'un scénario ou d'un plan. */
export async function choose(page: Page, menu: string, item: string) {
  await page.getByRole("button", { name: `Actions sur ${menu}` }).click();
  await page.getByRole("group", { name: `Actions sur ${menu}` }).getByRole("button", { name: item, exact: true }).click();
}

/** Création d'un projet : passe à l'étape suivante. */
export const nextStep = (page: Page) => page.getByRole("button", { name: /^(?:Continuer|Passer cette étape)$/ }).click();
/** Première étape, puis le terrain laissé vide : on arrive au programme. */
export async function startProject(page: Page, name: string, city = "Ville de test") {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(name);
  await page.getByLabel("Ville").fill(city);
  await nextStep(page);
  await nextStep(page);
}

export async function expectMix(page: Page, mix: Record<string, number>) {
  for (const [typology, count] of Object.entries(mix)) {
    await expect(dataPanel(page).getByRole("row", { name: new RegExp(`^${typology} ${count} `) })).toBeVisible();
  }
}

/** Même programme que la Résidence Horizon, dans un projet propre à chaque test. */
export async function createHorizonCopy(page: Page) {
  await startProject(page, `Copie ${crypto.randomUUID()}`);
  await page.getByLabel("Nombre de niveaux").fill("3");
  for (const [type, count, area] of [["T2", "10", "47"], ["T3", "20", "65"], ["T4", "10", "82"]]) {
    await page.getByLabel(`Nombre de ${type}`).fill(count);
    await page.getByLabel(`Surface d'un ${type} en m²`).fill(area);
  }
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page).toHaveURL(/\/projets\/[0-9a-f-]{36}$/);
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
}

// ─────────────────────────────── Plans ───────────────────────────────

export const openPlans = (page: Page) => goTo(page, "Plans");
export const plansList = (page: Page) => page.getByRole("list", { name: "Plans du projet" });
export const planView = (page: Page) => page.getByRole("group", { name: /^Plan « / });
export const uploadPlans = (page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) =>
  page.locator('input[type="file"]').setInputFiles(files.length === 1 ? files[0] : files);
/** Attend que le plan soit réellement dessiné. */
export const waitForPlan = (page: Page, name: string) =>
  expect(page.locator('[aria-busy="false"]').getByRole("group", { name: `Plan « ${name} »` })).toBeVisible();
