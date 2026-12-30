import { expect, test } from "@playwright/test";
import { DEMO_REQUEST, createHorizonCopy, dataPanel, expectMix, proposalBar, send } from "./assistant";

/** Le déroulé de docs/03-demonstration.md, phrase par phrase. Si l'un change, l'autre aussi. */
test("la présentation se déroule comme le guide l'annonce", async ({ page }) => {
  test.setTimeout(120_000);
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

  // 4. Dans un logement
  const studio = page.getByRole("region", { name: /^Intérieur du logement/ });
  await send(page, "Visite un T3");
  await expect(studio.getByText(/^Vous êtes dans : Séjour/)).toBeAttached({ timeout: 20_000 });
  await studio.getByRole("button", { name: "Chambre 1", exact: true }).click();
  await expect(studio.getByText("Vous êtes dans : Chambre 1")).toBeAttached({ timeout: 20_000 });
  await studio.getByRole("button", { name: "Fin de journée" }).click();
  await send(page, "Peins le séjour en vert");
  await expect(log).toContainText("vert sauge");
  await studio.getByRole("button", { name: "Plan", exact: true }).click();
  await send(page, "Ferme la cuisine");
  await expect(log).toContainText("Une cloison et une porte séparent maintenant le séjour et la cuisine.");
  await studio.getByRole("checkbox", { name: "Aussi pour les 24 autres T3 identiques" }).check();
  await studio.getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner).toContainText("Version 3");
  await studio.getByRole("button", { name: "Bâtiment" }).click();
  await page.getByRole("button", { name: "Étudier le niveau R+1" }).click();
  await expect(page.getByRole("button", { name: "Intérieur des logements" })).toHaveAttribute("aria-pressed", "true");

  // 5. Un T2 devient un T3
  await send(page, "Entre dans un T2");
  await send(page, "Transforme ce T2 en T3");
  await page.getByRole("button", { name: "Voir sur le plan" }).first().click();
  await studio.getByRole("button", { name: "Avant", exact: true }).click();
  await studio.getByRole("button", { name: "Après", exact: true }).click();
  await studio.getByRole("button", { name: "Maquette", exact: true }).click();
  await expect(studio.getByText(/^Chambre 2\s*\d/)).toBeVisible();
  await page.getByRole("tab", { name: /^Analyse/ }).click();
  await expect(page.getByRole("tabpanel")).toContainText(/« Chambre 1 » mesure .* moins que les 9\s*m²/);
  await studio.getByRole("button", { name: "Abandonner" }).click();
  await studio.getByRole("button", { name: "Bâtiment" }).click();

  // 6. Le prix
  await send(page, "Le prix est de 3 000 € par m²");
  await accept();
  await expect(banner).toContainText("Version 4");
  await expect(dataPanel(page)).toContainText(/Montant estimatif8\s040\s000\s€/);
  await send(page, "Réduis la surface des T2 à 45 m²");
  await expect(log.getByRole("region").last()).toContainText(/8\s010\s000\s€/);
  await accept();
  await expect(banner).toContainText("Version 5");

  // 7. Les variantes
  await send(page, "Propose-moi trois variantes");
  await page.getByRole("button", { name: "Créer les 3 scénarios" }).click();
  await expect(comparison.getByRole("columnheader")).toHaveCount(4);
  await expect(comparison.getByRole("row", { name: /^Montant estimatif/ })).toBeVisible();
  await comparison.getByRole("button", { name: "Voir la maquette" }).click();

  // 8. Le retour en arrière
  await send(page, "Reviens à la version 1");
  await accept();
  await expect(banner).toContainText("Version 6");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });

  // 9. Le marché
  await send(page, "Quel programme construire ici ?");
  await expect(log).toContainText("j'ai besoin de la commune du projet");
  const market = page.getByRole("region", { name: "Analyse de marché" });
  await market.getByLabel("Commune ou code postal").fill("Roubaix");
  await market.getByRole("option", { name: /^Roubaix/ }).click();
  await expect(market.getByRole("heading", { name: "Marché local · Roubaix (59)" })).toBeVisible();
  await expect(market).toContainText("Estimations ANIL");
  await market.getByRole("button", { name: "Quel programme construire ici ?" }).click();
  await expect(log).toContainText("Aucune donnée publique ne dit quel programme construire à Roubaix");
  await expect(log).toContainText("Un écart n'est pas une erreur");

  // 10. Le terrain
  await send(page, "Je dispose d'un terrain de 2 500 m², rue au sud. Propose-moi trois scénarios de construction.");
  await expect(log).toContainText("hypothèses de travail");
  await comparison.getByRole("button", { name: "Voir en 3D" }).first().click();
  await expect(proposalBar(page)).toBeVisible();
  await log.getByRole("button", { name: "Créer les 3 scénarios" }).click();
  await expect(comparison.getByRole("columnheader")).toHaveCount(7);
  await expect(comparison.getByRole("row", { name: /^Espaces verts/ })).toBeVisible();
  await comparison.getByRole("button", { name: "Ouvrir Scénario E" }).click();
  await expect(banner).toContainText("Scénario E");
  await send(page, "La hauteur maximale est de 13 m");
  await accept();
  await expect(banner).toContainText("Version 2");
  await send(page, "Ajoute un étage");
  await expect(log).toContainText("Cette modification ne respecterait plus votre consigne. Hauteur des bâtiments");
  await banner.getByRole("button", { name: "Consignes" }).click();
  await expect(page.getByRole("region", { name: "Consignes", exact: true })).toContainText("13 m au plus");

  await expect(log).not.toContainText("interprétée par l'IA");
  expect(errors).toEqual([]);
});
