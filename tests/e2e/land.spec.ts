import { expect, test, type Page } from "@playwright/test";
import { PNG_FILE, pdfFile } from "../files";
import { compareAll, createHorizonCopy, goTo, nextStep, screen, send, slowServer, unfold, waitForSave } from "./assistant";

// Le cadastre, le PLU et les risques de ces tests sont inventés : voir `tests/fake-land.mjs`.
const REGULATION = pdfFile([
  ["DISPOSITIONS APPLICABLES A LA ZONE UA", "Zone urbaine du quartier de l'Essai."],
  [
    "ARTICLE UA 6 - IMPLANTATION PAR RAPPORT AUX VOIES",
    "Les constructions doivent être implantées avec un retrait minimal de 5 mètres.",
    "ARTICLE UA 9 - EMPRISE AU SOL",
    "L'emprise au sol des constructions ne peut excéder 45 % de la superficie du terrain.",
  ],
  ["ARTICLE UA 10 - HAUTEUR MAXIMALE", "La hauteur maximale des constructions est fixée à 12 mètres.", "La hauteur des annexes ne peut excéder 3,50 mètres."],
]);

/** Le fond de carte et le règlement viennent du vrai site : on les remplace, rien ne sort de la machine. */
test.beforeEach(({ page }) =>
  page.route("https://data.geopf.fr/**", (route) =>
    route.request().url().includes("/annexes/")
      ? route.fulfill({ body: REGULATION, contentType: "application/pdf", headers: { "Access-Control-Allow-Origin": "*" } })
      : route.fulfill({ body: PNG_FILE, contentType: "image/png" }),
  ),
);

const map = (page: Page) => page.getByRole("region", { name: "Choisir la parcelle" });
const parcel = (page: Page, number: number) => map(page).locator(`[data-parcel="59350000ZZ000${number}"]`).first();
const land = (page: Page) => screen(page, "Terrain");
const conversation = (page: Page) => page.getByRole("log", { name: "Conversation" });

test("crée un projet à partir d'une adresse : parcelles, règlement, étude", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(`Parcelle ${crypto.randomUUID()}`);
  await page.getByLabel("Ville").fill("Ville de test");
  await nextStep(page);

  // Une adresse inconnue est annoncée ; une adresse connue choisit sa parcelle ; un clic ajoute la voisine.
  await page.getByRole("button", { name: "Trouver la parcelle" }).click();
  const search = map(page).getByLabel("Adresse ou référence cadastrale");
  await search.fill("rue introuvable");
  await search.press("Enter");
  await expect(map(page)).toContainText("Aucune adresse ne correspond");
  await search.fill("10 rue de l'Essai Lille");
  await search.press("Enter");
  await expect(map(page)).toContainText("1 parcelle, 1 800 m²");
  await parcel(page, 2).click();
  await expect(map(page)).toContainText("2 parcelles, 3 720 m²");
  // De l'autre côté de la rue : ce n'est pas le même terrain.
  await parcel(page, 6).click();
  await expect(map(page)).toContainText("ne se touchent pas");
  await expect(map(page).getByRole("button", { name: "Utiliser ce terrain" })).toBeDisabled();
  await parcel(page, 6).click();
  await map(page).getByRole("button", { name: "Utiliser ce terrain" }).click();

  const chosen = page.getByRole("region", { name: "Parcelle choisie" });
  await expect(chosen).toContainText("Parcelles ZZ 1, ZZ 2");
  await expect(chosen).toContainText("3 720 m²");
  await expect(chosen).toContainText("10 Rue de l'Essai 59000 Lille");
  await expect(page.getByRole("img", { name: "Terrain de 3 720 m²" })).toBeVisible();

  // Le règlement se lit sans rien télécharger soi-même. Rien n'est repris sans un clic.
  await unfold(page, /^Règles et stationnement/);
  await expect(page.getByLabel("Hauteur maximale (m)")).toHaveValue("");
  await page.getByRole("button", { name: "Lire le règlement de la zone UA" }).click();
  const rules = page.getByRole("dialog", { name: "Règles du PLU" });
  await expect(rules).toContainText("La hauteur maximale des constructions est fixée à 12 mètres");
  await rules.getByRole("button", { name: "Retenir" }).first().click();
  await rules.getByRole("button", { name: /^Suivante/ }).click();
  await rules.getByRole("button", { name: "Retenir" }).first().click();
  await rules.getByRole("button", { name: "Terminer" }).click();
  await expect(page.getByLabel("Hauteur maximale (m)")).toHaveValue("12");
  await expect(page.getByLabel("Emprise au sol au plus (%)")).toHaveValue("45");
  await nextStep(page);
  await page.getByRole("button", { name: "Étudier le terrain et créer le projet" }).click();

  // La parcelle dit la commune : la ville tapée au départ est corrigée.
  await expect(page).toHaveURL(/ecran=scenarios/);
  await expect(page.getByRole("banner")).toContainText("Lille");
  await compareAll(page);
  await expect(screen(page, "Scénarios").getByText("Toutes respectées").first()).toBeVisible();

  await goTo(page, "Terrain");
  await land(page).getByRole("tab", { name: "Contraintes" }).click();
  await expect(land(page)).toContainText("12 m au plus");
  await land(page).getByRole("button", { name: /^Servitudes/ }).click();
  await expect(land(page)).toContainText("Abords d'un monument historique");
  await land(page).getByRole("button", { name: /^Risques/ }).click();
  await expect(land(page)).toContainText("Signalé à cette adresse : niveau important");
  await goTo(page, "Consignes");
  await page.getByRole("button", { name: /Hauteur des bâtiments/ }).click();
  await expect(screen(page, "Consignes")).toContainText("p. 3");
});

test("dit son adresse à l'assistant, règle ses distances et voit le gabarit en 3D", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Mon terrain est la parcelle ZZ 1 à Lille");
  await expect(conversation(page)).toContainText("J'ouvre la carte du cadastre");
  await expect(map(page)).toContainText("1 parcelle, 1 800 m²");
  await parcel(page, 2).click();
  await map(page).getByRole("button", { name: "Utiliser ce terrain" }).click();

  await land(page).getByRole("tab", { name: "Parcelle" }).click();
  await expect(land(page)).toContainText("Parcelles ZZ 1, ZZ 2");
  await expect(land(page)).toContainText("Des bâtiments existent déjà ici");

  // Une zone à ne pas construire, puis les règles : la zone constructible suit.
  await land(page).getByRole("tab", { name: "Contraintes" }).click();
  await land(page).getByRole("button", { name: "Lire le règlement de la zone" }).click();
  const rules = page.getByRole("region", { name: "Règles du PLU" });
  await expect(rules.getByRole("button", { name: "Retenir" }).first()).toBeVisible();
  await rules.getByRole("button", { name: "Retenir" }).first().click();
  await rules.getByRole("button", { name: /^Retrait sur les limites/ }).click();
  await expect(rules).toContainText("Aucun chiffre trouvé sur ce sujet");
  await rules.getByLabel("Au moins (m)").fill("4");
  await rules.getByLabel("Au moins (m)").press("Enter");
  await rules.getByRole("button", { name: "Terminer" }).click();
  await expect(land(page)).toContainText("au moins 4 m");
  await land(page).getByRole("tab", { name: "Implantation" }).click();
  // 62 m sur 60 m, moins 4 m sur trois côtés ; la rue n'a pas encore de règle.
  await expect(land(page)).toContainText(/Zone constructible\s*3\s02\d m²/);

  await land(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(conversation(page)).toContainText("rattaché à la commune de Lille");
  await land(page).getByRole("button", { name: "Voir le gabarit en 3D" }).click();
  await expect(page.getByText("Ce n'est pas un droit à construire", { exact: false })).toBeVisible();
  await waitForSave(page);
  await page.reload();
  await goTo(page, "Terrain");
  await land(page).getByRole("tab", { name: "Parcelle" }).click();
  await expect(land(page)).toContainText("Parcelles ZZ 1, ZZ 2");
});

test("interroge de nouveau un service qui était en panne, sans toucher au terrain", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Mon terrain est la parcelle ZZ 3 à Lille");
  await expect(map(page)).toContainText("1 parcelle, 1 980 m²");
  await map(page).getByRole("button", { name: "Utiliser ce terrain" }).click();
  await land(page).getByRole("tab", { name: "Contraintes" }).click();
  await expect(land(page)).toContainText("Les risques : Géorisques n'a pas répondu.");
  await expect(land(page)).not.toContainText("Retrait gonflement des argiles");
  await land(page).getByRole("button", { name: /^Prescriptions du plan/ }).click();

  // Ce que l'on fait pendant un enregistrement qui dure reste à enregistrer, et rien ne se perd.
  await slowServer(page);
  await land(page).getByRole("button", { name: "Enregistrer" }).click();
  await land(page).getByRole("button", { name: "Ne pas y construire" }).click();
  await land(page).getByRole("button", { name: "Lire de nouveau" }).click();
  await expect(conversation(page)).toContainText("version 2");
  await expect(land(page)).toContainText("Retrait gonflement des argiles");
  await expect(land(page)).not.toContainText("n'a pas répondu");
  await expect(land(page).getByRole("button", { name: "Voir sur le plan" })).toBeVisible();
  await expect(land(page).getByRole("button", { name: "Ne pas y construire" })).toHaveCount(0);
  await land(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(conversation(page)).toContainText("version 3");
});

test("retrace le terrain sur un plan : l'échelle vient de l'utilisateur", async ({ page }) => {
  await createHorizonCopy(page);
  await goTo(page, "Terrain");
  await page.getByRole("button", { name: "Continuer sans adresse" }).click();
  await land(page).getByRole("button", { name: "Tracer sur un plan" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "Plan de masse.pdf", mimeType: "application/pdf", buffer: pdfFile(["Plan de masse"]) });
  const tracing = page.getByRole("region", { name: "Tracer le terrain" });
  const sheet = tracing.locator("canvas").first();
  await expect(tracing.locator('[aria-busy="false"]')).toBeVisible();
  const box = (await sheet.boundingBox())!;
  /** Un clic sur la page, en points du PDF (842 sur 595). */
  const at = (x: number, y: number) => page.mouse.click(box.x + (x / 842) * box.width, box.y + (y / 595) * box.height);

  await at(100, 540);
  await at(300, 540);
  await tracing.getByRole("textbox").fill("20");
  await tracing.getByRole("textbox").press("Enter");
  await tracing.getByRole("button", { name: "Continuer" }).click();
  // 400 sur 300 points, à 20 m pour 200 points : 40 m sur 30 m.
  for (const [x, y] of [[100, 150], [500, 150], [500, 450], [100, 450], [100, 150]]) await at(x, y);
  await expect(tracing).toContainText(/Terrain de 1\s(?:19|20)\d m²/);
  await tracing.getByRole("button", { name: "Continuer" }).click();
  await at(300, 450);
  await tracing.getByRole("button", { name: "Utiliser ce terrain" }).click();
  await expect(land(page)).toContainText(/1\s(?:19|20)\d(?:,\d+)? m²/);
  await land(page).getByRole("tab", { name: "Parcelle" }).click();
  await expect(land(page)).not.toContainText("Forme supposée");
  await expect(land(page).getByLabel("Référence ou adresse")).toHaveValue(/Plan de masse/);

  // Sur cet écran, l'assistant est replié : il signale son message, et le montre d'un clic.
  await expect(conversation(page)).toBeHidden();
  await land(page).getByRole("button", { name: "Enregistrer" }).click();
  await page.getByRole("button", { name: "Ouvrir l'assistant. Un nouveau message" }).click();
  await expect(conversation(page)).toContainText("C'est enregistré (version 2)");
});
