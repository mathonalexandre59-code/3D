import { expect, test } from "@playwright/test";
import { DEMO_REQUEST, createHorizonCopy, dataPanel, expectMix, proposalBar, send } from "./assistant";

/** Le déroulé de docs/03-demonstration.md, phrase par phrase. Si l'un change, l'autre aussi. */
test("la présentation se déroule comme le guide l'annonce", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  const log = page.getByRole("log", { name: "Conversation" });
  const banner = page.getByRole("banner");
  const accept = () => log.getByRole("button", { name: "Accepter" }).click();
  const comparison = page.getByRole("region", { name: "Comparaison des scénarios" });

  // 3. La phrase
  await send(page, DEMO_REQUEST);
  await expect(log).toContainText("Toujours 40 logements");
  await proposalBar(page).getByRole("button", { name: "Actuel" }).click();
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  await proposalBar(page).getByRole("button", { name: "Proposition" }).click();
  await accept();
  await expect(banner).toContainText("Version 2");
  await expectMix(page, { T2: 5, T3: 25, T4: 10 });
  await expect(dataPanel(page)).toContainText(/2\s680 m²/);

  // 4. Le prix
  await send(page, "Le prix est de 3 000 € par m²");
  await accept();
  await expect(banner).toContainText("Version 3");
  await expect(dataPanel(page)).toContainText(/Montant estimatif8\s040\s000\s€/);
  await send(page, "Réduis la surface des T2 à 45 m²");
  await expect(log.getByRole("region").last()).toContainText(/8\s010\s000\s€/);
  await accept();
  await expect(banner).toContainText("Version 4");

  // 5. Les variantes
  await send(page, "Propose-moi trois variantes");
  await page.getByRole("button", { name: "Créer les 3 scénarios" }).click();
  await expect(comparison.getByRole("columnheader")).toHaveCount(4);
  await expect(comparison.getByRole("row", { name: /^Montant estimatif/ })).toBeVisible();
  await comparison.getByRole("button", { name: "Voir la maquette" }).click();

  // 6. Le retour en arrière
  await send(page, "Reviens à la version 1");
  await accept();
  await expect(banner).toContainText("Version 5");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });

  // 7. Une question à laquelle l'application ne sait pas répondre
  await send(page, "Quel est le prix du marché dans ce quartier ?");
  await expect(log).toContainText("Je n'ai pas encore de données de marché");

  await expect(log).not.toContainText("interprétée par l'IA");
  expect(errors).toEqual([]);
});
