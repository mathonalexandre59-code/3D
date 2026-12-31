import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { choose, createHorizonCopy, dataPanel, goTo, openPlans, planView, plansList, uploadPlans, waitForPlan, waitForSave } from "./assistant";
import { patience } from "./patience";

/** Le plan d'exemple : un T3 fictif de 9 × 7 m, dont le palier occupe un coin. Voir `scripts/build-sample-plan.mjs`. */
const SAMPLE = path.join(process.cwd(), "docs/exemples/plan-exemple.pdf");
/** Du mètre au point PDF (1:50), puis à la page affichée. */
const onPage = (x: number, y: number) => [165 + (x * 72 * 20) / 25.4, 110 + (y * 72 * 20) / 25.4].map((v) => (v * 4) / 3) as [number, number];

const tracing = (page: Page) => page.getByRole("region", { name: "Redessiner un logement" });
const studio = (page: Page) => page.getByRole("region", { name: /^Intérieur du logement/ });
const drawing = (page: Page) => studio(page).getByRole("group", { name: /^Plan du logement/ });
const saveBar = (page: Page) => page.getByRole("region", { name: "Enregistrement" });

type Target = ReturnType<Page["locator"]>;
/** Clique à une position du dessin, donnée dans les unités de celui-ci. */
async function clickIn(page: Page, view: Target, at: [number, number]) {
  const [x, y] = await view.evaluate((element, [px, py]) => {
    const svg = element instanceof SVGSVGElement ? element : element.querySelector("svg")!;
    const point = new DOMPoint(px, py).matrixTransform(svg.getScreenCTM()!);
    return [point.x, point.y];
  }, at);
  await page.mouse.click(x, y);
}
const clickPage = (page: Page, x: number, y: number) => clickIn(page, planView(page), onPage(x, y));
const clickHome = (page: Page, x: number, y: number) => clickIn(page, drawing(page), [x, y]);

async function openSample(page: Page) {
  await createHorizonCopy(page);
  await openPlans(page);
  await uploadPlans(page, [{ name: "Plan T3.pdf", mimeType: "application/pdf", buffer: await readFile(SAMPLE) }]);
  await waitForPlan(page, "Plan T3");
  await page.getByRole("button", { name: "Redessiner un logement" }).click();
  await expect(tracing(page)).toBeVisible();
  await waitForPlan(page, "Plan T3");
}

/** Échelle, contour avec le coin du palier, porte d'entrée et trois fenêtres. */
async function traceOutline(page: Page) {
  // La consigne change à chaque clic ; le plan, lui, ne doit pas glisser sous le pointeur.
  const top = async () => (await planView(page).boundingBox())!.y;
  const before = await top();
  const next = tracing(page).getByRole("button", { name: "Continuer" });
  await expect(next).toBeDisabled();
  await clickPage(page, 0, -0.75);
  await clickPage(page, 9, -0.75);
  await tracing(page).getByLabel("Longueur réelle (m)").fill("9,00");
  await page.keyboard.press("Enter");
  await next.click();

  expect(await top()).toBe(before);
  await clickPage(page, 0, 0);
  await expect(tracing(page)).toContainText("Cliquez sur le coin opposé.");
  expect(await top()).toBe(before);
  await clickPage(page, 9, 7);
  await expect(tracing(page).getByLabel("Largeur (m)")).toHaveValue("9");
  expect(await top()).toBe(before);
  await expect(tracing(page).getByLabel("Profondeur (m)")).toHaveValue("7");
  await expect(tracing(page)).toContainText("63 m²");
  await tracing(page).getByRole("button", { name: "Retirer une partie" }).click();
  await clickPage(page, 7, 5);
  await clickPage(page, 9.1, 7.1);
  await expect(tracing(page)).toContainText("59 m²");
  await next.click();

  await expect(next).toBeDisabled();
  for (const [x0, x1, y] of [[3.2, 4.13, 7.08], [0.8, 2.2, -0.08], [3.2, 4.4, -0.08], [5.8, 8.2, -0.08]]) {
    await clickPage(page, x0, y);
    await clickPage(page, x1, y);
  }
  await expect(tracing(page)).toContainText("3 fenêtres et la porte d'entrée");
  await next.click();
}

/** Le logement choisi, puis « Tracer les cloisons ». */
async function enterUnit(page: Page, label: string) {
  const unit = tracing(page).getByRole("combobox", { name: "Logement" });
  const value = await unit.locator("option", { hasText: label }).getAttribute("value");
  await unit.selectOption(value!);
  await tracing(page).getByRole("combobox", { name: "Type" }).selectOption("T3");
  await tracing(page).getByRole("button", { name: "Tracer les cloisons" }).click();
  await expect(studio(page).getByRole("button", { name: "Plan importé" })).toBeEnabled();
}

test("redessiner un logement sur un plan : échelle, contour, ouvertures, cloisons, enregistrement", async ({ page }) => {
  test.setTimeout(70_000 * patience);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openSample(page);
  await traceOutline(page);
  await enterUnit(page, "A104");

  // Quatre cloisons, un clic à chaque bout. Chaque pièce apparaît quand elle se ferme.
  for (const [x0, y0, x1, y1] of [[5, 0.05, 5, 6.95], [0.05, 3.8, 4.95, 3.8], [2.6, 0.05, 2.6, 3.75], [2.4, 3.85, 2.4, 6.95]]) {
    await clickHome(page, x0, y0);
    await clickHome(page, x1, y1);
  }
  await expect(saveBar(page)).toContainText("5 pièces à nommer");
  for (const [x, y] of [[5, 4.76], [1.8, 3.8], [3.8, 3.8], [2.4, 6]]) {
    await studio(page).getByRole("button", { name: "Ajouter une porte" }).click();
    await clickHome(page, x, y);
  }
  await studio(page).getByRole("button", { name: "Sélectionner", exact: true }).click();
  for (const [x, y, kind] of [[1.3, 1, "bedroom"], [3.8, 1, "bedroom"], [7, 1.2, "living"], [1.2, 6.4, "bathroom"], [3.7, 4.4, "entrance"]] as const) {
    await clickHome(page, x, y);
    await page.getByLabel("Usage").selectOption(kind);
  }
  await expect(saveBar(page)).not.toContainText("à nommer");

  // Les surfaces viennent des tracés : 2,57 m × 3,77 m pour la première chambre.
  await page.getByRole("tab", { name: "Pièces" }).click();
  const rooms = page.getByRole("tabpanel");
  await expect(rooms.getByRole("button", { name: /^Chambre 1\s*9,7 m²/ })).toBeVisible();
  await expect(rooms).toContainText("Surface mesurée sur le relevé57,7 m²");

  // Tant que le relevé n'est pas terminé, aucune variante : il n'y a pas encore d'état existant.
  await page.getByRole("tab", { name: "Variantes" }).click();
  await page.getByRole("button", { name: "Séjour plus grand" }).click();
  await expect(rooms).toContainText("Terminez d'abord le relevé");

  await saveBar(page).getByRole("button", { name: "Terminer le relevé" }).click();
  await waitForSave(page);
  await expect(page.getByRole("log", { name: "Conversation" })).toContainText("A104 redessiné d'après « Plan T3 » (57,7 m²)");
  await expect(saveBar(page)).toBeHidden();

  // Terminé, le logement profite du reste : meubles et variantes.
  await page.getByRole("tab", { name: "Meubler" }).click();
  await page.getByRole("button", { name: "Meubler tout le logement" }).click();
  await expect(drawing(page).getByRole("button", { name: /^Lit/ }).first()).toBeVisible();
  await saveBar(page).getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(saveBar(page)).toBeHidden();
  await page.getByRole("tab", { name: "Variantes" }).click();
  await page.getByRole("button", { name: "Plus de rangements" }).click();
  await rooms.getByRole("button", { name: "Voir sur le plan" }).first().click();
  await expect(studio(page).getByRole("group", { name: "Avant ou après" })).toBeVisible();

  // Tout est retrouvé après un rechargement, et la surface du programme a suivi. La variante, non enregistrée, a disparu.
  page.once("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(drawing(page).getByRole("button", { name: /^Lit/ }).first()).toBeVisible();
  await studio(page).getByRole("button", { name: "Bâtiment" }).click();
  await page.getByRole("tab", { name: "Logements" }).click();
  await expect(page.getByRole("tabpanel").getByRole("button", { name: /^A104/ })).toContainText("57,7");
  expect(errors).toEqual([]);
});

test("reprendre un relevé, l'abandonner, et le garder quand le plan est supprimé", async ({ page }) => {
  test.setTimeout(60_000 * patience);
  await openSample(page);

  // Un plan tourné avant de commencer le reste, et se redresse tant que rien n'est tracé.
  // La page entière est la première image ; une seconde, plus nette, s'y superpose ensuite.
  const isUpright = () => planView(page).locator("canvas").first().evaluate((sheet) => sheet.clientWidth < sheet.clientHeight);
  const turn = page.getByRole("button", { name: "Tourner d'un quart de tour" });
  await tracing(page).getByRole("button", { name: "Fermer" }).click();
  await turn.click();
  await page.getByRole("button", { name: "Redessiner un logement" }).click();
  await waitForPlan(page, "Plan T3");
  await expect.poll(isUpright).toBe(true);
  for (let i = 0; i < 3; i++) await turn.click();
  await waitForPlan(page, "Plan T3");
  await expect.poll(isUpright).toBe(false);

  // Une longueur impossible est expliquée ; un relevé commencé attend qu'on y revienne.
  await clickPage(page, 0, -0.75);
  await clickPage(page, 9, -0.75);
  await tracing(page).getByLabel("Longueur réelle (m)").fill("900");
  await page.keyboard.press("Enter");
  await expect(tracing(page).getByRole("alert")).toContainText("De 0,5 à 500 m");
  await tracing(page).getByRole("button", { name: "Tout effacer" }).click();
  await traceOutline(page);
  await tracing(page).getByRole("button", { name: "Fermer" }).click();
  await page.getByRole("button", { name: "Reprendre le relevé" }).click();
  await waitForPlan(page, "Plan T3");
  await enterUnit(page, "A104");

  // Corriger le contour depuis le logement : la surface suit, le décrochement aussi.
  await page.getByRole("button", { name: "Échelle, contour et ouvertures" }).click();
  await waitForPlan(page, "Plan T3");
  const revision = page.getByRole("region", { name: "Redessiner un logement" });
  await revision.getByLabel("Largeur (m)").fill("9,5");
  await page.keyboard.press("Enter");
  await expect(revision).toContainText("61,5 m²");
  await page.keyboard.press("Control+z");
  await expect(revision.getByLabel("Largeur (m)")).toHaveValue("9");
  await revision.getByRole("button", { name: "Continuer" }).click();
  await revision.getByRole("button", { name: "Revenir au logement" }).click();

  // Quitter demande confirmation ; enregistrer garde le relevé en cours.
  await studio(page).getByRole("button", { name: "Bâtiment" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Continuer l'aménagement" }).click();
  await saveBar(page).getByRole("button", { name: "Enregistrer", exact: true }).click();
  await waitForSave(page);
  await expect(saveBar(page)).toContainText("Relevé en cours. 1 pièce à nommer.");

  // Le plan supprimé, le logement garde son tracé ; l'absence du plan est annoncée.
  await studio(page).getByRole("button", { name: "Bâtiment" }).click();
  await openPlans(page);
  await choose(page, "« Plan T3 »", "Supprimer");
  await plansList(page).getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(plansList(page)).toBeHidden();
  await goTo(page, "Bâtiment");
  await dataPanel(page).getByRole("tab", { name: "Logements" }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: /^A104/ }).click();
  await page.getByRole("button", { name: "Entrer dans le logement" }).click();
  await expect(studio(page).getByRole("button", { name: "Plan supprimé" })).toBeDisabled();
  await page.getByRole("tab", { name: "Pièces" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Surface mesurée sur le relevé59 m²");
});
