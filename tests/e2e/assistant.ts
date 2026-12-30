import { expect, type Page } from "@playwright/test";

/** La demande du test de démonstration obligatoire du cahier des charges. */
export const DEMO_REQUEST =
  "Remplace cinq T2 par cinq T3, conserve le nombre total de logements et répartis les logements de manière cohérente sur les trois étages.";

export const dataPanel = (page: Page) => page.getByRole("complementary", { name: "Données du projet" });

export async function send(page: Page, text: string) {
  await page.getByLabel("Message à l'assistant").fill(text);
  await page.getByRole("button", { name: "Envoyer" }).click();
}

export async function expectMix(page: Page, mix: Record<string, number>) {
  for (const [typology, count] of Object.entries(mix)) {
    await expect(dataPanel(page).getByRole("row", { name: new RegExp(`^${typology} ${count} `) })).toBeVisible();
  }
}
