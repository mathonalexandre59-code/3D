import { expect, test } from "@playwright/test";
import { PNG_FILE } from "../files";
import { DEMO_REQUEST, compareAll, createHorizonCopy, dataPanel, expectMix, goTo, openDetails, openTool, proposalBar, scenarioCards, screen, send } from "./assistant";
import { patience } from "./patience";

/** Le déroulé de docs/03-demonstration.md, phrase par phrase. Si l'un change, l'autre aussi. */
test("la présentation se déroule comme le guide l'annonce", async ({ page }) => {
  test.setTimeout(120_000 * patience);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Le fond de carte vient de l'IGN ; le cadastre de ce test est inventé (tests/fake-land.mjs).
  await page.route("https://data.geopf.fr/**", (route) => route.fulfill({ body: PNG_FILE, contentType: "image/png" }));
  await createHorizonCopy(page);
  const log = page.getByRole("log", { name: "Conversation" });
  const banner = page.getByRole("banner");
  const accept = () => log.getByRole("button", { name: "Accepter" }).click();
  const comparison = screen(page, "Scénarios");

  // 2. La Résidence Horizon
  const byType = page.getByRole("button", { name: "Couleurs par type" });
  await byType.click();
  await expect(byType).toHaveAttribute("aria-pressed", "true");
  await byType.click();
  await expect(byType).toHaveAttribute("aria-pressed", "false");

  // 3. La phrase
  await send(page, DEMO_REQUEST);
  await expect(log).toContainText("Toujours 40 logements");
  await proposalBar(page).getByRole("button", { name: "Actuel" }).click();
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  await proposalBar(page).getByRole("button", { name: "Proposition" }).click();
  await send(page, "Plutôt 4");
  await expect(log.getByRole("region").last()).toContainText("4 T2 en moins, 4 T3 en plus");
  await log.getByRole("button", { name: "Augmenter" }).click();
  await expect(log.getByRole("region").last()).toContainText("5 T2 en moins, 5 T3 en plus");
  await accept();
  await expect(banner).toContainText("Version 2");
  await expectMix(page, { T2: 5, T3: 25, T4: 10 });
  await expect(dataPanel(page)).toContainText(/2\s680 m²/);

  // 4. Dans un logement
  const studio = page.getByRole("region", { name: /^Intérieur du logement/ });
  await send(page, "Visite un T3");
  await expect(studio.getByText(/^Vous êtes dans : Séjour/)).toBeAttached({ timeout: 20_000 * patience });
  await studio.getByRole("button", { name: "Chambre 1", exact: true }).click();
  await expect(studio.getByText("Vous êtes dans : Chambre 1")).toBeAttached({ timeout: 20_000 * patience });
  await studio.getByRole("button", { name: "Fin de journée" }).click();
  await send(page, "Peins le séjour en vert");
  await expect(log).toContainText("vert sauge");
  await send(page, "Plutôt en bleu");
  await expect(log).toContainText("bleu clair");
  await studio.getByRole("button", { name: "Plan", exact: true }).click();
  await send(page, "Agrandis la chambre 1");
  await expect(log.getByRole("row", { name: /^Chambre 1/ })).toBeVisible();
  await expect(studio.getByTestId("changes")).toBeAttached();
  await send(page, "C'était mieux avant");
  await expect(log).toContainText("le plan est revenu à ce qu'il était avant");
  await send(page, "Ferme la cuisine");
  await expect(log).toContainText("Une cloison et une porte séparent maintenant le séjour et la cuisine.");
  await studio.getByRole("checkbox", { name: "Aussi pour les 24 autres T3 identiques" }).check();
  await studio.getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner).toContainText("Version 3");
  await studio.getByRole("button", { name: "Bâtiment" }).click();
  await page.getByRole("button", { name: "Étudier le niveau R+1" }).click();
  await expect(page.locator("[data-model-labels]").getByText(/^T[1-5]$/)).not.toHaveCount(0);

  // 5. Un T2 devient un T3
  await send(page, "Entre dans un T2");
  await send(page, "Transforme ce T2 en T3");
  await studio.getByRole("button", { name: "Avant", exact: true }).click();
  await studio.getByRole("button", { name: "Après", exact: true }).click();
  await studio.getByRole("button", { name: "Maquette", exact: true }).click();
  await expect(studio.getByText(/^Chambre 2\s*\d/)).toBeVisible();
  await studio.getByRole("region", { name: "Variantes" }).getByRole("button", { name: "Comparer" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Avantages");
  await openTool(page, "Analyse");
  await expect(page.getByRole("tabpanel")).toContainText(/« Chambre 1 » mesure .* moins que les 9\s*m²/);
  await studio.getByRole("button", { name: "Abandonner" }).click();
  await studio.getByRole("button", { name: "Bâtiment" }).click();

  // 6. Le prix
  await send(page, "Le prix est de 3 000 € par m²");
  await accept();
  await expect(banner).toContainText("Version 4");
  await openDetails(page);
  await expect(dataPanel(page)).toContainText(/Budget et parties communes8\s040\s000\s€/);
  await send(page, "Réduis la surface des T2 à 45 m²");
  await expect(log.getByRole("region").last()).toContainText(/8\s010\s000\s€/);
  await accept();
  await expect(banner).toContainText("Version 5");

  // 7. Les variantes
  await send(page, "Propose-moi trois variantes");
  await page.getByRole("button", { name: "Créer les 3 scénarios" }).click();
  await expect(scenarioCards(page)).toHaveCount(4);
  await compareAll(page);
  await expect(comparison.getByRole("row", { name: /^Montant estimatif/ })).toBeVisible();
  await goTo(page, "Bâtiment");

  // 8. Le retour en arrière
  await send(page, "Reviens à la version 1");
  await accept();
  await expect(banner).toContainText("Version 6");
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });

  // 9. Le marché
  await send(page, "Quel programme construire ici ?");
  await expect(log).toContainText("j'ai besoin de la commune du projet");
  const market = screen(page, "Marché");
  await market.getByLabel("Commune ou code postal").fill("Roubaix");
  await market.getByRole("option", { name: /^Roubaix/ }).click();
  await expect(market.getByText("Roubaix (59), face à")).toBeVisible();
  await expect(market).toContainText("Estimations ANIL");
  await market.getByRole("button", { name: "Quel programme construire ici ?" }).click();
  await expect(log).toContainText("Aucune donnée publique ne dit quel programme construire à Roubaix");
  await expect(log).toContainText("Un écart n'est pas une erreur");

  // 10. Le terrain
  await send(page, "Je dispose d'un terrain de 2 500 m², rue au sud. Propose-moi trois scénarios de construction.");
  await expect(log).toContainText("hypothèses de travail");
  await comparison.getByRole("button", { name: /^Voir en 3D/ }).first().click();
  await expect(proposalBar(page)).toBeVisible();
  await log.getByRole("button", { name: "Créer les 3 scénarios" }).click();
  await expect(scenarioCards(page)).toHaveCount(7);
  await compareAll(page);
  await expect(comparison.getByRole("row", { name: /^Espaces verts/ })).toBeVisible();
  await comparison.getByRole("button", { name: "Ouvrir Scénario E" }).click();
  await expect(banner).toContainText("Scénario E");
  await send(page, "La hauteur maximale est de 13 m");
  await accept();
  await expect(banner).toContainText("Version 2");
  await send(page, "Ajoute un étage");
  await expect(log).toContainText("Cette modification ne respecterait plus votre consigne. Hauteur des bâtiments");
  await goTo(page, "Consignes");
  await expect(screen(page, "Consignes")).toContainText("13 m au plus");

  // 11. Une vraie parcelle
  const land = screen(page, "Terrain");
  await goTo(page, "Terrain");
  await land.getByRole("tab", { name: "Parcelle" }).click();
  await land.getByRole("button", { name: "Retrouver la parcelle" }).click();
  const map = page.getByRole("region", { name: "Choisir la parcelle" });
  await map.getByLabel("Adresse ou référence cadastrale").fill("10 rue de l'Essai Lille");
  await map.getByLabel("Adresse ou référence cadastrale").press("Enter");
  await expect(map).toContainText("1 parcelle, ");
  await map.locator('[data-parcel="59350000ZZ0002"]').first().click();
  await expect(map).toContainText("2 parcelles, ");
  await map.getByRole("button", { name: "Utiliser ce terrain" }).click();
  await expect(land).toContainText("Cadastre et bâtiments : IGN");
  await land.getByRole("tab", { name: "Contraintes" }).click();
  await expect(land.getByRole("button", { name: "Lire le règlement de la zone" })).toBeVisible();
  await land.getByRole("button", { name: /^Servitudes/ }).click();
  await expect(land).toContainText("Abords d'un monument historique");
  await land.getByRole("button", { name: /^Risques/ }).click();
  await land.getByRole("button", { name: "Abandonner" }).click();
  await expect(land.getByRole("button", { name: "Enregistrer" })).toBeHidden();
  await land.getByRole("tab", { name: "Parcelle" }).click();
  await expect(land.getByRole("button", { name: "Retrouver la parcelle" })).toBeVisible();

  // 12. Le document pour le client
  await goTo(page, "Bâtiment");
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  const exported = page.getByRole("dialog", { name: "Exporter pour un client" });
  await expect(exported.getByRole("img", { name: /^Page 1 sur / })).toBeVisible();
  const [pdf] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 * patience }),
    exported.getByRole("button", { name: "Télécharger le PDF" }).click({ timeout: 40_000 * patience }),
  ]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  await exported.getByRole("button", { name: "Fermer l'export" }).click();

  // 13. La conclusion
  await page.getByRole("button", { name: "Agrandir la maquette" }).click();
  await expect(log).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(log).not.toContainText("interprétée par l'IA");
  expect(errors).toEqual([]);
});
